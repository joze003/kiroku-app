import { displayMode, isEva, setDisplayMode, type DisplayMode } from '../display';
import { esc } from '../html';
import { navigate } from '../router';
import { app, setShowSecrets } from '../state';
import { dayOneShortcutDownloadHtml } from '../dayone';
import { releaseNotesHtml, versionLabel } from '../version';
import { getSyncView } from '../sync/controller';
import { menuHouseholdStatus } from '../sync/household-label';
import { SALON_PATH, SALON_TITLE } from '../salons';
import { setTheme, themeChoice, type ThemeChoice } from '../theme';

export const MENU_LINKS: [string, string, string][] = [
  [SALON_PATH, '髪', SALON_TITLE],
  ['/stats', '振', 'ふりかえり'],
  ['/categories', '類', 'カテゴリ編集'],
  ['/sync', '共', 'ふたりで共有'],
  ['/notifications', '通', '通知設定'],
  ['/backup', '控', 'バックアップ'],
];

const THEMES: { id: ThemeChoice; label: string }[] = [
  { id: 'light', label: '昼' },
  { id: 'dark', label: '夜' },
  { id: 'icons', label: 'アイコン' },
];

const DISPLAYS: { id: DisplayMode; label: string }[] = [
  { id: 'normal', label: '通常' },
  { id: 'eva', label: 'エヴァ風' },
];

const NORMAL_CHIPS = ['#F3EFE6', '#F4A261', '#E5989B', '#81B29A'];
const EVA_CHIPS = ['#070605', '#f28a1e', '#ff2a1a', '#3ee0c5'];

export function renderMenu(root: HTMLElement): void {
  const current = themeChoice();
  const display = displayMode();
  const eva = isEva();
  root.innerHTML = `<section class="design-block" data-testid="display-mode">
      <h2>デザイン</h2>
      ${eva ? '<p class="eva-kicker">DISPLAY MODE // 表示モード</p>' : ''}
      <div class="theme-row">
        <span>テーマ</span>
        <div class="tog" role="group" aria-label="表示モード">
          ${DISPLAYS.map(
            (mode) =>
              `<button type="button" data-display-choice="${mode.id}" data-testid="display-${mode.id}" aria-pressed="${display === mode.id ? 'true' : 'false'}">${mode.label}</button>`,
          ).join('')}
        </div>
      </div>
      <div class="swatches">
        ${swatchHtml('normal', '通常', NORMAL_CHIPS, display === 'normal')}
        ${swatchHtml('eva', 'エヴァ風', EVA_CHIPS, display === 'eva')}
      </div>
      <div class="theme-row">
        <span>紙の色</span>
        <div class="tog" role="group" aria-label="紙の色">
          ${THEMES.map(
            (theme) =>
              `<button type="button" data-theme-choice="${theme.id}" data-testid="theme-${theme.id}" aria-pressed="${current === theme.id ? 'true' : 'false'}">${theme.label}</button>`,
          ).join('')}
        </div>
      </div>
      ${eva ? '<p class="hint">通常に戻したときの紙の色</p>' : ''}
    </section>
    <div class="menu">
    ${eva ? '<p class="eva-kicker">OTHER // そのほか</p>' : ''}
    ${
      app.secretCategoryCount
        ? `<button type="button" class="menu-item" data-testid="secret-toggle-menu" aria-pressed="${app.showSecrets ? 'true' : 'false'}">
            <span class="mi-icon">${app.showSecrets ? '表' : '伏'}</span>
            <span>表 <small>${app.showSecrets ? 'シークレットを隠す' : 'シークレットを表示'}</small></span>
          </button>`
        : ''
    }
    ${MENU_LINKS.map(([href, icon, label]) => {
      const status = href === '/sync' ? menuHouseholdStatus(getSyncView()) : null;
      const testId = href === '/sync' ? ' data-testid="menu-sync"' : '';
      const text = status ? `${esc(label)}<small class="menu-home" data-testid="menu-household">${esc(status)}</small>` : esc(label);
      return `<button type="button" class="menu-item"${testId} data-href="${esc(href)}"><span class="mi-icon">${icon}</span><span>${text}</span><span class="chev">›</span></button>`;
    }).join('')}
    ${dayOneShortcutDownloadHtml()}
  </div>
  <p class="app-version" data-testid="app-version">${esc(versionLabel())}</p>
  ${releaseNotesHtml()}`;
  root.querySelectorAll<HTMLButtonElement>('[data-href]').forEach((button) => {
    button.addEventListener('click', () => navigate(button.dataset.href || '/', '/menu'));
  });
  root.querySelector('[data-testid="secret-toggle-menu"]')?.addEventListener('click', () => {
    void setShowSecrets(!app.showSecrets);
  });
  root.querySelectorAll<HTMLButtonElement>('[data-theme-choice]').forEach((button) => {
    button.addEventListener('click', () => {
      const choice = button.dataset.themeChoice;
      if (choice !== 'light' && choice !== 'dark' && choice !== 'icons') return;
      setTheme(choice);
      root.querySelectorAll<HTMLButtonElement>('[data-theme-choice]').forEach((item) => {
        item.setAttribute('aria-pressed', item === button ? 'true' : 'false');
      });
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-display-choice]').forEach((button) => {
    button.addEventListener('click', () => {
      const choice = button.dataset.displayChoice;
      if (choice !== 'normal' && choice !== 'eva') return;
      setDisplayMode(choice);
    });
  });
}

function swatchHtml(id: DisplayMode, label: string, chips: string[], pressed: boolean): string {
  const marks = chips.map((color) => `<i style="background:${esc(color)}"></i>`).join('');
  return `<button type="button" class="swatch" data-display-choice="${id}" data-testid="swatch-${id}" aria-pressed="${pressed ? 'true' : 'false'}" aria-label="${esc(label)}">
      <span class="swatch-name">${esc(label)}</span>
      <span class="swatch-chips">${marks}</span>
    </button>`;
}
