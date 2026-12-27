import type {PlasmaMosItem} from '../../shared/onair/contracts'

export function formatPlasmaPersonLabel(name:string,role:string):string {
 const cleanName=name.trim().replace(/,\s*$/,'')
 const cleanRole=role.trim().replace(/^,\s*/,'')
 return [cleanName,cleanRole].filter(Boolean).join(', ')
}

export function getPlasmaMosPresentation(item:PlasmaMosItem){
 const values={...item.values}
 const combined=values['Nume - Functia']
 if(combined){
  const comma=combined.indexOf(',')
  if(comma>=0){
   if(!values.Nume)values.Nume=combined.slice(0,comma).trim()
   if(!values.Functie)values.Functie=combined.slice(comma+1).trim()
  }else if(!values.Nume)values.Nume=combined.trim()
 }
 const isTitle=Boolean(values.Titlu)
 const isPerson=Boolean(values.Nume||combined)
 const known=new Set(['Titlu','Nume','Functie','Nume - Functia','Locatie','Supratitlu'])
 return {
  ordinal:item.order+1,
  kind:isTitle?'title':isPerson?'person':values.Locatie?'location':'other',
  title:values.Titlu??'',
  name:values.Nume??'',
  role:values.Functie??'',
  location:values.Locatie??'',
  supertitle:values.Supratitlu??'',
  extraValues:Object.entries(values).filter(([name])=>!known.has(name)),
 }
}
