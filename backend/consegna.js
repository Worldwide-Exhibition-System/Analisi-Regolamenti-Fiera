// Documento di consegna in Word (.docx), generato dal servizio.
//
// Storia: la decisione 8 delle specifiche prevedeva la stampa del browser; il
// 26/11/2026 il pulsante è diventato "Salva PDF" con un PDF generato qui; il
// 27/11/2026 è diventato "Salva Word".
//
// Il servizio riceve la scheda dal browser e restituisce il file: non conserva
// nulla. Il documento è schematico: intestazione con la dicitura fissa,
// riepilogo con i soli conteggi, poi le sezioni A-J con le voci raggruppate per
// stato in elenchi puntati. Nessun dato nuovo: valori, motivi e risposte sono
// quelli della scheda, con documento, pagina e paragrafo (mai il testo citato).

import { SEZIONI } from './parametri.js';
import { DICITURA_CONSEGNA } from './lettura.js';
import { creaDocx, run, campo, paragrafo, tabella, PAGINA } from './docx.js';

export class ErroreConsegna extends Error {
  constructor(messaggio) {
    super(messaggio);
    this.name = 'ErroreConsegna';
  }
}

// Stati come nella pagina: tre dall'estrazione, tre dalle risposte del PM
export const ORDINE_STATI = ['confermato', 'chiarito', 'da_verificare', 'in_attesa', 'non_specificato', 'non_applicabile'];
const STATI = {
  confermato: { nome: 'Confermato', colore: '#15803d', simbolo: '●' },
  chiarito: { nome: 'Chiarito dal PM', colore: '#1d4ed8', simbolo: '■' },
  da_verificare: { nome: 'Da verificare', colore: '#b45309', simbolo: '▲' },
  in_attesa: { nome: 'In attesa', colore: '#6d28d9', simbolo: '◆' },
  non_specificato: { nome: 'Non specificato', colore: '#b42318', simbolo: '○' },
  non_applicabile: { nome: 'Non applicabile', colore: '#667085', simbolo: '–' }
};
const RUOLI = { ente: 'Ente fiera', organizzatore: 'Organizzatore', altro: 'Altra fonte' };
// Tinte delle sezioni (le stesse della pagina)
const TINTE = { A: [214, 46], B: [18, 58], C: [150, 36], D: [268, 40], E: [338, 42], F: [88, 36], G: [300, 34], H: [186, 40], I: [240, 38], J: [30, 24] };

const TESTO = '#1d2433';
const GRIGIO = '#5b6475';

/** Stato con cui la voce si mostra: la risposta del PM prevale, mai su una voce confermata. */
export function statoEffettivo(v) {
  const r = v && v.chiarimento;
  if (r && ['chiarito', 'in_attesa', 'non_applicabile'].includes(r.tipo) && v.stato !== 'confermato') return r.tipo;
  return ['confermato', 'da_verificare', 'non_specificato'].includes(v && v.stato) ? v.stato : 'da_verificare';
}

