/** @import { ExcelMappingConfig } from '../config/excelMappingConfig' */
/** @import { EntityKey } from '../types' */
const DEPT = ['department', 'departement', 'département', 'direction', 'dept'];
const SUB = ['subdepartment', 'sub department', 'sub-department', 'sous departement', 'sous-département', 'sous département', 'sous direction'];
const TEAM = ['deptname', 'dept name', 'department name', 'equipe', 'équipe', 'team', 'team name', 'nom equipe', "nom de l'equipe"];
/** @type {RoleDefinition[]} */ export const RAW_ROLES = [
  {
    role: 'people',
    label: 'People list (UWP)',
    description: 'One row per person: gives the sub-departments and their headcount (people counted, never stored).',
    hints: ['uwp', 'people', 'employees', 'collaborateurs', 'effectif', 'population', 'organisation', 'organization'],
    fields: [
      { key: 'department', label: 'Department', aliases: DEPT, required: true },
      { key: 'sub_department', label: 'Sub-department', aliases: SUB },
      {
        key: 'people_id',
        label: 'People ID',
        aliases: [
          'people id',
          'people_id',
          'peopleid',
          'person id',
          'employee id',
          'employee number',
          'matricule',
          'id employe',
          'personnel number',
          'emp id',
          'corporate key',
          'ck',
        ],
        required: true,
        use: 'count',
        note: 'Distinct IDs counted per sub-department (D-01); never stored',
      },
      { key: 'team_name', label: 'Team name (Dept Name)', aliases: TEAM, note: 'Used to match other files that name teams' },
      {
        key: 'business_line',
        label: 'Business line',
        aliases: ['business line', 'business_line', 'ligne metier', 'ligne métier', 'bl'],
        note: 'Mapped to a business family',
      },
      {
        key: 'work_location',
        label: 'Work location',
        aliases: ['work location', 'worklocation', 'lieu de travail', 'site'],
        use: 'filter',
        note: 'Perimeter filter (D-02)',
      },
      {
        key: 'uwp_building',
        label: 'UWP building',
        aliases: ['uwp building', 'building', 'batiment', 'bâtiment'],
        use: 'filter',
        note: 'Perimeter filter only when there is no work location',
      },
      {
        key: 'month',
        label: 'Month',
        aliases: ['uwp month', 'month', 'mois', 'period', 'periode', 'snapshot'],
        use: 'filter',
        note: 'Latest month kept',
      },
      { key: 'company', label: 'Company', aliases: ['company', 'societe', 'société', 'entity', 'entite', 'entité'], use: 'not_used' },
      { key: 'status', label: 'Status', aliases: ['status', 'statut'], use: 'not_used' },
      {
        key: 'employee_class',
        label: 'Employee class',
        aliases: ['employee class', 'classe', 'contract type', 'type de contrat'],
        use: 'not_used',
        note: 'All classes kept (D-02)',
      },
      { key: 'fte', label: 'FTE', aliases: ['fte', 'etp'], use: 'not_used', note: 'Headcount counts people, not FTE (D-01)' },
      { key: 'dept_id', label: 'Dept ID', aliases: ['dept id', 'department id', 'pos id'], use: 'not_used' },
    ],
  },
  {
    role: 'capacity',
    label: 'Seat capacity per cluster',
    description: 'One row per cluster of desks: becomes the zones (seats, floor, building part, side, IB).',
    hints: ['capacity', 'capacite', 'capacité', 'headcount capacity', 'cluster', 'zones', 'seats', 'plateau'],
    fields: [
      {
        key: 'seats',
        label: 'Seats',
        aliases: [
          'headcount',
          'capacity',
          'capacite',
          'capacité',
          'seats',
          'available seats',
          'places',
          'postes',
          'nb postes',
          'desks',
          'workstations',
        ],
        required: true,
      },
      { key: 'cluster', label: 'Cluster', aliases: ['cluster', 'cluster de postes', 'cluster id', 'cluster name', 'ilot', 'îlot'] },
      {
        key: 'zone',
        label: 'Zone (building part & side)',
        aliases: ['zone', 'zone du plateau', 'wing', 'aile', 'area', 'building part'],
        note: "'MX2-Trône' → part MX2, side Trône (D-06)",
      },
      { key: 'floor', label: 'Floor', aliases: ['floor', 'etage', 'étage', 'niveau', 'level'] },
      { key: 'building', label: 'Building', aliases: ['building', 'batiment', 'bâtiment', 'site', 'immeuble'] },
      { key: 'cluster_ib', label: 'Cluster IB', aliases: ['cluster ib', 'ib cluster', 'ib', 'ib zone', 'zone ib'], note: 'IB zone (D-03)' },
      {
        key: 'floor_ib',
        label: 'Floor IB possibility',
        aliases: [
          'floor information barrier possibility',
          'information barrier possibility',
          'ib possibility',
          'floor ib',
          'possibilite ib',
          'possibilité ib',
        ],
        note: 'IB zone (D-03)',
      },
    ],
    requireAnyOf: ['cluster', 'zone'],
  },
  {
    role: 'ib_teams',
    label: 'Information barrier per sub-department',
    description: 'Oui / Non per sub-department: sub-departments that must sit in an IB zone.',
    hints: ['information barrier', 'barriers', 'ib'],
    fields: [
      { key: 'department', label: 'Department', aliases: DEPT, required: true },
      { key: 'sub_department', label: 'Sub-department', aliases: SUB },
      { key: 'team_name', label: 'Team name (DEPTname)', aliases: TEAM },
      {
        key: 'ib_flag',
        label: 'Information barrier (Oui / Non)',
        aliases: [
          'information barrier',
          'information barriers',
          'ib',
          'barriere information',
          "barriere d'information",
          "barrière d'information",
          'barrieres d information',
          'requires ib',
          'ib required',
          'ib requis',
          'besoin ib',
        ],
        required: true,
        note: "'Oui' prevails on conflicts (D-04)",
      },
      {
        key: 'comment',
        label: 'Comment',
        aliases: ['comment', 'comments', 'commentaire', 'commentaires', 'remarks', 'remarque'],
        note: 'Listed for review',
      },
      { key: 'business_line', label: 'Business line', aliases: ['business line', 'ligne metier', 'ligne métier'] },
    ],
  },
  {
    role: 'presence',
    label: 'Observed presence (permanent overview)',
    description: 'People present per day and sub-department: gives the observed presence rate (D-07). Days are not derived (D-08).',
    hints: ['permanent', 'presence', 'présence', 'overview', 'occupancy', 'occupation'],
    fields: [
      { key: 'department', label: 'Department', aliases: ['departement', 'département', 'department', 'direction'], required: true },
      { key: 'sub_department', label: 'Sub-department', aliases: SUB },
      { key: 'team_name', label: 'Team (Equipe)', aliases: ['equipe', 'équipe', 'team', 'deptname', 'dept name', 'team name'] },
      {
        key: 'present_count',
        label: 'People present per day',
        aliases: [
          'nombre de personnes presentes',
          'nombre de personnes présentes',
          'personnes presentes',
          'people present',
          'number present',
          'present',
          'presents',
          'présents',
          'average present',
          'moyenne presents',
          'nb presents',
        ],
      },
      {
        key: 'headcount',
        label: 'Headcount (if given)',
        aliases: ['headcount', 'effectif', 'nb personnes'],
        note: 'Used only when no people list is uploaded',
      },
    ],
  },
  {
    role: 'seating',
    label: 'Current seating (where sub-departments sit today)',
    description: 'One row per sub-department and cluster it occupies today: gives the current zone (stay-where-they-are objective, utopia).',
    hints: ['seating', 'seat plan', 'seating plan', 'implantation', 'current location', 'current seating', 'plan de placement', 'localisation'],
    fields: [
      { key: 'department', label: 'Department', aliases: DEPT, required: true },
      { key: 'sub_department', label: 'Sub-department', aliases: SUB },
      { key: 'team_name', label: 'Team', aliases: TEAM },
      { key: 'cluster', label: 'Cluster (today)', aliases: ['cluster', 'current cluster', 'cluster actuel', 'desk cluster', 'ilot', 'îlot'] },
      { key: 'zone', label: 'Zone (today)', aliases: ['zone', 'current zone', 'zone actuelle', 'wing', 'aile'] },
      { key: 'floor', label: 'Floor (today)', aliases: ['floor', 'etage', 'étage', 'current floor', 'niveau'] },
      { key: 'building', label: 'Building (today)', aliases: ['building', 'batiment', 'bâtiment', 'site'] },
      {
        key: 'people',
        label: 'People seated (if given)',
        aliases: ['people', 'headcount', 'seated', 'nb people', 'personnes', 'effectif'],
        note: 'Several clusters for one sub-department: the largest is kept',
      },
    ],
    requireAnyOf: ['cluster', 'zone'],
  },
  {
    role: 'copresence',
    label: 'Co-presence relations',
    description: 'Which sub-departments should be on site on the same days and close to each other.',
    hints: ['co presence', 'copresence', 'co-presence', 'collaboration', 'interaction', 'synerg', 'affinit'],
    fields: [
      { key: 'department', label: 'Department', aliases: [...DEPT, 'department a', 'departement a', 'department 1', 'departement 1', 'from'] },
      {
        key: 'sub_department',
        label: 'Sub-department',
        aliases: [...SUB, 'sub department a', 'sous departement a', 'sub department 1', 'sous departement 1'],
      },
      { key: 'team_name', label: 'Team', aliases: [...TEAM, 'team a', 'equipe a', 'team 1', 'equipe 1'] },
      {
        key: 'partner',
        label: 'Co-presence with',
        aliases: [
          'co presence with',
          'copresence with',
          'co presence',
          'copresence',
          'with',
          'avec',
          'partner',
          'partners',
          'partenaire',
          'partenaires',
          'related',
          'related teams',
          'works with',
          'travaille avec',
          'collaborates with',
          'equipes liees',
          'équipes liées',
          'to',
          'linked',
        ],
      },
      {
        key: 'partner_department',
        label: 'Partner department',
        aliases: ['department b', 'departement b', 'department 2', 'departement 2', 'partner department', 'related department', 'with department'],
      },
      {
        key: 'partner_sub_department',
        label: 'Partner sub-department',
        aliases: [
          'sub department b',
          'sous departement b',
          'sub department 2',
          'sous departement 2',
          'partner sub department',
          'related sub department',
        ],
      },
    ],
    requireAnyOf: ['partner', 'partner_department', 'partner_sub_department'],
  },
  {
    role: 'ib_relations',
    label: 'IB relations (never share a zone)',
    description: 'Pairs of sub-departments or departments separated by an information barrier.',
    hints: [
      'ib relation',
      'ib relationship',
      'information barrier relation',
      'barrier relation',
      'ib group',
      'ib matrix',
      'segregation',
      'separation',
    ],
    fields: [
      { key: 'department', label: 'Department', aliases: [...DEPT, 'department a', 'departement a', 'department 1', 'departement 1'] },
      {
        key: 'sub_department',
        label: 'Sub-department',
        aliases: [...SUB, 'sub department a', 'sous departement a', 'sub department 1', 'sous departement 1'],
      },
      { key: 'team_name', label: 'Team', aliases: [...TEAM, 'team a', 'equipe a'] },
      {
        key: 'partner',
        label: 'Separated from',
        aliases: [
          'separated from',
          'barrier with',
          'ib with',
          'must not share with',
          'never with',
          'incompatible with',
          'incompatible',
          'exclusion',
          'exclusions',
          'ib exclusions',
          'excluded',
          'separe de',
          'séparé de',
          'pas avec',
        ],
      },
      {
        key: 'partner_department',
        label: 'Separated department',
        aliases: ['department b', 'departement b', 'department 2', 'departement 2', 'separated department'],
      },
      {
        key: 'partner_sub_department',
        label: 'Separated sub-department',
        aliases: ['sub department b', 'sous departement b', 'sub department 2', 'sous departement 2'],
      },
    ],
    requireAnyOf: ['partner', 'partner_department', 'partner_sub_department'],
  },
];
/** @type {{ role: SheetRole; entity: EntityKey; label: string; description: string }[]} */ const APP_ROLE_META = [
  {
    role: 'app_zones',
    entity: 'zones',
    label: 'App format: zones',
    description: 'Zones in the app format (e.g. an input file exported from the editor).',
  },
  {
    role: 'app_units',
    entity: 'teams',
    label: 'App format: sub-departments',
    description: 'Sub-departments with headcount and manual settings, in the app format.',
  },
  {
    role: 'app_preferences',
    entity: 'constraints',
    label: 'App format: presence & preferences',
    description: 'Mandatory / preferred days, zones, co-presence and IB, in the app format (or filled by hand).',
  },
  {
    role: 'app_department_rules',
    entity: 'departments',
    label: 'App format: department rules',
    description: 'Rules per department, in the app format.',
  },
];
/**
 * App roles, built from the (editable) mapping configuration of the single-file import.
 * @param {ExcelMappingConfig} config
 * @returns {RoleDefinition[]}
 */
