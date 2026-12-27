// Exercise the story indicator in Electron with a simulated LiveBoard.
const { _electron }=require('playwright')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')

async function main(){
 const root=path.resolve(__dirname,'..')
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'lb-story-onair-'))
 const project={id:'qa',name:'Telejurnal',kind:'standalone',mode:'plasma',plasmaPlaylistTitles:['TELEJURNAL 1900'],mappings:{version:1,sections:[{
  id:'section',name:'Titlu',targets:[{id:'target',template:'TARGET'}],resumePlayDelayMs:0,dataPropagationDelayMs:0,
  sources:[{id:'source',template:'TITLE',exitMode:'manual-resume',durationSeconds:6,fields:[{id:'field',param:'Titlu',targetFields:{target:['TEXT']}}]}],
 },{
  id:'name-section',name:'Nume',targets:[{id:'name-target',template:'NAME_TARGET'}],resumePlayDelayMs:0,dataPropagationDelayMs:0,
  sources:[{id:'name-source',template:'NAME',exitMode:'template-duration',durationSeconds:2,fields:[{id:'name-field',param:'Nume',targetFields:{'name-target':['NAME']}}]}],
 }]},interactions:[{id:'suspend-title',name:'Nume suspendă titlul',enabled:true,triggerSectionId:'name-section',event:'before-play',actions:[{id:'suspend-action',kind:'suspend',sectionId:'section',delayMs:0,restoreOn:'auto-exit'}]}]}
 fs.writeFileSync(path.join(profile,'settings.json'),JSON.stringify({language:'ro',mosMappings:{version:2,activeProjectId:'qa',projects:[project]},liveBoardConnection:{mode:'simulation',host:'127.0.0.1',port:null,timeoutMs:5000},plasmaConnection:{baseUrl:'https://plasma.invalid'}}))
 const wrapper=path.join(profile,'launch.cjs')
 fs.writeFileSync(wrapper,`
  const {app}=require('electron');app.setPath('userData',__dirname)
  const {Server}=require('node:http');const listen=Server.prototype.listen
  Server.prototype.listen=function(port,host,...rest){if(port!==47835)return listen.apply(this,arguments);this.once('listening',()=>require('node:fs').writeFileSync(require('node:path').join(__dirname,'receiver-port'),String(this.address().port)));return listen.call(this,0,'127.0.0.1',...rest)}
  global.fetch=async(url,options)=>{
   if(url!=='https://plasma.invalid/api/lb-portal/onair/playlist')throw Error('Unexpected request')
   const body=JSON.parse(options.body)
   const day=new Date((body.from||body.date)+'T12:00:00Z');if(body.from)day.setUTCDate(day.getUTCDate()+4)
   const date=day.toISOString().slice(0,10)
   const edition={sourceTitle:'TELEJURNAL 1900',date,scheduled:true,playlistId:'edition',workAt:date+'T19:00:00+02:00'}
   if(body.action==='catalog-range')return Response.json({editions:[edition]})
   const groups=['Știrea întâi','Știrea a doua'].map((title,i)=>({id:'story-'+i,technicalTitle:title,items:[{id:'title',order:0,template:'TITLE',values:{Titlu:'Același text'}},{id:'name',order:1,template:'NAME',values:i?{Nume:'Persoană',Functie:'expert în securitate'}:{'Nume - Functia':'Persoană, expert în securitate'},snippet:'Primele șapte cuvinte ale acestei declarații aici'}]}))
   return Response.json({snapshot:{...edition,playlistTitle:edition.sourceTitle,updatedAt:new Date().toISOString(),groups}})
  }
  import(${JSON.stringify(pathToFileURL(path.join(root,'dist-electron/main/index.js')).href)})
 `)
 const env={...process.env,NODE_ENV:'development'};delete env.ELECTRON_RUN_AS_NODE;delete env.VITE_DEV_SERVER_URL
 const app=await _electron.launch({executablePath:require('electron'),args:[wrapper],cwd:root,env,timeout:20000})
 let page
 try{
  page=await app.firstWindow({timeout:15000})
  page.setDefaultTimeout(10000)
  page.on('dialog',dialog=>void dialog.accept())
  await page.locator('.edition-load').click()
  const stories=page.locator('.onair-story-list [role=tab]')
  await stories.nth(1).waitFor()
  await stories.nth(1).click()
  await page.waitForFunction(()=>document.activeElement?.getAttribute('data-onair-item-id')==='title')
  assert.equal(await page.locator('.onair-plasma-mos-item.is-onair').count(),0)
  await page.keyboard.press('Space')
  await page.locator('[data-onair-item-id="title"].is-onair').waitFor()
  await page.keyboard.press('Space')
  assert.equal(await page.locator('[data-onair-item-id="title"].is-onair').count(),1)
  await page.waitForTimeout(1050)
  await page.keyboard.press('Space')
  await page.locator('[data-onair-item-id="title"].is-onair').waitFor({state:'detached'})
  await page.locator('[data-onair-item-id="name"]').focus()
  await stories.nth(1).click()
  await page.waitForFunction(()=>document.activeElement?.getAttribute('data-onair-item-id')==='title')
  await stories.nth(0).click()
  await page.waitForFunction(()=>document.activeElement?.getAttribute('data-onair-item-id')==='title')
  await page.locator('.onair-plasma-mos-item .onair-playback').first().click()
  await page.locator('.onair-story-tab.has-onair-graphics').waitFor()
  await stories.nth(1).click()
  assert.equal(await stories.nth(0).evaluate(el=>el.classList.contains('has-onair-graphics')),true)
  assert.equal(await stories.nth(1).getAttribute('aria-selected'),'true')
  assert.equal(await stories.nth(1).evaluate(el=>el.classList.contains('has-onair-graphics')),false)
  assert.equal(await page.locator('.onair-plasma-mos-item.is-onair').count(),0)
  await page.waitForTimeout(1050)
  await page.locator('.onair-plasma-mos-item .onair-playback').first().click()
  await page.waitForFunction(()=>document.querySelectorAll('.onair-story-tab.has-onair-graphics').length===1&&document.querySelectorAll('.onair-story-tab')[1].classList.contains('has-onair-graphics'))
  await stories.nth(0).click()
  assert.equal(await page.locator('.onair-plasma-mos-item.is-onair').count(),0)
  await stories.nth(1).click()
  await page.waitForTimeout(1050)
  await page.locator('.onair-plasma-mos-item .onair-playback').first().click()
  await page.locator('.onair-story-tab.has-onair-graphics').waitFor({state:'detached'})
  const port=Number(fs.readFileSync(path.join(profile,'receiver-port'),'utf8'))
  const key=JSON.parse(fs.readFileSync(path.join(profile,'lb-portal-receiver.json'),'utf8')).accessKey
  const send=async(type,groupId)=>{
   const body=JSON.stringify({requestId:`qa-${type}-${groupId}`,source:'plasma.test',type,template:'TITLE',params:{Titlu:'Același text'},plasmaMosSource:{playlistId:'edition',groupId,itemId:'title'}})
   return new Promise((resolve,reject)=>{
    const request=require('node:http').request({hostname:'127.0.0.1',port,path:'/v1/requests',method:'POST',headers:{Host:'127.0.0.1:47835',Origin:'http://plasma.test',Authorization:`Bearer ${key}`,'Content-Type':'application/json'}},response=>{
     let data='';response.setEncoding('utf8');response.on('data',chunk=>data+=chunk);response.on('end',()=>{try{assert.equal(response.statusCode,200,data);resolve(JSON.parse(data))}catch(error){reject(error)}})
    });request.on('error',reject);request.end(body)
   })
  }
  assert.equal((await send('mos-play','story-0')).execution.status,'completed')
  await page.waitForFunction(()=>document.querySelectorAll('.onair-story-tab.has-onair-graphics').length===1&&document.querySelectorAll('.onair-story-tab')[0].classList.contains('has-onair-graphics'))
  assert.equal((await send('mos-resume','story-1')).execution.status,'blocked')
  assert.equal((await send('mos-play','story-1')).execution.status,'completed')
  await page.waitForFunction(()=>document.querySelectorAll('.onair-story-tab.has-onair-graphics').length===1&&document.querySelectorAll('.onair-story-tab')[1].classList.contains('has-onair-graphics'))
  assert.equal((await send('mos-resume','story-1')).execution.status,'completed')
  await page.locator('.onair-story-tab.has-onair-graphics').waitFor({state:'detached'})
  const readPlayback=()=>new Promise((resolve,reject)=>{
   const request=require('node:http').request({hostname:'127.0.0.1',port,path:'/v1/playback-state',headers:{Host:'127.0.0.1:47835',Origin:'http://plasma.test',Authorization:`Bearer ${key}`}},response=>{
    let data='';response.setEncoding('utf8');response.on('data',chunk=>data+=chunk);response.on('end',()=>{try{assert.equal(response.statusCode,200);resolve(JSON.parse(data).playback)}catch(error){reject(error)}})
   });request.on('error',reject);request.end()
  })
  await page.waitForTimeout(1050)
  await page.locator('.onair-plasma-mos-item .onair-playback').first().click()
  await page.locator('.onair-plasma-mos-item.is-onair').waitFor()
  const playback=await readPlayback()
  assert.equal(playback.identityVersion,1)
  assert.deepEqual(playback.sections.find(section=>section.state==='ON_SINGLE').plasmaMosSource,{playlistId:'edition',groupId:'story-1',itemId:'title'})
  await page.waitForTimeout(1050)
  await page.locator('.onair-plasma-mos-item .onair-playback').first().click()
  await page.locator('.onair-story-tab.has-onair-graphics').waitFor({state:'detached'})
  assert.equal((await readPlayback()).sections.some(section=>section.plasmaMosSource),false)
  const checkPerson=async()=>{
   const person=page.locator('[data-onair-item-id="name"]')
   assert.equal(await person.locator('.onair-plasma-person-copy > strong').innerText(),'Persoană, expert în securitate')
   assert.equal(await person.locator('.onair-plasma-role').count(),0)
   const visible=await person.evaluate(el=>{
    const copy=el.querySelector('.onair-item-copy'),label=copy.querySelector('strong'),snippet=copy.querySelector('.onair-speech-snippet')
    const box=el.getBoundingClientRect(),a=label.getBoundingClientRect(),b=snippet.getBoundingClientRect()
    return a.bottom<=b.top&&b.bottom<=box.bottom&&a.top>=box.top&&copy.scrollHeight<=copy.clientHeight
   })
   assert.equal(visible,true,'Person label and speech excerpt must fit inside the row')
  }
  await checkPerson()
  await stories.nth(0).click()
  await checkPerson()
  await stories.nth(1).click()
  await page.waitForTimeout(1050)
  await page.locator('[data-onair-item-id="title"] .onair-playback').click()
  await page.locator('[data-onair-item-id="title"].is-onair').waitFor()
  await page.locator('[data-onair-item-id="name"] .onair-playback').click()
  const suspended=page.locator('[data-onair-item-id="title"].is-suspended')
  await suspended.waitFor()
  assert.equal(await suspended.locator('.onair-suspended-badge').innerText(),'SUSPENDAT')
  await stories.nth(0).click()
  assert.equal(await page.locator('.onair-plasma-mos-item.is-suspended').count(),0)
  await stories.nth(1).click()
  await page.locator('[data-onair-item-id="title"].is-onair').waitFor({timeout:10000})
  assert.equal(await page.locator('.onair-plasma-mos-item.is-suspended').count(),0)
  console.log('Electron story on-air QA passed')
 }catch(error){if(page)console.error((await page.locator('body').innerText().catch(()=>'' )).slice(0,1600));throw error}
 finally{await app.evaluate(({app})=>app.exit(0)).catch(()=>{})}
}
main().catch(error=>{console.error(error);process.exitCode=1})
