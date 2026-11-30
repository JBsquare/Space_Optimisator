/** @import { Assignment, Concession, HeatmapData, InputData, ModelParameters, ScenarioDefinition, ScenarioMetrics, ScenarioRun, ScenarioWeightsConfig, SolveResult, Zone } from '../types' */
/** @import { ResolvedModel, ResolvedUnit } from './model' */
/**
 * Optimization engine — runs entirely in the browser (see solver.worker.js).
 *
 * Penalty-based heuristic:
 *   Phase 0  Mandatory assignments: units with a compulsory location are placed there first,
 *            on every requested day.
 *   Phase 1  Mandatory presence days of the other units (largest units first).
 *   Phase 2  Optional (preferred) days, multi-pass, accepted only if they improve the objective.
 *   Repair   Requests denied for lack of seats: smaller units of a zone are moved elsewhere to make
 *            room when it is worth it (spreading the load can leave no single zone large enough).
 *   Phase 3  Improvement passes (up to "max passes"): each unit-day, then each unit's whole week,
 *            moves to the zone that lowers the total cost; stops when a pass changes nothing.
 *
 * Zone choice minimises a weighted cost: preferred zones, staying in the same zone during the week,
 * staying where the unit sits today (moves within the same floor cost half), proximity to co-presence
 * partners and to the other sub-departments of the department, balance of the week, and the spread
 * across zones (the zones of a day are filled to similar rates rather than first come, first filled).
 * Hard rules are never relaxed: IB requirement, IB inclusion (zone allow-lists), IB exclusions
 * (mutual), union floor separation, excluded zones and meeting rooms, bookable seats.
 */
import { DAYS_OF_WEEK } from '../types.js';
import { validateOptimizationData } from '../utils/dataValidator.js';
import { DEFAULT_SPREAD, defaultScenarios, MAX_SCENARIOS, NEW_SCENARIO_WEIGHTS } from '../config/optimizationWeightsConfig.js';
import {
  bookableSeats,
  buildingLabel,
  floorKey,
  isClose,
  proximityDistance,
  isAllocatable,
  isIbZone,
  normalizeParameters,
  requestedDays,
  resolveModel,
  zoneAllowsUnit,
} from './model.js';
import { analyzeScenario } from './analytics.js';
/** @type {readonly string[]} */ const DAYS = DAYS_OF_WEEK;
/**
 * Zone occupancy above which the spread-across-zones penalty grows fast.
 * @type {0.85}
 */
export const COMFORT_RATE = 0.85;
/**
 * @param {Partial<ScenarioWeightsConfig> | null} [w]
 * @returns {Required<ScenarioWeightsConfig>}
 */
export function normalizeWeights(w) {
  const n = /** @param {unknown} v @param {number} d */ (v, d) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : d);
  return {
    day: n(w?.day, 100),
    zone: n(w?.zone, 100),
    affinity: n(w?.affinity, 100),
    sameZone: n(w?.sameZone, 100),
    cohesion: n(w?.cohesion, 0),
    balance: n(w?.balance, 0),
    spread: n(w?.spread, DEFAULT_SPREAD),
    maxPasses: Math.max(1, Math.min(50, Math.round(n(w?.maxPasses, 10)) || 10)),
  };
}
/**
 * @param {number} earned
 * @param {number} max
 * @returns {number}
 */
const pct = (earned, max) => (max > 0 ? Math.round((earned / max) * 100) : 100);
// --- Heatmaps ---
/**
 * Where a sub-department asks to sit (utopia): its compulsory zones, else its preferred zones, else
 * the zone where it sits today. Only a sub-department with no location at all gets every zone.
 * @param {ResolvedModel} model
 * @param {ResolvedUnit} u
 * @returns {{ targets: string[]; basis: 'compulsory' | 'preferred' | 'current' | 'none' }}
 */
function utopiaTargets(model, u) {
  const exists = /** @param {string} id */ id => {
    const z = model.zoneById.get(id);
    return Boolean(z && isAllocatable(z));
  };
  const compulsory = u.mandatoryZoneIds.filter(exists);
  if (compulsory.length) return { targets: compulsory, basis: 'compulsory' };
  const preferred = u.constraint.preferred_zones.filter(exists);
  if (preferred.length) return { targets: preferred, basis: 'preferred' };
  if (u.team.previous_zone_id && exists(u.team.previous_zone_id)) return { targets: [u.team.previous_zone_id], basis: 'current' };
  return { targets: model.allocatableZones.map(z => z.zone_id), basis: 'none' };
}
/**
 * The utopia as a scenario, for the comparison: every requested day granted, each sub-department in
 * the zone where it asks to sit (among several, where it sits today, else the largest), capacity ignored.
 * @param {ResolvedModel} model
 * @returns {ScenarioRun}
 */
export function buildUtopiaRun(model) {
  /** @type {Assignment[]} */ const assignments = [];
  for (const u of model.units) {
    const { targets } = utopiaTargets(model, u);
    // Where it sits today when that is one of its zones, otherwise the largest of them
    const today = u.team.previous_zone_id && targets.includes(u.team.previous_zone_id) ? model.zoneById.get(u.team.previous_zone_id) : undefined;
    const zone = today ?? targets.map(id => model.zoneById.get(id)).sort((a, b) => (Number(b.capacity_max) || 0) - (Number(a.capacity_max) || 0))[0];
    if (!zone) continue;
    for (const day of requestedDays(u.constraint)) assignments.push({ team_id: u.team.team_id, zone_id: zone.zone_id, day });
  }
  const weights = normalizeWeights(NEW_SCENARIO_WEIGHTS);
  /** @type {RawScenarioResult} */ const raw = { assignments, concessions: [], metrics: scoreAllocation(model, assignments, weights) };
  return {
    id: UTOPIA_RUN_ID,
    name: 'Utopia (wish-list)',
    description:
      'Every requested day granted, each sub-department where it asks to sit (compulsory zones, else preferred zones, else where it sits today; among several zones, the one where it sits today, else the largest), capacity ignored. Reference for the scenarios, not an allocation.',
    source: 'utopia',
    weights,
    parameters: { absenteeism: model.parameters.absenteeism, overbooking: model.parameters.overbooking },
    volumes: Object.fromEntries(model.units.map(u => [u.team.team_id, u.team.effective_volume])),
    result: { ...raw, analytics: analyzeScenario(model, raw) },
    heatmap: generateUtopia(model),
  };
}
export const UTOPIA_RUN_ID = 'utopia-reference';
/**
 * @param {ResolvedModel} model
 * @returns {HeatmapData}
 */
