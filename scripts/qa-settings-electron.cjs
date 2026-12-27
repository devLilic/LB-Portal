// Runs the compiled Electron app with disposable settings and a loopback-only receiver.
const { _electron } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
const root = path.resolve(__dirname,'..')
const profile = fs.mkdtempSync(path.join(os.tmpdir(),'lb-settings-'))
const screenshotDir = path.join(root,'node_modules','.cache','settings-electron')
fs.mkdirSync(screenshotDir,{recursive:true})
const projectIds = { telejurnal: 'builtin-telejurnal', retrospectiva: 'builtin-retrospectiva' }
const projects = {
  version: 2,
  activeProjectId: projectIds.retrospectiva,
  projects: [
    {
      id: projectIds.telejurnal,
      name: 'Punctul pe azi',
      kind: 'standalone', mode: 'csv', onAirCsv: {format: 'pa-csv', folderPath: profile},
      onAirMappings: ['PA_01_Titlu','PA_02_Breaking'].map((sourceTemplate,i)=>({id:'map-'+i,kind:'titles',sourceTemplate,sectionId:'qa-telejurnal',fields:[{id:'field-'+i,sourceField:'Titlu',targetFields:{'qa-news-a':['Title','Title_M'],'qa-news-b':['Title','Title_M']}}]})),
      mappings: { version: 1, sections: [{
        id: 'qa-telejurnal', name: 'Știri', csvSource:{kind:'titles',fileName:'PA_titles.csv',columns:{Nr:'Nr',Titlu:'Titlu',Supratitlu:'Supratitlu',Template:'Template'}}, targets: [{ id: 'qa-news-a', template: 'QA_NEWS_A' },{id:'qa-news-b',template:'QA_NEWS_B'}],
        resumePlayDelayMs: 100, dataPropagationDelayMs: 250,
        sources: [{ id: 'qa-news-source', template: 'QA_NEWS', exitMode: 'manual-resume', durationSeconds: 6, fields: [{ id: 'qa-news-field', param: 'Title', targetFields: { 'qa-news-a': 'TITLE', 'qa-news-b': 'TITLE' } }] }],
      }] },
    },
    {
      id: projectIds.retrospectiva,
      name: 'Telejurnal',
      kind: 'standalone', mode: 'plasma', plasmaPlaylistTitle: 'TELEJURNAL WEEKEND TVRM 1900',
      mappings: { version: 1, sections: [
        {
          id: 'qa-titlu', name: 'Titluri', targets: [{ id: 'qa-titlu-a', template: 'QA_TITLE_A' }, { id: 'qa-titlu-b', template: 'QA_TITLE_B' }],
          resumePlayDelayMs: 100, dataPropagationDelayMs: 250,
          sources: [{ id: 'qa-title-source', template: 'QA_TITLE', exitMode: 'manual-resume', durationSeconds: 6, fields: ['Titlu','Titlu_M','Supratitlu','Supratitlu_M'].map((key,index)=>({id:'qa-title-field-'+index,param:key.replace('_M',''),targetFields:{'qa-titlu-a':key,'qa-titlu-b':key}})) }],
        },
        {
          id: 'qa-nume', name: 'Nume', targets: [{ id: 'qa-nume-a', template: 'QA_NAME_A' }],
          resumePlayDelayMs: 100, dataPropagationDelayMs: 250,
          sources: [{ id: 'qa-name-source', template: 'QA_NAME', exitMode: 'template-duration', durationSeconds: 6, fields: [{ id: 'qa-name-field', param: 'Name', targetFields: { 'qa-nume-a': 'NAME' } }] }],
        },
      ] },
      interactions: [{
        id: 'qa-name-rule', name: 'Nume: suspendă Titlurile', enabled: true,
        triggerSectionId: 'qa-nume', event: 'before-play',
        actions: [{ id: 'qa-suspend-title', kind: 'suspend', sectionId: 'qa-titlu', delayMs: 0, restoreOn: 'auto-exit' }],
      }],
    },
  ],
}


