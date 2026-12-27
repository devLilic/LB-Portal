import {randomUUID} from 'node:crypto'
import type {PlasmaPlaybackSnapshot} from '../../../src/shared/ingress/plasmaPlayback'
import { getMosTargetFields, type MosMappingConfig, type MosMappingSection, type MosMappingSource } from '../../../src/shared/settings/mosMappings'
import { normalizeMosProjects, setActiveProjectMappings, type MosMappingSettings, type MosProjectsConfig } from '../../../src/shared/settings/mosProjects'
import type { LiveBoardConnectionSettings } from '../../../src/shared/liveboard/connection'
import {samePlasmaMosSource, type PlasmaMosSourceIdentity, type LiveBoardExecutionReport, type LiveBoardSectionSnapshot, type LiveBoardSectionState, type LiveBoardSnapshot, type LiveBoardStopAllResult} from '../../../src/shared/liveboard/runtime'
import { createLiveBoardTransport, LiveBoardTransportError, encodeLiveBoardCommand, type LiveBoardTransport } from './transport'
import { LiveBoardSettingsGuardError, registerLiveBoardSettingsHooks } from './settingsGuard'
import type { MosMappingResolution } from '../../../src/shared/ingress/mosMappingResolution'
import type { MosInteractionAction, MosInteractionEvent, MosInteractionRule, MosInteractionRestoreOn } from '../../../src/shared/settings/mosInteractions'
import type { DevGraphicPreview } from '../../../src/shared/ingress/contracts'

type Request = { requestId: string; template: string; params?: Record<string, unknown>; mapping?: MosMappingResolution; allowStandalone?: boolean; plasmaMosSource?:PlasmaMosSourceIdentity }
const isLegacyMapping=(value:unknown):value is MosMappingConfig=>typeof value==='object'&&value!==null&&'version' in value&&(value as {version?:unknown}).version===1
type PlaybackExitMode = 'manual-resume'|'template-duration'
type SuspendedState = { bySectionId:string; bySectionName:string; byTemplate:string; ruleName:string; projectId:string; restoreOn:MosInteractionRestoreOn; targetId:string; state:LiveBoardSectionState; sourceTemplate:string|null; plasmaMosSource:PlasmaMosSourceIdentity|null; exitMode:PlaybackExitMode|null; durationSeconds:number|null; fields:Record<string,string>|null; confirmation:LiveBoardExecutionReport['confirmation']|null; timerRemaining:number|null; playbackInstanceId:string|null }
type SectionRuntime = { nextPlayAt?: number; state: LiveBoardSectionState; activeTargetId: string | null; fields: Map<string, Record<string,string> | null>; sourceTemplate: string | null; plasmaMosSource:PlasmaMosSourceIdentity|null; exitMode:PlaybackExitMode|null; durationSeconds:number|null; error: string | null; confirmation: LiveBoardExecutionReport['confirmation'] | null; busy: boolean; timer: ReturnType<typeof setTimeout> | null; timerExpiresAt:number|null; timerGeneration:number; playbackInstanceId:string|null; suspended:SuspendedState|null; pendingRequest:Request|null }
const defaults = (section: MosMappingSection): SectionRuntime => ({ state:'OFF',activeTargetId:null,fields:new Map(section.targets.map(t=>[t.id,null])),sourceTemplate:null,plasmaMosSource:null,exitMode:null,durationSeconds:null,error:null,confirmation:null,busy:false,timer:null,timerExpiresAt:null,timerGeneration:0,playbackInstanceId:null,suspended:null,pendingRequest:null })
const functionalSections = (config:MosMappingConfig) => config.sections
  .map(({name,...section})=>section)
  .sort((a,b)=>a.id.localeCompare(b.id))
const functionalMapping = (config:MosMappingConfig) => JSON.stringify(functionalSections(config))
function mergeReceiptParams(targets:Extract<MosMappingResolution,{status:'matched'}>['targets']):Record<string,string>|null {
  const values=Object.create(null) as Record<string,string>
  for(const target of targets)for(const field of target.fields){if(field.value===null)continue;if(Object.hasOwn(values,field.param)&&values[field.param]!==field.value)return null;values[field.param]=field.value}
  return values
}

