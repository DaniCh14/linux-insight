const dashboardOrigins = new Set(['http://127.0.0.1:4173', 'http://127.0.0.1:5173'])

// Only reuse images Firefox already supplied. A URL could contact the site again.
function localIcon(source) {
  if (typeof source !== 'string' || source.length > 131072) return null
  return /^data:image\/(?:png|jpeg|gif|webp|avif|x-icon|vnd\.microsoft\.icon|svg\+xml)(?:;[^,]*)?,/i.test(source)
    ? source
    : null
}

function describe(tab) {
  if (!tab.url || tab.incognito || !Number.isInteger(tab.id)) return null
  const url = new URL(tab.url)
  if (!['http:', 'https:'].includes(url.protocol) || dashboardOrigins.has(url.origin)) return null
  const youtube = url.protocol === 'https:' && /(^|\.)youtube\.com$/.test(url.hostname)
  return {
    id: tab.id,
    icon: localIcon(tab.favIconUrl),
    windowId: tab.windowId,
    url: tab.url,
    site: youtube ? 'YouTube' : url.hostname,
    title: tab.title || url.hostname,
    audible: Boolean(tab.audible),
    discarded: Boolean(tab.discarded),
  }
}

function listTabs(tabs) {
  const visible = tabs.map(describe).filter(Boolean)
  const icons = new Map()
  // Keep the lookup within this query, origin and Firefox container.
  const key = (tab) => (tab.cookieStoreId || '') + '|' + new URL(tab.url).origin
  const byId = new Map(tabs.map((tab) => [tab.id, tab]))
  for (const tab of visible) {
    if (tab.icon) icons.set(key(byId.get(tab.id)), tab.icon)
  }
  for (const tab of visible) {
    if (!tab.icon) tab.icon = icons.get(key(byId.get(tab.id))) ?? null
  }
  return visible
}

async function managerMinimized(tabs) {
  const managers = tabs.filter(
    (tab) => tab.active && !tab.incognito && tab.url === 'about:processes?groupby=tab',
  )
  if (!managers.length) return false
  try {
    const windows = await Promise.all(managers.map((tab) => browser.windows.get(tab.windowId)))
    return windows.every((window) => window.state === 'minimized')
  } catch {
    // A window can disappear during the query. Let the collector decide.
    return false
  }
}

async function handle(message, sender) {
  if (
    sender.id !== browser.runtime.id ||
    sender.frameId !== 0 ||
    !sender.tab ||
    sender.tab.incognito ||
    !dashboardOrigins.has(new URL(sender.url).origin)
  )
    return null
  if (message.type === 'list') {
    const tabs = await browser.tabs.query({})
    return { tabs: listTabs(tabs), minimized: await managerMinimized(tabs) }
  }
  if (message.type !== 'close' || !Number.isInteger(message.tab?.id)) return null
  const selected = message.tab
  try {
    const tab = await browser.tabs.get(selected.id)
    const current = describe(tab)
    if (
      !current ||
      tab.id === sender.tab.id ||
      tab.status === 'loading' ||
      current.windowId !== selected.windowId ||
      current.url !== selected.url ||
      current.title !== selected.title
    )
      return 'changed'
    await browser.tabs.remove(current.id)
    return 'closed'
  } catch {
    return 'unavailable'
  }
}

browser.runtime.onMessage.addListener(handle)
