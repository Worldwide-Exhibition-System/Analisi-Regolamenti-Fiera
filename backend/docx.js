// Scrittura di un documento Word (.docx) senza librerie esterne.
//
// Un .docx è un archivio zip di file XML (formato Office Open XML). Qui ci
// sono solo i pezzi che servono al documento di consegna: paragrafi, testo
// formattato, tabelle semplici, elenco puntato, piede di pagina con il numero
// di pagina. La compressione usa zlib di Node; il CRC-32 è calcolato qui.

import { deflateRawSync } from 'node:zlib';

// ── Archivio zip ───────────────────────────────────────────────────────────

const TABELLA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = TABELLA_CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Archivio zip con compressione "deflate".
 * @param {Array<{ nome: string, dati: string|Buffer }>} file
 * @returns {Buffer}
 */
export function creaZip(file, data = new Date()) {
  const ora = ((data.getHours() << 11) | (data.getMinutes() << 5) | (data.getSeconds() >> 1)) & 0xffff;
  const giorno = (((data.getFullYear() - 1980) << 9) | ((data.getMonth() + 1) << 5) | data.getDate()) & 0xffff;
  const locali = [];
  const centrali = [];
  let posizione = 0;
  for (const f of file) {
    const nome = Buffer.from(f.nome, 'utf8');
    const dati = Buffer.isBuffer(f.dati) ? f.dati : Buffer.from(f.dati, 'utf8');
    const compressi = deflateRawSync(dati, { level: 9 });
    const crc = crc32(dati);

    const locale = Buffer.alloc(30);
    locale.writeUInt32LE(0x04034b50, 0);
    locale.writeUInt16LE(20, 4); // versione necessaria
    locale.writeUInt16LE(0x0800, 6); // nomi in UTF-8
    locale.writeUInt16LE(8, 8); // deflate
    locale.writeUInt16LE(ora, 10);
    locale.writeUInt16LE(giorno, 12);
    locale.writeUInt32LE(crc, 14);
    locale.writeUInt32LE(compressi.length, 18);
    locale.writeUInt32LE(dati.length, 22);
    locale.writeUInt16LE(nome.length, 26);
    locale.writeUInt16LE(0, 28);
    locali.push(locale, nome, compressi);

    const centrale = Buffer.alloc(46);
    centrale.writeUInt32LE(0x02014b50, 0);
    centrale.writeUInt16LE(20, 4);
    centrale.writeUInt16LE(20, 6);
    centrale.writeUInt16LE(0x0800, 8);
    centrale.writeUInt16LE(8, 10);
    centrale.writeUInt16LE(ora, 12);
    centrale.writeUInt16LE(giorno, 14);
    centrale.writeUInt32LE(crc, 16);
    centrale.writeUInt32LE(compressi.length, 20);
    centrale.writeUInt32LE(dati.length, 24);
    centrale.writeUInt16LE(nome.length, 28);
    centrale.writeUInt32LE(posizione, 42);
    centrali.push(centrale, nome);

    posizione += locale.length + nome.length + compressi.length;
  }
  const centraleTotale = Buffer.concat(centrali);
  const fine = Buffer.alloc(22);
  fine.writeUInt32LE(0x06054b50, 0);
  fine.writeUInt16LE(file.length, 8);
  fine.writeUInt16LE(file.length, 10);
  fine.writeUInt32LE(centraleTotale.length, 12);
  fine.writeUInt32LE(posizione, 16);
  return Buffer.concat([...locali, centraleTotale, fine]);
}

