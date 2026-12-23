import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { counts } from './checks'
import { isUntested, newTurn } from './smart'
import type { Attached, Draft, Step, Timing, TurnSummary } from '../types'

// ---------- state ----------

const times = atom({ plugin: 'plumrow', key: 'times' } as const, {} as Record<string, Timing>)
const now = atom({ plugin: 'plumrow', key: 'now' } as const, 0)
const turns = atom({ plugin: 'plumrow', key: 'turns' } as const, [] as TurnSummary[])
const steps = atom({ plugin: 'plumrow', key: 'steps' } as const, [] as Step[])
const attached = atom({ plugin: 'plumrow', key: 'attached' } as const, [] as Attached[])

// "[Image #3]" style tags the prompt box puts in the text for pasted items.
const TAG = /\[(?:Image|Pasted image|File|Document|PDF|Audio) #\d+\]/gi
// The tags Claude Code puts around pasted text: <pasted_content id="c758"> … </pasted_content id="c758">
const PASTE = /<\/?pasted_content(?: id="[^"]*")?>/g
const promptKey = (text: string): string => text.replace(TAG, ' ').replace(/\s+/g, ' ').trim()
const MENTION = /(?:^|\s)@[^\s]+/g
const draft = atom({ plugin: 'plumrow', key: 'draft' } as const, { images: 0, docs: 0, files: 0 } as Draft)

const tagNames = atom({ plugin: 'plumrow', key: 'tagNames' } as const, {} as Record<string, string>)

// "123456789012345678901.jpg" → "1234567890123456...jpg"
function shortName(name: string): string {
  const base = name.split('/').pop() ?? name
  const dot = base.lastIndexOf('.')
  const stem = dot > 0 ? base.slice(0, dot) : base
  const ext = dot > 0 ? base.slice(dot + 1) : ''
  if (stem.length <= 16) return base
  return `${stem.slice(0, 16)}...${ext}`
}
const tagNum = (tag: string): string => tag.match(/#(\d+)/)?.[1] ?? ''
// File paths a drop pastes in: /a/b/c.png, '/a b/c.png', /a\ b/c.png
const PATHS = /'(\/[^']+)'|"(\/[^"]+)"|((?:\/|~\/)(?:[^\s\\]|\\.)+)/g
function pathsIn(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(PATHS)) {
    const raw = (m[1] ?? m[2] ?? m[3] ?? '').replace(/\\(.)/g, '$1')
    if (/\.[a-z0-9]{2,5}$/i.test(raw)) out.push(raw)
  }
  return out
}

// Count what a draft carries.
function draftOf(text: string): Draft {
  let images = 0
  let docs = 0
  for (const m of text.match(TAG) ?? []) {
    if (/image/i.test(m)) images++
    else docs++
  }
  return { images, docs, files: (text.match(MENTION) ?? []).length }
}

// Paint each [Image #N] tag in the prompt box as a filled chip: " 📎 [Image #6] ".
type Chip = { start: number; end: number; color?: string; backgroundColor?: string; bold?: boolean; virtualText?: string }
const CHIP_BG = '#22344a'
function chips(text: string, names: Record<string, string> = {}): Chip[] {
  const out: Chip[] = []
  for (const m of text.matchAll(TAG)) {
    const start = m.index ?? 0
    const end = start + m[0].length
    const name = names[tagNum(m[0])]
    out.push({ start, end: start, virtualText: name ? ` 📎 ${shortName(name)} ` : ' 📎 ', color: '#6cb6ff', backgroundColor: CHIP_BG })
    out.push({ start, end, color: '#6cb6ff', backgroundColor: CHIP_BG, bold: true })
    out.push({ start: end, end, virtualText: ' ', backgroundColor: CHIP_BG })
  }
  return out
}

// A paste lands in the box a moment after the hook hears it: paint once it reads back, retrying briefly.
async function paintBox($: EngineInterface, tries = 6) {
  for (let i = 0; i < tries; i++) {
    const box = await $.prompt.read()
    const mine = chips(box.text, await read($, tagNames))
    const r = await $.prompt.paint({ text: box.text, decorations: mine })
    if (r.isPainted) return
    await $.clock.sleep(40)
  }
}

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const STEP_TOOLS = new Set(['TaskCreate', 'TaskUpdate', 'TodoWrite'])
const STATUS = (v: unknown): Step['status'] =>
  v === 'in_progress' || v === 'completed' ? v : 'pending'

