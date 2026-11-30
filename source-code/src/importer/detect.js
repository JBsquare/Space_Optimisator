/** @import { RoleDefinition, SheetRole } from './roles' */
/** @import { ExcelMappingConfig } from '../config/excelMappingConfig' */
/** @import { ColumnIdentification } from '../types' */
/** @import { SpreadsheetWorkbook } from '../utils/spreadsheet' */
import { columnIndexToLetter, normalizeKey } from '../utils/excelSheetAnalyser.js';
import { PLAN_SHEET } from '../utils/allocationFile.js';
import { RAW_ROLES, appRoles, isPersonalHeader } from './roles.js';
const MAX_HEADER_SCAN = 15;
const MIN_SCORE = 150;
const PEOPLE_ID_HEADER = /\bpeople ?id\b|\bpeopleid\b|matricule|employee (id|number)|personnel number/;
const DAY_LIST_HEADER = /mandatory|preferred|obligatoire|souhait|prefer|ranking|classement|\bdays\b|\bjours\b/;
/**
 * @param {unknown} v
 * @returns {boolean}
 */
function isBlank(v) {
  return v === null || v === undefined || String(v).trim() === '';
}
/**
 * @param {number} fileIndex
 * @param {string} sheetName
 * @returns {string}
 */
export function sheetKey(fileIndex, sheetName) {
  return `${fileIndex}::${sheetName}`;
}
/**
 * Header ↔ alias priority: exact > word boundary > substring (≥ 4 characters); earlier aliases win ties.
 * @param {string} normHeader
 * @param {string} alias
 * @param {number} aliasIndex
 * @returns {number}
 */
function matchPriority(normHeader, alias, aliasIndex) {
  if (!alias) return -1;
  if (normHeader === alias) return 1000 - aliasIndex;
  if (normHeader.startsWith(alias + ' ') || normHeader.endsWith(' ' + alias) || normHeader.includes(' ' + alias + ' ')) return 700 - aliasIndex;
  if (alias.length >= 4 && normHeader.includes(alias)) return 400 - aliasIndex;
  return -1;
}
/**
 * @param {RoleDefinition} def
 * @param {Row} header
 * @param {Row[]} sample
 * @param {Set<number>} excluded
 * @returns {Record<string, ColumnIdentification>}
 */
function assignColumns(def, header, sample, excluded) {
  /** @type {{ key: string; col: number; priority: number; alias: string; required: boolean; label: string }[]} */ const options = [];
  for (const field of def.fields) {
    const aliases = [field.key.replace(/_/g, ' '), ...field.aliases].map(normalizeKey);
    for (let col = 0; col < header.length; col++) {
      if (excluded.has(col)) continue;
      const h = normalizeKey(header[col]);
      if (!h) continue;
      let best = -1;
      let bestAlias = '';
      aliases.forEach((a, i) => {
        const p = matchPriority(h, a, i);
        if (p > best) {
          best = p;
          bestAlias = a;
        }
      });
      if (best >= 0) options.push({ key: field.key, col, priority: best, alias: bestAlias, required: Boolean(field.required), label: field.label });
    }
  }
  options.sort((a, b) => b.priority - a.priority || Number(b.required) - Number(a.required) || a.col - b.col);
  /** @type {Record<string, ColumnIdentification>} */ const out = {};
  const used = new Set();
  for (const o of options) {
    if (out[o.key] || used.has(o.col)) continue;
    used.add(o.col);
    out[o.key] = makeColumn(def, o.key, o.col, header, sample, o.alias);
  }
  return out;
}
/**
 * @param {RoleDefinition} def
 * @param {string} key
 * @param {number} col
 * @param {Row} header
 * @param {Row[]} sample
 * @param {string} [alias='']
 * @returns {ColumnIdentification}
 */
function makeColumn(def, key, col, header, sample, alias = '') {
  const field = def.fields.find(f => f.key === key);
  return {
    targetField: key,
    fieldLabel: field?.label ?? key,
    columnIndex: col,
    columnLetter: columnIndexToLetter(col),
    detectedHeader: String(header[col] ?? '').trim(),
    matchedAlias: alias,
    required: Boolean(field?.required),
    sampleValues: sample
      .map(r => r?.[col])
      .filter(v => !isBlank(v))
      .slice(0, 3),
  };
}
/**
 * @param {Row} header
 * @param {Set<number>} taken
 * @param {Set<number>} excluded
 * @param {Record<string, string>} dayAliases
 * @returns {DayColumn[]}
 */
