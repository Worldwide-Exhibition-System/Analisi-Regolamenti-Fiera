// PDF di consegna, generato dal servizio con PDFKit ("Salva PDF").
//
// Storia: il 26/11/2026 il documento di consegna era un PDF generato qui, il
// 27/11 è diventato un Word, il 04/12 la PM ha scelto di tornare al PDF. Il
// contenuto è lo stesso del Word (contenutoConsegna in consegna.js):
// intestazione con la dicitura fissa (che lettura.js usa per riconoscere il
// documento se viene ricaricato), riepilogo con i conteggi, poi le sezioni
// A-J con le voci raggruppate per stato. Con documento, pagina e paragrafo,
// mai il testo citato. Il servizio non conserva nulla.

import { createRequire } from 'node:module';
import path from 'node:path';
import PDFDocument from 'pdfkit';

import { contenutoConsegna, ORDINE_STATI, STATI } from './consegna.js';

const require = createRequire(import.meta.url);
const CARTELLA_FONT = path.join(path.dirname(require.resolve('dejavu-fonts-ttf/package.json')), 'ttf');
const FONT = {
  regolare: path.join(CARTELLA_FONT, 'DejaVuSans.ttf'),
  grassetto: path.join(CARTELLA_FONT, 'DejaVuSans-Bold.ttf'),
  corsivo: path.join(CARTELLA_FONT, 'DejaVuSans-Oblique.ttf'),
  titolo: path.join(CARTELLA_FONT, 'DejaVuSansCondensed-Bold.ttf'),
  mono: path.join(CARTELLA_FONT, 'DejaVuSansMono.ttf')
};

const TESTO = '#1d2433';
const GRIGIO = '#5b6475';
const LINEA = '#c5cad3';
const AMBRA = '#92400e';
// Forme degli stati, come i simboli della pagina e del Word
const FORME = { confermato: 'cerchio', chiarito: 'quadrato', da_verificare: 'triangolo', in_attesa: 'rombo', non_specificato: 'anello', non_applicabile: 'trattino' };

const MARGINE = 34; // circa 12 mm
const PIEDE = 22;

function simbolo(doc, k, x, y, lato = 7) {
  const colore = STATI[k].colore;
  const m = lato / 2;
  doc.save();
  switch (FORME[k]) {
    case 'cerchio': doc.circle(x + m, y + m, m).fill(colore); break;
    case 'quadrato': doc.rect(x, y, lato, lato).fill(colore); break;
    case 'triangolo': doc.polygon([x + m, y], [x + lato, y + lato], [x, y + lato]).fill(colore); break;
    case 'rombo': doc.polygon([x + m, y], [x + lato, y + m], [x + m, y + lato], [x, y + m]).fill(colore); break;
    case 'anello': doc.lineWidth(1.2).circle(x + m, y + m, m - 0.6).stroke(colore); break;
    default: doc.rect(x, y + m - 1, lato, 2).fill(colore);
  }
  doc.restore();
}

/**
 * Genera il PDF di consegna.
 * @returns {Promise<Buffer>}
 */
