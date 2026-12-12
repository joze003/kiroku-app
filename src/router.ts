export type TabName = 'home' | 'timeline' | 'calendar' | 'stats' | 'menu';

export type Route =
  | { name: 'home' }
  | { name: 'timeline' }
  | { name: 'calendar' }
  | { name: 'day'; iso: string }
  | { name: 'stats' }
  | { name: 'menu' }
  | { name: 'category'; id: string }
  | { name: 'entry-new'; categoryId: string }
  | { name: 'entry-edit'; id: string }
  | { name: 'want' }
  | { name: 'categories' }
  | { name: 'category-edit'; id: string }
  | { name: 'backup' }
  | { name: 'install' }
  | { name: 'security' }
  | { name: 'sync' }
  | { name: 'join'; code: string }
  | { name: 'accounts' }
  | { name: 'account-new' }
  | { name: 'account-edit'; id: string };

export function parseHash(hash: string): Route {
  const parts = (hash.replace(/^#/, '') || '/').split('/').filter(Boolean);
  const id = (index: number) => decodeURIComponent(parts[index] || '');
  if (parts.length === 0) return { name: 'home' };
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
  if (parts[0] === 'join' && parts[1]) return { name: 'join', code: id(1) };
  if (parts[0] === 'accounts' && parts[1] === 'new') return { name: 'account-new' };
  if (parts[0] === 'accounts' && parts[1]) return { name: 'account-edit', id: id(1) };
  if (parts[0] === 'accounts') return { name: 'accounts' };
  if (parts[0] === 'categories' && parts[1] === 'new') return { name: 'category-edit', id: 'new' };
  if (parts[0] === 'categories' && parts[1]) return { name: 'category-edit', id: id(1) };
  if (parts[0] === 'categories') return { name: 'categories' };
  if (parts[0] === 'c' && parts[1] && parts[2] === 'new') return { name: 'entry-new', categoryId: id(1) };
  if (parts[0] === 'c' && parts[1]) return { name: 'category', id: id(1) };
  if (parts[0] === 'e' && parts[1]) return { name: 'entry-edit', id: id(1) };
  return { name: 'home' };
}

export function navigate(path: string): void {
  const next = path.startsWith('#') ? path : `#${path.startsWith('/') ? path : `/${path}`}`;
  if (location.hash === next || (next === '#/' && (location.hash === '' || location.hash === '#'))) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  location.hash = next;
}
