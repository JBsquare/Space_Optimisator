/**
 * Pre-Flight Validation Report Component
 * Displays logical error checks, warnings, and descriptive feedback
 * to the user before running optimization.
 */
/** @import { ValidationReport, ValidationIssue } from '../types' */
import { html, nothing } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
import { AlertCircle, AlertTriangle, Building, CheckCircle2, ChevronDown, ChevronUp, ShieldAlert, SlidersHorizontal, Users, Wrench } from '../ui/icon-data.js';
import { AppElement, define } from '../ui/app-element.js';
import { icon } from '../ui/icons.js';

/** @typedef {'zones' | 'teams' | 'constraints' | 'departments'} EditorTabKey */

/** @param {ValidationIssue['category']} category */
const getCategoryIcon = category => {
  switch (category) {
    case 'zone':
      return icon(Building, 'w-3.5 h-3.5');
    case 'team':
      return icon(Users, 'w-3.5 h-3.5');
    case 'constraint':
      return icon(SlidersHorizontal, 'w-3.5 h-3.5');
    case 'department':
      return icon(Users, 'w-3.5 h-3.5');
    case 'capacity':
      return icon(ShieldAlert, 'w-3.5 h-3.5');
    default:
      return icon(AlertCircle, 'w-3.5 h-3.5');
  }
};

/**
 * @param {ValidationIssue['category']} category
 * @returns {EditorTabKey}
 */
const getTargetTab = category => {
  if (category === 'zone') return 'zones';
  if (category === 'team') return 'teams';
  if (category === 'department') return 'departments';
  return 'constraints';
};

const badge = (/** @type {string} */ kind) => ({
  backgroundColor: `var(--status-${kind}-badge-bg)`,
  color: `var(--status-${kind}-badge-text)`,
  borderColor: `var(--status-${kind}-border)`,
});

export class ValidationReportView extends AppElement {
  static properties = {
    report: { attribute: false },
    onOpenEditorTab: { attribute: false },
    isExpanded: { state: true },
    filterSeverity: { state: true },
  };

  constructor() {
    super();
    /** @type {ValidationReport | null} */
    this.report = null;
    /** @type {((tab: EditorTabKey) => void) | undefined} */
    this.onOpenEditorTab = undefined;
    /** @type {boolean | undefined} Set from the first report received. */
    this.isExpanded = undefined;
    /** @type {'all' | 'error' | 'warning'} */
    this.filterSeverity = 'all';
  }

  /** @param {Map<string, unknown>} changed */
  willUpdate(changed) {
    if (changed.has('report') && this.isExpanded === undefined && this.report) {
      this.isExpanded = !this.report.isValid || this.report.warningCount > 0;
    }
  }

  render() {
    const report = this.report;
    if (!report) return nothing;
    const isExpanded = Boolean(this.isExpanded);
    const filterSeverity = this.filterSeverity;
    const onOpenEditorTab = this.onOpenEditorTab;
    const filteredIssues = report.issues.filter(issue => {
      if (filterSeverity === 'error') return issue.severity === 'error';
      if (filterSeverity === 'warning') return issue.severity === 'warning';
      return true;
    });
    const statusIcon = (/** @type {string} */ bg, /** @type {string} */ color, /** @type {any} */ node) =>
      html`<div class="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style=${styleMap({ backgroundColor: bg, color })}>
        ${icon(node, 'w-4 h-4')}
      </div>`;

    return html`<div
      id="validation-report-panel"
      class="border transition-all p-4 rounded-sm mt-4"
      style=${styleMap({
        borderColor: !report.isValid ? 'var(--status-error-border)' : report.hasWarnings ? 'var(--status-warn-border)' : 'var(--status-success-border)',
        backgroundColor: !report.isValid ? 'var(--status-error-bg)' : report.hasWarnings ? 'var(--status-warn-bg)' : 'var(--status-success-bg)',
      })}
    >
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2.5">
          ${!report.isValid
            ? statusIcon('var(--status-error-badge-bg)', 'var(--status-error-text)', AlertCircle)
            : report.hasWarnings
              ? statusIcon('var(--status-warn-badge-bg)', 'var(--status-warn-text)', AlertTriangle)
              : statusIcon('var(--status-success-badge-bg)', 'var(--status-success-text)', CheckCircle2)}

          <div>
            <div class="flex items-center gap-2">
              <h4 class="text-xs font-bold uppercase tracking-wider text-[var(--color-on-surface)]">Pre-Flight Validation Check</h4>
              ${!report.isValid
                ? html`<span class="px-1.5 py-0.5 text-[10px] font-semibold border rounded-xs uppercase" style=${styleMap(badge('error'))}
                    >Blocked (${report.errorCount} error${report.errorCount > 1 ? 's' : ''})</span
                  >`
                : report.hasWarnings
                  ? html`<span class="px-1.5 py-0.5 text-[10px] font-semibold border rounded-xs uppercase" style=${styleMap(badge('warn'))}
                      >Ready with warnings (${report.warningCount})</span
                    >`
                  : html`<span class="px-1.5 py-0.5 text-[10px] font-semibold border rounded-xs uppercase" style=${styleMap(badge('success'))}
                      >Ready (100% Valid)</span
                    >`}
            </div>

            <p class="text-[11px] text-[var(--color-on-surface-variant)] mt-0.5 leading-snug">${!report.isValid
              ? 'Logical errors must be corrected in the data editor before optimization can run.'
              : report.hasWarnings
                ? 'Data is valid for optimization. Review warnings for non-critical anomalies.'
                : 'All capacity, headcount, and Information Barrier (IB) constraint integrity checks passed.'}</p>
          </div>
        </div>

        <button
          @click=${() => (this.isExpanded = !isExpanded)}
          class="p-1 text-[var(--color-on-surface-variant)] hover:text-[var(--color-on-surface)] transition-colors"
          title=${isExpanded ? 'Collapse report' : 'Expand report'}
        >
          ${isExpanded ? icon(ChevronUp, 'w-4 h-4') : icon(ChevronDown, 'w-4 h-4')}
        </button>
      </div>

      ${isExpanded
        ? html`<div class="mt-4 pt-3 border-t border-[var(--color-outline-variant)]">
            <div class="flex items-center justify-between pb-2 mb-2 text-xs">
              <div class="flex gap-1.5">
                <button
                  @click=${() => (this.filterSeverity = 'all')}
                  class="px-2 py-0.5 text-[10px] font-medium rounded-xs transition-colors ${filterSeverity === 'all'
                    ? 'bg-[var(--color-surface-high)] text-[var(--color-on-surface)]'
                    : 'text-[var(--color-on-surface-variant)] hover:text-[var(--color-on-surface)]'}"
                >
                  All (${report.issues.length})
                </button>
                ${report.errorCount > 0
                  ? html`<button
                      @click=${() => (this.filterSeverity = 'error')}
                      class="px-2 py-0.5 text-[10px] font-medium rounded-xs border transition-colors"
                      style=${styleMap({
                        backgroundColor: filterSeverity === 'error' ? 'var(--status-error-border)' : 'var(--status-error-badge-bg)',
                        color: 'var(--status-error-text)',
                        borderColor: 'var(--status-error-border)',
                      })}
                    >
                      Errors (${report.errorCount})
                    </button>`
                  : nothing}
                ${report.warningCount > 0
                  ? html`<button
                      @click=${() => (this.filterSeverity = 'warning')}
                      class="px-2 py-0.5 text-[10px] font-medium rounded-xs border transition-colors"
                      style=${styleMap({
                        backgroundColor: filterSeverity === 'warning' ? 'var(--status-warn-border)' : 'var(--status-warn-badge-bg)',
                        color: 'var(--status-warn-text)',
                        borderColor: 'var(--status-warn-border)',
                      })}
                    >
                      Warnings (${report.warningCount})
                    </button>`
                  : nothing}
              </div>

