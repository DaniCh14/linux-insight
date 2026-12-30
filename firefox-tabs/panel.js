// Only the extension handles tab identities. No tab inventory is sent to the API.
if (['http://127.0.0.1:4173', 'http://127.0.0.1:5173'].includes(location.origin)) {
  const panel = document.createElement('div')
  const root = panel.attachShadow({ mode: 'closed' })
  const element = (tag, text = '') => {
    const node = document.createElement(tag)
    node.textContent = text
    return node
  }
  function siteLabel(tab, compact) {
    const label = element('span')
    label.className = 'site-label'
    const badge = element('span', Array.from(tab.site)[0]?.toUpperCase() || '?')
    badge.className = 'site-icon'
    badge.setAttribute('aria-hidden', 'true')
    function showIcon(source, allowFallback) {
      if (!source) return
      const image = element('img')
      image.alt = ''
      image.onload = () => badge.replaceChildren(image)
      if (allowFallback) image.onerror = showLocal
      image.src = source
    }
    function showLocal() {
      showIcon(bundledSiteIcon(new URL(tab.url).hostname), false)
    }
    if (tab.icon) showIcon(tab.icon, true)
    else showLocal()
    label.append(badge, element(compact ? 'span' : 'strong', tab.site))
    return label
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
  const options = element('details')
  options.append(element('summary', 'Estimates and PID links'), note, controls)
  const notice = element('p')
  notice.setAttribute('role', 'status')
  const status = element('p')
  status.setAttribute('role', 'status')
  const scroll = element('div')
  const table = element('table')
  table.setAttribute('aria-label', 'Firefox tabs')
  const head = table.createTHead().insertRow()
  const compactHead = table.tHead.insertRow()
  for (const label of ['Tab', 'CPU', 'Memory']) compactHead.append(element('th', label))
  const toggle = element('button')
  const more = element('button')
  let expanded = false
  let showTabs = true
  function updateCompact() {
    toggle.setAttribute('aria-expanded', String(showTabs))
    scroll.hidden = !showTabs || !rows.size
    more.hidden = !showTabs || rows.size <= 5
    more.textContent = expanded ? 'Show fewer tabs' : 'View all ' + rows.size + ' tabs'
    let index = 0
    for (const row of rows.values()) row.hidden = !expanded && index++ >= 5
  }
  toggle.onclick = () => {
    showTabs = !showTabs
    updateCompact()
  }
  more.onclick = () => {
    expanded = !expanded
    updateCompact()
  }
  const rows = new Map()
  const collapsed = new Set()
  const searchCollapsed = new Set()
  let previousSearch = ''

  function windowBody({ windowId, windowNumber, tabs, total }, hidden) {
    const header = table.createTBody().insertRow()
    const cell = element('th')
    cell.colSpan = head.cells.length
    cell.className = 'window-header'
    const body = table.createTBody()
    body.id = 'window-' + windowId
    const button = element('button')
    button.setAttribute('aria-controls', body.id)
    button.dataset.window = windowId
    const count = tabs.length === total ? String(total) : tabs.length + ' of ' + total
    button.append(
      element('strong', 'Window ' + windowNumber),
      element('span', count + (total === 1 ? ' tab' : ' tabs')),
    )
    function update() {
      body.hidden = hidden.has(windowId)
      button.setAttribute('aria-expanded', String(!body.hidden))
    }
    button.onclick = () => {
      if (body.hidden) hidden.delete(windowId)
      else hidden.add(windowId)
      update()
    }
    update()
    cell.append(button)
    header.append(cell)
    return body
  }

  function clearRows() {
    rows.clear()
    while (table.tBodies.length) table.tBodies[0].remove()
  }

  scroll.append(table)
  const links = new ProcessLinks()
  let sort = 'site'
  let ascending = true
  let rendered = ''
  let busy = false
  let generation = 0
  const samples = new EstimatePoller()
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
    :host > strong:not([hidden]) {display:block;font-size:17px;font-weight:620;letter-spacing:-.018em;padding-bottom:10px}
    details {margin-bottom:14px}
    summary {font-size:14px;cursor:pointer;color:var(--muted)}
    :host(.compact) {padding:0}
    :host(.compact) div {max-height:55vh}
    :host(.compact) table {min-width:0}
    :host(.compact) thead {background:var(--panel);font-size:.95em}
    :host(.compact) th,:host(.compact) td {font-weight:400;padding:.47em .2em;border-color:var(--overview-line,var(--line))}
    :host(.compact) th:first-child {width:45%;padding-left:0}
    :host(.compact) tr > :last-child {padding-right:0}
    :host(.compact) > button {font-size:1em;padding:.6em 0;outline-offset:-3px}
    :host(.compact) > button:first-of-type {width:100%;text-align:left;font-weight:620;font-size:1.28em;padding:0 0 .5em}
    :host(.compact) > button:first-of-type::after {content:'';float:right;border:solid currentColor;
      border-width:0 2px 2px 0;width:.44em;height:.44em;margin:.2em;transform:rotate(-45deg)}
    :host(.compact) > button[aria-expanded=true]::after {transform:rotate(45deg)}
    :host(.compact) > button:last-of-type {border-top:1px solid var(--overview-line,var(--line));width:100%;text-align:left}
    :host(.compact) > button:hover {color:var(--mint)}
    th:first-child {padding-left:0}
    td:last-child,th:last-child {padding-right:0}
    p {font-size:14px;color:var(--muted);margin:6px 0}
    p:empty {display:none}
    div {overflow:auto;max-height:55vh}
    table {width:100%;min-width:660px;border-collapse:collapse;table-layout:fixed;text-align:right}
    th,td {padding:12px clamp(6px,1.3vw,20px);border-top:1px solid var(--line);overflow-wrap:anywhere}
    th:first-child {text-align:left;width:32%}
    .site-label {display:flex;align-items:center;gap:8px}
    .site-icon {display:grid;place-items:center;flex:none;width:22px;height:22px;border-radius:5px;
      background:var(--hover);color:var(--mint);font-size:13px;font-weight:600}
    .site-icon img {width:18px;height:18px;object-fit:contain}
    th.window-header {padding:0;background:var(--hover)}
    .window-header button {display:flex;align-items:center;width:100%;gap:10px;padding:10px 14px;
      text-align:left;outline-offset:-3px}
    .window-header button::before {content:'';border:solid var(--mint);border-width:0 2px 2px 0;
      width:6px;height:6px;transform:rotate(-45deg)}
    .window-header button[aria-expanded=true]::before {transform:rotate(45deg);margin-bottom:4px}
    .window-header span {color:var(--muted);font-size:13px}
    .window-header button:hover strong {color:var(--mint)}
    th p {padding:0;font-weight:400}
    thead {background:var(--bg);color:var(--muted);font-size:14px;position:sticky;top:0}
    button {font:inherit;font-size:14px;color:var(--highlight);background:none;
      border:none;cursor:pointer;padding:7px 0}
    button:disabled {opacity:.65;cursor:default}
    td button {text-decoration:underline;text-underline-offset:4px;text-decoration-color:var(--muted)}
    td:last-child button:hover {color:var(--warning)}
    thead button {color:inherit;font-weight:600}
    [aria-sort=ascending] button::after{content:' ↑'}
    [aria-sort=descending] button::after{content:' ↓'}
    button:focus-visible {outline:3px solid var(--highlight)}
  `,
    ),
    heading,
    toggle,
    options,
    notice,
    status,
    scroll,
    more,
  )

  async function closeTab(tab, windowNumber) {
    if (
      !window.confirm(
        'Close this ' +
          tab.site +
          ' tab?\n' +
          tab.title.slice(0, 200) +
          '\nWindow ' +
          windowNumber +
          ' · Tab ' +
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
    const compact = mount.dataset.compact === 'true'
    const term = mount.dataset.search || ''
    try {
      const result = await browser.runtime.sendMessage({ type: 'list' })
      if (request !== generation || busy || !mount.isConnected) return
      const processes = JSON.parse(mount.dataset.firefox || 'null')
      const linked = links.update(result.tabs, processes)
      const paused = processes && result.minimized
      const message = paused
        ? 'Firefox estimates paused. Restore Process Manager and keep its tab selected.'
        : ''
      if (notice.textContent !== message) notice.textContent = message
      samples.update(processes && !paused, refresh)
      const estimates = await matchEstimates(result.tabs, samples.snapshot)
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
      const groups = groupWindows(result.tabs, tabs)
      const activeIds = new Set(groups.map((group) => group.windowId))
      if (term !== previousSearch) searchCollapsed.clear()
      previousSearch = term
      for (const hidden of [collapsed, searchCollapsed]) {
        for (const id of hidden) if (!activeIds.has(id)) hidden.delete(id)
      }
      const visibleGroups = groups.filter((group) => group.tabs.length)
      mount.dataset.connected = 'true'
      mount.dataset.found = String(tabs.length > 0)
      const key = JSON.stringify([
        compact,
        term,
        visibleGroups.map((group) => [group.windowId, group.windowNumber, group.total]),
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
        panel.classList.toggle('compact', compact)
        heading.textContent = 'Firefox tabs (' + tabs.length + ')'
        toggle.textContent = heading.textContent
        head.hidden = heading.hidden = status.hidden = compact
        compactHead.hidden = toggle.hidden = more.hidden = !compact
        options.hidden = compact || !tabs.length
        scroll.hidden = !tabs.length
        for (const th of head.querySelectorAll('[data-key]')) {
          th.setAttribute(
            'aria-sort',
            th.dataset.key === sort ? (ascending ? 'ascending' : 'descending') : 'none',
          )
        }
        const focusedWindow = root.activeElement?.dataset.window
        clearRows()
        const sections = compact ? [{ tabs }] : visibleGroups
        for (const group of sections) {
          const body = compact
            ? table.createTBody()
            : windowBody(group, term ? searchCollapsed : collapsed)
          for (const tab of group.tabs) {
            const row = body.insertRow()
            rows.set(tab.id, row)
            const detail = element('th')
            detail.scope = 'row'
            detail.append(siteLabel(tab, compact))
            if (compact) {
              detail.title = tab.title
              row.append(detail)
              row.insertCell()
              row.insertCell()
              continue
            }
            detail.append(
              element('p', tab.title),
              element(
                'p',
                'Tab ' +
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
              detail.append(
                element('p', 'Shared PID · ' + counts.get(process.pid) + ' linked tabs'),
              )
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
            action(row, 'Close tab', () => closeTab(tab, group.windowNumber))
          }
        }
        if (compact) updateCompact()
        if (focusedWindow) {
          table
            .querySelector('[data-window="' + focusedWindow + '"]')
            ?.focus({ preventScroll: true })
        }
      }
      tabs.forEach((tab) => {
        const row = rows.get(tab.id)
        const process = reading(tab)
        if (compact) {
          const source = linked.has(tab.id) ? 'Process total'
            : estimates.get(tab.id)?.count > 1 ? 'Estimated range' : 'Estimate'
          row.cells[1].textContent = tab.discarded ? '—' : process?.cpuLabel ?? '—'
          row.cells[2].textContent = tab.discarded ? 'Unloaded' : process?.ramLabel ?? 'Unavailable'
          row.cells[1].title = row.cells[2].title = process ? source : ''
          return
        }
        row.cells[2].textContent = process?.cpuLabel ?? '—'
        row.cells[3].textContent = process?.ramLabel ?? '—'
      })
    } catch {
      rendered = ''
      clearRows()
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
