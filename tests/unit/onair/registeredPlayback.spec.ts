import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultMosProjects, type MosProjectsConfig } from '../../../src/shared/settings/mosProjects'
import type { OnAirGraphicMapping } from '../../../src/shared/onair/mappings'
import type { MosMappingConfig } from '../../../src/shared/settings/mosMappings'
import { onAirInvokeChannels } from '../../../src/shared/onair/contracts'
import { liveBoardInvokeChannels } from '../../../src/shared/liveboard/runtime'
import { isPlasmaMosItemOnAir } from '../../../src/features/onair/plasmaMosOnAir'

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (...args: any[]) => any>(),
  settings: {} as Record<string, unknown>,
  plasmaPlaylists: [] as Array<Record<string, any>>,
  selectedPlaylistId: null as string | null,
  ingressExecute: null as null | ((entry: any) => Promise<any>),
  ingressResolve: null as null | ((body: Record<string, unknown>) => any),
}))

vi.mock('electron', () => ({
  app: { getPath: () => 'unused', on: vi.fn() },
  ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => mocks.handlers.set(channel, handler) },
}))

vi.mock('../../../electron/main/modules/settings/settingsStore', () => ({
  createSettingsStore: () => ({ getSetting: (key: string) => mocks.settings[key], setSetting: vi.fn() }),
}))

vi.mock('../../../electron/main/modules/settings/settingsSave', () => ({ saveSettingFromIpc: vi.fn() }))
vi.mock('../../../electron/main/onair/plasmaMosPlaylistStore', () => ({
  readPlasmaMosPlaylists: async () => mocks.plasmaPlaylists,
  readSelectedPlasmaMosPlaylistId: async () => mocks.selectedPlaylistId,
  replacePlasmaMosPlaylist: vi.fn(),
  validatePlasmaMosPlaylist: () => true,
}))

vi.mock('../../../electron/main/ingress/LBPortalReceiver', () => ({
  LBPortalReceiver: class {
    constructor(_dir: unknown, _emit: unknown, resolve: any, _update: unknown, execute: any) {
      mocks.ingressResolve = resolve
      mocks.ingressExecute = execute
    }
    start() { return Promise.resolve() }
    close() { return Promise.resolve() }
    getInfo() { return {} }
    getRequests() { return [] }
    clearRequests() {}
    updateExecution() {}
  },
}))

import { registerLBPortalIngress } from '../../../electron/main/ingress/registerLBPortalIngress'

const sectionMappings: MosMappingConfig = {
  version: 1,
  sections: [{
    id: 'people-section', name: 'People', resumePlayDelayMs: 0, dataPropagationDelayMs: 0,
    targets: [{ id: 'target-a', template: 'PERSON-A' }, { id: 'target-b', template: 'PERSON-B' }],
    sources: [],
  }],
}

function makeProject(fields: OnAirGraphicMapping['fields']): MosProjectsConfig {
  const projects = defaultMosProjects()
  const active = {
    id: 'onair-test', name: 'OnAir test', kind: 'standalone' as const,
    mappings: sectionMappings,
    onAirMappings: [{ id: 'person-map', kind: 'persons' as const, sourceTemplate: 'PA_persons', sectionId: 'people-section', fields }],
  }
  return { ...projects, activeProjectId: active.id, projects: [...projects.projects, active] }
}

async function invoke(values: Record<string, string>, action: 'play' | 'resume' = 'play') {
  const handler = mocks.handlers.get(onAirInvokeChannels.playItem)
  if (!handler) throw new Error('OnAir PLAY IPC handler was not registered.')
  return handler({ senderFrame: { url: 'file:///app/index.html' } }, {
    projectId: 'onair-test', kind: 'persons', itemId: 'person-1', sourceTemplate: 'PA_persons', values, action,
  })
}

