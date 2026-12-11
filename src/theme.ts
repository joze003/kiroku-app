export type ThemeChoice = 'system' | 'light' | 'dark';

export const THEME_KEY = 'hibi-theme';

const PAPER = { light: '#F3EFE6', dark: '#1A1815' };
const INK = { light: '#24211C', dark: '#E9E2D4' };

export function themeChoice(): ThemeChoice {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    /* private mode keeps the system theme */
  }
  return 'system';
}

export function resolvedDark(choice = themeChoice()): boolean {
  if (choice === 'dark') return true;
  if (choice === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function applyTheme(choice = themeChoice()): void {
  const root = document.documentElement;
  root.dataset.theme = choice;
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

export function bindThemeListener(): void {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => {
    if (themeChoice() === 'system') applyTheme('system');
  };
  media.addEventListener('change', onChange);
}
