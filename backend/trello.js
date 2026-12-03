// Scrittura della checklist approvata sulla bacheca Trello della commessa.
//
// Il browser manda le voci da scrivere (quelle con il flag nella checklist:
// "Confermato" e "Chiarito dal PM"). Il servizio le ACCORPA nelle schede
// della bacheca che corrispondono alle sezioni dell'app (A ALTEZZE, B SOPPALCHI,
// C CHIUSURE PERIMETRALI, D APPENDIMENTI, E CIELINATURE, F SICUREZZA, G FORMA E
// FINITURE, H SCADENZE, I TIMING MONTAGGIO e TIMING SMONTAGGIO, J ACCESSI E
// MEZZI): in fondo alla descrizione
// di ciascuna scheda aggiunge un blocco "Scheda regolamenti WES" con le voci,
// il testo della fonte, documento, pagina e paragrafo. Il testo scritto a mano
// dai PM resta com'è, e così il titolo. Se la scheda standard non c'è, la crea.
//
// Il blocco contiene solo le voci (nome, stato, riga che le spiega,
// riferimento), senza intestazioni né contrassegni: per sostituirlo a una nuova
// approvazione il servizio riceve dal file di lavoro il testo scritto la volta
// precedente (`blocchi`) e lo cerca nella descrizione. I blocchi con il
// contrassegno delle versioni precedenti si riconoscono ancora e si tolgono. Il commento del PM su una voce diventa un
// commento Trello della scheda e si sovrascrive. Le schede "una per voce"
// della versione precedente vengono archiviate. Le schede toccate dall'app
// prendono l'etichetta verde se l'app ci ha scritto (la descrizione ha del
// testo), rossa se restano vuote.
//
// Chiave e token (TRELLO_KEY, TRELLO_TOKEN) restano sul servizio. Nulla resta
// sul server.

import { nomeDocumento } from './consegna.js';

export class ErroreTrello extends Error {
  constructor(messaggio, codice = 'trello') {
    super(messaggio);
    this.name = 'ErroreTrello';
    this.codice = codice;
  }
}

const API = 'https://api.trello.com/1';
const CONTRASSEGNO = 'scheda-regolamenti-wes';
const LIMITE_DESCRIZIONE = 16000; // Trello ne accetta 16384

// Liste della bacheca (struttura comune delle bacheche di commessa).
export const LISTE = {
  progettazione: 'INFORMAZIONI PER PROGETTAZIONE',
  info: 'INFO FIERA',
  documenti: 'DOCUMENTI FIERA'
};

/**
 * Schede della bacheca, una per sezione dell'app (la sezione I si divide tra
 * montaggio e smontaggio, che sulla bacheca hanno due schede). `nome`: titolo
 * con cui si crea se manca; `riconosci`: inizi di titolo con cui si ritrova
 * nella sua lista (titolo senza accenti né punteggiatura, in minuscolo).
 * Riferimento: la bacheca modello "Regolamenti fiera test".
 */
