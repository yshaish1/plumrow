<div align="center">

# ● Plumrow

**Compact task lines, a calm status line and a matching theme for [Claude Code](https://code.claude.com).<br>One plugin, one install.**

[![CI](https://github.com/yshaish1/plumrow/actions/workflows/ci.yml/badge.svg)](https://github.com/yshaish1/plumrow/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/yshaish1/plumrow?color=a78bfa&label=release)](https://github.com/yshaish1/plumrow/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-6fcf73)](LICENSE)
[![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-e8875a)](https://code.claude.com/docs/en/plugins)
[![Python 3.8+](https://img.shields.io/badge/python-3.8%2B-e5c07b?logo=python&logoColor=white)](https://www.python.org)
[![Platforms](https://img.shields.io/badge/macOS%20%C2%B7%20Linux%20%C2%B7%20WSL-supported-6aa9f4)](#install)
[![Stars](https://img.shields.io/github/stars/yshaish1/plumrow?style=flat&color=e5c07b)](https://github.com/yshaish1/plumrow/stargazers)

<img src="assets/plumrow.svg" alt="A Claude Code turn with Plumrow: the prompt is typed, short task lines appear with live timers, steps count up, the turn ends with a summary, and the status line below keeps updating" width="860">

</div>

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install plumrow --marketplace yshaish1/plumrow
```

Answer `y` to add the marketplace, then pick the user scope. For the matching colors, type `/theme` and pick **Plumrow**.

You need a recent Claude Code (tested on 2.1.353) and Python 3.8 or newer, on macOS, Linux or WSL.

## Update, turn off, uninstall

| | In Claude Code | In a shell |
| --- | --- | --- |
| Update | `/plugin` > **Installed** > **Update now** | `claude plugin update plumrow@plumrow` |
| Update by itself | `/plugin` > **Marketplaces** > turn on auto-update | |
| Turn off | `/plugin` > **Installed** | `claude plugin disable plumrow@plumrow` |
| Turn on | `/plugin` > **Installed** | `claude plugin enable plumrow@plumrow` |
| Uninstall | `/plugin` > **Installed** | `claude plugin uninstall plumrow@plumrow` |

Plumrow doesn't edit your settings. If you have a status line of your own, it comes back when you turn Plumrow off.

## Task lines

| Before | With Plumrow |
| --- | --- |
| `Read 3 files, ran 2 shell commands` | `● Explored 3 files (SKILL.md, board.py, export.py)`<br>`● Ran 2 commands (npm test → 42 passed · ls → 12 lines) 3.4s` |
| A multi-line Bash block with its output | `● Ran (git status -s → 3 lines) 0.2s` |
| `Baked for 1m 4s` | `● Done in 1m 4s · 4 files · 3 commands · 2 edits · 1 failed` |

- **One line per kind of work**, with the result inline: test counts, exit codes, lines changed, HTTP status.
- **The dot is the state:** orange is running, red has a failure, green is done.
- **Live timers**, and `done/total steps` on the spinner when Claude plans steps.
- **Prompts stand apart**, with attachments listed under them.
- **Nothing is lost.** Press **ctrl+o** for the full output. Errors and edit diffs always show.

## Status line

```
● ~/code/webapp on main ±2 ?1 ↑1
Opus 5.5 high · ctx ━━━━━━━━━━━━ 42% · 5h 23% (2h05m) · 7d 61% (3d4h) · mem 13/16G · $1.23
◌ Run the test suite 1m · Check the docs 40s
```

<img src="assets/status.svg" alt="The status line going from green to gold to red as the context fills up" width="860">

- **Folder and git:** changed `±`, untracked `?`, ahead `↑`, behind `↓`. The dot shows the fullest of your context and limits.
- **Model and usage:** context, 5-hour and 7-day limits with time to reset, memory colored by pressure, and the session's estimated cost.
- **Background tasks:** title and running time, only while they run.

Percentages turn gold at 50% and red at 80%. Anything Claude Code doesn't report is left out.

## Coming from agy-tasks or glintline-statusline?

Plumrow replaces both. Remove them so they don't overlap:

```sh
claude plugin uninstall agy-tasks@agy-tasks
curl -fsSL https://raw.githubusercontent.com/yshaish1/glintline-statusline/main/install.sh | sh -s -- --uninstall
```

## Good to know

- It works in the terminal. The desktop app and VS Code panel keep their own look.
- It makes no network requests and uses no tokens. It reads what Claude Code gives it, the session's transcript (for background tasks), `git status` and your system's memory counters.
- A task you stop yourself in `/tasks` leaves no mark in the transcript, so its title can stay until you resume or start a session. Monitors and workflows aren't shown.
- On older Claude Code versions, [glintline-statusline](https://github.com/yshaish1/glintline-statusline) gives you the status line alone. It is archived and gets no updates, but still installs.

## Contributing

| | |
| --- | --- |
| `hooks/tasks.tsx` | the task lines |
| `hooks/status.tsx`, `statusline.py` | the status line: the first collects the data, the second draws it |
| `themes/plumrow.json` | the theme |

```sh
claude --plugin-dir .                  # try your copy
claude plugin validate .
claude plugin test .
python3 -m unittest discover tests
python3 scripts/render-svg.py          # redraw the images
```

Independent project, not affiliated with or endorsed by Anthropic.

[MIT](LICENSE) © 2026 Yossi Shaish
