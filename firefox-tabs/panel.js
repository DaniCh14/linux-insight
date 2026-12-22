// Only the extension handles tab identities. No tab inventory is sent to the API.
if (['http://127.0.0.1:4173', 'http://127.0.0.1:5173'].includes(location.origin)) {
  const panel = document.createElement('div')
  const root = panel.attachShadow({ mode: 'closed' })
  const element = (tag, text = '') => {
    const node = document.createElement(tag)
    node.textContent = text
    return node
  }
  const heading = element('strong', 'Firefox tabs')
  const note = element(
    'p',
    'Firefox estimates use whole-system CPU. Linked PIDs show process totals (100% per core) and override estimates. Keep about:processes?groupby=tab open in a separate window with groups expanded.',
  )
  const controls = element('p')
  const bulk = element('button', 'Import site PIDs')
  controls.append(
    bulk,
    ' Paste site rows from Shift + Esc to link matching tabs across all windows.',
  )
  const status = element('p')
  status.setAttribute('role', 'status')
  const scroll = element('div')
  const table = element('table')
  table.setAttribute('aria-label', 'Firefox tabs')
  const head = table.createTHead().insertRow()
  const body = table.createTBody()
  scroll.append(table)
  const links = new ProcessLinks()
  let sort = 'site'
  let ascending = true
  let rendered = ''
  let busy = false
  let generation = 0
  let snapshot = null
  let polling = false
  let nextPoll = 0

  async function poll() {
    if (polling || performance.now() < nextPoll) return
    polling = true
    nextPoll = performance.now() + 4000
    try {
      snapshot = await fetchEstimates()
    } catch {
      snapshot = null
    } finally {
      polling = false
      refresh()
    }
  }
  for (const [key, label] of Object.entries({
    site: 'Website / tab',
    pid: 'PID',
    cpu: 'CPU',
    ram: 'RAM',
    action: 'Action',
  })) {
    const th = element('th')
    th.scope = 'col'
    if (key === 'action') th.textContent = label
    else {
      const button = element('button', label)
      button.onclick = () => {
        ascending = sort === key ? !ascending : key === 'site' || key === 'pid'
        sort = key
        refresh()
      }
      th.dataset.key = key
      th.append(button)
    }
    head.append(th)
  }
  root.append(
    element(
      'style',
      `
    :host {display:block;padding:0 0 14px}
    :host > strong,p {display:block;padding:0 20px}
    p {font-size:14px;color:var(--muted);margin:6px 0}
    p:empty {display:none}
    div {overflow:auto;max-height:55vh}
    table {width:100%;min-width:660px;border-collapse:collapse;table-layout:fixed;text-align:right}
    th,td {padding:12px clamp(6px,1.3vw,20px);border-top:1px solid var(--line);overflow-wrap:anywhere}
    th:first-child {text-align:left;width:32%}
    th p {padding:0;font-weight:400}
    thead {background:var(--hover);color:var(--muted);font-size:14px;position:sticky;top:0}
    button {font:inherit;font-size:14px;color:var(--highlight);background:var(--hover);
      border:none;border-radius:8px;cursor:pointer;padding:7px}
    button:disabled {opacity:.65;cursor:default}
    td:last-child button {color:var(--warning)}
    thead button {color:inherit;font-weight:600}
    [aria-sort=ascending] button::after{content:' ↑'}
    [aria-sort=descending] button::after{content:' ↓'}
    button:focus-visible {outline:3px solid var(--highlight)}
  `,
    ),
    heading,
    note,
    controls,
    status,
    scroll,
  )

  async function closeTab(tab) {
    if (
      !window.confirm(
        'Close this ' +
          tab.site +
          ' tab?\n' +
          tab.title.slice(0, 200) +
          '\nTab ' +
          tab.id +
          ' · Unsaved work may be lost.',
      )
    )
      return
    const outcome = await browser.runtime.sendMessage({ type: 'close', tab })
    status.textContent =
      outcome === 'closed'
        ? 'Tab closed.'
        : outcome === 'changed'
          ? 'The tab changed. Check the updated list.'
          : 'Tab unavailable.'
  }

  bulk.onclick = async (event) => {
    if (!event.isTrusted || busy) return
    busy = true
    try {
      const text = window.prompt(
        'Paste Firefox process names including PIDs, e.g. https://example.org (1234). Existing links are kept.',
      )
      if (!text) return
      const { tabs } = await browser.runtime.sendMessage({ type: 'list' })
      const mount = document.getElementById('linux-insight-tabs')
      const processes = JSON.parse(mount?.dataset.firefox || 'null')
      links.update(tabs, processes)
      const count = links.importSites(text, tabs, processes)
      status.textContent = count
        ? 'Tabs linked by site: ' + count + '. Verify the PIDs in Firefox.'
        : 'No new unambiguous live matches. Try Link PID on a single tab.'
    } catch {
      status.textContent = 'Could not import process names. Check Firefox.'
    } finally {
      busy = false
      refresh()
    }
  }

  function linkProcess(tab, mount) {
    const value = window.prompt(
      'Press Shift + Esc in Firefox to find the content PID for ' +
        tab.site +
        '. Enter it here. Leave empty to unlink.',
    )
    if (value === null) return
    if (!value.trim()) {
      links.clear(tab.id)
      status.textContent = 'Process unlinked.'
      return
    }
    const process = JSON.parse(mount.dataset.firefox || '[]').find(
      (item) => String(item.pid) === value.trim(),
    )
    if (!process) {
      status.textContent =
        'No live Firefox content process with this PID. Check the PID and try again.'
      return
    }
    links.link(tab, process)
    status.textContent = 'Process linked manually. Check the PID again if the site changes.'
  }

  function action(row, label, fn) {
    const button = element('button', label)
    button.onclick = async (event) => {
      if (!event.isTrusted || busy || !row.isConnected) return
      busy = true
      try {
        await fn()
      } catch {
        status.textContent = 'Could not confirm the action. Check Firefox.'
      } finally {
        busy = false
        refresh()
      }
    }
    row.insertCell().append(button)
    return button
  }

  async function refresh() {
    const mount = document.getElementById('linux-insight-tabs')
    if (!mount || document.hidden || busy) return
    if (panel.parentNode !== mount) mount.append(panel)
    const request = ++generation
    const term = mount.dataset.search || ''
    try {
      const result = await browser.runtime.sendMessage({ type: 'list' })
      if (request !== generation || busy || !mount.isConnected) return
      const processes = JSON.parse(mount.dataset.firefox || 'null')
      const linked = links.update(result.tabs, processes)
      if (processes) poll()
      else snapshot = null
      const estimates = await matchEstimates(result.tabs, snapshot)
      if (request !== generation || busy || !mount.isConnected) return
      const reading = (tab) => linked.get(tab.id) ?? estimates.get(tab.id)
      bulk.disabled = !processes
      const counts = new Map()
      for (const { pid } of linked.values()) counts.set(pid, (counts.get(pid) || 0) + 1)
      const tabs = result.tabs.filter((tab) =>
        [tab.site, tab.title, String(tab.id), String(linked.get(tab.id)?.pid ?? '')].some((text) =>
          text.toLowerCase().includes(term),
        ),
      )
      tabs.sort((a, b) => {
        const x = sort === 'site' ? a.site : reading(a)?.[sort]
        const y = sort === 'site' ? b.site : reading(b)?.[sort]
        if (x == null || y == null) return Number(x == null) - Number(y == null)
        return (ascending ? 1 : -1) * (typeof x === 'string' ? x.localeCompare(y) : x - y)
      })
      mount.dataset.connected = 'true'
      mount.dataset.found = String(tabs.length > 0)
      const key = JSON.stringify([
        sort,
        ascending,
        tabs.map((t) => [
          t,
          linked.get(t.id)?.pid,
          counts.get(linked.get(t.id)?.pid),
          estimates.get(t.id)?.count,
        ]),
        !!processes,
      ])
      if (key !== rendered) {
        rendered = key
        heading.textContent = 'Firefox tabs · ' + tabs.length
        scroll.hidden = controls.hidden = note.hidden = !tabs.length
        for (const th of head.querySelectorAll('[data-key]')) {
          th.setAttribute(
            'aria-sort',
            th.dataset.key === sort ? (ascending ? 'ascending' : 'descending') : 'none',
          )
        }
        body.replaceChildren()
        for (const tab of tabs) {
          const row = body.insertRow()
          const detail = element('th')
          detail.scope = 'row'
          detail.append(
            element('strong', tab.site),
            element('p', tab.title),
            element(
              'p',
              'Window ' +
                tab.windowId +
                ' · Tab ' +
                tab.id +
                (tab.audible ? ' · Playing audio' : '') +
                (tab.discarded ? ' · Unloaded · No readings' : ''),
            ),
          )
          row.append(detail)
          const process = linked.get(tab.id)
          if (!process && estimates.has(tab.id)) {
            const count = estimates.get(tab.id).count
            detail.append(
              element(
                'p',
                count > 1
                  ? 'Per-tab range · ' + count + ' loaded tabs with this title'
                  : 'Firefox estimate',
              ),
            )
          }
          if (process && counts.get(process.pid) > 1) {
            detail.append(element('p', 'Shared PID · ' + counts.get(process.pid) + ' linked tabs'))
          }
          const link = action(row, process ? String(process.pid) : 'Link PID', () =>
            linkProcess(tab, mount),
          )
          link.disabled = !processes || tab.discarded
          link.title = process
            ? 'Change or remove manual PID link'
            : 'Link a Firefox content process'
          row.insertCell()
          row.insertCell()
          action(row, 'Close tab', () => closeTab(tab))
        }
      }
      tabs.forEach((tab, i) => {
        const process = reading(tab)
        body.rows[i].cells[2].textContent = process?.cpuLabel ?? '—'
        body.rows[i].cells[3].textContent = process?.ramLabel ?? '—'
      })
    } catch {
      rendered = ''
      body.replaceChildren()
      delete mount.dataset.connected
      delete mount.dataset.found
      status.textContent = 'Reconnect the extension and reload the dashboard.'
    }
  }

  const observer = new MutationObserver((records) => {
    const mount = document.getElementById('linux-insight-tabs')
    if (
      mount &&
      (panel.parentNode !== mount ||
        records.some((r) => r.target === mount && r.type === 'attributes'))
    )
      refresh()
  })
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-search', 'data-firefox'],
  })
  document.addEventListener('visibilitychange', refresh)
  setInterval(refresh, 2000)
  refresh()
}
