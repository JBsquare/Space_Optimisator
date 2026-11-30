/**
 * Working documents import: summary in the sidebar + a review dialog showing, for every piece of
 * information the model needs, which file / sheet / column it was found in (or that it is missing),
 * the role and columns detected in every sheet (with overrides), the business line → family table
 * and the checks raised during the import.
 */
/** @import { BusinessFamily } from '../types' */
/** @import { ExcelMappingConfig } from '../config/excelMappingConfig' */
/** @import { DetectedFile, SheetDetection, SheetOverride } from '../importer/detect' */
/** @import { SheetRole } from '../importer/roles' */
/** @import { FieldLineage, ImportIssue, ImportResult, ImportSettings, LineageStatus } from '../importer/assemble' */
import { html, nothing } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
import { repeat } from 'lit/directives/repeat.js';
import { live } from 'lit/directives/live.js';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  Info,
  RotateCcw,
  Search,
  ShieldOff,
  Trash2,
  X,
} from '../ui/icon-data.js';
import { AppElement, define } from '../ui/app-element.js';
import { icon } from '../ui/icons.js';
import { BUSINESS_FAMILIES } from '../types.js';
import { allRoleDefinitions } from '../importer/detect.js';
import { ROLE_LABELS, SELECTABLE_ROLES } from '../importer/roles.js';

/** @type {Record<LineageStatus, { label: string; color: string; bg: string }>} */
const STATUS_META = {
  found: { label: 'Found', color: 'var(--status-success-text)', bg: 'var(--status-success-badge-bg)' },
  derived: { label: 'Derived', color: 'var(--status-success-text)', bg: 'var(--status-success-badge-bg)' },
  app: { label: 'App format', color: 'var(--color-primary)', bg: 'var(--color-surface-high)' },
  default: { label: 'Default', color: 'var(--color-on-surface-variant)', bg: 'var(--color-surface-high)' },
  missing: { label: 'Missing', color: 'var(--status-warn-text)', bg: 'var(--status-warn-badge-bg)' },
};

/** @type {Partial<Record<SheetRole, string>>} */
const ROLE_TONE = {
  ignore: 'var(--color-on-surface-variant)',
  allocation: 'var(--color-primary)',
};

/** @param {LineageStatus} status */
const statusBadge = status => {
  const m = STATUS_META[status];
  return html`<span class="px-1.5 py-0.5 text-[10px] font-semibold rounded-xs whitespace-nowrap" style=${styleMap({ color: m.color, background: m.bg })}>${m.label}</span>`;
};

/** @param {ImportIssue['severity']} severity */
const issueIcon = severity => {
  if (severity === 'error') return icon(AlertCircle, 'w-3.5 h-3.5 shrink-0 mt-0.5', { style: { color: 'var(--status-error-text)' } });
  if (severity === 'warning') return icon(AlertTriangle, 'w-3.5 h-3.5 shrink-0 mt-0.5', { style: { color: 'var(--status-warn-text)' } });
  return icon(Info, 'w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--color-on-surface-variant)]');
};

/**
 * @param {string} label
 * @param {string} value
 */
const stat = (label, value) => html`<div class="bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)] rounded-xs px-2 py-1">
  <div class="text-[10px] uppercase tracking-wider text-[var(--color-on-surface-variant)]">${label}</div>
  <div class="font-semibold text-[var(--color-on-surface)]">${value}</div>
</div>`;

/**
 * @param {'error' | 'warn' | 'info' | 'ok'} tone
 * @param {string} text
 */
const chip = (tone, text) => {
  const style =
    tone === 'error'
      ? { color: 'var(--status-error-badge-text)', background: 'var(--status-error-badge-bg)' }
      : tone === 'warn'
        ? { color: 'var(--status-warn-badge-text)', background: 'var(--status-warn-badge-bg)' }
        : tone === 'ok'
          ? { color: 'var(--status-success-badge-text)', background: 'var(--status-success-badge-bg)' }
          : { color: 'var(--color-on-surface-variant)', background: 'var(--color-surface-high)' };
  return html`<span class="px-1.5 py-0.5 rounded-xs font-semibold" style=${styleMap(style)}>${text}</span>`;
};

/** @typedef {'mapping' | 'sheets' | 'families' | 'checks'} Tab */

