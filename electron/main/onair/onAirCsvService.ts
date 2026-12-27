import { readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { readPlasmaMosPlaylistsSync, readSelectedPlasmaMosPlaylistIdSync, replacePlasmaMosPlaylist, selectPlasmaMosPlaylist, validatePlasmaMosPlaylist, type StoredPlasmaMosPlaylist } from './plasmaMosPlaylistStore'
import { readLBPortalReceiverAccessKey } from '../ingress/LBPortalReceiver'
import type {
  OnAirError,
  OnAirGroup,
  OnAirProjectSummary,
  OnAirSnapshot,
  OnAirState,
} from '../../../src/shared/onair/contracts'
import { normalizeMosProjects, plasmaTitles, type MosProject } from '../../../src/shared/settings/mosProjects'
import type { SettingsKey, AppSettings } from '../../../src/shared/settings/types'
import { subscribeSettingsChanges, type SettingsStore } from '../modules/settings/settingsStore'
import { assembleOnAirGroups, OnAirCsvError, parseOnAirCsvFile, parseOnAirCsvHeaders, type OnAirCsvFileKind, type OnAirCsvFileName } from './parseOnAirCsv'

const maxAttempts = 3
type CsvSourceConfig = { kind: OnAirCsvFileKind; fileName: string; columns?: Record<string, string> }

interface CachedSnapshot {
  snapshot: OnAirSnapshot
  generation: number
}

export interface OnAirCsvService {
  listProjects(): OnAirProjectSummary[]
  listCsvFiles(folderPath: string): Promise<string[]>
  readCsvHeaders(folderPath: string, fileName: string): Promise<string[]>
  getSnapshot(projectId: string): OnAirState
  refresh(projectId: string): Promise<OnAirState>
  preparePlasmaSnapshot(projectId: string, selection?: { sourceTitle: string; date: string; playlistId?: string; selectionId?: string }): Promise<OnAirState>
  listPlasmaEditions(projectId: string, date: string, titles?: string[]): Promise<import('../../../src/shared/onair/contracts').PlasmaEdition[]>
  listPlasmaEditionsRange(projectId: string, fromDate: string, toDate: string, titles?: string[]): Promise<import('../../../src/shared/onair/contracts').PlasmaEdition[]>
  dispose(): void
}

export interface OnAirCsvServiceDependencies {
  readFile(filePath: string): Promise<Buffer>
  readdir?(folderPath: string, options: { withFileTypes: true }): Promise<Array<{ name: string; isFile(): boolean }>>
  stat(filePath: string): Promise<{ dev: number | bigint; ino: number | bigint; size: number; mtimeMs: number; ctimeMs: number; isFile(): boolean }>
}

export function createOnAirCsvService(
  settingsStore: SettingsStore,
  settingsDirectory: string,
  dependencies: OnAirCsvServiceDependencies = { readFile, readdir, stat },
): OnAirCsvService {
  const snapshots = new Map<string, CachedSnapshot>()
  const lastErrors = new Map<string, OnAirError>()
  const generations = new Map<string, number>()
  const knownSources = new Map<string, string | null>()
  const busyProjects = new Set<string>()
  const inFlight = new Map<string, Promise<OnAirState>>()
  const selectionGenerations = new Map<string, number>()

  function readProjects() {
    try {
      return normalizeMosProjects(settingsStore.getSetting('mosMappings'))
    } catch (error) {
      throw new Error('MOS project settings are invalid.', { cause: error })
    }
  }

  function projectSources(): Map<string, string | null> {
    return new Map(readProjects().projects.map(project => [project.id, sourceKey(project)]))
  }

  function reconcileSources(next = projectSources()) {
    const allIds = new Set([...knownSources.keys(), ...next.keys()])
    for (const id of allIds) {
      if (!next.has(id)) {
        generations.set(id, (generations.get(id) ?? 0) + 1)
        snapshots.delete(id)
        lastErrors.delete(id)
        continue
      }
      const previous = knownSources.get(id) ?? null
      const current = next.get(id) ?? null
      if (previous !== current) {
        generations.set(id, (generations.get(id) ?? 0) + 1)
        snapshots.delete(id)
        lastErrors.set(id, { code: 'SOURCE_CHANGED' })
      }
    }
    knownSources.clear()
    for (const [id, source] of next) knownSources.set(id, source)
  }

  try {
    for (const [id, source] of projectSources()) knownSources.set(id, source)
  } catch { /* invalid settings are reported by the IPC operation */ }
  const unsubscribeSettings = subscribeSettingsChanges(settingsDirectory, (key: SettingsKey, value: AppSettings[SettingsKey]) => {
    if (key !== 'mosMappings') return
    try {
      reconcileSources(new Map(normalizeMosProjects(value).projects.map(project => [project.id, sourceKey(project)])))
    } catch {
      for (const id of knownSources.keys()) {
        generations.set(id, (generations.get(id) ?? 0) + 1)
        lastErrors.set(id, { code: 'SETTINGS_INVALID' })
      }
    }
  })

  function state(projectId: string, project?: MosProject, error?: OnAirError | null): OnAirState {
    const effectiveError = error === undefined ? lastErrors.get(projectId) ?? null : error
    if (error === null) lastErrors.delete(projectId)
    else if (error !== undefined) lastErrors.set(projectId, error)
    const folderPath = project?.onAirCsv?.folderPath ?? null
    return {
      projectId,
      folderPath,
      snapshot: snapshots.get(projectId)?.snapshot ?? null,
      error: effectiveError,
      busy: busyProjects.has(projectId),
    }
  }

  function findProject(projectId: string): MosProject | undefined {
    return readProjects().projects.find(project => project.id === projectId)
  }

  function listProjects(): OnAirProjectSummary[] {
    const config = readProjects()
    reconcileSources(new Map(config.projects.map(project => [project.id, sourceKey(project)])))
    return config.projects.map(project => ({
      id: project.id,
      name: project.name,
      kind: project.kind,
      folderPath: project.onAirCsv?.folderPath ?? null,
    }))
  }

  async function listCsvFiles(folderPath: string): Promise<string[]> {
    const folder = validateFolderPath(folderPath)
    const entries = await (dependencies.readdir ?? readdir)(folder, { withFileTypes: true })
    return entries.filter(entry => entry.isFile() && /\.csv$/i.test(entry.name)).map(entry => entry.name).sort((a, b) => a.localeCompare(b))
  }

  async function readCsvHeaders(folderPath: string, fileName: string): Promise<string[]> {
    const folder = validateFolderPath(folderPath)
    if (typeof fileName !== 'string' || path.basename(fileName) !== fileName || !/^[^\\/:*?"<>|\0]+\.csv$/i.test(fileName)) throw new Error('Invalid CSV filename.')
    const available = await listCsvFiles(folder)
    if (!available.includes(fileName)) throw new Error('CSV file is not in the selected folder.')
    return parseOnAirCsvHeaders(fileName, await dependencies.readFile(path.join(folder, fileName)))
  }

  async function loadSnapshot(projectId: string, source: string, selectedSources: CsvSourceConfig[], generation: number): Promise<OnAirState> {
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const files = [...new Set(selectedSources.map(item => item.fileName))]
      let before: string[]
      try {
        before = await Promise.all(files.map(file => fileSignature(path.join(source, file), dependencies.stat).catch(error => {
          throw withSourceFile(error, file)
        })))
      } catch (error) {
        const changed = currentSourceError(projectId, source, selectedSources, generation)
        if (changed) return changed
        if (isMissingFile(error) && attempt < maxAttempts - 1) continue
        return state(projectId, safeFindProject(projectId), readError(error))
      }

      let contents: Buffer[]
      try {
        contents = await Promise.all(files.map(file => dependencies.readFile(path.join(source, file)).catch(error => {
          throw withSourceFile(error, file)
        })))
      } catch (error) {
        const changed = currentSourceError(projectId, source, selectedSources, generation)
        if (changed) return changed
        if (isMissingFile(error) && attempt < maxAttempts - 1) continue
        return state(projectId, safeFindProject(projectId), readError(error))
      }

      let after: string[]
      try {
        after = await Promise.all(files.map(file => fileSignature(path.join(source, file), dependencies.stat).catch(error => {
          throw withSourceFile(error, file)
        })))
      } catch (error) {
        const changed = currentSourceError(projectId, source, selectedSources, generation)
        if (changed) return changed
        if (isMissingFile(error) && attempt < maxAttempts - 1) continue
        return state(projectId, safeFindProject(projectId), readError(error))
      }
      if (before.some((signature, index) => signature !== after[index])) {
        if (attempt < maxAttempts - 1) continue
        return state(projectId, safeFindProject(projectId), { code: 'FILES_CHANGED' })
      }

      const changed = currentSourceError(projectId, source, selectedSources, generation)
      if (changed) return changed
      const currentProject = findProject(projectId)!

      try {
        const contentsByFile = new Map(files.map((file, index) => [file, contents[index]!]))
        const parsed = new Map<OnAirCsvFileKind, ReturnType<typeof parseOnAirCsvFile>>()
        for (const item of selectedSources) {
          const rows = parseOnAirCsvFile(item.fileName, contentsByFile.get(item.fileName)!, item.kind, item.columns)
          parsed.set(item.kind, [...(parsed.get(item.kind) ?? []), ...rows])
        }
        const groups: OnAirGroup[] = assembleOnAirGroups(projectId, parsed.get('titles') ?? [], parsed.get('persons') ?? [], parsed.get('locations') ?? [], parsed.get('phones') ?? [], parsed.get('wait_titles_locations') ?? [])
        const snapshot: OnAirSnapshot = { projectId, folderPath: source, loadedAt: new Date().toISOString(), groups }
        snapshots.set(projectId, { snapshot, generation })
        return state(projectId, currentProject, null)
      } catch (error) {
        if (error instanceof OnAirCsvError) {
          return state(projectId, currentProject, {
            code: 'INVALID_CSV', file: error.file,
            ...(error.record === undefined ? {} : { record: error.record }), detail: error.message,
          })
        }
        return state(projectId, currentProject, readError(error))
      }
    }
    return state(projectId, safeFindProject(projectId), { code: 'FILES_CHANGED' })
  }

  function safeFindProject(projectId: string): MosProject | undefined {
    try { return findProject(projectId) } catch { return undefined }
  }

  function currentSourceError(projectId: string, source: string, selectedSources: CsvSourceConfig[], generation: number): OnAirState | null {
    let currentProject: MosProject | undefined
    try { currentProject = findProject(projectId) } catch { return state(projectId, undefined, { code: 'SETTINGS_INVALID' }) }
    if (!currentProject) {
      snapshots.delete(projectId)
      return state(projectId, undefined, { code: 'PROJECT_NOT_FOUND' })
    }
    if (currentProject.onAirCsv?.folderPath !== source || JSON.stringify(getSelectedSources(currentProject)) !== JSON.stringify(selectedSources) || (generations.get(projectId) ?? 0) !== generation) {
      snapshots.delete(projectId)
      return state(projectId, currentProject, { code: 'SOURCE_CHANGED' })
    }
    return null
  }

  return {
    listProjects,
    listCsvFiles,
    readCsvHeaders,
    getSnapshot(projectId) {
      let project: MosProject | undefined
      try { project = findProject(projectId) } catch { return state(projectId, undefined, { code: 'SETTINGS_INVALID' }) }
      if (!project) return state(projectId, undefined, { code: 'PROJECT_NOT_FOUND' })
      reconcileSources()
      const plasmaPlaylists = readPlasmaMosPlaylistsSync(settingsDirectory, projectId)
      if ((project.mode ?? (project.kind === 'standalone' ? 'csv' : 'plasma')) === 'plasma' && plasmaPlaylists.length) {
        const selectedId = readSelectedPlasmaMosPlaylistIdSync(settingsDirectory, projectId)
        const selected = selectedId ? plasmaPlaylists.find(item => item.snapshot.playlistId === selectedId) : undefined
        if (!selected) return state(projectId, project)
        const snapshot = selected.snapshot
        const snapshotTitle = snapshot.sourceTitle ?? snapshot.playlistTitle
        if (!snapshotTitle || !plasmaTitles(project).some(title => normalizeTitle(title) === normalizeTitle(snapshotTitle))) return state(projectId, project)
        return {
          projectId, folderPath: project.onAirCsv?.folderPath ?? null, error: null, busy: false,
          snapshot: {
            projectId, sourcePlaylistId: snapshot.playlistId, sourceTitle: snapshot.sourceTitle, editionDate: snapshot.date, workAt: snapshot.workAt, playlistTitle: snapshot.playlistTitle, folderPath: project.onAirCsv?.folderPath ?? '', loadedAt: snapshot.updatedAt, source: 'plasma-mos',
            groups: snapshot.groups.map(group => ({
              id: group.id, name: group.technicalTitle, kind: 'beta' as const,
                titles: [], persons: [], locations: [], phones: [], waitTitleLocations: [], plasmaMosItems: [...group.items].sort((a, b) => a.order - b.order),
            })),
          },
        }
      }
      if (!project.onAirCsv) return state(projectId, project, { code: 'NOT_CONFIGURED' })
      const cached = snapshots.get(projectId)
      if (cached && cached.generation !== (generations.get(projectId) ?? 0)) snapshots.delete(projectId)
      return state(projectId, project)
    },
    async listPlasmaEditions(projectId, date, titles) {
      const project = findProject(projectId)
      const explicitAllTitles = Array.isArray(titles) && titles.length === 0
      if (!project && !explicitAllTitles) throw new Error('Project not found.')
      if (project && !explicitAllTitles && (project.mode ?? (project.kind === 'standalone' ? 'csv' : 'plasma')) !== 'plasma') throw new Error('Project is not configured for Plasma.')
      if (!isDate(date)) throw new Error('Invalid edition date.')
      const allowed = titles === undefined ? plasmaTitles(project!) : titles
      if (!Array.isArray(allowed) || allowed.length > 50 || allowed.some(title => typeof title !== 'string' || !title.trim() || title.length > 200)) throw new Error('Invalid Plasma title list.')
      const baseUrl = settingsStore.getSetting('plasmaConnection').baseUrl
      if (!baseUrl) throw new Error('Plasma is not configured.')
      const accessKey = await readLBPortalReceiverAccessKey(settingsDirectory)
      const response = await fetch(`${baseUrl}/api/lb-portal/onair/playlist`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessKey}`, Accept: 'application/json' }, body: JSON.stringify({ action: 'catalog', date, titles: allowed }), cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(45_000) })
      if (!response.ok) throw new Error('Plasma edition catalog is unavailable.')
      const payload: unknown = await response.json()
      if (!isRecord(payload) || !Array.isArray(payload.editions) || !payload.editions.every(isPlasmaEdition)) throw new Error('Invalid Plasma edition catalog.')
      return payload.editions
    },
    async listPlasmaEditionsRange(projectId, fromDate, toDate, titles) {
      const project = findProject(projectId)
      if (!project) throw new Error('Project not found.')
      if ((project.mode ?? (project.kind === 'standalone' ? 'csv' : 'plasma')) !== 'plasma') throw new Error('Project is not configured for Plasma.')
      if (!isDateRange(fromDate, toDate)) throw new Error('Invalid edition date range.')
      const allowed = titles === undefined ? plasmaTitles(project) : titles
      if (!Array.isArray(allowed) || allowed.length > 50 || allowed.some(title => typeof title !== 'string' || !title.trim() || title.length > 200)) throw new Error('Invalid Plasma title list.')
      const baseUrl = settingsStore.getSetting('plasmaConnection').baseUrl
      if (!baseUrl) throw new Error('Plasma is not configured.')
      const accessKey = await readLBPortalReceiverAccessKey(settingsDirectory)
      const response = await fetch(`${baseUrl}/api/lb-portal/onair/playlist`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessKey}`, Accept: 'application/json' }, body: JSON.stringify({ action: 'catalog-range', from: fromDate, to: toDate, titles: allowed }), cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(60_000) })
      if (!response.ok) throw new Error('Plasma edition catalog is unavailable.')
      const payload: unknown = await response.json()
      if (!isRecord(payload) || !Array.isArray(payload.editions) || !payload.editions.every(isPlasmaEdition) || payload.editions.some(item => item.date < fromDate || item.date > toDate)) throw new Error('Invalid Plasma edition catalog.')
      return payload.editions
    },
    async preparePlasmaSnapshot(projectId, selection) {
      const plasmaError = (code: OnAirError['code'], detail?: string) => ({ ...this.getSnapshot(projectId), error: { code, ...(detail ? { detail } : {}) }, busy: false })
      let project: MosProject | undefined
      try { project = findProject(projectId) } catch { return plasmaError('SETTINGS_INVALID') }
      if (!project) return plasmaError('PROJECT_NOT_FOUND')
      if ((project.mode ?? (project.kind === 'standalone' ? 'csv' : 'plasma')) !== 'plasma') return plasmaError('PLASMA_SOURCE_NOT_CONFIGURED')
      const sourceTitle = selection?.sourceTitle?.trim() || project.plasmaPlaylistTitle?.trim()
      if (!sourceTitle) return plasmaError('PLASMA_SOURCE_NOT_CONFIGURED')
      if (!plasmaTitles(project).some(title => normalizeTitle(title) === normalizeTitle(sourceTitle))) return plasmaError('PLASMA_SOURCE_NOT_CONFIGURED')
      if (selection && (!isDate(selection.date) || (selection.playlistId !== undefined && (typeof selection.playlistId !== 'string' || selection.playlistId.length > 200)) || (selection.selectionId !== undefined && (typeof selection.selectionId !== 'string' || !/^[a-f0-9]{64}$/i.test(selection.selectionId))))) return plasmaError('PLASMA_UNAVAILABLE')
      const generation = (selectionGenerations.get(projectId) ?? 0) + 1
      selectionGenerations.set(projectId, generation)
      let baseUrl = ''
      try { baseUrl = settingsStore.getSetting('plasmaConnection').baseUrl } catch { return plasmaError('SETTINGS_INVALID') }
      if (!baseUrl) return plasmaError('PLASMA_NOT_CONFIGURED')
      try {
        const accessKey = await readLBPortalReceiverAccessKey(settingsDirectory)
        const response = await fetch(`${baseUrl}/api/lb-portal/onair/playlist`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessKey}`, Accept: 'application/json' },
          body: JSON.stringify(selection ? { sourceTitle, date: selection.date, ...(selection.playlistId ? { playlistId: selection.playlistId } : {}), ...(selection.selectionId ? { selectionId: selection.selectionId } : {}) } : { sourceTitle }),
          cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(45_000),
        })
        if (!response.ok) return plasmaError('PLASMA_UNAVAILABLE', await readPlasmaResponseError(response))
        const payload: unknown = await response.json()
        if (!payload || typeof payload !== 'object' || !('snapshot' in payload)) return plasmaError('PLASMA_UNAVAILABLE', 'Plasma a răspuns fără un snapshot de playlist.')
        const candidate = { projectId, snapshot: normalizePlasmaMosValues((payload as {snapshot: unknown}).snapshot) }
        if (!validatePlasmaMosPlaylist(candidate)) return plasmaError('PLASMA_UNAVAILABLE', 'Răspunsul Plasma nu conține un playlist MOS valid.')
        const saved = candidate as StoredPlasmaMosPlaylist
        if (selection && (normalizeTitle(saved.snapshot.sourceTitle ?? '') !== normalizeTitle(sourceTitle) || saved.snapshot.date !== selection.date || (selection.playlistId !== undefined && saved.snapshot.playlistId !== selection.playlistId) || (selection.selectionId !== undefined && saved.snapshot.selectionId !== selection.selectionId) || !saved.snapshot.playlistId || !saved.snapshot.workAt)) return plasmaError('PLASMA_UNAVAILABLE', 'Playlistul returnat de Plasma nu corespunde ediției selectate (titlu, dată sau identitate).')
        const stillConfigured = safeFindProject(projectId)
        if (!stillConfigured || !plasmaTitles(stillConfigured).some(title => normalizeTitle(title) === normalizeTitle(sourceTitle))) return plasmaError('PLASMA_SOURCE_NOT_CONFIGURED')
        if ((selectionGenerations.get(projectId) ?? 0) !== generation) return this.getSnapshot(projectId)
        const storedSnapshot = { ...saved.snapshot }
        delete storedSnapshot.selectionId
        await replacePlasmaMosPlaylist(settingsDirectory, { projectId, snapshot: storedSnapshot })
        if ((selectionGenerations.get(projectId) ?? 0) !== generation) return this.getSnapshot(projectId)
        await selectPlasmaMosPlaylist(settingsDirectory, projectId, saved.snapshot.playlistId)
        return this.getSnapshot(projectId)
      } catch (reason) {
        return plasmaError('PLASMA_UNAVAILABLE', safePlasmaErrorDetail(reason))
      }
    },
    refresh(projectId) {
      const pending = inFlight.get(projectId)
      if (pending) return pending
      let project: MosProject | undefined
      try { project = findProject(projectId) } catch { return Promise.resolve(state(projectId, undefined, { code: 'SETTINGS_INVALID' })) }
      if (!project) return Promise.resolve(state(projectId, undefined, { code: 'PROJECT_NOT_FOUND' }))
      reconcileSources()
      if (!project.onAirCsv) return Promise.resolve(state(projectId, project, { code: 'NOT_CONFIGURED' }))
      const source = project.onAirCsv.folderPath
      const selectedSources = getSelectedSources(project)
      const generation = generations.get(projectId) ?? 0
      busyProjects.add(projectId)
      const operation = loadSnapshot(projectId, source, selectedSources, generation)
        .then(result => ({ ...result, busy: false }))
        .finally(() => {
          busyProjects.delete(projectId)
          inFlight.delete(projectId)
        })
      inFlight.set(projectId, operation)
      return operation
    },
    dispose() {
      unsubscribeSettings()
      snapshots.clear()
      lastErrors.clear()
      inFlight.clear()
      busyProjects.clear()
    },
  }
}

async function fileSignature(filePath: string, statFile: OnAirCsvServiceDependencies['stat']): Promise<string> {
  const info = await statFile(filePath)
  if (!info.isFile()) throw Object.assign(new Error('Expected a CSV file.'), { code: 'EISDIR' })
  return `${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`
}

function readError(error: unknown): OnAirError {
  const file = typeof error === 'object' && error !== null && 'sourceFile' in error && typeof error.sourceFile === 'string' ? error.sourceFile : undefined
  if (isMissingFile(error)) return { code: 'READ_FAILED', ...(file ? { file } : {}), detail: file ? `Required file ${file} is missing.` : 'One or more required CSV files are missing.' }
  return { code: 'READ_FAILED', ...(file ? { file } : {}), detail: error instanceof Error ? error.message : 'Could not read source files.' }
}

function withSourceFile(error: unknown, file: string): Error & { sourceFile: string } {
  const wrapped = error instanceof Error ? error : new Error('Could not read source file.')
  Object.defineProperty(wrapped, 'sourceFile', { value: file, configurable: true })
  return wrapped as Error & { sourceFile: string }
}

function isMissingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
}

function sourceKey(project: MosProject): string | null {
  if (!project.onAirCsv) return null
  return `${project.onAirCsv.folderPath}\0${JSON.stringify(getSelectedSources(project))}`
}

function getSelectedSources(project: MosProject): CsvSourceConfig[] {
  const sources = project.mappings.sections.flatMap(section => section.csvSource ? [{
    kind: section.csvSource.kind === 'waitTitlesLocations' ? 'wait_titles_locations' as const : section.csvSource.kind,
    fileName: section.csvSource.fileName.trim(),
    ...(section.csvSource.columns && Object.keys(section.csvSource.columns).length ? { columns: section.csvSource.columns } : {}),
  }] : [])
  return [...new Map(sources.map(source => [JSON.stringify(source), source])).values()]
}

function validateFolderPath(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0') || !path.isAbsolute(value)) throw new Error('Invalid CSV folder path.')
  return path.resolve(value)
}

function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value) }
function normalizePlasmaMosValues(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value.groups)) return value
  return {
    ...value,
    groups: value.groups.map(group => !isRecord(group) || !Array.isArray(group.items) ? group : {
      ...group,
      items: group.items.map(item => !isRecord(item) || !Array.isArray(item.values) ? item : { ...item, values: Object.fromEntries(item.values.map((field, index) => [String(index), field])) }),
    }),
  }
}
async function readPlasmaResponseError(response: Response): Promise<string> {
  let message = ''
  try {
    const payload: unknown = await response.json()
    if (isRecord(payload)) {
      if (typeof payload.error === 'string') message = payload.error
      else if (typeof payload.message === 'string') message = payload.message
      else if (isRecord(payload.errors)) message = Object.values(payload.errors).flat().filter((item): item is string => typeof item === 'string').join(' ')
    }
  } catch { /* Non-JSON responses are reported by HTTP status only. */ }
  const safeMessage = message.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240)
  return safeMessage ? `HTTP ${response.status}: ${safeMessage}` : `Plasma a răspuns cu HTTP ${response.status}.`
}
function safePlasmaErrorDetail(reason: unknown): string {
  if (reason instanceof TypeError) return 'Conexiunea cu Plasma a eșuat. Verifică adresa serverului și accesul la rețea.'
  if (reason instanceof Error && reason.name === 'TimeoutError') return 'Conexiunea cu Plasma a expirat după 45 de secunde.'
  if (reason instanceof Error && /access|permission|denied|eacces|eperm/i.test(reason.message)) return 'LB-Portal nu a putut salva playlistul local din cauza permisiunilor de acces.'
  return 'A apărut o eroare internă la pregătirea playlistului MOS.'
}
function isPlasmaEdition(value: unknown): boolean {
  if (!isRecord(value) || typeof value.sourceTitle !== 'string' || !value.sourceTitle.trim() || value.sourceTitle.length > 200 || typeof value.date !== 'string' || !isDate(value.date) || typeof value.scheduled !== 'boolean') return false
  return (value.playlistId === undefined || typeof value.playlistId === 'string') && (value.selectionId === undefined || (typeof value.selectionId === 'string' && /^[a-f0-9]{64}$/i.test(value.selectionId))) && (value.workAt === undefined || (typeof value.workAt === 'string' && Number.isFinite(Date.parse(value.workAt)))) && (value.playlistTitle === undefined || typeof value.playlistTitle === 'string') && (value.updatedAt === undefined || (typeof value.updatedAt === 'string' && Number.isFinite(Date.parse(value.updatedAt))))
}
function normalizeTitle(value: string): string { return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase() }
function isDate(value: string): boolean { if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const date = new Date(`${value}T00:00:00Z`); return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value }
function isDateRange(fromDate: string, toDate: string): boolean {
  if (!isDate(fromDate) || !isDate(toDate)) return false
  const days = (Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86_400_000
  return days >= 0 && days <= 4
}
