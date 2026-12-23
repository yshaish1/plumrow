import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { age, cut, PULSE } from './agents'
import { buildIn, percentIn, saysFailed } from './progress'
import { PAL, plural } from './tasks'
import type { BuildLine } from '../types'

// The band above the prompt: one row per build, only while builds run.
const builds = atom({ plugin: 'plumrow', key: 'builds' } as const, { now: 0, rows: [] } as { now: number; rows: BuildLine[] })

const MAX_ROWS = 3
const WAIT = 3000 // a quicker build is never shown
const LINGER = 5000 // how long a finished build stays
const CELLS = 12

type Running = BuildLine & {
  key: string
  before: Set<string> // the output files that were there when it started
  file?: string
  task?: string // the background task's id
  seen: number // how much of the transcript was searched for the task's end
}

// Module variables: a plugin reload forgets the running builds, and they leave the band.
const live = new Map<string, Running>()
let folder = '' // where Claude Code writes the output of running commands
let isLooking = false

async function outputs($: EngineInterface): Promise<string[]> {
  if (!folder) return []
  return (await $.fs.list(folder)).filter(one => one.kind === 'file' && one.name.endsWith('.output')).map(one => one.name)
}

// Not a documented place: when it isn't there, the bar uses the last build's time.
async function findFolder($: EngineInterface) {
  if (folder) return
  const session = (await $.session.info()).transcriptPath.match(/([^/]+)\.jsonl$/)?.[1]
  if (!session) return
  const run = await $.process.run(
    ['sh', '-c', 'ls -d "${CLAUDE_CODE_TMPDIR:-/tmp}/claude-$(id -u)"/*/"$1"/tasks | head -1', 'sh', session], { timeoutMs: 2000 })
  folder = run.stdout.trim()
}

async function tail($: EngineInterface, file: string): Promise<string> {
  const { size } = await $.fs.stat(file)
  return String(await $.fs.read(file, { offset: Math.max(0, size - 16384), length: 16384 }))
}

async function finish($: EngineInterface, b: Running, state: BuildLine['state'], code = '') {
  b.end = await $.clock.now()
  b.state = state
  b.code = code
  if (state !== 'done') return
  const times = ((await $.store.get('builds')) ?? {}) as Record<string, number>
  delete times[b.key] // to the end: the newest 100 stay
  times[b.key] = b.end - b.start
  await $.store.set('builds', Object.fromEntries(Object.entries(times).slice(-100)))
}

// A background build's end is told in the transcript only.
async function checkEnd($: EngineInterface, b: Running) {
  const path = (await $.session.info()).transcriptPath
  const { size } = await $.fs.stat(path)
  if (size <= b.seen) return
  const offset = Math.max(0, b.seen - 4096, size - 4_000_000) // overlap: a notice may have been half written
  const added = String(await $.fs.read(path, { offset, length: size - offset }))
  b.seen = size
  const note = added.match(new RegExp(`<task-id>${b.task}</task-id>.{0,1500}?<status>(\\w+)</status>(.{0,600})`))
  if (note) {
    const isBroken = note[1] === 'completed' && b.file ? saysFailed(await tail($, b.file).catch(() => '')) : false
    const code = note[2]!.match(/exit code (\d+)/)?.[1]
    await finish($, b, note[1] === 'completed' && !isBroken ? 'done' : note[1] === 'killed' ? 'stopped' : 'failed', code === '0' ? '' : code)
  } else if (added.includes(`Successfully stopped task: ${b.task}`)) await finish($, b, 'stopped')
}

/** The background builds in the band, for the status line to leave out. */
export const buildTasks = (): string[] => [...live.values()].flatMap(b => b.task ?? [])

// Run every second by the session.start hook in status.tsx: a plugin gets only one.
export async function lookBuilds($: EngineInterface) {
  if (isLooking) return
  isLooking = true
  try {
    const now = await $.clock.now()
    for (const [id, b] of live) {
      if (b.end !== undefined) {
        if (now - b.end >= LINGER) live.delete(id)
        continue
      }
      if (!b.file) {
        await findFolder($).catch(() => {})
        const taken = new Set([...live.values()].map(one => one.file))
        const added = (await outputs($).catch(() => [])).filter(name => !b.before.has(name) && !taken.has(`${folder}/${name}`))
        if (added.length === 1) b.file = `${folder}/${added[0]}` // more: can't tell which is the build's
      }
      if (b.file) b.percent = percentIn(await tail($, b.file).catch(() => '')) ?? b.percent
      if (b.task) await checkEnd($, b).catch(() => {})
    }
    const rows = [...live.values()].filter(b => (b.end ?? now) - b.start >= WAIT)
      .map(({ id, name, what, state, start, end, percent, last, code }): BuildLine =>
        JSON.parse(JSON.stringify({ id, name, what, state, start, end, percent, last, code })))
    if (rows.length || (await read($, builds)).rows.length) await update($, builds, () => ({ now, rows }))
  } finally {
    isLooking = false
  }
}