function findDayColumns(header, taken, excluded, dayAliases) {
  /** @type {DayColumn[]} */ const out = [];
  const seen = new Set();
  header.forEach((cell, index) => {
    if (taken.has(index) || excluded.has(index)) return;
    const norm = normalizeKey(cell);
    if (!norm || DAY_LIST_HEADER.test(norm)) return;
    const day = norm
      .split(' ')
      .map(t => dayAliases[t])
      .find(Boolean);
    if (day && !seen.has(day)) {
      seen.add(day);
      out.push({ day, index, header: String(cell).trim() });
    }
  });
  return out;
}
/**
 * @param {RoleDefinition} def
 * @param {string} sheetName
 * @param {string} fileName
 * @returns {number}
 */
function hintScore(def, sheetName, fileName) {
  const s = normalizeKey(sheetName);
  const f = normalizeKey(fileName.replace(/\.xlsx$/i, ''));
  const hints = def.hints.map(normalizeKey).filter(Boolean);
  if (hints.some(h => s === h || (h.length >= 3 && s.includes(h)))) return 50;
  if (hints.some(h => h.length >= 3 && f.includes(h))) return 25;
  return 0;
}
/**
 * @param {RoleDefinition} def
 * @param {Row[]} rows
 * @param {number} r
 * @param {string} sheetName
 * @param {string} fileName
 * @param {ExcelMappingConfig} config
 * @param {Set<number>} excluded
 * @returns {Candidate}
 */
function evaluate(def, rows, r, sheetName, fileName, config, excluded) {
  const header = rows[r] ?? [];
  const sample = rows.slice(r + 1, r + 4);
  const columns = assignColumns(def, header, sample, excluded);
  const has = /** @param {string} k */ k => Boolean(columns[k]);
  const missing = def.fields.filter(f => f.required && !has(f.key)).map(f => f.label);
  /** @type {DayColumn[]} */ let dayColumns = [];
  /** @type {Candidate['layout']} */ let layout;
  if (def.role === 'presence') {
    dayColumns = findDayColumns(header, new Set(Object.values(columns).map(c => c.columnIndex)), excluded, config.dayAliases);
    if (dayColumns.length < 2 && !has('present_count')) missing.push('People present (one column per day, or a single column)');
  } else if (def.requireAnyOf?.length && !def.requireAnyOf.some(has)) {
    missing.push(`one of: ${def.requireAnyOf.map(k => def.fields.find(f => f.key === k)?.label ?? k).join(', ')}`);
  }
  if ((def.role === 'copresence' || def.role === 'ib_relations') && !has('department') && !has('sub_department') && !has('team_name')) {
    missing.push('Department, sub-department or team');
  }
  const fields = Object.keys(columns);
  const requiredCount = def.fields.filter(f => f.required && has(f.key)).length;
  let score = requiredCount * 100 + (fields.length - requiredCount) * 25 + hintScore(def, sheetName, fileName) - r * 2;
  const headerNorm = header.map(normalizeKey);
  const hasPeopleId = headerNorm.some(h => PEOPLE_ID_HEADER.test(h));
  switch (def.role) {
    case 'people':
      if (has('people_id')) score += 100;
      break;
    case 'capacity':
      if (has('cluster')) score += 80;
      if (has('cluster_ib') || has('floor_ib')) score += 20;
      break;
    case 'ib_teams':
      score += 60;
      if (hasPeopleId) missing.push('(a people list is not an IB list)');
      break;
    case 'presence':
      score += (dayColumns.length >= 2 || has('present_count') ? 100 : 0) + dayColumns.length * 20;
      if (hasPeopleId) missing.push('(a people list is not a presence overview)');
      break;
    case 'seating': {
      if (has('cluster')) score += 60;
      const loc = [columns.cluster, columns.zone].filter(Boolean).map(c => normalizeKey(c.detectedHeader));
      if (loc.some(h => /prefer|wish|souhait|mandatory|obligatoire|compulsory|allowed|autoris/.test(h)))
        missing.push('(zone preferences, not a seating plan)');
      if (hasPeopleId) missing.push('(a people list is not a seating plan)');
      if (headerNorm.some(h => /information barrier|^ib$|capacit|seats|headcount capacity/.test(h)) && !has('department'))
        missing.push('(capacity list)');
      break;
    }
    case 'copresence':
    case 'ib_relations':
      layout = 'rows';
      score += 100;
      break;
    case 'app_units':
      if (hasPeopleId) missing.push('(one row per person: read as a people list)');
      if (columns.headcount_theoretical && /present|presence/.test(normalizeKey(columns.headcount_theoretical.detectedHeader))) {
        missing.push('(people present per day is not a headcount)');
      }
      if (columns.headcount_theoretical && /\b(fte|etp)\b/.test(normalizeKey(columns.headcount_theoretical.detectedHeader))) score -= 60;
      break;
    case 'app_preferences':
    case 'app_department_rules':
      if (hasPeopleId) missing.push('(one row per person: read as a people list)');
      break;
  }
  return { role: def.role, def, row: r, score, columns, dayColumns, missing, layout };
}
/** Relation sheets laid out as a matrix: row labels down the first column, partner labels across the header. */
/**
 * Column holding the row labels of a matrix: the first column with text in most rows below the header.
 * @param {Row[]} rows
 * @param {number} headerRow
 * @returns {number}
 */
