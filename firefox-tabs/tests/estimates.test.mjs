import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'

const code = readFileSync(new URL('../estimates.js', import.meta.url), 'utf8')
const match = vm.runInNewContext(code + '\nmatchEstimates', { crypto, TextEncoder })
const tab = { id: 1, title: 'Fixture ț' }
const key = createHash('sha256')
  .update('salt' + tab.title)
  .digest('hex')
const sample = { at: Date.now() / 1000, nonce: 'salt', rows: { [key]: { cpu: 0, ram: 1048576 } } }
test('matches unique Unicode titles and preserves zero and threshold labels', async () => {
  const data = (await match([tab], sample)).get(1)
  assert.equal(data.cpuLabel, '0.00%')
  assert.equal(data.ramLabel, '1 MiB')
  const rows = { [key]: { cpu: null, below: true, ram: null } }
  assert.equal((await match([tab], { ...sample, rows })).get(1).cpuLabel, '< 0.01%')
})
test('hides ambiguous, discarded, missing or expired estimates', async () => {
  for (const tabs of [
    [tab, { ...tab, id: 2 }],
    [{ ...tab, discarded: true }],
    [{ ...tab, title: 'Changed' }],
  ]) {
    assert.equal((await match(tabs, sample)).size, 0)
  }
  assert.equal((await match([tab], { ...sample, at: 0 })).size, 0)
  assert.equal((await match([tab], null)).size, 0)
})
