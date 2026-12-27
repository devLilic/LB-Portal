import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { readPlasmaMosPlaylists, replacePlasmaMosPlaylist, validatePlasmaMosPlaylist } from '../../../electron/main/onair/plasmaMosPlaylistStore'

const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })

function snapshot(title: string) {
  return { projectId: 'sport-project', snapshot: { playlistId: 'sport-playlist', playlistTitle: 'Sport', updatedAt: '2026-11-13T12:00:00.000Z', groups: [
    { id: 'story-1', technicalTitle: title, items: [{ id: 'mos-1', template: 'SPORT_SCORE', order: 0, values: { Scor: '2:1' } }] },
  ] } }
}

describe('Plasma MOS playlist snapshots', () => {
  it('validates complete groups and rejects malformed values', () => {
    expect(validatePlasmaMosPlaylist(snapshot('BETA 1'))).toBe(true)
    expect(validatePlasmaMosPlaylist({ ...snapshot('BETA 1'), projectId: '' })).toBe(false)
    expect(validatePlasmaMosPlaylist({ ...snapshot('BETA 1'), snapshot: { ...snapshot('BETA 1').snapshot, groups: [{ id: 'x' }] } })).toBe(false)
  })

  it('accepts noninteractive VOX markers and speech snippets in editorial order', () => {
    const data=snapshot('BETA 1')
    const group=data.snapshot.groups[0]!
    const items=[{id:'vox:4',template:'VOX',kind:'vox',count:2,order:0,values:{}},
      {id:'name-1',template:'02_Nume',kind:'graphic',snippet:'Primele șapte cuvinte ale acestei declarații aici',order:1,values:{Nume:'Ana'}}]
    const withItems={...data,snapshot:{...data.snapshot,groups:[{...group,items}]}}
    expect(validatePlasmaMosPlaylist(withItems)).toBe(true)
    expect(validatePlasmaMosPlaylist({...withItems,snapshot:{...withItems.snapshot,groups:[{...group,items:[{...items[0],count:-1}]}]}})).toBe(false)
  })

  it('atomically replaces one playlist, keeps sibling playlists, and survives restart reads', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'lbportal-playlist-'))
    roots.push(directory)
    await replacePlasmaMosPlaylist(directory, snapshot('BETA 1'))
    await replacePlasmaMosPlaylist(directory, { ...snapshot('BETA 2'), snapshot: { ...snapshot('BETA 2').snapshot, playlistId: 'other-playlist' } })
    await replacePlasmaMosPlaylist(directory, snapshot('BETA 1 updated'))
    const stored = await readPlasmaMosPlaylists(directory, 'sport-project')
    expect(stored).toHaveLength(2)
    expect(stored.find(entry => entry.snapshot.playlistId === 'sport-playlist')?.snapshot.groups[0]?.technicalTitle).toBe('BETA 1 updated')
    const file = path.join(directory, 'onair-plasma-mos', Buffer.from('sport-project').toString('hex') + '.json')
    expect(JSON.parse(await readFile(file, 'utf8'))).toHaveLength(2)
  })

  it('keeps the last good snapshot when replacement data is invalid and isolates projects', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'lbportal-playlist-isolation-'))
    roots.push(directory)
    const good = snapshot('BETA 1')
    await replacePlasmaMosPlaylist(directory, good)

    await expect(replacePlasmaMosPlaylist(directory, { ...good, snapshot: { ...good.snapshot, groups: [{ id: 'incomplete' }] } })).rejects.toThrow('Invalid Plasma MOS playlist snapshot.')
    await replacePlasmaMosPlaylist(directory, { ...good, projectId: 'other-project' })

    expect((await readPlasmaMosPlaylists(directory, 'sport-project'))[0]?.snapshot.groups[0]?.technicalTitle).toBe('BETA 1')
    expect(await readPlasmaMosPlaylists(directory, 'other-project')).toHaveLength(1)
  })
})
