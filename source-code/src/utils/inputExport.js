/** @import { Constraints, DepartmentRule, InputData, Team, Zone } from '../types' */
import { emptyConstraint } from '../engine/model.js';
export const EXPORT_SHEET_NAMES = /** @type {const} */ ({
  zones: 'Zones',
  teams: 'Sub-departments',
  constraints: 'Presence & preferences',
  departments: 'Department rules',
});
/**
 * @param {string[]} [v]
 * @returns {string}
 */
const list = v => (v && v.length ? v.join(', ') : null);
/**
 * @param {boolean} [v]
 * @returns {string}
 */
const yes = v => (v ? 'Yes' : null);
/**
 * @param {number} [v]
 * @returns {number}
 */
const num = v => (v === undefined || v === null || !Number.isFinite(Number(v)) ? null : Number(v));
/**
 * @param {string} [v]
 * @returns {string}
 */
const str = v => (v === undefined || v === null || String(v).trim() === '' ? null : String(v));
/** @type {Col<Zone>[]} */ const ZONE_COLUMNS = [
  ['Zone', 'zone_id', z => z.zone_id],
  ['Available seats', 'capacity_max', z => num(z.capacity_max)],
  ['Building', 'building', z => str(z.building)],
  ['Floor', 'floor', z => str(z.floor)],
  ['Building part', 'building_part', z => str(z.building_part)],
  ['Side', 'side', z => str(z.side)],
  ['Type', 'type', z => (z.type === 'Bulle/Reunion' ? 'Meeting room' : 'Open space')],
  ['IB', 'ib_level', z => (z.ib_level === 'High' || z.security_level === 'High' ? 'IB' : 'Standard')],
  ['IB allowed departments', 'ib_allowed_departments', z => list(z.ib_allowed_departments)],
  ['IB system', 'ib_system', z => str(z.ib_system)],
  ['Overbooking factor', 'surbooking_factor', z => num(z.surbooking_factor)],
  ['Dedicated', 'is_dedicated', z => yes(z.is_dedicated)],
  ['Excluded', 'is_excluded', z => yes(z.is_excluded)],
  ['Zone type', 'zone_type', z => (z.zone_type === 'Silent' ? 'Silent' : 'Standard')],
  ['Adjacent zones', 'adjacent_zone_ids', z => list(z.adjacent_zone_ids)],
];
/** @type {Col<Team>[]} */ const TEAM_COLUMNS = [
  ['Department', 'department', t => t.department || t.team_id],
  ['Sub-department', 'sub_department', t => str(t.sub_department)],
  ['Headcount', 'headcount_theoretical', t => num(t.headcount_theoretical)],
  ['Observed presence rate', 'presence_ratio_history', t => num(t.presence_ratio_history)],
  ['Business family', 'business_family', t => str(t.business_family)],
  ['Union', 'is_union', t => yes(t.is_union)],
  ['Move resistance', 'spatial_mobility_tolerance', t => num(t.spatial_mobility_tolerance)],
  ['Presence mobility tolerance', 'presence_mobility_tolerance', t => num(t.presence_mobility_tolerance)],
  ['Current zone', 'previous_zone_id', t => str(t.previous_zone_id)],
  ['Mandatory zones', 'mandatory_zones', t => list(t.mandatory_zones)],
  ['Mandatory floor', 'mandatory_floor', t => str(t.mandatory_floor)],
];
/** @type {Col<ConstraintRow>[]} */ const CONSTRAINT_COLUMNS = [
  ['Department', 'department', r => r.team.department || r.team.team_id],
  ['Sub-department', 'sub_department', r => str(r.team.sub_department)],
  ['Requires IB', 'requires_ib', r => (r.c.requires_ib || r.c.requires_security ? 'Yes' : 'No')],
  ['Mandatory days', 'mandatory_days', r => list(r.c.mandatory_days)],
  ['Preferred days', 'preferred_days', r => list(r.c.preferred_days)],
  ['Preferred zones', 'preferred_zones', r => list(r.c.preferred_zones)],
  ['Co-presence', 'affinity_teams', r => list(r.c.affinity_teams)],
  ['IB exclusions', 'information_barrier_teams', r => list(r.c.information_barrier_teams)],
  ['Preferred zone ranking', 'preferred_zone_ranking', r => list(r.c.preferred_zone_ranking)],
  ['Preferred day ranking', 'preferred_day_ranking', r => list(r.c.preferred_day_ranking)],
];
/** @type {Col<DepartmentRule>[]} */ const DEPARTMENT_COLUMNS = [
  ['Department', 'department', d => d.department],
  ['Mandatory zones', 'mandatory_zones', d => list(d.mandatory_zones)],
  ['Mandatory floor', 'mandatory_floor', d => str(d.mandatory_floor)],
  ['IB exclusions', 'information_barrier_departments', d => list(d.information_barrier_departments)],
  ['Requires IB', 'requires_ib', d => (d.requires_ib ? 'Yes' : null)],
  ['Business family', 'business_family', d => str(d.business_family)],
];
/**
 * @template T
 * @param {string} name
 * @param {ExportSheet['columns'][number]['entity']} entity
 * @param {Col<T>[]} cols
 * @param {T[]} items
 * @returns {ExportSheet}
 */
