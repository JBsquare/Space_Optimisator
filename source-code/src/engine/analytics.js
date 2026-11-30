/** @import { BuildingDayBalance, BuildingDayOccupancy, ProximityIssue, ScenarioWarning, UnitZoneMoves, CapacityGap, CoPresenceIssue, FloorDayUtilization, SameFloorIssue, ScenarioAnalytics, UnitFloorMoves } from '../types' */
/** @import { ResolvedModel } from './model' */
/** @import { RawScenarioResult } from './solver' */
/**
 * Scenario analytics: the figures behind the visualizations and the scenario comparison.
 *
 *  - Building occupancy per day (share of available seats used)
 *  - Capacity gaps: days where requested presence exceeds bookable seats, and units left without a seat
 *  - Floor utilization per day (under / balanced / over)
 *  - Units moving between floors during the week, and their number of floor changes
 *  - Co-presence with related groups not fully met (shared days)
 *  - Related groups not on the same floor (on the days they share)
 */
import { DAYS_OF_WEEK } from '../types.js';
import {
  bookableSeats,
  buildingLabel,
  floorKey,
  floorLabel,
  isAllocatable,
  isClose,
  isIbZone,
  locationLabel,
  proximityLevel,
  requestedDays,
  zoneAllowsUnit,
} from './model.js';
/** @type {readonly string[]} */ const DAYS = DAYS_OF_WEEK;
/**
 * Floor-day utilization thresholds (share of available seats).
 * @type {0.5}
 */
export const UNDER_USED_BELOW = 0.5;
export const OVER_USED_ABOVE = 0.9;
/**
 * @param {number} v
 * @returns {number}
 */
const round3 = v => Math.round(v * 1000) / 1000;
/**
 * @param {ResolvedModel} model
 * @param {RawScenarioResult} result
 * @param {ScenarioWarning[]} [extraWarnings=[]]
 * @returns {ScenarioAnalytics}
 */
