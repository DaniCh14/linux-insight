import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'

const code = readFileSync(new URL('../windows.js', import.meta.url), 'utf8')
const groupWindows = vm.runInNewContext(code + '\ngroupWindows', {})
const tabs = [
  { id: 1, windowId: 12, title: 'Same' },
  { id: 2, windowId: 3, title: 'Same' },
  { id: 3, windowId: 12, title: 'Other' },
]

test('keeps window order stable and preserves the selected sort within each window', () => {
  const groups = groupWindows(tabs, [tabs[2], tabs[1], tabs[0]])
  assert.deepEqual(
    Array.from(groups, (g) => g.windowId),
    [3, 12],
  )
  assert.deepEqual(
    Array.from(groups[1].tabs, (t) => t.id),
    [3, 1],
  )
  assert.equal(groups[0].tabs[0].id, 2)
})

test('filtering preserves window totals and moving a tab changes its group', () => {
  const groups = groupWindows(tabs, [tabs[0]])
  assert.equal(groups[0].tabs.length, 0)
  assert.equal(groups[1].tabs.length, 1)
  assert.equal(groups[1].total, 2)
  const moved = tabs.map((tab) => ({ ...tab, windowId: 3 }))
  assert.equal(groupWindows(moved, moved).length, 1)
  assert.equal(groupWindows([], []).length, 0)
})

test('numbers sparse IDs before search and renumbers when an earlier window disappears', () => {
  const first = { id: 8, windowId: 94 }
  const second = { id: 9, windowId: 428 }
  const groups = groupWindows([second, first], [second])
  assert.equal(groups[0].windowNumber, 1)
  assert.equal(groups[1].windowNumber, 2)
  assert.equal(groups[1].tabs[0].windowId, 428)
  assert.equal(groupWindows([second], [second])[0].windowNumber, 1)
})
