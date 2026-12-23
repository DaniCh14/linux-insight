// The incoming matches are already sorted by the selected column.
function groupWindows(allTabs, matches) {
  const groups = new Map()
  for (const { windowId } of allTabs) {
    if (!groups.has(windowId)) groups.set(windowId, { windowId, total: 0, tabs: [] })
    groups.get(windowId).total++
  }
  for (const tab of matches) groups.get(tab.windowId).tabs.push(tab)
  // Number all eligible windows before hiding groups with no search matches.
  return [...groups.values()]
    .sort((a, b) => a.windowId - b.windowId)
    .map((group, index) => ({ ...group, windowNumber: index + 1 }))
}
