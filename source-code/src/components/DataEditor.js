/**
 * Input data editor: Zones, Departments & sub-departments, Presence & preferences, Department rules.
 * Renaming a zone or a sub-department updates every reference to it. The edited data can be exported in the
 * import template format and re-imported later.
 */
/** @import { Constraints, DepartmentRule, InputData, ModelParameters, Team, Zone } from '../types' */
import { html, nothing } from 'lit';
import { ifDefined } from 'lit/directives/if-defined.js';
import { Download, FileSearch, Plus, Trash2 } from '../ui/icon-data.js';
import { BUSINESS_FAMILIES } from '../types.js';
import { DEFAULT_MODEL_PARAMETERS, emptyConstraint, expectedOnSite, normalizeName, presenceRate, unitKey } from '../engine/model.js';
import { defaultExcelMappingConfig } from '../config/excelMappingConfig.js';
import { ExcelSheetAnalyser, parseStringList } from '../utils/excelSheetAnalyser.js';
import { AppElement, define } from '../ui/app-element.js';
import { icon } from '../ui/icons.js';

/** @typedef {'zones' | 'teams' | 'constraints' | 'departments'} EditorTab */

const dayParser = new ExcelSheetAnalyser(defaultExcelMappingConfig);
const cell =
  'bg-transparent border border-transparent hover:border-[var(--color-outline-variant)] focus:border-[var(--color-on-surface-variant)] px-2 py-1 w-full focus:outline-none transition-colors rounded-sm text-[var(--color-on-surface)]';
const errCell = 'border-red-500/80 bg-red-500/10 font-bold';
const th = 'py-2 px-3 border-b border-[var(--color-outline-variant)] font-medium text-[var(--color-on-surface-variant)] whitespace-nowrap';
const tdc = 'py-1.5 px-2';

const target = (/** @type {Event} */ e) => /** @type {HTMLInputElement & HTMLSelectElement} */ (e.target);

/**
 * Text input that commits on blur / Enter (so lists and names can be typed freely). The typed text is
 * kept until the committed value changes; Escape restores the value.
 * @param {{ value: string, onCommit: (v: string) => void, placeholder?: string, className?: string, title?: string, ariaLabel?: string }} p
 */
function commitInput({ value, onCommit, placeholder, className = '', title, ariaLabel }) {
  return html`<input
    class="${cell} ${className}"
    .value=${value}
    placeholder=${ifDefined(placeholder)}
    title=${ifDefined(title)}
    aria-label=${ifDefined(ariaLabel)}
    @blur=${(/** @type {Event} */ e) => {
      const text = target(e).value;
      if (text !== value) onCommit(text);
    }}
    @keydown=${(/** @type {KeyboardEvent} */ e) => {
      if (e.key === 'Enter') target(e).blur();
      if (e.key === 'Escape') target(e).value = value;
    }}
  />`;
}

/**
 * @param {{ value: number | undefined, onChange: (v: number | undefined) => void, step?: number, placeholder?: string, error?: boolean, ariaLabel?: string }} p
 */
function numberInput({ value, onChange, step, placeholder, error, ariaLabel }) {
  return html`<input
    type="number"
    step=${ifDefined(step)}
    class="${cell} ${error ? errCell : ''} min-w-[64px]"
    .value=${value === undefined || value === null ? '' : String(value)}
    placeholder=${ifDefined(placeholder)}
    aria-label=${ifDefined(ariaLabel)}
    @input=${(/** @type {Event} */ e) => {
      const v = target(e).value;
      onChange(v === '' ? undefined : Number(v));
    }}
  />`;
}

/** @param {string[] | undefined} v */
const joinList = v => (v ?? []).join(', ');
/**
 * @param {string[] | undefined} list
 * @param {string} from
 * @param {string} to
 */
const replaceRef = (list, from, to) => list?.map(x => (normalizeName(x) === normalizeName(from) ? to : x));

/**
 * @param {string[]} options
 * @param {string} value
 * @param {(v: string) => string} [label]
 */
const options = (options, value, label = v => v) => options.map(o => html`<option value=${o} ?selected=${o === value}>${label(o)}</option>`);

