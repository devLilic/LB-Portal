import {useRef,useState} from 'react'
import {useTranslation} from 'react-i18next'
import {plasmaTitles,type MosProject} from '../../shared/settings/mosProjects'
import {editionDay,titleKey} from '../onair/editions'
import './edition-settings.css'

type Props={project:MosProject;onApply:(titles:string[],labels:Record<string,string>)=>void}

export default function EditionSettings({project,onApply}:Props){
  const {t}=useTranslation('onair')
  const dialog=useRef<HTMLDialogElement>(null)
  const titles=plasmaTitles(project)
  const [rows,setRows]=useState<{title:string;label:string}[]>([])
  const [catalog,setCatalog]=useState<string[]>([])
  const [status,setStatus]=useState('')
  const open=()=>{
    setRows(titles.length ? titles.map(title=>({title,label:project.plasmaPlaylistLabels?.[title]??''})) : [{title:'',label:''}])
    setCatalog([])
    setStatus('')
    dialog.current?.showModal()
  }
  async function fetchTitles(){
    setStatus('loading')
    try{
      const items=await window.onAirApi.listPlasmaEditions(project.id,editionDay(),[])
      const options=[...new Set(items.map(i=>i.sourceTitle))]
      setCatalog(options)
      setStatus(options.length?'':'missing')
    }catch{setStatus('offline')}
  }
  const keys=rows.map(row=>titleKey(row.title))
  const invalid=keys.includes('')||new Set(keys).size!==keys.length
  function apply(){
    if(invalid)return
    const names=rows.map(row=>row.title.trim().replace(/\s+/g,' '))
    onApply(names,Object.fromEntries(rows.flatMap((row,i)=>row.label.trim()?[[names[i],row.label.trim()]]:[])))
    dialog.current?.close()
  }
  return <div className="edition-settings">
    <span>{t('edition.titles')}</span>
    <button type="button" className="edition-configure" onClick={open} title={titles.join('\n')}>
      {titles.length===1?titles[0]:t('edition.configure',{total:titles.length})} <span aria-hidden="true">⚙</span>
    </button>
    <dialog ref={dialog} aria-label={t('edition.titles')}>
      <header><strong>{t('edition.titles')} · {project.name}</strong><button type="button" onClick={()=>void fetchTitles()} disabled={status==='loading'}>{t('edition.catalog')}</button></header>
      {status&&<p role="status">{t('edition.'+status)}</p>}
      <datalist id="enps-title-catalog">{catalog.map(title=><option key={title} value={title}/>)}</datalist>
      {rows.map((row,i)=><div key={i} className="edition-setting-row">
        <label>{t('edition.alias')}<input maxLength={80} value={row.label} onChange={e=>setRows(rows.map((v,n)=>n===i?{...v,label:e.target.value}:v))}/></label>
        <label>{t('edition.title')}<input list="enps-title-catalog" maxLength={200} value={row.title} onChange={e=>setRows(rows.map((v,n)=>n===i?{...v,title:e.target.value}:v))}/></label>
        <button type="button" aria-label={t('edition.remove')+' '+(i+1)} onClick={()=>setRows(rows.filter((_,n)=>n!==i))}>×</button>
      </div>)}
      {invalid&&<p role="alert">{t('edition.invalid')}</p>}
      <footer>
        <button type="button" disabled={rows.length>=50} onClick={()=>setRows([...rows,{title:'',label:''}])}>+ {t('edition.add')}</button>
        <button type="button" onClick={()=>dialog.current?.close()}>{t('edition.cancel')}</button>
        <button type="button" disabled={invalid} onClick={apply}>{t('edition.apply')}</button>
      </footer>
    </dialog>
  </div>
}
