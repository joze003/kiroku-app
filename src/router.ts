export type TabName = 'home' | 'view';

export const TAB_LABELS: Record<TabName, string> = {
  home: '記す',
  view: '見る',
};

export type Route =
  | { name: 'home' }
  | { name: 'view' }
  | { name: 'timeline' }
  | { name: 'calendar' }
  | { name: 'day'; iso: string }
  | { name: 'stats' }
  | { name: 'menu' }
  | { name: 'category'; id: string }
  | { name: 'entry-new'; categoryId: string }
  | { name: 'entry-edit'; id: string; continueAfterSave?: boolean }
  | { name: 'dayone-send'; categoryId: string }
  | { name: 'want' }
  | { name: 'categories' }
  | { name: 'category-edit'; id: string }
  | { name: 'backup' }
  | { name: 'install' }
  | { name: 'security' }
  | { name: 'sync' }
  | { name: 'notifications' }
  | { name: 'salon' }
  | { name: 'salon-coupons' }
  | { name: 'ai-capture' }
  | { name: 'join'; code: string };

export function parseHash(hash: string): Route {
  const parts = (hash.replace(/^#/, '') || '/').split('/').filter(Boolean);
  const id = (index: number) => decodeURIComponent(parts[index] || '');
  if (parts.length === 0) return { name: 'home' };
  if (parts[0] === 'view') return { name: 'view' };
  if (parts[0] === 'timeline') return { name: 'timeline' };
  if (parts[0] === 'calendar' && parts[1] && /^\d{4}-\d{2}-\d{2}$/.test(parts[1])) return { name: 'day', iso: parts[1] };
  if (parts[0] === 'calendar') return { name: 'calendar' };
  if (parts[0] === 'stats') return { name: 'stats' };
  if (parts[0] === 'menu') return { name: 'menu' };
  if (parts[0] === 'want') return { name: 'want' };
  if (parts[0] === 'backup') return { name: 'backup' };
  if (parts[0] === 'install') return { name: 'install' };
  if (parts[0] === 'security') return { name: 'security' };
  if (parts[0] === 'sync') return { name: 'sync' };
  if (parts[0] === 'notifications') return { name: 'notifications' };
  if (parts[0] === 'salon' && parts[1] === 'coupons') return { name: 'salon-coupons' };
  if (parts[0] === 'salon') return { name: 'salon' };
  if (parts[0] === 'ai-capture') return { name: 'ai-capture' };
  if (parts[0] === 'join' && parts[1]) return { name: 'join', code: id(1) };
  if (parts[0] === 'categories' && parts[1] === 'new') return { name: 'category-edit', id: 'new' };
  if (parts[0] === 'categories' && parts[1]) return { name: 'category-edit', id: id(1) };
  if (parts[0] === 'categories') return { name: 'categories' };
  if (parts[0] === 'c' && parts[1] && parts[2] === 'new') return { name: 'entry-new', categoryId: id(1) };
  if (parts[0] === 'c' && parts[1] && parts[2] === 'send') return { name: 'dayone-send', categoryId: id(1) };
  if (parts[0] === 'c' && parts[1]) return { name: 'category', id: id(1) };
  if (parts[0] === 'e' && parts[1]) return { name: 'entry-edit', id: id(1), continueAfterSave: parts[2] === 'add' };
  return { name: 'home' };
}

const returns = new Map<string, string>();
let leaveGuard: (() => Promise<boolean>) | null = null;
let leaveDirty: () => boolean = () => false;
let revertingHash = false;

export function setLeaveGuard(guard: (() => Promise<boolean>) | null, dirty: () => boolean = () => false): void {
  leaveGuard = guard;
  leaveDirty = guard ? dirty : () => false;
}

export function formIsDirty(): boolean {
  return leaveDirty();
}

export async function confirmLeave(): Promise<boolean> {
  if (!leaveGuard) return true;
  const ok = await leaveGuard();
  if (ok) setLeaveGuard(null);
  return ok;
}

export function isRevertingHash(): boolean {
  return revertingHash;
}

export function consumeRevertingHash(): boolean {
  if (!revertingHash) return false;
  revertingHash = false;
  return true;
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (event) => {
    if (!leaveDirty()) return;
    event.preventDefault();
    event.returnValue = '';
  });
}

export function pathKey(path: string): string {
  let raw = path.trim();
  if (raw.startsWith('#')) raw = raw.slice(1);
  if (!raw.startsWith('/')) raw = `/${raw}`;
  const pathname = raw.split('?')[0].split('#')[0];
  if (pathname.length > 1 && pathname.endsWith('/')) return pathname.slice(0, -1);
  return pathname || '/';
}

export function returnPath(path: string, fallback: string): string {
  return returns.get(pathKey(path)) ?? fallback;
}

export function navigate(path: string, back?: string): void {
  if (!leaveGuard) {
    go(path, back);
    return;
  }
  void confirmLeave().then((ok) => {
    if (ok) go(path, back);
  });
}

function go(path: string, back?: string): void {
  const target = pathKey(path);
  if (back) returns.set(target, pathKey(back));
  else returns.delete(target);
  const next = `#${target}`;
  if (location.hash === next || (target === '/' && (location.hash === '' || location.hash === '#' || location.hash === '#/'))) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  location.hash = next;
  // Keep route rendering inside the original tap. This lets mobile Safari
  // carry the user gesture through to an input's synchronous focus call.
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function revertHash(hash: string): void {
  const next = hash || '#/';
  if (location.hash === next) return;
  revertingHash = true;
  location.hash = next;
}