// ---------- classification ----------

type Call = {
  tool_use_id?: string
  tool: string
  input: unknown
  isRunning: boolean
  isErrored: boolean
  isInterrupted: boolean
  output?: unknown
}

type Kind = 'files' | 'search' | 'commands' | 'fetch' | 'edits' | 'agents' | 'mcp' | 'other'

const PAST: Record<Kind, string> = {
  files: 'Explored', search: 'Explored', commands: 'Ran', fetch: 'Fetched',
  edits: 'Edited', agents: 'Delegated', mcp: 'Used', other: 'Used',
}
const NOW: Record<Kind, string> = {
  files: 'Reading', search: 'Searching', commands: 'Running', fetch: 'Fetching',
  edits: 'Editing', agents: 'Delegating', mcp: 'Using', other: 'Using',
}
const NOUN: Record<Kind, [string, string]> = {
  files: ['file', 'files'], search: ['search', 'searches'], commands: ['command', 'commands'],
  fetch: ['page', 'pages'], edits: ['file', 'files'], agents: ['agent', 'agents'],
  mcp: ['call', 'calls'], other: ['tool', 'tools'],
}
// The verb's color, by kind.
// One fixed palette, so every theme and terminal shows the same colors.
export const PAL = {
  green: '#4ec97a',  // done dot, "Ran"
  gold: '#d7ba7d',   // "Explored", current step
  orange: '#e8a23d', // running dot
  red: '#f14c4c',    // failed dot
  coral: '#d97757',  // "Edited", steps line
  blue: '#6cb6ff',   // "Used", "Fetched"
  purple: '#9d8cff', // your prompt, "Delegated"
  text: '#e6e6e6',   // counts, pending steps
  dim: '#8b8b8b',    // details, timings, done steps
  rule: '#3a3b44',   // the line above each of your prompts
} as const

const HUE: Record<Kind, string> = {
  files: PAL.gold, search: PAL.gold, commands: PAL.green, fetch: PAL.blue,
  edits: PAL.coral, agents: PAL.purple, mcp: PAL.blue, other: PAL.blue,
}

// Rows drawn as one compact line; their result block is hidden (errors still show).
const HIDE_RESULT = new Set(['Bash', 'Read', 'Glob', 'Grep', 'LS', 'WebSearch', 'WebFetch'])
const COMPACT_ROW = new Set([...HIDE_RESULT, 'Edit', 'Write', 'NotebookEdit', 'Agent', 'Task'])
for (const t of ['TaskCreate', 'TaskUpdate', 'TodoWrite']) HIDE_RESULT.add(t)

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
const field = (v: unknown, key: string): string => str(obj(v)[key])
const base = (p: string): string => {
  const parts = p.split('/').filter(Boolean)
  return parts.length > 1 ? parts.slice(-2).join('/') : p
}
const clip = (s: string, n = 40): string => {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length > n ? one.slice(0, n - 3) + '...' : one
}

const isMcp = (tool: string): boolean => tool.startsWith('mcp__')
// mcp__claude_ai_Gmail__search_threads → ["Gmail", "search_threads"]
function mcpParts(tool: string): [string, string] {
  const rest = tool.slice(5)
  const at = rest.indexOf('__')
  const server = at < 0 ? rest : rest.slice(0, at)
  const name = at < 0 ? '' : rest.slice(at + 2)
  const pretty = server.replace(/^claude_ai_/, '').replace(/^plugin_[^_]+_/, '').replace(/[_-]+/g, ' ').trim()
  return [pretty.charAt(0).toUpperCase() + pretty.slice(1), name]
}

function classify(c: Call): { kind: Kind; label: string; group: string } {
  const i = c.input
  if (isMcp(c.tool)) {
    const [server, name] = mcpParts(c.tool)
    return { kind: 'mcp', label: name, group: `mcp:${server}` }
  }
  const g = (kind: Kind, label: string) => ({ kind, label, group: kind })
  switch (c.tool) {
    case 'Read':
      return g('files', base(field(i, 'file_path')))
    case 'Glob':
    case 'LS':
      return g('files', field(i, 'pattern') || base(field(i, 'path')))
    case 'Grep':
      return g('search', clip(field(i, 'pattern')))
    case 'WebSearch':
      return g('search', clip(field(i, 'query'), 60))
    case 'Bash':
      return g('commands', clip(field(i, 'command')))
    case 'WebFetch': {
      const u = field(i, 'url')
      return g('fetch', u.match(/^https?:\/\/([^/]+)/)?.[1] ?? clip(u))
    }
    case 'Edit':
    case 'Write':
    case 'NotebookEdit':
      return g('edits', base(field(i, 'file_path') || field(i, 'notebook_path')))
    case 'Agent':
    case 'Task': {
      const type = field(i, 'subagent_type') || 'agent'
      return g('agents', `${type}: ${clip(field(i, 'description'), 50)}`)
    }
    default:
      return g('other', c.tool)
  }
}

