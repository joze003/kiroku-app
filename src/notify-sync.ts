import * as db from './db';
import { isSharedCategory } from './model';
import { notificationsActive, notifyOf, partnerUpdateCopy, planNotificationRows, type ReminderItemRow } from './notify';
import { currentPushEndpoint, sendPartnerUpdate } from './push';
import { clientFor } from './sync/supabase';
import type { SyncViewState } from './sync/controller';
import type { Category, Entry } from './types';
import { decryptCategory, decryptEntry } from './vault';

let vaultKey: CryptoKey | null = null;
let readView: (() => SyncViewState) | null = null;

export function bindNotifyVault(key: CryptoKey | null): void {
  vaultKey = key;
}

export function bindNotifyView(reader: () => SyncViewState): void {
  readView = reader;
}

function currentView(): SyncViewState | null {
  return readView ? readView() : null;
}

async function loadPlain(): Promise<{ categories: Category[]; entries: Entry[] }> {
  const key = vaultKey;
  if (!key) return { categories: [], entries: [] };
  const storedCategories = await db.listCategories();
  const storedEntries = await db.listEntries();
  const categories: Category[] = [];
  for (const stored of storedCategories) {
    try {
      categories.push(await decryptCategory(stored, stored.secret ? key : null));
    } catch (error) {
      console.error(error);
    }
  }
  const known = new Set(categories.map((category) => category.id));
  const entries: Entry[] = [];
  for (const stored of storedEntries) {
    if (!known.has(stored.categoryId)) continue;
    try {
      entries.push(await decryptEntry(stored, stored.secret ? key : null));
    } catch (error) {
      console.error(error);
    }
  }
  return { categories, entries };
}

/** Keep plaintext reminder rows in step with local categories. Encrypted sync is untouched. */
export async function refreshNotificationIndex(): Promise<void> {
  const view = currentView();
  if (!view) return;
  if (!view.householdId || !view.hasCoupleKey || !view.url || !view.anonKey || !vaultKey) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  try {
    const { categories, entries } = await loadPlain();
    const client = clientFor(view.url, view.anonKey);
    const householdId = view.householdId;
    const [{ data: existingReminders, error: reminderError }, { data: existingCategories, error: categoryError }] = await Promise.all([
      client.from('reminder_items').select('entry_id, deadline_date, notify_days, notify_time, notified_keys').eq('household_id', householdId),
      client.from('notification_categories').select('category_id').eq('household_id', householdId),
    ]);
    if (reminderError) throw new Error(reminderError.message);
    if (categoryError) throw new Error(categoryError.message);
    const planned = planNotificationRows(
      householdId,
      categories,
      entries,
      ((existingReminders ?? []) as ReminderItemRow[]).map((row) => ({
        entry_id: row.entry_id,
        deadline_date: String(row.deadline_date).slice(0, 10),
        notify_days: row.notify_days ?? [],
        notify_time: row.notify_time,
        notified_keys: row.notified_keys ?? [],
      })),
    );
    if (planned.categories.length) {
      const { error } = await client.from('notification_categories').upsert(planned.categories, { onConflict: 'household_id,category_id' });
      if (error) throw new Error(error.message);
    }
    if (planned.reminders.length) {
      const { error } = await client.from('reminder_items').upsert(planned.reminders, { onConflict: 'household_id,entry_id' });
      if (error) throw new Error(error.message);
    }
    const staleCategories = ((existingCategories ?? []) as { category_id: string }[])
      .map((row) => row.category_id)
      .filter((id) => !planned.keepCategoryIds.has(id));
    if (staleCategories.length) {
      const { error } = await client.from('notification_categories').delete().eq('household_id', householdId).in('category_id', staleCategories);
      if (error) throw new Error(error.message);
    }
    const staleEntries = ((existingReminders ?? []) as { entry_id: string }[])
      .map((row) => row.entry_id)
      .filter((id) => !planned.keepEntryIds.has(id));
    if (staleEntries.length) {
      const { error } = await client.from('reminder_items').delete().eq('household_id', householdId).in('entry_id', staleEntries);
      if (error) throw new Error(error.message);
    }
    const disabledDeadline = planned.categories
      .filter((row) => !categories.find((category) => category.id === row.category_id && notifyOf(category).deadlineEnabled))
      .map((row) => row.category_id);
    if (disabledDeadline.length) {
      const { error } = await client.from('reminder_items').delete().eq('household_id', householdId).in('category_id', disabledDeadline);
      if (error) throw new Error(error.message);
    }
  } catch (error) {
    console.error(error);
  }
}

export function queueNotificationRefresh(): void {
  void refreshNotificationIndex();
}

export function queuePartnerUpdate(category: Category, entry: Entry): void {
  const view = currentView();
  if (!view) return;
  if (!view.householdId || !view.hasCoupleKey) return;
  if (!notificationsActive(category) || !notifyOf(category).partnerUpdateEnabled) return;
  if (!isSharedCategory(category) || category.secret) return;
  const copy = partnerUpdateCopy(category, entry, view.displayName);
  const base = typeof location !== 'undefined' ? `${location.origin}${import.meta.env.BASE_URL || '/'}` : 'https://joze003.github.io/kiroku-app/';
  const householdId = view.householdId;
  const url = `${base.replace(/\/?$/, '/')}#/e/${encodeURIComponent(entry.id)}`;
  void currentPushEndpoint()
    .then((senderEndpoint) =>
      sendPartnerUpdate({
        householdId,
        title: copy.title,
        body: copy.body,
        url,
        senderEndpoint,
      }),
    )
    .catch((error) => {
      console.error(error);
    });
}
