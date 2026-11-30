/**
 * Read-only view of the uploaded working documents, as they are: every sheet, every row, with the
 * header row and the columns the import uses highlighted. Personal data columns are masked.
 */
/** @import { DetectedFile } from '../importer/detect' */
import { html, nothing } from 'lit';
import { ifDefined } from 'lit/directives/if-defined.js';
import { Download, EyeOff, FileSpreadsheet, Search, X } from '../ui/icon-data.js';
import { AppElement, define } from '../ui/app-element.js';
import { icon } from '../ui/icons.js';
import { RAW_ROLES, ROLE_LABELS } from '../importer/roles.js';
import { columnIndexToLetter } from '../utils/excelSheetAnalyser.js';
import { downloadSheetsAsXlsx } from '../utils/spreadsheet.js';

const PAGE = 300;

export class RawFilesViewer extends AppElement {
  static properties = {
    files: { attribute: false },
    sampleNames: { attribute: false },
    onClose: { attribute: false },
    fileIdx: { state: true },
    sheetName: { state: true },
    filter: { state: true },
    limit: { state: true },
  };

  constructor() {
    super();
    /** @type {DetectedFile[]} */
    this.files = [];
    /** Names of the generated sample files (they can be downloaded). @type {Set<string> | undefined} */
    this.sampleNames = undefined;
    /** @type {() => void} */
    this.onClose = () => {};
    this.fileIdx = 0;
    /** @type {string | null} null = not initialised yet (first sheet of the first file) */
    this.sheetName = null;
    this.filter = '';
    this.limit = PAGE;
  }

  /** @param {Map<string, unknown>} changed */
  willUpdate(changed) {
    if (this.sheetName === null && this.files?.length) this.sheetName = this.files[0]?.sheets[0]?.sheetName ?? '';
  }

  /**
   * @param {number} fi
   * @param {string} sheet
   */
  select(fi, sheet) {
    this.fileIdx = fi;
    this.sheetName = sheet;
    this.filter = '';
    this.limit = PAGE;
  }

  /** @param {DetectedFile} f */
  downloadSample(f) {
    return downloadSheetsAsXlsx(
      f.workbook.SheetNames.map(s => ({
        sheet: s,
        header: [],
        rows: (f.workbook.Sheets[s] ?? []).map(r => r.map(c => (/^-?\d+(\.\d+)?$/.test(c) ? Number(c) : c))),
        widths: (f.workbook.Sheets[s]?.[0] ?? []).map(() => 18),
      })),
      f.name,
    );
  }