// ---------- results ----------

function diffCount(patch: unknown): string {
  if (!Array.isArray(patch)) return ''
  let add = 0
  let del = 0
  for (const h of patch) {
    const lines = obj(h).lines
    if (!Array.isArray(lines)) continue
    for (const l of lines) {
      if (typeof l !== 'string') continue
      if (l.startsWith('+')) add++
      else if (l.startsWith('-')) del++
    }
  }
  return add || del ? `+${add} −${del}` : ''
}

// A few words on what the call came to; '' when there is nothing worth saying.
function result(c: Call): string {
  if (c.isRunning) return ''
  if (c.isInterrupted) return 'interrupted'
  const o = c.output
  if (c.isErrored) {
    const code = str(o).match(/Exit code (\d+)/)?.[1]
    return code ? `exit ${code}` : 'failed'
  }
  switch (c.tool) {
    case 'Bash': {
      const out = `${field(o, 'stdout')}\n${field(o, 'stderr')}`
      const { passed, failed } = counts(out)
      if (passed) return failed ? `${passed} passed, ${failed} failed` : `${passed} passed`
      const lines = field(o, 'stdout').split('\n').filter(l => l.trim() !== '')
      if (lines.length === 0) return obj(o).backgroundTaskId ? 'in background' : 'ok'
      if (lines.length === 1 && lines[0]!.trim().length <= 24) return lines[0]!.trim()
      return `${lines.length} lines`
    }
    case 'Read': {
      const f = obj(obj(o).file)
      const type = field(o, 'type')
      if (type === 'text' && typeof f.numLines === 'number') return `${f.numLines} lines`
      if (type === 'pdf' || type === 'parts') return 'pdf'
      return type
    }
    case 'Edit':
      return diffCount(obj(o).structuredPatch)
    case 'Write': {
      if (field(o, 'type') === 'create') return `new, ${field(o, 'content').split('\n').length} lines`
      return diffCount(obj(o).structuredPatch)
    }
    case 'WebFetch': {
      const code = obj(o).code
      return typeof code === 'number' ? String(code) : ''
    }
    default:
      return ''
  }
}

// ---------- time ----------