export class SourceImportPanel extends AppElement {
  static properties = {
    files: { attribute: false },
    result: { attribute: false },
    settings: { attribute: false },
    onSettingsChange: { attribute: false },
    overrides: { attribute: false },
    onOverride: { attribute: false },
    onRemoveFile: { attribute: false },
    onClear: { attribute: false },
    mappingConfig: { attribute: false },
    notes: { attribute: false },
    onShowRawFiles: { attribute: false },
    dialog: { state: true },
  };

  constructor() {
    super();
    /** @type {DetectedFile[]} */
    this.files = [];
    /** @type {ImportResult | null} */
    this.result = null;
    /** @type {ImportSettings} */
    this.settings = /** @type {ImportSettings} */ ({});
    /** @type {(s: ImportSettings) => void} */
    this.onSettingsChange = () => {};
    /** @type {Record<string, SheetOverride>} */
    this.overrides = {};
    /** @type {(key: string, o: SheetOverride | null) => void} */
    this.onOverride = () => {};
    /** @type {(index: number) => void} */
    this.onRemoveFile = () => {};
    /** @type {() => void} */
    this.onClear = () => {};
    /** @type {ExcelMappingConfig} */
    this.mappingConfig = /** @type {ExcelMappingConfig} */ (/** @type {unknown} */ (null));
    /** @type {string[]} */
    this.notes = [];
    /** @type {(() => void) | undefined} */
    this.onShowRawFiles = undefined;
    /** @type {Tab | null} */
    this.dialog = null;
  }

