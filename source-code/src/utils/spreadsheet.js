/**
 * Spreadsheet adapter: reads and writes Excel .xlsx files with the browser's own capabilities
 * (ZIP via CompressionStream / DecompressionStream, XML via DOMParser), no external library.
 *
 * Reading contract: every sheet becomes a 2D array of strings, empty cells as ''.
 * - Values: shared / inline / formula strings (trimmed), numbers, TRUE / FALSE, dates as
 *   YYYY-MM-DD (numbers with a date number format, 1900 or 1904 date system).
 * - Cells in error (#N/A…) and formulas without a computed value are empty.
 * - Empty rows at the bottom and empty columns on the right are dropped; rows are padded to the
 *   sheet's width. Merged cells keep their value in the top-left cell only.
 * Only .xlsx files are supported (not legacy .xls).
 */
import { createZip, openZip } from './zip.js';

const NS_REL_TRANSITIONAL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const NS_REL_STRICT = 'http://purl.oclc.org/ooxml/officeDocument/relationships/';

/** Built-in number formats that display dates or times (all locales). */
const BUILT_IN_DATE_FORMATS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58, 71, 72, 73, 74,
  75, 76, 77, 78, 79, 80, 81,
]);
const DATE_TOKENS = new Set(['s', 'ss', 'm', 'mm', 'h', 'hh', 'am', 'pm', 'a', 'p', 'd', 'dd', 'ddd', 'dddd', 'aaa', 'aaaa', 'aaaaa', 'mmm', 'mmmm', 'mmmmm', 'y', 'yy', 'yyyy', 'e', 'ee', 'eeee']);

/**
 * Whether a custom number format displays a date or a time (e.g. 'dd/mm/yyyy', 'mmm-yy', 'hh:mm').
 * @param {string} template
 */
