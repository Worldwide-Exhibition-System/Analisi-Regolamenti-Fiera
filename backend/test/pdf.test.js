// Test del PDF di consegna generato dal servizio: contenuto schematico,
// caratteri, dicitura rossa e riconoscimento come PDF di consegna.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

import { generaPdf, contenutoConsegna, nomeDocumento, ErrorePdf } from '../pdf.js';
import { leggiPdf, chiudiOcr, ErroreLettura } from '../lettura.js';

after(() => chiudiOcr());

const scheda = {
  fiera: { nome: 'Fiera di prova', date: '3-7 maggio 2027' },
  fonti: [
    { id: 'f1', file: 'Regolamento_tecnico.pdf', ruolo: 'ente', pagine: 12 },
    { id: 'f2', file: 'Technische_Richtlinien.pdf', ruolo: 'organizzatore', pagine: 8 }
  ],
  voci: [
    { id: 'altezza_max__isola', sezione: 'A', parametro: 'Altezza massima stand a isola', stato: 'confermato', valore: 'Max 6 m per stand ≥800sf',
      citazioni: [{ fonte: 'f1', pagina: 2, paragrafo: 'Art. 4.2', testo: 'Die maximale Bauhöhe beträgt 6 m.' }, { fonte: 'f1', pagina: 3 }] },
    { id: 'altezza_max__linea', sezione: 'A', parametro: 'Altezza massima stand in linea', stato: 'da_verificare', valore: '4 m',
      motivo: 'conflitto tra fonti: f2 indica la Größe «Bauhöhe» diversa', citazioni: [{ fonte: 'f2', pagina: 5, paragrafo: '3.1' }] },
    { id: 'appendimenti_portata_punto', sezione: 'D', parametro: 'Portata massima per punto (kg)', stato: 'non_specificato', valore: '', citazioni: [],
      chiarimento: { tipo: 'chiarito', valore: '250 kg', fonte: 'mail dell\'ente del 12/11', da: 'Nome PM', il: '2026-11-12T10:00:00Z' } },
    { id: 'orari_manifestazione', sezione: 'J', parametro: 'Orari della manifestazione', stato: 'da_verificare', valore: '9-18', citazioni: [{ fonte: 'f1', pagina: 11 }],
      chiarimento: { tipo: 'in_attesa', chi: 'ufficio tecnico', dal: '13/11/2026' } },
    { id: 'sprinkler_soglia', sezione: 'E', parametro: 'Soglia per sprinkler', stato: 'non_specificato', valore: '', citazioni: [] },
    { id: 'pedane_angoli', sezione: 'F', parametro: 'Angoli arrotondati sulle pedane', stato: 'non_specificato', valore: '', citazioni: [],
      chiarimento: { tipo: 'non_applicabile', da: 'Nome PM', il: '2026-11-12T10:00:00Z' } },
    { id: 'forzata', sezione: 'G', parametro: 'Voce confermata con risposta del PM', stato: 'confermato', valore: '2 m', citazioni: [{ fonte: 'f1', pagina: 7 }],
      chiarimento: { tipo: 'chiarito', valore: '3 m', fonte: 'telefonata' } },
    { id: 'fuori', sezione: 'Z', parametro: 'Sezione inesistente', stato: 'confermato', valore: 'x', citazioni: [] }
  ]
};
const intestazione = { commessa: '001-2027', pm: 'Nome PM', ultimoIntervento: '12/11/2026 10:00, Nome PM', data: '26/11/2026' };

async function testoPdf(buf) {
  const pdf = await getDocument({ data: new Uint8Array(buf) }).promise;
  let t = '';
  for (let n = 1; n <= pdf.numPages; n++) {
    const p = await pdf.getPage(n);
    t += (await p.getTextContent()).items.map((i) => i.str).join(' ') + '\n';
  }
  return t.replace(/\s+/g, ' ');
}

test('contenuto: bozza, conteggi, voci da chiudere e in attesa', () => {
  const d = contenutoConsegna(scheda, intestazione);
  assert.equal(d.versione.bozza, true);
  assert.match(d.versione.dettaglio, /2 voci ancora aperte · salvata il 26\/11\/2026/);
  assert.deepEqual(d.conteggi, { confermato: 2, chiarito: 1, da_verificare: 1, in_attesa: 1, non_specificato: 1, non_applicabile: 1 });
  assert.deepEqual(d.daChiudere.map((v) => v.parametro), ['Altezza massima stand in linea', 'Soglia per sprinkler']);
  assert.equal(d.inAttesa[0].motivo, 'da ufficio tecnico, dal 13/11/2026');
  assert.equal(d.mancanti, false);
});