export function generateUtopia(model) {
  /** @type {HeatmapData} */ const heatmap = {};
  const zones = model.allocatableZones;
  for (const day of DAYS) {
    heatmap[day] = {};
    for (const zone of zones) {
      heatmap[day][zone.zone_id] = { demand: 0, capacity: zone.capacity_max, isHotspot: false, teams: [] };
    }
  }
  for (const u of model.units) {
    const { targets, basis } = utopiaTargets(model, u);
    if (targets.length === 0) continue;
    const share = u.team.effective_volume / targets.length;
    for (const day of requestedDays(u.constraint)) {
      for (const zoneId of targets) {
        const cell = heatmap[day]?.[zoneId];
        if (!cell) continue;
        cell.demand += share;
        if (!cell.teams.includes(u.team.team_id)) cell.teams.push(u.team.team_id);
        cell.shares = { ...(cell.shares ?? {}), [u.team.team_id]: (cell.shares?.[u.team.team_id] ?? 0) + share };
        cell.basis = { ...(cell.basis ?? {}), [u.team.team_id]: basis };
      }
    }
  }
  markHotspots(heatmap);
  return heatmap;
}
/**
 * @param {ResolvedModel} model
 * @param {{ assignments: Assignment[] }} scenario
 * @returns {HeatmapData}
 */
export function generateScenarioHeatmap(model, scenario) {
  /** @type {HeatmapData} */ const heatmap = {};
  for (const day of DAYS) {
    heatmap[day] = {};
    for (const zone of model.allocatableZones) {
      heatmap[day][zone.zone_id] = { demand: 0, capacity: zone.capacity_max, isHotspot: false, teams: [] };
    }
  }
  for (const a of scenario.assignments) {
    const cell = heatmap[a.day]?.[a.zone_id];
    if (!cell) continue;
    const v = model.unitById.get(a.team_id)?.team.effective_volume ?? 0;
    cell.demand += v;
    if (!cell.teams.includes(a.team_id)) cell.teams.push(a.team_id);
    cell.shares = { ...(cell.shares ?? {}), [a.team_id]: (cell.shares?.[a.team_id] ?? 0) + v };
  }
  markHotspots(heatmap);
  return heatmap;
}
/**
 * @param {HeatmapData} heatmap
 * @returns {void}
 */
function markHotspots(heatmap) {
  for (const day of Object.keys(heatmap)) {
    for (const cell of Object.values(heatmap[day])) {
      cell.isHotspot = cell.capacity > 0 && cell.demand > cell.capacity * 0.9;
    }
  }
}
// --- Solver ---
/**
 * Helpers shared by the solver and the scoring of any allocation.
 * @param {ResolvedModel} model
 * @returns {{ zone: (id: any) => Zone; sameFloor: (a: any, b: any) => boolean; distance: (a: any, b: any) => number; siblings: Map<string, string[]>; buildingOf: Map<string, string>; seatsByBuilding: Map<string, number>; }}
 */
function makeContext(model) {
  const zone = /** @param {string | undefined} id */ id => (id ? model.zoneById.get(id) : undefined);
  const sameFloor = /** @param {string | undefined} a @param {string | undefined} b */ (a, b) => {
    if (!a || !b) return false;
    if (a === b) return true;
    const fa = floorKey(zone(a) ?? /** @type {Zone} */ ({}));
    const fb = floorKey(zone(b) ?? /** @type {Zone} */ ({}));
    return Boolean(fa && fb && fa === fb);
  };
  const distance = /** @param {string | undefined} a @param {string | undefined} b */ (a, b) => proximityDistance(zone(a), zone(b));
  // Sub-departments of the same department (department proximity)
  const siblings = new Map();
  const byDept = new Map();
  for (const u of model.units) {
    if (!byDept.has(u.department)) byDept.set(u.department, []);
    byDept.get(u.department).push(u.team.team_id);
  }
  for (const u of model.units)
    siblings.set(
      u.team.team_id,
      (byDept.get(u.department) ?? []).filter(id => id !== u.team.team_id),
    );
  // Available seats per building (for the balance of the week)
  const buildingOf = new Map();
  const seatsByBuilding = new Map();
  for (const z of model.allocatableZones) {
    const b = buildingLabel(z);
    buildingOf.set(z.zone_id, b);
    seatsByBuilding.set(b, (seatsByBuilding.get(b) ?? 0) + (Number(z.capacity_max) || 0));
  }
  return { zone, sameFloor, distance, siblings, buildingOf, seatsByBuilding };
}
/**
 * Sum over buildings of the mean absolute deviation of daily occupancy rates.
 * @param {Map<string, number>} loads
 * @param {Map<string, number>} seatsByBuilding
 * @returns {number}
 */
function weekImbalance(loads, seatsByBuilding) {
  let total = 0;
  for (const [b, seats] of seatsByBuilding) {
    if (seats <= 0) continue;
    const rates = DAYS.map(d => (loads.get(`${b}|${d}`) ?? 0) / seats);
    const mean = rates.reduce((x, y) => x + y, 0) / rates.length;
    total += rates.reduce((x, r) => x + Math.abs(r - mean), 0);
  }
  return total;
}
/**
 * Scores any allocation (computed by the solver or uploaded): compliance rates and total penalty.
 * @param {ResolvedModel} model
 * @param {Assignment[]} assignments
 * @param {ScenarioWeightsConfig} rawWeights
 * @returns {ScenarioMetrics}
 */
