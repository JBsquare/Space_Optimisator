/** @import { InputData, SolveResult, HeatmapViewMode, HeatmapData, Zone } from '../types' */
import { html, nothing, render } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
import { Sparkles, Layers, Info, Compass, Users, AlertTriangle, AlertCircle, CheckCircle2, X, SlidersHorizontal } from '../ui/icon-data.js';
import { AppElement, define } from '../ui/app-element.js';
import { icon } from '../ui/icons.js';
import { DAYS_OF_WEEK, getHeatmapForView, computeHeatmapSummary, findRun, heatmapZones } from '../utils/heatmapHelper.js';

/**
 * "Scenario A – Presence days" -> "Scenario A" in the compact switch.
 * @param {string} name
 */
const shortName = name => {
  const uploaded = /\(uploaded\)\s*$/i.test(name);
  const base = name.split(/\s[–—-]\s/)[0] || name;
  return uploaded && !/\(uploaded\)/i.test(base) ? `${base} (uploaded)` : base;
};

/**
 * Heatmap of zone occupancy per day (utopia wish-list or a scenario), with a floating details card
 * for the clicked cell.
 */
export class HeatmapView extends AppElement {
  static properties = {
    inputData: { attribute: false },
    resultData: { attribute: false },
    currentMode: { attribute: false },
    onModeChange: { attribute: false },
    onSelectScenario: { attribute: false },
    containerClass: { attribute: false },
    selectedCell: { state: true },
    cardPos: { state: true },
  };

  constructor() {
    super();
    /** @type {InputData} */
    this.inputData = /** @type {any} */ (null);
    /** @type {SolveResult} */
    this.resultData = /** @type {any} */ (null);
    /** @type {HeatmapViewMode} */
    this.currentMode = 'utopia';
    /** @type {(mode: HeatmapViewMode) => void} */
    this.onModeChange = () => {};
    /** @type {((scenarioId: string) => void) | undefined} */
    this.onSelectScenario = undefined;
    /** Extra classes of the root container. */
    this.containerClass = '';
    /** @type {{ day: string; zoneId: string } | null} */
    this.selectedCell = null;
    /** @type {{ top: number; left: number } | null} */
    this.cardPos = null;
    /** @type {HTMLElement | null} cell the card is anchored to */
    this.anchor = null;
    /** @type {HTMLDivElement | null} body container of the floating card */
    this.portal = null;
    this.onKey = (/** @type {KeyboardEvent} */ e) => {
      if (e.key === 'Escape') this.selectedCell = null;
    };
    this.onDown = (/** @type {MouseEvent} */ e) => {
      const t = /** @type {Node} */ (e.target);
      if (this.card()?.contains(t) || this.anchor?.contains(t)) return;
      if (/** @type {HTMLElement} */ (t).closest?.('[data-heat-cell]')) return; // another cell: handled by its click
      this.selectedCell = null;
    };
    this.onMove = () => this.positionCard();
    this.listening = false;
  }

  /** @returns {HTMLElement | null} */
  card() {
    return /** @type {HTMLElement | null} */ (this.portal?.querySelector('#cell-inspector-card') ?? null);
  }

  positionCard() {
    const anchor = this.anchor;
    const card = this.card();
    if (!anchor || !card) return;
    const a = anchor.getBoundingClientRect();
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const margin = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // Right of the cell when there is room, otherwise left of it; vertically aligned with the cell
    let left = a.right + margin;
    if (left + w > vw - margin) left = a.left - w - margin;
    left = Math.max(margin, Math.min(left, vw - w - margin));
    let top = a.top;
    top = Math.max(margin, Math.min(top, vh - h - margin));
    this.cardPos = { top, left };
  }

  /** @param {boolean} on */
  listen(on) {
    if (on === this.listening) return;
    this.listening = on;
    const m = on ? 'addEventListener' : 'removeEventListener';
    window[m]('keydown', /** @type {any} */ (this.onKey));
    window[m]('mousedown', /** @type {any} */ (this.onDown));
    window[m]('resize', this.onMove);
    window[m]('scroll', this.onMove, true);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.listen(false);
    this.closePortal();
  }