describe('registered OnAir PLAY/Resume mapping', () => {
  beforeEach(() => {
    mocks.handlers.clear()
    mocks.plasmaPlaylists = []
    mocks.selectedPlaylistId = null
  })

  it('preserves composed mappings through PLAY, buffer switching, and Resume', async () => {
    const fields: OnAirGraphicMapping['fields'] = [
      { id: 'name-role', sourceField: 'Nume', sourceField2: 'Functie', targetFields: { 'target-a': ['Nume', 'Nume_M'], 'target-b': ['Nume', 'Nume_M'] } },
      { id: 'custom', sourceField: 'Nume', sourceField2: 'Functie', separator: ' / ', targetFields: { 'target-a': ['Custom'] } },
      { id: 'empty-role', sourceField: 'Nume', sourceField2: 'Functie', targetFields: { 'target-a': ['EmptyRole'] } },
      { id: 'legacy', sourceField: 'Nume', targetFields: { 'target-b': ['Legacy'] } },
    ]
    mocks.settings = { liveBoardConnection: { mode: 'simulation', host: '127.0.0.1', port: null, timeoutMs: 1000 }, mosMappings: makeProject(fields) }
    registerLBPortalIngress(() => null)

    const values = { Nume: 'ION POPESCU', Functie: 'Ministru' }
    const played = await invoke(values)
    expect(played.execution.status).toBe('completed')
    expect(played.execution.steps.filter((step: any) => step.kind === 'set-field').map((step: any) => [step.targetId, step.field, step.value])).toEqual([
      ['target-a', 'Nume', 'ION POPESCU, Ministru'],
      ['target-a', 'Nume_M', 'ION POPESCU, Ministru'],
      ['target-a', 'Custom', 'ION POPESCU / Ministru'],
      ['target-a', 'EmptyRole', 'ION POPESCU, Ministru'],
    ])

    const playedB = await invoke(values)
    expect(playedB.execution.status).toBe('completed')
    expect(playedB.execution.steps.filter((step: any) => step.kind === 'set-field').map((step: any) => [step.targetId, step.field, step.value])).toEqual([
      ['target-b', 'Nume', 'ION POPESCU, Ministru'],
      ['target-b', 'Nume_M', 'ION POPESCU, Ministru'],
      ['target-b', 'Legacy', 'ION POPESCU'],
    ])

    const resumed = await invoke(values, 'resume')
    expect(resumed.execution.status).toBe('completed')
    expect(resumed.execution.afterState).toBe('OFF')
    expect(resumed.execution.steps.filter((step: any) => step.kind === 'set-field')).toEqual([])

    const oneEmpty = await invoke({ Nume: '', Functie: 'Ministru' })
    expect(oneEmpty.execution.steps.filter((step: any) => step.kind === 'set-field').map((step: any) => [step.field, step.value])).toEqual([
      ['Nume', 'Ministru'], ['Nume_M', 'Ministru'], ['Custom', 'Ministru'], ['EmptyRole', 'Ministru'],
    ])
  })

  it('plays a Plasma playlist item from the persisted snapshot through the active project MOS mapping', async () => {
    const projects = defaultMosProjects()
    const sportProject = {
      id: 'sport-project', name: 'Sport', kind: 'standalone' as const, mode: 'plasma' as const,
      mappings: {
        version: 1 as const,
        sections: [{
          id: 'sport-section', name: 'Sport', resumePlayDelayMs: 0, dataPropagationDelayMs: 0,
          targets: [{ id: 'sport-target', template: 'SPORT_SCORE_OUT' }],
          sources: [{ id: 'sport-source', template: 'SPORT_SCORE', exitMode: 'template-duration' as const, durationSeconds: 5, fields: [{ id: 'score', param: 'Scor', targetFields: { 'sport-target': 'ScorText' } }] }],
        }],
      },
    }
    mocks.settings = { liveBoardConnection: { mode: 'simulation', host: '127.0.0.1', port: null, timeoutMs: 1000 }, mosMappings: { ...projects, activeProjectId: sportProject.id, projects: [...projects.projects, sportProject] } }
    mocks.plasmaPlaylists = [{ projectId: sportProject.id, snapshot: { playlistId: 'playlist-sport', playlistTitle: 'Sport', updatedAt: '2026-11-13T12:00:00.000Z', groups: ['story-sport','other-story'].map(id=>({ id, technicalTitle: 'MD SCOR', items: [{ id: 'score-item', template: 'SPORT_SCORE', values: { Scor: '2:1' }, order: 0 }] })) } }]
    mocks.selectedPlaylistId = 'playlist-sport'
    registerLBPortalIngress(() => null)

    const handler = mocks.handlers.get(onAirInvokeChannels.playPlasmaMosItem)
    expect(handler).toBeDefined()
    const result = await handler!({ senderFrame: { url: 'file:///app/index.html' } }, { projectId: sportProject.id, playlistId: 'playlist-sport', groupId: 'story-sport', itemId: 'score-item', action: 'play' })

    expect(result.execution.status).toBe('completed')
    expect(result.execution.steps.filter((step: any) => step.kind === 'set-field').map((step: any) => [step.field, step.value])).toEqual([['ScorText', '2:1']])
    const invokeStory=(groupId:string,action:'play'|'resume')=>handler!({senderFrame:{url:'file:///app/index.html'}},{projectId:sportProject.id,playlistId:'playlist-sport',groupId,itemId:'score-item',action})
    const wrongStop=await invokeStory('other-story','resume')
    expect(wrongStop.execution.status).toBe('blocked')
    const switched=await invokeStory('other-story','play')
    expect(switched.execution.status).toBe('completed')
    expect((await invokeStory('story-sport','resume')).execution.status).toBe('blocked')
    const stopped = await invokeStory('other-story','resume')
    expect(stopped.execution.status).toBe('completed')
    expect(stopped.execution.afterState).toBe('OFF')
    await invokeStory('story-sport', 'play')
    const body = {requestId: 'plasma-resume', source: 'plasma.test', type: 'mos-resume', template: 'SPORT_SCORE',
      plasmaMosSource: {playlistId: 'playlist-sport', groupId: 'story-sport', itemId: 'score-item'}}
    const remoteStop = await mocks.ingressExecute!({id: body.requestId, accepted: true, body, mapping: mocks.ingressResolve!(body)})
    expect(remoteStop.status).toBe('completed')
    expect(remoteStop.afterState).toBe('OFF')
  })

  it('marks HTTP Plasma PLAY only for the identified story and rejects another story’s RESUME', async () => {
    const defaults = defaultMosProjects()
    const project = {
      id: 'plasma-test', name: 'Telejurnal', kind: 'standalone' as const, mode: 'plasma' as const,
      mappings: {version: 1 as const, sections: [{
        id: 'title', name: 'Titlu', resumePlayDelayMs: 0, dataPropagationDelayMs: 0,
        targets: [{id: 'a', template: 'TITLE-A'}],
        sources: [{id: 'src', template: 'Titlu', exitMode: 'manual-resume' as const, durationSeconds: 6,
          fields: [{id: 'f', param: 'Titlu', targetFields: {a: 'TITLE'}}]}],
      }]},
    }
    mocks.settings = {liveBoardConnection: {mode: 'simulation', host: '127.0.0.1', port: null, timeoutMs: 1000},
      mosMappings: {...defaults, activeProjectId: project.id, projects: [...defaults.projects, project]}}
    registerLBPortalIngress(() => null)
    const send = async (type: string, groupId: string) => {
      const body = {requestId: `${type}:${groupId}`, source: 'plasma.test', type, template: 'Titlu',
        params: {Titlu: 'Același text'}, plasmaMosSource: {playlistId: '9', groupId, itemId: 'object-1'}}
      return mocks.ingressExecute!({id: body.requestId, accepted: true, body, mapping: mocks.ingressResolve!(body)})
    }
    const snapshot = () => mocks.handlers.get(liveBoardInvokeChannels.getSnapshot)!({senderFrame: {url: 'file:///app/index.html'}})
    const item = {id: 'object-1', template: 'Titlu', order: 0, values: {Titlu: 'Același text'}}
    const first = {playlistId: '9', groupId: '1', itemId: 'object-1'}
    const second = {...first, groupId: '2'}
    expect((await send('mos-play', '1')).status).toBe('completed')
    expect(isPlasmaMosItemOnAir(item, project, snapshot(), first)).toBe(true)
    expect(isPlasmaMosItemOnAir(item, project, snapshot(), second)).toBe(false)
    expect((await send('mos-resume', '2')).status).toBe('blocked')
    expect((await send('mos-play', '2')).status).toBe('completed')
    expect(isPlasmaMosItemOnAir(item, project, snapshot(), first)).toBe(false)
    expect(isPlasmaMosItemOnAir(item, project, snapshot(), second)).toBe(true)
    expect((await send('mos-resume', '2')).status).toBe('completed')
    expect(isPlasmaMosItemOnAir(item, project, snapshot(), second)).toBe(false)
  })
})
