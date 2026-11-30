/**
 * Scenario analysis: the visualizations requested for one scenario.
 *  - Building occupancy per weekday
 *  - Capacity gaps and days with insufficient capacity
 *  - Under- and over-used floors
 *  - Department × floor allocation
 *  - Sub-departments changing zone / moving floors during the week, and number of floor changes
 *  - Co-presence not fully met
 *  - Co-presence partners not on the same floor (or not in the same building part / side)
 */
/** @import { InputData, ScenarioRun, ScenarioWarning } from '../types' */
/** @import { TemplateResult } from 'lit' */
import { html, nothing } from 'lit';
import { ifDefined } from 'lit/directives/if-defined.js';
import { styleMap } from 'lit/directives/style-map.js';
import { AlertOctagon, AlertTriangle, ArrowDownCircle, ArrowUpCircle, BarChart3, CheckCircle2, Table2 } from '../ui/icon-data.js';
import { DAYS_OF_WEEK } from '../types.js';
import { OVER_USED_ABOVE, UNDER_USED_BELOW } from '../engine/analytics.js';
import { floorLabel, isAllocatable } from '../engine/model.js';
import { AppElement, define } from '../ui/app-element.js';
import { icon } from '../ui/icons.js';
import '../ui/charts.js';

/** @type {string[]} */
const DAYS = [...DAYS_OF_WEEK];
/** @type {Record<string, string>} */
const SHORT = { Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri' };
const SERIES = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)'];
const pct = (/** @type {number} */ r) => `${Math.round(r * 100)}%`;

const th = 'py-2 px-2.5 border-b border-[var(--color-outline-variant)] font-medium text-[var(--color-on-surface-variant)] text-left';
const td = 'py-1.5 px-2.5 border-b border-[var(--color-outline-variant)] align-top';

/**
 * One analysis section with an optional chart / table toggle (the view is kept per section).
 * Properties: sectionId, heading, description, chart (template, optional), table (template),
 * defaultView ('chart' | 'table').
 */
class AnalysisSection extends AppElement {
  static properties = {
    sectionId: { attribute: false },
    heading: { attribute: false },
    description: { attribute: false },
    chart: { attribute: false },
    table: { attribute: false },
    defaultView: { attribute: false },
    _view: { state: true },
  };

  constructor() {
    super();
    /** @type {string} */
    this.sectionId = '';
    /** @type {string} */
    this.heading = '';
    /** @type {string} */
    this.description = '';
    /** @type {unknown} */
    this.chart = undefined;
    /** @type {unknown} */
    this.table = undefined;
    /** @type {'chart' | 'table'} */
    this.defaultView = 'chart';
    /** @type {'chart' | 'table' | null} */
    this._view = null;
  }

  willUpdate() {
    // Initial view, chosen once on first render.
    if (this._view === null) this._view = this.chart ? this.defaultView : 'table';
  }

  render() {
    const view = this._view;
    const btn = (/** @type {'chart' | 'table'} */ v) =>
      `p-1.5 ${view === v ? 'bg-[var(--color-surface-high)] text-[var(--color-primary)]' : 'text-[var(--color-on-surface-variant)]'}`;
    return html`<section id=${this.sectionId} class="border border-[var(--color-outline-variant)] rounded-sm p-4 bg-[var(--color-surface)]">
      <div class="flex items-start justify-between gap-3 mb-3">
        <div>
          <h4 class="text-xs font-semibold uppercase tracking-wider text-[var(--color-on-surface)]">${this.heading}</h4>
          <p class="text-[11px] text-[var(--color-on-surface-variant)] mt-0.5 leading-snug">${this.description}</p>
        </div>
        ${this.chart && this.table
          ? html`<div class="inline-flex border border-[var(--color-outline-variant)] rounded-xs shrink-0" role="group" aria-label=${`${this.heading} view`}>
              <button type="button" @click=${() => (this._view = 'chart')} aria-pressed=${String(view === 'chart')} class=${btn('chart')} title="Chart">
                ${icon(BarChart3, 'w-3.5 h-3.5')}
              </button>
              <button type="button" @click=${() => (this._view = 'table')} aria-pressed=${String(view === 'table')} class=${btn('table')} title="Table">
                ${icon(Table2, 'w-3.5 h-3.5')}
              </button>
            </div>`
          : nothing}
      </div>
      ${view === 'chart' && this.chart ? this.chart : this.table}
    </section>`;
  }
}
define('ing-analysis-section', AnalysisSection);

