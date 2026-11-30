/**
 * Modal Editor for Excel Many-to-One Mapping Configuration.
 * Allows viewing and interactive editing of sheet aliases, column aliases,
 * day normalizations, and scan depth parameters.
 */
/** @import { ExcelMappingConfig, FieldMappingDefinition } from '../config/excelMappingConfig' */
/** @import { EntityKey } from '../types' */

import { html, nothing } from 'lit';
import { AlertCircle, Building, Calendar, Check, Code2, Copy, Landmark as UserCog, Layers, Plus, RotateCcw, Save, Search, SlidersHorizontal, Sparkles, Users, X } from '../ui/icon-data.js';
import { AppElement, define } from '../ui/app-element.js';
import { icon } from '../ui/icons.js';
import { defaultExcelMappingConfig, MAPPING_CONFIG_VERSION, migrateMappingConfig } from '../config/excelMappingConfig.js';

/** @typedef {EntityKey | 'days' | 'json'} MappingTab */

/**
 * Saved configurations from an older layout are replaced by the current default.
 * @param {ExcelMappingConfig} config
 * @returns {ExcelMappingConfig}
 */
const withCurrentLayout = config => migrateMappingConfig(config);

/**
 * @param {ExcelMappingConfig} c
 * @returns {ExcelMappingConfig}
 */
const clone = c => JSON.parse(JSON.stringify(c));

const tabCls = (/** @type {boolean} */ active) =>
  `text-xs font-semibold px-3 py-1.5 rounded-sm transition-colors flex items-center gap-1.5 ${
    active
      ? 'bg-[var(--color-surface-high)] text-[var(--color-primary)] border border-[var(--color-outline-variant)]'
      : 'text-[var(--color-on-surface-variant)] hover:text-[var(--color-on-surface)]'
  }`;

export class MappingConfigEditorModal extends AppElement {
  static properties = {
    isOpen: { attribute: false },
    onClose: { attribute: false },
    currentConfig: { attribute: false },
    onSaveConfig: { attribute: false },
    onResetToDefault: { attribute: false },
    hasActiveFile: { attribute: false },
    draftConfig: { state: true },
    activeTab: { state: true },
    searchQuery: { state: true },
    newSheetAlias: { state: true },
    fieldNewAliases: { state: true },
    jsonText: { state: true },
    jsonError: { state: true },
    copiedSuccess: { state: true },
    newDayAliasKey: { state: true },
    newDayTarget: { state: true },
  };

  constructor() {
    super();
    /** @type {boolean} */
    this.isOpen = false;
    /** @type {() => void} */
    this.onClose = () => {};
    /** @type {ExcelMappingConfig} */
    this.currentConfig = defaultExcelMappingConfig;
    /** @type {(updatedConfig: ExcelMappingConfig) => void} */
    this.onSaveConfig = () => {};
    /** @type {() => void} */
    this.onResetToDefault = () => {};
    /** @type {boolean} */
    this.hasActiveFile = false;
    /** @type {ExcelMappingConfig} */
    this.draftConfig = withCurrentLayout(clone(defaultExcelMappingConfig));
    /** @type {MappingTab} */
    this.activeTab = 'zones';
    this.searchQuery = '';
    this.newSheetAlias = '';
    /** @type {Record<string, string>} */
    this.fieldNewAliases = {};
    this.jsonText = '';
    /** @type {string | null} */
    this.jsonError = null;
    this.copiedSuccess = false;
    // New Day Alias Form
    this.newDayAliasKey = '';
    this.newDayTarget = 'Monday';
  }

  /** @param {Map<string, unknown>} changed */
  willUpdate(changed) {
    // Sync draft with currentConfig whenever the modal opens
    if ((changed.has('isOpen') || changed.has('currentConfig')) && this.isOpen) {
      const cloned = withCurrentLayout(clone(this.currentConfig));
      this.draftConfig = cloned;
      this.jsonText = JSON.stringify(cloned, null, 2);
      this.jsonError = null;
      this.searchQuery = '';
      this.newSheetAlias = '';
      this.fieldNewAliases = {};
    }
  }

