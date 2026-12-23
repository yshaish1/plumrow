import { expect, test } from 'claude-code/testing'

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

const row = (id: string, more = {}) => ({
  id, type: 'Explore', task: `Task ${id}`, state: 'running', start: 0, tokens: 34000, ...more,
})
const draft = { images: 2, docs: 0, files: 0 }

// Seeds the plugin's state and stands in for the engine's empty band.
function seed(on: any, rows: unknown[], now = 72000, values: Record<string, unknown> = {}) {
  const all: Record<string, unknown> = { agents: { now, rows }, ...values }
  on('state.get', (_: any, e: any) => ({ value: { value: all[e.key], version: 1 } }))
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
}

test('one row per agent, with its time and tokens', async ($, on) => {
  seed(on, [row('a'), row('b', { state: 'failed', end: 70000 })])
  const ui = await $.ui.mount(BAND)
  expect((await ui.find({ type: 'Text', text: /running/ }))?.text).toBe('1 agent running')
  expect((await ui.find({ type: 'Button', text: /Task a/ }))?.text).toBe('Explore · Task a  1m 12s · 34k')
  expect((await ui.find({ type: 'Button', text: /Task b/ }))?.text).toBe('Explore · Task b  1m 10s · 34k')
  await ui.unmount()
})

test('the dot pulses while running, and is green or red after', async ($, on) => {
  const colors: unknown[] = []
  let now = 1000
  let state = 'running'
  on('state.get', (_, e) => ({ value: { value: e.key === 'agents' ? { now, rows: [row('a', { state })] } : undefined, version: 1 } }))
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>engine</Text> })
  for (const [n, s] of [[1000, 'running'], [2000, 'running'], [2000, 'done'], [2000, 'failed']] as const) {
    now = n
    state = s
    const ui = await $.ui.mount(BAND)
    colors.push((await ui.find({ type: 'Text', text: /^\s*●\s*$/ }))?.props.color)
    await ui.unmount()
  }
  expect(colors).toEqual(['#8a6228', '#e8a23d', '#4ec97a', '#f14c4c'])
})

test('running agents come first, and the rest are counted', async ($, on) => {
  seed(on, [row('old', { state: 'done', end: 71000 }), ...['a', 'b', 'c', 'd', 'e'].map(id => row(id))])
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Button', text: /Task old/ })).toBe(undefined)
  expect((await ui.find({ type: 'Text', text: /more/ }))?.text).toBe('    +2 more')
  await ui.unmount()
})

test('a narrow terminal drops the tokens and the type, and cuts the task', async ($, on) => {
  seed(on, [row('a', { task: 'x'.repeat(80) })])
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 40 } })
  const text = (await ui.find({ type: 'Button' }))?.text ?? ''
  expect(text).toMatch(/^x+…  1m 12s$/)
  expect(text.length + 4).toBeLessThanOrEqual(40)
  await ui.unmount()
})

test('the attachments row stays under the agents', async ($, on) => {
  seed(on, [row('a')], 72000, { draft })
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Button', text: /Task a/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /2 images/ })).toBeTruthy()
  await ui.unmount()
})

test('no agents: the band is the engine\'s', async ($, on) => {
  seed(on, [])
  const ui = await $.ui.mount(BAND)
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
  await ui.unmount()
})

test('the built-in list leaves out the agents the band shows, not idle teammates', async ($, on) => {
  const hidden: unknown[] = []
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    if (e.component === 'AgentRow') hidden.push(e.props.isHidden)
    return <Text>engine</Text>
  })
  for (const status of ['running', 'idle'] as const) {
    const ui = await $.ui.mount({
      plugin: 'plumrow', component: 'AgentRow', requestId: 'agent-a', surface: 'terminal',
      props: {
        id: 'a', description: 'Task a', type: 'Explore', status, kind: 'local_agent', taskStatus: 'running', label: 'Task a',
        startTime: 0, cwd: '/', tokenCount: 0, tokenSamples: [], hasRow: true, rowIds: ['a'], isHidden: false,
      },
    })
    await ui.unmount()
  }
  expect(hidden).toEqual([true, false])
})
