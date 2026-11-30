/** @import { DetectedFile, SheetDetection } from './detect' */
/** @import { SheetRole } from './roles' */
/** @import { ExcelMappingConfig } from '../config/excelMappingConfig' */
/** @import { BusinessFamily, Constraints, DepartmentRule, InputData, SheetIdentificationResult, Team, Zone } from '../types' */
import { BUSINESS_FAMILIES, DAYS_OF_WEEK } from '../types.js';
import { emptyConstraint, normalizeBusinessFamily, normalizeName, unitKey } from '../engine/model.js';
import { ExcelSheetAnalyser, normalizeKey, parseBoolean, parseNumber, parseStringList } from '../utils/excelSheetAnalyser.js';
import { matrixLabelColumn } from './detect.js';
/** @type {ImportSettings} */ export const DEFAULT_IMPORT_SETTINGS = {
  perimeter: 'Marnix',
  latestMonthOnly: true,
  familyByBusinessLine: {},
};
/**
 * @param {unknown} v
 * @returns {boolean}
 */
const isBlank = v => v === null || v === undefined || String(v).trim() === '';
/**
 * @param {Row} row
 * @param {SheetDetection} d
 * @param {string} field
 * @returns {string}
 */
const txt = (row, d, field) => {
  const c = d.columns[field];
  return c ? String(row[c.columnIndex] ?? '').trim() : '';
};
/**
 * @param {DetectedFile} file
 * @param {SheetDetection} d
 * @returns {Row[]}
 */
const dataRows = (file, d) =>
  /** @type {Row[]} */ (file.workbook.Sheets[d.sheetName] ?? []).slice(d.headerRowIndex + 1).filter(r => r && !r.every(isBlank));
/**
 * @param {SheetDetection} d
 * @param {string} [field]
 * @returns {string}
 */
const ref = (d, field) => {
  const base = `${d.fileName} › ${d.sheetName}`;
  if (!field) return base;
  const c = d.columns[field];
  return c ? `${base} › ${c.detectedHeader} (${c.columnLetter})` : base;
};
/**
 * @param {number} n
 * @param {string} word
 * @returns {string}
 */
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
/**
 * Verb agreeing with a count: v(1, 'has', 'have') → 'has'.
 * @param {number} n
 * @param {string} one
 * @param {string} many
 * @returns {string}
 */
const v = (n, one, many) => (n === 1 ? one : many);
/**
 * @param {string[]} items
 * @param {number} [max=8]
 * @returns {string}
 */
const list = (items, max = 8) => `${items.slice(0, max).join(', ')}${items.length > max ? ` … (+${items.length - max})` : ''}`;
/**
 * Fills blank cells of the given fields with the value above (merged / grouped cells).
 * @param {Row[]} rows
 * @param {SheetDetection} d
 * @param {string[]} fields
 * @returns {Row[]}
 */
function fillDown(rows, d, fields) {
  /** @type {Record<string, string>} */ const last = {};
  return rows.map(r => {
    const out = [...r];
    fields.forEach((f, i) => {
      const c = d.columns[f];
      if (!c) return;
      const v = String(out[c.columnIndex] ?? '').trim();
      // A field is inherited only when every field above it in the hierarchy is inherited too.
      const parentsBlank = fields.slice(0, i).every(p => !d.columns[p] || isBlank(r[d.columns[p].columnIndex]));
      if (v) last[f] = v;
      else if (parentsBlank && last[f]) out[c.columnIndex] = last[f];
      if (v) fields.slice(i + 1).forEach(child => delete last[child]);
    });
    return out;
  });
}
/**
 * Sortable key for month values ("2026-08-01", "08/2026", "Aug-26", "2608"…).
 * @param {string} value
 * @returns {string}
 */
