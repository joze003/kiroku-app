import { esc } from './html';
import { formatDayHeading, greeting } from './model';
import { navigate, parseHash, type Route, type TabName } from './router';
import { app, lock, setShowSecrets } from './state';
import { renderBackup } from './views/backup-view';
import { renderCalendar, renderDay } from './views/calendar';
import { renderCategories, renderCategoryEdit } from './views/categories';
import { renderCategory, renderWant } from './views/category';
import { renderForm } from './views/form';
import { renderHome } from './views/home';
import { renderInstall } from './views/install';
import { renderLock } from './views/lock';
import { renderMenu } from './views/menu';
import { renderSecurity } from './views/security';
import { renderSync } from './views/sync-view';
import { renderStats } from './views/stats';
import { renderTimeline } from './views/timeline';

type Header = { kind: 'home' } | { kind: 'title'; title: string; back?: string };

function svg(inner: string): string {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

const TABS: { id: TabName; href: string; label: string; icon: string }[] = [
  { id: 'home', href: '/', label: 'ホーム', icon: svg('<path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z"/>') },
  { id: 'timeline', href: '/timeline', label: '記録', icon: svg('<path d="M8 7h11M8 12h11M8 17h11"/><path d="M4.5 7h.01M4.5 12h.01M4.5 17h.01"/>') },
  { id: 'calendar', href: '/calendar', label: '暦', icon: svg('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/>') },
  { id: 'stats', href: '/stats', label: '集計', icon: svg('<path d="M5 19V10M12 19V5M19 19v-7"/>') },
  { id: 'menu', href: '/menu', label: 'メニュー', icon: svg('<circle cx="6" cy="12" r="0.8" fill="currentColor"/><circle cx="12" cy="12" r="0.8" fill="currentColor"/><circle cx="18" cy="12" r="0.8" fill="currentColor"/>') },
];

function resolve(route: Route): Route {
  if (route.name === 'category' && !app.categories.some((category) => category.id === route.id)) return { name: 'home' };
  if (route.name === 'entry-new' && !app.categories.some((category) => category.id === route.categoryId)) return { name: 'home' };
  if (route.name === 'category-edit' && route.id !== 'new' && !app.categories.some((category) => category.id === route.id)) return { name: 'categories' };
  if (route.name === 'entry-edit' && !app.entries.some((entry) => entry.id === route.id)) return { name: 'home' };
  return route;
}

function headerHtml(header: Header): string {
  const secret =
    app.secretCategoryCount > 0
      ? `<button type="button" class="icon-btn secret-btn" data-testid="secret-toggle" aria-pressed="${app.showSecrets ? 'true' : 'false'}">${app.showSecrets ? '表示中' : 'シークレット'}</button>`
      : '';
  const lockButton = `<button type="button" class="icon-btn" data-testid="lock-now">ロック</button>`;
  const actions = `<div class="top-actions">${secret}${lockButton}</div>`;
  if (header.kind === 'home') {
    return `<header class="top"><div><p class="eyebrow">ひびノート · ${esc(formatDayHeading(Date.now()))}</p><h1>${esc(greeting())}</h1></div>${actions}</header>`;
  }
  const back = header.back
    ? `<button type="button" class="icon-btn back" data-back="${esc(header.back)}" aria-label="戻る">‹</button>`
    : '<span class="back-spacer"></span>';
  return `<header class="top sub">${back}<h1>${esc(header.title)}</h1>${actions}</header>`;
}

function tabHtml(current: TabName): string {
  return TABS.map(
    (tab) =>
      `<button type="button" class="tab" data-testid="nav-${tab.id}" data-href="${tab.href}" ${current === tab.id ? 'aria-current="page"' : ''}>${tab.icon}<span>${tab.label}</span></button>`,
  ).join('');
}

function bindChrome(root: HTMLElement): void {
  root.querySelector('[data-testid="lock-now"]')?.addEventListener('click', () => lock());
  root.querySelector('[data-testid="secret-toggle"]')?.addEventListener('click', () => {
    void setShowSecrets(!app.showSecrets);
  });
  root.querySelectorAll<HTMLButtonElement>('[data-href]').forEach((button) => {
    button.addEventListener('click', () => navigate(button.dataset.href || '/'));
  });
  root.querySelector<HTMLButtonElement>('[data-back]')?.addEventListener('click', (event) => {
    const button = event.currentTarget;
    if (button instanceof HTMLButtonElement) navigate(button.dataset.back || '/');
  });
}

function mount(root: HTMLElement, tab: TabName | null, header: Header, view: (body: HTMLElement) => void): void {
  root.replaceChildren();
  const screen = document.createElement('div');
  screen.className = 'screen';
  const content = document.createElement('div');
  content.className = 'content';
  content.insertAdjacentHTML('afterbegin', headerHtml(header));
  const body = document.createElement('div');
  body.className = 'body';
  content.append(body);
  screen.append(content);
  if (tab) {
    const nav = document.createElement('nav');
    nav.className = 'tabbar';
    nav.innerHTML = tabHtml(tab);
    screen.append(nav);
  }
  root.append(screen);
  bindChrome(root);
  view(body);
}

function categoryTitle(id: string): string {
  const category = app.categories.find((item) => item.id === id);
  if (!category) return 'カテゴリ';
  return `${category.icon} ${category.name}`;
}

export function render(): void {
  const root = document.getElementById('app');
  if (!root) return;
  try {
    if (!app.booted) {
      root.innerHTML = '<div class="screen"><div class="content boot">ひらいてる…</div></div>';
      return;
    }
    if (app.dbError) {
      root.innerHTML = '<div class="screen"><div class="content center-msg"><h1>ひびノート</h1><p>このブラウザでは保存できないみたい。</p></div></div>';
      return;
    }
    if (!app.unlocked) {
      renderLock(root);
      return;
    }
    const raw = parseHash(location.hash);
    const route = resolve(raw);
    if (route.name !== raw.name) {
      const path = route.name === 'categories' ? '/categories' : '/';
      const next = `#${path}`;
      if (location.hash !== next) {
        location.hash = next;
        return;
      }
    }
    switch (route.name) {
      case 'home':
        mount(root, 'home', { kind: 'home' }, renderHome);
        break;
      case 'timeline':
        mount(root, 'timeline', { kind: 'title', title: 'タイムライン' }, renderTimeline);
        break;
      case 'calendar':
        mount(root, 'calendar', { kind: 'title', title: 'カレンダー' }, renderCalendar);
        break;
      case 'day':
        mount(root, null, { kind: 'title', title: formatDayHeading(dateFromIso(route.iso)), back: '/calendar' }, (body) => renderDay(body, route.iso));
        break;
      case 'stats':
        mount(root, 'stats', { kind: 'title', title: '集計' }, renderStats);
        break;
      case 'menu':
        mount(root, 'menu', { kind: 'title', title: 'メニュー' }, renderMenu);
        break;
      case 'category':
        mount(root, null, { kind: 'title', title: categoryTitle(route.id), back: '/' }, (body) => renderCategory(body, route.id));
        break;
      case 'entry-new':
        mount(root, null, { kind: 'title', title: '記録する', back: `/c/${route.categoryId}` }, (body) => renderForm(body, { categoryId: route.categoryId }));
        break;
      case 'entry-edit':
        mount(root, null, { kind: 'title', title: '編集', back: backForEntry(route.id) }, (body) => renderForm(body, { entryId: route.id }));
        break;
      case 'want':
        mount(root, null, { kind: 'title', title: '歌いたい', back: '/menu' }, renderWant);
        break;
      case 'categories':
        mount(root, null, { kind: 'title', title: 'カテゴリ', back: '/menu' }, renderCategories);
        break;
      case 'category-edit':
        mount(root, null, { kind: 'title', title: route.id === 'new' ? 'カテゴリを追加' : 'カテゴリを編集', back: '/categories' }, (body) =>
          renderCategoryEdit(body, route.id),
        );
        break;
      case 'backup':
        mount(root, null, { kind: 'title', title: 'バックアップ', back: '/menu' }, renderBackup);
        break;
      case 'install':
        mount(root, null, { kind: 'title', title: 'ホーム画面に追加', back: '/menu' }, renderInstall);
        break;
      case 'security':
        mount(root, null, { kind: 'title', title: 'ロック', back: '/menu' }, renderSecurity);
        break;
      case 'sync':
        mount(root, null, { kind: 'title', title: 'ふたりで共有', back: '/menu' }, (body) => renderSync(body));
        break;
      case 'join':
        mount(root, null, { kind: 'title', title: '招待をうける', back: '/menu' }, (body) => renderSync(body, route.code));
        break;
      default:
        mount(root, 'home', { kind: 'home' }, renderHome);
    }
  } catch (error) {
    console.error(error);
    root.innerHTML = '<div class="screen"><div class="content"><p>うまく表示できなかった。開き直してみてね。</p></div></div>';
  }
}

function backForEntry(id: string): string {
  const entry = app.entries.find((item) => item.id === id);
  return entry ? `/c/${entry.categoryId}` : '/';
}

function dateFromIso(iso: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return Date.now();
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime();
}
