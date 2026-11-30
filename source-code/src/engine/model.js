/** @import { BusinessFamily, Constraints, DepartmentRule, InputData, ModelParameters, Team, Zone } from '../types' */
/**
 * Shared model helpers: unit identity (Department / Sub-department), presence & volumes,
 * seats and overbooking, floors, reference expansion and department-rule inheritance.
 *
 * Used by the optimization engine, the validator and the UI so that every part of the app
 * computes "who is on site", "how many seats" and "which floor" the same way.
 */
import { BUSINESS_FAMILIES, DAYS_OF_WEEK } from '../types.js';
/** @type {ModelParameters['familyRigidity']} */ export const DEFAULT_FAMILY_RIGIDITY = {
  'Front Office': 3,
  Delivery: 1.5,
  'Client & Customer Loyalty': 0.5,
  'Support Functions': 1,
  None: 1,
};
/** @type {ModelParameters} */ export const DEFAULT_MODEL_PARAMETERS = {
  absenteeism: 0.25,
  overbooking: 1,
  familyRigidity: { ...DEFAULT_FAMILY_RIGIDITY },
};
export const UNIT_SEPARATOR = ' / ';
const VALID_DAYS = new Set(DAYS_OF_WEEK);
/**
 * Normalizes a name for reference matching (case, accents, spacing, " / " separators).
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeName(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s*\/\s*/g, ' / ')
    .replace(/\s+/g, ' ')
    .trim();
}
/**
 * Unit key: "Department / Sub-department", or "Department" when there is no sub-department.
 * @param {string | undefined} department
 * @param {string} [subDepartment]
 * @returns {string}
 */
export function unitKey(department, subDepartment) {
  const dept = String(department ?? '').trim();
  const sub = String(subDepartment ?? '').trim();
  if (!sub || normalizeName(sub) === normalizeName(dept)) return dept;
  return dept ? `${dept}${UNIT_SEPARATOR}${sub}` : sub;
}
/**
 * Maps free text to a canonical business family ("FO", "back office", "Support"…).
 * Returns the trimmed input when nothing matches (the validator then flags it), undefined when blank.
 * @param {unknown} value
 * @returns {BusinessFamily | undefined}
 */
export function normalizeBusinessFamily(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return undefined;
  const n = normalizeName(raw).replace(/[_-]/g, ' ');
  if (/^(fo|front|front office)$/.test(n) || n.startsWith('front')) return 'Front Office';
  if (n.startsWith('deliver')) return 'Delivery';
  if (/^(clt|ccl|customer loyalty|customer loyalty teams?|loyalty)$/.test(n) || n.includes('loyalty') || n.includes('fidelisation'))
    return 'Client & Customer Loyalty';
  if (/^(sf|support|support functions?|fonctions? support)$/.test(n) || n.startsWith('support')) return 'Support Functions';
  return /** @type {BusinessFamily} */ (raw);
}
/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
/**
 * Normalizes a parameter block, filling gaps with defaults.
 * @param {Partial<ModelParameters> | null} [params]
 * @returns {ModelParameters}
 */
export function normalizeParameters(params) {
  const absenteeism = Number(params?.absenteeism);
  const overbooking = Number(params?.overbooking);
  const familyRigidity = { ...DEFAULT_FAMILY_RIGIDITY };
  for (const key of /** @type {(keyof typeof familyRigidity)[]} */ (Object.keys(familyRigidity))) {
    const v = Number(params?.familyRigidity?.[key]);
    if (Number.isFinite(v) && v >= 0) familyRigidity[key] = v;
  }
  return {
    absenteeism: Number.isFinite(absenteeism) ? clamp(absenteeism, 0, 0.95) : DEFAULT_MODEL_PARAMETERS.absenteeism,
    overbooking: Number.isFinite(overbooking) && overbooking > 0 ? clamp(overbooking, 0.5, 3) : DEFAULT_MODEL_PARAMETERS.overbooking,
    familyRigidity,
  };
}
// --- Presence & volumes ---
/**
 * Presence rate used for a unit: its observed rate if provided, otherwise 1 − absenteeism.
 * @param {Pick<Team, 'presence_ratio_history'>} team
 * @param {number} absenteeism
 * @returns {number}
 */
