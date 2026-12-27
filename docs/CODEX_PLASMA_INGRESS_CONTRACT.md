# Plasma Ingress Contract for Codex

OnAir story clicks focus the first playable MOS row, allowing Space to activate it. This local interaction leaves the HTTP contract unchanged.

Local MOS playback commands share a one-second cooldown per item identity. Repeated Space or button actions within the interval are ignored. HTTP requests remain unchanged.

## Project activation and edition loading

OnAir loads the selected edition before activating a Plasma project and keeps the previous project active if loading fails or is cancelled. The existing playlist endpoint and authentication are unchanged. See [OnAir](CODEX_ONAIR_CSV.md#activarea-proiectului-plasma).

Activation waits for the catalog and selects the next available edition automatically when the operator has made no explicit selection. Historical confirmation remains in effect.

## Local suspended MOS display

OnAir also formats separate person name and role fields together, with the speech excerpt below. The local row grows to fit the text. This presentation uses the existing payload.

The LB-Portal OnAir renderer receives the saved suspended MOS identity separately in its local controller snapshot and marks the matching row until restoration. The HTTP playback projection continues to omit suspended identities, and TCP commands are unchanged. See [OnAir](CODEX_ONAIR_CSV.md#suspendarea-elementelor-mos-din-plasma) for the display and verification.

## Bidirectional playback state

`GET /v1/playback-state` now returns `identityVersion: 1`. Confirmed ON sections include their `plasmaMosSource` and `sourceTemplate` when available, whether PLAY originated in Plasma or OnAir. Suspended, stopped, expired and unconfirmed sections omit the identity. Restoration makes it visible again. Plasma polls with the existing bearer and origin checks and matches the complete identity and template. Legacy clients can continue reading the existing fields. Direct commands without a MOS identity cannot mark a Plasma item. TCP commands are unchanged.

## Shared MOS playback identity

Plasma may include `plasmaMosSource: {playlistId, groupId, itemId}` in `mos-play` and `mos-resume` requests. The three nonempty strings identify the local playlist, article and source-projected MOS item. Plasma generates the same item ID for its workspace and the OnAir snapshot. The receiver rejects malformed supplied identities. Confirmed PLAY records the identity in the section runtime, and RESUME requires the same active identity and source template. OnAir also checks the mapped fields before marking the item. Legacy requests without identity remain supported and cannot establish a new item-specific indicator. HTTP authentication and TCP commands are unchanged. See [Plasma contract](C:/laragon/www/plasma/docs/codex/lb-portal-mos-play.md#identitatea-comună-playresume).

Local OnAir PLAY associates the validated playlist, story and item IDs with the active LiveBoard section. Local RESUME requires the same identity and matching fields. Plasma HTTP requests can also carry the shared identity described above. See [OnAir](CODEX_ONAIR_CSV.md#identitatea-graficii-mos-active).

The OnAir playlist snapshot includes the editorial MOS sequence, optional speech snippets and noninteractive VOX markers. See [OnAir](CODEX_ONAIR_CSV.md).

This document defines the HTTP ingress contract shared by Plasma and LB-Portal. Read it together with Plasma's `docs/codex/lb-portal-mos-play.md` before changing either side of the integration.

## Current scope

In LB-Portal, Settings → Connections contains the global LiveBoard and Plasma endpoints. Settings → Projects contains the mode and the project-specific ENPS title or CSV folder. Switching views retains the draft. This layout change preserves HTTP, authentication, IPC and TCP behavior.

Project model update (24 October 2026): fresh installations contain no built-in MOS projects. Operators create, edit, export, import, activate and remove every project, including any former Telejurnal or weekly retrospective configuration. An empty project list has no active project; HTTP requests are still received, but no mapping or LiveBoard command is produced. `.lbproject.json` transfer files are validated and imported with fresh IDs. This changes local project management only; the Plasma envelope, HTTP acknowledgement/authentication/CORS and TCP LBControl route remain unchanged. The paired Plasma documentation records the same decision.

The [OnAir CSV workspace](CODEX_ONAIR_CSV.md) reads PA exports manually from a folder saved per project. Its single project selector chooses the CSV source and the project that may be activated; a separate explicit activation button is required, and changing selection alone does not change runtime state. CSV source templates are retained as keys for explicit per-project mappings. This workspace adds typed local IPC, without changing the Plasma HTTP envelope, authentication, CORS, acknowledgements or TCP LBC protocol.

OnAir now configures explicit per-project CSV mappings by graphic type and source template. The mapping resolver prepares existing section/target templates and field values for preview; it does not submit a MOS request, activate a project or run the controller. These data mappings remain separate from MOS source mappings. Custom projects can independently choose CSV or Plasma ingress mode in Settings.

Locations and phone interventions may use a per-project default template when their CSV row has no nonblank `Template`. A nonblank CSV value takes precedence and is preserved exactly. This local default is applied consistently in the mapping catalog and value preview; it does not change the Plasma request schema.

OnAir also has a separate explicit local PLAY/Resume operation per CSV item through the typed `onAirApi.playItem` IPC. Main re-resolves the saved project mapping and calls the existing LiveBoard controller; it does not create a MOS request or change the Plasma HTTP envelope. Any configured project may use these manual OnAir actions when selected as the active execution project. A project configured for CSV blocks Plasma execution; any project configured for Plasma uses the same active-project ingress. See [the OnAir CSV contract](CODEX_ONAIR_CSV.md) for request fields, active-item Resume checks, and template-duration behavior.

Projects may also contain optional fixed graphics such as logos or presenter lower-thirds. OnAir renders these independently of CSV snapshots and sends only a project/graphic ID over typed local IPC; Electron main resolves the saved values and destinations and runs the existing controller. This local feature does not alter Plasma's HTTP envelope or the receiver contract.

OnAir can optionally read `{prefix}wait_titles_locations.csv` beside the four standard exports. Each row is one combined graphic with `Titlu`, `Locatie`, and a single shared `Template`; this extends only local CSV parsing, mapping, and OnAir playback. The Plasma HTTP envelope, authentication, CORS, acknowledgements, and receiver routing are unchanged. See [the OnAir CSV contract](CODEX_ONAIR_CSV.md).

For OnAir, Electron main posts `{action:"catalog", date:"YYYY-MM-DD", titles:[...]}` to `/api/lb-portal/onair/playlist`. Up to 50 titles are accepted. An empty list requests all configured titles. Today's catalog uses local and scheduled editions; an explicitly selected past date also reads the ENPS catalog server-to-server. Imported editions use local `playlistId` values. Unimported historical editions use an opaque SHA-256 `selectionId` derived from the ENPS database/path/GUID identity; raw path and GUID are never returned to LB-Portal. Loading uses `{sourceTitle,date,playlistId?,selectionId?}`. The operator confirms a past edition before loading. A missing, ambiguous or mismatched selection is rejected and never falls back to another edition. The response echoes `selectionId` for validation and includes the local `playlistId` for storage/playback; Electron main removes the transient selection hash before atomically persisting the snapshot. Loading a snapshot does not issue LiveBoard commands. Only the legacy `{sourceTitle}` request retains the previous fallback. Electron sends requests to the Plasma API using the existing LB-Portal receiver key as a bearer credential; the key is read only in Electron main and is not exposed to the renderer. Plasma validates the key against its encrypted connection settings, checks that the title is allowed by its scheduled-import configuration, and returns the requested catalog or snapshot. LB-Portal associates the response with its own local project ID. Plasma never receives LB-Portal's generated project ID.

OnAir labels each entry in the vertical story list with its technical title. MOS items remain in Plasma order and are grouped into columns by their configured MOS mapping section; unmapped items remain visible in an “Other MOS items” section. A playlist snapshot suppresses the synthetic Invitați tab. PLAY is a separate explicit OnAir action: the renderer sends only project, playlist, story and item IDs plus the action; main rereads the stored MOS values, resolves the saved project MOS mapping, checks that the associated project is active, and calls the existing LiveBoard controller. Real commands still use TCP LBControl only. See [the OnAir contract](CODEX_ONAIR_CSV.md#playlisturi-mos-primite-din-plasma).

Stories without MOS items remain visible in the story list and are marked yellow with an accessible warning. Each Plasma-mode LB-Portal project allows one or more ENPS titles and remembers the loaded playlist ID. The server URL is configured globally in Settings. The old per-playlist project-ID copy/paste field and Plasma-to-Portal snapshot push are removed. While OnAir is open on a Plasma-mode project, it silently rereads the locally persisted snapshot every three seconds; this does not contact ENPS or issue LiveBoard commands.

OnAir keeps its bottom bar visible for every selected project. Configured fixed graphics appear on the left, and **Stop all** remains visible on the right even when a project has no fixed graphics. The button is enabled only when the selected project is the active LiveBoard project. It is a local typed IPC operation scoped to that active project; main serializes it through the LiveBoard controller and sends `LBC_STOPCONTENT` to each configured destination, suppressing per-section `after-stop` interactions/restores for this operation. Partial TCP failures are returned by section ID for operator resync. This does not change Plasma HTTP payloads, acknowledgements, authentication, CORS or routing, and does not use OSC `STOPALL`.

Projects may also contain optional fixed graphics such as logos or presenter lower-thirds. OnAir renders these independently of CSV snapshots and sends only a project/graphic ID over typed local IPC; Electron main resolves the saved values and destinations and runs the existing controller. This local feature does not alter Plasma's HTTP envelope or the receiver contract.

LB-Portal is the bridge between Plasma and LiveBoard: Plasma sends authenticated HTTP requests to LB-Portal, and real LiveBoard commands use only TCP with the four LBControl `LBC_` commands documented in [the protocol contract](CODEX_LIVEBOARD_PROTOCOL.md), after manual connection. The default no-socket simulation is for offline verification only. Plasma must not connect directly to LiveBoard; OSCon/OSC is retired and must not be used for this integration. HTTP receipt remains distinct from execution and on-air output.

## Process and listener

OnAir composition fix (22 October 2026): local PLAY/RESUME use the destination values already composed by the shared CSV resolver, including the configured second field and separator. Mapping `Nume` + `Functie` to both `Nume` and `Nume_M` writes the same complete string to both fields. Separate rules sharing a primary CSV column retain independent controller parameters. This fixes the local OnAir adapter; the Plasma HTTP envelope, authentication, acknowledgement and TCP protocol remain unchanged. See [the OnAir correction](CODEX_ONAIR_CSV.md#corecție-play-pentru-nume-și-funcție--22-octombrie-2026).

Verification: 92 focused tests across 15 files passed, including the registered OnAir IPC handler with the real controller in simulation and localhost TCP regressions. TypeScript/Vite compilation and the updated NSIS installer passed; packaging required a permitted retry after sandbox DNS failure. Physical LiveBoard output was not tested.

Mappings belong to operator-created [projects](CODEX_MOS_PROJECTS.md). A fresh installation has no projects or active project; the operator creates and configures projects in Settings, then manually activates one from the OnAir tab. Every project can be removed. With no active project, authenticated HTTP receipt remains successful but mapping/execution is unavailable and no LiveBoard commands are sent. CSV-mode projects block Plasma execution with `project-disabled`. The envelope has no project selector and does not trigger automatic project switching. Receipt snapshots and execution reports retain their project context; deduplication is scoped to that project. Activation requires no running/queued operations and all sections OFF, and sends no commands. Console shows runtime status and diagnostics. Projects can be exported/imported as validated `.lbproject.json` files; imports receive fresh internal IDs. The HTTP payload, authentication, CORS, receipt acknowledgement and TCP protocol are unchanged.

The settings editor can reorder sections and duplicate an existing project's full configuration into a named custom draft. Duplicated section/target/field/rule IDs and references are independent; copies start in CSV mode, and the active project is unchanged. Saving only a section-order change preserves active playback and timers and sends no commands. These editor operations retain the project ingress roles above and the existing HTTP envelope.

- The receiver belongs to Electron main: `electron/main/ingress/LBPortalReceiver.ts`, registered through `registerLBPortalIngress.ts`.
- It listens on `0.0.0.0:47835`; the UI presents loopback and local IPv4 URLs so the operator can configure the Plasma machine.
- The renderer communicates with main through the narrow typed preload API and IPC contracts. Do not expose the raw HTTP server, filesystem access, or Node APIs to the renderer.
- Receiver state is in memory and retains up to the newest 100 requests; the Console displays the newest 50. Clearing/restarting the app removes receiver history. Raw request JSON is formatted only when its details are opened.

## Authentication and browser policy

- A random 32-byte hex bearer key is created once and stored in `app.getPath('userData')/lb-portal-receiver.json`; it is not project configuration and must not be committed or printed to logs.
- Requests must use `Authorization: Bearer <key>`. The receiver compares key digests with `timingSafeEqual`.
- Only `http://plasma.test` and `https://plasma.test` are accepted browser origins. OPTIONS preflight allows GET/POST and only Authorization/Content-Type headers, including Private Network Access.
- The HTTP Host must be a supported local/IPv4 host on port 47835. Do not broaden the origin or host policy casually; update the paired Plasma docs and tests if the deployment origin changes.

## HTTP contract

Authenticated health check:

- `GET /v1/health`
- JSON response includes `ok`, `service: "lb-portal"`, and `protocolVersion: 1`.

Request ingress:

- `POST /v1/requests`, with no query string and `Content-Type: application/json`.
- Body limit: 65,536 bytes. Body must be a JSON object containing string properties `requestId`, `source`, and `type`. The receiver records the complete object. Accepted `mos-play` and `mos-resume` requests receive a mapping snapshot and the final execution result in the same response. Missing mappings block either command; PLAY requires values only for parameters mapped to fields in the selected destination. Parameters without destination fields are ignored. RESUME requires a matched source template, and its execution uses only the resolved LiveBoard template name.
- Success response includes `{ok: true, requestId, receivedAt}`. MOS commands also include `execution: {status, sectionId, playbackState, onAir, confirmation, error}`. Plasma treats receipt as confirmed only if HTTP succeeds and the returned request ID matches; it updates a graphic's local on-air state only after the execution result confirms the transition.
- Rejections for invalid Host/origin, bearer key, route, content type, malformed/oversized JSON, or missing envelope fields are recorded with status and acceptance state where possible.

### Automatic graphic duration in the acknowledgement

For a confirmed automatic `mos-play` (`completed` or `noop`), `execution` also includes two optional numeric members: `automaticDurationSeconds` is the configured duration of the executed MOS source, and `remainingDurationMs` is the nonnegative time remaining on that playback instance's active controller timer. Seconds retain the source configuration, including fractional values; the remaining time is expressed in milliseconds. The source duration comes from the receipt/execution snapshot, not from a template-name convention or a later settings edit.

Identical active PLAYs and same-request-ID replays within the existing request cache do not restart the graphic or its timer. Their remaining time is recalculated for each acknowledgement. An expired or replaced playback instance returns zero, even when a later graphic reuses its section, source template or A/B target. Manual sources, `mos-resume`, blocked and failed execution results omit both members. Simulated execution follows the same duration contract while retaining `confirmation: "simulated"`.

Plasma starts its local countdown after validating the HTTP response, matching request ID and successful execution. At expiry it returns the corresponding MOS item from green/RESUME to its default appearance/PLAY and clears its last-played highlight. Expiry updates local UI only. A fresh confirmed PLAY replaces the section's local timer; `noop` preserves or shortens an existing deadline, confirmed RESUME cancels it, and failed requests preserve it. A zero remaining duration clears the local active state immediately. Other sections have independent timers. These values are a local timing estimate and do not confirm observed video output.

The response extension is additive: older Plasma clients ignore the extra members, and newer Plasma clients keep the existing behavior when an older LB-Portal response has no valid timing metadata. The PLAY/RESUME request envelope, authentication, CORS and LBC transport do not change. Deploy LB-Portal before the updated Plasma frontend.

For cached responses, the execution report still describes the original command; timing metadata is recalculated separately. A zero `remainingDurationMs` prevents Plasma from reactivating an expired or replaced graphic even when that historical report originally recorded an ON state.

### Automatic-duration verification — 19 October 2026

- **75 relevant LB-Portal tests passed** across 11 files: ingress, controller, interactions, transport, projects and interaction validation. The new contract spec runs the real receiver handler and controller against a local ephemeral TCP mock; it verifies confirmed six-second metadata, shorter no-op/replay values, original source settings after resolver changes, replacement/expiry zero, omission for manual/RESUME/blocked/failed requests and the absence of commands at expiry. A fake-clock controller test covers simulation.
- **25 Plasma frontend tests passed**: six-second local expiry without another HTTP request, valid no-op deadlines that never extend, shortening/ownership transfer, replacement, independent sections, manual/legacy/invalid metadata, immediate zero, confirmed RESUME, rejected/mismatched responses and unmount/late-response cleanup.
- **Both production builds passed**: Plasma `npm run build`; LB-Portal `npm run build -- --publish never`, including the NSIS x64 installer at `release/0.1.0/Default Electron App-0.1.0-x64.exe`. Generated-output/cache permission restrictions required running the builds with the necessary permissions.
- Verification used fictional request data and local mocks. It did not access the operator's settings or verify physical LiveBoard video output. The previously documented general Electron report-visibility limitation is separate from these passing focused checks.

For cached responses, the execution report still describes the original command; timing metadata is recalculated separately. A zero `remainingDurationMs` prevents Plasma from reactivating an expired or replaced graphic even when that historical report originally recorded an ON state.

### Automatic-duration verification — 19 October 2026

- **75 relevant LB-Portal tests passed** across 11 files: ingress, controller, interactions, transport, projects and interaction validation. The new contract spec runs the real receiver handler and controller against a local ephemeral TCP mock; it verifies confirmed six-second metadata, shorter no-op/replay values, original source settings after resolver changes, replacement/expiry zero, omission for manual/RESUME/blocked/failed requests and the absence of commands at expiry. A fake-clock controller test covers simulation.
- **25 Plasma frontend tests passed**: six-second local expiry without another HTTP request, valid no-op deadlines that never extend, shortening/ownership transfer, replacement, independent sections, manual/legacy/invalid metadata, immediate zero, confirmed RESUME, rejected/mismatched responses and unmount/late-response cleanup.
- **Both production builds passed**: Plasma `npm run build`; LB-Portal `npm run build -- --publish never`, including the NSIS x64 installer at `release/0.1.0/Default Electron App-0.1.0-x64.exe`. Generated-output/cache permission restrictions required running the builds with the necessary permissions.
- Verification used fictional request data and local mocks. It did not access the operator's settings or verify physical LiveBoard video output. The previously documented general Electron report-visibility limitation is separate from these passing focused checks.

### Automatic graphic duration in the acknowledgement

For a confirmed automatic `mos-play` (`completed` or `noop`), `execution` also includes two optional numeric members: `automaticDurationSeconds` is the configured duration of the executed MOS source, and `remainingDurationMs` is the nonnegative time remaining on that playback instance's active controller timer. Seconds retain the source configuration, including fractional values; the remaining time is expressed in milliseconds. The source duration comes from the receipt/execution snapshot, not from a template-name convention or a later settings edit.

Identical active PLAYs and same-request-ID replays within the existing request cache do not restart the graphic or its timer. Their remaining time is recalculated for each acknowledgement. An expired or replaced playback instance returns zero, even when a later graphic reuses its section, source template or A/B target. Manual sources, `mos-resume`, blocked and failed execution results omit both members. Simulated execution follows the same duration contract while retaining `confirmation: "simulated"`.

Plasma starts its local countdown after validating the HTTP response, matching request ID and successful execution. At expiry it returns the corresponding MOS item from green/RESUME to its default appearance/PLAY and clears its last-played highlight. Expiry updates local UI only. A fresh confirmed PLAY replaces the section's local timer; `noop` preserves or shortens an existing deadline, confirmed RESUME cancels it, and failed requests preserve it. A zero remaining duration clears the local active state immediately. Other sections have independent timers. These values are a local timing estimate and do not confirm observed video output.

The response extension is additive: older Plasma clients ignore the extra members, and newer Plasma clients keep the existing behavior when an older LB-Portal response has no valid timing metadata. The PLAY/RESUME request envelope, authentication, CORS and LBC transport do not change. Deploy LB-Portal before the updated Plasma frontend.

The current Plasma PLAY envelope has `requestId`, `source: "plasma.test"`, `type: "mos-play"`, and `template` from `MosObject.slug`. `params` is optional: Plasma includes a name/value map when the template has text values and omits it entirely for graphic-only templates (for example, `09_impact_emotional`). RESUME uses the same envelope metadata and template with `type: "mos-resume"`; it omits `params`. Its source template must resolve to a saved section, but field mappings and parameter validation apply only to PLAY. In LB-Portal each source parameter may map to multiple fields in each destination, and source parameters with no destination mapping are ignored and are not required. The controller resolves the active LiveBoard buffer and sends `LBC_RESUMECONTENT` with only that destination template name. Requests omit timestamps, article metadata, internal MOS identifiers, and a duplicate `fields` representation. The controller maps PLAY values into LBC object setters; it does not forward the JSON envelope as a TCP command. The full HTTP schema is defined in Plasma's paired contract.

## Maintenance instructions for Codex

Project-scoped [interaction rules](CODEX_SECTION_INTERACTIONS.md) may execute ordered actions on other sections around a primary PLAY/RESUME/STOP/automatic exit. Suspension retains the exact buffer and uses the executing source's existing duration for automatic return; there is no separate rule duration or name-specific extension policy. Rules do not alter the HTTP envelope, authentication or receipt acknowledgement. Their commands and automatic restoration are logged separately with rule/section context and retain the existing distinction between receipt, TCP acceptance and video output.

Mapping diagnostics are resolved in main from saved settings at receipt and remain immutable. A separate execution report updates through typed preload events: queued/running/completed/noop/blocked/failed, selected buffer, previous and next buffer, commands, replies and errors. Two destinations alternate as complete groups: prepare hidden fields, wait for propagation, RESUME the previous destination, wait the transition delay, then PLAY the prepared destination. Missing parameters block before writes only when they map to fields in the selected destination; repeated rows for a source parameter combine during execution. RESUME does not consume mapped field values, and empty PLAY values remain valid. Rejected requests and non-MOS traffic do not execute. Clearing history does not stop graphics or reset the controller. See the execution contract for failure recovery and duplicate handling.

The console also shows a blocked execution report when the mapping is unknown, malformed or unavailable; no destination or field mapping is invented. The HTTP response carries the final status and post-command section state for a Plasma PLAY/RESUME, while the console retains step replies and diagnostics. Local resync remains available while TCP is disconnected and sends no command. A section in NEEDS_RESYNC displays its last known buffer rather than claiming it is currently active.

Expected settings restrictions (active sections or ongoing operations) resolve as typed save-denial data across main/preload. The settings editor displays localized instructions while retaining the draft; a denied setting is not persisted or applied, and it does not produce an Electron `settings:set` handler stack trace. Unexpected failures are still propagated. This changes settings error handling only; the Plasma HTTP acknowledgement and LiveBoard command sequence are unchanged.

When saving is blocked by active sections, the editor stops each affected section through the normal controller path and retries once. Failed STOP commands or a remaining busy operation preserve the draft and show the reason. The Plasma HTTP acknowledgement and LiveBoard command sequence are unchanged.

In Plasma LIVE, RESUME is tied to a graphic this session confirmed active from an LB-Portal response. Other graphics mapped to the same section remain available for PLAY, so a new timed graphic can replace the current one before its duration expires. Initial MOS playback flags do not disable these PLAY actions because they are not LB-Portal runtime state. The console folds configured sections and buffer detail; request cards show a compact status/time/context line and expand to full mapping and execution details.

Whenever a change affects listener address/port, route, health response, body validation/limit, auth, origins/CORS/PNA, request acknowledgement, in-memory history, or interpretation of the Plasma payload:

1. Update this document and Plasma's paired `docs/codex/lb-portal-mos-play.md` in the same change.
2. Update the documentation entry in `docs/DEVELOPMENT_WORKFLOW.md` and any user-facing setup instructions affected by the change.
3. Add or update focused unit tests for the receiver and run them with the project build. Keep renderer/main/preload boundaries intact.
4. Keep HTTP acknowledgement, simulated execution, TCP protocol acceptance and physically observed output distinct. Update both contracts when execution semantics change.

Do not change the receiver or payload contract as an incidental part of another task. Preserve the paired-document rule even after the project advances to LiveBoard mapping and TCP execution.
## Sincronizarea stărilor de redare cu Plasma

Răspunsurile MOS includ opțional `playback` cu `sessionId`, `busy`, `requestInstanceId` și `sections` (`sectionId`, `state`, `instanceId`). Identificatorii sunt opaci și valabili în sesiunea controllerului. O secțiune suspendată păstrează identificatorul instanței pentru revenire; secțiunile oprite nu au instanță activă. Sunt raportate și efectele regulilor asupra altor secțiuni.

`GET /v1/playback-state` returnează `{ok:true, playback:...}` cu aceeași proiecție, fără a executa comenzi. Folosește aceeași cheie Bearer, verificare de origine și CORS ca ingress-ul existent. Nu transmite câmpuri grafice, date de autentificare sau comenzi TCP. Plasma ignoră citirile cu `busy:true`, păstrează ultima stare la erori de rețea și reia sincronizarea la următoarea citire. Confirmarea reprezintă starea controllerului, cu distincția existentă între simulare și acceptarea TCP.

## Ordinea sincroanelor din snapshoturile Plasma

Plasma identifică întâi sincroanele în ordinea textului și calculează fragmentul fiecărei intervenții. Apoi grupează VOX-urile dintre ele. Antetele nume–funcție pot încheia un VOX chiar dacă lipsește un marcaj de secțiune. Intervențiile repetate rămân distincte.

Snapshotul OnAir folosește aceeași ordine ca editorul Plasma. Graficele recuperate din vechea zonă VOX reintră la poziția calculată dacă nu au o poziționare manuală explicită. Reîncărcarea snapshotului poate modifica ordinea și numărul aparițiilor. Identitățile de redare depind de cheia sursei și de numărul apariției.

Schema HTTP PLAY/RESUME, autentificarea, confirmarea și transportul TCP rămân neschimbate. Verificările de proiecție sunt în `PlasmaOnAirMosSequenceTest` și în testele parserului Plasma. Contractul pereche este în [documentația Plasma](C:/laragon/www/plasma/docs/codex/enps-playlist-import.md#aparițiile-mos-și-vox-în-text).

## Interval minim între două PLAY

În Setări → Secțiuni → Timpi, operatorul poate alege un interval de 0–10 000 ms pentru fiecare secțiune. Valoarea 0 sau lipsa setării păstrează comportamentul anterior. Pentru o animație de intrare de 1,5 s se aleg 1500 ms.

După confirmarea PLAY, LB-Portal respinge o nouă cerere de înlocuire în aceeași secțiune activă înainte de a scrie câmpuri, a executa interacțiuni sau a retrage grafica. Răspunsul existent `execution.status = blocked` permite o nouă încercare manuală după tranziție. Cererea respinsă nu se reia automat. Cele două buffere împart intervalul. Celelalte secțiuni, RESUME și STOP rămân disponibile. Testele controller.spec.ts și controllerTcp.spec.ts verifică intervalul și comenzile pe un server TCP local.
