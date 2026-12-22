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

async function matchEstimates(tabs, sample) {
  const matched = new Map()
  if (!sample || Math.abs(Date.now() - sample.at * 1000) > 8000) return matched
  const titles = new Map()
  for (const tab of tabs) {
    titles.set(tab.title, titles.has(tab.title) ? null : tab)
  }
  await Promise.all(
    Array.from(titles.values(), async (tab) => {
      if (!tab || tab.discarded) return
      const input = new TextEncoder().encode(sample.nonce + tab.title)
      const key = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', input)))
      const row = sample.rows[key]
      if (!row) return
      const { cpu, ram, below } = row
      matched.set(tab.id, {
        cpu: below ? 0.005 : cpu,
        ram,
        cpuLabel: below ? '< 0.01%' : cpu == null ? '—' : cpu.toFixed(2) + '%',
        ramLabel:
          ram == null
            ? '—'
            : ram >= 2 ** 30
              ? (ram / 2 ** 30).toFixed(1) + ' GiB'
              : ram >= 2 ** 20
                ? Math.round(ram / 2 ** 20) + ' MiB'
                : ram >= 1024
                  ? Math.round(ram / 1024) + ' KiB'
                  : ram + ' B',
      })
    }),
  )
  return matched
}
