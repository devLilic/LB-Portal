import type {LiveBoardSectionState, PlasmaMosSourceIdentity} from '../liveboard/runtime'

/** Optional for older Plasma clients. Invalid supplied identities must never be treated as legacy requests. */
export function parsePlasmaMosSource(body:Record<string,unknown>):PlasmaMosSourceIdentity|undefined {
  if(body.plasmaMosSource===undefined)return undefined
  const source=body.plasmaMosSource
  if(body.source!=='plasma.test'||!source||typeof source!=='object'||Array.isArray(source))throw Error('Invalid Plasma MOS identity.')
  const {playlistId,groupId,itemId}=source as Record<string,unknown>
  const valid=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=300&&!/[\x00-\x1f\x7f]/.test(value)
  if(!valid(playlistId)||!valid(groupId)||!valid(itemId))throw Error('Invalid Plasma MOS identity.')
  return {playlistId,groupId,itemId}
}

export interface PlasmaPlaybackSnapshot {
  sessionId: string
  busy: boolean
  requestInstanceId: string | null
  identityVersion?: 1
  sections: Array<{sectionId: string; state: LiveBoardSectionState; instanceId: string | null; plasmaMosSource?:PlasmaMosSourceIdentity|null; sourceTemplate?:string|null}>
}
