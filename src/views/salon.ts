import { isEva } from '../display';
import { navigate } from '../router';
import {
  SALON_CACHE_MS,
  SalonRelayError,
  defaultChoices,
  forgetCachedAvailability,
  loadAvailability,
  loadChoices,
  loadCoupons,
  readCachedAvailability,
  readCachedCoupons,
  salonRelayTarget,
  saveChoices,
  type Choices,
  type CouponsBody,
} from '../salon-relay';
import {
  SALON_COUPON_PATH,
  YONEKI_SALONS,
  couponPickerHtml,
  formatAsOf,
  salonListHtml,
  salonWeekIndex,
  salonWeekNote,
  tokyoTodayISO,
  type CutId,
  type OpenDay,
  type PickerSalonState,
  type SalonCardState,
  type SalonWeekPicker,
} from '../salons';

type AvState = {
  status: SalonCardState['status'];
  missing: boolean;
  days: OpenDay[];
  fetchedAt: number | null;
  attemptedAt: number;
};

type ScreenKind = 'list' | 'coupons';

let cut: CutId = 'mens';
let weekIndex = 0;
let weekYear = 0;
let weekMonth = 0;
let weekViewReady = false;
let active: { kind: ScreenKind; root: HTMLElement } | null = null;
let couponDraft: Choices | null = null;
const availability = new Map<string, AvState>();
const couponLists = new Map<string, { status: PickerSalonState['status']; coupons: CouponsBody['coupons']; fetchedAt: number | null; attemptedAt: number }>();

function avKey(which: CutId, salonId: string, couponId: string, week: number): string {
  return `${which}:${salonId}:${couponId}:${week}`;
}

function ensureWeekView(today: string): SalonWeekPicker {
  if (!weekViewReady) {
    const [year, month] = today.split('-').map(Number);
    weekYear = year ?? 1970;
    weekMonth = (month ?? 1) - 1;
    weekViewReady = true;
  }
  return { today, index: weekIndex, year: weekYear, month: weekMonth };
}

function paintIf(kind: ScreenKind): void {
  if (!active || active.kind !== kind || !active.root.isConnected) return;
  if (kind === 'list') paintList();
  else paintPicker();
}

function choiceFor(which: CutId, salonId: string) {
  return loadChoices()[which][salonId];
}

function freshReady(row: AvState | undefined): boolean {
  return !!row && row.status === 'ready' && row.fetchedAt != null && Date.now() - row.fetchedAt < SALON_CACHE_MS;
}

function hydrateAvailability(): void {
  if (!salonRelayTarget()) return;
  for (const salon of YONEKI_SALONS) {
    const choice = choiceFor(cut, salon.id);
    const key = avKey(cut, salon.id, choice.couponId, weekIndex);
    const existing = availability.get(key);
    if (freshReady(existing) || existing?.status === 'loading') continue;
    const cached = readCachedAvailability(salon.id, choice.couponId, weekIndex);
    if (!cached) continue;
    availability.set(key, {
      status: 'ready',
      missing: cached.missing,
      days: cached.days,
      fetchedAt: Date.parse(cached.fetchedAt),
      attemptedAt: Date.parse(cached.fetchedAt),
    });
  }
}

function cardFor(salonId: string): SalonCardState {
  if (!salonRelayTarget()) return { status: 'config' };
  const choice = choiceFor(cut, salonId);
  const row = availability.get(avKey(cut, salonId, choice.couponId, weekIndex));
  if (!row) return { status: 'loading' };
  return { status: row.status, missing: row.missing, days: row.days };
}

function asOfLabel(): string {
  if (!salonRelayTarget()) return '';
  const rows = YONEKI_SALONS.map((salon) => {
    const choice = choiceFor(cut, salon.id);
    return availability.get(avKey(cut, salon.id, choice.couponId, weekIndex));
  });
  if (rows.some((row) => !row || row.status === 'loading')) return '見ているよ';
  const times = rows.flatMap((row) => (row?.status === 'ready' && row.fetchedAt != null ? [row.fetchedAt] : []));
  if (times.length === 0) return '取れなかった';
  return formatAsOf(Math.min(...times), salonWeekNote(weekIndex, tokyoTodayISO()));
}

