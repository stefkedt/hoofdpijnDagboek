/* ============================================================
   pdf.js — PDF-export met jsPDF + jspdf-autotable
   ------------------------------------------------------------
   Bouwt een verzorgd maandoverzicht:
     Pagina 1: titel, gegevens, samenvatting, dagelijkse tabel
     Pagina 2: grafiek van de hoofdpijnscores

   Openbare functie:
     PDFExport.generate(year, month, settings, entries, summary)
   ============================================================ */

const PDFExport = (function () {
  'use strict';

  const MONTHS_NL = ['januari', 'februari', 'maart', 'april', 'mei', 'juni',
    'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

  const TEAL = [13, 148, 136];   // huisstijlkleur (RGB)
  const DARK = [30, 41, 59];

  // Medicatie van één dag als meerregelige tekst: "08:30 Sumatriptan".
  function medText(medication) {
    if (!medication || !medication.length) return '';
    return medication
      .map(m => (m.time ? m.time + ' ' : '') + (m.type || ''))
      .join('\n');
  }

  // Bouw de rijen voor de dagelijkse tabel.
  function buildRows(entries) {
    return entries.map(function (e) {
      return [
        e.date.slice(8, 10),                 // dag van de maand
        e.pain.morning,
        e.pain.afternoon,
        e.pain.evening,
        e.symptoms.light ? 'ja' : '',
        e.symptoms.sound ? 'ja' : '',
        e.symptoms.dizziness ? 'ja' : '',
        e.symptoms.nausea ? 'ja' : '',
        medText(e.medication),
        e.triggers.alcoholUnits,
        e.triggers.menstruation ? 'ja' : ''
      ];
    });
  }

  // Chart.js wist het canvas bij elke tekenbeurt, dus een vooraf getekende
  // witte achtergrond verdwijnt. Deze plugin tekent vóór alles telkens een
  // witte rechthoek, zodat de grafiek in de PDF een WITTE achtergrond heeft
  // (anders wordt de transparante achtergrond in JPEG zwart).
  const WHITE_BG = {
    id: 'whiteBg',
    beforeDraw: function (chart) {
      const c = chart.ctx;
      c.save();
      c.globalCompositeOperation = 'destination-over';
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, chart.width, chart.height);
      c.restore();
    }
  };

  // Maak een tijdelijk canvas van vaste grootte (voor scherpe beelden in de PDF).
  function newCanvas() {
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 420;
    return canvas;
  }

  // Daglabels 1..laatste dag van de maand.
  function monthDayLabels(year, month) {
    const labels = [];
    const days = new Date(year, month + 1, 0).getDate();
    for (let d = 1; d <= days; d++) labels.push(String(d));
    return labels;
  }

  // Grafiek 1 (PDF): hoofdpijn per dag, gegroepeerde staven VM/NM/Avond.
  // Geeft een JPEG-dataURL (witte achtergrond) of null.
  function renderChartImage(year, month, entries) {
    if (typeof Chart === 'undefined' || typeof Charts === 'undefined') return null;
    const canvas = newCanvas();
    const labels = monthDayLabels(year, month);
    const s = Charts.buildSeries(year, month, entries);
    const group = { categoryPercentage: 0.8, barPercentage: 0.95 };

    const chart = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      plugins: [WHITE_BG],
      data: {
        labels: labels,
        datasets: [
          Object.assign({ label: 'VM', data: s.morning, backgroundColor: '#0ea5e9' }, group),
          Object.assign({ label: 'NM', data: s.afternoon, backgroundColor: '#f59e0b' }, group),
          Object.assign({ label: 'Avond/Nacht', data: s.evening, backgroundColor: '#8b5cf6' }, group)
        ]
      },
      options: {
        responsive: false,
        animation: false,
        plugins: { legend: { labels: { color: '#0f172a' } } },
        scales: {
          x: { ticks: { color: '#334155' }, grid: { color: '#e2e8f0' } },
          y: { beginAtZero: true, max: 10, ticks: { color: '#334155', stepSize: 2 }, grid: { color: '#e2e8f0' } }
        }
      }
    });

    const url = canvas.toDataURL('image/jpeg', 0.92);
    chart.destroy();
    return url;
  }

  // Grafiek 2 (PDF): medicatie-innames per dag, gestapeld PER SOORT,
  // met een legende zodat je ziet WELKE medicatie genomen is.
  // Geeft een JPEG-dataURL (witte achtergrond) of null.
  function renderMedChartImage(year, month, entries) {
    if (typeof Chart === 'undefined' || typeof Charts === 'undefined') return null;
    const canvas = newCanvas();
    const labels = monthDayLabels(year, month);
    const bd = Charts.buildMedBreakdown(year, month, entries);
    const colors = Charts.medColorList();

    // Hoogste dagtotaal (gestapeld), minimum 3.
    let maxMed = 3;
    for (let i = 0; i < labels.length; i++) {
      let tot = 0;
      bd.datasets.forEach(function (d) { tot += (d.data[i] || 0); });
      if (tot > maxMed) maxMed = tot;
    }

    const datasets = bd.datasets.map(function (d, idx) {
      return { label: d.name, data: d.data, backgroundColor: colors[idx % colors.length], stack: 'med' };
    });

    const chart = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      plugins: [WHITE_BG],
      data: { labels: labels, datasets: datasets },
      options: {
        responsive: false,
        animation: false,
        plugins: { legend: { labels: { color: '#0f172a' } } },
        scales: {
          x: { stacked: true, ticks: { color: '#334155' }, grid: { color: '#e2e8f0' } },
          y: { stacked: true, beginAtZero: true, max: maxMed, ticks: { color: '#334155', stepSize: 1 }, grid: { color: '#e2e8f0' } }
        }
      }
    });

    const url = canvas.toDataURL('image/jpeg', 0.92);
    chart.destroy();
    return url;
  }

  /* ---------- Hoofdfunctie ---------- */
  function generate(year, month, settings, entries, summary) {
    // jsPDF wordt via de UMD-bundel als window.jspdf.jsPDF aangeboden.
    const jsPDFCtor = (window.jspdf && window.jspdf.jsPDF) || window.jsPDF;
    if (!jsPDFCtor) { alert('PDF-bibliotheek kon niet geladen worden.'); return; }

    const doc = new jsPDFCtor({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const marginX = 14;

    /* --- Kop / titelblok --- */
    doc.setFillColor(TEAL[0], TEAL[1], TEAL[2]);
    doc.rect(0, 0, pageW, 26, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(20);
    doc.text('HoofdpijnDagboek', marginX, 16);

    doc.setTextColor(DARK[0], DARK[1], DARK[2]);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    let y = 36;
    const exportDate = new Date();
    const naam = settings.name && settings.name.trim() ? settings.name.trim() : '—';
    doc.text('Naam: ' + naam, marginX, y); y += 6;
    doc.text('Maand: ' + MONTHS_NL[month] + ' ' + year, marginX, y); y += 6;
    doc.text('Datum van export: ' + Store.toISO(exportDate), marginX, y); y += 8;

    /* --- Samenvatting --- */
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('Samenvatting', marginX, y); y += 2;

    const sumRows = [
      ['Dagen met hoofdpijn', String(summary.painDays)],
      ['Gemiddelde score VM', summary.avgMorning],
      ['Gemiddelde score NM', summary.avgAfternoon],
      ['Gemiddelde score Avond', summary.avgEvening],
      ['Dagen met misselijkheid', String(summary.nauseaDays)],
      ['Totaal medicatie-innames', String(summary.medTotal)],
      ['Totaal alcohol-eenheden', String(summary.alcoholTotal)]
    ];
    doc.autoTable({
      startY: y + 2,
      body: sumRows,
      theme: 'plain',
      styles: { fontSize: 10, cellPadding: 1.5 },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 70 }, 1: { halign: 'right', cellWidth: 30 } },
      margin: { left: marginX }
    });
    y = doc.lastAutoTable.finalY + 8;

    /* --- Dagelijkse tabel --- */
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('Dagelijks overzicht', marginX, y);

    const head = [['Dag', 'VM', 'NM', 'Av', 'Licht', 'Geluid', 'Draai', 'Miss', 'Medicatie', 'Alc', 'Menstr']];
    const body = buildRows(entries);

    doc.autoTable({
      startY: y + 3,
      head: head,
      body: body.length ? body : [['—', '', '', '', '', '', '', '', 'Geen gegevens', '', '']],
      theme: 'grid',
      headStyles: { fillColor: TEAL, textColor: 255, fontSize: 8, halign: 'center' },
      styles: { fontSize: 8, cellPadding: 1.5, valign: 'top', overflow: 'linebreak' },
      columnStyles: {
        0: { halign: 'center', cellWidth: 10 },
        1: { halign: 'center', cellWidth: 9 },
        2: { halign: 'center', cellWidth: 9 },
        3: { halign: 'center', cellWidth: 9 },
        4: { halign: 'center', cellWidth: 12 },
        5: { halign: 'center', cellWidth: 13 },
        6: { halign: 'center', cellWidth: 12 },
        7: { halign: 'center', cellWidth: 11 },
        8: { cellWidth: 40 },
        9: { halign: 'center', cellWidth: 10 },
        10: { halign: 'center', cellWidth: 14 }
      },
      margin: { left: marginX, right: marginX }
    });

    /* --- Pagina 2: grafieken (hoofdpijn + medicatie) --- */
    const chartImg = renderChartImage(year, month, entries);
    const medImg = renderMedChartImage(year, month, entries);
    doc.addPage();
    doc.setFillColor(TEAL[0], TEAL[1], TEAL[2]);
    doc.rect(0, 0, pageW, 26, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('Grafieken — ' + MONTHS_NL[month] + ' ' + year, marginX, 16);

    const imgW = pageW - marginX * 2;
    const imgH = imgW * (420 / 900);   // verhouding van het canvas behouden
    let y2 = 36;

    // Grafiek 1: hoofdpijn per dag
    doc.setTextColor(DARK[0], DARK[1], DARK[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('Hoofdpijn per dag (VM / NM / Avond)', marginX, y2);
    y2 += 4;
    if (chartImg) {
      doc.addImage(chartImg, 'JPEG', marginX, y2, imgW, imgH);
      y2 += imgH;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(100, 116, 139);
      doc.text('VM (blauw) · NM (amber) · Avond/Nacht (paars) — schaal 0 t.e.m. 10', marginX, y2 + 6);
      y2 += 16;
    } else {
      doc.setFontSize(11);
      doc.text('Grafiek kon niet gegenereerd worden.', marginX, y2 + 6);
      y2 += 16;
    }

    // Grafiek 2: medicatie-innames per soort
    doc.setTextColor(DARK[0], DARK[1], DARK[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('Medicatie-innames per dag (per soort)', marginX, y2);
    y2 += 4;
    if (medImg) {
      doc.addImage(medImg, 'JPEG', marginX, y2, imgW, imgH);
      y2 += imgH;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(100, 116, 139);
      doc.text('Elke kleur is een medicatiesoort (zie legende) — gestapeld per dag.', marginX, y2 + 6);
    } else {
      doc.setFontSize(11);
      doc.text('Grafiek kon niet gegenereerd worden.', marginX, y2 + 6);
    }

    /* --- Opslaan --- */
    const fileName = 'HoofdpijnDagboek_' + year + '-' + String(month + 1).padStart(2, '0') + '.pdf';
    doc.save(fileName);
  }

  return { generate, MONTHS_NL };
})();
