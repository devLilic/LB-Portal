import { readFileSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { PlasmaMosPlaylistSnapshot } from '../../../src/shared/onair/contracts'

const maxGroups = 500
const maxItemsPerGroup = 100
const maxFieldsPerItem = 30
const maxTextLength = 20000

export interface StoredPlasmaMosPlaylist {
  projectId: string
  snapshot: PlasmaMosPlaylistSnapshot
}

export async function readSelectedPlasmaMosPlaylistId(dataDirectory: string, projectId: string): Promise<string | null> {
  try {
    const value: unknown = JSON.parse(await readFile(selectedFile(dataDirectory, projectId), 'utf8'))
    return record(value) && shortString(value.playlistId, 200) ? value.playlistId : null
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

export function readSelectedPlasmaMosPlaylistIdSync(dataDirectory: string, projectId: string): string | null {
  try {
    const value: unknown = JSON.parse(readFileSync(selectedFile(dataDirectory, projectId), 'utf8'))
    return record(value) && shortString(value.playlistId, 200) ? value.playlistId : null
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

export async function selectPlasmaMosPlaylist(dataDirectory: string, projectId: string, playlistId: string): Promise<void> {
  if (!shortString(playlistId, 200)) throw new Error('Invalid selected Plasma playlist ID.')
  const file = selectedFile(dataDirectory, projectId)
  await mkdir(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temporary, JSON.stringify({ playlistId }), { encoding: 'utf8', mode: 0o600 })
  await rename(temporary, file)
}

export function validatePlasmaMosPlaylist(value: unknown): value is StoredPlasmaMosPlaylist {
  if (!record(value) || !shortString(value.projectId, 200) || !record(value.snapshot)) return false
  const snapshot = value.snapshot
  if (!shortString(snapshot.playlistId, 200) || !shortString(snapshot.playlistTitle, 255)
    || typeof snapshot.updatedAt !== 'string' || !Number.isFinite(Date.parse(snapshot.updatedAt))
    || (snapshot.selectionId !== undefined && (typeof snapshot.selectionId !== 'string' || !/^[a-f0-9]{64}$/i.test(snapshot.selectionId)))
    || (snapshot.sourceTitle !== undefined && !shortString(snapshot.sourceTitle, 200))
    || (snapshot.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(snapshot.date))
    || (snapshot.workAt !== undefined && (typeof snapshot.workAt !== 'string' || !Number.isFinite(Date.parse(snapshot.workAt))))
    || !Array.isArray(snapshot.groups) || snapshot.groups.length > maxGroups) return false
  const groupIds = new Set<string>()
  for (const group of snapshot.groups) {
    if (!record(group) || !shortString(group.id, 200) || groupIds.has(group.id)
      || !shortString(group.technicalTitle, 255) || !Array.isArray(group.items) || group.items.length > maxItemsPerGroup) return false
    groupIds.add(group.id)
    const itemIds = new Set<string>()
    for (const item of group.items) {
      if (!record(item) || !shortString(item.id, 300) || itemIds.has(item.id)
        || !shortString(item.template, 500) || !Number.isSafeInteger(item.order) || item.order < 0
        || (item.kind !== undefined && item.kind !== 'graphic' && item.kind !== 'vox')
        || (item.snippet !== undefined && (typeof item.snippet !== 'string' || item.snippet.length > 500))
        || (item.count !== undefined && item.count !== null && (!Number.isSafeInteger(item.count) || item.count < 1))
        || !record(item.values) || Object.keys(item.values).length > maxFieldsPerItem) return false
      itemIds.add(item.id)
      for (const [name, text] of Object.entries(item.values)) {
        if (!shortString(name, 128) || typeof text !== 'string' || text.length > maxTextLength) return false
      }
    }
  }
  return true
}

export async function replacePlasmaMosPlaylist(dataDirectory: string, value: unknown): Promise<void> {
  if (!validatePlasmaMosPlaylist(value)) throw new Error('Invalid Plasma MOS playlist snapshot.')
  const directory = path.join(dataDirectory, 'onair-plasma-mos')
  await mkdir(directory, { recursive: true })
  const file = path.join(directory, `${safeId(value.projectId)}.json`)
  let current: StoredPlasmaMosPlaylist[] = []
  try {
    const parsed: unknown = JSON.parse(await readFile(file, 'utf8'))
    if (Array.isArray(parsed)) current = parsed.filter(validatePlasmaMosPlaylist)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  const next = current.filter(entry => entry.snapshot.playlistId !== value.snapshot.playlistId)
  next.push(value)
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temporary, JSON.stringify(next), { encoding: 'utf8', mode: 0o600 })
  await rename(temporary, file)
}

export async function readPlasmaMosPlaylists(dataDirectory: string, projectId: string): Promise<StoredPlasmaMosPlaylist[]> {
  const file = path.join(dataDirectory, 'onair-plasma-mos', `${safeId(projectId)}.json`)
  try {
    const parsed: unknown = JSON.parse(await readFile(file, 'utf8'))
    return Array.isArray(parsed) ? parsed.filter(validatePlasmaMosPlaylist) : []
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

export function readPlasmaMosPlaylistsSync(dataDirectory: string, projectId: string): StoredPlasmaMosPlaylist[] {
  const file = path.join(dataDirectory, 'onair-plasma-mos', `${safeId(projectId)}.json`)
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    return Array.isArray(parsed) ? parsed.filter(validatePlasmaMosPlaylist) : []
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

function safeId(value: string): string { return Buffer.from(value, 'utf8').toString('hex') }
function selectedFile(dataDirectory: string, projectId: string): string { return path.join(dataDirectory, 'onair-plasma-mos', `${safeId(projectId)}.selected.json`) }
function record(value: unknown): value is Record<string, any> { return typeof value === 'object' && value !== null && !Array.isArray(value) }
function shortString(value: unknown, max: number): value is string { return typeof value === 'string' && value.trim().length > 0 && value.length <= max }
