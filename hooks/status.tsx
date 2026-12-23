import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { look } from './agents'
import { buildTasks, lookBuilds } from './builds'

// The status line: statusline.py draws it, from the same JSON a `statusLine` command gets.
const line = atom({ plugin: 'plumrow', key: 'status' } as const, '')
const effort = atom({ plugin: 'plumrow', key: 'effort' } as const, '')

// "claude-opus-5-5[1m]" -> "Opus 5.5"
function modelName(id: string): string {
  const m = id.match(/(?:^|\.|\/)claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/)
  return m ? `${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : id
}

let columns = 120
let isDrawing = false
let hasFailed = false

async function draw($: EngineInterface) {
  if (isDrawing) return // a slow run: skip this tick
  isDrawing = true
  try {
    const [{ context, rateLimits, cost }, info, cwd, model, env] = await Promise.all([
      $.session.usage(), $.session.info(), $.session.cwd(), $.session.model(), $.process.hookEnv(),
    ])
    const limits = Object.fromEntries(rateLimits.map(r => [
      r.kind, { used_percentage: r.percentUsed, resets_at: r.resetsAt ? Date.parse(r.resetsAt) / 1000 : undefined },
    ]))
    const input = {
      cwd,
      transcript_path: info.transcriptPath,
      model: { display_name: modelName(model) },
      effort: { level: (await read($, effort)) || undefined },
      context_window: { used_percentage: context.percent, context_window_size: context.window, total_input_tokens: context.tokens },
      rate_limits: limits,
      cost: { total_cost_usd: cost?.usd },
      build_tasks: buildTasks(),
    }
    const run = await $.process.run(['python3', `${env.CLAUDE_PLUGIN_ROOT}/statusline.py`], {
      cwd, stdin: JSON.stringify(input), env: { COLUMNS: String(columns) }, timeoutMs: 5000,
    })
    if (run.exitCode !== 0) throw new Error(run.stderr)
    const text = run.stdout.trimEnd()
    if (text && text !== (await read($, line))) await update($, line, () => text)
  } finally {
    isDrawing = false
  }
}

export const status: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    if (e.surface === 'terminal') {
      $.clock.every(1000, () => look($).catch(() => {}))
      $.clock.every(1000, () => lookBuilds($).catch(() => {}))
      $.clock.every(1000, () => draw($).catch(() => {
        if (!hasFailed) $.ui.log('plumrow: the status line needs Python 3.8 or newer (python3).')
        hasFailed = true
      }))
    }
    return started
  })

  // The effort level is only told per request.
  on('turn.step', async function* ($, e, next) {
    const level = String(e.effort ?? '')
    if (!e.agentId && level !== (await read($, effort))) await update($, effort, () => level)
    return yield* next(e)
  })

  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    columns = e.props.columns
    const text = await read($, line)
    return next(text ? { ...e, props: { ...e.props, text } } : e)
  })
}
