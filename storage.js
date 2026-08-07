/* ============================================================
   storage.js — alle opslag in localStorage
   ------------------------------------------------------------
   Eén sleutel:  localStorage['hoofdpijnDagboek']
   Structuur:
     {
       settings: { name, extra1Label, extra2Label, medications: [5x] },
       entries: { '2026-08-07': { ...dagrecord... }, ... }
     }

   Deze module bevat GEEN interface-code. Alle functies staan onder
   het globale object `Store`, zodat app.js ze kan gebruiken:
       Store.getEntry('2026-08-07')
       Store.saveEntry(record)
       Store.getSettings()
   ============================================================ */

const Store = (function () {
  'use strict';

  const KEY = 'hoofdpijnDagboek';

  /* ---------- Standaardwaarden ---------- */

  // Standaard-instellingen (worden gebruikt als er nog niets bestaat)
  function defaultSettings() {
    return {
      name: '',
      extra1Label: 'Extra trigger 1',
      extra2Label: 'Extra trigger 2',
      // 5 vaste medicatiesoorten (leeg = niet gebruikt)
      medications: ['Sumatriptan', 'Paracetamol', 'Ibuprofen', 'Naproxen', 'Domperidon']
    };
  }

  // Leeg dagrecord voor een bepaalde datum
  function emptyEntry(date) {
    return {
      date: date,
      pain: { morning: 0, afternoon: 0, evening: 0 },
      symptoms: { light: false, sound: false, dizziness: false, nausea: false },
      medication: [],                 // lijst van { type, time }, max. 5
      triggers: {
        menstruation: false,
        alcoholUnits: 0,
        extra1: '',
        extra2: ''
      },
      notes: ''
    };
  }

  /* ---------- Lezen/schrijven van de volledige database ---------- */

  // Lees het volledige object uit localStorage (met migratie).
  function readAll() {
    let data;
    try {
      data = JSON.parse(localStorage.getItem(KEY));
    } catch (e) {
      data = null; // beschadigde data -> opnieuw beginnen
    }
    if (!data || typeof data !== 'object') {
      data = { settings: defaultSettings(), entries: {} };
    }
    return migrate(data);
  }

  // Schrijf het volledige object terug naar localStorage.
  function writeAll(data) {
    localStorage.setItem(KEY, JSON.stringify(data));
  }

  /* ---------- Automatische migratie ----------
     Vult ontbrekende velden aan, zodat oudere opgeslagen gegevens
     blijven werken wanneer we het datamodel uitbreiden.            */
  function migrate(data) {
    // settings
    const def = defaultSettings();
    data.settings = Object.assign({}, def, data.settings || {});
    // medications altijd exact 5 elementen (strings)
    const meds = Array.isArray(data.settings.medications) ? data.settings.medications.slice(0, 5) : [];
    while (meds.length < 5) meds.push(def.medications[meds.length] || '');
    data.settings.medications = meds.map(m => (typeof m === 'string' ? m : ''));

    // entries
    if (!data.entries || typeof data.entries !== 'object') data.entries = {};
    Object.keys(data.entries).forEach(function (date) {
      data.entries[date] = migrateEntry(date, data.entries[date]);
    });
    return data;
  }

  // Vul één dagrecord aan met eventueel ontbrekende velden.
  function migrateEntry(date, entry) {
    const base = emptyEntry(date);
    if (!entry || typeof entry !== 'object') return base;
    const out = base;
    out.date = date;
    out.pain = Object.assign({}, base.pain, entry.pain || {});
    out.symptoms = Object.assign({}, base.symptoms, entry.symptoms || {});
    out.triggers = Object.assign({}, base.triggers, entry.triggers || {});
    out.notes = typeof entry.notes === 'string' ? entry.notes : '';
    // medicatie: hooguit 5 geldige registraties
    if (Array.isArray(entry.medication)) {
      out.medication = entry.medication
        .filter(m => m && typeof m === 'object')
        .slice(0, 5)
        .map(m => ({ type: String(m.type || ''), time: String(m.time || '') }));
    }
    // waarden begrenzen (0–10, alcohol >= 0)
    clampEntry(out);
    return out;
  }

  // Zorg dat alle numerieke waarden binnen de toegelaten grenzen vallen.
  function clampEntry(e) {
    const c = (v) => Math.max(0, Math.min(10, Math.round(Number(v) || 0)));
    e.pain.morning = c(e.pain.morning);
    e.pain.afternoon = c(e.pain.afternoon);
    e.pain.evening = c(e.pain.evening);
    // Symptomen zijn ja/nee. Oudere numerieke gegevens (> 0) worden 'ja' (true).
    e.symptoms.light = !!e.symptoms.light;
    e.symptoms.sound = !!e.symptoms.sound;
    e.symptoms.dizziness = !!e.symptoms.dizziness;
    e.symptoms.nausea = !!e.symptoms.nausea;
    e.triggers.alcoholUnits = Math.max(0, Math.round(Number(e.triggers.alcoholUnits) || 0));
    e.triggers.menstruation = !!e.triggers.menstruation;
    return e;
  }

  /* ---------- Openbare functies (Store.*) ---------- */

  // Instellingen ophalen.
  function getSettings() {
    return readAll().settings;
  }

  // Instellingen opslaan (gedeeltelijk toegestaan).
  function saveSettings(partial) {
    const data = readAll();
    data.settings = Object.assign({}, data.settings, partial);
    writeAll(data);
    return data.settings;
  }

  // Eén dagrecord ophalen. Bestaat het nog niet, geef dan een leeg record.
  function getEntry(date) {
    const data = readAll();
    return data.entries[date] ? data.entries[date] : emptyEntry(date);
  }

  // Bestaat er een (opgeslagen) record voor deze datum?
  function hasEntry(date) {
    return !!readAll().entries[date];
  }

  // Eén dagrecord opslaan.
  function saveEntry(entry) {
    const data = readAll();
    const clean = migrateEntry(entry.date, entry);
    data.entries[clean.date] = clean;
    writeAll(data);
    return clean;
  }

  // Alle records van een bepaalde maand ophalen (year, month 0-11).
  // Geeft een array van dagrecords, gesorteerd op datum.
  function getMonthEntries(year, month) {
    const data = readAll();
    const prefix = year + '-' + String(month + 1).padStart(2, '0') + '-';
    return Object.keys(data.entries)
      .filter(d => d.indexOf(prefix) === 0)
      .sort()
      .map(d => data.entries[d]);
  }

  // Volledige database exporteren (voor back-up).
  function exportAll() {
    return JSON.stringify(readAll(), null, 2);
  }

  // Volledige database importeren (herstel back-up). Gooit fout bij ongeldige data.
  function importAll(jsonString) {
    const parsed = JSON.parse(jsonString);
    if (!parsed || typeof parsed !== 'object') throw new Error('Ongeldig bestand');
    writeAll(migrate(parsed));
  }

  // Hulpfunctie: datum -> 'YYYY-MM-DD' (lokale tijd, niet UTC).
  function toISO(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  return {
    defaultSettings,
    emptyEntry,
    getSettings,
    saveSettings,
    getEntry,
    hasEntry,
    saveEntry,
    getMonthEntries,
    exportAll,
    importAll,
    toISO
  };
})();