  render() {
    const files = this.files ?? [];
    const sampleNames = this.sampleNames;
    const onClose = this.onClose;
    const fileIdx = this.fileIdx;
    const sheetName = this.sheetName ?? '';
    const filter = this.filter;
    const limit = this.limit;

    const file = files[Math.min(fileIdx, files.length - 1)];
    const detection = file?.sheets.find(s => s.sheetName === sheetName) ?? file?.sheets[0];
    const rows = (detection && file ? file.workbook.Sheets[detection.sheetName] : []) ?? [];
    const personal = new Set(detection?.personalColumns ?? []);
    const header = detection?.headerRowIndex ?? 0;
    const width = rows.reduce((m, r) => Math.max(m, r.length), 0);

    /** @type {Map<number, string>} */
    const usage = new Map();
    if (detection) {
      const fields = RAW_ROLES.find(r => r.role === detection.role)?.fields ?? [];
      /** @type {Record<string, string>} */
      const suffix = { not_used: ' · not used', filter: ' · filter', count: ' · counted only' };
      for (const [key, c] of Object.entries(detection.columns)) {
        const use = fields.find(f => f.key === key)?.use;
        usage.set(c.columnIndex, `${c.fieldLabel}${use ? (suffix[use] ?? '') : ''}`);
      }
      for (const d of detection.dayColumns) usage.set(d.index, `People present · ${d.day}`);
    }

    const indexed = rows.map((r, i) => ({ r, i }));
    const q = filter.trim().toLowerCase();
    const visible = !q ? indexed : indexed.filter(({ r, i }) => i <= header || r.some((c, ci) => !personal.has(ci) && String(c).toLowerCase().includes(q)));
    const cols = Array.from({ length: width }, (_, c) => c);

    return html`
      <div class="fixed inset-0 bg-black/80 z-[120] flex items-center justify-center p-4 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label="Raw input files" @click=${() => onClose()}>
        <div
          id="raw-files-viewer"
          class="bg-[var(--color-surface)] border border-[var(--color-outline-variant)] w-full max-w-[96vw] h-[90vh] flex flex-col rounded-sm shadow-2xl overflow-hidden"
          @click=${(/** @type {Event} */ e) => e.stopPropagation()}
        >
          <div class="flex items-center justify-between gap-4 px-5 py-3 border-b border-[var(--color-outline-variant)] shrink-0">
            <div>
              <h3 class="text-sm font-bold text-[var(--color-on-surface)]">Raw input files</h3>
              <p class="text-[11px] text-[var(--color-on-surface-variant)]">
                The uploaded documents as they are. Highlighted: the header row and the columns the import uses. Personal data columns are hidden.
              </p>
            </div>
            <button type="button" @click=${() => onClose()} class="p-1 text-[var(--color-on-surface-variant)] hover:text-[var(--color-on-surface)]" aria-label="Close">
              ${icon(X, 'w-4 h-4')}
            </button>
          </div>

          ${files.length === 0
            ? html`<p class="p-6 text-xs text-[var(--color-on-surface-variant)]">No document uploaded. The data was entered in the editor or loaded from the app format only.</p>`
            : html`
                <div class="flex flex-1 min-h-0">
                  <nav class="w-64 shrink-0 border-r border-[var(--color-outline-variant)] overflow-y-auto p-3 flex flex-col gap-3" aria-label="Files">
                    ${files.map(
                      (f, fi) => html`
                        <div>
                          <div class="flex items-start gap-1.5 text-[11px] font-semibold text-[var(--color-on-surface)] mb-1">
                            ${icon(FileSpreadsheet, 'w-3.5 h-3.5 mt-0.5 shrink-0 text-[var(--color-primary)]')}
                            <span class="break-words flex-1">${f.name}</span>
                            ${sampleNames?.has(f.name)
                              ? html`<button
                                  type="button"
                                  @click=${() => this.downloadSample(f)}
                                  title="Download this sample file (.xlsx)"
                                  class="text-[var(--color-on-surface-variant)] hover:text-[var(--color-primary)]"
                                >
                                  ${icon(Download, 'w-3.5 h-3.5')}
                                </button>`
                              : nothing}
                          </div>
                          <ul class="flex flex-col gap-0.5 ml-5">
                            ${f.sheets.map(s => {
                              const active = fi === fileIdx && s.sheetName === detection?.sheetName;
                              return html`
                                <li>
                                  <button
                                    type="button"
                                    @click=${() => this.select(fi, s.sheetName)}
                                    class="w-full text-left text-[11px] px-2 py-1 rounded-xs ${active
                                      ? 'bg-[var(--color-surface-high)] text-[var(--color-primary)] font-semibold'
                                      : 'text-[var(--color-on-surface-variant)] hover:bg-[var(--color-surface-low)]'}"
                                    data-testid=${`raw-sheet-${s.sheetName}`}
                                  >${s.sheetName}<span class="block text-[10px] font-normal opacity-80"
                                      >${s.role === 'ignore' || s.missing.length ? 'not used' : ROLE_LABELS[s.role]}</span
                                    ></button>
                                </li>
                              `;
                            })}
                          </ul>
                        </div>
                      `,
                    )}
                  </nav>