export class DataEditor extends AppElement {
  static properties = {
    data: { attribute: false },
    parameters: { attribute: false },
    onChange: { attribute: false },
    tab: { attribute: false },
    onTabChange: { attribute: false },
    onExport: { attribute: false },
    rawFileCount: { attribute: false },
    onShowRawFiles: { attribute: false },
  };

  constructor() {
    super();
    /** @type {InputData} */
    this.data = { zones: [], teams: [], constraints: [], departments: [] };
    /** @type {ModelParameters} */
    this.parameters = DEFAULT_MODEL_PARAMETERS;
    /** @type {(data: InputData) => void} */
    this.onChange = () => {};
    /** @type {EditorTab} */
    this.tab = 'teams';
    /** @type {(tab: EditorTab) => void} */
    this.onTabChange = () => {};
    /** @type {() => void} */
    this.onExport = () => {};
    /** @type {number} Number of uploaded documents, shown on the raw files button. */
    this.rawFileCount = 0;
    /** @type {(() => void) | undefined} */
    this.onShowRawFiles = undefined;
  }

  render() {
    const data = this.data;
    const parameters = this.parameters;
    const onChange = this.onChange;
    const tab = this.tab;
    const rawFileCount = this.rawFileCount ?? 0;
    const onShowRawFiles = this.onShowRawFiles;
    /** @param {string} id @returns {Constraints} */
    const constraintOf = id => data.constraints.find(c => c.team_id === id) ?? emptyConstraint(id);
    const zoneIds = data.zones.map(z => z.zone_id);

    // --- Zones ---
    /** @param {number} i @param {Partial<Zone>} patch */
    const updateZone = (i, patch) => {
      const old = data.zones[i];
      const zones = data.zones.map((z, j) => (j === i ? { ...z, ...patch } : z));
      let { teams, constraints, departments } = data;
      if (patch.zone_id !== undefined && patch.zone_id !== old.zone_id && old.zone_id) {
        const from = old.zone_id;
        const to = patch.zone_id;
        teams = teams.map(t => ({
          ...t,
          previous_zone_id: t.previous_zone_id === from ? to : t.previous_zone_id,
          mandatory_zones: replaceRef(t.mandatory_zones, from, to),
        }));
        constraints = constraints.map(c => ({
          ...c,
          preferred_zones: replaceRef(c.preferred_zones, from, to) ?? [],
          preferred_zone_ranking: replaceRef(c.preferred_zone_ranking, from, to),
        }));
        departments = departments.map(d => ({ ...d, mandatory_zones: replaceRef(d.mandatory_zones, from, to) }));
      }
      onChange({ ...data, zones, teams, constraints, departments });
    };
    const addZone = () => {
      let n = data.zones.length + 1;
      while (zoneIds.includes(`New zone ${n}`)) n++;
      onChange({
        ...data,
        zones: [...data.zones, { zone_id: `New zone ${n}`, capacity_max: 20, ib_level: 'Standard', security_level: 'Standard', type: 'OpenSpace' }],
      });
    };
    /** @param {number} i */
    const removeZone = i => onChange({ ...data, zones: data.zones.filter((_, j) => j !== i) });

    // --- Units ---
    /** @param {number} i @param {Partial<Team>} patch */
    const updateTeam = (i, patch) => {
      const old = data.teams[i];
      /** @type {Team} */
      const next = { ...old, ...patch };
      if (patch.department !== undefined || patch.sub_department !== undefined) {
        next.department = String(next.department ?? '').trim();
        next.sub_department = String(next.sub_department ?? '').trim() || undefined;
        next.team_id = unitKey(next.department, next.sub_department);
      }
      const teams = data.teams.map((t, j) => (j === i ? next : t));
      let constraints = data.constraints;
      let zones = data.zones;
      if (next.team_id !== old.team_id) {
        const from = old.team_id;
        const to = next.team_id;
        constraints = constraints.map(c => ({
          ...c,
          team_id: c.team_id === from ? to : c.team_id,
          affinity_teams: replaceRef(c.affinity_teams, from, to) ?? [],
          information_barrier_teams: replaceRef(c.information_barrier_teams, from, to),
        }));
        zones = zones.map(z => ({ ...z, ib_allowed_departments: replaceRef(z.ib_allowed_departments, from, to) }));
      }
      onChange({ ...data, teams, constraints, zones });
    };
    const addTeam = () => {
      let n = data.teams.length + 1;
      const ids = new Set(data.teams.map(t => normalizeName(t.team_id)));
      while (ids.has(normalizeName(`New department ${n}`))) n++;
      /** @type {Team} */
      const team = { team_id: `New department ${n}`, department: `New department ${n}`, headcount_theoretical: 10, effective_volume: 0 };
      team.effective_volume = expectedOnSite(team, parameters.absenteeism);
      onChange({ ...data, teams: [...data.teams, team], constraints: [...data.constraints, emptyConstraint(team.team_id)] });
    };
    /** @param {number} i */
    const removeTeam = i => {
      const id = data.teams[i].team_id;
      onChange({ ...data, teams: data.teams.filter((_, j) => j !== i), constraints: data.constraints.filter(c => c.team_id !== id) });
    };

    // --- Presence & preferences ---
    /** @param {string} teamId @param {Partial<Constraints>} patch */
    const updateConstraint = (teamId, patch) => {
      const exists = data.constraints.some(c => c.team_id === teamId);
      const constraints = exists
        ? data.constraints.map(c => (c.team_id === teamId ? { ...c, ...patch } : c))
        : [...data.constraints, { ...emptyConstraint(teamId), ...patch }];
      onChange({ ...data, constraints });
    };

    // --- Department rules ---
    const departmentsInUse = [...new Set(data.teams.map(t => t.department || t.team_id))];
    /** @param {number} i @param {Partial<DepartmentRule>} patch */
    const updateRule = (i, patch) => onChange({ ...data, departments: data.departments.map((d, j) => (j === i ? { ...d, ...patch } : d)) });
    const addRule = () => {
      const free = departmentsInUse.find(d => !data.departments.some(r => normalizeName(r.department) === normalizeName(d)));
      onChange({ ...data, departments: [...data.departments, { department: free ?? 'Department' }] });
    };
    /** @param {number} i */
    const removeRule = i => onChange({ ...data, departments: data.departments.filter((_, j) => j !== i) });

    /** @type {{ key: EditorTab, label: string, count: number }[]} */
    const tabs = [
      { key: 'zones', label: 'Zones', count: data.zones.length },
      { key: 'teams', label: 'Departments & sub-departments', count: data.teams.length },
      { key: 'constraints', label: 'Presence & preferences', count: data.teams.length },
      { key: 'departments', label: 'Department rules', count: data.departments.length },
    ];

    /** @param {string} label @param {() => void} onClick */
    const addButton = (label, onClick) =>
      html`<button
        type="button"
        @click=${onClick}
        class="m-3 text-xs text-[var(--color-on-surface-variant)] hover:text-[var(--color-primary)] transition-colors inline-flex items-center gap-1"
      >
        ${icon(Plus, 'w-3 h-3')} ${label}
      </button>`;
    /** @param {() => void} onClick @param {string} what */
    const removeButton = (onClick, what) =>
      html`<button
        type="button"
        @click=${onClick}
        class="p-1 text-[var(--color-on-surface-variant)] hover:text-red-400 transition-colors"
        title=${`Remove ${what}`}
        aria-label=${`Remove ${what}`}
      >
        ${icon(Trash2, 'w-3.5 h-3.5')}
      </button>`;

    const zonesTab = () => html`<table class="w-full text-left border-collapse text-xs">
        <thead>
          <tr>
            <th class=${th}>Zone</th>
            <th class=${th} title="Desks that can be allocated. Meeting rooms are not counted.">Available seats</th>
            <th class=${th}>Building</th>
            <th class=${th}>Floor</th>
            <th class=${th} title="Optional, e.g. MX1, MX2, MX3: refines proximity within a floor">Building part</th>
            <th class=${th} title="Optional, e.g. Egmont, Trône: refines proximity within a building part">Side</th>
            <th class=${th}>Type</th>
            <th class=${th} title="Information Barrier zone">IB</th>
            <th class=${th} title="IB inclusion: only these departments (or sub-departments) may be placed here. Empty = everyone allowed.">IB allowed departments</th>
            <th class=${th} title="Overrides the global overbooking factor for this zone">Overbooking (override)</th>
            <th
              class="${th} text-center"
              title="Dedicated zone: never overbooked. Its bookable seats always equal its available seats, whatever the overbooking factor (e.g. a trading floor with assigned desks)."
            >
              Dedicated (no overbooking)
            </th>
            <th class="${th} text-center" title="Out of the model's perimeter">Excluded</th>
            <th class=${th}></th>
          </tr>
        </thead>
        <tbody>
          ${data.zones.map((z, i) => {
            const ib = z.ib_level === 'High' || z.security_level === 'High' ? 'High' : 'Standard';
            return html`<tr class="border-b border-[var(--color-outline-variant)]">
              <td class=${tdc}>${commitInput({ value: z.zone_id, onCommit: v => updateZone(i, { zone_id: v.trim() }), ariaLabel: 'Zone' })}</td>
              <td class=${tdc}>
                ${numberInput({
                  value: z.capacity_max,
                  onChange: v => updateZone(i, { capacity_max: v ?? 0 }),
                  error: !(z.capacity_max > 0),
                  ariaLabel: 'Available seats',
                })}
              </td>
              <td class=${tdc}>${commitInput({ value: z.building ?? '', onCommit: v => updateZone(i, { building: v.trim() || undefined }), ariaLabel: 'Building' })}</td>
              <td class=${tdc}>
                ${commitInput({ value: z.floor ?? '', onCommit: v => updateZone(i, { floor: v.trim() || undefined }), ariaLabel: 'Floor', className: 'min-w-[48px]' })}
              </td>
              <td class=${tdc}>
                ${commitInput({
                  value: z.building_part ?? '',
                  onCommit: v => updateZone(i, { building_part: v.trim() || undefined }),
                  placeholder: '—',
                  ariaLabel: 'Building part',
                  className: 'min-w-[56px]',
                })}
              </td>
              <td class=${tdc}>
                ${commitInput({
                  value: z.side ?? '',
                  onCommit: v => updateZone(i, { side: v.trim() || undefined }),
                  placeholder: '—',
                  ariaLabel: 'Side',
                  className: 'min-w-[64px]',
                })}
              </td>
              <td class=${tdc}>
                <select
                  class=${cell}
                  .value=${z.type}
                  @change=${(/** @type {Event} */ e) => updateZone(i, { type: /** @type {Zone['type']} */ (target(e).value) })}
                  aria-label="Type"
                >
                  <option value="OpenSpace" ?selected=${z.type === 'OpenSpace'}>Open space</option>
                  <option value="Bulle/Reunion" ?selected=${z.type === 'Bulle/Reunion'}>Meeting room (not allocated)</option>
                </select>
              </td>
              <td class=${tdc}>
                <select
                  class=${cell}
                  .value=${ib}
                  @change=${(/** @type {Event} */ e) => {
                    const v = /** @type {Zone['ib_level']} */ (target(e).value);
                    updateZone(i, { ib_level: v, security_level: v });
                  }}
                  aria-label="IB"
                >
                  <option value="Standard" ?selected=${ib === 'Standard'}>Standard</option>
                  <option value="High" ?selected=${ib === 'High'}>IB zone</option>
                </select>
              </td>
              <td class=${tdc}>
                ${commitInput({
                  value: joinList(z.ib_allowed_departments),
                  onCommit: v => updateZone(i, { ib_allowed_departments: parseStringList(v) }),
                  placeholder: 'everyone',
                  ariaLabel: 'IB allowed departments',
                  className: 'min-w-[140px]',
                })}
              </td>
              <td class=${tdc}>
                ${numberInput({
                  value: z.surbooking_factor,
                  step: 0.05,
                  placeholder: `global ×${parameters.overbooking}`,
                  onChange: v => updateZone(i, { surbooking_factor: v && v > 0 ? v : undefined }),
                  ariaLabel: 'Overbooking override',
                })}
              </td>
              <td class="${tdc} text-center">
                <input
                  type="checkbox"
                  .checked=${Boolean(z.is_dedicated)}
                  @change=${(/** @type {Event} */ e) => updateZone(i, { is_dedicated: target(e).checked })}
                  class="accent-[var(--color-primary)] cursor-pointer"
                  aria-label="Dedicated"
                />
              </td>
              <td class="${tdc} text-center">
                <input
                  type="checkbox"
                  .checked=${Boolean(z.is_excluded)}
                  @change=${(/** @type {Event} */ e) => updateZone(i, { is_excluded: target(e).checked })}
                  class="accent-[var(--color-primary)] cursor-pointer"
                  aria-label="Excluded"
                />
              </td>
              <td class=${tdc}>${removeButton(() => removeZone(i), `zone ${z.zone_id}`)}</td>
            </tr>`;
          })}
        </tbody>
      </table>
      ${addButton('Add zone', addZone)}`;

    const teamsTab = () => html`<table class="w-full text-left border-collapse text-xs">
        <thead>
          <tr>
            <th class=${th}>Department</th>
            <th class=${th} title="Leave empty for a department without sub-departments">Sub-department</th>
            <th class=${th}>Headcount</th>
            <th class=${th} title="Observed presence rate. Empty = 1 − global absenteeism.">Observed presence</th>
            <th class=${th} title="Headcount × presence">Expected on site</th>
            <th class=${th}>Business family</th>
            <th class="${th} text-center" title="Union sub-departments never share a floor with another union sub-department">Union</th>
            <th class=${th} title="Overrides the business family's move resistance">Move resistance</th>
            <th class=${th} title="Zone the sub-department sits in today">Current zone</th>
            <th class=${th} title="Compulsory zones on every on-site day. Empty = department rule; NONE = no mandatory assignment.">Mandatory zones</th>
            <th class=${th} title='Compulsory floor ("Building · Floor"). Overrides the department rule.'>Mandatory floor</th>
            <th class=${th}></th>
          </tr>
        </thead>
        <tbody>
          ${data.teams.map((t, i) => {
            const rate = presenceRate(t, parameters.absenteeism);
            const rule = data.departments.find(d => normalizeName(d.department) === normalizeName(t.department));
            const family = t.business_family ?? '';
            const current = t.previous_zone_id ?? '';
            return html`<tr class="border-b border-[var(--color-outline-variant)]">
              <td class=${tdc}>
                ${commitInput({
                  value: t.department ?? '',
                  onCommit: v => updateTeam(i, { department: v }),
                  ariaLabel: 'Department',
                  className: !t.department ? errCell : '',
                })}
              </td>
              <td class=${tdc}>
                ${commitInput({ value: t.sub_department ?? '', onCommit: v => updateTeam(i, { sub_department: v }), placeholder: '—', ariaLabel: 'Sub-department' })}
              </td>
              <td class=${tdc}>
                ${numberInput({
                  value: t.headcount_theoretical,
                  onChange: v => updateTeam(i, { headcount_theoretical: v ?? 0 }),
                  error: !(t.headcount_theoretical > 0),
                  ariaLabel: 'Headcount',
                })}
              </td>
              <td class=${tdc}>
                <div class="flex items-center gap-1">
                  ${numberInput({
                    value: t.presence_ratio_history === undefined ? undefined : Math.round(t.presence_ratio_history * 1000) / 10,
                    placeholder: `${Math.round((1 - parameters.absenteeism) * 100)}`,
                    onChange: v => updateTeam(i, { presence_ratio_history: v === undefined ? undefined : Math.min(1, Math.max(0, v / 100)) }),
                    ariaLabel: 'Observed presence (%)',
                  })}
                  <span class="text-[var(--color-on-surface-variant)]">%</span>
                </div>
              </td>
              <td class="${tdc} font-mono text-[var(--color-on-surface-variant)]" title=${`${t.headcount_theoretical} × ${Math.round(rate * 100)}%`}>${expectedOnSite(
                t,
                parameters.absenteeism,
              )}</td>
              <td class=${tdc}>
                <select
                  class=${cell}
                  .value=${family}
                  @change=${(/** @type {Event} */ e) =>
                    updateTeam(i, { business_family: /** @type {Team['business_family']} */ (target(e).value || undefined) })}
                  aria-label="Business family"
                >
                  <option value="" ?selected=${family === ''}>${rule?.business_family ? `(department: ${rule.business_family})` : '(none)'}</option>
                  ${options(BUSINESS_FAMILIES, family)}
                </select>
              </td>
              <td class="${tdc} text-center">
                <input
                  type="checkbox"
                  .checked=${Boolean(t.is_union)}
                  @change=${(/** @type {Event} */ e) => updateTeam(i, { is_union: target(e).checked })}
                  class="accent-[var(--color-primary)] cursor-pointer"
                  aria-label="Union"
                />
              </td>
              <td class=${tdc}>
                ${numberInput({
                  value: t.spatial_mobility_tolerance,
                  step: 0.1,
                  placeholder: String(parameters.familyRigidity[t.business_family ?? rule?.business_family ?? 'None']),
                  onChange: v => updateTeam(i, { spatial_mobility_tolerance: v }),
                  ariaLabel: 'Move resistance',
                })}
              </td>
              <td class=${tdc}>
                <select
                  class=${cell}
                  .value=${current}
                  @change=${(/** @type {Event} */ e) => updateTeam(i, { previous_zone_id: target(e).value || undefined })}
                  aria-label="Current zone"
                >
                  <option value="" ?selected=${current === ''}>(unknown)</option>
                  ${options(zoneIds, current)}
                </select>
              </td>
              <td class=${tdc}>
                ${commitInput({
                  value: joinList(t.mandatory_zones),
                  onCommit: v => updateTeam(i, { mandatory_zones: parseStringList(v) }),
                  placeholder: rule?.mandatory_zones?.length ? `(dept: ${joinList(rule.mandatory_zones)})` : '—',
                  ariaLabel: 'Mandatory zones',
                  className: 'min-w-[140px]',
                })}
              </td>
              <td class=${tdc}>
                ${commitInput({
                  value: t.mandatory_floor ?? '',
                  onCommit: v => updateTeam(i, { mandatory_floor: v.trim() || undefined }),
                  placeholder: rule?.mandatory_floor ? `(dept: ${rule.mandatory_floor})` : '—',
                  ariaLabel: 'Mandatory floor',
                  className: 'min-w-[110px]',
                })}
              </td>
              <td class=${tdc}>${removeButton(() => removeTeam(i), t.team_id)}</td>
            </tr>`;
          })}
        </tbody>
      </table>
      ${addButton('Add department / sub-department', addTeam)}`;

    const constraintsTab = () => html`<table class="w-full text-left border-collapse text-xs">
      <thead>
        <tr>
          <th class=${th}>Department / Sub-department</th>
          <th class=${th} title="Must be placed in an IB zone">Requires IB</th>
          <th class=${th}>Mandatory days</th>
          <th class=${th}>Preferred days</th>
          <th class=${th}>Preferred zones</th>
          <th class=${th} title="Sub-departments or whole departments to be on site with, on the same floor (first = strongest)">Co-presence</th>
          <th class=${th} title="Sub-departments or departments never sharing a zone with this sub-department">IB exclusions</th>
        </tr>
      </thead>
      <tbody>
        ${data.teams.map(t => {
          const c = constraintOf(t.team_id);
          const deptIb = data.departments.some(d => d.requires_ib && normalizeName(d.department) === normalizeName(t.department));
          return html`<tr class="border-b border-[var(--color-outline-variant)]">
            <td class="${tdc} font-medium whitespace-nowrap">${t.team_id}</td>
            <td class="${tdc} text-center">
              <input
                type="checkbox"
                .checked=${deptIb || Boolean(c.requires_ib ?? c.requires_security)}
                ?disabled=${deptIb}
                title=${ifDefined(deptIb ? 'Required by the department rule (applies to all sub-departments)' : undefined)}
                @change=${(/** @type {Event} */ e) =>
                  updateConstraint(t.team_id, { requires_ib: target(e).checked, requires_security: target(e).checked })}
                class="accent-[var(--color-primary)] cursor-pointer disabled:cursor-not-allowed"
                aria-label="Requires IB"
              />
              ${deptIb ? html`<span class="block text-[9px] text-[var(--color-on-surface-variant)]">dept. rule</span>` : nothing}
            </td>
            <td class=${tdc}>
              ${commitInput({
                value: joinList(c.mandatory_days),
                onCommit: v => updateConstraint(t.team_id, { mandatory_days: dayParser.parseDaysList(v) }),
                placeholder: 'Mon, Thu',
                ariaLabel: 'Mandatory days',
                className: 'min-w-[120px]',
              })}
            </td>
            <td class=${tdc}>
              ${commitInput({
                value: joinList(c.preferred_days),
                onCommit: v => updateConstraint(t.team_id, { preferred_days: dayParser.parseDaysList(v) }),
                placeholder: 'Tue',
                ariaLabel: 'Preferred days',
                className: 'min-w-[120px]',
              })}
            </td>
            <td class=${tdc}>
              ${commitInput({
                value: joinList(c.preferred_zones),
                onCommit: v => updateConstraint(t.team_id, { preferred_zones: parseStringList(v) }),
                ariaLabel: 'Preferred zones',
                className: 'min-w-[140px]',
              })}
            </td>
            <td class=${tdc}>
              ${commitInput({
                value: joinList(c.affinity_teams),
                onCommit: v => updateConstraint(t.team_id, { affinity_teams: parseStringList(v) }),
                placeholder: 'Department or Department / Sub-department',
                ariaLabel: 'Co-presence',
                className: 'min-w-[180px]',
              })}
            </td>
            <td class=${tdc}>
              ${commitInput({
                value: joinList(c.information_barrier_teams),
                onCommit: v => updateConstraint(t.team_id, { information_barrier_teams: parseStringList(v) }),
                ariaLabel: 'IB exclusions',
                className: 'min-w-[140px]',
              })}
            </td>
          </tr>`;
        })}
      </tbody>
    </table>`;

    const departmentsTab = () => html`<p class="px-4 pt-3 text-[11px] text-[var(--color-on-surface-variant)]">Rules set once per department and inherited by all its sub-departments. A sub-department's own mandatory zones / floor override the department rule ("NONE" opts out). "Requires IB" applies to every sub-department and cannot be overridden.</p>
      <table class="w-full text-left border-collapse text-xs">
        <thead>
          <tr>
            <th class=${th}>Department</th>
            <th class=${th}>Mandatory zones</th>
            <th class=${th}>Mandatory floor</th>
            <th class=${th} title="Departments or sub-departments never sharing a zone with this department">IB exclusions</th>
            <th class="${th} text-center" title="All sub-departments must be placed in an IB zone (no override)">Requires IB</th>
            <th class=${th}>Business family</th>
            <th class=${th}></th>
          </tr>
        </thead>
        <tbody>
          ${data.departments.map((d, i) => {
            const family = d.business_family ?? '';
            return html`<tr class="border-b border-[var(--color-outline-variant)]">
              <td class=${tdc}>
                <select class=${cell} .value=${d.department} @change=${(/** @type {Event} */ e) => updateRule(i, { department: target(e).value })} aria-label="Department">
                  ${options([...new Set([d.department, ...departmentsInUse])], d.department)}
                </select>
              </td>
              <td class=${tdc}>
                ${commitInput({
                  value: joinList(d.mandatory_zones),
                  onCommit: v => updateRule(i, { mandatory_zones: parseStringList(v) }),
                  ariaLabel: 'Mandatory zones',
                  className: 'min-w-[140px]',
                })}
              </td>
              <td class=${tdc}>
                ${commitInput({
                  value: d.mandatory_floor ?? '',
                  onCommit: v => updateRule(i, { mandatory_floor: v.trim() || undefined }),
                  placeholder: 'Building · Floor',
                  ariaLabel: 'Mandatory floor',
                })}
              </td>
              <td class=${tdc}>
                ${commitInput({
                  value: joinList(d.information_barrier_departments),
                  onCommit: v => updateRule(i, { information_barrier_departments: parseStringList(v) }),
                  ariaLabel: 'IB exclusions',
                  className: 'min-w-[140px]',
                })}
              </td>
              <td class="${tdc} text-center">
                <input
                  type="checkbox"
                  .checked=${Boolean(d.requires_ib)}
                  @change=${(/** @type {Event} */ e) => updateRule(i, { requires_ib: target(e).checked || undefined })}
                  class="accent-[var(--color-primary)] cursor-pointer"
                  aria-label="Requires IB (department)"
                />
              </td>
              <td class=${tdc}>
                <select
                  class=${cell}
                  .value=${family}
                  @change=${(/** @type {Event} */ e) =>
                    updateRule(i, { business_family: /** @type {DepartmentRule['business_family']} */ (target(e).value || undefined) })}
                  aria-label="Business family"
                >
                  <option value="" ?selected=${family === ''}>(none)</option>
                  ${options(BUSINESS_FAMILIES, family)}
                </select>
              </td>
              <td class=${tdc}>${removeButton(() => removeRule(i), `rule for ${d.department}`)}</td>
            </tr>`;
          })}
          ${data.departments.length === 0
            ? html`<tr>
                <td colspan="7" class="py-4 px-3 text-center text-[var(--color-on-surface-variant)]">No department rule yet.</td>
              </tr>`
            : nothing}
        </tbody>
      </table>
      ${addButton('Add department rule', addRule)}`;

    return html`<div class="bg-[var(--color-surface)] border border-[var(--color-outline-variant)] mt-4" id="data-editor">
      <div class="flex flex-wrap items-end justify-between gap-2 px-4 pt-3 border-b border-[var(--color-outline-variant)] bg-[var(--color-surface-low)]">
        <div class="flex flex-wrap gap-5">
          ${tabs.map(
            t => html`<button
              class="text-xs font-semibold uppercase tracking-wider pb-3 border-b-2 transition-colors ${tab === t.key
                ? 'text-[var(--color-primary)] border-[var(--color-primary)]'
                : 'text-[var(--color-on-surface-variant)] border-transparent hover:text-[var(--color-on-surface)]'}"
              @click=${() => this.onTabChange(t.key)}
            >
              ${t.label} (${t.count})
            </button>`,
          )}
        </div>
        <div class="mb-2 flex items-center gap-2">
          ${onShowRawFiles
            ? html`<button
                type="button"
                @click=${() => onShowRawFiles()}
                ?disabled=${rawFileCount === 0}
                class="text-xs px-2.5 py-1 rounded-xs border border-[var(--color-outline-variant)] bg-[var(--color-surface)] hover:border-[var(--color-primary)] inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                id="btn-raw-files"
                title=${rawFileCount ? 'Look at the uploaded documents as they are' : 'No document uploaded'}
              >
                ${icon(FileSearch, 'w-3.5 h-3.5 text-[var(--color-primary)]')} Raw input files (${rawFileCount})
              </button>`
            : nothing}
          <button
            type="button"
            @click=${() => this.onExport()}
            class="text-xs px-2.5 py-1 rounded-xs border border-[var(--color-outline-variant)] bg-[var(--color-surface)] hover:border-[var(--color-primary)] inline-flex items-center gap-1.5"
            id="btn-export-input"
            title="Download the input data in the import template format (.xlsx)"
          >
            ${icon(Download, 'w-3.5 h-3.5 text-[var(--color-primary)]')} Export input (.xlsx)
          </button>
        </div>
      </div>

      <div class="overflow-x-auto max-h-[28rem] overflow-y-auto">
        ${tab === 'zones' ? zonesTab() : nothing} ${tab === 'teams' ? teamsTab() : nothing} ${tab === 'constraints' ? constraintsTab() : nothing}
        ${tab === 'departments' ? departmentsTab() : nothing}
      </div>
    </div>`;
  }
}
define('ing-data-editor', DataEditor);
