import type { OnAirGroup } from '../../shared/onair/contracts'

export interface CsvGraphicSelection {
  groupId: string
  itemId: string
}

// Titles follow CSV record order. Groups may also contain other graphic types.
export function findLastCsvGraphic(groups: OnAirGroup[]): CsvGraphicSelection | null {
  let lastTitle: { groupId: string; item: OnAirGroup['titles'][number] } | null = null
  for (const group of groups) {
    for (const item of group.titles) {
      if (!lastTitle || item.source.file !== lastTitle.item.source.file || item.source.record >= lastTitle.item.source.record) {
        lastTitle = { groupId: group.id, item }
      }
    }
  }
  if (lastTitle) return { groupId: lastTitle.groupId, itemId: lastTitle.item.id }

  // An export without titles can still contain playable graphics.
  for (const group of [...groups].reverse()) {
    const items = [...group.persons, ...group.locations, ...group.phones, ...group.waitTitleLocations]
    const item = items.at(-1)
    if (item) return { groupId: group.id, itemId: item.id }
  }
  return null
}

export function isRefreshLastCsvKey(event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey'>, pendingDigits = ''): boolean {
  if (event.ctrlKey || event.altKey || event.metaKey) return false
  return (event.code === 'Numpad0' && !event.shiftKey && !pendingDigits) || event.key.toLowerCase() === 'u'
}
