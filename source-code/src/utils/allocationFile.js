/** @import { InputData, ScenarioRun, ScenarioWeightsConfig, Team, Zone } from '../types' */
/** @import { ImportedAllocation } from '../engine/evaluate' */
/** @import { SpreadsheetWorkbook, XlsxCell } from './spreadsheet' */
/**
 * Allocation export (.xlsx) and its re-import for comparison.
 * The workbook holds the allocation plan, the full content of the Analysis tab, the department × floor
 * summary, the concessions, the warnings and a "Scenario" sheet describing how it was produced
 * (weights, parameters, input-data fingerprint).
 */
import { DAYS_OF_WEEK } from '../types.js';
import { floorLabel } from '../engine/model.js';
import { ALLOCATION_FILE_TYPE } from '../engine/evaluate.js';
import { normalizeKey, parseNumber } from './excelSheetAnalyser.js';
export const ANALYSIS_SHEET = 'Analysis';
/** @type {Record<string, string>} */ const SHORT_DAY = { Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri' };
/**
 * @param {number} v
 * @returns {Cell}
 */
const pctCell = v => ({ value: v, format: '0%' });
/**
 * @param {string} v
 * @returns {Cell}
 */
const bold = v => ({ value: v, bold: true });
/**
 * The Analysis tab as one sheet: each section is a titled block (title, column headers, rows),
 * separated by an empty row. Rates are real percentages (Excel format 0%).
 * @param {ScenarioRun} run
 * @param {InputData} inputData
 * @returns {AllocationSheet}
 */
export function buildAnalysisSheet(run, inputData) {
  const a = run.result.analytics;
  const k = a.kpis;
  /** @type {string[]} */ const days = [...DAYS_OF_WEEK];
  /** @type {Cell[][]} */ const rows = [];
  const section = /** @param {string} title @param {string | null} note @param {string[]} header @param {Cell[][]} body @param {any} [empty] */ (
    title,
    note,
    header,
    body,
    empty = 'None.',
  ) => {
    if (rows.length) rows.push([]);
    rows.push([{ value: title.toUpperCase(), bold: true }]);
    if (note) rows.push([note]);
    if (body.length === 0) {
      rows.push([empty]);
      return;
    }
    rows.push(header.map(bold));
    rows.push(...body);
  };
  rows.push([{ value: `Analysis – ${run.name}`, bold: true }]);
  rows.push([
    `Absenteeism ${Math.round(run.parameters.absenteeism * 100)}% · overbooking ×${run.parameters.overbooking}${run.source === 'imported' ? ` · uploaded from ${run.sourceFile}` : ''}`,
  ]);
  section(
    'Warnings',
    null,
    ['Severity', 'Warning'],
    a.warnings.map(w => [w.severity === 'critical' ? 'Critical' : 'Warning', w.message]),
    'No warning.',
  );
  section(
    'Indicators',
    null,
    ['Indicator', 'Value'],
    [
      ['Peak building occupancy', pctCell(k.peakBuildingOccupancy)],
      ['Days with insufficient capacity', k.daysWithGap],
      ['Seat shortfall (total)', k.totalShortfall],
      ['Denied presence days', k.deniedDays],
      ['IB requirement not met (sub-department days)', k.ibUnmetDays],
      ['Critical warnings', k.criticalWarnings],
      ['Daily occupancy spread (largest building gap)', pctCell(k.maxDailySpread)],
      ['Sub-departments changing zone', k.unitsChangingZones],
      ['Sub-departments moving floors', k.unitsMovingFloors],
      ['Floor changes (total)', k.totalFloorChanges],
      ['Co-presence not fully met (pairs)', k.coPresenceIssues],
      ['Co-presence partners not on the same floor (pairs)', k.sameFloorIssues],
      ['Same floor, other building part / side (pairs)', k.proximityIssues],
      ['Sub-departments moved vs today', k.unitsMovedVsToday],
      ['Over-used floor-days', k.overUsedFloorDays],
      ['Under-used floor-days', k.underUsedFloorDays],
    ],
  );
  const buildings = [...new Set(a.buildingOccupancy.map(b => b.building))];
  section(
    'Building occupancy per weekday',
    'Share of available seats used (meeting rooms excluded). The "(people)" columns give the number of people expected on site.',
    ['Building', 'Available seats', ...days.map(d => SHORT_DAY[d]), ...days.map(d => `${SHORT_DAY[d]} (people)`)],
    buildings.map(b => {
      const cells = days.map(d => a.buildingOccupancy.find(o => o.building === b && o.day === d));
      return [b, cells[0]?.seats ?? null, ...cells.map(c => pctCell(c?.rate ?? 0)), ...cells.map(c => c?.occupied ?? 0)];
    }),
  );
  section(
    'Balance across the week',
    null,
    ['Building', 'Busiest day', 'Busiest rate', 'Quietest day', 'Quietest rate', 'Spread', 'Std. dev.'],
    a.dayBalance.map(b => [b.building, b.busiestDay, pctCell(b.maxRate), b.quietestDay, pctCell(b.minRate), pctCell(b.spread), pctCell(b.stdDev)]),
  );
  section(
    'Capacity gaps',
    'Days where requested presence exceeds bookable seats, or where sub-departments could not be placed.',
    ['Day', 'Requested', 'Bookable seats', 'Shortfall', 'Insufficient capacity', 'Sub-departments denied', 'Of which mandatory days'],
    a.capacityGaps.map(g => [
      g.day,
      g.requested,
      g.bookableSeats,
      g.shortfall,
      g.insufficient ? 'Yes' : 'No (optional days only)',
      g.unplacedUnits.join(', '),
      g.unplacedMandatory.join(', '),
    ]),
    'Every requested presence day was placed.',
  );
  section(
    'Under- and over-used floors',
    'Under-used below 50% of available seats, over-used above 90%.',
    ['Floor', 'Day', 'Available seats', 'People', 'Rate', 'Status'],
    a.floorUtilization.map(f => [
      f.floor,
      f.day,
      f.seats,
      f.occupied,
      pctCell(f.rate),
      f.status === 'over' ? 'Over-used' : f.status === 'under' ? 'Under-used' : 'Balanced',
    ]),
  );
  // Department × floor (people-days)
  const deptOf = new Map(inputData.teams.map(t => /** @type {[string, string]} */ ([t.team_id, t.department || t.team_id])));
  const zoneFloor = new Map(inputData.zones.map(z => /** @type {[string, string]} */ ([z.zone_id, floorLabel(z)])));
  const df = new Map();
  for (const as of run.result.assignments) {
    const dept = deptOf.get(as.team_id) ?? as.team_id;
    const fl = zoneFloor.get(as.zone_id) ?? as.zone_id;
    if (!df.has(dept)) df.set(dept, new Map());
    df.get(dept).set(fl, (df.get(dept).get(fl) ?? 0) + (run.volumes[as.team_id] ?? 0));
  }
  const dfFloors = [...new Set([...df.values()].flatMap(m => [...m.keys()]))].sort();
  section(
    'Department × floor',
    'People-days allocated per department and floor over the week.',
    ['Department', ...dfFloors, 'Floors used'],
    [...df.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([d, m]) => [d, ...dfFloors.map(f => m.get(f) ?? null), m.size]),
  );
  section(
    'Sub-departments changing zone during the week',
    null,
    ['Sub-department', ...days.map(d => SHORT_DAY[d]), 'Zones'],
    a.zoneMoves.map(m => [m.team_id, ...days.map(d => m.zonesByDay[d] ?? null), m.distinctZones]),
    'Every sub-department keeps the same zone all week.',
  );
  section(
    'Sub-departments moving floors during the week',
    'Floor changes = changes between consecutive on-site days.',
    ['Sub-department', ...days.map(d => SHORT_DAY[d]), 'Floors', 'Floor changes'],
    a.floorMoves
      .filter(m => m.distinctFloors > 1)
      .map(m => [m.team_id, ...days.map(d => m.floorsByDay[d] ?? null), m.distinctFloors, m.floorChanges]),
    'Every sub-department stays on one floor all week.',
  );
  section(
    'Co-presence not fully met',
    null,
    ['Sub-department', 'Co-presence partner', 'Common requested days', 'Shared', 'Missing'],
    a.coPresenceIssues.map(c => [
      c.team_id,
      c.partner_id,
      c.requiredDays.join(', ') || 'none in common',
      c.metDays.join(', '),
      c.missingDays.join(', '),
    ]),
    'All co-presence partners share their common days.',
  );
  section(
    'Co-presence partners not on the same floor',
    null,
    ['Sub-department', 'Co-presence partner', 'Day', 'Floor', 'Partner floor'],
    a.sameFloorIssues.flatMap(s => s.differentFloorDays.map(x => /** @type {Cell[]} */ ([s.team_id, s.partner_id, x.day, x.floor, x.partnerFloor]))),
    'Co-presence partners are on the same floor whenever they share a day.',
  );
  section(
    'Same floor, but not the same building part or side',
    null,
    ['Sub-department', 'Co-presence partner', 'Day', 'Location', 'Partner location'],
    a.proximityIssues.flatMap(p => p.days.map(x => /** @type {Cell[]} */ ([p.team_id, p.partner_id, x.day, x.location, x.partnerLocation]))),
    'Co-presence partners on the same floor are also in the same building part and side.',
  );
  return { sheet: ANALYSIS_SHEET, header: [], rows, widths: [42, 26, 18, 18, 18, 18, 18, 14, 14, 14, 14, 14] };
}
export const PLAN_SHEET = 'Allocation plan';
export const META_SHEET = 'Scenario';
const PLAN_HEADER = ['Department', 'Sub-department', 'Day', 'Zone', 'Building', 'Floor', 'Building part', 'Side', 'Expected on site'];
/** @type {[keyof ScenarioWeightsConfig, string][]} */ const WEIGHT_ROWS = [
  ['day', 'Weight – preferred presence days'],
  ['zone', 'Weight – preferred zones'],
  ['affinity', 'Weight – co-presence'],
  ['sameZone', 'Weight – stability'],
  ['cohesion', 'Weight – department proximity'],
  ['balance', 'Weight – balance across the week'],
  ['spread', 'Weight – spread across zones'],
  ['maxPasses', 'Max heuristic passes'],
];
/**
 * @param {ScenarioRun} run
 * @param {InputData} inputData
 * @param {string} fingerprint
 * @param {string} exportedAt
 * @returns {AllocationSheet[]}
 */
export function buildAllocationSheets(run, inputData, fingerprint, exportedAt) {
  const teamById = new Map(inputData.teams.map(t => /** @type {[string, Team]} */ ([t.team_id, t])));
  const zoneById = new Map(inputData.zones.map(z => /** @type {[string, Zone]} */ ([z.zone_id, z])));
  /** @type {string[]} */ const dayOrder = [...DAYS_OF_WEEK];
  const plan = [...run.result.assignments]
    .sort((a, b) => a.team_id.localeCompare(b.team_id) || dayOrder.indexOf(a.day) - dayOrder.indexOf(b.day))
    .map(a => {
      const t = teamById.get(a.team_id);
      const z = zoneById.get(a.zone_id);
      return /** @type {Cell[]} */ ([
        t?.department ?? a.team_id,
        t?.sub_department ?? null,
        a.day,
        a.zone_id,
        z?.building ?? null,
        z?.floor ?? null,
        z?.building_part ?? null,
        z?.side ?? null,
        run.volumes[a.team_id] ?? null,
      ]);
    });
  const deptFloor = new Map();
  for (const a of run.result.assignments) {
    const dept = teamById.get(a.team_id)?.department ?? a.team_id;
    const z = zoneById.get(a.zone_id);
    const fl = z ? floorLabel(z) : a.zone_id;
    if (!deptFloor.has(dept)) deptFloor.set(dept, new Map());
    deptFloor.get(dept).set(fl, (deptFloor.get(dept).get(fl) ?? 0) + (run.volumes[a.team_id] ?? 0));
  }
  const floors = [...new Set([...deptFloor.values()].flatMap(m => [...m.keys()]))].sort();
  /** @type {Cell[][]} */ const meta = [
    ['Type', ALLOCATION_FILE_TYPE],
    ['Version', 1],
    ['Name', run.name],
    ['Description', run.description ?? null],
    ['Exported at', exportedAt],
    ['Input data fingerprint', fingerprint],
    ['Absenteeism', run.parameters.absenteeism],
    ['Overbooking', run.parameters.overbooking],
    ...WEIGHT_ROWS.map(([k, label]) => /** @type {Cell[]} */ ([label, Number(run.weights[k] ?? 0)])),
  ];
  return [
    { sheet: PLAN_SHEET, header: PLAN_HEADER, rows: plan },
    buildAnalysisSheet(run, inputData),
    {
      sheet: 'Department x floor',
      header: ['Department', ...floors],
      rows: [...deptFloor.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([d, m]) => [d, ...floors.map(f => m.get(f) ?? null)]),
    },
    { sheet: 'Concessions', header: ['Sub-department', 'Reason', 'Action'], rows: run.result.concessions.map(c => [c.team_id, c.reason, c.action]) },
    { sheet: 'Warnings', header: ['Severity', 'Warning'], rows: run.result.analytics.warnings.map(w => [w.severity, w.message]) },
    { sheet: META_SHEET, header: ['Field', 'Value'], rows: meta },
  ];
}
/**
 * Reads an allocation workbook exported by the tool. Throws a readable error otherwise.
 * @param {SpreadsheetWorkbook} wb
 * @param {string} fileName
 * @param {string} id
 * @returns {ImportedAllocation}
 */
export function parseAllocationWorkbook(wb, fileName, id) {
  const find = /** @param {string} name */ name => wb.SheetNames.find(n => normalizeKey(n) === normalizeKey(name));
  const planName = find(PLAN_SHEET);
  if (!planName) {
    throw new Error(`"${fileName}" is not an allocation exported by the tool (no "${PLAN_SHEET}" sheet).`);
  }
  const rows = wb.Sheets[planName] ?? [];
  const header = (rows[0] ?? []).map(h => normalizeKey(String(h)));
  const col = /** @param {string} label */ label => header.indexOf(normalizeKey(label));
  const cDept = col('Department');
  const cSub = col('Sub-department');
  const cDay = col('Day');
  const cZone = col('Zone');
  if (cDept < 0 || cDay < 0 || cZone < 0) {
    throw new Error(`The "${PLAN_SHEET}" sheet of "${fileName}" must have Department, Day and Zone columns.`);
  }
  const planRows = rows
    .slice(1)
    .filter(r => r && String(r[cDept] ?? '').trim() && String(r[cZone] ?? '').trim())
    .map(r => ({
      department: String(r[cDept]).trim(),
      sub_department: cSub >= 0 && String(r[cSub] ?? '').trim() ? String(r[cSub]).trim() : undefined,
      day: String(r[cDay] ?? '').trim(),
      zone: String(r[cZone]).trim(),
    }));
  if (planRows.length === 0) throw new Error(`The allocation in "${fileName}" is empty.`);
  const meta = new Map();
  const metaName = find(META_SHEET);
  for (const r of (metaName ? wb.Sheets[metaName] : []).slice(1)) {
    if (r && String(r[0] ?? '').trim()) meta.set(normalizeKey(String(r[0])), String(r[1] ?? '').trim());
  }
  const num = /** @param {string} label */ label => {
    const v = meta.get(normalizeKey(label));
    return v === undefined || v === '' ? undefined : parseNumber(v);
  };
  /** @type {ScenarioWeightsConfig} */ const weights = { day: 100, zone: 100, affinity: 100, sameZone: 100 };
  for (const [k, label] of WEIGHT_ROWS) {
    const v = num(label) ?? (k === 'affinity' ? num('Weight – related groups') : undefined); // label used before 7 Oct 2026
    if (v !== undefined) /** @type {any} */ (weights)[k] = v;
  }
  const baseName = meta.get(normalizeKey('Name')) || fileName.replace(/\.xlsx$/i, '');
  return {
    id,
    sourceFile: fileName,
    name: `${baseName} (uploaded)`,
    description: meta.get(normalizeKey('Description')) || undefined,
    weights,
    absenteeism: num('Absenteeism'),
    overbooking: num('Overbooking'),
    fingerprint: meta.get(normalizeKey('Input data fingerprint')) || undefined,
    exportedAt: meta.get(normalizeKey('Exported at')) || undefined,
    rows: planRows,
  };
}
/** @typedef {XlsxCell} Cell */
/**
 * @typedef {Object} AllocationSheet
 * @property {string} sheet
 * @property {string[]} header
 * @property {Cell[][]} rows
 * @property {number[]} [widths]
 */
