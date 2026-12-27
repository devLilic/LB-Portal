import { useEffect, useMemo, useRef, useState } from 'react'
import type { MosProject } from '../../shared/settings/mosProjects'
import type { OnAirSnapshot } from '../../shared/onair/contracts'
import { getOnAirEffectiveTemplate, getOnAirMappingIssues, onAirSourceFields, type OnAirGraphicKind, type OnAirGraphicMapping } from '../../shared/onair/mappings'
import './OnAirMappingsEditor.css'

const makeId=()=>globalThis.crypto?.randomUUID?.()??`onair-${Date.now()}-${Math.random().toString(36).slice(2)}`
const kinds:OnAirGraphicKind[]=['titles','persons','locations','phones','waitTitlesLocations']
type T=(key:string,options?:Record<string,unknown>)=>string

export default function OnAirMappingsEditor({project,t,onChange}:{project:MosProject;t:T;onChange:(value:OnAirGraphicMapping[])=>void}){
 const [snapshot,setSnapshot]=useState<OnAirSnapshot|null>(null)
 const [state,setState]=useState<'loading'|'ready'|'error'>('loading')
 const [reload,setReload]=useState(0)
 const [selectedSource,setSelectedSource]=useState('')
 const [activeId,setActiveId]=useState('')
 useEffect(()=>{let live=true;setSnapshot(null);setSelectedSource('');setState('loading');void window.onAirApi.getSnapshot(project.id).then(value=>{if(live){setSnapshot(value.snapshot);setState('ready')}}).catch(()=>{if(live){setSnapshot(null);setState('error')}});return()=>{live=false}},[project.id,reload])
 const projectSnapshot=snapshot?.projectId===project.id?snapshot:null
 const detected=useMemo(()=>{
  const templates:Record<OnAirGraphicKind,string[]>={
   titles:projectSnapshot?.groups.flatMap(group=>group.titles.map(row=>row.template))??[],
   persons:projectSnapshot?.groups.flatMap(group=>group.persons.map(row=>row.template))??[],
   locations:projectSnapshot?.groups.flatMap(group=>group.locations.map(row=>getOnAirEffectiveTemplate('locations',row.template)))??[],
   phones:projectSnapshot?.groups.flatMap(group=>group.phones.map(row=>getOnAirEffectiveTemplate('phones',row.template)))??[],
   waitTitlesLocations:projectSnapshot?.groups.flatMap(group=>group.waitTitleLocations.map(row=>row.template))??[],
  }
  return kinds.flatMap(kind=>[...new Set(templates[kind].filter(template=>template.trim()))].map(template=>({kind,template})))
 },[projectSnapshot])
 const mappings=project.onAirMappings??[]
 const selectedMappingId=mappings.some(item=>item.id===activeId)?activeId:mappings[0]?.id
 const issues=getOnAirMappingIssues(mappings,project.mappings)
 const update=(id:string,fn:(value:OnAirGraphicMapping)=>OnAirGraphicMapping)=>onChange(mappings.map(item=>item.id===id?fn(item):item))
 const add=(kind:OnAirGraphicKind,template:string)=>{if(mappings.some(item=>item.kind===kind&&item.sourceTemplate===template))return;const id=makeId();setActiveId(id);onChange([...mappings,{id,kind,sourceTemplate:template,sectionId:'',exitMode:'manual-resume',durationSeconds:6,fields:[]}])}
 const addSelected=()=>{try{const [kind,template]=JSON.parse(selectedSource) as [OnAirGraphicKind,string];if(detected.some(item=>item.kind===kind&&item.template===template))add(kind,template);setSelectedSource('')}catch{}}
 return <section className="onair-mappings" aria-labelledby="onair-mappings-title">
  <header className="onair-mappings-heading"><div><h3 id="onair-mappings-title">{t('mos.onAirMappings.title')}</h3><p>{t('mos.onAirMappings.help')}</p></div><button type="button" onClick={()=>setReload(value=>value+1)}>{t('mos.onAirMappings.reload')}</button></header>
  {state==='loading'&&<p role="status">{t('mos.onAirMappings.loading')}</p>}{state==='error'&&<p role="alert">{t('mos.onAirMappings.loadError')}</p>}
  {state==='ready'&&!projectSnapshot&&<p className="onair-mappings-empty">{t('mos.onAirMappings.noSnapshot')}</p>}
  {state==='ready'&&projectSnapshot&&detected.length===0&&<p className="onair-mappings-empty">{t('mos.onAirMappings.noTemplates')}</p>}
  {detected.length>0&&<div className="onair-mapping-add"><label>{t('mos.onAirMappings.source')}<select disabled={state!=='ready'||!projectSnapshot} value={selectedSource} onChange={event=>setSelectedSource(event.target.value)}><option value="">{t('mos.onAirMappings.chooseSource')}</option>{detected.map(item=><option key={JSON.stringify([item.kind,item.template])} value={JSON.stringify([item.kind,item.template])}>{t(`mos.onAirMappings.kinds.${item.kind}`)} · {item.template}</option>)}</select></label><button type="button" disabled={state!=='ready'||!projectSnapshot||!selectedSource} onClick={addSelected}>{t('mos.onAirMappings.add')}</button></div>}
  {mappings.length===0&&<p className="onair-mappings-empty">{t('mos.onAirMappings.empty')}</p>}
  {mappings.length>0&&<div className="onair-mapping-workspace"><nav className="onair-mapping-list" aria-label={t('mos.onAirMappings.title')}>{mappings.map((mapping,index)=>{const itemIssues=issues.filter(issue=>issue.path.startsWith(`onAirMappings[${index}]`));const selected=selectedMappingId===mapping.id;return <button type="button" className={`onair-mapping-choice ${selected?'active':''}`} key={mapping.id} onClick={()=>setActiveId(mapping.id)} aria-current={selected?'true':undefined}><span className="onair-mapping-choice-name">{t(`mos.onAirMappings.kinds.${mapping.kind}`)}</span><span className="onair-mapping-choice-template">{mapping.sourceTemplate}</span><span className="onair-mapping-choice-status">{mapping.sectionId?project.mappings.sections.find(item=>item.id===mapping.sectionId)?.name||t('mos.unnamed'):t('mos.onAirMappings.chooseSection')}{itemIssues.length>0&&<b aria-label={t('mos.validation.invalidStructure')}>!</b>}</span></button>})}</nav>
  <div className="onair-mapping-editor">{mappings.map((mapping,index)=>{if(selectedMappingId!==mapping.id)return null;const section=project.mappings.sections.find(item=>item.id===mapping.sectionId);const options=onAirSourceFields[mapping.kind]??[];return <article className="onair-mapping-card" key={mapping.id}>
   <header><div><strong>{t(`mos.onAirMappings.kinds.${mapping.kind}`)} · {mapping.sourceTemplate}</strong><span>{t('mos.onAirMappings.sourceReadOnly')}</span></div><button type="button" className="danger" onClick={()=>onChange(mappings.filter(item=>item.id!==mapping.id))}>{t('mos.onAirMappings.remove')}</button></header>
   {issues.filter(issue=>issue.path.startsWith(`onAirMappings[${index}]`)).map((issue,n)=><p className="onair-mapping-issue" role="alert" key={`${issue.path}-${n}`}>{t(`mos.onAirMappings.validation.${issue.code}`,{defaultValue:t('mos.validation.invalidStructure')})}</p>)}
   <div className="mos-source-options onair-mapping-playback"><label>{t('mos.exitMode')}<select value={mapping.exitMode??'manual-resume'} onChange={event=>update(mapping.id,value=>({...value,exitMode:event.target.value as NonNullable<OnAirGraphicMapping['exitMode']>}))}><option value="manual-resume">{t('mos.manualResume')}</option><option value="template-duration">{t('mos.templateDuration')}</option></select></label>{(mapping.exitMode??'manual-resume')==='template-duration'&&<label>{t('mos.duration')}<input type="number" min="0.01" step="any" value={mapping.durationSeconds??6} onChange={event=>update(mapping.id,value=>({...value,durationSeconds:Number(event.target.value)}))}/></label>}</div>
   <p className="onair-mapping-playback-help">{t('mos.onAirMappings.playbackHelp')}</p>
  <label>{t('mos.onAirMappings.section')}<select value={mapping.sectionId} onChange={event=>update(mapping.id,value=>({...value,sectionId:event.target.value,fields:value.fields.map(field=>({...field,targetFields:{}}))}))}><option value="">{t('mos.onAirMappings.chooseSection')}</option>{project.mappings.sections.filter(item=>item.csvSource?.kind===mapping.kind).map(item=><option key={item.id} value={item.id}>{item.name||t('mos.unnamed')}</option>)}</select></label>
   {!section&&<p className="onair-mapping-empty">{t('mos.onAirMappings.noSection')}</p>}
   {section&&<><div className="onair-mapping-targets"><strong>{t('mos.onAirMappings.targets')}</strong>{section.targets.map(target=><span key={target.id}>{target.template||t('mos.target')}</span>)}</div>
    <div className="onair-field-list">{mapping.fields.map(field=><div className={`onair-field-row ${section.targets.length===1?'single-target':'paired-targets'} ${field.sourceField2!==undefined?'has-second-source':''}`} key={field.id}>
     <label><span>{t('mos.onAirMappings.sourceField')}</span><select value={field.sourceField} onChange={event=>update(mapping.id,value=>({...value,fields:value.fields.map(item=>item.id===field.id?{...item,sourceField:event.target.value}:item)}))}><option value="">{t('mos.onAirMappings.chooseField')}</option>{options.map(option=><option key={option} value={option}>{t(`mos.onAirMappings.fields.${option}`)}</option>)}</select></label>
     <label><span>{t('mos.onAirMappings.secondSourceField')}</span><select value={field.sourceField2??''} onChange={event=>update(mapping.id,value=>({...value,fields:value.fields.map(item=>{if(item.id!==field.id)return item;const next={...item};if(event.target.value)next.sourceField2=event.target.value;else{delete next.sourceField2;delete next.separator}return next})}))}><option value="">{t('mos.onAirMappings.noSecondSourceField')}</option>{options.map(option=><option key={option} value={option}>{t(`mos.onAirMappings.fields.${option}`)}</option>)}</select></label>
     {field.sourceField2!==undefined&&<label><span>{t('mos.onAirMappings.sourceSeparator')}</span><input type="text" value={field.separator??', '} onChange={event=>update(mapping.id,value=>({...value,fields:value.fields.map(item=>item.id===field.id?{...item,separator:event.target.value}:item)}))}/></label>}
     <div className="onair-destination-group" role="group" aria-label={t('mos.onAirMappings.targets')}><div className="onair-destination-fields">{section.targets.map(target=><label key={target.id}><span>{target.template||t('mos.target')}</span><DestinationFieldsInput value={field.targetFields[target.id]??[]} placeholder={t('mos.onAirMappings.destinationPlaceholder')} onChange={destinations=>update(mapping.id,value=>{const targetFields={...value.fields.find(item=>item.id===field.id)!.targetFields};if(destinations.length)targetFields[target.id]=destinations;else delete targetFields[target.id];return {...value,fields:value.fields.map(item=>item.id===field.id?{...item,targetFields}:item)}})}/></label>)}</div></div>
     <button type="button" className="onair-field-remove" aria-label={t('mos.onAirMappings.removeField')} title={t('mos.onAirMappings.removeField')} data-tooltip={t('mos.onAirMappings.removeField')} onClick={()=>update(mapping.id,value=>({...value,fields:value.fields.filter(item=>item.id!==field.id)}))}>×</button></div>)}</div>
    <button type="button" className="secondary" onClick={()=>update(mapping.id,value=>({...value,fields:[...value.fields,{id:makeId(),sourceField:'',targetFields:{}}]}))}>{t('mos.onAirMappings.addField')}</button>
   </>}
  </article>})}</div></div>}
 </section>
}

function DestinationFieldsInput({value,placeholder,onChange}:{value:string[];placeholder:string;onChange:(destinations:string[])=>void}){
 const normalized=value.join('\n')
 const [text,setText]=useState(normalized)
 const lastEmitted=useRef<string|null>(null)
 useEffect(()=>{if(lastEmitted.current===normalized){lastEmitted.current=null;return}setText(normalized)},[normalized])
 return <textarea rows={2} value={text} placeholder={placeholder} onChange={event=>{const next=event.target.value;setText(next);const destinations=next.split('\n').map(item=>item.trim()).filter(Boolean);lastEmitted.current=destinations.join('\n');onChange(destinations)}}/>
}