// ── XML del documento ──────────────────────────────────────────────────────

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** Testo sicuro per l'XML: caratteri di controllo tolti, entità sostituite. */
export function xml(s) {
  return String(s ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f￾￿]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const colore = (c) => String(c || '').replace('#', '').toUpperCase();

/**
 * Porzione di testo con la sua formattazione.
 * @param {string} testo
 * @param {{ b?: boolean, i?: boolean, colore?: string, pt?: number, font?: string, maiuscolo?: boolean }} o
 */
export function run(testo, o = {}) {
  const pr = [
    o.font ? `<w:rFonts w:ascii="${xml(o.font)}" w:hAnsi="${xml(o.font)}" w:cs="${xml(o.font)}"/>` : '',
    o.b ? '<w:b/><w:bCs/>' : '',
    o.i ? '<w:i/><w:iCs/>' : '',
    o.maiuscolo ? '<w:caps/>' : '',
    o.colore ? `<w:color w:val="${colore(o.colore)}"/>` : '',
    o.pt ? `<w:sz w:val="${Math.round(o.pt * 2)}"/><w:szCs w:val="${Math.round(o.pt * 2)}"/>` : ''
  ].join('');
  const righe = String(testo ?? '').split('\n');
  const corpo = righe.map((r, i) => (i ? '<w:br/>' : '') + `<w:t xml:space="preserve">${xml(r)}</w:t>`).join('');
  return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}${corpo}</w:r>`;
}

/**
 * Campo di Word (per esempio PAGE o NUMPAGES) con la formattazione del testo:
 * campo "complesso", perché Word conservi la formattazione del risultato.
 */
export function campo(istruzione, o = {}) {
  const r = run('1', o);
  const pr = (r.match(/<w:rPr>.*?<\/w:rPr>/) || [''])[0];
  return `<w:r>${pr}<w:fldChar w:fldCharType="begin"/></w:r>` +
    `<w:r>${pr}<w:instrText xml:space="preserve"> ${xml(istruzione)} </w:instrText></w:r>` +
    `<w:r>${pr}<w:fldChar w:fldCharType="separate"/></w:r>${r}` +
    `<w:r>${pr}<w:fldChar w:fldCharType="end"/></w:r>`;
}

/**
 * Paragrafo.
 * @param {string|string[]} runs  XML prodotto da run() o campo()
 * @param {{ stile?: string, elenco?: boolean, successivo?: boolean, prima?: number, dopo?: number,
 *   sinistra?: number, bordo?: { lati: string[], colore: string, spessore?: number }, tab?: number, allinea?: string }} o
 *   distanze in twip (1/20 di punto)
 */
export function paragrafo(runs, o = {}) {
  const bordo = o.bordo
    ? `<w:pBdr>${o.bordo.lati.map((l) => `<w:${l} w:val="single" w:sz="${o.bordo.spessore || 8}" w:space="${l === 'bottom' ? 2 : 4}" w:color="${colore(o.bordo.colore)}"/>`).join('')}</w:pBdr>`
    : '';
  const spaziatura = o.prima != null || o.dopo != null
    ? `<w:spacing w:before="${o.prima || 0}" w:after="${o.dopo || 0}"/>`
    : '';
  const pr = [
    o.stile ? `<w:pStyle w:val="${xml(o.stile)}"/>` : '',
    o.successivo ? '<w:keepNext/>' : '',
    o.elenco ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : '',
    bordo,
    o.tab ? `<w:tabs><w:tab w:val="right" w:pos="${o.tab}"/></w:tabs>` : '',
    spaziatura,
    o.sinistra ? `<w:ind w:left="${o.sinistra}"/>` : '',
    o.allinea ? `<w:jc w:val="${o.allinea}"/>` : ''
  ].join('');
  return `<w:p>${pr ? `<w:pPr>${pr}</w:pPr>` : ''}${[].concat(runs).join('')}</w:p>`;
}

/**
 * Tabella semplice.
 * @param {Array<Array<string|string[]>>} righe  per ogni riga, il contenuto XML di ogni cella (paragrafi)
 * @param {{ larghezze: number[], rientro?: number, bordo?: string, sfondo?: string, margine?: number, altezza?: number, indivisibile?: boolean }} o
 */
export function tabella(righe, o) {
  const totale = o.larghezze.reduce((a, b) => a + b, 0);
  const bordi = o.bordo
    ? ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((l) => `<w:${l} w:val="single" w:sz="6" w:space="0" w:color="${colore(o.bordo)}"/>`).join('')
    : ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((l) => `<w:${l} w:val="nil"/>`).join('');
  const m = o.margine ?? 60;
  const pr = `<w:tblPr><w:tblW w:w="${totale}" w:type="dxa"/>${o.rientro ? `<w:tblInd w:w="${o.rientro}" w:type="dxa"/>` : ''}` +
    `<w:tblBorders>${bordi}</w:tblBorders><w:tblLayout w:type="fixed"/>` +
    `<w:tblCellMar><w:top w:w="${m}" w:type="dxa"/><w:left w:w="${m + 40}" w:type="dxa"/><w:bottom w:w="${m}" w:type="dxa"/><w:right w:w="${m + 40}" w:type="dxa"/></w:tblCellMar>` +
    '<w:tblLook w:val="0000" w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/></w:tblPr>';
  const griglia = `<w:tblGrid>${o.larghezze.map((l) => `<w:gridCol w:w="${l}"/>`).join('')}</w:tblGrid>`;
  const corpo = righe.map((riga) => {
    const trPr = [o.indivisibile ? '<w:cantSplit/>' : '', o.altezza ? `<w:trHeight w:val="${o.altezza}" w:hRule="atLeast"/>` : ''].join('');
    return `<w:tr>${trPr ? `<w:trPr>${trPr}</w:trPr>` : ''}${riga.map((cella, i) => {
      const contenuto = [].concat(cella).join('') || paragrafo('');
      const sfondo = o.sfondo ? `<w:shd w:val="clear" w:color="auto" w:fill="${colore(o.sfondo)}"/>` : '';
      return `<w:tc><w:tcPr><w:tcW w:w="${o.larghezze[i]}" w:type="dxa"/>${sfondo}</w:tcPr>${contenuto}</w:tc>`;
    }).join('')}</w:tr>`;
  }).join('');
  return `<w:tbl>${pr}${griglia}${corpo}</w:tbl>`;
}

// ── Pacchetto ──────────────────────────────────────────────────────────────

/** Pagina A4 con margini di 15 mm: larghezza utile in twip. */
export const PAGINA = { larghezza: 11906, altezza: 16838, margine: 850 };
PAGINA.utile = PAGINA.larghezza - 2 * PAGINA.margine;

function stili(font) {
  const titolo = (id, nome, pt, livello, extra = '') =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${nome}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>` +
    `<w:pPr><w:keepNext/><w:keepLines/>${extra}<w:outlineLvl w:val="${livello}"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="${pt * 2}"/><w:szCs w:val="${pt * 2}"/></w:rPr></w:style>`;
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:styles xmlns:w="${W}">` +
    `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}" w:cs="${font}"/>` +
    '<w:color w:val="1D2433"/><w:sz w:val="19"/><w:szCs w:val="19"/><w:lang w:val="it-IT"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="10"/><w:qFormat/>' +
    '<w:pPr><w:spacing w:before="120" w:after="40"/></w:pPr><w:rPr><w:b/><w:bCs/><w:caps/><w:sz w:val="48"/><w:szCs w:val="48"/></w:rPr></w:style>' +
    titolo('Heading1', 'heading 1', 14, 0, '<w:spacing w:before="360" w:after="60"/>') +
    titolo('Heading2', 'heading 2', 10, 1, '<w:spacing w:before="160" w:after="40"/>') +
    '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/>' +
    '<w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
    '</w:styles>';
}

