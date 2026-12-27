const assert = require('node:assert/strict')
const { chromium } = require('@playwright/test')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')

const outputDir = process.env.LB_PORTAL_QA_OUTPUT || path.resolve('node_modules/.cache/onair-qa')
const staticRoot = path.resolve('dist')
let qaServer = null
let qaBrowser = null
const projectOne = { id: 'qa-one', name: 'Telejurnal', kind: 'telejurnal', folderPath: 'C:\\exports\\telejurnal' }
const projectTwo = { id: 'qa-two', name: 'Retrospectiva săptămânii', kind: 'retrospectiva', folderPath: 'C:\\exports\\retrospectiva' }
const projectThree = { id: 'qa-sport', name: 'Sport', kind: 'standalone', folderPath: null }
const snapshot = (project, groupName, loadedAt) => ({
  projectId: project.id,
  folderPath: project.folderPath,
  loadedAt,
  groups: [{
    id: `${project.id}-group`,
    name: groupName,
    kind: 'invited',
    titles: [{
      id: `${project.id}-title`,
      source: { file: 'Titles.csv', record: 3, line: 4 },
      nr: '05',
      title: 'Un titlu de test suficient de lung pentru a verifica împachetarea cuvintelor la lățimi diferite\nLinie secundară păstrată',
      supratitle: 'ULTIMA ORĂ',
      template: '05_Titlu_Ultima_Ora',
    }, {
      id: `${project.id}-title-2`,
      source: { file: 'Titles.csv', record: 4, line: 5 },
      nr: '06',
      title: 'Al doilea titlu',
      supratitle: '',
      template: '05_Titlu_Ultima_Ora',
      }, ...Array.from({ length: 18 }, (_, index) => ({
        id: `${project.id}-long-title-${index + 1}`,
        source: { file: 'Titles.csv', record: index + 5, line: index + 6 },
        nr: String(index + 7),
        title: `Titlu lung QA ${index + 1} pentru verificarea capătului listei`,
        supratitle: '',
        template: '05_Titlu_Ultima_Ora',
      }))],
    persons: [{
      id: `${project.id}-person`,
      source: { file: 'Persons.csv', record: 2, line: 3 },
      name: 'Nume invitat cu text lung pentru verificarea împachetării',
      role: 'Analist invitat',
      template: '05_Titlu_Ultima_Ora',
    }],
    locations: [
      { id: `${project.id}-location`, source: { file: 'Locations.csv', record: 2, line: 3 }, template: '', location: 'Chișinău\nRepublica Moldova' },
      { id: `${project.id}-location-csv-template`, source: { file: 'Locations.csv', record: 3, line: 4 }, template: '05_Titlu_Ultima_Ora', location: 'Bălți' },
    ],
    phones: [{ id: `${project.id}-phone`, source: { file: 'Phones.csv', record: 2, line: 3 }, template: '   ', name: 'Intervenție telefonică', role: 'Reporter', imagePath: 'C:\\assets\\phone\\reporter image.png' }],
    waitTitleLocations: [],
  }, {
    id: `${project.id}-beta`, name: 'Beta 7 - Subiecte ale zilei', kind: 'beta',
    titles: [{ id: `${project.id}-beta-title`, source: { file: 'Titles.csv', record: 5, line: 6 }, nr: '07', title: 'Titlu din grupul Beta', supratitle: '', template: '' }],
    persons: [], locations: [], phones: [], waitTitleLocations: [],
  }],
})