  render() {
    const { files, result, notes } = this;
    if (!files.length && !notes.length) return nothing;

    const counts = { error: 0, warning: 0, info: 0 };
    result?.issues.forEach(i => counts[i.severity]++);
    const missing = result?.lineage.filter(l => l.status === 'missing') ?? [];
    const unmappedLines = result?.businessLines.filter(b => !b.family).length ?? 0;
    const usedKeys = new Set(Object.values(result?.used ?? {}).flatMap(l => (l ?? []).map(d => d.key)));

    return html`<div id="source-import-panel" class="border border-[var(--color-outline-variant)] bg-[var(--color-surface)] p-4 rounded-sm">
      <div class="flex items-start justify-between gap-2 mb-3">
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="w-7 h-7 rounded-sm bg-[var(--color-surface-high)] text-[var(--color-primary)] flex items-center justify-center shrink-0">
            ${icon(FileSpreadsheet, 'w-4 h-4')}
          </div>
          <div class="min-w-0">
            <h4 class="text-xs font-bold uppercase tracking-wider text-[var(--color-on-surface)]">Working documents</h4>
            <p class="text-[11px] text-[var(--color-on-surface-variant)]">${files.length} file${files.length === 1 ? '' : 's'} · ${result?.stats.sheetsUsed ?? 0} table${result?.stats.sheetsUsed === 1 ? '' : 's'} used</p>
          </div>
        </div>
        <button type="button" @click=${() => this.onClear()} class="text-[11px] text-[var(--color-on-surface-variant)] hover:text-[var(--status-error-text)] flex items-center gap-1" title="Remove all uploaded documents">
          ${icon(Trash2, 'w-3 h-3')} Clear
        </button>
      </div>

      <ul class="flex flex-col gap-2 mb-3" data-testid="source-file-list">
        ${repeat(
          files,
          f => f.index,
          f => html`<li class="text-[11px] border border-[var(--color-outline-variant)] rounded-xs px-2 py-1.5 bg-[var(--color-surface-low)]">
            <div class="flex items-center justify-between gap-2">
              <span class="font-semibold truncate text-[var(--color-on-surface)]" title=${f.name}>${f.name}</span>
              <button type="button" @click=${() => this.onRemoveFile(f.index)} class="text-[var(--color-on-surface-variant)] hover:text-[var(--status-error-text)] shrink-0" title="Remove this file" aria-label=${`Remove ${f.name}`}>
                ${icon(X, 'w-3 h-3')}
              </button>
            </div>
            <div class="flex flex-wrap gap-1 mt-1">
              ${f.sheets.map(s => {
                const duplicate = Boolean(result) && s.role !== 'ignore' && s.role !== 'allocation' && s.missing.length === 0 && !usedKeys.has(s.key);
                const ignored = s.role === 'ignore' || s.missing.length > 0 || duplicate;
                return html`<span
                  class="px-1.5 py-0.5 rounded-xs border text-[10px]"
                  style=${styleMap({
                    borderColor: 'var(--color-outline-variant)',
                    color: ignored ? 'var(--color-on-surface-variant)' : (ROLE_TONE[s.role] ?? 'var(--color-on-surface)'),
                    opacity: ignored ? '0.7' : '1',
                  })}
                  title=${`${s.sheetName}: ${ROLE_LABELS[s.role]}${s.missing.length ? ` (missing: ${s.missing.join(', ')})` : ''}`}
                  >${s.sheetName} → ${duplicate ? `${ROLE_LABELS[s.role]} (not used: another one is)` : ignored ? 'not used' : ROLE_LABELS[s.role]}${s.overridden ? ' ✎' : ''}</span
                >`;
              })}
            </div>
          </li>`,
        )}
      </ul>

      ${this.onShowRawFiles && files.length > 0
        ? html`<button type="button" @click=${() => this.onShowRawFiles?.()} class="text-[11px] text-[var(--color-primary)] underline mb-3" data-testid="panel-raw-files">View the raw files</button>`
        : nothing}
      ${notes.map(n => html`<p class="text-[11px] text-[var(--color-primary)] mb-2">${n}</p>`)}
      ${result
        ? html`<div class="grid grid-cols-2 gap-1.5 mb-3 text-[11px]" data-testid="source-import-stats">
              ${stat('Zones', `${result.stats.zones} · ${result.stats.seats.toLocaleString('en')} seats`)}
              ${stat('Sub-departments', `${result.stats.units} · ${result.stats.people.toLocaleString('en')} people`)}
            </div>

            <div class="flex flex-wrap gap-1.5 mb-3 text-[11px]">
              ${counts.error > 0 ? chip('error', `${counts.error} error${counts.error > 1 ? 's' : ''}`) : nothing}
              ${counts.warning > 0 ? chip('warn', `${counts.warning} to check`) : nothing}
              ${counts.info > 0 ? chip('info', `${counts.info} note${counts.info > 1 ? 's' : ''}`) : nothing}
              ${counts.error + counts.warning + counts.info === 0 ? chip('ok', 'No issue') : nothing}
            </div>

            ${result.issues
              .filter(i => i.severity === 'error')
              .map(
                i => html`<p class="flex gap-1.5 text-[11px] mb-2" style=${styleMap({ color: 'var(--status-error-text)' })}>${issueIcon('error')} ${i.message}</p>`,
              )}
            ${missing.length > 0
              ? html`<p class="text-[11px] text-[var(--color-on-surface-variant)] mb-3"><span class="font-semibold" style=${styleMap({ color: 'var(--status-warn-text)' })}>Not in the documents:</span> ${missing
                    .map(m => m.label)
                    .join(', ')}. Enter them in the editor or upload a file that holds them.</p>`
              : nothing}
            ${unmappedLines > 0
              ? html`<p class="text-[11px] text-[var(--color-on-surface-variant)] mb-3">${unmappedLines} business line${unmappedLines > 1 ? 's have' : ' has'} no business family yet. <button type="button" class="underline text-[var(--color-primary)]" @click=${() => (this.dialog = 'families')}>Set families</button></p>`
              : nothing}`
        : nothing}

      <div class="grid grid-cols-2 gap-2">
        <button type="button" id="btn-review-import" class="btn-secondary text-xs py-1.5 flex items-center justify-center gap-1.5" @click=${() => (this.dialog = 'mapping')}>
          ${icon(Search, 'w-3.5 h-3.5')} Review mapping
        </button>
        <button type="button" class="btn-secondary text-xs py-1.5 flex items-center justify-center gap-1.5" @click=${() => (this.dialog = 'checks')}>
          ${icon(AlertTriangle, 'w-3.5 h-3.5')} Checks
        </button>
      </div>

      ${this.dialog ? this.renderDialog(this.dialog) : nothing}
    </div>`;
  }

