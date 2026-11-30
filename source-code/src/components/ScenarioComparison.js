/**
 * Side-by-side comparison of all scenario runs: compliance rates, analysis indicators and the
 * parameters each run used. The best value of each row is marked.
 */
/** @import { ScenarioMetrics, ScenarioKpis, ScenarioRun } from '../types' */
import { html, nothing } from 'lit';
import { ifDefined } from 'lit/directives/if-defined.js';
import { styleMap } from 'lit/directives/style-map.js';
import { CheckCircle2 } from '../ui/icon-data.js';
import { AppElement, define } from '../ui/app-element.js';
import { icon } from '../ui/icons.js';

/**
 * @typedef {Object} Row
 * @property {string} label
 * @property {string} [hint]
 * @property {(r: ScenarioRun) => number} get
 * @property {(v: number) => string} format
 * @property {'higher' | 'lower' | 'none'} better
 * @property {boolean} [bar]
 */

const percent = (/** @type {number} */ v) => `${Math.round(v)}%`;
const int = (/** @type {number} */ v) => String(Math.round(v));
/** @param {keyof ScenarioMetrics} key */
const m = key => (/** @type {ScenarioRun} */ r) => Number(r.result.metrics[key] ?? 0);
/** @param {keyof ScenarioKpis} key */
const k = key => (/** @type {ScenarioRun} */ r) => Number(r.result.analytics.kpis[key] ?? 0);

/** @type {{ title: string; rows: Row[] }[]} */
const GROUPS = [
  {
    title: 'Warnings',
    rows: [
      { label: 'Critical warnings', hint: 'IB rules, mandatory assignments, union floors', get: k('criticalWarnings'), format: int, better: 'lower' },
      { label: 'IB requirement not met (sub-department days)', hint: 'Requested days of sub-departments requiring IB that could not be placed in an IB zone', get: k('ibUnmetDays'), format: int, better: 'lower' },
    ],
  },
  {
    title: 'Compliance (share respected)',
    rows: [
      { label: 'Information barrier', get: m('ibCompliance'), format: percent, better: 'higher', bar: true },
      { label: 'Mandatory assignments', hint: 'Sub-department days placed in their compulsory zone / floor', get: m('mandatoryAssignmentCompliance'), format: percent, better: 'higher', bar: true },
      { label: 'Mandatory days', get: m('mandatoryDaysCompliance'), format: percent, better: 'higher', bar: true },
      { label: 'Preferred days', get: m('preferredDaysCompliance'), format: percent, better: 'higher', bar: true },
      { label: 'Preferred zones', get: m('preferredZonesCompliance'), format: percent, better: 'higher', bar: true },
      { label: 'Co-presence', get: m('coPresenceCompliance'), format: percent, better: 'higher', bar: true },
      { label: 'Same floor as co-presence partners', get: m('sameFloorCompliance'), format: percent, better: 'higher', bar: true },
      { label: 'Close to co-presence partners', hint: 'Same building part and side when defined, otherwise same floor', get: m('closeProximityCompliance'), format: percent, better: 'higher', bar: true },
      { label: 'Sub-departments of a department on the same floor', get: m('departmentSameFloorCompliance'), format: percent, better: 'higher', bar: true },
      { label: 'Same zone all week', get: m('stabilityCompliance'), format: percent, better: 'higher', bar: true },
      { label: 'Stay where they sit today', get: m('churnVsPreviousCompliance'), format: percent, better: 'higher', bar: true },
    ],
  },
  {
    title: 'Indicators',
    rows: [
      { label: 'Peak building occupancy', get: r => r.result.analytics.kpis.peakBuildingOccupancy * 100, format: percent, better: 'none' },
      { label: 'Days with insufficient capacity', get: k('daysWithGap'), format: int, better: 'lower' },
      { label: 'Denied presence days', get: k('deniedDays'), format: int, better: 'lower' },
      { label: 'Daily occupancy spread (largest building gap)', hint: 'Busiest minus quietest day occupancy, worst building', get: r => r.result.analytics.kpis.maxDailySpread * 100, format: percent, better: 'lower' },
      { label: 'Sub-departments changing zone during the week', get: k('unitsChangingZones'), format: int, better: 'lower' },
      { label: 'Sub-departments moving floors', get: k('unitsMovingFloors'), format: int, better: 'lower' },
      { label: 'Floor changes (total)', get: k('totalFloorChanges'), format: int, better: 'lower' },
      { label: 'Co-presence not fully met (pairs)', get: k('coPresenceIssues'), format: int, better: 'lower' },
      { label: 'Not on same floor (pairs)', get: k('sameFloorIssues'), format: int, better: 'lower' },
      { label: 'Same floor, other building part / side (pairs)', get: k('proximityIssues'), format: int, better: 'lower' },
      { label: 'Sub-departments moved vs today', get: k('unitsMovedVsToday'), format: int, better: 'lower' },
      { label: 'Over-used floor-days', get: k('overUsedFloorDays'), format: int, better: 'lower' },
      { label: 'Crowded zone-days (≥ 90% of seats)', get: k('crowdedZoneDays'), format: int, better: 'lower' },
      { label: 'Zone-days over capacity (> 100% of seats)', hint: 'Only possible with overbooking; for the utopia, where requests exceed the seats', get: r => r.result.analytics.kpis.overCapacityZoneDays ?? 0, format: int, better: 'lower' },
      { label: 'Uneven zone occupancy', hint: 'Average gap between zone occupancy rates on a day (standard deviation); lower = zones filled more evenly', get: r => (r.result.analytics.kpis.zoneOccupancyUnevenness ?? 0) * 100, format: percent, better: 'lower' },
      { label: 'Total penalty', hint: 'Sum of weighted penalties (lower is better; only comparable between scenarios with similar weights)', get: m('totalPenalty'), format: int, better: 'none' },
    ],
  },
  {
    title: 'Parameters used',
    rows: [
      { label: 'Absenteeism', get: r => r.parameters.absenteeism * 100, format: percent, better: 'none' },
      { label: 'Overbooking', get: r => r.parameters.overbooking, format: v => `×${v}`, better: 'none' },
    ],
  },
];