export class LiveBoardController {
  private transport: LiveBoardTransport
  private config: MosMappingConfig
  private projects: MosProjectsConfig
  private runtimes = new Map<string, SectionRuntime>()
  private listeners = new Set<(snapshot: LiveBoardSnapshot)=>void>()
  private queue: Array<()=>Promise<void>> = []
  private running = false
  private requestCache = new Map<string, {payload:string; report:LiveBoardExecutionReport; subscribers:Array<(report:LiveBoardExecutionReport)=>void>; playbackInstanceId:string|null; automaticDurationSeconds:number|null; sectionId:string|null; sourceTemplate:string}>()
  private playbackInstanceSequence = 0
  private lastDevPreviewKey: string | null | undefined
  private operationHistory = new Map<string, LiveBoardExecutionReport>()
  private lastConnectionStatus: string | null = null
  private disposed=false
  private readonly maxQueue = 100
  constructor(connection: LiveBoardConnectionSettings, config: MosMappingSettings, private readonly onChange: (snapshot:LiveBoardSnapshot)=>void = ()=>{}, private readonly onDevPreview:(preview:DevGraphicPreview|null)=>void = ()=>{}) {
    this.projects=normalizeMosProjects(config);this.config=this.activeProject.mappings; this.resetRuntimes(); this.transport=createLiveBoardTransport(connection,snapshot=>this.handleTransportSnapshot(snapshot.status));this.lastConnectionStatus=this.transport.getSnapshot().status
  }
  installSettingsGuard(){registerLiveBoardSettingsHooks((key,value)=>{
    if(key!=='mosMappings'&&key!=='liveBoardConnection')return
    const affected=this.config.sections.filter(s=>this.runtime(s).state!=='OFF'||this.runtime(s).busy).map(s=>s.name)
    if(this.queue.length||this.running||this.transport.getSnapshot().status==='connecting'||[...this.operationHistory.values()].some(report=>report.status==='running'))throw new LiveBoardSettingsGuardError('LIVEBOARD_BUSY',affected,'LiveBoard settings cannot change while operations are queued or running.')
    if(key==='liveBoardConnection'){
      const active=this.config.sections.filter(s=>this.runtime(s).state!=='OFF')
      if(active.length)throw new LiveBoardSettingsGuardError('LIVEBOARD_CONNECTION_ACTIVE',active.map(s=>s.name),'Disconnect all LiveBoard sections before changing the connection.')
      return
    }
    const next=isLegacyMapping(value)?setActiveProjectMappings(this.projects,value):normalizeMosProjects(value)
    if(next.activeProjectId!==this.projects.activeProjectId){const active=this.config.sections.filter(s=>this.runtime(s).state!=='OFF'||this.runtime(s).pendingRequest);if(active.length)throw new LiveBoardSettingsGuardError('LIVEBOARD_PROJECT_SWITCH_ACTIVE',active.map(s=>s.name),'All active sections must be OFF with no pending interaction restore before switching projects.');return}
    if(!next.activeProjectId)return
    const nextActive=next.projects.find(p=>p.id===next.activeProjectId)!.mappings
    const active=this.config.sections.filter(s=>this.runtime(s).state!=='OFF'||this.runtime(s).pendingRequest)
    const nextInteractions=next.projects.find(p=>p.id===next.activeProjectId)!.interactions??[]
    const interactionsChanged=JSON.stringify(nextInteractions)!==JSON.stringify(this.activeProject.interactions??[])
    if((functionalMapping(nextActive)!==functionalMapping(this.config)||interactionsChanged)&&active.length)throw new LiveBoardSettingsGuardError('MOS_MAPPINGS_ACTIVE',active.map(s=>s.name),'All sections must be OFF with no pending interaction restore before changing mappings or interactions.')
  },(key,value)=>{
    if(key==='mosMappings')this.setProjects(value as MosMappingSettings)
    if(key==='liveBoardConnection')this.setConnection(value as LiveBoardConnectionSettings)
  })}
  get activeProject(){return this.projects.projects.find(project=>project.id===this.projects.activeProjectId)??{id:'',name:'',kind:'standalone' as const,mode:'csv' as const,mappings:{version:1 as const,sections:[]}}}
  get snapshot(): LiveBoardSnapshot { const summary=({id,name,kind,mode}:import('../../../src/shared/settings/mosProjects').MosProject)=>({id,name,kind,mode:mode??(kind==='standalone'?'csv':'plasma')});const active=this.activeProject;return {connection:this.transport.getSnapshot(),activeProject:summary(active),projects:this.projects.projects.map(summary),sections:this.config.sections.map(s=>this.sectionSnapshot(s)),operations:[...this.operationHistory.values()]} }
  private readonly plasmaPlaybackSessionId=randomUUID()
  getPlasmaPlaybackSnapshot(requestId?:string):PlasmaPlaybackSnapshot {
    const cached=requestId?this.requestCache.get(`${this.activeProject.id}:${requestId}`):undefined
    return {
      sessionId:this.plasmaPlaybackSessionId,
      busy:this.running||this.queue.length>0,
      identityVersion:1,
      requestInstanceId:cached&&['completed','noop'].includes(cached.report.status)?cached.playbackInstanceId:null,
      sections:this.config.sections.map(section=>{
        const runtime=this.runtime(section)
        const onAir=['ON_A','ON_B','ON_SINGLE'].includes(runtime.state)
        return {sectionId:section.id,state:runtime.state,instanceId:runtime.state==='SUSPENDED'
          ? runtime.suspended?.playbackInstanceId??null : runtime.playbackInstanceId,
          ...(onAir&&runtime.plasmaMosSource&&runtime.sourceTemplate?{plasmaMosSource:{...runtime.plasmaMosSource},sourceTemplate:runtime.sourceTemplate}:{})}
      }),
    }
  }
  subscribe(fn:(s:LiveBoardSnapshot)=>void){this.listeners.add(fn);return()=>this.listeners.delete(fn)}
  setProjects(value:MosMappingSettings){const next=normalizeMosProjects(value);const projectChanged=next.activeProjectId!==this.projects.activeProjectId;const nextProject=next.projects.find(p=>p.id===next.activeProjectId);const nextMapping=nextProject?.mappings??{version:1 as const,sections:[]};const mappingChanged=functionalMapping(nextMapping)!==functionalMapping(this.config);const interactionsChanged=JSON.stringify(nextProject?.interactions??[])!==JSON.stringify(this.activeProject.interactions??[]);if(projectChanged||mappingChanged||interactionsChanged){for(const r of this.runtimes.values())this.cancelTimer(r);this.projects=next;this.config=nextMapping;this.resetRuntimes()}else{this.projects=next;this.config=nextMapping;for(const s of nextMapping.sections)if(!this.runtimes.has(s.id))this.runtimes.set(s.id,defaults(s));for(const id of this.runtimes.keys())if(!nextMapping.sections.some(s=>s.id===id)){const r=this.runtimes.get(id)!;this.cancelTimer(r);this.runtimes.delete(id)}}this.emit()}
  setConfig(config:MosMappingConfig){this.setProjects(setActiveProjectMappings(this.projects,config))}
  setConnection(settings:LiveBoardConnectionSettings){this.transport.disconnect();this.transport=createLiveBoardTransport(settings,snapshot=>this.handleTransportSnapshot(snapshot.status));this.lastConnectionStatus=this.transport.getSnapshot().status;this.emit()}
  connect(){return this.enqueue(async()=>{await this.transport.connect();this.emit()})}
  disconnect(){return this.enqueue(async()=>{this.transport.disconnect();for(const [id,r] of this.runtimes){if(r.state!=='OFF')r.state='NEEDS_RESYNC';this.cancelTimer(r);r.suspended=null;if(r.pendingRequest)this.finishPending(r.pendingRequest,'LiveBoard disconnected; pending title cancelled.');r.pendingRequest=null;this.runtimes.set(id,r)}this.emit()})}
  dispose(){this.disposed=true;this.transport.disconnect();for(const r of this.runtimes.values()){this.cancelTimer(r);r.suspended=null;if(r.pendingRequest)this.finishPending(r.pendingRequest,'Controller disposed; pending title cancelled.');r.pendingRequest=null}this.queue=[];this.emit()}
  execute(request:Request,onReport:(report:LiveBoardExecutionReport)=>void=()=>{}):Promise<LiveBoardExecutionReport>{
    const payload=JSON.stringify({template:request.template,plasmaMosSource:request.plasmaMosSource??null,params:request.params?Object.fromEntries(Object.keys(request.params).sort().map(k=>[k,request.params![k]])):null});const cacheKey=`${request.mapping&&'project'in request.mapping&&request.mapping.project?request.mapping.project.id:this.activeProject.id}:${request.requestId}`;const old=this.requestCache.get(cacheKey)
    if(old){if(old.payload===payload){old.subscribers.push(onReport);onReport(old.report);return Promise.resolve(old.report)}const conflict=this.report('blocked',request.template,null,'requestId was reused with a different payload.');onReport(conflict);return Promise.resolve(conflict)}
    if(this.queue.length+(this.running?1:0)>=this.maxQueue){const blocked=this.report('blocked',request.template,null,'LiveBoard operation queue is full.');onReport(blocked);return Promise.resolve(blocked)}
    let resolve!:(v:LiveBoardExecutionReport)=>void
    const result=new Promise<LiveBoardExecutionReport>(r=>resolve=r)
    const requestedAt=Date.now()
    const requestMapping=request.mapping?.status==='matched'?request.mapping:undefined
    const queued=this.report('queued',request.template,null,null);this.requestCache.set(cacheKey,{payload,report:queued,subscribers:[onReport],playbackInstanceId:null,automaticDurationSeconds:requestMapping?.exitMode==='template-duration'?requestMapping.durationSeconds:null,sectionId:requestMapping?.section.id??null,sourceTemplate:requestMapping?.template??request.template});while(this.requestCache.size>100)this.requestCache.delete(this.requestCache.keys().next().value!);this.broadcastReport(cacheKey,queued)
    this.queue.push(async()=>{const running={...queued,status:'running' as const};this.broadcastReport(cacheKey,running);try{const final=await this.runRequest(request,report=>this.broadcastReport(cacheKey,report),requestedAt);this.broadcastReport(cacheKey,final);resolve(this.requestCache.get(cacheKey)?.report??final)}catch(e){const failed={...queued,status:'failed' as const,error:(e as Error).message};this.broadcastReport(cacheKey,failed);resolve(this.requestCache.get(cacheKey)?.report??failed)}})
    void this.pump();return result
  }
  getAutomaticDurationForRequest(requestId:string,execution:LiveBoardExecutionReport,mapping:MosMappingResolution|undefined):{automaticDurationSeconds:number;remainingDurationMs:number}|undefined {
    if(!['completed','noop'].includes(execution.status)||!['protocol-acknowledged','simulated'].includes(execution.confirmation)||!['ON_A','ON_B','ON_SINGLE'].includes(execution.afterState??''))return undefined
    const mappingProjectId=mapping&&'project'in mapping?mapping.project?.id:undefined
    const cacheProjectId=execution.projectId??mappingProjectId
    if(!cacheProjectId)return undefined
    const cacheKey=`${cacheProjectId}:${requestId}`
    const cached=this.requestCache.get(cacheKey)
    if(!cached||cached.automaticDurationSeconds===null||execution.sectionId!==cached.sectionId||execution.sourceTemplate!==cached.sourceTemplate)return undefined
    const instanceId=cached.playbackInstanceId
    const section=this.activeProject.id===cacheProjectId?this.config.sections.find(item=>item.id===cached.sectionId):undefined
    if(!instanceId||!section)return {automaticDurationSeconds:cached.automaticDurationSeconds,remainingDurationMs:0}
    const runtime=this.runtime(section)
    const remainingDurationMs=runtime.playbackInstanceId===instanceId&&runtime.timerExpiresAt!==null?Math.max(0,runtime.timerExpiresAt-Date.now()):0
    return {automaticDurationSeconds:cached.automaticDurationSeconds,remainingDurationMs}
  }
  takeOut(sectionId:string){return this.enqueue(()=>this.runTakeOut(sectionId))}
  resumeSource(template:string,mapping:MosMappingResolution|undefined,respectTemplateDuration=false,requireMatchingActiveItem=false,plasmaMosSource?:PlasmaMosSourceIdentity){return this.enqueue(async()=>{if(!mapping||mapping.status!=='matched')throw Error('MOS source is not mapped to an active section.');if(mapping.template!==template)throw Error('MOS resume mapping does not match the source template.');const section=this.config.sections.find(item=>item.id===mapping.section.id);if(!section)throw Error('MOS resume section is unavailable.');const runtime=this.runtime(section);if(plasmaMosSource&&(!['ON_A','ON_B','ON_SINGLE'].includes(runtime.state)||runtime.sourceTemplate!==template||!samePlasmaMosSource(runtime.plasmaMosSource,plasmaMosSource)))return {...this.report('blocked',template,section,'The requested MOS identity is not active.',runtime.state),afterState:runtime.state};if(requireMatchingActiveItem){const activeTarget=mapping.targets.find(target=>target.id===runtime.activeTargetId);const expected=Object.create(null) as Record<string,string>;if(runtime.state==='OFF'||runtime.state==='NEEDS_RESYNC'||runtime.sourceTemplate!==template||!activeTarget||activeTarget.fields.some(field=>field.value===null))return {...this.report('blocked',template,section,'The requested OnAir item is not the active graphic.',runtime.state),afterState:runtime.state};for(const field of activeTarget.fields)for(const name of field.fields)expected[name]=field.value!;if(!this.sameFields(runtime.fields.get(activeTarget.id)??{},Object.entries(expected)))return {...this.report('blocked',template,section,'The active graphic fields do not match the requested OnAir item.',runtime.state),afterState:runtime.state}}if(respectTemplateDuration&&runtime.state!=='OFF'&&runtime.state!=='SUSPENDED'&&runtime.exitMode==='template-duration')return {...this.report('blocked',template,section,'This graphic uses its configured automatic duration.',runtime.state),afterState:runtime.state};await this.runTakeOut(section.id,!respectTemplateDuration);const state=this.runtime(section).state;return {...this.report(state==='OFF'?'completed':'blocked',template,section,state==='OFF'?null:'LiveBoard did not confirm that the graphic is off.'),afterState:state}})}
  stop(sectionId:string){return this.enqueue(()=>this.runStop(sectionId))}
  stopAllProjectSections(projectId:string):Promise<LiveBoardStopAllResult>{return this.enqueue(async()=>{if(this.activeProject.id!==projectId)throw Error('Stop all request belongs to a project that is not active.');const sections=[...this.config.sections];for(const section of sections){const runtime=this.runtime(section);this.cancelTimer(runtime);this.cancelSuspensionsBy(section.id,'Project-wide STOP cancelled the pending restore.')}const failedSectionIds:string[]=[];let stopped=0;for(const section of sections){if(await this.runStop(section.id,false))stopped++;else failedSectionIds.push(section.id)}return {snapshot:this.snapshot,stopped,failedSectionIds}})}
  resync(sectionId:string,state:'OFF'|'A'|'B'|'single'){return this.enqueue(async()=>{const s=this.config.sections.find(x=>x.id===sectionId);if(!s)throw Error('Unknown section.');if(state==='single'&&s.targets.length!==1||state==='A'&&s.targets.length!==2||state==='B'&&s.targets.length!==2)throw Error('Resync state does not match the section target count.');const r=this.runtime(s);this.cancelTimer(r);r.suspended=null;if(r.pendingRequest)this.finishPending(r.pendingRequest,'Operator resync cancelled the pending title.');r.pendingRequest=null;this.cancelSuspensionsBy(sectionId,'Source resync cancelled the pending restore.');r.state=state==='OFF'?'OFF':state==='A'?'ON_A':state==='B'?'ON_B':'ON_SINGLE';r.activeTargetId=state==='OFF'?null:s.targets[state==='A'?0:state==='B'?1:0]?.id??null;r.sourceTemplate=null;r.plasmaMosSource=null;r.confirmation='unconfirmed';r.error=null;for(const id of s.targets.map(t=>t.id))r.fields.set(id,null);this.emit()})}
  private async runRequest(req:Request,onProgress:(report:LiveBoardExecutionReport)=>void,requestedAt=Date.now()):Promise<LiveBoardExecutionReport>{
    const projectAtStart=this.activeProject.id
    if((this.activeProject.mode??(this.activeProject.kind==='standalone'?'csv':'plasma'))!=='plasma'&&!req.allowStandalone)return this.report('blocked',req.template,null,'Plasma execution is disabled for CSV projects.')
    if(req.mapping&&'project'in req.mapping&&req.mapping.project&&req.mapping.project.id!==this.activeProject.id)return this.report('blocked',req.template,null,'Receipt mapping belongs to a different active project.')
    if(req.mapping&&req.mapping.status!=='matched')return this.report('blocked',req.template,null,`Receipt mapping is ${req.mapping.status}.`)
    const captured=req.mapping?.status==='matched'?this.sectionFromResolution(req.mapping):null
    const sourceMatch=(captured?[captured]:this.config.sections.flatMap(section=>section.sources.map(source=>({section,source})))).find(x=>x.source.template===req.template)
    if(!sourceMatch)return this.report('blocked',req.template,null,'No saved MOS mapping matches this template.')
    const {section,source}=sourceMatch,r=this.runtime(section),before=r.state
    if(r.state==='NEEDS_RESYNC')return this.report('blocked',req.template,section,'Section needs operator resync.')
    const capturedParams=req.mapping?.status==='matched'?mergeReceiptParams(req.mapping.targets):req.params
    if(capturedParams===null)return this.report('blocked',req.template,section,'Receipt mapping contains conflicting values for a parameter.',before)
    const previousTargetId=r.activeTargetId
    const target=r.state==='SUSPENDED'?section.targets.find(item=>item.id===(r.suspended?.targetId??r.activeTargetId))??section.targets[0]!:this.chooseTarget(section,r.state)
    const mapped=source.fields.flatMap(f=>getMosTargetFields(f.targetFields[target.id]).map(field=>({f,field,value:capturedParams?.[f.param]})));const missing=mapped.filter(x=>typeof x.value!=='string')
    if(missing.length)return this.report('blocked',req.template,section,`Missing mapped parameter(s): ${missing.map(x=>x.f.param).filter((param,index,list)=>list.indexOf(param)===index).join(', ')}`)
    if(r.state==='SUSPENDED') { for(const item of mapped)encodeLiveBoardCommand('LBC_SETTEMPLATEOBJECTVALUE',target.template,item.field,item.value as string);encodeLiveBoardCommand('LBC_PLAYCONTENT',target.template);if(r.pendingRequest)this.finishPending(r.pendingRequest,'Superseded by a newer title while suspended.');r.pendingRequest=req;this.emit();return {...this.report('queued',req.template,section,null,before),origin:'mos-play'} }
    if(r.state!=='OFF'&&r.sourceTemplate===source.template&&r.activeTargetId&&(samePlasmaMosSource(r.plasmaMosSource,req.plasmaMosSource)||!req.plasmaMosSource)){const activeFields=r.fields.get(r.activeTargetId);const requestedPairs=mapped.map(item=>[item.field,item.value as string] as [string,string]);if(activeFields&&this.sameFields(activeFields,requestedPairs)){const cacheKey=`${projectAtStart}:${req.requestId}`;const cached=this.requestCache.get(cacheKey);if(cached)cached.playbackInstanceId=r.playbackInstanceId;return {...this.report('noop',req.template,section,null,before),selectedTargetId:r.activeTargetId,selectedBuffer:this.bufferOf(section,r.activeTargetId),nextBuffer:this.nextBuffer(section,r.state,r.activeTargetId),confirmation:r.confirmation??'unconfirmed'}}}
    // A request made during entry must not play later just because the queue was busy.
    if(r.nextPlayAt!==undefined && requestedAt<r.nextPlayAt && before!=='OFF'){
      return this.report('blocked',req.template,section,`PLAY prea rapid în secțiunea ${section.name}. Reîncearcă după tranziția de intrare.`,before)
    }
    const oldTimerRemaining=r.timerExpiresAt===null?null:Math.max(0,r.timerExpiresAt-Date.now());const oldPlaybackInstanceId=r.playbackInstanceId;this.cancelTimer(r)
    const steps:LiveBoardExecutionReport['steps']=[];const confirmation:LiveBoardExecutionReport['confirmation']=this.transport.mode==='simulation'?'simulated':'unconfirmed';let transitionStarted=false;let resumeSucceeded=false
    const execute=async(kind:'set-field'|'play'|'resume',template:string,targetId:string,buffer:'A'|'B'|'single',field?:string,value?:string)=>{
      const step:LiveBoardExecutionReport['steps'][number]={kind,state:'running',template,targetId,buffer,field,value,timestamp:new Date().toISOString()};steps.push(step);this.emit()
      onProgress({...this.report('running',req.template,section,null,before),steps:[...steps.map(x=>({...x}))],selectedTargetId:target.id,selectedBuffer:this.bufferOf(section,target.id),previousTargetId,nextBuffer:this.nextBuffer(section,r.state,target.id),afterState:r.state,confirmation})
      this.assertCommandsAllowed(section.id,projectAtStart)
      step.command=kind==='set-field'?encodeLiveBoardCommand('LBC_SETTEMPLATEOBJECTVALUE',template,field!,value!):kind==='play'?encodeLiveBoardCommand('LBC_PLAYCONTENT',template):encodeLiveBoardCommand('LBC_RESUMECONTENT',template)
      try{const result=kind==='set-field'?await this.transport.setField(template,field!,value!):kind==='play'?await this.transport.play(template):await this.transport.resume(template);step.state='completed';step.response=result.response;onProgress({...this.report('running',req.template,section,null,before),steps:[...steps.map(x=>({...x}))],selectedTargetId:target.id,selectedBuffer:this.bufferOf(section,target.id),previousTargetId,nextBuffer:this.nextBuffer(section,r.state,target.id),afterState:r.state,confirmation});return result}
      catch(e){step.state='failed';step.error=(e as Error).message;onProgress({...this.report('running',req.template,section,null,before),steps:[...steps.map(x=>({...x}))],selectedTargetId:target.id,selectedBuffer:this.bufferOf(section,target.id),previousTargetId,nextBuffer:this.nextBuffer(section,r.state,target.id),afterState:r.state,confirmation});throw e}
    }
    try{
      for(const item of mapped)encodeLiveBoardCommand('LBC_SETTEMPLATEOBJECTVALUE',target.template,item.field,item.value as string)
      encodeLiveBoardCommand('LBC_PLAYCONTENT',target.template)
      const priorTemplate=before==='OFF'?null:section.targets.find(t=>t.id===previousTargetId)?.template??null;if(priorTemplate)encodeLiveBoardCommand('LBC_RESUMECONTENT',priorTemplate)
      const interactionSteps=await this.runInteractionEvent(section.id,'before-play',req.template,'interaction',steps)
      if(interactionSteps.length){onProgress({...this.report('running',req.template,section,null,before),steps:steps.map(x=>({...x})),selectedTargetId:target.id,selectedBuffer:this.bufferOf(section,target.id),previousTargetId,nextBuffer:this.nextBuffer(section,r.state,target.id),afterState:r.state,confirmation})}
      const fields:Record<string,string>=Object.create(null) as Record<string,string>;for(const item of mapped){fields[item.field]=item.value as string;await execute('set-field',target.template,target.id,this.bufferOf(section,target.id),item.field,item.value as string)}
      r.fields.set(target.id,fields)
      await this.waitDelay(section.dataPropagationDelayMs??250,steps,'wait-data',report=>onProgress({...this.report('running',req.template,section,null,before),steps:[...steps.map(x=>({...x}))],selectedTargetId:target.id,selectedBuffer:this.bufferOf(section,target.id),previousTargetId,nextBuffer:this.nextBuffer(section,r.state,target.id),afterState:r.state,confirmation}))
      if(before==='OFF') {transitionStarted=true;await execute('play',target.template,target.id,this.bufferOf(section,target.id))}
      else {const previous=section.targets.find(t=>t.id===r.activeTargetId);if(!previous)throw Error('Active target is unavailable.');this.cancelTimer(r);transitionStarted=true;await execute('resume',previous.template,previous.id,this.bufferOf(section,previous.id));resumeSucceeded=true;await this.waitDelay(section.resumePlayDelayMs,steps,'wait-transition',report=>onProgress({...this.report('running',req.template,section,null,before),steps:[...steps.map(x=>({...x}))],selectedTargetId:target.id,selectedBuffer:this.bufferOf(section,target.id),previousTargetId,nextBuffer:this.nextBuffer(section,r.state,target.id),afterState:r.state,confirmation})) ;await execute('play',target.template,target.id,this.bufferOf(section,target.id))}
      r.state=section.targets.length===1?'ON_SINGLE':target===section.targets[0]?'ON_A':'ON_B';r.activeTargetId=target.id;r.sourceTemplate=source.template;r.plasmaMosSource=req.plasmaMosSource??null;r.exitMode=source.exitMode;r.durationSeconds=source.durationSeconds;r.error=null;r.confirmation=this.transport.mode==='simulation'?'simulated':'protocol-acknowledged'
      r.playbackInstanceId=this.nextPlaybackInstanceId()
      this.startPlayInterval(r,section.id)
      const cacheEntry=this.requestCache.get(`${projectAtStart}:${req.requestId}`);if(cacheEntry)cacheEntry.playbackInstanceId=r.playbackInstanceId
      if(source.exitMode==='template-duration')this.armTimer(r,target.id,source.durationSeconds*1000,r.playbackInstanceId)
      this.emit();return {...this.report('completed',req.template,section,null,before),selectedTargetId:target.id,selectedBuffer:this.bufferOf(section,target.id),previousTargetId,nextBuffer:this.nextBuffer(section,r.state,target.id),steps,confirmation:this.transport.mode==='simulation'?'simulated':'protocol-acknowledged',afterState:r.state}
    }catch(e){const sent=e instanceof LiveBoardTransportError?e.sent:true;r.fields.set(target.id,null);if(transitionStarted&&(sent||resumeSucceeded)){r.state='NEEDS_RESYNC';r.playbackInstanceId=null}const partialSuspend=steps.some(step=>step.kind==='suspend'&&step.state==='completed');if(partialSuspend){for(const affected of this.runtimes.values())if(affected.suspended?.bySectionId===section.id){affected.state='NEEDS_RESYNC';affected.error='A before-play interaction failed after suspension; operator resync required.';affected.suspended=null;affected.pendingRequest=null;this.cancelTimer(affected)}}else if(!transitionStarted&&oldTimerRemaining!==null&&previousTargetId)this.armTimer(r,previousTargetId,oldTimerRemaining,oldPlaybackInstanceId??undefined);r.error=(e as Error).message;this.emit();return {...this.report('failed',req.template,section,(e as Error).message,before),selectedTargetId:target.id,selectedBuffer:this.bufferOf(section,target.id),previousTargetId,nextBuffer:this.nextBuffer(section,r.state,target.id),steps,afterState:r.state,confirmation:sent?'unconfirmed':r.confirmation??confirmation}}
  }
  private async runStop(sectionId:string,runFollowUpInteractions=true):Promise<boolean>{const s=this.config.sections.find(x=>x.id===sectionId);if(!s)throw Error('Unknown section.');const r=this.runtime(s);const before=r.state;let failed=false;const steps:LiveBoardExecutionReport['steps']=[];const operationId=`manual-${Date.now()}-${Math.random().toString(16).slice(2)}`;for(const target of s.targets){const step:LiveBoardExecutionReport['steps'][number]={kind:'stop',state:'running',template:target.template,targetId:target.id,buffer:this.bufferOf(s,target.id),command:encodeLiveBoardCommand('LBC_STOPCONTENT',target.template),timestamp:new Date().toISOString()};steps.push(step);this.recordManual(s,operationId,steps,'running',before);try{const result=await this.transport.stop(target.template);step.state='completed';step.response=result.response}catch(e){failed=true;step.state='failed';step.error=(e as Error).message;r.error=step.error}this.recordManual(s,operationId,steps,'running',before)}r.state=failed?'NEEDS_RESYNC':'OFF';r.activeTargetId=null;r.sourceTemplate=null;r.plasmaMosSource=null;r.suspended=null;if(r.pendingRequest)this.finishPending(r.pendingRequest,'Operator STOP cancelled the pending title.');r.pendingRequest=null;r.confirmation=failed?'unconfirmed':this.transport.mode==='simulation'?'simulated':'protocol-acknowledged';r.error=failed?r.error:null;this.cancelTimer(r);const report=this.recordManual(s,operationId,steps,failed?'failed':'completed',before);report.afterState=r.state;report.confirmation=r.confirmation;report.error=failed?r.error:null;this.emit();if(!failed&&runFollowUpInteractions&&s.targets[0]){await this.runInteractionEvent(sectionId,'after-stop',s.targets[0].template,'manual');await this.restoreSuspended(sectionId,'stop',s.targets[0].template)}return !failed}
  private async runTakeOut(sectionId:string,force=false){const s=this.config.sections.find(x=>x.id===sectionId);if(!s)throw Error('Unknown section.');const r=this.runtime(s);if(r.state==='NEEDS_RESYNC')throw Error('Resync the section before sending a command.');const before=r.state;const target=s.targets.find(t=>t.id===r.activeTargetId);if(!target)return;if(r.state==='SUSPENDED'){const operationId=`manual-${Date.now()}-${Math.random().toString(16).slice(2)}`;const step:LiveBoardExecutionReport['steps'][number]={kind:'resume',state:'completed',template:target.template,targetId:target.id,buffer:this.bufferOf(s,target.id),response:'NOOP: already suspended; pending restoration cancelled.',timestamp:new Date().toISOString()};r.state='OFF';r.activeTargetId=null;r.sourceTemplate=null;r.plasmaMosSource=null;r.exitMode=null;r.durationSeconds=null;r.error=null;r.suspended=null;if(r.pendingRequest)this.finishPending(r.pendingRequest,'Operator RESUME cancelled the pending title.');r.pendingRequest=null;this.cancelTimer(r);this.recordManual(s,operationId,[step],'completed',before);this.emit();this.cancelSuspensionsBy(sectionId,'Operator RESUME cancelled the pending restore.');return}if(!force&&r.exitMode==='template-duration')return;const operationId=`manual-${Date.now()}-${Math.random().toString(16).slice(2)}`;const step:LiveBoardExecutionReport['steps'][number]={kind:'resume',state:'running',template:target.template,targetId:target.id,buffer:this.bufferOf(s,target.id),command:encodeLiveBoardCommand('LBC_RESUMECONTENT',target.template),timestamp:new Date().toISOString()};const steps=[step];this.recordManual(s,operationId,steps,'running',before);try{const result=await this.transport.resume(target.template);step.state='completed';step.response=result.response;r.state='OFF';r.activeTargetId=null;r.sourceTemplate=null;r.plasmaMosSource=null;r.exitMode=null;r.durationSeconds=null;r.error=null;r.suspended=null;if(r.pendingRequest)this.finishPending(r.pendingRequest,'Operator RESUME cancelled the pending title.');r.pendingRequest=null;r.confirmation=this.transport.mode==='simulation'?'simulated':'protocol-acknowledged';this.cancelTimer(r);this.recordManual(s,operationId,steps,'completed',before);this.emit();await this.runInteractionEvent(sectionId,'after-resume',target.template,'manual');await this.restoreSuspended(sectionId,'resume',target.template)}catch(e){step.state='failed';step.error=(e as Error).message;if(!(e instanceof LiveBoardTransportError)||e.sent)r.state='NEEDS_RESYNC';r.error=(e as Error).message;this.recordManual(s,operationId,steps,'failed',before);this.emit();throw e}}
  private rules():MosInteractionRule[]{return this.activeProject.interactions??[]}
  private async runInteractionEvent(triggerSectionId:string,event:MosInteractionEvent,sourceTemplate:string,provenance:'manual'|'interaction'|'auto-exit'|'resume'|'stop',steps:LiveBoardExecutionReport['steps']=[]):Promise<LiveBoardExecutionReport['steps']>{
    const projectAtStart=this.activeProject.id
    const rules=this.rules().filter(rule=>rule.enabled&&rule.triggerSectionId===triggerSectionId&&rule.event===event)
    const reportId=`interaction-${Date.now()}-${Math.random().toString(16).slice(2)}`
    const trigger=this.config.sections.find(section=>section.id===triggerSectionId)
    // Preflight the full ordered event before its first command.
    for(const rule of rules)for(const action of rule.actions){const section=this.config.sections.find(item=>item.id===action.sectionId)!;const runtime=this.runtime(section);if(runtime.state==='NEEDS_RESYNC')throw new Error(`Interaction destination ${section.name} needs operator resync.`);const targets=action.kind==='stop'?section.targets:action.kind==='play'?section.targets.filter(item=>item.id===action.targetId):section.targets.filter(item=>item.id===runtime.activeTargetId);for(const target of targets){encodeLiveBoardCommand(action.kind==='play'?'LBC_PLAYCONTENT':action.kind==='stop'?'LBC_STOPCONTENT':'LBC_RESUMECONTENT',target.template);if(action.kind==='play'){const required=new Set(section.sources.flatMap(source=>source.fields.flatMap(field=>getMosTargetFields(field.targetFields[target.id]))));const cached=runtime.fields.get(target.id);if([...required].some(field=>!cached||!Object.hasOwn(cached,field)))throw new Error(`Interaction PLAY requires prepared fields for ${section.name}.`)}}}
    for(const rule of rules){
      const actions=rule.actions.map(action=>({action,section:this.config.sections.find(section=>section.id===action.sectionId)!}))
      for(const {action,section} of actions){
        const destination=this.runtime(section)
        if(destination.state==='NEEDS_RESYNC')throw new Error(`Interaction destination ${section.name} needs operator resync.`)
        const targets=action.kind==='stop'?section.targets:action.kind==='play'?section.targets.filter(item=>item.id===action.targetId):section.targets.filter(item=>item.id===destination.activeTargetId)
        for(const target of targets){if(action.kind==='play'){encodeLiveBoardCommand('LBC_PLAYCONTENT',target.template);const required=new Set(section.sources.flatMap(source=>source.fields.flatMap(field=>getMosTargetFields(field.targetFields[target.id]))));const cached=destination.fields.get(target.id);if([...required].some(field=>!cached||!Object.hasOwn(cached,field)))throw new Error(`Interaction PLAY requires prepared fields for ${section.name}.`) }else encodeLiveBoardCommand(action.kind==='stop'?'LBC_STOPCONTENT':'LBC_RESUMECONTENT',target.template)}
      }
      for(const {action,section} of actions){
        const runtime=this.runtime(section)
        const target=action.kind==='play'?section.targets.find(item=>item.id===action.targetId):section.targets.find(item=>item.id===runtime.activeTargetId)
        const kind=action.kind==='suspend'?'suspend':action.kind
        const step:LiveBoardExecutionReport['steps'][number]={kind,state:'running',template:target?.template,targetId:target?.id,buffer:target?this.bufferOf(section,target.id):undefined,interactionRuleName:rule.name,interactionAction:action.kind,sourceSectionId:triggerSectionId,sourceSectionName:trigger?.name,affectedSectionId:section.id,affectedSectionName:section.name,provenance,timestamp:new Date().toISOString()}
        steps.push(step);this.emit();let stopActionAttempted=false
        try{
          this.assertCommandsAllowed(section.id,projectAtStart)
          if(action.kind==='suspend'){
            // An OFF destination has nothing to pause and must never create a synthetic restore.
            if(runtime.state==='OFF'||runtime.state==='SUSPENDED'||!target){step.state='completed';step.response='NOOP: destination is OFF or already suspended.'}
            else {
              const source=this.config.sections.find(item=>item.id===triggerSectionId)
              const previousState=runtime.state
              const timerRemaining=runtime.timerExpiresAt===null?null:Math.max(0,runtime.timerExpiresAt-Date.now())
              const command=encodeLiveBoardCommand('LBC_RESUMECONTENT',target.template);step.command=command
              const result=await this.transport.resume(target.template);step.response=result.response;step.state='completed'
              runtime.suspended={bySectionId:triggerSectionId,bySectionName:source?.name??triggerSectionId,byTemplate:sourceTemplate,ruleName:rule.name,projectId:projectAtStart,restoreOn:action.restoreOn??'auto-exit',targetId:target.id,state:previousState,sourceTemplate:runtime.sourceTemplate,plasmaMosSource:runtime.plasmaMosSource,exitMode:runtime.exitMode,durationSeconds:runtime.durationSeconds,fields:runtime.fields.get(target.id)?{...runtime.fields.get(target.id)!}:null,confirmation:runtime.confirmation,timerRemaining,playbackInstanceId:runtime.playbackInstanceId}
              this.cancelTimer(runtime);runtime.state='SUSPENDED';runtime.confirmation=this.transport.mode==='simulation'?'simulated':'protocol-acknowledged';runtime.error=null
            }
          } else if(action.kind==='stop'){
            let stopFailed=false
            for(let index=0;index<section.targets.length;index++){
              const stopTarget=section.targets[index]!
              const stopStep=index===0?step:{kind:'stop' as const,state:'running' as const,template:stopTarget.template,targetId:stopTarget.id,buffer:this.bufferOf(section,stopTarget.id),interactionRuleName:rule.name,interactionAction:'stop' as const,sourceSectionId:triggerSectionId,sourceSectionName:trigger?.name,affectedSectionId:section.id,affectedSectionName:section.name,provenance,timestamp:new Date().toISOString(),command:encodeLiveBoardCommand('LBC_STOPCONTENT',stopTarget.template)}
              if(stopStep!==step)steps.push(stopStep)
              stopStep.template=stopTarget.template;stopStep.targetId=stopTarget.id;stopStep.buffer=this.bufferOf(section,stopTarget.id);stopStep.command=encodeLiveBoardCommand('LBC_STOPCONTENT',stopTarget.template);stopActionAttempted=true
              try{const result=await this.transport.stop(stopTarget.template);stopStep.state='completed';stopStep.response=result.response}catch(error){stopFailed=true;stopStep.state='failed';stopStep.error=(error as Error).message}
            }
            this.cancelTimer(runtime);runtime.suspended=null;if(runtime.pendingRequest)this.finishPending(runtime.pendingRequest,'Interaction STOP cancelled the pending title.');runtime.pendingRequest=null;runtime.state=stopFailed?'NEEDS_RESYNC':'OFF';runtime.activeTargetId=null;runtime.sourceTemplate=null;runtime.plasmaMosSource=null;runtime.confirmation=stopFailed?'unconfirmed':this.transport.mode==='simulation'?'simulated':'protocol-acknowledged';if(stopFailed)throw new Error(`Interaction STOP failed for ${section.name}.`);await this.restoreSuspended(section.id,'stop',target?.template??section.targets[0]!.template)
          } else if(!target){step.state='completed';step.response='NOOP: target is not active.'}
          else if(action.kind==='play'){
            step.command=encodeLiveBoardCommand('LBC_PLAYCONTENT',target.template)
            this.cancelTimer(runtime);runtime.suspended=null;if(runtime.pendingRequest)this.finishPending(runtime.pendingRequest,'Interaction PLAY cancelled the pending title.');runtime.pendingRequest=null
            const result=await this.transport.play(target.template);this.startPlayInterval(runtime,section.id);step.state='completed';step.response=result.response
             runtime.state=section.targets.length===1?'ON_SINGLE':target===section.targets[0]?'ON_A':'ON_B';runtime.activeTargetId=target.id;runtime.sourceTemplate=null;runtime.plasmaMosSource=null;runtime.playbackInstanceId=this.nextPlaybackInstanceId();runtime.confirmation=this.transport.mode==='simulation'?'simulated':'protocol-acknowledged';runtime.error=null;this.cancelSuspensionsBy(section.id,'Interaction PLAY replaced the source before its pending restore.')
          } else if(runtime.state==='SUSPENDED'&&action.kind==='resume'){step.state='completed';step.response='NOOP: already suspended; pending restoration cancelled.';runtime.state='OFF';runtime.activeTargetId=null;runtime.sourceTemplate=null;runtime.plasmaMosSource=null;runtime.suspended=null;if(runtime.pendingRequest)this.finishPending(runtime.pendingRequest,'Interaction RESUME cancelled the pending title.');runtime.pendingRequest=null;this.cancelTimer(runtime);this.cancelSuspensionsBy(section.id,'Interaction RESUME cancelled the pending restore.')}
          else if(runtime.state==='OFF') {step.state='completed';step.response='NOOP: section is OFF.'}
          else {
            step.command=encodeLiveBoardCommand('LBC_RESUMECONTENT',target.template)
            const result=await this.transport.resume(target.template);step.state='completed';step.response=result.response
            runtime.state='OFF';runtime.activeTargetId=null;runtime.sourceTemplate=null;runtime.plasmaMosSource=null;runtime.suspended=null;if(runtime.pendingRequest)this.finishPending(runtime.pendingRequest,`Interaction ${action.kind.toUpperCase()} cancelled the pending title.`);runtime.pendingRequest=null;runtime.confirmation=this.transport.mode==='simulation'?'simulated':'protocol-acknowledged';runtime.error=null;this.cancelTimer(runtime);await this.restoreSuspended(section.id,'resume',target.template)
          }
          this.emit()
          if(action.delayMs>0){const wait:LiveBoardExecutionReport['steps'][number]={kind:'wait-transition',state:'running',ms:action.delayMs,interactionRuleName:rule.name,interactionAction:action.kind,sourceSectionId:triggerSectionId,sourceSectionName:trigger?.name,affectedSectionId:section.id,affectedSectionName:section.name,provenance,timestamp:new Date().toISOString()};steps.push(wait);this.emit();await new Promise<void>(resolve=>setTimeout(resolve,action.delayMs));wait.state='completed'}
        }catch(error){
          const errorMessage=(error as Error).message
          if(!(action.kind==='stop'&&stopActionAttempted)){step.state='failed';step.error=errorMessage}
          if(!(error instanceof LiveBoardTransportError)||error.sent){runtime.state='NEEDS_RESYNC';runtime.error=errorMessage;runtime.suspended=null;runtime.pendingRequest=null;this.cancelTimer(runtime)}
          this.emit()
          const failure={...this.report('failed',sourceTemplate,trigger??null,errorMessage),operationId:reportId,origin:provenance==='auto-exit'?'auto-exit' as const:'interaction' as const,interactionRuleName:rule.name,interactionSourceSectionId:triggerSectionId,autoExitSourceTemplate:provenance==='auto-exit'?sourceTemplate:undefined,steps:steps.map(item=>({...item}))}
          this.operationHistory.set(reportId,failure);this.emit();throw error
        }
      }
    }
    if(rules.length&&trigger){const report={...this.report('completed',sourceTemplate,trigger,null,this.runtime(trigger).state),operationId:reportId,origin:provenance==='auto-exit'?'auto-exit' as const:'interaction' as const,interactionSourceSectionId:triggerSectionId,autoExitSourceTemplate:provenance==='auto-exit'?sourceTemplate:undefined,steps:steps.map(item=>({...item}))};this.operationHistory.set(reportId,report);while(this.operationHistory.size>50)this.operationHistory.delete(this.operationHistory.keys().next().value!);this.emit()}
    return steps
  }
  private async restoreSuspended(sourceSectionId:string,exit:'auto-exit'|'resume'|'stop',sourceTemplate:string):Promise<void>{
    for(const section of this.config.sections){const runtime=this.runtime(section),saved=runtime.suspended;if(!saved||saved.bySectionId!==sourceSectionId||!(saved.restoreOn==='any-exit'||saved.restoreOn===exit))continue
      const target=section.targets.find(item=>item.id===saved.targetId);if(!target){runtime.state='NEEDS_RESYNC';runtime.error='Suspended target disappeared; operator resync required.';runtime.suspended=null;continue}
      const pending=runtime.pendingRequest;const step:LiveBoardExecutionReport['steps'][number]={kind:'play',state:'running',template:target.template,targetId:target.id,buffer:this.bufferOf(section,target.id),interactionRuleName:saved.ruleName,interactionAction:'play',sourceSectionId,sourceSectionName:saved.bySectionName,affectedSectionId:section.id,affectedSectionName:section.name,provenance:exit,timestamp:new Date().toISOString(),command:encodeLiveBoardCommand('LBC_PLAYCONTENT',target.template)}
      const operationId=`restore-${Date.now()}-${Math.random().toString(16).slice(2)}`
      try{
        let status:LiveBoardExecutionReport['status']='completed',reportError:string|null=null
        if(pending){
          // The pending request supersedes restoration of the old content; do not claim a PLAY
          // command that was never sent. Still execute it even if its history entry was evicted.
          step.state='completed';step.command=undefined;step.response='RESTORE SUPERSEDED BY PENDING PLAY'
          runtime.state='OFF';runtime.activeTargetId=null;runtime.sourceTemplate=null;runtime.plasmaMosSource=null;runtime.suspended=null;runtime.pendingRequest=null;this.emit()
          const cacheKey=`${this.activeProject.id}:${pending.requestId}`
          const final=await this.runRequest(pending,report=>this.broadcastReport(cacheKey,report))
          if(this.requestCache.has(cacheKey))this.broadcastReport(cacheKey,final)
          else{const pendingReport={...final,operationId:cacheKey,origin:'mos-play' as const};this.operationHistory.set(cacheKey,pendingReport);while(this.operationHistory.size>50)this.operationHistory.delete(this.operationHistory.keys().next().value!)}
          status=final.status;reportError=final.error
        }else{
        this.assertCommandsAllowed(section.id,saved.projectId);const result=await this.transport.play(target.template);this.startPlayInterval(runtime,section.id);step.state='completed';step.response=result.response;runtime.state=saved.state;runtime.activeTargetId=target.id;runtime.sourceTemplate=saved.sourceTemplate;runtime.plasmaMosSource=saved.plasmaMosSource;runtime.exitMode=saved.exitMode;runtime.durationSeconds=saved.durationSeconds;runtime.fields.set(target.id,saved.fields?{...saved.fields}:null);runtime.confirmation=this.transport.mode==='simulation'?'simulated':'protocol-acknowledged';runtime.error=null;runtime.suspended=null;runtime.pendingRequest=null;runtime.playbackInstanceId=saved.playbackInstanceId;if(saved.timerRemaining!==null&&saved.sourceTemplate)this.armTimer(runtime,target.id,saved.timerRemaining,saved.playbackInstanceId??undefined);this.emit()
        }
        const report={...this.report(status,sourceTemplate,this.config.sections.find(item=>item.id===sourceSectionId)??null,reportError),operationId,origin:exit==='auto-exit'?'auto-exit' as const:'interaction' as const,interactionRuleName:saved.ruleName,interactionSourceSectionId:sourceSectionId,autoExitSourceTemplate:exit==='auto-exit'?sourceTemplate:undefined,steps:[step]};this.operationHistory.set(operationId,report);while(this.operationHistory.size>50)this.operationHistory.delete(this.operationHistory.keys().next().value!);this.emit()
      }catch(error){step.state='failed';step.error=(error as Error).message;runtime.state='NEEDS_RESYNC';runtime.error=step.error;runtime.suspended=null;runtime.pendingRequest=null;this.cancelTimer(runtime);this.emit();const id=`auto-exit-${Date.now()}-${Math.random().toString(16).slice(2)}`;const report={...this.report('failed',sourceTemplate,this.config.sections.find(item=>item.id===sourceSectionId)??null,step.error),operationId:id,origin:exit==='auto-exit'?'auto-exit' as const:'interaction' as const,interactionSourceSectionId:sourceSectionId,autoExitSourceTemplate:exit==='auto-exit'?sourceTemplate:undefined,steps:[step]};this.operationHistory.set(id,report);this.emit();this.cancelSuspensionsBy(sourceSectionId,'A restore command failed; operator resync required.');return}
    }
    this.cancelSuspensionsBy(sourceSectionId,`Source exited via ${exit}; this restore was not configured for that exit.`)
  }
  private cancelSuspensionsBy(sourceSectionId:string,reason:string){for(const runtime of this.runtimes.values())if(runtime.suspended?.bySectionId===sourceSectionId){runtime.suspended=null;runtime.state='OFF';runtime.activeTargetId=null;runtime.sourceTemplate=null;runtime.plasmaMosSource=null;if(runtime.pendingRequest)this.finishPending(runtime.pendingRequest,reason);runtime.pendingRequest=null;this.cancelTimer(runtime)}this.emit()}
  private assertCommandsAllowed(sectionId:string,projectId:string){if(this.disposed)throw new Error('LiveBoard controller is disposed.');if(this.activeProject.id!==projectId)throw new Error('Active project changed during LiveBoard execution.');const section=this.config.sections.find(item=>item.id===sectionId);if(!section)throw new Error('LiveBoard section changed during execution.');if(this.runtime(section).state==='NEEDS_RESYNC')throw new Error('Section needs operator resync.');if(this.transport.mode==='tcp'&&this.transport.getSnapshot().status!=='connected')throw new Error('LiveBoard disconnected during execution.')}
  private finishPending(request:Request,reason:string){const cacheKey=`${this.activeProject.id}:${request.requestId}`;const blocked=this.report('blocked',request.template,null,reason);this.broadcastReport(cacheKey,blocked)}
  private enqueue<T>(fn:()=>Promise<T>):Promise<T>{if(this.queue.length+(this.running?1:0)>=this.maxQueue)return Promise.reject(Error('LiveBoard operation queue is full.'));return new Promise((resolve,reject)=>{this.queue.push(async()=>{try{resolve(await fn())}catch(e){reject(e)}});void this.pump()})}
  private async pump(){if(this.running)return;this.running=true;while(this.queue.length){const fn=this.queue.shift()!;try{await fn()}catch{} }this.running=false;this.emit()}
  private waitDelay(ms:number,steps:LiveBoardExecutionReport['steps'],kind:'wait-data'|'wait-transition',progress:(report:LiveBoardExecutionReport)=>void){steps.push({kind,state:'running',ms,timestamp:new Date().toISOString()});this.emit();progress(this.report('running','',null,null));return new Promise<void>(resolve=>setTimeout(()=>{const s=steps.at(-1);if(s)s.state='completed';resolve()},ms))}
  private chooseTarget(s:MosMappingSection,state:LiveBoardSectionState){return state==='OFF'||s.targets.length===1?s.targets[0]:s.targets.find(t=>t.id!==this.runtime(s).activeTargetId)??s.targets[0]}
  private nextBuffer(s:MosMappingSection,_state:LiveBoardSectionState,selectedId:string):'A'|'B'|'single'{if(s.targets.length===1)return 'single';const other=s.targets.find(t=>t.id!==selectedId);return other?this.bufferOf(s,other.id):'single'}
  private sectionFromResolution(m:MosMappingResolution & {status:'matched'}):{section:MosMappingSection;source:MosMappingSource}{
    const targets=m.targets.map(t=>({id:t.id,template:t.template}))
    const params=[...new Set(m.targets.flatMap(target=>target.fields.map(field=>field.param)))]
    const source:MosMappingSource={id:`captured-${m.template}`,template:m.template,exitMode:m.exitMode,durationSeconds:m.durationSeconds,fields:params.map(param=>({id:`captured-${param}`,param,targetFields:Object.fromEntries(m.targets.map(target=>[target.id,target.fields.filter(field=>field.param===param).flatMap(field=>field.fields)]))}))}
    return {section:{id:m.section.id,name:m.section.name,targets,resumePlayDelayMs:m.resumePlayDelayMs,dataPropagationDelayMs:m.dataPropagationDelayMs,sources:[source]},source}
  }
  private bufferOf(s:MosMappingSection,id:string):'A'|'B'|'single'{return s.targets.length===1?'single':id===s.targets[0].id?'A':'B'}
  private sameFields(a:Record<string,string>,b:Array<[string,string]>){return b.every(([k,v])=>a[k]===v)&&Object.keys(a).length===b.length}
  private startPlayInterval(runtime:SectionRuntime,sectionId:string){
    // CSV, static and HTTP requests may carry only a partial mapping snapshot.
    const interval=this.config.sections.find(section=>section.id===sectionId)?.playIntervalMs??0
    runtime.nextPlayAt=interval ? Date.now()+interval : undefined
  }
  private runtime(s:MosMappingSection){let r=this.runtimes.get(s.id);if(!r){r=defaults(s);this.runtimes.set(s.id,r)}return r}
  private sectionSnapshot(s:MosMappingSection):LiveBoardSectionSnapshot{const r=this.runtime(s);return {sectionId:s.id,name:s.name,state:r.state,activeTargetId:r.activeTargetId,activeBuffer:r.activeTargetId?this.bufferOf(s,r.activeTargetId):null,busy:r.busy||this.running,buffers:s.targets.map(t=>({id:t.id,template:t.template,buffer:this.bufferOf(s,t.id),fields:r.fields.get(t.id)??null})),sourceTemplate:r.sourceTemplate,plasmaMosSource:['ON_A','ON_B','ON_SINGLE'].includes(r.state)?r.plasmaMosSource:null,suspendedPlasmaMosSource:r.state==='SUSPENDED'?r.suspended?.plasmaMosSource??null:null,exitMode:r.sourceTemplate?r.exitMode:null,error:r.error,confirmation:r.confirmation,suspendedBy:r.suspended?{sectionId:r.suspended.bySectionId,sectionName:r.suspended.bySectionName,template:r.suspended.byTemplate}:null,pendingRestore:!!r.suspended,pendingTemplate:r.pendingRequest?.template??null}}
  private report(status:LiveBoardExecutionReport['status'],template:string,s:MosMappingSection|null,error:string|null,before:LiveBoardSectionState|null=null):LiveBoardExecutionReport{return {status,mode:this.transport.mode,projectId:this.activeProject.id,projectName:this.activeProject.name,projectKind:this.activeProject.kind,sectionId:s?.id??null,sectionName:s?.name??null,sourceTemplate:template,beforeState:before,afterState:s?this.runtime(s).state:null,selectedTargetId:null,selectedBuffer:null,previousTargetId:null,nextBuffer:null,steps:[],error,confirmation:this.transport.mode==='simulation'?'simulated':'unconfirmed'}}
  private resetRuntimes(){this.runtimes.clear();for(const s of this.config.sections)this.runtimes.set(s.id,defaults(s))}
  private cancelTimer(r:SectionRuntime){r.timerGeneration++;if(r.timer)clearTimeout(r.timer);r.timer=null;r.timerExpiresAt=null;r.playbackInstanceId=null}
  private nextPlaybackInstanceId(){return `playback-${++this.playbackInstanceSequence}`}
  private armTimer(r:SectionRuntime,targetId:string,ms:number,playbackInstanceId?:string){this.cancelTimer(r);const generation=r.timerGeneration;r.playbackInstanceId=playbackInstanceId??this.nextPlaybackInstanceId();r.timerExpiresAt=Date.now()+ms;r.timer=setTimeout(()=>{if(generation!==r.timerGeneration||r.activeTargetId!==targetId||r.state==='NEEDS_RESYNC')return;r.timer=null;r.timerExpiresAt=null;r.playbackInstanceId=null;this.enqueue(async()=>{if(generation!==r.timerGeneration||r.activeTargetId!==targetId||r.state==='NEEDS_RESYNC')return;const section=this.config.sections.find(item=>this.runtime(item)===r);if(!section)return;const sourceTemplate=r.sourceTemplate??section.targets.find(item=>item.id===targetId)?.template??'';if(this.transport.mode==='tcp'&&this.transport.getSnapshot().status!=='connected'){r.state='NEEDS_RESYNC';r.error='LiveBoard disconnected before auto-exit; operator resync required.';this.cancelSuspensionsBy(section.id,'LiveBoard disconnected before auto-exit.');this.emit();return}r.timerGeneration++;const before=r.state;r.state='OFF';r.activeTargetId=null;r.sourceTemplate=null;r.plasmaMosSource=null;r.exitMode=null;r.durationSeconds=null;r.confirmation=this.transport.mode==='simulation'?'simulated':'protocol-acknowledged';const operationId=`auto-exit-${Date.now()}-${Math.random().toString(16).slice(2)}`;const exitReport={...this.report('completed',sourceTemplate,section,null,before),operationId,origin:'auto-exit' as const,interactionSourceSectionId:section.id,autoExitSourceTemplate:sourceTemplate};this.operationHistory.set(operationId,exitReport);while(this.operationHistory.size>50)this.operationHistory.delete(this.operationHistory.keys().next().value!);this.emit();try{await this.runInteractionEvent(section.id,'after-auto-exit',sourceTemplate,'auto-exit');await this.restoreSuspended(section.id,'auto-exit',sourceTemplate)}catch(error){const failed={...exitReport,status:'failed' as const,error:(error as Error).message};this.operationHistory.set(operationId,failed);this.emit();r.state='NEEDS_RESYNC';r.error=(error as Error).message;this.cancelTimer(r);this.cancelSuspensionsBy(section.id,'Auto-exit failed; operator resync required.')}}).catch(error=>{r.state='NEEDS_RESYNC';r.error=`Auto-exit could not be queued: ${(error as Error).message}`;this.cancelTimer(r);this.cancelSuspensionsBy([...this.config.sections].find(item=>this.runtime(item)===r)?.id??'','Auto-exit could not be queued.');const id=`auto-exit-${Date.now()}-${Math.random().toString(16).slice(2)}`;const report={...this.report('failed',r.sourceTemplate??'',null,r.error),operationId:id,origin:'auto-exit' as const,autoExitSourceTemplate:r.sourceTemplate??undefined};this.operationHistory.set(id,report);this.emit()})},ms)}
  private emit(){const s=this.snapshot;this.onChange(s);for(const fn of this.listeners)fn(s);this.publishActiveDevPreview()}
  private publishActiveDevPreview(){
    const activeStates=new Set<LiveBoardSectionState>(['ON_A','ON_B','ON_SINGLE'])
    const active=this.config.sections.flatMap(section=>{
      const runtime=this.runtime(section)
      if(!activeStates.has(runtime.state)||!runtime.activeTargetId)return []
      const target=section.targets.find(item=>item.id===runtime.activeTargetId)
      if(!target)return []
      const order=Number(runtime.playbackInstanceId?.match(/(\d+)$/)?.[1]??0)
      const fields=runtime.fields.get(target.id)??null
      return [{order,preview:{template:target.template,targetId:target.id,fields:Object.entries(fields??{}).map(([name,value])=>({name,value})),playedAt:''} satisfies DevGraphicPreview}]
    })
    let preview=active.sort((a,b)=>b.order-a.order)[0]?.preview
    if(!preview){
      const suspended=this.config.sections.flatMap(section=>{
        const runtime=this.runtime(section),saved=runtime.suspended
        if(runtime.state!=='SUSPENDED'||!saved||saved.state==='OFF'||saved.state==='SUSPENDED')return []
        const target=section.targets.find(item=>item.id===saved.targetId)
        if(!target)return []
        const order=Number(saved.playbackInstanceId?.match(/(\d+)$/)?.[1]??0)
        return [{order,preview:{template:target.template,targetId:target.id,fields:Object.entries(saved.fields??{}).map(([name,value])=>({name,value})),playedAt:''} satisfies DevGraphicPreview}]
      })
      preview=suspended.sort((a,b)=>b.order-a.order)[0]?.preview
    }
    const key=preview?JSON.stringify({template:preview.template,targetId:preview.targetId,fields:preview.fields}):null
    if(key===this.lastDevPreviewKey)return
    this.lastDevPreviewKey=key
    this.onDevPreview(preview?{...preview,playedAt:new Date().toISOString()}:null)
  }
  private broadcastReport(requestId:string,report:LiveBoardExecutionReport){const cached=this.requestCache.get(requestId);if(cached){const recorded={...report,operationId:requestId,origin:'mos-play' as const};cached.report=recorded;this.operationHistory.set(requestId,recorded);while(this.operationHistory.size>50)this.operationHistory.delete(this.operationHistory.keys().next().value!);for(const fn of cached.subscribers)fn(recorded)}}
  private handleTransportSnapshot(status:string){if(!this.transport)return;if(this.lastConnectionStatus==='connected'&&status!=='connected'){for(const r of this.runtimes.values()){if(r.state!=='OFF'){r.state='NEEDS_RESYNC';r.error='LiveBoard connection was lost; operator resync required.'}this.cancelTimer(r);r.suspended=null;if(r.pendingRequest)this.finishPending(r.pendingRequest,'LiveBoard disconnected; pending title cancelled.');r.pendingRequest=null}}this.lastConnectionStatus=status;this.emit()}
  private recordManual(section:MosMappingSection,operationId:string,steps:LiveBoardExecutionReport['steps'],status:LiveBoardExecutionReport['status'],beforeState:LiveBoardSectionState){const confirmation:LiveBoardExecutionReport['confirmation']=this.transport.mode==='simulation'?'simulated':status==='completed'?'protocol-acknowledged':'unconfirmed';const report={...this.report(status,'',section,null,beforeState),operationId,origin:'manual' as const,steps:steps.map(s=>({...s})),afterState:this.runtime(section).state,confirmation};this.operationHistory.set(operationId,report);while(this.operationHistory.size>50)this.operationHistory.delete(this.operationHistory.keys().next().value!);this.emit();return report}
}