                  <div class="flex-1 min-w-0 flex flex-col">
                    <div class="flex flex-wrap items-center gap-3 px-4 py-2 border-b border-[var(--color-outline-variant)] text-[11px] shrink-0">
                      <span class="font-semibold text-[var(--color-on-surface)]">${file?.name} › ${detection?.sheetName}</span>
                      <span class="text-[var(--color-on-surface-variant)]"
                        >${rows.length.toLocaleString('en')} rows × ${width} columns${detection && detection.role !== 'ignore' ? ` · header row ${header + 1}` : ''}</span
                      >
                      <label class="ml-auto flex items-center gap-1.5 bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)] rounded-xs px-2 py-1">
                        ${icon(Search, 'w-3 h-3 text-[var(--color-on-surface-variant)]')}
                        <input
                          type="search"
                          .value=${filter}
                          @input=${(/** @type {InputEvent} */ e) => {
                            this.filter = /** @type {HTMLInputElement} */ (e.target).value;
                            this.limit = PAGE;
                          }}
                          placeholder="Filter rows"
                          class="bg-transparent outline-none w-44 text-[var(--color-on-surface)]"
                          data-testid="raw-filter"
                        />
                      </label>
                    </div>
                    <div class="flex-1 overflow-auto" data-testid="raw-table">
                      <table class="text-[11px] border-collapse">
                        <thead class="sticky top-0 z-10">
                          <tr class="bg-[var(--color-surface-high)]">
                            <th class="sticky left-0 bg-[var(--color-surface-high)] px-2 py-1 text-right text-[var(--color-on-surface-variant)] font-normal border-r border-[var(--color-outline-variant)]">#</th>
                            ${cols.map(
                              c => html`
                                <th class="px-2 py-1 text-left font-normal border-r border-[var(--color-outline-variant)] align-bottom min-w-[5rem]">
                                  <div class="text-[var(--color-on-surface-variant)]">${columnIndexToLetter(c)}</div>
                                  ${personal.has(c)
                                    ? html`<div class="flex items-center gap-1 text-[var(--color-on-surface-variant)] whitespace-nowrap">${icon(EyeOff, 'w-3 h-3')} personal, hidden</div>`
                                    : usage.has(c)
                                      ? html`<div class="font-semibold text-[var(--color-primary)] whitespace-nowrap">→ ${usage.get(c)}</div>`
                                      : nothing}
                                </th>
                              `,
                            )}
                          </tr>
                        </thead>
                        <tbody>
                          ${visible.slice(0, limit).map(({ r, i }) => {
                            const isHeader = detection && detection.role !== 'ignore' && i === header;
                            const above = detection && detection.role !== 'ignore' && i < header;
                            return html`
                              <tr class="border-t border-[var(--color-outline-variant)] ${isHeader ? 'bg-[var(--color-surface-high)] font-semibold' : ''} ${above ? 'opacity-60' : ''}">
                                <td class="sticky left-0 bg-[var(--color-surface)] px-2 py-0.5 text-right text-[var(--color-on-surface-variant)] border-r border-[var(--color-outline-variant)]">${i + 1}</td>
                                ${cols.map(
                                  c => html`<td
                                    class="px-2 py-0.5 whitespace-nowrap max-w-[16rem] overflow-hidden text-ellipsis border-r border-[var(--color-outline-variant)] ${usage.has(c) && !isHeader
                                      ? 'text-[var(--color-on-surface)]'
                                      : 'text-[var(--color-on-surface-variant)]'}"
                                    title=${ifDefined(personal.has(c) && !isHeader ? undefined : r[c])}
                                  >${personal.has(c) && !isHeader && r[c] ? '•••' : r[c]}</td>`,
                                )}
                              </tr>
                            `;
                          })}
                        </tbody>
                      </table>
                      ${visible.length > limit
                        ? html`<div class="p-3 text-[11px] text-[var(--color-on-surface-variant)] flex items-center gap-3">
                            Showing ${limit.toLocaleString('en')} of ${visible.length.toLocaleString('en')} rows.
                            <button type="button" class="btn-secondary px-2 py-1" @click=${() => (this.limit = this.limit + PAGE * 3)}>Show more</button>
                          </div>`
                        : nothing}
                    </div>
                  </div>
                </div>
              `}
        </div>
      </div>
    `;
  }
}

define('ing-raw-files-viewer', RawFilesViewer);
