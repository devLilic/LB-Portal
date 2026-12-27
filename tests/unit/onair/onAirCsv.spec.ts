import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSettingsStore } from '../../../electron/main/modules/settings/settingsStore'
import { createOnAirCsvService } from '../../../electron/main/onair/onAirCsvService'
import { assembleOnAirGroups, OnAirCsvError, parseOnAirCsvFile } from '../../../electron/main/onair/parseOnAirCsv'
import { replacePlasmaMosPlaylist, selectPlasmaMosPlaylist } from '../../../electron/main/onair/plasmaMosPlaylistStore'
import type { OnAirCsvFileName } from '../../../electron/main/onair/parseOnAirCsv'
import type { MosProjectsConfig } from '../../../src/shared/settings/mosProjects'

const tempDirs: string[] = []
const services: ReturnType<typeof createOnAirCsvService>[] = []
const names: OnAirCsvFileName[] = ['PA_titles.csv', 'PA_persons.csv', 'PA_locations.csv', 'PA_phones.csv', 'PA_wait_titles_locations.csv']
const telejurnalProjectId = 'test-telejurnal-csv'
const retrospectivaProjectId = 'test-retrospectiva-csv'
const defaultColumns: Record<string, Record<string, string>> = {
  titles: { Nr:'Nr', Titlu:'Titlu', Supratitlu:'Supratitlu', Template:'Template' },
  persons: { Sectiune:'Sectiune', Nume:'Nume', Functie:'Functie', Template:'Template' },
  locations: { Locatie:'Locatie', Template:'Template' },
  phones: { Nume:'Nume', Functie:'Functie', Image:'Image', Template:'Template' },
}

afterEach(() => {
  vi.unstubAllGlobals()
  while (services.length) services.pop()!.dispose()
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

function makeService(settingsDir: string, store: ReturnType<typeof createSettingsStore>, dependencies?: Parameters<typeof createOnAirCsvService>[2]) {
  const service = createOnAirCsvService(store, settingsDir, dependencies)
  services.push(service)
  return service
}

function fixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'onair-csv-'))
  tempDirs.push(root)
  const settingsDir = path.join(root, 'settings')
  const folder = path.join(root, 'csv')
  const otherFolder = path.join(root, 'other')
  const store = createSettingsStore(settingsDir)
  writeFixture(folder, {
    'PA_titles.csv': 'Nr;Titlu;Supratitlu;Template\n--- beta 1 - Nato ---;;;\n1;Titlu A;Supra;T-A\n--- INVITATI ---;;;\n2;Titlu B;;T-B\n',
    'PA_persons.csv': 'Sectiune;Nume;Functie;Template\n--- beta 1 - Nato ---;;;\n;Persoana;Rol;P-A\n--- Grup nou ---;;;\n;Persoana doar aici;Editor;P-B\n',
    'PA_locations.csv': 'Locatie\nChișinău\n',
    'PA_phones.csv': 'Nume;Functie;Image\nTelefon;Reporter;C:\\img\\a.jpg\n',
  })
  writeFixture(otherFolder, {
    'PA_titles.csv': 'Nr;Titlu;Supratitlu;Template\n9;Alt;Supra;T\n',
    'PA_persons.csv': 'Sectiune;Nume;Functie;Template\n;Alt persoana;Rol;P\n',
    'PA_locations.csv': 'Locatie\n',
    'PA_phones.csv': 'Nume;Functie;Image\n',
  })
  const config: MosProjectsConfig = {
    version: 2,
    activeProjectId: telejurnalProjectId,
    projects: [
      { id: telejurnalProjectId, name: 'Telejurnal test', kind: 'standalone', mode: 'csv', mappings: { version: 1, sections: ['titles','persons','locations','phones'].map(source=>({id:`section-${source}`,name:source,targets:[{id:`target-${source}`,template:`OUT-${source}`}],resumePlayDelayMs:100,sources:[],csvSource:{kind:source as 'titles'|'persons'|'locations'|'phones',fileName:`PA_${source}.csv`,columns:defaultColumns[source]!}})) }, onAirCsv: { format: 'pa-csv', folderPath: folder } },
      { id: retrospectivaProjectId, name: 'Retrospectiva test', kind: 'standalone', mode: 'csv', mappings: { version: 1, sections: [{ id:'section-titles', name:'titles', targets:[{id:'target-titles',template:'OUT'}], resumePlayDelayMs:100, sources:[], csvSource:{kind:'titles',fileName:'PA_titles.csv',columns:defaultColumns.titles!} }] }, onAirCsv: { format: 'pa-csv', folderPath: otherFolder } },
    ],
  }
  store.setSetting('mosMappings', config)
  return { root, settingsDir, folder, otherFolder, store }
}