export async function generaPdf(scheda, intestazione) {
  const d = contenutoConsegna(scheda, intestazione);
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: MARGINE, bottom: MARGINE + PIEDE, left: MARGINE, right: MARGINE },
    bufferPages: true,
    info: { Title: `${d.fiera} · Scheda prescrizioni tecniche`, Author: 'WES', Subject: d.dicitura, Creator: 'Scheda regolamenti fiera WES' }
  });
  for (const [nome, file] of Object.entries(FONT)) doc.registerFont(nome, file);
  const parti = [];
  doc.on('data', (b) => parti.push(b));
  const fine = new Promise((risolvi, rifiuta) => { doc.on('end', () => risolvi(Buffer.concat(parti))); doc.on('error', rifiuta); });

  const sinistra = MARGINE;
  const larghezza = doc.page.width - 2 * MARGINE;
  const fondo = () => doc.page.height - doc.page.margins.bottom;
  const spazio = (h) => { if (doc.y + h > fondo()) doc.addPage(); };

  // Intestazione
  doc.font('mono').fontSize(8).fillColor(GRIGIO).text(d.dicitura, sinistra, MARGINE, { width: larghezza });
  doc.moveDown(0.6);
  if (d.mancanti) {
    const y = doc.y;
    doc.font('grassetto').fontSize(11.5);
    const h = doc.heightOfString('Nome PM e numero di commessa mancanti', { width: larghezza - 16 }) + 12;
    doc.save().lineWidth(1.6).roundedRect(sinistra, y, larghezza, h, 4).stroke('#d92d20').restore();
    doc.fillColor('#b42318').text('Nome PM e numero di commessa mancanti', sinistra + 8, y + 6, { width: larghezza - 16 });
    doc.y = y + h + 8;
  }
  doc.font('titolo').fontSize(26).fillColor(TESTO).text(d.fiera.toUpperCase(), sinistra, doc.y, { width: larghezza });
  doc.font('regolare').fontSize(10.5).fillColor(GRIGIO).text('Scheda prescrizioni tecniche per la progettazione dello stand', { width: larghezza });
  doc.moveDown(0.7);
  doc.font('titolo').fontSize(14).fillColor(d.versione.bozza ? AMBRA : TESTO)
    .text(d.versione.titolo.toUpperCase() + (d.versione.dettaglio ? '  ' : ''), { width: larghezza, continued: Boolean(d.versione.dettaglio) });
  if (d.versione.dettaglio) doc.font('regolare').fontSize(9).fillColor(GRIGIO).text(d.versione.dettaglio);
  doc.moveDown(0.6);

  // Dati della commessa e fonti
  const colonna = 98;
  const rigaDati = (etichetta, valori) => {
    const y = doc.y;
    doc.font('mono').fontSize(7.5).fillColor(GRIGIO).text(etichetta.toUpperCase(), sinistra, y + 1, { width: colonna - 6 });
    let yy = y;
    for (const v of valori) {
      doc.font('regolare').fontSize(9.5).fillColor(TESTO).text(v || '—', sinistra + colonna, yy, { width: larghezza - colonna });
      yy = doc.y + 1;
    }
    doc.y = Math.max(yy, y + 13);
  };
  for (const [e, v] of d.dati) rigaDati(e, [v]);
  rigaDati('Fonti', d.fonti.length ? d.fonti.map((f) => '• ' + f) : ['—']);

  // Titolo di blocco con riga sotto
  const titoloBlocco = (testo, colore = TESTO, destra = '') => {
    spazio(110); // titolo, sottotitolo e almeno una voce sulla stessa pagina
    doc.moveDown(0.9);
    doc.font('titolo').fontSize(14).fillColor(colore).text(testo.toUpperCase(), sinistra, doc.y, { width: larghezza });
    if (destra) doc.font('regolare').fontSize(8).fillColor(GRIGIO).text(destra, sinistra, doc.y + 1, { width: larghezza });
    const yFine = doc.y;
    doc.save().lineWidth(1.2).moveTo(sinistra, yFine + 2).lineTo(sinistra + larghezza, yFine + 2).stroke(colore).restore();
    doc.y = yFine + 7;
  };
  const sottotitolo = (k, n) => {
    spazio(48);
    doc.moveDown(0.35);
    const y = doc.y;
    simbolo(doc, k, sinistra, y + 2.5);
    doc.font('grassetto').fontSize(9.5).fillColor(TESTO).text(STATI[k].nome, sinistra + 12, y, { continued: true });
    doc.font('regolare').fillColor(GRIGIO).text(`  (${n})`);
    doc.moveDown(0.15);
  };
  // Voce: pallino, parametro in grassetto e valore, poi le righe sotto
  // (risposta del PM, motivo, note e per ultima la fonte), sulla stessa pagina
  const rientro = 11;
  const puntoElenco = (v) => {
    const w = larghezza - rientro;
    doc.font('regolare').fontSize(9.2);
    let h = doc.heightOfString(`${v.parametro}: ${v.valore}`, { width: w });
    doc.fontSize(8.3);
    for (const n of v.note) h += doc.heightOfString(n.testo, { width: w }) + 1;
    spazio(Math.min(h + 6, 160));
    const y = doc.y;
    doc.font('regolare').fontSize(9.2).fillColor(TESTO).text('•', sinistra + 2, y, { width: 8 });
    doc.font('grassetto').fontSize(9.2).fillColor(TESTO).text(v.parametro + (v.valore ? ': ' : ''), sinistra + rientro, y, { width: w, continued: Boolean(v.valore) });
    if (v.valore) doc.font('regolare').fillColor(TESTO).text(v.valore);
    for (const n of v.note) {
      doc.font(n.evidenza ? 'corsivo' : 'regolare').fontSize(8.3).fillColor(n.evidenza ? AMBRA : GRIGIO)
        .text(n.testo, sinistra + rientro, doc.y + 1, { width: w });
    }
    doc.moveDown(0.45);
  };

  // Riepilogo: i conteggi per stato in una griglia di tre colonne
  titoloBlocco('Riepilogo');
  {
    const colonnaConteggi = larghezza / 3;
    const y0 = doc.y + 2;
    ORDINE_STATI.forEach((k, i) => {
      const x = sinistra + (i % 3) * colonnaConteggi;
      const y = y0 + Math.floor(i / 3) * 15;
      simbolo(doc, k, x, y + 2.5);
      doc.font('regolare').fontSize(9.5).fillColor(TESTO).text(`${STATI[k].nome}: `, x + 11, y, { continued: true, lineBreak: false });
      doc.font('grassetto').text(String(d.conteggi[k]), { lineBreak: false });
    });
    doc.x = sinistra;
    doc.y = y0 + 2 * 15 + 2;
  }

  // Sezioni A-J
  for (const s of d.sezioni) {
    titoloBlocco(`${s.lettera}   ${s.titolo}`, s.tinta, s.sintesi);
    if (!s.gruppi.length) doc.font('corsivo').fontSize(9).fillColor(GRIGIO).text('Nessuna prescrizione nelle fonti caricate.', sinistra, doc.y);
    for (const g of s.gruppi) {
      sottotitolo(g.stato, g.voci.length);
      for (const v of g.voci) puntoElenco(v);
    }
  }

  // Piede su ogni pagina
  const pagine = doc.bufferedPageRange();
  for (let i = 0; i < pagine.count; i++) {
    doc.switchToPage(pagine.start + i);
    const y = doc.page.height - MARGINE - 10;
    doc.page.margins.bottom = 0;
    doc.save().lineWidth(0.6).moveTo(sinistra, y - 4).lineTo(sinistra + larghezza, y - 4).stroke(LINEA).restore();
    const commessa = (d.dati.find(([e]) => e === 'Numero commessa') || [])[1];
    const testo = [d.dicitura, d.fiera, commessa ? 'commessa ' + commessa : ''].filter(Boolean).join(' · ');
    doc.font('mono').fontSize(7).fillColor(GRIGIO).text(testo, sinistra, y, { width: larghezza - 70, lineBreak: false });
    doc.text(`pagina ${i + 1} di ${pagine.count}`, sinistra + larghezza - 70, y, { width: 70, align: 'right', lineBreak: false });
  }
  doc.end();
  return fine;
}
