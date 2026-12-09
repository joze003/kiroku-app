// Install IndexedDB before `window` exists. fake-indexeddb attaches the
// global `indexedDB` only when there is no window; the PIN driver needs both.
import 'fake-indexeddb/auto'

// Node has no `window`. Unlock schedules the idle lock on it; the stub
// supplies the two timer calls that path uses. Browsers already have `window`.
const scope = globalThis as typeof globalThis & { window?: Window & typeof globalThis }
if (!scope.window) {
  scope.window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener() {},
  } as unknown as Window & typeof globalThis
}