function writeFixture(folder: string, contents: Partial<Record<OnAirCsvFileName, string>>) {
  mkdirSync(folder, { recursive: true })
  for (const name of names) if (contents[name] !== undefined) writeFileSync(path.join(folder, name), contents[name]!, 'utf8')
}

function configureFolder(config: MosProjectsConfig, projectId: string, folderPath: string): MosProjectsConfig {
  return {
    ...config,
    projects: config.projects.map(project => project.id === projectId ? { ...project, onAirCsv: { format: 'pa-csv', folderPath } } : project),
  }
}

describe('OnAir PA CSV parsing', () => {
  it('accepts BOM, quoted semicolons, escaped quotes, multiline values, and retains value whitespace/order', () => {
    const csv = '\uFEFFNr;Titlu;Supratitlu;Template\r\n1;"A; B";"say ""hello""\r\nagain"; T  \r\n'
    const rows = parseOnAirCsvFile('PA_titles.csv', Buffer.from(csv, 'utf8'))
    expect(rows).toEqual([{ file: 'PA_titles.csv', values: ['1', 'A; B', 'say "hello"\r\nagain', ' T  '], record: 2, line: 2 }])
  })

  it('accepts headers-only files and reports a missing or malformed header with file and record', () => {
    expect(parseOnAirCsvFile('PA_phones.csv', Buffer.from('Nume;Functie;Image\n'))).toEqual([])
    expect(() => parseOnAirCsvFile('PA_titles.csv', Buffer.from('Nr;Titlu;Template\n'))).toThrowError(OnAirCsvError)
  })

  it('retains optional Location and Phone templates and supplies empty values for older CSV headers', () => {
    const oldLocations = parseOnAirCsvFile('PA_locations.csv', Buffer.from('Locatie\nChișinău\n'))
    const newLocations = parseOnAirCsvFile('PA_locations.csv', Buffer.from('Locatie;Template\nChișinău;03_Locatie\n'))
    const oldPhones = parseOnAirCsvFile('PA_phones.csv', Buffer.from('Nume;Functie;Image\nTelefon;Reporter;C:\\img\\a.jpg\n'))
    const newPhones = parseOnAirCsvFile('PA_phones.csv', Buffer.from('Nume;Functie;Image;Template\nTelefon;Reporter;C:\\img\\a.jpg;04_Telefon\n'))
    expect(oldLocations[0]?.values).toEqual(['Chișinău', ''])
    expect(newLocations[0]?.values).toEqual(['Chișinău', '03_Locatie'])
    expect(oldPhones[0]?.values).toEqual(['Telefon', 'Reporter', 'C:\\img\\a.jpg', ''])
    expect(newPhones[0]?.values).toEqual(['Telefon', 'Reporter', 'C:\\img\\a.jpg', '04_Telefon'])
  })

  it('records physical source lines across blank rows and multiline values', () => {
    const csv = 'Nr;Titlu;Supratitlu;Template\r\n\r\n1;"Prima\r\na doua";;T\r\n'
    const row = parseOnAirCsvFile('PA_titles.csv', Buffer.from(csv))[0]
    expect(row).toMatchObject({ record: 2, line: 3, values: ['1', 'Prima\r\na doua', '', 'T'] })
  })

  it('groups by section markers, keeps persons-only groups after title groups, and routes invite data to INVITATI', () => {
    const titleRows = parseOnAirCsvFile('PA_titles.csv', Buffer.from('Nr;Titlu;Supratitlu;Template\n--- beta 1 ---;;;\n1;A;;T\n--- INVITATI ---;;;\n2;B;;T\n'))
    const personRows = parseOnAirCsvFile('PA_persons.csv', Buffer.from('Sectiune;Nume;Functie;Template\n--- beta 1 ---;;;\n;P;R;T\n--- Numai persoane ---;;;\n;Q;R;T\n'))
    const locations = parseOnAirCsvFile('PA_locations.csv', Buffer.from('Locatie\nCHIȘINĂU\n'))
    const phones = parseOnAirCsvFile('PA_phones.csv', Buffer.from('Nume;Functie;Image\nTelefon;Rol;C:\\i.jpg\n'))
    const groups = assembleOnAirGroups('p', titleRows, personRows, locations, phones)
    expect(groups.map(group => group.name)).toEqual(['beta 1', 'INVITATI', 'Numai persoane'])
    expect(groups[0]?.persons[0]?.name).toBe('P')
    expect(groups[2]?.persons[0]?.name).toBe('Q')
    expect(groups[1]).toMatchObject({ kind: 'invited', locations: [{ location: 'CHIȘINĂU' }], phones: [{ name: 'Telefon' }] })
    expect(groups[0]?.titles[0]?.source).toEqual({ file: 'PA_titles.csv', record: 3, line: 3 })
  })

  it('keeps repeated marker occurrences distinct and rejects data hidden on a marker row', () => {
    const titles = parseOnAirCsvFile('PA_titles.csv', Buffer.from('Nr;Titlu;Supratitlu;Template\n--- beta 1 ---;;;\n1;A;;T\n--- beta 1 ---;;;\n2;B;;T\n'))
    const groups = assembleOnAirGroups('p', titles, [], [], [])
    expect(groups).toHaveLength(2)
    expect(groups[0]?.titles[0]?.title).toBe('A')
    expect(groups[1]?.titles[0]?.title).toBe('B')
    const malformed = parseOnAirCsvFile('PA_titles.csv', Buffer.from('Nr;Titlu;Supratitlu;Template\n--- beta 1 ---;hidden;;\n'))
    expect(() => assembleOnAirGroups('p', malformed, [], [], [])).toThrow(/empty remaining columns/)
  })
})

