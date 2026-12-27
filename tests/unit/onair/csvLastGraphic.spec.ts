import { describe, expect, it } from 'vitest'
import type { OnAirGroup } from '../../../src/shared/onair/contracts'
import { findLastCsvGraphic, isRefreshLastCsvKey } from '../../../src/features/onair/csvLastGraphic'

const group = (id: string): OnAirGroup => ({ id, name: id, kind: 'beta', titles: [], persons: [], locations: [], phones: [], waitTitleLocations: [] })
const title = (id: string, record: number) => ({ id, source: { file: 'titles.csv', record, line: record }, nr: id, title: id, supratitle: '', template: 'title' })
const key = (key: string, code: string, modifiers = {}) => ({ key, code, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...modifiers })

describe('CSV refresh and select last graphic', () => {
  it('recognizes U and physical Numpad0 even with Num Lock off', () => {
    expect(isRefreshLastCsvKey(key('u', 'KeyU'))).toBe(true)
    expect(isRefreshLastCsvKey(key('U', 'KeyU', { shiftKey: true }))).toBe(true)
    expect(isRefreshLastCsvKey(key('0', 'Numpad0'))).toBe(true)
    expect(isRefreshLastCsvKey(key('Insert', 'Numpad0'))).toBe(true)
    expect(isRefreshLastCsvKey(key('0', 'Digit0'))).toBe(false)
    expect(isRefreshLastCsvKey(key('u', 'KeyU', { ctrlKey: true }))).toBe(false)
    expect(isRefreshLastCsvKey(key('0', 'Numpad0', { shiftKey: true }))).toBe(false)
    expect(isRefreshLastCsvKey(key(' ', 'Space'))).toBe(false)
  })

  it.each(['1', '2', '3'])('keeps Numpad0 in title number %s0', prefix => {
    expect(isRefreshLastCsvKey(key('0', 'Numpad0'), prefix)).toBe(false)
    expect(isRefreshLastCsvKey(key('u', 'KeyU'), prefix)).toBe(true)
  })

  it('selects the last CSV title across groups in record order', () => {
    const first = group('first'), second = group('second')
    first.titles = [title('a', 2), title('c', 8)]
    second.titles = [title('b', 5)]
    expect(findLastCsvGraphic([first, second])).toEqual({ groupId: 'first', itemId: 'c' })
  })

  it('handles exports without titles or graphics', () => {
    const first = group('first')
    expect(findLastCsvGraphic([first])).toBeNull()
    first.persons = [{ id: 'person', source: { file: 'people.csv', record: 2, line: 2 }, name: 'Name', role: '', template: 'person' }]
    expect(findLastCsvGraphic([first])).toEqual({ groupId: 'first', itemId: 'person' })
  })
})
