import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { PAL, plural } from './tasks'
import type { AgentLine } from '../types'

// The band above the prompt: one row per agent, only while agents run.
const agents = atom({ plugin: 'plumrow', key: 'agents' } as const, { now: 0, rows: [] } as { now: number; rows: AgentLine[] })

const MAX_ROWS = 4
const LINGER = 5000 // how long a finished agent stays
const ACTIVE = new Set(['pending', 'running', 'waiting'])
export const PULSE = ['#e8a23d', '#8a6228'] as const // the running dot, bright and dim

export function age(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`
}

const tokens = (n: number): string => (n < 1000 ? '' : n < 1e6 ? `${Math.round(n / 1000)}k` : `${(n / 1e6).toFixed(1)}M`)
export const cut = (s: string, n: number): string => (s.length <= n ? s : n < 1 ? '' : `${s.slice(0, n - 1)}…`)

// Run every second by the session.start hook in status.tsx: a plugin gets only one.
export async function look($: EngineInterface) {
  const [list, now, before] = await Promise.all([$.agent.list(), $.clock.now(), read($, agents)])
  const rows: AgentLine[] = []
  for (const a of list) {
    const isActive = ACTIVE.has(a.status)
    const old = before.rows.find(r => r.id === a.id)
    if (!isActive && !old) continue // ended before we saw it, or already gone
    const end = isActive ? undefined : (old?.end ?? now)
    if (end !== undefined && now - end >= LINGER) continue
    rows.push({
      id: a.id,
      type: a.type,
      task: a.description.replace(/\s+/g, ' ').trim(),
      state: isActive ? 'running' : a.status === 'failed' ? 'failed' : a.status === 'killed' ? 'stopped' : 'done',
      start: a.startTime,
      end,
      tokens: a.tokenCount,
    })
  }
  if (rows.length || before.rows.length) await update($, agents, () => ({ now, rows }))
}

export const agentsBand: Register = on => {
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.hasSurvey) return next(e)
    const { now, rows } = await read($, agents)
    if (rows.length === 0) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const running = rows.filter(r => r.state === 'running').length
    const dot = { running: PULSE[Math.floor(now / 1000) % 2]!, done: PAL.green, failed: PAL.red, stopped: PAL.dim }
    // running agents first, so a finished one never pushes them out
    const shown = [...rows].sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running')).slice(0, MAX_ROWS)
    const width = e.props.bodyColumns
    return (
      <Box flexDirection="column">
        <Text>
          <Text bold color={PAL.purple}>{String(running || rows.length)}</Text>
          <Text color={PAL.dim}>{` ${plural(running || rows.length, 'agent', 'agents').replace(/^\d+ /, '')} ${running ? 'running' : 'finished'}`}</Text>
        </Text>
        {shown.map(r => {
          const time = age((r.end ?? now) - r.start)
          const used = width >= 60 ? tokens(r.tokens) : ''
          const tail = used ? `${time} · ${used}` : time
          const type = width >= 45 ? cut(r.type, 24) : ''
          const task = cut(r.task, width - 6 - tail.length - (type ? type.length + 3 : 0))
          return (
            <Box key={r.id} flexDirection="row">
              <Text color={dot[r.state]}>{'  ● '}</Text>
              <Button key={`open-${r.id}`} plain onPress={() => $.ui.view(e.props.view.agentId === r.id ? {} : { agentId: r.id })}>
                <Text bold color={PAL.purple}>{type}</Text>
                <Text color={PAL.dim}>{type ? ' · ' : ''}</Text>
                <Text color={PAL.text}>{task}</Text>
                <Text color={PAL.dim}>{`  ${tail}`}</Text>
              </Button>
            </Box>
          )
        })}
        {rows.length > MAX_ROWS ? <Text color={PAL.dim}>{`    +${rows.length - MAX_ROWS} more`}</Text> : ''}
        {await next(e)}
      </Box>
    )
  })

  // Claude Code's own list under the prompt would show the same agents again.
  on('ui.render', { component: 'AgentRow' }, ($, e, next) =>
    e.surface === 'terminal' && ACTIVE.has(e.props.status)
      ? next({ ...e, props: { ...e.props, isHidden: true } })
      : next(e))
}