describe('OnAir PA CSV service', () => {
  it('persists only a valid Plasma server origin', () => {
    const { store } = fixture()
    expect(store.setSetting('plasmaConnection', { baseUrl: 'https://plasma.example.test/' })).toEqual({ baseUrl: 'https://plasma.example.test' })
    expect(() => store.setSetting('plasmaConnection', { baseUrl: 'https://user:secret@plasma.example.test/path' })).toThrow(/origin/i)
  })

  it('pulls a configured Plasma playlist with the receiver key and stores it under the local project ID', async () => {
    const { settingsDir, store } = fixture()
    const projects = store.getSetting('mosMappings') as MosProjectsConfig
    const projectId = 'sport-local-id'
    store.setSetting('mosMappings', {
      ...projects,
      projects: [...projects.projects, { id: projectId, name: 'Sport', kind: 'standalone', mode: 'plasma', plasmaPlaylistTitle: 'SPORT 19:42-19:52', mappings: { version: 1, sections: [] } }],
    })
    store.setSetting('plasmaConnection', { baseUrl: 'https://plasma.example.test' })
    mkdirSync(settingsDir, { recursive: true })
    writeFileSync(path.join(settingsDir, 'lb-portal-receiver.json'), JSON.stringify({ accessKey: 'a'.repeat(64) }))
    const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({
      snapshot: { playlistId: 'playlist-42', playlistTitle: 'SPORT 19:42-19:52', updatedAt: '2026-11-15T10:00:00.000Z', groups: [{ id: 'beta-1', technicalTitle: 'MD SPORT', items: [{ id: 'mos-1', template: '06_Sport', values: { Titlu: 'Finala' }, order: 0 }] }] },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)

    const service = makeService(settingsDir, store)
    const result = await service.preparePlasmaSnapshot(projectId)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://plasma.example.test/api/lb-portal/onair/playlist')
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({ Authorization: `Bearer ${'a'.repeat(64)}` })
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ sourceTitle: 'SPORT 19:42-19:52' })
    expect(result.snapshot).toMatchObject({ projectId, source: 'plasma-mos', sourcePlaylistId: 'playlist-42', groups: [{ id: 'beta-1', name: 'MD SPORT', plasmaMosItems: [{ template: '06_Sport', values: { Titlu: 'Finala' } }] }] })
    expect(result.error).toBeNull()
    vi.unstubAllGlobals()
  })

  it('lists and persists an explicit Plasma edition selection while retaining the previous selection on failure', async () => {
    const { settingsDir, store } = fixture()
    const config = store.getSetting('mosMappings') as MosProjectsConfig
    const projectId = 'edition-project'
    store.setSetting('mosMappings', { ...config, projects: [...config.projects, { id: projectId, name: 'Sport', kind: 'standalone', mode: 'plasma', plasmaPlaylistTitle: 'Sport', mappings: { version: 1, sections: [] } }] })
    store.setSetting('plasmaConnection', { baseUrl: 'https://plasma.example.test' })
    mkdirSync(settingsDir, { recursive: true })
    writeFileSync(path.join(settingsDir, 'lb-portal-receiver.json'), JSON.stringify({ accessKey: 'b'.repeat(64) }))
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      if (body.action === 'catalog') return new Response(JSON.stringify({ editions: [13, 19].map(hour => ({ sourceTitle: 'Sport', date: '2026-12-15', scheduled: true, playlistId: `edition-${hour}`, workAt: `2026-12-15T${hour}:00:00.000Z`, playlistTitle: `Sport ${hour}`, updatedAt: '2026-12-15T10:00:00.000Z' })) }), { status: 200 })
      return new Response(JSON.stringify({ snapshot: { playlistId: 'edition-19', sourceTitle: 'Sport', date: '2026-12-15', workAt: '2026-12-15T19:00:00.000Z', playlistTitle: 'Sport 19', updatedAt: '2026-12-15T10:00:00.000Z', groups: [{ id: 'story-19', technicalTitle: 'MD SPORT', items: [{ id: 'graphic-19', template: '11_Vox', values: [], order: 0 }] }] } }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)
    const service = makeService(settingsDir, store)
    const editions = await service.listPlasmaEditions(projectId, '2026-12-15')
    expect(editions.map(item => item.playlistId)).toEqual(['edition-13', 'edition-19'])
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ action: 'catalog', date: '2026-12-15', titles: ['Sport'] })
    const selected = await service.preparePlasmaSnapshot(projectId, { sourceTitle: ' sport ', date: '2026-12-15', playlistId: 'edition-19' })
    expect(selected.snapshot).toMatchObject({ sourcePlaylistId: 'edition-19', sourceTitle: 'Sport', editionDate: '2026-12-15', workAt: '2026-12-15T19:00:00.000Z' })
    expect(selected.snapshot?.groups[0]?.plasmaMosItems?.[0]?.values).toEqual({})
    fetchMock.mockImplementationOnce(async () => { throw new Error('offline') })
    const failed = await service.preparePlasmaSnapshot(projectId, { sourceTitle: 'Sport', date: '2026-12-15', playlistId: 'edition-13' })
    expect(failed.snapshot?.sourcePlaylistId).toBe('edition-19')
    expect(failed.error?.code).toBe('PLASMA_UNAVAILABLE')
    expect(service.getSnapshot(projectId).snapshot?.sourcePlaylistId).toBe('edition-19')
    vi.unstubAllGlobals()
  })

  it('reports the exact safe reason Plasma returned for a historical edition failure', async () => {
    const { settingsDir, store } = fixture()
    const config = store.getSetting('mosMappings') as MosProjectsConfig
    const projectId = 'edition-error-project'
    store.setSetting('mosMappings', { ...config, projects: [...config.projects, { id: projectId, name: 'Sport', kind: 'standalone', mode: 'plasma', plasmaPlaylistTitle: 'Sport', mappings: { version: 1, sections: [] } }] })
    store.setSetting('plasmaConnection', { baseUrl: 'https://plasma.example.test' })
    mkdirSync(settingsDir, { recursive: true })
    writeFileSync(path.join(settingsDir, 'lb-portal-receiver.json'), JSON.stringify({ accessKey: 'c'.repeat(64) }))
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Ediția ENPS exactă nu mai este disponibilă.' }), { status: 404, headers: { 'Content-Type': 'application/json' } })))

    const result = await makeService(settingsDir, store).preparePlasmaSnapshot(projectId, { sourceTitle: 'Sport', date: '2026-12-14', selectionId: 'a'.repeat(64) })

    expect(result.error).toEqual({ code: 'PLASMA_UNAVAILABLE', detail: 'HTTP 404: Ediția ENPS exactă nu mai este disponibilă.' })
    vi.unstubAllGlobals()
  })

  it('requests one five-day Plasma edition catalog for the OnAir selector', async () => {
    const { settingsDir, store } = fixture()
    const config = store.getSetting('mosMappings') as MosProjectsConfig
    const projectId = 'edition-range-project'
    store.setSetting('mosMappings', { ...config, projects: [...config.projects, { id: projectId, name: 'Sport', kind: 'standalone', mode: 'plasma', plasmaPlaylistTitle: 'Sport', mappings: { version: 1, sections: [] } }] })
    store.setSetting('plasmaConnection', { baseUrl: 'https://plasma.example.test' })
    mkdirSync(settingsDir, { recursive: true })
    writeFileSync(path.join(settingsDir, 'lb-portal-receiver.json'), JSON.stringify({ accessKey: 'd'.repeat(64) }))
    const editions = ['2026-12-12','2026-12-13','2026-12-14','2026-12-15','2026-12-16'].map(date => ({ sourceTitle: 'Sport', date, scheduled: true, playlistId: `playlist-${date}`, workAt: `${date}T19:00:00.000Z` }))
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      expect(JSON.parse(String(init?.body))).toEqual({ action: 'catalog-range', from: '2026-12-12', to: '2026-12-16', titles: ['Sport'] })
      return new Response(JSON.stringify({ editions }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await makeService(settingsDir, store).listPlasmaEditionsRange(projectId, '2026-12-12', '2026-12-16')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.map(item => item.date)).toEqual(['2026-12-12','2026-12-13','2026-12-14','2026-12-15','2026-12-16'])
    vi.unstubAllGlobals()
  })

  it('keeps a cached Plasma playlist when the configured server cannot be reached', async () => {
    const { settingsDir, store } = fixture()
    const projects = store.getSetting('mosMappings') as MosProjectsConfig
    const projectId = 'sport-local-id'
    store.setSetting('mosMappings', {
      ...projects,
      projects: [...projects.projects, { id: projectId, name: 'Sport', kind: 'standalone', mode: 'plasma', plasmaPlaylistTitle: 'Sport', mappings: { version: 1, sections: [] } }],
    })
    store.setSetting('plasmaConnection', { baseUrl: 'https://plasma.example.test' })
    await replacePlasmaMosPlaylist(settingsDir, { projectId, snapshot: { playlistId: 'old', playlistTitle: 'Sport', updatedAt: '2026-11-15T09:00:00.000Z', groups: [{ id: 'beta-old', technicalTitle: 'MD 1', items: [] }] } })
    await selectPlasmaMosPlaylist(settingsDir, projectId, 'old')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))

    const service = makeService(settingsDir, store)
    const result = await service.preparePlasmaSnapshot(projectId)

    expect(result.snapshot?.sourcePlaylistId).toBe('old')
    expect(result.error?.code).toBe('PLASMA_UNAVAILABLE')
    vi.unstubAllGlobals()
  })

  it('shows a persisted Plasma MOS playlist as ordered Beta groups without requiring CSV configuration', async () => {
    const { settingsDir, store } = fixture()
    const config = store.getSetting('mosMappings') as MosProjectsConfig
    const plasmaProjectId = 'sport-plasma-project'
    store.setSetting('mosMappings', {
      ...config,
      projects: [...config.projects, { id: plasmaProjectId, name: 'Sport', kind: 'standalone', mode: 'plasma', plasmaPlaylistTitle: 'Sport', mappings: { version: 1, sections: [] } }],
    })
    await replacePlasmaMosPlaylist(settingsDir, {
      projectId: plasmaProjectId,
      snapshot: {
        playlistId: 'enps-sport', playlistTitle: 'Sport', updatedAt: '2026-11-13T12:00:00.000Z',
        groups: [
          { id: 'story-1', technicalTitle: 'MD SPORT 1', items: [
            { id: 'graphic-2', template: '06_Sport', values: { Titlu: 'Al doilea' }, order: 1 },
            { id: 'graphic-1', template: '05_Sport', values: { Titlu: 'Meciul de azi' }, order: 0 },
          ] },
          { id: 'story-2', technicalTitle: 'MD SPORT 2', items: [{ id: 'graphic-2', template: '06_Sport', values: { Titlu: 'Rezultate' }, order: 0 }] },
          { id: 'story-3', technicalTitle: 'MD SPORT 3', items: [] },
        ],
      },
    })
    await selectPlasmaMosPlaylist(settingsDir, plasmaProjectId, 'enps-sport')

    const service = makeService(settingsDir, store)
    const result = service.getSnapshot(plasmaProjectId)

    expect(result.snapshot).toMatchObject({
      projectId: plasmaProjectId,
      source: 'plasma-mos',
      sourcePlaylistId: 'enps-sport',
      groups: [
        { id: 'story-1', name: 'MD SPORT 1', kind: 'beta', plasmaMosItems: [
          { id: 'graphic-1', template: '05_Sport', values: { Titlu: 'Meciul de azi' }, order: 0 },
          { id: 'graphic-2', template: '06_Sport', values: { Titlu: 'Al doilea' }, order: 1 },
        ] },
        { id: 'story-2', name: 'MD SPORT 2', kind: 'beta', plasmaMosItems: [{ id: 'graphic-2', template: '06_Sport', values: { Titlu: 'Rezultate' }, order: 0 }] },
        { id: 'story-3', name: 'MD SPORT 3', kind: 'beta', plasmaMosItems: [] },
      ],
    })
    expect(result.error).toBeNull()
  })

  it('isolates project snapshots and keeps the last good snapshot after a bad refresh', async () => {
    const { folder, store } = fixture()
    const service = makeService(path.join(path.dirname(folder), 'settings'), store)
    const first = await service.refresh(telejurnalProjectId)
    const second = await service.refresh(retrospectivaProjectId)
    expect(first.snapshot?.groups[0]?.titles[0]?.title).toBe('Titlu A')
    expect(second.snapshot?.groups[0]?.titles[0]?.title).toBe('Alt')
    expect(service.getSnapshot(telejurnalProjectId).snapshot?.projectId).toBe(telejurnalProjectId)

    writeFileSync(path.join(folder, 'PA_titles.csv'), 'bad;header\n', 'utf8')
    const failed = await service.refresh(telejurnalProjectId)
    expect(failed.error?.code).toBe('INVALID_CSV')
    expect(failed.snapshot?.groups[0]?.titles[0]?.title).toBe('Titlu A')
    expect(service.getSnapshot(retrospectivaProjectId).snapshot?.groups[0]?.titles[0]?.title).toBe('Alt')
  })

  it('reports missing files and configured source changes without reading at startup', async () => {
    const { folder, otherFolder, store } = fixture()
    const service = makeService(path.join(path.dirname(folder), 'settings'), store)
    const titlePath = path.join(folder, 'PA_titles.csv')
    const titles = readFileSync(titlePath)
    unlinkSync(titlePath)
    expect(service.getSnapshot(telejurnalProjectId).snapshot).toBeNull()
    expect(await service.refresh(telejurnalProjectId)).toMatchObject({ error: { code: 'READ_FAILED', file: 'PA_titles.csv' } })

    writeFileSync(titlePath, titles)
    const loaded = await service.refresh(telejurnalProjectId)
    expect(loaded.snapshot).not.toBeNull()
    store.setSetting('mosMappings', configureFolder(store.getSetting('mosMappings') as MosProjectsConfig, telejurnalProjectId, otherFolder))
    expect(service.getSnapshot(telejurnalProjectId)).toMatchObject({ snapshot: null, error: { code: 'SOURCE_CHANGED' } })
  })

  it('rejects an A to B to A settings change while the original source is being read', async () => {
    const { folder, otherFolder, store } = fixture()
    const fs = await import('node:fs')
    let flipped = false
    const service = makeService(path.join(path.dirname(folder), 'settings'), store, {
      stat: async filePath => fs.statSync(filePath),
      readFile: async filePath => {
        const content = readFileSync(filePath)
        if (!flipped) {
          flipped = true
          const config = store.getSetting('mosMappings') as MosProjectsConfig
          store.setSetting('mosMappings', configureFolder(config, telejurnalProjectId, otherFolder))
          store.setSetting('mosMappings', configureFolder(store.getSetting('mosMappings') as MosProjectsConfig, telejurnalProjectId, folder))
        }
        return content
      },
    })
    const result = await service.refresh(telejurnalProjectId)
    expect(result.error?.code).toBe('SOURCE_CHANGED')
    expect(result.snapshot).toBeNull()
  })

  it('retries a batch when one CSV changes during the read', async () => {
    const { folder, store } = fixture()
    const fs = await import('node:fs')
    let changed = false
    const service = makeService(path.join(path.dirname(folder), 'settings'), store, {
      stat: async filePath => fs.statSync(filePath),
      readFile: async filePath => {
        const content = readFileSync(filePath)
        if (!changed && path.basename(filePath) === 'PA_titles.csv') {
          changed = true
          writeFileSync(filePath, 'Nr;Titlu;Supratitlu;Template\n8;Updated;;T\n', 'utf8')
        }
        return content
      },
    })
    const result = await service.refresh(telejurnalProjectId)
    expect(result.error).toBeNull()
    expect(result.snapshot?.groups[0]?.titles[0]?.title).toBe('Updated')
  })

  it('coalesces concurrent refreshes for the same project', async () => {
    const { folder, store } = fixture()
    let beginRead!: () => void
    let releaseRead!: () => void
    const started = new Promise<void>(resolve => { beginRead = resolve })
    const gate = new Promise<void>(resolve => { releaseRead = resolve })
    let reads = 0
    const fs = await import('node:fs')
    const service = makeService(path.join(path.dirname(folder), 'settings'), store, {
      stat: async filePath => fs.statSync(filePath),
      readFile: async filePath => {
        reads += 1
        if (reads === 1) {
          beginRead()
          await gate
        }
        return readFileSync(filePath)
      },
    })
    const first = service.refresh(telejurnalProjectId)
    await started
    const second = service.refresh(telejurnalProjectId)
    expect(second).toBe(first)
    releaseRead()
    const [firstResult, secondResult] = await Promise.all([first, second])
    expect(firstResult.snapshot).not.toBeNull()
    expect(secondResult.snapshot).toEqual(firstResult.snapshot)
    expect(reads).toBe(4)
    expect(firstResult.busy).toBe(false)
  })

  it('reads only CSV files selected by sections and accepts sections with no CSV source', async () => {
    const { folder, store } = fixture()
    const config = store.getSetting('mosMappings') as MosProjectsConfig
    store.setSetting('mosMappings', { ...config, projects: config.projects.map(project => project.id === telejurnalProjectId ? {
      ...project,
      mappings: { version: 1, sections: [
        { id: 'titles-only', name: 'Titluri', targets: [{ id: 'target', template: 'OUT' }], resumePlayDelayMs: 100, sources: [], csvSource: { kind:'titles', fileName:'PA_titles.csv', columns:defaultColumns.titles! } },
        { id: 'manual', name: 'Fără sursă', targets: [{ id: 'target-manual', template: 'MANUAL' }], resumePlayDelayMs: 100, sources: [] },
      ] },
    } : project) })
    const readPaths: string[] = []
    const fs = await import('node:fs')
    const service = makeService(path.join(path.dirname(folder), 'settings'), store, {
      stat: async filePath => { readPaths.push(path.basename(filePath)); return fs.statSync(filePath) },
      readFile: async filePath => { readPaths.push(path.basename(filePath)); return readFileSync(filePath) },
    })
    const result = await service.refresh(telejurnalProjectId)
    expect(result.error).toBeNull()
    expect(result.snapshot?.groups[0]?.titles[0]?.title).toBe('Titlu A')
    expect(readPaths).toEqual(['PA_titles.csv','PA_titles.csv','PA_titles.csv'])
  })

  it('publishes an empty snapshot without touching the folder when no section has a CSV source', async () => {
    const { folder, store } = fixture()
    const config = store.getSetting('mosMappings') as MosProjectsConfig
    store.setSetting('mosMappings', { ...config, projects: config.projects.map(project => project.id === telejurnalProjectId ? {
      ...project,
      mappings: { version: 1, sections: [{ id:'manual', name:'Manual', targets:[{id:'target',template:'OUT'}], resumePlayDelayMs:100, sources:[] }] },
    } : project) })
    const service = makeService(path.join(path.dirname(folder), 'settings'), store, {
      stat: async () => { throw new Error('unselected CSV should not be inspected') },
      readFile: async () => { throw new Error('unselected CSV should not be read') },
    })
    const result = await service.refresh(telejurnalProjectId)
    expect(result).toMatchObject({ error:null, snapshot:{ groups:[] } })
  })

  it('loads a configured filename and maps custom CSV headers to title fields', async () => {
    const { folder, store } = fixture()
    const fileName = 'editorial-titles.csv'
    writeFileSync(path.join(folder, fileName), 'Poziție;Poveste;Supratema;Grafică\n01;Titlu personalizat;SUPRA;TITLU_X\n', 'utf8')
    const config = store.getSetting('mosMappings') as MosProjectsConfig
    store.setSetting('mosMappings', { ...config, projects: config.projects.map(project => project.id === telejurnalProjectId ? {
      ...project,
      mappings: { version: 1, sections: [{ id:'custom-title', name:'Titluri', targets:[{id:'target',template:'OUT'}], resumePlayDelayMs:100, sources:[], csvSource:{kind:'titles',fileName,columns:{Nr:'Poziție',Titlu:'Poveste',Supratitlu:'Supratema',Template:'Grafică'}} }] },
    } : project) })
    const service = makeService(path.join(path.dirname(folder), 'settings'), store)
    const result = await service.refresh(telejurnalProjectId)
    expect(result.error).toBeNull()
    expect(result.snapshot?.groups[0]?.titles[0]).toMatchObject({ nr:'01', title:'Titlu personalizat', supratitle:'SUPRA', template:'TITLU_X', source:{file:fileName} })
  })
})