export function isDateFormatTemplate(template) {
  const t = template.toLowerCase().replace(/;@$/, '').replace(/\\./g, ' ');
  return t.split(';').some(part => {
    const p = part
      .replace(/"[^"]*"/g, ' ')
      .replace(/(\[?[smhd]{1,2}\]?)[.,]00?0?/g, '$1')
      .replace(/\[([smhd]{1,2})\]/g, '$1')
      .replace(/\[[^\]]*\]/g, '');
    const tokens = p.split(/[^a-z0#?%]+/).filter(Boolean);
    return tokens.length > 0 && tokens.every(token => DATE_TOKENS.has(token));
  });
}

/**
 * Excel serial date -> milliseconds since 1970 (UTC).
 * @param {number} serial
 * @param {boolean} epoch1904
 */
function excelDateToTime(serial, epoch1904) {
  const DAY = 86400000;
  if (epoch1904) serial += 4 * 365 + 2;
  return Math.floor((serial - (2 + 70 * 365 + 17)) * DAY);
}

/**
 * @param {Uint8Array | null} bytes
 * @returns {Document | null}
 */
function parseXml(bytes) {
  if (!bytes) return null;
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Damaged Excel file (invalid XML).');
  return doc;
}

/**
 * Elements with this local name (any namespace prefix).
 * @param {Document | Element} node
 * @param {string} name
 * @returns {Element[]}
 */
const all = (node, name) => [...node.getElementsByTagNameNS('*', name)];

/** @param {Element} el @param {string} name */
const child = (el, name) => {
  for (const c of el.children) if (c.localName === name) return c;
  return null;
};

/**
 * Text of a shared or inline string: plain <t>, or the concatenated runs <r><t>, without the
 * phonetic guides <rPh>.
 * @param {Element} el <si> or <is>
 */
function stringText(el) {
  let text = '';
  let rich = false;
  for (const c of el.children) {
    if (c.localName === 't') text = c.textContent ?? '';
    else if (c.localName === 'r') {
      if (!rich) text = '';
      rich = true;
      for (const t of c.children) if (t.localName === 't') text += t.textContent ?? '';
    }
  }
  return text;
}

/** 'BC12' -> [12, 55] (1-based row and column). @param {string} ref */
function cellAddress(ref) {
  const m = /^([A-Z]+)(\d+)$/i.exec(ref || '');
  if (!m) return null;
  let col = 0;
  for (const ch of m[1].toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
  return [Number(m[2]), col];
}

/** @param {string} target */
function partPath(target) {
  return target.startsWith('/') ? target.slice(1) : 'xl/' + target;
}

/**
 * Value of a cell as read: string, number, boolean, Date or null (empty).
 * @param {Element} c
 * @param {{ shared: string[], dateStyles: boolean[], epoch1904: boolean }} ctx
 * @returns {string | number | boolean | Date | null}
 */
function cellValue(c, ctx) {
  const type = c.getAttribute('t') || 'n';
  const vEl = child(c, 'v');
  const v = vEl ? (vEl.textContent ?? '') : undefined;
  /** @param {string} s */
  const text = s => {
    const trimmed = s.trim();
    return trimmed === '' ? null : trimmed;
  };
  switch (type) {
    case 'str':
      return v ? text(v) : null;
    case 'inlineStr': {
      const is = child(c, 'is');
      return is ? text(stringText(is)) : null;
    }
    case 's': {
      if (!v) return null;
      const s = ctx.shared[Number(v)];
      if (s === undefined) throw new Error(`Damaged Excel file (cell ${c.getAttribute('r')}).`);
      return text(s);
    }
    case 'b':
      return v === '1' ? true : v === '0' ? false : null;
    case 'e':
      return null;
    case 'd': {
      if (!v) return null;
      const d = new Date(v);
      return isNaN(d.valueOf()) ? null : d;
    }
    default: {
      if (!v) return null;
      const n = Number(v);
      if (isNaN(n)) return null;
      const style = Number(c.getAttribute('s') || 0);
      if (c.hasAttribute('s') && ctx.dateStyles[style]) return new Date(excelDateToTime(n, ctx.epoch1904));
      return n;
    }
  }
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function cellToString(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date) return isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10);
  return String(value);
}

/**
 * Reads the rows of one worksheet.
 * @param {Document} doc
 * @param {{ shared: string[], dateStyles: boolean[], epoch1904: boolean }} ctx
 * @returns {string[][]}
 */
function readSheet(doc, ctx) {
  /** @type {(string | number | boolean | Date | null)[][]} */
  const rows = [];
  let width = 0;
  let lastDataRow = 0;
  const sheetData = all(doc, 'sheetData')[0];
  if (!sheetData) return [];
  let rowNumber = 0;
  for (const rowEl of sheetData.children) {
    if (rowEl.localName !== 'row') continue;
    const r = Number(rowEl.getAttribute('r')) || 0;
    /** @type {(string | number | boolean | Date | null)[]} */
    const row = [];
    let column = 0;
    let firstCellRow = 0;
    for (const c of rowEl.children) {
      if (c.localName !== 'c') continue;
      const address = cellAddress(c.getAttribute('r') ?? '');
      column = address ? address[1] : column + 1;
      if (address && !firstCellRow) firstCellRow = address[0];
      const value = cellValue(c, ctx);
      if (value === null) continue;
      while (row.length < column - 1) row.push(null);
      row[column - 1] = value;
      width = Math.max(width, column);
    }
    rowNumber = r || firstCellRow || rowNumber + 1;
    while (rows.length < rowNumber - 1) rows.push([]);
    rows[rowNumber - 1] = row;
    if (row.length) lastDataRow = rowNumber;
  }
  return rows.slice(0, lastDataRow).map(row => {
    const out = row.map(cellToString);
    while (out.length < width) out.push('');
    return out;
  });
}

/**
 * Reads every worksheet of an .xlsx file, in workbook order.
 * @param {ArrayBuffer} buffer
 * @returns {Promise<SpreadsheetWorkbook>}
 */
export async function readWorkbook(buffer) {
  const zip = openZip(buffer);
  const workbook = parseXml(await zip.read('xl/workbook.xml'));
  const rels = parseXml(await zip.read('xl/_rels/workbook.xml.rels'));
  if (!workbook || !rels) throw new Error('Not an Excel (.xlsx) workbook.');

  /** @type {Record<string, string>} */
  const sheetPaths = {};
  let sharedPath = '';
  let stylesPath = '';
  for (const rel of all(rels, 'Relationship')) {
    const type = (rel.getAttribute('Type') ?? '').replace(NS_REL_TRANSITIONAL, '').replace(NS_REL_STRICT, '');
    const target = partPath(rel.getAttribute('Target') ?? '');
    if (type === 'worksheet') sheetPaths[rel.getAttribute('Id') ?? ''] = target;
    else if (type === 'sharedStrings') sharedPath = target;
    else if (type === 'styles') stylesPath = target;
  }

  const shared = sharedPath ? (parseXml(await zip.read(sharedPath)) ?? null) : null;
  const styles = stylesPath ? parseXml(await zip.read(stylesPath)) : null;
  /** @type {Record<number, string>} */
  const customFormats = {};
  /** @type {boolean[]} */
  const dateStyles = [];
  if (styles) {
    for (const f of all(styles, 'numFmt')) {
      const id = Number(f.getAttribute('numFmtId'));
      if (id >= 100) customFormats[id] = f.getAttribute('formatCode') ?? '';
    }
    const baseFormats = all(styles, 'cellStyleXfs')
      .flatMap(x => all(x, 'xf'))
      .map(xf => xf.getAttribute('numFmtId'));
    for (const xf of all(styles, 'cellXfs').flatMap(x => all(x, 'xf'))) {
      // A cell style without its own number format inherits the one of its parent style (built-in formats only).
      const own = xf.getAttribute('numFmtId');
      const parent = Number(xf.getAttribute('xfId') || 0);
      if (own !== null) {
        const id = Number(own);
        dateStyles.push(BUILT_IN_DATE_FORMATS.has(id) || (customFormats[id] !== undefined && isDateFormatTemplate(customFormats[id])));
      } else {
        const inherited = parent ? Number(baseFormats[parent]) : NaN;
        dateStyles.push(BUILT_IN_DATE_FORMATS.has(inherited));
      }
    }
  }
  const pr = all(workbook, 'workbookPr')[0];
  const ctx = {
    shared: shared ? all(shared, 'si').map(stringText) : [],
    dateStyles,
    epoch1904: pr?.getAttribute('date1904') === '1' || pr?.getAttribute('date1904') === 'true',
  };

  /** @type {SpreadsheetWorkbook} */
  const result = { SheetNames: [], Sheets: {} };
  for (const sheet of all(workbook, 'sheet')) {
    const name = sheet.getAttribute('name');
    if (!name) continue;
    const relId = sheet.getAttributeNS(NS_REL_TRANSITIONAL.slice(0, -1), 'id') || sheet.getAttributeNS(NS_REL_STRICT.slice(0, -1), 'id') || sheet.getAttribute('r:id');
    const path = sheetPaths[relId ?? ''];
    const doc = path ? parseXml(await zip.read(path)) : null;
    result.SheetNames.push(name);
    result.Sheets[name] = doc ? readSheet(doc, ctx) : [];
  }
  return result;
}

// ---------------------------------------------------------------------------------------------
// Writing

/** @param {string} s */
const xml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// eslint-disable-next-line no-control-regex
const XML_INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

/** 1 -> 'A', 28 -> 'AB' @param {number} n */
function columnName(n) {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/**
 * Builds an .xlsx file. Each sheet: optional bold header row (frozen), rows of cells, column widths.
 * @param {{ sheet: string; header: string[]; rows: XlsxCell[][]; widths?: number[] }[]} sheets
 * @returns {Promise<Blob>}
 */
export async function buildXlsx(sheets) {
  /** Styles in use: key 'bold|format' -> cellXfs index. */
  /** @type {Map<string, number>} */
  const styleIds = new Map([['0|', 0]]);
  /** @type {Map<string, number>} */
  const formatIds = new Map();
  /** @param {boolean} bold @param {string} [format] */
  const styleOf = (bold, format = '') => {
    const key = `${bold ? 1 : 0}|${format}`;
    if (!styleIds.has(key)) styleIds.set(key, styleIds.size);
    if (format && !formatIds.has(format)) formatIds.set(format, 164 + formatIds.size);
    return /** @type {number} */ (styleIds.get(key));
  };

  /**
   * @param {XlsxCell} cell
   * @param {string} ref
   * @param {boolean} [boldRow]
   */
  const cellXml = (cell, ref, boldRow = false) => {
    if (cell === null || cell === undefined) return '';
    const value = typeof cell === 'object' ? cell.value : cell;
    if (value === null || value === undefined || value === '') return '';
    const s = typeof cell === 'object' ? styleOf(Boolean(cell.bold) || boldRow, cell.format) : styleOf(boldRow);
    const sAttr = s ? ` s="${s}"` : '';
    if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}"${sAttr}><v>${value}</v></c>`;
    const text = String(value).replace(XML_INVALID, '');
    return `<c r="${ref}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${xml(text)}</t></is></c>`;
  };

  const sheetXml = sheets.map(s => {
    const rows = [...(s.header.length ? [s.header] : []), ...s.rows];
    const widths = s.widths ?? s.header.map(h => Math.min(40, Math.max(12, h.length + 4)));
    const pane = s.header.length
      ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
      : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
    const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const data = rows
      .map((row, r) => {
        const bold = Boolean(s.header.length) && r === 0;
        return `<row r="${r + 1}">${row.map((cell, c) => cellXml(cell, columnName(c + 1) + (r + 1), bold)).join('')}</row>`;
      })
      .join('');
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      `${pane}<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${data}</sheetData></worksheet>`
    );
  });

  const xfs = [...styleIds.keys()].map(key => {
    const [bold, format] = key.split('|');
    const numFmt = format ? formatIds.get(format) : 0;
    return `<xf numFmtId="${numFmt}" fontId="${bold === '1' ? 1 : 0}" fillId="0" borderId="0" xfId="0"${numFmt ? ' applyNumberFormat="1"' : ''}${bold === '1' ? ' applyFont="1"' : ''}/>`;
  });
  const styles =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    (formatIds.size
      ? `<numFmts count="${formatIds.size}">${[...formatIds].map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${xml(code)}"/>`).join('')}</numFmts>`
      : '') +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>';

  const sheetName = (/** @type {string} */ name) => xml(name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
  const workbook =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<bookViews><workbookView/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${sheetName(s.sheet)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`;
  const workbookRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS_REL_TRANSITIONAL}worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
    `<Relationship Id="rId${sheets.length + 1}" Type="${NS_REL_TRANSITIONAL}styles" Target="styles.xml"/>` +
    '</Relationships>';
  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '</Types>';
  const rootRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    `<Relationship Id="rId1" Type="${NS_REL_TRANSITIONAL}officeDocument" Target="xl/workbook.xml"/>` +
    '</Relationships>';

  return createZip([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'xl/workbook.xml', data: workbook },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRels },
    { name: 'xl/styles.xml', data: styles },
    ...sheetXml.map((data, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data })),
  ]);
}

/**
 * Saves a file through the browser's download.
 * @param {Blob} blob
 * @param {string} fileName
 */
function saveFile(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/**
 * Builds a multi-sheet .xlsx and downloads it. The header row (when given) is bold and frozen.
 * `widths` overrides the column widths (in characters).
 * @param {{ sheet: string; header: string[]; rows: XlsxCell[][]; widths?: number[] }[]} sheets
 * @param {string} fileName
 * @returns {Promise<void>}
 */
export async function downloadSheetsAsXlsx(sheets, fileName) {
  saveFile(await buildXlsx(sheets), fileName);
}

/** @typedef {string[][]} SheetRows */
/**
 * A cell: plain value, or a value with an Excel number format (e.g. '0%') and/or bold text.
 * @typedef {string | number | null | { value: string | number | null; format?: string; bold?: boolean }} XlsxCell
 */
/**
 * @typedef {Object} SpreadsheetWorkbook
 * @property {string[]} SheetNames
 * @property {Record<string, SheetRows>} Sheets
 */
