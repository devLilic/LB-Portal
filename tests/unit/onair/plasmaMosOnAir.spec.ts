import {describe,expect,it} from 'vitest'
import {isPlasmaMosItemOnAir,isPlasmaMosItemSuspended} from '../../../src/features/onair/plasmaMosOnAir'
import type {LiveBoardSnapshot,LiveBoardSectionState} from '../../../src/shared/liveboard/runtime'
import type {MosProject} from '../../../src/shared/settings/mosProjects'
import type {PlasmaMosItem} from '../../../src/shared/onair/contracts'

const project:MosProject={id:'p',name:'Telejurnal',kind:'standalone',mode:'plasma',mappings:{version:1,sections:[{
 id:'title',name:'Titlu',targets:[{id:'a',template:'TARGET'}],resumePlayDelayMs:0,
 sources:[{id:'source',template:'Titlu',exitMode:'manual-resume',durationSeconds:6,fields:[{id:'field',param:'Titlu',targetFields:{a:['TITLE','TITLE_M']}}]}],
}]}}
const item:PlasmaMosItem={id:'one',template:'Titlu',order:0,values:{Titlu:'Știrea întâi'}}
const identity={playlistId:'playlist',groupId:'story',itemId:'one'}
function board(state:LiveBoardSectionState='ON_SINGLE',projectId='p'):LiveBoardSnapshot {
 const activeProject={id:projectId,name:'Telejurnal',kind:'standalone' as const,mode:'plasma' as const}
 return {connection:{mode:'simulation',status:'simulation',host:'127.0.0.1',port:null,error:null},activeProject,projects:[activeProject],operations:[],sections:[{
  sectionId:'title',name:'Titlu',state,activeTargetId:'a',activeBuffer:'single',busy:false,sourceTemplate:'Titlu',plasmaMosSource:identity,
  buffers:[{id:'a',template:'TARGET',buffer:'single',fields:{TITLE:'Știrea întâi',TITLE_M:'Știrea întâi'}}],error:null,confirmation:'simulated',
 }]}
}
describe('Plasma MOS on-air story indicator',()=>{
 it('marks only the exact suspended item and clears the mark on restoration or stop',()=>{
  const suspended=board('SUSPENDED')
  suspended.sections[0]!.plasmaMosSource=null
  suspended.sections[0]!.suspendedPlasmaMosSource=identity
  expect(isPlasmaMosItemSuspended(item,project,suspended,identity)).toBe(true)
  expect(isPlasmaMosItemOnAir(item,project,suspended,identity)).toBe(false)
  for(const other of [{...identity,groupId:'other'},{...identity,itemId:'other'},{...identity,playlistId:'other'}]){
   expect(isPlasmaMosItemSuspended(item,project,suspended,other)).toBe(false)
  }
  expect(isPlasmaMosItemSuspended({...item,values:{Titlu:'Alt text'}},project,suspended,identity)).toBe(false)
  expect(isPlasmaMosItemSuspended(item,project,board('ON_SINGLE'),identity)).toBe(false)
  suspended.sections[0]!.state='OFF'
  expect(isPlasmaMosItemSuspended(item,project,suspended,identity)).toBe(false)
 })
 it('matches the active target and all mapped values',()=>{
  expect(isPlasmaMosItemOnAir(item,project,board(),identity)).toBe(true)
  expect(isPlasmaMosItemOnAir({...item,values:{Titlu:'Altă știre'}},project,board(),identity)).toBe(false)
  expect(isPlasmaMosItemOnAir({...item,values:{}},project,board(),identity)).toBe(false)
 })
 it('does not mark identical graphics from another story, item or playlist',()=>{
  for(const other of [{...identity,groupId:'other-story'},{...identity,itemId:'other-item'},{...identity,playlistId:'other-playlist'}]){
   expect(isPlasmaMosItemOnAir(item,project,board(),other)).toBe(false)
  }
  const withoutIdentity=board();withoutIdentity.sections[0]!.plasmaMosSource=null
  expect(isPlasmaMosItemOnAir(item,project,withoutIdentity,identity)).toBe(false)
 })
 it('clears the indicator for suspended, stopped, unknown and other-project graphics',()=>{
  for(const state of ['OFF','SUSPENDED','NEEDS_RESYNC'] as const)expect(isPlasmaMosItemOnAir(item,project,board(state),identity)).toBe(false)
  expect(isPlasmaMosItemOnAir(item,project,board('ON_SINGLE','other'),identity)).toBe(false)
  expect(isPlasmaMosItemOnAir(item,project,null,identity)).toBe(false)
  expect(isPlasmaMosItemOnAir({...item,kind:'vox'},project,board(),identity)).toBe(false)
 })
})
