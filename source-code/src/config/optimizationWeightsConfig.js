/** @import { ModelParameters, ScenarioDefinition, ScenarioWeightsConfig } from '../types' */
export const MAX_SCENARIOS = 8;
/**
 * Weight of the spread across zones when a scenario does not set it (older scenario files).
 * @type {300}
 */
export const DEFAULT_SPREAD = 300;
/** @type {ScenarioDefinition[]} */ export const defaultScenarios = [
  {
    id: 'A',
    name: 'Scenario A – Presence days',
    description: 'Prioritizes granting preferred presence days, accepting zone concessions if needed.',
    weights: { day: 1000, zone: 10, affinity: 10, sameZone: 5, cohesion: 10, balance: 0, spread: 300, maxPasses: 10 },
  },
  {
    id: 'B',
    name: 'Scenario B – Stability & proximity',
    description:
      'Keeps sub-departments in the same zone, close to their co-presence partners and where they sit today; denies optional days if needed.',
    weights: { day: 10, zone: 500, affinity: 1000, sameZone: 1000, cohesion: 600, balance: 0, spread: 300, maxPasses: 10 },
  },
  {
    id: 'C',
    name: 'Scenario C – Balanced',
    description: 'Balanced trade-offs between presence days, location, proximity and stability.',
    weights: { day: 100, zone: 100, affinity: 100, sameZone: 100, cohesion: 150, balance: 0, spread: 300, maxPasses: 10 },
  },
];
/** Weights used when a new scenario is added from scratch (balanced). */
/** @type {ScenarioWeightsConfig} */ export const NEW_SCENARIO_WEIGHTS = { ...defaultScenarios[2].weights };
/** @type {ParameterDefinition[]} */ export const adjustableParameters = [
  {
    key: 'day',
    symbol: 'C_opt',
    label: 'Preferred presence days',
    category: 'Time',
    description: 'Benefit of granting an optional (preferred) presence day, and penalty when it is denied.',
    impactExplanation: 'High values grant preferred days even at the cost of location concessions.',
    min: 0,
    max: 2000,
    step: 10,
    quickTicks: [0, 10, 100, 500, 1000, 2000],
  },
  {
    key: 'zone',
    symbol: 'C_state',
    label: 'Preferred zones',
    category: 'Space',
    description: 'Penalty when a sub-department is placed outside its preferred zones.',
    impactExplanation: 'High values protect zone preferences, dropping optional days rather than placing sub-departments elsewhere.',
    min: 0,
    max: 2000,
    step: 10,
    quickTicks: [0, 10, 100, 500, 1000, 2000],
  },
  {
    key: 'affinity',
    symbol: 'C_rel',
    label: 'Co-presence',
    category: 'Synergy',
    description:
      'Penalty when co-presence partners do not share their common days, or sit far apart on a shared day (same wing < same building part < same floor < same building < other building).',
    impactExplanation: 'High values keep related departments / sub-departments together on site and close to each other.',
    min: 0,
    max: 2000,
    step: 10,
    quickTicks: [0, 10, 100, 500, 1000, 2000],
  },
  {
    key: 'cohesion',
    symbol: 'C_cohesion',
    label: 'Department proximity',
    category: 'Synergy',
    description:
      'Penalty when sub-departments of the same department sit far apart on the same day (same wing < same building part < same floor < same building < other building).',
    impactExplanation: 'High values keep the sub-departments of a department on the same floor, ideally the same wing.',
    min: 0,
    max: 2000,
    step: 10,
    quickTicks: [0, 10, 100, 500, 1000, 2000],
  },
  {
    key: 'sameZone',
    symbol: 'C_inertia',
    label: 'Stability (same zone, stay where they are)',
    category: 'Stability',
    description:
      'Penalty when a sub-department changes zone during the week or moves away from where it sits today (half cost within the same floor), scaled by its move resistance.',
    impactExplanation: 'High values keep sub-departments in the zone they are used to.',
    min: 0,
    max: 2000,
    step: 10,
    quickTicks: [0, 5, 100, 500, 1000, 2000],
  },
  {
    key: 'balance',
    symbol: 'C_balance',
    label: 'Balance across the week',
    category: 'Balance',
    description: 'Penalty when optional days are placed on days already busier than the building average, making occupancy uneven across the week.',
    impactExplanation: 'High values spread presence more evenly over the five days (only optional days can move; mandatory days are fixed).',
    min: 0,
    max: 2000,
    step: 10,
    quickTicks: [0, 50, 200, 500, 1000, 2000],
  },
  {
    key: 'spread',
    symbol: 'C_spread',
    label: 'Spread across zones',
    category: 'Balance',
    description:
      'Penalty when some zones of a day are crowded while others stay empty: the zones of a day are filled to similar rates. It decides where sub-departments sit, never whether a day is granted.',
    impactExplanation: 'High values fill the zones evenly (comfort, fewer hotspots); 0 packs sub-departments into the first suitable zones.',
    min: 0,
    max: 2000,
    step: 10,
    quickTicks: [0, 100, 300, 1000, 2000],
  },
  {
    key: 'maxPasses',
    symbol: 'N_passes',
    label: 'Max heuristic passes',
    category: 'Heuristic',
    description:
      'Passes used to place optional presence days, then to improve the allocation (moving a sub-department, for a day or for the whole week, to the zone that lowers the total penalty).',
    impactExplanation: 'More passes give the improvement phase more chances; it stops earlier when a pass changes nothing. Default is 10.',
    min: 1,
    max: 50,
    step: 1,
    unit: 'passes',
    quickTicks: [5, 10, 20, 30, 50],
  },
];
/**
 * @param {string} id
 * @param {string} prefix
 * @param {ScenarioWeightsConfig[]} w
 * @returns {ScenarioDefinition[]}
 */
