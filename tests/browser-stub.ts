// Install IndexedDB before `window` exists. fake-indexeddb attaches the
// global `indexedDB` only when there is no window; the PIN driver needs both.
import 'fake-indexeddb/auto'

// Node has no `window`. Unlock schedules the idle lock on it, and couple sync
// arms a refresh interval on it. The stub supplies those timer calls.
// Browsers already have `window`.
const scope = globalThis as typeof globalThis & { window?: Window & typeof globalThis }
if (!scope.window) {
  scope.window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    addEventListener() {},
  } as unknown as Window & typeof globalThis
}