  closePortal() {
    if (this.portal) {
      render(nothing, this.portal);
      this.portal.remove();
      this.portal = null;
    }
  }

  /** @param {Map<string, unknown>} changed */
  updated(changed) {
    const tpl = this.renderCard();
    if (tpl === nothing) {
      this.closePortal();
    } else {
      if (!this.portal) {
        this.portal = document.createElement('div');
        this.portal.style.display = 'contents';
        document.body.appendChild(this.portal);
      }
      render(tpl, this.portal);
    }
    this.listen(Boolean(this.selectedCell));
    if (changed.has('selectedCell') || changed.has('currentMode')) {
      if (this.selectedCell) this.positionCard();
      else if (this.cardPos) this.cardPos = null;
    }
  }

  meta() {
    const activeRun = this.currentMode === 'utopia' ? undefined : findRun(this.resultData, this.currentMode);
    return {
      activeRun,
      currentMeta: activeRun
        ? {
            label: activeRun.name,
            tag: `Absenteeism ${Math.round(activeRun.parameters.absenteeism * 100)}% · overbooking ×${activeRun.parameters.overbooking}`,
            icon: Compass,
            desc: activeRun.description || 'Allocated occupancy of this scenario.',
          }
        : {
            label: 'Utopia',
            tag: 'Theoretical wish-list',
            icon: Sparkles,
            desc: 'Every requested day granted, capacity ignored: each sub-department in its compulsory zones, else its preferred zones, else where it sits today (sub-departments without any location are spread over all zones).',
          },
    };
  }

  /** @param {string} teamId */
  volumeOf(teamId) {
    const { activeRun } = this.meta();
    const volumes = activeRun?.volumes ?? this.resultData.scenarios[0]?.volumes ?? {};
    return volumes[teamId] ?? this.inputData.teams.find(t => t.team_id === teamId)?.effective_volume;
  }

