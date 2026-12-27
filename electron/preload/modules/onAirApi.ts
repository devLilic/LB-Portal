import { contextBridge, ipcRenderer } from 'electron'
import type { OnAirApi, OnAirPlaybackRequest, OnAirPlaybackResult, OnAirProjectSummary, OnAirState, PlasmaEdition, PlasmaMosPlaybackRequest, PlasmaMosPlaybackResult, StaticProjectGraphicPlaybackRequest, StaticProjectGraphicPlaybackResult } from '../../../src/shared/onair/contracts'
import { onAirInvokeChannels } from '../../../src/shared/onair/contracts'

export function registerOnAirApi() {
  const api: OnAirApi = {
    listProjects: () => ipcRenderer.invoke(onAirInvokeChannels.listProjects) as Promise<OnAirProjectSummary[]>,
    listCsvFiles: (folderPath: string) => ipcRenderer.invoke(onAirInvokeChannels.listCsvFiles, folderPath) as Promise<string[]>,
    readCsvHeaders: (folderPath: string, fileName: string) => ipcRenderer.invoke(onAirInvokeChannels.readCsvHeaders, folderPath, fileName) as Promise<string[]>,
    chooseFolder: () => ipcRenderer.invoke(onAirInvokeChannels.chooseFolder) as Promise<string | null>,
    getSnapshot: (projectId: string) => ipcRenderer.invoke(onAirInvokeChannels.getSnapshot, projectId) as Promise<OnAirState>,
    refresh: (projectId: string) => ipcRenderer.invoke(onAirInvokeChannels.refresh, projectId) as Promise<OnAirState>,
    preparePlasmaSnapshot: (projectId: string, selection?: { sourceTitle: string; date: string; playlistId?: string; selectionId?: string }) => ipcRenderer.invoke(onAirInvokeChannels.preparePlasmaSnapshot, projectId, selection) as Promise<OnAirState>,
    listPlasmaEditions: (projectId: string, date: string, titles?: string[]) => ipcRenderer.invoke(onAirInvokeChannels.listPlasmaEditions, projectId, date, titles) as Promise<PlasmaEdition[]>,
    listPlasmaEditionsRange: (projectId: string, fromDate: string, toDate: string, titles?: string[]) => ipcRenderer.invoke(onAirInvokeChannels.listPlasmaEditionsRange, projectId, fromDate, toDate, titles) as Promise<PlasmaEdition[]>,
    playItem: (request: OnAirPlaybackRequest) => ipcRenderer.invoke(onAirInvokeChannels.playItem, request) as Promise<OnAirPlaybackResult>,
    playPlasmaMosItem: (request: PlasmaMosPlaybackRequest) => ipcRenderer.invoke(onAirInvokeChannels.playPlasmaMosItem, request) as Promise<PlasmaMosPlaybackResult>,
    playProjectGraphic: (request: StaticProjectGraphicPlaybackRequest) => ipcRenderer.invoke(onAirInvokeChannels.playProjectGraphic, request) as Promise<StaticProjectGraphicPlaybackResult>,
  }
  contextBridge.exposeInMainWorld('onAirApi', api)
}
