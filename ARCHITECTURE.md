# Arhitectura LB-Portal

[Proiect](PROJECT.md) · [Stare](STATUS.md) · [Sarcini și teste](TASKS.md)

## Cum ajunge o comandă la LiveBoard

```mermaid
flowchart TD
    ENPS -->|Import editorial| P[Plasma]
    P -->|HTTP MOS| H[Receiver HTTP]
    O[OnAir] -->|IPC prin preload| M[Serviciul OnAir]
    M -->|Catalog și playlist| P
    CSV[Exporturi CSV] --> M
    H --> R[Mapările proiectului activ]
    M --> R
    R --> C[Controller LiveBoard]
    C -->|TCP LBControl| L[LiveBoard]
    C -->|Simulare offline| S[Rezultat simulat]
    C -->|Stare locală| O
    P -->|GET playback-state| H
```

### Responsabilitățile proceselor

- **Renderer** — React 18 și TypeScript afișează OnAir și Setări. Operatorul selectează proiecte, editează mapări și cere acțiuni prin API-ul tipizat. Punctul de intrare este [App.tsx](src/app/App.tsx).
- **Preload** — expune prin IPC doar operațiile necesare interfeței. Cheia de acces, fișierele și socketurile sunt gestionate în Electron main.
- **Electron main** — validează cererile, citește exporturile și catalogul, rezolvă mapările și serializează execuția. Componentele centrale sunt [receiverul HTTP](electron/main/ingress/LBPortalReceiver.ts), [serviciul OnAir](electron/main/onair/onAirCsvService.ts), [controllerul](electron/main/liveboard/controller.ts) și [transportul TCP](electron/main/liveboard/transport.ts).

Proiectul folosește Electron 33, Vite, Tailwind CSS, TypeScript și `csv-parse`. Electron Builder produce installerul Windows NSIS. Versiunile exacte și scripturile se găsesc în [package.json](package.json).

## Proiectul activ și mapările

Un proiect conține sursele, secțiunile, destinațiile, regulile de interacțiune și grafica fixă. Fiecare secțiune are una sau două destinații. Maparea asociază parametrul editorial cu unul sau mai multe câmpuri tehnice din fiecare destinație. CSV și MOS au mapări proprii și folosesc același controller.

Selecția din editor, proiectul consultat în OnAir și proiectul activ pot fi diferite. Schimbarea proiectului activ cere toate secțiunile oprite și zero comenzi în curs sau în așteptare. Aplicația păstrează separat starea A/B, istoricul și cache-ul cererilor per proiect. Importul unui proiect generează identificatori locali noi. [Modelul proiectelor](docs/CODEX_MOS_PROJECTS.md)

## Contractul Plasma

Receiverul HTTP din Electron main ascultă pe portul `47835`. Folosește autentificare Bearer, verificarea gazdei și o listă de origini permise. Cheia rămâne în profilul local al aplicației, în afara exportului de proiect și a jurnalelor.

| Direcție | Rută | Semnificație |
| --- | --- | --- |
| Plasma → LB-Portal | `GET /v1/health` | Verifică serviciul și versiunea protocolului. |
| Plasma → LB-Portal | `POST /v1/requests` | Primește `mos-play` sau `mos-resume`. Răspunsul include identificatorul cererii și rezultatul execuției. |
| Plasma → LB-Portal | `GET /v1/playback-state` | Citește starea locală fără a trimite comenzi TCP. |
| LB-Portal → Plasma | `POST /api/lb-portal/onair/playlist` | Solicită lista edițiilor sau conținutul ediției selectate. |

O cerere autentificată poate fi înregistrată chiar dacă execuția este blocată. Pentru execuție sunt necesare un proiect Plasma activ, o mapare validă și parametrii obligatorii. Proiectul CSV activ blochează execuția externă. Plasma verifică `requestId`, rezultatul `execution` și tipul confirmării înainte să marcheze grafica activă.

`requestId` identifică o cerere. Identitatea editorială `plasmaMosSource` cuprinde `playlistId`, `groupId` și `itemId`. La RESUME, controllerul verifică identitatea furnizată și template-ul activ. Două știri pot conține același text și pot necesita activări diferite. La suspendare, OnAir păstrează marcajul local, iar Plasma primește din nou identitatea activă la restaurare.