export function analyzeScenario(model, result, extraWarnings = []) {
  const volume = /** @param {string} id */ id => Math.max(0, model.unitById.get(id)?.team.effective_volume ?? 0);
  const zoneOf = new Map(); // `${unit}|${day}` -> zone
  for (const a of result.assignments) zoneOf.set(`${a.team_id}|${a.day}`, a.zone_id);
  const zones = model.allocatableZones;
  // Spread across zones: crowded zone-days and how unevenly the zones of a day are filled
  const zoneSpread = (() => {
    const load = new Map();
    for (const a of result.assignments) load.set(`${a.zone_id}|${a.day}`, (load.get(`${a.zone_id}|${a.day}`) ?? 0) + volume(a.team_id));
    const withSeats = zones.filter(z => (Number(z.capacity_max) || 0) > 0);
    let crowded = 0;
    let over = 0;
    let sumSd = 0;
    let days = 0;
    for (const d of DAYS_OF_WEEK) {
      const rates = withSeats.map(z => (load.get(`${z.zone_id}|${d}`) ?? 0) / Number(z.capacity_max));
      crowded += rates.filter(r => r >= 0.9).length;
      over += rates.filter(r => r > 1.0001).length;
      if (!rates.some(r => r > 0)) continue;
      const mean = rates.reduce((s, r) => s + r, 0) / rates.length;
      sumSd += Math.sqrt(rates.reduce((s, r) => s + (r - mean) ** 2, 0) / rates.length);
      days++;
    }
    return { crowded, over, unevenness: days ? sumSd / days : 0 };
  })();
  // Building occupancy
  const buildings = [...new Set(zones.map(buildingLabel))];
  /** @type {BuildingDayOccupancy[]} */ const buildingOccupancy = [];
  for (const building of buildings) {
    const bz = zones.filter(z => buildingLabel(z) === building);
    const ids = new Set(bz.map(z => z.zone_id));
    const seats = bz.reduce((s, z) => s + (Number(z.capacity_max) || 0), 0);
    for (const day of DAYS) {
      const occupied = result.assignments.filter(a => a.day === day && ids.has(a.zone_id)).reduce((s, a) => s + volume(a.team_id), 0);
      buildingOccupancy.push({ building, day, seats, occupied, rate: seats > 0 ? round3(occupied / seats) : 0 });
    }
  }
  // Capacity gaps (all sites)
  const totalBookable = zones.reduce((s, z) => s + bookableSeats(z, model.parameters.overbooking), 0);
  /** @type {CapacityGap[]} */ const capacityGaps = [];
  for (const day of DAYS) {
    const requesting = model.units.filter(u => requestedDays(u.constraint).includes(day));
    const requested = requesting.reduce((s, u) => s + Math.max(0, u.team.effective_volume), 0);
    const unplaced = requesting.filter(u => !zoneOf.has(`${u.team.team_id}|${day}`));
    const unplacedUnits = unplaced.map(u => u.team.team_id);
    const unplacedMandatory = unplaced.filter(u => u.constraint.mandatory_days.includes(day)).map(u => u.team.team_id);
    const shortfall = Math.max(0, requested - totalBookable);
    if (shortfall > 0 || unplacedUnits.length > 0) {
      capacityGaps.push({
        day,
        building: 'All sites',
        requested,
        bookableSeats: totalBookable,
        shortfall,
        unplacedUnits,
        unplacedMandatory,
        insufficient: shortfall > 0 || unplacedMandatory.length > 0,
      });
    }
  }
  // Floor utilization
  const floors = [...new Set(zones.map(floorLabel))];
  /** @type {FloorDayUtilization[]} */ const floorUtilization = [];
  for (const floor of floors) {
    const fz = zones.filter(z => floorLabel(z) === floor);
    const ids = new Set(fz.map(z => z.zone_id));
    const seats = fz.reduce((s, z) => s + (Number(z.capacity_max) || 0), 0);
    for (const day of DAYS) {
      const occupied = result.assignments.filter(a => a.day === day && ids.has(a.zone_id)).reduce((s, a) => s + volume(a.team_id), 0);
      const rate = seats > 0 ? round3(occupied / seats) : 0;
      floorUtilization.push({
        floor,
        day,
        seats,
        occupied,
        rate,
        status: rate > OVER_USED_ABOVE ? 'over' : rate < UNDER_USED_BELOW ? 'under' : 'balanced',
      });
    }
  }
  // Floor moves per unit
  const floorOfZone = /** @param {string} zoneId */ zoneId => {
    const z = model.zoneById.get(zoneId);
    return z ? floorLabel(z) : zoneId;
  };
  /** @type {UnitFloorMoves[]} */ const floorMoves = [];
  for (const u of model.units) {
    const id = u.team.team_id;
    /** @type {Record<string, string>} */ const floorsByDay = {};
    /** @type {string[]} */ const sequence = [];
    for (const day of DAYS) {
      const z = zoneOf.get(`${id}|${day}`);
      if (!z) continue;
      const f = floorOfZone(z);
      floorsByDay[day] = f;
      sequence.push(f);
    }
    if (sequence.length === 0) continue;
    let changes = 0;
    for (let i = 1; i < sequence.length; i++) if (sequence[i] !== sequence[i - 1]) changes++;
    floorMoves.push({ team_id: id, floorsByDay, distinctFloors: new Set(sequence).size, floorChanges: changes });
  }
  floorMoves.sort((a, b) => b.floorChanges - a.floorChanges || a.team_id.localeCompare(b.team_id));
  // Co-presence and same-floor, per unique pair of co-presence partners
  /** @type {CoPresenceIssue[]} */ const coPresenceIssues = [];
  /** @type {SameFloorIssue[]} */ const sameFloorIssues = [];
  const seen = new Set();
  for (const u of model.units) {
    for (const partner of u.affinity) {
      const pu = model.unitById.get(partner);
      if (!pu) continue;
      const key = [u.team.team_id, partner].sort().join('\u0000');
      if (seen.has(key)) continue;
      seen.add(key);
      const id = u.team.team_id;
      const required = requestedDays(u.constraint).filter(d => requestedDays(pu.constraint).includes(d));
      const onSite = /** @param {string} x @param {string} d */ (x, d) => zoneOf.has(`${x}|${d}`);
      const met = required.filter(d => onSite(id, d) && onSite(partner, d));
      const missing = required.filter(d => !met.includes(d));
      if (required.length === 0 || missing.length > 0) {
        coPresenceIssues.push({ team_id: id, partner_id: partner, requiredDays: required, metDays: met, missingDays: missing });
      }
      const shared = DAYS.filter(d => onSite(id, d) && onSite(partner, d));
      const differentFloorDays = shared
        .map(day => ({ day, floor: floorOfZone(zoneOf.get(`${id}|${day}`)), partnerFloor: floorOfZone(zoneOf.get(`${partner}|${day}`)) }))
        .filter(x => x.floor !== x.partnerFloor);
      if (differentFloorDays.length > 0) {
        sameFloorIssues.push({ team_id: id, partner_id: partner, sharedDays: shared, differentFloorDays });
      }
    }
  }
  // Zone changes during the week
  /** @type {UnitZoneMoves[]} */ const zoneMoves = [];
  for (const u of model.units) {
    /** @type {Record<string, string>} */ const zonesByDay = {};
    for (const day of DAYS) {
      const z = zoneOf.get(`${u.team.team_id}|${day}`);
      if (z) zonesByDay[day] = z;
    }
    const distinct = new Set(Object.values(zonesByDay)).size;
    if (distinct > 1) zoneMoves.push({ team_id: u.team.team_id, zonesByDay, distinctZones: distinct });
  }
  zoneMoves.sort((a, b) => b.distinctZones - a.distinctZones || a.team_id.localeCompare(b.team_id));
  // Balance of the week per building
  /** @type {BuildingDayBalance[]} */ const dayBalance = buildings.map(building => {
    const rows = buildingOccupancy.filter(b => b.building === building);
    const rates = rows.map(r => r.rate);
    const mean = rates.reduce((a, b) => a + b, 0) / Math.max(1, rates.length);
    const max = rows.reduce((m, r) => (r.rate > m.rate ? r : m), rows[0]);
    const min = rows.reduce((m, r) => (r.rate < m.rate ? r : m), rows[0]);
    return {
      building,
      busiestDay: max?.day ?? '',
      quietestDay: min?.day ?? '',
      maxRate: max?.rate ?? 0,
      minRate: min?.rate ?? 0,
      spread: round3((max?.rate ?? 0) - (min?.rate ?? 0)),
      stdDev: round3(Math.sqrt(rates.reduce((a, r) => a + (r - mean) ** 2, 0) / Math.max(1, rates.length))),
    };
  });
  // Related groups on the same floor but not close (different building part / side)
  /** @type {ProximityIssue[]} */ const proximityIssues = [];
  const seenProx = new Set();
  for (const u of model.units) {
    for (const partner of u.affinity) {
      if (!model.unitById.has(partner)) continue;
      const key = [u.team.team_id, partner].sort().join('\u0000');
      if (seenProx.has(key)) continue;
      seenProx.add(key);
      /** @type {ProximityIssue['days']} */ const days = [];
      for (const day of DAYS) {
        const a = model.zoneById.get(zoneOf.get(`${u.team.team_id}|${day}`) ?? '');
        const b = model.zoneById.get(zoneOf.get(`${partner}|${day}`) ?? '');
        if (!a || !b) continue;
        const level = proximityLevel(a, b);
        if ((level === 2 || level === 3) && !isClose(a, b)) days.push({ day, location: locationLabel(a), partnerLocation: locationLabel(b) });
      }
      if (days.length > 0) proximityIssues.push({ team_id: u.team.team_id, partner_id: partner, days });
    }
  }
  // Explicit warnings
  /** @type {ScenarioWarning[]} */ const warnings = [...extraWarnings];
  /** @type {string[]} */ const ibUnmet = [];
  let ibUnmetDays = 0;
  for (const u of model.units) {
    if (!u.requiresIb) continue;
    // Days that could not be placed for lack of a compatible IB seat (a computed scenario says why;
    // for an uploaded allocation, any missing mandatory day counts).
    const missing = requestedDays(u.constraint).filter(d => {
      if (zoneOf.has(`${u.team.team_id}|${d}`)) return false;
      const c = result.concessions.find(x => x.team_id === u.team.team_id && x.day === d);
      if (!c) return true;
      if (c.cause === 'trade_off') return false;
      if (c.cause === 'not_in_allocation') return u.constraint.mandatory_days.includes(d);
      return true;
    });
    if (missing.length > 0) {
      ibUnmetDays += missing.length;
      ibUnmet.push(`${u.team.team_id} (${missing.map(d => d.slice(0, 3)).join(', ')}${u.ibSource === 'department' ? ' – department rule' : ''})`);
    }
  }
  if (ibUnmet.length > 0) {
    warnings.push({
      severity: 'critical',
      code: 'ib_requirement_not_met',
      message: `IB requirement not met: ${ibUnmetDays} requested day(s) could not be placed in a compatible IB zone – ${ibUnmet.join('; ')}.`,
      units: ibUnmet.map(x => x.split(' (')[0]),
    });
  }
  const mandatoryDenied = capacityGaps.flatMap(g => g.unplacedMandatory.map(u => `${u} (${g.day.slice(0, 3)})`));
  const mandatoryDeniedOther = mandatoryDenied.filter(x => !ibUnmet.some(i => x.startsWith(i.split(' (')[0] + ' (')));
  if (mandatoryDeniedOther.length > 0) {
    warnings.push({
      severity: 'warning',
      code: 'mandatory_day_denied',
      message: `Mandatory presence days not placed: ${mandatoryDeniedOther.join(', ')}.`,
    });
  }
  const maUnmet = model.units.filter(
    u =>
      u.mandatorySource !== null &&
      requestedDays(u.constraint).some(d => {
        const z = zoneOf.get(`${u.team.team_id}|${d}`);
        return z !== undefined && !u.mandatoryZoneIds.includes(z);
      }),
  );
  if (maUnmet.length > 0) {
    warnings.push({
      severity: 'critical',
      code: 'mandatory_assignment_not_met',
      message: `Placed outside their mandatory location: ${maUnmet.map(u => u.team.team_id).join(', ')}.`,
      units: maUnmet.map(u => u.team.team_id),
    });
  }
  warnings.push(...hardRuleWarnings(model, result));
  const unitsMovedVsToday = model.units.filter(u => {
    const prev = u.team.previous_zone_id;
    if (!prev || !model.zoneById.has(prev)) return false;
    return DAYS.some(d => {
      const z = zoneOf.get(`${u.team.team_id}|${d}`);
      return z !== undefined && z !== prev;
    });
  }).length;
  return {
    buildingOccupancy,
    capacityGaps,
    floorUtilization,
    floorMoves,
    zoneMoves,
    dayBalance,
    proximityIssues,
    warnings,
    coPresenceIssues,
    sameFloorIssues,
    kpis: {
      peakBuildingOccupancy: buildingOccupancy.reduce((m, b) => Math.max(m, b.rate), 0),
      daysWithGap: capacityGaps.filter(g => g.insufficient).length,
      totalShortfall: capacityGaps.reduce((s, g) => s + g.shortfall, 0),
      unitsMovingFloors: floorMoves.filter(m => m.distinctFloors > 1).length,
      totalFloorChanges: floorMoves.reduce((s, m) => s + m.floorChanges, 0),
      unitsChangingZones: zoneMoves.length,
      maxDailySpread: dayBalance.reduce((m, b) => Math.max(m, b.spread), 0),
      ibUnmetDays,
      proximityIssues: proximityIssues.length,
      criticalWarnings: warnings.filter(w => w.severity === 'critical').length,
      coPresenceIssues: coPresenceIssues.length,
      sameFloorIssues: sameFloorIssues.length,
      unitsMovedVsToday,
      deniedDays: result.concessions.filter(c => /denied/i.test(c.action)).length,
      overUsedFloorDays: floorUtilization.filter(f => f.status === 'over').length,
      crowdedZoneDays: zoneSpread.crowded,
      overCapacityZoneDays: zoneSpread.over,
      zoneOccupancyUnevenness: zoneSpread.unevenness,
      underUsedFloorDays: floorUtilization.filter(f => f.status === 'under').length,
    },
  };
}
/**
 * Hard-rule check of an allocation. A computed scenario never breaks these rules; an uploaded
 * allocation may (for instance when the input data changed since it was exported).
 * @param {ResolvedModel} model
 * @param {{ assignments: { team_id: string; zone_id: string; day: string }[] }} result
 * @returns {ScenarioWarning[]}
 */
