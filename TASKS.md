# Sarcini și verificări LB-Portal

[Proiect](PROJECT.md) · [Arhitectură](ARCHITECTURE.md) · [Stare](STATUS.md)

Prioritățile de mai jos sunt propuse pe baza incidentelor discutate și a codului din v1.2.3. P1 privește comenzile trimise în emisie și stabilitatea. P2 privește întreținerea, sincronizarea și procesul de livrare.

<a id="task-001"></a>

## TASK-001 · P1 · Evită relansarea aceleiași grafici în configurațiile A/B

**Următoarea sarcină propusă** este un test de regresie TCP pentru un PLAY repetat cu identificator de cerere nou. Începe cu [testele TCP](tests/unit/liveboard/controllerTcp.spec.ts), apoi verifică [logica de alegere a destinației și de comparare](electron/main/liveboard/controller.ts#L139) și [testele controllerului](tests/unit/liveboard/controller.spec.ts).

### Reproducere offline

1. Folosește serverul TCP local din test și o secțiune cu două destinații. Mapează parametrul `Title` la `TITLE_A` în A și la `TITLE_B` în B. Setează intervalul minim la 0 ms pentru a izola comparația.
2. Trimite PLAY cu textul „Buletin de seară”, o identitate MOS completă și un `requestId` unic. Verifică activarea A și salvează numărul de comenzi primite de server.
3. Repetă cererea schimbând numai `requestId`. Rezultatul așteptat este `noop`, cu A activ și același număr de comenzi TCP.
4. Trimite alt text pentru a trece în B. Repetă cererea cu valorile active din B și un nou identificator. Verifică din nou `noop`.
5. Reia proba cu intervalul de 1500 ms, inclusiv după expirarea lui, pentru a verifica separat comparația valorilor și protecția animației.

### Criterii de acceptare

- [ ] Controllerul compară valorile cerute folosind maparea destinației active. Pregătirea destinației următoare folosește în continuare propriile câmpuri tehnice.
- [ ] O cerere identică pentru același element activ produce `noop` în ambele direcții A/B. Numărul de comenzi SET, RESUME și PLAY suplimentare este zero.
- [ ] O grafică automată își păstrează instanța și timpul rămas la repetarea cererii. Se verifică separat repetarea aceluiași `requestId` și cererea cu ID nou.
- [ ] Un text modificat sau un element MOS cu altă identitate și text identic declanșează înlocuirea după expirarea protecției. O înlocuire prea rapidă primește `blocked` și necesită o nouă cerere.
- [ ] Testele acoperă și o singură destinație, câmpuri cu nume identice și cereri vechi fără identitate MOS.
- [ ] Trec testele controllerului și cele TCP locale. Se consemnează secvențele observate și rezultatul suitei în [STATUS.md](STATUS.md).
- [ ] Se actualizează [documentul de execuție](docs/CODEX_LIVEBOARD_EXECUTION.md) și, pentru efectele asupra integrării, contractele, indexurile și testele ambelor proiecte conform [AGENTS.md](AGENTS.md).

## Investigații și validări propuse

| ID | Prioritate | Activitate | Criteriu de închidere |
| --- | --- | --- | --- |
| TASK-002 | P1 | Corelează cererile HTTP cu execuția TCP. | Pentru o perioadă dată se pot număra citirile de stare, PLAY-urile primite, rezultatele `noop` și `blocked`, comenzile efective, timeout-urile și reconectările. Se folosesc orele, identificatorii și secțiunile, cu cheile și textele editoriale excluse din export. |
| TASK-003 | P1 | Investighează blocarea raportată. | Pe un sistem de test, menține o grafică manuală activă câteva ore. Compară citirea periodică a stării cu un scenariu separat de PLAY repetat. Corelează jurnalul din TASK-002 cu memoria, CPU, GPU și evenimentele LiveBoard. Notează durata și rezultatul, inclusiv dacă incidentul nu se reproduce. |
| TASK-004 | P1 | Verifică instalația LiveBoard în afara emisiei. | Pe două destinații de test verifică diacriticele, ghilimelele, tranzițiile A → B → A, intervalul minim, ieșirea automată, pierderea conexiunii, resincronizarea și STOP. Atașează observațiile video și valorile temporizărilor. |
| TASK-005 | P2 | Adaptează QA la navigarea OnAir și Setări. | Înlocuiește dependențele de fila Consolă din scriptul istoric. Verifică pornirea cu profil temporar, executarea A/B/A și recuperarea după eroare pe serverul local. |
| TASK-006 | P2 | Evaluează detectarea intervențiilor manuale în LiveBoard. | Documentează evenimentele sau citirile disponibile pe instalație, identificarea destinației și cazurile care necesită confirmarea operatorului. |
| TASK-007 | P2 | Actualizează punctul de intrare în documentație. | README trimite la [PROJECT.md](PROJECT.md) și descrie pornirea aplicației curente. Scripturile recomandate coincid cu cele din package.json. |
| TASK-008 | P2 | Evaluează integrarea în main. | Compară istoricul și diferențele dintre main și tagul v1.2.3. Consemnează rezultatele testelor și decizia de integrare. |

## Comenzi de dezvoltare și testare

Comenzile sunt pentru PowerShell, din rădăcina repository-ului, cu dependențele instalate conform [package-lock.json](package-lock.json). Testele de transport deschid socketuri locale. Testele de mai jos folosesc simulare sau server TCP local. Pentru verificarea video se folosește TASK-004.

### Pornire și teste unitare

```powershell
Set-Location C:\Projects\LB-Portal
npm.cmd run dev
```

Pentru TASK-001, rulează întâi cele două fișiere de regresie. Rulează apoi suitele de integrare și toate testele unitare.

```powershell
npm.cmd run test:unit -- tests/unit/liveboard/controller.spec.ts tests/unit/liveboard/controllerTcp.spec.ts
npm.cmd run test:unit -- tests/unit/liveboard tests/unit/ingress tests/unit/onair tests/unit/settings tests/unit/mosMappings
npm.cmd test
```

### Verificare TypeScript și compilare

```powershell
npx.cmd tsc --noEmit
npx.cmd vite build
```

### Simulator TCP

Pornește câte o variantă într-un terminal separat. Pentru testarea manuală, alege în profilul de test adresa `127.0.0.1` și portul afișat de simulator. Prima și a treia comandă folosesc implicit portul 9010. Oprește procesul cu Ctrl+C înainte de a schimba varianta.

```powershell
npm.cmd run mock:liveboard
npm.cmd run mock:liveboard -- --port 9011 --response-delay 200
npm.cmd run mock:liveboard -- --fail-match LBC_RESUMECONTENT
```

Detalii despre introducerea erorilor și reproducerea secvențelor se găsesc în [ghidul simulatorului](docs/LIVEBOARD_MOCK_SERVER.md).

### Verificări Electron și OnAir

După `npx.cmd vite build`, rulează scenariile pentru catalogul edițiilor, activarea proiectului și marcarea graficii active sau suspendate.

```powershell
node scripts/qa-edition-catalog-electron.cjs
node scripts/qa-project-activation-electron.cjs
node scripts/qa-story-onair-electron.cjs
```

Proba pentru comenzile rapide CSV folosește Playwright cu Microsoft Edge implicit și API-uri simulate. Blocul PowerShell restaurează valoarea anterioară a variabilei de test.

```powershell
$previousCsvShortcut = $env:LB_PORTAL_QA_CSV_SHORTCUT
try {
    $env:LB_PORTAL_QA_CSV_SHORTCUT = '1'
    node scripts/qa-onair-renderer.cjs
} finally {
    $env:LB_PORTAL_QA_CSV_SHORTCUT = $previousCsvShortcut
}
```

Pentru TASK-005, comanda de verificare a scriptului istoric este `npm.cmd run qa:liveboard -- --skip-captures`. Scriptul depinde de selectorii de navigare descriși în [STATUS.md](STATUS.md).

### Installer Windows local

```powershell
npm.cmd run build -- --publish never
```

Aceasta rulează TypeScript, Vite și electron-builder. Pentru publicare se folosește [fluxul de release](docs/RELEASING.md).
