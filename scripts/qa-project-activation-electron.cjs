// Verify loading the selected MOS edition before activating its project.
const { _electron }=require('playwright')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')

async function main(){
 const root=path.resolve(__dirname,'..')
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'lb-activation-'))
 const projects=[
  {id:'csv',name:'CSV',kind:'standalone',mode:'csv',onAirCsv:{format:'pa-csv',folderPath:profile},mappings:{version:1,sections:[]}},
  {id:'tv',name:'Telejurnal',kind:'standalone',mode:'plasma',plasmaPlaylistTitles:['TELEJURNAL 1300','TELEJURNAL 1900'],mappings:{version:1,sections:[]}},
 ]
 fs.writeFileSync(path.join(profile,'settings.json'),JSON.stringify({language:'ro',mosMappings:{version:2,activeProjectId:'csv',projects},liveBoardConnection:{mode:'simulation',host:'127.0.0.1',port:null,timeoutMs:5000},plasmaConnection:{baseUrl:'https://plasma.invalid'}}))
 const wrapper=path.join(profile,'launch.cjs')
 fs.writeFileSync(wrapper,`
  const {app}=require('electron');app.setPath('userData',__dirname)
  const {Server}=require('node:http');const listen=Server.prototype.listen
  Server.prototype.listen=function(port,host,...rest){return port===47835?listen.call(this,0,'127.0.0.1',...rest):listen.apply(this,arguments)}
  let attempts=0
  global.fetch=async(url,options)=>{
   if(url!=='https://plasma.invalid/api/lb-portal/onair/playlist')throw Error('Unexpected URL')
   const body=JSON.parse(options.body)
   if(body.action==='catalog-range'){
    const day=new Date(body.from+'T12:00:00Z');day.setUTCDate(day.getUTCDate()+3)
    const date=day.toISOString().slice(0,10)
    if(!globalThis.catalogReleased)await new Promise(resolve=>{globalThis.releaseCatalog=()=>{globalThis.catalogReleased=true;resolve()}})
    return Response.json({editions:['1300','1900'].map((time,i)=>({sourceTitle:'TELEJURNAL '+time,date,scheduled:true,playlistId:String(i+1),workAt:new Date(Date.now()+(i?3600000:-3600000)).toISOString()}))})
   }
   globalThis.lastSelection=body
   attempts++
   if(attempts===1)return Response.json({}, {status:503})
   await new Promise(resolve=>{globalThis.releaseLoad=resolve})
   return Response.json({snapshot:{playlistId:body.playlistId,sourceTitle:body.sourceTitle,date:body.date,workAt:body.date+'T19:00:00+02:00',playlistTitle:body.sourceTitle,updatedAt:new Date().toISOString(),groups:[]}})
  }
  import(${JSON.stringify(pathToFileURL(path.join(root,'dist-electron/main/index.js')).href)})
 `)
 const env={...process.env,NODE_ENV:'development'};delete env.ELECTRON_RUN_AS_NODE;delete env.VITE_DEV_SERVER_URL
 const app=await _electron.launch({executablePath:require('electron'),args:[wrapper],cwd:root,env,timeout:20000})
 try{
  const page=await app.firstWindow({timeout:15000})
  await page.locator('.onair-operator-toggle').click()
  await page.locator('.onair-project-picker select').selectOption('tv')
  const picker=page.locator('.edition-bar select')
  const activate=page.locator('.onair-activate-project')
  const active=()=>page.evaluate(async()=> (await window.liveBoardApi.getSnapshot()).activeProject.id)
  await app.evaluate(()=>new Promise(resolve=>{const check=()=>globalThis.releaseCatalog?resolve():setTimeout(check,20);check()}))
  // The operator activates while the catalog is still loading, without selecting an edition.
  await activate.click()
  assert.equal(await activate.getAttribute('aria-busy'),'true')
  assert.equal(await active(),'csv')
  await app.evaluate(()=>globalThis.releaseCatalog())
  await page.locator('.onair-project-notice.is-error').waitFor()
  assert.equal(await active(),'csv')
  assert.equal(await app.evaluate(()=>globalThis.lastSelection.sourceTitle),'TELEJURNAL 1900')
  await activate.click()
  await page.waitForFunction(()=>document.querySelector('.onair-activate-project')?.getAttribute('aria-busy')==='true')
  await app.evaluate(()=>new Promise(resolve=>{const check=()=>globalThis.releaseLoad?resolve():setTimeout(check,20);check()}))
  assert.equal(await active(),'csv')
  assert.equal(await activate.isDisabled(),true)
  assert.equal(await app.evaluate(()=>globalThis.lastSelection.sourceTitle),'TELEJURNAL 1900')
  await app.evaluate(()=>globalThis.releaseLoad())
  await page.waitForFunction(async()=> (await window.liveBoardApi.getSnapshot()).activeProject.id==='tv')
  await page.waitForFunction(()=>document.querySelector('.onair-activate-project')?.getAttribute('aria-busy')==='false')
  assert.match(await page.locator('.edition-loaded').innerText(),/1900/)
  assert.match(await picker.locator('option:checked').innerText(),/19:00/)
  console.log('Electron project activation QA passed')
 }finally{await app.evaluate(({app})=>app.exit(0)).catch(()=>{})}
}
main().catch(error=>{console.error(error);process.exitCode=1})