/** Explicit scenario warnings (critical first). Compact = one line per warning, for scenario cards. */
export class ScenarioWarnings extends AppElement {
  static properties = {
    warnings: { attribute: false },
    compact: { attribute: false },
  };

  constructor() {
    super();
    /** @type {ScenarioWarning[]} */
    this.warnings = [];
    /** @type {boolean} */
    this.compact = false;
  }

  render() {
    const warnings = this.warnings;
    if (!warnings || warnings.length === 0) return nothing;
    const compact = this.compact;
    const sorted = [...warnings].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'critical' ? -1 : 1));
    return html`<ul class=${`flex flex-col gap-1.5 ${compact ? 'mt-3' : ''}`} aria-label="Scenario warnings" data-testid="scenario-warnings">
      ${sorted.map(w => {
        const critical = w.severity === 'critical';
        return html`<li
          class="flex items-start gap-2 text-xs p-2 rounded-xs border"
          style=${styleMap({
            borderColor: critical ? 'var(--status-error-border)' : 'var(--status-warn-border)',
            backgroundColor: critical ? 'var(--status-error-bg)' : 'var(--status-warn-bg)',
            color: critical ? 'var(--status-error-text)' : 'var(--status-warn-text)',
          })}
        >
          ${critical ? icon(AlertOctagon, 'w-3.5 h-3.5 shrink-0 mt-0.5') : icon(AlertTriangle, 'w-3.5 h-3.5 shrink-0 mt-0.5')}
          <span class=${compact ? 'line-clamp-3' : ''}><span class="font-semibold">${critical ? 'Critical: ' : 'Warning: '}</span>${w.message}</span>
        </li>`;
      })}
    </ul>`;
  }
}
define('ing-scenario-warnings', ScenarioWarnings);

/** @param {string} text */
const allGood = text => html`<div class="flex items-center gap-2 text-xs text-[var(--color-on-surface-variant)] p-3 bg-[var(--color-surface-low)] rounded-xs">
  ${icon(CheckCircle2, 'w-4 h-4 shrink-0', { style: { color: 'var(--status-good)' } })}
  <span>${text}</span>
</div>`;

/**
 * @param {string} label
 * @param {string | number} value
 * @param {string} [hint]
 */
const kpi = (label, value, hint) => html`<div class="p-2.5 rounded-xs border border-[var(--color-outline-variant)] bg-[var(--color-surface-low)]" title=${ifDefined(hint)}>
  <div class="text-[10px] uppercase font-medium text-[var(--color-on-surface-variant)] leading-tight">${label}</div>
  <div class="text-lg font-semibold text-[var(--color-on-surface)] mt-0.5 font-mono">${value}</div>
</div>`;

/** @param {number} rate */
const seqStep = rate => (rate < 0.25 ? 1 : rate < 0.5 ? 2 : rate < 0.75 ? 3 : rate <= 0.9 ? 4 : 5);
/** @param {number} rate */
const seqColor = rate => (rate <= 0 ? 'transparent' : `var(--chart-seq-${seqStep(rate)})`);
/** @param {number} rate */
const seqText = rate => `var(--chart-seq-text-${seqStep(rate)})`;

const dash = html`<span class="text-[var(--color-on-surface-variant)]">–</span>`;

/** Scenario analysis (element `ing-scenario-analysis`). Properties: run, inputData. */
export class ScenarioAnalysis extends AppElement {
  static properties = {
    run: { attribute: false },
    inputData: { attribute: false },
  };

  constructor() {
    super();
    /** @type {ScenarioRun | null} */
    this.run = null;
    /** @type {InputData | null} */
    this.inputData = null;
  }

