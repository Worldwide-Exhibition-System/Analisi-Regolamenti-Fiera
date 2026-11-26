// PDF di consegna, generato dal servizio con PDFKit (decisione del 26/11/2026:
// il pulsante "Salva PDF" scarica direttamente il file, al posto della stampa
// del browser prevista dalla decisione 8 delle specifiche).
//
// Il servizio riceve la scheda dal browser e restituisce il file: non conserva
// nulla. Il documento è schematico: intestazione con la dicitura fissa (che
// lettura.js usa per riconoscere il PDF di consegna se viene ricaricato),
// riepilogo, poi le sezioni A-J con le voci raggruppate per stato in elenchi
// puntati. Nessun dato nuovo: valori, motivi e risposte sono quelli della
// scheda, con fonte e pagina; nessuna conversione.

import { createRequire } from 'node:module';
import path from 'node:path';
import PDFDocument from 'pdfkit';

import { SEZIONI } from './parametri.js';
import { DICITURA_CONSEGNA } from './lettura.js';

const require = createRequire(import.meta.url);
const CARTELLA_FONT = path.join(path.dirname(require.resolve('dejavu-fonts-ttf/package.json')), 'ttf');
const FONT = {
  regolare: path.join(CARTELLA_FONT, 'DejaVuSans.ttf'),
  grassetto: path.join(CARTELLA_FONT, 'DejaVuSans-Bold.ttf'),
  corsivo: path.join(CARTELLA_FONT, 'DejaVuSans-Oblique.ttf'),
  titolo: path.join(CARTELLA_FONT, 'DejaVuSansCondensed-Bold.ttf'),
  mono: path.join(CARTELLA_FONT, 'DejaVuSansMono.ttf')
};

export class ErrorePdf extends Error {
  constructor(messaggio) {
    super(messaggio);
    this.name = 'ErrorePdf';
  }
}

// Stati come nella pagina: tre dall'estrazione, tre dalle risposte del PM
export const ORDINE_STATI = ['confermato', 'chiarito', 'da_verificare', 'in_attesa', 'non_specificato', 'non_applicabile'];
const STATI = {
  confermato: { nome: 'Confermato', colore: '#15803d', forma: 'cerchio' },
  chiarito: { nome: 'Chiarito dal PM', colore: '#1d4ed8', forma: 'quadrato' },
  da_verificare: { nome: 'Da verificare', colore: '#b45309', forma: 'triangolo' },
  in_attesa: { nome: 'In attesa', colore: '#6d28d9', forma: 'rombo' },
  non_specificato: { nome: 'Non specificato', colore: '#b42318', forma: 'anello' },
  non_applicabile: { nome: 'Non applicabile', colore: '#667085', forma: 'trattino' }
};
const RUOLI = { ente: 'Ente fiera', organizzatore: 'Organizzatore', altro: 'Altra fonte' };
// Tinte delle sezioni (le stesse della pagina)
const TINTE = { A: [214, 46], B: [18, 58], C: [150, 36], D: [268, 40], E: [338, 42], F: [88, 36], G: [300, 34], H: [186, 40], I: [240, 38], J: [30, 24] };

const TESTO = '#1d2433';
const GRIGIO = '#5b6475';
const LINEA = '#c5cad3';

/** Stato con cui la voce si mostra: la risposta del PM prevale, mai su una voce confermata. */
export function statoEffettivo(v) {
  const r = v && v.chiarimento;
  if (r && ['chiarito', 'in_attesa', 'non_applicabile'].includes(r.tipo) && v.stato !== 'confermato') return r.tipo;
  return ['confermato', 'da_verificare', 'non_specificato'].includes(v && v.stato) ? v.stato : 'da_verificare';
}

export function conteggi(voci) {
  const c = Object.fromEntries(ORDINE_STATI.map((k) => [k, 0]));
  for (const v of voci) c[statoEffettivo(v)]++;
  return c;
}

const pulito = (s, n = 4000) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);

function hslEsadecimale(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))).toString(16).padStart(2, '0');
  return `#${f(0)}${f(8)}${f(4)}`;
}

/**
 * Contenuto del documento, separato dal disegno: così si può controllare nei
 * test senza leggere il PDF.
 * @param {object} scheda  { fiera, fonti, voci }
 * @param {object} intestazione  { commessa, pm, ultimoIntervento, data } preparati dal browser
 */