export function appRoles(config) {
  return APP_ROLE_META.map(m => {
    const def = config.entities[m.entity];
    return {
      role: m.role,
      entity: m.entity,
      label: m.label,
      description: m.description,
      hints: def.sheetAliases,
      fields: Object.entries(def.fields).map(([key, f]) => ({
        key,
        label: f.label,
        aliases: f.aliases,
        required: def.identifyingFields.includes(key),
      })),
      requireAnyOf: def.requireAnyOf,
    };
  });
}
/** @type {Record<SheetRole, string>} */ export const ROLE_LABELS = {
  people: 'People list (UWP)',
  capacity: 'Seat capacity per cluster',
  ib_teams: 'Information barrier per sub-department',
  presence: 'Observed presence (permanent overview)',
  seating: 'Current seating',
  copresence: 'Co-presence relations',
  ib_relations: 'IB relations',
  app_zones: 'App format: zones',
  app_units: 'App format: sub-departments',
  app_preferences: 'App format: presence & preferences',
  app_department_rules: 'App format: department rules',
  allocation: 'Exported allocation (added to the comparison)',
  ignore: 'Not used',
};
/** Roles a user can pick for a sheet (allocation is a whole-file kind, detected automatically). */
/** @type {SheetRole[]} */ export const SELECTABLE_ROLES = [
  'people',
  'capacity',
  'ib_teams',
  'presence',
  'seating',
  'copresence',
  'ib_relations',
  'app_zones',
  'app_units',
  'app_preferences',
  'app_department_rules',
  'ignore',
];
/**
 * Personal data columns: recognised only to be reported as ignored. They are never mapped,
 * never read into the app's data and cannot be selected in a column override.
 */
