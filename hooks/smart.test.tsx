import { expect, test } from 'claude-code/testing'

import { checkIn, isCode, projectCheck, sameCommand, sameError } from './checks'

const STOP = { stop_hook_active: false, background_tasks: [] }
const PACKAGE = JSON.stringify({ scripts: { test: 'vitest' } })

// The engine beneath: a project in /app, and Bash answering what `bash` holds.
function engine(on: any, project: Record<string, string> = { 'package.json': PACKAGE }) {
  const bash = { text: 'ok', isError: false }
  on('session.root', () => ({ value: '/app' }))
  on('fs.list', () => ({ value: Object.keys(project).map(name => ({ name, kind: 'file', size: 1, mtimeMs: 0 })) }))
  on('fs.read', (_: unknown, e: { path: string }) => ({ value: project[e.path.split('/').pop()!] }))
  on('ui.toast', () => ({ value: undefined }))
  on('clock.now', () => ({ value: 1000 }))
  on('clock.every', () => ({ value: undefined }))
  on('tool.call', (_: unknown, e: { tool: string }) =>
    e.tool === 'Bash'
      ? { result: { stdout: bash.text, stderr: '', interrupted: false }, text: bash.text, ...(bash.isError ? { isError: true } : {}) }
      : { result: {}, text: 'ok' })
  on('turn.start', (_: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
  on('classic.Stop', () => ({}))
  return bash
}
let id = 0
const turn = ($: any) => $.turn.start({ text: 'go', turnId: `t${++id}` })
const edit = ($: any, file_path = '/app/src/mix.ts') => $.tool.call({ tool: 'Edit', file_path, old_string: 'a', new_string: 'b' })
const run = ($: any, command = 'npm test') => $.tool.call({ tool: 'Bash', command })

test('untested code: one reminder a turn, naming the check', async ($, on) => {
  engine(on)
  await turn($)
  await edit($)
  const first = await $.classic.Stop(STOP)
  expect(first.block).toContain('mix.ts')
  expect(first.block).toContain('npm run test')
  expect((await $.classic.Stop(STOP)).block).toBe(undefined)
})

test('no reminder for docs, files outside the project, or a turn without edits', async ($, on) => {
  engine(on)
  await turn($)
  await edit($, '/app/README.md')
  await edit($, '/tmp/x.ts')
  expect((await $.classic.Stop(STOP)).block).toBe(undefined)
  await edit($)
  await turn($)
  expect((await $.classic.Stop(STOP)).block).toBe(undefined)
})

test('a passing check is proof, a failing one is not, even with exit code 0', async ($, on) => {
  const bash = engine(on)
  await turn($)
  await edit($)
  bash.text = '41 passed, 1 failed'
  await run($, 'npm test | tail -5')
  expect((await $.classic.Stop(STOP)).block).toContain('npm test')
  await turn($)
  await edit($)
  bash.text = '42 passed'
  await run($)
  expect((await $.classic.Stop(STOP)).block).toBe(undefined)
})

test('quiet in plan mode, with background work, after another Stop hook, and with no checks', async ($, on) => {
  engine(on, { 'notes.txt': '' })
  await turn($)
  await edit($)
  expect((await $.classic.Stop({ ...STOP, permission_mode: 'plan' })).block).toBe(undefined)
  expect((await $.classic.Stop({ ...STOP, stop_hook_active: true })).block).toBe(undefined)
  expect((await $.classic.Stop({ ...STOP, background_tasks: [{ id: 'b1', type: 'shell', status: 'running', description: 'x' }] })).block).toBe(undefined)
  expect((await $.classic.Stop(STOP)).block).toBe(undefined)
})

test('the third identical failure adds a note; a new error or a success starts over', async ($, on) => {
  const bash = engine(on)
  bash.isError = true
  const fail = async (text: string) => {
    bash.text = `Exit code 1\n${text}`
    return (await run($)).context?.join() ?? ''
  }
  expect(await fail('line 12: boom')).toBe('')
  expect(await fail('line 13: boom')).toBe('')
  expect(await fail('line 14: boom')).toContain('failed 3 times')
  expect(await fail('line 14: boom')).toBe('')
  expect(await fail('something else')).toBe('')
  expect(await fail('something else')).toBe('')
  bash.isError = false
  await run($)
  bash.isError = true
  expect(await fail('something else')).toBe('')
})

test('a file that says "1 failed" is not a failure', async ($, on) => {
  const bash = engine(on)
  bash.text = '1 failed'
  for (let i = 0; i < 3; i++) expect((await run($, 'cat test.js')).context).toBe(undefined)
})

test('the setting turns reminders off', { options: { reminders: false } }, async ($, on) => {
  const bash = engine(on)
  await turn($)
  await edit($)
  expect((await $.classic.Stop(STOP)).block).toBe(undefined)
  bash.isError = true
  bash.text = 'Exit code 1\nboom'
  for (let i = 0; i < 2; i++) await run($)
  expect((await run($)).context).toBe(undefined)
})

test('knows checks from other commands', () => {
  for (const yes of ['npm test', 'cd app && pnpm run typecheck', 'CI=1 npx vitest run', 'python3 -m unittest discover tests 2>&1 | tail',
    'cargo test', './gradlew assembleDebug', 'xcodebuild -scheme App build', 'node scripts/test.js', 'make check', 'uv run pytest -q']) {
    expect([yes, checkIn(yes) !== '']).toEqual([yes, true])
  }
  for (const no of ['git commit -m "npm test passes"', 'echo pytest', 'ls tests', 'cat test.py', 'npm install', 'npm start',
    "cat > a.md <<'E'\nnpm test\nE", 'grep -r build .', 'go run .']) {
    expect([no, checkIn(no)]).toEqual([no, ''])
  }
})

test('compares commands and errors by what matters', () => {
  expect(sameCommand('npm test 2>&1 | tail -20')).toBe(sameCommand('npm test | head -5'))
  expect(sameError('at /tmp/a1/x.ts:12 0xff 3.2s')).toBe(sameError('at /tmp/b2/x.ts:99 0xab 1.0s'))
  expect(sameError('no such file') === sameError('syntax error')).toBe(false)
  expect(isCode('src/a.py', '/app')).toBe(true)
  expect(isCode('/apple/a.py', '/app')).toBe(false)
})

test("finds a project's check", () => {
  const find = (names: string[], files = {}) => projectCheck(new Set(names), files)
  expect(find(['yarn.lock'], { 'package.json': PACKAGE })).toBe('yarn run test')
  expect(find([], { 'package.json': '{"scripts":{"test":"echo \\"Error: no test specified\\" && exit 1","build":"vite build"}}' })).toBe('npm run build')
  expect(find([], { 'package.json': '{broken' })).toBe('')
  expect(find(['Cargo.toml'])).toBe('cargo test')
  expect(find(['Makefile'], { Makefile: 'all:\n\ntest: all\n' })).toBe('make test')
  expect(find(['README.md'])).toBe('')
})
