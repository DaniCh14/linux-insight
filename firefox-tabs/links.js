// Associations live in one dashboard only. A Firefox tab ID is never a Linux PID.
class ProcessLinks {
  #links = new Map()
  link(tab, process) {
    this.#links.set(tab.id, { url: tab.url, pid: process.pid, start: process.start })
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