/** @type {RegExp[]} */ const PERSONAL_PATTERNS = [
  /^(people|person|employee|collaborateur|staff)? ?(full )?name$/,
  /^(first|last|given|family|full|display) ?name$/,
  /^(nom|prenom|nom prenom|nom et prenom|nom complet|nom de famille)$/,
  /\be ?mail\b|\bmail\b|courriel/,
  /\bgender\b|\bgenre\b|\bsexe\b/,
  /\blanguage\b|\blangue\b/,
  /\bsupervisor\b|\bsuperviseur\b|\bmanager\b|\bresponsable\b|\bn ?\+ ?1\b/,
  /\bbirth|naissance|\bage\b/,
  /\bphone\b|telephone|\bgsm\b|\bmobile\b/,
  /\baddress\b|\badresse\b/,
  /\bnationalit/,
];
/**
 * @param {string} normHeader
 * @returns {boolean}
 */
export function isPersonalHeader(normHeader) {
  if (!normHeader) return false;
  if (/dept|department|departement|team|equipe|company|societe|zone|cluster|building|batiment|business|line|location/.test(normHeader)) return false;
  return PERSONAL_PATTERNS.some(p => p.test(normHeader));
}
/**
 * @typedef {| 'people'
 *   | 'capacity'
 *   | 'ib_teams'
 *   | 'presence'
 *   | 'seating'
 *   | 'copresence'
 *   | 'ib_relations'
 *   | 'app_zones'
 *   | 'app_units'
 *   | 'app_preferences'
 *   | 'app_department_rules'
 *   | 'allocation'
 *   | 'ignore'} SheetRole
 */
/**
 * @typedef {Object} RoleField
 * @property {string} key
 * @property {string} label
 * @property {string[]} aliases
 * @property {boolean} [required] Must be found for the role to apply.
 * @property {'load' | 'filter' | 'count' | 'not_used'} [use] How the column is used: loaded, used as a filter, only counted, or recognised but not used.
 * @property {string} [note] Short explanation of what the importer does with the column.
 */
/**
 * @typedef {Object} RoleDefinition
 * @property {SheetRole} role
 * @property {string} label
 * @property {string} description
 * @property {string[]} hints Normalised substrings of sheet / file names that hint at this role.
 * @property {RoleField[]} fields
 * @property {string[]} [requireAnyOf] At least one of these fields must be found (in addition to the required ones).
 * @property {EntityKey} [entity] App roles map to an entity of the app's mapping configuration.
 */