export function scoreAllocation(model, assignments, rawWeights) {
  const W = normalizeWeights(rawWeights);
  const ctx = makeContext(model);
  const byUnitDay = new Map();
  for (const a of assignments) byUnitDay.set(`${a.team_id}|${a.day}`, a.zone_id);
  const volumeOf = /** @param {ResolvedUnit} u */ u => Math.max(0, u.team.effective_volume);
  const assignedDaysOf = /** @param {string} id */ id => DAYS.filter(d => byUnitDay.has(`${id}|${d}`));
  let totalPenalty = 0;
  let maxIb = 0,
    earnedIb = 0;
  let maxMand = 0,
    earnedMand = 0;
  let maxPref = 0,
    earnedPref = 0;
  let maxZones = 0,
    earnedZones = 0;
  let maxStab = 0,
    earnedStab = 0;
  let maxChurn = 0,
    earnedChurn = 0;
  let maxMA = 0,
    earnedMA = 0;
  for (const u of model.units) {
    const id = u.team.team_id;
    const c = u.constraint;
    const own = /** @type {{ day: string; zone: string }[]} */ (DAYS.map(d => ({ day: d, zone: byUnitDay.get(`${id}|${d}`) })).filter(x => x.zone));
    if (u.requiresIb) {
      maxIb += own.length;
      earnedIb += own.filter(a => {
        const z = ctx.zone(a.zone);
        return z ? isIbZone(z) : false;
      }).length;
    }
    if (u.mandatorySource !== null) {
      for (const d of requestedDays(c)) {
        maxMA++;
        const z = byUnitDay.get(`${id}|${d}`);
        if (z && u.mandatoryZoneIds.includes(z)) earnedMA++;
      }
    }
    maxMand += c.mandatory_days.length;
    earnedMand += c.mandatory_days.filter(d => byUnitDay.has(`${id}|${d}`)).length;
    for (const d of c.preferred_days.filter(d => !c.mandatory_days.includes(d))) {
      maxPref++;
      if (byUnitDay.has(`${id}|${d}`)) earnedPref++;
      else totalPenalty += W.day;
    }
    if (c.preferred_zones.length > 0) {
      maxZones += own.length;
      for (const a of own) {
        if (c.preferred_zones.includes(a.zone)) earnedZones++;
        else totalPenalty += W.zone;
      }
    }
    if (own.length > 1) {
      const first = own[0].zone;
      for (const a of own.slice(1)) {
        maxStab++;
        if (a.zone === first) earnedStab++;
        else totalPenalty += W.sameZone * u.rigidity * (ctx.sameFloor(a.zone, first) ? 0.5 : 1);
      }
    }
    const prev = u.team.previous_zone_id;
    if (prev && model.zoneById.has(prev) && own.length > 0) {
      maxChurn++;
      const moved = own.filter(a => a.zone !== prev);
      if (moved.length === 0) earnedChurn++;
      else totalPenalty += W.sameZone * u.rigidity * (moved.every(a => ctx.sameFloor(a.zone, prev)) ? 0.5 : 1);
    }
  }
  // Co-presence (same days) and proximity with related groups
  let requiredShared = 0,
    metShared = 0;
  let sharedOnSite = 0,
    sharedSameFloor = 0,
    sharedClose = 0;
  const seenPairs = new Set();
  for (const u of model.units) {
    const reqU = requestedDays(u.constraint);
    const onU = assignedDaysOf(u.team.team_id);
    u.affinity.forEach((partner, idx) => {
      const pu = model.unitById.get(partner);
      if (!pu) return;
      const rank = 1 / (1 + idx);
      const required = reqU.filter(d => requestedDays(pu.constraint).includes(d));
      const onP = assignedDaysOf(partner);
      const met = required.filter(d => onU.includes(d) && onP.includes(d));
      const shared = onU.filter(d => onP.includes(d));
      const zonesOf = /** @param {string} d */ d =>
        /** @type {const} */ ([byUnitDay.get(`${u.team.team_id}|${d}`), byUnitDay.get(`${partner}|${d}`)]);
      const dist = shared.reduce((sum, d) => sum + ctx.distance(...zonesOf(d)), 0);
      totalPenalty += W.affinity * rank * (0.5 * (required.length - met.length) + dist);
      const pairKey = [u.team.team_id, partner].sort().join('\u0000');
      if (seenPairs.has(pairKey)) return;
      seenPairs.add(pairKey);
      requiredShared += required.length;
      metShared += met.length;
      sharedOnSite += shared.length;
      sharedSameFloor += shared.filter(d => ctx.sameFloor(...zonesOf(d))).length;
      sharedClose += shared.filter(d => {
        const [a, b] = zonesOf(d);
        return isClose(ctx.zone(a), ctx.zone(b));
      }).length;
    });
  }
  // Department proximity: sub-departments of a department on site the same day
  let siblingDays = 0,
    siblingSameFloor = 0;
  const seenSiblings = new Set();
  for (const u of model.units) {
    for (const sib of ctx.siblings.get(u.team.team_id) ?? []) {
      const key = [u.team.team_id, sib].sort().join('\u0000');
      if (seenSiblings.has(key)) continue;
      seenSiblings.add(key);
      for (const d of DAYS) {
        const a = byUnitDay.get(`${u.team.team_id}|${d}`);
        const b = byUnitDay.get(`${sib}|${d}`);
        if (!a || !b) continue;
        siblingDays++;
        if (ctx.sameFloor(a, b)) siblingSameFloor++;
        totalPenalty += W.cohesion * ctx.distance(a, b);
      }
    }
  }
  // Balance of the week
  if (W.balance > 0) {
    const loads = new Map();
    for (const a of assignments) {
      const b = ctx.buildingOf.get(a.zone_id);
      const u = model.unitById.get(a.team_id);
      if (!b || !u) continue;
      loads.set(`${b}|${a.day}`, (loads.get(`${b}|${a.day}`) ?? 0) + volumeOf(u));
    }
    totalPenalty += W.balance * weekImbalance(loads, ctx.seatsByBuilding);
  }
  // Spread across zones: for each day, seat-weighted squared gap between each zone's occupancy and
  // the day's average occupancy. Zero when all the zones of a day are filled to the same rate.
  if (W.spread > 0) {
    const loads = new Map();
    for (const a of assignments) {
      const u = model.unitById.get(a.team_id);
      if (u) loads.set(`${a.zone_id}|${a.day}`, (loads.get(`${a.zone_id}|${a.day}`) ?? 0) + volumeOf(u));
    }
    const zonesWithSeats = model.allocatableZones.map(z => ({ z, seats: bookableSeats(z, model.parameters.overbooking) })).filter(x => x.seats > 0);
    const totalSeats = zonesWithSeats.reduce((s, x) => s + x.seats, 0);
    const meanSeats = totalSeats / Math.max(1, zonesWithSeats.length);
    for (const d of DAYS) {
      const dayLoad = zonesWithSeats.reduce((s, x) => s + (loads.get(`${x.z.zone_id}|${d}`) ?? 0), 0);
      const mean = totalSeats > 0 ? dayLoad / totalSeats : 0;
      for (const { z, seats } of zonesWithSeats) {
        const fill = (loads.get(`${z.zone_id}|${d}`) ?? 0) / seats;
        const excess = Math.max(0, fill - COMFORT_RATE) / (1 - COMFORT_RATE);
        totalPenalty += W.spread * ((seats / meanSeats) * (fill - mean) ** 2 + excess * excess);
      }
    }
  }
  const sameFloorCompliance = pct(sharedSameFloor, sharedOnSite);
  return {
    ibCompliance: pct(earnedIb, maxIb),
    securityCompliance: pct(earnedIb, maxIb),
    mandatoryDaysCompliance: pct(earnedMand, maxMand),
    preferredDaysCompliance: pct(earnedPref, maxPref),
    preferredZonesCompliance: pct(earnedZones, maxZones),
    mandatoryAssignmentCompliance: pct(earnedMA, maxMA),
    coPresenceCompliance: pct(metShared, requiredShared),
    sameFloorCompliance,
    affinityCompliance: sameFloorCompliance,
    closeProximityCompliance: pct(sharedClose, sharedOnSite),
    departmentSameFloorCompliance: pct(siblingSameFloor, siblingDays),
    stabilityCompliance: pct(earnedStab, maxStab),
    churnVsPreviousCompliance: pct(earnedChurn, maxChurn),
    totalPenalty: Math.round(totalPenalty),
  };
}
/**
 * @param {ResolvedModel} model
 * @param {ScenarioWeightsConfig} rawWeights
 * @returns {RawScenarioResult}
 */
