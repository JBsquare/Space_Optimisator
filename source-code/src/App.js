/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** @import { InputData, ModelParameters, ScenarioDefinition, ScenarioRun, ValidationReport, HeatmapViewMode, SolveResult } from './types' */
/** @import { SpreadsheetWorkbook } from './utils/spreadsheet' */
/** @import { ImportedAllocation } from './engine/evaluate' */
/** @import { SheetOverride, DetectedFile } from './importer/detect' */
/** @import { ImportSettings, ImportResult } from './importer/assemble' */
/** @import { ExcelMappingConfig } from './config/excelMappingConfig' */
/** @import { EditorTab } from './components/DataEditor.js' */

import { html, nothing } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import {
  UploadCloud,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Play,
  Settings,
  Edit3,
  Eye,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Sparkles,
  Sliders,
  SlidersHorizontal,
  Layers,
  Gauge,
  FileUp,
  Trash2,
} from './ui/icon-data.js';
import { AppElement, define } from './ui/app-element.js';
import { icon } from './ui/icons.js';
import './ui/charts.js';
import { readWorkbook, downloadSheetsAsXlsx } from './utils/spreadsheet.js';
import { runOptimizationInWorker } from './engine/runOptimization.js';
import { normalizeKey } from './utils/excelSheetAnalyser.js';
import { validateOptimizationData } from './utils/dataValidator.js';
import { buildInputSheets } from './utils/inputExport.js';
import { buildAllocationSheets, parseAllocationWorkbook, PLAN_SHEET } from './utils/allocationFile.js';
import { buildUtopia, evaluateAllocation, inputFingerprint } from './engine/evaluate.js';
import './components/ValidationReportView.js';
import './components/SourceImportPanel.js';
import './components/RawFilesViewer.js';
import { detectFile } from './importer/detect.js';
import { assembleInput, DEFAULT_IMPORT_SETTINGS, suggestFamily } from './importer/assemble.js';
import './components/MappingConfigEditorModal.js';
import './components/OptimizationWeightsMenu.js';
import './components/ModelParametersPanel.js';
import './components/DataEditor.js';
import './components/ScenarioAnalysis.js';
import './components/ScenarioComparison.js';
import './components/ThemeToggle.js';
import './components/HeatmapView.js';
import { defaultExcelMappingConfig, migrateMappingConfig } from './config/excelMappingConfig.js';
import { DEFAULT_SPREAD, MAX_SCENARIOS, areScenariosDefault, defaultScenarios } from './config/optimizationWeightsConfig.js';
import { buildSampleSources } from './data/sampleSources.js';
import { DEFAULT_MODEL_PARAMETERS, bookableSeats, isAllocatable, normalizeName, normalizeParameters, withComputedVolumes } from './engine/model.js';

const STORAGE = {
  mapping: 'ing_excel_mapping_config',
  scenarios: 'ing_scenarios_v2',
  parameters: 'ing_model_parameters_v2',
  theme: 'ing_theme',
  importSettings: 'ing_import_settings_v1',
};

/**
 * @param {string} key
 * @returns {any}
 */
function loadJson(key) {
  try {
    const saved = localStorage.getItem(key);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}
/**
 * @param {string} key
 * @param {unknown} value
 */
function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: settings only last for this session */
  }
}

/** @returns {ScenarioDefinition[]} */
function loadScenarios() {
  /** @type {ScenarioDefinition[] | null} */
  const saved = loadJson(STORAGE.scenarios);
  if (Array.isArray(saved) && saved.length > 0 && saved.every(s => s && s.id && s.weights)) {
    // Scenarios saved before the spread-across-zones weight existed get its default value.
    return saved.slice(0, MAX_SCENARIOS).map(s => ({ ...s, weights: { spread: DEFAULT_SPREAD, ...s.weights } }));
  }
  return defaultScenarios.map(s => ({ ...s, weights: { ...s.weights } }));
}

/** @returns {'dark' | 'light'} */
function loadTheme() {
  try {
    const saved = localStorage.getItem(STORAGE.theme);
    if (saved === 'dark' || saved === 'light') return saved;
    if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
      return 'light';
    }
  } catch (e) {}
  return 'dark';
}

