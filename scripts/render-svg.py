#!/usr/bin/env python3
"""Draw the animated README images: sample task lines above the real status line output.

The script runs in a throwaway git repo, so the pictures always match the code
and never show this machine's folders."""
import html
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT))
import statusline as s  # noqa: E402

BG, FG, DIM, GHOST, PURPLE, YELLOW, BLUE, ORANGE = (
    "#1b1c23", "#e4e4e7", "#8b8d98", "#5c5e6b", "#a78bfa", "#e5c07b", "#6aa9f4", "#e8875a")
FONT = "'SF Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
SIZE, LINE, CHAR = 14, 24, 8.43
NOW = 1_800_000_000
MEMORY = dict(used=13.4, total=16, pressure=1, swap=0)


def spans(ansi):
    out, color, bold = [], FG, False
    for part in re.split(r"(\033\[[0-9;]*m)", ansi):
        if not part.startswith("\033"):
            out += [(part, color, bold)] if part else []
            continue
        rgb = re.search(r"38;2;(\d+);(\d+);(\d+)", part)
        color = "#%02x%02x%02x" % tuple(map(int, rgb.groups())) if rgb else FG
        bold = part.startswith("\033[1;")
    return out


def text(line, x, y):
    """Place every run (and every bar cell) at its exact column, whatever font the viewer has."""
    out, col = "", 0
    for run, color, bold in line:
        at = x + col * CHAR
        if set(run) == {"━"}:
            out += f'<rect x="{at:.2f}" y="{y - 6}" width="{len(run) * CHAR + .3:.2f}" height="2.4" fill="{color}"/>'
        elif run.strip():
            weight = ' font-weight="700"' if bold else ""
            out += (f'<text x="{at:.2f}" y="{y}" fill="{color}"{weight} textLength="{len(run) * CHAR:.2f}" '
                    f'xml:space="preserve">{html.escape(run)}</text>')
        col += len(run)
    return out


def lines(data, frame=0):
    s.NOW = NOW + frame
    return [spans(f"{s.paint(s.SEP, s.GHOST)}".join(part(data))) for part in (s.project_line, s.session_line, s.tasks_line)]


