# Changelog

## 1.3.1 - 2026-12-23

- Your prompts no longer show the `<pasted_content>` tags around pasted text.

## 1.3.0 - 2026-12-23

- Running builds show above the prompt, with name, progress, time and time left. Background builds move there from the status line.

## 1.2.0 - 2026-12-23

- Running agents show above the prompt, with type, task, time and tokens. They replace Claude Code's own agent list under the prompt.
- The status line's last line now shows background commands only.

## 1.1.0 - 2026-12-21

- Proof check: a turn that changed code without a passing check ends with "not tested", and Claude is asked once to run your project's check.
- Loop breaker: when a command fails 3 times with the same error, Claude is told to stop retrying and rethink.
- Limit forecast: the 5-hour and 7-day limits show when they will run out, if that is before they reset.
- A "Reminders to Claude" setting turns the first two reminders off.

## 1.0.0 - 2026-12-21

First version: agy-tasks 0.4.2 and glintline-statusline 1.1.0 as one plugin.

- Compact task lines, live timers, step progress and turn summaries.
- Status line with folder, git, model, context, limits, memory, cost and background tasks. It no longer needs a `statusLine` setting.
- The Plumrow theme.