              <div class="text-[11px] text-[var(--color-on-surface-variant)]">${report.summary.totalZones} zones &bull; ${report.summary.totalTeams} sub-departments &bull; ${report.summary.totalCapacity} available seats</div>
            </div>

            <div class="max-h-60 overflow-y-auto space-y-2 pr-1">
              ${filteredIssues.length === 0
                ? html`<div class="py-4 text-center text-xs text-[var(--color-on-surface-variant)]">No issues match the selected filter.</div>`
                : filteredIssues.map(
                    issue => html`<div
                      class="p-2.5 rounded-xs border text-left transition-colors"
                      style=${styleMap(
                        issue.severity === 'error'
                          ? { borderColor: 'var(--status-error-border)', backgroundColor: 'var(--status-error-bg)', color: 'var(--status-error-text)' }
                          : issue.severity === 'warning'
                            ? { borderColor: 'var(--status-warn-border)', backgroundColor: 'var(--status-warn-bg)', color: 'var(--status-warn-text)' }
                            : {
                                borderColor: 'var(--color-outline-variant)',
                                backgroundColor: 'var(--color-surface-low)',
                                color: 'var(--color-on-surface-variant)',
                              },
                      )}
                    >
                      <div class="flex items-start justify-between gap-2">
                        <div class="flex items-center gap-1.5 font-semibold text-[11px]">
                          <span class="opacity-80">${getCategoryIcon(issue.category)}</span>
                          <span class="capitalize">${issue.category === 'team' ? 'sub-department' : issue.category}</span>
                          ${issue.entityId
                            ? html`<span
                                class="font-mono bg-[var(--color-surface)] px-1 py-0.2 rounded-xs border border-[var(--color-outline-variant)] text-[10px]"
                                >${issue.entityId}</span
                              >`
                            : nothing}
                          ${issue.field ? html`<span class="text-[10px] opacity-70">(${issue.field})</span>` : nothing}
                        </div>

                        ${onOpenEditorTab
                          ? html`<button
                              @click=${() => onOpenEditorTab(getTargetTab(issue.category))}
                              class="text-[10px] flex items-center gap-1 opacity-70 hover:opacity-100 hover:underline shrink-0"
                              title="Fix this field in Data Editor"
                            >
                              ${icon(Wrench, 'w-3 h-3')} Fix in editor
                            </button>`
                          : nothing}
                      </div>

                      <p class="text-xs font-medium mt-1 text-[var(--color-on-surface)]">${issue.message}</p>

                      ${issue.details ? html`<p class="text-[11px] opacity-80 mt-0.5 leading-relaxed">${issue.details}</p>` : nothing}
                      ${issue.suggestedFix
                        ? html`<div class="mt-1.5 pt-1.5 border-t border-white/5 text-[10px] opacity-90 flex items-center gap-1">
                            <span class="font-semibold uppercase tracking-wider">Suggested fix:</span> <span>${issue.suggestedFix}</span>
                          </div>`
                        : nothing}
                    </div>`,
                  )}
            </div>
          </div>`
        : nothing}
    </div>`;
  }
}
define('ing-validation-report-view', ValidationReportView);