function fmt(ms: number): string {
  if (ms < 0) ms = 0
  const s = ms / 1000
  if (s < 10) return `${s.toFixed(1)}s`
  if (s < 60) return `${Math.round(s)}s`
  return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`
}

function span(calls: ReadonlyArray<Call>, t: Record<string, Timing>, clock: number): string {
  let s = Infinity
  let e = 0
  for (const c of calls) {
    const x = c.tool_use_id ? t[c.tool_use_id] : undefined
    if (!x) return ''
    s = Math.min(s, x.s)
    e = Math.max(e, x.e ?? clock)
  }
  return s === Infinity || e === 0 ? '' : fmt(e - s)
}

// ---------- summarizing a group ----------

type Line = {
  key: string
  kind: Kind
  title: string // "Ran 3 commands", "Used Gmail", "Running"
  detail: string
  running: boolean
  failed: boolean
  time: string
}

function summarize(calls: ReadonlyArray<Call>, t: Record<string, Timing>, clock: number): Line[] {
  const order: string[] = []
  const groups = new Map<string, { kind: Kind; calls: Call[]; labels: Map<string, { n: number; res: string }> }>()
  for (const c of calls) {
    const { kind, label, group } = classify(c)
    let g = groups.get(group)
    if (!g) {
      g = { kind, calls: [], labels: new Map() }
      groups.set(group, g)
      order.push(group)
    }
    g.calls.push(c)
    const l = g.labels.get(label) ?? { n: 0, res: '' }
    l.n += 1
    const r = result(c)
    if (r) l.res = r
    g.labels.set(label, l)
  }
  return order.map(key => {
    const g = groups.get(key)!
    const kind = g.kind
    const n = g.calls.length
    const live = g.calls.find(c => c.isRunning)
    const failed = g.calls.some(c => c.isErrored || c.isInterrupted)
    const time = span(g.calls, t, clock)
    if (live) {
      const { label } = classify(live)
      const done = n - g.calls.filter(c => c.isRunning).length
      const lt = live.tool_use_id ? t[live.tool_use_id] : undefined
      return {
        key, kind, failed, running: true,
        title: kind === 'mcp' ? `${NOW.mcp} ${key.slice(4)}` : NOW[kind],
        detail: label + (done > 0 ? ` · ${done} done` : ''),
        time: lt ? fmt(clock - lt.s) : '',
      }
    }
    const showResult = kind === 'commands' || kind === 'edits' || kind === 'fetch' || n === 1
    const parts = [...g.labels.entries()].map(([label, l]) => {
      const res = showResult || /failed|exit|interrupted/.test(l.res) ? l.res : ''
      return `${label}${l.n > 1 ? ` ×${l.n}` : ''}${res ? ` → ${res}` : ''}`
    })
    const title =
      kind === 'mcp' ? `${PAST.mcp} ${key.slice(4)}`
      : kind === 'commands' && n === 1 ? PAST.commands
      : `${PAST[kind]} ${n} ${NOUN[kind][n === 1 ? 0 : 1]}`
    return { key, kind, title, failed, running: false, time, detail: parts.join(kind === 'commands' ? ' · ' : ', ') }
  })
}

// ---------- turn bookkeeping (module variables: a reload just skips the current turn's line) ----------

let turnStart = 0
let cur: TurnSummary = { ms: 0, files: 0, searches: 0, commands: 0, edits: 0, other: 0, failed: 0 }
let running = 0
let tick: { cancel: () => void } | null = null

function count(kind: Kind) {
  if (kind === 'files') cur.files++
  else if (kind === 'search') cur.searches++
  else if (kind === 'commands') cur.commands++
  else if (kind === 'edits') cur.edits++
  else cur.other++
}

export function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`
}

async function recordStep($: EngineInterface, tool: string, input: unknown, out: unknown) {
  if (tool === 'TodoWrite') {
    const todos = obj(input).todos
    if (!Array.isArray(todos)) return
    const list: Step[] = todos.map((t, i) => ({
      id: `todo-${i}`,
      subject: field(t, 'content'),
      active: field(t, 'activeForm'),
      status: STATUS(obj(t).status),
    }))
    await update($, steps, () => list)
    return
  }
  if (tool === 'TaskCreate') {
    const task = obj(obj(out).task)
    const id = str(task.id)
    if (!id) return
    const step: Step = {
      id,
      subject: str(task.subject) || field(input, 'subject'),
      active: field(input, 'activeForm'),
      status: 'pending',
    }
    await update($, steps, list => [...list.filter(x => x.id !== id), step])
    return
  }
  // TaskUpdate
  const id = field(input, 'taskId')
  const status = field(input, 'status')
  await update($, steps, list =>
    status === 'deleted'
      ? list.filter(x => x.id !== id)
      : list.map(x =>
          x.id !== id ? x : {
            ...x,
            subject: field(input, 'subject') || x.subject,
            active: field(input, 'activeForm') || x.active,
            status: status ? STATUS(status) : x.status,
          },
        ),
  )
}

