// Test del documento di consegna in Word generato dal servizio: contenuto
// schematico, riepilogo con i soli conteggi, dicitura rossa, file .docx
// leggibile.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';

import { generaWord, contenutoConsegna, nomeDocumento, eAperta, ErroreConsegna } from '../consegna.js';
import { crc32 } from '../docx.js';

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

// Lettura minima di un archivio zip: nome → contenuto
function leggiZip(buf) {
  const fine = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(fine >= 0, 'archivio zip senza indice finale');
  const n = buf.readUInt16LE(fine + 10);
  let p = buf.readUInt32LE(fine + 16);
  const file = new Map();
  for (let i = 0; i < n; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50);
    const crc = buf.readUInt32LE(p + 16);
    const compressi = buf.readUInt32LE(p + 20);
    const lunghezzaNome = buf.readUInt16LE(p + 28);
    const extra = buf.readUInt16LE(p + 30);
    const commento = buf.readUInt16LE(p + 32);
    const locale = buf.readUInt32LE(p + 42);
    const nome = buf.subarray(p + 46, p + 46 + lunghezzaNome).toString('utf8');
    const inizio = locale + 30 + buf.readUInt16LE(locale + 26) + buf.readUInt16LE(locale + 28);
    const dati = inflateRawSync(buf.subarray(inizio, inizio + compressi));
    assert.equal(crc32(dati), crc, `CRC errato per ${nome}`);
    file.set(nome, dati.toString('utf8'));
    p += 46 + lunghezzaNome + extra + commento;
  }
  return file;
}

