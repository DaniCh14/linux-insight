// Keep tab metadata in Firefox's isolated content script, outside the page API.
if (['http://127.0.0.1:4173', 'http://127.0.0.1:5173'].includes(location.origin)) {
  const panel = document.createElement('div')
  const root = panel.attachShadow({ mode: 'closed' })
  const element = (tag, text) => {
    const node = document.createElement(tag)
    node.textContent = text
    return node
  }
  const heading = element('strong', 'Firefox tabs')
  const note = element('p', '')
  const status = element('p', '')
  status.setAttribute('role', 'status')
  const list = element('div', '')
  root.append(
    element(
      'style',
      `
    :host {display:block;padding:0 20px 16px}
    p {font-size:14px;color:var(--muted);margin:6px 0}
    p:empty {display:none}
    article {display:flex;gap:12px;align-items:center;justify-content:space-between;
      border-top:1px solid var(--line);padding:12px 0;overflow-wrap:anywhere}
    button {flex:none;font:inherit;font-size:14px;color:var(--warning);background:var(--hover);
      border:none;border-radius:8px;cursor:pointer;padding:9px 12px}
    button:focus-visible {outline:3px solid var(--highlight)}
  `,
    ),
    heading,
    note,
    status,
    list,
  )

  let busy = false
  let rendered = ''
  let generation = 0
  async function refresh() {
    const mount = document.getElementById('linux-insight-tabs')
    if (!mount || document.hidden || busy) return
    if (panel.parentNode !== mount) mount.append(panel)
    const request = ++generation
    const term = mount.dataset.search || ''
    try {
      const result = await browser.runtime.sendMessage({ type: 'list' })
      if (request !== generation || busy || !mount.isConnected) return
      const tabs = result.tabs.filter((tab) => (tab.site + ' ' + tab.title).toLowerCase().includes(term))
      mount.dataset.connected = 'true'
      mount.dataset.found = String(tabs.length > 0)
      const key = JSON.stringify([result.allSites, tabs])
      if (key === rendered) return
      rendered = key
      heading.textContent = 'Firefox tabs · ' + tabs.length
      note.textContent = result.allSites
        ? 'Individual web tabs in this profile.'
        : 'YouTube only. Click the Linux Insight Tabs toolbar icon to include other websites.'
      list.replaceChildren()
      for (const tab of tabs) {
        const row = element('article', '')
        const detail = element('div', '')
        detail.append(
          element('strong', tab.site),
          element('p', tab.title),
          element(
            'p',
            'Window ' + tab.windowId + ' · Tab ' + tab.id + (tab.audible ? ' · Playing audio' : ''),
          ),
        )
        const close = element('button', 'Close tab')
        close.addEventListener('click', async (event) => {
          if (!event.isTrusted || busy || !row.isConnected) return
          busy = true
          try {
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
          } catch {
            status.textContent = 'Could not confirm closure. Check Firefox.'
          } finally {
            busy = false
            refresh()
          }
        })
        row.append(detail, close)
        list.append(row)
      }
    } catch {
      rendered = ''
      list.replaceChildren()
      delete mount.dataset.connected
      delete mount.dataset.found
      note.textContent = 'Reconnect the extension and reload the dashboard.'
    }
  }
  const observer = new MutationObserver(() => {
    const mount = document.getElementById('linux-insight-tabs')
    if (mount && (panel.parentNode !== mount || mount.dataset.search !== panel.dataset.search)) {
      panel.dataset.search = mount.dataset.search
      refresh()
    }
  })
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-search'],
  })
  document.addEventListener('visibilitychange', refresh)
  setInterval(refresh, 2000)
  refresh()
}
