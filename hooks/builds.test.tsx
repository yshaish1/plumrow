import { expect, test } from 'claude-code/testing'

import { buildIn, percentIn, saysFailed } from './progress'

const BAND = {
  plugin: 'plumrow',
  component: 'AbovePrompt',
  requestId: 'above-prompt',
  surface: 'terminal',
  props: {
    hasSurvey: false, isCollapsed: false, isWorking: true, maxRows: 20, bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 20 }, view: {},
  },
} as const

const build = (more = {}) => ({ id: 'a', name: 'webapp', what: 'npm run build', state: 'running', start: 0, ...more })
const agent = { id: 'x', type: 'Explore', task: 'Find it', state: 'running', start: 0, tokens: 0 }

function seed(on: any, rows: unknown[], agents: unknown[] = []) {
  const all: Record<string, unknown> = { builds: { now: 42000, rows }, agents: { now: 42000, rows: agents } }
  on('state.get', (_: any, e: any) => ({ value: { value: all[e.key], version: 1 } }))
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
}

test('builds are told from other commands, and named', () => {
  const at = (command: string) => {
    const b = buildIn(command, '/code/webapp')
    return b && `${b.name} · ${b.what}`
  }
  const cases: [string, string | undefined][] = [
    ['npm run build', 'webapp · npm run build'],
    ['cd ~/Projects/shop && NODE_ENV=production pnpm build 2>&1 | tail -20', 'shop · pnpm build'],
    ['pnpm --filter admin build', 'admin · pnpm'],
    ['npx next build', 'webapp · next build'],
    ['xcodebuild -scheme "My App" -destination "generic/platform=iOS" build | tail -5', 'My App · xcodebuild'],
    ['xcodebuild -scheme "$S" build', 'webapp · xcodebuild'],
    ['./gradlew :app:assembleRelease', 'webapp · gradlew :app:assembleRelease'],
    ['$U -batchmode -quit -projectPath /g/Miragrove -buildTarget iOS -executeMethod B.Go', 'Miragrove · Unity iOS'],
    ['docker build -t me/api:1.2 .', 'api · docker build'],
    ['bash scripts/build-app.sh', 'webapp · bash scripts/build-app.sh'],
    ['cargo build --release -p core', 'core · cargo build'],
    ['make -j8', 'webapp · make'],
    ['npm test', undefined],
    ['npm run lint && tsc --noEmit', undefined],
    ['xcodebuild -scheme App test', undefined],
    ['xcodebuild -list', undefined],
    ['make sync', undefined],
    ['git commit -m "fix; npm run build"', undefined],
    ['grep -rn "npm run build" .', undefined],
    ['ls /Applications/Unity; cat build.log', undefined],
    ['cat scripts/build.sh', undefined],
    ['cat > x <<EOF\nnpm run build\nEOF', undefined],
  ]
  expect(cases.map(([command]) => at(command))).toEqual(cases.map(([, want]) => want))
})

test('the same build has the same key, whatever its output goes to', () => {
  const key = (command: string) => buildIn(command, '/code/webapp')?.key
  expect(key('npm run build 2>&1 | tail -5')).toBe(key('npm run build'))
  expect(key('cd /code/other && npm run build')).not.toBe(key('npm run build'))
})

test('the newest progress in the output counts, and other numbers do not', () => {
  expect(percentIn('[1/120] Compiling A\n[60/120] Compiling B\nwarning: unused')).toBe(50)
  expect(percentIn('[ 12%] Building C\n[ 58%] Linking')).toBe(58)
  expect(percentIn('<===---> 40% EXECUTING [12s]\r<====--> 45% EXECUTING [13s]')).toBe(45)
  expect(percentIn('\x1b[32m    Building\x1b[0m [====>   ] 30/40: serde')).toBe(75)
  expect(percentIn('#7 [2/5] RUN npm ci')).toBe(40)
  expect(percentIn('[120/120] Linking')).toBe(99)
  expect(percentIn('gzip: 30% smaller\nGenerating static pages (3/12)\n3/4 routes')).toBe(undefined)
})

test('a failure shows even when the exit code is lost', () => {
  expect(saysFailed('x\n** BUILD FAILED **\n')).toBe(true)
  expect(saysFailed('** BUILD SUCCEEDED **\n0 errors')).toBe(false)
})

for (const [name, more, want] of [
  ['a real percent, with the time left', { percent: 58, last: 72000 }, '58%  42s · ~30s left'],
  ['an estimate is marked', { last: 84000 }, '~50%  42s · ~42s left'],
  ['an estimate stops at 95%', { last: 20000 }, '~95%  42s'],
  ['no number when there is nothing to go by', {}, '42s'],
  ['a finished build', { state: 'done', end: 40000 }, 'built in 40s'],
  ['a failed build', { state: 'failed', end: 40000, code: '65' }, 'failed, exit 65 after 40s'],
] as const) {
  test(name, async ($, on) => {
    seed(on, [build(more)])
    const ui = await $.ui.mount(BAND)
    expect((await ui.find({ type: 'Text', text: /^webapp$/ }))?.text).toBe('webapp')
    expect((await ui.find({ type: 'Text', text: new RegExp(`^  ${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }))?.text).toBe(`  ${want}`)
    await ui.unmount()
  })
}

test('the agents stay under the builds', async ($, on) => {
  seed(on, [build()], [agent])
  const ui = await $.ui.mount(BAND)
  expect((await ui.find({ type: 'Text', text: /build running/ }))?.text).toBe('1 build running')
  expect(await ui.find({ type: 'Button', text: /Find it/ })).toBeTruthy()
  await ui.unmount()
})

test('no builds: the band is the engine\'s', async ($, on) => {
  seed(on, [])
  const ui = await $.ui.mount(BAND)
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
  await ui.unmount()
})