export function presenceRate(team, absenteeism) {
  const observed = team.presence_ratio_history;
  if (observed !== undefined && observed !== null && Number.isFinite(Number(observed))) {
    return clamp(Number(observed), 0, 1);
  }
  return clamp(1 - absenteeism, 0, 1);
}
/**
 * Expected people on site on a presence day.
 * @param {Pick<Team, 'headcount_theoretical' | 'presence_ratio_history'>} team
 * @param {number} absenteeism
 * @returns {number}
 */
export function expectedOnSite(team, absenteeism) {
  const headcount = Number(team.headcount_theoretical) || 0;
  if (headcount <= 0) return headcount < 0 ? headcount : 0;
  return Math.ceil(headcount * presenceRate(team, absenteeism) - 1e-9);
}
/**
 * Returns a copy of the data where each unit's effective_volume reflects the given absenteeism.
 * @param {InputData} data
 * @param {number} absenteeism
 * @returns {InputData}
 */
export function withComputedVolumes(data, absenteeism) {
  return {
    ...data,
    teams: data.teams.map(t => ({ ...t, effective_volume: expectedOnSite(t, absenteeism) })),
  };
}
// --- Zones, seats & floors ---
/**
 * @param {Zone} zone
 * @returns {boolean}
 */
export function isMeetingRoom(zone) {
  return zone.type === 'Bulle/Reunion';
}
/**
 * Allocatable = can receive units (not excluded, not a meeting room).
 * @param {Zone} zone
 * @returns {boolean}
 */
export function isAllocatable(zone) {
  return !zone.is_excluded && !isMeetingRoom(zone);
}
/**
 * @param {Zone} zone
 * @returns {boolean}
 */
export function isIbZone(zone) {
  return zone.ib_level === 'High' || zone.security_level === 'High' || /** @type {any} */ (zone).ib_level === 'IB';
}
/**
 * Seats bookable in a zone: available seats × overbooking (zone override, never for dedicated zones).
 * @param {Zone} zone
 * @param {number} overbooking
 * @returns {number}
 */
export function bookableSeats(zone, overbooking) {
  const seats = Number(zone.capacity_max) || 0;
  if (zone.is_dedicated) return seats;
  const factor =
    zone.surbooking_factor !== undefined && zone.surbooking_factor !== null && Number(zone.surbooking_factor) > 0
      ? Number(zone.surbooking_factor)
      : overbooking;
  return Math.floor(seats * factor + 1e-9);
}
/**
 * @param {Zone} zone
 * @returns {string}
 */
export function buildingLabel(zone) {
  return String(zone.building ?? '').trim() || 'Unspecified building';
}
/**
 * Floor identity "Building · Floor" (floors are only unique within a building).
 * @param {Zone} zone
 * @returns {string | undefined}
 */
export function floorKey(zone) {
  const floor = String(zone.floor ?? '').trim();
  if (!floor) return undefined;
  const building = String(zone.building ?? '').trim();
  return building ? `${building} · ${floor}` : floor;
}
/**
 * Floor label used in analytics, falling back to the zone itself when no floor is known.
 * @param {Zone} zone
 * @returns {string}
 */
export function floorLabel(zone) {
  return floorKey(zone) ?? `${buildingLabel(zone)} · zone ${zone.zone_id}`;
}
/**
 * Building part and side ("MX2 · Egmont"), when defined.
 * @param {Zone} zone
 * @returns {string | undefined}
 */
export function wingLabel(zone) {
  const part = String(zone.building_part ?? '').trim();
  const side = String(zone.side ?? '').trim();
  if (!part && !side) return undefined;
  return [part, side].filter(Boolean).join(' · ');
}
/**
 * Full location label: "Marnix · 3 · MX2 · Egmont".
 * @param {Zone} zone
 * @returns {string}
 */