export function contenutoConsegna(scheda, intestazione = {}) {
  if (!scheda || !Array.isArray(scheda.voci)) throw new ErrorePdf('Scheda non valida per il PDF.');
  const fonti = (Array.isArray(scheda.fonti) ? scheda.fonti : []).slice(0, 30);
  const etichetta = (id) => {
    const f = fonti.find((x) => x && x.id === id);
    return f ? nomeDocumento(f.file || id) : pulito(id, 20);
  };
  const conFonti = (t) => pulito(t).replace(/\bf(\d{1,3})\b/g, (m, n) => (fonti.some((x) => x.id === 'f' + n) ? `«${etichetta('f' + n)}»` : m));
  // Fonte di una voce: solo documento, pagina e, se ritrovato, paragrafo.
  // Il testo citato non entra mai nel PDF (resta nella scheda dell'app).
  const riferimento = (v) => {
    const perFonte = new Map();
    for (const c of Array.isArray(v.citazioni) ? v.citazioni : []) {
      if (!c) continue;
      if (!perFonte.has(c.fonte)) perFonte.set(c.fonte, []);
      let par = pulito(c.paragrafo, 80);
      // un paragrafo che ripete il nome del documento non aggiunge nulla
      if (par && etichetta(c.fonte).toLowerCase().includes(par.toLowerCase())) par = '';
      const p = `p. ${Number(c.pagina) || '?'}${par ? `, ${/^(art|par|§|sez|section|punto|chapter|cap)/i.test(par) ? '' : '§ '}${par}` : ''}`;
      if (!perFonte.get(c.fonte).includes(p)) perFonte.get(c.fonte).push(p);
    }
    return [...perFonte].map(([f, pp]) => `${etichetta(f)}, ${pp.join('; ')}`).join(' · ');
  };
  const quando = (r) => [pulito(r.da, 80), pulito(r.il ? dataBreve(r.il) : '', 30)].filter(Boolean).join(', ');

  const lettere = SEZIONI.map((s) => s.lettera);
  const voci = scheda.voci.filter((v) => v && typeof v.id === 'string' && lettere.includes(v.sezione))
    .map((v, i) => ({ v, i }))
    .sort((a, b) => lettere.indexOf(a.v.sezione) - lettere.indexOf(b.v.sezione) || a.i - b.i)
    .map((x) => x.v);
  const c = conteggi(voci);
  const aperte = c.da_verificare + c.non_specificato;
  const commessa = pulito(intestazione.commessa, 20);
  const pm = pulito(intestazione.pm, 120);

  const riga = (v, k) => {
    const r = v.chiarimento || {};
    const rif = riferimento(v);
    const valore = conFonti(v.valore);
    // Righe sotto la voce, nell'ordine: risposta del PM, valore del
    // regolamento, motivo, nota, e per ultima la fonte.
    const voce = { parametro: pulito(v.parametro, 300), valore: '', rif: '', note: [] };
    let etichettaRif = 'Fonte';
    const dalRegolamento = () => {
      if (!valore) return;
      voce.note.push({ testo: `Dal regolamento: ${valore}` });
      voce.rif = rif;
      etichettaRif = 'Fonte del regolamento';
    };
    if (k === 'confermato') Object.assign(voce, { valore, rif });
    if (k === 'chiarito') {
      voce.valore = pulito(r.valore, 600);
      voce.note.push({ testo: `Chiarito dal PM · fonte: ${pulito(r.fonte, 300) || 'non indicata'}${quando(r) ? ' · ' + quando(r) : ''}` });
      dalRegolamento();
    }
    if (k === 'da_verificare') {
      Object.assign(voce, { valore: valore || 'nessun valore certo', rif });
      voce.note.push({ testo: `Da verificare: ${conFonti(v.motivo) || 'passaggio da verificare'}`, evidenza: true });
    }
    if (k === 'in_attesa') {
      voce.valore = `in attesa di risposta da ${pulito(r.chi, 200) || 'non indicato'}${r.dal ? ', dal ' + pulito(r.dal, 30) : ''}`;
      dalRegolamento();
    }
    if (k === 'non_applicabile' && quando(r)) voce.note.push({ testo: `Segnato non applicabile: ${quando(r)}` });
    if (r.nota && k !== 'non_applicabile' && k !== 'confermato') voce.note.push({ testo: `Nota: ${pulito(r.nota, 400)}` });
    if (voce.rif) voce.note.push({ testo: `${etichettaRif}: ${voce.rif}`, fonte: true });
    return voce;
  };

  return {
    dicitura: DICITURA_CONSEGNA,
    mancanti: !pm || !/^\d{3}-\d{4}$/.test(commessa),
    fiera: pulito(scheda.fiera && scheda.fiera.nome, 120) || 'Fiera',
    versione: aperte
      ? { bozza: true, titolo: 'Bozza', dettaglio: `${aperte} ${aperte === 1 ? 'voce ancora aperta' : 'voci ancora aperte'} · salvata il ${pulito(intestazione.data, 20)}` }
      : { bozza: false, titolo: `Versione del giorno ${pulito(intestazione.data, 20)}`, dettaglio: c.in_attesa ? `${c.in_attesa} ${c.in_attesa === 1 ? 'voce in attesa' : 'voci in attesa'} di risposta` : '' },
    dati: [
      ['Fiera', pulito(scheda.fiera && scheda.fiera.nome, 120)],
      ['Date', pulito(scheda.fiera && scheda.fiera.date, 80)],
      ['Numero commessa', commessa],
      ['Nome PM', pm],
      ['Ultimo intervento', pulito(intestazione.ultimoIntervento, 120)]
    ],
    fonti: fonti.map((f) => `${RUOLI[f.ruolo] || 'Fonte'}: ${pulito(f.file, 200)}${f.pagine ? ` (${Number(f.pagine) || '?'} pp.)` : ''}`),
    conteggi: c,
    daChiudere: voci.filter((v) => ['da_verificare', 'non_specificato'].includes(statoEffettivo(v))).map((v) => ({
      sezione: v.sezione,
      parametro: pulito(v.parametro, 300),
      motivo: statoEffettivo(v) === 'non_specificato' ? 'non trattato dalle fonti' : conFonti(v.motivo)
    })),
    inAttesa: voci.filter((v) => statoEffettivo(v) === 'in_attesa').map((v) => ({
      sezione: v.sezione,
      parametro: pulito(v.parametro, 300),
      motivo: `da ${pulito(v.chiarimento.chi, 200) || 'non indicato'}${v.chiarimento.dal ? ', dal ' + pulito(v.chiarimento.dal, 30) : ''}`
    })),
    sezioni: SEZIONI.map((s) => {
      const proprie = voci.filter((v) => v.sezione === s.lettera);
      const cs = conteggi(proprie);
      return {
        lettera: s.lettera,
        titolo: s.titolo,
        tinta: hslEsadecimale(...(TINTE[s.lettera] || [222, 8]), 34),
        sintesi: ORDINE_STATI.filter((k) => cs[k]).map((k) => `${STATI[k].nome} ${cs[k]}`).join(' · '),
        gruppi: ORDINE_STATI.map((k) => ({ stato: k, voci: proprie.filter((v) => statoEffettivo(v) === k).map((v) => riga(v, k)) }))
          .filter((g) => g.voci.length)
      };
    })
  };
}