  // --- Entity Sheet Alias Helpers ---
  /** @param {EntityKey} entityKey */
  handleAddSheetAlias(entityKey) {
    const trimmed = this.newSheetAlias.trim().toLowerCase();
    if (!trimmed) return;
    const next = clone(this.draftConfig);
    if (!next.entities[entityKey].sheetAliases.includes(trimmed)) {
      next.entities[entityKey].sheetAliases.push(trimmed);
    }
    this.draftConfig = next;
    this.newSheetAlias = '';
  }

  /**
   * @param {EntityKey} entityKey
   * @param {string} alias
   */
  handleRemoveSheetAlias(entityKey, alias) {
    const next = clone(this.draftConfig);
    next.entities[entityKey].sheetAliases = next.entities[entityKey].sheetAliases.filter(a => a !== alias);
    this.draftConfig = next;
  }

  // --- Field Column Alias Helpers ---
  /**
   * @param {EntityKey} entityKey
   * @param {string} targetField
   */
  handleAddFieldAlias(entityKey, targetField) {
    const val = this.fieldNewAliases[`${entityKey}_${targetField}`]?.trim();
    if (!val) return;
    const next = clone(this.draftConfig);
    const fieldDef = next.entities[entityKey].fields[targetField];
    if (fieldDef && !fieldDef.aliases.includes(val)) {
      fieldDef.aliases.push(val);
    }
    this.draftConfig = next;
    this.fieldNewAliases = { ...this.fieldNewAliases, [`${entityKey}_${targetField}`]: '' };
  }

  /**
   * @param {EntityKey} entityKey
   * @param {string} targetField
   * @param {string} aliasToRemove
   */
  handleRemoveFieldAlias(entityKey, targetField, aliasToRemove) {
    const next = clone(this.draftConfig);
    const fieldDef = next.entities[entityKey].fields[targetField];
    if (fieldDef) {
      fieldDef.aliases = fieldDef.aliases.filter(a => a !== aliasToRemove);
    }
    this.draftConfig = next;
  }

  // --- Day Alias Helpers ---
  handleAddDayAlias() {
    const key = this.newDayAliasKey.trim().toLowerCase();
    if (!key) return;
    const next = clone(this.draftConfig);
    next.dayAliases[key] = this.newDayTarget;
    this.draftConfig = next;
    this.newDayAliasKey = '';
  }

  /** @param {string} key */
  handleRemoveDayAlias(key) {
    const next = clone(this.draftConfig);
    delete next.dayAliases[key];
    this.draftConfig = next;
  }

  // --- Scan Depth Helper ---
  /** @param {number} depth */
  handleScanDepthChange(depth) {
    const sanitized = Math.max(1, Math.min(100, isNaN(depth) ? 15 : depth));
    this.draftConfig = { ...this.draftConfig, maxHeaderScanRows: sanitized };
  }

  // --- JSON Mode Helpers ---
  /** @param {string} val */
  handleJsonChange(val) {
    this.jsonText = val;
    try {
      const parsed = JSON.parse(val);
      if (!parsed.entities || !parsed.entities.zones || !parsed.entities.teams || !parsed.entities.constraints || !parsed.entities.departments) {
        throw new Error('Config must contain entities for zones, teams, constraints and departments.');
      }
      parsed.version = MAPPING_CONFIG_VERSION;
      this.draftConfig = withCurrentLayout(parsed);
      this.jsonError = null;
    } catch (err) {
      this.jsonError = /** @type {any} */ (err).message || 'Invalid JSON syntax';
    }
  }

  /** @param {MappingTab} tab */
  handleSwitchTab(tab) {
    if (this.activeTab === 'json') {
      if (this.jsonError) {
        return; // Don't leave json tab if error
      }
    } else {
      this.jsonText = JSON.stringify(this.draftConfig, null, 2);
    }
    this.activeTab = tab;
  }