const preset = (id, prefix, w) =>
  w.map((weights, i) => ({ id: `${id}-${'ABCDEFGH'[i]}`, name: `${prefix} ${'ABCDEFGH'[i]}`, weights: { balance: 0, spread: 300, ...weights } }));
/** @type {ScenarioPreset[]} */ export const scenarioPresets = [
  {
    id: 'default',
    name: 'ING default baseline',
    description: 'Presence days vs stability & proximity vs balanced.',
    scenarios: defaultScenarios,
  },
  {
    id: 'strict_presence',
    name: 'Maximum presence',
    description: 'Very high priority on presence days.',
    scenarios: preset('presence', 'Presence', [
      { day: 2000, zone: 5, affinity: 5, sameZone: 2, cohesion: 0, maxPasses: 15 },
      { day: 1500, zone: 200, affinity: 200, sameZone: 200, cohesion: 100, maxPasses: 15 },
      { day: 1000, zone: 50, affinity: 50, sameZone: 50, cohesion: 50, maxPasses: 15 },
    ]),
  },
  {
    id: 'strict_desking',
    name: 'Fixed locations, minimal moves',
    description: 'Strong focus on staying in the same zone and where sub-departments sit today.',
    scenarios: preset('desking', 'Fixed', [
      { day: 50, zone: 1000, affinity: 500, sameZone: 2000, cohesion: 500, maxPasses: 10 },
      { day: 10, zone: 1500, affinity: 1500, sameZone: 2000, cohesion: 800, maxPasses: 10 },
      { day: 25, zone: 800, affinity: 800, sameZone: 1500, cohesion: 400, maxPasses: 10 },
    ]),
  },
  {
    id: 'balanced_week',
    name: 'Balanced week',
    description: 'Same trade-offs as the default scenarios, plus an even occupancy across the five days.',
    scenarios: [
      {
        id: 'week-A',
        name: 'Week A – Presence days, balanced',
        description: 'Presence days first, spread evenly over the week.',
        weights: { day: 1000, zone: 10, affinity: 10, sameZone: 5, cohesion: 10, balance: 1000, maxPasses: 10 },
      },
      {
        id: 'week-B',
        name: 'Week B – Stability, balanced',
        description: 'Stability and proximity first, spread evenly over the week.',
        weights: { day: 10, zone: 500, affinity: 1000, sameZone: 1000, cohesion: 600, balance: 300, maxPasses: 10 },
      },
      {
        id: 'week-C',
        name: 'Week C – Balanced',
        description: 'Balanced trade-offs with an even week.',
        weights: { day: 100, zone: 100, affinity: 100, sameZone: 100, cohesion: 150, balance: 100, maxPasses: 10 },
      },
    ],
  },
  {
    id: 'high_synergy',
    name: 'Maximum collaboration',
    description: 'Heavy penalty for separating co-presence partners.',
    scenarios: preset('synergy', 'Synergy', [
      { day: 500, zone: 100, affinity: 2000, sameZone: 200, cohesion: 500, maxPasses: 12 },
      { day: 50, zone: 800, affinity: 2000, sameZone: 800, cohesion: 1000, maxPasses: 12 },
      { day: 200, zone: 300, affinity: 1500, sameZone: 300, cohesion: 700, maxPasses: 12 },
    ]),
  },
];
/**
 * @returns {string}
 */