const NUMERAZIONE = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  `<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/>` +
  '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/>' +
  '<w:pPr><w:ind w:left="284" w:hanging="227"/></w:pPr></w:lvl></w:abstractNum>' +
  '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>';

/**
 * Documento Word completo.
 * @param {{ corpo: string, piede?: string, titolo?: string, soggetto?: string, autore?: string, font?: string }} d
 *   corpo e piede sono XML (paragrafi e tabelle)
 * @returns {Buffer}
 */
export function creaDocx(d) {
  const font = xml(d.font || 'Calibri');
  const adesso = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const piede = d.piede != null;
  const documento = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${d.corpo}` +
    `<w:sectPr>${piede ? '<w:footerReference w:type="default" r:id="rIdPiede"/>' : ''}` +
    `<w:pgSz w:w="${PAGINA.larghezza}" w:h="${PAGINA.altezza}"/>` +
    `<w:pgMar w:top="${PAGINA.margine}" w:right="${PAGINA.margine}" w:bottom="${PAGINA.margine + 200}" w:left="${PAGINA.margine}" w:header="425" w:footer="425" w:gutter="0"/>` +
    '</w:sectPr></w:body></w:document>';
  const file = [
    {
      nome: '[Content_Types].xml',
      dati: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
        '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
        (piede ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : '') +
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
        '</Types>'
    },
    {
      nome: '_rels/.rels',
      dati: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
        '</Relationships>'
    },
    {
      nome: 'docProps/core.xml',
      dati: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" ' +
        'xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
        `<dc:title>${xml(d.titolo)}</dc:title><dc:subject>${xml(d.soggetto)}</dc:subject><dc:creator>${xml(d.autore)}</dc:creator>` +
        `<dcterms:created xsi:type="dcterms:W3CDTF">${adesso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${adesso}</dcterms:modified>` +
        '</cp:coreProperties>'
    },
    {
      nome: 'word/_rels/document.xml.rels',
      dati: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rIdStili" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '<Relationship Id="rIdNumeri" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' +
        (piede ? '<Relationship Id="rIdPiede" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' : '') +
        '</Relationships>'
    },
    { nome: 'word/document.xml', dati: documento },
    { nome: 'word/styles.xml', dati: stili(font) },
    { nome: 'word/numbering.xml', dati: NUMERAZIONE }
  ];
  if (piede) {
    file.push({
      nome: 'word/footer1.xml',
      dati: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        `<w:ftr xmlns:w="${W}" xmlns:r="${R}">${d.piede || paragrafo('')}</w:ftr>`
    });
  }
  return creaZip(file);
}
