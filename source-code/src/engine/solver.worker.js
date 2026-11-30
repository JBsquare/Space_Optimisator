/**
 * Web Worker entry point: runs the optimization off the main thread so the UI
 * stays responsive. Receives { payload } and posts back { ok, result } or
 * { ok: false, error, validationReport }.
 */
import { runOptimization } from './solver.js';
const ctx = /** @type {unknown} */ /** @type {{
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage: (message: unknown) => void;
}} */ (self);
ctx.onmessage = /** @param {MessageEvent} event */ event => {
  const { inputData, parameters, scenarios } = event.data?.payload ?? {};
  try {
    const result = runOptimization(inputData, parameters, scenarios);
    ctx.postMessage({ ok: true, result });
  } catch (err) {
    ctx.postMessage({
      ok: false,
      error: err?.message ?? String(err),
      validationReport: err?.validationReport,
    });
  }
};
