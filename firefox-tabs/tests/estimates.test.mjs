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
const sample = { at: Date.now() / 1000, nonce: 'salt', rows: { [key]: [{ cpu: 0, ram: 1048576 }] } }
test('matches unique Unicode titles and preserves zero and threshold labels', async () => {
  const data = (await match([tab], sample)).get(1)
  assert.equal(data.cpuLabel, '0.00%')
  assert.equal(data.ramLabel, '1 MiB')
  const rows = { [key]: [{ cpu: null, below: true, ram: null }] }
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
test('two loaded GitHub tabs show bounds regardless of order and exclude the unloaded sibling', async () => {
  const tabs = [1, 2, 3].map((id) => ({ ...tab, site: 'github.com', id, discarded: id === 3 }))
  const rows = {
    [key]: [
      { cpu: 0, ram: 2097152 },
      { cpu: 0, ram: 1048576 },
    ],
  }
  const result = await match(tabs, { ...sample, rows })
  assert.equal(result.size, 2)
  for (const id of [1, 2]) {
    assert.equal(result.get(id).ramLabel, '1 MiB – 2 MiB')
    assert.equal(result.get(id).cpuLabel, '0.00%')
    assert.equal(result.get(id).count, 2)
  }
  assert.equal((await match([tabs[0], tabs[2]], sample)).get(1).count, 1)
  tabs[1].site = 'example.org'
  assert.equal((await match(tabs, { ...sample, rows })).size, 0)
})
test('partial duplicate readings preserve the available metric', async () => {
  const rows = {
    [key]: [
      { cpu: 1, ram: null },
      { cpu: 0, ram: 1024 },
    ],
  }
  const result = await match([tab, { ...tab, id: 2 }], { ...sample, rows })
  assert.equal(result.get(1).cpuLabel, '0.00% – 1.00%')
  assert.equal(result.get(1).ramLabel, '—')
})

test('restore polls immediately and ignores a late pre-minimize response', async () => {
  const pending = []
  const Poller = vm.runInNewContext(code + '\nEstimatePoller', {
    crypto, AbortSignal, performance: { now: () => 10 },
    fetch: () => new Promise((resolve) => pending.push((at) => resolve({ ok: true, json: () => ({ at }) }))),
  })
  const poller = new Poller()
  let updates = 0
  const refresh = () => updates++
  const old = poller.update(true, refresh)
  await poller.update(false, refresh)
  const restored = poller.update(true, refresh)
  pending[1](2)
  await restored
  pending[0](1)
  await old
  assert.equal(poller.snapshot.at, 2)
  assert.equal(updates, 1)
  await poller.update(false, refresh)
  assert.equal(poller.snapshot, null)
})