test('contenuto: gruppi per stato nelle sezioni, fonti con pagine, nessuna voce fuori sezione', () => {
  const d = contenutoConsegna(scheda, intestazione);
  const a = d.sezioni.find((s) => s.lettera === 'A');
  assert.deepEqual(a.gruppi.map((g) => g.stato), ['confermato', 'da_verificare']);
  assert.deepEqual(a.gruppi[0].voci[0].note, [{ testo: 'Fonte: Regolamento tecnico, p. 2, Art. 4.2; p. 3', fonte: true }]);
  assert.match(a.gruppi[1].voci[0].note[0].testo, /^Da verificare: conflitto tra fonti: «Technische Richtlinien» indica/);
  assert.equal(a.gruppi[1].voci[0].note[1].testo, 'Fonte: Technische Richtlinien, p. 5, § 3.1');
  assert.equal(a.sintesi, 'Confermato 1 · Da verificare 1');
  assert.ok(!JSON.stringify(d).includes('Sezione inesistente'));
});

test('fonte: nome del documento leggibile, senza codifiche del nome del file', () => {
  assert.equal(nomeDocumento('NPE_APPENDIX_A_-_Booth_Types2C_Dimensions2C_Display_Measurement_Rules.pdf'), 'NPE APPENDIX A - Booth Types, Dimensions, Display Measurement Rules');
  assert.equal(nomeDocumento('Booth%20Rules%2C%20Hall%202C.pdf'), 'Booth Rules, Hall 2C');
  assert.equal(nomeDocumento('Regolamento 100%.pdf'), 'Regolamento 100%');
});

test('contenuto: la risposta del PM porta il valore del regolamento e, per ultima, la sua fonte', () => {
  const d = contenutoConsegna(scheda, intestazione).sezioni.find((s) => s.lettera === 'J');
  assert.deepEqual(d.gruppi[0].voci[0].note.map((n) => n.testo), ['Dal regolamento: 9-18', 'Fonte del regolamento: Regolamento tecnico, p. 11']);
});

test('contenuto: una risposta del PM non cambia una voce confermata dal regolamento', () => {
  const g = contenutoConsegna(scheda, intestazione).sezioni.find((s) => s.lettera === 'G');
  assert.equal(g.gruppi.length, 1);
  assert.equal(g.gruppi[0].stato, 'confermato');
  assert.equal(g.gruppi[0].voci[0].valore, '2 m');
});

test('contenuto: senza voci aperte è la "Versione del giorno"', () => {
  const chiusa = { ...scheda, voci: scheda.voci.filter((v) => !['altezza_max__linea', 'sprinkler_soglia'].includes(v.id)) };
  const d = contenutoConsegna(chiusa, intestazione);
  assert.equal(d.versione.bozza, false);
  assert.equal(d.versione.titolo, 'Versione del giorno 26/11/2026');
  assert.equal(d.versione.dettaglio, '1 voce in attesa di risposta');
});

test('contenuto: nome PM mancante o commessa nel formato sbagliato accendono la dicitura rossa', () => {
  assert.equal(contenutoConsegna(scheda, { ...intestazione, pm: '' }).mancanti, true);
  assert.equal(contenutoConsegna(scheda, { ...intestazione, commessa: '1-27' }).mancanti, true);
});

test('scheda non valida: errore esplicito', async () => {
  assert.throws(() => contenutoConsegna(null), ErrorePdf);
  await assert.rejects(generaPdf({ voci: 'no' }, intestazione), ErrorePdf);
});

test('PDF: file valido, testo schematico, caratteri speciali conservati', async () => {
  const buf = await generaPdf(scheda, intestazione);
  assert.equal(buf.subarray(0, 5).toString('latin1'), '%PDF-');
  const t = await testoPdf(buf);
  for (const atteso of [
    'WES · Scheda prescrizioni tecniche · Documento di consegna', 'BOZZA', 'RIEPILOGO', 'Da chiudere',
    'ALTEZZE PER TIPO DI STAND', 'Max 6 m per stand ≥800sf', 'Fonte: Regolamento tecnico, p. 2, Art. 4.2; p. 3',
    'Größe «Bauhöhe»', 'Chiarito dal PM · fonte: mail dell\'ente del 12/11', 'in attesa di risposta da ufficio tecnico',
    'pagina 1 di'
  ]) assert.ok(t.includes(atteso), `manca nel PDF: ${atteso}`);
  assert.ok(!t.includes('Nome PM e numero di commessa mancanti'));
  assert.ok(!t.includes('maximale Bauhöhe'), 'il testo citato non deve comparire nel PDF');
});

test('PDF: con i campi mancanti porta la dicitura rossa', async () => {
  const t = await testoPdf(await generaPdf(scheda, { ...intestazione, commessa: '' }));
  assert.ok(t.includes('Nome PM e numero di commessa mancanti'));
});

test('PDF: ricaricato nell\'app viene riconosciuto come PDF di consegna e respinto', async () => {
  const buf = await generaPdf(scheda, intestazione);
  await assert.rejects(leggiPdf(buf), (err) => err instanceof ErroreLettura && err.codice === 'pdf_consegna');
});
