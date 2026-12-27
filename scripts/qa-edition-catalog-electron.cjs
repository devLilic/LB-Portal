// Verify catalog refresh in the Electron renderer with an isolated profile.
const { _electron } = require('playwright')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')

async function main() {
  const root = path.resolve(__dirname, '..')
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-edition-'))
  const projects = [
    { id:'qa-csv', name:'CSV', kind:'standalone', mode:'csv', onAirCsv:{format:'pa-csv',folderPath:profile}, mappings:{version:1,sections:[]} },
    { id:'qa-plasma', name:'Telejurnal', kind:'standalone', mode:'plasma', plasmaPlaylistTitles:['TELEJURNAL 1300','TELEJURNAL 1900'], mappings:{version:1,sections:[]} },
  ]
  fs.writeFileSync(path.join(profile,'settings.json'), JSON.stringify({
    language:'ro', mosMappings:{version:2,activeProjectId:'qa-csv',projects},
    liveBoardConnection:{mode:'simulation',host:'127.0.0.1',port:null,timeoutMs:5000},
    plasmaConnection:{baseUrl:'https://plasma.invalid'},
  }))
  const wrapper = path.join(profile,'launch.cjs')
  const entry = pathToFileURL(path.join(root,'dist-electron/main/index.js')).href
  fs.writeFileSync(wrapper, `
    const {app}=require('electron'); app.setPath('userData',__dirname)
    const {Server}=require('node:http'); const listen=Server.prototype.listen
    Server.prototype.listen=function(port,host,...rest){return port===47835?listen.call(this,0,'127.0.0.1',...rest):listen.apply(this,arguments)}
    let catalogs=0
    global.fetch=async(url,options)=>{
      if(url!=='https://plasma.invalid/api/lb-portal/onair/playlist')throw Error('Unexpected request')
      const body=JSON.parse(options.body)
      if(body.action!=='catalog-range')throw Error('Unexpected action')
      catalogs++
      const day=new Date(body.from+'T12:00:00Z');day.setUTCDate(day.getUTCDate()+4)
      const date=day.toISOString().slice(0,10)
      const editions=['1300','1900'].map((time,i)=>({sourceTitle:'TELEJURNAL '+time,date,scheduled:true,playlistId:String(i+1),workAt:date+'T'+time.slice(0,2)+':00:00+02:00'}))
      if(catalogs===2)await new Promise(resolve=>{globalThis.releaseCatalog=resolve})
      if(catalogs===3)return Response.json({}, {status:503})
      return Response.json({editions})
    }
    import(${JSON.stringify(entry)})
  `)
  const env={...process.env,NODE_ENV:'development'}
  delete env.ELECTRON_RUN_AS_NODE
  delete env.VITE_DEV_SERVER_URL
  const app=await _electron.launch({executablePath:require('electron'),args:[wrapper],cwd:root,env,timeout:20000})
  try {
    const page=await app.firstWindow({timeout:15000})
    await page.locator('.onair-operator-toggle').click()
    await page.locator('.onair-project-picker select').selectOption('qa-plasma')
    await page.keyboard.press('Escape')
    const picker=page.locator('.edition-bar select')
    const refresh=page.locator('.edition-catalog')
    await page.waitForFunction(()=>document.querySelectorAll('.edition-bar option').length===2)
    const width=()=>picker.evaluate(el=>el.getBoundingClientRect().width)
    const initialWidth=await width()
    const initialLabel=await picker.locator('option:checked').innerText()
    await refresh.click()
    await page.waitForFunction(()=>document.querySelector('.edition-catalog')?.getAttribute('aria-busy')==='true')
    await app.evaluate(()=>new Promise(resolve=>{const check=()=>globalThis.releaseCatalog?resolve():setTimeout(check,20);check()}))
    assert.equal(await width(),initialWidth)
    assert.equal(await picker.locator('option:checked').innerText(),initialLabel)
    await picker.selectOption({index:(await picker.locator('option:checked').evaluate(el=>el.index))===0?1:0})
    const chosen=await picker.inputValue()
    await app.evaluate(()=>globalThis.releaseCatalog())
    await page.waitForFunction(()=>document.querySelector('.edition-catalog')?.getAttribute('aria-busy')==='false')
    assert.equal(await picker.inputValue(),chosen)
    assert.equal(await width(),initialWidth)
    await refresh.click()
    await page.locator('.edition-catalog-warning').waitFor()
    assert.equal(await picker.inputValue(),chosen)
    assert.equal(await width(),initialWidth)
    console.log('Electron catalog refresh QA passed')
  } finally {
    await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
  }
}
main().catch(error=>{console.error(error);process.exitCode=1})
