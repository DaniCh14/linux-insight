import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
const code = readFileSync(new URL('../links.js', import.meta.url), 'utf8')
const Links = vm.runInNewContext(code + '\nProcessLinks', { URL })
const tab = { id: 1, url: 'https://github.com/example' }
const processRow = { pid: 42, start: 100, cpu: 1, ram: 1024 }
test('only explicit links show live values and an offline dashboard hides them', () => {
  const links = new Links()
  assert.equal(links.update([tab], [processRow]).size, 0)
  links.link(tab, processRow)
  assert.equal(links.update([tab], null).size, 0)
  assert.equal(links.update([tab], [{ ...processRow, cpu: 10 }]).get(1).cpu, 10)
  links.clear(1)
  assert.equal(links.update([tab], [processRow]).size, 0)
})
test('links expire on PID reuse, exit, discard, tab closure and navigation', () => {
  for (const [tabs, rows] of [
    [[tab], [{ ...processRow, start: 101 }]],
    [[tab], []],
    [[{ ...tab, discarded: true }], [processRow]],
    [[], [processRow]],
    [[{ ...tab, url: 'https://example.org' }], [processRow]],
  ]) {
    const links = new Links()
    links.link(tab, processRow)
    assert.equal(links.update(tabs, rows).size, 0)
    assert.equal(links.update([tab], [processRow]).size, 0)
  }
})
test('import matches multiple sites and shares live totals across sibling tabs', () => {
  const links = new Links()
  const tabs = [
    tab,
    { id: 2, url: 'https://www.example.org/' },
    { id: 3, url: 'https://example.org/b' },
  ]
  const rows = [processRow, { ...processRow, pid: 43 }]
  assert.equal(
    links.importSites('\u2068https://github.com\u2069 (42)\nhttps://example.org (43)', tabs, rows),
    3,
  )
  assert.deepEqual(
    Array.from(links.update(tabs, rows).values(), (p) => p.pid),
    [42, 43, 43],
  )
  assert.equal(links.update(tabs, [processRow]).size, 1)
})
test('import skips ambiguous, missing, unrelated and labelled entries, preserving existing links', () => {
  const links = new Links()
  const rows = [processRow, { ...processRow, pid: 43 }]
  for (const text of [
    'https://github.com (42) https://github.com (43)',
    'https://github.com (99)',
    'https://hub.com (42)',
    'http://github.com (42)',
    'https://github.com (42, private)',
    'https://github.com — Work (42)',
    'https://invalid:bad (42)',
  ])
    assert.equal(links.importSites(text, [tab], rows), 0)
  const text = 'https://github.com (43)'
  assert.equal(links.importSites(text, [{ ...tab, discarded: true }], rows), 0)
  links.link(tab, processRow)
  assert.equal(links.importSites(text, [tab], rows), 0)
  assert.equal(links.update([tab], rows).get(1).pid, 42)
})
