// Test della verifica deterministica delle citazioni.
// I casi sintetici controllano la normalizzazione; quelli sul regolamento NPE
// (solo livello di testo, senza lettura ottica) controllano il comportamento su
// un PDF vero, compresa la citazione inventata che deve essere respinta.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  normalizza, frammenti, indicizza, verificaCitazione, verificaVoce, verificaParagrafo, fraseIntorno, conFrasi, MOTIVO_NON_TROVATA
} from '../verifica.js';
import { leggiPdf, chiudiOcr } from '../lettura.js';

const FIXTURE = fileURLToPath(new URL('../../fixtures/regolamenti/', import.meta.url));

// ── Normalizzazione ────────────────────────────────────────────────────────

test('normalizza: virgolette, apostrofi e trattini tipografici', () => {
  assert.equal(normalizza('company’s “booth” – A'), normalizza('company\'s "booth" - A'));
});

test('normalizza: sillabazione a fine riga e spazi', () => {
  assert.equal(normalizza('two 3ft. tall parti-\ntions on each side'), normalizza('two 3ft. tall partitions on each  side'));
});

test('normalizza: trattino reale spezzato a fine riga', () => {
  assert.equal(normalizza('Multi-\nLevel Booths'), normalizza('Multi-Level Booths'));
});

test('normalizza: legature e maiuscole', () => {
  assert.equal(normalizza('ﬁre EXTINGUISHER'), normalizza('fire extinguisher'));
});

test('frammenti: ellissi interne separano, quelle ai bordi si ignorano', () => {
  assert.deepEqual(frammenti('...before the conclusion'), ['before the conclusion']);
  assert.deepEqual(frammenti('Exhibitor is liable … move-out period'), ['Exhibitor is liable', 'move-out period']);
});

// ── Casi sintetici ─────────────────────────────────────────────────────────

const sintetico = indicizza([
  { numero: 1, testo: 'Introduzione generale al regolamento tecnico della manifestazione.' },
  { numero: 2, testo: 'L’altezza massima degli allestimenti è di 6,00 m.\nGli elementi so-\nspesi devono stare entro 8 m.' },
  { numero: 3, testo: 'Le pedane non possono superare i 10 cm di altezza.' },
  { numero: 4, testo: 'Pagina senza contenuti rilevanti per lo stand.' },
  { numero: 5, testo: 'Le cielinature piene sono vietate oltre i 20 mq.' },
  { numero: 6, testo: '%%%', ocr: 'Il progetto va presentato entro il 15 marzo 2027.' }
]);

test('citazione presente alla pagina indicata', () => {
  const r = verificaCitazione('L\'altezza massima degli allestimenti è di 6,00 m.', 2, sintetico);
  assert.deepEqual(r, { verificata: true, pagina: 2, metodo: 'testo' });
});

test('citazione con sillabazione a fine riga nel PDF', () => {
  const r = verificaCitazione('Gli elementi sospesi devono stare entro 8 m.', 2, sintetico);
  assert.equal(r.verificata, true);
});

test('pagina sbagliata di poco: trovata e corretta', () => {
  const r = verificaCitazione('Le pedane non possono superare i 10 cm di altezza.', 4, sintetico);
  assert.deepEqual(r, { verificata: true, pagina: 3, metodo: 'testo' });
});

test('pagina troppo lontana: non trovata', () => {
  const r = verificaCitazione('Le cielinature piene sono vietate oltre i 20 mq.', 1, sintetico);
  assert.equal(r.verificata, false);
  assert.equal(r.motivo, MOTIVO_NON_TROVATA);
});

test('citazione trovata solo nel testo della lettura ottica', () => {
  const r = verificaCitazione('Il progetto va presentato entro il 15 marzo 2027.', 6, sintetico);
  assert.deepEqual(r, { verificata: true, pagina: 6, metodo: 'ocr' });
});

test('valore alterato: respinta', () => {
  const r = verificaCitazione('L\'altezza massima degli allestimenti è di 7,00 m.', 2, sintetico);
  assert.equal(r.verificata, false);
});

test('citazione troppo breve: respinta', () => {
  const r = verificaCitazione('6,00 m', 2, sintetico);
  assert.equal(r.verificata, false);
});

test('frammenti in ordine sbagliato: respinta', () => {
  const r = verificaCitazione('Gli elementi sospesi devono stare entro 8 m. … L\'altezza massima degli allestimenti', 2, sintetico);
  assert.equal(r.verificata, false);
});

test('frammenti in ordine con ellissi: accettata', () => {
  const r = verificaCitazione('L\'altezza massima degli allestimenti … elementi sospesi devono stare entro 8 m.', 2, sintetico);
  assert.equal(r.verificata, true);
});

test('fonte sconosciuta: respinta', () => {
  const r = verificaCitazione('L\'altezza massima degli allestimenti è di 6,00 m.', 2, undefined);
  assert.equal(r.verificata, false);
});

// ── Stato delle voci ───────────────────────────────────────────────────────

const indici = new Map([['f1', sintetico]]);