export function monthSortKey(value) {
  const v = value.trim();
  let m = v.match(/^(\d{4})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}`;
  m = v.match(/^(\d{1,2})[-/.](\d{4})$/);
  if (m) return `${m[2]}-${m[1].padStart(2, '0')}`;
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const fr = ['janv', 'fevr', 'mars', 'avr', 'mai', 'juin', 'juil', 'aout', 'sept', 'oct', 'nov', 'dec'];
  const n = normalizeKey(v);
  m = n.match(/^([a-z]+)\s*(\d{2,4})$/);
  if (m) {
    const word = m[1];
    let idx = months.findIndex(x => word.startsWith(x));
    if (idx < 0) idx = fr.findIndex(x => word.startsWith(x.slice(0, 3)));
    if (idx >= 0) {
      const y = m[2].length === 2 ? `20${m[2]}` : m[2];
      return `${y}-${String(idx + 1).padStart(2, '0')}`;
    }
  }
  m = v.match(/^(\d{2})(\d{2})$/); // YYMM, e.g. "2608"
  if (m) return `20${m[1]}-${m[2]}`;
  return v;
}
/**
 * Suggested business family from the name of a business line (to be confirmed by the user).
 * @param {string} line
 * @returns {BusinessFamily | undefined}
 */
export function suggestFamily(line) {
  const n = normalizeKey(line);
  if (!n) return undefined;
  const direct = normalizeBusinessFamily(line);
  if (direct && BUSINESS_FAMILIES.includes(direct)) return direct;
  if (
    /\b(risk|finance|hr|human|legal|compliance|audit|communication|procurement|support|staff|cfo|cro|coo office|corporate functions?|real estate|facility)\b/.test(
      n,
    )
  )
    return 'Support Functions';
  if (/\b(retail|customer|client|loyalty|private|contact|daily banking|service cent(er|re))\b/.test(n)) return 'Client & Customer Loyalty';
  if (/\b(operations?|ops|tech|it|delivery|data|digital|engineering|kyc|payments?|back office)\b/.test(n)) return 'Delivery';
  if (/\b(front|markets?|sales|trading|wholesale|corporate|investment|lending|treasury|coverage)\b/.test(n)) return 'Front Office';
  return undefined;
}
/**
 * Text flag of the IB columns: "Oui", "Yes", "X", "Possible"…
 * @param {string} v
 * @returns {boolean | undefined}
 */
function ibFlag(v) {
  if (isBlank(v)) return undefined;
  const b = parseBoolean(v);
  if (b !== undefined) return b;
  const n = normalizeKey(v);
  if (/impossible|not possible|pas possible|^non\b|^no\b/.test(n)) return false;
  if (/possible|^ib\b|^oui\b|^yes\b/.test(n)) return true;
  return undefined;
}
class UnitResolver {
  /**
   * @private
   * @default Map<string, string>
   */
  byKey = new Map();
  /**
   * @private
   * @default Map<string, Set<string>>
   */
  bySub = new Map();
  /**
   * @private
   * @default Map<string, Set<string>>
   */
  byTeam = new Map();
  /**
   * @private
   * @default Map<string, string>
   */
  departments = new Map();
  /**
   * @param {Team[]} units
   * @param {Map<string, Set<string>>} [teamNames=new Map()]
   */
  constructor(units, teamNames = new Map()) {
    for (const u of units) {
      this.byKey.set(normalizeName(u.team_id), u.team_id);
      this.departments.set(normalizeName(u.department), u.department);
      const sub = normalizeName(u.sub_department ?? '');
      if (sub) this.add(this.bySub, sub, u.team_id);
    }
    for (const [name, ids] of teamNames) for (const id of ids) this.add(this.byTeam, name, id);
  }
  /**
   * @private
   * @param {Map<string, Set<string>>} map
   * @param {string} key
   * @param {string} id
   * @returns {void}
   */
  add(map, key, id) {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(id);
  }
  /**
   * @private
   * @param {Map<string, Set<string>>} map
   * @param {string} key
   * @param {string} [dept]
   * @returns {string | undefined}
   */
  unique(map, key, dept) {
    const ids = map.get(normalizeName(key));
    if (!ids) return undefined;
    let pool = [...ids];
    if (dept && pool.length > 1) pool = pool.filter(id => normalizeName(id).startsWith(normalizeName(dept) + ' /'));
    return pool.length === 1 ? pool[0] : undefined;
  }
  /**
   * A row of another file: department + sub-department (+ team name).
   * @param {string} dept
   * @param {string} sub
   * @param {string} [team='']
   * @returns {Resolved | null}
   */
  resolve(dept, sub, team = '') {
    if (dept && sub) {
      const id = this.byKey.get(normalizeName(unitKey(dept, sub)));
      if (id) return { kind: 'unit', id };
    }
    if (sub) {
      const id = this.unique(this.bySub, sub, dept) ?? this.unique(this.byTeam, sub, dept);
      if (id) return { kind: 'unit', id };
    }
    if (team) {
      const id =
        (dept ? this.byKey.get(normalizeName(unitKey(dept, team))) : undefined) ??
        this.unique(this.byTeam, team, dept) ??
        this.unique(this.bySub, team, dept);
      if (id) return { kind: 'unit', id };
    }
    if (dept && !sub && !team) {
      const own = this.byKey.get(normalizeName(dept));
      if (own && !this.hasSubUnits(dept)) return { kind: 'unit', id: own };
      const name = this.departments.get(normalizeName(dept));
      if (name) return { kind: 'department', name };
    }
    return null;
  }
  /**
   * A free-text name: "Department / Sub-department", a sub-department, a team or a department.
   * @param {string} text
   * @returns {Resolved | null}
   */
  resolveText(text) {
    const t = text.trim();
    if (!t) return null;
    const id = this.byKey.get(normalizeName(t));
    if (id) return { kind: 'unit', id };
    if (t.includes('/')) {
      const [d, ...rest] = t.split('/');
      return this.resolve(d.trim(), rest.join('/').trim());
    }
    const unit = this.unique(this.bySub, t) ?? this.unique(this.byTeam, t);
    if (unit) return { kind: 'unit', id: unit };
    const dept = this.departments.get(normalizeName(t));
    if (dept) return { kind: 'department', name: dept };
    return null;
  }
  /**
   * @param {string} dept
   * @returns {boolean}
   */
  hasSubUnits(dept) {
    const n = normalizeName(dept);
    return [...this.byKey.keys()].some(k => k.startsWith(n + ' /'));
  }
  /**
   * @param {string} dept
   * @param {Team[]} units
   * @returns {Team[]}
   */
  unitsOf(dept, units) {
    return units.filter(u => normalizeName(u.department) === normalizeName(dept));
  }
}
// ---------------------------------------------------------------------------------------------
// Assembly
/**
 * @param {DetectedFile[]} files
 * @param {ExcelMappingConfig} config
 * @param {ImportSettings} settings
 * @returns {ImportResult}
 */
export function assembleInput(files, config, settings) {
  /** @type {ImportIssue[]} */ const issues = [];
  /** @type {FieldLineage[]} */ const lineage = [];
  const analyser = new ExcelSheetAnalyser(config);
  const fileOf = new Map();
  /** @type {Partial<Record<SheetRole, SheetDetection[]>>} */ const byRole = {};
  for (const f of files) {
    if (f.kind !== 'sources') continue;
    for (const s of f.sheets) {
      fileOf.set(s.key, f);
      if (s.role === 'ignore' || s.missing.length > 0) continue;
      (byRole[s.role] ??= []).push(s);
    }
  }
  const sheets = /** @param {SheetRole} role */ role => byRole[role] ?? [];
  const rowsOf = /** @param {SheetDetection} d */ d => dataRows(fileOf.get(d.key), d);
  const identification = /** @param {SheetDetection} d @param {SheetIdentificationResult['entity']} entity @returns {SheetIdentificationResult} */ (
    d,
    entity,
  ) => ({
    entity,
    sheetName: d.sheetName,
    headerRowIndex: d.headerRowIndex,
    confidence: d.confidence,
    identifiedColumns: d.columns,
    missingRequiredFields: [],
    totalRowsFound: d.dataRows,
    validRecordsExtracted: 0,
  });
  /** @type {Partial<Record<SheetRole, SheetDetection[]>>} */ const used = {};
  const markUsed = /** @param {SheetDetection} d */ d => (used[d.role] ??= []).push(d);
  // ---- 1. People list → sub-departments and headcount (D-01, D-02) ----
  /** @type {Team[]} */ let units = [];
  const teamNames = new Map();
  const unitLine = new Map(); // unit → business line → people
  const lineLabels = new Map();
  let peopleRowsRead = 0;
  let peopleRowsKept = 0;
  let peopleTotal = 0;
  /** @type {string | undefined} */ let monthKept;
  /** @type {string | undefined} */ let perimeterColumn;
  const peopleSheets = [...sheets('people')].sort((a, b) => {
    const rank = /** @param {SheetDetection} d */ d => (d.columns.work_location ? 2 : d.columns.uwp_building ? 1 : 0) + (d.columns.month ? 0.5 : 0);
    return rank(b) - rank(a) || b.dataRows - a.dataRows;
  });
  const people = peopleSheets[0];
  if (peopleSheets.length > 1) {
    issues.push({
      severity: 'info',
      message: `${plural(peopleSheets.length, 'people list')} uploaded: only "${ref(people)}" is used (it has the most complete location columns).`,
      details: peopleSheets.slice(1).map(d => `Not used: ${ref(d)}`),
    });
  }
  if (people) {
    markUsed(people);
    let rows = rowsOf(people);
    peopleRowsRead = rows.length;
    const locField = people.columns.work_location ? 'work_location' : people.columns.uwp_building ? 'uwp_building' : undefined;
    const perimeter = settings.perimeter.trim();
    if (perimeter && locField) {
      perimeterColumn = people.columns[locField].detectedHeader;
      const kept = rows.filter(r => normalizeName(txt(r, people, locField)).includes(normalizeName(perimeter)));
      if (kept.length === 0) {
        issues.push({
          severity: 'warning',
          message: `No row of the people list has "${perimeter}" in "${perimeterColumn}": the perimeter filter was not applied.`,
        });
      } else {
        rows = kept;
      }
    } else if (perimeter && !locField) {
      issues.push({
        severity: 'warning',
        message: `The people list has no work location or building column: every row is counted (perimeter "${perimeter}" not applied).`,
      });
    }
    if (settings.latestMonthOnly && people.columns.month) {
      const months = [...new Set(rows.map(r => txt(r, people, 'month')).filter(Boolean))];
      if (months.length > 1) {
        monthKept = months.sort((a, b) => monthSortKey(a).localeCompare(monthSortKey(b))).at(-1);
        rows = rows.filter(r => txt(r, people, 'month') === monthKept);
        issues.push({ severity: 'info', message: `The people list holds ${months.length} months: only the latest (${monthKept}) is counted.` });
      } else monthKept = months[0];
    }
    peopleRowsKept = rows.length;
    const ids = new Map();
    const anonymous = new Map();
    const meta = new Map();
    let blankDept = 0;
    for (const r of rows) {
      const dept = txt(r, people, 'department');
      if (!dept) {
        blankDept++;
        continue;
      }
      const sub = txt(r, people, 'sub_department');
      const key = unitKey(dept, sub);
      if (!meta.has(key)) meta.set(key, { department: dept, sub: key !== dept ? sub : undefined });
      const pid = txt(r, people, 'people_id');
      if (pid) {
        if (!ids.has(key)) ids.set(key, new Set());
        ids.get(key).add(pid);
      } else anonymous.set(key, (anonymous.get(key) ?? 0) + 1);
      const team = txt(r, people, 'team_name');
      if (team) {
        const n = normalizeName(team);
        if (!teamNames.has(n)) teamNames.set(n, new Set());
        teamNames.get(n).add(key);
      }
      const line = txt(r, people, 'business_line');
      if (line) {
        const lk = normalizeName(line);
        lineLabels.set(lk, lineLabels.get(lk) ?? line);
        if (!unitLine.has(key)) unitLine.set(key, new Map());
        unitLine.get(key).set(lk, (unitLine.get(key).get(lk) ?? 0) + 1);
      }
    }
    units = [...meta.entries()]
      .map(([key, m]) => {
        /** @type {Team} */ const t = {
          team_id: key,
          department: m.department,
          headcount_theoretical: (ids.get(key)?.size ?? 0) + (anonymous.get(key) ?? 0),
          effective_volume: 0,
        };
        if (m.sub) t.sub_department = m.sub;
        return t;
      })
      .sort((a, b) => a.team_id.localeCompare(b.team_id));
    peopleTotal = units.reduce((s, u) => s + u.headcount_theoretical, 0);
    const anon = [...anonymous.values()].reduce((a, b) => a + b, 0);
    if (anon)
      issues.push({
        severity: 'warning',
        message: `${plural(anon, 'row')} of the people list ${v(anon, 'has', 'have')} no People ID: each is counted as one person.`,
      });
    if (blankDept)
      issues.push({
        severity: 'warning',
        message: `${plural(blankDept, 'row')} of the people list ${v(blankDept, 'has', 'have')} no department and ${v(blankDept, 'was', 'were')} not counted.`,
      });
  }
  // ---- 2. Sub-departments in the app format ----
  /** @type {Team[]} */ const appUnits = [];
  for (const d of sheets('app_units')) {
    markUsed(d);
    /** @type {string[]} */ const w = [];
    appUnits.push(...analyser.extractTeams(identification(d, 'teams'), fileOf.get(d.key).workbook, w));
    w.forEach(message => issues.push({ severity: 'warning', message: `${ref(d)}: ${message}` }));
  }
  /** @type {'people' | 'app' | 'lists' | 'none'} */ let unitsSource = units.length ? 'people' : 'none';
  if (!units.length && appUnits.length) {
    units = appUnits.map(u => ({ ...u }));
    unitsSource = 'app';
  }
  // Units from the IB / presence lists when there is no people list (headcount unknown).
  const presenceHeadcount = new Map();
  if (!units.length && (sheets('ib_teams').length || sheets('presence').length)) {
    const seen = new Map();
    for (const d of [...sheets('ib_teams'), ...sheets('presence')]) {
      for (const r of fillDown(rowsOf(d), d, ['department', 'sub_department'])) {
        const dept = txt(r, d, 'department');
        if (!dept) continue;
        const key = unitKey(dept, txt(r, d, 'sub_department'));
        if (!seen.has(key)) {
          /** @type {Team} */ const t = { team_id: key, department: dept, headcount_theoretical: 0, effective_volume: 0 };
          if (key !== dept) t.sub_department = txt(r, d, 'sub_department');
          seen.set(key, t);
        }
        const hc = parseNumber(txt(r, d, 'headcount'));
        if (hc !== undefined) presenceHeadcount.set(key, (presenceHeadcount.get(key) ?? 0) + hc);
      }
    }
    units = [...seen.values()];
    for (const u of units) if (presenceHeadcount.has(u.team_id)) u.headcount_theoretical = presenceHeadcount.get(u.team_id);
    if (units.length) {
      unitsSource = 'lists';
      issues.push({
        severity: presenceHeadcount.size ? 'warning' : 'error',
        message: `No people list uploaded: the sub-departments come from the IB / presence lists${presenceHeadcount.size ? ' and the headcount from the presence overview' : ' and their headcount is unknown (0)'}. Upload the UWP file to count people.`,
      });
    }
  }
  const unitById = new Map(units.map(u => [u.team_id, u]));
  const resolver = new UnitResolver(units, teamNames);
  // Settings of the app-format sub-departments on top of the people list
  if (unitsSource === 'people' && appUnits.length) {
    /** @type {string[]} */ const unknown = [];
    for (const a of appUnits) {
      const r = resolver.resolve(a.department, a.sub_department ?? '');
      const u = r?.kind === 'unit' ? unitById.get(r.id) : undefined;
      if (!u) {
        unknown.push(a.team_id);
        continue;
      }
      if (a.presence_ratio_history !== undefined) u.presence_ratio_history = a.presence_ratio_history;
      if (a.business_family) u.business_family = a.business_family;
      if (a.is_union) u.is_union = true;
      if (a.spatial_mobility_tolerance !== undefined) u.spatial_mobility_tolerance = a.spatial_mobility_tolerance;
      if (a.presence_mobility_tolerance !== undefined) u.presence_mobility_tolerance = a.presence_mobility_tolerance;
      if (a.previous_zone_id) u.previous_zone_id = a.previous_zone_id;
      if (a.mandatory_zones?.length) u.mandatory_zones = a.mandatory_zones;
      if (a.mandatory_floor) u.mandatory_floor = a.mandatory_floor;
    }
    if (unknown.length) {
      issues.push({
        severity: 'warning',
        message: `${plural(unknown.length, 'sub-department')} of the app-format sheet ${v(unknown.length, 'is', 'are')} not in the people list (renamed, or out of the perimeter): their settings were not used.`,
        details: unknown,
      });
    }
  }
  // ---- 3. Zones: capacity per cluster (D-03, D-05, D-06) ----
  /** @type {Zone[]} */ let zones = [];
  const zoneIndex = new Map();
  const unreadIb = new Set();
  for (const d of sheets('capacity')) {
    markUsed(d);
    const file = fileOf.get(d.key);
    const perimeter = settings.perimeter.trim();
    const defaultBuilding =
      perimeter && (normalizeName(file.name).includes(normalizeName(perimeter)) || normalizeName(d.sheetName).includes(normalizeName(perimeter)))
        ? perimeter
        : '';
    /** @type {string[]} */ const skipped = [];
    /** @type {string[]} */ const duplicates = [];
    const original = rowsOf(d);
    const filled = fillDown(original, d, ['building', 'floor', 'zone']);
    // The floor IB possibility is often given once per floor (merged cells): inherit it within the floor.
    if (d.columns.floor_ib && d.columns.floor) {
      const fi = d.columns.floor_ib.columnIndex;
      const fl = d.columns.floor.columnIndex;
      filled.forEach((r, i) => {
        if (i > 0 && isBlank(r[fi]) && isBlank(original[i][fl])) r[fi] = filled[i - 1][fi];
      });
    }
    for (const r of filled) {
      const cluster = txt(r, d, 'cluster');
      const zone = txt(r, d, 'zone');
      const floor = txt(r, d, 'floor');
      if ([cluster, zone, floor].some(v => /^(sub ?)?total\b/i.test(normalizeKey(v)))) continue;
      if (d.columns.cluster ? !cluster : !zone) continue;
      const seats = parseNumber(txt(r, d, 'seats'));
      const id = [zone, floor, cluster].filter(Boolean).join(' · ');
      if (seats === undefined) {
        skipped.push(id);
        continue;
      }
      if (zoneIndex.has(normalizeName(id))) {
        duplicates.push(id);
        continue;
      }
      /** @type {Zone} */ const z = {
        zone_id: id,
        capacity_max: seats,
        ib_level: 'Standard',
        security_level: 'Standard',
        type: 'OpenSpace',
        zone_type: 'Standard',
      };
      const building = txt(r, d, 'building') || defaultBuilding;
      if (building) z.building = building;
      if (floor) z.floor = floor;
      if (zone) {
        const m = zone.match(/^(.+?)\s*[-–—]\s*(.+)$/);
        z.building_part = (m ? m[1] : zone).trim();
        if (m) z.side = /^egmond$/i.test(m[2].trim()) ? 'Egmont' : m[2].trim();
      }
      const clusterIb = ibFlag(txt(r, d, 'cluster_ib'));
      const floorIb = ibFlag(txt(r, d, 'floor_ib'));
      for (const f of ['cluster_ib', 'floor_ib']) {
        const v = txt(r, d, f);
        if (v && ibFlag(v) === undefined) unreadIb.add(v);
      }
      if (clusterIb || floorIb) {
        z.ib_level = 'High';
        z.security_level = 'High';
      }
      zones.push(z);
      zoneIndex.set(normalizeName(id), z);
    }
    if (skipped.length)
      issues.push({
        severity: 'warning',
        message: `${ref(d)}: ${plural(skipped.length, 'row')} without a number of seats ${v(skipped.length, 'was', 'were')} skipped.`,
        details: skipped,
      });
    if (duplicates.length)
      issues.push({
        severity: 'warning',
        message: `${ref(d)}: ${plural(duplicates.length, 'zone')} ${v(duplicates.length, 'appears', 'appear')} twice; only the first row is used.`,
        details: duplicates,
      });
  }
  if (unreadIb.size) {
    issues.push({ severity: 'warning', message: `IB values not understood (read as "no IB"): ${list([...unreadIb])}.` });
  }
  const capacityZones = zones.length > 0;
  /** @type {Zone[]} */ const appZones = [];
  for (const d of sheets('app_zones')) {
    markUsed(d);
    appZones.push(...analyser.extractZones(identification(d, 'zones'), fileOf.get(d.key).workbook));
  }
  if (!capacityZones) {
    zones = appZones;
  } else if (appZones.length) {
    /** @type {string[]} */ const unknown = [];
    for (const a of appZones) {
      const z = zoneIndex.get(normalizeName(a.zone_id));
      if (!z) {
        unknown.push(a.zone_id);
        continue;
      }
      if (a.type === 'Bulle/Reunion') z.type = a.type;
      if (a.surbooking_factor !== undefined) z.surbooking_factor = a.surbooking_factor;
      if (a.is_dedicated) z.is_dedicated = true;
      if (a.is_excluded) z.is_excluded = true;
      if (a.zone_type === 'Silent') z.zone_type = 'Silent';
      if (a.adjacent_zone_ids?.length) z.adjacent_zone_ids = a.adjacent_zone_ids;
      if (a.ib_system) z.ib_system = a.ib_system;
      if (a.ib_allowed_departments?.length) z.ib_allowed_departments = a.ib_allowed_departments;
      if (a.ib_level === 'High') {
        z.ib_level = 'High';
        z.security_level = 'High';
      }
    }
    if (unknown.length) {
      issues.push({
        severity: 'warning',
        message: `${plural(unknown.length, 'zone')} of the app-format sheet ${v(unknown.length, 'is', 'are')} not in the capacity file: their settings were not used.`,
        details: unknown,
      });
    }
  }
  // ---- 4. Constraints, starting from the app-format presence & preferences ----
  const constraints = new Map(units.map(u => [u.team_id, emptyConstraint(u.team_id)]));
  const appPrefCovered = new Set();
  for (const d of sheets('app_preferences')) {
    markUsed(d);
    const records = analyser.readRecords(identification(d, 'constraints'), fileOf.get(d.key).workbook, 'constraints');
    analyser.fillDownDepartments(records);
    /** @type {{ dept: string; rec: Record<string, any> }[]} */ const deptLevel = [];
    /** @type {string[]} */ const unknown = [];
    for (const rec of records) {
      if (!rec.department) continue;
      const r = resolver.resolve(String(rec.department), String(rec.sub_department ?? ''));
      if (r?.kind === 'unit') {
        if (!appPrefCovered.has(r.id)) {
          applyPreference(constraints.get(r.id), rec);
          appPrefCovered.add(r.id);
        }
      } else if (r?.kind === 'department') deptLevel.push({ dept: r.name, rec });
      else unknown.push(unitKey(rec.department, rec.sub_department));
    }
    for (const { dept, rec } of deptLevel) {
      for (const u of resolver.unitsOf(dept, units)) {
        if (appPrefCovered.has(u.team_id)) continue;
        applyPreference(constraints.get(u.team_id), rec);
        appPrefCovered.add(u.team_id);
      }
    }
    if (unknown.length)
      issues.push({ severity: 'warning', message: `${ref(d)}: rows for unknown sub-departments were ignored.`, details: [...new Set(unknown)] });
  }
  // ---- 5. Information barrier per sub-department (D-04) ----
  const ibAnswers = new Map();
  const deptIb = new Map();
  /** @type {string[]} */ const ibUnmatched = [];
  /** @type {string[]} */ const comments = [];
  const unreadFlags = new Set();
  const ibLines = new Map();
  for (const d of sheets('ib_teams')) {
    markUsed(d);
    for (const r of fillDown(rowsOf(d), d, ['business_line', 'department', 'sub_department'])) {
      const dept = txt(r, d, 'department');
      if (!dept) continue;
      const sub = txt(r, d, 'sub_department');
      const team = txt(r, d, 'team_name');
      const raw = txt(r, d, 'ib_flag');
      const flag = ibFlag(raw);
      if (raw && flag === undefined) unreadFlags.add(raw);
      const res = resolver.resolve(dept, sub, team);
      const label = [dept, sub, team].filter(Boolean).join(' / ');
      const comment = txt(r, d, 'comment');
      if (comment) comments.push(`${label}: ${comment}`);
      const line = txt(r, d, 'business_line');
      if (line && res?.kind === 'unit') {
        const lk = normalizeName(line);
        lineLabels.set(lk, lineLabels.get(lk) ?? line);
        if (!ibLines.has(res.id)) ibLines.set(res.id, new Map());
        ibLines.get(res.id).set(lk, (ibLines.get(res.id).get(lk) ?? 0) + 1);
      }
      if (!res) {
        ibUnmatched.push(label);
        continue;
      }
      if (flag === undefined) continue;
      if (res.kind === 'unit') {
        if (!ibAnswers.has(res.id)) ibAnswers.set(res.id, new Set());
        ibAnswers.get(res.id).add(flag);
      } else deptIb.set(res.name, (deptIb.get(res.name) ?? false) || flag);
    }
  }
  /** @type {string[]} */ const conflicts = [];
  for (const [id, answers] of ibAnswers) {
    const c = constraints.get(id);
    if (!c) continue;
    if (answers.size > 1) conflicts.push(id);
    if (answers.has(true)) {
      c.requires_ib = true;
      c.requires_security = true;
    }
  }
  if (conflicts.length)
    issues.push({
      severity: 'warning',
      message: `${plural(conflicts.length, 'sub-department')} ${v(conflicts.length, 'has', 'have')} both "Oui" and "Non" in the IB list: "Oui" was kept (D-04). Please review.`,
      details: conflicts,
    });
  if (ibUnmatched.length)
    issues.push({
      severity: 'info',
      message: `${plural(ibUnmatched.length, 'row')} of the IB list ${v(ibUnmatched.length, 'matches', 'match')} no sub-department of the perimeter (out of the perimeter, or spelled differently).`,
      details: ibUnmatched,
    });
  if (unreadFlags.size) issues.push({ severity: 'warning', message: `IB answers not understood (ignored): ${list([...unreadFlags])}.` });
  if (comments.length)
    issues.push({
      severity: 'info',
      message: `${plural(comments.length, 'comment')} in the IB list, to review (not interpreted by the app).`,
      details: comments,
    });
  // ---- 6. Observed presence (D-07; days are not derived, D-08) ----
  const presenceUnits = new Set();
  /** @type {string[]} */ const presenceUnmatched = [];
  /** @type {string[]} */ const overFull = [];
  const deptRows = new Set();
  for (const d of sheets('presence')) {
    markUsed(d);
    const perUnit = new Map();
    for (const r of fillDown(rowsOf(d), d, ['department', 'sub_department'])) {
      const dept = txt(r, d, 'department');
      if (!dept || /^(grand )?total\b/i.test(normalizeKey(dept))) continue;
      const sub = txt(r, d, 'sub_department');
      const team = txt(r, d, 'team_name');
      const res = resolver.resolve(dept, sub, team) ?? (sub ? resolver.resolve(dept, sub) : null);
      if (!res) {
        presenceUnmatched.push([dept, sub, team].filter(Boolean).join(' / '));
        continue;
      }
      let targets = res.kind === 'unit' ? [res.id] : resolver.unitsOf(res.name, units).map(u => u.team_id);
      if (res.kind === 'department' && targets.length > 1) {
        deptRows.add(res.name); // a department total cannot be split between its sub-departments
        targets = [];
      }
      for (const id of targets) {
        if (!perUnit.has(id)) perUnit.set(id, { days: new Map(), single: 0, singleSeen: false });
        const acc = perUnit.get(id);
        for (const dc of d.dayColumns) {
          const n = parseNumber(r[dc.index]);
          if (n !== undefined) acc.days.set(dc.day, (acc.days.get(dc.day) ?? 0) + n);
        }
        const single = parseNumber(txt(r, d, 'present_count'));
        if (single !== undefined) {
          acc.single += single;
          acc.singleSeen = true;
        }
      }
    }
    for (const [id, acc] of perUnit) {
      const u = unitById.get(id);
      if (!u || presenceUnits.has(id)) continue;
      presenceUnits.add(id);
      const values = DAYS_OF_WEEK.map(day => acc.days.get(day)).filter(/** @param {any} v @returns {v is number} */ v => v !== undefined);
      const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : acc.singleSeen ? acc.single : undefined;
      if (avg === undefined || !(u.headcount_theoretical > 0)) {
        u.presence_ratio_history = 1; // listed as permanent, no observed rate (D-07)
        continue;
      }
      const rate = avg / u.headcount_theoretical;
      if (rate > 1.0001) overFull.push(`${id}: ${avg.toFixed(1)} present on average for ${u.headcount_theoretical} people`);
      u.presence_ratio_history = Math.round(Math.min(1, rate) * 1000) / 1000;
    }
  }
  if (presenceUnmatched.length)
    issues.push({
      severity: 'info',
      message: `${plural(presenceUnmatched.length, 'row')} of the presence overview ${v(presenceUnmatched.length, 'matches', 'match')} no sub-department of the perimeter.`,
      details: [...new Set(presenceUnmatched)],
    });
  if (deptRows.size)
    issues.push({
      severity: 'info',
      message: `Department-level rows of the presence overview were not used (they cannot be split between sub-departments).`,
      details: [...deptRows],
    });
  if (overFull.length)
    issues.push({
      severity: 'warning',
      message: `${plural(overFull.length, 'sub-department')} ${v(overFull.length, 'has', 'have')} more people present than their headcount: the rate was capped at 100%.`,
      details: overFull,
    });
  // ---- 7. Co-presence and IB relations ----
  const relationCounts = { copresence: 0, ib_relations: 0 };
  const relationUnmatched = new Set();
  const deptIbExclusions = new Map();
  const addRelation = /** @param {'copresence' | 'ib_relations'} role @param {Resolved} from @param {Resolved} to */ (role, from, to) => {
    const toRef = to.kind === 'unit' ? to.id : to.name;
    if (role === 'ib_relations' && from.kind === 'department') {
      if (!deptIbExclusions.has(from.name)) deptIbExclusions.set(from.name, new Set());
      deptIbExclusions.get(from.name).add(toRef);
      relationCounts[role]++;
      return;
    }
    const ids = from.kind === 'unit' ? [from.id] : resolver.unitsOf(from.name, units).map(u => u.team_id);
    for (const id of ids) {
      if (id === toRef) continue;
      const c = constraints.get(id);
      if (!c) continue;
      const listRef = role === 'copresence' ? c.affinity_teams : (c.information_barrier_teams ??= []);
      if (!listRef.some(x => normalizeName(x) === normalizeName(toRef))) {
        listRef.push(toRef);
        relationCounts[role]++;
      }
    }
  };
  for (const role of /** @type {const} */ (['copresence', 'ib_relations'])) {
    for (const d of sheets(role)) {
      markUsed(d);
      const file = fileOf.get(d.key);
      if (d.layout === 'matrix') {
        const all = /** @type {Row[]} */ (file.workbook.Sheets[d.sheetName] ?? []);
        const header = all[d.headerRowIndex] ?? [];
        const first = matrixLabelColumn(all, d.headerRowIndex);
        for (const r of all.slice(d.headerRowIndex + 1)) {
          const label = String(r?.[first] ?? '').trim();
          if (!label) continue;
          const from = resolver.resolveText(label);
          if (!from) {
            relationUnmatched.add(label);
            continue;
          }
          header.forEach((h, i) => {
            if (i <= first || isBlank(h) || isBlank(r[i])) return;
            if (parseBoolean(r[i]) === false || parseNumber(r[i]) === 0) return;
            const to = resolver.resolveText(String(h));
            if (!to) relationUnmatched.add(String(h).trim());
            else addRelation(role, from, to);
          });
        }
        continue;
      }
      for (const r of fillDown(rowsOf(d), d, ['department', 'sub_department'])) {
        const dept = txt(r, d, 'department');
        const sub = txt(r, d, 'sub_department');
        const team = txt(r, d, 'team_name');
        if (!dept && !sub && !team) continue;
        const from = dept ? resolver.resolve(dept, sub, team) : resolver.resolveText(sub || team);
        if (!from) {
          relationUnmatched.add([dept, sub, team].filter(Boolean).join(' / '));
          continue;
        }
        /** @type {Resolved[]} */ const partners = [];
        for (const p of parseStringList(txt(r, d, 'partner'))) {
          const to = resolver.resolveText(p);
          if (to) partners.push(to);
          else relationUnmatched.add(p);
        }
        const pDept = txt(r, d, 'partner_department');
        const pSub = txt(r, d, 'partner_sub_department');
        if (pDept || pSub) {
          const to = pDept ? resolver.resolve(pDept, pSub) : resolver.resolveText(pSub);
          if (to) partners.push(to);
          else relationUnmatched.add([pDept, pSub].filter(Boolean).join(' / '));
        }
        partners.forEach(to => addRelation(role, from, to));
      }
    }
  }
  if (relationUnmatched.size) {
    issues.push({
      severity: 'warning',
      message: `${plural(relationUnmatched.size, 'name')} in the co-presence / IB relations ${v(relationUnmatched.size, 'matches', 'match')} no sub-department or department of the perimeter.`,
      details: [...relationUnmatched],
    });
  }
  // ---- 8. Department rules ----
  const rules = new Map();
  for (const d of sheets('app_department_rules')) {
    markUsed(d);
    for (const rule of analyser.extractDepartments(identification(d, 'departments'), fileOf.get(d.key).workbook)) {
      const key = normalizeName(rule.department);
      if (!rules.has(key)) rules.set(key, rule);
    }
  }
  const ruleFor = /** @param {string} dept */ dept => {
    const key = normalizeName(dept);
    if (!rules.has(key)) rules.set(key, { department: dept });
    return rules.get(key);
  };
  for (const [dept, flag] of deptIb) if (flag) ruleFor(dept).requires_ib = true;
  for (const [dept, refs] of deptIbExclusions) {
    const rule = ruleFor(dept);
    rule.information_barrier_departments = [...new Set([...(rule.information_barrier_departments ?? []), ...refs])];
  }
  // Business line → business family (set per department, from its main business line)
  const lineStats = new Map();
  const deptLines = new Map();
  for (const u of units) {
    const lines = unitLine.get(u.team_id) ?? ibLines.get(u.team_id);
    if (!lines) continue;
    for (const [lk, n] of lines) {
      const weight = unitLine.has(u.team_id) ? n : u.headcount_theoretical || 1;
      if (!lineStats.has(lk)) lineStats.set(lk, { departments: new Set(), people: 0 });
      lineStats.get(lk).departments.add(normalizeName(u.department));
      lineStats.get(lk).people += unitLine.has(u.team_id) ? n : u.headcount_theoretical;
      if (!deptLines.has(u.department)) deptLines.set(u.department, new Map());
      deptLines.get(u.department).set(lk, (deptLines.get(u.department).get(lk) ?? 0) + weight);
    }
  }
  const familyOf = /** @param {string} lk @returns {BusinessFamily | ''} */ lk => {
    if (lk in settings.familyByBusinessLine) return settings.familyByBusinessLine[lk];
    const direct = normalizeBusinessFamily(lineLabels.get(lk));
    return direct && BUSINESS_FAMILIES.includes(direct) ? direct : '';
  };
  /** @type {BusinessLineRow[]} */ const businessLines = [...lineStats.entries()]
    .map(([key, s]) => ({
      key,
      line: lineLabels.get(key) ?? key,
      departments: s.departments.size,
      people: s.people,
      family: familyOf(key),
      suggestion: suggestFamily(lineLabels.get(key) ?? key),
    }))
    .sort((a, b) => b.people - a.people);
  let familiesSet = 0;
  /** @type {string[]} */ const mixed = [];
  for (const [dept, lines] of deptLines) {
    const ranked = [...lines.entries()].sort((a, b) => b[1] - a[1]);
    const family = familyOf(ranked[0][0]);
    if (new Set(ranked.map(([lk]) => familyOf(lk))).size > 1) mixed.push(`${dept}: ${ranked.map(([lk]) => lineLabels.get(lk)).join(', ')}`);
    const rule = ruleFor(dept);
    if (family && !rule.business_family) {
      rule.business_family = family;
      familiesSet++;
    }
  }
  if (mixed.length)
    issues.push({
      severity: 'info',
      message: `${plural(mixed.length, 'department')} ${v(mixed.length, 'spans', 'span')} business lines of different families: the family of the main business line was used.`,
      details: mixed,
    });
  const departments = [...rules.values()].filter(r => Object.keys(r).length > 1);
  // ---- 8b. Zone references: current seating, and zones named in app-format sheets ----
  // A zone can be named by its full identifier ('MX2-Trône · 4 · C10') or by any unique part of it
  // ('C10', 'MX2-Trône · 4'); several parts (zone + floor + cluster in separate columns) are combined.
  const zoneTokens = zones.map(z => ({
    z,
    tokens: new Set(
      z.zone_id
        .split('·')
        .map(t => normalizeName(t))
        .filter(Boolean),
    ),
  }));
  const zoneById = new Map(zones.map(z => [normalizeName(z.zone_id), z]));
  const resolveZone = /** @param {...string} parts @returns {Zone | undefined} */ (...parts) => {
    const clean = parts.map(p => String(p ?? '').trim()).filter(Boolean);
    if (!clean.length) return undefined;
    const exact = zoneById.get(normalizeName(clean.join(' · '))) ?? (clean.length === 1 ? zoneById.get(normalizeName(clean[0])) : undefined);
    if (exact) return exact;
    const wanted = clean
      .flatMap(p => p.split('·'))
      .map(t => normalizeName(t))
      .filter(Boolean);
    const match = zoneTokens.filter(({ tokens }) =>
      wanted.every(w => tokens.has(w) || [...tokens].some(t => t === `${w}`.replace(/^(floor|etage|niveau) /, ''))),
    );
    if (match.length === 1) return match[0].z;
    // The most specific part alone (usually the cluster code)
    const last = wanted[wanted.length - 1];
    const byLast = zoneTokens.filter(({ tokens }) => tokens.has(last));
    return byLast.length === 1 ? byLast[0].z : undefined;
  };
  const seatingUnits = new Set();
  const seatingUnknown = new Set();
  const seatingUnmatched = new Set();
  for (const d of sheets('seating')) {
    markUsed(d);
    const best = new Map();
    for (const r of fillDown(rowsOf(d), d, ['building', 'floor', 'zone', 'department', 'sub_department'])) {
      const dept = txt(r, d, 'department');
      if (!dept) continue;
      const sub = txt(r, d, 'sub_department');
      const team = txt(r, d, 'team_name');
      const res = resolver.resolve(dept, sub, team);
      const label = [dept, sub, team].filter(Boolean).join(' / ');
      if (!res || res.kind !== 'unit') {
        seatingUnmatched.add(label);
        continue;
      }
      const zone = resolveZone(txt(r, d, 'zone'), txt(r, d, 'floor'), txt(r, d, 'cluster'));
      if (!zone) {
        seatingUnknown.add([txt(r, d, 'zone'), txt(r, d, 'floor'), txt(r, d, 'cluster')].filter(Boolean).join(' · '));
        continue;
      }
      const people = parseNumber(txt(r, d, 'people')) ?? 1;
      const cur = best.get(res.id);
      if (!cur || people > cur.people) best.set(res.id, { zone, people });
    }
    for (const [id, { zone }] of best) {
      const u = unitById.get(id);
      if (!u || seatingUnits.has(id)) continue;
      u.previous_zone_id = zone.zone_id;
      seatingUnits.add(id);
    }
  }
  if (seatingUnknown.size)
    issues.push({
      severity: 'warning',
      message: `${plural(seatingUnknown.size, 'location')} of the seating plan ${v(seatingUnknown.size, 'matches', 'match')} no zone of the capacity file.`,
      details: [...seatingUnknown],
    });
  if (seatingUnmatched.size)
    issues.push({
      severity: 'info',
      message: `${plural(seatingUnmatched.size, 'row')} of the seating plan ${v(seatingUnmatched.size, 'matches', 'match')} no sub-department of the perimeter.`,
      details: [...seatingUnmatched],
    });
  // Zones named in app-format sheets (current zone, preferred / mandatory zones) → zone identifiers
  const unknownRefs = new Set();
  const canonical = /** @param {string} ref @returns {string} */ ref => {
    if (/^none$/i.test(ref.trim())) return ref;
    const z = resolveZone(ref);
    if (!z) unknownRefs.add(ref);
    return z ? z.zone_id : ref;
  };
  if (zones.length) {
    for (const u of units) {
      if (u.previous_zone_id && !seatingUnits.has(u.team_id)) u.previous_zone_id = canonical(u.previous_zone_id);
      if (u.mandatory_zones?.length) u.mandatory_zones = u.mandatory_zones.map(canonical);
    }
    for (const c of constraints.values()) if (c.preferred_zones.length) c.preferred_zones = c.preferred_zones.map(canonical);
    for (const r of departments) if (r.mandatory_zones?.length) r.mandatory_zones = r.mandatory_zones.map(canonical);
  }
  if (unknownRefs.size)
    issues.push({
      severity: 'warning',
      message: `${plural(unknownRefs.size, 'zone name')} in the app-format sheets ${v(unknownRefs.size, 'matches', 'match')} no zone (or several).`,
      details: [...unknownRefs],
    });
  // ---- 9. Data and checks ----
  /** @type {InputData} */ const data = { zones, teams: units, constraints: units.map(u => constraints.get(u.team_id)), departments };
  if (!zones.length)
    issues.unshift({
      severity: 'error',
      message: 'No zones found: upload the capacity file (seats per cluster) or a Zones sheet in the app format.',
    });
  if (!units.length)
    issues.unshift({
      severity: 'error',
      message: 'No sub-departments found: upload the people list (UWP) or a sub-departments sheet in the app format.',
    });
  const withDays = data.constraints.filter(c => c.mandatory_days.length || c.preferred_days.length).length;
  if (units.length && withDays === 0) {
    issues.push({
      severity: 'warning',
      message:
        'No presence days in the uploaded files (D-08): enter mandatory / preferred days in the editor (Presence & preferences), or upload a sheet that holds them.',
    });
  }
  if (businessLines.some(b => !b.family)) {
    issues.push({
      severity: 'info',
      message: `${plural(businessLines.filter(b => !b.family).length, 'business line')} ${v(businessLines.filter(b => !b.family).length, 'has', 'have')} no business family yet: set them in the import panel (move resistance 1 meanwhile).`,
    });
  }
  // ---- 10. Lineage: where each piece of information comes from ----
  const cov = /** @param {number} n @param {number} total @param {string} what */ (n, total, what) => `${n} of ${plural(total, what)}`;
  const cap = sheets('capacity');
  const capRefs = /** @param {string} field */ field => cap.filter(d => d.columns[field]).map(d => ref(d, field));
  const appZ = sheets('app_zones');
  const appZRefs = /** @param {string} field */ field => appZ.filter(d => d.columns[field]).map(d => ref(d, field));
  const zoneRow =
    /** @param {string} label @param {string} field @param {string} appField @param {string} rule @param {LineageStatus} [fallback] @param {string} [fallbackRule] @returns {FieldLineage} */ (
      label,
      field,
      appField,
      rule,
      fallback = 'missing',
      fallbackRule,
    ) => {
      const found = capRefs(field);
      if (capacityZones && found.length)
        return { group: 'Zones', label, status: field === 'zone' || field === 'cluster_ib' ? 'derived' : 'found', sources: found, rule };
      const app = appZRefs(appField);
      if (app.length) return { group: 'Zones', label, status: 'app', sources: app };
      return { group: 'Zones', label, status: fallback, sources: [], rule: fallbackRule };
    };
  const zoneIdSources = cap.flatMap(d => ['zone', 'floor', 'cluster'].filter(f => d.columns[f]).map(f => ref(d, f)));
  lineage.push(
    capacityZones
      ? {
          group: 'Zones',
          label: 'Zone',
          status: 'derived',
          sources: zoneIdSources,
          rule: "'Zone · Floor · Cluster' (D-05)",
          coverage: plural(zones.length, 'zone'),
        }
      : appZ.length
        ? { group: 'Zones', label: 'Zone', status: 'app', sources: appZRefs('zone_id'), coverage: plural(zones.length, 'zone') }
        : { group: 'Zones', label: 'Zone', status: 'missing', sources: [], rule: 'Upload the capacity file' },
    zoneRow('Available seats', 'seats', 'capacity_max', "'Headcount' of the capacity file = seats of the cluster"),
    (() => {
      const r = zoneRow('Building', 'building', 'building', '', 'default');
      if (r.status === 'default' && zones.some(z => z.building))
        return {
          ...r,
          status: /** @type {const} */ ('derived'),
          sources: cap.map(d => `${d.fileName} (file name)`),
          rule: `"${settings.perimeter}" (perimeter, found in the file name)`,
        };
      return r.status === 'default' ? { ...r, rule: 'None: proximity uses floors only' } : r;
    })(),
    zoneRow('Floor', 'floor', 'floor', '', 'default', 'None'),
    zoneRow('Building part', 'zone', 'building_part', "Before the dash: 'MX2-Trône' → MX2", 'default', 'None'),
    zoneRow('Side', 'zone', 'side', "After the dash: 'MX2-Trône' → Trône; 'Egmond' → 'Egmont' (D-06)", 'default', 'None'),
    (() => {
      const found = cap.flatMap(d => ['cluster_ib', 'floor_ib'].filter(f => d.columns[f]).map(f => ref(d, f)));
      const n = zones.filter(z => z.ib_level === 'High').length;
      if (capacityZones && found.length)
        return {
          group: /** @type {const} */ ('Zones'),
          label: 'IB zone',
          status: /** @type {const} */ ('derived'),
          sources: found,
          rule: 'Cluster IB = yes OR floor IB possibility (D-03)',
          coverage: `${n} IB zone${n === 1 ? '' : 's'}`,
        };
      const app = appZRefs('ib_level');
      return app.length
        ? { group: /** @type {const} */ ('Zones'), label: 'IB zone', status: /** @type {const} */ ('app'), sources: app }
        : {
            group: /** @type {const} */ ('Zones'),
            label: 'IB zone',
            status: /** @type {const} */ ('missing'),
            sources: [],
            rule: 'No IB zone: sub-departments requiring IB cannot be placed',
          };
    })(),
    (() => {
      const app = ['is_dedicated', 'is_excluded', 'type', 'surbooking_factor'].flatMap(f => appZRefs(f));
      return app.length
        ? {
            group: /** @type {const} */ ('Zones'),
            label: 'Dedicated / excluded / meeting rooms / overbooking',
            status: /** @type {const} */ ('app'),
            sources: [...new Set(app)],
          }
        : {
            group: /** @type {const} */ ('Zones'),
            label: 'Dedicated / excluded / meeting rooms / overbooking',
            status: /** @type {const} */ ('default'),
            sources: [],
            rule: 'Not in the documents: open space, not dedicated, global overbooking. Edit in the Zones tab.',
          };
    })(),
  );
  const appU = sheets('app_units');
  const appURefs = /** @param {string} field */ field => appU.filter(d => d.columns[field]).map(d => ref(d, field));
  const unitsLabel = plural(units.length, 'sub-department');
  if (unitsSource === 'people' && people) {
    lineage.push(
      {
        group: 'Sub-departments',
        label: 'Department',
        status: 'found',
        sources: [ref(people, 'department')],
        coverage: `${new Set(units.map(u => u.department)).size} departments`,
      },
      {
        group: 'Sub-departments',
        label: 'Sub-department',
        status: people.columns.sub_department ? 'found' : 'default',
        sources: people.columns.sub_department ? [ref(people, 'sub_department')] : [],
        rule: people.columns.sub_department ? undefined : 'None: each department is one unit',
        coverage: unitsLabel,
      },
      {
        group: 'Sub-departments',
        label: 'Headcount',
        status: 'derived',
        sources: [ref(people, 'people_id')],
        rule: 'Distinct People ID per sub-department (D-01); IDs are not kept',
        coverage: `${peopleTotal} people`,
      },
      {
        group: 'Sub-departments',
        label: 'Perimeter',
        status: perimeterColumn ? 'derived' : 'default',
        sources: perimeterColumn ? [ref(people, people.columns.work_location ? 'work_location' : 'uwp_building')] : [],
        rule: perimeterColumn ? `Contains "${settings.perimeter}" (D-02)${monthKept ? `; month ${monthKept}` : ''}` : 'No filter',
        coverage: `${peopleRowsKept} of ${peopleRowsRead} rows`,
      },
    );
  } else if (unitsSource === 'app') {
    lineage.push(
      {
        group: 'Sub-departments',
        label: 'Department / sub-department',
        status: 'app',
        sources: [...appURefs('department'), ...appURefs('sub_department')],
        coverage: unitsLabel,
      },
      { group: 'Sub-departments', label: 'Headcount', status: 'app', sources: appURefs('headcount_theoretical') },
    );
  } else if (unitsSource === 'lists') {
    lineage.push(
      {
        group: 'Sub-departments',
        label: 'Department / sub-department',
        status: 'derived',
        sources: [...sheets('ib_teams'), ...sheets('presence')].map(d => ref(d)),
        coverage: unitsLabel,
      },
      {
        group: 'Sub-departments',
        label: 'Headcount',
        status: presenceHeadcount.size ? 'found' : 'missing',
        sources: sheets('presence')
          .filter(d => d.columns.headcount)
          .map(d => ref(d, 'headcount')),
        rule: 'Upload the people list (UWP)',
      },
    );
  } else {
    lineage.push({
      group: 'Sub-departments',
      label: 'Department / sub-department / headcount',
      status: 'missing',
      sources: [],
      rule: 'Upload the people list (UWP)',
    });
  }
  const pres = sheets('presence');
  lineage.push(
    pres.length
      ? {
          group: 'Sub-departments',
          label: 'Observed presence rate',
          status: 'derived',
          sources: pres.flatMap(d => (d.dayColumns.length ? d.dayColumns.map(c => `${ref(d)} › ${c.header}`) : [ref(d, 'present_count')])),
          rule: 'Average people present per day ÷ headcount; listed without figures = 100% (D-07); others: global absenteeism',
          coverage: cov(presenceUnits.size, units.length, 'sub-department'),
        }
      : appURefs('presence_ratio_history').length
        ? { group: 'Sub-departments', label: 'Observed presence rate', status: 'app', sources: appURefs('presence_ratio_history') }
        : {
            group: 'Sub-departments',
            label: 'Observed presence rate',
            status: 'default',
            sources: [],
            rule: 'Global absenteeism for every sub-department',
          },
    businessLines.length
      ? {
          group: 'Sub-departments',
          label: 'Business family',
          status: 'derived',
          sources: [
            ...(people?.columns.business_line ? [ref(people, 'business_line')] : []),
            ...sheets('ib_teams')
              .filter(d => d.columns.business_line)
              .map(d => ref(d, 'business_line')),
          ],
          rule: 'Business line → family (table below), set per department',
          coverage: `${businessLines.filter(b => b.family).length} of ${plural(businessLines.length, 'business line')} mapped`,
        }
      : appURefs('business_family').length || sheets('app_department_rules').some(d => d.columns.business_family)
        ? {
            group: 'Sub-departments',
            label: 'Business family',
            status: 'app',
            sources: [
              ...appURefs('business_family'),
              ...sheets('app_department_rules')
                .filter(d => d.columns.business_family)
                .map(d => ref(d, 'business_family')),
            ],
          }
        : { group: 'Sub-departments', label: 'Business family', status: 'missing', sources: [], rule: 'Move resistance 1 until set' },
    sheets('seating').length
      ? {
          group: 'Sub-departments',
          label: 'Current zone',
          status: 'derived',
          sources: sheets('seating').flatMap(d => ['zone', 'floor', 'cluster'].filter(f => d.columns[f]).map(f => ref(d, f))),
          rule: 'Cluster where the sub-department sits today (the largest one when it sits in several)',
          coverage: cov(seatingUnits.size, units.length, 'sub-department'),
        }
      : appURefs('previous_zone_id').length
        ? { group: 'Sub-departments', label: 'Current zone', status: 'app', sources: appURefs('previous_zone_id') }
        : {
            group: 'Sub-departments',
            label: 'Current zone',
            status: 'missing',
            sources: [],
            rule: "Not in the documents: the 'stay where they are' objective has no effect and the utopia spreads sub-departments without a location over all zones",
          },
    (() => {
      const app = [
        ...appURefs('mandatory_zones'),
        ...appURefs('mandatory_floor'),
        ...sheets('app_department_rules')
          .filter(d => d.columns.mandatory_zones || d.columns.mandatory_floor)
          .map(d => ref(d)),
      ];
      return app.length
        ? { group: /** @type {const} */ ('Sub-departments'), label: 'Mandatory assignment', status: /** @type {const} */ ('app'), sources: app }
        : {
            group: /** @type {const} */ ('Sub-departments'),
            label: 'Mandatory assignment',
            status: /** @type {const} */ ('missing'),
            sources: [],
            rule: 'Fixed floors of the requirements: enter in Department rules',
          };
    })(),
  );
  const appP = sheets('app_preferences');
  const appPRefs = /** @param {string} field */ field => appP.filter(d => d.columns[field]).map(d => ref(d, field));
  const ibUnits = data.constraints.filter(c => c.requires_ib).length;
  const ibRefs = sheets('ib_teams').map(d => ref(d, 'ib_flag'));
  lineage.push(
    ibRefs.length || appPRefs('requires_ib').length
      ? {
          group: 'Presence & preferences',
          label: 'Requires IB',
          status: ibRefs.length ? 'found' : 'app',
          sources: [...ibRefs, ...appPRefs('requires_ib')],
          rule: ibRefs.length ? "Oui / Non; 'Oui' prevails on conflicts (D-04)" : undefined,
          coverage: `${ibUnits} sub-department${ibUnits === 1 ? '' : 's'} require IB`,
        }
      : {
          group: 'Presence & preferences',
          label: 'Requires IB',
          status: 'missing',
          sources: [],
          rule: 'Upload the IB list (Information Barriers - teams)',
        },
  );
  for (const [field, label] of /** @type {const} */ ([
    ['mandatory_days', 'Mandatory days'],
    ['preferred_days', 'Preferred days'],
    ['preferred_zones', 'Preferred zones'],
  ])) {
    const refs = appPRefs(field);
    const n = data.constraints.filter(c => c[field].length > 0).length;
    lineage.push(
      refs.length
        ? { group: 'Presence & preferences', label, status: 'app', sources: refs, coverage: cov(n, units.length, 'sub-department') }
        : {
            group: 'Presence & preferences',
            label,
            status: field === 'preferred_zones' ? 'default' : 'missing',
            sources: [],
            rule: field === 'preferred_zones' ? 'None' : 'Not in the documents (D-08): enter in the editor or upload a sheet that holds them',
          },
    );
  }
  const coRefs = [...sheets('copresence').map(d => ref(d)), ...appPRefs('affinity_teams')];
  const coN = data.constraints.filter(c => c.affinity_teams.length).length;
  lineage.push(
    coRefs.length
      ? {
          group: 'Presence & preferences',
          label: 'Co-presence',
          status: sheets('copresence').length ? 'found' : 'app',
          sources: coRefs,
          coverage: cov(coN, units.length, 'sub-department'),
        }
      : {
          group: 'Presence & preferences',
          label: 'Co-presence',
          status: 'missing',
          sources: [],
          rule: 'Upload the co-presence sheet or enter in the editor',
        },
  );
  const ibxRefs = [
    ...sheets('ib_relations').map(d => ref(d)),
    ...appPRefs('information_barrier_teams'),
    ...sheets('app_department_rules')
      .filter(d => d.columns.information_barrier_departments)
      .map(d => ref(d, 'information_barrier_departments')),
  ];
  const ibxN =
    data.constraints.filter(c => c.information_barrier_teams?.length).length +
    departments.filter(r => r.information_barrier_departments?.length).length;
  lineage.push(
    ibxRefs.length
      ? {
          group: 'Presence & preferences',
          label: 'IB exclusions (never share a zone)',
          status: sheets('ib_relations').length ? 'found' : 'app',
          sources: ibxRefs,
          coverage: `${ibxN} sub-department(s) / department(s)`,
        }
      : {
          group: 'Presence & preferences',
          label: 'IB exclusions (never share a zone)',
          status: 'missing',
          sources: [],
          rule: 'Upload the IB relationships sheet or enter in the editor',
        },
  );
  if (familiesSet || deptIb.size) {
    lineage.push({
      group: 'Department rules',
      label: 'Department rules',
      status: 'derived',
      sources: [],
      coverage: `${departments.length} department rule(s): business family${deptIb.size ? ', department-wide IB' : ''}`,
    });
  }
  const sheetsUsed = Object.values(used).reduce((s, l) => s + (l?.length ?? 0), 0);
  return {
    data,
    lineage,
    issues,
    businessLines,
    stats: {
      sheetsUsed,
      zones: zones.length,
      seats: zones.filter(z => !z.is_excluded && z.type !== 'Bulle/Reunion').reduce((s, z) => s + z.capacity_max, 0),
      units: units.length,
      people: peopleTotal || units.reduce((s, u) => s + u.headcount_theoretical, 0),
      peopleRowsRead,
      peopleRowsKept,
      monthKept,
      perimeterColumn,
    },
    used,
    usable: zones.length > 0 && units.length > 0,
  };
}
/**
 * @param {Constraints} c
 * @param {Record<string, any>} rec
 * @returns {void}
 */
function applyPreference(c, rec) {
  if (rec.requires_ib) {
    c.requires_ib = true;
    c.requires_security = true;
  }
  if (rec.mandatory_days?.length) c.mandatory_days = rec.mandatory_days;
  if (rec.preferred_days?.length) c.preferred_days = rec.preferred_days;
  if (rec.preferred_zones?.length) c.preferred_zones = rec.preferred_zones;
  if (rec.affinity_teams?.length) c.affinity_teams = [...rec.affinity_teams];
  if (rec.information_barrier_teams?.length) c.information_barrier_teams = [...rec.information_barrier_teams];
  if (rec.preferred_zone_ranking?.length) c.preferred_zone_ranking = rec.preferred_zone_ranking;
  if (rec.preferred_day_ranking?.length) c.preferred_day_ranking = rec.preferred_day_ranking;
}
/** @typedef {'found' | 'derived' | 'app' | 'default' | 'missing'} LineageStatus */
/** @typedef {string[]} Row */
/** @typedef {{ kind: 'unit'; id: string } | { kind: 'department'; name: string }} Resolved */
/**
 * @typedef {Object} ImportSettings
 * @property {string} perimeter Perimeter filter on the people list (Work Location, else UWP Building). Empty = no filter.
 * @property {boolean} latestMonthOnly Keep only the latest month of the people list when it holds several.
 * @property {Record<string, BusinessFamily | ''>} familyByBusinessLine Business line → business family, keyed by normalised business line. '' = no family.
 */
/**
 * @typedef {Object} FieldLineage
 * @property {'Zones' | 'Sub-departments' | 'Presence & preferences' | 'Department rules'} group
 * @property {string} label
 * @property {LineageStatus} status
 * @property {string[]} sources "file › sheet › column" references.
 * @property {string} [rule]
 * @property {string} [coverage]
 */
/**
 * @typedef {Object} ImportIssue
 * @property {'error' | 'warning' | 'info'} severity
 * @property {string} message
 * @property {string[]} [details]
 */
/**
 * @typedef {Object} BusinessLineRow
 * @property {string} key
 * @property {string} line
 * @property {number} departments
 * @property {number} people
 * @property {BusinessFamily | ''} family
 * @property {BusinessFamily} [suggestion]
 */
/**
 * @typedef {Object} ImportResult
 * @property {InputData} data
 * @property {FieldLineage[]} lineage
 * @property {ImportIssue[]} issues
 * @property {BusinessLineRow[]} businessLines
 * @property {Object} stats
 * @property {number} stats.sheetsUsed
 * @property {number} stats.zones
 * @property {number} stats.seats
 * @property {number} stats.units
 * @property {number} stats.people
 * @property {number} stats.peopleRowsRead
 * @property {number} stats.peopleRowsKept
 * @property {string} [stats.monthKept]
 * @property {string} [stats.perimeterColumn]
 * @property {Partial<Record<SheetRole, SheetDetection[]>>} used Sheets read, by role (after duplicates were set aside).
 * @property {boolean} usable True when zones and sub-departments were found.
 */
