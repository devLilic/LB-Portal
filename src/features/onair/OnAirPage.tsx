import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import type {CSSProperties,KeyboardEvent as ReactKeyboardEvent,ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {useTranslation} from 'react-i18next'
import type {OnAirError,OnAirGroup,OnAirProjectSummary,OnAirState} from '../../shared/onair/contracts'
import {resolveOnAirGraphic,type OnAirGraphicKind,type OnAirGraphicResolution} from '../../shared/onair/mappings'
import type {MosProject} from '../../shared/settings/mosProjects'
import type {LiveBoardSnapshot} from '../../shared/liveboard/runtime'
import {formatPlasmaPersonLabel,getPlasmaMosPresentation} from './plasmaMosPresentation'
import {isPlasmaMosItemOnAir,isPlasmaMosItemSuspended} from './plasmaMosOnAir'
import {createMosPlaybackCooldown} from './mosPlaybackCooldown'
import './onair.css'
import EditionBar, {type EditionBarHandle,type Selection} from './EditionBar'
import {editionDay} from './editions'
import {findLastCsvGraphic,isRefreshLastCsvKey,type CsvGraphicSelection} from './csvLastGraphic'

// Explicitly loaded historical editions remain usable across navigation in this session.
const confirmedEditions=new Map<string,string>()

type Props={selectedProjectId:string|null;onSelectedProjectIdChange:(id:string|null)=>void;controlsHost:HTMLDivElement|null}
type Tab={key:string;group:OnAirGroup|null;kind:'invited'|'beta'|'other';label:string;description:string}

export default function OnAirPage({selectedProjectId,onSelectedProjectIdChange,controlsHost}:Props){
 const {t}=useTranslation('onair')
 const [projects,setProjects]=useState<OnAirProjectSummary[]>([])
 const [mosProjects,setMosProjects]=useState<MosProject[]>([])
 const [settingsError,setSettingsError]=useState(false)
 const [state,setState]=useState<OnAirState|null>(null)
 const [liveBoard,setLiveBoard]=useState<LiveBoardSnapshot|null>(null)
 const [connectionBusy,setConnectionBusy]=useState(false)
 const [connectionError,setConnectionError]=useState('')
 const [operatorPanelOpen,setOperatorPanelOpen]=useState(false)
 const [operatorPanelPosition,setOperatorPanelPosition]=useState<{top:number;right:number;maxHeight:number}|null>(null)
 const [projectActivationBusy,setProjectActivationBusy]=useState(false)
 const [projectActivationNotice,setProjectActivationNotice]=useState('')
 const [projectActivationFailed,setProjectActivationFailed]=useState(false)
 const [stopAllBusy,setStopAllBusy]=useState(false)
 const [stopAllNotice,setStopAllNotice]=useState('')
 const [stopAllFailed,setStopAllFailed]=useState(false)
 const [selectedGroupKey,setSelectedGroupKey]=useState<string|null>(null)
 const [listError,setListError]=useState(false)
 const [loading,setLoading]=useState(true)
 const [refreshing,setRefreshing]=useState(false)
 const [newItemIds,setNewItemIds]=useState<Set<string>>(()=>new Set())
 const [fadingItemIds,setFadingItemIds]=useState<Set<string>>(()=>new Set())
 const [selectedItemId,setSelectedItemId]=useState<string|null>(null)
 const [csvFocusRequest,setCsvFocusRequest]=useState<(CsvGraphicSelection&{projectId:string})|null>(null)
 const [tryStartMosCommand]=useState(()=>createMosPlaybackCooldown())
 const titleNumberBuffer=useRef('')
 const titleNumberTimer=useRef<number|undefined>(undefined)
 const newItemTimeouts=useRef(new Map<string,{fade:number;remove:number}>())
 const sequence=useRef(0)
 const mounted=useRef(false)
 const snapshotRef=useRef<OnAirState|null>(null)
 const editionBarRef=useRef<EditionBarHandle>(null)
 const tabRefs=useRef<Array<HTMLButtonElement|null>>([])
 const panelRef=useRef<HTMLElement|null>(null)
 const focusStoryRequest=useRef<string|null>(null)
 const operatorButtonRef=useRef<HTMLButtonElement|null>(null)
 const operatorPanelRef=useRef<HTMLElement|null>(null)
 const activeSelection=useRef<{projectId:string;key:string}|null>(null)
 const project=projects.find(item=>item.id===selectedProjectId)??null
 const liveBoardConnection=liveBoard?.connection
 const liveBoardExecutionBusy=liveBoard?.sections.some(section=>section.busy)??false
 const changeLiveBoardConnection=async()=>{
  if(!liveBoardConnection||liveBoardExecutionBusy)return
  setConnectionBusy(true);setConnectionError('')
  try{setLiveBoard(await (liveBoardConnection.status==='connected'?window.liveBoardApi.disconnect():window.liveBoardApi.connect()))}
  catch(reason){setConnectionError(reason instanceof Error?reason.message:String(reason))}
  finally{setConnectionBusy(false)}
 }

 useEffect(()=>{
  if(!operatorPanelOpen)return
  const updatePosition=()=>{
   const rect=operatorButtonRef.current?.getBoundingClientRect()
   if(!rect)return
   const top=Math.max(8,Math.min(rect.bottom+8,window.innerHeight-220))
   setOperatorPanelPosition({top,right:Math.max(8,window.innerWidth-rect.right),maxHeight:Math.max(100,window.innerHeight-top-16)})
  }
  const onPointerDown=(event:PointerEvent)=>{
   const target=event.target as Node
   if(!operatorPanelRef.current?.contains(target)&&!operatorButtonRef.current?.contains(target))setOperatorPanelOpen(false)
  }
  const onKeyDown=(event:KeyboardEvent)=>{if(event.key==='Escape'){setOperatorPanelOpen(false);operatorButtonRef.current?.focus()}}
  updatePosition()
  window.addEventListener('resize',updatePosition)
  window.addEventListener('scroll',updatePosition,true)
  document.addEventListener('pointerdown',onPointerDown)
  document.addEventListener('keydown',onKeyDown)
  return()=>{window.removeEventListener('resize',updatePosition);window.removeEventListener('scroll',updatePosition,true);document.removeEventListener('pointerdown',onPointerDown);document.removeEventListener('keydown',onKeyDown)}
 },[operatorPanelOpen])

 useEffect(()=>{
  mounted.current=true
  let live=true
  void window.onAirApi.listProjects().then(items=>{
   if(!live)return
   setProjects(items)
   const previous=items.find(item=>item.id===selectedProjectId)
   const next=previous??items.find(item=>item.folderPath)??items[0]??null
   if(next){onSelectedProjectIdChange(next.id)}else{onSelectedProjectIdChange(null);setLoading(false)}
  }).catch(()=>{if(live){setListError(true);setLoading(false)}})
  void window.settingsApi.getMosProjects().then(config=>{
   if(live)setMosProjects(config.projects)
  }).catch(()=>{if(live)setSettingsError(true)})
  return()=>{live=false;mounted.current=false;sequence.current++;clearNewItemTimeouts(newItemTimeouts.current)}
 },[])

 useEffect(()=>{
  let live=true
  const unsubscribe=window.liveBoardApi.onSnapshot(value=>{if(live)setLiveBoard(value)})
  void window.liveBoardApi.getSnapshot().then(value=>{if(live)setLiveBoard(value)}).catch(()=>{})
  return()=>{live=false;unsubscribe()}
 },[])

 const loadSnapshot=useCallback(async(projectId:string,refresh=false,silent=false):Promise<OnAirState|null>=>{
  const request=++sequence.current
  if(!silent)setLoading(!refresh)
  if(refresh)setRefreshing(true)
  try{
   const next=refresh?await window.onAirApi.refresh(projectId):await window.onAirApi.getSnapshot(projectId)
   if(!mounted.current||request!==sequence.current||selectedProjectId!==projectId)return null
   const previousSnapshot=snapshotRef.current?.projectId===projectId?snapshotRef.current.snapshot:null
   snapshotRef.current=next
   setState(next)
   if(refresh&&next.snapshot&&!next.error&&!next.busy){
    const addedIds=previousSnapshot?findNewItemIds(previousSnapshot,next.snapshot):new Set<string>()
    const visibleIds=getOnAirItemIds(next.snapshot)
    for(const [id,timers] of newItemTimeouts.current){if(!visibleIds.has(id)){window.clearTimeout(timers.fade);window.clearTimeout(timers.remove);newItemTimeouts.current.delete(id)}}
    setNewItemIds(current=>new Set([...current].filter(id=>visibleIds.has(id)).concat([...addedIds])))
    setFadingItemIds(current=>new Set([...current].filter(id=>visibleIds.has(id)&&!addedIds.has(id))))
    for(const id of addedIds){
     const previousTimers=newItemTimeouts.current.get(id)
     if(previousTimers){window.clearTimeout(previousTimers.fade);window.clearTimeout(previousTimers.remove)}
     const fade=window.setTimeout(()=>setFadingItemIds(current=>new Set(current).add(id)),4500)
     const remove=window.setTimeout(()=>{
      newItemTimeouts.current.delete(id)
      setNewItemIds(current=>removeId(current,id))
      setFadingItemIds(current=>removeId(current,id))
     },5000)
     newItemTimeouts.current.set(id,{fade,remove})
    }
   }
   return next
  }catch{
   if(!mounted.current||request!==sequence.current||selectedProjectId!==projectId)return null
   const failed={projectId,folderPath:project?.folderPath??null,snapshot:snapshotRef.current?.projectId===projectId?snapshotRef.current.snapshot:null,error:{code:'READ_FAILED' as const},busy:false}
   setState(failed)
   return failed
  }finally{
   if(mounted.current&&request===sequence.current){if(!silent)setLoading(false);setRefreshing(false)}
  }
 },[selectedProjectId,project?.folderPath])

 useEffect(()=>{
  if(!project)return
  snapshotRef.current=null
  clearNewItemTimeouts(newItemTimeouts.current)
  setState(null)
  setNewItemIds(new Set())
  setFadingItemIds(new Set())
  setSelectedGroupKey(null)
  activeSelection.current=null
  void loadSnapshot(project.id)
 },[project?.id,loadSnapshot])

 useEffect(()=>{
  if(!state?.busy||state.projectId!==selectedProjectId)return
  const timer=window.setTimeout(()=>void loadSnapshot(state.projectId),400)
  return()=>window.clearTimeout(timer)
 },[state,selectedProjectId,loadSnapshot])

 const selectProject=(id:string)=>{
  if(id===selectedProjectId)return
  setEditionFailure('')
  setProjectActivationNotice('')
  setProjectActivationFailed(false)
  sequence.current++
  snapshotRef.current=null
  clearNewItemTimeouts(newItemTimeouts.current)
  setState(null)
  setNewItemIds(new Set())
  setFadingItemIds(new Set())
  setSelectedGroupKey(null)
  setCsvFocusRequest(null)
  activeSelection.current=null
  onSelectedProjectIdChange(id)
 }
 const mosProject=mosProjects.find(item=>item.id===selectedProjectId)??null
 const stored=state?.projectId===selectedProjectId?state.snapshot:null
 const historical=stored?.source==='plasma-mos'&&stored.editionDate!==editionDay()&&confirmedEditions.get(stored.projectId)!==stored.sourcePlaylistId
 const snapshot=historical?null:stored
 const [editionFailure,setEditionFailure]=useState('')
 const loadedSelection:Selection|undefined=snapshot?.source==='plasma-mos'&&snapshot.sourceTitle&&snapshot.editionDate&&snapshot.sourcePlaylistId
  ?{sourceTitle:snapshot.sourceTitle,date:snapshot.editionDate,playlistId:snapshot.sourcePlaylistId}:undefined
 useEffect(()=>{
  if(snapshot?.source==='plasma-mos'&&snapshot.sourcePlaylistId&&snapshot.editionDate===editionDay())confirmedEditions.set(snapshot.projectId,snapshot.sourcePlaylistId)
 },[snapshot?.sourcePlaylistId,snapshot?.projectId])
 const folderPath=state?.projectId===selectedProjectId?state.folderPath:project?.folderPath??null
 const error=state?.projectId===selectedProjectId?state.error:null
 const busy=refreshing||!!(state?.projectId===selectedProjectId&&state.busy)
 const selectedLiveProject=liveBoard?.projects.find(item=>item.id===selectedProjectId)??null
 const preparePlasmaSnapshot=async(projectId:string,selection:Selection)=>{
  const request=++sequence.current
  setRefreshing(true)
  try{
   const next=await window.onAirApi.preparePlasmaSnapshot(projectId,selection)
   if(!mounted.current||request!==sequence.current||selectedProjectId!==projectId)return null
   if(next.error||!next.snapshot?.sourcePlaylistId){
    const detail=next.error?.detail?.trim()
    setEditionFailure(`${t('edition.failure',{title:selection.sourceTitle,date:selection.date})}${detail?` ${detail}`:''}`)
    return null
   }
   if(snapshot?.sourcePlaylistId!==next.snapshot.sourcePlaylistId){
    activeSelection.current=null
    setSelectedGroupKey(null)
    setSelectedItemId(null)
   }
   confirmedEditions.set(projectId,next.snapshot.sourcePlaylistId)
   setEditionFailure('')
   snapshotRef.current=next
   setState(next)
   return next
  }catch(reason){
   if(mounted.current&&request===sequence.current){
    const detail=reason instanceof Error?reason.message:''
    setEditionFailure(`${t('edition.failure',{title:selection.sourceTitle,date:selection.date})}${detail?` ${detail}`:''}`)
   }
   return null
  }finally{if(mounted.current&&request===sequence.current)setRefreshing(false)}
 }
 const activateSelectedProject=async()=>{
  if(!liveBoard||!selectedLiveProject||selectedLiveProject.id===liveBoard.activeProject.id||projectActivationBusy)return
  setProjectActivationBusy(true)
  setProjectActivationNotice('')
  setProjectActivationFailed(false)
  try{
   if(mosProject?.mode==='plasma'){
    setProjectActivationNotice(t('edition.preparingActivation'))
    const outcome=await editionBarRef.current?.loadForActivation()??'unavailable'
    if(outcome!=='loaded'){
     setProjectActivationNotice(outcome==='cancelled'?'':t(outcome==='unavailable'?'edition.noAutomaticChoice':outcome==='catalog-failed'?'edition.activationCatalogFailed':'edition.activationLoadFailed'))
     setProjectActivationFailed(outcome!=='cancelled')
     return
    }
   }else if(mosProject?.onAirCsv){
    setProjectActivationNotice(t('refreshing'))
    const refreshed=await loadSnapshot(selectedLiveProject.id,true)
    if(!refreshed||refreshed.error||refreshed.busy||!refreshed.snapshot){
     setProjectActivationNotice(t(`errors.${refreshed?.error?.code??'READ_FAILED'}.body`,{defaultValue:t('errors.READ_FAILED.body')}))
     setProjectActivationFailed(true)
     return
    }
   }
   const result=await window.liveBoardApi.setActiveProject(selectedLiveProject.id)
   if(!result.ok){const sections=result.error.sectionNames.join(', ')||t('settings:mos.unnamed');setProjectActivationNotice(t(`settings:liveBoard.projectSwitchDenied.${result.error.code}`,{sections}));setProjectActivationFailed(true);return}
   setLiveBoard(result.value)
   setProjectActivationNotice(t('settings:liveBoard.projectActivated'))
  }catch(reason){setProjectActivationNotice(reason instanceof Error?reason.message:String(reason));setProjectActivationFailed(true)}
  finally{setProjectActivationBusy(false)}
 }
 const clearNewItemHighlight=useCallback((itemId:string)=>{
  const timers=newItemTimeouts.current.get(itemId)
  if(timers){window.clearTimeout(timers.fade);window.clearTimeout(timers.remove);newItemTimeouts.current.delete(itemId)}
  setNewItemIds(current=>removeId(current,itemId))
  setFadingItemIds(current=>removeId(current,itemId))
 },[])
 useEffect(()=>{
  const handleRefreshKey=(event:KeyboardEvent)=>{
   if(event.key!=='F5')return
   event.preventDefault()
   if(!project||busy||loading)return
   if(mosProject?.mode==='plasma'){
    if(loadedSelection)void preparePlasmaSnapshot(project.id,loadedSelection)
   }else if(folderPath)void loadSnapshot(project.id,true)
  }
  window.addEventListener('keydown',handleRefreshKey)
  return()=>window.removeEventListener('keydown',handleRefreshKey)
 },[project?.id,folderPath,busy,loading,loadSnapshot,mosProject,loadedSelection?.playlistId])
 useEffect(()=>{
  const handleCsvLastKey=(event:KeyboardEvent)=>{
   if(!isRefreshLastCsvKey(event)||!project||!folderPath||mosProject?.mode==='plasma'||operatorPanelOpen)return
   const target=event.target instanceof HTMLElement?event.target:null
   if(target?.closest('input,select,textarea,[contenteditable="true"]'))return
   if(target&&target!==document.body&&!target.closest('.onair-page,.onair-nav-controls'))return
   event.preventDefault()
   if(event.repeat||busy||loading||projectActivationBusy)return
   void loadSnapshot(project.id,true).then(next=>{
    if(!next?.snapshot||next.error||next.busy||next.snapshot.source==='plasma-mos')return
    const last=findLastCsvGraphic(next.snapshot.groups)
    if(!last)return
    activeSelection.current={projectId:project.id,key:last.groupId}
    setSelectedGroupKey(last.groupId)
    setSelectedItemId(last.itemId)
    setCsvFocusRequest({...last,projectId:project.id})
   })
  }
  window.addEventListener('keydown',handleCsvLastKey)
  return()=>window.removeEventListener('keydown',handleCsvLastKey)
 },[project?.id,folderPath,mosProject?.mode,operatorPanelOpen,busy,loading,projectActivationBusy,loadSnapshot])
 useEffect(()=>{
  if(!project||mosProject?.mode!=='plasma')return
  const projectId=project.id
  const timer=window.setInterval(()=>{
   if(!loading&&!busy&&!projectActivationBusy)void loadSnapshot(projectId,false,true)
  },3000)
  return()=>window.clearInterval(timer)
 },[project?.id,mosProject?.mode,loading,busy,projectActivationBusy,loadSnapshot])
 const stopAllAvailable=!!liveBoard&&liveBoard.sections.some(section=>section.state!=='OFF'||section.pendingRestore)&&!liveBoardExecutionBusy&&(liveBoard.connection.mode==='simulation'||liveBoard.connection.status==='connected')
 const stopAllProjectGraphics=async()=>{
  if(!liveBoard||!stopAllAvailable||stopAllBusy)return
  if(!window.confirm(t('staticGraphics.stopAllConfirm',{project:liveBoard.activeProject.name})))return
  setStopAllBusy(true);setStopAllNotice('');setStopAllFailed(false)
  try{
   const result=await window.liveBoardApi.stopAllProjectSections(liveBoard.activeProject.id)
   setLiveBoard(result.snapshot)
   if(result.failedSectionIds.length){setStopAllNotice(t('staticGraphics.stopAllPartial',{count:result.failedSectionIds.length}));setStopAllFailed(true)}
   else setStopAllNotice(t('staticGraphics.stopAllDone',{count:result.stopped}))
  }catch(reason){setStopAllNotice(reason instanceof Error?reason.message:String(reason));setStopAllFailed(true)}
  finally{setStopAllBusy(false)}
 }
 const tabs=makeTabs(snapshot?.groups??[],t,snapshot?.source!=='plasma-mos')
 const onAirStoryCounts=useMemo(()=>{
  const counts=new Map<string,number>()
  if(snapshot?.source==='plasma-mos')for(const group of snapshot.groups){
   const count=group.plasmaMosItems?.filter(item=>isPlasmaMosItemOnAir(item,mosProject,liveBoard,snapshot.sourcePlaylistId?{playlistId:snapshot.sourcePlaylistId,groupId:group.id,itemId:item.id}:null)).length??0
   if(count)counts.set(group.id,count)
  }
  return counts
 },[snapshot,mosProject,liveBoard])
 const tabKeys=tabs.map(tab=>tab.key).join('\0')

 useEffect(()=>{
  if(!snapshot)return
  const previous=activeSelection.current
  const existing=previous?.projectId===snapshot.projectId?tabs.find(tab=>tab.key===previous.key):undefined
  const next=existing??tabs[0]
  if(next){setSelectedGroupKey(next.key);activeSelection.current={projectId:snapshot.projectId,key:next.key}}
 },[snapshot?.projectId,snapshot?.sourcePlaylistId,snapshot?.loadedAt,tabKeys])

 const activeTab=tabs.find(tab=>tab.key===selectedGroupKey)??tabs[0]
 useLayoutEffect(()=>{
  if(!csvFocusRequest)return
  if(snapshot?.projectId!==csvFocusRequest.projectId){setCsvFocusRequest(null);return}
  if(activeTab?.key!==csvFocusRequest.groupId)return
  const item=Array.from(panelRef.current?.querySelectorAll<HTMLElement>('.onair-item')??[]).find(element=>element.dataset.onairItemId===csvFocusRequest.itemId)
  if(item){item.focus();item.scrollIntoView({block:'nearest'})}
  setCsvFocusRequest(null)
 },[csvFocusRequest,activeTab?.key,snapshot])
 const focusFirstItem=()=>{
  const items=Array.from(panelRef.current?.querySelectorAll<HTMLElement>('.onair-item')??[])
  const first=items.find(item=>{const button=item.querySelector<HTMLButtonElement>('.onair-playback');return button&&!button.disabled})??items[0]
  setSelectedItemId(first?.dataset.onairItemId??null)
  first?.focus()
 }
 const chooseTab=(tab:Tab,focusFirst=false)=>{
  if(!snapshot)return
  if(focusFirst){
   if(activeTab?.key===tab.key){focusStoryRequest.current=null;focusFirstItem()}
   else focusStoryRequest.current=tab.key
  }
  setSelectedGroupKey(tab.key)
  activeSelection.current={projectId:snapshot.projectId,key:tab.key}
 }
 useLayoutEffect(()=>{
  if(!activeTab||focusStoryRequest.current!==activeTab.key)return
  focusStoryRequest.current=null
  focusFirstItem()
 },[activeTab?.key,snapshot?.sourcePlaylistId])
 const onTabKeyDown=(event:ReactKeyboardEvent<HTMLElement>,index:number)=>{
  let nextIndex:number|undefined
  const verticalSnapshot=snapshot?.source==='plasma-mos'
  if(verticalSnapshot&&event.key==='ArrowDown')nextIndex=(index+1)%tabs.length
  else if(verticalSnapshot&&event.key==='ArrowUp')nextIndex=(index-1+tabs.length)%tabs.length
  else if(!verticalSnapshot&&event.key==='ArrowRight')nextIndex=(index+1)%tabs.length
  else if(!verticalSnapshot&&event.key==='ArrowLeft')nextIndex=(index-1+tabs.length)%tabs.length
  else if(event.key==='Home')nextIndex=0
  else if(event.key==='End')nextIndex=tabs.length-1
  if(nextIndex===undefined)return
  event.preventDefault()
  const next=tabs[nextIndex]
  chooseTab(next)
  tabRefs.current[nextIndex]?.focus()
 }

 useEffect(()=>()=>{if(titleNumberTimer.current!==undefined)window.clearTimeout(titleNumberTimer.current)},[])

 useEffect(()=>{
  if(!activeTab)return
  titleNumberBuffer.current=''
  if(titleNumberTimer.current!==undefined)window.clearTimeout(titleNumberTimer.current)
  const items=Array.from(panelRef.current?.querySelectorAll<HTMLElement>('.onair-item')??[])
  const focused=document.activeElement?.closest<HTMLElement>('.onair-item')
  const item=focused&&items.includes(focused)?focused:items[0]
  setSelectedItemId(item?.dataset.onairItemId??null)
 },[activeTab?.key,snapshot?.loadedAt])

 useEffect(()=>{
  const handleListKeys=(event:KeyboardEvent)=>{
   if(isRefreshLastCsvKey(event)&&event.code==='Numpad0'&&snapshot?.source!=='plasma-mos'&&mosProject?.mode!=='plasma'&&folderPath)return
   const isVertical=event.key==='ArrowDown'||event.key==='ArrowUp'
   const isHorizontal=event.key==='ArrowRight'||event.key==='ArrowLeft'
   const isSpace=event.key===' '||event.key==='Spacebar'
   const isDigit=/^\d$/.test(event.key)
   if(!isVertical&&!isHorizontal&&!isSpace&&!isDigit)return
   const target=event.target instanceof HTMLElement?event.target:null
   if(target?.closest('input,select,textarea,button,[role="tab"],[contenteditable="true"]'))return
   if(target&&target!==document.body&&!target.closest('.onair-page'))return
   const items=Array.from(document.querySelectorAll<HTMLElement>('.onair-tabpanel .onair-item'))
   if(!items.length)return
   if(isSpace&&event.repeat){event.preventDefault();return}
   if(isDigit){
    if(titleNumberBuffer.current.length>=2)return
    const nextNumber=titleNumberBuffer.current+event.key
    titleNumberBuffer.current=nextNumber
    if(titleNumberTimer.current!==undefined)window.clearTimeout(titleNumberTimer.current)
    titleNumberTimer.current=window.setTimeout(()=>{titleNumberBuffer.current=''},850)
    const wantedNumber=String(Number(nextNumber))
    const titleItems=Array.from(document.querySelectorAll<HTMLElement>('.onair-tabpanel .onair-item[data-onair-item-number]'))
    const match=titleItems.find(item=>String(Number(item.dataset.onairItemNumber))===wantedNumber)
    if(match){
     event.preventDefault()
     setSelectedItemId(match.dataset.onairItemId??null)
     match.focus()
    }
    return
   }
   if(isSpace&&titleNumberBuffer.current){
    titleNumberBuffer.current=''
    if(titleNumberTimer.current!==undefined)window.clearTimeout(titleNumberTimer.current)
   }
   const focusedItem=target?.closest<HTMLElement>('.onair-item')
   const currentItem=focusedItem??items.find(item=>item.dataset.onairItemId===selectedItemId)??items[0]
   if(isVertical){
    const direction=event.key==='ArrowDown'?1:-1
    const section=currentItem.closest<HTMLElement>('.onair-list-block,.onair-plasma-sequence')
    const sectionItems=section?Array.from(section.querySelectorAll<HTMLElement>('.onair-item')):[]
    const currentIndex=sectionItems.indexOf(currentItem)
    const next=sectionItems[currentIndex+direction]
    event.preventDefault()
    if(!next)return
    setSelectedItemId(next.dataset.onairItemId??null)
    next.focus()
    return
   }
   if(isHorizontal){
    const blocks=Array.from(document.querySelectorAll<HTMLElement>('.onair-tabpanel .onair-list-block')).filter(block=>block.querySelector('.onair-item'))
    const currentBlock=currentItem.closest<HTMLElement>('.onair-list-block')
    const blockIndex=currentBlock?blocks.indexOf(currentBlock):-1
    const nextBlock=blocks[blockIndex+(event.key==='ArrowRight'?1:-1)]
    const nextItems=nextBlock?Array.from(nextBlock.querySelectorAll<HTMLElement>('.onair-item')):[]
    const next=event.key==='ArrowRight'?nextItems[0]:nextItems[nextItems.length-1]
    event.preventDefault()
    if(!next)return
    setSelectedItemId(next.dataset.onairItemId??null)
    next.focus()
    return
   }
   if(target&&target!==document.body&&!focusedItem)return
   const button=currentItem.querySelector<HTMLButtonElement>('.onair-playback')
   if(button){event.preventDefault();if(!button.disabled)button.click()}
  }
  window.addEventListener('keydown',handleListKeys)
  return()=>window.removeEventListener('keydown',handleListKeys)
 },[selectedItemId,snapshot?.source,mosProject?.mode,folderPath])

 return <>
  {controlsHost&&createPortal(<div className="onair-nav-controls">{import.meta.env.DEV&&<button className="onair-preview-open" type="button" onClick={()=>void window.lbPortalApi.openDevPreview()}>Preview grafică DEV</button>}<button className="onair-refresh" type="button" disabled={!project||(mosProject?.mode==='plasma'?!loadedSelection:!folderPath)||busy||loading} aria-busy={busy} onClick={()=>project&&void(mosProject?.mode==='plasma'?(loadedSelection&&preparePlasmaSnapshot(project.id,loadedSelection)):loadSnapshot(project.id,true))}>{t('refresh')}</button><button ref={operatorButtonRef} type="button" className={`onair-operator-toggle${liveBoardConnection?.status==='error'||connectionError?' has-error':''}`} aria-label={t(operatorPanelOpen?'closeOperatorControls':'openOperatorControls')} title={t(operatorPanelOpen?'closeOperatorControls':'openOperatorControls')} aria-haspopup="true" aria-expanded={operatorPanelOpen} aria-controls="onair-operator-panel" onClick={()=>setOperatorPanelOpen(open=>!open)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button></div>,controlsHost)}
  {operatorPanelOpen&&operatorPanelPosition&&createPortal(<section ref={operatorPanelRef} id="onair-operator-panel" className="onair-operator-panel" aria-label={t('operatorControls')} style={{top:operatorPanelPosition.top,right:operatorPanelPosition.right,maxHeight:operatorPanelPosition.maxHeight} as CSSProperties}>
   <header className="onair-operator-panel-head"><strong>{t('operatorControls')}</strong><button type="button" aria-label={t('closeOperatorControls')} onClick={()=>setOperatorPanelOpen(false)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg></button></header>
   <section className={`onair-liveboard-status ${liveBoardConnection?.mode==='simulation'?'is-simulation':liveBoardConnection?.status==='connected'?'is-connected':liveBoardConnection?.status==='error'?'is-error':'is-disconnected'}`} aria-label={t('settings:liveBoard.connectionStatus')}>
    <div className="onair-liveboard-status-copy" aria-live="polite"><span className="onair-liveboard-mode">{liveBoardConnection?.mode==='tcp'?t('settings:liveBoard.tcp'):t('settings:liveBoard.simulation')}</span><strong>{liveBoardConnection?t(`settings:liveBoard.status.${liveBoardConnection.status}`):t('settings:liveBoard.loading')}</strong>{liveBoardConnection?.mode==='tcp'&&<small>{liveBoardConnection.host}{liveBoardConnection.port?`:${liveBoardConnection.port}`:''}</small>}{liveBoardExecutionBusy&&<small>{t('settings:liveBoard.executionBusy')}</small>}</div>
    {liveBoardConnection?.mode==='tcp'&&<button type="button" className="onair-liveboard-connection-action" disabled={connectionBusy||liveBoardExecutionBusy||liveBoardConnection.status==='connecting'} onClick={()=>void changeLiveBoardConnection()}>{t(liveBoardConnection.status==='connected'?'settings:liveBoard.disconnect':'settings:liveBoard.connect')}</button>}
   </section>
   {liveBoardConnection?.status==='connected'&&liveBoardConnection.mode==='tcp'&&<p className="onair-liveboard-protocol-note">{t('settings:liveBoard.protocolAccepted')}</p>}
   {liveBoardConnection?.error&&<p className="onair-liveboard-error" role="alert">{liveBoardConnection.error}</p>}{connectionError&&<p className="onair-liveboard-error" role="alert">{connectionError}</p>}
   <label className="onair-project-picker"><span>{t('project')}</span><select value={project?.id??''} disabled={!projects.length||busy||projectActivationBusy} onChange={event=>selectProject(event.target.value)} aria-label={t('settings:mos.projects.activeProject')}>
    {projects.length===0&&<option value="">{t('noProjects')}</option>}{projects.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
   </select></label>
   <div className="onair-operator-actions"><button className="onair-activate-project" type="button" aria-busy={projectActivationBusy} disabled={!selectedLiveProject||!liveBoard||selectedLiveProject.id===liveBoard.activeProject.id||projectActivationBusy||loading||busy} onClick={()=>void activateSelectedProject()}>{projectActivationBusy&&<span className="onair-activation-spinner" aria-hidden="true"/>}{t(projectActivationBusy?'projectActivation.loading':'settings:mos.projects.activate')}</button></div>
   {projectActivationNotice&&<span className={`onair-project-notice${projectActivationFailed?' is-error':''}`} role={projectActivationFailed?'alert':'status'}>{!projectActivationFailed&&<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4.5 10.2 3.4 3.4 7.7-7.8"/></svg>}{projectActivationNotice}</span>}
  </section>,document.body)}
  <section className="onair-page" aria-label={t('nav')}>
  {listError?<section className="onair-empty" role="alert"><h3>{t('loadProjectsError.title')}</h3><p>{t('loadProjectsError.body')}</p></section>:!projects.length&&!loading?<section className="onair-empty"><h3>{t('noProjects')}</h3><p>{t('noProjectsBody')}</p></section>:project&&<>
   {mosProject?.mode==='plasma'&&<>
    <EditionBar key={mosProject.id} activationRef={editionBarRef} project={mosProject} loaded={snapshot} disabled={loading||busy||projectActivationBusy||liveBoardExecutionBusy}
      activeGraphics={liveBoard?.activeProject.id===mosProject.id&&liveBoard.sections.some(section=>section.state!=='OFF')}
      onLoad={selection=>preparePlasmaSnapshot(mosProject.id,selection)}/>
    {historical&&<p className="onair-settings-error" role="alert">{t('edition.older')} · {stored?.sourceTitle} · {stored?.editionDate}</p>}
    {editionFailure&&<p className="onair-settings-error" role="alert">{editionFailure}</p>}
   </>}
   {mosProject?.mode!=='plasma'&&!folderPath&&!mosProject?.staticGraphics?.length?<section className="onair-empty"><h3>{t('folderMissingTitle')}</h3><p>{t('folderMissingBody',{project:project.name})}</p></section>:null}
   {error&&mosProject?.mode!=='plasma'&&!(error.code==='NOT_CONFIGURED'&&!folderPath)&&<section className="onair-error" role="alert"><strong>{t(`errors.${error.code}.title`,{defaultValue:t('errors.generic.title')})}</strong><p>{t(`errors.${error.code}.body`,{defaultValue:t('errors.generic.body')})}</p>{error.file&&<code className="onair-error-file">{error.file}{error.record?` · ${t('record',{record:error.record})}`:''}</code>}{error.detail&&<p className="onair-error-detail">{t('errorDetail')}: {error.detail}</p>}</section>}
   {settingsError&&<p className="onair-settings-error" role="status">{t('mappings.settingsUnavailable')}</p>}
   {snapshot&&<section className="onair-snapshot" aria-label={t('snapshot.title')}>
    {tabs.length?<>
      <div className={snapshot.source==='plasma-mos'?'onair-story-layout':'onair-standard-layout'}>
      <div className={`onair-tabs${snapshot.source==='plasma-mos'?' onair-story-list':''}`} role="tablist" aria-orientation={snapshot.source==='plasma-mos'?'vertical':undefined} aria-label={t('groups.tablist')} onKeyDown={event=>{const button=(event.target as HTMLElement).closest('[role="tab"]');if(button){const index=Number((button as HTMLElement).dataset.tabIndex);if(Number.isInteger(index))onTabKeyDown(event,index)}}}>
       {tabs.map((tab,index)=>{
        const missingMos=tab.group?.plasmaMosItems!==undefined&&tab.group.plasmaMosItems.length===0
        const count=tab.group?.plasmaMosItems?.length??0
        const onAirCount=onAirStoryCounts.get(tab.key)??0
        const onAirLabel=t('plasmaMos.storyOnAir',{count:onAirCount})
        const label=onAirCount?`${tab.label} — ${onAirLabel}`:missingMos?`${tab.label} — ${t('plasmaMos.missing')}`:tab.label
        return <button ref={element=>{tabRefs.current[index]=element}} key={tab.key} id={`onair-tab-${index}`} role="tab" type="button" data-tab-index={index} className={`${missingMos?'is-missing-mos':''}${snapshot.source==='plasma-mos'?' onair-story-tab':''}${onAirCount?' has-onair-graphics':''}`} title={label} aria-label={label} aria-selected={activeTab?.key===tab.key} aria-controls="onair-tabpanel" tabIndex={activeTab?.key===tab.key?0:-1} onClick={()=>chooseTab(tab,true)}>
         {snapshot.source==='plasma-mos'?<><span className="onair-story-tab-title">{tab.label}</span><span className="onair-story-tab-count" aria-hidden="true">{count}</span></>:tab.label}
        </button>
       })}
      </div>
      <div key={snapshot.source==='plasma-mos'?snapshot.sourcePlaylistId+'-'+activeTab?.key:'csv'} className={snapshot.source==='plasma-mos'?'onair-story-content':'onair-standard-content'}>
      {activeTab&&<section ref={panelRef} id="onair-tabpanel" role="tabpanel" aria-labelledby={`onair-tab-${tabs.findIndex(tab=>tab.key===activeTab.key)}`} className="onair-tabpanel" tabIndex={0} onFocusCapture={event=>{const item=(event.target as HTMLElement).closest<HTMLElement>('.onair-item');if(item)setSelectedItemId(item.dataset.onairItemId??null)}}>
       <GroupPanel key={`${snapshot.projectId}-${activeTab.key}`} group={activeTab.group} kind={activeTab.kind} description={activeTab.description} t={t} project={mosProject} projectId={selectedProjectId} sourcePlaylistId={snapshot.sourcePlaylistId} liveBoard={liveBoard} newItemIds={newItemIds} fadingItemIds={fadingItemIds} selectedItemId={selectedItemId} onNewItemHandled={clearNewItemHighlight} tryStartMosCommand={tryStartMosCommand}/>
      </section>}
      </div>
      </div>
     </>:<section className="onair-empty"><h3>{t('empty.title')}</h3><p>{t('empty.body')}</p></section>}
   </section>}
   <section className="onair-static-graphics" aria-label={t('staticGraphics.title')}><div className="onair-static-graphics-row"><div className="onair-static-graphics-grid">{(mosProject?.staticGraphics??[]).map(graphic=><StaticGraphicItem key={graphic.id} graphic={graphic} projectId={mosProject?.id??''} liveBoard={liveBoard} t={t}/>)}</div>{stopAllNotice&&<span className={`onair-static-graphics-notice${stopAllFailed?' is-error':''}`} role={stopAllFailed?'alert':'status'} title={stopAllNotice}>{stopAllNotice}</span>}<button type="button" className="onair-stop-all" disabled={!stopAllAvailable||stopAllBusy} onClick={()=>void stopAllProjectGraphics()}>{stopAllBusy?t('staticGraphics.stoppingAll'):t('staticGraphics.stopAll')}</button></div></section>
  </>}
  </section>
 </>
}

function StaticGraphicItem({graphic,projectId,liveBoard,t}:{graphic:NonNullable<MosProject['staticGraphics']>[number];projectId:string;liveBoard:LiveBoardSnapshot|null;t:(key:string,options?:Record<string,unknown>)=>string}){
 const [sending,setSending]=useState(false)
 const runtimeSection=liveBoard?.sections.find(item=>item.sectionId===graphic.sectionId)
 const activeBuffer=runtimeSection?.buffers.find(item=>item.id===runtimeSection.activeTargetId)
 const destinations=graphic.fields.flatMap(field=>(field.targetFields[runtimeSection?.activeTargetId??'']??[]).map(name=>[name,field.value] as const))
 const expected=Object.fromEntries(destinations)
 const sameGraphic=!!activeBuffer?.fields&&runtimeSection?.sourceTemplate===`static:${graphic.id}`&&Object.keys(expected).length===Object.keys(activeBuffer.fields).length&&Object.entries(expected).every(([name,value])=>activeBuffer.fields?.[name]===value)
 const isOnAir=liveBoard?.activeProject.id===projectId&&!!runtimeSection&&['ON_A','ON_B','ON_SINGLE'].includes(runtimeSection.state)&&sameGraphic
 const action:'play'|'resume'=isOnAir?'resume':'play'
 const disableReason=!liveBoard?'runtimeLoading':liveBoard.activeProject.id!==projectId?'wrongProject':!runtimeSection?'unavailable':sending||runtimeSection.busy?'busy':runtimeSection.state==='NEEDS_RESYNC'?'needsResync':action==='resume'&&graphic.exitMode==='template-duration'?'automaticDuration':null
 const disabled=disableReason!==null
 const play=async()=>{if(disabled)return;setSending(true);try{await window.onAirApi.playProjectGraphic({projectId,graphicId:graphic.id,action})}catch{}finally{setSending(false)}}
 const hasValues=graphic.fields.length>0
 return <article className={`onair-static-graphic${isOnAir?' is-onair':''}`}>
  <header className="onair-static-graphic-heading"><h3>{graphic.name}</h3><button className={`onair-playback${sending?' is-busy':''}`} type="button" disabled={Boolean(disableReason)} onClick={()=>void play()} aria-label={t(`playback.${action}`)} title={disableReason?t(`playback.${disableReason}`):t(`playback.${action}`)}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{action==='resume'?<><path d="M20.5 12a8.5 8.5 0 1 1-2.49-6.01" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/><path d="M18 3v3h-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/><path d="m9.5 8.5 6 3.5-6 3.5z"/></>:<path d="M8 5v14l11-7z"/>}</svg></button></header>
  {hasValues&&<dl className="onair-static-graphic-values" aria-label={t('staticGraphics.values')}>{graphic.fields.map(field=><div key={field.id}><dt>{field.label}</dt><dd>{field.value||t('emptyValue')}</dd></div>)}</dl>}
 </article>
}

function GroupPanel({group,kind,description,t,project,projectId,sourcePlaylistId,liveBoard,newItemIds,fadingItemIds,selectedItemId,onNewItemHandled,tryStartMosCommand}:{group:OnAirGroup|null;kind:Tab['kind'];description:string;t:(key:string,options?:Record<string,unknown>)=>string;project:MosProject|null;projectId:string|null;sourcePlaylistId?:string;liveBoard:LiveBoardSnapshot|null;newItemIds:Set<string>;fadingItemIds:Set<string>;selectedItemId:string|null;onNewItemHandled:(itemId:string)=>void;tryStartMosCommand:(identity:string)=>boolean}){
 if(!group)return <section className={`onair-group onair-group-${kind}`}><p className="onair-empty-group">{t('groups.invitedEmpty')}</p></section>
 return <article className={`onair-group onair-group-${group.kind}`}>
  {group.kind!=='invited'&&<header className="onair-group-heading"><div>{group.kind==='beta'?<span className="onair-group-kind">{description||group.name||t('unnamedGroup')}</span>:<><span className="onair-group-kind">{t(`groupKinds.${group.kind}`)}</span><h3>{description||group.name||t('unnamedGroup')}</h3></>}</div><span className="onair-group-total">{group.titles.length+group.persons.length+group.locations.length+group.phones.length+group.waitTitleLocations.length+(group.plasmaMosItems?.length??0)}</span></header>}
   {group.plasmaMosItems!==undefined?<div className="onair-plasma-sequence">
    {!group.plasmaMosItems.length&&<p className="onair-none">{t('plasmaMos.missing')}</p>}
    {group.plasmaMosItems.map(item=><PlasmaMosItem key={item.id} groupId={group.id} item={item} projectId={projectId} playlistId={sourcePlaylistId??''} selected={selectedItemId===item.id} project={project} liveBoard={liveBoard} color={project?.plasmaTemplateColors?.[item.template]} disabled={!project?.mappings.sections.some(section=>section.sources.some(source=>source.template===item.template))||liveBoard?.activeProject.id!==projectId} tryStartMosCommand={tryStartMosCommand} t={t}/>)}
   </div>:<div className="onair-group-columns">
   <section className="onair-list-block onair-titles-block"><h4>{t('sections.titles')} <small>{group.titles.length}</small></h4>{group.titles.length?group.titles.map(item=><MappedItem key={item.id} itemId={item.id} itemNumber={item.nr} kind="titles" template={item.template} values={{Titlu:item.title,Supratitlu:item.supratitle}} project={project} projectId={projectId} liveBoard={liveBoard} t={t} isNew={newItemIds.has(item.id)} isFading={fadingItemIds.has(item.id)} selected={selectedItemId===item.id} onNewItemHandled={onNewItemHandled}><div className={`onair-title-copy${item.supratitle?' has-supertitle':''}`}><span className="onair-title-number">{item.nr}</span>{item.supratitle&&<p className="onair-supertitle">{item.supratitle}</p>}<strong>{item.title||t('emptyValue')}</strong></div></MappedItem>):<p className="onair-none">{t('none')}</p>}</section>
   <div className="onair-right-column"><section className="onair-list-block"><h4>{t('sections.persons')} <small>{group.persons.length}</small></h4>{group.persons.length?group.persons.map(item=><MappedItem key={item.id} itemId={item.id} kind="persons" template={item.template} values={{Nume:item.name,Functie:item.role}} project={project} projectId={projectId} liveBoard={liveBoard} t={t} isNew={newItemIds.has(item.id)} isFading={fadingItemIds.has(item.id)} selected={selectedItemId===item.id} onNewItemHandled={onNewItemHandled}><div><strong className="onair-preserved-text">{item.name||t('emptyValue')}</strong>{item.role&&<p className="onair-secondary-text">{item.role}</p>}</div></MappedItem>):<p className="onair-none">{t('none')}</p>}</section>
  {(group.locations.length>0||group.phones.length>0||group.waitTitleLocations.length>0)&&<div className="onair-group-extra">
   {group.locations.length>0&&<section className="onair-list-block"><h4>{t('sections.locations')} <small>{group.locations.length}</small></h4>{group.locations.map(item=><MappedItem key={item.id} itemId={item.id} kind="locations" template={item.template} values={{Locatie:item.location}} project={project} projectId={projectId} liveBoard={liveBoard} t={t} isNew={newItemIds.has(item.id)} isFading={fadingItemIds.has(item.id)} selected={selectedItemId===item.id} onNewItemHandled={onNewItemHandled}><p className="onair-preserved-text">{item.location||t('emptyValue')}</p></MappedItem>)}</section>}
   {group.phones.length>0&&<section className="onair-list-block"><h4>{t('sections.phones')} <small>{group.phones.length}</small></h4>{group.phones.map(item=><MappedItem key={item.id} itemId={item.id} kind="phones" template={item.template} values={{Nume:item.name,Functie:item.role,Image:item.imagePath}} project={project} projectId={projectId} liveBoard={liveBoard} t={t} isNew={newItemIds.has(item.id)} isFading={fadingItemIds.has(item.id)} selected={selectedItemId===item.id} onNewItemHandled={onNewItemHandled}><div><strong className="onair-preserved-text">{item.name||t('emptyValue')}</strong>{item.role&&<p className="onair-secondary-text">{item.role}</p>}{item.imagePath&&<p className="onair-image-path"><span>{t('imagePath')}</span><code>{item.imagePath}</code></p>}</div></MappedItem>)}</section>}
   {group.waitTitleLocations.length>0&&<section className="onair-list-block"><h4>{t('sections.waitTitleLocations')} <small>{group.waitTitleLocations.length}</small></h4>{group.waitTitleLocations.map(item=><MappedItem key={item.id} itemId={item.id} kind="waitTitlesLocations" template={item.template} values={{Titlu:item.title,Locatie:item.location}} project={project} projectId={projectId} liveBoard={liveBoard} t={t} isNew={newItemIds.has(item.id)} isFading={fadingItemIds.has(item.id)} selected={selectedItemId===item.id} onNewItemHandled={onNewItemHandled}><div><strong className="onair-preserved-text">{item.title||t('emptyValue')}</strong><p className="onair-secondary-text">{item.location||t('emptyValue')}</p></div></MappedItem>)}</section>}
  </div>}
   </div>
  </div>}
 </article>
}

function numberTextColor(background:string){
 const rgb=[1,3,5].map(index=>parseInt(background.slice(index,index+2),16)/255).map(value=>value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4)
 return 0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2]>0.18?'#101722':'#ffffff'
}

function PlasmaMosItem({groupId,item,projectId,playlistId,selected,disabled=false,color,project,liveBoard,t,tryStartMosCommand}:{selected:boolean;groupId:string;item:NonNullable<OnAirGroup['plasmaMosItems']>[number];projectId:string|null;playlistId:string;disabled?:boolean;color?:string;project:MosProject|null;liveBoard:LiveBoardSnapshot|null;tryStartMosCommand:(identity:string)=>boolean;t:(key:string,options?:Record<string,unknown>)=>string}){
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const presentation=getPlasmaMosPresentation(item)
 const templateColor=color??'#72a8e8'
 const onAir=project?.id===projectId&&isPlasmaMosItemOnAir(item,project,liveBoard,playlistId?{playlistId,groupId,itemId:item.id}:null)
 const suspended=project?.id===projectId&&isPlasmaMosItemSuspended(item,project,liveBoard,playlistId?{playlistId,groupId,itemId:item.id}:null)
 const vox=item.kind==='vox'||/^(?:\d+[_-])?VOX(?:[_-]|$)/i.test(item.template)
 const play=async()=>{if(vox||disabled||!projectId||!playlistId||busy)return;if(!tryStartMosCommand(JSON.stringify([projectId,playlistId,groupId,item.id])))return;setBusy(true);setError('');try{const result=await window.onAirApi.playPlasmaMosItem({projectId,playlistId,groupId,itemId:item.id,action:onAir?'resume':'play'});if(['failed','blocked'].includes(result.execution.status))setError(result.execution.error??'Acțiunea a eșuat.')}catch(reason){setError(reason instanceof Error?reason.message:String(reason))}finally{setBusy(false)}}
 if(vox)return <div className="onair-vox-marker">{item.count==null?'VOX-uri':item.count===1?'1 VOX':`${item.count} VOX-uri`}</div>
 return <article tabIndex={0} data-onair-item-id={item.id} data-mos-identity={JSON.stringify([playlistId,groupId,item.id])} data-onair-item-number={presentation.kind==='title'?presentation.ordinal:undefined} className={`onair-item onair-plasma-mos-item${selected?' is-selected':''}${onAir?' is-onair':''}${suspended?' is-suspended':''}${disabled?' is-unmapped':''}`}>
  <div className="onair-item-heading">
   <span className="onair-plasma-number" style={{backgroundColor:templateColor,color:numberTextColor(templateColor)}}>{presentation.ordinal}</span>
   <div className={`onair-item-copy${presentation.kind==='title'?' onair-plasma-title-copy':presentation.kind==='person'?' onair-plasma-person-copy':''}`} title={[presentation.supertitle,presentation.title,presentation.name,presentation.role,presentation.location,...presentation.extraValues.map(([name,value])=>`${name}: ${value}`),item.snippet].filter(Boolean).join('\n')}>
    {presentation.supertitle&&<p className="onair-supertitle">{presentation.supertitle}</p>}
    {presentation.kind==='title'?<strong>{presentation.title}</strong>:presentation.kind==='person'?<strong>{formatPlasmaPersonLabel(presentation.name,presentation.role)}</strong>:presentation.kind==='location'?<span>{presentation.location}</span>:null}
    {presentation.extraValues.map(([name,value])=><p key={name} className="onair-secondary-text">{name}: {value}</p>)}
    {item.snippet&&<p className="onair-speech-snippet">{item.snippet}</p>}
   </div>
   <div className="onair-item-actions">
    {suspended&&<span className="onair-suspended-badge">{t('playback.suspended')}</span>}
    <button className="onair-playback" type="button" disabled={disabled||busy||!projectId||!playlistId} onClick={()=>void play()} aria-label={t(onAir?'playback.resume':'plasmaMos.play')} title={t(disabled?'plasmaMos.unmapped':onAir?'playback.resume':'plasmaMos.play')}><svg viewBox="0 0 24 24" aria-hidden="true">{onAir?<path d="M6 6h12v12H6z"/>:<path d="M8 5v14l11-7z"/>}</svg></button>
   </div>
  </div>{error&&<p role="alert" className="onair-liveboard-error">{error}</p>}
 </article>
}

function MappedItem({itemId,itemNumber,kind,template,values,project,projectId,liveBoard,t,children,isNew=false,isFading=false,selected=false,onNewItemHandled}:{itemId:string;itemNumber?:string;kind:OnAirGraphicKind;template:string;values:Record<string,string>;project:MosProject|null;projectId:string|null;liveBoard:LiveBoardSnapshot|null;t:(key:string,options?:Record<string,unknown>)=>string;children:ReactNode;isNew?:boolean;isFading?:boolean;selected?:boolean;onNewItemHandled:(itemId:string)=>void}){
 const [sending,setSending]=useState(false)
 const [playbackResult,setPlaybackResult]=useState<'failed'|'queued'|'completed'|null>(null)
 const hasCsvTemplate=typeof template==='string'&&Boolean(template.trim())
 const resolution:OnAirGraphicResolution|undefined=project?resolveOnAirGraphic(kind,template,values,project):undefined
 const section=resolution?.status==='matched'?liveBoard?.sections.find(candidate=>candidate.sectionId===resolution.section.id):undefined
 const runtimeFields=section?.buffers.find(buffer=>buffer.id===section.activeTargetId)?.fields
 const expectedFields=resolution?.status==='matched'?resolution.targets.find(target=>target.id===section?.activeTargetId)?.fields:undefined
 const sameFields=!!runtimeFields&&!!expectedFields&&Object.keys(runtimeFields).length===Object.keys(expectedFields).length&&Object.entries(expectedFields).every(([field,value])=>runtimeFields[field]===value)
 const sameGraphic=liveBoard?.activeProject.id===projectId&&!!section&&resolution?.status==='matched'&&section.sourceTemplate===resolution.sourceTemplate&&sameFields
 const isOnAir=!!section&&['ON_A','ON_B','ON_SINGLE'].includes(section.state)&&sameGraphic
 const isSuspended=liveBoard?.activeProject.id===projectId&&section?.state==='SUSPENDED'&&sameGraphic
 const action: 'play'|'resume'=(section?.state==='ON_A'||section?.state==='ON_B'||section?.state==='ON_SINGLE')&&sameGraphic?'resume':'play'
 const disableReason=!resolution||resolution.status!=='matched'?'unavailable':!liveBoard?'runtimeLoading':liveBoard.activeProject.id!==projectId?'wrongProject':!section?'unavailable':sending||section.busy?'busy':section.state==='NEEDS_RESYNC'?'needsResync':action==='resume'&&section.exitMode==='template-duration'?'automaticDuration':null
 const playItem=async()=>{
  if(!projectId||!resolution||resolution.status!=='matched'||disableReason)return
  setSending(true)
  setPlaybackResult(null)
  try{const result=await window.onAirApi.playItem({projectId,kind,itemId,sourceTemplate:resolution.sourceTemplate,values,action});const failed=result.execution.status==='failed'||result.execution.status==='blocked';setPlaybackResult(failed?'failed':result.execution.status==='queued'||result.execution.status==='running'?'queued':'completed');if(!failed)onNewItemHandled(itemId)}
  catch{setPlaybackResult('failed')}
  finally{setSending(false)}
 }
 const playbackLabel=sending?t('playback.playing'):t(`playback.${action}`)
 const playbackTitle=disableReason?t(`playback.${disableReason}`):playbackResult?t(`playback.${playbackResult}`):playbackLabel
  const templateLabel=hasCsvTemplate?template:t('mappings.templateMissing')
  return <div className={`onair-item${isOnAir?' is-onair':''}${isSuspended?' is-suspended':''}${isNew?' is-new':''}${isFading?' is-fading':''}${selected?' is-selected':''}`} data-onair-item-id={itemId} data-onair-item-number={itemNumber} role="group" tabIndex={0} aria-keyshortcuts={itemNumber!==undefined?'0 1 2 3 4 5 6 7 8 9 ArrowUp ArrowDown Space':'ArrowUp ArrowDown Space'}><div className="onair-item-heading"><div className="onair-item-copy">{children}</div><div className="onair-item-actions">{isSuspended&&<span className="onair-suspended-badge">{t('playback.suspended')}</span>}<button className={`onair-playback${sending?' is-busy':''}`} type="button" disabled={Boolean(disableReason)} onClick={()=>void playItem()} aria-label={playbackLabel} title={playbackTitle} tabIndex={-1}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{action==='resume'?<><path d="M20.5 12a8.5 8.5 0 1 1-2.49-6.01" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/><path d="M18 3v3h-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/><path d="m9.5 8.5 6 3.5-6 3.5z"/></>:<path d="M8 5v14l11-7z"/>}</svg></button><span className={`onair-template${hasCsvTemplate?'':' onair-template-missing'}`} title={hasCsvTemplate?template:t('mappings.templateMissing')}>{templateLabel}</span></div></div>
 </div>
}

function makeTabs(groups:OnAirGroup[],t:(key:string,options?:Record<string,unknown>)=>string,includeInvited=true):Tab[]{
 const invited=groups.filter(group=>group.kind==='invited')
 const ordered=[...invited,...groups.filter(group=>group.kind==='beta'),...groups.filter(group=>group.kind!=='invited'&&group.kind!=='beta')]
 if(!invited.length&&includeInvited){ordered.unshift({id:'__onair-empty-invited__',name:'',kind:'invited',titles:[],persons:[],locations:[],phones:[],waitTitleLocations:[]})}
 const betaNumber=new Map<OnAirGroup,string>()
 let betaIndex=0
 for(const group of ordered){if(group.kind==='beta'){betaIndex++;const explicit=group.name.match(/^beta\s*(\d+)/i);betaNumber.set(group,explicit?explicit[1]:String(betaIndex))}}
 const labelCounts=new Map<string,number>()
 return ordered.map(group=>{
  let label:string
  if(group.id==='__onair-empty-invited__'||group.kind==='invited')label=t('groups.invited')
  else if(group.kind==='beta')label=group.plasmaMosItems!==undefined?(group.name||`${t('groupKinds.beta')} ${betaNumber.get(group)}`):`${t('groupKinds.beta')} ${betaNumber.get(group)}`
  else label=group.name||t(`groupKinds.${group.kind}`)
  const description=group.name
  const duplicateCount=(labelCounts.get(label)??0)+1;labelCounts.set(label,duplicateCount)
  const disambiguated=duplicateCount>1?`${label} (${duplicateCount})`:label
  return {key:group.id,group:group.id==='__onair-empty-invited__'?null:group,kind:group.kind==='beta'?'beta':group.kind==='invited'?'invited':'other',label:disambiguated,description}
 })
}

function findNewItemIds(previous:OnAirState['snapshot'],next:NonNullable<OnAirState['snapshot']>):Set<string>{
 const priorCounts=new Map<string,number>()
 const fingerprint=(kind:string,group:OnAirGroup,item:object)=>JSON.stringify([kind,group.name,group.kind,...Object.entries(item).filter(([key])=>key!=='id'&&key!=='source').sort(([a],[b])=>a.localeCompare(b)).map(([,value])=>value)])
 for(const group of previous?.groups??[]){
  for(const item of group.titles)increment(priorCounts,fingerprint('titles',group,item))
  for(const item of group.persons)increment(priorCounts,fingerprint('persons',group,item))
  for(const item of group.locations)increment(priorCounts,fingerprint('locations',group,item))
  for(const item of group.phones)increment(priorCounts,fingerprint('phones',group,item))
  for(const item of group.waitTitleLocations)increment(priorCounts,fingerprint('waitTitlesLocations',group,item))
 }
 const newIds=new Set<string>()
 for(const group of next.groups){
  for(const [kind,items] of [['titles',group.titles],['persons',group.persons],['locations',group.locations],['phones',group.phones],['waitTitlesLocations',group.waitTitleLocations]] as const){
   for(const item of items){
    const key=fingerprint(kind,group,item)
    const count=priorCounts.get(key)??0
    if(count>0)priorCounts.set(key,count-1)
    else newIds.add(item.id)
   }
  }
 }
 return newIds
}
function getOnAirItemIds(snapshot:NonNullable<OnAirState['snapshot']>):Set<string>{
 const ids=new Set<string>()
 for(const group of snapshot.groups)for(const items of [group.titles,group.persons,group.locations,group.phones,group.waitTitleLocations])for(const item of items)ids.add(item.id)
 return ids
}
function removeId(current:Set<string>,id:string):Set<string>{if(!current.has(id))return current;const next=new Set(current);next.delete(id);return next}
function clearNewItemTimeouts(timers:Map<string,{fade:number;remove:number}>){for(const value of timers.values()){window.clearTimeout(value.fade);window.clearTimeout(value.remove)}timers.clear()}
function increment(counts:Map<string,number>,key:string){counts.set(key,(counts.get(key)??0)+1)}
