<div align="center">

# ● Plumrow

**Compact task lines, a calm status line, and a nudge when Claude skips the tests or goes in circles.<br>One plugin, one install, for [Claude Code](https://code.claude.com).**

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

You need a recent Claude Code (tested on 2.1.357) and Python 3.8 or newer, on macOS, Linux or WSL.

## Update, turn off, uninstall

| | In Claude Code | In a shell |
| --- | --- | --- |
| Update | `/plugin` > **Installed** > **Update now** | `claude plugin update plumrow@plumrow` |
| Update by itself | `/plugin` > **Marketplaces** > turn on auto-update | |
| Turn off | `/plugin` > **Installed** | `claude plugin disable plumrow@plumrow` |
| Turn on | `/plugin` > **Installed** | `claude plugin enable plumrow@plumrow` |
| Uninstall | `/plugin` > **Installed** | `claude plugin uninstall plumrow@plumrow` |

Plumrow doesn't edit your settings. If you have a status line of your own, it comes back when you turn Plumrow off.

## It keeps Claude honest

<img src="assets/smart.svg" alt="The same test fails three times and Plumrow asks Claude to rethink; Claude finds the cause, edits, and is asked to run the tests before it finishes" width="860">

- **Proof check.** When Claude changes code and no test, build, type check or lint has passed since, the turn ends with `not tested`. If your project has a check, Claude is asked once to run it, or to say why it doesn't apply.
- **Loop breaker.** When the same command fails 3 times with the same error, Claude is told to stop retrying, read the error again and question its assumption.
- **Limit forecast.** The status line shows when a limit will run out, if that comes before the reset: `5h 72% (out 14:20, resets 1h40m)`.

It finds your check in `package.json`, `Cargo.toml`, `go.mod`, `Makefile`, `pyproject.toml`, `pytest.ini` or a Python `tests` folder, or uses one Claude already ran. A small message tells you each time Claude is reminded.

Don't want the reminders? Turn off **Reminders to Claude** in `/config`. `not tested` and the forecast still show.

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

## Running agents

```
2 agents running
  ● Explore · Find auth code  1m 12s · 34k
  ● general-purpose · Write the tests  40s · 12k
```

- **Right above the prompt**, under the task list, and only while agents run. Each row shows the agent's type, task, time and tokens.
- **The dot is the state:** it pulses orange while running, then turns green, or red if the agent failed. The row leaves after 5 seconds.
- **Open an agent:** press **ctrl+x tab**, then **tab** to a row and **enter**. Do the same again to go back.
- These rows replace Claude Code's own agent list under the prompt. To stop an agent, use `/tasks`.

## Running builds

```
1 build running
  ● webapp · npm run build  ━━━━━━━━━━━━  58%  42s · ~30s left
```

- **Right above the prompt**, over the agents, and only while a build runs. Builds under 3 seconds don't show.
- **The name** is the Xcode scheme, package or image being built, or else the folder.
- **The percent** comes from the build's own output (`[34/120]`, `58%`). When the output has none, it is estimated from the last time the same build ran, and marked `~`. The first time, the bar just moves.
- **At the end** the row says `built in 1m 12s` or `failed, exit 65 after 40s`, and leaves after 5 seconds.
- It knows npm, pnpm, yarn, bun, Xcode, Gradle, Maven, Unity, Cargo, Go, Swift, Flutter, .NET, Docker, CMake, Make and scripts named `build`.

## Status line

```
● ~/code/webapp on main ±2 ?1 ↑1
Opus 5.5 high · ctx ━━━━━━━━━━━━ 42% · 5h 23% (2h05m) · 7d 61% (3d4h) · mem 13/16G · $1.23
◌ Run the test suite 1m · npm run dev 40s
```

<img src="assets/status.svg" alt="The status line going from green to gold to red as the context fills up" width="860">

- **Folder and git:** changed `±`, untracked `?`, ahead `↑`, behind `↓`. The dot shows the fullest of your context and limits.
- **Model and usage:** context, 5-hour and 7-day limits with time to reset, memory colored by pressure, and the session's estimated cost.
- **Background commands:** title and running time, only while they run. Builds show above the prompt instead.

Percentages turn gold at 50% and red at 80%. Anything Claude Code doesn't report is left out.

## Coming from agy-tasks or glintline-statusline?

Plumrow replaces both. Remove them so they don't overlap:

```sh
claude plugin uninstall agy-tasks@agy-tasks
curl -fsSL https://raw.githubusercontent.com/yshaish1/glintline-statusline/main/install.sh | sh -s -- --uninstall
```

## Good to know

- It works in the terminal. The desktop app and VS Code panel keep their own look.
- It makes no network requests. Only the reminders use tokens: a few lines each, plus the work Claude does in response. It reads what Claude Code gives it, the session's transcript (for background commands), `git status` and your system's memory counters.
- Files changed by a shell command such as `sed` don't count as edits, and an unusual check command may not be recognized.
- A build piped into `tail` hides its output until the end, so its percent is an estimate. The live output is read from a file Claude Code doesn't document; if that changes, estimates remain.
- A background command you stop yourself in `/tasks` leaves no mark in the transcript, so its title can stay until you resume or start a session. Monitors and workflows aren't shown.
- On older Claude Code versions, [glintline-statusline](https://github.com/yshaish1/glintline-statusline) gives you the status line alone. It is archived and gets no updates, but still installs.

## Contributing

| | |
| --- | --- |
| `hooks/tasks.tsx` | the task lines |
| `hooks/agents.tsx` | the running agents above the prompt |
| `hooks/builds.tsx`, `hooks/progress.ts` | the running builds above the prompt: the first draws, the second knows builds and reads their progress |
| `hooks/smart.tsx`, `hooks/checks.ts` | the proof check and loop breaker: the first acts, the second decides what counts |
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
