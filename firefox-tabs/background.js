const dashboardOrigins = new Set(['http://127.0.0.1:4173', 'http://127.0.0.1:5173'])

function describe(tab) {
  if (!tab.url || tab.incognito || !Number.isInteger(tab.id)) return null
  const url = new URL(tab.url)
  if (!['http:', 'https:'].includes(url.protocol) || dashboardOrigins.has(url.origin)) return null
  const youtube = url.protocol === 'https:' && /(^|\.)youtube\.com$/.test(url.hostname)
  return {
    id: tab.id,
    windowId: tab.windowId,
    url: tab.url,
    site: youtube ? 'YouTube' : url.hostname,
    title: tab.title || url.hostname,
    audible: Boolean(tab.audible),
    discarded: Boolean(tab.discarded),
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
    return { tabs: tabs.map(describe).filter(Boolean) }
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
