# HoofdpijnDagboek

Een eenvoudige **Progressive Web App (PWA)** om dagelijks hoofdpijn, symptomen,
medicatie en triggers bij te houden. Werkt **volledig offline**, bewaart alles
**lokaal op het toestel** (geen server, geen account) en kan een **PDF-overzicht**
per maand exporteren.

## Openen / uitproberen

Omdat een PWA een service worker gebruikt, werkt hij het best via een (lokale)
webserver. Twee manieren:

**1. Snel lokaal testen (aanbevolen):**

```bash
python -m http.server 8000
```

Open daarna `http://localhost:8000` in de browser.

> Rechtstreeks `index.html` dubbelklikken (`file://`) werkt ook, maar dan
> registreert de service worker niet en is er geen offline-cache. Alle andere
> functies (ingave, overzicht, grafieken, PDF) werken wél.

**2. Installeren op de smartphone:**
Plaats de map op een webserver (of gebruik bv. GitHub Pages), open de site in
Chrome (Android) of Safari (iPhone) en kies **"Toevoegen aan beginscherm"**.
Na het eerste bezoek werkt de app offline.

## Bestandsstructuur

| Bestand | Doel |
| --- | --- |
| `index.html` | De vier schermen (Ingave, Overzicht, Instellingen, Export) |
| `style.css` | Vormgeving, mobile-first, automatisch licht/donker thema |
| `app.js` | Verbindt de interface met de opslag (de "lijm") |
| `storage.js` | Alles opslaan/lezen in `localStorage` (+ automatische migratie) |
| `charts.js` | Grafieken met Chart.js |
| `pdf.js` | PDF-export met jsPDF + jspdf-autotable |
| `manifest.json` | PWA-instellingen (naam, kleuren, iconen) |
| `service-worker.js` | Maakt de app offline bruikbaar (cachet alle bestanden) |
| `lib/` | Chart.js en jsPDF (lokaal opgeslagen voor offline werking) |
| `icons/` | App-iconen |
| `make_icons.py` | Hulpscript om de iconen opnieuw te maken (Python + Pillow) |

## Waar staan mijn gegevens?

Alles zit in één sleutel in de browseropslag: `localStorage['hoofdpijnDagboek']`.
Structuur:

```js
{
  settings: { name, extra1Label, extra2Label, medications: [5x] },
  entries: { '2026-08-07': { ...dagrecord... } }
}
```

Maak in **Instellingen → Gegevensbeheer** een **back-up (JSON)** voor je
overschakelt naar een ander toestel of de browsergegevens wist.

## Aanpassen (voor de leerkracht)

De code is bewust opgesplitst en van commentaar voorzien:

- Nieuwe medicatie of triggerlabels? → gebeurt gewoon via het scherm **Instellingen**.
- Kleuren of thema wijzigen? → bovenaan in `style.css` staan de CSS-variabelen.
- Een veld toevoegen aan het dagrecord? → pas `emptyEntry()` in `storage.js` aan;
  dankzij de migratiefunctie blijven oude opgeslagen gegevens werken.
- Bij een nieuwe versie van de app: verhoog `CACHE_NAME` in `service-worker.js`,
  zodat de oude cache wordt vervangen.