export class ScenarioComparison extends AppElement {
  static properties = {
    runs: { attribute: false },
    reference: { attribute: false },
    selectedId: { attribute: false },
    onSelect: { attribute: false },
  };

  constructor() {
    super();
    /** @type {ScenarioRun[]} */
    this.runs = [];
    /** Utopia: shown first as a reference, never counted as the best value of a row. @type {ScenarioRun | undefined} */
    this.reference = undefined;
    /** @type {string | undefined} */
    this.selectedId = undefined;
    /** @type {((id: string) => void) | undefined} */
    this.onSelect = undefined;
  }

  render() {
    const scenarioRuns = this.runs ?? [];
    if (scenarioRuns.length === 0) return nothing;
    const reference = this.reference;
    const selectedId = this.selectedId;
    const runs = reference ? [reference, ...scenarioRuns] : scenarioRuns;
    const isRef = (/** @type {ScenarioRun} */ r) => r.source === 'utopia';
    const refCell = 'bg-[var(--color-surface-low)] italic';
    return html`
      <div class="overflow-x-auto" id="scenario-comparison">
        <table class="w-full text-xs border-collapse">
          <thead>
            <tr class="bg-[var(--color-surface-low)]">
              <th class="p-2.5 text-left font-semibold text-[var(--color-on-surface-variant)] border-b border-[var(--color-outline-variant)] min-w-[180px]">Scenario</th>
              ${runs.map(
                r => html`
                  <th
                    class="p-2.5 text-left border-b border-l border-[var(--color-outline-variant)] min-w-[120px] align-bottom ${selectedId === r.id
                      ? 'border-t-2 border-t-[var(--color-primary)]'
                      : ''} ${isRef(r) ? refCell : ''}"
                  >
                    <button
                      type="button"
                      @click=${() => this.onSelect?.(r.id)}
                      class="font-semibold text-[var(--color-on-surface)] hover:text-[var(--color-primary)] text-left"
                      title="Show this scenario's analysis"
                    >${r.name}</button>${isRef(r)
                      ? html`<span class="block text-[10px] font-normal not-italic text-[var(--color-on-surface-variant)]" title=${ifDefined(r.description)}
                          >reference: all requests granted, capacity ignored</span
                        >`
                      : nothing}${r.source === 'imported'
                      ? html`<span class="block text-[10px] font-normal text-[var(--color-on-surface-variant)] truncate" title=${ifDefined(r.sourceFile)}>uploaded</span>`
                      : nothing}${!isRef(r) && r.result.analytics.kpis.criticalWarnings > 0
                      ? html`<span class="block text-[10px] font-semibold" style="color: var(--status-error-text)"
                          >⚠ ${r.result.analytics.kpis.criticalWarnings} critical warning(s)</span
                        >`
                      : nothing}
                  </th>
                `,
              )}
            </tr>
          </thead>
          <tbody>
            ${GROUPS.map(
              g => html`
                <tr>
                  <td colspan=${runs.length + 1} class="pt-4 pb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-on-surface-variant)]">${g.title}</td>
                </tr>
                ${g.rows.map(row => {
                  const values = runs.map(row.get);
                  const compared = runs.filter(r => !isRef(r)).map(row.get);
                  const best =
                    row.better === 'none' || new Set(compared).size <= 1
                      ? undefined
                      : row.better === 'higher'
                        ? Math.max(...compared)
                        : Math.min(...compared);
                  return html`
                    <tr class="border-b border-[var(--color-outline-variant)]">
                      <td class="p-2.5 text-[var(--color-on-surface)]" title=${ifDefined(row.hint)}>${row.label}</td>
                      ${runs.map((r, i) => {
                        const v = values[i];
                        const isBest = !isRef(r) && best !== undefined && v === best;
                        return html`
                          <td class="p-2.5 border-l border-[var(--color-outline-variant)] ${isBest ? 'font-semibold' : ''} ${isRef(r) ? refCell : ''}">
                            <div class="flex items-center gap-1.5 font-mono">
                              <span>${row.format(v)}</span>
                              ${isBest ? icon(CheckCircle2, 'w-3.5 h-3.5', { style: { color: 'var(--status-good)' }, label: 'best' }) : nothing}
                            </div>
                            ${row.bar
                              ? html`<div class="h-1 mt-1 bg-[var(--color-surface-high)] rounded-full overflow-hidden" aria-hidden="true">
                                  <div class="h-full rounded-full" style=${styleMap({ width: `${Math.max(0, Math.min(100, v))}%`, backgroundColor: 'var(--chart-1)' })}></div>
                                </div>`
                              : nothing}
                          </td>
                        `;
                      })}
                    </tr>
                  `;
                })}
              `,
            )}
          </tbody>
        </table>
        <p class="text-[11px] text-[var(--color-on-surface-variant)] mt-2 flex items-center gap-1">
          ${icon(CheckCircle2, 'w-3 h-3', { style: { color: 'var(--status-good)' } })} best value of the row among the scenarios (the utopia is a reference: every request
          granted, capacity ignored). Click a name to open its analysis.
        </p>
      </div>
    `;
  }
}

define('ing-scenario-comparison', ScenarioComparison);