test('voce confermata con citazione vera resta confermata', () => {
  const v = verificaVoce({
    id: 'altezza_max', stato: 'confermato', valore: '6,00 m',
    citazioni: [{ fonte: 'f1', pagina: 2, testo: 'L’altezza massima degli allestimenti è di 6,00 m.' }]
  }, indici);
  assert.equal(v.stato, 'confermato');
  assert.equal(v.citazioni[0].verificata, true);
  assert.equal(v.citazioni[0].metodo, 'testo');
});

test('paragrafo: si tiene solo se compare nella pagina della citazione o in quelle subito prima', () => {
  const ind = indicizza([
    { numero: 1, testo: 'Art. 4 – Allestimenti\nRegole generali per gli stand.' },
    { numero: 2, testo: '4.2 Altezze\nL’altezza massima degli allestimenti è di 6,00 m.' },
    { numero: 3, testo: 'Pagina senza titoli.' },
    { numero: 4, testo: 'Altra pagina.' },
    { numero: 5, testo: 'Le cielinature piene sono vietate oltre i 20 mq.' }
  ]);
  assert.equal(verificaParagrafo('4.2 Altezze', 2, ind), '4.2 Altezze');
  assert.equal(verificaParagrafo('Art.  4', 2, ind), 'Art. 4');
  assert.equal(verificaParagrafo('Art. 9', 2, ind), null);
  assert.equal(verificaParagrafo('Art. 4', 5, ind), null);
  assert.equal(verificaParagrafo('4', 2, ind), null);
  assert.equal(verificaParagrafo('', 2, ind), null);
  const voce = verificaVoce({
    id: 'altezza_max', stato: 'confermato', valore: '6,00 m',
    citazioni: [{ fonte: 'f1', pagina: 2, paragrafo: '4.2 Altezze', testo: 'L’altezza massima degli allestimenti è di 6,00 m.' }]
  }, new Map([['f1', ind]]));
  assert.equal(voce.citazioni[0].paragrafo, '4.2 Altezze');
  const inventato = verificaVoce({
    id: 'altezza_max', stato: 'confermato', valore: '6,00 m',
    citazioni: [{ fonte: 'f1', pagina: 2, paragrafo: 'Art. 7.1', testo: 'L’altezza massima degli allestimenti è di 6,00 m.' }]
  }, new Map([['f1', ind]]));
  assert.equal(inventato.stato, 'confermato');
  assert.ok(!('paragrafo' in inventato.citazioni[0]));
});

test('voce confermata con una citazione su due non trovata scende a da_verificare', () => {
  const v = verificaVoce({
    id: 'altezza_max', stato: 'confermato', valore: '6,00 m',
    citazioni: [
      { fonte: 'f1', pagina: 2, testo: 'L’altezza massima degli allestimenti è di 6,00 m.' },
      { fonte: 'f1', pagina: 2, testo: 'Nelle aree esterne l’altezza può arrivare a 9 m.' }
    ]
  }, indici);
  assert.equal(v.stato, 'da_verificare');
  assert.equal(v.motivo, MOTIVO_NON_TROVATA);
  assert.equal(v.statoProposto, 'confermato');
});

test('voce confermata senza citazioni scende a da_verificare', () => {
  const v = verificaVoce({ id: 'x', stato: 'confermato', valore: '6 m', citazioni: [] }, indici);
  assert.equal(v.stato, 'da_verificare');
});

test('da_verificare e non_specificato non salgono mai a confermato', () => {
  const cit = [{ fonte: 'f1', pagina: 3, testo: 'Le pedane non possono superare i 10 cm di altezza.' }];
  assert.equal(verificaVoce({ id: 'a', stato: 'da_verificare', citazioni: cit }, indici).stato, 'da_verificare');
  assert.equal(verificaVoce({ id: 'b', stato: 'non_specificato', citazioni: cit }, indici).stato, 'non_specificato');
});

test('stato sconosciuto proposto dal modello: da_verificare', () => {
  assert.equal(verificaVoce({ id: 'c', stato: 'chiarito', citazioni: [] }, indici).stato, 'da_verificare');
});

// ── Regolamento NPE vero ───────────────────────────────────────────────────

let regolamento;

before(async () => {
  const lettura = await leggiPdf(readFileSync(FIXTURE + 'NPE_Show_Rules_and_Regulations.pdf'));
  regolamento = new Map([['f1', indicizza(lettura.pagine)]]);
});

after(chiudiOcr);

test('NPE: citazione vera del golden (Reg. 6.17, p.20) confermata', () => {
  const v = verificaVoce({
    id: 'insegne_neon', stato: 'confermato', valore: 'Vietate',
    citazioni: [{ fonte: 'f1', pagina: 20, testo: 'Signs involving the use of neon or similar gases are prohibited.' }]
  }, regolamento);
  assert.equal(v.stato, 'confermato');
  assert.equal(v.citazioni[0].metodo, 'testo');
});

test('NPE: la citazione ritrovata porta con sé la frase intera del regolamento', () => {
  const v = verificaVoce({
    id: 'insegne_neon', stato: 'confermato', valore: 'Vietate',
    citazioni: [{ fonte: 'f1', pagina: 20, testo: 'Signs involving the use of neon' }]
  }, regolamento);
  assert.equal(v.citazioni[0].verificata, true);
  assert.match(v.citazioni[0].frase, /^Signs involving the use of neon or similar gases are prohibited.$/);
});

