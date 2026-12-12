/** Device-local choice for the quick-entry dropdown. Same pattern as the paper theme. */
export const QUICK_CATEGORY_KEY = 'hibi-quick-category';

let memory = '';

export function quickCategoryId(): string {
  try {
    const raw = localStorage.getItem(QUICK_CATEGORY_KEY);
    if (typeof raw === 'string') return raw;
  } catch {
    return memory;
  }
  return memory;
}

export function setQuickCategoryId(id: string): void {
  memory = id;
  try {
    if (id) localStorage.setItem(QUICK_CATEGORY_KEY, id);
    else localStorage.removeItem(QUICK_CATEGORY_KEY);
  } catch {
    /* private mode keeps the choice for this visit */
  }
}

/** Saved id when it is still in the visible list; otherwise the first category. */
export function resolveQuickCategoryId(ids: readonly string[], saved = quickCategoryId()): string {
  if (saved && ids.includes(saved)) return saved;
  return ids[0] ?? '';
}