  /** @param {Tab} tab */
  renderDialog(tab) {
    const { result } = this;
    const close = () => (this.dialog = null);
    /** @type {{ key: Tab; label: string }[]} */
    const tabs = [
      { key: 'mapping', label: 'Where each information comes from' },
      { key: 'sheets', label: 'Files, sheets & columns' },
      { key: 'families', label: 'Perimeter & business families' },
      { key: 'checks', label: `Checks${result ? ` (${result.issues.length})` : ''}` },
    ];
    return html`<div class="fixed inset-0 bg-black/80 z-[110] flex items-center justify-center p-4 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label="Import review" @click=${close}>
      <div
        id="import-review-dialog"
        class="bg-[var(--color-surface)] border border-[var(--color-outline-variant)] w-full max-w-6xl max-h-[90vh] flex flex-col rounded-sm shadow-2xl overflow-hidden"
        @click=${(/** @type {Event} */ e) => e.stopPropagation()}
      >
        <div class="flex items-center justify-between gap-4 px-5 py-3 border-b border-[var(--color-outline-variant)] shrink-0">
          <div>
            <h3 class="text-sm font-bold text-[var(--color-on-surface)]">Import of the working documents</h3>
            <p class="text-[11px] text-[var(--color-on-surface-variant)]">Files are read in the browser only. Personal data columns (names, e-mails, gender, language, supervisor) are never read; People IDs are only counted.</p>
          </div>
          <button type="button" @click=${close} class="p-1 text-[var(--color-on-surface-variant)] hover:text-[var(--color-on-surface)]" aria-label="Close">
            ${icon(X, 'w-4 h-4')}
          </button>
        </div>
        <div class="flex gap-1 px-5 pt-3 border-b border-[var(--color-outline-variant)] overflow-x-auto overflow-y-hidden shrink-0">
          ${tabs.map(
            t =>
              html`<button
                type="button"
                @click=${() => (this.dialog = t.key)}
                class=${`text-xs px-3 py-2 border-b-2 whitespace-nowrap ${tab === t.key ? 'border-[var(--color-primary)] text-[var(--color-on-surface)] font-semibold' : 'border-transparent text-[var(--color-on-surface-variant)] hover:text-[var(--color-on-surface)]'}`}
              >${t.label}</button>`,
          )}
        </div>
        <div class="overflow-y-auto p-5 flex-1">
          ${tab === 'mapping' ? this.renderLineage(result?.lineage ?? []) : nothing}
          ${tab === 'sheets' ? this.renderSheets() : nothing}
          ${tab === 'families' ? this.renderFamilies() : nothing}
          ${tab === 'checks' ? this.renderChecks(result?.issues ?? []) : nothing}
        </div>
      </div>
    </div>`;
  }

  /** @param {FieldLineage[]} lineage */
  renderLineage(lineage) {
    const groups = [...new Set(lineage.map(l => l.group))];
    if (!lineage.length) return html`<p class="text-xs text-[var(--color-on-surface-variant)]">Upload documents to see the mapping.</p>`;
    return html`<div class="flex flex-col gap-5" data-testid="lineage-table">
      ${groups.map(
        g => html`<section>
          <h4 class="text-[11px] font-bold uppercase tracking-wider text-[var(--color-on-surface-variant)] mb-1.5">${g}</h4>
          <div class="overflow-x-auto">
            <table class="w-full text-[11px] border-collapse">
              <thead>
                <tr class="text-left text-[var(--color-on-surface-variant)]">
                  <th class="py-1 pr-3 font-semibold w-48">Information</th>
                  <th class="py-1 pr-3 font-semibold w-24">Status</th>
                  <th class="py-1 pr-3 font-semibold">Found in (file › sheet › column)</th>
                  <th class="py-1 pr-3 font-semibold">Rule</th>
                  <th class="py-1 font-semibold w-40">Coverage</th>
                </tr>
              </thead>
              <tbody>
                ${lineage
                  .filter(l => l.group === g)
                  .map(
                    l => html`<tr class="border-t border-[var(--color-outline-variant)] align-top">
                      <td class="py-1.5 pr-3 font-semibold text-[var(--color-on-surface)]">${l.label}</td>
                      <td class="py-1.5 pr-3">${statusBadge(l.status)}</td>
                      <td class="py-1.5 pr-3 text-[var(--color-on-surface)]">
                        ${l.sources.length
                          ? html`<ul class="flex flex-col gap-0.5">
                              ${l.sources.map(s => html`<li class="break-words">${s}</li>`)}
                            </ul>`
                          : html`<span class="text-[var(--color-on-surface-variant)]">—</span>`}
                      </td>
                      <td class="py-1.5 pr-3 text-[var(--color-on-surface-variant)]">${l.rule ?? ''}</td>
                      <td class="py-1.5 text-[var(--color-on-surface-variant)]">${l.coverage ?? ''}</td>
                    </tr>`,
                  )}
              </tbody>
            </table>
          </div>
        </section>`,
      )}
    </div>`;
  }

