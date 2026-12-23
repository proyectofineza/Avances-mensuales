// Archivos ZIP y Excel (.xlsx) sin dependencias: un .xlsx es un ZIP con hojas XML.
import zlib from 'node:zlib';

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// archivos: [[nombre, texto]] → Buffer del ZIP. fecha: Date (la misma para todos).
export function zip(archivos, fecha = new Date()) {
  const hora = (fecha.getUTCHours() << 11) | (fecha.getUTCMinutes() << 5) | (fecha.getUTCSeconds() >> 1);
  const dia = ((fecha.getUTCFullYear() - 1980) << 9) | ((fecha.getUTCMonth() + 1) << 5) | fecha.getUTCDate();
  const partes = [], indice = [];
  let pos = 0;
  for (const [nombre, texto] of archivos) {
    const n = Buffer.from(nombre), datos = Buffer.from(texto), comp = zlib.deflateRawSync(datos, { level: 6 });
    const comun = Buffer.alloc(26);
    comun.writeUInt16LE(20, 0); comun.writeUInt16LE(0x0800, 2); comun.writeUInt16LE(8, 4); comun.writeUInt16LE(hora, 6); comun.writeUInt16LE(dia, 8);
    comun.writeUInt32LE(crc32(datos), 10); comun.writeUInt32LE(comp.length, 14); comun.writeUInt32LE(datos.length, 18); comun.writeUInt16LE(n.length, 22);
    partes.push(Buffer.from([0x50, 0x4B, 3, 4]), comun, n, comp);
    const resto = Buffer.alloc(14);
    resto.writeUInt32LE(pos, 10);
    indice.push(Buffer.from([0x50, 0x4B, 1, 2, 20, 0]), comun, resto, n);
    pos += 30 + n.length + comp.length;
  }
  const central = Buffer.concat(indice);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054B50, 0); fin.writeUInt16LE(archivos.length, 8); fin.writeUInt16LE(archivos.length, 10); fin.writeUInt32LE(central.length, 12); fin.writeUInt32LE(pos, 16);
  return Buffer.concat([...partes, central, fin]);
}

const xml = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function letra(i) { let s = ''; for (let n = i + 1; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; }
const CAB = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// hojas: [{ nombre, columnas: [], filas: [[]] }] → Buffer. Los números van como número y el texto nunca como fórmula.
export function xlsx(hojas, fecha) {
  const celda = (v, ref, estilo = '') => {
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${Number.isInteger(v) && Math.abs(v) >= 10000 ? ' s="2"' : ''}><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${estilo}><is><t xml:space="preserve">${xml(typeof v === 'boolean' ? (v ? 'sí' : 'no') : v)}</t></is></c>`;
  };
  const hoja = (h) => {
    const fila = (l, i, estilo) => `<row r="${i}">${l.map((v, j) => celda(v, `${letra(j)}${i}`, estilo)).join('')}</row>`;
    const muestra = h.filas.slice(0, 60);
    const ancho = h.columnas.map((t, j) => Math.min(Math.max(String(t).length, ...muestra.map((f) => String(f[j] ?? '').length)) + 3, 60));
    const ultima = `${letra(Math.max(h.columnas.length - 1, 0))}${h.filas.length + 1}`;
    return `${CAB}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${ultima}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      + `<cols>${ancho.map((a, j) => `<col min="${j + 1}" max="${j + 1}" width="${a}" customWidth="1"/>`).join('')}</cols><sheetData>${fila(h.columnas, 1, ' s="1"')}${h.filas.map((f, i) => fila(f, i + 2)).join('')}</sheetData>${h.filas.length ? `<autoFilter ref="A1:${ultima}"/>` : ''}</worksheet>`;
  };
  const NS = 'http://schemas.openxmlformats.org';
  const nums = hojas.map((_, i) => i + 1);
  return zip([
    ['[Content_Types].xml', `${CAB}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${nums.map((n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${CAB}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${CAB}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets>${hojas.map((h, i) => `<sheet name="${xml(h.nombre.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${CAB}<Relationships xmlns="${NS}/package/2006/relationships">${nums.map((n) => `<Relationship Id="rId${n}" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/>`).join('')}<Relationship Id="rId${hojas.length + 1}" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${CAB}<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EDF5"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...hojas.map((h, i) => [`xl/worksheets/sheet${i + 1}.xml`, hoja(h)]),
  ], fecha);
}
