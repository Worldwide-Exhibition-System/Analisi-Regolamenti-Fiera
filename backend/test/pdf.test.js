// Test del PDF di consegna ("Salva PDF"): file valido, stesso contenuto del
// documento di consegna, caratteri speciali, dicitura rossa e riconoscimento
// come documento di consegna se viene ricaricato nell'app.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

import { generaPdf } from '../pdf.js';
import { ErroreConsegna } from '../consegna.js';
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
    { id: 'sprinkler_soglia', sezione: 'E', parametro: 'Soglia per sprinkler', stato: 'non_specificato', valore: '', citazioni: [],
      checklist: { commento: 'Da chiedere all\'ente', esito: 'da_chiarire', da: 'Nome PM' } }
  ]
};
const intestazione = { commessa: '001-2027', pm: 'Nome PM', ultimoIntervento: '12/11/2026 10:00, Nome PM', data: '04/12/2026' };

async function testoPdf(buf) {
  const pdf = await getDocument({ data: new Uint8Array(buf) }).promise;
  let t = '';
  for (let n = 1; n <= pdf.numPages; n++) {
    const p = await pdf.getPage(n);
    t += (await p.getTextContent()).items.map((i) => i.str).join(' ') + '\n';
  }
  return t.replace(/\s+/g, ' ');
}

test('PDF: file valido, testo schematico, caratteri speciali conservati', async () => {
  const buf = await generaPdf(scheda, intestazione);
  assert.equal(buf.subarray(0, 5).toString('latin1'), '%PDF-');
  const t = await testoPdf(buf);
  for (const atteso of [
    'WES · Scheda prescrizioni tecniche · Documento di consegna', 'BOZZA', 'RIEPILOGO',
    'Max 6 m per stand ≥800sf', 'Fonte: Regolamento tecnico, p. 2, Art. 4.2; p. 3',
    'Größe «Bauhöhe»', 'Chiarito dal PM · fonte: mail dell\'ente del 12/11', 'in attesa di risposta da ufficio tecnico',
    'Commento checklist: Da chiedere all\'ente', 'pagina 1 di'
  ]) assert.ok(t.includes(atteso), `manca nel PDF: ${atteso}`);
  assert.ok(!t.includes('Nome PM e numero di commessa mancanti'));
  assert.ok(!t.includes('maximale Bauhöhe'), 'il testo citato non deve comparire nel PDF');
  assert.ok(!/ancora da chiarire/i.test(t));
});

test('PDF: con i campi mancanti porta la dicitura rossa', async () => {
  const t = await testoPdf(await generaPdf(scheda, { ...intestazione, commessa: '' }));
  assert.ok(t.includes('Nome PM e numero di commessa mancanti'));
});

test('PDF: scheda non valida → errore esplicito', async () => {
  await assert.rejects(generaPdf({ voci: 'no' }, intestazione), ErroreConsegna);
});

test('PDF: ricaricato nell\'app viene riconosciuto come documento di consegna e respinto', async () => {
  const buf = await generaPdf(scheda, intestazione);
  await assert.rejects(leggiPdf(buf), (err) => err instanceof ErroreLettura && err.codice === 'pdf_consegna');
});