export function locationLabel(zone) {
  const wing = wingLabel(zone);
  return wing ? `${floorLabel(zone)} · ${wing}` : floorLabel(zone);
}
/**
 * Proximity levels between two zones, closest first:
 *  0 same zone · 1 same floor, building part and side · 2 same floor and building part ·
 *  3 same floor · 4 same building · 5 different buildings.
 * Building part / side only refine the level when both zones define them.
 * @param {Zone | undefined} a
 * @param {Zone | undefined} b
 * @returns {number}
 */
export function proximityLevel(a, b) {
  if (!a || !b) return 5;
  if (a.zone_id === b.zone_id) return 0;
  const fa = floorKey(a);
  const fb = floorKey(b);
  if (fa && fb && fa === fb) {
    const pa = normalizeName(a.building_part);
    const pb = normalizeName(b.building_part);
    if (pa && pb && pa === pb) {
      const sa = normalizeName(a.side);
      const sb = normalizeName(b.side);
      if (sa && sb && sa === sb) return 1;
      return 2;
    }
    return 3;
  }
  const ba = normalizeName(a.building);
  const bb = normalizeName(b.building);
  if (ba && bb && ba === bb) return 4;
  return 5;
}
/**
 * Distance factor (0 = together, 1 = different buildings) used by the proximity penalties.
 * @type {number[]}
 */
export const PROXIMITY_DISTANCE = /** @type {const} */ ([0, 0.1, 0.175, 0.25, 0.75, 1]);
/**
 * @param {Zone | undefined} a
 * @param {Zone | undefined} b
 * @returns {number}
 */
export function proximityDistance(a, b) {
  return PROXIMITY_DISTANCE[proximityLevel(a, b)];
}
/**
 * "Close" = same building part and side when both zones define them, otherwise same floor.
 * @param {Zone | undefined} a
 * @param {Zone | undefined} b
 * @returns {boolean}
 */
export function isClose(a, b) {
  const level = proximityLevel(a, b);
  if (level <= 1) return true;
  if (level === 2) return !(String(a.side ?? '').trim() && String(b.side ?? '').trim());
  if (level === 3) return !(String(a.building_part ?? '').trim() && String(b.building_part ?? '').trim());
  return false;
}
/**
 * @param {Zone} zone
 * @param {string} wanted
 * @returns {boolean}
 */
function matchesFloor(zone, wanted) {
  const w = normalizeName(wanted.replace(/[·|>-]/g, ' '));
  const key = floorKey(zone);
  if (!key) return false;
  return normalizeName(key.replace(/[·|>-]/g, ' ')) === w || normalizeName(zone.floor) === w;
}
// --- Department rules & references ---
const OPT_OUT = new Set(['none', 'aucun', 'aucune', 'no', 'non', '-']);
/**
 * @param {string[] | string} [list]
 * @returns {boolean}
 */
export function isOptOut(list) {
  if (list === undefined || list === null) return false;
  const arr = Array.isArray(list) ? list : [list];
  return arr.length === 1 && OPT_OUT.has(normalizeName(arr[0]));
}
/**
 * @param {string[]} [list]
 * @returns {list is string[]}
 */
function nonEmpty(list) {
  return Array.isArray(list) && list.filter(s => String(s).trim()).length > 0;
}
/**
 * @param {string} teamId
 * @returns {Constraints}
 */
export function emptyConstraint(teamId) {
  return {
    team_id: teamId,
    requires_ib: false,
    requires_security: false,
    mandatory_days: [],
    preferred_days: [],
    preferred_zones: [],
    affinity_teams: [],
    information_barrier_teams: [],
  };
}
/**
 * Builds the resolved model used by the engine, for one set of parameters.
 * @param {InputData} input
 * @param {ModelParameters} parameters
 * @returns {ResolvedModel}
 */