const today = () => new Date().toISOString().slice(0, 10);
const safeFileName = (/** @type {string} */ s) =>
  s
    .replace(/[^\w\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '_') || 'scenario';
const round3 = (/** @type {number} */ n) => parseFloat(n.toFixed(3));
const wait = (/** @type {number} */ ms) => new Promise(r => setTimeout(r, ms));

/** Foldable panels of the desktop layout. A folded panel keeps a 60px strip with its shortcut icons. */
/** @typedef {'sidebar' | 'hotspots' | 'scenarios'} FoldablePanel */
/** @typedef {'scenarios' | 'compare' | 'analysis' | 'concessions'} ResultsTab */
/** @typedef {{ index: number; name: string; workbook: SpreadsheetWorkbook; sample?: boolean }} SourceFile */

const FOLDED_PANEL_PX = 60;
/** @type {Record<string, number>} */
const PANEL_DEFAULT_PCT = { sidebar: 30, hotspots: 35, scenarios: 35, placeholder: 70 };
const PANEL_MIN_PCT = 15;
/** Minimum size of each panel (percent of the group). */
/** @type {Record<string, number>} */
const PANEL_MIN = { sidebar: PANEL_MIN_PCT, hotspots: PANEL_MIN_PCT, scenarios: PANEL_MIN_PCT, placeholder: 30 };
const COLLAPSIBLE = new Set(['sidebar', 'hotspots', 'scenarios']);

const PANEL_OUTER_STYLE =
  'min-height:0px;max-height:100%;height:auto;min-width:0px;max-width:100%;width:auto;border:0px;padding:0px;margin:0px;display:flex;';
const PANEL_INNER_STYLE = 'max-height:100%;max-width:100%;flex-grow:1;overflow:auto;touch-action:pan-y;';
const GROUP_STYLE = 'height:100%;width:100%;overflow:hidden;display:flex;flex-flow:row;touch-action:pan-y;';

/** Main application element: data import and validation, scenarios, results panels. */
export class App extends AppElement {
  static properties = {
    error: { state: true },
    parsedData: { state: true },
    validationReport: { state: true },
    sourceFiles: { state: true },
    showRawFiles: { state: true },
    sourceOverrides: { state: true },
    importSettings: { state: true },
    importNotes: { state: true },
    importedAllocations: { state: true },
    mappingConfig: { state: true },
    showConfigEditor: { state: true },
    editorTab: { state: true },
    isEditing: { state: true },
    parameters: { state: true },
    scenarios: { state: true },
    isParamsOpen: { state: true },
    isWeightsMenuOpen: { state: true },
    isOptimizing: { state: true },
    optiStep: { state: true },
    resultData: { state: true },
    lastRunSignature: { state: true },
    heatmapView: { state: true },
    resultsTab: { state: true },
    selectedScenario: { state: true },
    viewingPlan: { state: true },
    isSidebarOpen: { state: true },
    isHotspotOpen: { state: true },
    isScenariosOpen: { state: true },
    isDesktop: { state: true },
    theme: { state: true },
    panelLayout: { state: true },
    draggingSeparator: { state: true },
  };

  constructor() {
    super();
    /** @type {string | null} */
    this.error = null;

    // Data & analysis
    /** @type {InputData | null} */
    this.parsedData = null;
    /** @type {ValidationReport | null} */
    this.validationReport = null;

    // Working documents (multi-file import)
    /** @type {SourceFile[]} */
    this.sourceFiles = [];
    this.showRawFiles = false;
    /** @type {Record<string, SheetOverride>} */
    this.sourceOverrides = {};
    const savedSettings = loadJson(STORAGE.importSettings);
    /** @type {ImportSettings} */
    this.importSettings = {
      ...DEFAULT_IMPORT_SETTINGS,
      ...(savedSettings ?? {}),
      familyByBusinessLine: { ...(savedSettings?.familyByBusinessLine ?? {}) },
    };
    /** @type {string[]} */
    this.importNotes = [];
    /** @type {ImportedAllocation[]} */
    this.importedAllocations = [];
    this.nextFileIndex = 0;
    this.editedSinceImport = false;
    this.skipRebuildConfirm = false;

    // Mapping configuration
    /** @type {ExcelMappingConfig} */
    this.mappingConfig = migrateMappingConfig(loadJson(STORAGE.mapping));
    this.showConfigEditor = false;

    /** @type {EditorTab} */
    this.editorTab = 'teams';
    this.isEditing = false;

    // Model parameters & scenarios
    /** @type {ModelParameters} */
    this.parameters = normalizeParameters(loadJson(STORAGE.parameters) ?? DEFAULT_MODEL_PARAMETERS);
    /** @type {ScenarioDefinition[]} */
    this.scenarios = loadScenarios();
    this.isParamsOpen = false;
    this.isWeightsMenuOpen = false;
    this.isOptimizing = false;
    this.optiStep = '';

    // Results
    /** @type {SolveResult | null} */
    this.resultData = null;
    this.lastRunSignature = '';
    /** @type {HeatmapViewMode} */
    this.heatmapView = 'utopia';
    /** @type {ResultsTab} */
    this.resultsTab = 'scenarios';

    // UI
    this.selectedScenario = '';
    /** @type {string | null} */
    this.viewingPlan = null;
    this.isSidebarOpen = true;
    this.isHotspotOpen = true;
    this.isScenariosOpen = true;
    this.isDesktop = typeof window !== 'undefined' ? window.innerWidth >= 1280 : true;
    /** Theme: 'dark' (default) or 'light' (high contrast) @type {'dark' | 'light'} */
    this.theme = loadTheme();
    /** Current size (percent) of each desktop panel; missing = default size. @type {Record<string, number>} */
    this.panelLayout = {};
    /** Index of the separator being dragged, or -1. */
    this.draggingSeparator = -1;
    /** Preferred width of each panel (relative weights), changed when the user drags a separator. @type {Record<string, number>} */
    this.panelWeights = { ...PANEL_DEFAULT_PCT };

    // Derived values (memoised on their inputs in willUpdate)
    /** @type {DetectedFile[]} */
    this.detectedFiles = [];
    /** @type {ImportResult | null} */
    this.importResult = null;
    /** @type {ScenarioRun[]} */
    this.importedRuns = [];
    /** @type {SolveResult | null} */
    this.results = null;
    this.runSignature = '';
    /** @type {string | null} */
    this.layoutKey = null;
    /** @type {ResizeObserver | null} */
    this.groupObserver = null;
    /** @type {Map<string, { deps: unknown[], value: any }>} */
    this.memos = new Map();
    /** Folded strip size measured when the layout was set up (0 = not measured yet). */
    this.cachedCollapsedPct = 0;
    this.onWindowResize = () => {
      this.isDesktop = window.innerWidth >= 1280;
    };
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('resize', this.onWindowResize);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('resize', this.onWindowResize);
    this.groupObserver?.disconnect();
    this.groupObserver = null;
  }

  // --- State updates (effects and derived values) ---

  /**
   * Memoises `fn` on the identity of `deps`.
   * @template T
   * @param {string} name
   * @param {unknown[]} deps
   * @param {() => T} fn
   * @returns {T}
   */
  memo(name, deps, fn) {
    const prev = this.memos.get(name);
    if (prev && prev.deps.length === deps.length && prev.deps.every((d, i) => d === deps[i])) return prev.value;
    const value = fn();
    this.memos.set(name, { deps, value });
    return value;
  }

  /** @param {Map<string, unknown>} changed */
  willUpdate(changed) {
    // Changing the parameters refreshes the expected volumes and the validation.
    if (changed.has('parameters') && changed.get('parameters') !== undefined && this.parsedData) {
      this.applyData(this.parsedData, this.parameters);
    }

    // Detection and assembly of the working documents (re-run when files, overrides or settings change)
    this.detectedFiles = this.memo('detected', [this.sourceFiles, this.mappingConfig, this.sourceOverrides], () =>
      this.sourceFiles.map(f => detectFile(f.index, f.name, f.workbook, this.mappingConfig, this.sourceOverrides)),
    );
    const importResult = this.memo('import', [this.detectedFiles, this.mappingConfig, this.importSettings], () =>
      this.detectedFiles.length ? assembleInput(this.detectedFiles, this.mappingConfig, this.importSettings) : null,
    );
    if (importResult !== this.importResult) {
      this.importResult = importResult;
      this.applyImportResult(importResult);
    }

    // Allocations uploaded for comparison, re-evaluated against the current data and parameters
    this.importedRuns = this.memo('importedRuns', [this.parsedData, this.parameters, this.importedAllocations], () =>
      this.parsedData ? this.importedAllocations.map(a => evaluateAllocation(this.parsedData, this.parameters, a)) : [],
    );
    this.results = this.memo('results', [this.resultData, this.importedRuns, this.parsedData, this.parameters], () => this.computeResults());
    this.runSignature = this.memo('signature', [this.parameters, this.scenarios], () =>
      JSON.stringify({ parameters: this.parameters, scenarios: this.scenarios }),
    );
  }

  /** @param {ImportResult | null} importResult */
  applyImportResult(importResult) {
    if (!importResult) return;
    if (
      this.editedSinceImport &&
      !this.skipRebuildConfirm &&
      !window.confirm('Rebuild the data from the uploaded documents? Changes made in the data editor will be replaced.')
    ) {
      return;
    }
    this.skipRebuildConfirm = false;
    this.editedSinceImport = false;
    this.resultData = null;
    if (!importResult.usable) {
      this.parsedData = null;
      this.validationReport = null;
      this.error = null;
      return;
    }
    const report = this.applyData(importResult.data);
    this.error = report.isValid ? null : `Data validation: ${report.errorCount} error(s) found in the imported data.`;
  }

  /** Computed scenarios + uploaded allocations: what the result panels show. */
  /** @returns {SolveResult | null} */
  computeResults() {
    const { resultData, importedRuns, parsedData, parameters } = this;
    if (resultData) return importedRuns.length ? { ...resultData, scenarios: [...resultData.scenarios, ...importedRuns] } : resultData;
    if (importedRuns.length > 0 && parsedData) {
      const utopia = buildUtopia(parsedData, parameters);
      return { heatmap: utopia, utopiaHeatmap: utopia, scenarios: importedRuns, parameters, inputData: parsedData };
    }
    return null;
  }

  /** @param {Map<string, unknown>} changed */
  updated(changed) {
    if (changed.has('importSettings')) saveJson(STORAGE.importSettings, this.importSettings);
    if (changed.has('parameters')) saveJson(STORAGE.parameters, this.parameters);
    if (changed.has('scenarios')) saveJson(STORAGE.scenarios, this.scenarios);
    if (changed.has('theme')) {
      try {
        document.documentElement.setAttribute('data-theme', this.theme);
        document.documentElement.style.colorScheme = this.theme;
        localStorage.setItem(STORAGE.theme, this.theme);
      } catch (e) {}
    }

    // On a new layout (first render, results shown or cleared), size the panels from their fold state.
    const key = `${this.results ? 'results' : 'idle'}|${Boolean(this.resultData)}|${this.isDesktop}`;
    if (key !== this.layoutKey) {
      this.layoutKey = key;
      this.cachedCollapsedPct = 0;
      this.observeGroup();
      const flags = this.panelFlags();
      if (this.resultData && !this.isSidebarOpen && !this.isHotspotOpen && !this.isScenariosOpen) {
        flags.scenarios = true;
        this.isScenariosOpen = true;
      }
      this.applyPanelLayout(flags);
    }
  }

  // --- Desktop panels ---

  /** @returns {HTMLElement | null} */
  groupElement() {
    return this.querySelector('[data-group]');
  }

  /** Re-sizes the folded strips (60px) when the group width changes. */
  observeGroup() {
    this.groupObserver?.disconnect();
    this.groupObserver = null;
    const group = this.groupElement();
    if (!group || typeof ResizeObserver === 'undefined') return;
    let width = group.getBoundingClientRect().width;
    this.groupObserver = new ResizeObserver(() => {
      const w = group.getBoundingClientRect().width;
      if (Math.abs(w - width) < 1) return;
      width = w;
      this.cachedCollapsedPct = 0;
      if (Object.values(this.panelFlags()).some(open => !open)) this.applyPanelLayout(this.panelFlags());
    });
    this.groupObserver.observe(group);
  }

  /** Ids of the panels currently shown, left to right. */
  panelIds() {
    return this.results ? ['sidebar', 'hotspots', 'scenarios'] : ['sidebar', 'placeholder'];
  }

  /** @param {string} id */
  panelSize(id) {
    return this.panelLayout[id] ?? PANEL_DEFAULT_PCT[id] ?? 30;
  }

  /**
   * @param {FoldablePanel} panel
   * @param {boolean} open
   */
  setPanelFlag(panel, open) {
    if (panel === 'sidebar') this.isSidebarOpen = open;
    else if (panel === 'hotspots') this.isHotspotOpen = open;
    else this.isScenariosOpen = open;
  }

  foldedPct() {
    const width = this.groupElement()?.getBoundingClientRect().width || 0;
    return width > 0 ? Math.min(100, (FOLDED_PANEL_PX / width) * 100) : 4;
  }

  /** @returns {Record<string, boolean>} */
  panelFlags() {
    return { sidebar: this.isSidebarOpen, hotspots: this.isHotspotOpen, scenarios: this.isScenariosOpen, placeholder: true };
  }

  /** @param {string} id */
  panelWeight(id) {
    return this.panelWeights[id] ?? PANEL_DEFAULT_PCT[id] ?? 30;
  }

  /**
   * Sizes the panels from their fold state: a folded panel is a 60px strip, open panels share the rest by preferred width.
   * @param {Record<string, boolean>} flags
   */
  applyPanelLayout(flags) {
    if (!this.isDesktop) return;
    const ids = this.panelIds();
    const open = ids.filter(id => flags[id] !== false);
    if (!open.length) return;
    const folded = this.foldedPct();
    const room = 100 - (ids.length - open.length) * folded;
    const total = open.reduce((sum, id) => sum + this.panelWeight(id), 0);
    const sizes = ids.map(id => (open.includes(id) ? (room * this.panelWeight(id)) / total : folded));
    // Folded strips snap to 60px measured on the panels' whole-pixel widths, sizes keep 3 decimals,
    // and the difference goes to the next panel (as react-resizable-panels did).
    const collapsed = this.collapsedPct();
    let carry = 0;
    ids.forEach((id, i) => {
      if (!open.includes(id)) {
        carry += sizes[i] - collapsed;
        sizes[i] = collapsed;
      } else {
        sizes[i] += carry;
        carry = 0;
      }
    });
    if (carry) {
      const last = ids.map((id, i) => (open.includes(id) ? i : -1)).filter(i => i >= 0).pop() ?? 0;
      sizes[last] += carry;
    }
    this.panelLayout = Object.fromEntries(ids.map((id, i) => [id, round3(sizes[i])]));
  }

  /** Size (percent) of a folded 60px strip, relative to the sum of the panels' whole-pixel widths. */
  collapsedPct() {
    if (this.cachedCollapsedPct) return this.cachedCollapsedPct;
    const panels = /** @type {HTMLElement[]} */ ([...this.querySelectorAll('[data-group] > [data-panel]')]);
    const total = panels.reduce((sum, el) => sum + el.offsetWidth, 0);
    if (!total) return this.foldedPct();
    this.cachedCollapsedPct = round3((FOLDED_PANEL_PX / total) * 100);
    return this.cachedCollapsedPct;
  }

  /**
   * Folds or unfolds a panel: the other open panels give or take back the space, in proportion to
   * their preferred widths. The last open panel cannot be folded.
   * @param {FoldablePanel} panel
   * @param {boolean} open
   */
  setPanelOpen(panel, open) {
    const flags = { ...this.panelFlags(), [panel]: open };
    const ids = this.panelIds();
    if (!open && ids.includes(panel) && !ids.some(id => id !== panel && flags[id] !== false)) return;
    this.setPanelFlag(panel, open);
    this.applyPanelLayout(flags);
  }

  /** @param {FoldablePanel} panel */
  togglePanel(panel) {
    this.setPanelOpen(panel, !this.panelFlags()[panel]);
  }

  /**
   * A resize made by the user (separator drag) becomes the preferred width of the open panels.
   * @param {Record<string, number>} layout
   */
  handleLayoutChanged(layout) {
    const folded = this.foldedPct();
    const open = Object.keys(layout).filter(id => layout[id] > folded + 0.5);
    const before = open.reduce((sum, id) => sum + this.panelWeight(id), 0);
    const now = open.reduce((sum, id) => sum + layout[id], 0) || 1;
    open.forEach(id => (this.panelWeights[id] = (layout[id] * before) / now));
  }

  /**
   * Keeps the fold state in line when the user drags a panel below its minimum width (or back).
   * @param {Record<string, number>} layout
   */
  syncPanelFlags(layout) {
    const width = this.groupElement()?.getBoundingClientRect().width;
    if (!width) return;
    for (const id of Object.keys(layout)) {
      if (COLLAPSIBLE.has(id)) this.setPanelFlag(/** @type {FoldablePanel} */ (id), (layout[id] / 100) * width > FOLDED_PANEL_PX + 4);
    }
  }

  /**
   * Moves the separator between panels `index` and `index + 1` by `deltaPct` (percent of the
   * group), starting from `start`. A collapsible panel dragged below half-way between its folded
   * strip and its minimum width folds; dragged back out, it unfolds to its minimum.
   * @param {Record<string, number>} start
   * @param {number} index
   * @param {number} deltaPct
   * @returns {Record<string, number>}
   */
  resizeLayout(start, index, deltaPct) {
    const ids = this.panelIds();
    const left = ids[index];
    const right = ids[index + 1];
    const pair = start[left] + start[right];
    const folded = this.collapsedPct();
    /** @param {string} id @param {number} size */
    const constrain = (id, size) => {
      const min = PANEL_MIN[id] ?? PANEL_MIN_PCT;
      if (size >= min) return size;
      if (COLLAPSIBLE.has(id)) return size < (min + folded) / 2 ? folded : min;
      return min;
    };
    let l = constrain(left, start[left] + deltaPct);
    let r = constrain(right, pair - l);
    l = pair - r;
    if (constrain(left, l) !== l) {
      l = constrain(left, l);
      r = pair - l;
    }
    if (l < 0 || r < 0) return start;
    return { ...start, [left]: round3(l), [right]: round3(pair - round3(l)) };
  }

  /**
   * @param {PointerEvent} e
   * @param {number} index
   */
  startSeparatorDrag(e, index) {
    if (e.button !== 0) return;
    const group = this.groupElement();
    if (!group) return;
    e.preventDefault();
    const width = group.getBoundingClientRect().width || 1;
    const start = Object.fromEntries(this.panelIds().map(id => [id, this.panelSize(id)]));
    const x0 = e.clientX;
    this.draggingSeparator = index;
    const move = (/** @type {PointerEvent} */ ev) => {
      this.panelLayout = this.resizeLayout(start, index, ((ev.clientX - x0) / width) * 100);
      this.syncPanelFlags(this.panelLayout);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      this.draggingSeparator = -1;
      this.handleLayoutChanged(this.panelLayout);
      this.syncPanelFlags(this.panelLayout);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  /**
   * Arrow keys move a focused separator by 5%.
   * @param {KeyboardEvent} e
   * @param {number} index
   */
  separatorKey(e, index) {
    const step = e.key === 'ArrowLeft' ? -5 : e.key === 'ArrowRight' ? 5 : 0;
    if (!step) return;
    e.preventDefault();
    const start = Object.fromEntries(this.panelIds().map(id => [id, this.panelSize(id)]));
    this.panelLayout = this.resizeLayout(start, index, step);
    this.handleLayoutChanged(this.panelLayout);
    this.syncPanelFlags(this.panelLayout);
  }

  // --- Data ---

  /**
   * Sets the working data (volumes recomputed with the current absenteeism) and re-validates it.
   * @param {InputData} data
   * @param {ModelParameters} [params]
   */
  applyData(data, params = this.parameters) {
    const withVolumes = withComputedVolumes({ ...data, departments: data.departments ?? [] }, params.absenteeism);
    this.parsedData = withVolumes;
    const report = validateOptimizationData(withVolumes, params);
    this.validationReport = report;
    return report;
  }

  /**
   * Adds uploaded workbooks: working documents, app-format input files, or exported allocations to compare.
   * @param {File[]} list
   */
  async addFiles(list) {
    const accepted = list.filter(f => /\.xlsx$/i.test(f.name));
    const rejected = list.filter(f => !/\.xlsx$/i.test(f.name)).map(f => f.name);
    /** @type {string[]} */
    const problems = rejected.length ? [`Not read (only .xlsx files are supported; save other formats as .xlsx): ${rejected.join(', ')}.`] : [];
    /** @type {{ name: string; workbook: SpreadsheetWorkbook }[]} */
    const sources = [];
    /** @type {ImportedAllocation[]} */
    const allocations = [];
    for (const [i, file] of accepted.entries()) {
      try {
        const workbook = await readWorkbook(await file.arrayBuffer());
        if (workbook.SheetNames.some(n => normalizeKey(n) === normalizeKey(PLAN_SHEET))) {
          allocations.push(parseAllocationWorkbook(workbook, file.name, `imp-${Date.now().toString(36)}-${i}`));
        } else {
          sources.push({ name: file.name, workbook });
        }
      } catch (err) {
        problems.push(`Could not read "${file.name}": ${err?.message || 'unknown error'}.`);
      }
    }
    if (allocations.length) {
      const room = Math.max(0, MAX_SCENARIOS - this.importedAllocations.length);
      const kept = allocations.slice(0, room);
      if (kept.length < allocations.length) problems.push(`At most ${MAX_SCENARIOS} uploaded allocations can be compared at once.`);
      if (kept.length) {
        this.importedAllocations = [...this.importedAllocations, ...kept];
        this.importNotes = [...this.importNotes, ...kept.map(a => `"${a.sourceFile}" is an exported allocation: added to the scenario comparison.`)];
      }
    }
    if (sources.length) {
      this.skipRebuildConfirm = true;
      this.sourceFiles = [
        ...this.sourceFiles.filter(p => !sources.some(s => s.name === p.name)),
        ...sources.map(s => ({ ...s, index: this.nextFileIndex++ })),
      ];
    }
    this.error = problems.length ? problems.join(' ') : null;
  }

  /** @param {ExcelMappingConfig} newConfig */
  handleSaveMappingConfig(newConfig) {
    this.mappingConfig = newConfig;
    saveJson(STORAGE.mapping, newConfig);
  }

  handleResetMappingConfig() {
    this.mappingConfig = defaultExcelMappingConfig;
    try {
      localStorage.removeItem(STORAGE.mapping);
    } catch (e) {}
  }

  /** @param {DragEvent} e */
  handleDrop(e) {
    e.preventDefault();
    this.addFiles(Array.from(e.dataTransfer?.files ?? []));
  }

  /** @param {Event} e */
  handleFileChange(e) {
    const input = /** @type {HTMLInputElement} */ (e.target);
    const selected = Array.from(input.files ?? []);
    input.value = '';
    if (selected.length) this.addFiles(selected);
  }

  /** @param {number} index */
  removeSourceFile(index) {
    const wasLast = this.sourceFiles.length === 1;
    this.skipRebuildConfirm = true;
    this.sourceFiles = this.sourceFiles.filter(f => f.index !== index);
    this.sourceOverrides = Object.fromEntries(Object.entries(this.sourceOverrides).filter(([k]) => !k.startsWith(`${index}::`)));
    if (wasLast) this.clearSources();
  }

  clearSources() {
    this.sourceFiles = [];
    this.sourceOverrides = {};
    this.importNotes = [];
    this.parsedData = null;
    this.validationReport = null;
    this.resultData = null;
    this.error = null;
  }

  /**
   * @param {string} key
   * @param {SheetOverride | null} o
   */
  handleSourceOverride(key, o) {
    const next = { ...this.sourceOverrides };
    if (o) next[key] = o;
    else delete next[key];
    this.sourceOverrides = next;
  }

  /**
   * Sample datasets: dummy working documents shaped like the real inputs (people list, capacity per
   * cluster, IB list, presence overview, co-presence, presence days filled by hand), loaded through
   * the same import as uploaded files. 'invalid' injects data problems.
   * @param {'valid' | 'invalid'} dataset
   */
  loadDemoData(dataset) {
    const files = buildSampleSources(dataset === 'valid' ? 'valid' : 'errors');
    // Business lines of the sample without a family yet get the suggested one.
    const lines = new Set(
      files.flatMap(f =>
        Object.values(f.workbook.Sheets).flatMap(rows => {
          const col = (rows[0] ?? []).findIndex(h => normalizeKey(h) === 'business line');
          return col < 0 ? [] : rows.slice(1).map(r => r[col]).filter(Boolean);
        }),
      ),
    );
    const families = { ...this.importSettings.familyByBusinessLine };
    for (const line of lines) {
      const key = normalizeName(line);
      if (!(key in families)) families[key] = suggestFamily(line) ?? '';
    }
    this.importSettings = { ...this.importSettings, familyByBusinessLine: families };
    this.skipRebuildConfirm = true;
    this.sourceOverrides = {};
    this.importNotes = [];
    this.sourceFiles = files.map(f => ({ ...f, sample: true, index: this.nextFileIndex++ }));
  }

  /** @param {InputData} data */
  handleDataChange(data) {
    if (this.sourceFiles.length) this.editedSinceImport = true;
    const report = this.applyData(data);
    if (report.isValid && this.error?.toLowerCase().includes('error')) this.error = null;
  }

  exportInput() {
    if (!this.parsedData) return;
    const sheets = buildInputSheets(this.parsedData).map(s => ({ sheet: s.sheet, header: s.columns.map(c => c.header), rows: s.rows }));
    downloadSheetsAsXlsx(sheets, `ING_input_data_${today()}.xlsx`).catch(err => (this.error = err?.message || 'Excel export failed'));
  }

  /** Runs the optimization after a strict pre-flight validation */
  async runOptimization() {
    const parsedData = this.parsedData;
    if (!parsedData) return;
    const parameters = this.parameters;
    const scenarios = this.scenarios;
    const report = validateOptimizationData(parsedData, parameters);
    this.validationReport = report;
    if (!report.isValid) {
      this.error = `Optimization blocked: ${report.errorCount} error(s) remain in the data.`;
      this.isEditing = true;
      return;
    }

    this.isOptimizing = true;
    this.resultData = null;
    this.error = null;

    this.optiStep = 'Validating data and business rules...';
    await wait(600);
    this.optiStep = `Applying absenteeism (${Math.round(parameters.absenteeism * 100)}%) and overbooking (×${parameters.overbooking})...`;
    await wait(700);
    this.optiStep = 'Placing mandatory assignments and mandatory days (IB rules enforced)...';
    await wait(800);
    this.optiStep = 'Placing preferred days (co-presence partners, floors & stability)...';
    await wait(800);
    this.optiStep = `Running ${scenarios.length} scenario${scenarios.length > 1 ? 's' : ''}...`;
    const signature = JSON.stringify({ parameters, scenarios });

    try {
      // Runs entirely in the browser (Web Worker): no data leaves the workstation.
      /** @type {SolveResult} */
      let json;
      try {
        json = await runOptimizationInWorker({ inputData: parsedData, parameters, scenarios });
      } catch (optErr) {
        if (optErr?.validationReport) this.validationReport = optErr.validationReport;
        throw optErr;
      }
      this.resultData = json;
      this.lastRunSignature = signature;
      this.selectedScenario = json.scenarios[0]?.id ?? '';
      this.heatmapView = 'utopia';
      this.viewingPlan = null;
      setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 100);
    } catch (err) {
      this.error = err.message;
    } finally {
      this.isOptimizing = false;
    }
  }

  /** @param {ScenarioRun} run */
  exportPlan(run) {
    const results = this.results;
    if (!results) return;
    const now = new Date();
    const stamp = `${today()} ${now.toTimeString().slice(0, 5)}`;
    const sheets = buildAllocationSheets(run, results.inputData, inputFingerprint(results.inputData), stamp);
    downloadSheetsAsXlsx(sheets, `ING_allocation_${safeFileName(run.name)}_${today()}.xlsx`).catch(
      err => (this.error = err?.message || 'Excel export failed'),
    );
  }

  /**
   * Adds allocations exported earlier (plan workbooks) to the pool of scenarios to compare.
   * @param {Event} e
   */
  async handleAllocationUpload(e) {
    const input = /** @type {HTMLInputElement} */ (e.target);
    /** @type {File[]} */
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!this.parsedData || files.length === 0) return;
    try {
      /** @type {ImportedAllocation[]} */
      const added = [];
      for (const [i, file] of files.entries()) {
        const wb = await readWorkbook(await file.arrayBuffer());
        added.push(parseAllocationWorkbook(wb, file.name, `imp-${Date.now().toString(36)}-${i}`));
      }
      if (this.importedAllocations.length + added.length > MAX_SCENARIOS) {
        throw new Error(`At most ${MAX_SCENARIOS} uploaded allocations can be compared at once. Remove some first.`);
      }
      this.importedAllocations = [...this.importedAllocations, ...added];
      this.selectedScenario = added[0].id;
      this.resultsTab = 'compare';
      this.error = null;
    } catch (err) {
      this.error = err?.message || 'Could not read the allocation file.';
    }
  }

  /** @param {string} id */
  removeImported(id) {
    this.importedAllocations = this.importedAllocations.filter(a => a.id !== id);
  }

  // --- Render helpers ---

  uploadAllocationButton(className = '') {
    return html`<label
      class=${`btn-secondary text-xs py-2 px-3 inline-flex items-center justify-center gap-1.5 cursor-pointer ${this.parsedData ? '' : 'opacity-40 pointer-events-none'} ${className}`}
      title="Add an allocation exported earlier by the tool (.xlsx) to the scenarios to compare"
      >${icon(FileUp, 'w-3.5 h-3.5')} Add an exported scenario to compare<input
        type="file"
        accept=".xlsx"
        multiple
        class="hidden"
        @change=${(/** @type {Event} */ e) => this.handleAllocationUpload(e)}
        data-testid="allocation-file-input"
        ?disabled=${!this.parsedData}
    /></label>`;
  }

  renderStats() {
    const parsedData = this.parsedData;
    if (!parsedData) return nothing;
    const allocatable = parsedData.zones.filter(isAllocatable);
    const seats = allocatable.reduce((sum, z) => sum + (Number(z.capacity_max) || 0), 0);
    const bookable = allocatable.reduce((sum, z) => sum + bookableSeats(z, this.parameters.overbooking), 0);
    const expected = parsedData.teams.reduce((sum, t) => sum + Math.max(0, t.effective_volume), 0);
    const departments = new Set(parsedData.teams.map(t => t.department || t.team_id)).size;
    /** @type {[number, string][]} */
    const tiles = [
      [departments, 'Departments'],
      [parsedData.teams.length, 'Sub-departments'],
      [allocatable.length, 'Zones (excl. meeting rooms)'],
      [seats, `Available seats${bookable !== seats ? ` (${bookable} bookable)` : ''}`],
      [expected, 'Expected on site (all sub-departments)'],
      [parsedData.departments.length, 'Department rules'],
    ];
    return html`<div class="grid grid-cols-2 gap-4 mt-4">
      ${tiles.map(
        ([v, label]) => html`<div class="bg-[var(--color-surface-low)] p-4 border border-[var(--color-outline-variant)]">
          <div class="text-xl font-semibold text-[var(--color-on-surface)]">${v}</div>
          <div class="text-xs text-[var(--color-on-surface-variant)] mt-1">${label}</div>
        </div>`,
      )}
    </div>`;
  }

  renderHeatmap() {
    const results = this.results;
    if (!results || !this.parsedData) return nothing;
    return html`<ing-heatmap-view
      .inputData=${results.inputData}
      .resultData=${results}
      .currentMode=${this.heatmapView}
      .onModeChange=${(/** @type {HeatmapViewMode} */ m) => (this.heatmapView = m)}
      .onSelectScenario=${(/** @type {string} */ scenId) => {
        this.selectedScenario = scenId;
        this.setPanelOpen('scenarios', true);
      }}
    ></ing-heatmap-view>`;
  }

  /** Scenarios plus the utopia reference (comparison and analysis). */
  runsWithUtopia() {
    const results = this.results;
    return results ? [...(results.utopiaRun ? [results.utopiaRun] : []), ...results.scenarios] : [];
  }

  selectedRun() {
    return this.runsWithUtopia().find(s => s.id === this.selectedScenario) ?? this.results?.scenarios[0];
  }

  renderScenarioCards() {
    const results = this.results;
    if (!results) return nothing;
    const selectedRun = this.selectedRun();
    /** @param {ScenarioRun} run */
    const radarData = run => {
      const m = run.result.metrics;
      return [
        { subject: 'IB', A: m.ibCompliance ?? 100 },
        { subject: 'Mandatory', A: m.mandatoryDaysCompliance },
        { subject: 'Preferred', A: m.preferredDaysCompliance },
        { subject: 'Zones', A: m.preferredZonesCompliance },
        { subject: 'Co-presence', A: m.coPresenceCompliance },
        { subject: 'Same floor', A: m.sameFloorCompliance },
        { subject: 'Stability', A: m.stabilityCompliance },
      ];
    };
    /** @param {Event} e */
    const stop = e => e.stopPropagation();

    return html`<div class="@container">
      <div class="grid grid-cols-1 @3xl:grid-cols-2 gap-6">
        ${results.scenarios.map(
          s => html`<div
            class=${`p-6 border transition-all flex flex-col h-full relative ${
              selectedRun?.id === s.id
                ? 'border-[var(--color-outline-variant)] border-t-[var(--color-primary)] border-t-2 bg-[var(--color-surface-low)]'
                : 'border-[var(--color-outline-variant)] bg-[var(--color-surface)] hover:border-[var(--color-on-surface-variant)] cursor-pointer'
            }`}
            @click=${() => (this.selectedScenario = s.id)}
          >
            <div class="mb-4">
              ${s.source === 'imported'
                ? html`<div class="flex items-center justify-between gap-2 mb-2">
                    <span
                      class="text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded-xs border border-[var(--color-outline-variant)] text-[var(--color-on-surface-variant)] truncate"
                      title=${s.sourceFile ?? nothing}
                      >Uploaded · ${s.sourceFile}</span
                    >
                    <button
                      type="button"
                      @click=${(/** @type {Event} */ e) => {
                        stop(e);
                        this.removeImported(s.id);
                      }}
                      class="text-[11px] text-[var(--color-on-surface-variant)] hover:text-red-400 inline-flex items-center gap-1"
                      title="Remove from the comparison"
                    >
                      ${icon(Trash2, 'w-3 h-3')} Remove
                    </button>
                  </div>`
                : nothing}
              <h3 class="text-base font-semibold mb-1 text-[var(--color-on-surface)]">${s.name}</h3>
              ${s.description ? html`<p class="text-xs text-[var(--color-on-surface-variant)] leading-relaxed">${s.description}</p>` : nothing}
              <p class="text-[11px] text-[var(--color-on-surface-variant)] mt-1 font-mono">
                absenteeism ${Math.round(s.parameters.absenteeism * 100)}% · overbooking ×${s.parameters.overbooking}
              </p>
              <ing-scenario-warnings .warnings=${s.result.analytics.warnings} .compact=${true}></ing-scenario-warnings>
            </div>

            <div class="h-48 w-full mt-auto"><ing-radar-chart .data=${radarData(s)} .name=${'Compliance (%)'}></ing-radar-chart></div>

            <div class="mt-4 pt-4 border-t border-[var(--color-outline-variant)] flex flex-col gap-3">
              <div class="grid grid-cols-3 gap-2 text-center text-[10px]">
                <div class="p-1.5 border border-[var(--color-outline-variant)] rounded-xs">
                  <div class="text-[var(--color-on-surface-variant)] uppercase">Denied days</div>
                  <div class="font-mono font-semibold text-sm">${s.result.analytics.kpis.deniedDays}</div>
                </div>
                <div class="p-1.5 border border-[var(--color-outline-variant)] rounded-xs">
                  <div class="text-[var(--color-on-surface-variant)] uppercase">Floor moves</div>
                  <div class="font-mono font-semibold text-sm">${s.result.analytics.kpis.unitsMovingFloors}</div>
                </div>
                <div class="p-1.5 border border-[var(--color-outline-variant)] rounded-xs">
                  <div class="text-[var(--color-on-surface-variant)] uppercase">Peak occupancy</div>
                  <div class="font-mono font-semibold text-sm">${Math.round(s.result.analytics.kpis.peakBuildingOccupancy * 100)}%</div>
                </div>
              </div>

              <div class="p-2.5 bg-[var(--color-surface-high)]/60 rounded-xs border border-[var(--color-outline-variant)] text-[10px]">
                <div class="font-semibold uppercase tracking-wider text-[9px] flex items-center gap-1 text-[var(--color-on-surface)] mb-1.5">
                  ${icon(Sliders, 'w-2.5 h-2.5 text-[var(--color-primary)]')} Weights used
                </div>
                <div class="grid grid-cols-3 gap-1 text-center font-mono">
                  ${/** @type {[string, number][]} */ ([
                    ['Days', s.weights.day],
                    ['Zones', s.weights.zone],
                    ['Co-presence', s.weights.affinity],
                    ['Stability', s.weights.sameZone],
                    ['Department', s.weights.cohesion ?? 0],
                    ['Balance', s.weights.balance ?? 0],
                  ]).map(
                    ([label, v]) => html`<div class="bg-[var(--color-surface)] p-1 rounded-xs border border-[var(--color-outline-variant)]"><span
                        class="text-[var(--color-on-surface-variant)] block text-[8px] uppercase"
                        >${label}</span
                      ><span class="font-bold text-[var(--color-on-surface)] text-[10px]">${v}</span></div>`,
                  )}
                </div>
              </div>

              <div class="grid grid-cols-2 gap-2">
                <button
                  @click=${(/** @type {Event} */ e) => {
                    stop(e);
                    this.viewingPlan = this.viewingPlan === s.id ? null : s.id;
                  }}
                  class="flex-1 btn-secondary text-xs py-1.5 flex items-center justify-center gap-1.5"
                >
                  ${icon(Eye, 'w-3.5 h-3.5')} ${this.viewingPlan === s.id ? 'Hide' : 'Plan'}
                </button>
                <button
                  @click=${(/** @type {Event} */ e) => {
                    stop(e);
                    this.heatmapView = s.id;
                    this.setPanelOpen('hotspots', true);
                  }}
                  class=${`flex-1 text-xs py-1.5 flex items-center justify-center gap-1.5 rounded-xs transition-colors border ${
                    this.heatmapView === s.id
                      ? 'bg-[var(--color-surface-high)] text-[var(--color-primary)] border-[var(--color-primary)] font-semibold'
                      : 'btn-secondary'
                  }`}
                  title=${`Show ${s.name} on the heatmap`}
                >
                  ${icon(Layers, 'w-3.5 h-3.5')} ${this.heatmapView === s.id ? 'On heatmap' : 'Heatmap'}
                </button>
                <button
                  @click=${(/** @type {Event} */ e) => {
                    stop(e);
                    this.selectedScenario = s.id;
                    this.resultsTab = 'analysis';
                  }}
                  class="flex-1 btn-secondary text-xs py-1.5 flex items-center justify-center gap-1.5"
                >
                  ${icon(Gauge, 'w-3.5 h-3.5')} Analysis
                </button>
                <button
                  @click=${(/** @type {Event} */ e) => {
                    stop(e);
                    this.exportPlan(s);
                  }}
                  class="flex-1 btn-primary text-xs py-1.5 flex items-center justify-center gap-1.5"
                >
                  ${icon(Download, 'w-3.5 h-3.5')} Export
                </button>
              </div>
            </div>

            ${this.viewingPlan === s.id
              ? html`<div class="mt-6 pt-6 border-t border-[var(--color-outline-variant)]">
                  <h4 class="text-xs font-semibold mb-3 text-[var(--color-on-surface)] uppercase tracking-wider">Allocation overview</h4>
                  <div class="max-h-48 overflow-y-auto pr-2">
                    <table class="w-full text-left text-xs">
                      <thead>
                        <tr>
                          <th class="pb-2 text-[var(--color-on-surface-variant)] font-medium">Department / Sub-department</th>
                          <th class="pb-2 text-[var(--color-on-surface-variant)] font-medium">Day</th>
                          <th class="pb-2 text-[var(--color-on-surface-variant)] font-medium text-right">Zone</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${s.result.assignments.slice(0, 30).map(
                          a => html`<tr class="border-t border-[var(--color-outline-variant)]">
                            <td class="py-2 font-medium text-[var(--color-on-surface)]">${a.team_id}</td>
                            <td class="py-2 text-[var(--color-on-surface-variant)]">${a.day}</td>
                            <td class="py-2 text-right text-[var(--color-on-surface)]">${a.zone_id}</td>
                          </tr>`,
                        )}
                      </tbody>
                    </table>
                    ${s.result.assignments.length > 30
                      ? html`<p class="text-xs text-center mt-3 text-[var(--color-on-surface-variant)]">
                          ... and ${s.result.assignments.length - 30} more (see the export).
                        </p>`
                      : nothing}
                  </div>
                </div>`
              : nothing}
          </div>`,
        )}
      </div>
    </div>`;
  }

  scenarioPicker() {
    const runs = this.runsWithUtopia();
    if (!this.results || runs.length <= 1) return nothing;
    const selectedId = this.selectedRun()?.id;
    return html`<label class="flex items-center gap-2 text-xs mb-4">
      <span class="text-[var(--color-on-surface-variant)]">Scenario</span>
      <select
        .value=${selectedId ?? ''}
        @change=${(/** @type {Event} */ e) => (this.selectedScenario = /** @type {HTMLSelectElement} */ (e.target).value)}
        class="text-xs bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)] rounded-xs px-2 py-1 text-[var(--color-on-surface)]"
        aria-label="Scenario"
      >
        ${runs.map(s => html`<option value=${s.id} ?selected=${s.id === selectedId}>${s.name}${s.source === 'utopia' ? ' — reference' : ''}</option>`)}
      </select>
    </label>`;
  }

  renderConcessions() {
    const selectedRun = this.selectedRun();
    if (!selectedRun) return nothing;
    const concessions = selectedRun.result.concessions;
    return html`<div>
      ${this.scenarioPicker()}
      <p class="text-sm text-[var(--color-on-surface-variant)] mb-6 max-w-2xl leading-relaxed">Requests that could not be fully met in ${selectedRun.name}.</p>
      ${concessions.length === 0
        ? html`<div class="p-8 text-center border border-[var(--color-outline-variant)] bg-[var(--color-surface-low)]">
            ${icon(CheckCircle2, 'w-8 h-8 mx-auto mb-3 text-[var(--color-on-surface-variant)]')}
            <p class="text-sm font-medium text-[var(--color-on-surface)]">No concessions necessary</p>
            <p class="text-xs text-[var(--color-on-surface-variant)] mt-1">All requests could be respected.</p>
          </div>`
        : html`<div class="space-y-2">
            ${concessions.map(
              c => html`<div
                class="border border-[var(--color-outline-variant)] bg-[var(--color-surface-low)] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div class="flex flex-col gap-1">
                  <span class="text-xs font-semibold text-[var(--color-on-surface)]">${c.team_id}</span>
                  <span class="text-sm text-[var(--color-on-surface-variant)]">${c.reason}</span>
                </div>
                <div class="text-sm font-medium text-[var(--color-on-surface)] md:text-right">${c.action}</div>
              </div>`,
            )}
          </div>`}
    </div>`;
  }

  renderResults() {
    const results = this.results;
    if (!results) return nothing;
    const selectedRun = this.selectedRun();
    const resultsAreStale = Boolean(this.resultData) && this.lastRunSignature !== this.runSignature;
    /** @type {{ key: ResultsTab; label: string }[]} */
    const tabs = [
      { key: 'scenarios', label: 'Scenarios' },
      { key: 'compare', label: 'Compare' },
      { key: 'analysis', label: 'Analysis' },
      { key: 'concessions', label: 'Concessions' },
    ];
    const tab = this.resultsTab;
    return html`<div>
      ${resultsAreStale
        ? html`<div
            role="status"
            class="mb-4 p-3 text-xs rounded-xs border flex items-start gap-2"
            style="border-color: var(--status-warn-border); background-color: var(--status-warn-bg); color: var(--status-warn-text);"
          >
            ${icon(AlertTriangle, 'w-4 h-4 shrink-0')}
            <span>Scenarios or model parameters changed since this run. Run the pipeline again to update the results.</span>
          </div>`
        : nothing}
      <div class="flex flex-wrap items-end justify-between gap-2 border-b border-[var(--color-outline-variant)] mb-6">
        <div class="flex gap-5" role="tablist" aria-label="Results">
          ${tabs.map(
            t => html`<button
              role="tab"
              aria-selected=${String(tab === t.key)}
              @click=${() => (this.resultsTab = t.key)}
              class=${`text-xs font-semibold uppercase tracking-wider pb-3 border-b-2 transition-colors ${
                tab === t.key
                  ? 'text-[var(--color-primary)] border-[var(--color-primary)]'
                  : 'text-[var(--color-on-surface-variant)] border-transparent hover:text-[var(--color-on-surface)]'
              }`}
            >
              ${t.label}
            </button>`,
          )}
        </div>
        ${this.uploadAllocationButton('mb-2')}
      </div>
      ${tab === 'scenarios' ? this.renderScenarioCards() : nothing}
      ${tab === 'compare'
        ? html`<ing-scenario-comparison
            .runs=${results.scenarios}
            .reference=${results.utopiaRun}
            .selectedId=${selectedRun?.id}
            .onSelect=${(/** @type {string} */ id) => {
              this.selectedScenario = id;
              this.resultsTab = 'analysis';
            }}
          ></ing-scenario-comparison>`
        : nothing}
      ${tab === 'analysis' && selectedRun
        ? html`<div>
            ${this.scenarioPicker()}
            <ing-scenario-analysis .run=${selectedRun} .inputData=${results.inputData}></ing-scenario-analysis>
          </div>`
        : nothing}
      ${tab === 'concessions' ? this.renderConcessions() : nothing}
    </div>`;
  }

  // --- Panels (desktop: resizable group; smaller screens: stacked) ---

  /**
   * @param {string} id
   * @param {string} className
   * @param {unknown} content
   */
  panel(id, className, content) {
    if (!this.isDesktop) return html`<div class=${`w-full ${className || ''}`}>${content}</div>`;
    return html`<div data-panel="true" id=${id} style=${`${PANEL_OUTER_STYLE}flex: ${this.panelSize(id)} 1 0px;overflow:visible;`}>
      <div class=${className} style=${PANEL_INNER_STYLE}>${content}</div>
    </div>`;
  }

  /**
   * @param {number} index Separator between panel `index` and `index + 1`
   * @param {string} controls Id of the panel before the separator
   */
  separator(index, controls) {
    return html`<div
      role="separator"
      aria-orientation="vertical"
      class="w-6 -mx-3 flex flex-col items-center justify-center cursor-col-resize group z-10 shrink-0"
      data-separator=${this.draggingSeparator === index ? 'active' : 'inactive'}
      tabindex="0"
      aria-controls=${controls}
      style="flex:0 0 auto;touch-action:none;"
      @pointerdown=${(/** @type {PointerEvent} */ e) => this.startSeparatorDrag(e, index)}
      @keydown=${(/** @type {KeyboardEvent} */ e) => this.separatorKey(e, index)}
    >
      <div class="w-1.5 h-12 rounded-full bg-[var(--color-outline-variant)] group-hover:bg-[var(--color-primary)] transition-colors flex items-center justify-center">
        ${icon(GripVertical, 'w-4 h-4 text-transparent group-hover:text-[var(--color-surface)] transition-colors')}
      </div>
    </div>`;
  }

  /**
   * Fold button at the top of a desktop panel.
   * @param {FoldablePanel} panel
   * @param {boolean} isOpen
   * @param {string} name
   * @param {number} openPanelCount
   */
  foldButton(panel, isOpen, name, openPanelCount) {
    return html`<button
      @click=${() => this.togglePanel(panel)}
      ?disabled=${isOpen && openPanelCount === 1}
      class=${`p-1 text-[var(--color-on-surface-variant)] hover:text-[var(--color-primary)] disabled:opacity-30 disabled:cursor-not-allowed transition-colors ${
        !isOpen ? 'mx-auto' : ''
      }`}
      title=${isOpen ? (openPanelCount === 1 ? 'At least one panel stays open' : `Collapse ${name}`) : `Expand ${name}`}
    >
      ${isOpen ? icon(ChevronLeft, 'w-5 h-5') : icon(ChevronRight, 'w-5 h-5')}
    </button>`;
  }

  /** @param {number} openPanelCount */
  renderSidebar(openPanelCount) {
    const { parsedData, validationReport, isSidebarOpen } = this;
    const customScenarios = !areScenariosDefault(this.scenarios);
    const invalid = Boolean(validationReport && !validationReport.isValid);
    return html`<div class="hidden xl:flex justify-between items-center border-b border-[var(--color-outline-variant)] pb-3">
        ${isSidebarOpen
          ? html`<span class="text-xs font-semibold uppercase tracking-wider text-[var(--color-on-surface-variant)]">Controls &amp; Validation</span>`
          : nothing}
        ${this.foldButton('sidebar', isSidebarOpen, 'Sidebar', openPanelCount)}
      </div>

      <div class=${`flex flex-col gap-6 transition-opacity duration-300 ${isSidebarOpen ? 'opacity-100' : 'xl:opacity-0 xl:hidden'}`}>
        <section class="border border-[var(--color-outline-variant)] bg-[var(--color-surface)] p-6">
          <div class="flex items-center justify-between mb-6 pb-4 border-b border-[var(--color-outline-variant)]">
            <div class="flex items-center gap-3">
              ${icon(UploadCloud, 'w-5 h-5 text-[var(--color-primary)]')}
              <h2 class="font-semibold text-sm uppercase tracking-wider text-[var(--color-on-surface)]">1. Data Initialization &amp; Validation</h2>
            </div>
            <div class="flex items-center gap-2">
              <button
                id="btn-open-weights-menu"
                type="button"
                @click=${() => (this.isWeightsMenuOpen = !this.isWeightsMenuOpen)}
                class=${`text-xs px-2.5 py-1.5 rounded-sm border transition-colors font-medium shadow-xs flex items-center gap-1.5 ${
                  customScenarios
                    ? 'border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]'
                    : 'border-[var(--color-outline-variant)] bg-[var(--color-surface-low)] hover:bg-[var(--color-surface-high)] hover:border-[var(--color-primary)] text-[var(--color-on-surface)]'
                }`}
                title="Define and edit the scenarios to run"
              >
                ${icon(Sliders, 'w-3.5 h-3.5 text-[var(--color-primary)]')}
                <span>Scenarios</span>
                ${customScenarios ? html`<span class="w-1.5 h-1.5 rounded-full bg-amber-400" title="Custom scenarios"></span>` : nothing}
              </button>
              <button
                id="btn-open-mapping-config"
                type="button"
                @click=${() => (this.showConfigEditor = true)}
                class="text-xs px-2.5 py-1.5 rounded-sm border border-[var(--color-outline-variant)] bg-[var(--color-surface-low)] hover:bg-[var(--color-surface-high)] hover:border-[var(--color-primary)] text-[var(--color-on-surface)] flex items-center gap-1.5 transition-colors font-medium shadow-xs"
                title="View and edit Many-to-One column & sheet mapping configuration"
              >
                ${icon(SlidersHorizontal, 'w-3.5 h-3.5 text-[var(--color-primary)]')}
                <span>Mapping Config</span>
              </button>
            </div>
          </div>

          <div class="flex flex-col gap-6">
            <div
              @dragover=${(/** @type {DragEvent} */ e) => e.preventDefault()}
              @drop=${(/** @type {DragEvent} */ e) => this.handleDrop(e)}
              class="bg-[var(--color-surface-low)] p-6 text-center transition-colors hover:bg-[var(--color-surface-high)] border border-dashed border-[var(--color-outline-variant)] rounded-xs"
            >
              ${icon(UploadCloud, 'w-8 h-8 text-[var(--color-on-surface-variant)] mx-auto mb-3')}
              <h3 class="text-sm font-semibold mb-1">Upload your working documents</h3>
              <p class="text-[var(--color-on-surface-variant)] mb-4 text-xs">
                Drop all your Excel files (.xlsx) at once, as they are: people list (UWP), seat capacity per cluster, information barriers, presence
                overview, co-presence… The app finds what each sheet holds and gathers the information it needs. An input file exported from the editor,
                or an exported allocation to compare, can be added too.
              </p>

              <input type="file" id="file-upload" class="hidden" accept=".xlsx" multiple @change=${(/** @type {Event} */ e) => this.handleFileChange(e)} />
              <label for="file-upload" class="btn-secondary cursor-pointer inline-block w-full text-xs py-2 text-center mb-2"
                >${this.sourceFiles.length ? 'Add Excel files' : 'Browse Excel files'}</label
              >

              <button
                id="btn-upload-box-mapping-config"
                type="button"
                @click=${() => (this.showConfigEditor = true)}
                class="text-xs text-[var(--color-on-surface-variant)] hover:text-[var(--color-primary)] flex items-center justify-center gap-1.5 transition-colors mb-3 w-full py-1 hover:bg-[var(--color-surface)] rounded-xs"
                title="Configure alternative column names, sheets, and normalization"
              >
                ${icon(SlidersHorizontal, 'w-3 h-3 text-[var(--color-primary)]')}
                <span>Configure column mapping</span>
              </button>

              <div class="pt-3 border-t border-[var(--color-outline-variant)] flex flex-col gap-1.5 text-left">
                <span class="text-[10px] uppercase font-semibold text-[var(--color-on-surface-variant)] tracking-wider">Or load test dataset:</span>
                <div class="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    @click=${() => this.loadDemoData('valid')}
                    class="px-2 py-1 text-[11px] bg-[var(--color-surface)] hover:bg-[var(--color-surface-high)] border border-[var(--color-outline-variant)] text-[var(--color-on-surface)] flex items-center justify-center gap-1 transition-colors rounded-xs"
                  >
                    ${icon(Sparkles, 'w-3 h-3 text-emerald-400')} Valid Data
                  </button>
                  <button
                    type="button"
                    @click=${() => this.loadDemoData('invalid')}
                    class="px-2 py-1 text-[11px] bg-[var(--color-surface)] hover:bg-[var(--color-surface-high)] border border-[var(--status-error-border)] text-[var(--status-error-text)] flex items-center justify-center gap-1 transition-colors rounded-xs"
                  >
                    ${icon(AlertCircle, 'w-3 h-3')} Data with Errors
                  </button>
                </div>
              </div>
            </div>

            <ing-source-import-panel
              .files=${this.detectedFiles}
              .result=${this.importResult}
              .settings=${this.importSettings}
              .onSettingsChange=${(/** @type {ImportSettings} */ s) => (this.importSettings = s)}
              .overrides=${this.sourceOverrides}
              .onOverride=${(/** @type {string} */ key, /** @type {SheetOverride | null} */ o) => this.handleSourceOverride(key, o)}
              .onRemoveFile=${(/** @type {number} */ index) => this.removeSourceFile(index)}
              .onClear=${() => this.clearSources()}
              .mappingConfig=${this.mappingConfig}
              .notes=${this.importNotes}
              .onShowRawFiles=${() => (this.showRawFiles = true)}
            ></ing-source-import-panel>

            ${validationReport
              ? html`<ing-validation-report-view
                  .report=${validationReport}
                  .onOpenEditorTab=${(/** @type {EditorTab} */ tab) => {
                    this.isEditing = true;
                    this.editorTab = tab;
                  }}
                ></ing-validation-report-view>`
              : nothing}

            <ing-model-parameters-panel
              .parameters=${this.parameters}
              .onChange=${(/** @type {ModelParameters} */ p) => (this.parameters = normalizeParameters(p))}
              .data=${parsedData}
              .isOpen=${this.isParamsOpen}
              .onToggleOpen=${() => (this.isParamsOpen = !this.isParamsOpen)}
            ></ing-model-parameters-panel>

            <ing-optimization-weights-menu
              .scenarios=${this.scenarios}
              .onChange=${(/** @type {ScenarioDefinition[]} */ s) => (this.scenarios = s)}
              .parameters=${this.parameters}
              .onParametersChange=${(/** @type {Partial<ModelParameters>} */ p) => {
                const prev = this.parameters;
                this.parameters = normalizeParameters({ ...prev, ...p, familyRigidity: { ...prev.familyRigidity, ...(p.familyRigidity ?? {}) } });
              }}
              .isOpen=${this.isWeightsMenuOpen}
              .onToggleOpen=${() => (this.isWeightsMenuOpen = !this.isWeightsMenuOpen)}
            ></ing-optimization-weights-menu>

            ${parsedData
              ? html`<div class="animate-in fade-in slide-in-from-bottom-4">
                  <div class="flex justify-between items-end mb-2">
                    <h3 class="text-sm font-semibold text-[var(--color-on-surface)]">Active Dataset</h3>
                    <button
                      @click=${() => (this.isEditing = !this.isEditing)}
                      class="text-xs text-[var(--color-on-surface-variant)] flex items-center gap-1.5 hover:text-[var(--color-on-surface)] transition-colors"
                    >
                      ${this.isEditing ? icon(Eye, 'w-3.5 h-3.5') : icon(Edit3, 'w-3.5 h-3.5')} ${this.isEditing ? 'View summary stats' : 'Open table editor'}
                    </button>
                  </div>

                  ${this.isEditing
                    ? html`<ing-data-editor
                        .data=${parsedData}
                        .parameters=${this.parameters}
                        .onChange=${(/** @type {InputData} */ d) => this.handleDataChange(d)}
                        .tab=${this.editorTab}
                        .onTabChange=${(/** @type {EditorTab} */ t) => (this.editorTab = t)}
                        .onExport=${() => this.exportInput()}
                        .rawFileCount=${this.sourceFiles.length}
                        .onShowRawFiles=${() => (this.showRawFiles = true)}
                      ></ing-data-editor>`
                    : this.renderStats()}

                  <div class="mt-8 pt-8 border-t border-[var(--color-outline-variant)]">
                    <button
                      @click=${() => this.runOptimization()}
                      ?disabled=${this.isOptimizing || (validationReport ? !validationReport.isValid : false)}
                      class=${`btn-primary w-full flex items-center justify-center gap-2 text-sm py-3 transition-opacity ${
                        invalid ? 'opacity-40 cursor-not-allowed bg-red-900/40 text-red-300 border-red-500/30' : ''
                      }`}
                      title=${invalid ? `Optimization blocked: Fix ${validationReport.errorCount} error(s) in data first.` : 'Execute optimization pipeline'}
                    >
                      ${icon(Play, 'w-4 h-4 fill-current')}
                      ${invalid
                        ? `Resolve ${validationReport.errorCount} Error(s) to Run`
                        : `Run ${this.scenarios.length} scenario${this.scenarios.length > 1 ? 's' : ''}`}
                    </button>
                    ${this.uploadAllocationButton('mt-3 w-full')}
                  </div>
                </div>`
              : nothing}
            ${this.error
              ? html`<div class="p-4 border border-red-500/40 bg-red-950/20 text-red-300 flex items-start gap-3 text-left rounded-sm">
                  ${icon(AlertCircle, 'w-4 h-4 shrink-0 mt-0.5 text-red-400')}
                  <div>
                    <p class="font-semibold text-xs uppercase tracking-wider mb-1">Validation / Resolution Notice</p>
                    <p class="text-xs leading-relaxed">${this.error}</p>
                  </div>
                </div>`
              : nothing}
          </div>
        </section>
      </div>

      ${!isSidebarOpen
        ? html`<div class="hidden xl:flex flex-col items-center gap-6 mt-4 opacity-100 transition-opacity duration-300">
            <div
              class="p-2 bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)] rounded-sm cursor-pointer hover:border-[var(--color-primary)] transition-colors"
              title="Data Initialization & Validation"
              @click=${() => this.setPanelOpen('sidebar', true)}
            >
              ${icon(UploadCloud, 'w-5 h-5 text-[var(--color-primary)]')}
            </div>
            <div
              class=${`p-2 bg-[var(--color-surface-low)] border rounded-sm cursor-pointer hover:border-[var(--color-primary)] transition-colors relative ${
                customScenarios ? 'border-amber-500/50 text-amber-300' : 'border-[var(--color-outline-variant)] text-[var(--color-primary)]'
              }`}
              title="Scenarios"
              @click=${() => {
                this.setPanelOpen('sidebar', true);
                this.isWeightsMenuOpen = true;
              }}
            >
              ${icon(Sliders, 'w-5 h-5')}${customScenarios ? html`<span class="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-400"></span>` : nothing}
            </div>
            ${parsedData
              ? html`<div
                  class=${`p-2 bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)] rounded-sm cursor-pointer hover:border-[var(--color-primary)] transition-colors ${
                    invalid ? 'opacity-40 cursor-not-allowed' : ''
                  }`}
                  title=${invalid ? 'Validation errors present' : 'Run Pipeline'}
                  @click=${() => this.runOptimization()}
                >
                  ${icon(Play, 'w-5 h-5 text-[var(--color-primary)]')}
                </div>`
              : nothing}
          </div>`
        : nothing}`;
  }

  /**
   * Hotspots (heatmap) or scenarios panel of the results layout.
   * @param {FoldablePanel} panel
   * @param {boolean} isOpen
   * @param {number} openPanelCount
   */
  renderResultPanel(panel, isOpen, openPanelCount) {
    const hot = panel === 'hotspots';
    const title = hot ? '2. Heatmap & Scenarios' : '3. Scenarios & analysis';
    const titleIcon = hot ? icon(Layers, 'w-5 h-5 text-[var(--color-primary)]') : icon(Settings, 'w-5 h-5 text-[var(--color-on-surface-variant)]');
    return html`<section
      class=${`border border-[var(--color-outline-variant)] bg-[var(--color-surface)] flex flex-col h-full ${isOpen ? 'p-6' : 'p-6 xl:px-2'}`}
    >
      <div class="hidden xl:flex justify-between items-center border-b border-[var(--color-outline-variant)] pb-3 mb-6">
        ${isOpen
          ? html`<div class="flex items-center gap-3">
              ${titleIcon}
              <h2 class="font-semibold text-sm uppercase tracking-wider text-[var(--color-on-surface)]">${title}</h2>
            </div>`
          : nothing}
        ${this.foldButton(panel, isOpen, hot ? 'Heatmap' : 'Scenarios', openPanelCount)}
      </div>
      <div class="xl:hidden flex items-center gap-3 mb-6 pb-4 border-b border-[var(--color-outline-variant)]">
        ${titleIcon}
        <h2 class="font-semibold text-sm uppercase tracking-wider text-[var(--color-on-surface)]">${title}</h2>
      </div>

      <div class=${`transition-opacity duration-300 ${isOpen ? 'opacity-100' : 'xl:opacity-0 xl:hidden'}`}>
        ${hot ? this.renderHeatmap() : this.renderResults()}
      </div>

      ${!isOpen
        ? html`<div class="hidden xl:flex flex-col items-center gap-6 mt-4 opacity-100 transition-opacity duration-300">
            <div
              class="p-2 bg-[var(--color-surface-low)] border border-[var(--color-outline-variant)] rounded-sm cursor-pointer hover:border-[var(--color-primary)] transition-colors"
              title=${hot ? 'Heatmap: Utopia & Scenarios' : 'Scenarios & analysis'}
              @click=${() => this.setPanelOpen(panel, true)}
            >
              ${hot ? icon(Layers, 'w-5 h-5 text-[var(--color-primary)]') : icon(Settings, 'w-5 h-5 text-[var(--color-primary)]')}
            </div>
          </div>`
        : nothing}
    </section>`;
  }

  renderPlaceholder() {
    return html`<div
      class="border border-[var(--color-outline-variant)] bg-[var(--color-surface-low)] h-full min-h-[400px] flex flex-col items-center justify-center text-[var(--color-on-surface-variant)] p-8 text-center"
    >
      ${icon(Settings, 'w-8 h-8 mb-4 opacity-50')}
      <p class="text-sm font-medium mb-1">Awaiting data initialization and pre-flight validation.</p>
      <p class="text-xs max-w-md opacity-80">
        Upload an Excel workbook (zones, departments &amp; sub-departments, presence &amp; preferences, department rules) or load a test dataset, then run the
        scenarios.
      </p>
    </div>`;
  }

  renderPanels() {
    const results = this.results;
    const isDesktop = this.isDesktop;
    const openPanelCount = this.resultData ? [this.isSidebarOpen, this.isHotspotOpen, this.isScenariosOpen].filter(Boolean).length : 2;
    const panelClass = 'flex flex-col gap-6 overflow-visible';
    const content = html`${this.panel('sidebar', panelClass, this.renderSidebar(openPanelCount))}${isDesktop && results
      ? this.separator(0, 'sidebar')
      : nothing}${results ? this.panel('hotspots', panelClass, this.renderResultPanel('hotspots', this.isHotspotOpen, openPanelCount)) : nothing}${isDesktop &&
    results
      ? this.separator(1, 'hotspots')
      : nothing}${results ? this.panel('scenarios', panelClass, this.renderResultPanel('scenarios', this.isScenariosOpen, openPanelCount)) : nothing}${!results
      ? this.panel('placeholder', 'flex-1 flex flex-col gap-6 min-w-0 w-full h-full', this.renderPlaceholder())
      : nothing}`;
    const group = isDesktop
      ? html`<div class="!overflow-visible w-full h-full" data-group="true" style=${GROUP_STYLE}>${content}</div>`
      : html`<div class="flex flex-col gap-6">${content}</div>`;
    return keyed(`${results ? 'results' : 'idle'}|${isDesktop}`, group);
  }

  render() {
    const theme = this.theme;
    return html`<div
      data-theme=${theme}
      class="min-h-screen bg-[var(--color-surface)] text-[var(--color-on-surface)] font-sans selection:bg-[var(--color-primary)] selection:text-[var(--color-on-primary)] relative"
    >
      ${this.isOptimizing
        ? html`<div class="fixed inset-0 bg-[var(--color-surface)]/90 z-[100] flex flex-col items-center justify-center animate-in fade-in duration-300">
            <div class="w-8 h-8 border-2 border-[var(--color-surface-high)] border-t-[var(--color-primary)] rounded-full animate-spin mb-6"></div>
            <h2 class="text-xl font-semibold mb-2">Optimization in progress</h2>
            <p class="text-sm text-[var(--color-on-surface-variant)] font-mono">${this.optiStep}</p>
          </div>`
        : nothing}

      <header
        class="px-8 py-5 sticky top-0 z-50 flex justify-between items-center border-b border-[var(--color-outline-variant)] bg-[var(--color-surface)] border-t-2 border-t-[var(--color-primary)]"
      >
        <div class="flex items-center gap-6">
          <h1 class="text-lg font-semibold text-[var(--color-on-surface)] tracking-tight flex items-center gap-3">
            <div
              class="w-6 h-6 bg-[var(--color-primary)] text-[var(--color-on-primary)] flex items-center justify-center rounded-sm font-bold text-[10px] tracking-tighter"
            >
              ING
            </div>
            Space Optimizer
          </h1>
          <div class="hidden lg:block border-l border-[var(--color-outline-variant)] pl-6">
            <p class="text-xs text-[var(--color-on-surface-variant)] uppercase tracking-wider font-medium">
              Department / sub-department allocation &bull; IB rules &bull; Scenario comparison
            </p>
          </div>
        </div>

        <div class="flex items-center gap-4">
          <ing-theme-toggle .theme=${theme} .onToggle=${() => (this.theme = this.theme === 'dark' ? 'light' : 'dark')}></ing-theme-toggle>
        </div>
      </header>

      <main class="max-w-[1600px] mx-auto px-4 lg:px-8 py-8 w-full h-auto xl:h-[calc(100vh-100px)] min-h-[800px]">${this.renderPanels()}</main>

      ${this.showRawFiles
        ? html`<ing-raw-files-viewer
            .files=${this.detectedFiles}
            .sampleNames=${new Set(this.sourceFiles.filter(f => f.sample).map(f => f.name))}
            .onClose=${() => (this.showRawFiles = false)}
          ></ing-raw-files-viewer>`
        : nothing}

      <ing-mapping-config-editor-modal
        .isOpen=${this.showConfigEditor}
        .onClose=${() => (this.showConfigEditor = false)}
        .currentConfig=${this.mappingConfig}
        .onSaveConfig=${(/** @type {ExcelMappingConfig} */ c) => this.handleSaveMappingConfig(c)}
        .onResetToDefault=${() => this.handleResetMappingConfig()}
        .hasActiveFile=${this.sourceFiles.length > 0}
      ></ing-mapping-config-editor-modal>
    </div>`;
  }
}
define('ing-app', App);
