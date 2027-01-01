# LB-Portal

LB-Portal este aplicația desktop prin care operatorul unei emisiuni TV controlează grafica pregătită în ClassX LiveBoard. Preia comenzile MOS din Plasma sau datele din exporturile CSV ale producătorului, completează câmpurile template-urilor și coordonează intrarea, înlocuirea și retragerea graficii.

Operatorul încarcă în LiveBoard template-urile pregătite de grafician. LB-Portal le identifică după numele tehnice și scrie valorile în obiectele text configurate. LiveBoard execută animațiile și generează imaginea video.

## Documentele proiectului

| Document | Ce găsești în el |
| --- | --- |
| [Arhitectură](ARCHITECTURE.md) | Traseul comenzilor, regulile de execuție și contractele tehnice |
| [Stare](STATUS.md) | Versiunea de referință, funcțiile disponibile, verificările și incidentele |
| [Sarcini](TASKS.md) | Următoarea modificare propusă, criteriile de acceptare și comenzile de testare |

## Fluxurile de lucru

| Mod | Pregătire | Operare în emisie |
| --- | --- | --- |
| Plasma | Redacția pregătește știrile în ENPS. Plasma importă playlisturile și furnizează obiectele MOS. | Operatorul poate lansa grafica din Plasma sau din ediția încărcată în OnAir. Ambele interfețe urmăresc identitatea elementului activ. |
| CSV | Producătorul salvează exporturile în folderul emisiunii. Operatorul configurează fișierele și coloanele folosite de fiecare secțiune. | Operatorul reîncarcă datele, selectează burtiera și o lansează explicit din OnAir. |

LB-Portal este singura legătură de control dintre Plasma și LiveBoard. Plasma comunică prin HTTP cu LB-Portal, care trimite comenzile reale prin TCP LBControl. Modul Simulare permite verificări offline.

## Configurarea unei emisiuni

1. În **Setări → Proiecte**, creează proiectul sau importă un fișier `.lbproject.json`. O instalare nouă pornește cu lista de proiecte goală.
2. Alege sursa Plasma sau CSV. Configurează titlurile edițiilor ori folderul de export și coloanele disponibile.
3. Definește secțiunile grafice, de exemplu Titluri, Nume și Locații. Pentru fiecare, configurează destinațiile LiveBoard, câmpurile, duratele și interacțiunile.
4. În **OnAir**, selectează proiectul și verifică ediția sau exportul. Apasă **Activează proiectul** pentru a schimba configurația folosită la execuție. La anulare sau eroare de încărcare, proiectul anterior rămâne activ.
5. Pentru probe offline folosește Simulare. Pentru emisie, configurează conexiunea TCP a instalației și verifică tranzițiile pe ieșirea video de test.

Operatorul poate pregăti un alt proiect în Setări în timp ce proiectul activ își păstrează starea. Activarea cere toate secțiunile în `OFF` și coada de comenzi goală.

## Comenzi rapide OnAir

| Comandă | Efect |
| --- | --- |
| Click pe știre în modul Plasma | Mută focusul pe primul element MOS redabil. |
| Space | Execută PLAY sau RESUME pentru elementul focalizat. |
| U sau Numpad 0 separat în modul CSV | Reîncarcă exportul și selectează ultimul titlu. Lansarea se face separat cu Space. |
| Cifre | Selectează titlul după număr. În cele 850 ms după prima cifră, Numpad 0 completează numere precum 10 sau 20. |

Dacă exportul reîmprospătat nu conține titluri, OnAir selectează ultimul element grafic disponibil. La o eroare de citire, aplicația evită selectarea unui element din datele vechi.

## Referințe

- [Proiecte și secțiuni](docs/CODEX_MOS_PROJECTS.md)
- [Editorul de mapări](docs/CODEX_MOS_MAPPING_EDITOR.md)
- [OnAir, ediții Plasma și surse CSV](docs/CODEX_ONAIR_CSV.md)
- [Configurarea interacțiunilor dintre secțiuni](docs/CODEX_SECTION_INTERACTIONS.md)
- [Publicarea versiunilor Windows](docs/RELEASING.md)
