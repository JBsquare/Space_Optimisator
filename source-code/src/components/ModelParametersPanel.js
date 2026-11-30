/**
 * Global model parameters: absenteeism, overbooking and move resistance per business family.
 * Scenarios may override absenteeism and overbooking; units may override their presence rate
 * (observed rate) and their move resistance; zones may override overbooking.
 */
/** @import { InputData, ModelParameters } from '../types' */
import { html, nothing } from 'lit';
import { ChevronDown, ChevronUp, Gauge, RotateCcw } from '../ui/icon-data.js';
import { BUSINESS_FAMILIES } from '../types.js';
import { DEFAULT_MODEL_PARAMETERS, bookableSeats, expectedOnSite, isAllocatable } from '../engine/model.js';
import { AppElement, define } from '../ui/app-element.js';
import { icon } from '../ui/icons.js';

/** @type {(keyof ModelParameters['familyRigidity'])[]} */
const FAMILY_ROWS = [...BUSINESS_FAMILIES, 'None'];

const inputCls =
  'w-20 px-2 py-1 text-right text-xs font-mono font-semibold bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)] rounded-xs focus:border-[var(--color-primary)] focus:outline-none text-[var(--color-on-surface)]';

const inputValue = (/** @type {Event} */ e) => /** @type {HTMLInputElement} */ (e.target).value;

export class ModelParametersPanel extends AppElement {
  static properties = {
    parameters: { attribute: false },
    onChange: { attribute: false },
    data: { attribute: false },
    isOpen: { attribute: false },
    onToggleOpen: { attribute: false },
  };

  constructor() {
    super();
    /** @type {ModelParameters} */
    this.parameters = DEFAULT_MODEL_PARAMETERS;
    /** @type {(p: ModelParameters) => void} */
    this.onChange = () => {};
    /** @type {InputData | null | undefined} */
    this.data = undefined;
    /** @type {boolean} */
    this.isOpen = true;
    /** @type {(() => void) | undefined} */
    this.onToggleOpen = undefined;
  }

  /** @param {Partial<ModelParameters>} patch */
  set(patch) {
    this.onChange({ ...this.parameters, ...patch });
  }

  /**
   * @param {keyof ModelParameters['familyRigidity']} family
   * @param {number} value
   */
  setFamily(family, value) {
    this.set({ familyRigidity: { ...this.parameters.familyRigidity, [family]: Math.max(0, Number.isFinite(value) ? value : 0) } });
  }

