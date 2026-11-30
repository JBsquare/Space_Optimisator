/** @import { InputData, ModelParameters, ScenarioDefinition, SolveResult, ValidationReport } from '../types' */
// Static import: the main-thread fallback must not rely on loading another file.
import { runOptimization } from './solver.js';
/** @extends Error */
export class OptimizationError extends Error {
  validationReport;
  /**
   * @param {string} message
   * @param {ValidationReport} [validationReport]
   */
  constructor(message, validationReport) {
    super(message);
    this.name = 'OptimizationError';
    this.validationReport = validationReport;
  }
}
/**
 * @param {OptimizationPayload} payload
 * @returns {Promise<SolveResult>}
 */
async function runOnMainThread(payload) {
  try {
    return runOptimization(payload.inputData, payload.parameters, payload.scenarios);
  } catch (err) {
    throw new OptimizationError(err?.message ?? String(err), err?.validationReport);
  }
}
/**
 * @param {OptimizationPayload} payload
 * @returns {Promise<SolveResult>}
 */
export function runOptimizationInWorker(payload) {
  /** @type {Worker} */ let worker;
  try {
    // The build (tools/build.py) embeds the worker in the single HTML file and replaces this
    // expression with a worker started from that embedded code, so the file also works from disk.
    worker = new Worker(new URL('./solver.worker.js', import.meta.url), { type: 'module' });
  } catch {
    return runOnMainThread(payload);
  }
  return new Promise((resolve, reject) => {
    let answered = false;
    worker.onmessage = /** @param {MessageEvent} event */ event => {
      answered = true;
      worker.terminate();
      const data = event.data;
      if (data?.ok) {
        resolve(/** @type {SolveResult} */ (data.result));
      } else {
        reject(new OptimizationError(data?.error || 'Optimization failed', data?.validationReport));
      }
    };
    worker.onerror = /** @param {ErrorEvent} event */ event => {
      worker.terminate();
      if (answered) return;
      // The worker script could not run (blocked or failed to load): use the main thread instead.
      event.preventDefault?.();
      runOnMainThread(payload).then(resolve, reject);
    };
    worker.postMessage({ payload });
  });
}
/**
 * @typedef {Object} OptimizationPayload
 * @property {InputData} inputData
 * @property {ModelParameters} parameters
 * @property {ScenarioDefinition[]} scenarios
 */
