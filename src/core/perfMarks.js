// User Timing marks for the start-up path (DevTools "Timings" track, tests/browser/perf.mjs).
// Each mark name is recorded once; later calls are ignored.
const seen = new Set();

export function perfMark(name) {
  if (seen.has(name)) return;
  seen.add(name);
  try {
    globalThis.performance?.mark?.(name);
  } catch {
    // User Timing is optional
  }
}

/** Runs the synchronous `fn` and records its duration as a `performance.measure` entry. */
export function perfSpan(name, fn) {
  const perf = globalThis.performance;
  const start = perf?.now?.();
  try {
    return fn();
  } finally {
    try {
      if (start != null) perf.measure(name, { start, end: perf.now() });
    } catch {
      // User Timing is optional
    }
  }
}
