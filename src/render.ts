import { isDayOneCategory } from './dayone';
import { isEva } from './display';
import { esc } from './html';
import { formatDayHeading } from './model';
import { stampFor, stampStyle, warekiHeading, weekdayKanji } from './present';
import { TAB_LABELS, navigate, parseHash, returnPath, setLeaveGuard, type Route, type TabName } from './router';
import { app } from './state';
import { renderAiCapture } from './views/ai-capture';
import { renderBackup } from './views/backup-view';
import { renderCalendar, renderDay } from './views/calendar';
import { CATEGORIES_TITLE, renderCategories, renderCategoryEdit } from './views/categories';
import { renderCategory, renderWant } from './views/category';
import { renderDayOneBulk } from './views/dayone-bulk';
import { renderForm } from './views/form';
import { renderBrowse } from './views/browse';
import { renderHome } from './views/home';
import { renderInstall } from './views/install';
import { renderMigrate } from './views/lock';
import { renderMenu } from './views/menu';
import { NOTIFICATIONS_TITLE, renderNotifications } from './views/notifications';
import { renderSalon, renderSalonCoupons } from './views/salon';
import { SALON_COUPON_TITLE, SALON_PATH, SALON_TITLE } from './salons';
import { renderSecurity } from './views/security';
import { renderSync } from './views/sync-view';
import { renderRecap } from './views/recap';
import { renderTimeline } from './views/timeline';

type HeaderAction = { href: string; label: string; testId?: string };

type Header =
  | { kind: 'mast'; gearBack: string; caption?: 'record' | 'browse' }
  | { kind: 'title'; title: string; back?: string; backLabel?: string; action?: HeaderAction; gearBack?: string; stamp?: { text: string; color: string } };

const EVA_TITLE_EN: Record<string, string> = {
  設定: 'SETTINGS',
  ふりかえり: 'RECAP',
  カテゴリ編集: 'CATEGORIES',
  バックアップ: 'BACKUP',
  ふたりで共有: 'SYNC',
  通知設定: 'NOTIFY',
  ホーム画面に追加: 'INSTALL',
  この端末: 'DEVICE',
  暦: 'CALENDAR',
  すべての記録: 'RECORDS',
  歌いたい: 'SONGS',
  直す: 'EDIT',
  追加で記す: 'MORE',
  記録する: 'RECORD',
  招待をうける: 'JOIN',
  [SALON_TITLE]: 'SALON',
  [SALON_COUPON_TITLE]: 'COUPON',
  AIおまかせ登録: 'AI CAPTURE',
};

const TABS: { id: TabName; href: string; label: string }[] = [
  { id: 'home', href: '/', label: TAB_LABELS.home },
  { id: 'view', href: '/view', label: TAB_LABELS.view },
];

const GEAR = `<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path fill="currentColor" d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.2 7.2 0 0 0-1.63-.94l-.36-2.54a.5.5 0 0 0-.5-.42h-3.84a.5.5 0 0 0-.5.42l-.36 2.54c-.58.22-1.13.53-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.71 8.84a.5.5 0 0 0 .12.64l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32c.13.22.4.31.6.22l2.39-.96c.5.41 1.05.72 1.63.94l.36 2.54c.05.24.26.42.5.42h3.84c.24 0 .45-.18.5-.42l.36-2.54c.58-.22 1.13-.53 1.63-.94l2.39.96c.22.09.47 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58zM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7z"/></svg>`;

function resolve(route: Route): Route {
  if (route.name === 'category' && !app.categories.some((category) => category.id === route.id)) return { name: 'home' };
  if (route.name === 'entry-new' && !app.categories.some((category) => category.id === route.categoryId)) return { name: 'home' };
  if (route.name === 'category-edit' && route.id !== 'new' && !app.categories.some((category) => category.id === route.id)) return { name: 'categories' };
  if (route.name === 'entry-edit' && !app.entries.some((entry) => entry.id === route.id)) return { name: 'home' };
  if (route.name === 'dayone-send') {
    const category = app.categories.find((item) => item.id === route.categoryId);
    if (!category) return { name: 'home' };
    if (!isDayOneCategory(category)) return { name: 'category', id: category.id };
  }
  return route;
}

