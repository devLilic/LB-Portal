import {describe,expect,it} from 'vitest'
import {editionDateRange,editionDay,editionKey,suggestActivationEdition,suggestEdition,suggestNextEdition} from '../../../src/features/onair/editions'
import {plasmaTitles,validateMosProjects,type MosProject} from '../../../src/shared/settings/mosProjects'
import type {PlasmaEdition} from '../../../src/shared/onair/contracts'

const project:MosProject={name:'Telejurnal',id:'t',kind:'standalone',mode:'plasma',plasmaPlaylistTitle:'TELEJURNAL WEEKEND TVRM 1900',mappings:{version:1,sections:[]}}
const rows:PlasmaEdition[]=plasmaTitles(project).map((sourceTitle,i)=>({sourceTitle,date:'2026-12-15',scheduled:i<2,playlistId:String(i+1)}))
describe('OnAir edition choice',()=>{
 it('selects the next playable edition at activation, falling back to the latest available edition',()=>{
  const now=new Date('2026-12-15T15:00:00Z')
  const editions:PlasmaEdition[]=[
   {sourceTitle:'Retrospectiva',date:'2026-12-14',scheduled:true,selectionId:'a'.repeat(64),workAt:'2026-12-14T19:00:00+02:00'},
   {sourceTitle:'Telejurnal 1300',date:'2026-12-15',scheduled:true,playlistId:'past',workAt:'2026-12-15T13:00:00+02:00'},
   {sourceTitle:'Telejurnal 1900',date:'2026-12-15',scheduled:true,playlistId:'next',workAt:'2026-12-15T19:00:00+02:00'},
   {sourceTitle:'Future placeholder',date:'2026-12-16',scheduled:true,workAt:'2026-12-16T10:00:00+02:00'},
  ]
  expect(suggestActivationEdition(editions,now)?.playlistId).toBe('next')
  expect(suggestActivationEdition(editions.slice(0,2),now)?.playlistId).toBe('past')
  expect(suggestActivationEdition(editions.slice(0,1),now)?.selectionId).toBe('a'.repeat(64))
  expect(suggestActivationEdition(editions.slice(3),now)).toBeUndefined()
  expect(suggestActivationEdition([editions[2]!,{...editions[2]!,playlistId:'duplicate'}],now)).toBeUndefined()
 })
 it('can choose a single available edition without a scheduled time and rejects ambiguous dates',()=>{
  const now=new Date('2026-12-15T15:00:00Z')
  const edition:PlasmaEdition={sourceTitle:'Retrospectiva',date:'2026-12-15',scheduled:true,playlistId:'one'}
  expect(suggestActivationEdition([edition],now)).toEqual(edition)
  expect(suggestActivationEdition([edition,{...edition,playlistId:'two'}],now)).toBeUndefined()
 })
 it('uses Chișinău time and scheduled editions, and never picks a tied candidate',()=>{
  expect(editionDay(new Date('2026-06-01T21:30:00Z'))).toBe('2026-06-02')
  expect(suggestEdition(rows,null,new Date('2026-12-15T11:10:00Z'))?.sourceTitle).toBe('TELEJURNAL 1300')
  expect(suggestEdition(rows,null,new Date('2026-12-15T16:10:00Z'))?.sourceTitle).toBe('TELEJURNAL 1900')
  expect(suggestEdition(rows,null,new Date('2026-12-15T14:00:00Z'))).toBeUndefined()
  expect(suggestEdition(rows.map((r,i)=>({...r,scheduled:i===2})),null,new Date('2026-12-15T11:10:00Z'))?.playlistId).toBe('3')
 })
 it('avoids duplicate titles and respects an explicit selection',()=>{
  const duplicates=[...rows,{...rows[0],playlistId:'4'}]
  expect(suggestEdition(duplicates,null,new Date('2026-12-15T11:00:00Z'))).toBeUndefined()
  expect(suggestEdition(duplicates,{projectId:'t',loadedAt:'',folderPath:'',groups:[],sourcePlaylistId:'4',editionDate:rows[0].date})?.playlistId).toBe('4')
 })
 it('gives remote historical editions a distinct explicit selection key',()=>{
  const editions=[{sourceTitle:'TELEJURNAL 1900',date:'2026-12-14',scheduled:true,selectionId:'a'.repeat(64)},{sourceTitle:'TELEJURNAL 1900',date:'2026-12-14',scheduled:true,selectionId:'b'.repeat(64)}]
  expect(editionKey(editions[0])).not.toBe(editionKey(editions[1]))
 })
 it('builds a five-day Chișinău window and selects the nearest available future edition',()=>{
  const now=new Date('2026-12-15T15:00:00Z')
  expect(editionDateRange(now)).toEqual({from:'2026-12-12',to:'2026-12-16'})
  const editions:PlasmaEdition[]=[
   {sourceTitle:'TELEJURNAL 1300',date:'2026-12-15',scheduled:true,playlistId:'past',workAt:'2026-12-15T13:00:00+02:00'},
   {sourceTitle:'TELEJURNAL 1900',date:'2026-12-15',scheduled:true,playlistId:'next',workAt:'2026-12-15T19:00:00+02:00'},
   {sourceTitle:'TELEJURNAL WEEKEND TVRM 1900',date:'2026-12-16',scheduled:true,selectionId:'b'.repeat(64),workAt:'2026-12-16T19:00:00+02:00'},
  ]
  expect(suggestNextEdition(editions,now)?.playlistId).toBe('next')
  expect(suggestNextEdition(editions.slice(0,1),now)).toBeUndefined()
 })
 it('preserves manual overrides and does not expand other legacy projects',()=>{
  expect(plasmaTitles({...project,name:'Sport',plasmaPlaylistTitle:'SPORT 19:42'})).toEqual(['SPORT 19:42'])
  expect(plasmaTitles({...project,plasmaPlaylistTitles:['custom']})).toEqual(['custom'])
  expect(()=>validateMosProjects({version:2,activeProjectId:'t',projects:[{...project,plasmaPlaylistTitles:['A B',' a  b ']}]})).toThrow(/Duplicate/)
 })
})
