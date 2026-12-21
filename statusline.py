#!/usr/bin/env python3
"""Plumrow's status line. hooks/status.tsx runs it every second and shows what it prints.
https://github.com/yshaish1/plumrow - MIT License

  ● ~/code/webapp on main ±2 ?1 ↑1
  Opus 5.5 high · ctx ━━━━━━━━━━━━ 42% · 5h 23% (2h05m) · 7d 61% (3d4h) · mem 13/16G · $1.23
  ◌ Run the test suite 1m · Check the docs 40s       (only while background tasks run)

The session comes as JSON on stdin, in the fields Claude Code gives a statusLine command:
https://code.claude.com/docs/en/statusline
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import unicodedata
from datetime import datetime

NOW = time.time()
WIDTH = max(20, int(os.environ.get("COLUMNS") or 120) - 4)
CACHE_TTL = 5
FIRST_READ = 64 * 2**20  # how much of a long transcript to look back through
MAX_TASKS = 3
CACHE_DIR = os.path.join(os.environ.get("XDG_CACHE_HOME") or os.path.expanduser("~/.cache"), "plumrow")


def rgb(color):
    return "38;2;" + ";".join(str(int(color[i:i + 2], 16)) for i in (1, 3, 5))


DIM, GHOST, PURPLE, YELLOW, GREEN, ORANGE, RED, BLUE = map(rgb, (
    "#8b8d98", "#5c5e6b", "#a78bfa", "#e5c07b", "#6fcf73", "#e8875a", "#e5604f", "#6aa9f4"))
BOLD = "1;"
SEP = " · "
ANSI = re.compile(r"\033\[[0-9;]*m")


def paint(text, color):
    return f"\033[{color}m{text}\033[0m"


def clean(text):
    """Drop control characters from external text."""
    return "".join(c for c in str(text) if unicodedata.category(c)[0] != "C")


def width(text):
    return sum(
        0 if unicodedata.combining(c) else 2 if unicodedata.east_asian_width(c) in "WF" else 1
        for c in ANSI.sub("", text)
    )


def get(data, path, default=None):
    for key in path.split("."):
        data = data.get(key) if isinstance(data, dict) else None
    return default if data is None else data


def duration(seconds):
    minutes = max(0, int(seconds)) // 60
    days, hours, mins = minutes // 1440, minutes // 60 % 24, minutes % 60
    if days:
        return f"{days}d{hours}h"
    return f"{hours}h{mins:02}m" if hours else f"{mins}m"


def percent(pct):
    return paint(f"{pct:.0f}%", level(pct))


def level(pct):
    return RED if pct >= 80 else YELLOW if pct >= 50 else GREEN


def blend(a, b, t):
    """Mix two #rrggbb colors."""
    pairs = ((int(a[i:i + 2], 16), int(b[i:i + 2], 16)) for i in (1, 3, 5))
    return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in pairs)


def heat(pct):
    """Smooth green > gold > orange > red."""
    stops = ((0, "#6fcf73"), (35, "#6fcf73"), (60, "#e5c07b"), (78, "#e8875a"), (92, "#e5604f"), (101, "#e5604f"))
    pct = min(100, max(0, pct))
    for (lo, a), (hi, b) in zip(stops, stops[1:]):
        if pct < hi:
            return blend(a, b, (pct - lo) / (hi - lo))


def bar(pct, cells=12):
    """Thin gradient line with a soft glint passing over it."""
    full = round(min(100, max(0, pct)) * cells / 100)
    glint = int(NOW) * 3 % (cells + 6)
    return "".join(
        paint("━", rgb(blend(heat((i + 1) * 100 / cells), "#ffffff", max(0, .5 - .25 * abs(i - glint))))
              if i < full else GHOST)
        for i in range(cells))


def status(d):
    """Dot color: the fullest of the context window and the rate limits."""
    keys = ("context_window", "rate_limits.five_hour", "rate_limits.seven_day")
    return level(max(get(d, f"{key}.used_percentage", 0) for key in keys))


