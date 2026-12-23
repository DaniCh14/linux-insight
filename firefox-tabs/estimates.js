// Only a fresh random nonce leaves the dashboard. Keep title matching local.
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

async function fetchEstimates() {
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)))
  const response = await fetch('http://127.0.0.1:8000/api/v1/processes/firefox', {
    method: 'POST',
    body: nonce,
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(3000),
  })
  const data = response.ok && (await response.json())
  return data ? { ...data, nonce } : null
}

function formatRam(ram) {
  if (ram >= 2 ** 30) return (ram / 2 ** 30).toFixed(1) + ' GiB'
  if (ram >= 2 ** 20) return Math.round(ram / 2 ** 20) + ' MiB'
  if (ram >= 1024) return Math.round(ram / 1024) + ' KiB'
  return ram + ' B'
}

// Firefox sorts its rows by usage. Never pair duplicate titles by row index.
function bounds(values, format) {
  if (values.some((value) => value == null)) return { sort: null, label: '—' }
  const low = Math.min(...values)
  const high = Math.max(...values)
  return { sort: high, label: low === high ? format(low) : format(low) + ' – ' + format(high) }
}

async function matchEstimates(tabs, sample) {
  const matched = new Map()
  if (!sample || Math.abs(Date.now() - sample.at * 1000) > 8000) return matched
  const titles = new Map()
  for (const tab of tabs) {
    if (tab.discarded) continue
    if (!titles.has(tab.title)) titles.set(tab.title, [])
    titles.get(tab.title).push(tab)
  }
  await Promise.all(
    Array.from(titles, async ([title, group]) => {
      if (group.some((tab) => tab.site !== group[0].site)) return
      const input = new TextEncoder().encode(sample.nonce + title)
      const key = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', input)))
      const rows = sample.rows[key]
      if (!Array.isArray(rows) || rows.length !== group.length) return
      const cpu = bounds(
        rows.map((row) => (row.below ? 0.005 : row.cpu)),
        (value) => (value === 0.005 ? '< 0.01%' : value.toFixed(2) + '%'),
      )
      const ram = bounds(
        rows.map((row) => row.ram),
        formatRam,
      )
      if (cpu.sort == null && ram.sort == null) return
      for (const tab of group) {
        matched.set(tab.id, {
          cpu: cpu.sort,
          ram: ram.sort,
          cpuLabel: cpu.label,
          ramLabel: ram.label,
          count: group.length,
        })
      }
    }),
  )
  return matched
}

// A request started before minimization must never repopulate the restored view.
class EstimatePoller {
  snapshot = null
  #request = null
  #nextPoll = 0

  async update(enabled, refresh) {
    if (!enabled) {
      this.#request = null
      this.snapshot = null
      this.#nextPoll = 0
      return
    }
    if (this.#request || performance.now() < this.#nextPoll) return
    this.#nextPoll = performance.now() + 4000
    const request = fetchEstimates()
    this.#request = request
    const sample = await request.catch(() => null)
    if (request !== this.#request) return
    this.#request = null
    this.snapshot = sample
    refresh()
  }
}
