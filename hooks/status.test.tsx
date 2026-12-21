import { expect, test } from 'claude-code/testing'

const LINE = {
  plugin: 'plumrow',
  component: 'StatusLine',
  requestId: 'status-line',
  surface: 'terminal',
  props: { text: null, isManaged: false, isWorking: false, maxRows: 5, columns: 100 },
} as const

test('draws the text statusline.py printed', async ($, on) => {
  on('state.get', (_, e) => ({ value: { value: e.key === 'status' ? '● ~/app on main' : undefined, version: 1 } }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{e.component === 'StatusLine' ? (e.props.text ?? 'none') : ''}</Text>
  })
  const ui = await $.ui.mount(LINE)
  expect((await ui.find({ type: 'Text' }))?.text).toBe('● ~/app on main')
  await ui.unmount()
})

test("before the first run, the person's own status line stays", async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{e.component === 'StatusLine' ? (e.props.text ?? 'none') : ''}</Text>
  })
  const ui = await $.ui.mount({ ...LINE, props: { ...LINE.props, text: 'mine' } })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('mine')
  await ui.unmount()
})