def window(body, w, h, title):
    dots = "".join(f'<circle cx="{22 + i * 20}" cy="20" r="6" fill="{c}"/>' for i, c in enumerate(("#ff5f57", "#febc2e", "#28c840")))
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" font-family="{FONT}" font-size="{SIZE}" role="img">
<rect x=".5" y=".5" width="{w - 1}" height="{h - 1}" rx="12" fill="{BG}" stroke="#33343d"/>
{dots}<text x="{w / 2}" y="25" fill="{DIM}" font-size="12" text-anchor="middle">{title}</text>
{body}
</svg>
'''


def during(body, start, end, total):
    """Show body from start to end, in seconds of a loop. Without animation, only what is there at the end shows."""
    times = [0, *([start] if start else []), *([end] if end < total else [])]
    values = [int(start <= at < end) for at in times]
    keys = ";".join(f"{at / total:.4f}" for at in times)
    return (f'<g opacity="{int(end >= total)}">{body}<animate attributeName="opacity" calcMode="discrete" dur="{total}s" '
            f'repeatCount="indefinite" keyTimes="{keys}" values="{";".join(map(str, values))}"/></g>\n')


def status(frames, x, y):
    """The real status line, one frame per second."""
    return "".join(during("".join(text(line, x, y + i * LINE) for i, line in enumerate(lines(data, f)) if line),
                          f, f + 1, len(frames)) for f, data in enumerate(frames))


def session(cwd, ctx, five=23, seven=41, cost=1.23):
    return {"cwd": str(cwd), "model": {"display_name": "Opus 5.5"}, "effort": {"level": "high"},
            "context_window": {"used_percentage": ctx}, "cost": {"total_cost_usd": cost},
            "rate_limits": {"five_hour": {"used_percentage": five, "resets_at": NOW + 7530},
                            "seven_day": {"used_percentage": seven, "resets_at": NOW + 273700}}}


RUN, DONE, FAIL = "#e8a23d", "#4ec97a", "#f14c4c"  # the colors of hooks/tasks.tsx
GOLD, GREEN, CORAL, USER = "#d7ba7d", "#4ec97a", "#d97757", "#9d8cff"
PROMPT = "fix the audio export and ship a build"


def turn(app, x):
    """One turn, start to end: type, read, test, edit, build, done."""
    total = 20
    row = lambda n: 66 + n * LINE  # noqa: E731
    out = ""

    def put(n, start, end, *runs):
        nonlocal out
        out += during(text(runs, x, row(n)), start, end, total)

    def call(n, start, end, doing, did, color, target, result, dot=DONE):
        """A line that runs with a live timer, then ends with its result."""
        for f in range(end - start):
            put(n, start + f, start + f + 1, ("● ", RUN, False), (doing, color, True), (f" ({target}) {f + 1}.0s", DIM, False))
        put(n, end, total, ("● ", dot, False), (did, color, True), (f" ({target}{result}) {end - start}.0s", DIM, False))

    put(0, 3, total, ("> " + PROMPT, USER, True))
    put(1, 4, 5, ("● ", RUN, False), ("Reading", GOLD, True), (" (export.py)", DIM, False))
    put(1, 5, total, ("● ", DONE, False), ("Explored", GOLD, True), (" 3 files (export.py, mix.py, board.py)", DIM, False))
    call(2, 5, 9, "Running", "Ran", GREEN, "npm test", " → 41 passed, 1 failed", FAIL)
    put(3, 10, total, ("● ", DONE, False), ("Edited", CORAL, True), (" (audio/mix.py → +4 −2) 0.3s", DIM, False))
    call(4, 11, 15, "Running", "Ran", GREEN, "npm run build", " → 12 lines")
    for start, end, step in ((3, 5, "0/3 steps · Reading the export code…"), (5, 10, "1/3 steps · Finding the bug…"),
                             (10, 15, "2/3 steps · Building…")):
        put(6, start, end, ("✳ " + step, ORANGE, False))
    put(6, 15, total, ("● ", RUN, False), ("Done in 12s", FG, True), (" · 3 files · 2 commands · 1 edit · 1 failed", DIM, False))

    y = row(7) + 10
    rule = f'<rect x="{x}" y="%.1f" width="{940 - 2 * x}" height="1" fill="{GHOST}"/>'
    out += rule % (y - 18) + text([(">", PURPLE, True)], x, y + 6) + rule % (y + 22)
    for n in range(1, len(PROMPT) + 1):  # typed over 2.4 seconds, then sent
        start, end = .3 + (n - 1) * 2.1 / len(PROMPT), .3 + n * 2.1 / len(PROMPT) if n < len(PROMPT) else 3
        out += during(text([(PROMPT[:n], FG, False)], x + 2 * CHAR, y + 6), start, end, total)

    s.running_tasks = lambda _, hidden=(): [["Watch the test server", NOW + 6]] if NOW + 7 <= s.NOW < NOW + 17 else []
    fill = [38] * 5 + [41, 41, 41, 41, 44, 46, 46, 46, 46, 46, 49, 49, 49, 49, 49]
    out += status([session(app, pct, cost=1.1 + pct / 100) for pct in fill], x, y + 48)
    return window(out, 940, y + 118, "Claude Code")


def filling(app, x):
    """The context filling up, green to red."""
    s.running_tasks = lambda _, hidden=(): []
    frames = [session(app, pct, five=8 + pct * 8 // 10, cost=pct / 20) for pct in range(6, 96, 6)]
    frames += frames[-1:] * 3
    return window(status(frames, x, 66), 940, 112, "as the context fills up")


def smart(x):
    """The loop breaker, then the proof check."""
    total, fail = 18, "(npm test → 41 passed, 1 failed) 2.1s"
    note = lambda what: (("  ⚑ Plumrow ", PURPLE, True), (what, YELLOW, False))  # noqa: E731
    steps = (
        (0, (("> fix the login test", USER, True),)),
        (1, (("● ", FAIL, False), ("Ran", GREEN, True), (" " + fail, DIM, False))),
        (2.5, (("● ", FAIL, False), ("Ran", GREEN, True), (" " + fail, DIM, False))),
        (4, (("● ", FAIL, False), ("Ran", GREEN, True), (" " + fail, DIM, False))),
        (5, note("Same error 3 times: asked Claude to rethink")),
        (7, (("● ", DONE, False), ("Explored", GOLD, True), (" 1 file (auth/session.ts → 88 lines)", DIM, False))),
        (8.5, (("● ", DONE, False), ("Edited", CORAL, True), (" (auth/session.ts → +2 −1) 0.1s", DIM, False))),
        (10, note("Not tested: asked Claude to run npm test")),
        (12, (("● ", DONE, False), ("Ran", GREEN, True), (" (npm test → 42 passed) 2.0s", DIM, False))),
        (13, (("● ", RUN, False), ("Done in 14s", FG, True), (" · 1 file · 4 commands · 1 edit · 3 failed", DIM, False))),
    )
    out = "".join(during(text(runs, x, 66 + n * LINE), at, total, total) for n, (at, runs) in enumerate(steps))
    return window(out, 940, 66 + len(steps) * LINE, "Claude Code")


def main():
    (ROOT / "assets").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        home = Path(tmp).resolve()
        os.environ["HOME"] = str(home)
        s.cached = lambda name, read: dict(MEMORY) if name == "memory" else read()
        app = home / "code/webapp"
        app.mkdir(parents=True)
        subprocess.run("git init -qb main && touch a && git add a && touch b", cwd=app, shell=True, check=True)
        for name, draw in (("plumrow", turn), ("status", filling)):
            (ROOT / f"assets/{name}.svg").write_text(draw(app, 28), encoding="utf-8")
            print(f"wrote assets/{name}.svg")
        (ROOT / "assets/smart.svg").write_text(smart(28), encoding="utf-8")
        print("wrote assets/smart.svg")


if __name__ == "__main__":
    main()
