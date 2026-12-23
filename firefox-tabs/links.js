// Associations live in one dashboard only. A Firefox tab ID is never a Linux PID.
class ProcessLinks {
  #links = new Map()
  link(tab, process) {
    this.#links.set(tab.id, { url: tab.url, pid: process.pid, start: process.start })
  }
  importSites(text, tabs, processes) {
    // Firefox labels isolated processes with the site origin and a numeric PID.
    // Ignore labelled containers, service workers and private process entries.
    const sites = new Map()
    const clean = text.replace(/[\u2066-\u2069]/g, '')
    for (const match of clean.matchAll(/(?:^|\s|(?<=\)))(https?:\/\/[^\s/?#@]+)\s+\((\d+)\)/gi)) {
      let site
      try {
        site = new URL(match[1])
      } catch {
        continue
      }
      if (!sites.has(site.origin)) sites.set(site.origin, { site, pids: new Set() })
      sites.get(site.origin).pids.add(Number(match[2]))
    }

    let count = 0
    for (const tab of tabs) {
      if (tab.discarded || this.#links.has(tab.id)) continue
      const url = new URL(tab.url)
      const candidates = new Set()
      for (const { site, pids } of sites.values()) {
        if (site.protocol !== url.protocol || (site.port && site.port !== url.port)) continue
        if (url.hostname === site.hostname || url.hostname.endsWith('.' + site.hostname)) {
          for (const pid of pids) candidates.add(pid)
        }
      }
      if (candidates.size !== 1) continue
      const process = processes?.find((item) => candidates.has(item.pid))
      if (process) {
        this.link(tab, process)
        count++
      }
    }
    return count
  }
  clear(id) {
    this.#links.delete(id)
  }
  update(tabs, processes) {
    const linked = new Map()
    for (const [id, link] of this.#links) {
      const tab = tabs.find((item) => item.id === id)
      const process = processes?.find((item) => item.pid === link.pid && item.start === link.start)
      if (!tab || tab.discarded || tab.url !== link.url || (processes && !process)) {
        this.clear(id)
      } else if (process) {
        linked.set(id, process)
      }
    }
    return linked
  }
}