  renderSheets() {
    const { files, overrides, mappingConfig } = this;
    const defs = allRoleDefinitions(mappingConfig);
    return html`<div class="flex flex-col gap-4" data-testid="sheets-tab">
      ${repeat(
        files,
        f => f.index,
        f => html`<section>
          <h4 class="text-xs font-bold text-[var(--color-on-surface)] mb-2 flex items-center gap-1.5">
            ${icon(FileSpreadsheet, 'w-3.5 h-3.5 text-[var(--color-primary)]')} ${f.name}
          </h4>
          ${f.kind === 'allocation'
            ? html`<p class="text-[11px] text-[var(--color-on-surface-variant)] ml-5">Allocation exported by the tool: added to the scenario comparison.</p>`
            : html`<div class="flex flex-col gap-2 ml-5">
                ${repeat(
                  f.sheets,
                  s => s.key,
                  s => html`<ing-source-sheet-card
                    .sheet=${s}
                    .override=${overrides[s.key]}
                    .onOverride=${(/** @type {SheetOverride | null} */ o) => this.onOverride(s.key, o)}
                    .fields=${defs.find(d => d.role === s.role)?.fields ?? []}
                  ></ing-source-sheet-card>`,
                )}
              </div>`}
        </section>`,
      )}
    </div>`;
  }

  renderFamilies() {
    const { result, settings } = this;
    const lines = result?.businessLines ?? [];
    /**
     * @param {string} key
     * @param {BusinessFamily | ''} family
     */
    const setFamily = (key, family) => this.onSettingsChange({ ...settings, familyByBusinessLine: { ...settings.familyByBusinessLine, [key]: family } });
    const applySuggestions = () => {
      const next = { ...settings.familyByBusinessLine };
      for (const l of lines) if (!l.family && l.suggestion) next[l.key] = l.suggestion;
      this.onSettingsChange({ ...settings, familyByBusinessLine: next });
    };
    return html`<div class="flex flex-col gap-5 text-xs" data-testid="families-tab">
      <section>
        <h4 class="text-[11px] font-bold uppercase tracking-wider text-[var(--color-on-surface-variant)] mb-2">Perimeter of the people list</h4>
        <div class="flex flex-wrap items-center gap-3">
          <label class="flex items-center gap-2">
            Work location contains
            <input
              type="text"
              .value=${live(settings.perimeter ?? '')}
              @input=${(/** @type {InputEvent} */ e) => this.onSettingsChange({ ...settings, perimeter: /** @type {HTMLInputElement} */ (e.target).value })}
              class="w-40 bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)] rounded-xs px-2 py-1 text-[var(--color-on-surface)]"
              data-testid="perimeter-input"
            />
          </label>
          <label class="flex items-center gap-1.5">
            <input
              type="checkbox"
              .checked=${live(Boolean(settings.latestMonthOnly))}
              @change=${(/** @type {Event} */ e) => this.onSettingsChange({ ...settings, latestMonthOnly: /** @type {HTMLInputElement} */ (e.target).checked })}
            />
            Latest month only
          </label>
          ${result
            ? html`<span class="text-[var(--color-on-surface-variant)]">${result.stats.peopleRowsKept.toLocaleString('en')} of ${result.stats.peopleRowsRead.toLocaleString('en')} rows kept${result.stats.perimeterColumn
                  ? ` (column "${result.stats.perimeterColumn}")`
                  : ''}${result.stats.monthKept ? `, month ${result.stats.monthKept}` : ''}</span>`
            : nothing}
        </div>
        <p class="text-[11px] text-[var(--color-on-surface-variant)] mt-1">Empty = every row counted. The same text also names the building of the capacity file when it appears in its file name.</p>
      </section>
      <section>
        <div class="flex items-center justify-between mb-2">
          <h4 class="text-[11px] font-bold uppercase tracking-wider text-[var(--color-on-surface-variant)]">Business line → business family</h4>
          ${lines.some(l => !l.family && l.suggestion)
            ? html`<button type="button" class="btn-secondary text-[11px] px-2 py-1" @click=${applySuggestions} data-testid="apply-family-suggestions">Apply suggestions to empty rows</button>`
            : nothing}
        </div>
        ${lines.length === 0
          ? html`<p class="text-[var(--color-on-surface-variant)]">No business line column in the uploaded documents.</p>`
          : html`<table class="w-full border-collapse text-[11px]">
              <thead>
                <tr class="text-left text-[var(--color-on-surface-variant)]">
                  <th class="py-1 pr-2 font-semibold">Business line</th>
                  <th class="py-1 pr-2 font-semibold w-24">Departments</th>
                  <th class="py-1 pr-2 font-semibold w-20">People</th>
                  <th class="py-1 pr-2 font-semibold w-56">Business family</th>
                  <th class="py-1 font-semibold w-48">Suggestion</th>
                </tr>
              </thead>
              <tbody>
                ${repeat(
                  lines,
                  l => l.key,
                  l => html`<tr class="border-t border-[var(--color-outline-variant)]">
                    <td class="py-1 pr-2 text-[var(--color-on-surface)]">${l.line}</td>
                    <td class="py-1 pr-2">${l.departments}</td>
                    <td class="py-1 pr-2">${l.people}</td>
                    <td class="py-1 pr-2">
                      <select
                        .value=${live(l.family)}
                        @change=${(/** @type {Event} */ e) => setFamily(l.key, /** @type {BusinessFamily | ''} */ (/** @type {HTMLSelectElement} */ (e.target).value))}
                        class="w-full bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)] rounded-xs px-1 py-0.5 text-[var(--color-on-surface)]"
                        aria-label=${`Business family of ${l.line}`}
                      >
                        <option value="" ?selected=${l.family === ''}>— none —</option>
                        ${BUSINESS_FAMILIES.map(f => html`<option value=${f} ?selected=${l.family === f}>${f}</option>`)}
                      </select>
                    </td>
                    <td class="py-1 text-[var(--color-on-surface-variant)]">${l.suggestion ?? '—'}</td>
                  </tr>`,
                )}
              </tbody>
            </table>`}
        <p class="text-[11px] text-[var(--color-on-surface-variant)] mt-2">Each department gets the family of its main business line (a family set in a Department rules sheet is kept). Suggestions are only based on the name of the business line: check them. Choices are remembered in this browser.</p>
      </section>
    </div>`;
  }