function fallbackPath(route: Route): string {
  if (route.name === 'categories') return '/categories';
  return '/';
}

function gearHtml(back: string | undefined): string {
  if (!back) return '';
  return `<button type="button" class="gear" data-testid="nav-settings" data-href="/menu" data-return="${esc(back)}" aria-label="設定">${GEAR}</button>`;
}

function toolButton(className: string, action: HeaderAction, inner: string, fallbackTestId: string): string {
  return `<button type="button" class="${className}" data-testid="${esc(action.testId || fallbackTestId)}" data-href="${esc(action.href)}" aria-label="${esc(action.label)}">${inner}</button>`;
}

function toolsHtml(gearBack: string | undefined, action?: HeaderAction): string {
  const add = action ? toolButton('header-add', action, '+', 'header-add') : '';
  const inner = `${add}${gearHtml(gearBack)}`;
  return inner ? `<div class="tools">${inner}</div>` : '';
}

function dateMast(gearBack: string, caption: 'record' | 'browse'): string {
  const now = new Date();
  const date = `<div class="date"><div class="m">${esc(warekiHeading(now))}</div><div class="d-row"><span class="d">${now.getDate()}</span><span class="w">${esc(weekdayKanji(now))}</span></div></div>`;
  if (!isEva()) {
    return `<header class="mast">
      ${date}
      ${toolsHtml(gearBack)}
    </header>`;
  }
  const [ja, en] = caption === 'browse' ? ['記録閲覧', 'BROWSE'] : ['記録管制盤', 'RECORD CONTROL'];
  return `<header class="mast eva-mast">
      <div class="eva-mast-top">
        <span class="eva-brand">PIPI-NOTE</span>
        <span class="eva-kicker">${esc(ja)} // ${esc(en)}</span>
        ${toolsHtml(gearBack)}
      </div>
      <div class="eva-datebox">
        ${date}
        <div class="eva-status"><p>STATUS: <b>READY</b></p><p class="eva-kicker">TODAY // 本日</p></div>
      </div>
    </header>`;
}

function titleText(title: string): string {
  if (!isEva()) return esc(title);
  const en = EVA_TITLE_EN[title];
  if (!en) return esc(title);
  return `${esc(title)}<small>// ${esc(en)}</small>`;
}

function headerHtml(header: Header): string {
  if (header.kind === 'mast') return dateMast(header.gearBack, header.caption ?? 'record');
  const backLabel = header.backLabel || '戻る';
  const back = header.back
    ? `<button type="button" class="back" data-back="${esc(header.back)}" aria-label="${esc(backLabel)}">‹ ${esc(backLabel)}</button>`
    : '<span class="back-spacer"></span>';
  const stamp = header.stamp ? `<span class="header-stamp"${stampStyle({ icon: '', name: '', color: header.stamp.color })}>${esc(header.stamp.text)}</span> ` : '';
  return `<header class="bar">${back}<h1>${stamp}${titleText(header.title)}</h1>${toolsHtml(header.gearBack, header.action)}</header>`;
}

function tabHtml(current: TabName | null): string {
  return TABS.map(
    (tab) =>
      `<button type="button" class="tab" data-testid="nav-${tab.id}" data-href="${tab.href}" ${current === tab.id ? 'aria-current="page"' : ''}>${esc(tab.label)}</button>`,
  ).join('');
}

function bindChrome(root: HTMLElement): void {
  root.querySelectorAll<HTMLButtonElement>('[data-href]').forEach((button) => {
    button.addEventListener('click', () => navigate(button.dataset.href || '/', button.dataset.return));
  });
  root.querySelector<HTMLButtonElement>('[data-back]')?.addEventListener('click', (event) => {
    const button = event.currentTarget;
    if (button instanceof HTMLButtonElement) navigate(button.dataset.back || '/');
  });
}

type ScrollSnapshot = {
  scrollTop: number;
  folds: Map<string, boolean>;
};

