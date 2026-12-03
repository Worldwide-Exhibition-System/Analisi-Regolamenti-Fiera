import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  preparaSchede, scriviSuTrello, idBacheca, primaData, gruppoDellaVoce, togliBlocco, togliTesto, conBlocco, ErroreTrello
} from '../trello.js';

const scheda = {
  fonti: [{ id: 'f1', file: 'Regolamento_tecnico_2027.pdf', ruolo: 'ente' }],
  voci: [
    { id: 'altezza_max__isola', sezione: 'A', parametro: 'Altezza massima - stand a isola', stato: 'confermato', valore: '6 m',
      citazioni: [{ fonte: 'f1', pagina: 12, paragrafo: 'Art. 4.2', testo: 'Island stands may not exceed 6 m.' }] },
    { id: 'altezza_max__inline', sezione: 'A', parametro: 'Altezza massima - stand in linea', stato: 'da_verificare', valore: '4 m (condizionato)',
      citazioni: [{ fonte: 'f1', pagina: 12, testo: 'Inline stands: 4 m where facility allows.' }],
      chiarimento: { tipo: 'chiarito', valore: 'Confermato con l\'ente: 4 m', origine: 'checklist', da: 'Marianna Bucchi' },
      checklist: { commento: 'Confermato con l\'ente: 4 m', esito: 'chiarito' } },
    { id: 'soppalchi_ammissibilita', sezione: 'B', parametro: 'Soppalchi: ammissibilità', stato: 'confermato', valore: 'ammessi fino a 100 m²',
      citazioni: [{ fonte: 'f1', pagina: 14, testo: 'Double-decker stands up to 100 m².' }] },
    { id: 'alimentazione_dall_alto', sezione: 'D', parametro: 'Alimentazione elettrica dall\'alto', stato: 'confermato', valore: 'possibile',
      citazioni: [{ fonte: 'f1', pagina: 20, testo: 'Power from above is available.' }] },
    { id: 'progetto_approvazione', sezione: 'H', parametro: 'Presentazione del progetto', stato: 'confermato', valore: 'entro il 15/03/2027',
      citazioni: [{ fonte: 'f1', pagina: 3, testo: 'Plans must be submitted by 15 March 2027.' }] },
    { id: 'disallestimento_termine', sezione: 'I', parametro: 'Disallestimento: termine', stato: 'confermato', valore: '12 maggio ore 18',
      citazioni: [{ fonte: 'f1', pagina: 5, testo: 'Stands must be cleared by 6 pm on 12 May.' }] }
  ]
};

test('idBacheca riconosce indirizzo e codice breve', () => {
  assert.equal(idBacheca('https://trello.com/b/OhWTLzlW/pf-ecomondo-2026'), 'OhWTLzlW');
  assert.equal(idBacheca('OhWTLzlW'), 'OhWTLzlW');
  assert.equal(idBacheca('https://evil.example/b/OhWTLzlW'), '');
  assert.equal(idBacheca('../../x'), '');
});

test('gruppoDellaVoce: ogni voce va nella scheda della sua sezione', () => {
  const g = (id, sezione, parametro = '') => gruppoDellaVoce({ id, sezione, parametro });
  assert.equal(g('altezza_max__isola', 'A'), 'altezze');
  assert.equal(g('altezza_max_sospesi', 'B'), 'soppalchi');
  assert.equal(g('soppalchi_superficie_max', 'B'), 'soppalchi');
  assert.equal(g('chiusura_perimetro_max', 'C'), 'chiusure');
  assert.equal(g('alimentazione_dall_alto', 'D'), 'appendimenti');
  assert.equal(g('cielinatura_classe_fuoco', 'E'), 'cielinature');
  assert.equal(g('porte_oblo', 'F'), 'sicurezza');
  assert.equal(g('insegne_grafiche', 'G'), 'finiture');
  assert.equal(g('progetto_penali', 'H'), 'scadenze');
  assert.equal(g('allestimento_termine', 'I'), 'montaggio');
  assert.equal(g('disallestimento_inizio', 'I'), 'smontaggio');
  assert.equal(g('altra_smontaggio_anticipato', 'I', 'Smontaggio anticipato vietato'), 'smontaggio');
  assert.equal(g('orari_manifestazione', 'J'), 'accessi');
  assert.equal(g('mezzi_varchi_merci', 'J'), 'accessi');
  assert.equal(g('x', 'Z'), null);
});

