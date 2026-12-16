export type ThemeChoice = 'light' | 'dark' | 'icons';

export const THEME_KEY = 'hibi-theme';

const PAPER = { light: '#F3EFE6', dark: '#1A1815' };
const INK = { light: '#24211C', dark: '#E9E2D4' };

export function themeChoice(): ThemeChoice {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'icons') return raw;
    if (raw === 'system') return 'light';
  } catch {
    /* private mode keeps the daytime paper */
  }
  return 'light';
}

export function resolvedDark(choice = themeChoice()): boolean {
  return choice === 'dark';
}

export function applyTheme(choice = themeChoice()): void {
  const root = document.documentElement;
  root.dataset.theme = choice;
  if (root.dataset.display === 'eva') return;
  const dark = resolvedDark(choice);
  const paper = dark ? PAPER.dark : PAPER.light;
  const ink = dark ? INK.dark : INK.light;
  root.style.background = paper;
  root.style.color = ink;
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', paper));
}

export function setTheme(choice: ThemeChoice): void {
  try {
    localStorage.setItem(THEME_KEY, choice);
  } catch {
    /* the attribute still updates for this visit */
  }
  applyTheme(choice);
}