export const GRUPPI = [
  { id: 'altezze', sezione: 'A', nome: 'ALTEZZE', lista: 'progettazione', riconosci: [/^altezz/, /^walls?\b/, /^height/] },
  { id: 'soppalchi', sezione: 'B', nome: 'SOPPALCHI', lista: 'progettazione', riconosci: [/^soppalc/, /^sospensioni e soppalchi/, /^doppio piano/, /^two stor/, /^double deck/, /^mezzanin/] },
  { id: 'chiusure', sezione: 'C', nome: 'CHIUSURE PERIMETRALI', lista: 'progettazione', riconosci: [/^chiusur/, /^pareti perimetral/, /^walling/] },
  { id: 'appendimenti', sezione: 'D', nome: 'APPENDIMENTI', lista: 'progettazione', riconosci: [/^appendiment/, /^rigging/] },
  { id: 'cielinature', sezione: 'E', nome: 'CIELINATURE', lista: 'progettazione', riconosci: [/^cielin/, /^ceiling/, /^controsoffitt/] },
  { id: 'sicurezza', sezione: 'F', nome: 'SICUREZZA', lista: 'info', riconosci: [/^sicurezza/, /^antincendio/, /^fire safety/] },
  { id: 'finiture', sezione: 'G', nome: 'FORMA E FINITURE', lista: 'progettazione', riconosci: [/^forma e finiture/, /^forma finiture/, /^finiture/] },
  { id: 'scadenze', sezione: 'H', nome: 'SCADENZE', lista: 'documenti', riconosci: [/^scadenze/, /^adempimenti/] },
  { id: 'montaggio', sezione: 'I', nome: 'TIMING MONTAGGIO', lista: 'info', riconosci: [/^timing montaggio/, /^montaggio/, /^build up/] },
  { id: 'smontaggio', sezione: 'I', nome: 'TIMING SMONTAGGIO', lista: 'info', riconosci: [/^timing smontaggio/, /^smontaggio/, /^dismantl/, /^tear down/] },
  { id: 'accessi', sezione: 'J', nome: 'ACCESSI E MEZZI', lista: 'info', riconosci: [/^accessi/] }
];
// La data dello stand approval va come scadenza sulla scheda STAND APPROVAL
const RICONOSCI_APPROVAL = [/^stand approval/, /^approval/, /^approvazione/];
const PER_ID = Object.fromEntries(GRUPPI.map((g) => [g.id, g]));