export function matrixLabelColumn(rows, headerRow) {
  const body = rows.slice(headerRow + 1, headerRow + 30).filter(r => r && !r.every(isBlank));
  const width = Math.max(0, ...body.map(r => r.length));
  for (let c = 0; c < width; c++) {
    const texts = body.filter(r => !isBlank(r[c]) && Number.isNaN(Number(r[c]))).length;
    if (texts >= Math.max(2, body.length / 2)) return c;
  }
  return 0;
}
/**
 * @param {RoleDefinition} def
 * @param {Row[]} rows
 * @param {number} r
 * @param {string} sheetName
 * @param {string} fileName
 * @returns {Candidate | null}
 */
function evaluateMatrix(def, rows, r, sheetName, fileName) {
  const hint = hintScore(def, sheetName, fileName);
  if (hint < 50) return null;
  const header = rows[r] ?? [];
  const labelCol = matrixLabelColumn(rows, r);
  const labels = header.filter((c, i) => i > labelCol && !isBlank(c));
  const body = rows.slice(r + 1).filter(row => row && !isBlank(row[labelCol]));
  if (labels.length < 2 || body.length < 2) return null;
  return { role: def.role, def, row: r, score: 150 + hint, columns: {}, dayColumns: [], missing: [], layout: 'matrix' };
}
/**
 * @param {Row} header
 * @returns {number[]}
 */
function personalColumnsOf(header) {
  return header.map((h, i) => (isPersonalHeader(normalizeKey(h)) ? i : -1)).filter(i => i >= 0);
}
/**
 * @param {Row[]} rows
 * @param {number} headerRow
 * @returns {number}
 */
function countDataRows(rows, headerRow) {
  return rows.slice(headerRow + 1).filter(r => r && !r.every(isBlank)).length;
}
/**
 * @param {number} fileIndex
 * @param {string} fileName
 * @param {string} sheetName
 * @param {Row[]} rows
 * @param {Candidate | null} c
 * @param {SheetRole} autoRole
 * @param {Candidate[]} candidates
 * @param {boolean} overridden
 * @returns {SheetDetection}
 */
function toDetection(fileIndex, fileName, sheetName, rows, c, autoRole, candidates, overridden) {
  const headerRowIndex = c?.row ?? 0;
  const header = (rows[headerRowIndex] ?? []).map(h => String(h ?? '').trim());
  return {
    key: sheetKey(fileIndex, sheetName),
    fileName,
    sheetName,
    role: c?.role ?? 'ignore',
    autoRole,
    overridden,
    confidence: c ? Math.max(10, Math.min(100, Math.round(c.score / 4))) : 0,
    headerRowIndex,
    headers: header,
    columns: c?.columns ?? {},
    dayColumns: c?.dayColumns ?? [],
    layout: c?.layout,
    personalColumns: personalColumnsOf(header),
    dataRows: countDataRows(rows, headerRowIndex),
    candidates: dedupeCandidates(candidates).map(x => ({ role: x.role, score: x.score })),
    missing: c?.missing ?? [],
    note: c ? undefined : rows.length === 0 ? 'Empty sheet' : 'No known table recognised in this sheet',
  };
}
/**
 * @param {Candidate[]} list
 * @returns {Candidate[]}
 */