test('NPE: citazione inventata di proposito respinta', () => {
  const v = verificaVoce({
    id: 'altezza_insegne', stato: 'confermato', valore: '30 ft',
    citazioni: [{ fonte: 'f1', pagina: 20, testo: 'Hanging signs may not exceed 30ft in height in any exhibit hall.' }]
  }, regolamento);
  assert.equal(v.stato, 'da_verificare');
  assert.equal(v.citazioni[0].verificata, false);
  assert.equal(v.motivo, MOTIVO_NON_TROVATA);
});

test('NPE: citazione vera con un numero cambiato respinta', () => {
  const v = verificaVoce({
    id: 'portata_pavimento', stato: 'confermato', valore: '500 PSF',
    citazioni: [{ fonte: 'f1', pagina: 17, testo: 'The floor load capacity is 500 pounds per square foot (PSF) in the South and North exhibit halls' }]
  }, regolamento);
  assert.equal(v.stato, 'da_verificare');
});

test('NPE: due frasi vere di articoli diversi incollate insieme respinte', () => {
  const v = verificaVoce({
    id: 'combinata', stato: 'confermato', valore: 'x',
    citazioni: [{ fonte: 'f1', pagina: 20, testo: 'Signs involving the use of neon or similar gases are prohibited. The floor load capacity is 400 pounds per square foot' }]
  }, regolamento);
  assert.equal(v.stato, 'da_verificare');
});

test('NPE: pagina indicata sbagliata di uno, corretta', () => {
  const v = verificaVoce({
    id: 'insegne_neon', stato: 'confermato', valore: 'Vietate',
    citazioni: [{ fonte: 'f1', pagina: 19, testo: 'Signs involving the use of neon or similar gases are prohibited.' }]
  }, regolamento);
  assert.equal(v.stato, 'confermato');
  assert.equal(v.citazioni[0].pagina, 20);
  assert.equal(v.citazioni[0].paginaIndicata, 19);
});

// ── Frase intera intorno alla citazione ───────────────────────────────────

const PAGINA = `10. Booth Specifications and Height Restrictions
Exhibitors must keep within their space. Regular and specially built backwalls including signs may not
exceed an overall height of eight (8) feet for inline/linear booths or ten (10) feet for corner booths. All
equipment must be U.L. approved and 2.5 m wide max. per unit. Displays must be speci-
fically approved.

Next paragraph without a full stop
Other text.`;

test("frase intera: dall'inizio della frase fino al primo punto dopo la citazione", () => {
  assert.equal(fraseIntorno('Regular and specially built backwalls including signs may not exceed an overall height of eight (8) feet for inline/linear booths or', PAGINA),
    'Regular and specially built backwalls including signs may not exceed an overall height of eight (8) feet for inline/linear booths or ten (10) feet for corner booths.');
});

test('frase intera: sigle, decimali e abbreviazioni non chiudono la frase', () => {
  assert.equal(fraseIntorno('equipment must be U.L. approved', PAGINA), 'All equipment must be U.L. approved and 2.5 m wide max. per unit.');
});

test('frase intera: sillabazione a fine riga ricomposta, capoverso come confine', () => {
  assert.equal(fraseIntorno('Displays must be specifically approved', PAGINA), 'Displays must be specifically approved.');
  assert.equal(fraseIntorno('Next paragraph without', PAGINA), 'Next paragraph without a full stop Other text.');
});

test('frase intera: citazione non ritrovata → nessuna frase', () => {
  assert.equal(fraseIntorno('testo che non compare nella pagina', PAGINA), null);
});

test('frase intera: senza punto entro il margine si taglia con i puntini', () => {
  const lunga = 'Inizio. ' + 'parola '.repeat(200) + 'citazione cercata qui ' + 'altra '.repeat(200);
  const f = fraseIntorno('citazione cercata qui', lunga);
  assert.ok(f.startsWith('… ') && f.endsWith(' …') && f.includes('citazione cercata qui'));
  assert.ok(f.length < 1300);
});

test('conFrasi: aggiunge la frase alle citazioni già ritrovate senza cambiare il resto', () => {
  const indici = new Map([['f1', indicizza([{ numero: 3, testo: PAGINA }])]]);
  const voce = { id: 'x', stato: 'confermato', sigillo: 'abc', citazioni: [
    { fonte: 'f1', pagina: 3, testo: 'equipment must be U.L. approved', verificata: true, metodo: 'testo' },
    { fonte: 'f1', pagina: 3, testo: 'altro', verificata: false }
  ] };
  const v = conFrasi(voce, indici);
  assert.equal(v.citazioni[0].frase, 'All equipment must be U.L. approved and 2.5 m wide max. per unit.');
  assert.equal(v.citazioni[1].frase, undefined);
  assert.equal(v.sigillo, 'abc');
  assert.equal(conFrasi(v, indici), v); // già completa: invariata
});