const testoXml = (x) => [...x.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(' ')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

test('contenuto: bozza, conteggi con "Chiarito dal PM", niente elenchi nel riepilogo', () => {
  const d = contenutoConsegna(scheda, intestazione);
  assert.equal(d.versione.bozza, true);
  assert.match(d.versione.dettaglio, /2 voci ancora aperte · salvata il 26\/11\/2026/);
  assert.deepEqual(d.conteggi, { confermato: 2, chiarito: 1, da_verificare: 1, in_attesa: 1, non_specificato: 1, non_applicabile: 1 });
  assert.ok(!('daChiudere' in d) && !('inAttesa' in d), 'il riepilogo porta solo i conteggi');
  assert.equal(d.mancanti, false);
});

test('chiarito dal PM: stato a parte, valore del PM con la sua fonte', () => {
  const v = scheda.voci.find((x) => x.id === 'appendimenti_portata_punto');
  assert.equal(eAperta(v), false);
  assert.equal(eAperta(scheda.voci.find((x) => x.id === 'sprinkler_soglia')), true);
  const d = contenutoConsegna(scheda, intestazione).sezioni.find((s) => s.lettera === 'D');
  assert.equal(d.gruppi[0].stato, 'chiarito');
  assert.equal(d.gruppi[0].voci[0].valore, '250 kg');
  assert.deepEqual(d.gruppi[0].voci[0].note.map((n) => n.testo), ['Chiarito dal PM · fonte: mail dell\'ente del 12/11 · Nome PM, 12/11/2026 11:00']);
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

test('contenuto: la voce in attesa porta il valore del regolamento e, per ultima, la sua fonte', () => {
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

test('scheda non valida: errore esplicito', () => {
  assert.throws(() => contenutoConsegna(null), ErroreConsegna);
  assert.throws(() => generaWord({ voci: 'no' }, intestazione), ErroreConsegna);
});

test('Word: archivio .docx completo, testo schematico, caratteri speciali conservati', () => {
  const buf = generaWord(scheda, intestazione);
  assert.equal(buf.subarray(0, 2).toString('latin1'), 'PK');
  const file = leggiZip(buf);
  for (const parte of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/numbering.xml', 'word/footer1.xml', 'word/_rels/document.xml.rels', 'docProps/core.xml']) {
    assert.ok(file.has(parte), `manca la parte ${parte}`);
  }
  const t = testoXml(file.get('word/document.xml'));
  for (const atteso of [
    'WES · Scheda prescrizioni tecniche · Documento di consegna', 'Bozza', 'Riepilogo', 'Confermato: 2', 'Chiarito dal PM: 1',
    'Altezze per tipo di stand', 'Max 6 m per stand ≥800sf', 'Fonte: Regolamento tecnico, p. 2, Art. 4.2; p. 3',
    'Größe «Bauhöhe»', '250 kg', 'Chiarito dal PM · fonte: mail dell\'ente del 12/11', 'in attesa di risposta da ufficio tecnico'
  ]) assert.ok(t.replace(/ +/g, ' ').toLowerCase().includes(atteso.toLowerCase()), `manca nel Word: ${atteso}`);
  for (const assente of ['Nome PM e numero di commessa mancanti', 'maximale Bauhöhe', 'Commenti del PM', 'Da chiudere', 'In attesa di risposta (']) {
    assert.ok(!t.includes(assente), `non deve comparire nel Word: ${assente}`);
  }
  assert.match(testoXml(file.get('word/footer1.xml')), /pagina 1 di 1/);
  assert.match(file.get('word/footer1.xml'), /<w:instrText xml:space="preserve"> PAGE <\/w:instrText>/);
});

test('Word: nessuna casella colorata sotto le voci', () => {
  const x = leggiZip(generaWord(scheda, intestazione)).get('word/document.xml');
  assert.ok(!x.includes('w:fill='), 'il documento non ha celle con sfondo');
  assert.equal(x.split('<w:tbl>').length - 1, 2, 'solo le tabelle dei dati e dei conteggi');
});

test('Word: con i campi mancanti porta la dicitura rossa', () => {
  const t = testoXml(leggiZip(generaWord(scheda, { ...intestazione, commessa: '' })).get('word/document.xml'));
  assert.ok(t.includes('Nome PM e numero di commessa mancanti'));
});

test('Word: commento della checklist e approvazione Trello', async () => {
  const { contenutoConsegna } = await import('../consegna.js');
  const d = contenutoConsegna({
    fiera: { nome: 'Prova' },
    fonti: [],
    trello: { approvata: { da: 'PM Prova', il: '2026-12-02T09:00:00Z' } },
    voci: [
      { id: 'a', sezione: 'A', parametro: 'Altezza', stato: 'da_verificare', valore: '6 m', citazioni: [],
        checklist: { commento: 'chiedere all\'ente', esito: 'da_chiarire', da: 'PM Prova' } },
      { id: 'b', sezione: 'A', parametro: 'Soppalchi', stato: 'da_verificare', valore: '', citazioni: [],
        chiarimento: { tipo: 'chiarito', valore: 'ammessi', fonte: 'Commento del PM nella checklist', origine: 'checklist' },
        checklist: { commento: 'ammessi', esito: 'chiarito' } },
      { id: 'c', sezione: 'A', parametro: 'Altezza isola', stato: 'confermato', valore: '8 m', citazioni: [],
        checklist: { escludi: true } }
    ]
  }, { commessa: '001-2027', pm: 'PM Prova', data: '02/12/2026' });
  const note = d.sezioni[0].gruppi.flatMap((g) => g.voci).flatMap((v) => v.note.map((n) => n.testo));
  assert.ok(note.some((t) => t.startsWith('Commento checklist (ancora da chiarire): chiedere all\'ente')));
  assert.ok(!note.some((t) => t.startsWith('Commento checklist: ammessi')), 'il commento di una voce chiarita dalla checklist non si ripete');
  assert.ok(d.dati.some(([e, v]) => e === 'Checklist Trello' && v.startsWith('approvata da PM Prova')));
  assert.ok(note.includes('Esclusa dal PM dalla bacheca Trello'));
});

test('Word: testo di una voce confermata modificato dal PM', async () => {
  const { contenutoConsegna } = await import('../consegna.js');
  const d = contenutoConsegna({ fiera: { nome: 'Prova' }, fonti: [], voci: [
    { id: 'a', sezione: 'A', parametro: 'Altezza', stato: 'confermato', valore: '12 ft.', citazioni: [], checklist: { testo: '12 ft. (3,66 m)', da: 'PM Prova' } }
  ] }, { commessa: '001-2027', pm: 'PM Prova', data: '02/12/2026' });
  const v = d.sezioni[0].gruppi[0].voci[0];
  assert.equal(v.valore, '12 ft. (3,66 m)');
  assert.ok(v.note[0].testo.startsWith('Testo modificato dal PM') && v.note[0].testo.endsWith('dal regolamento: 12 ft.'));
});