export const tasks: Register = on => {
  // ----- in the prompt box, before sending: tags painted as 📎 chips, a count above the box -----
  on('prompt.edit', async ($, e, next) => {
    const r = await next(e)
    const before = new Set((e.text.match(TAG) ?? []).map(tagNum))
    const added = (r.text.match(TAG) ?? []).map(tagNum).filter(n => !before.has(n))
    const dropped = pathsIn(e.inputText)
    let names = await read($, tagNames)
    if (added.length > 0 && dropped.length > 0) {
      const learned: Record<string, string> = {}
      added.forEach((n, i) => {
        const path = dropped[i]
        if (path) learned[n] = path.split('/').pop() ?? path
      })
      names = { ...names, ...learned }
      await update($, tagNames, all => Object.fromEntries(Object.entries({ ...all, ...learned }).slice(-100)))
    }
    const d = draftOf(r.text)
    const was = await read($, draft)
    if (d.images !== was.images || d.docs !== was.docs || d.files !== was.files) await update($, draft, () => d)
    // One coat only: drop what an earlier paint() left (it outlives edits while this hook exists),
    // then hand the chips back with this edit's own answer.
    await $.prompt.paint({ decorations: [] })
    const mine = chips(r.text, names)
    return mine.length ? { ...r, decorations: [...(r.decorations ?? []), ...mine] } : r
  }).catch(($, e, next) => next(e))

  on('prompt.change', async ($, e, next) => {
    const r = await next(e)
    await update($, draft, () => draftOf(e.text))
    if ((e.text.match(TAG) ?? []).length > 0) $.clock.after(30, () => paintBox($))
    return r
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface !== 'terminal') return next(e)
    const d = await read($, draft)
    if (d.images + d.docs + d.files === 0) return next(e)
    const parts: string[] = []
    if (d.images) parts.push(plural(d.images, 'image', 'images'))
    if (d.docs) parts.push(plural(d.docs, 'document', 'documents'))
    if (d.files) parts.push(plural(d.files, 'file', 'files'))
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="row">
        <Text color={PAL.dim}>{'  ▸ '}</Text>
        <Text color={PAL.text}>📎 {parts.join(' · ')}</Text>
        <Text color={PAL.dim}>{'  attached'}</Text>
      </Box>
    )
  })

  // ----- remember what each prompt carried (images, documents, audio) -----
  on('prompt.submit', async ($, e, next) => {
    if (e.origin.kind === 'composer') await update($, draft, () => ({ images: 0, docs: 0, files: 0 }))
    const list = e.attachments ?? []
    if (list.length > 0 && e.origin.kind === 'composer') {
      let bytes = 0
      for (const a of list) {
        if (!a.id) continue
        const m = await $.prompt.media({ id: a.id })
        if (typeof m.size === 'number') bytes += m.size
      }
      const known = await read($, tagNames)
      const tagsInText = (e.text.match(TAG) ?? []).map(tagNum)
      const names = list
        .map((a, i) => a.filename || known[tagsInText[i] ?? ''] || '')
        .filter(Boolean)
        .map(shortName)
      const rec: Attached = {
        names,
        key: promptKey(e.text),
        images: list.filter(a => a.type === 'image').length,
        docs: list.filter(a => a.type === 'document').length,
        audio: list.filter(a => a.type === 'audio').length,
        bytes,
      }
      await update($, attached, all => [...all, rec].slice(-50))
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  // ----- under the prompt: "▸ 📎 1 image (111 KB) · 2 files" -----
  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const p = e.props
    if (e.surface !== 'terminal') return next(e)
    if (p.origin.kind !== 'composer') return next(e)
    const key = promptKey(p.text)
    const all = await read($, attached)
    let rec: Attached | undefined
    for (let i = all.length - 1; i >= 0; i--) if (all[i]!.key === key) { rec = all[i]; break }
    const tags = (p.text.match(TAG) ?? []).length
    const files = (p.text.match(MENTION) ?? []).length
    const images = rec ? rec.images : tags
    const docs = rec ? rec.docs : 0
    const audio = rec ? rec.audio : 0
    const shown = p.text.replace(TAG, '').replace(PASTE, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim() || p.text
    const { Box, Text } = $.ui.resolve(e)
    // A blank line and a faint rule set each new prompt apart from the turn before it.
    const width = Math.max(10, Math.min(120, (e.viewport?.columns ?? 80) - 2))
    const prompt = (
      <Box flexDirection="column">
        <Text>{' '}</Text>
        <Text color={PAL.rule}>{'─'.repeat(width)}</Text>
        <Box flexDirection="row">
          <Text bold color={PAL.purple}>{'> '}</Text>
          <Text bold color={PAL.purple}>{shown}</Text>
        </Box>
      </Box>
    )
    if (images + docs + audio + files === 0) return prompt

    const parts: string[] = []
    if (images) parts.push(plural(images, 'image', 'images'))
    if (docs) parts.push(plural(docs, 'document', 'documents'))
    if (audio) parts.push(plural(audio, 'audio clip', 'audio clips'))
    const media = parts.join(', ') + (rec && rec.bytes ? ` (${size(rec.bytes)})` : '')
    const label = [media, files ? plural(files, 'file', 'files') : ''].filter(Boolean).join(' · ')

    return (
      <Box flexDirection="column">
        {prompt}
        <Box flexDirection="row">
          <Text color={PAL.dim}>{'  ▸ '}</Text>
          <Text color={PAL.text} wrap="truncate-end">
            📎 {label}
            {rec && rec.names && rec.names.length ? <Text color={PAL.blue}>{`  ${rec.names.join(' · ')}`}</Text> : ''}
          </Text>
        </Box>
      </Box>
    )
  })

  // ----- timing and counting every tool call -----
  on('tool.call', async ($, e, next) => {
    const id = e.tool_use_id
    const main = !('agentId' in e && e.agentId)
    if (main) count(classify({ tool: e.tool, input: e, isRunning: true, isErrored: false, isInterrupted: false }).kind)
    if (!id) return next(e)

    const s = await $.clock.now()
    await update($, times, t => ({ ...t, [id]: { s } }))
    running++
    if (!tick) {
      await update($, now, () => s)
      tick = await $.clock.every(1000, async () => {
        const n = await $.clock.now()
        await update($, now, () => n)
      })
    }
    try {
      const r = await next(e)
      if (main && ('deny' in r || r.isError)) cur.failed++
      if (STEP_TOOLS.has(e.tool) && !('deny' in r) && !r.isError) await recordStep($, e.tool, e, r.result)
      return r
    } finally {
      const end = await $.clock.now()
      await update($, times, t => {
        // keep the newest 300 entries
        const entries = Object.entries({ ...t, [id]: { s, e: end } })
        return Object.fromEntries(entries.slice(-300))
      })
      running = Math.max(0, running - 1)
      if (running === 0 && tick) {
        tick.cancel()
        tick = null
      }
    }
  }).catch(($, e, next) => next(e))

  on('turn.start', async ($, e, next) => {
    if (!e.agentId) {
      newTurn()
      turnStart = await $.clock.now()
      cur = { ms: 0, files: 0, searches: 0, commands: 0, edits: 0, other: 0, failed: 0 }
      await update($, steps, list => (list.length && list.every(x => x.status === 'completed') ? [] : list))
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (!e.agentId && turnStart) {
      const done: TurnSummary = { ...cur, ms: (await $.clock.now()) - turnStart, isUntested: isUntested() }
      await update($, turns, list => [...list, done].slice(-50))
    }
    return next(e)
  })

  // ----- a folded run of tool calls → one line per kind -----
  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.isExpanded || e.props.calls.length === 0) {
      return next(e)
    }
    const anyRunning = e.props.calls.some(c => c.isRunning)
    const t = await read($, times)
    const clock = anyRunning ? await read($, now) : 0
    const { Box, Text } = $.ui.resolve(e)
    const lines = summarize(e.props.calls, t, clock)
    return (
      <Box flexDirection="column">
        {lines.map(l => (
          <Box key={l.key} flexDirection="row">
            <Text color={l.running ? PAL.orange : l.failed ? PAL.red : PAL.green}>● </Text>
            <Text color={PAL.text} wrap="truncate-end">
              <Text bold color={HUE[l.kind]}>{l.title}</Text>
              {' '}
              <Text color={PAL.dim}>({l.detail})</Text>
              {l.time ? <Text color={PAL.dim}>{` ${l.time}`}</Text> : ''}
            </Text>
          </Box>
        ))}
      </Box>
    )
  })

  // ----- a standalone row → one compact line -----
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const p = e.props
    if (e.surface !== 'terminal' || p.isExpanded !== false || !(COMPACT_ROW.has(p.tool) || STEP_TOOLS.has(p.tool) || isMcp(p.tool))) {
      return next(e)
    }
    if (STEP_TOOLS.has(p.tool)) {
      const { Box, Text } = $.ui.resolve(e)
      const i = obj(p.input)
      const status = str(i.status)
      const what =
        p.tool === 'TodoWrite' ? `Planned ${Array.isArray(i.todos) ? i.todos.length : ''} steps`
        : p.tool === 'TaskCreate' ? 'Added step'
        : status === 'completed' ? 'Finished step'
        : status === 'in_progress' ? 'Started step'
        : status === 'deleted' ? 'Removed step'
        : 'Updated step'
      const subject = p.tool === 'TaskUpdate' ? str(i.subject) || `#${str(i.taskId)}` : str(i.subject)
      return (
        <Box flexDirection="row">
          <Text color={p.isErrored ? PAL.red : status === 'completed' ? PAL.green : PAL.orange}>● </Text>
          <Text wrap="truncate-end">
            <Text bold color={PAL.coral}>{what}</Text>
            {subject ? <Text color={PAL.dim}>{` (${clip(subject, 60)})`}</Text> : ''}
          </Text>
        </Box>
      )
    }
    const t = await read($, times)
    const clock = p.isRunning ? await read($, now) : 0
    const { Box, Text } = $.ui.resolve(e)
    const c = classify(p)
    const failed = p.isErrored || p.isInterrupted
    const x = t[p.tool_use_id]
    const time = x ? fmt((x.e ?? (clock || x.s)) - x.s) : ''
    const res = result(p)
    const title =
      c.kind === 'mcp' ? `${p.isRunning ? NOW.mcp : PAST.mcp} ${c.group.slice(4)}`
      : p.isRunning ? NOW[c.kind] : PAST[c.kind]
    return (
      <Box flexDirection="row">
        <Text color={p.isRunning ? PAL.orange : failed ? PAL.red : PAL.green}>● </Text>
        <Text wrap="truncate-end">
          <Text bold color={HUE[c.kind]}>{title}</Text>
          {' '}
          <Text color={PAL.dim}>
            ({c.label}{res ? ` → ${res}` : ''}){time ? ` ${time}` : ''}
            {!p.isRunning && HIDE_RESULT.has(p.tool) ? ' (ctrl+o to expand)' : ''}
          </Text>
        </Text>
      </Box>
    )
  })

  // ----- hide the result under compact read/command/search/MCP rows (errors still show) -----
  on('ui.render', { component: 'ToolResult' }, ($, e, next) => {
    const p = e.props
    if (e.surface !== 'terminal' || p.isExpanded !== false || p.isErrored || !(HIDE_RESULT.has(p.tool) || isMcp(p.tool))) {
      return next(e)
    }
    const { Box } = $.ui.resolve(e)
    return <Box />
  })

  // ----- end of turn: "● Done in 12s · 3 files · 4 commands · 1 failed" -----
  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    const p = e.props
    if (e.surface !== 'terminal' || p.isExpanded || p.waitingFor) return next(e)
    const list = await read($, turns)
    let best: TurnSummary | undefined
    for (const s of list) {
      if (Math.abs(s.ms - p.durationMs) < 1500 && (!best || Math.abs(s.ms - p.durationMs) < Math.abs(best.ms - p.durationMs))) best = s
    }
    if (!best) return next(e)
    const bits: string[] = []
    if (best.files) bits.push(plural(best.files, 'file', 'files'))
    if (best.searches) bits.push(plural(best.searches, 'search', 'searches'))
    if (best.commands) bits.push(plural(best.commands, 'command', 'commands'))
    if (best.edits) bits.push(plural(best.edits, 'edit', 'edits'))
    if (best.other) bits.push(plural(best.other, 'other tool', 'other tools'))
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="row">
        <Text color={best.failed ? PAL.orange : PAL.green}>● </Text>
        <Text>
          <Text bold color={PAL.text}>Done in {fmt(p.durationMs)}</Text>
          <Text color={PAL.dim}>
            {bits.length ? ` · ${bits.join(' · ')}` : ''}
            {best.failed ? ` · ${best.failed} failed` : ''}
          </Text>
          {best.isUntested ? <Text color={PAL.gold}> · not tested</Text> : ''}
        </Text>
      </Box>
    )
  })

  // ----- spinner says what it's doing -----
  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    const list = e.surface === 'terminal' ? await read($, steps) : []
    const current = list.find(x => x.status === 'in_progress')
    // the engine draws the in-progress task over `word`, so the count goes in `message`
    const isTask = !!current && (e.props.message === current.active || e.props.message === current.subject)
    if (e.props.message && !isTask) return next(e)
    const doing =
      e.props.mode === 'tool-use' ? 'Running command'
      : e.props.mode === 'thinking' ? 'Thinking'
      : e.props.mode === 'tool-input' ? 'Preparing'
      : e.props.word
    if (list.length === 0) return next({ ...e, props: { ...e.props, word: doing } })
    const done = list.filter(x => x.status === 'completed').length
    const text = `${done}/${list.length} steps · ${e.props.message || current?.active || current?.subject || doing}`
    return next({ ...e, props: { ...e.props, message: text } })
  })
}