export function solveScenario(model, rawWeights) {
  const W = normalizeWeights(rawWeights);
  const overbooking = model.parameters.overbooking;
  const zones = model.allocatableZones;
  const ctx = makeContext(model);
  /** @type {Concession[]} */ const concessions = [];
  const byUnitDay = new Map(); // `${unit}|${day}` -> zone
  const byZoneDay = new Map(); // `${zone}|${day}` -> sub-departments
  const unionFloorsByDay = new Map(); // day -> floor -> union units
  const buildingLoad = new Map(); // `${building}|${day}` -> people
  const buildingWeekLoad = new Map(); // building -> people over the week
  /** @type {Record<string, Record<string, number>>} */ const capacities = {};
  const bookable = new Map(zones.map(z => [z.zone_id, bookableSeats(z, overbooking)]));
  for (const day of DAYS) {
    capacities[day] = {};
    for (const zone of zones) capacities[day][zone.zone_id] = bookable.get(zone.zone_id);
  }
  const volumeOf = /** @param {ResolvedUnit} u */ u => Math.max(0, u.team.effective_volume);
  /** Adds (sign 1) or removes (sign -1) a unit-day from a zone. */
  const book = /** @param {ResolvedUnit} u @param {Zone} zone @param {string} day @param {1 | -1} sign */ (u, zone, day, sign) => {
    const id = u.team.team_id;
    const key = `${zone.zone_id}|${day}`;
    if (sign === 1) {
      byUnitDay.set(`${id}|${day}`, zone.zone_id);
      byZoneDay.set(key, [...(byZoneDay.get(key) ?? []), id]);
    } else {
      byUnitDay.delete(`${id}|${day}`);
      byZoneDay.set(
        key,
        (byZoneDay.get(key) ?? []).filter(x => x !== id),
      );
    }
    const v = sign * volumeOf(u);
    capacities[day][zone.zone_id] -= v;
    const b = ctx.buildingOf.get(zone.zone_id);
    if (b) {
      buildingLoad.set(`${b}|${day}`, (buildingLoad.get(`${b}|${day}`) ?? 0) + v);
      buildingWeekLoad.set(b, (buildingWeekLoad.get(b) ?? 0) + v);
    }
    const f = floorKey(zone);
    if (u.team.is_union && f) {
      if (!unionFloorsByDay.has(day)) unionFloorsByDay.set(day, new Map());
      const floors = unionFloorsByDay.get(day);
      floors.set(f, (floors.get(f) ?? 0) + sign);
    }
  };
  const place = /** @param {ResolvedUnit} u @param {Zone} zone @param {string} day */ (u, zone, day) => book(u, zone, day, 1);
  const unplace = /** @param {ResolvedUnit} u @param {Zone} zone @param {string} day */ (u, zone, day) => book(u, zone, day, -1);
  /** Hard rules (never relaxed). */
  const canPlace = /** @param {ResolvedUnit} u @param {Zone} zone @param {string} day @returns {boolean} */ (u, zone, day) => {
    if (!isAllocatable(zone)) return false;
    if (u.requiresIb && !isIbZone(zone)) return false;
    if (!zoneAllowsUnit(zone, u)) return false;
    const occupants = byZoneDay.get(`${zone.zone_id}|${day}`) ?? [];
    if (occupants.some(o => u.ibExclusions.has(o))) return false;
    if (u.team.is_union) {
      const f = floorKey(zone);
      if (f && (unionFloorsByDay.get(day)?.get(f) ?? 0) > 0) return false;
    }
    return (capacities[day][zone.zone_id] ?? 0) >= volumeOf(u);
  };
  // Normalization constants (so weights stay comparable whatever the data size)
  let N_opt = 0;
  let N_state = 0;
  let N_inertia = 0;
  let N_rel = 0;
  let N_coh = 0;
  for (const u of model.units) {
    const req = requestedDays(u.constraint);
    const optional = u.constraint.preferred_days.filter(d => !u.constraint.mandatory_days.includes(d));
    N_opt += optional.length;
    N_state += req.length;
    N_inertia += Math.max(0, req.length - 1) + (u.team.previous_zone_id ? 1 : 0);
    for (const p of u.affinity) {
      const pu = model.unitById.get(p);
      if (pu) N_rel += req.filter(d => requestedDays(pu.constraint).includes(d)).length;
    }
    if ((ctx.siblings.get(u.team.team_id) ?? []).length > 0) N_coh += req.length;
  }
  const meanVolume = Math.max(1e-6, model.units.reduce((sum, u) => sum + volumeOf(u), 0) / Math.max(1, model.units.length));
  N_opt = Math.max(1, N_opt);
  N_state = Math.max(1, N_state);
  N_inertia = Math.max(1, N_inertia);
  N_rel = Math.max(1, N_rel);
  N_coh = Math.max(1, N_coh);
  /**
   * Spread across zones: marginal cost of the zone's occupancy, (before + after) / 2, so that the zones
   * of a day fill up evenly instead of first come, first filled. A tiny share always applies, to break
   * ties in favour of the emptier zone. It decides WHERE a unit sits, never WHETHER a day is granted.
   */
  const spreadCost = /** @param {ResolvedUnit} u @param {Zone} zone @param {string} day @returns {number} */ (u, zone, day) => {
    const seats = bookable.get(zone.zone_id) ?? 0;
    if (seats <= 0) return 0;
    const before = 1 - (capacities[day][zone.zone_id] ?? 0) / seats;
    const after = before + volumeOf(u) / seats;
    // Above the comfort rate, a zone gets costlier fast (a zone filled to the last seat is avoided
    // when another one can take the sub-department).
    const excess = Math.max(0, after - COMFORT_RATE) / (1 - COMFORT_RATE);
    return (Math.max(W.spread, 1e-6) / N_state) * ((volumeOf(u) / meanVolume) * ((before + after) / 2) + excess * excess);
  };
  /** Soft cost of placing a unit in a zone on a day (balance only applies to optional days). */
  const zoneCost = /** @param {ResolvedUnit} u @param {Zone} zone @param {string} day @param {boolean} optional @returns {number} */ (
    u,
    zone,
    day,
    optional,
  ) => {
    let cost = 0;
    const id = u.team.team_id;
    const c = u.constraint;
    if (c.preferred_zones.length > 0 && !c.preferred_zones.includes(zone.zone_id)) cost += W.zone / N_state;
    const usedElsewhere = DAYS.filter(d => d !== day)
      .map(d => byUnitDay.get(`${id}|${d}`))
      .filter(/** @param {any} z @returns {z is string} */ z => Boolean(z));
    if (usedElsewhere.some(z => z !== zone.zone_id)) {
      const allSameFloor = usedElsewhere.every(z => z === zone.zone_id || ctx.sameFloor(z, zone.zone_id));
      cost += (W.sameZone / N_inertia) * u.rigidity * (allSameFloor ? 0.5 : 1);
    }
    const prev = u.team.previous_zone_id;
    if (prev && model.zoneById.has(prev) && prev !== zone.zone_id) {
      cost += (W.sameZone / N_inertia) * u.rigidity * (ctx.sameFloor(prev, zone.zone_id) ? 0.5 : 1);
    }
    // Related groups: the farther, the costlier (zone < wing < building part < floor < building)
    u.affinity.forEach((partner, idx) => {
      const pz = byUnitDay.get(`${partner}|${day}`);
      if (!pz) return;
      cost += (W.affinity / N_rel) * (1 / (1 + idx)) * ctx.distance(pz, zone.zone_id);
    });
    // Department proximity: sub-departments of the same department on site that day
    if (W.cohesion > 0) {
      const sibZones = (ctx.siblings.get(id) ?? [])
        .map(s => byUnitDay.get(`${s}|${day}`))
        .filter(/** @param {any} z @returns {z is string} */ z => Boolean(z));
      if (sibZones.length > 0) {
        const mean = sibZones.reduce((sum, z) => sum + ctx.distance(z, zone.zone_id), 0) / sibZones.length;
        cost += (W.cohesion / N_coh) * mean;
      }
    }
    // Balance of the week: placing an optional day on a day already above the building's average
    if (optional && W.balance > 0) {
      const b = ctx.buildingOf.get(zone.zone_id);
      const seats = b ? (ctx.seatsByBuilding.get(b) ?? 0) : 0;
      if (b && seats > 0) {
        const v = volumeOf(u);
        const dayLoad = (buildingLoad.get(`${b}|${day}`) ?? 0) + v;
        const average = ((buildingWeekLoad.get(b) ?? 0) + v) / DAYS.length;
        cost += (W.balance / N_opt) * 2 * Math.max(0, (dayLoad - average) / seats);
      }
    }
    return cost + spreadCost(u, zone, day);
  };
  // Units that list a given unit as co-presence partner, and its rank in their list
  const partnersOf = new Map();
  for (const v of model.units) {
    v.affinity.forEach((p, idx) => {
      if (!partnersOf.has(p)) partnersOf.set(p, []);
      partnersOf.get(p).push({ v, idx });
    });
  }
  /** Cost a zone choice puts on the other units (their co-presence and department proximity terms). */
  const othersCost = /** @param {ResolvedUnit} u @param {string} zoneId @param {string} day @returns {number} */ (u, zoneId, day) => {
    let cost = 0;
    const id = u.team.team_id;
    for (const { v, idx } of partnersOf.get(id) ?? []) {
      const vz = byUnitDay.get(`${v.team.team_id}|${day}`);
      if (vz) cost += (W.affinity / N_rel) * (1 / (1 + idx)) * ctx.distance(vz, zoneId);
    }
    if (W.cohesion > 0) {
      for (const s of ctx.siblings.get(id) ?? []) {
        const sz = byUnitDay.get(`${s}|${day}`);
        if (!sz) continue;
        const present = (ctx.siblings.get(s) ?? []).filter(x => x === id || byUnitDay.has(`${x}|${day}`)).length;
        cost += ((W.cohesion / N_coh) * ctx.distance(sz, zoneId)) / Math.max(1, present);
      }
    }
    return cost;
  };
  const bestZone =
    /** @param {ResolvedUnit} u @param {string} day @param {Zone[]} candidates @param {any} [optional] @returns {{ zone: Zone; cost: number } | null} */ (
      u,
      day,
      candidates,
      optional = false,
    ) => {
      /** @type {{ zone: Zone; cost: number } | null} */ let best = null;
      for (const zone of candidates) {
        if (!canPlace(u, zone, day)) continue;
        const cost = zoneCost(u, zone, day, optional);
        if (!best || cost < best.cost - 1e-12) best = { zone, cost };
      }
      return best;
    };
  const ibReason = /** @param {ResolvedUnit} u */ u =>
    u.requiresIb ? ' (an IB zone is required' + (u.ibSource === 'department' ? ' by the department rule)' : ')') : '';
  const handled = new Set(); // `${unit}|${day}` processed by phase 0
  // Phase 0 — mandatory assignments (compulsory locations), largest units first
  const mandatoryUnits = model.units.filter(u => u.mandatorySource !== null).sort((a, b) => volumeOf(b) - volumeOf(a));
  for (const u of mandatoryUnits) {
    const candidates = u.mandatoryZoneIds.map(id => model.zoneById.get(id)).filter(/** @param {any} z @returns {z is Zone} */ z => Boolean(z));
    for (const day of requestedDays(u.constraint)) {
      handled.add(`${u.team.team_id}|${day}`);
      const isOptional = !u.constraint.mandatory_days.includes(day);
      const choice = bestZone(u, day, candidates, isOptional);
      if (choice) {
        place(u, choice.zone, day);
      } else {
        concessions.push({
          team_id: u.team.team_id,
          reason: `Mandatory assignment (${u.mandatoryLabel || 'compulsory location'}) could not be honoured on ${day}: no compatible seat left${ibReason(u)}`,
          action: isOptional ? 'Optional day denied' : 'Mandatory day denied',
          cause: 'no_seat',
          day,
        });
      }
    }
  }
  // Phase 1 — mandatory presence days, largest units first
  /** @type {{ u: ResolvedUnit; day: string }[]} */ const mandatoryRequests = [];
  for (const u of model.units) {
    for (const day of u.constraint.mandatory_days) {
      if (!handled.has(`${u.team.team_id}|${day}`)) mandatoryRequests.push({ u, day });
    }
  }
  mandatoryRequests.sort((a, b) => volumeOf(b.u) - volumeOf(a.u));
  for (const { u, day } of mandatoryRequests) {
    const choice = bestZone(u, day, zones);
    if (choice) place(u, choice.zone, day);
    else
      concessions.push({
        team_id: u.team.team_id,
        reason: `No compatible seat left on ${day} (hard rules or capacity)${ibReason(u)}`,
        action: 'Mandatory day denied',
        cause: 'no_seat',
        day,
      });
  }
  // Phase 2 — optional days, multi-pass
  /** @type {{ u: ResolvedUnit; day: string }[]} */ let optionalRequests = [];
  for (const u of model.units) {
    for (const day of u.constraint.preferred_days) {
      if (u.constraint.mandatory_days.includes(day)) continue;
      if (handled.has(`${u.team.team_id}|${day}`)) continue;
      if (!optionalRequests.some(r => r.u === u && r.day === day)) optionalRequests.push({ u, day });
    }
  }
  const benefit = W.day / N_opt;
  for (let pass = 0; pass < W.maxPasses && optionalRequests.length > 0; pass++) {
    /** @type {{ u: ResolvedUnit; day: string; zone: Zone; net: number }[]} */ const candidates = [];
    for (const { u, day } of optionalRequests) {
      const choice = bestZone(u, day, zones, true);
      if (!choice) continue;
      const net = benefit - (choice.cost - spreadCost(u, choice.zone, day));
      if (net > 0 || (W.day === 0 && net >= 0)) candidates.push({ u, day, zone: choice.zone, net });
    }
    candidates.sort((a, b) => b.net - a.net);
    let changed = false;
    for (const cand of candidates) {
      if (!canPlace(cand.u, cand.zone, cand.day)) continue; // an earlier candidate may have taken the seats
      // Re-check the net benefit: earlier placements of this pass may have changed the balance of the week
      if (W.balance > 0 && benefit - (zoneCost(cand.u, cand.zone, cand.day, true) - spreadCost(cand.u, cand.zone, cand.day)) <= 0 && W.day > 0)
        continue;
      place(cand.u, cand.zone, cand.day);
      optionalRequests = optionalRequests.filter(r => !(r.u === cand.u && r.day === cand.day));
      changed = true;
    }
    if (!changed) break;
  }
  // Phase 3 — improvement passes: move each placed unit-day to the zone that lowers the total cost
  // (its own terms plus the terms it creates for its partners and sibling sub-departments), while
  // keeping every hard rule. Stops when a pass moves nothing.
  const mandatoryCandidates = new Map(
    model.units
      .filter(u => u.mandatorySource !== null)
      .map(u => [
        u.team.team_id,
        u.mandatoryZoneIds.map(id => model.zoneById.get(id)).filter(/** @param {any} z @returns {z is Zone} */ z => Boolean(z)),
      ]),
  );
  // Repair — a request denied for lack of seats may fit once a few smaller sub-departments of a
  // zone move to other zones (spreading the load can leave no single zone large enough).
  const canHost = /** @param {ResolvedUnit} u @param {Zone} zone @param {string} day @returns {boolean} */ (u, zone, day) => {
    if (!isAllocatable(zone) || (u.requiresIb && !isIbZone(zone)) || !zoneAllowsUnit(zone, u)) return false;
    if ((byZoneDay.get(`${zone.zone_id}|${day}`) ?? []).some(o => u.ibExclusions.has(o))) return false;
    if (u.team.is_union) {
      const f = floorKey(zone);
      if (f && (unionFloorsByDay.get(day)?.get(f) ?? 0) > 0) return false;
    }
    return (bookable.get(zone.zone_id) ?? 0) >= volumeOf(u);
  };
  const tryRepair = /** @param {ResolvedUnit} u @param {string} day @param {boolean} optional @returns {boolean} */ (u, day, optional) => {
    const id = u.team.team_id;
    if (optional && W.day === 0) return false;
    const v = volumeOf(u);
    const targets = (mandatoryCandidates.get(id) ?? zones).filter(z => canHost(u, z, day));
    // Zones needing the fewest people to move first
    targets.sort((a, b) => v - capacities[day][a.zone_id] - (v - capacities[day][b.zone_id]));
    for (const zone of targets) {
      let need = v - capacities[day][zone.zone_id];
      const occupants = (byZoneDay.get(`${zone.zone_id}|${day}`) ?? [])
        .map(o => model.unitById.get(o))
        .filter(Boolean)
        .sort((a, b) => volumeOf(b) - volumeOf(a));
      /** @type {{ o: ResolvedUnit; to: Zone; delta: number }[]} */ const moved = [];
      for (const o of occupants) {
        if (need <= 0) break;
        const opt = !o.constraint.mandatory_days.includes(day);
        unplace(o, zone, day);
        const before = zoneCost(o, zone, day, opt) - spreadCost(o, zone, day);
        /** @type {{ z: Zone; c: number } | null} */ let best = null;
        for (const alt of mandatoryCandidates.get(o.team.team_id) ?? zones) {
          if (alt === zone || !canPlace(o, alt, day)) continue;
          const c = zoneCost(o, alt, day, opt) - spreadCost(o, alt, day) + othersCost(o, alt.zone_id, day);
          if (!best || c < best.c) best = { z: alt, c };
        }
        if (!best) {
          place(o, zone, day);
          continue;
        }
        place(o, best.z, day);
        moved.push({ o, to: best.z, delta: best.c - before - othersCost(o, zone.zone_id, day) });
        need -= volumeOf(o);
      }
      if (need <= 0 && canPlace(u, zone, day)) {
        const added = zoneCost(u, zone, day, optional) - spreadCost(u, zone, day) + moved.reduce((sum, m) => sum + m.delta, 0);
        if (!optional || benefit - added > 0) {
          place(u, zone, day);
          return true;
        }
      }
      for (const m of moved.reverse()) {
        unplace(m.o, m.to, day);
        place(m.o, zone, day);
      }
    }
    return false;
  };
  const deniedMandatory = concessions.filter(c => c.cause === 'no_seat' && c.day).map(c => ({ u: model.unitById.get(c.team_id), day: c.day }));
  for (const { u, day } of deniedMandatory.sort((a, b) => volumeOf(b.u) - volumeOf(a.u))) {
    if (u && !byUnitDay.has(`${u.team.team_id}|${day}`)) tryRepair(u, day, !u.constraint.mandatory_days.includes(day));
  }
  optionalRequests.sort((a, b) => volumeOf(b.u) - volumeOf(a.u));
  optionalRequests = optionalRequests.filter(({ u, day }) => !(zones.some(z => canPlace(u, z, day)) ? false : tryRepair(u, day, true)));
  for (const { u, day } of optionalRequests) {
    const anySeat = zones.some(z => canPlace(u, z, day));
    concessions.push({
      team_id: u.team.team_id,
      reason: anySeat ? `Not granted on ${day}: the scenario's weights favour other objectives` : `No compatible seat left on ${day}${ibReason(u)}`,
      action: 'Optional day denied',
      cause: anySeat ? 'trade_off' : 'no_seat',
      day,
    });
  }
  for (let pass = 0; pass < W.maxPasses; pass++) {
    let moved = 0;
    for (const u of model.units) {
      const id = u.team.team_id;
      for (const day of DAYS) {
        const currentId = byUnitDay.get(`${id}|${day}`);
        const current = currentId ? model.zoneById.get(currentId) : undefined;
        if (!current) continue;
        const optional = !u.constraint.mandatory_days.includes(day);
        unplace(u, current, day);
        let best = current;
        let bestCost = zoneCost(u, current, day, optional) + othersCost(u, current.zone_id, day);
        for (const zone of mandatoryCandidates.get(id) ?? zones) {
          if (zone === current || !canPlace(u, zone, day)) continue;
          const c = zoneCost(u, zone, day, optional) + othersCost(u, zone.zone_id, day);
          if (c < bestCost - 1e-9) {
            best = zone;
            bestCost = c;
          }
        }
        place(u, best, day);
        if (best !== current) moved++;
      }
    }
    // Whole-week moves: the same zone for all the unit's days (escapes the stability trap where
    // moving a single day would break the "same zone all week" objective).
    for (const u of model.units) {
      const id = u.team.team_id;
      const days = DAYS.filter(d => byUnitDay.has(`${id}|${d}`));
      if (days.length < 2) continue;
      const current = new Map(days.map(d => [d, model.zoneById.get(byUnitDay.get(`${id}|${d}`))]));
      days.forEach(d => unplace(u, current.get(d), d));
      const evaluate = /** @param {(d: string) => Zone} zoneFor @returns {number} */ zoneFor => {
        let total = 0;
        /** @type {string[]} */ const done = [];
        for (const d of days) {
          const z = zoneFor(d);
          if (!canPlace(u, z, d)) {
            total = Infinity;
            break;
          }
          total += zoneCost(u, z, d, !u.constraint.mandatory_days.includes(d)) + othersCost(u, z.zone_id, d);
          place(u, z, d);
          done.push(d);
        }
        done.forEach(d => unplace(u, zoneFor(d), d));
        return total;
      };
      let bestCost = evaluate(d => current.get(d));
      /** @type {Zone | null} */ let best = null;
      for (const zone of mandatoryCandidates.get(id) ?? zones) {
        if (days.every(d => current.get(d) === zone)) continue;
        const c = evaluate(() => zone);
        if (c < bestCost - 1e-9) {
          bestCost = c;
          best = zone;
        }
      }
      days.forEach(d => place(u, best ?? current.get(d), d));
      if (best) moved++;
    }
    if (moved === 0) break;
  }
  /** @type {Assignment[]} */ const assignments = [...byUnitDay.entries()].map(([key, zone_id]) => {
    const [team_id, day] = [key.slice(0, key.lastIndexOf('|')), key.slice(key.lastIndexOf('|') + 1)];
    return { team_id, zone_id, day };
  });
  const dayIndex = /** @param {string} d */ d => DAYS.indexOf(d);
  assignments.sort((a, b) => a.team_id.localeCompare(b.team_id) || dayIndex(a.day) - dayIndex(b.day));
  // Requests granted by the repair or later moves are no longer concessions
  const stillDenied = concessions.filter(c => !(c.day && byUnitDay.has(`${c.team_id}|${c.day}`)));
  const uniqueConcessions = Array.from(new Set(stillDenied.map(c => JSON.stringify(c)))).map(s => /** @type {Concession} */ (JSON.parse(s)));
  return { assignments, concessions: uniqueConcessions, metrics: scoreAllocation(model, assignments, W) };
}
// --- Orchestration ---
/** @extends Error */
export class OptimizationValidationError extends Error {
  validationReport;
  /**
   * @param {string} message
   * @param {unknown} validationReport
   */
  constructor(message, validationReport) {
    super(message);
    this.name = 'OptimizationValidationError';
    this.validationReport = validationReport;
  }
}
/**
 * Validates the input, then runs every scenario. Each scenario may override absenteeism and
 * overbooking; otherwise the global parameters apply.
 * @param {InputData} inputData
 * @param {Partial<ModelParameters> | null} [parameters]
 * @param {ScenarioDefinition[] | null} [scenarios]
 * @returns {SolveResult}
 */