  render() {
    const parameters = this.parameters;
    const data = this.data;
    const isOpen = this.isOpen;
    const isDefault =
      parameters.absenteeism === DEFAULT_MODEL_PARAMETERS.absenteeism &&
      parameters.overbooking === DEFAULT_MODEL_PARAMETERS.overbooking &&
      FAMILY_ROWS.every(f => parameters.familyRigidity[f] === DEFAULT_MODEL_PARAMETERS.familyRigidity[f]);

    const zones = data?.zones.filter(isAllocatable) ?? [];
    const seats = zones.reduce((s, z) => s + (Number(z.capacity_max) || 0), 0);
    const bookable = zones.reduce((s, z) => s + bookableSeats(z, parameters.overbooking), 0);
    const expected = data?.teams.reduce((s, t) => s + Math.max(0, expectedOnSite(t, parameters.absenteeism)), 0) ?? 0;
    const observed = data?.teams.filter(t => t.presence_ratio_history !== undefined && t.presence_ratio_history !== null).length ?? 0;

    return html`<div class="border border-[var(--color-outline-variant)] bg-[var(--color-surface)] rounded-sm overflow-hidden" id="model-parameters-panel">
      <div class="p-4 bg-[var(--color-surface-low)] border-b border-[var(--color-outline-variant)] flex items-center justify-between gap-3">
        <div class="flex items-center gap-2.5">
          ${icon(Gauge, 'w-4 h-4 text-[var(--color-primary)]')}
          <div>
            <h3 class="text-xs font-semibold uppercase tracking-wider text-[var(--color-on-surface)] flex items-center gap-2">
              <span>Model parameters</span>
              ${!isDefault
                ? html`<span
                    class="text-[9px] normal-case px-1.5 py-0.2 rounded-xs bg-[var(--status-warn-badge-bg)] text-[var(--status-warn-badge-text)] font-medium border border-[var(--status-warn-border)]"
                    >Custom</span
                  >`
                : nothing}
            </h3>
            <p class="text-[11px] text-[var(--color-on-surface-variant)] mt-0.5">Absenteeism ${Math.round(parameters.absenteeism * 100)}% · overbooking ×${parameters.overbooking} · move resistance per business family</p>
          </div>
        </div>
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            @click=${() => this.onChange({ ...DEFAULT_MODEL_PARAMETERS, familyRigidity: { ...DEFAULT_MODEL_PARAMETERS.familyRigidity } })}
            ?disabled=${isDefault}
            class="p-1.5 rounded-xs transition-colors ${isDefault
              ? 'opacity-30 cursor-not-allowed'
              : 'text-[var(--color-on-surface-variant)] hover:text-[var(--color-primary)] hover:bg-[var(--color-surface-high)]'}"
            title="Reset model parameters to defaults"
          >
            ${icon(RotateCcw, 'w-3.5 h-3.5')}
          </button>
          ${this.onToggleOpen
            ? html`<button
                type="button"
                @click=${() => this.onToggleOpen?.()}
                class="p-1.5 text-[var(--color-on-surface-variant)] hover:text-[var(--color-primary)] hover:bg-[var(--color-surface-high)] rounded-xs transition-colors"
                title=${isOpen ? 'Collapse' : 'Expand'}
              >
                ${isOpen ? icon(ChevronUp, 'w-4 h-4') : icon(ChevronDown, 'w-4 h-4')}
              </button>`
            : nothing}
        </div>
      </div>

      ${isOpen
        ? html`<div class="p-4 flex flex-col gap-4 text-xs">
            <div class="p-3 rounded-xs border border-[var(--color-outline-variant)]">
              <div class="flex items-start justify-between gap-3">
                <div>
                  <label for="param-absenteeism" class="font-semibold text-[var(--color-on-surface)]">Absenteeism</label>
                  <p class="text-[11px] text-[var(--color-on-surface-variant)] mt-0.5 leading-snug">Share of headcount not on site on a presence day. Expected on site = headcount × (1 − absenteeism), unless a sub-department has its own observed presence rate.</p>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <input
                    id="param-absenteeism"
                    type="number"
                    min="0"
                    max="95"
                    step="1"
                    .value=${String(Math.round(parameters.absenteeism * 1000) / 10)}
                    @input=${(/** @type {Event} */ e) => this.set({ absenteeism: Math.min(0.95, Math.max(0, Number(inputValue(e)) / 100 || 0)) })}
                    class=${inputCls}
                  />
                  <span class="text-[var(--color-on-surface-variant)]">%</span>
                </div>
              </div>
              <input
                type="range"
                min="0"
                max="60"
                step="1"
                .value=${String(Math.round(parameters.absenteeism * 100))}
                @input=${(/** @type {Event} */ e) => this.set({ absenteeism: Number(inputValue(e)) / 100 })}
                class="w-full h-1 mt-3 bg-[var(--color-surface-high)] appearance-none cursor-pointer accent-[var(--color-primary)]"
                aria-label="Absenteeism"
              />
            </div>

            <div class="p-3 rounded-xs border border-[var(--color-outline-variant)]">
              <div class="flex items-start justify-between gap-3">
                <div>
                  <label for="param-overbooking" class="font-semibold text-[var(--color-on-surface)]">Overbooking factor</label>
                  <p class="text-[11px] text-[var(--color-on-surface-variant)] mt-0.5 leading-snug">Bookable seats = available seats × factor. A zone's own factor overrides it; dedicated zones are never overbooked.</p>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <span class="text-[var(--color-on-surface-variant)]">×</span>
                  <input
                    id="param-overbooking"
                    type="number"
                    min="0.5"
                    max="3"
                    step="0.05"
                    .value=${String(parameters.overbooking)}
                    @input=${(/** @type {Event} */ e) => {
                      const v = Number(inputValue(e));
                      if (Number.isFinite(v) && v > 0) this.set({ overbooking: v });
                    }}
                    class=${inputCls}
                  />
                </div>
              </div>
              <input
                type="range"
                min="0.5"
                max="2"
                step="0.05"
                .value=${String(parameters.overbooking)}
                @input=${(/** @type {Event} */ e) => this.set({ overbooking: Number(inputValue(e)) })}
                class="w-full h-1 mt-3 bg-[var(--color-surface-high)] appearance-none cursor-pointer accent-[var(--color-primary)]"
                aria-label="Overbooking factor"
              />
            </div>

            ${data
              ? html`<div class="grid grid-cols-3 gap-2" aria-live="polite">
                  <div class="p-2 rounded-xs bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)]">
                    <div class="text-[10px] uppercase text-[var(--color-on-surface-variant)]">Available seats</div>
                    <div class="text-sm font-semibold font-mono">${seats}</div>
                  </div>
                  <div class="p-2 rounded-xs bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)]">
                    <div class="text-[10px] uppercase text-[var(--color-on-surface-variant)]">Bookable seats</div>
                    <div class="text-sm font-semibold font-mono">${bookable}</div>
                  </div>
                  <div
                    class="p-2 rounded-xs bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)]"
                    title=${`${observed} sub-department(s) use their own observed presence rate`}
                  >
                    <div class="text-[10px] uppercase text-[var(--color-on-surface-variant)]">Expected on site (all sub-departments)</div>
                    <div class="text-sm font-semibold font-mono">${expected}</div>
                  </div>
                </div>`
              : nothing}

            <div class="p-3 rounded-xs border border-[var(--color-outline-variant)]">
              <div class="font-semibold text-[var(--color-on-surface)]">Move resistance by business family</div>
              <p class="text-[11px] text-[var(--color-on-surface-variant)] mt-0.5 mb-2 leading-snug">Multiplies the stability penalty (changing zone during the week or moving away from today's zone). A sub-department's own "Move resistance" value overrides its family's.</p>
              <table class="w-full text-left">
                <tbody>
                  ${FAMILY_ROWS.map(
                    f => html`<tr class="border-t border-[var(--color-outline-variant)]">
                      <td class="py-1.5 text-[var(--color-on-surface)]">${f === 'None' ? 'No business family' : f}</td>
                      <td class="py-1.5 text-right">
                        <input
                          type="number"
                          min="0"
                          max="10"
                          step="0.1"
                          .value=${String(parameters.familyRigidity[f])}
                          @input=${(/** @type {Event} */ e) => this.setFamily(f, Number(inputValue(e)))}
                          class=${inputCls}
                          aria-label=${`Move resistance for ${f}`}
                        />
                      </td>
                    </tr>`,
                  )}
                </tbody>
              </table>
            </div>
          </div>`
        : nothing}
    </div>`;
  }
}
define('ing-model-parameters-panel', ModelParametersPanel);
