import { expect, test } from 'claude-code/testing'

test('a prompt shows pasted text without its tags', async ($, on) => {
  on('state.get', () => ({ value: { value: undefined, version: 0 } }))
  const text = 'Look at this.\n\n<pasted_content id="c758">\nTin can\n\nLunchbox\n</pasted_content id="c758">\n\n\n\n<pasted_content id="c758">\nWheels\n</pasted_content id="c758">'
  const ui = await $.ui.mount({
    plugin: 'plumrow', component: 'UserMessage', requestId: 'm1', surface: 'terminal',
    props: { text, origin: { kind: 'composer' }, isExpanded: false },
  } as any)
  expect((await ui.find({ type: 'Text', text: /Tin can/ }))?.text).toBe('Look at this.\n\nTin can\n\nLunchbox\n\nWheels')
  await ui.unmount()
})