  handleCopyJson() {
    navigator.clipboard.writeText(JSON.stringify(this.draftConfig, null, 2));
    this.copiedSuccess = true;
    setTimeout(() => (this.copiedSuccess = false), 2000);
  }

  handleSave() {
    if (this.activeTab === 'json' && this.jsonError) return;
    this.onSaveConfig(this.draftConfig);
    this.onClose();
  }

  handleReset() {
    if (window.confirm('Reset all mapping aliases to factory default ING configurations?')) {
      const resetConfig = clone(defaultExcelMappingConfig);
      this.draftConfig = resetConfig;
      this.jsonText = JSON.stringify(resetConfig, null, 2);
      this.jsonError = null;
      this.onResetToDefault();
    }
  }

  /** @param {EntityKey} activeTab */
  renderEntityTab(activeTab) {
    const entity = this.draftConfig.entities[activeTab];
    const searchQuery = this.searchQuery;

    // Filter fields if search active
    const filteredFields = /** @type {FieldMappingDefinition[]} */ (Object.values(entity.fields)).filter(field => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return field.targetField.toLowerCase().includes(q) || field.label.toLowerCase().includes(q) || field.aliases.some(a => a.toLowerCase().includes(q));
    });

    return html`
      <div class="space-y-6">
        <div class="bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)] p-4 rounded-sm">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
            <div>
              <h4 class="text-xs font-bold uppercase tracking-wider text-[var(--color-on-surface)]">Alternative Sheet Names for ${entity.displayName}</h4>
              <p class="text-[11px] text-[var(--color-on-surface-variant)] mt-0.5">
                If an uploaded workbook has tabs matching any of these names, the analyser will prioritize this sheet.
              </p>
            </div>
            <div class="flex items-center gap-1.5">
              <input
                type="text"
                placeholder="Add sheet alias..."
                .value=${this.newSheetAlias}
                @input=${(/** @type {Event} */ e) => (this.newSheetAlias = /** @type {HTMLInputElement} */ (e.target).value)}
                @keydown=${(/** @type {KeyboardEvent} */ e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    this.handleAddSheetAlias(activeTab);
                  }
                }}
                class="bg-[var(--color-surface)] border border-[var(--color-outline-variant)] rounded-sm px-2.5 py-1 text-xs text-[var(--color-on-surface)] placeholder:text-[var(--color-on-surface-variant)] focus:outline-none focus:border-[var(--color-primary)] w-36 sm:w-48"
              />
              <button @click=${() => this.handleAddSheetAlias(activeTab)} class="btn-secondary text-xs py-1 px-2.5 flex items-center gap-1 shrink-0">
                ${icon(Plus, 'w-3.5 h-3.5')} Add
              </button>
            </div>
          </div>

          <div class="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
            ${entity.sheetAliases.map(
              alias => html`
                <span
                  class="inline-flex items-center gap-1 px-2 py-0.5 text-xs bg-[var(--color-surface)] border border-[var(--color-outline-variant)] rounded-sm text-[var(--color-on-surface)] group"
                >
                  <span class="font-mono text-[11px]">${alias}</span>
                  <button
                    @click=${() => this.handleRemoveSheetAlias(activeTab, alias)}
                    class="text-[var(--color-on-surface-variant)] hover:text-red-400 transition-colors ml-0.5"
                    title=${`Remove "${alias}"`}
                  >
                    ${icon(X, 'w-3 h-3')}
                  </button>
                </span>
              `,
            )}
          </div>
        </div>

        <div class="space-y-4">
          <div class="flex items-center justify-between">
            <h4 class="text-xs font-bold uppercase tracking-wider text-[var(--color-on-surface)]">
              Target Columns & Header Aliases (${filteredFields.length} field${filteredFields.length > 1 ? 's' : ''})
            </h4>
            <span class="text-[11px] text-[var(--color-on-surface-variant)]">Any column header matching these aliases will be mapped to the canonical field.</span>
          </div>

          ${filteredFields.length === 0
            ? html`<div class="p-8 text-center border border-[var(--color-outline-variant)] text-xs text-[var(--color-on-surface-variant)]">
                No fields or aliases matched "${searchQuery}".
              </div>`
            : filteredFields.map(field => {
                const inputKey = `${activeTab}_${field.targetField}`;
                const inputValue = this.fieldNewAliases[inputKey] || '';
                return html`
                  <div class="border border-[var(--color-outline-variant)] bg-[var(--color-surface-low)] p-4 rounded-sm transition-colors">
                    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-[var(--color-outline-variant)]">
                      <div class="flex items-center gap-2">
                        <span class="font-mono text-xs font-bold text-[var(--color-primary)]">${field.targetField}</span>
                        <span class="text-xs font-semibold text-[var(--color-on-surface)]">(${field.label})</span>
                        ${field.required
                          ? html`<span class="px-1.5 py-0.2 text-[9px] font-semibold uppercase bg-red-500/20 text-red-300 border border-red-500/30 rounded-xs">Required</span>`
                          : html`<span class="px-1.5 py-0.2 text-[9px] font-semibold uppercase bg-[var(--color-surface-high)] text-[var(--color-on-surface-variant)] rounded-xs">Optional</span>`}
                        <span
                          class="px-1.5 py-0.2 text-[9px] font-mono text-[var(--color-on-surface-variant)] bg-[var(--color-surface)] border border-[var(--color-outline-variant)] rounded-xs"
                          >type: ${field.type}</span
                        >
                      </div>

