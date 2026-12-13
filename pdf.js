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

  // Teken een lijngrafiek van de hoofdpijnscores op een tijdelijk canvas
  // en geef een PNG-dataURL terug (voor op pagina 2).
  // Geeft null terug als Chart.js niet beschikbaar is.
  function renderChartImage(year, month, entries) {
    if (typeof Chart === 'undefined' || typeof Charts === 'undefined') return null;

    // Tijdelijk, onzichtbaar canvas met witte achtergrond (voor in de PDF).
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 420;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const labels = [];
    const days = new Date(year, month + 1, 0).getDate();
    for (let d = 1; d <= days; d++) labels.push(String(d));
    const s = Charts.buildSeries(year, month, entries);

    // Zelfde kleuren als in het overzicht (VM blauw, NM amber, Avond paars).
    const group = { categoryPercentage: 0.8, barPercentage: 0.95 };
    const chart = new Chart(ctx, {
      type: 'bar',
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
        animation: false,               // meteen klaar, geen animatie
        plugins: { legend: { labels: { color: '#0f172a' } } },
        scales: {
          x: { ticks: { color: '#334155' }, grid: { color: '#e2e8f0' } },
          y: { beginAtZero: true, max: 10, ticks: { color: '#334155', stepSize: 2 }, grid: { color: '#e2e8f0' } }
        }
      }
    });

    // JPEG (met witte achtergrond) houdt de PDF klein genoeg om te delen/mailen.
    const url = canvas.toDataURL('image/jpeg', 0.92);
    chart.destroy(); // opruimen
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

    /* --- Pagina 2: grafiek --- */
    const chartImg = renderChartImage(year, month, entries);
    doc.addPage();
    doc.setFillColor(TEAL[0], TEAL[1], TEAL[2]);
    doc.rect(0, 0, pageW, 26, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('Hoofdpijnscores — ' + MONTHS_NL[month] + ' ' + year, marginX, 16);

    doc.setTextColor(DARK[0], DARK[1], DARK[2]);
    if (chartImg) {
      const imgW = pageW - marginX * 2;
      const imgH = imgW * (420 / 900); // verhouding van het canvas behouden
      doc.addImage(chartImg, 'JPEG', marginX, 36, imgW, imgH);
      doc.setFontSize(9);
      doc.setTextColor(100, 116, 139);
      doc.text('Per dag: VM (blauw) · NM (amber) · Avond/Nacht (paars) — schaal 0 t.e.m. 10', marginX, 36 + imgH + 8);
    } else {
      doc.setFontSize(11);
      doc.text('Grafiek kon niet gegenereerd worden.', marginX, 40);
    }

    /* --- Opslaan --- */
    const fileName = 'HoofdpijnDagboek_' + year + '-' + String(month + 1).padStart(2, '0') + '.pdf';
    doc.save(fileName);
  }

  return { generate, MONTHS_NL };
})();