def read_git(cwd):
    info = dict(branch="", oid="", ahead=0, behind=0, changed=0, untracked=0)
    try:
        status = subprocess.run(
            ["git", "--no-optional-locks", "-C", cwd, "status", "--porcelain=v2", "--branch"],
            capture_output=True, encoding="utf-8", errors="replace", timeout=2,
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return info
    for line in status.splitlines():
        parts = line.split()
        if line.startswith("# branch.head"):
            info["branch"] = parts[2]
        elif line.startswith("# branch.oid"):
            info["oid"] = parts[2][:7]
        elif line.startswith("# branch.ab"):
            info["ahead"], info["behind"] = int(parts[2]), -int(parts[3])
        elif line.startswith("? "):
            info["untracked"] += 1
        elif not line.startswith("#"):
            info["changed"] += 1
    return info


def read_memory_linux():
    try:
        with open("/proc/meminfo") as f:
            kb = {line.split(":")[0]: int(line.split()[1]) for line in f}
        total, free = kb["MemTotal"], kb["MemAvailable"]
        return dict(used=(total - free) / 2**20, total=total / 2**20, swap=(kb["SwapTotal"] - kb["SwapFree"]) / 2**20,
                    pressure=4 if free < total * .05 else 2 if free < total * .15 else 1)
    except (OSError, KeyError, IndexError, ValueError):
        return {}


def read_memory():
    """Used and total memory and swap in GB, and pressure: 1 normal, 2 warning, 4 critical."""
    if sys.platform.startswith("linux"):
        return read_memory_linux()
    if sys.platform != "darwin":
        return {}

    def run(*command):
        return subprocess.run(command, capture_output=True, text=True, timeout=2).stdout

    try:
        stat = run("vm_stat")
        pages = {k: int(v) for k, v in re.findall(r'^"?([^":\n]+)"?:\s+(\d+)\.', stat, re.M)}
        used = (pages["Anonymous pages"] - pages["Pages purgeable"] + pages["Pages wired down"]
                + pages["Pages occupied by compressor"]) * int(re.search(r"page size of (\d+)", stat)[1])
        total, pressure, swap = run(
            "sysctl", "-n", "hw.memsize", "kern.memorystatus_vm_pressure_level", "vm.swapusage").splitlines()
        return dict(used=used / 2**30, total=int(total) / 2**30, pressure=int(pressure),
                    swap=float(re.search(r"used = ([\d.]+)M", swap)[1]) / 1024)
    except (OSError, subprocess.SubprocessError, KeyError, TypeError, ValueError):
        return {}


def cached(name, read):
    """Reuse a slow reading for CACHE_TTL seconds."""
    path = os.path.join(CACHE_DIR, f"{name}.json")
    try:
        if NOW - os.path.getmtime(path) < CACHE_TTL:
            with open(path) as f:
                return json.load(f)
    except (OSError, ValueError):
        pass
    info = read()
    save(path, info)
    return info


def save(path, info):
    try:
        os.makedirs(CACHE_DIR, mode=0o700, exist_ok=True)
        with open(f"{path}.{os.getpid()}", "w") as f:
            json.dump(info, f)
        os.replace(f.name, path)
    except OSError:
        pass


def git_info(cwd):
    key = hashlib.sha256(cwd.encode("utf-8", "replace")).hexdigest()[:16]
    return cached(f"git-{key}", lambda: read_git(cwd))


def follow_tasks(line, calls, tasks):
    """Update the running tasks from one transcript line. calls: titles of recent commands, by tool call."""
    if not any(mark in line for mark in (
            b'"name":"Bash"', b'"backgroundTaskId"', b'"async_launched"', b'"task_type"', b"<task-notification>")):
        return
    try:
        d = json.loads(line)
    except ValueError:
        return
    content, result = get(d, "message.content"), get(d, "toolUseResult")
    blocks = [b for b in content if isinstance(b, dict)] if isinstance(content, list) else []
    if get(d, "type") == "assistant":
        for block in blocks:
            if block.get("name") == "Bash":
                calls[block["id"]] = (get(block, "input.description") or get(block, "input.command", ""))[:200]
        for old in list(calls)[:-50]:
            del calls[old]
    elif get(d, "type") == "queue-operation":
        text = get(d, "content", "")
        if text.startswith("<task-notification>") and "<status>" in text:  # no status: an update, still running
            for task in re.findall(r"<task-id>(.*?)</task-id>", text):
                tasks.pop(task, None)
    elif isinstance(result, dict):
        if "task_type" in result:  # stopped by Claude
            tasks.pop(result.get("task_id"), None)
        task, title = result.get("backgroundTaskId"), ""
        if task:
            title = next((calls[b["tool_use_id"]] for b in blocks if b.get("tool_use_id") in calls), "")
        elif result.get("status") == "async_launched":
            task, title = result.get("agentId"), result.get("description")
        if task:
            start = datetime.fromisoformat(d["timestamp"].replace("Z", "+00:00")).timestamp()
            tasks[task] = [title or "background task", start]


def running_tasks(transcript):
    """[title, start] of each background task. Reads only what was added to the transcript since last time."""
    path = os.path.join(CACHE_DIR, f"tasks-{hashlib.sha256(transcript.encode('utf-8', 'replace')).hexdigest()[:16]}.json")
    try:
        size = os.path.getsize(transcript)
    except OSError:
        return []
    try:
        with open(path) as f:
            pos, calls, tasks = json.load(f)
    except (OSError, ValueError):
        pos = size + 1
    if pos > size:  # first time, or the transcript was replaced
        pos, calls, tasks = max(0, size - FIRST_READ), {}, {}
    if pos < size:
        with open(transcript, "rb") as f:
            f.seek(pos)
            for line in f:
                if not line.endswith(b"\n"):  # still being written
                    break
                pos += len(line)
                follow_tasks(line, calls, tasks)
        save(path, [pos, calls, tasks])
    return list(tasks.values())


def project_line(d):
    cwd = get(d, "workspace.current_dir") or get(d, "cwd") or os.getcwd()
    home = os.path.expanduser("~")
    path = clean("~" + cwd[len(home):] if cwd == home or cwd.startswith(home + "/") else cwd)
    text = f"{paint('●', status(d))} {paint(path, BOLD + YELLOW)}"

    g = git_info(cwd)
    if g["branch"]:
        branch = g["oid"] if g["branch"] == "(detached)" else clean(g["branch"])
        text += f" {paint('on', DIM)} {paint(branch, BOLD + GREEN)}"
        for mark, key, color in (("±", "changed", ORANGE), ("?", "untracked", DIM),
                                 ("↑", "ahead", BLUE), ("↓", "behind", BLUE)):
            if g[key]:
                text += paint(f" {mark}{g[key]}", color)
    yield text


def runs_out(pct, resets, length):
    """When a limit is used up at the average pace of its window so far, or None if it resets first."""
    elapsed = length - (resets - NOW)
    if not 20 <= pct < 100 or elapsed < length / 10:  # too early to tell, or already out
        return None
    out = resets - length + elapsed * 100 / pct
    return out if out < resets else None


def session_line(d):
    model = paint(clean(get(d, "model.display_name") or get(d, "model.id", "Claude")), BOLD + PURPLE)
    if effort := get(d, "effort.level"):
        model += " " + paint(clean(effort), DIM)
    yield model

    size = get(d, "context_window.context_window_size", 0)
    used = get(d, "context_window.total_input_tokens", 0)
    pct = get(d, "context_window.used_percentage")
    if pct is None and used and size:
        pct = used * 100 / size
    if pct is not None:
        yield f"{paint('ctx', DIM)} {bar(pct)} {percent(pct)}"

    for label, key, length in (("5h", "five_hour", 18000), ("7d", "seven_day", 604800)):
        limit = get(d, f"rate_limits.{key}", {})
        if (pct := limit.get("used_percentage")) is not None:
            resets = limit.get("resets_at")
            text = f"{paint(label, DIM)} {percent(pct)}"
            if resets and (out := runs_out(pct, resets, length)):
                when = time.strftime("%H:%M" if out - NOW < 43200 else "%a", time.localtime(out))
                text += paint(" (", GHOST) + paint(f"out {when}", ORANGE) + paint(f", resets {duration(resets - NOW)})", GHOST)
            elif resets:
                text += paint(f" ({duration(resets - NOW)})", GHOST)
            yield text

    if mem := cached("memory", read_memory):
        color = {1: GREEN, 2: YELLOW}.get(mem["pressure"], RED)
        yield f"{paint('mem', DIM)} " + paint(f"{mem['used']:.0f}/{mem['total']:.0f}G", color) + (
            paint(f" ({mem['swap']:.0f}G swap)", GHOST) if mem["swap"] >= 1 else "")

    if cost := get(d, "cost.total_cost_usd"):
        yield paint(f"${cost:.2f}", DIM)


def tasks_line(d):
    tasks = running_tasks(get(d, "transcript_path", ""))
    for i, (title, start) in enumerate(tasks[:MAX_TASKS]):
        title = clean(" ".join(title.split()))
        title = title[:39] + "…" if len(title) > 40 else title
        age = NOW - start
        yield (paint("◌ ", PURPLE) if i == 0 else "") + paint(title, BLUE) + " " + paint(
            duration(age) if age >= 60 else f"{max(0, int(age))}s", GHOST)
    if len(tasks) > MAX_TASKS:
        yield paint(f"+{len(tasks) - MAX_TASKS} more", DIM)


def fit(segment):
    if width(segment) <= WIDTH:
        return segment
    out = ""
    for char in ANSI.sub("", segment):
        if width(out + char) >= WIDTH:
            break
        out += char
    return out + "…"


def render(segments):
    line = ""
    for segment in map(fit, segments):
        if line and width(line) + len(SEP) + width(segment) > WIDTH:
            print(line)
            line = segment
        else:
            line += (paint(SEP, GHOST) if line else "") + segment
    print(line)


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    data = json.loads(sys.stdin.buffer.read() or b"{}")
    for line in (project_line, session_line, tasks_line):
        try:
            if segments := list(line(data)):
                render(segments)
        except Exception as error:  # one unexpected field must not blank the whole status line
            print(f"{line.__name__}: {error!r}", file=sys.stderr)


if __name__ == "__main__":
    main()