export function newScenarioId() {
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
/**
 * The built-in default a scenario can be reset to (by id), if any.
 * @param {string} id
 * @returns {ScenarioDefinition | undefined}
 */
export function builtinDefaultFor(id) {
  return defaultScenarios.find(s => s.id === id) ?? scenarioPresets.flatMap(p => p.scenarios).find(s => s.id === id);
}
/**
 * @param {ScenarioWeightsConfig} a
 * @param {ScenarioWeightsConfig} b
 * @returns {boolean}
 */
export function sameWeights(a, b) {
  return (
    a.day === b.day &&
    a.zone === b.zone &&
    a.affinity === b.affinity &&
    a.sameZone === b.sameZone &&
    (a.cohesion ?? 0) === (b.cohesion ?? 0) &&
    (a.balance ?? 0) === (b.balance ?? 0) &&
    (a.spread ?? DEFAULT_SPREAD) === (b.spread ?? DEFAULT_SPREAD) &&
    (a.maxPasses ?? 10) === (b.maxPasses ?? 10)
  );
}
/**
 * True when the scenario list is exactly the default A/B/C baseline.
 * @param {ScenarioDefinition[]} list
 * @returns {boolean}
 */
export function areScenariosDefault(list) {
  return (
    list.length === defaultScenarios.length &&
    list.every((s, i) => {
      const d = defaultScenarios[i];
      return s.id === d.id && s.name === d.name && sameWeights(s.weights, d.weights) && s.absenteeism === undefined && s.overbooking === undefined;
    })
  );
}
// --- Scenario configuration file (JSON) ---
export const SCENARIO_FILE_TYPE = 'ing-space-optimizer/scenarios';
/**
 * @param {ScenarioDefinition[]} scenarios
 * @param {ModelParameters} [parameters]
 * @returns {string}
 */
export function serializeScenarioFile(scenarios, parameters) {
  /** @type {ScenarioFile} */ const file = {
    type: SCENARIO_FILE_TYPE,
    version: 1,
    ...(parameters ? { parameters } : {}),
    scenarios: scenarios.map(({ id: _id, ...rest }) => rest),
  };
  return JSON.stringify(file, null, 2);
}
/** @type {(keyof ScenarioWeightsConfig)[]} */ const WEIGHT_KEYS = [
  'day',
  'zone',
  'affinity',
  'sameZone',
  'cohesion',
  'balance',
  'spread',
  'maxPasses',
];
/**
 * Parses a scenario file. Accepts the full file format, a bare array of scenarios, or a single
 * scenario object. Unknown weights fall back to the balanced defaults. Throws a readable error.
 * @param {string} text
 * @returns {{ scenarios: ScenarioDefinition[]; parameters?: Partial<ModelParameters> }}
 */
export function parseScenarioFile(text) {
  /** @type {any} */ let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('The scenario file is not valid JSON.');
  }
  /** @type {any[]} */ const items = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.scenarios)
      ? raw.scenarios
      : raw && typeof raw === 'object'
        ? [raw]
        : [];
  if (items.length === 0) throw new Error('The scenario file contains no scenario.');
  const ratio = /** @param {any} v @returns {number | undefined} */ v => {
    if (v === undefined || v === null || v === '') return undefined;
    let n = Number(String(v).replace('%', '').replace(',', '.'));
    if (!Number.isFinite(n)) return undefined;
    if (n > 1) n = n / 100; // accept percentages
    return Math.min(0.95, Math.max(0, n));
  };
  const factor = /** @param {any} v @returns {number | undefined} */ v => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  };
  const scenarios = items.map((item, i) => {
    if (!item || typeof item !== 'object') throw new Error(`Scenario #${i + 1} is not an object.`);
    const src = item.weights && typeof item.weights === 'object' ? item.weights : item;
    /** @type {ScenarioWeightsConfig} */ const weights = { ...NEW_SCENARIO_WEIGHTS };
    for (const k of WEIGHT_KEYS) {
      const v = Number(src[k]);
      if (Number.isFinite(v) && v >= 0) /** @type {any} */ (weights)[k] = v;
    }
    return /** @type {ScenarioDefinition} */ ({
      id: newScenarioId(),
      name: String(item.name ?? '').trim() || `Imported scenario ${i + 1}`,
      description: item.description ? String(item.description) : undefined,
      weights,
      absenteeism: ratio(item.absenteeism),
      overbooking: factor(item.overbooking),
    });
  });
  /** @type {Partial<ModelParameters> | undefined} */ let parameters;
  if (raw && !Array.isArray(raw) && raw.parameters && typeof raw.parameters === 'object') {
    parameters = {};
    const a = ratio(raw.parameters.absenteeism);
    const o = factor(raw.parameters.overbooking);
    if (a !== undefined) parameters.absenteeism = a;
    if (o !== undefined) parameters.overbooking = o;
    if (raw.parameters.familyRigidity && typeof raw.parameters.familyRigidity === 'object') {
      parameters.familyRigidity = raw.parameters.familyRigidity;
    }
  }
  return { scenarios, parameters };
}
/**
 * @typedef {Object} ParameterDefinition
 * @property {keyof ScenarioWeightsConfig} key
 * @property {string} symbol
 * @property {string} label
 * @property {'Time' | 'Space' | 'Synergy' | 'Stability' | 'Balance' | 'Heuristic'} category
 * @property {string} description
 * @property {string} impactExplanation
 * @property {number} min
 * @property {number} max
 * @property {number} step
 * @property {string} [unit]
 * @property {number[]} [quickTicks]
 */
/**
 * @typedef {Object} ScenarioPreset
 * @property {string} id
 * @property {string} name
 * @property {string} description
 * @property {ScenarioDefinition[]} scenarios
 */
/**
 * @typedef {Object} ScenarioFile
 * @property {typeof SCENARIO_FILE_TYPE} type
 * @property {1} version
 * @property {Partial<ModelParameters>} [parameters]
 * @property {Omit<ScenarioDefinition, 'id'>[]} scenarios
 */
