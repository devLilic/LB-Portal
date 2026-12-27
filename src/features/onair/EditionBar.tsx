import {useCallback,useEffect,useImperativeHandle,useMemo,useRef,useState,type RefObject} from 'react'
import {useTranslation} from 'react-i18next'
import type {OnAirSnapshot,OnAirState,PlasmaEdition} from '../../shared/onair/contracts'
import {plasmaTitles,type MosProject} from '../../shared/settings/mosProjects'
import {compactEditionDate,displayEditionTitle,editionDateLabel,editionDateRange,editionDay,editionKey,editionTime,shortEditionTitle,suggestActivationEdition,titleKey} from './editions'
import './edition-bar.css'

export type Selection = Pick<PlasmaEdition,'sourceTitle'|'date'|'playlistId'|'selectionId'>
export type EditionActivationResult = 'loaded'|'cancelled'|'unavailable'|'catalog-failed'|'failed'
export type EditionBarHandle = {loadForActivation:()=>Promise<EditionActivationResult>}
type Props={
  project:MosProject
  loaded:OnAirSnapshot|null
  disabled:boolean
  activeGraphics:boolean
  onLoad:(selection:Selection)=>Promise<OnAirState|null>
  activationRef?:RefObject<EditionBarHandle>
}

export default function EditionBar({project,loaded,disabled,activeGraphics,onLoad,activationRef}:Props) {
  const {t,i18n}=useTranslation('onair')
  const [catalog,setCatalog]=useState<PlasmaEdition[]>([])
  const [revision,reload]=useState(0)
  const [choice,setChoice]=useState('')
  const choiceRef=useRef('')
  const manualChoice=useRef(false)
  const catalogRef=useRef<PlasmaEdition[]>([])
  const catalogRequest=useRef<Promise<PlasmaEdition[]|null>|null>(null)
  const catalogGeneration=useRef(0)
  const statusRef=useRef<'loading'|'ready'|'offline'>('loading')
  const loadedRef=useRef(loaded)
  loadedRef.current=loaded
  function choose(value:string){choiceRef.current=value;setChoice(value)}
  const [status,setStatus]=useState<'loading'|'ready'|'offline'>('loading')
  const [loadingMos,setLoadingMos]=useState(false)
  const titles=useMemo(()=>plasmaTitles(project),[project])
  const requestCatalog=useCallback(()=>{
    const generation=++catalogGeneration.current
    const changeStatus=(value:'loading'|'ready'|'offline')=>{statusRef.current=value;setStatus(value)}
    changeStatus('loading')
    const range=editionDateRange()
    const operation=(titles.length
      ?window.onAirApi.listPlasmaEditionsRange(project.id,range.from,range.to)
      :Promise.resolve([] as PlasmaEdition[]))
      .then(items=>{
        if(generation!==catalogGeneration.current)return null
        const rows=items.filter(item=>item.date>=range.from&&item.date<=range.to&&titles.some(title=>titleKey(title)===titleKey(item.sourceTitle)))
        catalogRef.current=rows
        setCatalog(rows)
        const existing=rows.find(item=>editionKey(item)===choiceRef.current)
        const selected=existing??suggestActivationEdition(rows)
        if(!existing)manualChoice.current=false
        choose(selected?editionKey(selected):'')
        changeStatus('ready')
        return rows
      }).catch(()=>{
        if(generation===catalogGeneration.current)changeStatus('offline')
        return null
      })
    catalogRequest.current=operation
    return operation
  },[project.id,titles])
  useEffect(()=>{
    void requestCatalog()
    return ()=>{catalogGeneration.current++;catalogRequest.current=null}
  },[requestCatalog,revision])
  const selected=catalog.find(item=>editionKey(item)===choice)
  const same=!!selected?.playlistId && selected.playlistId===loaded?.sourcePlaylistId
  const old=loaded?.editionDate&&loaded.editionDate<editionDay()
  function optionLabel(row:PlasmaEdition){
    const name=titles.find(title=>titleKey(title)===titleKey(row.sourceTitle))??row.sourceTitle
    const alias=project.plasmaPlaylistLabels?.[name]
    const duplicate=catalog.filter(item=>item.date===row.date&&titleKey(item.sourceTitle)===titleKey(row.sourceTitle)&&item.workAt===row.workAt).length>1
    const label=alias||shortEditionTitle(row.sourceTitle)
    const suffix=duplicate?' #'+(row.playlistId??row.selectionId?.slice(0,6)):''
    return `${label} (${compactEditionDate(row.date,i18n.language)})${suffix}`
  }
  const selectionUnavailable=!selected||(!selected.playlistId&&!selected.selectionId&&selected.date!==editionDay())
  async function load(forActivation=false,selection=selected):Promise<EditionActivationResult>{
    if(!selection||(!selection.playlistId&&!selection.selectionId&&selection.date!==editionDay())||(!forActivation&&disabled)||loadingMos)return 'unavailable'
    const alreadyLoaded=!!selection.playlistId&&selection.playlistId===loaded?.sourcePlaylistId&&selection.date===loaded?.editionDate
    if(!alreadyLoaded&&selection.date<editionDay()){
      const prompt=activeGraphics?t('edition.confirmHistoricalActive',{title:selection.sourceTitle,date:selection.date}):t('edition.confirmHistorical',{title:selection.sourceTitle,date:selection.date})
      if(!window.confirm(prompt))return 'cancelled'
    }else if(loaded&&!alreadyLoaded&&activeGraphics&&!window.confirm(t('edition.confirm')))return 'cancelled'
    setLoadingMos(true)
    try{
      const next=await onLoad({sourceTitle:selection.sourceTitle,date:selection.date,playlistId:selection.playlistId,selectionId:selection.selectionId})
      const loadedId=next?.snapshot?.sourcePlaylistId
      if(loadedId){
        const updated={...selection,playlistId:loadedId,selectionId:undefined}
        const rows=catalogRef.current.map(row=>editionKey(row)===editionKey(selection)?updated:row)
        catalogRef.current=rows
        setCatalog(rows)
        choose(editionKey(updated))
      }
      return loadedId?'loaded':'failed'
    }catch{
      return 'failed'
    }finally{setLoadingMos(false)}
  }
  useImperativeHandle(activationRef,()=>({loadForActivation:async()=>{
    let rows:PlasmaEdition[]|null=catalogRef.current
    if(statusRef.current==='loading')rows=await catalogRequest.current
    else if(statusRef.current==='offline')rows=await requestCatalog()
    if(!rows)return 'catalog-failed'
    const explicit=manualChoice.current?rows.find(row=>editionKey(row)===choiceRef.current):undefined
    const selection=explicit??suggestActivationEdition(rows)
    if(!selection)return 'unavailable'
    choose(editionKey(selection))
    return load(true,selection)
  }}))
  const today=editionDay()
  const currentRange=editionDateRange()
  return <section className="edition-bar" aria-label={t('edition.titles')}>
    <strong>{project.name}</strong>
    <select aria-label={t('edition.title')} aria-busy={status==='loading'} title={selected?optionLabel(selected):undefined} value={selected?choice:''} disabled={disabled||loadingMos||!catalog.length} onChange={e=>{manualChoice.current=true;choose(e.target.value)}}>
      {!selected&&<option value="">{t('edition.'+(status!=='ready'?status:!titles.length?'unconfigured':catalog.length?'choose':'missing'))}</option>}
      {catalog.map(row=><option key={editionKey(row)} value={editionKey(row)} disabled={!row.playlistId&&!row.selectionId&&row.date!==today}>{optionLabel(row)}</option>)}
    </select>
    <button type="button" className="edition-catalog" disabled={disabled||loadingMos||status==='loading'} aria-busy={status==='loading'} aria-label={t('edition.catalog')} title={t('edition.catalog')} onClick={()=>reload(n=>n+1)}><span aria-hidden="true">↻</span></button>
    <button type="button" className="edition-load" disabled={disabled||loadingMos||selectionUnavailable} aria-busy={loadingMos} onClick={()=>void load()}>{t('edition.load')}</button>
    {loadingMos&&<span className="edition-load-spinner" role="status" aria-label={t('edition.loadingMos')}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M21 12a9 9 0 0 0-9-9"/></svg></span>}
    <div role="status" className={'edition-loaded'+(old||selected&&!same?' pending':'')}>
      {loaded ? <span>{t('edition.loaded')} <b>{loaded.sourceTitle?displayEditionTitle(loaded.sourceTitle,i18n.language):loaded.playlistTitle}{loaded.editionDate?', '+compactEditionDate(loaded.editionDate,i18n.language,true):''}.</b> ({t('edition.updated')} {editionTime(new Date(loaded.loadedAt))})</span> : t('edition.empty')}
      {!selected&&status==='ready'&&catalog.length===0&&<small className="edition-window">{t('edition.window',{from:editionDateLabel(currentRange.from,i18n.language),to:editionDateLabel(currentRange.to,i18n.language)})}</small>}
      {status==='offline'&&catalog.length>0&&<small className="edition-catalog-warning">{t('edition.offline')}</small>}
    </div>
  </section>
}