const mosProject = (projectId, targetTemplate, mode = 'csv') => ({
  id: projectId, name: projectId, kind: 'standalone', mode,
  ...(mode === 'csv' ? { onAirCsv: { format: 'pa-csv', folderPath: projectId === projectOne.id ? projectOne.folderPath : projectTwo.folderPath } } : { plasmaPlaylistTitle: 'SPORT 19:42-19:52' }),
  mappings: { version: 1, sections: [{ id: 'qa-section', name: 'QA OnAir section', targets: [{ id: 'qa-target', template: targetTemplate }], resumePlayDelayMs: 0, sources: [] }] },
  onAirMappings: [
    { id: 'qa-map-title', kind: 'titles', sourceTemplate: '05_Titlu_Ultima_Ora', sectionId: 'qa-section', fields: [
      { id: 'qa-field-title', sourceField: 'Titlu', targetFields: { 'qa-target': ['F_TEXT'] } },
      { id: 'qa-field-super', sourceField: 'Supratitlu', targetFields: { 'qa-target': ['F_SUPRA'] } },
    ] },
    { id: 'qa-map-person', kind: 'persons', sourceTemplate: '05_Titlu_Ultima_Ora', sectionId: 'qa-section', fields: [
      { id: 'qa-field-name', sourceField: 'Nume', targetFields: { 'qa-target': ['F_NAME'] } },
      { id: 'qa-field-role', sourceField: 'Functie', targetFields: { 'qa-target': ['F_ROLE'] } },
    ] },
    { id: 'qa-map-location-csv', kind: 'locations', sourceTemplate: '05_Titlu_Ultima_Ora', sectionId: 'qa-section', fields: [
      { id: 'qa-field-location', sourceField: 'Locatie', targetFields: { 'qa-target': ['F_LOCATION'] } },
    ] },
  ],
})