function dedupeCandidates(list) {
  const best = new Map();
  for (const c of list) if (!best.has(c.role) || best.get(c.role).score < c.score) best.set(c.role, c);
  return [...best.values()].sort((a, b) => b.score - a.score);
}
/**
 * @param {ExcelMappingConfig} config
 * @returns {RoleDefinition[]}
 */
export function allRoleDefinitions(config) {
  return [...RAW_ROLES, ...appRoles(config)];
}
/**
 * Detects one sheet, honouring the user's overrides.
 * @param {number} fileIndex
 * @param {string} fileName
 * @param {string} sheetName
 * @param {Row[]} rows
 * @param {ExcelMappingConfig} config
 * @param {SheetOverride} [override]
 * @returns {SheetDetection}
 */
export function detectSheet(fileIndex, fileName, sheetName, rows, config, override) {
  const defs = allRoleDefinitions(config);
  const scanTo = Math.min(rows.length, MAX_HEADER_SCAN);
  /** @type {Candidate[]} */ const all = [];
  for (let r = 0; r < scanTo; r++) {
    const row = rows[r];
    if (!row || row.every(isBlank)) continue;
    const excluded = new Set(personalColumnsOf(row));
    for (const def of defs) {
      const c = evaluate(def, rows, r, sheetName, fileName, config, excluded);
      if (Object.keys(c.columns).length > 0 || c.dayColumns.length > 0) all.push(c);
      if (def.role === 'copresence' || def.role === 'ib_relations') {
        if (c.missing.length > 0) {
          const m = evaluateMatrix(def, rows, r, sheetName, fileName);
          if (m) all.push(m);
        }
      }
    }
  }
  const valid = all.filter(c => c.missing.length === 0 && c.score >= MIN_SCORE).sort((a, b) => b.score - a.score);
  const auto = valid[0] ?? null;
  /** @type {SheetRole} */ const autoRole = auto?.role ?? 'ignore';
  if (!override || (!override.role && override.headerRow === undefined && !override.columns)) {
    return toDetection(fileIndex, fileName, sheetName, rows, auto, autoRole, valid, false);
  }
  // Forced role / header row / columns
  const role = override.role ?? autoRole;
  if (role === 'ignore') {
    const d = toDetection(fileIndex, fileName, sheetName, rows, null, autoRole, valid, true);
    return { ...d, note: 'Ignored by the user' };
  }
  const def = defs.find(d => d.role === role);
  if (!def) return toDetection(fileIndex, fileName, sheetName, rows, auto, autoRole, valid, false);
  let row = override.headerRow;
  if (row === undefined) {
    const forRole = all.filter(c => c.role === role).sort((a, b) => a.missing.length - b.missing.length || b.score - a.score)[0];
    row =
      forRole?.row ??
      auto?.row ??
      Math.max(
        0,
        rows.findIndex(r => r && !r.every(isBlank)),
      );
  }
  const header = rows[row] ?? [];
  const excluded = new Set(personalColumnsOf(header));
  let c = evaluate(def, rows, row, sheetName, fileName, config, excluded);
  if (c.missing.length > 0 && (role === 'copresence' || role === 'ib_relations')) {
    c = { ...c, layout: 'matrix', missing: [] };
  }
  if (override.columns) {
    const sample = rows.slice(row + 1, row + 4);
    const columns = { ...c.columns };
    for (const [field, idx] of Object.entries(override.columns)) {
      // Another field already using that column loses it.
      if (idx !== null && idx !== undefined) {
        if (excluded.has(idx)) continue; // personal data columns cannot be mapped
        for (const [k, col] of Object.entries(columns)) if (col.columnIndex === idx && k !== field) delete columns[k];
        columns[field] = makeColumn(def, field, idx, header, sample, 'set by the user');
      } else {
        delete columns[field];
      }
    }
    const missing = def.fields.filter(f => f.required && !columns[f.key]).map(f => f.label);
    if (role === 'presence') {
      const days = findDayColumns(header, new Set(Object.values(columns).map(x => x.columnIndex)), excluded, config.dayAliases);
      if (days.length < 2 && !columns.present_count) missing.push('People present (one column per day, or a single column)');
      c = { ...c, columns, dayColumns: days, missing };
    } else {
      if (def.requireAnyOf?.length && !def.requireAnyOf.some(k => columns[k]) && c.layout !== 'matrix') {
        missing.push(`one of: ${def.requireAnyOf.join(', ')}`);
      }
      c = { ...c, columns, missing };
    }
  }
  return toDetection(fileIndex, fileName, sheetName, rows, c, autoRole, valid, true);
}
/**
 * Detects every sheet of a workbook. Allocations exported by the tool are recognised as a whole.
 * @param {number} index
 * @param {string} name
 * @param {SpreadsheetWorkbook} workbook
 * @param {ExcelMappingConfig} config
 * @param {Record<string, SheetOverride>} [overrides={}]
 * @returns {DetectedFile}
 */
