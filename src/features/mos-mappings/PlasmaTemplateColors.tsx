import {useEffect,useState} from 'react'
import {useTranslation} from 'react-i18next'
import type {MosProject} from '../../shared/settings/mosProjects'
import './plasma-template-colors.css'

export default function PlasmaTemplateColors({project,onChange}:{project:MosProject;onChange:(colors:Record<string,string>)=>void}){
 const {t}=useTranslation('settings')
 const [discovered,setDiscovered]=useState<string[]>([])
 const [name,setName]=useState('')
 useEffect(()=>{
  let live=true
  setDiscovered([])
  void window.onAirApi.getSnapshot(project.id).then(state=>{
   if(live)setDiscovered([...new Set(state.snapshot?.groups.flatMap(group=>group.plasmaMosItems?.filter(item=>item.kind!=='vox').map(item=>item.template)??[])??[])])
  }).catch(()=>{})
  return()=>{live=false}
 },[project.id])
 const colors=project.plasmaTemplateColors??{}
 const templates=[...new Set([...project.mappings.sections.flatMap(section=>section.sources.map(source=>source.template)),...discovered,...Object.keys(colors)].filter(value=>value.trim()&&!/^(?:\d+[_-])?VOX(?:[_-]|$)/i.test(value)))]
 const add=()=>{const value=name.trim();if(!value||value.length>500)return;if(!Object.hasOwn(colors,value))onChange({...colors,[value]:'#72a8e8'});setName('')}
 return <details className="plasma-template-colors"><summary>{t('plasmaTemplateColors.title')}</summary>
  <p>{t('plasmaTemplateColors.help')}</p>
  <div className="plasma-template-color-list">{templates.map(template=><label key={template}>
   <span>{template}</span><input type="color" aria-label={`${t('plasmaTemplateColors.title')}: ${template}`} value={colors[template]??'#72a8e8'} onChange={event=>onChange({...colors,[template]:event.target.value})}/>
  </label>)}</div>
  <form onSubmit={event=>{event.preventDefault();add()}}><input aria-label={t('plasmaTemplateColors.template')} placeholder={t('plasmaTemplateColors.template')} maxLength={500} value={name} onChange={event=>setName(event.target.value)}/><button type="submit" disabled={!name.trim()}>{t('plasmaTemplateColors.add')}</button></form>
 </details>
}
