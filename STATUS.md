# Starea LB-Portal

[Proiect](PROJECT.md) · [Arhitectură](ARCHITECTURE.md) · [Sarcini și teste](TASKS.md)

## Versiunea de referință

**v1.2.3** introduce un interval minim între comenzile PLAY din aceeași secțiune. Pentru o animație de intrare de 1,5 s, operatorul poate seta 1500 ms în **Setări → Secțiuni → Timpi**. Valoarea implicită de 0 ms păstrează protecția dezactivată. Cele două destinații A/B folosesc același interval.

| Reper | Valoare la pregătirea documentelor |
| --- | --- |
| Repository | [devLilic/LB-Portal](https://github.com/devLilic/LB-Portal) |
| Branch de dezvoltare | `codex/onair-mos-editions` |
| Tag și commit | [v1.2.3](https://github.com/devLilic/LB-Portal/releases/tag/v1.2.3) · `2f8b77b` · 27 decembrie 2026 |
| Referința locală main | `0f2cdfd` |
| Publicare Windows | [GitHub Actions a finalizat cu succes fluxul Release](https://github.com/devLilic/LB-Portal/actions/runs/52154811599). |

## Funcții disponibile

| Domeniu | Ce poate face operatorul |
| --- | --- |
| Proiecte | Creează, duplică, editează, importă, exportă și șterge configurații. Activează explicit o emisiune și poate reordona secțiunile. |
| Plasma și MOS | Alege ediții curente sau istorice, încarcă știrile în ordinea editorială și controlează elementele din Plasma sau OnAir. Identitatea comună permite marcarea elementului activ chiar când textul apare în mai multe știri. |
| OnAir | Urmărește focusul, grafica activă și suspendată, vede numele, funcția, fragmentele de replică și marcajele VOX. Poate lansa și grafica fixă a proiectului. |
| CSV | Alege fișierele și coloanele per secțiune, combină valori, mapează template-uri și lucrează cu titluri, nume, locații, intervenții telefonice și grupuri de invitați. |
| Execuție | Folosește o destinație sau două destinații A/B, temporizări, ieșire manuală sau automată, reguli de suspendare și restaurare, oprire globală și resincronizare manuală. |

## Modificări recente

| Versiune | Comportament introdus |
| --- | --- |
| 1.2.3 | Înlocuirile premature în aceeași secțiune sunt blocate înaintea scrierii câmpurilor. Operatorul reia manual comanda după interval. |
| 1.2.2 | „Oprește toate” se poate folosi și când toate secțiunile apar local OFF. Comanda vizează proiectul activ. |
| 1.2.1 | Numpad 0 completează selectarea numerelor din două cifre în fereastra de 850 ms. |
| 1.2.0 | Ediții OnAir, comenzi rapide CSV, redare MOS Plasma și reorganizarea setărilor. |

Operatorul are două protecții distincte. În OnAir, apăsările locale repetate pe același element MOS sunt ignorate timp de o secundă. În controller, intervalul configurabil se aplică înlocuirii graficii în întreaga secțiune, inclusiv pentru cererile din Plasma.

## Probleme deschise

### PLAY repetat când câmpurile A și B au nume diferite

În conversația de diagnostic, o cerere cu `requestId` nou pentru grafica activă a produs încă o secvență de scriere, RESUME și PLAY. Controllerul compară valorile memorate pentru destinația activă cu perechile de câmpuri pregătite pentru destinația următoare. Astfel, `TITLE_A` și `TITLE_B` pot face ca două texte identice să pară diferite.

Comparația este încă prezentă în versiunea de referință. Intervalul minim limitează înlocuirile rapide. După expirarea lui, o nouă cerere identică poate declanșa tranziția. [Controller](electron/main/liveboard/controller.ts#L143) · [Scenariu de regresie](TASKS.md#task-001)

### Blocarea LiveBoard după mai multe ore

Operatorul a raportat blocarea LiveBoard după ce o grafică pornită din Plasma a rămas activă câteva ore. Cauza incidentului rămâne deschisă.

Analiza din conversația de diagnostic indică o citire HTTP a stării locale la aproximativ 1,5 s. Aceasta înseamnă circa 7 200 de citiri în trei ore. Endpointul citește memoria LB-Portal. Grafica cu retragere manuală poate rămâne activă pe conexiunea TCP fără comenzi periodice de redare. Pentru a verifica ipoteza comenzilor redundante trebuie corelate cererile PLAY noi, comenzile TCP și resursele LiveBoard din intervalul incidentului.

### Starea locală după operații manuale

O intervenție directă în LiveBoard poate lăsa în OnAir un indicator diferit de ieșirea video. Aplicația urmărește confirmările protocolului și temporizările locale. Operatorul verifică semnalul și resincronizează secțiunea. După pierderea conexiunii, starea `NEEDS_RESYNC` poate bloca următorul PLAY. [Recuperarea stării](docs/CODEX_LIVEBOARD_EXECUTION.md)

## Verificări și limite

- Conversația de publicare pentru `2f8b77b` consemnează **194/194 teste trecute** și build reușit. Acesta este rezultatul istoric al versiunii. Verificarea documentară a inclus Git, sursele, testele existente și GitHub Actions.
- Testele TCP locale acoperă ordinea comenzilor, blocarea unui al doilea PLAY prea rapid și STOP pe ambele destinații. Verificarea ieșirii video, a diacriticelor și a animațiilor pe instalația reală rămâne deschisă. [Teste TCP](tests/unit/liveboard/controllerTcp.spec.ts)
- Scriptul QA istoric caută încă fila Consolă. Interfața curentă are OnAir și Setări. Compatibilitatea scenariilor vechi necesită verificare. [Script QA](scripts/qa-liveboard.cjs) · [Navigare](src/app/App.tsx)
- README descrie în principal proiectul Electron de pornire. Documentele tehnice specifice sunt indexate în [prezentarea proiectului](PROJECT.md) și [arhitectură](ARCHITECTURE.md).

## Proveniența contextului

Conversația GPT „Analiza protocolului OSC” descrie trecerea de la experimentele de control la TCP și utilizarea template-urilor existente. Discuțiile Codex „Plan integrarea CSV în LB-Portal”, „Analizează fluxul Plasma–LB-Portal”, „Propune reorganizarea Setări LB-Portal” și conversația despre scurtăturile CSV documentează implementarea, incidentul raportat și publicarea versiunilor. Pentru comportamentul actual, reperele tehnice sunt codul tagului, testele și contractele din `docs/`.
