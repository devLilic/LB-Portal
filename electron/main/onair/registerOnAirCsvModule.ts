import { app, dialog, ipcMain } from 'electron'
import path from 'node:path'
import type { MainModuleContext } from '../../../src/shared/modules/contracts'
import { onAirInvokeChannels } from '../../../src/shared/onair/contracts'
import { createSettingsStore } from '../modules/settings/settingsStore'
import { createOnAirCsvService } from './onAirCsvService'
import { validateOnAirIpcSender } from './validateOnAirIpcSender'

let registered = false

export function registerOnAirCsvModule(context: MainModuleContext) {
  if (registered) return
  registered = true
  const userData = app.getPath('userData')
  const store = createSettingsStore(userData)
  const service = createOnAirCsvService(store, userData)
  app.once('before-quit', () => service.dispose())

  ipcMain.handle(onAirInvokeChannels.listProjects, event => {
    validateSender(event, context)
    return service.listProjects()
  })
  ipcMain.handle(onAirInvokeChannels.listCsvFiles, (event, folderPath: unknown) => {
    validateSender(event, context)
    return service.listCsvFiles(validateFolderPath(folderPath))
  })
  ipcMain.handle(onAirInvokeChannels.readCsvHeaders, (event, folderPath: unknown, fileName: unknown) => {
    validateSender(event, context)
    return service.readCsvHeaders(validateFolderPath(folderPath), validateCsvFileName(fileName))
  })
  ipcMain.handle(onAirInvokeChannels.chooseFolder, async event => {
    validateSender(event, context)
    const window = context.getMainWindow()
    if (!window) return null
    const result = await dialog.showOpenDialog(window, {
      title: 'Selectează folderul CSV OnAir',
      properties: ['openDirectory', 'createDirectory'],
    })
    return result.canceled || result.filePaths.length === 0 ? null : path.resolve(result.filePaths[0])
  })
  ipcMain.handle(onAirInvokeChannels.getSnapshot, (event, projectId: unknown) => {
    validateSender(event, context)
    return service.getSnapshot(validateProjectId(projectId))
  })
  ipcMain.handle(onAirInvokeChannels.refresh, (event, projectId: unknown) => {
    validateSender(event, context)
    return service.refresh(validateProjectId(projectId))
  })
  ipcMain.handle(onAirInvokeChannels.preparePlasmaSnapshot, (event, projectId: unknown, selection?: unknown) => {
    validateSender(event, context)
    return service.preparePlasmaSnapshot(validateProjectId(projectId), validatePlasmaSelection(selection))
  })
  ipcMain.handle(onAirInvokeChannels.listPlasmaEditions, (event, projectId: unknown, date: unknown, titles?: unknown) => {
    validateSender(event, context)
    if (typeof date !== 'string') throw new Error('Invalid edition date.')
    if (titles !== undefined && (!Array.isArray(titles) || titles.some(title => typeof title !== 'string'))) throw new Error('Invalid title list.')
    return service.listPlasmaEditions(validateProjectId(projectId), date, titles as string[] | undefined)
  })
  ipcMain.handle(onAirInvokeChannels.listPlasmaEditionsRange, (event, projectId: unknown, fromDate: unknown, toDate: unknown, titles?: unknown) => {
    validateSender(event, context)
    if (typeof fromDate !== 'string' || typeof toDate !== 'string') throw new Error('Invalid edition date range.')
    if (titles !== undefined && (!Array.isArray(titles) || titles.some(title => typeof title !== 'string'))) throw new Error('Invalid title list.')
    return service.listPlasmaEditionsRange(validateProjectId(projectId), fromDate, toDate, titles as string[] | undefined)
  })
}

function validatePlasmaSelection(value: unknown): { sourceTitle: string; date: string; playlistId?: string; selectionId?: string } | undefined {
  if (value === undefined) return undefined
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid Plasma edition selection.')
  const selection = value as Record<string, unknown>
  if (typeof selection.sourceTitle !== 'string' || !selection.sourceTitle.trim() || selection.sourceTitle.length > 200 || typeof selection.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(selection.date) || (selection.playlistId !== undefined && (typeof selection.playlistId !== 'string' || !selection.playlistId || selection.playlistId.length > 200)) || (selection.selectionId !== undefined && (typeof selection.selectionId !== 'string' || !/^[a-f0-9]{64}$/i.test(selection.selectionId)))) throw new Error('Invalid Plasma edition selection.')
  return { sourceTitle: selection.sourceTitle, date: selection.date, ...(selection.playlistId === undefined ? {} : { playlistId: selection.playlistId }), ...(selection.selectionId === undefined ? {} : { selectionId: selection.selectionId }) }
}

function validateFolderPath(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0') || !path.isAbsolute(value)) throw new Error('Invalid CSV folder path.')
  return path.resolve(value)
}

function validateCsvFileName(value: unknown): string {
  if (typeof value !== 'string' || path.basename(value) !== value || !/^[^\\/:*?"<>|\0]+\.csv$/i.test(value)) throw new Error('Invalid CSV filename.')
  return value
}

function validateProjectId(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 200) throw new Error('Invalid project id.')
  return value
}

function validateSender(event: Electron.IpcMainInvokeEvent, context: MainModuleContext) {
  validateOnAirIpcSender(event, context.getMainWindow())
}
