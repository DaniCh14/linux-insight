import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'

const code = readFileSync(new URL('../background.js', import.meta.url), 'utf8')
const sender = { id: 'fixture', frameId: 0, tab: { id: 99 }, url: 'http://127.0.0.1:4173/' }
const first = { id: 1, title: 'Example', url: 'https://www.youtube.com/watch?v=fixture', windowId: 3 }
function setup() {
  const tabs = [
    first,
    { ...first, id: 2 },
    { ...first, id: 3, url: 'https://github.com/example' },
    { ...first, id: 4, incognito: true },
    { ...first, id: 5, url: sender.url },
  ]
  const removed = []
  let handle
  const browser = {
    runtime: {
      id: sender.id,
      onMessage: {
        addListener: (fn) => {
          handle = fn
        },
      },
    },
    tabs: {
      query: async () => tabs,
      get: async (id) => tabs.find((tab) => tab.id === id),
      remove: async (id) => removed.push(id),
    },
  }
  vm.runInNewContext(code, { browser, URL })
  return { handle, tabs, removed }
}

test('two matching tabs keep distinct identities and only the selected ID closes', async () => {
  const { handle, removed } = setup()
  const result = await handle({ type: 'list' }, sender)
  assert.deepEqual(
    Array.from(result.tabs, (t) => t.id),
    [1, 2, 3],
  )
  assert.equal(await handle({ type: 'close', tab: result.tabs[1] }, sender), 'closed')
  assert.deepEqual(removed, [2])
})
test('rejects navigation, changed windows, missing tabs and untrusted origins', async () => {
  const { handle, tabs, removed } = setup()
  const selected = (await handle({ type: 'list' }, sender)).tabs[0]
  const message = { type: 'close', tab: selected }
  assert.equal(await handle(message, { ...sender, url: 'http://127.0.0.1:8080/' }), null)
  for (const changes of [
    { title: 'Other' },
    { url: first.url + '2' },
    { windowId: 7 },
    { status: 'loading' },
    { id: 12 },
  ]) {
    tabs[0] = { ...first, ...changes }
    assert.notEqual(await handle(message, sender), 'closed')
  }
  assert.deepEqual(removed, [])
})
test('GitHub and other websites appear without a toolbar action, excluding private and dashboard tabs', async () => {
  const { handle, tabs } = setup()
  tabs.push(
    { ...first, id: 6, url: 'https://example.org/' },
    { ...first, id: 7, url: 'about:processes' },
  )
  const result = await handle({ type: 'list' }, sender)
  assert.deepEqual(
    Array.from(result.tabs, (t) => t.site),
    ['YouTube', 'YouTube', 'github.com', 'example.org'],
  )
})
