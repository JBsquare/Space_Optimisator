/** @import { Assignment, Concession, HeatmapData, InputData, ModelParameters, ScenarioRun, ScenarioWarning, ScenarioWeightsConfig } from '../types' */
/**
 * Re-evaluation of an allocation exported earlier by the tool and uploaded again, so that it can be
 * compared with the scenarios computed now. The allocation is scored against the CURRENT input data
 * with the same indicators as a computed scenario; differences with the data it was produced on are
 * reported as warnings.
 */
import { DAYS_OF_WEEK } from '../types.js';
import { normalizeName, normalizeParameters, requestedDays, resolveModel, unitKey } from './model.js';
import { generateScenarioHeatmap, generateUtopia, normalizeWeights, scoreAllocation } from './solver.js';
import { analyzeScenario } from './analytics.js';
export const ALLOCATION_FILE_TYPE = 'ing-space-optimizer/allocation';
/**
 * Short hash of the input data (zones, units, presence & preferences, department rules).
 * @param {InputData} data
 * @returns {string}
 */
export function inputFingerprint(data) {
  const teams = data.teams.map(({ effective_volume: _v, ...t }) => t);
  const text = JSON.stringify([data.zones, teams, data.constraints, data.departments ?? []]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
/**
 * @param {InputData} data
 * @param {ModelParameters} parameters
 * @returns {HeatmapData}
 */
export function buildUtopia(data, parameters) {
  return generateUtopia(resolveModel(data, normalizeParameters(parameters)));
}
const DAY_BY_NAME = new Map(DAYS_OF_WEEK.map(d => [normalizeName(d), d]));
/**
 * @param {InputData} data
 * @param {ModelParameters} parameters
 * @param {ImportedAllocation} alloc
 * @returns {ScenarioRun}
 */
export function evaluateAllocation(data, parameters, alloc) {
  const p = normalizeParameters({
    ...parameters,
    absenteeism: alloc.absenteeism ?? parameters.absenteeism,
    overbooking: alloc.overbooking ?? parameters.overbooking,
  });
  const model = resolveModel(data, p);
  const weights = normalizeWeights(alloc.weights);
  /** @type {ScenarioWarning[]} */ const extra = [];
  if (alloc.fingerprint && alloc.fingerprint !== inputFingerprint(data)) {
    extra.push({
      severity: 'warning',
      code: 'input_data_changed',
      message: `This allocation was exported${alloc.exportedAt ? ` on ${alloc.exportedAt}` : ''} from different input data. It is re-evaluated against the data loaded now.`,
    });
  }
  const unitByNorm = new Map(model.units.map(u => [normalizeName(u.team.team_id), u.team.team_id]));
  const zoneByNorm = new Map(model.zones.map(z => [normalizeName(z.zone_id), z.zone_id]));
  /** @type {Assignment[]} */ const assignments = [];
  const seen = new Set();
  const unknownUnits = new Set();
  const unknownZones = new Set();
  let duplicates = 0;
  for (const r of alloc.rows) {
    const key = unitKey(r.department, r.sub_department);
    const unit = unitByNorm.get(normalizeName(key));
    const zone = zoneByNorm.get(normalizeName(r.zone));
    const day = DAY_BY_NAME.get(normalizeName(r.day));
    if (!unit) unknownUnits.add(key);
    if (!zone) unknownZones.add(r.zone);
    if (!unit || !zone || !day) continue;
    if (seen.has(`${unit}|${day}`)) {
      duplicates++;
      continue;
    }
    seen.add(`${unit}|${day}`);
    assignments.push({ team_id: unit, zone_id: zone, day });
  }
  if (unknownUnits.size || unknownZones.size) {
    extra.push({
      severity: 'warning',
      code: 'unknown_reference',
      message: `Rows ignored because they refer to ${[
        unknownUnits.size ? `unknown sub-departments (${[...unknownUnits].slice(0, 6).join(', ')}${unknownUnits.size > 6 ? '…' : ''})` : '',
        unknownZones.size ? `unknown zones (${[...unknownZones].slice(0, 6).join(', ')}${unknownZones.size > 6 ? '…' : ''})` : '',
      ]
        .filter(Boolean)
        .join(' and ')}.`,
    });
  }
  if (duplicates) {
    extra.push({
      severity: 'warning',
      code: 'unknown_reference',
      message: `${duplicates} duplicate row(s) (same sub-department and day) were ignored.`,
    });
  }
  // Requested days that are not in the allocation
  /** @type {Concession[]} */ const concessions = [];
  for (const u of model.units) {
    for (const d of requestedDays(u.constraint)) {
      if (seen.has(`${u.team.team_id}|${d}`)) continue;
      const mandatory = u.constraint.mandatory_days.includes(d);
      concessions.push({
        team_id: u.team.team_id,
        reason: `Not allocated on ${d} in the uploaded allocation`,
        action: mandatory ? 'Mandatory day denied' : 'Optional day denied',
        cause: 'not_in_allocation',
        day: d,
      });
    }
  }
  const raw = { assignments, concessions, metrics: scoreAllocation(model, assignments, weights) };
  return {
    id: alloc.id,
    name: alloc.name,
    description: alloc.description,
    source: 'imported',
    sourceFile: alloc.sourceFile,
    weights,
    parameters: { absenteeism: p.absenteeism, overbooking: p.overbooking },
    volumes: Object.fromEntries(model.units.map(u => [u.team.team_id, u.team.effective_volume])),
    result: { ...raw, analytics: analyzeScenario(model, raw, extra) },
    heatmap: generateScenarioHeatmap(model, raw),
  };
}
/**
 * An allocation read from an exported plan workbook.
 * @typedef {Object} ImportedAllocation
 * @property {string} id
 * @property {string} sourceFile
 * @property {string} name
 * @property {string} [description]
 * @property {ScenarioWeightsConfig} weights
 * @property {number} [absenteeism]
 * @property {number} [overbooking]
 * @property {string} [fingerprint]
 * @property {string} [exportedAt]
 * @property {{ department: string; sub_department?: string; day: string; zone: string }[]} rows
 */
