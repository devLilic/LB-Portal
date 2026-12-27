import type { MosProjectKind } from '../settings/mosProjects'
import type { LiveBoardExecutionReport } from '../liveboard/runtime'
import type { OnAirGraphicKind } from './mappings'
export type { OnAirGraphicFieldMapping, OnAirGraphicKind, OnAirGraphicMapping, OnAirGraphicMappingIssue, OnAirGraphicResolution } from './mappings'

export interface OnAirCsvSource {
  format: 'pa-csv'
  folderPath: string
}

export interface OnAirProjectSummary {
  id: string
  name: string
  kind: MosProjectKind
  folderPath: string | null
}

export interface PlasmaMosItem {
  id: string
  template: string
  values: Record<string, string>
  order: number
  kind?: 'graphic' | 'vox'
  snippet?: string
  count?: number | null
}

export interface PlasmaMosGroup {
  id: string
  technicalTitle: string
  items: PlasmaMosItem[]
}

export interface PlasmaMosPlaylistSnapshot {
  playlistId: string
  selectionId?: string
  playlistTitle: string
  updatedAt: string
  sourceTitle?: string
  date?: string
  workAt?: string
  groups: PlasmaMosGroup[]
}

export interface PlasmaEdition {
  sourceTitle: string
  date: string
  scheduled: boolean
  playlistId?: string
  selectionId?: string
  workAt?: string
  playlistTitle?: string
  updatedAt?: string
}

export interface OnAirCsvFileInfo {
  fileName: string
  columns: string[]
}

export interface OnAirItemSource {
  file: string
  record: number
  line: number
}

export interface OnAirItem {
  id: string
  source: OnAirItemSource
}

export interface OnAirTitle extends OnAirItem {
  nr: string
  title: string
  supratitle: string
  template: string
}

export interface OnAirPerson extends OnAirItem {
  name: string
  role: string
  template: string
}

export interface OnAirLocation extends OnAirItem {
  location: string
  template: string
}

export interface OnAirWaitTitleLocation extends OnAirItem {
  title: string
  location: string
  template: string
}

export interface OnAirPhone extends OnAirItem {
  name: string
  role: string
  imagePath: string
  template: string
}

export type OnAirGroupKind = 'beta' | 'invited' | 'ungrouped' | 'other'

export interface OnAirGroup {
  id: string
  name: string
  kind: OnAirGroupKind
  titles: OnAirTitle[]
  persons: OnAirPerson[]
  locations: OnAirLocation[]
  phones: OnAirPhone[]
  waitTitleLocations: OnAirWaitTitleLocation[]
  plasmaMosItems?: PlasmaMosItem[]
}

export interface OnAirSnapshot {
  projectId: string
  sourcePlaylistId?: string
  sourceTitle?: string
  editionDate?: string
  workAt?: string
  playlistTitle?: string
  folderPath: string
  loadedAt: string
  groups: OnAirGroup[]
  source?: 'csv' | 'plasma-mos'
}

export type OnAirErrorCode =
  | 'NOT_CONFIGURED'
  | 'PROJECT_NOT_FOUND'
  | 'READ_FAILED'
  | 'INVALID_CSV'
  | 'FILES_CHANGED'
  | 'SOURCE_CHANGED'
  | 'SETTINGS_INVALID'
  | 'PLASMA_NOT_CONFIGURED'
  | 'PLASMA_UNAVAILABLE'
  | 'PLASMA_SOURCE_NOT_CONFIGURED'

export interface OnAirError {
  code: OnAirErrorCode
  detail?: string
  file?: string
  record?: number
}

export interface OnAirState {
  projectId: string
  folderPath: string | null
  snapshot: OnAirSnapshot | null
  error: OnAirError | null
  busy: boolean
}

export interface OnAirPlaybackRequest {
  projectId: string
  kind: OnAirGraphicKind
  itemId: string
  sourceTemplate: string
  values: Record<string, string>
  action: 'play' | 'resume'
}

export interface OnAirPlaybackResult {
  itemId: string
  kind: OnAirGraphicKind
  sourceTemplate: string
  execution: LiveBoardExecutionReport
}

export interface PlasmaMosPlaybackRequest { projectId: string; playlistId: string; groupId: string; itemId: string; action: 'play' | 'resume' }
export interface PlasmaMosPlaybackResult { itemId: string; execution: LiveBoardExecutionReport }

export interface StaticProjectGraphicPlaybackRequest { projectId: string; graphicId: string; action: 'play' | 'resume' }
export interface StaticProjectGraphicPlaybackResult { graphicId: string; execution: LiveBoardExecutionReport }

export interface OnAirApi {
  listProjects(): Promise<OnAirProjectSummary[]>
  listCsvFiles(folderPath: string): Promise<string[]>
  readCsvHeaders(folderPath: string, fileName: string): Promise<string[]>
  chooseFolder(): Promise<string | null>
  getSnapshot(projectId: string): Promise<OnAirState>
  refresh(projectId: string): Promise<OnAirState>
  listPlasmaEditions(projectId: string, date: string, titles?: string[]): Promise<PlasmaEdition[]>
  listPlasmaEditionsRange(projectId: string, fromDate: string, toDate: string, titles?: string[]): Promise<PlasmaEdition[]>
  preparePlasmaSnapshot(projectId: string, selection?: { sourceTitle: string; date: string; playlistId?: string; selectionId?: string }): Promise<OnAirState>
  playItem(request: OnAirPlaybackRequest): Promise<OnAirPlaybackResult>
  playPlasmaMosItem(request: PlasmaMosPlaybackRequest): Promise<PlasmaMosPlaybackResult>
  playProjectGraphic(request: StaticProjectGraphicPlaybackRequest): Promise<StaticProjectGraphicPlaybackResult>
}

export const onAirInvokeChannels = {
  listProjects: 'onair:list-projects',
  listCsvFiles: 'onair:list-csv-files',
  readCsvHeaders: 'onair:read-csv-headers',
  chooseFolder: 'onair:choose-folder',
  getSnapshot: 'onair:get-snapshot',
  refresh: 'onair:refresh',
  preparePlasmaSnapshot: 'onair:prepare-plasma-snapshot',
  listPlasmaEditions: 'onair:list-plasma-editions',
  listPlasmaEditionsRange: 'onair:list-plasma-editions-range',
  playItem: 'onair:play-item',
  playPlasmaMosItem: 'onair:play-plasma-mos-item',
  playProjectGraphic: 'onair:play-project-graphic',
} as const