function foldKey(details: HTMLDetailsElement): string {
  const section = details.closest('#cat-open')
    ? 'open'
    : details.closest('#cat-completed')
      ? 'completed'
      : 'root';
  const parentYear = details.classList.contains('fold-month')
    ? details.parentElement?.closest('details.fold-year')?.querySelector(':scope > summary')?.textContent?.trim() ?? ''
    : '';
  const label = details.querySelector(':scope > summary')?.textContent?.trim() ?? '';
  return `${section}|${parentYear}|${label}`;
}

function captureScrollSnapshot(root: HTMLElement): ScrollSnapshot {
  const content = root.querySelector<HTMLElement>('.content');
  const folds = new Map<string, boolean>();
  root.querySelectorAll<HTMLDetailsElement>('details.fold-year, details.fold-month').forEach((details) => {
    folds.set(foldKey(details), details.open);
  });
  return { scrollTop: content?.scrollTop ?? 0, folds };
}

function restoreScrollSnapshot(root: HTMLElement, content: HTMLElement, snapshot: ScrollSnapshot): void {
  root.querySelectorAll<HTMLDetailsElement>('details.fold-year, details.fold-month').forEach((details) => {
    const saved = snapshot.folds.get(foldKey(details));
    if (saved !== undefined) details.open = saved;
  });
  content.scrollTop = snapshot.scrollTop;
}

let pendingSnapshot: ScrollSnapshot | null = null;

function mount(root: HTMLElement, tab: TabName | null, header: Header, view: (body: HTMLElement) => void): void {
  root.replaceChildren();
  const screen = document.createElement('div');
  screen.className = 'screen';
  screen.insertAdjacentHTML('beforeend', headerHtml(header));
  const content = document.createElement('div');
  content.className = 'content';
  const body = document.createElement('div');
  body.className = 'body';
  content.append(body);
  screen.append(content);
  let searchDock: HTMLElement | null = null;
  if (tab === 'view') {
    searchDock = document.createElement('div');
    searchDock.className = 'search-dock';
    searchDock.hidden = true;
    screen.append(searchDock);
  }
  const nav = document.createElement('nav');
  nav.className = 'tabbar';
  nav.innerHTML = tabHtml(tab);
  screen.append(nav);
  root.append(screen);
  bindChrome(root);
  view(body);
  if (searchDock) {
    const searchControls = body.querySelectorAll<HTMLElement>('.view-find, .cat-tools');
    searchControls.forEach((controls) => searchDock?.append(controls));
    searchDock.hidden = searchDock.childElementCount === 0;
  }
  if (pendingSnapshot) {
    restoreScrollSnapshot(root, content, pendingSnapshot);
    pendingSnapshot = null;
  }
}

function categoryBrowseHeader(id: string): Header {
  const category = app.categories.find((item) => item.id === id);
  return {
    kind: 'title',
    title: category?.name ?? 'カテゴリ',
    stamp: category ? { text: stampFor(category), color: category.color } : undefined,
    back: returnPath(`/c/${id}`, '/view'),
    action: { href: `/c/${id}/new`, label: '記録を追加', testId: 'add-entry' },
    gearBack: `/c/${id}`,
  };
}

function categoriesHeader(): Header {
  return { kind: 'title', title: CATEGORIES_TITLE, back: '/menu' };
}

export function categoryBrowseBarHtml(id: string): string {
  return headerHtml(categoryBrowseHeader(id));
}

export function categoriesBarHtml(): string {
  return headerHtml(categoriesHeader());
}

function newEntryTitle(id: string): string {
  const category = app.categories.find((item) => item.id === id);
  if (!category) return '記録する';
  return `${stampFor(category)}を記す`;
}

let renderedRoute = '';
let renderedHash = '';