  /** The floating details card of the selected cell (rendered into document.body). */
  renderCard() {
    const selectedCell = this.selectedCell;
    if (!selectedCell || !this.resultData || !this.inputData) return nothing;
    const currentMode = this.currentMode;
    const activeHeatmap = getHeatmapForView(currentMode, this.resultData);
    const utopiaHeatmap = getHeatmapForView('utopia', this.resultData);
    const zones = heatmapZones(activeHeatmap, this.inputData.zones);
    const { currentMeta } = this.meta();
    const cardPos = this.cardPos;

    const cell = activeHeatmap[selectedCell.day]?.[selectedCell.zoneId];
    const utopiaCell = utopiaHeatmap[selectedCell.day]?.[selectedCell.zoneId];
    const zone = zones.find(z => z.zone_id === selectedCell.zoneId);
    if (!cell || !zone) return nothing;

    const ratio = cell.capacity > 0 ? cell.demand / cell.capacity : 0;
    const pct = Math.round(ratio * 100);

    // Sub-departments counted in this cell
    const isUtopia = currentMode === 'utopia';
    const dayCells = activeHeatmap[selectedCell.day] ?? {};
    const fmt = (/** @type {number} */ n) => (Math.round(n * 10) / 10).toLocaleString('en');
    const rows = cell.teams
      .map(teamId => {
        const share = cell.shares?.[teamId] ?? this.volumeOf(teamId) ?? 0;
        const total = this.volumeOf(teamId) ?? share;
        const spread = isUtopia ? Object.values(dayCells).filter(c => c.teams.includes(teamId)).length : 1;
        return { teamId, share, total, spread, basis: cell.basis?.[teamId] };
      })
      .sort((x, y) => y.share - x.share || x.teamId.localeCompare(y.teamId));
    const allZones = Object.keys(dayCells).length;

    return html`
      <div
        id="cell-inspector-card"
        role="dialog"
        aria-label=${`${selectedCell.zoneId} on ${selectedCell.day}`}
        class="fixed z-[90] w-[min(440px,calc(100vw-16px))] max-h-[min(70vh,560px)] overflow-y-auto p-3.5 rounded-sm border border-[var(--color-primary)] bg-[var(--color-surface)] text-xs shadow-2xl"
        style=${styleMap({ top: `${cardPos?.top ?? -9999}px`, left: `${cardPos?.left ?? -9999}px`, visibility: cardPos ? 'visible' : 'hidden' })}
      >
        <div class="flex items-start justify-between gap-2 border-b border-[var(--color-outline-variant)] pb-2 mb-2.5">
          <div class="flex items-center gap-2">
            <span class="px-1.5 py-0.5 text-[10px] font-bold uppercase rounded-xs bg-[var(--color-surface-high)] text-[var(--color-primary)]">${selectedCell.day}</span>
            <span class="font-semibold text-sm text-[var(--color-on-surface)]">${selectedCell.zoneId}</span>
            <span class="text-[10px] text-[var(--color-on-surface-variant)]">(${zone.capacity_max} available seats)</span>
          </div>
          <button
            type="button"
            @click=${() => (this.selectedCell = null)}
            class="p-1 text-[var(--color-on-surface-variant)] hover:text-[var(--color-on-surface)]"
            title="Close Inspector"
          >
            ${icon(X, 'w-3.5 h-3.5')}
          </button>
        </div>

        <div class="grid grid-cols-1 gap-2 mb-3">
          <div class="p-2 rounded-xs border border-[var(--color-outline-variant)] bg-[var(--color-surface)]">
            <div class="text-[10px] text-[var(--color-on-surface-variant)] uppercase">Current View (${currentMeta.label})</div>
            <div class="text-sm font-semibold text-[var(--color-on-surface)] mt-0.5">${Math.round(cell.demand * 10) / 10} / ${cell.capacity} people (${pct}%)</div>
          </div>

          ${currentMode !== 'utopia' && utopiaCell
            ? html`<div class="p-2 rounded-xs border border-[var(--color-outline-variant)] bg-[var(--color-surface)]">
                <div class="text-[10px] text-[var(--color-on-surface-variant)] uppercase">Utopia Wish-List Comparison</div>
                <div class="text-sm font-semibold text-[var(--color-on-surface)] mt-0.5">${Math.round(utopiaCell.demand * 10) / 10} people requested <span
                    class="text-xs ${cell.demand < utopiaCell.demand ? 'text-amber-500' : cell.demand > utopiaCell.demand ? 'text-blue-400' : 'text-emerald-500'}"
                    >(Delta: ${Math.round((cell.demand - utopiaCell.demand) * 10) / 10})</span
                  ></div>
              </div>`
            : nothing}

          <div class="p-2 rounded-xs border border-[var(--color-outline-variant)] bg-[var(--color-surface)]">
            <div class="text-[10px] text-[var(--color-on-surface-variant)] uppercase">Status</div>
            <div class="text-sm font-semibold mt-0.5 flex items-center gap-1.5">
              ${ratio > 1.0
                ? html`${icon(AlertCircle, 'w-3.5 h-3.5 text-red-500')}<span class="text-red-500">Over-Capacity</span>`
                : ratio > 0.9
                  ? html`${icon(AlertTriangle, 'w-3.5 h-3.5 text-amber-500')}<span class="text-amber-500">Bottleneck (&gt;90%)</span>`
                  : html`${icon(CheckCircle2, 'w-3.5 h-3.5 text-emerald-500')}<span class="text-emerald-500">Nominal Occupancy</span>`}
            </div>
          </div>
        </div>

        <div>
          <div class="text-[10px] uppercase font-semibold text-[var(--color-on-surface-variant)] mb-1.5 flex items-center gap-1.5">
            ${icon(Users, 'w-3 h-3 text-[var(--color-primary)]')}
            <span>${isUtopia ? `Requested here on ${selectedCell.day} (${rows.length})` : `Sub-departments placed here on ${selectedCell.day} (${rows.length})`}</span>
          </div>
          ${isUtopia && rows.length > 0
            ? html`<p class="text-[11px] text-[var(--color-on-surface-variant)] mb-2 leading-snug">
                The utopia grants every requested day, ignoring capacity: each sub-department sits where it asked to (its compulsory zones, else its preferred zones,
                else where it sits today). Sub-departments without any known location are spread over all ${allZones} zones.
              </p>`
            : nothing}
          ${rows.length === 0
            ? html`<p class="text-xs text-[var(--color-on-surface-variant)] italic">
                ${isUtopia ? 'No sub-department requests this zone on this day.' : 'No sub-department placed in this zone on this day.'}
              </p>`
            : html`<div class="grid grid-cols-1 gap-1.5">
                ${rows.map(
                  r => html`
                    <div class="flex items-center justify-between gap-2 p-2 rounded-xs border border-[var(--color-outline-variant)] bg-[var(--color-surface)]">
                      <span class="min-w-0"
                        ><span class="block font-medium text-[var(--color-on-surface)] truncate">${r.teamId}</span>${isUtopia
                          ? html`<span class="block text-[10px] text-[var(--color-on-surface-variant)]"
                              >${r.basis === 'current'
                                ? 'where it sits today'
                                : r.basis === 'compulsory'
                                  ? r.spread > 1
                                    ? `shared over its ${r.spread} compulsory zones`
                                    : 'its compulsory zone'
                                  : r.basis === 'preferred'
                                    ? r.spread > 1
                                      ? `shared over its ${r.spread} preferred zones`
                                      : 'its preferred zone'
                                    : `no location known: spread over all ${allZones} zones`}</span
                            >`
                          : nothing}</span
                      >
                      <span class="text-[10px] font-mono px-1.5 py-0.5 rounded-xs bg-[var(--color-surface-high)] text-[var(--color-on-surface)] font-semibold shrink-0"
                        >${isUtopia ? `${fmt(r.share)} of ${fmt(r.total)} people` : `${fmt(r.share)} people expected`}</span
                      >
                    </div>
                  `,
                )}
              </div>`}
        </div>
      </div>
    `;
  }