function paintList(): void {
  if (!active || active.kind !== 'list') return;
  const root = active.root;
  root.innerHTML = salonListHtml(YONEKI_SALONS, isEva(), {
    cut,
    asOf: asOfLabel(),
    unconfigured: !salonRelayTarget(),
    week: ensureWeekView(tokyoTodayISO()),
    cards: Object.fromEntries(YONEKI_SALONS.map((salon) => [salon.id, cardFor(salon.id)])),
  });
  bindList(root);
}

function bindList(root: HTMLElement): void {
  root.querySelectorAll<HTMLButtonElement>('[data-cut]').forEach((button) => {
    button.addEventListener('click', () => {
      const next = button.dataset.cut;
      if (next !== 'mens' && next !== 'womens') return;
      if (next === cut) return;
      cut = next;
      hydrateAvailability();
      paintList();
      watchAvailability(false);
    });
  });
  root.querySelector('[data-testid="salon-refresh"]')?.addEventListener('click', () => {
    for (const salon of YONEKI_SALONS) {
      const choice = choiceFor(cut, salon.id);
      availability.delete(avKey(cut, salon.id, choice.couponId, weekIndex));
      forgetCachedAvailability(salon.id, choice.couponId, weekIndex);
    }
    paintList();
    watchAvailability(true);
  });
  const openPicker = () => navigate(SALON_COUPON_PATH);
  root.querySelector('[data-testid="salon-coupons"]')?.addEventListener('click', openPicker);
  root.querySelectorAll<HTMLButtonElement>('[data-salon-repick]').forEach((button) => {
    button.addEventListener('click', openPicker);
  });
  root.querySelectorAll<HTMLButtonElement>('[data-salon-month]').forEach((button) => {
    button.addEventListener('click', () => {
      const delta = Number(button.dataset.salonMonth);
      if (delta !== -1 && delta !== 1) return;
      const next = new Date(weekYear, weekMonth + delta, 1);
      weekYear = next.getFullYear();
      weekMonth = next.getMonth();
      paintList();
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-salon-day]').forEach((button) => {
    button.addEventListener('click', () => {
      const day = button.dataset.salonDay || '';
      const next = salonWeekIndex(day, tokyoTodayISO());
      if (next === null || next === weekIndex) return;
      weekIndex = next;
      hydrateAvailability();
      paintList();
      watchAvailability(false);
    });
  });
}

function watchAvailability(refresh: boolean): void {
  if (!salonRelayTarget()) return;
  const cutNow = cut;
  for (const salon of YONEKI_SALONS) {
    const choice = choiceFor(cutNow, salon.id);
    const key = avKey(cutNow, salon.id, choice.couponId, weekIndex);
    const existing = availability.get(key);
    if (!refresh && (freshReady(existing) || existing?.status === 'loading')) continue;
    if (!refresh && existing?.status === 'error' && Date.now() - existing.attemptedAt < SALON_CACHE_MS) continue;
    availability.set(key, { status: 'loading', missing: false, days: [], fetchedAt: null, attemptedAt: Date.now() });
    void loadAvailability(salon.id, choice, refresh, weekIndex)
      .then((body) => {
        availability.set(key, {
          status: 'ready',
          missing: body.missing,
          days: body.days,
          fetchedAt: Date.parse(body.fetchedAt),
          attemptedAt: Date.now(),
        });
        paintIf('list');
      })
      .catch((error: unknown) => {
        const status = error instanceof SalonRelayError && error.kind === 'config' ? 'config' : 'error';
        availability.set(key, { status, missing: false, days: [], fetchedAt: null, attemptedAt: Date.now() });
        paintIf('list');
      });
  }
}

export function renderSalon(root: HTMLElement, entered = true): void {
  active = { kind: 'list', root };
  couponDraft = null;
  hydrateAvailability();
  paintList();
  // Re-renders while this screen stays open must not start another request.
  if (entered) watchAvailability(false);
}

function ensureDraft(): Choices {
  if (!couponDraft) couponDraft = loadChoices();
  return couponDraft;
}

function pickerRows(): Record<string, PickerSalonState> {
  const draft = ensureDraft();
  const rows: Record<string, PickerSalonState> = {};
  for (const salon of YONEKI_SALONS) {
    const list = couponLists.get(salon.id);
    rows[salon.id] = {
      status: list?.status ?? 'loading',
      coupons: list?.coupons ?? [],
      selectedId: draft[cut][salon.id]?.couponId ?? '',
    };
  }
  return rows;
}

function paintPicker(): void {
  if (!active || active.kind !== 'coupons') return;
  const root = active.root;
  root.innerHTML = couponPickerHtml(YONEKI_SALONS, cut, pickerRows(), !salonRelayTarget());
  bindPicker(root);
}

function bindPicker(root: HTMLElement): void {
  root.querySelectorAll<HTMLButtonElement>('[data-cut]').forEach((button) => {
    button.addEventListener('click', () => {
      const next = button.dataset.cut;
      if (next !== 'mens' && next !== 'womens') return;
      if (next === cut) return;
      cut = next;
      paintPicker();
    });
  });
  root.querySelectorAll<HTMLInputElement>('input[type="radio"]').forEach((input) => {
    input.addEventListener('change', () => {
      const salonId = input.name.replace(/^coupon-/, '');
      const draft = ensureDraft();
      if (!draft[cut][salonId]) return;
      draft[cut][salonId] = { couponId: input.value, name: input.dataset.couponName ?? '' };
    });
  });
  root.querySelector('[data-testid="salon-coupon-save"]')?.addEventListener('click', () => {
    saveChoices(ensureDraft());
    couponDraft = null;
    navigate('/salon');
  });
  root.querySelector('[data-testid="salon-coupon-reset"]')?.addEventListener('click', () => {
    couponDraft = defaultChoices();
    paintPicker();
  });
}

function freshCoupons(row: { status: PickerSalonState['status']; fetchedAt: number | null } | undefined): boolean {
  return !!row && row.status === 'ready' && row.fetchedAt != null && Date.now() - row.fetchedAt < SALON_CACHE_MS;
}

function watchCoupons(): void {
  if (!salonRelayTarget()) return;
  for (const salon of YONEKI_SALONS) {
    const existing = couponLists.get(salon.id);
    if (freshCoupons(existing) || existing?.status === 'loading') continue;
    const cached = readCachedCoupons(salon.id);
    if (existing?.status === 'error' && Date.now() - existing.attemptedAt < SALON_CACHE_MS) continue;
    if (cached) {
      couponLists.set(salon.id, { status: 'ready', coupons: cached.coupons, fetchedAt: Date.parse(cached.fetchedAt), attemptedAt: Date.parse(cached.fetchedAt) });
      continue;
    }
    couponLists.set(salon.id, { status: 'loading', coupons: [], fetchedAt: null, attemptedAt: Date.now() });
    void loadCoupons(salon.id)
      .then((body) => {
        couponLists.set(salon.id, { status: 'ready', coupons: body.coupons, fetchedAt: Date.parse(body.fetchedAt), attemptedAt: Date.now() });
        paintIf('coupons');
      })
      .catch(() => {
        couponLists.set(salon.id, { status: 'error', coupons: [], fetchedAt: null, attemptedAt: Date.now() });
        paintIf('coupons');
      });
  }
}

export function renderSalonCoupons(root: HTMLElement, entered = true): void {
  active = { kind: 'coupons', root };
  ensureDraft();
  if (entered) watchCoupons();
  paintPicker();
}