export function resolveModel(input, parameters) {
  const params = normalizeParameters(parameters);
  const data = withComputedVolumes({ ...input, departments: input.departments ?? [], constraints: input.constraints ?? [] }, params.absenteeism);
  const zoneById = new Map(data.zones.map(z => [z.zone_id, z]));
  const allocatableZones = data.zones.filter(isAllocatable);
  const departmentRules = new Map();
  for (const rule of data.departments) {
    const key = normalizeName(rule.department);
    if (key) departmentRules.set(key, rule);
  }
  const unitIds = data.teams.map(t => t.team_id);
  const unitByNorm = new Map(unitIds.map(id => [normalizeName(id), id]));
  const unitsByDept = new Map();
  for (const t of data.teams) {
    const key = normalizeName(t.department || t.team_id);
    if (!unitsByDept.has(key)) unitsByDept.set(key, []);
    unitsByDept.get(key).push(t.team_id);
  }
  const resolveReference = /** @param {string} ref @returns {string[]} */ ref => {
    const n = normalizeName(ref);
    if (!n) return [];
    const unit = unitByNorm.get(n);
    if (unit) return [unit];
    return unitsByDept.get(n) ?? [];
  };
  /** @type {ResolvedModel['unresolvedReferences']} */ const unresolvedReferences = [];
  const expand = /** @param {string} from @param {string} field @param {string[] | undefined} refs @returns {string[]} */ (from, field, refs) => {
    /** @type {string[]} */ const out = [];
    for (const ref of refs ?? []) {
      if (!String(ref).trim()) continue;
      const ids = resolveReference(ref);
      if (ids.length === 0) unresolvedReferences.push({ from, field, ref });
      for (const id of ids) if (id !== from && !out.includes(id)) out.push(id);
    }
    return out;
  };
  const constraintById = new Map();
  for (const c of data.constraints) constraintById.set(c.team_id, c);
  const resolveMandatory = /** @param {string[] | undefined} refsZones @param {string | undefined} floor @returns {string[]} */ (
    refsZones,
    floor,
  ) => {
    const ids = new Set();
    for (const z of refsZones ?? []) {
      const zone = data.zones.find(zz => normalizeName(zz.zone_id) === normalizeName(z));
      if (zone) ids.add(zone.zone_id);
    }
    if (floor && String(floor).trim()) {
      for (const zone of data.zones) if (matchesFloor(zone, String(floor))) ids.add(zone.zone_id);
    }
    return [...ids];
  };
  /** @type {ResolvedUnit[]} */ const units = data.teams.map(team => {
    const rawC = constraintById.get(team.team_id) ?? emptyConstraint(team.team_id);
    const rule = departmentRules.get(normalizeName(team.department || team.team_id));
    /** @type {Constraints} */ const constraint = {
      ...rawC,
      mandatory_days: (rawC.mandatory_days ?? []).filter(d => VALID_DAYS.has(d)),
      preferred_days: (rawC.preferred_days ?? []).filter(d => VALID_DAYS.has(d)),
      preferred_zones: rawC.preferred_zones ?? [],
      affinity_teams: rawC.affinity_teams ?? [],
    };
    // Mandatory assignment: the unit's own value overrides the department rule; "NONE" opts out.
    /** @type {string[]} */ let mandatoryZoneIds = [];
    /** @type {ResolvedUnit['mandatorySource']} */ let mandatorySource = null;
    let mandatoryLabel = '';
    const unitOptOut = isOptOut(team.mandatory_zones) || isOptOut(team.mandatory_floor);
    const unitHasOwn = !unitOptOut && (nonEmpty(team.mandatory_zones) || Boolean(String(team.mandatory_floor ?? '').trim()));
    if (unitHasOwn) {
      mandatoryZoneIds = resolveMandatory(team.mandatory_zones, team.mandatory_floor);
      mandatorySource = 'unit';
      mandatoryLabel = [...(team.mandatory_zones ?? []), team.mandatory_floor].filter(Boolean).join(', ');
    } else if (!unitOptOut && rule && (nonEmpty(rule.mandatory_zones) || String(rule.mandatory_floor ?? '').trim())) {
      mandatoryZoneIds = resolveMandatory(rule.mandatory_zones, rule.mandatory_floor);
      mandatorySource = 'department';
      mandatoryLabel = [...(rule.mandatory_zones ?? []), rule.mandatory_floor].filter(Boolean).join(', ');
    }
    const valid = /** @param {BusinessFamily} [x] */ x => (x && BUSINESS_FAMILIES.includes(x) ? x : undefined);
    /** @type {BusinessFamily | 'None'} */ const family = valid(team.business_family) ?? valid(rule?.business_family) ?? 'None';
    const override = team.spatial_mobility_tolerance;
    const rigidity =
      override !== undefined && override !== null && Number.isFinite(Number(override)) && Number(override) >= 0
        ? Number(override)
        : (params.familyRigidity[family] ?? params.familyRigidity.None ?? 1);
    const ibExclusions = new Set(expand(team.team_id, 'information_barrier_teams', constraint.information_barrier_teams));
    if (rule?.information_barrier_departments?.length) {
      for (const id of expand(team.team_id, 'information_barrier_departments', rule.information_barrier_departments)) {
        ibExclusions.add(id);
      }
    }
    return {
      team,
      constraint,
      department: team.department || team.team_id,
      family,
      rigidity,
      mandatoryZoneIds,
      mandatorySource,
      mandatoryLabel,
      ibExclusions,
      affinity: expand(team.team_id, 'affinity_teams', constraint.affinity_teams),
      requiresIb: Boolean(rule?.requires_ib) || Boolean(constraint.requires_ib ?? constraint.requires_security),
      ibSource: rule?.requires_ib ? 'department' : constraint.requires_ib || constraint.requires_security ? 'unit' : null,
    };
  });
  // IB exclusions are mutual even when declared on one side only.
  const unitById = new Map(units.map(u => [u.team.team_id, u]));
  for (const u of units) {
    for (const other of u.ibExclusions) unitById.get(other)?.ibExclusions.add(u.team.team_id);
  }
  return {
    data,
    parameters: params,
    units,
    unitById,
    zones: data.zones,
    allocatableZones,
    zoneById,
    departmentRules,
    resolveReference,
    unresolvedReferences,
  };
}
/**
 * IB inclusion: may this unit be placed in this zone given the zone's allow-list?
 * @param {Zone} zone
 * @param {ResolvedUnit} unit
 * @returns {boolean}
 */