// The bar's filled cells, and the words after it.
function progress(b: BuildLine, now: number): { from: number; to: number; text: string } {
  const spent = now - b.start
  const isReal = b.percent !== undefined
  if (!isReal && !b.last) { // nothing to go by: a moving bar, and no number
    const at = Math.floor(now / 1000) % CELLS
    return { from: at, to: Math.min(CELLS, at + 3), text: age(spent) }
  }
  const percent = b.percent ?? Math.min(95, Math.floor((100 * spent) / b.last!))
  const left = b.last ? b.last - spent : 0
  return {
    from: 0,
    to: Math.round((CELLS * percent) / 100),
    text: `${isReal ? '' : '~'}${percent}%  ${age(spent)}${left > 0 ? ` · ~${age(left)} left` : ''}`,
  }
}

export const buildsBand: Register = on => {
  // tool.run, not tool.call: the time you take to allow the command doesn't count.
  on('tool.run', { tool: 'Bash' }, async ($, e, next) => {
    const build = buildIn(e.command, await $.session.cwd())
    if (!build) return next(e)
    await findFolder($).catch(() => {})
    const start = await $.clock.now()
    const id = e.tool_use_id ?? `${start}`
    const b: Running = {
      ...build, id, start, state: 'running', seen: 0,
      before: new Set(await outputs($).catch(() => [])),
      last: ((await $.store.get('builds').catch(() => undefined)) as Record<string, number> | undefined)?.[build.key],
    }
    live.set(id, b)
    try {
      const r = await next(e)
      const result = ('result' in r ? r.result : undefined) as
        { stdout?: string; stderr?: string; interrupted?: boolean; backgroundTaskId?: string; backgroundOutputPath?: string } | undefined
      if (result?.backgroundTaskId && !e.agentId) {
        b.task = result.backgroundTaskId
        b.file = result.backgroundOutputPath ?? b.file
      } else if (result?.backgroundTaskId || result?.interrupted) live.delete(id) // an agent's: its end isn't told here
      else {
        const text = 'deny' in r && r.deny !== undefined ? String(r.deny) : `${r.text ?? ''}\n${result?.stdout ?? ''}\n${result?.stderr ?? ''}`
        const hasFailed = ('deny' in r && r.deny !== undefined) || r.isError || saysFailed(text)
        await finish($, b, hasFailed ? 'failed' : 'done', hasFailed ? text.match(/exit code (\d+)/i)?.[1] : '').catch(() => {})
      }
      return r
    } catch (error) {
      live.delete(id)
      throw error
    }
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.hasSurvey) return next(e)
    const { now, rows } = await read($, builds)
    if (rows.length === 0) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const running = rows.filter(b => b.state === 'running').length
    const dot = { running: PULSE[Math.floor(now / 1000) % 2]!, done: PAL.green, failed: PAL.red, stopped: PAL.dim }
    const shown = [...rows].sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running')).slice(0, MAX_ROWS)
    const width = e.props.bodyColumns
    return (
      <Box flexDirection="column">
        <Text>
          <Text bold color={PAL.coral}>{String(running || rows.length)}</Text>
          <Text color={PAL.dim}>{` ${plural(running || rows.length, 'build', 'builds').replace(/^\d+ /, '')} ${running ? 'running' : 'finished'}`}</Text>
        </Text>
        {shown.map(b => {
          const time = age((b.end ?? now) - b.start)
          const { from, to, text } = progress(b, now)
          const isRunning = b.state === 'running'
          const tail = isRunning ? text
            : b.state === 'done' ? `built in ${time}`
            : b.state === 'failed' ? `failed${b.code ? `, exit ${b.code}` : ''} after ${time}`
            : `stopped after ${time}`
          const hasBar = isRunning && width >= 50
          const room = width - 6 - tail.length - (hasBar ? CELLS + 2 : 0)
          const name = cut(b.name, Math.min(30, room))
          const what = room - name.length >= 9 ? cut(b.what, room - name.length - 3) : ''
          return (
            <Box key={b.id} flexDirection="row">
              <Text color={dot[b.state]}>{'  ● '}</Text>
              <Text bold color={PAL.coral}>{name}</Text>
              <Text color={PAL.text}>{what ? ` · ${what}` : ''}</Text>
              <Text color={PAL.rule}>{hasBar ? `  ${'━'.repeat(from)}` : ''}</Text>
              <Text color={PAL.orange}>{hasBar ? '━'.repeat(to - from) : ''}</Text>
              <Text color={PAL.rule}>{hasBar ? '━'.repeat(CELLS - to) : ''}</Text>
              <Text color={b.state === 'failed' ? PAL.red : PAL.dim}>{`  ${tail}`}</Text>
            </Box>
          )
        })}
        {rows.length > MAX_ROWS ? <Text color={PAL.dim}>{`    +${rows.length - MAX_ROWS} more`}</Text> : ''}
        {await next(e)}
      </Box>
    )
  })
}