async function main(){
  fs.writeFileSync(path.join(profile,'PA_titles.csv'),'Nr;Titlu;Supratitlu;Template\r\n1;Test;Test;PA_01_Titlu\r\n')
  fs.writeFileSync(path.join(profile,'settings.json'),JSON.stringify({
    language:'ro',mosMappings:projects,liveBoardConnection:{mode:'simulation',host:'127.0.0.1',port:null,timeoutMs:5000},
    plasmaConnection:{baseUrl:'https://plasma.invalid'}
  }))
  const wrapper=path.join(profile,'launch.cjs')
  const entry=pathToFileURL(path.join(root,'dist-electron/main/index.js')).href
  fs.writeFileSync(wrapper,`
    const {app}=require('electron')
    app.setPath('userData',__dirname)
    const {Server}=require('node:http')
    const listen=Server.prototype.listen
    Server.prototype.listen=function(port,host,...rest){
      if(port===47835) return listen.call(this,0,'127.0.0.1',...rest)
      return listen.apply(this,arguments)
    }
    global.fetch=async(url,options)=>{
      if(url!=='https://plasma.invalid/api/lb-portal/onair/playlist')throw Error('Unexpected request')
      const body=JSON.parse(options.body)
      const editions=['TELEJURNAL 1300','TELEJURNAL 1900','TELEJURNAL WEEKEND TVRM 1900'].map((sourceTitle,n)=>({
        sourceTitle,date:body.date,scheduled:n<2,playlistId:String(n+1),
        workAt:body.date+'T'+(n===0?'13':'19')+':00:00+02:00',updatedAt:body.date+'T10:0'+n+':00Z'
      }))
      if(body.action==='catalog')return Response.json({editions})
      const row=editions.find(r=>r.playlistId===body.playlistId&&r.sourceTitle===body.sourceTitle)
      if(!row)return Response.json({}, {status:404})
      const groups=Array.from({length:40},(_,i)=>({
        id:'story-'+i,technicalTitle:['MD ALEGERI GĂGĂUZIA','MD INUNDAȚII','RO UPDATE ȘTIRI EXTERNE','MD TRANSPORT PUBLIC'][i%4]+' · '+(i+1),
        items:i===1?[]:[{id:'title',order:0,template:'QA_TITLE',values:{Supratitlu:'ALEGERI ÎN GĂGĂUZIA',Titlu:'Locuitorii din autonomia găgăuză își aleg bașcanul și deputații'}},
          ...Array.from({length:12},(_,j)=>({id:'person-'+j,order:j+1,template:'QA_NAME',values:{'Nume - Functia':(j%2?'ANA POPESCU':'ION MUNTEANU')+', corespondent, TVR Moldova'}}))]
      }))
      return Response.json({snapshot:{...row,playlistTitle:row.sourceTitle,groups}})
    }
    import(${JSON.stringify(entry)})
  `)
  const env={...process.env,NODE_ENV:'development'}
  delete env.ELECTRON_RUN_AS_NODE
  delete env.VITE_DEV_SERVER_URL
  const app=await _electron.launch({executablePath:require('electron'),args:[wrapper],cwd:root,env,timeout:18000})
  try{
    const page=await app.firstWindow({timeout:12000})
    page.setDefaultTimeout(5000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    const resize=async(width,height)=>{
      await app.evaluate(({BrowserWindow},[w,h])=>{
        const win=BrowserWindow.getAllWindows()[0]
        win.unmaximize()
        win.setMinimumSize(480,400)
        win.setContentSize(w,h)
      },[width,height])
      await page.waitForTimeout(300)
      console.log('Electron viewport',await page.evaluate(()=>[innerWidth,innerHeight]))
    }
    await page.locator('.onair-operator-toggle').click()
    await page.locator('.onair-project-picker select').selectOption(projectIds.retrospectiva)
    await page.keyboard.press('Escape')
    const picker=page.locator('.edition-bar select')
    await page.waitForFunction(()=>document.querySelectorAll('.edition-bar option').length===4)
    const loadEdition=async index=>{
      await picker.selectOption({index})
      await page.locator('.edition-load').click()
      await page.locator('.edition-loaded b').filter({hasText:'#'+index}).waitFor()
    }
    await loadEdition(2)
    await loadEdition(1)
    await picker.selectOption({index:2})
    await page.locator('.onair-refresh').click()
    await page.waitForTimeout(3150)
    assert.match(await page.locator('.edition-loaded b').innerText(),/1300/)
    await picker.selectOption({index:1})
    const stories=page.locator('.onair-story-list [role=tab]')
    assert.equal(await stories.count(),40)
    await stories.first().focus()
    await page.keyboard.press('ArrowDown')
    assert.equal(await stories.nth(1).getAttribute('aria-selected'),'true')
    await page.keyboard.press('Home')
    assert.equal(await page.locator('.onair-plasma-person-copy strong').first().innerText(),'ION MUNTEANU')
    assert.equal(await page.locator('.onair-plasma-role').first().innerText(),'corespondent, TVR Moldova')
    for(const width of [1920,1280,640]){
      await resize(width,width===1920?1080:900)
      const sizes=await page.locator('.onair-story-list').evaluate(el=>[el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight])
      console.log('Story list overflow',sizes)
      await page.screenshot({path:path.join(screenshotDir,'stories-'+width+'.png')})
      assert.ok(sizes[0]<=1&&sizes[1]>0)
    }
    await resize(1280,900)
    await page.getByRole('button',{name:'Setări'}).click()
    await page.locator('.settings-project-panel').waitFor()
    const mode = page.locator('.settings-project-row').nth(1).locator('select')
    const projectSelect = page.getByLabel('Proiect editat')
    const folder = page.getByLabel('Folder CSV', {exact:true})
    const playlist = page.locator('.edition-configure')
    assert.equal(await folder.count(),0)
    await mode.selectOption('csv')
    await folder.fill(profile)
    await mode.selectOption('plasma')
    await playlist.click()
    assert.equal(await page.locator('.edition-setting-row').count(),3)
    assert.equal(await page.locator('.edition-setting-row').last().locator('input').last().inputValue(),'TELEJURNAL WEEKEND TVRM 1900')
    await page.keyboard.press('Escape')
    await mode.selectOption('csv')
    assert.equal(await folder.inputValue(),profile)
    await page.getByRole('button',{name:'OnAir',exact:true}).click()
    await page.locator('.mos-dialog .danger').click()
    await page.getByRole('button',{name:'Setări'}).click()
    const checkLayout = async (view,width) => {
      const size = await page.locator('.mos-settings').evaluate(el=>({
        excess: el.scrollWidth-el.clientWidth, vertical: el.scrollHeight-el.clientHeight,
        bottom: el.querySelector('.mos-footer').getBoundingClientRect().bottom,
        height: innerHeight,
        overlap: document.querySelector('.update-check-button')?.getBoundingClientRect().bottom > el.querySelector('.mos-footer button').getBoundingClientRect().top
      }))
      console.log(view,width,size)
      if(width===1920 && view==='plasma') assert.equal(size.vertical,0)
      assert.ok(!size.overlap && size.excess<=1 && size.bottom<=size.height+1, JSON.stringify(size))
      await page.screenshot({path:path.join(screenshotDir,view+'-'+width+'.png')})
    }
    for(const width of [1920,1280,640]){
      await resize(width,width===1920?1080:900)
      await page.locator('.settings-top-nav button').nth(1).click()
      await checkLayout('connections',width)
      await page.locator('.settings-top-nav button').first().click()
      await projectSelect.selectOption(projectIds.telejurnal)
      await page.locator('.mos-editor-tabs button').first().click()
      await page.locator('.mos-csv-column-grid').waitFor()
      await checkLayout('csv',width)
      await page.locator('.mos-editor-tabs button').nth(2).click()
      await page.locator('.onair-mapping-choice').nth(1).click()
      assert.equal(await page.locator('.onair-mapping-card').count(),1)
      assert.match(await page.locator('.onair-mapping-card header').innerText(),/PA_02_Breaking/)
      const row=page.locator('.onair-field-row').first()
      assert.equal(await row.locator('textarea').count(),2)
      await row.locator('select').nth(1).selectOption('Supratitlu')
      await row.locator('input').waitFor()
      await checkLayout('mapping',width)
      await row.locator('select').nth(1).selectOption('')
      assert.equal(await row.locator('input').count(),0)
      await projectSelect.selectOption(projectIds.retrospectiva)
      await page.locator('.mos-editor-tabs button').first().click()
      await checkLayout('plasma',width)
    }

    await resize(1280,850)
    await page.locator('.mos-editor-tabs button').nth(1).click()
    const toggle=page.locator('.mos-rule-summary-toggle').first()
    await toggle.click()
    assert.equal(await toggle.getAttribute('aria-expanded'),'false')
    await toggle.press('Enter')
    assert.equal(await toggle.getAttribute('aria-expanded'),'true')
    await checkLayout('rules',1280)
    const ruleName=page.locator('.mos-interaction-grid input').first()
    const originalName=await ruleName.inputValue()
    await ruleName.fill('')
    await page.locator('.mos-editor-tabs .mos-tab-error-count').waitFor()
    assert.equal(await toggle.getAttribute('aria-expanded'),'true')
    await ruleName.fill(originalName)
    assert.equal(await page.locator('.mos-tab-error-count').count(),0)
    await page.locator('.mos-editor-tabs button').last().click()
    await checkLayout('static',1280)
    await page.getByRole('button',{name:'Duplică proiectul'}).click()
    await page.getByLabel('Numele proiectului').fill('QA Copie independentă')
    await page.locator('.mos-footer button').click()
    await page.locator('.mos-footer.is-saved').waitFor()
    const saved=await page.evaluate(()=>window.settingsApi.getMosProjects())
    assert.equal(saved.activeProjectId,projects.activeProjectId)
    assert.ok(saved.projects.some(item=>item.name==='QA Copie independentă'))
    assert.deepEqual(errors,[])
    console.log('Electron settings QA passed')
  }catch(e){
    const page=app.windows()[0]
    if(page)console.error((await page.locator('body').innerText()).slice(0,1300))
    throw e
  }finally{
    await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
