/**
 * Scenario manager.
 * The user defines the scenarios to run: add, duplicate, rename, remove, edit weights and optional
 * absenteeism / overbooking overrides, apply a preset, or load / save a scenario configuration file (JSON).
 */
/** @import { ModelParameters, ScenarioDefinition, ScenarioWeightsConfig } from '../types' */

import { html, nothing } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
import { CheckCircle2, ChevronDown, ChevronUp, Columns, Copy, Download, FileUp, Maximize2, Plus, RotateCcw, Sliders, Sparkles, Trash2, X } from '../ui/icon-data.js';
import { AppElement, define } from '../ui/app-element.js';
import { icon } from '../ui/icons.js';
import {
  MAX_SCENARIOS,
  NEW_SCENARIO_WEIGHTS,
  adjustableParameters,
  areScenariosDefault,
  builtinDefaultFor,
  defaultScenarios,
  newScenarioId,
  parseScenarioFile,
  sameWeights,
  scenarioPresets,
  serializeScenarioFile,
  DEFAULT_SPREAD,
} from '../config/optimizationWeightsConfig.js';

const fieldCls =
  'px-2 py-1 text-xs bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)] rounded-xs focus:border-[var(--color-primary)] focus:outline-none text-[var(--color-on-surface)]';
const smallBtn =
  'text-xs px-2.5 py-1 rounded-xs border border-[var(--color-outline-variant)] flex items-center gap-1 font-medium transition-colors bg-[var(--color-surface-low)] hover:bg-[var(--color-surface-high)] text-[var(--color-on-surface)] disabled:opacity-40 disabled:cursor-not-allowed';

/**
 * @param {ScenarioDefinition} s
 * @returns {ScenarioWeightsConfig}
 */
const referenceWeights = s => builtinDefaultFor(s.id)?.weights ?? NEW_SCENARIO_WEIGHTS;

/**
 * @param {string} base
 * @param {ScenarioDefinition[]} list
 * @returns {string}
 */
function uniqueName(base, list) {
  const names = new Set(list.map(s => s.name));
  if (!names.has(base)) return base;
  let i = 2;
  while (names.has(`${base} (${i})`)) i++;
  return `${base} (${i})`;
}

/**
 * @param {string} text
 * @param {string} fileName
 */
