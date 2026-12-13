/* ============================================================
   charts.js — grafieken met Chart.js
   ------------------------------------------------------------
   Twee grafieken op het overzichtsscherm:
     1) Lijngrafiek: hoofdpijnscore VM / NM / Avond per dag
     2) Staafdiagram: aantal medicatie-innames per dag

   Alle functies staan onder het globale object `Charts`.
   ============================================================ */

const Charts = (function () {
  'use strict';

  // We bewaren de Chart-instanties zodat we ze kunnen vernietigen
  // voor we opnieuw tekenen (anders stapelen ze op elkaar).
  let painChart = null;
  let medChart = null;

  // Vaste kleuren voor de drie dagdelen (duidelijk van elkaar te onderscheiden;
  // bewust GEEN groen/oranje/rood, zodat de kleur het dagdeel aanduidt en niet
  // verward wordt met de ernst). Deze kleuren werken in licht én donker thema.
  const PART_COLORS = {
    morning: '#0ea5e9',   // VM  — hemelsblauw
    afternoon: '#f59e0b', // NM  — amber
    evening: '#8b5cf6'    // Avond/Nacht — paars
  };

  // Lees een CSS-kleur uit de huidige thema-variabelen.
  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  // Bouw voor een maand een array met daglabels (1..laatste dag).
  function dayLabels(year, month) {
    const days = new Date(year, month + 1, 0).getDate();
    const labels = [];
    for (let d = 1; d <= days; d++) labels.push(String(d));
    return labels;
  }

  // Zet dagrecords om in per-dag arrays (index 0 = dag 1).
  function buildSeries(year, month, entries) {
    const days = new Date(year, month + 1, 0).getDate();
    const morning = new Array(days).fill(null);
    const afternoon = new Array(days).fill(null);
    const evening = new Array(days).fill(null);
    const medCount = new Array(days).fill(0);

    entries.forEach(function (e) {
      const day = parseInt(e.date.slice(8, 10), 10);
      const i = day - 1;
      if (i < 0 || i >= days) return;
      morning[i] = e.pain.morning;
      afternoon[i] = e.pain.afternoon;
      evening[i] = e.pain.evening;
      medCount[i] = Array.isArray(e.medication) ? e.medication.length : 0;
    });
    return { morning, afternoon, evening, medCount };
  }

  // Gemeenschappelijke opties (assen 0–10, thema-kleuren).
  function baseOptions(max) {
    const grid = cssVar('--border');
    const text = cssVar('--text-muted');
    return {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { labels: { color: cssVar('--text') } },
        tooltip: { enabled: true }
      },
      scales: {
        x: { ticks: { color: text }, grid: { color: grid } },
        y: {
          beginAtZero: true,
          max: max,
          ticks: { color: text, stepSize: max === 10 ? 2 : 1 },
          grid: { color: grid }
        }
      }
    };
  }

  /* ---------- Grafiek 1: hoofdpijnscores ----------
     Gegroepeerde staafgrafiek: per dag staan VM, NM en Avond/Nacht als
     drie staafjes naast elkaar. Zo zie je per dag meteen het verloop
     binnen de dag (de evolutie VM -> NM -> Avond).                      */
  function renderPain(canvasId, year, month, entries) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === 'undefined') return;
    const labels = dayLabels(year, month);
    const s = buildSeries(year, month, entries);

    // De drie staafjes van één dag dicht bij elkaar, met een duidelijke
    // tussenruimte tot de volgende dag.
    const group = { categoryPercentage: 0.8, barPercentage: 0.95 };

    if (painChart) painChart.destroy();
    painChart = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [
          Object.assign({ label: 'VM', data: s.morning,
            backgroundColor: PART_COLORS.morning, borderRadius: 2 }, group),
          Object.assign({ label: 'NM', data: s.afternoon,
            backgroundColor: PART_COLORS.afternoon, borderRadius: 2 }, group),
          Object.assign({ label: 'Avond/Nacht', data: s.evening,
            backgroundColor: PART_COLORS.evening, borderRadius: 2 }, group)
        ]
      },
      options: baseOptions(10)
    });
  }

  // Vaste kleuren per medicatiesoort (één kleur per vaste medicatie,
  // plus een grijze voor 'Andere'). Zo zie je in de grafiek welke
  // medicatie op welke dag genomen is.
  function medColorList() {
    return ['#0d9488', '#f59e0b', '#6366f1', '#ec4899', '#22c55e', '#94a3b8'];
  }

  // Splits de medicatie-innames per dag op PER SOORT.
  // Geeft { datasets: [{ name, data: [per dag het aantal innames] }, ...] }.
  // De namen komen uit de instellingen (de 5 vaste medicaties); innames
  // van een niet-geconfigureerde soort komen onder 'Andere'.
  function buildMedBreakdown(year, month, entries) {
    const days = new Date(year, month + 1, 0).getDate();
    const names = (Store.getSettings().medications || []).filter(function (n) { return n; });
    const counts = {};
    names.forEach(function (n) { counts[n] = new Array(days).fill(0); });
    const other = new Array(days).fill(0);
    let hasOther = false;

    entries.forEach(function (e) {
      const day = parseInt(e.date.slice(8, 10), 10);
      const i = day - 1;
      if (i < 0 || i >= days) return;
      (e.medication || []).forEach(function (m) {
        if (!m || !m.type) return;
        if (counts[m.type]) counts[m.type][i]++;
        else { other[i]++; hasOther = true; }
      });
    });

    const datasets = names.map(function (n) { return { name: n, data: counts[n] }; });
    if (hasOther) datasets.push({ name: 'Andere', data: other });
    return { datasets: datasets };
  }

  /* ---------- Grafiek 2: medicatie-innames per soort ----------
     Gestapelde staafgrafiek: per dag één staaf, opgedeeld in gekleurde
     stukken per medicatiesoort. De legende toont welke kleur bij welke
     medicatie hoort.                                                     */
  function renderMedication(canvasId, year, month, entries) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === 'undefined') return;
    const labels = dayLabels(year, month);
    const bd = buildMedBreakdown(year, month, entries);
    const colors = medColorList();

    // Hoogste dagtotaal bepalen (gestapeld), met een minimum van 3.
    const days = labels.length;
    let maxMed = 3;
    for (let i = 0; i < days; i++) {
      let tot = 0;
      bd.datasets.forEach(function (d) { tot += (d.data[i] || 0); });
      if (tot > maxMed) maxMed = tot;
    }

    const datasets = bd.datasets.map(function (d, idx) {
      return {
        label: d.name,
        data: d.data,
        backgroundColor: colors[idx % colors.length],
        borderRadius: 2,
        stack: 'med'              // alles op dezelfde stapel per dag
      };
    });

    const opt = baseOptions(maxMed);
    opt.scales.x.stacked = true;  // staven per dag stapelen
    opt.scales.y.stacked = true;
    opt.scales.y.ticks.stepSize = 1; // hele innames

    if (medChart) medChart.destroy();
    medChart = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: { labels: labels, datasets: datasets },
      options: opt
    });
  }

  // Beide grafieken opnieuw tekenen.
  function renderAll(year, month, entries) {
    renderPain('chart-pain', year, month, entries);
    renderMedication('chart-med', year, month, entries);
  }

  // Grafieken vernietigen (bv. wanneer we van scherm wisselen).
  function destroy() {
    if (painChart) { painChart.destroy(); painChart = null; }
    if (medChart) { medChart.destroy(); medChart = null; }
  }

  return { renderAll, renderPain, renderMedication, destroy, buildSeries, buildMedBreakdown, medColorList };
})();