  render() {
    const run = this.run;
    const inputData = this.inputData;
    if (!run || !inputData) return nothing;
    const a = run.result.analytics;
    const k = a.kpis;

    // Building occupancy (chart rows: one per day, one key per building)
    const buildings = [...new Set(a.buildingOccupancy.map(b => b.building))];
    /** @type {Map<string, number>} */
    const seatsByBuilding = new Map();
    for (const b of a.buildingOccupancy) seatsByBuilding.set(b.building, b.seats);
    const charted = [...buildings].sort((x, y) => (seatsByBuilding.get(y) ?? 0) - (seatsByBuilding.get(x) ?? 0)).slice(0, 4);
    const occupancyRows = DAYS.map(day => {
      /** @type {Record<string, any>} */
      const row = { day: SHORT[day] };
      for (const b of buildings) {
        const cell = a.buildingOccupancy.find(o => o.building === b && o.day === day);
        row[b] = cell ? Math.round(cell.rate * 1000) / 10 : 0;
      }
      return row;
    });
    const yMax = Math.max(100, ...a.buildingOccupancy.map(b => Math.ceil((b.rate * 100) / 10) * 10));

    const balanceTable = html`<div class="mt-3">
      <div class="text-[10px] uppercase font-semibold tracking-wider text-[var(--color-on-surface-variant)] mb-1">Balance across the week</div>
      <table class="w-full text-xs">
        <thead>
          <tr>
            <th class=${th}>Building</th>
            <th class=${th}>Busiest day</th>
            <th class=${th}>Quietest day</th>
            <th class=${`${th} text-right`}>Spread</th>
            <th class=${`${th} text-right`} title="Standard deviation of the daily occupancy rates">Std. dev.</th>
          </tr>
        </thead>
        <tbody>
          ${a.dayBalance.map(
            b => html`<tr>
              <td class=${`${td} font-medium`}>${b.building}</td>
              <td class=${td}>${b.busiestDay} (${pct(b.maxRate)})</td>
              <td class=${td}>${b.quietestDay} (${pct(b.minRate)})</td>
              <td class=${`${td} text-right font-mono`}>${pct(b.spread)}</td>
              <td class=${`${td} text-right font-mono`}>${pct(b.stdDev)}</td>
            </tr>`,
          )}
        </tbody>
      </table>
    </div>`;

    // Floors
    const floors = [...new Set(a.floorUtilization.map(f => f.floor))];

    // Department × floor (people-days)
    const deptOf = new Map(inputData.teams.map(t => [t.team_id, t.department || t.team_id]));
    const zoneFloor = new Map(inputData.zones.filter(isAllocatable).map(z => [z.zone_id, floorLabel(z)]));
    /** @type {Map<string, Map<string, number>>} */
    const deptFloor = new Map();
    for (const as of run.result.assignments) {
      const dept = deptOf.get(as.team_id) ?? as.team_id;
      const fl = zoneFloor.get(as.zone_id) ?? as.zone_id;
      if (!deptFloor.has(dept)) deptFloor.set(dept, new Map());
      const row = /** @type {Map<string, number>} */ (deptFloor.get(dept));
      row.set(fl, (row.get(fl) ?? 0) + (run.volumes[as.team_id] ?? 0));
    }
    const deptFloors = floors.filter(f => [...deptFloor.values()].some(r => r.has(f)));

    const movers = a.floorMoves.filter(m => m.distinctFloors > 1);
    const changeRows = a.floorMoves.filter(m => m.floorChanges > 0).map(m => ({ unit: m.team_id, changes: m.floorChanges }));

    // ---- Building occupancy
    const occupancyTable = html`<div class="overflow-x-auto">
      <table class="w-full text-xs">
        <thead>
          <tr>
            <th class=${th}>Building</th>
            <th class=${th}>Seats</th>
            ${DAYS.map(d => html`<th class=${`${th} text-right`}>${SHORT[d]}</th>`)}
          </tr>
        </thead>
        <tbody>
          ${buildings.map(
            b => html`<tr>
              <td class=${`${td} font-medium`}>${b}</td>
              <td class=${`${td} font-mono`}>${seatsByBuilding.get(b)}</td>
              ${DAYS.map(d => {
                const c = /** @type {NonNullable<typeof a.buildingOccupancy[number]>} */ (a.buildingOccupancy.find(o => o.building === b && o.day === d));
                return html`<td class=${`${td} text-right font-mono`}>${pct(c.rate)} <span class="text-[var(--color-on-surface-variant)]">(${c.occupied})</span></td>`;
              })}
            </tr>`,
          )}
        </tbody>
      </table>
      ${balanceTable}
    </div>`;
    const occupancyChart = html`<div class="h-64">
        <ing-line-chart
          .data=${occupancyRows}
          .xKey=${'day'}
          .series=${charted.map((b, i) => ({ key: b, color: SERIES[i] }))}
          .yMax=${yMax}
          .unit=${'%'}
          .referenceY=${100}
          .legend=${charted.length > 1}
        ></ing-line-chart>
      </div>
      ${buildings.length > charted.length
        ? html`<p class="text-[11px] text-[var(--color-on-surface-variant)] mt-2">The chart shows the ${charted.length} largest buildings; switch to the table for all ${buildings.length}.</p>`
        : nothing}
      ${balanceTable}`;

    // ---- Capacity gaps
    const gapsTable =
      a.capacityGaps.length === 0
        ? allGood('Every requested presence day was placed.')
        : html`<div class="overflow-x-auto">
            <table class="w-full text-xs">
              <thead>
                <tr>
                  <th class=${th}>Day</th>
                  <th class=${`${th} text-right`}>Requested</th>
                  <th class=${`${th} text-right`}>Bookable seats</th>
                  <th class=${`${th} text-right`}>Shortfall</th>
                  <th class=${th}>Sub-departments denied</th>
                </tr>
              </thead>
              <tbody>
                ${a.capacityGaps.map(
                  g => html`<tr>
                    <td class=${`${td} font-medium`}><span class="inline-flex items-center gap-1.5">${g.insufficient
                        ? icon(AlertTriangle, 'w-3.5 h-3.5', { style: { color: 'var(--status-critical)' }, label: 'Insufficient capacity' })
                        : icon(CheckCircle2, 'w-3.5 h-3.5', { style: { color: 'var(--status-good)' }, label: 'Optional days only' })}${g.day}</span><span class="block text-[10px] text-[var(--color-on-surface-variant)]">${g.insufficient ? 'Insufficient capacity' : 'Optional days denied'}</span></td>
                    <td class=${`${td} text-right font-mono`}>${g.requested}</td>
                    <td class=${`${td} text-right font-mono`}>${g.bookableSeats}</td>
                    <td class=${`${td} text-right font-mono`}>${g.shortfall}</td>
                    <td class=${td}>${g.unplacedUnits.map(
                      u => html`<span class=${`inline-block mr-2 ${g.unplacedMandatory.includes(u) ? 'font-semibold' : 'text-[var(--color-on-surface-variant)]'}`}>${u}${g.unplacedMandatory.includes(u) ? ' (mandatory)' : ''}</span>`,
                    )}</td>
                  </tr>`,
                )}
              </tbody>
            </table>
          </div>`;

    // ---- Floor utilization
    const utilTable = html`<div class="overflow-x-auto">
      <table class="w-full text-xs border-separate" style=${styleMap({ borderSpacing: '2px' })}>
        <thead>
          <tr>
            <th class=${th}>Floor</th>
            ${DAYS.map(d => html`<th class=${`${th} text-center`}>${SHORT[d]}</th>`)}
          </tr>
        </thead>
        <tbody>
          ${floors.map(
            fl => html`<tr>
              <td class="py-1.5 px-2.5 font-medium whitespace-nowrap">${fl}</td>
              ${DAYS.map(d => {
                const c = /** @type {NonNullable<typeof a.floorUtilization[number]>} */ (a.floorUtilization.find(f => f.floor === fl && f.day === d));
                return html`<td
                  class="py-1.5 px-2 text-center font-mono rounded-xs"
                  style=${styleMap({ backgroundColor: seqColor(c.rate), color: c.rate > 0 ? seqText(c.rate) : 'var(--color-on-surface-variant)' })}
                  title=${`${fl} · ${d}: ${c.occupied} / ${c.seats} seats (${pct(c.rate)}) – ${c.status}`}
                ><span class="inline-flex items-center gap-1">${c.status === 'over' ? icon(ArrowUpCircle, 'w-3 h-3', { label: 'over-used' }) : nothing}${c.status === 'under'
                    ? icon(ArrowDownCircle, 'w-3 h-3 opacity-70', { label: 'under-used' })
                    : nothing}${pct(c.rate)}</span></td>`;
              })}
            </tr>`,
          )}
        </tbody>
      </table>
      <div class="flex flex-wrap gap-3 mt-2 text-[11px] text-[var(--color-on-surface-variant)]">
        <span class="inline-flex items-center gap-1">${icon(ArrowUpCircle, 'w-3 h-3')} Over-used (&gt;${pct(OVER_USED_ABOVE)})</span>
        <span class="inline-flex items-center gap-1">${icon(ArrowDownCircle, 'w-3 h-3')} Under-used (&lt;${pct(UNDER_USED_BELOW)})</span>
        <span class="inline-flex items-center gap-1">Darker → fuller${[0.1, 0.4, 0.6, 0.8, 0.95].map(
            r => html`<span class="inline-block w-3 h-3 rounded-xs border border-[var(--color-outline-variant)]" style=${styleMap({ backgroundColor: seqColor(r) })}></span>`,
          )}</span>
        <span>${k.overUsedFloorDays} over-used and ${k.underUsedFloorDays} under-used floor-days</span>
      </div>
    </div>`;

    // ---- Department × floor
    const deptTable =
      deptFloor.size === 0
        ? allGood('No allocation.')
        : html`<div class="overflow-x-auto">
            <table class="w-full text-xs">
              <thead>
                <tr>
                  <th class=${th}>Department</th>
                  ${deptFloors.map(f => html`<th class=${`${th} text-right whitespace-nowrap`}>${f}</th>`)}
                  <th class=${`${th} text-right`}>Floors used</th>
                </tr>
              </thead>
              <tbody>
                ${[...deptFloor.entries()]
                  .sort(([x], [y]) => x.localeCompare(y))
                  .map(
                    ([dept, row]) => html`<tr>
                      <td class=${`${td} font-medium`}>${dept}</td>
                      ${deptFloors.map(
                        f => html`<td class=${`${td} text-right font-mono ${row.get(f) ? '' : 'text-[var(--color-on-surface-variant)]'}`}>${row.get(f) ?? '–'}</td>`,
                      )}
                      <td class=${`${td} text-right font-mono`}>${row.size}</td>
                    </tr>`,
                  )}
              </tbody>
            </table>
          </div>`;

    // ---- Zone moves / floor moves
    const zoneTable =
      a.zoneMoves.length === 0
        ? allGood('Every sub-department keeps the same zone all week.')
        : html`<div class="overflow-x-auto">
            <table class="w-full text-xs">
              <thead>
                <tr>
                  <th class=${th}>Sub-department</th>
                  ${DAYS.map(d => html`<th class=${th}>${SHORT[d]}</th>`)}
                  <th class=${`${th} text-right`}>Zones</th>
                </tr>
              </thead>
              <tbody>
                ${a.zoneMoves.map(
                  m => html`<tr>
                    <td class=${`${td} font-medium`}>${m.team_id}</td>
                    ${DAYS.map(d => html`<td class=${`${td} whitespace-nowrap`}>${m.zonesByDay[d] ?? dash}</td>`)}
                    <td class=${`${td} text-right font-mono`}>${m.distinctZones}</td>
                  </tr>`,
                )}
              </tbody>
            </table>
          </div>`;
    const moversTable =
      movers.length === 0
        ? allGood('Every sub-department stays on one floor all week.')
        : html`<div class="overflow-x-auto">
            <table class="w-full text-xs">
              <thead>
                <tr>
                  <th class=${th}>Sub-department</th>
                  ${DAYS.map(d => html`<th class=${th}>${SHORT[d]}</th>`)}
                  <th class=${`${th} text-right`}>Floors</th>
                </tr>
              </thead>
              <tbody>
                ${movers.map(
                  m => html`<tr>
                    <td class=${`${td} font-medium`}>${m.team_id}</td>
                    ${DAYS.map(d => html`<td class=${`${td} whitespace-nowrap`}>${m.floorsByDay[d] ?? dash}</td>`)}
                    <td class=${`${td} text-right font-mono`}>${m.distinctFloors}</td>
                  </tr>`,
                )}
              </tbody>
            </table>
          </div>`;

    // ---- Floor changes
    const changesTable =
      changeRows.length === 0
        ? allGood('No floor change during the week.')
        : html`<table class="w-full text-xs">
            <thead>
              <tr>
                <th class=${th}>Sub-department</th>
                <th class=${`${th} text-right`}>Floor changes</th>
              </tr>
            </thead>
            <tbody>
              ${changeRows.map(
                r => html`<tr>
                  <td class=${td}>${r.unit}</td>
                  <td class=${`${td} text-right font-mono`}>${r.changes}</td>
                </tr>`,
              )}
            </tbody>
          </table>`;
    const changesChart =
      changeRows.length === 0
        ? allGood('No floor change during the week.')
        : html`<div style=${styleMap({ height: `${Math.max(80, changeRows.length * 28 + 30)}px` })}>
            <ing-bar-chart .data=${changeRows} .categoryKey=${'unit'} .valueKey=${'changes'} .name=${'Floor changes'}></ing-bar-chart>
          </div>`;

    // ---- Co-presence
    const copresenceTable =
      a.coPresenceIssues.length === 0
        ? allGood('All co-presence partners share their common days.')
        : html`<div class="overflow-x-auto">
            <table class="w-full text-xs">
              <thead>
                <tr>
                  <th class=${th}>Sub-department</th>
                  <th class=${th}>Co-presence partner</th>
                  <th class=${th}>Common requested days</th>
                  <th class=${th}>Shared</th>
                  <th class=${th}>Missing</th>
                </tr>
              </thead>
              <tbody>
                ${a.coPresenceIssues.map(
                  c => html`<tr>
                    <td class=${`${td} font-medium`}>${c.team_id}</td>
                    <td class=${td}>${c.partner_id}</td>
                    <td class=${td}>${c.requiredDays.length
                      ? c.requiredDays.map(d => SHORT[d]).join(', ')
                      : html`<span class="text-[var(--color-on-surface-variant)]">none in common</span>`}</td>
                    <td class=${td}>${c.metDays.map(d => SHORT[d]).join(', ') || '–'}</td>
                    <td class=${`${td} font-semibold`}>${c.missingDays.map(d => SHORT[d]).join(', ') || '–'}</td>
                  </tr>`,
                )}
              </tbody>
            </table>
          </div>`;
    const sameFloorTable =
      a.sameFloorIssues.length === 0
        ? allGood('Co-presence partners are on the same floor whenever they share a day.')
        : html`<div class="overflow-x-auto">
            <table class="w-full text-xs">
              <thead>
                <tr>
                  <th class=${th}>Sub-department</th>
                  <th class=${th}>Co-presence partner</th>
                  <th class=${th}>Days on different floors</th>
                </tr>
              </thead>
              <tbody>
                ${a.sameFloorIssues.map(
                  s => html`<tr>
                    <td class=${`${td} font-medium`}>${s.team_id}</td>
                    <td class=${td}>${s.partner_id}</td>
                    <td class=${td}>${s.differentFloorDays.map(
                      x => html`<span class="block"><span class="font-semibold">${SHORT[x.day]}</span>: ${x.floor} ↔ ${x.partnerFloor}</span>`,
                    )}<span class="text-[10px] text-[var(--color-on-surface-variant)]">${s.differentFloorDays.length} of ${s.sharedDays.length} shared day(s)</span></td>
                  </tr>`,
                )}
              </tbody>
            </table>
          </div>`;
    const proximityTable =
      a.proximityIssues.length === 0
        ? allGood('Co-presence partners on the same floor are also in the same building part and side.')
        : html`<div class="overflow-x-auto">
            <table class="w-full text-xs">
              <thead>
                <tr>
                  <th class=${th}>Sub-department</th>
                  <th class=${th}>Co-presence partner</th>
                  <th class=${th}>Days and locations</th>
                </tr>
              </thead>
              <tbody>
                ${a.proximityIssues.map(
                  p => html`<tr>
                    <td class=${`${td} font-medium`}>${p.team_id}</td>
                    <td class=${td}>${p.partner_id}</td>
                    <td class=${td}>${p.days.map(
                      x => html`<span class="block"><span class="font-semibold">${SHORT[x.day]}</span>: ${x.location} ↔ ${x.partnerLocation}</span>`,
                    )}</td>
                  </tr>`,
                )}
              </tbody>
            </table>
          </div>`;

    /**
     * @param {string} id
     * @param {string} title
     * @param {string} description
     * @param {unknown} table
     * @param {unknown} [chart]
     */
    const section = (id, title, description, table, chart) =>
      html`<ing-analysis-section .sectionId=${id} .heading=${title} .description=${description} .table=${table} .chart=${chart}></ing-analysis-section>`;

    return html`<div class="flex flex-col gap-4" id="scenario-analysis">
      <ing-scenario-warnings .warnings=${a.warnings}></ing-scenario-warnings>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
        ${kpi('Peak building occupancy', pct(k.peakBuildingOccupancy), 'Highest share of available seats used in a building on one day')}
        ${kpi('Days with insufficient capacity', k.daysWithGap, 'Days with a seat shortfall or a mandatory day that could not be placed')}
        ${kpi('Sub-departments moving floors', k.unitsMovingFloors, 'Sub-departments on more than one floor during the week')}
        ${kpi('Floor changes (total)', k.totalFloorChanges)}
        ${kpi('Co-presence not fully met', k.coPresenceIssues, 'Co-presence pairs missing at least one shared day')}
        ${kpi('Not on same floor', k.sameFloorIssues, 'Co-presence pairs on different floors on a shared day')}
        ${kpi('Sub-departments changing zone', k.unitsChangingZones, 'Sub-departments whose allocated zone changes during the week')}
        ${kpi('Daily occupancy spread', pct(k.maxDailySpread), 'Largest gap, over buildings, between the busiest and the quietest day')}
        ${kpi('Sub-departments moved vs today', k.unitsMovedVsToday)}
        ${kpi('Denied presence days', k.deniedDays)}
      </div>

      ${section(
        'viz-building-occupancy',
        'Building occupancy per weekday',
        'Share of available seats used in each building (meeting rooms excluded). Above 100% means overbooking is used.',
        occupancyTable,
        occupancyChart,
      )}
      ${section(
        'viz-capacity-gaps',
        'Capacity gaps',
        'Days where requested presence exceeds bookable seats, or where sub-departments could not be placed. Denied mandatory days indicate insufficient capacity.',
        gapsTable,
      )}
      ${section(
        'viz-floor-utilization',
        'Under- and over-used floors',
        `Share of available seats used per floor and day. Under-used below ${pct(UNDER_USED_BELOW)}, over-used above ${pct(OVER_USED_ABOVE)}.`,
        utilTable,
      )}
      ${section(
        'viz-department-floor',
        'Department × floor',
        'People-days allocated per department and floor over the week (sub-departments are allocated to zones and reported by department).',
        deptTable,
      )}
      ${section(
        'viz-zone-moves',
        'Sub-departments changing zone during the week',
        'Sub-departments whose allocated zone is not the same on all their on-site days.',
        zoneTable,
      )}
      ${section(
        'viz-floor-moves',
        'Sub-departments moving floors during the week',
        'Sub-departments placed on more than one floor across their on-site days.',
        moversTable,
      )}
      ${section('viz-floor-changes', 'Number of floor changes per sub-department', 'Floor changes between consecutive on-site days.', changesTable, changesChart)}
      ${section('viz-copresence', 'Co-presence not fully met', 'Co-presence pairs that do not share all the days they both request.', copresenceTable)}
      ${section('viz-same-floor', 'Co-presence partners not on the same floor', 'Co-presence pairs on site the same day but on different floors.', sameFloorTable)}
      ${section(
        'viz-proximity',
        'Same floor, but not the same building part or side',
        'Co-presence partners on site the same day and on the same floor, but in a different building part (e.g. MX1 / MX2) or on a different side (Egmont / Trône). Only zones with a building part and side are concerned.',
        proximityTable,
      )}
    </div>`;
  }
}
define('ing-scenario-analysis', ScenarioAnalysis);