async function main() {
  fs.mkdirSync(outputDir, { recursive: true })
  const tempDir = path.join(outputDir, 'tmp')
  fs.mkdirSync(tempDir, { recursive: true })
  process.env.TMP = tempDir
  process.env.TEMP = tempDir
  qaServer = http.createServer((request, response) => {
    let requestPath
    try { requestPath = decodeURIComponent(new URL(request.url || '/', 'http://localhost').pathname) }
    catch { response.writeHead(400).end(); return }
    let target = path.resolve(staticRoot, `.${requestPath}`)
    if (target !== staticRoot && !target.startsWith(`${staticRoot}${path.sep}`)) { response.writeHead(403).end(); return }
    if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) target = path.join(staticRoot, 'index.html')
    if (!fs.existsSync(target)) { response.writeHead(404).end('Renderer build not found. Run the production renderer build first.'); return }
    const contentType = ({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff': 'font/woff', '.woff2': 'font/woff2' })[path.extname(target)] || 'application/octet-stream'
    response.writeHead(200, { 'content-type': contentType })
    fs.createReadStream(target).pipe(response)
  })
  await new Promise((resolve, reject) => {
    qaServer.once('error', reject)
    qaServer.listen(Number(process.env.LB_PORTAL_QA_PORT || 7788), '127.0.0.1', resolve)
  })
  const address = qaServer.address()
  const baseUrl = process.env.LB_PORTAL_QA_URL || `http://127.0.0.1:${address.port}`
  qaBrowser = await chromium.launch({ headless: true, channel: process.env.LB_PORTAL_QA_BROWSER_CHANNEL || 'msedge' })
  const page = await qaBrowser.newPage({ viewport: { width: 1280, height: 900 } })
  await page.addInitScript(({ first, second, third, firstSnapshot, secondSnapshot, thirdSnapshot, firstSettings, secondSettings, thirdSettings }) => {
    const config = {
      environment: 'development', appName: 'LB-Portal',
      features: { i18n: true, autoUpdate: false, appProtection: false, licensing: false, database: false, logging: true },
      i18n: { enabled: true, defaultLanguage: 'en', supportedLanguages: ['en', 'ro', 'ru'], namespaces: ['common', 'settings', 'updater', 'errors', 'onair'] },
    }
    window.appApi = { getConfig: () => config }
    window.i18nApi = { getCurrentLanguage: async () => ({ language: 'en' }) }
    window.settingsApi = { getMosProjects: async () => ({ version: 2, activeProjectId: first.id, projects: [firstSettings, secondSettings, thirdSettings] }) }
    window.lbPortalApi = {
      getInfo: async () => ({ status: 'online', urls: [], accessKey: 'qa-key' }),
      getRequests: async () => [],
      onRequestReceived: () => () => {},
      onRequestUpdated: () => () => {},
      clearRequests: async () => undefined,
    }
    window.__activeRuntimeProject = first
    const runtimeSnapshot = () => ({
      activeProject: { id: window.__activeRuntimeProject.id, name: window.__activeRuntimeProject.name, kind: window.__activeRuntimeProject.kind },
      projects: [first, second, third], connection: { mode: 'simulation', status: 'simulated' },
      sections: window.__shortcutFixture ? [{ sectionId: 'qa-section', state: 'OFF', busy: false, buffers: [] }] : [], operations: [],
    })
    window.liveBoardApi = {
      onSnapshot: () => () => {},
      getSnapshot: async () => runtimeSnapshot(),
      stopAllProjectSections: async id => {
        window.__onAirCalls.stopAll = id
        return { snapshot: runtimeSnapshot(), stopped: 1, failedSectionIds: [] }
      },
      setActiveProject: async id => {
        window.__onAirCalls.activeProjectChanges++
        window.__onAirCalls.order.push('activate')
        const project = [first, second, third].find(item => item.id === id)
        if (!project) return { ok: false, error: { code: 'LIVEBOARD_PROJECT_NOT_FOUND', sectionNames: [] } }
        window.__activeRuntimeProject = project
        return { ok: true, value: runtimeSnapshot() }
      },
    }
    window.__onAirCalls = { listProjects: 0, snapshots: [], refresh: 0, plasmaRefresh: 0, activeProjectChanges: 0, order: [] }
    window.__releaseFirstSnapshot = null
    window.__busyResponseOnce = false
    window.__busyResponsesRemaining = 0
    window.onAirApi = {
      listProjects: async () => { window.__onAirCalls.listProjects++; return [first, second, third] },
      chooseFolder: async () => null,
      getSnapshot: async (id) => {
        window.__onAirCalls.snapshots.push(id)
        if (id === third.id) return { projectId: id, folderPath: null, snapshot: window.__thirdSnapshot, error: null, busy: false }
        if (id === first.id) return new Promise(resolve => { window.__releaseFirstSnapshot = () => resolve({ projectId: id, folderPath: first.folderPath, snapshot: window.__firstSnapshot, error: null, busy: false }) })
        if (id === second.id && window.__busyResponsesRemaining > 0) {
          window.__busyResponsesRemaining--
          return { projectId: id, folderPath: second.folderPath, snapshot: window.__secondSnapshot, error: null, busy: true }
        }
        return { projectId: id, folderPath: second.folderPath, snapshot: window.__secondSnapshot, error: null, busy: false }
      },
      refresh: async (id) => {
        window.__onAirCalls.refresh++
        window.__onAirCalls.order.push('csv-refresh')
        if (window.__shortcutFixture) {
          if (window.__shortcutFail) return { projectId: id, folderPath: second.folderPath, snapshot: window.__secondSnapshot, error: { code: 'READ_FAILED' }, busy: false }
          const snapshot = structuredClone(window.__secondSnapshot)
          snapshot.loadedAt = new Date().toISOString()
          for (const nr of ['1', '2', '3', '10', '14', '20', '30']) {
            snapshot.groups[1].titles.push({ ...snapshot.groups[1].titles[0], id: 'number-' + nr, nr })
          }
          snapshot.groups[1].titles.push({ id: 'new-last-title', source: { file: 'Titles.csv', record: 99, line: 100 }, nr: '99', title: 'Titlu nou QA', supratitle: '', template: '05_Titlu_Ultima_Ora' })
          return { projectId: id, folderPath: second.folderPath, snapshot, error: null, busy: false }
        }
        return window.__onAirCalls.refresh === 1
          ? { projectId: id, folderPath: second.folderPath, snapshot: { ...window.__secondSnapshot, loadedAt: '2026-10-21T12:05:00.000Z' }, error: null, busy: false }
          : window.__onAirCalls.refresh === 2
          ? { projectId: id, folderPath: second.folderPath, snapshot: null, error: { code: 'SOURCE_CHANGED' }, busy: false }
          : { projectId: id, folderPath: second.folderPath, snapshot: null, error: { code: 'INVALID_CSV', file: 'Titles.csv', record: 3, detail: 'Quoted header is missing' }, busy: false }
      },
      playItem: async request => {
        window.__onAirCalls.played = request
        return { itemId: request.itemId, kind: request.kind, sourceTemplate: request.sourceTemplate, execution: { status: 'completed' } }
      },
      preparePlasmaSnapshot: async id => {
        window.__onAirCalls.plasmaRefresh++
        window.__onAirCalls.order.push('plasma-refresh')
        return { projectId: id, folderPath: null, snapshot: window.__thirdSnapshot, error: null, busy: false }
      },
    }
    window.__firstSnapshot = firstSnapshot
    window.__secondSnapshot = secondSnapshot
    window.__thirdSnapshot = thirdSnapshot
  }, {
    first: projectOne,
    second: projectTwo,
    firstSettings: mosProject(projectOne.id, 'QA_Project_One_Template'),
    secondSettings: mosProject(projectTwo.id, 'QA_Project_Two_Template'),
    third: projectThree,
    thirdSettings: {
      ...mosProject(projectThree.id, 'QA_Sport_Template', 'plasma'),
      mappings: { version: 1, sections: [
        { id: 'sport-titles', name: 'Titluri', resumePlayDelayMs: 0, targets: [{ id: 'sport-title-target', template: 'LB_Sport_Titlu' }], sources: [{ id: 'sport-title-source', template: '06_Titlu_Sport', exitMode: 'manual-resume', durationSeconds: 6, fields: [] }] },
        { id: 'sport-persons', name: 'Persoane', resumePlayDelayMs: 0, targets: [{ id: 'sport-person-target', template: 'LB_Sport_Nume' }], sources: [{ id: 'sport-person-source', template: '07_Nume_Sport', exitMode: 'manual-resume', durationSeconds: 6, fields: [] }] },
      ] },
    },
    firstSnapshot: snapshot(projectOne, 'Telejurnal only data', '2026-10-21T11:00:00.000Z'),
    secondSnapshot: snapshot(projectTwo, 'Invitați și subiecte de actualitate', '2026-10-21T12:00:00.000Z'),
    thirdSnapshot: { projectId: projectThree.id, sourcePlaylistId: 'playlist-sport', folderPath: '', loadedAt: '2026-10-21T12:00:00.000Z', source: 'plasma-mos', groups: [{ id: 'sport-story-1', name: 'MD Anglia Croatia', technicalTitle: 'MD Anglia Croatia', kind: 'beta', titles: [], persons: [], locations: [], phones: [], waitTitleLocations: [], plasmaMosItems: [{ id: 'mos-sport-1', template: '06_Titlu_Sport', values: { Supratitlu: 'FOTBAL', Titlu: 'Anglia - Croația' }, order: 0 }, { id: 'mos-sport-2', template: '07_Nume_Sport', values: { Titlu: 'ALEXANDRU CICĂLDĂU', Rol: 'mijlocaș' }, order: 1 }] }] },
  })
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'OnAir', exact: true }).click()
  await page.locator('.onair-operator-toggle').click()
  const selector = page.getByRole('combobox', { name: 'Active project for incoming Plasma requests' })
  await selector.waitFor({ state: 'visible' })
  await selector.selectOption(projectTwo.id)
  await page.locator('.onair-operator-toggle').click()
  await page.getByRole('tab', { name: 'Guests (Studio)' }).waitFor()
  await page.getByText('Un titlu de test suficient de lung', { exact: false }).waitFor()
  await page.evaluate(() => window.__releaseFirstSnapshot?.())
  await page.waitForTimeout(150)
  if (process.env.LB_PORTAL_QA_CSV_SHORTCUT === '1') {
    await page.evaluate(() => { window.__shortcutFixture = true })
    await page.locator('.onair-operator-toggle').click()
    await page.getByRole('button', { name: 'Activate project', exact: true }).click()
    await page.waitForFunction(() => window.__activeRuntimeProject.id === 'qa-two')
    await page.locator('.onair-operator-toggle').click()
    const stopAll = page.locator('.onair-stop-all')
    assert.equal(await stopAll.isEnabled(), true, 'STOP must be available with all sections OFF')
    page.once('dialog', dialog => dialog.accept())
    await stopAll.click()
    await page.waitForFunction(() => window.__onAirCalls.stopAll === 'qa-two')
    await page.keyboard.press('u')
    const last = page.locator('[data-onair-item-id="new-last-title"]')
    await last.waitFor()
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-onair-item-id') === 'new-last-title')
    assert.equal(await page.getByRole('tab', { name: 'Beta 7' }).getAttribute('aria-selected'), 'true')
    for (const nr of ['10', '20', '30', '14']) {
      // Supply Num Lock-on keys explicitly. Playwright maps physical numpad keys to navigation.
      for (const digit of nr) {
        await page.locator(':focus').dispatchEvent('keydown', { key: digit, code: 'Numpad' + digit, bubbles: true, cancelable: true })
      }
      assert.equal(await page.evaluate(() => document.activeElement?.dataset.onairItemId), 'number-' + nr)
      assert.equal(await page.evaluate(() => window.__onAirCalls.refresh), 2)
      await page.waitForTimeout(900)
    }
    await page.keyboard.press('Numpad0')
    await page.waitForFunction(() => window.__onAirCalls.refresh === 3 && document.activeElement?.dataset.onairItemId === 'new-last-title')
    assert.equal(await page.evaluate(() => window.__onAirCalls.played), undefined, 'refresh must not play')
    await page.keyboard.press('Space')
    await page.waitForFunction(() => window.__onAirCalls.played?.itemId === 'new-last-title')
    await page.keyboard.press('Numpad0')
    await page.waitForFunction(() => window.__onAirCalls.refresh === 4)
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-onair-item-id') === 'new-last-title')
    await page.evaluate(() => { window.__shortcutFail = true })
    await page.keyboard.press('u')
    await page.getByRole('alert').waitFor()
    assert.equal(await page.evaluate(() => window.__onAirCalls.played?.itemId), 'new-last-title')
    await qaBrowser.close()
    qaBrowser = null
    await new Promise(resolve => qaServer.close(resolve))
    qaServer = null
    process.stdout.write('CSV keyboard shortcut QA passed.\n')
    return
  }
  if (process.env.LB_PORTAL_QA_TARGETED === '1') {
    await page.locator('.onair-operator-toggle').click()
    await page.getByRole('button', { name: 'Activate project', exact: true }).click()
    await page.waitForFunction(() => window.__activeRuntimeProject.id === 'qa-two')
    let calls = await page.evaluate(() => ({ ...window.__onAirCalls }))
    assert.ok(calls.order.indexOf('csv-refresh') >= 0 && calls.order.indexOf('csv-refresh') < calls.order.indexOf('activate'), 'CSV data should refresh before the project becomes active')
    await selector.selectOption(projectThree.id)
    await page.locator('.onair-operator-toggle').click()
    const sportTab = page.getByRole('tab', { name: 'MD Anglia Croatia' })
    await sportTab.waitFor()
    assert.equal(await sportTab.getAttribute('title'), 'MD Anglia Croatia', 'Plasma story tabs should show their technical title')
    assert.equal(await page.locator('.onair-plasma-mos-columns .onair-list-block').count(), 2, 'MOS items should be grouped by their configured mapping sections')
    await page.getByText('Anglia - Croația', { exact: true }).waitFor()
    const alignment = await page.locator('.onair-plasma-mos-item').first().evaluate(element => {
      const copy = element.querySelector('.onair-item-copy').getBoundingClientRect()
      const actions = element.querySelector('.onair-item-actions').getBoundingClientRect()
      return Math.abs((copy.top + copy.bottom) / 2 - (actions.top + actions.bottom) / 2)
    })
    assert.ok(alignment <= 1, `MOS graphic text and controls should be vertically centered (difference: ${alignment}px)`)
    await page.locator('.onair-operator-toggle').click()
    await page.getByRole('button', { name: 'Activate project', exact: true }).click()
    await page.waitForFunction(() => window.__activeRuntimeProject.id === 'qa-sport')
    calls = await page.evaluate(() => ({ ...window.__onAirCalls }))
    assert.ok(calls.order.indexOf('plasma-refresh') >= 0 && calls.order.indexOf('plasma-refresh') < calls.order.lastIndexOf('activate'), 'Plasma data should refresh before the project becomes active')
    await page.screenshot({ path: path.join(outputDir, 'onair-sport-1280.png'), fullPage: true })
    await qaBrowser.close()
    qaBrowser = null
    await new Promise(resolve => qaServer.close(resolve))
    qaServer = null
    process.stdout.write(`Targeted OnAir activation and Sport layout QA passed. Screenshot: ${outputDir}\n`)
    return
  }
  assert.equal(await page.getByText('Telejurnal only data', { exact: true }).count(), 0)
  await page.locator('.onair-title-number').first().waitFor()
  const tabs = page.getByRole('tab')
  assert.equal(await tabs.nth(0).getAttribute('aria-selected'), 'true', 'the invited tab should be selected by default')
  assert.equal(await tabs.nth(0).innerText(), 'Guests (Studio)')
  await tabs.nth(1).click()
  await page.getByText('Beta 7 - Subiecte ale zilei', { exact: true }).waitFor()
  assert.equal(await page.getByRole('tab').nth(1).innerText(), 'Beta 7', 'Beta tab labels should retain the source marker number')
  assert.equal(await page.locator('.onair-template-missing').count(), 1, 'missing source templates should be called out')
  await page.locator('.onair-mapping-preview summary').click()
  await page.getByText('This CSV item has no source template value.', { exact: true }).waitFor()
  await tabs.nth(1).press('ArrowLeft')
  assert.equal(await tabs.nth(0).getAttribute('aria-selected'), 'true', 'ArrowLeft should select the previous tab')
  await tabs.nth(0).press('ArrowRight')
  assert.equal(await tabs.nth(1).getAttribute('aria-selected'), 'true', 'ArrowRight should select the next tab')
  await tabs.nth(1).press('Home')
  assert.equal(await tabs.nth(0).getAttribute('aria-selected'), 'true', 'Home should select the first tab')
  await tabs.nth(0).press('End')
  assert.equal(await tabs.nth(1).getAttribute('aria-selected'), 'true', 'End should select the last tab')
  await tabs.nth(0).click()
  const titleItem = page.locator('.onair-item').filter({ hasText: 'Un titlu de test suficient' }).first()
  assert.equal(await page.locator('.onair-template').count(), 24, 'each item type should display its source template')
  const titleOrder = await titleItem.evaluate(element => ({ supertitle: element.querySelector('.onair-supertitle')?.compareDocumentPosition(element.querySelector('.onair-title-copy strong')) }))
  assert.ok((titleOrder.supertitle & 4) !== 0, 'supratitlu should precede the title in the DOM')
  await titleItem.locator('.onair-mapping-preview summary').click()
  assert.equal(await titleItem.locator('.onair-resolved-target > strong').first().innerText(), 'QA_Project_Two_Template', 'mapping previews should use the selected project configuration')
  await titleItem.getByText('F_TEXT', { exact: true }).waitFor()
  assert.match(await titleItem.locator('.onair-resolved-target dd').first().innerText(), /Un titlu de test suficient de lung/)
  const titleList = page.locator('.onair-titles-block')
  await titleList.evaluate(element => { element.scrollTop = element.scrollHeight })
  const finalTitle = page.locator('.onair-titles-block .onair-item').filter({ hasText: 'Titlu lung QA 18' })
  const finalTitleBounds = await finalTitle.boundingBox()
  const titleListBounds = await titleList.boundingBox()
  assert.ok(finalTitleBounds && titleListBounds && finalTitleBounds.y >= titleListBounds.y && finalTitleBounds.y + finalTitleBounds.height <= titleListBounds.y + titleListBounds.height, 'the final long-list title must be fully visible at the bottom of the scroll area')
  const emptyTitleItem = page.locator('.onair-item').filter({ hasText: 'Al doilea titlu' })
  await emptyTitleItem.locator('.onair-mapping-preview summary').click()
  await emptyTitleItem.getByText('F_SUPRA', { exact: true }).waitFor()
  await emptyTitleItem.getByText('(empty)', { exact: true }).waitFor()
  const personItem = page.locator('.onair-item').filter({ hasText: 'Nume invitat cu text lung' }).first()
  await personItem.locator('.onair-mapping-preview summary').click()
  assert.equal(await personItem.locator('.onair-resolved-target dd').nth(1).innerText(), 'Analist invitat')
  const locationItem = page.locator('.onair-item').filter({ hasText: 'Republica Moldova' }).first()
  assert.match(await locationItem.locator('.onair-template').innerText(), /Fără template sursă|No source template/)
  const locationOverride = page.locator('.onair-item').filter({ hasText: 'Bălți' }).first()
  assert.equal(await locationOverride.locator('.onair-template').innerText(), '05_Titlu_Ultima_Ora', 'a CSV template should be used as the configured graphic template')
  await locationOverride.locator('.onair-mapping-preview summary').click()
  assert.equal(await locationOverride.locator('.onair-resolved-target dd').first().innerText(), 'Bălți')
  const phoneItem = page.locator('.onair-item').filter({ hasText: 'Intervenție telefonică' }).first()
  assert.match(await phoneItem.locator('.onair-template').innerText(), /Fără template sursă|No source template/)
  const counts = await page.evaluate(() => ({ ...window.__onAirCalls }))
  assert.ok(counts.listProjects >= 1, 'OnAir should request the saved project list when it opens')
  assert.equal(counts.refresh, 0, 'opening OnAir must not refresh the CSV export')
  assert.ok(counts.snapshots.includes(projectOne.id) && counts.snapshots.includes(projectTwo.id), 'switching projects should load each memory snapshot')
  assert.equal(counts.activeProjectChanges, 0, 'changing the OnAir project selection alone must not activate a LiveBoard project')
  await page.locator('.onair-operator-toggle').click()
  await page.getByRole('button', { name: 'Activate project', exact: true }).click()
  await page.getByText('Active in runtime: Retrospectiva săptămânii', { exact: true }).waitFor()
  assert.equal((await page.evaluate(() => window.__onAirCalls.activeProjectChanges)), 1, 'explicit OnAir activation should switch the selected runtime project')
  assert.equal((await page.evaluate(() => window.__onAirCalls.refresh)), 1, 'activating a CSV project should refresh its export before switching the runtime project')
  await selector.selectOption(projectThree.id)
  await page.locator('.onair-operator-toggle').click()
  await page.getByRole('tab', { name: 'MD Anglia Croatia' }).waitFor()
  assert.equal(await page.getByRole('tab', { name: 'MD Anglia Croatia' }).getAttribute('title'), 'MD Anglia Croatia', 'Plasma Beta tabs should display the technical story title')
  assert.equal(await page.locator('.onair-plasma-mos-columns .onair-list-block').count(), 2, 'Plasma MOS items should be grouped by their configured mapping sections')
  assert.equal(await page.locator('.onair-plasma-mos-columns').getByText('Titluri', { exact: false }).count(), 1)
  assert.equal(await page.locator('.onair-plasma-mos-columns').getByText('Persoane', { exact: false }).count(), 1)
  await page.getByText('Anglia - Croația', { exact: true }).waitFor()
  await page.locator('.onair-operator-toggle').click()
  await page.getByRole('button', { name: 'Activate project', exact: true }).click()
  await page.getByText('Active in runtime: Sport', { exact: true }).waitFor()
  assert.equal((await page.evaluate(() => window.__onAirCalls.plasmaRefresh)), 1, 'activating a Plasma project should fetch its data before switching the runtime project')

  for (const width of [640, 1280, 1920]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.screenshot({ path: path.join(outputDir, `onair-${width}.png`), fullPage: true })
    const dimensions = await page.evaluate(() => ({ viewport: window.innerWidth, document: document.documentElement.scrollWidth }))
    assert.ok(dimensions.document <= dimensions.viewport, `horizontal overflow at ${width}px: ${JSON.stringify(dimensions)}`)
  }
  await page.getByRole('tab', { name: 'Beta 7' }).click()
  await page.locator('.onair-mapping-preview summary').click()
  await page.screenshot({ path: path.join(outputDir, 'onair-beta-1280.png'), fullPage: true })
  await page.getByRole('tab', { name: 'Guests (Studio)' }).click()
  await page.evaluate(() => { window.__busyResponsesRemaining = 3 })
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'OnAir', exact: true }).click()
  await page.getByRole('tab', { name: 'Guests (Studio)' }).waitFor()
  await page.waitForFunction(() => !document.querySelector('.onair-refresh')?.disabled)
  assert.ok((await page.evaluate(() => window.__onAirCalls.snapshots.filter(id => id === 'qa-two').length)) >= 5, 'busy snapshots must be polled until the read becomes idle')
  assert.equal((await page.evaluate(() => window.__onAirCalls.refresh)), 0, 'polling a busy snapshot must not trigger a CSV refresh')
  await page.getByRole('tab', { name: 'Beta 7' }).click()
  await page.getByRole('button', { name: 'Refresh CSV' }).click()
  await page.waitForFunction(() => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent === 'Beta 7')
  await page.getByRole('tab', { name: 'Guests (Studio)' }).click()
  await page.getByRole('button', { name: 'Refresh CSV' }).click()
  await page.getByRole('alert').getByText('Export source changed', { exact: true }).waitFor()
  assert.equal(await page.getByText('Un titlu de test suficient de lung', { exact: false }).count(), 0, 'a source change must clear the previous snapshot')
  await page.getByRole('button', { name: 'Refresh CSV' }).click()
  await page.getByRole('alert').getByText('Invalid CSV export').waitFor()
  assert.match(await page.locator('.onair-error-file').textContent(), /Titles\.csv.*record 3/, 'source diagnostics should remain visible')
  await page.getByText('Quoted header is missing', { exact: false }).waitFor()
  await qaBrowser.close()
  qaBrowser = null
  await new Promise(resolve => qaServer.close(resolve))
  qaServer = null
  process.stdout.write(`OnAir renderer QA passed. Screenshots: ${outputDir}\n`)
}

main().catch(async error => {
  if (qaBrowser) await qaBrowser.close().catch(() => undefined)
  if (qaServer) await new Promise(resolve => qaServer.close(resolve))
  console.error(error)
  process.exitCode = 1
})