  render() {
    if (!this.resultData || !this.inputData) return nothing;
    const { resultData, inputData, currentMode, onModeChange, onSelectScenario } = this;
    const selectedCell = this.selectedCell;
    const activeHeatmap = getHeatmapForView(currentMode, resultData);
    const zones = heatmapZones(activeHeatmap, inputData.zones);
    const summary = computeHeatmapSummary(activeHeatmap, zones);
    const { currentMeta } = this.meta();

    return html`
      <div class="flex flex-col gap-5 ${this.containerClass}" id="heatmap-view-container">
        <div class="flex flex-col gap-3 pb-3 border-b border-[var(--color-outline-variant)]">
          <div>
            <div class="flex items-center gap-2">
              ${icon(Layers, 'w-4 h-4 text-[var(--color-primary)]')}
              <span class="text-xs font-semibold uppercase tracking-wider text-[var(--color-on-surface)]">Heatmap Dataset Switch</span>
            </div>
            <p class="text-xs text-[var(--color-on-surface-variant)] mt-0.5">Switch between unconstrained theoretical demand (Utopia) and optimized allocations.</p>
          </div>

          <div
            id="heatmap-scenario-switch"
            role="tablist"
            aria-label="Heatmap scenario switcher"
            class="flex flex-wrap self-start p-1 rounded-sm border border-[var(--color-outline-variant)] bg-[var(--color-surface-low)] shrink-0"
          >
            <button
              id="tab-utopia"
              role="tab"
              aria-selected=${currentMode === 'utopia' ? 'true' : 'false'}
              aria-controls="heatmap-table"
              @click=${() => {
                onModeChange('utopia');
                this.selectedCell = null;
              }}
              class="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-xs font-medium transition-all cursor-pointer select-none ${currentMode === 'utopia'
                ? 'bg-[var(--color-surface)] text-[var(--color-primary)] shadow-xs font-semibold border border-[var(--color-primary)]'
                : 'text-[var(--color-on-surface-variant)] hover:text-[var(--color-on-surface)] hover:bg-[var(--color-surface-high)] border border-transparent'}"
            >
              ${icon(Sparkles, 'w-3.5 h-3.5')}
              <span>Utopia</span>
            </button>

            ${resultData.scenarios.map(
              run => html`
                <button
                  id=${`tab-scenario-${run.id}`}
                  role="tab"
                  aria-selected=${currentMode === run.id ? 'true' : 'false'}
                  aria-controls="heatmap-table"
                  @click=${() => {
                    onModeChange(run.id);
                    this.selectedCell = null;
                    if (onSelectScenario) onSelectScenario(run.id);
                  }}
                  title=${run.name}
                  class="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-xs font-medium transition-all cursor-pointer select-none max-w-[160px] ${currentMode === run.id
                    ? 'bg-[var(--color-surface)] text-[var(--color-on-surface)] shadow-xs font-semibold border border-[var(--color-primary)]'
                    : 'text-[var(--color-on-surface-variant)] hover:text-[var(--color-on-surface)] hover:bg-[var(--color-surface-high)] border border-transparent'}"
                >
                  ${icon(Compass, 'w-3.5 h-3.5 shrink-0')}
                  <span class="truncate">${shortName(run.name)}</span>
                </button>
              `,
            )}
          </div>
        </div>

        <div
          class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3 rounded-xs border border-[var(--color-outline-variant)] bg-[var(--color-surface-low)]"
        >
          <div class="flex items-center gap-2.5">
            ${icon(currentMeta.icon, 'w-4 h-4 text-[var(--color-primary)] shrink-0')}
            <div>
              <div class="flex items-center gap-2">
                <span class="font-semibold text-xs text-[var(--color-on-surface)]">${currentMeta.label}</span>
                <span
                  class="text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded-xs border border-[var(--color-outline-variant)] bg-[var(--color-surface)] text-[var(--color-primary)]"
                  >${currentMeta.tag}</span
                >
              </div>
              <p class="text-xs text-[var(--color-on-surface-variant)] mt-0.5">${currentMeta.desc}</p>
            </div>
          </div>

          ${currentMode !== 'utopia' && onSelectScenario
            ? html`<button
                type="button"
                @click=${() => onSelectScenario(currentMode)}
                class="text-xs text-[var(--color-primary)] hover:underline flex items-center gap-1 shrink-0 font-medium"
              >
                ${icon(SlidersHorizontal, 'w-3 h-3')}
                <span>View Concessions</span>
              </button>`
            : nothing}
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div class="p-2.5 rounded-xs border border-[var(--color-outline-variant)] bg-[var(--color-surface)]">
            <div class="text-[10px] text-[var(--color-on-surface-variant)] uppercase font-medium">${currentMode === 'utopia' ? 'Requested Demand' : 'Assigned Volume'}</div>
            <div class="text-base font-semibold text-[var(--color-on-surface)] mt-0.5">${summary.totalDemand} <span class="text-xs font-normal text-[var(--color-on-surface-variant)]"
                >/ ${summary.totalCapacity}</span
              ></div>
          </div>

          <div class="p-2.5 rounded-xs border border-[var(--color-outline-variant)] bg-[var(--color-surface)]">
            <div class="text-[10px] text-[var(--color-on-surface-variant)] uppercase font-medium">Occupancy Rate</div>
            <div class="text-base font-semibold text-[var(--color-on-surface)] mt-0.5">${summary.occupancyRate}%</div>
          </div>

          <div class="p-2.5 rounded-xs border border-[var(--color-outline-variant)] bg-[var(--color-surface)]">
            <div class="text-[10px] text-[var(--color-on-surface-variant)] uppercase font-medium">Peak Zone</div>
            <div
              class="text-base font-semibold mt-0.5 ${summary.peakOccupancyRate > 100
                ? 'text-red-500'
                : summary.peakOccupancyRate > 90
                  ? 'text-[var(--color-primary)]'
                  : 'text-[var(--color-on-surface)]'}"
            >${summary.peakOccupancyRate}%</div>
          </div>

          <div class="p-2.5 rounded-xs border border-[var(--color-outline-variant)] bg-[var(--color-surface)]">
            <div class="text-[10px] text-[var(--color-on-surface-variant)] uppercase font-medium">Hotspots (&gt;90%)</div>
            <div class="flex items-center gap-1.5 mt-0.5">
              <span class="text-base font-semibold ${summary.hotspotCount > 0 ? 'text-[var(--color-primary)]' : 'text-emerald-500'}">${summary.hotspotCount}</span>
              ${summary.overCapacityCount > 0
                ? html`<span class="text-[10px] font-semibold px-1 py-0.2 rounded-xs bg-red-500/10 text-red-500 border border-red-500/20"
                    >${summary.overCapacityCount} over cap!</span
                  >`
                : nothing}
            </div>
          </div>
        </div>

        <div class="overflow-x-auto rounded-sm border border-[var(--color-outline-variant)]" id="heatmap-table">
          <table class="w-full text-left border-collapse text-xs">
            <thead>
              <tr class="bg-[var(--color-surface-low)]">
                <th class="py-2.5 px-3 border-b border-[var(--color-outline-variant)] font-medium text-[var(--color-on-surface-variant)]">Zone \\ Day</th>
                ${DAYS_OF_WEEK.map(
                  day => html`<th class="py-2.5 px-3 border-b border-[var(--color-outline-variant)] font-medium text-[var(--color-on-surface-variant)] text-right">${day}</th>`,
                )}
              </tr>
            </thead>
            <tbody>
              ${zones.map(zone => {
                const zoneId = zone.zone_id;
                return html`
                  <tr class="border-b border-[var(--color-outline-variant)] hover:bg-[var(--color-surface-low)] transition-colors">
                    <td class="py-2.5 px-3">
                      <div class="font-semibold text-[var(--color-on-surface)] flex items-center gap-1.5">
                        <span>${zoneId}</span>
                        ${zone.ib_level === 'High' || zone.security_level === 'High'
                          ? html`<span
                              class="px-1 text-[9px] font-bold uppercase rounded-xs bg-purple-500/20 text-purple-400 border border-purple-500/30"
                              title="Information Barrier (IB) Zone - Restricted access"
                              >IB Zone</span
                            >`
                          : nothing}
                      </div>
                      <div class="text-[10px] text-[var(--color-on-surface-variant)]">${zone.capacity_max} available seats${zone.building || zone.floor
                          ? ` · ${[zone.building, zone.floor && `floor ${zone.floor}`, zone.building_part, zone.side].filter(Boolean).join(' · ')}`
                          : ''}</div>
                    </td>
                    ${DAYS_OF_WEEK.map(day => this.renderCell(activeHeatmap, zoneId, day, selectedCell))}
                  </tr>
                `;
              })}
            </tbody>
          </table>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 pt-2 text-[11px] text-[var(--color-on-surface-variant)]">
          <div class="flex flex-wrap items-center gap-3">
            <span class="font-semibold text-[var(--color-on-surface)]">Legend:</span>
            <div class="flex items-center gap-1">
              <span class="w-3 h-3 rounded-xs border border-[var(--color-outline-variant)] bg-[var(--color-surface-low)] inline-block"></span>
              <span>0-60% Light</span>
            </div>
            <div class="flex items-center gap-1">
              <span class="w-3 h-3 rounded-xs border border-[var(--color-outline-variant)] bg-[var(--color-surface-high)] inline-block"></span>
              <span>60-90% Moderate</span>
            </div>
            <div class="flex items-center gap-1">
              <span class="w-3 h-3 rounded-xs border inline-block" style="background-color: var(--status-warn-bg); border-color: var(--status-warn-border)"></span>
              <span class="font-medium text-[var(--color-primary)]">90-100% Bottleneck</span>
            </div>
            <div class="flex items-center gap-1">
              <span class="w-3 h-3 rounded-xs border inline-block" style="background-color: var(--status-error-bg); border-color: var(--status-error-border)"></span>
              <span class="font-medium text-red-500">&gt;100% Over-Capacity</span>
            </div>
          </div>

          <div class="text-[10px] text-[var(--color-on-surface-variant)]">
            Percentages are of available seats. Click a cell to open its details (sub-departments, Utopia delta); Esc or a click outside closes them. Meeting rooms are not shown.
          </div>
        </div>
      </div>
    `;
  }

  /**
   * @param {HeatmapData} activeHeatmap
   * @param {string} zoneId
   * @param {string} day
   * @param {{ day: string; zoneId: string } | null} selectedCell
   */
  renderCell(activeHeatmap, zoneId, day, selectedCell) {
    const currentMode = this.currentMode;
    const cell = activeHeatmap[day]?.[zoneId];
    if (!cell) return html`<td class="py-2.5 px-3 text-right text-[var(--color-on-surface-variant)]">-</td>`;

    const ratio = cell.capacity > 0 ? cell.demand / cell.capacity : 0;
    const pct = Math.round(ratio * 100);
    const isOverCapacity = ratio > 1.0;
    const isHotspot = cell.isHotspot || ratio > 0.9;
    const isSelected = selectedCell?.day === day && selectedCell?.zoneId === zoneId;

    // Dynamic Styling
    let cellBg = 'transparent';
    let cellText = 'var(--color-on-surface)';
    let cellBorder = 'transparent';
    if (isOverCapacity) {
      cellBg = 'var(--status-error-bg)';
      cellText = 'var(--status-error-text)';
      cellBorder = 'var(--status-error-border)';
    } else if (isHotspot) {
      cellBg = 'var(--status-warn-bg)';
      cellText = 'var(--status-warn-text)';
      cellBorder = 'var(--status-warn-border)';
    } else if (ratio > 0.6) {
      cellBg = 'var(--color-surface-high)';
    } else if (ratio > 0) {
      cellBg = 'var(--color-surface-low)';
    }
    const roundedDemand = Math.round(cell.demand * 10) / 10;

    return html`
      <td
        data-heat-cell=""
        @click=${(/** @type {MouseEvent} */ e) => {
          this.anchor = /** @type {HTMLElement} */ (e.currentTarget);
          this.selectedCell = isSelected ? null : { day, zoneId };
        }}
        title=${currentMode === 'utopia'
          ? `${zoneId} on ${day}: share of the requests of ${cell.teams.length} sub-department(s). Click for details.`
          : `${zoneId} on ${day}: ${cell.teams.length} sub-department(s) placed (${cell.teams.join(', ')}). Click for details.`}
        class="py-2 px-3 text-right cursor-pointer transition-all border ${isSelected ? 'ring-2 ring-[var(--color-primary)] font-bold' : 'hover:brightness-95'}"
        style=${styleMap({ backgroundColor: cellBg, color: cellText, borderColor: isSelected ? 'var(--color-primary)' : cellBorder })}
      >
        <div class="font-semibold text-xs leading-none">${cell.demand === 0 ? '0%' : `${pct}%`}</div>
        <div class="text-[10px] opacity-80 mt-1 font-mono">${roundedDemand} / ${cell.capacity}</div>
        ${cell.teams.length > 0
          ? html`<div class="text-[9px] opacity-70 truncate max-w-[90px] ml-auto mt-0.5">
              ${cell.teams.length} ${currentMode === 'utopia' ? `request${cell.teams.length > 1 ? 's' : ''}` : `sub-dept${cell.teams.length > 1 ? 's' : ''}`}
            </div>`
          : nothing}
      </td>
    `;
  }
}

define('ing-heatmap-view', HeatmapView);
