/* ============================================================
   app.js — de "lijm" tussen interface en opslag
   ------------------------------------------------------------
   Regelt:
     - navigatie tussen de 4 schermen (tabs)
     - scherm 1: nieuwe ingave (laden/opslaan per datum)
     - scherm 2: overzicht (samenvatting, kalender, grafieken)
     - scherm 3: instellingen (naam, triggerlabels, medicaties)
     - scherm 4: PDF-export
     - registratie van de service worker (offline werking)

   Gebruikt de modules: Store (storage.js), Charts (charts.js),
   PDFExport (pdf.js).
   ============================================================ */

(function () {
  'use strict';

  /* ==========================================================
     0. Hulpfuncties
     ========================================================== */

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));

  // Toon een korte bevestiging (toast) onderaan.
  let toastTimer = null;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
  }

  // Bepaal de ernst-klasse op basis van een score (0–10).
  function severity(score) {
    if (score <= 3) return 'ok';
    if (score <= 6) return 'mid';
    return 'high';
  }

  // Datum-hulp: 'YYYY-MM-DD' van vandaag (lokaal).
  function todayISO() { return Store.toISO(new Date()); }

  /* Deze variabelen onthouden welke datum/maand actief is. */
  let currentDate = todayISO();                 // scherm 1
  let overviewYear, overviewMonth;              // scherm 2 (wordt hieronder gezet)

  /* Autosave: onthoudt de wachtende bewaar-timer en of we net het
     formulier aan het (her)laden zijn (dan NIET automatisch bewaren). */
  let autoSaveTimer = null;
  let isLoading = false;
  (function initOverviewMonth() {
    const now = new Date();
    overviewYear = now.getFullYear();
    overviewMonth = now.getMonth();
  })();

  /* ==========================================================
     1. Navigatie tussen schermen
     ========================================================== */

  function showView(name) {
    $$('.view').forEach(v => v.classList.remove('is-active'));
    $('#view-' + name).classList.add('is-active');
    $$('.tab').forEach(t => t.classList.toggle('is-active', t.dataset.view === name));

    // Bij openen van het overzicht: opnieuw opbouwen (data kan gewijzigd zijn).
    if (name === 'overzicht') renderOverview();
    if (name === 'export') fillExportSelectors();
  }

  $$('.tab').forEach(tab => {
    tab.addEventListener('click', () => showView(tab.dataset.view));
  });

  /* ==========================================================
     2. Scherm 1 — Nieuwe ingave
     ========================================================== */

  const dateInput = $('#entry-date');

  // --- Sliders: waarde tonen + kleur badge bijwerken ---
  function updateSliderVisual(row) {
    const input = $('.slider', row);
    const badge = $('.slider-value', row);
    const val = parseInt(input.value, 10);
    badge.textContent = val;
    badge.classList.remove('sev-mid', 'sev-high');
    const sev = severity(val);
    if (sev === 'mid') badge.classList.add('sev-mid');
    if (sev === 'high') badge.classList.add('sev-high');
  }

  $$('.slider-row').forEach(row => {
    const input = $('.slider', row);
    input.addEventListener('input', () => updateSliderVisual(row));
  });

  // Haal een waarde op via het "pad" in data-slider (bv. "pain.morning").
  function getSliderRow(path) {
    return $('.slider-row[data-slider="' + path + '"]');
  }

  // --- Medicatie-rijen ---
  const medList = $('#medication-list');
  const addMedBtn = $('#add-medication');

  // Bouw één medicatie-rij (keuzelijst + tijd + verwijderknop).
  function buildMedRow(type, time) {
    const meds = Store.getSettings().medications;
    const row = document.createElement('div');
    row.className = 'med-row';

    // Keuzelijst met de 5 vaste medicaties (lege overslaan).
    const select = document.createElement('select');
    const optEmpty = document.createElement('option');
    optEmpty.value = '';
    optEmpty.textContent = '— kies —';
    select.appendChild(optEmpty);
    meds.forEach(function (m) {
      if (!m) return;
      const o = document.createElement('option');
      o.value = m;
      o.textContent = m;
      select.appendChild(o);
    });
    // Als het opgeslagen type niet meer in de lijst staat, toch tonen.
    if (type && meds.indexOf(type) === -1) {
      const o = document.createElement('option');
      o.value = type; o.textContent = type;
      select.appendChild(o);
    }
    select.value = type || '';

    // Tijdstip.
    const timeInput = document.createElement('input');
    timeInput.type = 'time';
    timeInput.value = time || '';

    // Verwijderknop.
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'del-btn';
    del.setAttribute('aria-label', 'Verwijder deze inname');
    del.textContent = '×';
    del.addEventListener('click', function () {
      row.remove();
      refreshAddMedState();
      scheduleAutoSave();          // verwijderen is ook een wijziging
    });

    row.appendChild(select);
    row.appendChild(timeInput);
    row.appendChild(del);
    return row;
  }

  // Voeg een medicatie-rij toe (max. 5).
  function addMedRow(type, time) {
    if (medList.children.length >= 5) return;
    medList.appendChild(buildMedRow(type, time));
    refreshAddMedState();
  }

  // Schakel de "+ toevoegen"-knop uit bij 5 rijen.
  function refreshAddMedState() {
    addMedBtn.disabled = medList.children.length >= 5;
  }

  addMedBtn.addEventListener('click', function () {
    // Standaard nieuwe rij op vandaag-tijd is niet nodig; laat leeg.
    addMedRow('', '');
  });

  // --- Alcohol stepper (min/plus) ---
  $$('.icon-btn[data-step="alcohol"]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const field = $('#trigger-alcohol');
      let v = parseInt(field.value, 10) || 0;
      v += parseInt(btn.dataset.dir, 10);
      if (v < 0) v = 0;              // validatie: niet negatief
      field.value = v;
      scheduleAutoSave();            // knop wijzigt de waarde zonder 'input'-event
    });
  });
  // Ook bij handmatig typen niet-negatief afdwingen.
  $('#trigger-alcohol').addEventListener('change', function () {
    let v = parseInt(this.value, 10);
    if (isNaN(v) || v < 0) v = 0;
    this.value = v;
  });

  // --- Formulier laden vanuit opslag voor de gekozen datum ---
  function loadEntryIntoForm(date) {
    const e = Store.getEntry(date);

    // Sliders
    const setSlider = (path, val) => {
      const row = getSliderRow(path);
      $('.slider', row).value = val;
      updateSliderVisual(row);
    };
    setSlider('pain.morning', e.pain.morning);
    setSlider('pain.afternoon', e.pain.afternoon);
    setSlider('pain.evening', e.pain.evening);

    // Symptomen zijn ja/nee-schakelaars.
    $('#symptom-light').checked = !!e.symptoms.light;
    $('#symptom-sound').checked = !!e.symptoms.sound;
    $('#symptom-dizziness').checked = !!e.symptoms.dizziness;
    $('#symptom-nausea').checked = !!e.symptoms.nausea;

    // Medicatie
    medList.innerHTML = '';
    e.medication.forEach(m => addMedRow(m.type, m.time));
    refreshAddMedState();

    // Triggers
    $('#trigger-menstruation').checked = !!e.triggers.menstruation;
    $('#trigger-alcohol').value = e.triggers.alcoholUnits;
    $('#trigger-extra1').value = e.triggers.extra1 || '';
    $('#trigger-extra2').value = e.triggers.extra2 || '';

    // Notities
    $('#entry-notes').value = e.notes || '';

    // Triggerlabels tonen volgens instellingen
    applyTriggerLabels();
  }

  // --- Formulier uitlezen naar een dagrecord ---
  function readFormToEntry(date) {
    const val = (path) => parseInt($('.slider', getSliderRow(path)).value, 10) || 0;

    // Medicatie: enkel rijen met een gekozen type meenemen.
    const medication = [];
    $$('.med-row', medList).forEach(function (row) {
      const type = $('select', row).value;
      const time = $('input[type="time"]', row).value;
      if (type) medication.push({ type: type, time: time });
    });

    let alcohol = parseInt($('#trigger-alcohol').value, 10);
    if (isNaN(alcohol) || alcohol < 0) alcohol = 0;

    return {
      date: date,
      pain: {
        morning: val('pain.morning'),
        afternoon: val('pain.afternoon'),
        evening: val('pain.evening')
      },
      symptoms: {
        light: $('#symptom-light').checked,
        sound: $('#symptom-sound').checked,
        dizziness: $('#symptom-dizziness').checked,
        nausea: $('#symptom-nausea').checked
      },
      medication: medication.slice(0, 5),
      triggers: {
        menstruation: $('#trigger-menstruation').checked,
        alcoholUnits: alcohol,
        extra1: $('#trigger-extra1').value.trim(),
        extra2: $('#trigger-extra2').value.trim()
      },
      notes: $('#entry-notes').value
    };
  }

  /* ==========================================================
     2b. Autosave — automatisch bewaren tijdens het invullen
     ------------------------------------------------------------
     We wachten telkens even (debounce) na de laatste wijziging en
     bewaren dan het huidige dagrecord. Zo verlies je niets, ook niet
     als je vergeet op "Opslaan" te drukken of de app plots sluit.
     ========================================================== */

  const autoStatus = $('#autosave-status');

  // Toon een discrete status ('Bewaren…', 'Opgeslagen ✓' of '').
  function setAutoStatus(text, saved) {
    if (!autoStatus) return;
    autoStatus.textContent = text;
    autoStatus.classList.toggle('saved', !!saved);
  }

  // Bewaar meteen (en werk zo nodig het overzicht bij).
  function doAutoSave() {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
    if (!currentDate) return;
    Store.saveEntry(readFormToEntry(currentDate));
    setAutoStatus('Opgeslagen ✓', true);
    // Als de bewaarde dag in de nu getoonde overzichtsmaand valt,
    // houden we het overzicht up-to-date.
    const y = parseInt(currentDate.slice(0, 4), 10);
    const m = parseInt(currentDate.slice(5, 7), 10) - 1;
    if (y === overviewYear && m === overviewMonth) renderOverview();
  }

  // Plan een autosave in (wordt bij elke wijziging opnieuw uitgesteld).
  function scheduleAutoSave() {
    if (isLoading) return;             // niet bewaren tijdens het laden
    setAutoStatus('Bewaren…', false);
    clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(doAutoSave, 700);
  }

  // Voer een nog wachtende autosave onmiddellijk uit (bv. voor je van
  // datum wisselt of de app sluit) zodat er niets verloren gaat.
  function flushAutoSave() {
    if (autoSaveTimer !== null) doAutoSave();
  }

  // Elke wijziging in het formulier plant een autosave in.
  // 'input' vangt sliders, tekst, getallen en notities;
  // 'change' vangt schakelaars, keuzelijsten en tijd-velden.
  $('#entry-form').addEventListener('input', scheduleAutoSave);
  $('#entry-form').addEventListener('change', scheduleAutoSave);

  // Bewaar ook nog als de app naar de achtergrond gaat of sluit.
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') flushAutoSave();
  });
  window.addEventListener('pagehide', flushAutoSave);

  // --- Datumnavigatie ---
  function setDate(date) {
    if (!date) return;                 // validatie: datum mag niet leeg zijn
    flushAutoSave();                   // hangende wijzigingen van de vorige datum bewaren
    currentDate = date;
    dateInput.value = date;
    isLoading = true;                  // tijdens laden geen autosave uitlokken
    loadEntryIntoForm(date);
    isLoading = false;
    setAutoStatus('', false);          // status leegmaken bij een nieuwe dag
  }

  function shiftDate(days) {
    const d = new Date(currentDate + 'T00:00:00');
    d.setDate(d.getDate() + days);
    setDate(Store.toISO(d));
  }

  dateInput.addEventListener('change', function () {
    if (this.value) setDate(this.value);
    else this.value = currentDate;    // leeg niet toestaan
  });
  $('#date-prev').addEventListener('click', () => shiftDate(-1));
  $('#date-next').addEventListener('click', () => shiftDate(1));
  $('#date-today').addEventListener('click', () => setDate(todayISO()));

  // --- Opslaan ---
  $('#entry-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (!currentDate) { toast('Kies eerst een datum'); return; }
    const entry = readFormToEntry(currentDate);
    Store.saveEntry(entry);
    toast('Opgeslagen ✓');
    // Overzicht ververst automatisch wanneer je erheen navigeert;
    // als de opgeslagen dag in de getoonde maand valt, meteen bijwerken.
    const y = parseInt(currentDate.slice(0, 4), 10);
    const m = parseInt(currentDate.slice(5, 7), 10) - 1;
    if (y === overviewYear && m === overviewMonth) renderOverview();
  });

  /* ==========================================================
     3. Samenvatting berekenen (gedeeld door overzicht + PDF)
     ========================================================== */

  function computeSummary(entries) {
    let painDays = 0, nauseaDays = 0, medTotal = 0, alcoholTotal = 0;
    let sumM = 0, cntM = 0, sumA = 0, cntA = 0, sumE = 0, cntE = 0;

    entries.forEach(function (e) {
      const anyPain = e.pain.morning > 0 || e.pain.afternoon > 0 || e.pain.evening > 0;
      if (anyPain) painDays++;
      if (e.symptoms.nausea) nauseaDays++;
      medTotal += (e.medication ? e.medication.length : 0);
      alcoholTotal += (e.triggers.alcoholUnits || 0);

      // Gemiddelden: enkel dagdelen met een score > 0 meetellen,
      // zodat lege dagen het gemiddelde niet verlagen.
      if (e.pain.morning > 0) { sumM += e.pain.morning; cntM++; }
      if (e.pain.afternoon > 0) { sumA += e.pain.afternoon; cntA++; }
      if (e.pain.evening > 0) { sumE += e.pain.evening; cntE++; }
    });

    const avg = (sum, cnt) => (cnt ? (sum / cnt).toFixed(1) : '0.0');

    return {
      painDays: painDays,
      nauseaDays: nauseaDays,
      medTotal: medTotal,
      alcoholTotal: alcoholTotal,
      avgMorning: avg(sumM, cntM),
      avgAfternoon: avg(sumA, cntA),
      avgEvening: avg(sumE, cntE)
    };
  }

  /* ==========================================================
     4. Scherm 2 — Overzicht
     ========================================================== */

  function monthTitle(year, month) {
    return PDFExport.MONTHS_NL[month].charAt(0).toUpperCase() +
           PDFExport.MONTHS_NL[month].slice(1) + ' ' + year;
  }

  function renderOverview() {
    $('#month-title').textContent = monthTitle(overviewYear, overviewMonth);
    const entries = Store.getMonthEntries(overviewYear, overviewMonth);
    const byDay = {};
    entries.forEach(e => { byDay[parseInt(e.date.slice(8, 10), 10)] = e; });

    renderSummary(computeSummary(entries));
    renderCalendar(overviewYear, overviewMonth, byDay);
    Charts.renderAll(overviewYear, overviewMonth, entries);
  }

  function renderSummary(s) {
    const cells = [
      ['Dagen met hoofdpijn', s.painDays],
      ['Gem. VM', s.avgMorning],
      ['Gem. NM', s.avgAfternoon],
      ['Gem. Avond', s.avgEvening],
      ['Dagen misselijk', s.nauseaDays],
      ['Medicatie-innames', s.medTotal],
      ['Alcohol-eenheden', s.alcoholTotal]
    ];
    $('#summary').innerHTML = cells.map(function (c) {
      return '<div class="stat"><div class="stat-val">' + c[1] +
             '</div><div class="stat-lbl">' + c[0] + '</div></div>';
    }).join('');
  }

  function renderCalendar(year, month, byDay) {
    const cal = $('#calendar');
    cal.innerHTML = '';
    const firstDay = new Date(year, month, 1);
    // In NL/BE start de week op maandag. getDay(): 0=zo..6=za -> omzetten.
    let lead = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const today = todayISO();

    // Lege cellen vóór de eerste dag.
    for (let i = 0; i < lead; i++) {
      const empty = document.createElement('div');
      empty.className = 'cal-cell empty';
      cal.appendChild(empty);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = year + '-' + String(month + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
      const e = byDay[day];
      const cell = document.createElement('div');
      cell.className = 'cal-cell';
      if (iso === today) cell.classList.add('today');

      const dayLbl = document.createElement('div');
      dayLbl.className = 'cal-day';
      dayLbl.textContent = day;
      cell.appendChild(dayLbl);

      const score = document.createElement('div');
      score.className = 'cal-score';
      if (e) {
        // Gemiddelde hoofdpijnscore van de dag (afgerond).
        const parts = [e.pain.morning, e.pain.afternoon, e.pain.evening];
        const active = parts.filter(v => v > 0);
        const avg = active.length ? Math.round(active.reduce((a, b) => a + b, 0) / active.length) : 0;
        if (avg > 0) {
          score.classList.add(severity(avg));
          score.textContent = avg;
        } else {
          score.classList.add('none');
          score.textContent = '·';
        }
        // Medicatie-icoon.
        if (e.medication && e.medication.length) {
          const pill = document.createElement('div');
          pill.className = 'cal-med';
          pill.textContent = '💊';
          cell.appendChild(pill);
        }
      } else {
        score.classList.add('none');
        score.textContent = '·';
      }
      cell.appendChild(score);

      // Klik: open de ingave van die datum.
      cell.addEventListener('click', function () {
        setDate(iso);
        showView('ingave');
      });

      cal.appendChild(cell);
    }
  }

  // Maandnavigatie.
  $('#month-prev').addEventListener('click', function () {
    overviewMonth--;
    if (overviewMonth < 0) { overviewMonth = 11; overviewYear--; }
    renderOverview();
  });
  $('#month-next').addEventListener('click', function () {
    overviewMonth++;
    if (overviewMonth > 11) { overviewMonth = 0; overviewYear++; }
    renderOverview();
  });

  /* ==========================================================
     5. Scherm 3 — Instellingen
     ========================================================== */

  // Pas de zichtbare triggerlabels (scherm 1) toe volgens instellingen.
  function applyTriggerLabels() {
    const s = Store.getSettings();
    $('#label-extra1').textContent = s.extra1Label || 'Extra trigger 1';
    $('#label-extra2').textContent = s.extra2Label || 'Extra trigger 2';
  }

  function loadSettingsIntoForm() {
    const s = Store.getSettings();
    $('#set-name').value = s.name || '';
    $('#set-extra1').value = s.extra1Label || '';
    $('#set-extra2').value = s.extra2Label || '';
    for (let i = 0; i < 5; i++) {
      $('#set-med' + (i + 1)).value = s.medications[i] || '';
    }
  }

  $('#settings-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    const medications = [];
    for (let i = 0; i < 5; i++) medications.push($('#set-med' + (i + 1)).value.trim());
    Store.saveSettings({
      name: $('#set-name').value.trim(),
      extra1Label: $('#set-extra1').value.trim() || 'Extra trigger 1',
      extra2Label: $('#set-extra2').value.trim() || 'Extra trigger 2',
      medications: medications
    });
    applyTriggerLabels();
    // Medicatiekeuzelijsten op scherm 1 verversen (zonder ingevoerde data te verliezen).
    refreshOpenMedSelectors();
    toast('Instellingen opgeslagen ✓');
  });

  // Werk de keuzelijsten van reeds getoonde medicatie-rijen bij.
  function refreshOpenMedSelectors() {
    const current = [];
    $$('.med-row', medList).forEach(function (row) {
      current.push({ type: $('select', row).value, time: $('input[type="time"]', row).value });
    });
    medList.innerHTML = '';
    current.forEach(m => addMedRow(m.type, m.time));
    refreshAddMedState();
  }

  /* --- Back-up (JSON) exporteren / importeren --- */
  $('#export-json').addEventListener('click', function () {
    const blob = new Blob([Store.exportAll()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hoofdpijndagboek-backup-' + todayISO() + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast('Back-up gedownload ✓');
  });

  $('#import-json').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', function () {
    const file = this.files && this.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      try {
        Store.importAll(String(reader.result));
        loadSettingsIntoForm();
        loadEntryIntoForm(currentDate);
        toast('Back-up hersteld ✓');
      } catch (e) {
        toast('Ongeldig back-upbestand');
      }
    };
    reader.readAsText(file);
    this.value = '';  // opnieuw hetzelfde bestand kunnen kiezen
  });

  /* ==========================================================
     6. Scherm 4 — PDF-export
     ========================================================== */

  function fillExportSelectors() {
    const monthSel = $('#export-month');
    const yearSel = $('#export-year');

    // Maanden (1x invullen).
    if (!monthSel.options.length) {
      PDFExport.MONTHS_NL.forEach(function (name, idx) {
        const o = document.createElement('option');
        o.value = idx;
        o.textContent = name.charAt(0).toUpperCase() + name.slice(1);
        monthSel.appendChild(o);
      });
    }
    // Jaren: huidige ± enkele jaren (telkens opnieuw opbouwen).
    const now = new Date();
    const thisYear = now.getFullYear();
    yearSel.innerHTML = '';
    for (let y = thisYear - 5; y <= thisYear + 1; y++) {
      const o = document.createElement('option');
      o.value = y; o.textContent = y;
      yearSel.appendChild(o);
    }
    // Standaard op de maand die je in het overzicht bekijkt.
    monthSel.value = overviewMonth;
    yearSel.value = overviewYear;
  }

  $('#do-export').addEventListener('click', function () {
    const month = parseInt($('#export-month').value, 10);
    const year = parseInt($('#export-year').value, 10);
    const entries = Store.getMonthEntries(year, month);
    const settings = Store.getSettings();
    const summary = computeSummary(entries);
    try {
      PDFExport.generate(year, month, settings, entries, summary);
      toast('PDF aangemaakt ✓');
    } catch (e) {
      console.error(e);
      toast('PDF-export mislukt');
    }
  });

  /* ==========================================================
     7. Opstarten
     ========================================================== */

  function init() {
    dateInput.value = currentDate;
    loadSettingsIntoForm();
    setDate(currentDate);      // laadt formulier + labels
    fillExportSelectors();
    showView('ingave');
    requestPersistentStorage();
  }

  init();

  /* ==========================================================
     7b. Persistente opslag aanvragen
     ------------------------------------------------------------
     Standaard mag een browser lokale opslag automatisch wissen als
     er plaatsgebrek is. Met deze aanvraag beloven browsers je
     gegevens NIET meer vanzelf te verwijderen — enkel de gebruiker
     kan ze dan nog wissen (via "sitegegevens wissen" of de app
     verwijderen). De browser beslist zelf of hij het toekent
     (o.a. op basis van of de app geïnstalleerd is en hoe vaak je
     ze gebruikt); het is dus een extra beveiliging, geen garantie.
     ========================================================== */
  function requestPersistentStorage() {
    if (!navigator.storage || !navigator.storage.persist) return;
    // Eerst kijken of het al toegekend is, om niet onnodig te vragen.
    navigator.storage.persisted().then(function (already) {
      if (already) return;
      navigator.storage.persist().then(function (granted) {
        console.log('Persistente opslag ' + (granted ? 'toegekend ✓' : 'nog niet toegekend (wordt toegekend na installeren/gebruik)'));
      });
    }).catch(function () { /* stil negeren */ });
  }

  /* ==========================================================
     8. Service worker registreren (offline werking)
     ========================================================== */

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('service-worker.js').catch(function (err) {
        console.warn('Service worker registratie mislukt:', err);
      });
    });
  }
})();