export function hardRuleWarnings(model, result) {
  /** @type {ScenarioWarning[]} */ const out = [];
  /** @type {string[]} */ const ib = [];
  /** @type {string[]} */ const unknown = [];
  /** @type {string[]} */ const notAllocatable = [];
  /** @type {string[]} */ const unionShared = [];
  /** @type {string[]} */ const over = [];
  const load = new Map();
  const byZoneDay = new Map();
  const unionFloors = new Map();
  for (const a of result.assignments) {
    const u = model.unitById.get(a.team_id);
    const z = model.zoneById.get(a.zone_id);
    if (!u || !z) {
      unknown.push(`${a.team_id} → ${a.zone_id}`);
      continue;
    }
    if (!isAllocatable(z)) notAllocatable.push(`${a.team_id} in ${a.zone_id} (${a.day.slice(0, 3)})`);
    if ((u.requiresIb && !isIbZone(z)) || !zoneAllowsUnit(z, u)) ib.push(`${a.team_id} in ${a.zone_id} (${a.day.slice(0, 3)})`);
    const key = `${a.zone_id}|${a.day}`;
    load.set(key, (load.get(key) ?? 0) + Math.max(0, u.team.effective_volume));
    byZoneDay.set(key, [...(byZoneDay.get(key) ?? []), a.team_id]);
    const f = floorKey(z);
    if (u.team.is_union && f) {
      const k = `${f}|${a.day}`;
      const other = unionFloors.get(k);
      if (other && other !== a.team_id) unionShared.push(`${other} & ${a.team_id} (${f}, ${a.day.slice(0, 3)})`);
      else unionFloors.set(k, a.team_id);
    }
  }
  for (const [key, units] of byZoneDay) {
    for (const id of units) {
      const u = model.unitById.get(id);
      const clash = units.find(o => o !== id && u.ibExclusions.has(o));
      if (clash && id < clash) ib.push(`${id} with ${clash} in ${key.split('|')[0]} (${key.split('|')[1].slice(0, 3)})`);
    }
    const z = model.zoneById.get(key.split('|')[0]);
    const cap = bookableSeats(z, model.parameters.overbooking);
    if ((load.get(key) ?? 0) > cap) over.push(`${z.zone_id} (${key.split('|')[1].slice(0, 3)}: ${load.get(key)}/${cap})`);
  }
  if (ib.length) out.push({ severity: 'critical', code: 'ib_rule_breach', message: `Information Barrier rules broken: ${ib.join('; ')}.` });
  if (unionShared.length)
    out.push({ severity: 'critical', code: 'union_floor_shared', message: `Union sub-departments sharing a floor: ${unionShared.join('; ')}.` });
  if (notAllocatable.length)
    out.push({
      severity: 'warning',
      code: 'capacity_exceeded',
      message: `Placed in a meeting room or an excluded zone: ${notAllocatable.join('; ')}.`,
    });
  if (over.length) out.push({ severity: 'warning', code: 'capacity_exceeded', message: `Bookable seats exceeded: ${over.join('; ')}.` });
  if (unknown.length)
    out.push({
      severity: 'warning',
      code: 'unknown_reference',
      message: `Rows referring to unknown sub-departments or zones were ignored: ${unknown.slice(0, 10).join('; ')}${unknown.length > 10 ? '…' : ''}.`,
    });
  return out;
}