function downloadText(text, fileName) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export class OptimizationWeightsMenu extends AppElement {
  static properties = {
    scenarios: { attribute: false },
    onChange: { attribute: false },
    parameters: { attribute: false },
    onParametersChange: { attribute: false },
    isOpen: { attribute: false },
    onToggleOpen: { attribute: false },
    activeId: { state: true },
    isModalOpen: { state: true },
    notice: { state: true },
  };

  constructor() {
    super();
    /** @type {ScenarioDefinition[]} */
    this.scenarios = [];
    /** @type {(scenarios: ScenarioDefinition[]) => void} */
    this.onChange = () => {};
    /** Global parameters (shown as the inherited values, written to downloaded files). @type {ModelParameters} */
    this.parameters = /** @type {ModelParameters} */ ({ absenteeism: 0, overbooking: 1, familyRigidity: /** @type {any} */ ({}) });
    /** Called when an uploaded file also carries global parameters. @type {((p: Partial<ModelParameters>) => void) | undefined} */
    this.onParametersChange = undefined;
    /** @type {boolean} */
    this.isOpen = true;
    /** @type {(() => void) | undefined} */
    this.onToggleOpen = undefined;
    /** Selected tab: a scenario id or 'compare'; null = the first scenario. @type {string | null} */
    this.activeId = null;
    /** @type {boolean} */
    this.isModalOpen = false;
    /** @type {{ kind: 'ok' | 'error', text: string } | null} */
    this.notice = null;
    /** @type {'add' | 'replace'} */
    this.uploadMode = 'add';
  }

  get canAdd() {
    return this.scenarios.length < MAX_SCENARIOS;
  }

  /**
   * @param {'ok' | 'error'} kind
   * @param {string} text
   */
  flash(kind, text) {
    this.notice = { kind, text };
    setTimeout(() => {
      if (this.notice?.text === text) this.notice = null;
    }, 4000);
  }

  /**
   * @param {string} id
   * @param {Partial<ScenarioDefinition>} patch
   */
  update_(id, patch) {
    this.onChange(this.scenarios.map(s => (s.id === id ? { ...s, ...patch } : s)));
  }

  /**
   * @param {string} id
   * @param {keyof ScenarioWeightsConfig} key
   * @param {number} value
   */
  setWeight(id, key, value) {
    const s = this.scenarios.find(x => x.id === id);
    if (!s) return;
    this.update_(id, { weights: { ...s.weights, [key]: Math.max(0, Number.isFinite(value) ? value : 0) } });
  }

  /** @param {ScenarioDefinition} [from] */
  addScenario(from) {
    if (!this.canAdd) return;
    const scenarios = this.scenarios;
    /** @type {ScenarioDefinition} */
    const s = from
      ? { ...from, id: newScenarioId(), name: uniqueName(`${from.name} – copy`, scenarios), weights: { ...from.weights } }
      : { id: newScenarioId(), name: uniqueName(`Scenario ${scenarios.length + 1}`, scenarios), description: '', weights: { ...NEW_SCENARIO_WEIGHTS } };
    this.onChange([...scenarios, s]);
    this.activeId = s.id;
  }

  /** @param {string} id */
  removeScenario(id) {
    if (this.scenarios.length <= 1) return;
    const idx = this.scenarios.findIndex(s => s.id === id);
    const next = this.scenarios.filter(s => s.id !== id);
    this.onChange(next);
    this.activeId = next[Math.max(0, idx - 1)]?.id ?? 'compare';
  }

  /** @param {string} presetId */
  applyPreset(presetId) {
    const preset = scenarioPresets.find(p => p.id === presetId);
    if (!preset) return;
    const next = preset.scenarios.map(s => ({ ...s, weights: { ...s.weights } }));
    this.onChange(next);
    this.activeId = next[0].id;
    this.flash('ok', `Preset "${preset.name}" applied (${next.length} scenarios).`);
  }

  resetAll() {
    const next = defaultScenarios.map(s => ({ ...s, weights: { ...s.weights } }));
    this.onChange(next);
    this.activeId = next[0].id;
  }

  /** @param {Event} e */
  async onFile(e) {
    const input = /** @type {HTMLInputElement} */ (e.target);
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const parsed = parseScenarioFile(await file.text());
      const base = this.uploadMode === 'replace' ? [] : this.scenarios;
      if (base.length + parsed.scenarios.length > MAX_SCENARIOS) {
        throw new Error(
          `This would make ${base.length + parsed.scenarios.length} scenarios; the maximum is ${MAX_SCENARIOS}. Remove some scenarios or use "Replace".`,
        );
      }
      const named = parsed.scenarios.reduce(
        (/** @type {ScenarioDefinition[]} */ acc, s) => [...acc, { ...s, name: uniqueName(s.name, [...base, ...acc]) }],
        [],
      );
      this.onChange([...base, ...named]);
      this.activeId = named[0].id;
      if (parsed.parameters && Object.keys(parsed.parameters).length > 0 && this.onParametersChange) {
        this.onParametersChange(parsed.parameters);
      }
      this.flash(
        'ok',
        `${named.length} scenario(s) loaded from ${file.name}${parsed.parameters && Object.keys(parsed.parameters).length ? ' (model parameters applied too)' : ''}.`,
      );
    } catch (err) {
      this.flash('error', /** @type {any} */ (err)?.message || 'Could not read the scenario file.');
    }
  }

  /** @param {'add' | 'replace'} mode */
  pickFile(mode) {
    this.uploadMode = mode;
    /** @type {HTMLInputElement | null} */ (this.querySelector('[data-testid="scenario-file-input"]'))?.click();
  }

  /** @param {ScenarioWeightsConfig} cfg */
  breakdown(cfg) {
    const parts = [cfg.day || 0, cfg.zone || 0, cfg.affinity || 0, cfg.sameZone || 0, cfg.cohesion || 0, cfg.balance || 0, cfg.spread ?? DEFAULT_SPREAD];
    const total = parts.reduce((a, b) => a + b, 0);
    return { total, pct: parts.map(p => (total ? Math.round((p / total) * 100) : Math.round(100 / parts.length))) };
  }

  /** @param {ScenarioDefinition} s */
  renderScenario(s) {
    const parameters = this.parameters;
    const ref = referenceWeights(s);
    const { total, pct } = this.breakdown(s.weights);
    const labels = ['Days', 'Zones', 'Co-presence', 'Stability', 'Department', 'Week balance', 'Zone spread'];
    const colors = ['bg-blue-500', 'bg-emerald-500', 'bg-purple-500', 'bg-amber-500', 'bg-rose-500', 'bg-cyan-500', 'bg-lime-500'];
    return html`
      <div class="flex flex-col gap-4 animate-in fade-in duration-200">
        <div class="bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)] p-3 rounded-xs flex flex-col gap-2 text-xs">
          <div class="flex items-center gap-2">
            <input
              aria-label="Scenario name"
              .value=${s.name}
              @input=${(/** @type {Event} */ e) => this.update_(s.id, { name: /** @type {HTMLInputElement} */ (e.target).value })}
              class="${fieldCls} flex-1 font-semibold"
            />
            <button type="button" class=${smallBtn} @click=${() => this.addScenario(s)} ?disabled=${!this.canAdd} title="Duplicate this scenario">
              ${icon(Copy, 'w-3 h-3')} Duplicate
            </button>
            <button
              type="button"
              class="${smallBtn} hover:border-red-400/50"
              @click=${() => this.removeScenario(s.id)}
              ?disabled=${this.scenarios.length <= 1}
              title="Remove this scenario"
            >
              ${icon(Trash2, 'w-3 h-3')} Remove
            </button>
          </div>
          <textarea
            aria-label="Scenario description"
            .value=${s.description ?? ''}
            @input=${(/** @type {Event} */ e) => this.update_(s.id, { description: /** @type {HTMLTextAreaElement} */ (e.target).value })}
            placeholder="What this scenario prioritizes…"
            rows="2"
            class="${fieldCls} w-full resize-y text-[11px]"
          ></textarea>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[var(--color-outline-variant)]">
            <label class="flex items-center justify-between gap-2">
              <span class="text-[var(--color-on-surface-variant)]">Absenteeism<span class="block text-[10px]">${s.absenteeism === undefined ? `global: ${Math.round(parameters.absenteeism * 100)}%` : 'scenario override'}</span></span>
              <span class="flex items-center gap-1">
                <input
                  type="number"
                  min="0"
                  max="95"
                  step="1"
                  placeholder=${String(Math.round(parameters.absenteeism * 100))}
                  .value=${s.absenteeism === undefined ? '' : String(Math.round(s.absenteeism * 1000) / 10)}
                  @input=${(/** @type {Event} */ e) => {
                    const v = /** @type {HTMLInputElement} */ (e.target).value;
                    this.update_(s.id, { absenteeism: v === '' ? undefined : Math.min(0.95, Math.max(0, Number(v) / 100)) });
                  }}
                  class="${fieldCls} w-16 text-right font-mono"
                />
                %
              </span>
            </label>
            <label class="flex items-center justify-between gap-2">
              <span class="text-[var(--color-on-surface-variant)]">Overbooking<span class="block text-[10px]">${s.overbooking === undefined ? `global: ×${parameters.overbooking}` : 'scenario override'}</span></span>
              <span class="flex items-center gap-1">
                ×
                <input
                  type="number"
                  min="0.5"
                  max="3"
                  step="0.05"
                  placeholder=${String(parameters.overbooking)}
                  .value=${s.overbooking === undefined || s.overbooking === null ? '' : String(s.overbooking)}
                  @input=${(/** @type {Event} */ e) => {
                    const raw = /** @type {HTMLInputElement} */ (e.target).value;
                    const v = Number(raw);
                    this.update_(s.id, { overbooking: raw === '' || !(v > 0) ? undefined : v });
                  }}
                  class="${fieldCls} w-16 text-right font-mono"
                />
              </span>
            </label>
          </div>

          <div class="pt-2 border-t border-[var(--color-outline-variant)]">
            <div class="flex justify-between items-center text-[10px] text-[var(--color-on-surface-variant)] mb-1">
              <span class="font-medium uppercase tracking-wider">Weight balance</span>
              <span class="font-mono text-[var(--color-on-surface)]">Sum: ${total}</span>
            </div>
            <div
              class="h-2 w-full flex rounded-xs overflow-hidden bg-[var(--color-surface-high)]"
              role="img"
              aria-label=${labels.map((l, i) => `${l} ${pct[i]}%`).join(', ')}
            >
              ${pct.map((p, i) => html`<div style=${styleMap({ width: `${p}%` })} class="${colors[i]} transition-all duration-300" title="${labels[i]}: ${p}%"></div>`)}
            </div>
            <div class="grid grid-cols-3 sm:grid-cols-6 gap-1 text-[9px] font-mono text-center mt-1 text-[var(--color-on-surface-variant)]">
              ${labels.map((l, i) => html`<span>${l}: ${pct[i]}%</span>`)}
            </div>
          </div>
        </div>

        <div class="space-y-3">
          ${adjustableParameters.map(param => {
            const fallback = param.key === 'spread' ? DEFAULT_SPREAD : 0;
            const val = s.weights[param.key] ?? fallback;
            const defVal = ref[param.key] ?? fallback;
            const isChanged = val !== defVal;
            return html`
              <div
                class="p-3 rounded-xs border transition-colors ${isChanged
                  ? 'border-[var(--color-primary)]/60 bg-[var(--color-surface-low)]'
                  : 'border-[var(--color-outline-variant)] bg-[var(--color-surface)]'}"
              >
                <div class="flex items-start justify-between gap-3 mb-1.5">
                  <div>
                    <div class="flex items-center gap-1.5">
                      <span class="text-xs font-semibold text-[var(--color-on-surface)]">${param.label}</span>
                      <span class="text-[10px] font-mono text-[var(--color-on-surface-variant)] px-1 rounded-xs bg-[var(--color-surface-high)]">${param.symbol}</span>
                    </div>
                    <p class="text-[11px] text-[var(--color-on-surface-variant)] leading-tight mt-0.5">${param.description}</p>
                  </div>
                  <div class="flex items-center gap-1 shrink-0">
                    <input
                      type="number"
                      min=${param.min}
                      max=${param.max}
                      step=${param.step}
                      .value=${String(val)}
                      @input=${(/** @type {Event} */ e) => this.setWeight(s.id, param.key, Number(/** @type {HTMLInputElement} */ (e.target).value))}
                      class="${fieldCls} w-20 text-right font-mono font-semibold"
                      aria-label=${param.label}
                    />
                    ${param.unit ? html`<span class="text-[10px] text-[var(--color-on-surface-variant)]">${param.unit}</span>` : nothing}
                  </div>
                </div>
                <input
                  type="range"
                  min=${param.min}
                  max=${param.max}
                  step=${param.step}
                  .value=${String(val)}
                  @input=${(/** @type {Event} */ e) => this.setWeight(s.id, param.key, Number(/** @type {HTMLInputElement} */ (e.target).value))}
                  class="w-full h-1 bg-[var(--color-surface-high)] appearance-none cursor-pointer accent-[var(--color-primary)]"
                  aria-label="${param.label} slider"
                />
                <div class="flex justify-between items-center mt-2 text-[10px]">
                  <div class="flex items-center gap-1 text-[var(--color-on-surface-variant)]">
                    <span>Reference:</span>
                    <button type="button" @click=${() => this.setWeight(s.id, param.key, defVal)} class="font-mono text-[var(--color-primary)] hover:underline">
                      ${defVal}
                    </button>
                  </div>
                  ${param.quickTicks
                    ? html`<div class="flex items-center gap-1">
                        ${param.quickTicks.map(
                          tick => html`<button
                            type="button"
                            @click=${() => this.setWeight(s.id, param.key, tick)}
                            class="px-1 rounded-xs font-mono transition-colors ${val === tick
                              ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)] font-bold'
                              : 'bg-[var(--color-surface-high)] text-[var(--color-on-surface-variant)] hover:text-[var(--color-on-surface)]'}"
                          >
                            ${tick}
                          </button>`,
                        )}
                      </div>`
                    : nothing}
                </div>
              </div>
            `;
          })}
        </div>

        <button
          type="button"
          class="${smallBtn} self-start"
          @click=${() => this.update_(s.id, { weights: { ...ref } })}
          ?disabled=${sameWeights(s.weights, ref)}
        >
          ${icon(RotateCcw, 'w-3 h-3')} Reset weights to reference
        </button>
      </div>
    `;
  }

  renderMatrix() {
    const { scenarios, parameters } = this;
    return html`
      <div class="overflow-x-auto text-xs animate-in fade-in duration-200">
        <table class="w-full text-left border-collapse border border-[var(--color-outline-variant)]">
          <thead>
            <tr class="bg-[var(--color-surface-low)] border-b border-[var(--color-outline-variant)]">
              <th class="p-2.5 font-semibold text-[var(--color-on-surface-variant)] min-w-[140px]">Parameter</th>
              ${scenarios.map(s => html`<th class="p-2.5 border-l border-[var(--color-outline-variant)] font-bold text-[var(--color-on-surface)] min-w-[110px]">${s.name}</th>`)}
            </tr>
          </thead>
          <tbody>
            <tr class="border-b border-[var(--color-outline-variant)]">
              <td class="p-2.5 font-semibold">Absenteeism</td>
              ${scenarios.map(
                s =>
                  html`<td class="p-2 border-l border-[var(--color-outline-variant)] font-mono">${Math.round((s.absenteeism ?? parameters.absenteeism) * 100)}%${s.absenteeism === undefined ? html`<span class="text-[var(--color-on-surface-variant)]"> (global)</span>` : nothing}</td>`,
              )}
            </tr>
            <tr class="border-b border-[var(--color-outline-variant)]">
              <td class="p-2.5 font-semibold">Overbooking</td>
              ${scenarios.map(
                s =>
                  html`<td class="p-2 border-l border-[var(--color-outline-variant)] font-mono">×${s.overbooking ?? parameters.overbooking}${s.overbooking === undefined ? html`<span class="text-[var(--color-on-surface-variant)]"> (global)</span>` : nothing}</td>`,
              )}
            </tr>
            ${adjustableParameters.map(
              param => html`
                <tr class="border-b border-[var(--color-outline-variant)]">
                  <td class="p-2.5">
                    <div class="font-semibold text-[var(--color-on-surface)]">${param.label}</div>
                    <div class="text-[10px] text-[var(--color-on-surface-variant)]">${param.symbol} · ${param.min}–${param.max}</div>
                  </td>
                  ${scenarios.map(
                    s => html`
                      <td class="p-2 border-l border-[var(--color-outline-variant)]">
                        <input
                          type="number"
                          min=${param.min}
                          max=${param.max}
                          step=${param.step}
                          .value=${String(s.weights[param.key] ?? 0)}
                          @input=${(/** @type {Event} */ e) => this.setWeight(s.id, param.key, Number(/** @type {HTMLInputElement} */ (e.target).value))}
                          class="${fieldCls} w-full text-right font-mono font-semibold"
                          aria-label="${param.label} – ${s.name}"
                        />
                      </td>
                    `,
                  )}
                </tr>
              `,
            )}
          </tbody>
        </table>
      </div>
    `;
  }

  renderContent() {
    const { scenarios, parameters, notice } = this;
    const active = scenarios.find(s => s.id === this.activeId);
    const current = this.activeId === 'compare' ? 'compare' : active ? active.id : (scenarios[0]?.id ?? 'compare');
    const allDefaults = areScenariosDefault(scenarios);
    const currentScenario = current === 'compare' ? undefined : scenarios.find(s => s.id === current);
    return html`
      <div class="flex flex-col gap-4">
        <input type="file" accept=".json,application/json" class="hidden" @change=${(/** @type {Event} */ e) => this.onFile(e)} data-testid="scenario-file-input" />

        <div class="flex flex-wrap items-center gap-2 pb-3 border-b border-[var(--color-outline-variant)]">
          <button type="button" class=${smallBtn} @click=${() => this.addScenario()} ?disabled=${!this.canAdd} id="btn-add-scenario">
            ${icon(Plus, 'w-3 h-3')} Add scenario
          </button>
          <button
            type="button"
            class=${smallBtn}
            @click=${() => this.pickFile('add')}
            ?disabled=${!this.canAdd}
            id="btn-upload-scenarios"
            title="Add the scenarios of a configuration file (.json)"
          >
            ${icon(FileUp, 'w-3 h-3')} Upload config
          </button>
          <button
            type="button"
            class=${smallBtn}
            @click=${() => this.pickFile('replace')}
            id="btn-replace-scenarios"
            title="Replace all scenarios by those of a configuration file (.json)"
          >
            ${icon(FileUp, 'w-3 h-3')} Replace from file
          </button>
          <button
            type="button"
            class=${smallBtn}
            @click=${() => downloadText(serializeScenarioFile(scenarios, parameters), 'ing-scenarios.json')}
            id="btn-download-scenarios"
            title="Download the scenarios and model parameters as a configuration file"
          >
            ${icon(Download, 'w-3 h-3')} Download config
          </button>
          <div class="flex items-center gap-1.5 ml-auto">
            ${icon(Sparkles, 'w-3.5 h-3.5 text-[var(--color-primary)]')}
            <select
              @change=${(/** @type {Event} */ e) => {
                const sel = /** @type {HTMLSelectElement} */ (e.target);
                this.applyPreset(sel.value);
                sel.value = '';
              }}
              class="${fieldCls} font-medium"
              aria-label="Apply a preset"
            >
              <option value="" disabled selected>Preset…</option>
              ${scenarioPresets.map(p => html`<option value=${p.id}>${p.name}</option>`)}
            </select>
            <button type="button" class=${smallBtn} @click=${() => this.resetAll()} ?disabled=${allDefaults} title="Back to the default scenarios A, B, C">
              ${icon(RotateCcw, 'w-3 h-3')}
            </button>
          </div>
        </div>

        ${notice
          ? html`<div
              role="status"
              class="p-2 text-xs rounded-xs flex items-center gap-1.5 border ${notice.kind === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : 'bg-red-500/10 border-red-500/30 text-red-400'}"
            >
              ${icon(CheckCircle2, 'w-3.5 h-3.5 shrink-0')}
              <span>${notice.text}</span>
            </div>`
          : nothing}

        <div class="flex items-end justify-between gap-2 border-b border-[var(--color-outline-variant)]">
          <div class="flex flex-wrap gap-1" role="tablist" aria-label="Scenarios">
            ${scenarios.map(
              s => html`<button
                type="button"
                role="tab"
                aria-selected=${current === s.id ? 'true' : 'false'}
                @click=${() => (this.activeId = s.id)}
                title=${s.name}
                class="text-xs font-semibold px-3 py-2 border-b-2 transition-all max-w-[150px] truncate ${current === s.id
                  ? 'border-[var(--color-primary)] text-[var(--color-primary)]'
                  : 'border-transparent text-[var(--color-on-surface-variant)] hover:text-[var(--color-on-surface)]'}"
              >${s.name || 'Untitled'}</button>`,
            )}
          </div>
          <button
            type="button"
            @click=${() => (this.activeId = current === 'compare' ? scenarios[0]?.id : 'compare')}
            class="text-xs px-2.5 py-1 mb-1 rounded-xs border flex items-center gap-1 font-medium transition-colors shrink-0 ${current === 'compare'
              ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)] font-bold'
              : 'border-[var(--color-outline-variant)] bg-[var(--color-surface-low)] text-[var(--color-on-surface-variant)] hover:text-[var(--color-on-surface)]'}"
            title="All scenarios side by side"
          >
            ${icon(Columns, 'w-3 h-3')} Matrix
          </button>
        </div>

        ${current === 'compare' || !currentScenario ? this.renderMatrix() : this.renderScenario(currentScenario)}
      </div>
    `;
  }

  render() {
    const { scenarios, isOpen, isModalOpen, onToggleOpen } = this;
    const allDefaults = areScenariosDefault(scenarios);
    return html`
      <div class="border border-[var(--color-outline-variant)] bg-[var(--color-surface)] rounded-sm overflow-hidden" id="scenario-manager">
        <div class="p-4 bg-[var(--color-surface-low)] border-b border-[var(--color-outline-variant)] flex items-center justify-between gap-3">
          <div class="flex items-center gap-2.5">
            ${icon(Sliders, 'w-4 h-4 text-[var(--color-primary)]')}
            <div>
              <h3 class="text-xs font-semibold uppercase tracking-wider text-[var(--color-on-surface)] flex items-center gap-2">
                <span>Scenarios</span>
                <span class="text-[9px] normal-case px-1.5 py-0.2 rounded-xs bg-[var(--color-surface-high)] text-[var(--color-on-surface-variant)] font-medium">${scenarios.length}/${MAX_SCENARIOS}</span>
                ${!allDefaults
                  ? html`<span
                      class="text-[9px] normal-case px-1.5 py-0.2 rounded-xs bg-[var(--status-warn-badge-bg)] text-[var(--status-warn-badge-text)] font-medium border border-[var(--status-warn-border)]"
                      >Custom</span
                    >`
                  : nothing}
              </h3>
              <p class="text-[11px] text-[var(--color-on-surface-variant)] mt-0.5">Each scenario is run and can be compared side by side</p>
            </div>
          </div>
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              @click=${() => (this.isModalOpen = true)}
              class="p-1.5 text-[var(--color-on-surface-variant)] hover:text-[var(--color-primary)] hover:bg-[var(--color-surface-high)] rounded-xs transition-colors"
              title="Open the scenario editor in a larger window"
            >
              ${icon(Maximize2, 'w-3.5 h-3.5')}
            </button>
            ${onToggleOpen
              ? html`<button
                  type="button"
                  @click=${onToggleOpen}
                  class="p-1.5 text-[var(--color-on-surface-variant)] hover:text-[var(--color-primary)] hover:bg-[var(--color-surface-high)] rounded-xs transition-colors"
                  title=${isOpen ? 'Collapse' : 'Expand'}
                >
                  ${isOpen ? icon(ChevronUp, 'w-4 h-4') : icon(ChevronDown, 'w-4 h-4')}
                </button>`
              : nothing}
          </div>
        </div>

        ${isOpen && !isModalOpen ? html`<div class="p-4">${this.renderContent()}</div>` : nothing}
        ${isModalOpen
          ? html`<div class="fixed inset-0 z-[150] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
              <div
                class="bg-[var(--color-surface)] border border-[var(--color-outline-variant)] shadow-2xl rounded-sm w-full max-w-5xl max-h-[90vh] flex flex-col animate-in fade-in zoom-in-95 duration-200"
              >
                <div class="p-4 border-b border-[var(--color-outline-variant)] flex items-center justify-between bg-[var(--color-surface-low)]">
                  <div class="flex items-center gap-3">
                    ${icon(Sliders, 'w-5 h-5 text-[var(--color-primary)]')}
                    <h2 class="text-sm font-semibold uppercase tracking-wider text-[var(--color-on-surface)]">Scenarios</h2>
                  </div>
                  <button
                    type="button"
                    @click=${() => (this.isModalOpen = false)}
                    class="p-1.5 text-[var(--color-on-surface-variant)] hover:text-[var(--color-on-surface)] rounded-xs"
                    title="Close"
                  >
                    ${icon(X, 'w-5 h-5')}
                  </button>
                </div>
                <div class="p-6 overflow-y-auto flex-1">${this.renderContent()}</div>
                <div class="p-4 border-t border-[var(--color-outline-variant)] bg-[var(--color-surface-low)] flex justify-between items-center">
                  <span class="text-xs text-[var(--color-on-surface-variant)]">Changes are saved immediately and used by the next run.</span>
                  <button type="button" @click=${() => (this.isModalOpen = false)} class="btn-primary text-xs py-2 px-5">Done</button>
                </div>
              </div>
            </div>`
          : nothing}
      </div>
    `;
  }
}

define('ing-optimization-weights-menu', OptimizationWeightsMenu);