  /** @param {ImportIssue[]} issues */
  renderChecks(issues) {
    if (!issues.length)
      return html`<p class="text-xs flex items-center gap-1.5" style=${styleMap({ color: 'var(--status-success-text)' })}>
        ${icon(CheckCircle2, 'w-4 h-4')} No issue found during the import.
      </p>`;
    const order = { error: 0, warning: 1, info: 2 };
    const sorted = [...issues].sort((a, b) => order[a.severity] - order[b.severity]);
    return html`<ul class="flex flex-col gap-2" data-testid="import-checks">
      ${repeat(
        sorted,
        (_, n) => n,
        i => html`<ing-source-issue-row .issue=${i}></ing-source-issue-row>`,
      )}
    </ul>`;
  }
}
define('ing-source-import-panel', SourceImportPanel);

/** One sheet of the "Files, sheets & columns" tab: role, header row and column overrides. */
class SourceSheetCard extends AppElement {
  static properties = {
    sheet: { attribute: false },
    override: { attribute: false },
    onOverride: { attribute: false },
    fields: { attribute: false },
    open: { state: true },
  };

  constructor() {
    super();
    /** @type {SheetDetection} */
    this.sheet = /** @type {SheetDetection} */ (/** @type {unknown} */ (null));
    /** @type {SheetOverride | undefined} */
    this.override = undefined;
    /** @type {(o: SheetOverride | null) => void} */
    this.onOverride = () => {};
    /** @type {{ key: string; label: string; required?: boolean; use?: string; note?: string }[]} */
    this.fields = [];
    /** @type {boolean | undefined} Open state, initialised from the sheet's role when first shown. */
    this.open = undefined;
  }

  /** @param {Map<string, unknown>} changed */
  willUpdate(changed) {
    if (this.open === undefined && this.sheet) this.open = this.sheet.role !== 'ignore';
  }