const pulito = (s, n = 4000) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, n);
/** Titolo confrontabile: minuscolo, senza accenti, punteggiatura come spazio. */
export const normale = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Identificativo di una bacheca dal suo indirizzo o dal codice breve. */
export function idBacheca(testo) {
  const t = String(testo || '').trim();
  const m = t.match(/trello\.com\/b\/([A-Za-z0-9]{8})(?:[/?#]|$)/) || t.match(/^([A-Za-z0-9]{8}|[a-f0-9]{24})$/);
  return m ? m[1] : '';
}

/** Scheda della bacheca in cui va una voce: quella della sua sezione. */
export function gruppoDellaVoce(v) {
  if (v.sezione === 'I') {
    const testo = normale(`${v.id} ${v.parametro}`);
    return /disallest|smontagg|sgombero|tear|dismantl/.test(testo) ? 'smontaggio' : 'montaggio';
  }
  const g = GRUPPI.find((x) => x.sezione === v.sezione);
  return g ? g.id : null;
}

const MESI = {
  gennaio: 1, febbraio: 2, marzo: 3, aprile: 4, maggio: 5, giugno: 6, luglio: 7, agosto: 8, settembre: 9, ottobre: 10, novembre: 11, dicembre: 12,
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  gen: 1, feb: 2, mar: 3, apr: 4, mag: 5, giu: 6, lug: 7, ago: 8, set: 9, ott: 10, nov: 11, dic: 12,
  jan: 1, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, dec: 12
};

/**
 * Prima data completa (giorno, mese, anno) scritta nel testo, come scadenza
 * Trello alle 9 del mattino. Senza una data completa non c'è scadenza
 * (per esempio "8 settimane prima dell'apertura").
 */
export function primaData(testo) {
  const t = String(testo || '').toLowerCase();
  const valida = (g, m, a) => {
    const d = new Date(Date.UTC(a, m - 1, g, 8, 0, 0));
    return d.getUTCDate() === g && d.getUTCMonth() === m - 1 && a >= 2000 && a < 2100 ? d.toISOString() : null;
  };
  const candidati = [];
  for (const m of t.matchAll(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/g)) candidati.push([m.index, valida(+m[1], +m[2], +m[3])]);
  for (const m of t.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) candidati.push([m.index, valida(+m[3], +m[2], +m[1])]);
  for (const m of t.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(\d{4})\b/g)) if (MESI[m[2]]) candidati.push([m.index, valida(+m[1], MESI[m[2]], +m[3])]);
  for (const m of t.matchAll(/\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/g)) if (MESI[m[1]]) candidati.push([m.index, valida(+m[2], MESI[m[1]], +m[3])]);
  const buoni = candidati.filter((c) => c[1]).sort((a, b) => a[0] - b[0]);
  return buoni.length ? buoni[0][1] : null;
}

function statoEffettivo(v) {
  const r = v && v.chiarimento;
  if (r && r.tipo === 'chiarito' && v.stato !== 'confermato') return 'chiarito';
  return v && v.stato === 'confermato' ? 'confermato' : null;
}

/**
 * Schede da scrivere, una per gruppo, con le voci da scrivere.
 * @param {object} scheda  { fonti, voci } (solo le voci con il flag)
 * @param {string} data  data dell'approvazione, già formattata (gg/mm/aaaa)
 * @returns {Array<{ gruppo, nome, lista, data, voci: Array, commenti: Array<{voce, testo}>, scadenza }>}
 */
export function preparaSchede(scheda, data = '') {
  if (!scheda || !Array.isArray(scheda.voci)) throw new ErroreTrello('Scheda non valida per Trello.', 'richiesta');
  const fonti = Array.isArray(scheda.fonti) ? scheda.fonti : [];
  const etichetta = (id) => {
    const f = fonti.find((x) => x && x.id === id);
    return f ? nomeDocumento(f.file || id) : pulito(id, 20);
  };
  const conFonti = (t) => pulito(t).replace(/\bf(\d{1,3})\b/g, (m, n) => (fonti.some((x) => x.id === 'f' + n) ? `«${etichetta('f' + n)}»` : m));

  const perGruppo = new Map();
  for (const v of scheda.voci) {
    if (!v || typeof v.id !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(v.id)) continue;
    const st = statoEffettivo(v);
    const g = gruppoDellaVoce(v);
    if (!st || !g) continue;
    const r = v.chiarimento || {};
    // Su Trello vanno solo la riga che spiega la voce e il riferimento
    // (documento, pagina, paragrafo): il testo citato resta nell'app.
    const rif = [];
    for (const c of Array.isArray(v.citazioni) ? v.citazioni : []) {
      if (!c || !c.fonte) continue;
      const par = pulito(c.paragrafo, 80);
      const r1 = `${etichetta(c.fonte)}, p. ${Number(c.pagina) || '?'}${par ? `, ${/^(art|par|§|sez|section|punto|chapter|cap)/i.test(par) ? '' : '§ '}${par}` : ''}`;
      if (!rif.includes(r1)) rif.push(r1);
    }
    const ck = v.checklist || {};
    // testo modificato dal PM nella checklist: prende il posto del valore
    const testoPm = pulito(ck.testo, 1500);
    const voce = {
      voce: v.id,
      parametro: pulito(v.parametro, 200),
      stato: st,
      valore: testoPm || (st === 'confermato' ? conFonti(v.valore) : pulito(r.valore, 1500)),
      modificatoDa: testoPm ? pulito(ck.da, 80) || 'PM' : '',
      fontePm: st === 'chiarito' && r.origine !== 'checklist' ? pulito(r.fonte, 300) : '',
      chiaritoDa: st === 'chiarito' ? pulito(r.da, 80) : '',
      rif,
      commento: pulito(v.checklist && v.checklist.commento, 3000)
    };
    if (!perGruppo.has(g)) perGruppo.set(g, []);
    perGruppo.get(g).push(voce);
  }

  return GRUPPI.filter((g) => perGruppo.has(g.id)).map((g) => {
    const voci = perGruppo.get(g.id);
    return {
      gruppo: g.id,
      nome: g.nome,
      lista: g.lista,
      data: pulito(data, 20),
      voci,
      commenti: voci.filter((v) => v.commento).map((v) => ({ voce: v.voce, testo: `**${v.parametro}**: ${v.commento}` })),
      // data dello stand approval: dalle voci sulla presentazione del progetto
      scadenza: g.id === 'scadenze' ? (voci.filter((v) => /^progetto_approvazione/.test(v.voce)).map((v) => primaData(v.valore)).find(Boolean) || null) : null
    };
  });
}

/**
 * Blocco della scheda da mettere in fondo alla descrizione: per ogni voce il
 * nome e lo stato ("Chiarito da" con il nome di chi l'ha chiarita), la riga
 * che la spiega e il riferimento (documento, pagina, paragrafo). Nient'altro.
 */
export function componiBlocco(s) {
  const righe = [];
  for (const v of s.voci) {
    righe.push(`**${v.parametro}** · ${v.stato === 'confermato' ? 'Confermato' : `Chiarito da ${v.chiaritoDa || 'PM'}`}` +
      (v.modificatoDa ? `, testo modificato da ${v.modificatoDa}` : ''));
    if (v.valore) righe.push(v.valore);
    if (v.rif.length) righe.push(`— ${v.rif.join('; ')}`);
    else if (v.fontePm) righe.push(`— Fonte indicata dal PM: ${v.fontePm}`);
    righe.push('');
  }
  return righe.join('\n').trim();
}

/** Toglie dalla descrizione un testo scritto dall'app (se c'è ancora tale e quale). */
export function togliTesto(desc, testo) {
  const d = String(desc || '');
  const t = String(testo || '').trim();
  const i = t ? d.indexOf(t) : -1;
  if (i < 0) return d;
  const prima = d.slice(0, i).replace(/\s+$/, '');
  const dopo = d.slice(i + t.length).replace(/^\s+/, '');
  return prima && dopo ? `${prima}\n\n${dopo}` : prima || dopo;
}


// ── Descrizioni: blocchi dell'app dentro il testo dei PM ──────────────────

const RE_GRUPPO = new RegExp(CONTRASSEGNO + ':gruppo:([a-z_]+?)(:creata)?(?=`|$|\\s)', 'gm');
// Contrassegno delle schede "una per voce" della versione precedente
const RE_VECCHIA = new RegExp('`' + CONTRASSEGNO + ':(?!gruppo:)[A-Za-z0-9_-]{1,120}`');

/** Gruppi i cui blocchi sono nella descrizione: [{ gruppo, creata }]. */
export function blocchiPresenti(desc) {
  // l'editor di Trello può aggiungere "\" davanti a "_" e "-"
  return [...String(desc || '').replace(/\\([_-])/g, '$1').matchAll(RE_GRUPPO)].map((m) => ({ gruppo: m[1], creata: Boolean(m[2]) }));
}

/** Toglie dalla descrizione il blocco di un gruppo; il resto non si tocca. */
export function togliBlocco(desc, gruppo) {
  const d = String(desc || '');
  const sigla = (CONTRASSEGNO + ':gruppo:' + gruppo).split('').map((ch) => (/[_-]/.test(ch) ? '\\\\?\\' + ch : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('');
  const m = d.match(new RegExp('`?' + sigla + '(?::creata)?`?'));
  if (!m) return d;
  const fine = m.index + m[0].length;
  const inizio = d.lastIndexOf('---', m.index);
  const da = inizio >= 0 && d.slice(inizio, m.index).includes('Scheda regolamenti WES') ? inizio : m.index;
  const prima = d.slice(0, da).replace(/\s+$/, '');
  const dopo = d.slice(fine).replace(/^\s+/, '');
  return (prima && dopo ? `${prima}\n\n${dopo}` : prima || dopo);
}

/**
 * Descrizione con il blocco del gruppo aggiornato, entro il limite di Trello.
 * `precedente`: il testo scritto dall'app all'approvazione precedente.
 * @returns {{ desc: string, blocco: string }}
 */
export function conBlocco(desc, s, precedente = '') {
  const resto = togliTesto(togliBlocco(desc, s.gruppo), precedente);
  let blocco = componiBlocco(s);
  const spazio = LIMITE_DESCRIZIONE - (resto ? resto.length + 2 : 0);
  if (blocco.length > spazio) blocco = blocco.slice(0, Math.max(0, spazio - 2)).trim() + ' …';
  return { desc: resto ? `${resto}\n\n${blocco}` : blocco, blocco };
}

// ── Chiamate all'API ───────────────────────────────────────────────────────

function client({ key, token, fetchFn = fetch }) {
  if (!key || !token) throw new ErroreTrello('Trello non è configurato sul servizio (TRELLO_KEY e TRELLO_TOKEN).', 'configurazione');
  // Chiave e token nell'intestazione, non nell'indirizzo: non finiscono nei log
  const autorizzazione = `OAuth oauth_consumer_key="${key}", oauth_token="${token}"`;
  return async function chiama(metodo, percorso, corpo) {
    let r;
    try {
      r = await fetchFn(API + percorso, {
        method: metodo,
        headers: { Authorization: autorizzazione, Accept: 'application/json', ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
        body: corpo ? JSON.stringify(corpo) : undefined
      });
    } catch {
      throw new ErroreTrello('Trello non risponde. Riprova tra poco.');
    }
    if (r.status === 401) throw new ErroreTrello('Trello ha rifiutato le credenziali del servizio (TRELLO_KEY o TRELLO_TOKEN).', 'configurazione');
    if (r.status === 404) throw new ErroreTrello('Bacheca o scheda Trello non trovata, oppure il servizio non ha accesso alla bacheca.', 'non_trovata');
    if (r.status === 429) throw new ErroreTrello('Trello ha ricevuto troppe richieste: riprova tra un minuto.');
    if (!r.ok) throw new ErroreTrello(`Trello ha risposto con un errore (${r.status}).`);
    const testo = await r.text();
    return testo ? JSON.parse(testo) : null;
  };
}

/**
 * Scrive i gruppi sulla bacheca: aggiorna il blocco dell'app nelle schede
 * standard (o le crea), aggiorna i commenti del PM, toglie i blocchi dei
 * gruppi rimasti senza voci e archivia le schede "una per voce" della versione
 * precedente. Se un passaggio fallisce, si ferma e restituisce ciò che è già
 * stato fatto.
 *
 * @param {object} p
 * @param {string} p.bacheca  codice breve o identificativo della bacheca
 * @param {Array} p.schede  da preparaSchede
 * @param {object} p.precedenti  { idVoce: { carta, commento, testoCommento } } dell'approvazione precedente
 * @param {object} p.blocchi  { gruppo: { carta, testo, creata } } scritti all'approvazione precedente
 * @param {string} p.nomeBacheca  nome da dare alla bacheca (fiera e numero di commessa)
 * @returns {Promise<{ carte, blocchi, schede, voci, create, aggiornate, archiviate, rinominata, errore }>}
 */
export async function scriviSuTrello({ bacheca, schede, precedenti = {}, blocchi = {}, nomeBacheca = '', key, token, fetchFn }) {
  const chiama = client({ key, token, fetchFn });
  const b = await chiama('GET', `/boards/${encodeURIComponent(bacheca)}?fields=name,closed`);
  if (b.closed) throw new ErroreTrello('La bacheca Trello è chiusa.', 'richiesta');

  const liste = await chiama('GET', `/boards/${encodeURIComponent(bacheca)}/lists?filter=open&fields=name`);
  const idLista = {};
  for (const [chiave, nome] of Object.entries(LISTE)) {
    const l = liste.find((x) => normale(x.name) === normale(nome)) || liste.find((x) => normale(x.name).includes(normale(nome)));
    if (l) idLista[chiave] = l.id;
  }
  const mancanti = ['progettazione', 'info'].filter((k) => !idLista[k]).map((k) => `«${LISTE[k]}»`);
  if (mancanti.length) throw new ErroreTrello(`Sulla bacheca ${mancanti.length > 1 ? 'mancano le liste' : 'manca la lista'} ${mancanti.join(' e ')}.`, 'struttura');
  if (!idLista.documenti) idLista.documenti = idLista.info;

  const aperte = await chiama('GET', `/boards/${encodeURIComponent(bacheca)}/cards/open?fields=name,desc,idList,due,pos,idLabels`);
  aperte.sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0));
  const vecchie = aperte.filter((c) => RE_VECCHIA.test(String(c.desc || '')));
  const utilizzabili = aperte.filter((c) => !vecchie.includes(c));
  // gruppo → scheda che contiene già il suo blocco: dal file di lavoro (testo
  // scritto la volta precedente) o dal contrassegno delle versioni precedenti
  const conBloccoDi = new Map();
  for (const [gid, x] of Object.entries(blocchi && typeof blocchi === 'object' ? blocchi : {})) {
    const carta = x && utilizzabili.find((c) => c.id === x.carta);
    if (carta && PER_ID[gid]) conBloccoDi.set(gid, { carta, creata: x.creata === true, testo: String(x.testo || '') });
  }
  for (const c of utilizzabili) for (const x of blocchiPresenti(c.desc)) if (!conBloccoDi.has(x.gruppo)) conBloccoDi.set(x.gruppo, { carta: c, creata: x.creata, testo: '' });

  const esito = { carte: {}, blocchi: {}, schede: {}, voci: 0, create: 0, aggiornate: 0, archiviate: 0, colori: 0, rinominata: null, errore: null };
  // Schede di cui aggiornare il colore: quelle in cui l'app scrive, toglie il
  // suo blocco o cancella un suo commento
  const daColorare = new Set();
  const create = new Set();
  const cambiate = new Set();
  const daScrivere = new Set(schede.map((s) => s.gruppo));
  const scrittaVoce = new Set(schede.flatMap((s) => s.voci.map((v) => v.voce)));

  // Scheda di un gruppo: quella con il suo blocco, poi la scheda standard per
  // titolo nella sua lista (nell'ordine della bacheca), poi una nuova.
  async function schedaDel(gid) {
    const g = PER_ID[gid];
    if (conBloccoDi.has(gid)) return conBloccoDi.get(gid);
    const lista = idLista[g.lista] || idLista.info;
    const standard = utilizzabili.find((c) => c.idList === lista && g.riconosci.some((re) => re.test(normale(c.name))));
    if (standard) return { carta: standard, creata: false };
    const nuova = await chiama('POST', '/cards', { idList: lista, name: g.nome, desc: '', pos: 'bottom' });
    const carta = { id: nuova.id, name: g.nome, desc: '', idList: lista, due: null, idLabels: [] };
    utilizzabili.push(carta);
    create.add(carta.id);
    const x = { carta, creata: true, testo: '' };
    conBloccoDi.set(gid, x);
    return x;
  }

  try {
    // Nome della bacheca: fiera e numero di commessa
    if (nomeBacheca && b.name !== nomeBacheca) {
      await chiama('PUT', `/boards/${encodeURIComponent(bacheca)}`, { name: nomeBacheca });
      esito.rinominata = nomeBacheca;
    }

    for (const s of schede) {
      const { carta, creata, testo } = await schedaDel(s.gruppo);
      const { desc, blocco } = conBlocco(carta.desc, s, testo);
      esito.blocchi[s.gruppo] = { carta: carta.id, testo: blocco, creata };
      let scadenza = {};
      if (s.scadenza) {
        const approval = utilizzabili.find((c) => c.idList === idLista.documenti && RICONOSCI_APPROVAL.some((re) => re.test(normale(c.name))));
        if (approval && approval.id !== carta.id) {
          if (!approval.due) {
            await chiama('PUT', `/cards/${approval.id}`, { due: s.scadenza });
            approval.due = s.scadenza;
            cambiate.add(approval.id);
          }
        } else if ((creata || !carta.due) && carta.due !== s.scadenza) {
          scadenza = { due: s.scadenza };
        }
      }
      if (desc !== carta.desc || scadenza.due) {
        await chiama('PUT', `/cards/${carta.id}`, { desc, ...scadenza });
        carta.desc = desc;
        if (scadenza.due) carta.due = scadenza.due;
        cambiate.add(carta.id);
      }
      esito.schede[s.gruppo] = carta.id;
      esito.voci += s.voci.length;

      // Commenti del PM: uno per voce, sovrascritto alle approvazioni successive.
      // Se il commento precedente è stato cancellato a mano su Trello, si riscrive.
      let presenti = null;
      for (const c of s.commenti) {
        const prima = precedenti[c.voce] || {};
        const collegamento = { carta: carta.id, testoCommento: c.testo };
        if (prima.carta === carta.id && prima.commento && !presenti) {
          presenti = new Set((await chiama('GET', `/cards/${carta.id}/actions?filter=commentCard&limit=1000&fields=id`) || []).map((a) => a.id));
        }
        if (prima.carta === carta.id && prima.commento && presenti.has(prima.commento)) {
          if (prima.testoCommento !== c.testo) await chiama('PUT', `/cards/${carta.id}/actions/${prima.commento}/comments`, { text: c.testo });
          collegamento.commento = prima.commento;
        } else {
          collegamento.commento = (await chiama('POST', `/cards/${carta.id}/actions/comments`, { text: c.testo })).id;
        }
        esito.carte[c.voce] = collegamento;
      }
    }

    // Commenti di voci non più scritte o senza commento: si tolgono
    for (const [voce, p] of Object.entries(precedenti)) {
      if (esito.carte[voce] || !p || !p.commento || !utilizzabili.some((c) => c.id === p.carta)) continue;
      try {
        await chiama('DELETE', `/cards/${p.carta}/actions/${p.commento}/comments`);
        daColorare.add(p.carta);
      } catch (err) {
        if (!(err instanceof ErroreTrello) || err.codice !== 'non_trovata') throw err;
      }
    }

    // Gruppi rimasti senza voci: si toglie il blocco; una scheda creata
    // dall'app che resta vuota si archivia
    for (const [gid, { carta, creata, testo }] of conBloccoDi) {
      if (daScrivere.has(gid)) continue;
      const desc = togliTesto(togliBlocco(carta.desc, gid), testo);
      if (creata && !desc.trim()) {
        await chiama('PUT', `/cards/${carta.id}`, { closed: true });
        esito.archiviate++;
      } else if (desc !== carta.desc) {
        await chiama('PUT', `/cards/${carta.id}`, { desc });
        carta.desc = desc;
        cambiate.add(carta.id);
        daColorare.add(carta.id);
      }
    }

    // Schede "una per voce" della versione precedente
    for (const c of vecchie) {
      await chiama('PUT', `/cards/${c.id}`, { closed: true });
      esito.archiviate++;
    }

    // Colore dell'etichetta: verde se la scheda ha del testo nella
    // descrizione (l'app ci ha scritto le voci, con o senza commento), rosso
    // se è vuota (attività non iniziata). Le etichette di altri colori
    // restano come sono.
    for (const id of Object.values(esito.schede)) daColorare.add(id);
    if (daColorare.size) {
      const etichette = await chiama('GET', `/boards/${encodeURIComponent(bacheca)}/labels?fields=name,color&limit=1000`) || [];
      const famiglia = (id) => {
        const e = etichette.find((x) => x.id === id);
        return e && /^green/.test(e.color || '') ? 'verde' : e && /^red/.test(e.color || '') ? 'rosso' : null;
      };
      const etichettaDi = async (colore) => {
        const trovata = etichette.find((x) => x.color === colore && !String(x.name || '').trim()) || etichette.find((x) => x.color === colore);
        if (trovata) return trovata.id;
        const nuova = await chiama('POST', `/boards/${encodeURIComponent(bacheca)}/labels`, { name: '', color: colore });
        etichette.push({ id: nuova.id, name: '', color: colore });
        return nuova.id;
      };
      for (const id of daColorare) {
        const carta = utilizzabili.find((c) => c.id === id);
        if (!carta || carta.closed) continue;
        const attuali = Array.isArray(carta.idLabels) ? carta.idLabels : [];
        const verdi = attuali.filter((x) => famiglia(x) === 'verde');
        const rosse = attuali.filter((x) => famiglia(x) === 'rosso');
        const [giusto, giuste, sbagliate] = String(carta.desc || '').trim() ? ['green', verdi, rosse] : ['red', rosse, verdi];
        let cambiata = false;
        if (!giuste.length) { await chiama('POST', `/cards/${id}/idLabels`, { value: await etichettaDi(giusto) }); cambiata = true; }
        for (const x of sbagliate) { await chiama('DELETE', `/cards/${id}/idLabels/${x}`); cambiata = true; }
        if (cambiata) { esito.colori++; cambiate.add(id); }
      }
    }
  } catch (err) {
    if (!(err instanceof ErroreTrello)) throw err;
    esito.errore = err.message;
    // le voci non ancora scritte tengono il collegamento precedente
    for (const [voce, p] of Object.entries(precedenti)) if (!esito.carte[voce] && scrittaVoce.has(voce)) esito.carte[voce] = p;
    for (const [gid, x] of Object.entries(blocchi || {})) if (!esito.blocchi[gid]) esito.blocchi[gid] = x;
  }
  esito.create = create.size;
  esito.aggiornate = [...cambiate].filter((id) => !create.has(id)).length;
  return esito;
}
