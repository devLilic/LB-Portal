import {describe,expect,it} from 'vitest'
import {formatPlasmaPersonLabel,getPlasmaMosPresentation} from '../../../src/features/onair/plasmaMosPresentation'

describe('getPlasmaMosPresentation',()=>{
 it('displays the name and role together without duplicate punctuation',()=>{
  const separate=getPlasmaMosPresentation({id:'name',template:'Nume_RS',order:0,values:{Nume:'ROSIAN VASILO I,',Functie:'expert în securitate'}})
  const combined=getPlasmaMosPresentation({id:'name',template:'Nume',order:0,values:{'Nume - Functia':'ROSIAN VASILO I, expert în securitate'}})
  expect(formatPlasmaPersonLabel(separate.name,separate.role)).toBe('ROSIAN VASILO I, expert în securitate')
  expect(formatPlasmaPersonLabel(combined.name,combined.role)).toBe('ROSIAN VASILO I, expert în securitate')
  expect(formatPlasmaPersonLabel('Ana','')).toBe('Ana')
  expect(formatPlasmaPersonLabel('','expert')).toBe('expert')
 })
 it('formats title ordinals and keeps the technical template out of the title',()=>{
  expect(getPlasmaMosPresentation({id:'item-1',template:'04_Titlu',order:3,values:{Supratitlu:'Supratitlu',Titlu:'Titlu tehnic'}})).toMatchObject({ordinal:4,kind:'title',supertitle:'Supratitlu',title:'Titlu tehnic',extraValues:[]})
 })

 it('splits a combined name and role at its first comma',()=>{
  expect(getPlasmaMosPresentation({id:'item-2',template:'03_Nume',order:0,values:{'Nume - Functia':'SERGHEI ANASTASOV, candidat la funcția de primar, Chișinău'}})).toMatchObject({kind:'person',name:'SERGHEI ANASTASOV',role:'candidat la funcția de primar, Chișinău',extraValues:[]})
 })

 it('prefers separately mapped name and role values over the combined fallback',()=>{
  expect(getPlasmaMosPresentation({id:'item-3',template:'03_Nume',order:1,values:{'Nume - Functia':'Ignored, combined role',Nume:'Separate name',Functie:'Separate role'}})).toMatchObject({kind:'person',name:'Separate name',role:'Separate role'})
 })
})
