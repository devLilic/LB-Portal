import {samePlasmaMosSource,type LiveBoardSnapshot,type PlasmaMosSourceIdentity} from '../../shared/liveboard/runtime'
import type {PlasmaMosItem} from '../../shared/onair/contracts'
import type {MosProject} from '../../shared/settings/mosProjects'
import {getMosTargetFields} from '../../shared/settings/mosMappings'

// Match the exact source and mapped buffer for both active and suspended rows.
function matchesPlasmaMosItem(item:PlasmaMosItem,project:MosProject|null,liveBoard:LiveBoardSnapshot|null,sourceIdentity:PlasmaMosSourceIdentity|null,state:'onair'|'suspended'):boolean {
 if(!project||liveBoard?.activeProject.id!==project.id||item.kind==='vox'||/^(?:\d+[_-])?VOX(?:[_-]|$)/i.test(item.template))return false
 const section=project.mappings.sections.find(entry=>entry.sources.some(source=>source.template===item.template))
 const source=section?.sources.find(entry=>entry.template===item.template)
 const runtime=liveBoard.sections.find(entry=>entry.sectionId===section?.id)
 if(!section||!source||!runtime||runtime.sourceTemplate!==item.template)return false
 if(state==='onair'&&(!['ON_A','ON_B','ON_SINGLE'].includes(runtime.state)||!samePlasmaMosSource(runtime.plasmaMosSource,sourceIdentity)))return false
 if(state==='suspended'&&(runtime.state!=='SUSPENDED'||!samePlasmaMosSource(runtime.suspendedPlasmaMosSource,sourceIdentity)))return false
 const target=section.targets.find(entry=>entry.id===runtime.activeTargetId)
 const fields=runtime.buffers.find(entry=>entry.id===target?.id)?.fields
 if(!target||!fields)return false
 const expected:Record<string,string>={}
 for(const field of source.fields){
  for(const name of getMosTargetFields(field.targetFields[target.id])){
   if(!Object.hasOwn(item.values,field.param))return false
   expected[name]=item.values[field.param]
  }
 }
 return Object.keys(fields).length===Object.keys(expected).length&&Object.entries(expected).every(([name,value])=>fields[name]===value)
}

export function isPlasmaMosItemOnAir(item:PlasmaMosItem,project:MosProject|null,liveBoard:LiveBoardSnapshot|null,sourceIdentity:PlasmaMosSourceIdentity|null):boolean {
 return matchesPlasmaMosItem(item,project,liveBoard,sourceIdentity,'onair')
}

export function isPlasmaMosItemSuspended(item:PlasmaMosItem,project:MosProject|null,liveBoard:LiveBoardSnapshot|null,sourceIdentity:PlasmaMosSourceIdentity|null):boolean {
 return matchesPlasmaMosItem(item,project,liveBoard,sourceIdentity,'suspended')
}