  render() {
    const s = this.sheet;
    if (!s) return nothing;
    const { override, fields } = this;
    const open = Boolean(this.open);
    const personal = new Set(s.personalColumns);
    const mappedCols = new Set([...Object.values(s.columns).map(c => c.columnIndex), ...s.dayColumns.map(d => d.index)]);
    const unused = s.headers.map((h, i) => ({ h, i })).filter(({ h, i }) => h && !personal.has(i) && !mappedCols.has(i));
    /** @param {SheetRole} role */
    const setRole = role => this.onOverride(role === s.autoRole && !override?.headerRow ? null : { role });
    /**
     * @param {string} field
     * @param {number | null} idx
     */
    const setColumn = (field, idx) => this.onOverride({ ...override, role: override?.role ?? s.role, columns: { ...(override?.columns ?? {}), [field]: idx } });
    const options = s.headers.map((h, i) => ({ h, i })).filter(({ h, i }) => h && !personal.has(i));

    return html`<div class="border border-[var(--color-outline-variant)] rounded-xs bg-[var(--color-surface-low)]" data-testid=${`sheet-card-${s.sheetName}`}>
      <div class="flex flex-wrap items-center gap-2 px-3 py-2">
        <button type="button" @click=${() => (this.open = !open)} class="flex items-center gap-1 text-xs font-semibold text-[var(--color-on-surface)]" aria-expanded=${String(open)}>
          ${open ? icon(ChevronDown, 'w-3.5 h-3.5') : icon(ChevronRight, 'w-3.5 h-3.5')}
          ${s.sheetName}
        </button>
        <span class="text-[10px] text-[var(--color-on-surface-variant)]">${s.dataRows} row${s.dataRows === 1 ? '' : 's'}${s.role !== 'ignore'
            ? ` · header row ${s.headerRowIndex + 1} · confidence ${s.confidence}%`
            : ''}</span>
        <div class="ml-auto flex items-center gap-2">
          <label class="text-[10px] text-[var(--color-on-surface-variant)]" for=${`role-${s.key}`}>Holds</label>
          <select
            id=${`role-${s.key}`}
            .value=${live(s.role)}
            @change=${(/** @type {Event} */ e) => setRole(/** @type {SheetRole} */ (/** @type {HTMLSelectElement} */ (e.target).value))}
            class="text-[11px] bg-[var(--color-surface)] border border-[var(--color-outline-variant)] rounded-xs px-1.5 py-1 text-[var(--color-on-surface)]"
            data-testid="sheet-role-select"
          >
            ${SELECTABLE_ROLES.map(
              r => html`<option value=${r} ?selected=${r === s.role}>${ROLE_LABELS[r]}${r === s.autoRole && s.overridden ? ' (detected)' : ''}</option>`,
            )}
          </select>
          ${s.role !== 'ignore'
            ? html`<label class="text-[10px] text-[var(--color-on-surface-variant)] flex items-center gap-1">
                Header row
                <input
                  type="number"
                  min="1"
                  .value=${live(String(s.headerRowIndex + 1))}
                  @input=${(/** @type {InputEvent} */ e) => {
                    const n = Math.max(1, Number(/** @type {HTMLInputElement} */ (e.target).value) || 1);
                    this.onOverride({ role: s.role, headerRow: n - 1 });
                  }}
                  class="w-12 text-[11px] bg-[var(--color-surface)] border border-[var(--color-outline-variant)] rounded-xs px-1 py-0.5 text-[var(--color-on-surface)]"
                />
              </label>`
            : nothing}
          ${s.overridden
            ? html`<button type="button" @click=${() => this.onOverride(null)} class="text-[10px] flex items-center gap-1 text-[var(--color-primary)]" title="Back to the automatic detection">
                ${icon(RotateCcw, 'w-3 h-3')} Auto
              </button>`
            : nothing}
        </div>
      </div>
      ${open
        ? html`<div class="px-3 pb-3 text-[11px]">
            ${s.note ? html`<p class="text-[var(--color-on-surface-variant)] mb-1">${s.note}</p>` : nothing}
            ${s.missing.length > 0
              ? html`<p class="mb-2" style=${styleMap({ color: 'var(--status-warn-text)' })}>Not used: missing ${s.missing.join(', ')}. Pick the columns below or change what the sheet holds.</p>`
              : nothing}
            ${s.layout === 'matrix'
              ? html`<p class="mb-2 text-[var(--color-on-surface-variant)]">Read as a matrix: names down the first column and across the header; a mark in a cell links the two.</p>`
              : nothing}
            ${s.role !== 'ignore' && s.layout !== 'matrix' && fields.length > 0
              ? html`<table class="w-full border-collapse mb-2">
                  <thead>
                    <tr class="text-left text-[var(--color-on-surface-variant)]">
                      <th class="py-1 pr-2 font-semibold w-56">Information</th>
                      <th class="py-1 pr-2 font-semibold w-56">Column</th>
                      <th class="py-1 font-semibold">Examples · use</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${fields.map(f => {
                      const c = s.columns[f.key];
                      const value = c ? String(c.columnIndex) : '';
                      return html`<tr class="border-t border-[var(--color-outline-variant)] align-top">
                        <td class="py-1 pr-2 text-[var(--color-on-surface)]">${f.label}${f.required
                            ? html`<span style=${styleMap({ color: 'var(--status-warn-text)' })}> *</span>`
                            : nothing}</td>
                        <td class="py-1 pr-2">
                          <select
                            .value=${live(value)}
                            @change=${(/** @type {Event} */ e) => {
                              const v = /** @type {HTMLSelectElement} */ (e.target).value;
                              setColumn(f.key, v === '' ? null : Number(v));
                            }}
                            class="w-full text-[11px] bg-[var(--color-surface)] border border-[var(--color-outline-variant)] rounded-xs px-1 py-0.5 text-[var(--color-on-surface)]"
                            aria-label=${`Column for ${f.label}`}
                          >
                            <option value="" ?selected=${value === ''}>— not in this sheet —</option>
                            ${options.map(o => html`<option value=${String(o.i)} ?selected=${value === String(o.i)}>${o.h}</option>`)}
                          </select>
                        </td>
                        <td class="py-1 text-[var(--color-on-surface-variant)]">${c?.sampleValues.length
                            ? html`<span class="text-[var(--color-on-surface)]">${c.sampleValues.map(String).join(' · ')}</span>`
                            : nothing}${f.use === 'not_used' || f.use === 'filter' || f.use === 'count' || f.note
                            ? html`<span>${c?.sampleValues.length ? ' — ' : ''}${f.use === 'not_used'
                                  ? 'recognised, not used'
                                  : f.use === 'filter'
                                    ? 'filter'
                                    : f.use === 'count'
                                      ? 'counted only'
                                      : ''}${f.note ? `${f.use && f.use !== 'load' ? ': ' : ''}${f.note}` : ''}</span>`
                            : nothing}</td>
                      </tr>`;
                    })}
                  </tbody>
                </table>`
              : nothing}
            ${s.dayColumns.length > 0
              ? html`<p class="mb-1 text-[var(--color-on-surface)]">People present per day: ${s.dayColumns.map(d => `${d.header} → ${d.day}`).join(', ')}</p>`
              : nothing}
            ${s.personalColumns.length > 0
              ? html`<p class="mb-1 flex items-start gap-1 text-[var(--color-on-surface-variant)]">
                  ${icon(ShieldOff, 'w-3 h-3 mt-0.5 shrink-0')}
                  Personal data, never read: ${s.personalColumns.map(i => s.headers[i]).join(', ')}
                </p>`
              : nothing}
            ${s.role !== 'ignore' && unused.length > 0
              ? html`<p class="text-[var(--color-on-surface-variant)]">Other columns, not used: ${unused.map(u => u.h).join(', ')}</p>`
              : nothing}
          </div>`
        : nothing}
    </div>`;
  }
}
define('ing-source-sheet-card', SourceSheetCard);

