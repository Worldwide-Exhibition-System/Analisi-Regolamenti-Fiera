// Verifica deterministica delle citazioni.
//
// È la parte che rende la scheda affidabile: una voce resta "confermato" solo
// se il codice ritrova ogni citazione, alla lettera, nel testo del PDF alla
// pagina indicata (o in una pagina vicina, e allora la pagina viene corretta).
// Il modello propone, il codice decide.
//
// La normalizzazione riprende reference/verifica/check2.py: virgolette,
// apostrofi e trattini tipografici, sillabazione a fine riga, spazi e
// maiuscole. In più: forma Unicode NFKC (legature come "ﬁ"), trattini rimossi
// su entrambi i lati (così "Multi-\nLevel" e "Multi-Level" coincidono) e
// trattino morbido eliminato.

export const MOTIVO_NON_TROVATA = 'citazione non trovata nel documento';

/** Lunghezza minima (dopo la normalizzazione) perché un frammento sia verificabile. */
export const LUNGHEZZA_MINIMA = 15;

/** Pagine vicine in cui cercare se la citazione non è alla pagina indicata. */
export const DISTANZA_MASSIMA = 2;

export function normalizza(testo) {
  return String(testo ?? '')
    .normalize('NFKC')
    .replace(/[‘’‚‛′´`]/g, "'")
    .replace(/[“”„‟″«»]/g, '"')
    .replace(/[­]/g, '')
    .replace(/[‐‑‒–—―−-]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

/**
 * Divide una citazione nei frammenti che devono comparire tutti, in ordine,
 * nella stessa pagina. Le ellissi ("..." o "…") separano frammenti; quelle in
 * testa o in coda si ignorano.
 */
export function frammenti(citazione) {
  return String(citazione ?? '')
    .split(/\.{3,}|…/)
    .map((f) => f.trim())
    .filter(Boolean);
}

function cercaInTesto(frammentiNormalizzati, testoNormalizzato) {
  let da = 0;
  for (const f of frammentiNormalizzati) {
    const i = testoNormalizzato.indexOf(f, da);
    if (i < 0) return false;
    da = i + f.length;
  }
  return true;
}

function ordineDiRicerca(paginaIndicata, numeroPagine) {
  const ordine = [];
  if (paginaIndicata >= 1 && paginaIndicata <= numeroPagine) ordine.push(paginaIndicata);
  for (let d = 1; d <= DISTANZA_MASSIMA; d++) {
    for (const p of [paginaIndicata - d, paginaIndicata + d]) {
      if (p >= 1 && p <= numeroPagine) ordine.push(p);
    }
  }
  return ordine;
}

/**
 * Prepara le pagine di una fonte per la ricerca (normalizza una volta sola).
 * @param {Array<{ numero: number, testo: string, ocr?: string|null }>} pagine
 */
export function indicizza(pagine) {
  const mappa = new Map();
  for (const p of pagine) {
    mappa.set(p.numero, {
      testo: normalizza(p.testo),
      ocr: p.ocr ? normalizza(p.ocr) : null,
      // testo com'è stampato, per riportare la frase intera della citazione
      grezzo: String(p.testo ?? ''),
      grezzoOcr: p.ocr ? String(p.ocr) : null
    });
  }
  return { numeroPagine: pagine.length ? Math.max(...pagine.map((p) => p.numero)) : 0, pagine: mappa };
}

/**
 * Cerca una citazione in una fonte indicizzata.
 * @returns {{ verificata: boolean, pagina: number|null, metodo: 'testo'|'ocr'|null, motivo?: string }}
 */
export function verificaCitazione(testoCitazione, paginaIndicata, indice) {
  const parti = frammenti(testoCitazione).map(normalizza).filter(Boolean);
  if (!parti.length) return { verificata: false, pagina: null, metodo: null, motivo: 'citazione vuota' };
  if (parti.some((p) => p.length < LUNGHEZZA_MINIMA)) {
    return { verificata: false, pagina: null, metodo: null, motivo: 'citazione troppo breve per essere verificata' };
  }
  if (!indice) return { verificata: false, pagina: null, metodo: null, motivo: 'fonte non disponibile' };

  const numero = Number.parseInt(paginaIndicata, 10);
  for (const p of ordineDiRicerca(Number.isFinite(numero) ? numero : 1, indice.numeroPagine)) {
    const pagina = indice.pagine.get(p);
    if (!pagina) continue;
    if (cercaInTesto(parti, pagina.testo)) return { verificata: true, pagina: p, metodo: 'testo' };
    if (pagina.ocr && cercaInTesto(parti, pagina.ocr)) return { verificata: true, pagina: p, metodo: 'ocr' };
  }
  return { verificata: false, pagina: null, metodo: null, motivo: MOTIVO_NON_TROVATA };
}

// ── Frase intera intorno alla citazione ───────────────────────────────────

/** Caratteri al massimo prima e dopo la citazione nella frase riportata. */
export const MARGINE_FRASE = 600;

// Parole che finiscono con un punto senza chiudere la frase
const ABBREVIAZIONI = new Set(['no', 'nos', 'nr', 'art', 'artt', 'approx', 'ca', 'max', 'min', 'fig', 'figs', 'st', 'mr', 'mrs', 'ms', 'dr', 'incl', 'excl', 'vs', 'pag', 'pagg', 'pp', 'sec', 'par', 'rif', 'tel', 'ft', 'sq', 'lbs', 'cf', 'ref', 'abs', 'bzw', 'ggf', 'inkl']);

/** Il punto (o "!" / "?") in posizione i chiude una frase? */
function fineFrase(t, i) {
  const ch = t[i];
  if (ch !== '.' && ch !== '!' && ch !== '?') return false;
  const dopo = t[i + 1];
  if (dopo !== undefined && !/[\s"'”’)\]»]/.test(dopo)) return false; // "2.5", "www.x.com"
  if (ch !== '.') return true;
  const parola = (t.slice(Math.max(0, i - 12), i).match(/([\p{L}]+)$/u) || [])[1] || '';
  if (parola.length === 1) return false; // iniziali e sigle: "U.L.", "e.g."
  return !ABBREVIAZIONI.has(parola.toLowerCase());
}

const capoverso = (t, i) => t[i] === '\n' && /\n[ \t]*$/.test(t.slice(Math.max(0, i - 4), i)); // riga vuota
// a capo dopo una riga corta senza punto finale (un titolo) e prima di una maiuscola
const dopoTitolo = (t, i) => {
  if (t[i] !== '\n' || !/^[ \t]*\p{Lu}/u.test(t.slice(i + 1, i + 4))) return false;
  const riga = t.slice(t.lastIndexOf('\n', i - 1) + 1, i).trim();
  return riga.length > 0 && riga.length < 60 && !/[.,;:]$/.test(riga);
};

/**
 * Frase del regolamento che contiene la citazione: dall'inizio della frase
 * fino al primo punto dopo la citazione, nella lingua e con le parole del
 * PDF. Serve a dare contesto a chi legge. Null se la citazione non si
 * ritrova nel testo (per esempio citazioni con ellissi su più frasi).
 */
export function fraseIntorno(testoCitazione, grezzo) {
  const t = String(grezzo ?? '');
  const parti = frammenti(testoCitazione).map(normalizza).filter(Boolean);
  if (!t || !parti.length) return null;
  // testo normalizzato carattere per carattere, con la posizione nel testo originale
  let norm = '';
  const pos = [];
  for (let i = 0; i < t.length; i++) {
    const n = normalizza(t[i]);
    for (let k = 0; k < n.length; k++) pos.push(i);
    norm += n;
  }
  let da = 0;
  let inizio = -1;
  for (const f of parti) {
    const i = norm.indexOf(f, da);
    if (i < 0) return null;
    if (inizio < 0) inizio = i;
    da = i + f.length;
  }
  const a = pos[inizio];
  const b = pos[da - 1] + 1;

  let s = Math.max(0, a - MARGINE_FRASE);
  let tagliataPrima = s > 0;
  for (let j = a - 1; j >= Math.max(0, a - MARGINE_FRASE); j--) {
    if (fineFrase(t, j) || capoverso(t, j) || dopoTitolo(t, j) || /[•▪●]/.test(t[j])) { s = j + 1; tagliataPrima = false; break; }
    if (j === 0) { s = 0; tagliataPrima = false; }
  }
  let e = Math.min(t.length, b + MARGINE_FRASE);
  let tagliataDopo = e < t.length;
  if (fineFrase(t, b - 1)) { e = b; tagliataDopo = false; }
  else {
    for (let j = b; j < Math.min(t.length, b + MARGINE_FRASE); j++) {
      if (fineFrase(t, j)) { e = j + 1; tagliataDopo = false; break; }
      if (capoverso(t, j)) { e = j; tagliataDopo = false; break; }
    }
    if (e === t.length) tagliataDopo = false;
  }
  if (tagliataPrima) s = t.indexOf(' ', s) >= 0 && t.indexOf(' ', s) < a ? t.indexOf(' ', s) + 1 : s;
  if (tagliataDopo) { const sp = t.lastIndexOf(' ', e); e = sp > b ? sp : e; }
  const frase = t.slice(s, e)
    .replace(/(\p{L})-[ \t]*\n[ \t]*(\p{Ll})/gu, '$1$2') // sillabazione a fine riga
    .replace(/\s+/g, ' ')
    .trim()
    // pallino di un elenco letto come carattere ("•", "*", o una "e" isolata)
    .replace(/^(?:[•▪●*·–-]|\p{Ll})\s+(?=[\p{Lu}"“(])/u, '');
  return frase ? (tagliataPrima ? '… ' : '') + frase + (tagliataDopo ? ' …' : '') : null;
}

/** Pagine prima della citazione in cui può trovarsi il titolo del paragrafo. */
export const PAGINE_PARAGRAFO = 2;

/**
 * Riferimento del paragrafo (articolo, punto, sezione del regolamento) indicato
 * dal modello per una citazione. Si tiene solo se compare, così com'è, nella
 * pagina della citazione o in una delle due precedenti (il titolo può aprire
 * il paragrafo qualche pagina prima); altrimenti si scarta. Mai inventato.
 * @returns {string|null}
 */
export function verificaParagrafo(paragrafo, pagina, indice) {
  const testo = String(paragrafo ?? '').replace(/\s+/g, ' ').trim();
  const cercato = normalizza(testo);
  if (!indice || cercato.length < 3 || testo.length > 120) return null;
  for (let p = pagina; p >= Math.max(1, pagina - PAGINE_PARAGRAFO); p--) {
    const pag = indice.pagine.get(p);
    if (pag && (pag.testo.includes(cercato) || (pag.ocr && pag.ocr.includes(cercato)))) return testo;
  }
  return null;
}

/**
 * Applica la verifica a una voce e ne fissa lo stato finale.
 *
 * - "confermato" resta tale solo se la voce ha almeno una citazione e tutte
 *   sono state ritrovate; altrimenti scende a "da_verificare".
 * - "da_verificare" e "non_specificato" non salgono mai.
 * - Lo stato proposto dal modello è conservato in `statoProposto`.
 *
 * @param {object} voce  voce con `stato` e `citazioni: [{ fonte, pagina, testo, paragrafo? }]`
 * @param {Map<string, object>} indici  fonte → indice prodotto da `indicizza`
 */
/** Frase intera di una citazione ritrovata, dal testo della sua pagina. */
function fraseDellaCitazione(testo, pagina, metodo, indice) {
  const pag = indice && indice.pagine.get(pagina);
  if (!pag) return null;
  return fraseIntorno(testo, metodo === 'ocr' ? pag.grezzoOcr : pag.grezzo);
}

/**
 * Aggiunge la frase intera alle citazioni già ritrovate di una voce, senza
 * cambiare nient'altro (schede salvate prima che la frase esistesse).
 */
export function conFrasi(voce, indici) {
  if (!Array.isArray(voce.citazioni) || !voce.citazioni.some((c) => c && c.verificata === true && !c.frase && indici.has(c.fonte))) return voce;
  return {
    ...voce,
    citazioni: voce.citazioni.map((c) => {
      if (!c || c.verificata !== true || c.frase || !indici.has(c.fonte)) return c;
      const frase = fraseDellaCitazione(c.testo, Number(c.pagina), c.metodo, indici.get(c.fonte));
      return frase ? { ...c, frase } : c;
    })
  };
}

export function verificaVoce(voce, indici) {
  const citazioni = (voce.citazioni || []).map((c) => {
    const esito = verificaCitazione(c.testo, c.pagina, indici.get(c.fonte));
    const paragrafo = esito.verificata ? verificaParagrafo(c.paragrafo, esito.pagina, indici.get(c.fonte)) : null;
    const frase = esito.verificata ? fraseDellaCitazione(c.testo, esito.pagina, esito.metodo, indici.get(c.fonte)) : null;
    return {
      fonte: c.fonte,
      pagina: esito.verificata ? esito.pagina : c.pagina,
      paginaIndicata: c.pagina,
      testo: c.testo,
      ...(paragrafo ? { paragrafo } : {}),
      ...(frase ? { frase } : {}),
      verificata: esito.verificata,
      metodo: esito.metodo,
      ...(esito.verificata ? {} : { motivo: esito.motivo })
    };
  });

  const statoProposto = voce.stato;
  let stato = statoProposto;
  let motivo = voce.motivo || null;

  if (statoProposto === 'confermato') {
    if (!citazioni.length) {
      stato = 'da_verificare';
      motivo = 'nessuna citazione a sostegno del valore';
    } else if (!citazioni.every((c) => c.verificata)) {
      stato = 'da_verificare';
      const motivi = [...new Set(citazioni.filter((c) => !c.verificata).map((c) => c.motivo))];
      motivo = motivi.length === 1 ? motivi[0] : MOTIVO_NON_TROVATA;
    }
  } else if (!['da_verificare', 'non_specificato'].includes(statoProposto)) {
    stato = 'da_verificare';
    motivo = 'stato non riconosciuto';
  }

  return { ...voce, citazioni, stato, statoProposto, motivo };
}
