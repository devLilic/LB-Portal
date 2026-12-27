import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import type {DevGraphicPreview as PreviewData} from '../../shared/ingress/contracts'
import './dev-graphic-preview.css'

function FittedText({className,children}:{className:string;children:string}){
 const frame=useRef<HTMLSpanElement>(null)
 const text=useRef<HTMLSpanElement>(null)
 useLayoutEffect(()=>{
  const box=frame.current,content=text.current
  if(!box||!content)return
  const fit=()=>{
   const width=content.offsetWidth
   content.style.transform=`scaleX(${width?Math.min(1,box.clientWidth/width):1})`
  }
  fit()
  const observer=new ResizeObserver(fit)
  observer.observe(box);observer.observe(content)
  return()=>observer.disconnect()
 },[children])
 return <span ref={frame} className={className}><span ref={text} className="dev-preview-fitted-text">{children}</span></span>
}

export default function DevGraphicPreview(){
 const [preview,setPreview]=useState<PreviewData|null>(null)
 useEffect(()=>{let active=true;const off=window.lbPortalApi.onDevPreviewUpdated(setPreview);void window.lbPortalApi.getDevPreview().then(value=>{if(active)setPreview(value)}).catch(()=>undefined);return()=>{active=false;off()}},[])
 const field=(pattern:RegExp)=>preview?.fields.find(item=>pattern.test(item.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()))?.value?.trim()??''
 const title=field(/^(titlu|title)(_|$)/)||preview?.fields.find(item=>/titlu|title/i.test(item.name))?.value?.trim()||''
 const supra=field(/^(supratitlu|eyebrow|kicker)/)
 const name=field(/^(nume|name)(_|$)/)
 const role=field(/^(functie|function|role|job)(_|$)/)
 const isNameGraphic=!title&&Boolean(name)
 const personLine=name&&role&&!name.toLocaleLowerCase().includes(role.toLocaleLowerCase())?`${name}, ${role}`:name
 const headline=title||personLine||supra||'Grafică fără titlu'
 const kicker=isNameGraphic?'':supra
 return <main className="dev-graphic-preview">{preview?<section className="dev-preview-screen" aria-label={`Burtieră ${preview.template}`}><div className="dev-preview-lower-third"><div className="dev-preview-accent"/><div className={`dev-preview-copy${isNameGraphic?' dev-preview-copy--name':''}`}>{kicker&&<FittedText className="dev-preview-kicker">{kicker}</FittedText>}<FittedText className="dev-preview-headline">{headline}</FittedText></div></div></section>:<section className="dev-preview-screen dev-preview-waiting">Nicio grafică activă</section>}</main>
}