function sheet(name, entity, cols, items) {
  return {
    sheet: name,
    columns: cols.map(([header, field]) => ({ header, field, entity })),
    rows: items.map(item => cols.map(([, , get]) => get(item))),
  };
}
/**
 * Builds the four template sheets from the current input data.
 * @param {InputData} data
 * @returns {ExportSheet[]}
 */
export function buildInputSheets(data) {
  const byId = new Map((data.constraints ?? []).map(c => [c.team_id, c]));
  /** @type {ConstraintRow[]} */ const constraintRows = data.teams.map(team => ({
    team,
    c: byId.get(team.team_id) ?? emptyConstraint(team.team_id),
  }));
  const sheets = [
    sheet(EXPORT_SHEET_NAMES.zones, 'zones', ZONE_COLUMNS, data.zones),
    sheet(EXPORT_SHEET_NAMES.teams, 'teams', TEAM_COLUMNS, data.teams),
    sheet(EXPORT_SHEET_NAMES.constraints, 'constraints', CONSTRAINT_COLUMNS, constraintRows),
  ];
  // Always written (even empty) so the template shows where department rules go.
  sheets.push(sheet(EXPORT_SHEET_NAMES.departments, 'departments', DEPARTMENT_COLUMNS, data.departments ?? []));
  return sheets;
}
/**
 * Same sheets as plain string rows (as the reader returns them), for tests and previews.
 * @param {InputData} data
 * @returns {{ SheetNames: string[]; Sheets: Record<string, string[][]> }}
 */
export function inputSheetsAsRows(data) {
  const out = { SheetNames: /** @type {string[]} */ ([]), Sheets: /** @type {Record<string, string[][]>} */ ({}) };
  for (const s of buildInputSheets(data)) {
    out.SheetNames.push(s.sheet);
    out.Sheets[s.sheet] = [s.columns.map(c => c.header), ...s.rows.map(r => r.map(v => (v === null ? '' : String(v))))];
  }
  return out;
}
/** @typedef {string | number | null} ExportCell */
/**
 * @typedef {[header: string, field: string, get: (row: T) => ExportCell]} Col
 * @template T
 */
/**
 * @typedef {Object} ConstraintRow
 * @property {Team} team
 * @property {Constraints} c
 */
/**
 * @typedef {Object} ExportSheet
 * @property {string} sheet
 * @property {{ header: string; field: string; entity: 'zones' | 'teams' | 'constraints' | 'departments' }[]} columns
 * @property {ExportCell[][]} rows
 */
