/** @import { SpreadsheetWorkbook } from './spreadsheet' */
/** @import { ExcelMappingConfig, EntityMappingDefinition, FieldMappingDefinition } from '../config/excelMappingConfig' */
/** @import { ColumnIdentification, Constraints, DepartmentRule, EntityKey, InputData, SheetIdentificationResult, Team, WorkbookAnalysisResult, Zone } from '../types' */
import { defaultExcelMappingConfig } from '../config/excelMappingConfig.js';
import { DEFAULT_MODEL_PARAMETERS, emptyConstraint, expectedOnSite, normalizeBusinessFamily, normalizeName, unitKey } from '../engine/model.js';
/**
 * Normalizes a header for flexible matching: lowercase, no accents, separators as spaces.
 * @param {string | null | undefined} text
 * @returns {string}
 */
export function normalizeKey(text) {
  if (text == null) return '';
  return String(text)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[_\-–—./\\'’]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
/**
 * 0-based column index to Excel letter (0 -> 'A', 26 -> 'AA').
 * @param {number} index
 * @returns {string}
 */
export function columnIndexToLetter(index) {
  let letter = '';
  let temp = index;
  while (temp >= 0) {
    letter = String.fromCharCode((temp % 26) + 65) + letter;
    temp = Math.floor(temp / 26) - 1;
  }
  return letter;
}
/** @type {EntityKey[]} */ const ENTITY_ORDER = ['zones', 'teams', 'constraints', 'departments'];
const TRUE_TOKENS = new Set(['true', '1', 'oui', 'yes', 'y', 'o', 'x', 'vrai', 'high', 'ib', 'required', 'requis', 'obligatoire']);
const FALSE_TOKENS = new Set(['false', '0', 'non', 'no', 'n', 'faux', 'standard', 'none', '-']);
/**
 * @param {unknown} v
 * @returns {boolean}
 */
function isBlank(v) {
  return v === null || v === undefined || String(v).trim() === '';
}
/**
 * @param {unknown} v
 * @returns {boolean | undefined}
 */
export function parseBoolean(v) {
  if (isBlank(v)) return undefined;
  const n = normalizeKey(String(v));
  if (TRUE_TOKENS.has(n)) return true;
  if (FALSE_TOKENS.has(n)) return false;
  return undefined;
}
/**
 * Number with "," or "." decimals; tolerates units ("120 seats").
 * @param {unknown} v
 * @returns {number | undefined}
 */
export function parseNumber(v) {
  if (isBlank(v)) return undefined;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  const s = String(v).trim().replace(/\s/g, '').replace(',', '.');
  const direct = Number(s.replace('%', ''));
  if (Number.isFinite(direct)) return direct;
  const m = s.match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : undefined;
}
/**
 * Rate in 0–1. Accepts "75%", "75" (read as a percentage) and "0.75".
 * @param {unknown} v
 * @returns {number | undefined}
 */
export function parseRatio(v) {
  if (isBlank(v)) return undefined;
  const s = String(v).trim();
  let n = parseNumber(s);
  if (n === undefined) return undefined;
  if (s.includes('%') || n > 1) n = n / 100;
  return n;
}
/**
 * Lists are separated by , ; | or line breaks ("/" is kept: it separates department and sub-department).
 * @param {unknown} v
 * @returns {string[]}
 */
export function parseStringList(v) {
  if (isBlank(v)) return [];
  return String(v)
    .split(/[,;|\n\r]+/)
    .map(s => s.trim().replace(/\s+/g, ' '))
    .filter(s => s.length > 0);
}
export class ExcelSheetAnalyser {
  /**
   * @private
   */
  config;
  /**
   * @param {ExcelMappingConfig} [config=defaultExcelMappingConfig]
   */
  constructor(config = defaultExcelMappingConfig) {
    this.config = config;
  }
  /**
   * Days: separated by , ; | / + spaces or line breaks; French / English / short forms.
   * @public
   * @param {unknown} raw
   * @returns {string[]}
   */
  parseDaysList(raw) {
    if (isBlank(raw)) return [];
    /** @type {string[]} */ const out = [];
    for (const token of String(raw).split(/[,;|/+\s]+/)) {
      const norm = normalizeKey(token);
      if (!norm) continue;
      const day = this.config.dayAliases[norm] ?? token.trim();
      if (!out.includes(day)) out.push(day);
    }
    return out;
  }
  /**
   * @public
   * @param {unknown} raw
   * @returns {string[]}
   */
  parseStringList(raw) {
    return parseStringList(raw);
  }
  /**
   * @public
   * @param {SpreadsheetWorkbook} workbook
   * @returns {WorkbookAnalysisResult}
   */
  analyseWorkbook(workbook) {
    /** @type {string[]} */ const warnings = [];
    const sheetsAnalyzed = workbook.SheetNames;
    /** @type {InputData} */ const emptyData = { zones: [], teams: [], constraints: [], departments: [] };
    if (sheetsAnalyzed.length === 0) {
      return {
        isSuccessful: false,
        sheetsAnalyzed: [],
        entities: {},
        missingEntities: ['zones', 'teams'],
        data: emptyData,
        warnings: ['The uploaded workbook contains no sheets.'],
      };
    }
    // 1. Scan candidate header rows for every entity
    /** @type {Record<EntityKey, MatchCandidate[]>} */ const candidates = { zones: [], teams: [], constraints: [], departments: [] };
    for (const sheetName of sheetsAnalyzed) {
      const rows = /** @type {Row[]} */ (workbook.Sheets[sheetName] ?? []);
      if (rows.length === 0) continue;
      const maxScan = Math.min(rows.length, this.config.maxHeaderScanRows);
      for (let r = 0; r < maxScan; r++) {
        const row = rows[r];
        if (!row || row.every(isBlank)) continue;
        for (const entity of ENTITY_ORDER) {
          const def = this.config.entities[entity];
          if (!def) continue;
          const c = this.evaluateHeaderRow(entity, def, sheetName, r, row, rows.slice(r + 1, r + 4));
          if (c) candidates[entity].push(c);
        }
      }
    }
    // 2. Choose the best candidate per entity
    /** @type {Partial<Record<EntityKey, SheetIdentificationResult>>} */ const chosen = {};
    /** @type {EntityKey[]} */ const missingEntities = [];
    const pick = /** @param {EntityKey} entity @param {string} [preferredSheet] @param {{ sheet: string; row: number }[]} [exclude] */ (
      entity,
      preferredSheet,
      exclude = [],
    ) => {
      const pool = candidates[entity].filter(
        c => c.missingRequired.length === 0 && !exclude.some(e => e.sheet === c.sheetName && e.row === c.headerRowIndex),
      );
      const best = this.selectBestCandidate(pool, preferredSheet);
      if (best) chosen[entity] = this.buildSheetIdentification(best, workbook);
      return best;
    };
    if (!pick('zones')) {
      missingEntities.push('zones');
      warnings.push('Could not identify the Zones table: it needs a zone identifier and an available seats column.');
    }
    const teamsPick = pick('teams');
    if (!teamsPick) {
      missingEntities.push('teams');
      warnings.push('Could not identify the Departments & Sub-departments table: it needs a Department and a Headcount column.');
    }
    const constraintsPick = pick('constraints', teamsPick?.sheetName);
    if (!constraintsPick) {
      warnings.push('No presence days / preferences table found: sub-departments will have no presence days until they are entered.');
    }
    // A department-rules table must be a table of its own (not the units or preferences table).
    const used = [teamsPick, constraintsPick].filter(Boolean).map(c => ({ sheet: c.sheetName, row: c.headerRowIndex }));
    pick('departments', undefined, used);
    // 3. Extract records
    const zones = chosen.zones ? this.extractZones(chosen.zones, workbook) : [];
    const teams = chosen.teams ? this.extractTeams(chosen.teams, workbook, warnings) : [];
    const constraints = chosen.constraints
      ? this.extractConstraints(chosen.constraints, workbook, teams, warnings)
      : teams.map(t => emptyConstraint(t.team_id));
    const departments = chosen.departments ? this.extractDepartments(chosen.departments, workbook) : [];
    return {
      isSuccessful: zones.length > 0 && teams.length > 0,
      sheetsAnalyzed,
      entities: chosen,
      missingEntities,
      data: { zones, teams, constraints, departments },
      warnings,
    };
  }
  // --- Header detection ---
  /**
   * @private
   * @param {EntityKey} entity
   * @param {EntityMappingDefinition} def
   * @param {string} sheetName
   * @param {number} rowIndex
   * @param {Row} headerCells
   * @param {Row[]} sampleRows
   * @returns {MatchCandidate | null}
   */
  evaluateHeaderRow(entity, def, sheetName, rowIndex, headerCells, sampleRows) {
    const normSheet = normalizeKey(sheetName);
    const sheetNameMatch = def.sheetAliases.some(alias => {
      const a = normalizeKey(alias);
      return normSheet === a || normSheet.includes(a);
    });
    const identifiedColumns = this.assignColumns(def, headerCells, sampleRows);
    const matched = Object.keys(identifiedColumns);
    if (matched.length === 0) return null;
    const missingRequired = def.identifyingFields.filter(k => !identifiedColumns[k]);
    if (def.requireAnyOf?.length && !def.requireAnyOf.some(k => identifiedColumns[k])) {
      missingRequired.push(`one of: ${def.requireAnyOf.join(', ')}`);
    }
    const requiredCount = matched.filter(k => def.fields[k]?.required).length;
    const score =
      requiredCount * 100 + (matched.length - requiredCount) * 25 + (sheetNameMatch ? 50 : 0) - missingRequired.length * 80 - rowIndex * 2;
    return { entity, sheetName, headerRowIndex: rowIndex, score, identifiedColumns, missingRequired };
  }
  /**
   * Header ↔ alias priority: exact > word boundary > substring; earlier aliases win ties.
   * @private
   * @param {string} normHeader
   * @param {string} alias
   * @param {number} aliasIndex
   * @returns {number}
   */
  matchPriority(normHeader, alias, aliasIndex) {
    if (!alias) return -1;
    if (normHeader === alias) return 1000 - aliasIndex;
    if (normHeader.startsWith(alias + ' ') || normHeader.endsWith(' ' + alias)) return 700 - aliasIndex;
    if (alias.length >= 4 && normHeader.includes(alias)) return 400 - aliasIndex;
    return -1;
  }
  /**
   * Assigns columns to fields, best matches first, so that a column feeds only one field.
   * @private
   * @param {EntityMappingDefinition} def
   * @param {Row} headerCells
   * @param {Row[]} sampleRows
   * @returns {Record<string, ColumnIdentification>}
   */
  assignColumns(def, headerCells, sampleRows) {
    /** @type {{ field: string; fieldDef: FieldMappingDefinition; col: number; priority: number; alias: string; header: string }[]} */ const options =
      [];
    for (const [field, fieldDef] of Object.entries(def.fields)) {
      const aliases = fieldDef.aliases.map(normalizeKey);
      for (let col = 0; col < headerCells.length; col++) {
        const header = String(headerCells[col] ?? '').trim();
        if (!header) continue;
        const normHeader = normalizeKey(header);
        let best = -1;
        let bestAlias = '';
        aliases.forEach((a, i) => {
          const p = this.matchPriority(normHeader, a, i);
          if (p > best) {
            best = p;
            bestAlias = fieldDef.aliases[i];
          }
        });
        if (best >= 0) options.push({ field, fieldDef, col, priority: best, alias: bestAlias, header });
      }
    }
    options.sort((a, b) => b.priority - a.priority || Number(b.fieldDef.required) - Number(a.fieldDef.required) || a.col - b.col);
    /** @type {Record<string, ColumnIdentification>} */ const out = {};
    const usedCols = new Set();
    for (const o of options) {
      if (out[o.field] || usedCols.has(o.col)) continue;
      usedCols.add(o.col);
      out[o.field] = {
        targetField: o.fieldDef.targetField,
        fieldLabel: o.fieldDef.label,
        columnIndex: o.col,
        columnLetter: columnIndexToLetter(o.col),
        detectedHeader: o.header,
        matchedAlias: o.alias,
        required: o.fieldDef.required,
        sampleValues: sampleRows.map(r => r?.[o.col]).filter(v => v !== undefined),
      };
    }
    return out;
  }
  /**
   * @private
   * @param {MatchCandidate[]} pool
   * @param {string} [preferredSheet]
   * @returns {MatchCandidate | null}
   */
  selectBestCandidate(pool, preferredSheet) {
    if (pool.length === 0) return null;
    const bonus = /** @param {MatchCandidate} c */ c => c.score + (preferredSheet && c.sheetName === preferredSheet ? 30 : 0);
    return [...pool].sort((a, b) => bonus(b) - bonus(a))[0];
  }
  /**
   * @private
   * @param {MatchCandidate} c
   * @param {SpreadsheetWorkbook} workbook
   * @returns {SheetIdentificationResult}
   */
  buildSheetIdentification(c, workbook) {
    const rows = /** @type {Row[]} */ (workbook.Sheets[c.sheetName] ?? []);
    return {
      entity: c.entity,
      sheetName: c.sheetName,
      headerRowIndex: c.headerRowIndex,
      confidence: Math.min(100, Math.max(10, c.score)),
      identifiedColumns: c.identifiedColumns,
      missingRequiredFields: c.missingRequired,
      totalRowsFound: rows.slice(c.headerRowIndex + 1).filter(r => r && !r.every(isBlank)).length,
      validRecordsExtracted: 0,
    };
  }
  // --- Typed extraction ---
  /**
   * Reads the data rows of a table as typed records (blank cells → undefined unless a default exists).
   * @public
   * @param {SheetIdentificationResult} id
   * @param {SpreadsheetWorkbook} workbook
   * @param {EntityKey} entity
   * @returns {Record<string, any>[]}
   */
  readRecords(id, workbook, entity) {
    const def = this.config.entities[entity];
    const rows = /** @type {Row[]} */ (workbook.Sheets[id.sheetName] ?? []).slice(id.headerRowIndex + 1);
    /** @type {Record<string, any>[]} */ const records = [];
    for (const row of rows) {
      if (!row || row.every(isBlank)) continue;
      /** @type {Record<string, any>} */ const rec = {};
      for (const [field, col] of Object.entries(id.identifiedColumns)) {
        const fd = def.fields[field];
        if (!fd) continue;
        const raw = row[col.columnIndex];
        /** @type {any} */ let value;
        switch (fd.type) {
          case 'number':
            value = parseNumber(raw);
            break;
          case 'ratio':
            value = parseRatio(raw);
            break;
          case 'boolean':
            value = parseBoolean(raw);
            break;
          case 'stringArray':
            value = isBlank(raw) ? undefined : parseStringList(raw);
            break;
          case 'dayArray':
            value = isBlank(raw) ? undefined : this.parseDaysList(raw);
            break;
          default:
            value = isBlank(raw) ? undefined : String(raw).trim();
        }
        if (value === undefined && fd.defaultValue !== undefined) {
          value = Array.isArray(fd.defaultValue) ? [...fd.defaultValue] : fd.defaultValue;
        }
        if (value !== undefined) rec[field] = value;
      }
      records.push(rec);
    }
    return records;
  }
  /**
   * Department cells left blank under a merged/grouped header inherit the department above.
   * @public
   * @param {Record<string, any>[]} records
   * @returns {void}
   */
  fillDownDepartments(records) {
    /** @type {string | undefined} */ let last;
    for (const r of records) {
      if (r.department) last = r.department;
      else if (r.sub_department && last) r.department = last;
    }
  }
  /**
   * @public
   * @param {SheetIdentificationResult} id
   * @param {SpreadsheetWorkbook} workbook
   * @returns {Zone[]}
   */
  extractZones(id, workbook) {
    /** @type {Zone[]} */ const zones = [];
    for (const r of this.readRecords(id, workbook, 'zones')) {
      if (!r.zone_id) continue;
      const ibRaw = normalizeKey(String(r.ib_level ?? ''));
      const isIb = ['high', 'ib', 'true', '1', 'yes', 'oui', 'y', 'x'].includes(ibRaw) || ibRaw.includes('securise') || ibRaw.includes('barrier');
      const typeRaw = normalizeKey(String(r.type ?? ''));
      const meeting = /bulle|reunion|meeting|conference/.test(typeRaw);
      const acoustic = normalizeKey(String(r.zone_type ?? ''));
      /** @type {Zone} */ const zone = {
        zone_id: String(r.zone_id),
        capacity_max: Number.isFinite(r.capacity_max) ? r.capacity_max : 0,
        ib_level: isIb ? 'High' : 'Standard',
        security_level: isIb ? 'High' : 'Standard',
        type: meeting ? 'Bulle/Reunion' : 'OpenSpace',
        zone_type: /silen|calme/.test(acoustic) || acoustic === 'true' ? 'Silent' : 'Standard',
      };
      if (r.building) zone.building = String(r.building);
      if (r.floor !== undefined) zone.floor = String(r.floor);
      if (r.building_part) zone.building_part = String(r.building_part);
      if (r.side) zone.side = String(r.side);
      if (Number.isFinite(r.surbooking_factor) && r.surbooking_factor > 0) zone.surbooking_factor = r.surbooking_factor;
      if (r.is_dedicated) zone.is_dedicated = true;
      if (r.is_excluded) zone.is_excluded = true;
      if (r.adjacent_zone_ids?.length) zone.adjacent_zone_ids = r.adjacent_zone_ids;
      if (r.ib_system) zone.ib_system = String(r.ib_system);
      if (r.ib_allowed_departments?.length) zone.ib_allowed_departments = r.ib_allowed_departments;
      zones.push(zone);
    }
    id.validRecordsExtracted = zones.length;
    return zones;
  }
  /**
   * @public
   * @param {SheetIdentificationResult} id
   * @param {SpreadsheetWorkbook} workbook
   * @param {string[]} warnings
   * @returns {Team[]}
   */
  extractTeams(id, workbook, warnings) {
    const records = this.readRecords(id, workbook, 'teams');
    this.fillDownDepartments(records);
    /** @type {Team[]} */ const teams = [];
    const seen = new Set();
    for (const r of records) {
      if (!r.department) continue;
      const team_id = unitKey(r.department, r.sub_department);
      const norm = normalizeName(team_id);
      if (seen.has(norm)) {
        warnings.push(`"${team_id}" appears more than once in the sub-departments table: only the first row is used.`);
        continue;
      }
      seen.add(norm);
      /** @type {Team} */ const team = {
        team_id,
        department: String(r.department),
        headcount_theoretical: Number.isFinite(r.headcount_theoretical) ? r.headcount_theoretical : 0,
        effective_volume: 0,
      };
      if (r.sub_department && team_id !== team.department) team.sub_department = String(r.sub_department);
      if (r.presence_ratio_history !== undefined) team.presence_ratio_history = r.presence_ratio_history;
      const family = normalizeBusinessFamily(r.business_family);
      if (family) team.business_family = family;
      if (r.is_union) team.is_union = true;
      if (Number.isFinite(r.spatial_mobility_tolerance)) team.spatial_mobility_tolerance = r.spatial_mobility_tolerance;
      if (Number.isFinite(r.presence_mobility_tolerance)) team.presence_mobility_tolerance = r.presence_mobility_tolerance;
      if (r.previous_zone_id) team.previous_zone_id = String(r.previous_zone_id);
      if (r.mandatory_zones?.length) team.mandatory_zones = r.mandatory_zones;
      if (r.mandatory_floor) team.mandatory_floor = String(r.mandatory_floor);
      team.effective_volume = expectedOnSite(team, DEFAULT_MODEL_PARAMETERS.absenteeism);
      teams.push(team);
    }
    id.validRecordsExtracted = teams.length;
    return teams;
  }
  /**
   * @private
   * @param {SheetIdentificationResult} id
   * @param {SpreadsheetWorkbook} workbook
   * @param {Team[]} teams
   * @param {string[]} warnings
   * @returns {Constraints[]}
   */
  extractConstraints(id, workbook, teams, warnings) {
    const records = this.readRecords(id, workbook, 'constraints');
    this.fillDownDepartments(records);
    const unitByNorm = new Map(teams.map(t => [normalizeName(t.team_id), t.team_id]));
    const explicit = new Map(); // unit id -> constraint
    /** @type {{ dept: string; c: Constraints }[]} */ const departmentLevel = [];
    /** @type {string[]} */ const unknown = [];
    for (const r of records) {
      if (!r.department) continue;
      const key = unitKey(r.department, r.sub_department);
      /** @type {Constraints} */ const c = {
        team_id: key,
        requires_ib: Boolean(r.requires_ib),
        requires_security: Boolean(r.requires_ib),
        mandatory_days: r.mandatory_days ?? [],
        preferred_days: r.preferred_days ?? [],
        preferred_zones: r.preferred_zones ?? [],
        affinity_teams: r.affinity_teams ?? [],
        information_barrier_teams: r.information_barrier_teams ?? [],
      };
      if (r.preferred_zone_ranking?.length) c.preferred_zone_ranking = r.preferred_zone_ranking;
      if (r.preferred_day_ranking?.length) c.preferred_day_ranking = r.preferred_day_ranking;
      const unit = unitByNorm.get(normalizeName(key));
      if (unit) {
        if (!explicit.has(unit)) explicit.set(unit, { ...c, team_id: unit });
        continue;
      }
      // A row for a whole department applies to its sub-departments that have no row of their own.
      const deptUnits = teams.filter(t => normalizeName(t.department) === normalizeName(key));
      if (!r.sub_department && deptUnits.length > 0) departmentLevel.push({ dept: key, c });
      else unknown.push(key);
    }
    for (const { dept, c } of departmentLevel) {
      for (const t of teams.filter(tt => normalizeName(tt.department) === normalizeName(dept))) {
        if (!explicit.has(t.team_id)) explicit.set(t.team_id, { ...c, team_id: t.team_id });
      }
    }
    if (departmentLevel.length > 0) {
      warnings.push(
        `Presence & preferences given for a whole department (${departmentLevel.map(d => d.dept).join(', ')}) were applied to each of its sub-departments.`,
      );
    }
    if (unknown.length > 0) {
      warnings.push(
        `Presence & preferences rows ignored, no matching sub-department in the sub-departments table: ${[...new Set(unknown)].join(', ')}.`,
      );
    }
    id.validRecordsExtracted = explicit.size;
    return teams.map(t => explicit.get(t.team_id) ?? emptyConstraint(t.team_id));
  }
  /**
   * @public
   * @param {SheetIdentificationResult} id
   * @param {SpreadsheetWorkbook} workbook
   * @returns {DepartmentRule[]}
   */
  extractDepartments(id, workbook) {
    /** @type {DepartmentRule[]} */ const out = [];
    const seen = new Set();
    for (const r of this.readRecords(id, workbook, 'departments')) {
      if (!r.department) continue;
      const n = normalizeName(r.department);
      if (seen.has(n)) continue;
      seen.add(n);
      /** @type {DepartmentRule} */ const rule = { department: String(r.department) };
      if (r.mandatory_zones?.length) rule.mandatory_zones = r.mandatory_zones;
      if (r.mandatory_floor) rule.mandatory_floor = String(r.mandatory_floor);
      if (r.information_barrier_departments?.length) rule.information_barrier_departments = r.information_barrier_departments;
      if (r.requires_ib) rule.requires_ib = true;
      const family = normalizeBusinessFamily(r.business_family);
      if (family) rule.business_family = family;
      if (Object.keys(rule).length > 1) out.push(rule);
    }
    id.validRecordsExtracted = out.length;
    return out;
  }
}
/** @typedef {(string | number)[]} Row */
/**
 * @typedef {Object} MatchCandidate
 * @property {EntityKey} entity
 * @property {string} sheetName
 * @property {number} headerRowIndex
 * @property {number} score
 * @property {Record<string, ColumnIdentification>} identifiedColumns
 * @property {string[]} missingRequired
 */