export function render(): void {
  const root = document.getElementById('app');
  if (!root) return;
  setLeaveGuard(null);
  try {
    if (!app.booted) {
      root.innerHTML = '<div class="screen"><div class="content boot">ひらいてる…</div></div>';
      return;
    }
    if (app.dbError) {
      root.innerHTML = '<div class="screen"><div class="content center-msg"><h1>ぴぴのーと</h1><p>このブラウザでは保存できないみたい。</p></div></div>';
      return;
    }
    if (!app.unlocked) {
      renderMigrate(root);
      return;
    }
    const raw = parseHash(location.hash);
    const route = resolve(raw);
    if (route.name !== raw.name) {
      const path = fallbackPath(route);
      const next = `#${path}`;
      if (location.hash !== next) {
        location.hash = next;
        return;
      }
    }
    const currentHash = location.hash || '#/';
    pendingSnapshot = renderedHash === currentHash ? captureScrollSnapshot(root) : null;
    const entered = renderedRoute !== route.name;
    renderedRoute = route.name;
    renderedHash = currentHash;
    switch (route.name) {
      case 'home':
        mount(root, 'home', { kind: 'mast', gearBack: '/' }, renderHome);
        break;
      case 'view':
        mount(root, 'view', { kind: 'mast', gearBack: '/view', caption: 'browse' }, renderBrowse);
        break;
      case 'timeline':
        mount(root, 'view', {
          kind: 'title',
          title: 'すべての記録',
          back: returnPath('/timeline', '/view'),
          gearBack: '/timeline',
        }, (body) => renderTimeline(body));
        break;
      case 'calendar':
        mount(root, null, { kind: 'title', title: '暦', back: returnPath('/calendar', '/') }, renderCalendar);
        break;
      case 'day':
        mount(root, null, { kind: 'title', title: formatDayHeading(dateFromIso(route.iso)), back: '/calendar' }, (body) => renderDay(body, route.iso));
        break;
      case 'stats':
        mount(root, null, { kind: 'title', title: 'ふりかえり', back: returnPath('/stats', '/view') }, renderRecap);
        break;
      case 'menu':
        mount(root, null, { kind: 'title', title: '設定', back: returnPath('/menu', '/') }, renderMenu);
        break;
      case 'category':
        mount(root, 'view', categoryBrowseHeader(route.id), (body) => renderCategory(body, route.id));
        break;
      case 'entry-new':
        mount(root, null, { kind: 'title', title: newEntryTitle(route.categoryId), back: returnPath(`/c/${route.categoryId}/new`, `/c/${route.categoryId}`) }, (body) =>
          renderForm(body, { categoryId: route.categoryId }),
        );
        break;
      case 'entry-edit':
        mount(root, null, { kind: 'title', title: route.continueAfterSave ? '追加で記す' : '直す', back: backForEntry(route.id) }, (body) =>
          renderForm(body, { entryId: route.id, continueAfterSave: route.continueAfterSave }),
        );
        break;
      case 'dayone-send':
        mount(root, 'view', { kind: 'title', title: 'まとめて送る', back: `/c/${route.categoryId}`, backLabel: 'やめる' }, (body) =>
          renderDayOneBulk(body, route.categoryId),
        );
        break;
      case 'want':
        mount(root, null, { kind: 'title', title: '歌いたい', back: '/menu' }, renderWant);
        break;
      case 'categories':
        mount(root, null, categoriesHeader(), renderCategories);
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
        mount(root, null, { kind: 'title', title: 'この端末', back: '/menu' }, renderSecurity);
        break;
      case 'sync':
        mount(root, null, { kind: 'title', title: 'ふたりで共有', back: '/menu' }, (body) => renderSync(body));
        break;
      case 'notifications':
        mount(root, null, { kind: 'title', title: NOTIFICATIONS_TITLE, back: '/menu' }, renderNotifications);
        break;
      case 'salon':
        mount(root, null, { kind: 'title', title: SALON_TITLE, back: '/menu' }, (body) => renderSalon(body, entered));
        break;
      case 'salon-coupons':
        mount(root, null, { kind: 'title', title: SALON_COUPON_TITLE, back: SALON_PATH }, (body) => renderSalonCoupons(body, entered));
        break;
      case 'ai-capture':
        mount(root, 'home', { kind: 'title', title: 'AIおまかせ登録', back: '/' }, renderAiCapture);
        break;
      case 'join':
        mount(root, null, { kind: 'title', title: '招待をうける', back: '/menu' }, (body) => renderSync(body, route.code));
        break;
      default:
        mount(root, 'home', { kind: 'mast', gearBack: '/' }, renderHome);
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
