import type { PlasmaEdition, OnAirSnapshot } from '../../shared/onair/contracts'

const clock = new Intl.DateTimeFormat('sv-SE', {
  timeZone:'Europe/Chisinau', year:'numeric', month:'2-digit', day:'2-digit',
  hour:'2-digit', minute:'2-digit', hourCycle:'h23',
})
export const editionDay = (now=new Date()) => clock.format(now).slice(0,10)
export const editionTime = (instant:Date) => clock.format(instant).slice(-5)
export function compactEditionDate(date:string,locale='ro',withYear=false) {
  const parts=new Intl.DateTimeFormat(locale,{timeZone:'Europe/Chisinau',day:'numeric',month:'short',...(withYear?{year:'numeric'}:{})}).formatToParts(new Date(`${date}T12:00:00Z`))
  const part=(type:Intl.DateTimeFormatPartTypes)=>parts.find(item=>item.type===type)?.value??''
  return [part('day'),part('month'),...(withYear?[part('year')]:[])].filter(Boolean).join(' ')
}
export function displayEditionTitle(title:string,locale='ro') {
  return title===title.toLocaleUpperCase(locale)?title.replace(/^\p{L}+/u,word=>word.charAt(0)+word.slice(1).toLocaleLowerCase(locale)):title
}
export function shortEditionTitle(title:string) {
  const match=/^TELEJURNAL(?:\s+(.*?))?\s+(\d{2})(\d{2})$/i.exec(title.trim())
  return match?`Tj${match[1]?' '+displayEditionTitle(match[1]):''} ${match[2]}:${match[3]}`:displayEditionTitle(title)
}
export function editionDateRange(now=new Date()) {
  const today=editionDay(now)
  return {from:shiftDay(today,-3),to:shiftDay(today,1)}
}
export function editionDateLabel(date:string,locale='ro') {
  const year=Number(date.slice(0,4))
  const currentYear=Number(editionDay().slice(0,4))
  return new Intl.DateTimeFormat(locale,{timeZone:'Europe/Chisinau',weekday:'short',day:'numeric',month:'short',...(year===currentYear?{}:{year:'numeric'})}).format(new Date(`${date}T12:00:00Z`))
}
export const titleKey = (title:string) => title.trim().replace(/\s+/g,' ').toLowerCase()
export const editionKey = (item:PlasmaEdition) => JSON.stringify([titleKey(item.sourceTitle),item.date,item.selectionId??item.playlistId??''])

function shiftDay(date:string,days:number) {
  const value=new Date(`${date}T12:00:00Z`)
  value.setUTCDate(value.getUTCDate()+days)
  return value.toISOString().slice(0,10)
}

function minutes(text:string) {
  const match = /(?:^|\D)([01]\d|2[0-3]):?([0-5]\d)(?!\d)/.exec(text)
  return match ? Number(match[1])*60+Number(match[2]) : null
}

export function suggestEdition(rows:PlasmaEdition[], loaded?:OnAirSnapshot|null, now=new Date()) {
  const current = rows.find(r=>r.playlistId && r.playlistId===loaded?.sourcePlaylistId && r.date===loaded.editionDate)
  if(current) return current
  const scheduled = rows.filter(r=>r.scheduled)
  const eligible = scheduled.length ? scheduled : rows.filter(r=>r.playlistId)
  const time = minutes(editionTime(now))!
  const ranked = eligible.map(row=>{
    const at = minutes(row.workAt ? editionTime(new Date(row.workAt)) : row.sourceTitle)
    return {row, distance:at===null ? Infinity : Math.abs(time-at)}
  }).sort((a,b)=>a.distance-b.distance)
  const first=ranked[0]
  if(!first || ranked[1]?.distance===first.distance) return undefined
  if(rows.filter(r=>titleKey(r.sourceTitle)===titleKey(first.row.sourceTitle)).length>1) return undefined
  return first.row
}

export function suggestNextEdition(rows:PlasmaEdition[],now=new Date()) {
  return rows
    .filter(row=>(row.playlistId||row.selectionId)&&row.workAt&&Date.parse(row.workAt)>=now.getTime())
    .sort((left,right)=>Date.parse(left.workAt!)-Date.parse(right.workAt!)||titleKey(left.sourceTitle).localeCompare(titleKey(right.sourceTitle)))[0]
}

/** Choose the next playable edition at activation time, or the most recent one. */
export function suggestActivationEdition(rows:PlasmaEdition[],now=new Date()):PlasmaEdition|undefined {
  const today=editionDay(now)
  const available=rows.filter(row=>row.playlistId||row.selectionId||(row.scheduled&&row.date===today))
  const next=suggestNextEdition(available,now)
  if(next){
    const duplicates=available.filter(row=>row.workAt&&Date.parse(row.workAt)===Date.parse(next.workAt!)&&titleKey(row.sourceTitle)===titleKey(next.sourceTitle))
    return duplicates.length===1?next:undefined
  }
  const dated=available.filter(row=>row.workAt&&Date.parse(row.workAt)<=now.getTime())
    .sort((a,b)=>Date.parse(b.workAt!)-Date.parse(a.workAt!))
  if(dated.length){
    if(dated[1]&&Date.parse(dated[0]!.workAt!)===Date.parse(dated[1].workAt!))return undefined
    return dated[0]
  }
  // A date without a time is sufficient only when it identifies one edition.
  const untimed=available.filter(row=>!row.workAt)
  const nearestDay=untimed.some(row=>row.date>=today)
    ? untimed.filter(row=>row.date>=today).map(row=>row.date).sort()[0]
    : untimed.map(row=>row.date).sort().at(-1)
  const candidates=untimed.filter(row=>row.date===nearestDay)
  return candidates.length===1?candidates[0]:undefined
}