/**
 * Nome leggibile del documento dal nome del file: senza ".pdf", trattini bassi
 * come spazi, caratteri codificati per il web ripristinati (%2C → ",", anche
 * quando il "%" è andato perso nel salvataggio: "Types2C_" → "Types,").
 */
export function nomeDocumento(file) {
  let n = pulito(file, 200).replace(/\.pdf$/i, '');
  try { n = decodeURIComponent(n); } catch { /* nome con un "%" isolato: si lascia com'è */ }
  n = n.replace(/([a-z])2C(?=_|\s|$)/g, '$1,').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
  return n.length > 90 ? n.slice(0, 88) + '…' : n;
}

function dataBreve(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('it-IT', { timeZone: 'Europe/Rome' }) + ' ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
}

// ── Disegno ────────────────────────────────────────────────────────────────

const MARGINE = 34; // circa 12 mm
const PIEDE = 22;

function simbolo(doc, k, x, y, lato = 7) {
  const st = STATI[k];
  const m = lato / 2;
  doc.save();
  if (st.forma === 'cerchio') doc.circle(x + m, y + m, m).fill(st.colore);
  if (st.forma === 'quadrato') doc.rect(x, y, lato, lato).fill(st.colore);
  if (st.forma === 'triangolo') doc.polygon([x + m, y], [x + lato, y + lato], [x, y + lato]).fill(st.colore);
  if (st.forma === 'rombo') doc.polygon([x + m, y], [x + lato, y + m], [x + m, y + lato], [x, y + m]).fill(st.colore);
  if (st.forma === 'anello') doc.lineWidth(1.2).circle(x + m, y + m, m - 0.6).stroke(st.colore);
  if (st.forma === 'trattino') doc.rect(x, y + m - 1, lato, 2).fill(st.colore);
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
  doc.font('titolo').fontSize(14).fillColor(d.versione.bozza ? '#92400e' : TESTO)
    .text(d.versione.titolo.toUpperCase() + (d.versione.dettaglio ? '  ' : ''), { width: larghezza, continued: Boolean(d.versione.dettaglio) });
  if (d.versione.dettaglio) doc.font('regolare').fontSize(9).fillColor(GRIGIO).text(d.versione.dettaglio);
  doc.moveDown(0.6);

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
  const sottotitolo = (k, testo, n) => {
    spazio(48);
    doc.moveDown(0.35);
    const y = doc.y;
    if (k) simbolo(doc, k, sinistra, y + 2.5);
    doc.font('grassetto').fontSize(9.5).fillColor(TESTO).text(testo, sinistra + (k ? 12 : 0), y, { continued: true });
    doc.font('regolare').fillColor(GRIGIO).text(`  (${n})`);
    doc.moveDown(0.15);
  };
  // Voce di elenco: pallino, parametro in grassetto, valore, poi le righe
  // sotto (note e, per ultima, la fonte).
  const rientro = 11;
  // `coda` è un testo grigio sulla stessa riga (stessa dimensione).
  const puntoElenco = ({ testa, valore = '', coda = '', note = [] }) => {
    const w = larghezza - rientro;
    const righeSotto = note;
    doc.font('regolare').fontSize(9.2);
    let h = doc.heightOfString(`${testa}: ${valore}${coda ? ' — ' + coda : ''}`, { width: w });
    doc.fontSize(8.3);
    for (const n of righeSotto) h += doc.heightOfString(n.testo, { width: w }) + 1;
    spazio(Math.min(h + 6, 140));
    const y = doc.y;
    doc.font('regolare').fontSize(9.2).fillColor(TESTO).text('•', sinistra + 2, y, { width: 8 });
    doc.font('grassetto').fontSize(9.2).fillColor(TESTO).text(testa + (valore ? ': ' : ''), sinistra + rientro, y, { width: w, continued: Boolean(valore || coda) });
    if (valore) doc.font('regolare').fillColor(TESTO).text(valore, { continued: Boolean(coda) });
    if (coda) doc.font('regolare').fillColor(GRIGIO).text(` — ${coda}`);
    for (const n of righeSotto) {
      doc.font(n.evidenza ? 'corsivo' : 'regolare').fontSize(8.3).fillColor(n.evidenza ? '#92400e' : GRIGIO)
        .text(n.testo, sinistra + rientro, doc.y + 1, { width: w });
    }
    doc.moveDown(0.45);
  };

  // Riepilogo
  titoloBlocco('Riepilogo');
  {
    // Conteggi in una griglia di tre colonne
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
  sottotitolo('da_verificare', 'Da chiudere', d.daChiudere.length);
  if (!d.daChiudere.length) doc.font('corsivo').fontSize(9).fillColor(GRIGIO).text('Nessuna voce da chiudere.', sinistra, doc.y);
  for (const v of d.daChiudere) puntoElenco({ testa: `${v.sezione} · ${v.parametro}`, coda: v.motivo });
  if (d.inAttesa.length) {
    sottotitolo('in_attesa', 'In attesa di risposta', d.inAttesa.length);
    for (const v of d.inAttesa) puntoElenco({ testa: `${v.sezione} · ${v.parametro}`, coda: v.motivo });
  }
  doc.moveDown(0.4);
  doc.font('regolare').fontSize(7.8).fillColor(GRIGIO).text(
    'Confermato: la citazione contiene il dato ed è stata ritrovata dal software nel PDF. Chiarito dal PM: valore fornito dal PM con la sua fonte, non dal regolamento. ' +
    'Da verificare: passaggio ambiguo, condizionato o con citazione non ritrovata. Non specificato: le fonti caricate non trattano il parametro. ' +
    'Valori nella forma del regolamento, senza conversioni; le citazioni integrali sono nella scheda dell\'app.',
    sinistra, doc.y, { width: larghezza }
  );

  // Sezioni A-J
  for (const s of d.sezioni) {
    titoloBlocco(`${s.lettera}   ${s.titolo}`, s.tinta, s.sintesi);
    if (!s.gruppi.length) doc.font('corsivo').fontSize(9).fillColor(GRIGIO).text('Nessuna prescrizione nelle fonti caricate.', sinistra, doc.y);
    for (const g of s.gruppi) {
      sottotitolo(g.stato, STATI[g.stato].nome, g.voci.length);
      for (const v of g.voci) puntoElenco({ testa: v.parametro, valore: v.valore, note: v.note });
    }
  }

  // Piede su ogni pagina
  const pagine = doc.bufferedPageRange();
  for (let i = 0; i < pagine.count; i++) {
    doc.switchToPage(pagine.start + i);
    const y = doc.page.height - MARGINE - 10;
    doc.page.margins.bottom = 0;
    doc.save().lineWidth(0.6).moveTo(sinistra, y - 4).lineTo(sinistra + larghezza, y - 4).stroke(LINEA).restore();
    const testo = [d.dicitura, d.fiera, d.dati[2][1] ? 'commessa ' + d.dati[2][1] : ''].filter(Boolean).join(' · ');
    doc.font('mono').fontSize(7).fillColor(GRIGIO).text(testo, sinistra, y, { width: larghezza - 70, lineBreak: false });
    doc.text(`pagina ${i + 1} di ${pagine.count}`, sinistra + larghezza - 70, y, { width: 70, align: 'right', lineBreak: false });
  }
  doc.end();
  return fine;
}