export function detectFile(index, name, workbook, config, overrides = {}) {
  const isAllocation = workbook.SheetNames.some(n => normalizeKey(n) === normalizeKey(PLAN_SHEET));
  if (isAllocation) {
    return {
      index,
      name,
      workbook,
      kind: 'allocation',
      sheets: workbook.SheetNames.map(s => ({
        key: sheetKey(index, s),
        fileName: name,
        sheetName: s,
        role: /** @type {SheetRole} */ ('allocation'),
        autoRole: /** @type {SheetRole} */ ('allocation'),
        overridden: false,
        confidence: 100,
        headerRowIndex: 0,
        headers: [],
        columns: {},
        dayColumns: [],
        personalColumns: [],
        dataRows: countDataRows(workbook.Sheets[s] ?? [], 0),
        candidates: [],
        missing: [],
      })),
    };
  }
  return {
    index,
    name,
    workbook,
    kind: 'sources',
    sheets: workbook.SheetNames.map(s =>
      detectSheet(index, name, s, /** @type {Row[]} */ (workbook.Sheets[s] ?? []), config, overrides[sheetKey(index, s)]),
    ),
  };
}
/** @typedef {string[]} Row */
/**
 * @typedef {Object} DayColumn
 * @property {string} day
 * @property {number} index
 * @property {string} header
 */
/**
 * @typedef {Object} SheetDetection
 * @property {string} key Unique key: file index + sheet name.
 * @property {string} fileName
 * @property {string} sheetName
 * @property {SheetRole} role
 * @property {SheetRole} autoRole Role found automatically (before any override).
 * @property {boolean} overridden
 * @property {number} confidence 0–100.
 * @property {number} headerRowIndex
 * @property {string[]} headers Header cells of the header row (personal headers included, flagged in personalColumns).
 * @property {Record<string, ColumnIdentification>} columns
 * @property {DayColumn[]} dayColumns Presence sheets: one column per weekday.
 * @property {'rows' | 'matrix'} [layout] Relation sheets: one row per pair / one row with a list of partners, or a matrix.
 * @property {number[]} personalColumns
 * @property {number} dataRows
 * @property {{ role: SheetRole; score: number }[]} candidates Other roles that matched, best first.
 * @property {string[]} missing Required fields not found (only for a role forced by the user).
 * @property {string} [note]
 */
/**
 * @typedef {Object} DetectedFile
 * @property {number} index
 * @property {string} name
 * @property {SpreadsheetWorkbook} workbook
 * @property {'sources' | 'allocation'} kind 'allocation' = an allocation exported by the tool: added to the scenario comparison.
 * @property {SheetDetection[]} sheets
 */
/**
 * @typedef {Object} SheetOverride
 * @property {SheetRole} [role]
 * @property {number} [headerRow]
 * @property {Record<string, number | null>} [columns] Field → column index (null = not mapped).
 */
/**
 * @typedef {Object} Candidate
 * @property {SheetRole} role
 * @property {RoleDefinition} def
 * @property {number} row
 * @property {number} score
 * @property {Record<string, ColumnIdentification>} columns
 * @property {DayColumn[]} dayColumns
 * @property {string[]} missing
 * @property {'rows' | 'matrix'} [layout]
 */
