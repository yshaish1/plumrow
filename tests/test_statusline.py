"""Run with: python3 -m unittest discover tests"""
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import unittest
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FULL = {
    "model": {"display_name": "Opus 5.5"},
    "effort": {"level": "high"},
    "context_window": {"used_percentage": 42},
    "rate_limits": {"five_hour": {"used_percentage": 23, "resets_at": time.time() + 7530},
                    "seven_day": {"used_percentage": 61}},
    "cost": {"total_cost_usd": 1.234},
}


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve() / "my home"  # a space, on purpose
        self.home.mkdir()
        self.env = {"PATH": os.environ["PATH"], "HOME": str(self.home), "LANG": "C"}

    def sh(self, *command, cwd=None, code=0, **env):
        done = subprocess.run(command, cwd=cwd or self.home, env={**self.env, **env}, capture_output=True, encoding="utf-8")
        self.assertEqual(done.returncode, code, done.stderr)
        return done.stdout

    def line(self, data, columns=160):
        done = subprocess.run([sys.executable, ROOT / "statusline.py"], input=json.dumps({"cwd": str(self.home), **data}),
                              env={**self.env, "COLUMNS": str(columns)}, capture_output=True, encoding="utf-8")
        self.assertEqual((done.returncode, done.stderr), (0, ""))
        return re.sub(r"\033\[[0-9;]*m", "", done.stdout)


class StatusLine(Base):
    def test_full(self):
        out = self.line(FULL)
        for part in ("● ~\n", "Opus 5.5 high", "ctx ━", "42%", "5h 23% (2h05m)", "7d 61%", "$1.23"):
            self.assertIn(part, out)
        self.assertRegex(out, r"mem \d+/\d+G")

    def test_missing_and_null_fields(self):
        self.assertIn("Claude", self.line({}))
        self.line({"context_window": {"used_percentage": None}, "rate_limits": None, "cost": None})

    def test_limit_forecast(self):
        def limit(key, pct, left):
            return self.line({"rate_limits": {key: {"used_percentage": pct, "resets_at": time.time() + left + 30}}}, columns=200)
        self.assertRegex(limit("five_hour", 80, 7200), r"5h 80% \(out \d\d:\d\d, resets 2h00m\)")
        self.assertRegex(limit("seven_day", 60, 5 * 86400), r"7d 60% \(out [A-Z\d][\w:]+, resets 5d0h\)")
        self.assertIn("5h 40% (2h00m)", limit("five_hour", 40, 7200))  # lasts until the reset
        self.assertIn("5h 25% (4h40m)", limit("five_hour", 25, 16800))  # too early to tell
        self.assertIn("5h 100% (2h00m)", limit("five_hour", 100, 7200))
        self.assertNotIn("(", self.line({"rate_limits": {"five_hour": {"used_percentage": 80}}}).split("5h")[1].split("·")[0])

    def test_narrow_lines_fit(self):
        for row in self.line(FULL, columns=44).splitlines():
            self.assertLessEqual(len(row), 40)

    def test_git(self):
        repo = self.home / "app"
        self.sh("git", "init", "-qb", "trunk", str(repo))
        (repo / "a").write_text("a")
        (repo / "b").write_text("b")
        self.sh("git", "add", "a", cwd=repo)
        self.assertIn("● ~/app on trunk ±1 ?1\n", self.line({"cwd": str(repo)}))


class Tasks(Base):
    def setUp(self):
        super().setUp()
        self.log = self.home / "session.jsonl"
        self.log.write_text("")

    def add(self, *rows, end="\n"):
        with self.log.open("a", encoding="utf-8") as f:
            f.write("\n".join(json.dumps(r, separators=(",", ":")) for r in rows) + end)

    def start(self, task, title, ago=0, **result):
        stamp = datetime.fromtimestamp(time.time() - ago, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        self.add({"type": "assistant", "message": {"content": [
                     {"type": "tool_use", "id": "call-" + task, "name": "Bash", "input": title}]}},
                 {"type": "user", "timestamp": stamp, "toolUseResult": result or {"backgroundTaskId": task},
                  "message": {"content": [{"type": "tool_result", "tool_use_id": "call-" + task}]}})

    def notify(self, *tasks, status="<status>completed</status>"):
        ids = "".join(f"<task-id>{t}</task-id>" for t in tasks)
        self.add({"type": "queue-operation", "operation": "enqueue", "content": f"<task-notification>{ids}{status}"})

    def shown(self, **kw):
        out = self.line({"transcript_path": str(self.log)}, **kw)
        return out[out.index("◌"):] if "◌" in out else ""

    def test_start_and_finish(self):
        self.assertEqual(self.shown(), "")
        self.start("b1", {"description": "Run the tests", "command": "make test"}, ago=185)
        self.start("b2", {"command": "npm run dev"}, ago=7300)
        self.start("a1", {}, ago=65, status="async_launched", agentId="a1", description="Check the docs")
        self.assertEqual(self.shown(), "◌ Run the tests 3m · npm run dev 2h01m\n")
        self.notify("b1", status="")  # an update, not the end
        self.assertIn("Run the tests", self.shown())
        self.notify("b1")
        self.assertEqual(self.shown(), "◌ npm run dev 2h01m\n")
        self.add({"type": "user", "toolUseResult": {"task_id": "b2", "task_type": "local_bash"}})
        self.assertEqual(self.shown(), "")

    def test_builds_in_the_band_are_left_out(self):
        self.start("b1", {"command": "npm run build"}, ago=65)
        self.start("b2", {"command": "npm run dev"}, ago=65)
        out = self.line({"transcript_path": str(self.log), "build_tasks": ["b1"]})
        self.assertIn("◌ npm run dev 1m", out)
        self.assertNotIn("npm run build", out)

    def test_many_long_tasks(self):
        for i in range(5):
            self.start(f"b{i}", {"description": f"{i} " + "long\n" * 30}, ago=90)
        out = self.shown(columns=60)
        self.assertIn("+2 more", out)
        for row in out.splitlines():
            self.assertLessEqual(len(row), 56)

    def test_half_written_line_and_replaced_file(self):
        self.start("b1", {"description": "One"}, ago=90)
        whole = self.log.read_text()
        self.log.write_text(whole[:-20])
        self.assertEqual(self.shown(), "")
        self.log.write_text(whole)
        self.assertEqual(self.shown(), "◌ One 1m\n")
        self.log.write_text("{}\n")
        self.assertEqual(self.shown(), "")


if __name__ == "__main__":
    unittest.main()
