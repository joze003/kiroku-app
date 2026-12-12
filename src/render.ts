import { esc } from './html';
import { computeStats, dayKey, formatDayHeading, occurredAt, todayISO } from './model';
import { monthKanji, stampFor, warekiHeading, weekdayKanji } from './present';
import { navigate, parseHash, type Route, type TabName } from './router';
import { app, concealAccounts, lock, setShowSecrets } from './state';
import { renderAccountForm, renderAccounts } from './views/accounts';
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

type Header = { kind: 'home' } | { kind: 'stats' } | { kind: 'title'; title: string; back?: string };

const TABS: { id: TabName; href: string; label: string }[] = [
  { id: 'home', href: '/', label: 'きょう' },
  { id: 'timeline', href: '/timeline', label: '記録' },
  { id: 'calendar', href: '/calendar', label: '暦' },
  { id: 'stats', href: '/stats', label: '集計' },
  { id: 'menu', href: '/menu', label: 'その他' },
];

function resolve(route: Route): Route {
  if (route.name === 'category' && !app.categories.some((category) => category.id === route.id)) return { name: 'home' };
  if (route.name === 'entry-new' && !app.categories.some((category) => category.id === route.categoryId)) return { name: 'home' };
  if (route.name === 'category-edit' && route.id !== 'new' && !app.categories.some((category) => category.id === route.id)) return { name: 'categories' };
  if (route.name === 'entry-edit' && !app.entries.some((entry) => entry.id === route.id)) return { name: 'home' };
  if (route.name === 'account-edit' && !app.accounts.some((account) => account.id === route.id)) return { name: 'accounts' };
  return route;
}

function fallbackPath(route: Route): string {
  if (route.name === 'categories') return '/categories';
  if (route.name === 'accounts') return '/accounts';
  return '/';
}

function toolsHtml(): string {
  const secret =
    app.secretCategoryCount > 0
      ? `<button type="button" class="secret-btn" data-testid="secret-toggle" aria-pressed="${app.showSecrets ? 'true' : 'false'}">${app.showSecrets ? '表示中' : '伏せる'}</button>`
      : '';
  const lockButton = `<button type="button" class="icon-btn" data-testid="lock-now">閉じる</button>`;
  return `<div class="tools">${secret}${lockButton}</div>`;
}

function homeMast(): string {
  const now = new Date();
  const stats = computeStats(app.categories, app.entries);
  const today = todayISO(now);
  const todayCount = app.entries.filter((entry) => {
    const category = app.categories.find((item) => item.id === entry.categoryId);
    return category ? dayKey(occurredAt(entry, category)) === today : false;
  }).length;
  return `<header class="mast">
      <div class="date"><div class="m">${esc(warekiHeading(now))}</div><div class="d-row"><span class="d">${now.getDate()}</span><span class="w">${esc(weekdayKanji(now))}</span></div></div>
      ${toolsHtml()}
    </header>
    <p class="tally"><span>きょう ${todayCount}件</span><span>今週 ${stats.weekCount}件 ・ 今月 ${stats.monthCount}件</span></p>`;
}

function statsMast(): string {
  const now = new Date();
  return `<header class="mast">
      <div class="date"><div class="m">集計</div><div class="d-row"><span class="d month-name">${esc(monthKanji(now))}</span></div></div>
      ${toolsHtml()}
    </header>`;
}

function headerHtml(header: Header): string {
  if (header.kind === 'home') return homeMast();
  if (header.kind === 'stats') return statsMast();
  const back = header.back
    ? `<button type="button" class="back" data-back="${esc(header.back)}" aria-label="戻る">‹ 戻る</button>`
    : '<span class="back-spacer"></span>';
  return `<header class="bar">${back}<h1>${esc(header.title)}</h1>${toolsHtml()}</header>`;
}

function tabHtml(current: TabName): string {
  return TABS.map(
    (tab) =>
      `<button type="button" class="tab" data-testid="nav-${tab.id}" data-href="${tab.href}" ${current === tab.id ? 'aria-current="page"' : ''}>${esc(tab.label)}</button>`,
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
  return `${stampFor(category)} ${category.name}`;
}

function newEntryTitle(id: string): string {
  const category = app.categories.find((item) => item.id === id);
  if (!category) return '記録する';
  return `${stampFor(category)}をつける`;
}

export function render(): void {
  const root = document.getElementById('app');
  if (!root) return;
  try {
    if (!app.booted) {
      concealAccounts();
      root.innerHTML = '<div class="screen"><div class="content boot">ひらいてる…</div></div>';
      return;
    }
    if (app.dbError) {
      concealAccounts();
      root.innerHTML = '<div class="screen"><div class="content center-msg"><h1>ひびノート</h1><p>このブラウザでは保存できないみたい。</p></div></div>';
      return;
    }
    if (!app.unlocked) {
      concealAccounts();
      renderLock(root);
      return;
    }
    const raw = parseHash(location.hash);
    const route = resolve(raw);
    if (route.name !== 'accounts') concealAccounts();
    if (route.name !== raw.name) {
      const path = fallbackPath(route);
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
        mount(root, 'timeline', { kind: 'title', title: '記録' }, renderTimeline);
        break;
      case 'calendar':
        mount(root, 'calendar', { kind: 'title', title: '暦' }, renderCalendar);
        break;
      case 'day':
        mount(root, null, { kind: 'title', title: formatDayHeading(dateFromIso(route.iso)), back: '/calendar' }, (body) => renderDay(body, route.iso));
        break;
      case 'stats':
        mount(root, 'stats', { kind: 'stats' }, renderStats);
        break;
      case 'menu':
        mount(root, 'menu', { kind: 'title', title: 'その他' }, renderMenu);
        break;
      case 'category':
        mount(root, null, { kind: 'title', title: categoryTitle(route.id), back: '/' }, (body) => renderCategory(body, route.id));
        break;
      case 'entry-new':
        mount(root, null, { kind: 'title', title: newEntryTitle(route.categoryId), back: `/c/${route.categoryId}` }, (body) =>
          renderForm(body, { categoryId: route.categoryId }),
        );
        break;
      case 'entry-edit':
        mount(root, null, { kind: 'title', title: '直す', back: backForEntry(route.id) }, (body) => renderForm(body, { entryId: route.id }));
        break;
      case 'want':
        mount(root, null, { kind: 'title', title: '歌いたい', back: '/menu' }, renderWant);
        break;
      case 'categories':
        mount(root, null, { kind: 'title', title: 'カテゴリ', back: '/menu' }, renderCategories);
        break;
      case 'category-edit':
        mount(root, null, { kind: 'title', title: route.id === 'new' ? 'カテゴリを追加' : 'カテゴリを直す', back: '/categories' }, (body) =>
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
      case 'accounts':
        mount(root, null, { kind: 'title', title: 'アカウント帳', back: '/menu' }, renderAccounts);
        break;
      case 'account-new':
        mount(root, null, { kind: 'title', title: '帳を追加', back: '/accounts' }, (body) => renderAccountForm(body, null));
        break;
      case 'account-edit':
        mount(root, null, { kind: 'title', title: '帳を直す', back: '/accounts' }, (body) => renderAccountForm(body, route.id));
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
