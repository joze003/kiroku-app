import { applyTheme } from './theme';

export type DisplayMode = 'normal' | 'eva';

export const DISPLAY_KEY = 'hibi-display';

/** Near-black paper. Matches the Eva stylesheet. */
export const EVA_PAPER = '#070605';
/** Body amber. Frame orange is #f28a1e in the stylesheet. */
export const EVA_INK = '#f3b56a';

const listeners = new Set<() => void>();

export function parseDisplayMode(raw: string | null | undefined): DisplayMode {
  return raw === 'eva' ? 'eva' : 'normal';
}

export function displayMode(): DisplayMode {
  try {
    if (typeof localStorage === 'undefined') return 'normal';
    return parseDisplayMode(localStorage.getItem(DISPLAY_KEY));
  } catch {
    return 'normal';
  }
}

export function isEva(): boolean {
  return displayMode() === 'eva';
}

export function subscribeDisplay(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function applyDisplay(mode: DisplayMode = displayMode()): void {
  const root = document.documentElement;
  const eva = mode === 'eva';
  root.dataset.display = eva ? 'eva' : 'normal';
  if (!eva) {
    applyTheme();
    return;
  }
  root.style.background = EVA_PAPER;
  root.style.color = EVA_INK;
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', EVA_PAPER));
}

export function setDisplayMode(mode: DisplayMode): void {
  const next = parseDisplayMode(mode);
  if (displayMode() === next) return;
  try {
    localStorage.setItem(DISPLAY_KEY, next);
  } catch {
    /* the attribute still updates for this visit */
  }
  applyDisplay(next);
  for (const listener of listeners) listener();
}