export function zoneAllowsUnit(zone, unit) {
  const allowed = zone.ib_allowed_departments?.filter(s => String(s).trim()) ?? [];
  if (allowed.length === 0) return true;
  const dept = normalizeName(unit.department);
  const id = normalizeName(unit.team.team_id);
  return allowed.some(a => {
    const n = normalizeName(a);
    return n === dept || n === id;
  });
}
/**
 * Requested on-site days of a unit (mandatory first, then preferred).
 * @param {Constraints} c
 * @returns {string[]}
 */
export function requestedDays(c) {
  /** @type {string[]} */ const out = [];
  for (const d of [...c.mandatory_days, ...c.preferred_days]) if (VALID_DAYS.has(d) && !out.includes(d)) out.push(d);
  return out;
}
/**
 * @typedef {Object} ResolvedUnit
 * @property {Team} team
 * @property {Constraints} constraint
 * @property {string} department
 * @property {BusinessFamily | 'None'} family
 * @property {number} rigidity
 * @property {string[]} mandatoryZoneIds Compulsory zones (resolved from mandatory zones and/or floor, unit overriding department).
 * @property {'unit' | 'department' | null} mandatorySource Where the mandatory assignment comes from, for messages.
 * @property {string} mandatoryLabel Mandatory location as declared (for messages).
 * @property {Set<string>} ibExclusions
 * @property {string[]} affinity
 * @property {boolean} requiresIb
 * @property {'unit' | 'department' | null} ibSource Where the IB requirement comes from (a department rule applies to all its sub-departments).
 */
/**
 * @typedef {Object} ResolvedModel
 * @property {InputData} data
 * @property {ModelParameters} parameters
 * @property {ResolvedUnit[]} units
 * @property {Map<string, ResolvedUnit>} unitById
 * @property {Zone[]} zones
 * @property {Zone[]} allocatableZones
 * @property {Map<string, Zone>} zoneById
 * @property {Map<string, DepartmentRule>} departmentRules
 * @property {(ref: string) => string[]} resolveReference Resolves a reference (unit key or department name) to unit ids.
 * @property {{ from: string; field: string; ref: string }[]} unresolvedReferences
 */