/** One check of the import, with its details folded. */
class SourceIssueRow extends AppElement {
  static properties = {
    issue: { attribute: false },
    open: { state: true },
  };

  constructor() {
    super();
    /** @type {ImportIssue} */
    this.issue = /** @type {ImportIssue} */ (/** @type {unknown} */ (null));
    this.open = false;
  }

  render() {
    const issue = this.issue;
    if (!issue) return nothing;
    const open = this.open;
    return html`<li class="text-xs border border-[var(--color-outline-variant)] rounded-xs px-3 py-2 bg-[var(--color-surface-low)]">
      <div class="flex gap-2">
        ${issueIcon(issue.severity)}
        <div class="flex-1">
          <p class="text-[var(--color-on-surface)]">${issue.message}</p>
          ${issue.details?.length
            ? html`<button type="button" @click=${() => (this.open = !open)} class="text-[11px] text-[var(--color-primary)] mt-1">${open
                  ? 'Hide'
                  : `Show ${issue.details.length} item${issue.details.length > 1 ? 's' : ''}`}</button>`
            : nothing}
          ${open
            ? html`<ul class="mt-1 text-[11px] text-[var(--color-on-surface-variant)] list-disc pl-4 max-h-48 overflow-y-auto">
                ${(issue.details ?? []).map(d => html`<li>${d}</li>`)}
              </ul>`
            : nothing}
        </div>
      </div>
    </li>`;
  }
}
define('ing-source-issue-row', SourceIssueRow);