                      <div class="flex items-center gap-1.5">
                        <input
                          type="text"
                          placeholder=${`Add alias for ${field.targetField}...`}
                          .value=${inputValue}
                          @input=${(/** @type {Event} */ e) =>
                            (this.fieldNewAliases = { ...this.fieldNewAliases, [inputKey]: /** @type {HTMLInputElement} */ (e.target).value })}
                          @keydown=${(/** @type {KeyboardEvent} */ e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              this.handleAddFieldAlias(activeTab, field.targetField);
                            }
                          }}
                          class="bg-[var(--color-surface)] border border-[var(--color-outline-variant)] rounded-sm px-2.5 py-1 text-xs text-[var(--color-on-surface)] placeholder:text-[var(--color-on-surface-variant)] focus:outline-none focus:border-[var(--color-primary)] w-36 sm:w-52"
                        />
                        <button
                          @click=${() => this.handleAddFieldAlias(activeTab, field.targetField)}
                          class="btn-secondary text-xs py-1 px-2.5 flex items-center gap-1 shrink-0"
                        >
                          ${icon(Plus, 'w-3.5 h-3.5')} Add
                        </button>
                      </div>
                    </div>

                    <div class="mt-3 flex flex-wrap gap-1.5">
                      ${field.aliases.map(
                        alias => html`
                          <span
                            class="inline-flex items-center gap-1 px-2 py-0.5 text-xs bg-[var(--color-surface)] border border-[var(--color-outline-variant)] rounded-sm text-[var(--color-on-surface)] hover:border-[var(--color-primary)] transition-colors"
                          >
                            <span class="text-[11px]">"${alias}"</span>
                            <button
                              @click=${() => this.handleRemoveFieldAlias(activeTab, field.targetField, alias)}
                              class="text-[var(--color-on-surface-variant)] hover:text-red-400 transition-colors ml-0.5"
                              title=${`Remove alias "${alias}"`}
                            >
                              ${icon(X, 'w-3 h-3')}
                            </button>
                          </span>
                        `,
                      )}
                    </div>
                  </div>
                `;
              })}
        </div>
      </div>
    `;
  }

  renderDaysTab() {
    const draftConfig = this.draftConfig;
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    return html`
      <div class="space-y-6">
        <div class="bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)] p-4 rounded-sm">
          <h4 class="text-xs font-bold uppercase tracking-wider text-[var(--color-on-surface)] mb-1">Maximum Header Scan Depth</h4>
          <p class="text-xs text-[var(--color-on-surface-variant)] mb-3 leading-relaxed">
            Controls how many leading rows from row 0 to examine to locate column headers. This allows workbooks with multi-row corporate banners or
            disclaimers at the top to be parsed seamlessly.
          </p>

          <div class="flex items-center gap-3">
            <input
              type="number"
              min="1"
              max="100"
              .value=${String(draftConfig.maxHeaderScanRows)}
              @input=${(/** @type {Event} */ e) => this.handleScanDepthChange(parseInt(/** @type {HTMLInputElement} */ (e.target).value, 10))}
              class="bg-[var(--color-surface)] border border-[var(--color-outline-variant)] rounded-sm px-3 py-1.5 text-sm font-mono font-bold text-[var(--color-primary)] focus:outline-none focus:border-[var(--color-primary)] w-28"
            />
            <span class="text-xs text-[var(--color-on-surface-variant)]">rows (Default: 15 rows)</span>
          </div>
        </div>

        <div class="bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)] p-4 rounded-sm">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
            <div>
              <h4 class="text-xs font-bold uppercase tracking-wider text-[var(--color-on-surface)]">
                Day Normalization Dictionary (${Object.keys(draftConfig.dayAliases).length} aliases)
              </h4>
              <p class="text-[11px] text-[var(--color-on-surface-variant)] mt-0.5">
                Maps localized abbreviations or synonyms (e.g. "lun", "mardi", "mon") to the canonical standard day name.
              </p>
            </div>

            <div class="flex items-center gap-1.5">
              <input
                type="text"
                placeholder="e.g. jeudi_am"
                .value=${this.newDayAliasKey}
                @input=${(/** @type {Event} */ e) => (this.newDayAliasKey = /** @type {HTMLInputElement} */ (e.target).value)}
                class="bg-[var(--color-surface)] border border-[var(--color-outline-variant)] rounded-sm px-2.5 py-1 text-xs text-[var(--color-on-surface)] placeholder:text-[var(--color-on-surface-variant)] focus:outline-none focus:border-[var(--color-primary)] w-28 sm:w-36"
              />
              <select
                .value=${this.newDayTarget}
                @change=${(/** @type {Event} */ e) => (this.newDayTarget = /** @type {HTMLSelectElement} */ (e.target).value)}
                class="bg-[var(--color-surface)] border border-[var(--color-outline-variant)] rounded-sm px-2 py-1 text-xs text-[var(--color-on-surface)] focus:outline-none focus:border-[var(--color-primary)]"
              >
                ${days.map(d => html`<option value=${d} ?selected=${d === this.newDayTarget}>${d}</option>`)}
              </select>
              <button @click=${() => this.handleAddDayAlias()} class="btn-secondary text-xs py-1 px-2.5 flex items-center gap-1 shrink-0">
                ${icon(Plus, 'w-3.5 h-3.5')} Add
              </button>
            </div>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-72 overflow-y-auto pr-1">
            ${Object.entries(draftConfig.dayAliases).map(
              ([aliasKey, targetDay]) => html`
                <div class="flex items-center justify-between p-2 bg-[var(--color-surface)] border border-[var(--color-outline-variant)] rounded-sm text-xs">
                  <div class="flex flex-col">
                    <span class="font-mono font-semibold text-[var(--color-on-surface)] text-[11px]">"${aliasKey}"</span>
                    <span class="text-[10px] text-[var(--color-primary)]">→ ${targetDay}</span>
                  </div>
                  <button
                    @click=${() => this.handleRemoveDayAlias(aliasKey)}
                    class="text-[var(--color-on-surface-variant)] hover:text-red-400 p-1 transition-colors"
                    title=${`Remove "${aliasKey}"`}
                  >
                    ${icon(X, 'w-3 h-3')}
                  </button>
                </div>
              `,
            )}
          </div>
        </div>
      </div>
    `;
  }

  renderJsonTab() {
    return html`
      <div class="space-y-3 h-full flex flex-col">
        <div class="flex items-center justify-between text-xs">
          <span class="text-[var(--color-on-surface-variant)]">Edit or import the complete JSON mapping configuration directly:</span>
          <button @click=${() => this.handleCopyJson()} class="btn-secondary text-xs py-1 px-2.5 flex items-center gap-1">
            ${this.copiedSuccess ? icon(Check, 'w-3.5 h-3.5 text-emerald-400') : icon(Copy, 'w-3.5 h-3.5')}
            ${this.copiedSuccess ? 'Copied' : 'Copy JSON'}
          </button>
        </div>

        ${this.jsonError
          ? html`<div class="p-3 border border-red-500/40 bg-red-950/20 text-red-300 text-xs flex items-center gap-2 rounded-sm">
              ${icon(AlertCircle, 'w-4 h-4 text-red-400 shrink-0')}
              <span>JSON Error: ${this.jsonError}</span>
            </div>`
          : nothing}

        <textarea
          .value=${this.jsonText}
          @input=${(/** @type {Event} */ e) => this.handleJsonChange(/** @type {HTMLTextAreaElement} */ (e.target).value)}
          rows="18"
          class="w-full bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)] rounded-sm p-3 font-mono text-xs text-[var(--color-on-surface)] focus:outline-none focus:border-[var(--color-primary)] resize-y leading-relaxed"
          spellcheck="false"
        ></textarea>
      </div>
    `;
  }

  render() {
    if (!this.isOpen) return nothing;
    const { activeTab, draftConfig } = this;
    const isEntity = activeTab === 'zones' || activeTab === 'teams' || activeTab === 'constraints' || activeTab === 'departments';
    return html`
      <div
        id="mapping-config-modal-overlay"
        class="fixed inset-0 bg-black/80 z-[110] flex items-center justify-center p-4 backdrop-blur-xs animate-in fade-in duration-200"
      >
        <div
          id="mapping-config-modal-container"
          class="bg-[var(--color-surface)] border border-[var(--color-outline-variant)] w-full max-w-4xl max-h-[90vh] flex flex-col rounded-sm shadow-2xl overflow-hidden"
        >
          <div class="p-5 border-b border-[var(--color-outline-variant)] bg-[var(--color-surface-low)] flex items-center justify-between shrink-0">
            <div class="flex items-center gap-3">
              <div
                class="w-8 h-8 rounded-sm bg-[var(--color-surface-high)] text-[var(--color-primary)] flex items-center justify-center border border-[var(--color-outline-variant)]"
              >
                ${icon(SlidersHorizontal, 'w-4 h-4')}
              </div>
              <div>
                <div class="flex items-center gap-2">
                  <h3 class="text-sm font-bold uppercase tracking-wider text-[var(--color-on-surface)]">Many-to-One Excel Mapping Configuration</h3>
                  <span class="px-1.5 py-0.2 text-[10px] font-mono font-semibold bg-[var(--color-surface-high)] text-[var(--color-primary)] rounded-xs"
                    >v${draftConfig.version}</span
                  >
                </div>
                <p class="text-xs text-[var(--color-on-surface-variant)] mt-0.5">
                  Inspect and configure alternative column aliases, sheet names, and normalization rules.
                </p>
              </div>
            </div>

            <button
              id="btn-close-mapping-config"
              @click=${() => this.onClose()}
              class="p-1.5 text-[var(--color-on-surface-variant)] hover:text-[var(--color-on-surface)] hover:bg-[var(--color-surface-high)] rounded-sm transition-colors"
              title="Close editor"
            >
              ${icon(X, 'w-5 h-5')}
            </button>
          </div>

          <div
            class="px-5 py-3 border-b border-[var(--color-outline-variant)] bg-[var(--color-surface)] flex flex-wrap items-center justify-between gap-3 shrink-0"
          >
            <div class="flex gap-1">
              <button @click=${() => this.handleSwitchTab('zones')} class=${tabCls(activeTab === 'zones')}>
                ${icon(Building, 'w-3.5 h-3.5')} Zones & Spaces
              </button>
              <button @click=${() => this.handleSwitchTab('teams')} class=${tabCls(activeTab === 'teams')}>
                ${icon(Users, 'w-3.5 h-3.5')} Departments & sub-departments
              </button>
              <button @click=${() => this.handleSwitchTab('constraints')} class=${tabCls(activeTab === 'constraints')}>
                ${icon(Layers, 'w-3.5 h-3.5')} Presence & preferences
              </button>
              <button @click=${() => this.handleSwitchTab('departments')} class=${tabCls(activeTab === 'departments')}>
                ${icon(UserCog, 'w-3.5 h-3.5')} Department rules
              </button>
              <button @click=${() => this.handleSwitchTab('days')} class=${tabCls(activeTab === 'days')}>
                ${icon(Calendar, 'w-3.5 h-3.5')} Days & Depth
              </button>
              <button @click=${() => this.handleSwitchTab('json')} class=${tabCls(activeTab === 'json')}>
                ${icon(Code2, 'w-3.5 h-3.5')} JSON Code
              </button>
            </div>

            ${activeTab !== 'json'
              ? html`<div class="relative">
                  ${icon(Search, 'w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-on-surface-variant)]')}
                  <input
                    type="text"
                    placeholder="Filter fields or aliases..."
                    .value=${this.searchQuery}
                    @input=${(/** @type {Event} */ e) => (this.searchQuery = /** @type {HTMLInputElement} */ (e.target).value)}
                    class="bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)] rounded-sm pl-8 pr-3 py-1 text-xs text-[var(--color-on-surface)] placeholder:text-[var(--color-on-surface-variant)] focus:outline-none focus:border-[var(--color-primary)] w-48 sm:w-64"
                  />
                </div>`
              : nothing}
          </div>

          <div class="p-6 overflow-y-auto flex-1 space-y-6">
            ${isEntity ? this.renderEntityTab(/** @type {EntityKey} */ (activeTab)) : nothing}
            ${activeTab === 'days' ? this.renderDaysTab() : nothing}
            ${activeTab === 'json' ? this.renderJsonTab() : nothing}
          </div>

          <div
            class="p-4 border-t border-[var(--color-outline-variant)] bg-[var(--color-surface-low)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0"
          >
            <div class="flex items-center gap-2">
              <button
                @click=${() => this.handleReset()}
                class="text-xs text-[var(--color-on-surface-variant)] hover:text-red-400 flex items-center gap-1.5 transition-colors px-2 py-1"
                title="Reset all mapping rules to factory defaults"
              >
                ${icon(RotateCcw, 'w-3.5 h-3.5')}
                <span>Reset to Defaults</span>
              </button>

              ${this.hasActiveFile
                ? html`<span
                    class="text-[11px] text-emerald-400/90 flex items-center gap-1 bg-emerald-950/30 border border-emerald-500/20 px-2 py-0.5 rounded-xs"
                  >
                    ${icon(Sparkles, 'w-3 h-3')} Active workbook will be re-analyzed on save
                  </span>`
                : nothing}
            </div>

            <div class="flex items-center gap-2">
              <button @click=${() => this.onClose()} class="btn-secondary text-xs py-1.5 px-4">Cancel</button>
              <button
                id="btn-save-mapping-config"
                @click=${() => this.handleSave()}
                ?disabled=${activeTab === 'json' && Boolean(this.jsonError)}
                class="btn-primary text-xs py-1.5 px-4 flex items-center gap-1.5 font-semibold"
              >
                ${icon(Save, 'w-3.5 h-3.5')} Save & Apply Mapping
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }
}

define('ing-mapping-config-editor-modal', MappingConfigEditorModal);