export function runOptimization(inputData, parameters, scenarios) {
  if (!inputData || !inputData.zones || !inputData.teams) {
    throw new Error('Invalid input data: zones and teams are required.');
  }
  const params = normalizeParameters(parameters);
  /** @type {InputData} */ const data = { ...inputData, departments: inputData.departments ?? [], constraints: inputData.constraints ?? [] };
  const validationReport = validateOptimizationData(data, params);
  if (!validationReport.isValid) {
    throw new OptimizationValidationError(
      `Validation failed: Found ${validationReport.errorCount} logical error(s) in the dataset.`,
      validationReport,
    );
  }
  const list = (scenarios && scenarios.length > 0 ? scenarios : defaultScenarios).slice(0, MAX_SCENARIOS);
  const models = new Map();
  const modelFor = /** @param {number} absenteeism @param {number} overbooking */ (absenteeism, overbooking) => {
    const key = `${absenteeism}|${overbooking}`;
    if (!models.has(key)) models.set(key, resolveModel(data, { ...params, absenteeism, overbooking }));
    return models.get(key);
  };
  const baseModel = modelFor(params.absenteeism, params.overbooking);
  const utopia = generateUtopia(baseModel);
  /** @type {ScenarioRun[]} */ const runs = list.map((s, i) => {
    const p = normalizeParameters({
      ...params,
      absenteeism: s.absenteeism ?? params.absenteeism,
      overbooking: s.overbooking ?? params.overbooking,
    });
    const model = modelFor(p.absenteeism, p.overbooking);
    const weights = normalizeWeights(s.weights);
    const raw = solveScenario(model, weights);
    return {
      id: s.id || `scenario-${i + 1}`,
      name: s.name || `Scenario ${i + 1}`,
      description: s.description,
      weights,
      parameters: { absenteeism: p.absenteeism, overbooking: p.overbooking },
      volumes: Object.fromEntries(model.units.map(u => [u.team.team_id, u.team.effective_volume])),
      result: { ...raw, analytics: analyzeScenario(model, raw) },
      heatmap: generateScenarioHeatmap(model, raw),
    };
  });
  return {
    heatmap: utopia,
    utopiaHeatmap: utopia,
    utopiaRun: buildUtopiaRun(baseModel),
    scenarios: runs,
    parameters: params,
    inputData: baseModel.data,
  };
}
/**
 * @typedef {Object} RawScenarioResult
 * @property {Assignment[]} assignments
 * @property {Concession[]} concessions
 * @property {ScenarioMetrics} metrics
 */