test('preparaSchede accorpa per gruppo con fonte, commenti e scadenza', () => {
  const schede = preparaSchede(scheda, '02/12/2026');
  assert.deepEqual(schede.map((s) => s.gruppo), ['altezze', 'soppalchi', 'appendimenti', 'scadenze', 'smontaggio']);
  const alt = schede[0];
  assert.equal(alt.voci.length, 2);
  assert.equal(alt.commenti.length, 1);
  assert.equal(alt.commenti[0].testo, '**Altezza massima - stand in linea**: Confermato con l\'ente: 4 m');
  assert.equal(schede[3].scadenza, '2027-03-15T08:00:00.000Z');
  assert.equal(schede[3].nome, 'SCADENZE');
  const { desc } = conBlocco('', alt);
  assert.match(desc, /^\*\*Altezza massima - stand a isola\*\* · Confermato\n6 m\n— Regolamento tecnico 2027, p\. 12, Art\. 4\.2\n/);
  assert.match(desc, /\*\*Altezza massima - stand in linea\*\* · Chiarito da Marianna Bucchi\nConfermato con l'ente: 4 m\n— Regolamento tecnico 2027, p\. 12$/);
  // niente testo citato, intestazioni, date o contrassegni
  assert.ok(!desc.includes('Island stands may not exceed') && !desc.includes('> '));
  assert.ok(!/Scheda regolamenti WES|aggiornato il|scheda-regolamenti-wes/.test(desc));
});

test('il blocco dell\'app si sostituisce senza toccare il testo dei PM', () => {
  const [alt] = preparaSchede(scheda);
  const manuale = 'L\'altezza dovrà contenersi entro 6 m.\n\nNota di Andrea: verificare pedana.';
  const una = conBlocco(manuale, alt);
  assert.equal(una.desc, `${manuale}\n\n${una.blocco}`);
  const due = conBlocco(una.desc, { ...alt, voci: alt.voci.slice(0, 1) }, una.blocco);
  assert.equal(due.desc, `${manuale}\n\n${due.blocco}`);
  assert.ok(!due.desc.includes('stand in linea'));
  assert.equal(togliTesto(due.desc, due.blocco), manuale);
  // testo dell'app cambiato a mano in Trello: non si ritrova, e il testo del PM non si tocca
  assert.equal(togliTesto(manuale + '\n\naltro', due.blocco), manuale + '\n\naltro');
});

test('blocchi con il contrassegno della versione precedente: si tolgono', () => {
  const vecchio = 'Testo PM.\n\n---\n**Scheda regolamenti WES** · aggiornato il 02/12/2026\n\n**X** · Confermato\n1 m\n\n`scheda\\-regolamenti\\-wes:gruppo:altezze`';
  assert.equal(togliBlocco(vecchio, 'altezze'), 'Testo PM.');
  const [alt] = preparaSchede(scheda);
  const { desc } = conBlocco(vecchio, alt);
  assert.ok(desc.startsWith('Testo PM.\n\n**Altezza massima - stand a isola**'));
  assert.ok(!desc.includes('scheda'));
});

test('descrizione troppo lunga: si accorcia restando entro il limite', () => {
  const [alt] = preparaSchede(scheda);
  const lungo = { ...alt, voci: Array.from({ length: 60 }, (_, i) => ({ ...alt.voci[0], parametro: 'Voce ' + i, valore: 'x'.repeat(400) })) };
  const { desc } = conBlocco('manuale', lungo);
  assert.ok(desc.length <= 16000);
  assert.ok(desc.startsWith('manuale\n\n**Voce 0**'));
});

// Trello finto: registra le chiamate e tiene schede e commenti in memoria
function trelloFinto({ carte, etichette } = {}) {
  etichette = etichette || [
    { id: 'LG', name: '', color: 'green' }, { id: 'LY', name: '', color: 'yellow' }, { id: 'LR', name: '', color: 'red' }
  ];
  const liste = [
    { id: 'L0', name: 'INFORMAZIONI PER PROGETTAZIONE' }, { id: 'L1', name: 'INFO FIERA' },
    { id: 'L2', name: 'DOCUMENTI FIERA' }, { id: 'L3', name: 'SERVIZI FIERA' }
  ];
  // come la bacheca modello "Regolamenti fiera test"
  carte = carte || [
    { id: 'APS', name: 'APPENDIMENTI', desc: 'servizio', idList: 'L3', due: null, pos: 1 },
    { id: 'OLD', name: 'ALTEZZA MASSIMA: 6 m', desc: 'x\n`scheda-regolamenti-wes:altezza_max__isola`', idList: 'L0', due: null, pos: 900 },
    { id: 'BRI', name: 'BRIEFING', desc: '', idList: 'L0', due: null, pos: 10 },
    { id: 'ALT', name: 'ALTEZZE - PEDANA INCLUSA', desc: 'Testo scritto dal PM.', idList: 'L0', due: null, pos: 50 },
    { id: 'ALX', name: 'ALTEZZA PADIGLIONI (scheda aggiunta dopo)', desc: '', idList: 'L0', due: null, pos: 950 },
    { id: 'SOP', name: 'SOPPALCHI', desc: '', idList: 'L0', due: null, pos: 60 },
    { id: 'APP', name: 'APPENDIMENTI:', desc: '', idList: 'L0', due: null, pos: 70 },
    { id: 'CHI', name: 'CHIUSURA LATI PERIMETRALI:', desc: '', idList: 'L0', due: null, pos: 80 },
    { id: 'POR', name: 'PORTE', desc: '', idList: 'L0', due: null, pos: 90 },
    { id: 'CIE', name: 'CIELINI', desc: '', idList: 'L0', due: null, pos: 100 },
    { id: 'TMO', name: 'TIMING MONTAGGIO:', desc: '', idList: 'L1', due: null, pos: 10 },
    { id: 'TSM', name: 'TIMING SMONTAGGIO:', desc: '', idList: 'L1', due: null, pos: 30 },
    { id: 'SAP', name: 'STAND APPROVAL:', desc: '', idList: 'L2', due: null, pos: 10 }
  ];
  const chiamate = [];
  let n = 0;
  const fetchFn = async (url, opz) => {
    const percorso = url.replace('https://api.trello.com/1', '');
    const corpo = opz.body ? JSON.parse(opz.body) : null;
    chiamate.push({ metodo: opz.method, percorso, corpo, auth: opz.headers.Authorization });
    let dati = {};
    if (opz.method === 'GET' && /^\/boards\/[^/]+\?/.test(percorso)) dati = { name: 'Bacheca', closed: false };
    else if (percorso.includes('/lists')) dati = liste;
    else if (opz.method === 'GET' && percorso.includes('/labels')) dati = etichette;
    else if (opz.method === 'POST' && /^\/boards\/[^/]+\/labels$/.test(percorso)) { dati = { id: 'E' + (++n) }; etichette.push({ id: dati.id, ...corpo }); }
    else if (opz.method === 'POST' && /\/idLabels$/.test(percorso)) { const c = carte.find((x) => x.id === percorso.split('/')[2]); c.idLabels = [...(c.idLabels || []), corpo.value]; }
    else if (opz.method === 'DELETE' && percorso.includes('/idLabels/')) { const [, , id, , l] = percorso.split('/'); const c = carte.find((x) => x.id === id); c.idLabels = (c.idLabels || []).filter((x) => x !== l); }
    else if (percorso.includes('/cards/open')) dati = carte.filter((c) => !c.closed).map((c) => ({ ...c }));
    else if (opz.method === 'POST' && percorso === '/cards') { dati = { id: 'N' + (++n) }; carte.push({ id: dati.id, name: corpo.name, desc: corpo.desc, idList: corpo.idList, due: null }); }
    else if (opz.method === 'GET' && percorso.includes('/actions?filter=commentCard')) {
      dati = (carte.find((x) => x.id === percorso.split('/')[2]).idCommenti || []).map((id) => ({ id }));
    }
    else if (opz.method === 'POST' && percorso.endsWith('/actions/comments')) {
      dati = { id: 'A' + (++n) };
      const c = carte.find((x) => x.id === percorso.split('/')[2]);
      c.badges = { comments: ((c.badges && c.badges.comments) || 0) + 1 };
      c.idCommenti = [...(c.idCommenti || []), dati.id];
    }
    else if (opz.method === 'DELETE' && percorso.endsWith('/comments')) {
      const c = carte.find((x) => x.id === percorso.split('/')[2]);
      c.badges = { comments: Math.max(0, ((c.badges && c.badges.comments) || 0) - 1) };
      c.idCommenti = (c.idCommenti || []).filter((x) => x !== percorso.split('/')[4]);
    }
    else if (opz.method === 'PUT' && /^\/cards\/[^/]+$/.test(percorso)) Object.assign(carte.find((x) => x.id === percorso.split('/')[2]), corpo);
    return { ok: true, status: 200, text: async () => JSON.stringify(dati) };
  };
  return { fetchFn, chiamate, carte, etichette, per: (id) => carte.find((c) => c.id === id) };
}

const scrivi = (t, s, prima = {}, nomeBacheca = '') => scriviSuTrello({ bacheca: 'WqiUATR3', schede: preparaSchede(s), precedenti: prima.carte, blocchi: prima.blocchi, nomeBacheca, key: 'k', token: 't', fetchFn: t.fetchFn });

test('prima approvazione: scrive nelle schede standard, crea solo quelle che mancano', async () => {
  const t = trelloFinto();
  const esito = await scrivi(t, scheda);
  assert.equal(esito.errore, null);
  assert.equal(esito.voci, 6);
  // ALTEZZE: la scheda modello (non un'altra che inizia per "altezz"), testo del PM conservato, titolo non toccato
  assert.ok(t.per('ALT').desc.startsWith('Testo scritto dal PM.\n\n**Altezza massima - stand a isola** · Confermato'));
  assert.equal(esito.blocchi.altezze.carta, 'ALT');
  assert.equal(t.per('ALT').name, 'ALTEZZE - PEDANA INCLUSA');
  assert.equal(t.per('ALX').desc, '');
  assert.match(t.per('SOP').desc, /Soppalchi: ammissibilità/);
  // sezione D nella scheda APPENDIMENTI della lista progettazione, non in quella dei servizi
  assert.match(t.per('APP').desc, /Alimentazione elettrica dall'alto/);
  assert.equal(t.per('APS').desc, 'servizio');
  assert.match(t.per('TSM').desc, /Disallestimento: termine/);
  assert.equal(t.per('TMO').desc, '');
  // sezione H: scheda SCADENZE creata in DOCUMENTI FIERA; la data va come scadenza su STAND APPROVAL
  const scad = t.carte.find((c) => c.name === 'SCADENZE');
  assert.equal(scad.idList, 'L2');
  assert.match(scad.desc, /Presentazione del progetto/);
  assert.equal(esito.blocchi.scadenze.creata, true);
  assert.equal(t.per('SAP').due, '2027-03-15T08:00:00.000Z');
  assert.equal(t.per('SAP').desc, '');
  assert.equal(esito.create, 1);
  // la scheda "una per voce" della versione precedente è archiviata
  assert.equal(t.per('OLD').closed, true);
  assert.equal(esito.archiviate, 1);
  // commento del PM sulla scheda ALTEZZE
  assert.equal(esito.carte['altezza_max__inline'].carta, 'ALT');
  const commento = t.chiamate.find((c) => c.metodo === 'POST' && c.percorso === '/cards/ALT/actions/comments');
  assert.match(commento.corpo.text, /Confermato con l'ente: 4 m/);
  assert.ok(t.chiamate.every((c) => c.auth.includes('oauth_token="t"') && !/key=|token=/.test(c.percorso)));
});

test('seconda approvazione: sostituisce i blocchi, aggiorna il commento, toglie i gruppi vuoti', async () => {
  const t = trelloFinto();
  const prima = await scrivi(t, scheda);
  const modificata = structuredClone(scheda);
  modificata.voci[0].valore = '6,5 m';
  modificata.voci[1].checklist.commento = 'Ente: 4 m solo fronte corsia';
  modificata.voci[1].chiarimento.valore = 'Ente: 4 m solo fronte corsia';
  modificata.voci = modificata.voci.filter((v) => v.id !== 'progetto_approvazione'); // flag tolto
  const t2 = trelloFinto({ carte: t.carte });
  const esito = await scrivi(t2, modificata, prima);
  assert.equal(esito.errore, null);
  assert.equal(esito.create, 0);
  const alt = t2.per('ALT').desc;
  assert.equal((alt.match(/Altezza massima - stand a isola/g) || []).length, 1);
  assert.match(alt, /6,5 m/);
  assert.ok(alt.startsWith('Testo scritto dal PM.'));
  const put = t2.chiamate.find((c) => c.metodo === 'PUT' && c.percorso.endsWith('/comments'));
  assert.equal(put.corpo.text, '**Altezza massima - stand in linea**: Ente: 4 m solo fronte corsia');
  assert.ok(!t2.chiamate.some((c) => c.metodo === 'POST' && c.percorso.endsWith('/actions/comments')));
  // SCADENZE era stata creata dall'app ed è rimasta vuota: archiviata
  assert.equal(t2.carte.find((c) => c.name === 'SCADENZE').closed, true);
  assert.equal(esito.archiviate, 1);
  // la scadenza già messa su STAND APPROVAL non si tocca più
  assert.equal(t2.per('SAP').due, '2027-03-15T08:00:00.000Z');
});

test('senza credenziali o senza le liste della bacheca il servizio lo dice', async () => {
  await assert.rejects(scriviSuTrello({ bacheca: 'WqiUATR3', schede: [], key: '', token: '' }), (e) => e instanceof ErroreTrello && e.codice === 'configurazione');
  const t = trelloFinto();
  const fetchFn = async (url, opz) => (url.includes('/lists')
    ? { ok: true, status: 200, text: async () => JSON.stringify([{ id: 'X', name: 'Da fare' }]) }
    : t.fetchFn(url, opz));
  await assert.rejects(scriviSuTrello({ bacheca: 'WqiUATR3', schede: [], key: 'k', token: 't', fetchFn }), (e) => e.codice === 'struttura');
});

test('errore a metà: restituisce ciò che è stato fatto', async () => {
  const t = trelloFinto();
  let put = 0;
  const fetchFn = async (url, opz) => {
    if (opz.method === 'PUT' && ++put === 2) return { ok: false, status: 500, text: async () => '' };
    return t.fetchFn(url, opz);
  };
  const esito = await scriviSuTrello({ bacheca: 'WqiUATR3', schede: preparaSchede(scheda, '02/12/2026'), key: 'k', token: 't', fetchFn });
  assert.ok(esito.errore);
  assert.equal(esito.schede.altezze, 'ALT');
});

test('primaData riconosce le date complete, non quelle relative', () => {
  assert.equal(primaData('entro il 25.09.2026'), '2026-09-25T08:00:00.000Z');
  assert.equal(primaData('16 dicembre 2026, con risk assessment'), '2026-12-16T08:00:00.000Z');
  assert.equal(primaData('by 15 March 2027'), '2027-03-15T08:00:00.000Z');
  assert.equal(primaData('no later than March 15th, 2027'), '2027-03-15T08:00:00.000Z');
  assert.equal(primaData('8 settimane prima dell\'apertura'), null);
  assert.equal(primaData('31/02/2027'), null);
});

test('STAND APPROVAL con una scadenza scritta a mano: non si cambia', async () => {
  const t = trelloFinto();
  t.per('SAP').due = '2026-09-25T10:10:00.000Z';
  await scrivi(t, scheda);
  assert.equal(t.per('SAP').due, '2026-09-25T10:10:00.000Z');
});

test('sezione F: scheda SICUREZZA in INFO FIERA', async () => {
  const t = trelloFinto();
  const voce = { id: 'portata_pavimento', sezione: 'F', parametro: 'Portata del pavimento', stato: 'confermato', valore: '5 kN/m²', citazioni: [] };
  await scrivi(t, { fonti: [], voci: [voce] });
  const sic = t.carte.find((c) => c.name === 'SICUREZZA');
  assert.equal(sic.idList, 'L1');
  assert.match(sic.desc, /Portata del pavimento/);
});

test('la bacheca prende il nome della fiera e del numero di commessa', async () => {
  const t = trelloFinto();
  const esito = await scrivi(t, scheda, {}, 'VERTICON 2027 - 003-2027');
  assert.equal(esito.rinominata, 'VERTICON 2027 - 003-2027');
  const put = t.chiamate.find((c) => c.metodo === 'PUT' && c.percorso === '/boards/WqiUATR3');
  assert.deepEqual(put.corpo, { name: 'VERTICON 2027 - 003-2027' });
});

test('voce confermata con il testo modificato dal PM: su Trello il testo del PM', () => {
  const v = { ...scheda.voci[0], checklist: { testo: '6 m, pedana inclusa', da: 'Marianna Bucchi' } };
  const [alt] = preparaSchede({ fonti: scheda.fonti, voci: [v] });
  const { desc } = conBlocco('', alt);
  assert.match(desc, /^\*\*Altezza massima - stand a isola\*\* · Confermato, testo modificato da Marianna Bucchi\n6 m, pedana inclusa\n— Regolamento tecnico 2027, p\. 12/);
});

test('etichetta: verde sulle schede in cui scrive l\'app, con o senza commento', async () => {
  const t = trelloFinto();
  t.per('SOP').idLabels = ['LR'];
  t.per('APP').idLabels = ['LY']; // altro colore: resta e si aggiunge il verde
  const esito = await scrivi(t, scheda);
  assert.equal(esito.errore, null);
  assert.deepEqual(t.per('ALT').idLabels, ['LG']); // con il commento del PM
  assert.deepEqual(t.per('SOP').idLabels, ['LG']); // senza commento: il rosso si toglie
  assert.deepEqual(t.per('APP').idLabels, ['LY', 'LG']);
  assert.deepEqual(t.per('TSM').idLabels, ['LG']);
  assert.deepEqual(t.carte.find((c) => c.name === 'SCADENZE').idLabels, ['LG']);
  assert.equal(t.per('TMO').idLabels, undefined); // scheda non scritta: non si tocca
  assert.equal(esito.colori, 5);
  // seconda approvazione senza cambi: niente da cambiare
  const t2 = trelloFinto({ carte: t.carte, etichette: t.etichette });
  const due = await scrivi(t2, scheda, esito);
  assert.equal(due.colori, 0);
  assert.ok(!t2.chiamate.some((c) => c.percorso.includes('/idLabels')));
});

test('etichetta: un verde scuro vale come verde; manca il colore sulla bacheca → si crea una volta', async () => {
  const t = trelloFinto({ etichette: [{ id: 'LV', name: 'Fatto', color: 'green_dark' }] });
  t.per('SOP').idLabels = ['LV'];
  await scrivi(t, scheda);
  assert.deepEqual(t.per('SOP').idLabels, ['LV']);
  const creata = t.chiamate.filter((c) => c.metodo === 'POST' && c.percorso === '/boards/WqiUATR3/labels');
  assert.deepEqual(creata.map((c) => c.corpo), [{ name: '', color: 'green' }]);
  const verde = t.etichette.find((e) => e.color === 'green').id;
  assert.deepEqual(t.per('ALT').idLabels, [verde]);
  assert.deepEqual(t.per('APP').idLabels, [verde]);
});

test('etichetta torna rossa se la scheda resta vuota, anche con un commento', async () => {
  const t = trelloFinto();
  t.per('SOP').badges = { comments: 1 }; // commento scritto a mano
  const prima = await scrivi(t, scheda);
  assert.deepEqual(t.per('ALT').idLabels, ['LG']);
  assert.deepEqual(t.per('SOP').idLabels, ['LG']);
  // seconda approvazione: tolti i flag delle sezioni A e B
  const ridotta = { ...scheda, voci: scheda.voci.filter((v) => !['A', 'B'].includes(v.sezione)) };
  const t2 = trelloFinto({ carte: t.carte, etichette: t.etichette });
  const esito = await scrivi(t2, ridotta, prima);
  assert.equal(esito.errore, null);
  // ALTEZZE: resta il testo scritto dal PM, quindi resta verde
  assert.equal(t2.per('ALT').desc, 'Testo scritto dal PM.');
  assert.deepEqual(t2.per('ALT').idLabels, ['LG']);
  // SOPPALCHI: vuota, anche se ha un commento scritto a mano
  assert.equal(t2.per('SOP').desc, '');
  assert.deepEqual(t2.per('SOP').idLabels, ['LR']);
  assert.equal(esito.colori, 1);
});

test('commento cancellato a mano su Trello: si riscrive e la scheda torna verde', async () => {
  const t = trelloFinto();
  const prima = await scrivi(t, scheda);
  assert.deepEqual(t.per('ALT').idLabels, ['LG']);
  // qualcuno cancella il commento e mette il rosso a mano
  Object.assign(t.per('ALT'), { idCommenti: [], badges: { comments: 0 }, idLabels: ['LR'] });
  const t2 = trelloFinto({ carte: t.carte, etichette: t.etichette });
  await scrivi(t2, scheda, prima); // stesso testo del commento
  const post = t2.chiamate.filter((c) => c.metodo === 'POST' && c.percorso === '/cards/ALT/actions/comments');
  assert.equal(post.length, 1);
  assert.deepEqual(t2.per('ALT').idLabels, ['LG']);
});