/** Voce ancora aperta: da verificare o non specificata. */
export function eAperta(v) {
  return ['da_verificare', 'non_specificato'].includes(statoEffettivo(v));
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
 * test senza leggere il file Word.
 * @param {object} scheda  { fiera, fonti, voci }
 * @param {object} intestazione  { commessa, pm, ultimoIntervento, data } preparati dal browser
 */
export function contenutoConsegna(scheda, intestazione = {}) {
  if (!scheda || !Array.isArray(scheda.voci)) throw new ErroreConsegna('Scheda non valida per il documento di consegna.');
  const fonti = (Array.isArray(scheda.fonti) ? scheda.fonti : []).slice(0, 30);
  const etichetta = (id) => {
    const f = fonti.find((x) => x && x.id === id);
    return f ? nomeDocumento(f.file || id) : pulito(id, 20);
  };
  const conFonti = (t) => pulito(t).replace(/\bf(\d{1,3})\b/g, (m, n) => (fonti.some((x) => x.id === 'f' + n) ? `«${etichetta('f' + n)}»` : m));
  // Fonte di una voce: solo documento, pagina e, se ritrovato, paragrafo.
  // Il testo citato non entra mai nel documento (resta nella scheda dell'app).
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
  const aperte = voci.filter(eAperta).length;
  const commessa = pulito(intestazione.commessa, 20);
  const pm = pulito(intestazione.pm, 120);
  const approvata = scheda.trello && typeof scheda.trello.approvata === 'object' ? scheda.trello.approvata : null;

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
    // Commento della checklist: per una voce chiarita dalla checklist è già il valore
    const ck = v.checklist || {};
    if (pulito(ck.commento) && !(k === 'chiarito' && r.origine === 'checklist')) {
      voce.note.push({ testo: `Commento checklist${ck.esito === 'da_chiarire' ? ' (ancora da chiarire)' : ''}: ${pulito(ck.commento, 600)}${quando(ck) ? ' · ' + quando(ck) : ''}` });
    }
    // Testo della voce modificato dal PM nella checklist: prende il posto del
    // valore, e quello di partenza resta scritto sotto
    if (pulito(ck.testo) && (k === 'confermato' || k === 'chiarito')) {
      const prima = voce.valore;
      voce.valore = pulito(ck.testo, 1500);
      voce.note.unshift({ testo: `Testo modificato dal PM${quando(ck) ? ' (' + quando(ck) + ')' : ''}; ${k === 'confermato' ? 'dal regolamento' : 'prima'}: ${prima}` });
    }
    if (ck.escludi && (k === 'confermato' || k === 'chiarito')) voce.note.push({ testo: 'Esclusa dal PM dalla bacheca Trello' });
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
      ['Ultimo intervento', pulito(intestazione.ultimoIntervento, 120)],
      ...(approvata ? [['Checklist Trello', `approvata da ${pulito(approvata.da, 80) || 'PM'}${approvata.il ? ', ' + dataBreve(approvata.il) : ''}`]] : [])
    ],
    fonti: fonti.map((f) => `${RUOLI[f.ruolo] || 'Fonte'}: ${pulito(f.file, 200)}${f.pagine ? ` (${Number(f.pagine) || '?'} pp.)` : ''}`),
    conteggi: c,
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

const MONO = 'Consolas';
const SIMBOLI = 'Segoe UI Symbol';
const RIENTRO = 284; // rientro del testo delle voci (come l'elenco puntato)

/**
 * Genera il documento Word di consegna.
 * @returns {Buffer}
 */
export function generaWord(scheda, intestazione) {
  const d = contenutoConsegna(scheda, intestazione);
  const parti = [];

  // Intestazione
  parti.push(paragrafo(run(d.dicitura, { font: MONO, pt: 8, colore: GRIGIO }), { dopo: 120 }));
  if (d.mancanti) {
    parti.push(paragrafo(run('Nome PM e numero di commessa mancanti', { b: true, pt: 11.5, colore: '#b42318' }), {
      bordo: { lati: ['top', 'left', 'bottom', 'right'], colore: '#d92d20', spessore: 12 }, dopo: 160
    }));
  }
  parti.push(paragrafo(run(d.fiera, { colore: TESTO }), { stile: 'Title' }));
  parti.push(paragrafo(run('Scheda prescrizioni tecniche per la progettazione dello stand', { pt: 10.5, colore: GRIGIO }), { dopo: 160 }));
  parti.push(paragrafo([
    run(d.versione.titolo, { b: true, pt: 13, maiuscolo: true, colore: d.versione.bozza ? '#92400e' : TESTO }),
    d.versione.dettaglio ? run('   ' + d.versione.dettaglio, { pt: 9, colore: GRIGIO }) : ''
  ], { dopo: 160 }));

  // Dati della commessa e fonti
  const etichettaDati = (t) => paragrafo(run(t, { font: MONO, pt: 7.5, colore: GRIGIO, maiuscolo: true }), { prima: 20 });
  const righeDati = d.dati.map(([e, v]) => [etichettaDati(e), paragrafo(run(v || '—', { pt: 9.5 }))]);
  righeDati.push([etichettaDati('Fonti'), (d.fonti.length ? d.fonti.map((f) => '• ' + f) : ['—']).map((f) => paragrafo(run(f, { pt: 9.5 })))]);
  parti.push(tabella(righeDati, { larghezze: [1700, PAGINA.utile - 1700], margine: 20 }));

  const titoloBlocco = (testo, colore, destra = '') => {
    parti.push(paragrafo(run(testo, { colore, maiuscolo: true }), { stile: 'Heading1', bordo: { lati: ['bottom'], colore, spessore: 10 } }));
    if (destra) parti.push(paragrafo(run(destra, { pt: 8, colore: GRIGIO }), { successivo: true, dopo: 40 }));
  };
  const simbolo = (k) => run(STATI[k].simbolo + ' ', { font: SIMBOLI, colore: STATI[k].colore });

  // Riepilogo: solo i conteggi per stato, in una griglia di tre colonne
  // (due righe per i sei stati)
  titoloBlocco('Riepilogo', TESTO);
  const celle = ORDINE_STATI.map((k) => paragrafo([simbolo(k), run(`${STATI[k].nome}: `, { pt: 9.5 }), run(String(d.conteggi[k]), { b: true, pt: 9.5 })]));
  const terzo = Math.floor(PAGINA.utile / 3);
  const righeConteggi = [];
  for (let i = 0; i < celle.length; i += 3) righeConteggi.push([0, 1, 2].map((j) => celle[i + j] || paragrafo('')));
  parti.push(tabella(righeConteggi, { larghezze: [terzo, terzo, PAGINA.utile - 2 * terzo], margine: 30 }));

  // Sezioni A-J: per ogni voce, il punto dell'elenco e le righe sotto
  for (const s of d.sezioni) {
    titoloBlocco(`${s.lettera}   ${s.titolo}`, s.tinta, s.sintesi);
    if (!s.gruppi.length) {
      parti.push(paragrafo(run('Nessuna prescrizione nelle fonti caricate.', { i: true, pt: 9, colore: GRIGIO })));
      continue;
    }
    for (const g of s.gruppi) {
      parti.push(paragrafo([simbolo(g.stato), run(STATI[g.stato].nome), run(`  (${g.voci.length})`, { colore: GRIGIO })], { stile: 'Heading2' }));
      for (const v of g.voci) {
        // le righe sotto restano sulla stessa pagina del punto
        const ultima = v.note.length - 1;
        parti.push(paragrafo([
          run(v.parametro + (v.valore ? ': ' : ''), { b: true, pt: 9.5 }),
          v.valore ? run(v.valore, { pt: 9.5 }) : ''
        ], { elenco: true, successivo: ultima >= 0, prima: 100 }));
        v.note.forEach((n, i) => {
          parti.push(paragrafo(run(n.testo, { pt: 8.5, i: Boolean(n.evidenza), colore: n.evidenza ? '#92400e' : GRIGIO }),
            { sinistra: RIENTRO, successivo: i < ultima }));
        });
      }
    }
  }
  parti.push(paragrafo(''));

  const grigioMono = { font: MONO, pt: 7, colore: GRIGIO };
  const piede = paragrafo([
    run([d.dicitura, d.fiera, d.dati[2][1] ? 'commessa ' + d.dati[2][1] : ''].filter(Boolean).join(' · '), grigioMono),
    '<w:r><w:tab/></w:r>',
    run('pagina ', grigioMono), campo('PAGE', grigioMono), run(' di ', grigioMono), campo('NUMPAGES', grigioMono)
  ], { tab: PAGINA.utile, bordo: { lati: ['top'], colore: '#c5cad3', spessore: 4 } });

  return creaDocx({
    corpo: parti.join(''),
    piede,
    titolo: `${d.fiera} · Scheda prescrizioni tecniche`,
    soggetto: d.dicitura,
    autore: 'WES'
  });
}
