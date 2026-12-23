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
  return { handle, tabs, removed, browser }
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

test('only forwards bounded inline tab images without requesting external icons', async () => {
  const { handle, tabs } = setup()
  const image = 'data:image/png;base64,AAAA'
  for (const [source, expected] of [
    [image, image],
    ['https://example.org/favicon.ico', null],
    ['data:text/html,example', null],
    ['data:image/png;base64,' + 'A'.repeat(131072), null],
    [undefined, null],
  ]) {
    tabs[0] = { ...first, favIconUrl: source }
    assert.equal((await handle({ type: 'list' }, sender)).tabs[0].icon, expected)
  }
})

test('shares inline icons only within the same visible origin and container for one query', async () => {
  const { handle, tabs } = setup()
  const icon = 'data:image/png;base64,AAAA'
  tabs[0] = { ...first, favIconUrl: icon }
  tabs.push(
    { ...first, id: 8, cookieStoreId: 'other' },
    { ...first, id: 9, url: 'http://www.youtube.com/' },
    { ...first, id: 10, incognito: true, url: tabs[2].url, favIconUrl: icon },
  )
  const list = async () => Array.from((await handle({ type: 'list' }, sender)).tabs, t => t.icon)
  assert.deepEqual(await list(), [icon, icon, null, null, null])
  tabs.shift()
  assert.deepEqual(await list(), [null, null, null, null])
})

test('offline artwork matches Hugging Face and service domains on label boundaries', () => {
  const source = readFileSync(new URL('../sites.js', import.meta.url), 'utf8')
  const icon = vm.runInNewContext(source + '\nbundledSiteIcon', {})
  assert.match(icon('huggingface.co'), /^data:image\/svg\+xml,/)
  assert.equal(icon('www.huggingface.co'), icon('huggingface.co'))
  assert.equal(icon('nothuggingface.co'), null)
  assert.equal(icon('huggingface.co.example.org'), null)
  assert.notEqual(icon('mail.google.com'), icon('google.com'))
})

test('pause only when every selected nonprivate manager is minimized', async () => {
  const { handle, tabs, browser } = setup()
  const manager = { active: true, url: 'about:processes?groupby=tab', windowId: 7 }
  tabs.push(manager, { ...manager, windowId: 8, active: false }, { ...manager, windowId: 9, incognito: true })
  let state = 'minimized'
  browser.windows = { get: async (id) => ({ state: id === 7 ? state : 'normal' }) }
  const paused = async () => (await handle({ type: 'list' }, sender)).minimized
  assert.equal(await paused(), true)
  state = 'maximized'
  assert.equal(await paused(), false)
  state = 'minimized'
  tabs.push({ ...manager, windowId: 10 })
  assert.equal(await paused(), false)
  browser.windows.get = async () => { throw new Error('closed') }
  assert.equal(await paused(), false)
})