Înaintea modificărilor de integrare se consultă [contractul LB-Portal](docs/CODEX_PLASMA_INGRESS_CONTRACT.md) și [contractul Plasma](../../laragon/www/plasma/docs/codex/lb-portal-mos-play.md). Modificările funcționale ale contractului cer actualizarea documentației, a indexurilor și a testelor în ambele proiecte.

## Execuția LBControl

LB-Portal folosește exclusiv TCP LBControl pentru controlul real al LiveBoard. Integrarea OSC/OSCon este retrasă. Operatorul configurează hostul și portul și inițiază conexiunea. După bannerul Welcome, transportul trimite câte o comandă și așteaptă răspunsul înaintea următoarei. La timeout închide sesiunea. După reconectare operatorul decide ce trebuie reluat.

| Comandă | Efect cerut |
| --- | --- |
| `LBC_SETTEMPLATEOBJECTVALUE` | Scrie valoarea în obiectul text indicat. |
| `LBC_PLAYCONTENT` | Pornește conținutul. |
| `LBC_RESUMECONTENT` | Continuă animația pentru ieșirea definită în template. |
| `LBC_STOPCONTENT` | Oprește destinația. |

Numele tehnice trebuie să coincidă cu cele din LiveBoard. Transportul folosește UTF-8 și păstrează literele mari și mici. [Protocolul LiveBoard](docs/CODEX_LIVEBOARD_PROTOCOL.md)

### Înlocuirea A/B

Din `OFF`, controllerul completează A, așteaptă propagarea datelor și pornește A. La înlocuire, pregătește destinația liberă, astfel încât textul vizibil să rămână intact.

| Destinație activă | Succesiunea la înlocuire |
| --- | --- |
| A | Scrie B → pauză de propagare → RESUME A → pauză de tranziție → PLAY B |
| B | Scrie A → pauză de propagare → RESUME B → pauză de tranziție → PLAY A |

Cu o destinație unică, controllerul actualizează direct câmpurile acesteia. Operatorul alege două destinații complete când trebuie să pregătească textul în afara emisiei.

| Temporizare | Valoare inițială | Rol |
| --- | --- | --- |
| Propagarea datelor | 250 ms | Lasă timp pentru aplicarea câmpurilor. |
| RESUME → PLAY | 100 ms | Decalează intrarea față de ieșirea precedentă. |
| Interval minim între PLAY-uri | 0 ms, dezactivat | Protejează intrarea ambelor destinații din secțiune. Se configurează între 0 și 10 000 ms. |

Intervalul minim începe după confirmarea PLAY. O înlocuire solicitată prea devreme primește `blocked` înainte de scrierea câmpurilor sau retragerea graficii. Operatorul poate reîncerca manual. Celelalte secțiuni, RESUME și STOP rămân disponibile. [Execuție și temporizări](docs/CODEX_LIVEBOARD_EXECUTION.md)

### Starea și recuperarea

| Stare | Interpretare |
| --- | --- |
| `OFF` | Secțiunea este local inactivă. La pornire aceasta este o presupunere. |
| `ON_A`, `ON_B`, `ON_SINGLE` | Controllerul urmărește destinația activă și valorile scrise. |
| `SUSPENDED` | Aplicația păstrează destinația, valorile și identitatea pentru restaurare. |
| `NEEDS_RESYNC` | Operatorul trebuie să reconcilieze starea locală cu instalația. |

Pentru ieșirea manuală, RESUME continuă animația. La durată automată, template-ul controlează ieșirea video, iar temporizatorul local estimează expirarea și poate declanșa interacțiunile configurate. [Interacțiunile secțiunilor](docs/CODEX_SECTION_INTERACTIONS.md)

Recepția HTTP confirmă primirea cererii. Simularea validează secvența offline. Răspunsul TCP `Ok` confirmă acceptarea comenzii. Operatorul verifică efectul video pe monitorul de ieșire și resincronizează starea după intervenții manuale în LiveBoard.
