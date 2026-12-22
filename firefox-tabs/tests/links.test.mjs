import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
const code = readFileSync(new URL('../links.js', import.meta.url), 'utf8')
const Links = vm.runInNewContext(code + '\nProcessLinks')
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
