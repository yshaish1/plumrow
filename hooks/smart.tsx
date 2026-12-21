import type { EngineInterface, Register } from 'claude-code'

import { checkIn, counts, isCode, projectCheck, sameCommand, sameError } from './checks'

// Module variables: a plugin reload forgets them, so it can only miss a reminder, never invent one.
let edited = new Set<string>() // code files changed since the last passing check
let editedNow = false // code changed in this turn
let isReminded = false
let lastCheck = ''
const failures = new Map<string, { error: string; n: number }>()

/** This turn changed code, and no check has passed since. */
export const isUntested = (): boolean => editedNow && edited.size > 0

export function newTurn() {
  editedNow = isReminded = false
}

async function findCheck($: EngineInterface): Promise<string> {
  if (lastCheck) return lastCheck
  const root = await $.session.root()
  const names = new Set((await $.fs.list(root)).map(one => one.name))
  const files: Record<string, string> = {}
  for (const name of ['package.json', 'Makefile', 'pyproject.toml']) {
    if (names.has(name)) files[name] = String(await $.fs.read(`${root}/${name}`))
  }
  if (names.has('tests') && (await $.fs.list(`${root}/tests`)).some(one => /^test.*\.py$/.test(one.name))) names.add('tests/*.py')
  return projectCheck(names, files)
}

export const smart: Register = (on, options) => {
  const canRemind = options.reminders !== false

  on('tool.call', { tool: ['Edit', 'Write', 'NotebookEdit', 'Bash'] }, async ($, e, next) => {
    const r = await next(e)
    if ('deny' in r && r.deny !== undefined) return r

    if (e.tool === 'Edit' || e.tool === 'Write' || e.tool === 'NotebookEdit') {
      const path = e.tool === 'NotebookEdit' ? e.notebook_path : e.file_path
      if (!r.isError && isCode(path, await $.session.root())) {
        edited.add(path)
        editedNow = true
      }
      return r
    }
    if (e.tool !== 'Bash') return r

    const text = r.text ?? ''
    const check = checkIn(e.command)
    // "1 failed" counts only in a check's own output: `cat test.js` may print those words too
    const failed = r.isError ? /exit code [1-9]/i.test(text) : check !== '' && counts(text).failed !== ''
    if (check) lastCheck = check
    const isBackground = !r.isError && !!(r.result as { backgroundTaskId?: string } | undefined)?.backgroundTaskId
    if (check && !failed && !r.isError && !isBackground) edited = new Set()

    const key = `${e.agentId ?? ''} ${sameCommand(e.command)}`
    if (!failed) {
      failures.delete(key)
      return r
    }
    const error = sameError(text)
    const before = failures.get(key)
    const n = before?.error === error ? before.n + 1 : 1
    failures.delete(key) // to the end: the newest 50 stay
    failures.set(key, { error, n })
    if (failures.size > 50) failures.delete(failures.keys().next().value!)
    if (!canRemind || n % 3 !== 0) return r

    $.ui.toast(`Same error ${n} times: asked Claude to rethink`)
    return {
      ...r,
      context: [...(r.context ?? []),
        `This command has now failed ${n} times with the same error, so what you are trying does not touch the cause. ` +
        'Stop retrying. Read the full error again, name the assumption behind your last attempts, and check that assumption ' +
        'directly before you change anything else. If you are blocked, tell the user what you found.'],
    }
  }).catch(($, e, next) => next(e))

  on('classic.Stop', async ($, e, next) => {
    const r = await next(e)
    if (!canRemind || isReminded || !isUntested() || e.stop_hook_active || r.block || r.preventContinuation) return r
    if (e.permission_mode === 'plan' || e.background_tasks?.length) return r
    const check = await findCheck($)
    if (!check) return r
    isReminded = true
    $.ui.toast(`Not tested: asked Claude to run ${check}`)
    const files = [...edited].map(path => path.split('/').pop()).slice(0, 5).join(', ')
    return {
      ...r,
      block: `You changed code (${files}) and no check has passed since. Run the check that fits, for example \`${check}\`, ` +
        'and fix what it finds. If no check applies here, say so in one line and finish.',
    }
  }).catch(($, e, next) => next(e))
}
