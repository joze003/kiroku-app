import { esc } from '../html';
import { navigate } from '../router';
import { app, setShowSecrets } from '../state';

const LINKS: [string, string, string][] = [
  ['/categories', '🗂', 'カテゴリ'],
  ['/sync', '🤝', 'ふたりで共有'],
  ['/want', '🎤', '歌いたいリスト'],
  ['/backup', '📦', 'バックアップ'],
  ['/install', '📲', 'ホーム画面に追加'],
  ['/security', '🔒', 'ロックと暗証番号'],
];

export function renderMenu(root: HTMLElement): void {
  root.innerHTML = `<div class="menu">
    ${
      app.secretCategoryCount
        ? `<button type="button" class="menu-item" data-testid="secret-toggle-menu" aria-pressed="${app.showSecrets ? 'true' : 'false'}">
            <span class="mi-icon">${app.showSecrets ? '👁' : '🙈'}</span>
            <span>${app.showSecrets ? 'シークレットを隠す' : 'シークレットを表示'}</span>
          </button>`
        : ''
    }
    ${LINKS.map(
      ([href, icon, label]) =>
        `<button type="button" class="menu-item" data-href="${esc(href)}"><span class="mi-icon">${icon}</span><span>${esc(label)}</span><span class="chev">›</span></button>`,
    ).join('')}
  </div>
  <div class="callout">
    <p>記録は、まずこの端末に残る。ふたりで共有をオンにして、カテゴリを「共有」にしたものだけが、暗号化されて相手に届くよ。</p>
    <p>シークレットのカテゴリは、暗証番号から作った鍵で暗号化して保存する。表示するまで一覧や集計には出さない。</p>
    <p data-persist>${app.persisted ? 'この端末に残す許可があるよ' : 'ホーム画面に追加すると消えにくいよ'}</p>
  </div>`;
  root.querySelectorAll<HTMLButtonElement>('[data-href]').forEach((button) => {
    button.addEventListener('click', () => navigate(button.dataset.href || '/'));
  });
  root.querySelector('[data-testid="secret-toggle-menu"]')?.addEventListener('click', () => {
    void setShowSecrets(!app.showSecrets);
  });
}
