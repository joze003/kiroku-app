-- ぴぴのーと: カテゴリ別の通知と Web Push。
-- 001〜003 のあとに、SQL Editor で一度実行する。
-- sync_records と暗号化同期はそのまま。ここへ平文の記録本文は入れない。
-- 通知に必要なカテゴリ名・題名・期限だけを、通知オンのカテゴリに限って置く。
-- シークレットのカテゴリはクライアントが行を作らない。

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  updated_at timestamptz not null default now(),
  constraint push_subscriptions_endpoint_len check (char_length(endpoint) between 16 and 2048),
  constraint push_subscriptions_p256dh_len check (char_length(p256dh) between 16 and 256),
  constraint push_subscriptions_auth_len check (char_length(auth) between 8 and 256)
);

create index if not exists push_subscriptions_household_id_idx on public.push_subscriptions (household_id);
create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

create table if not exists public.notification_categories (
  household_id uuid not null references public.households (id) on delete cascade,
  category_id text not null,
  category_name text not null,
  daily_enabled boolean not null default false,
  daily_time text not null default '21:00',
  daily_skip_if_recorded boolean not null default true,
  last_recorded_date date,
  last_daily_notified_date date,
  updated_at timestamptz not null default now(),
  primary key (household_id, category_id),
  constraint notification_categories_id_shape check (category_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  constraint notification_categories_name_len check (char_length(category_name) between 1 and 40),
  constraint notification_categories_daily_time check (daily_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);

create table if not exists public.reminder_items (
  household_id uuid not null references public.households (id) on delete cascade,
  entry_id text not null,
  category_id text not null,
  category_name text not null,
  title text not null,
  deadline_date date not null,
  notify_days integer[] not null default '{0,3}',
  notify_time text not null default '09:00',
  notified_keys text[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (household_id, entry_id),
  constraint reminder_items_entry_shape check (entry_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  constraint reminder_items_category_shape check (category_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  constraint reminder_items_name_len check (char_length(category_name) between 1 and 40),
  constraint reminder_items_title_len check (char_length(title) between 1 and 80),
  constraint reminder_items_notify_time check (notify_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);

create index if not exists reminder_items_household_category_idx on public.reminder_items (household_id, category_id);

alter table public.push_subscriptions enable row level security;
alter table public.notification_categories enable row level security;
alter table public.reminder_items enable row level security;

revoke all on table public.push_subscriptions from anon, public;
revoke all on table public.notification_categories from anon, public;
revoke all on table public.reminder_items from anon, public;

grant select, insert, update, delete on table public.push_subscriptions to authenticated;
grant select, insert, update, delete on table public.notification_categories to authenticated;
grant select, insert, update, delete on table public.reminder_items to authenticated;

grant select, insert, update, delete on table public.push_subscriptions to service_role;
grant select, insert, update, delete on table public.notification_categories to service_role;
grant select, insert, update, delete on table public.reminder_items to service_role;

drop policy if exists push_subscriptions_select on public.push_subscriptions;
create policy push_subscriptions_select on public.push_subscriptions
  for select to authenticated
  using ((select auth.uid()) = user_id and public.is_member(household_id));

drop policy if exists push_subscriptions_insert on public.push_subscriptions;
create policy push_subscriptions_insert on public.push_subscriptions
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.is_member(household_id));

drop policy if exists push_subscriptions_update on public.push_subscriptions;
create policy push_subscriptions_update on public.push_subscriptions
  for update to authenticated
  using ((select auth.uid()) = user_id and public.is_member(household_id))
  with check ((select auth.uid()) = user_id and public.is_member(household_id));

drop policy if exists push_subscriptions_delete on public.push_subscriptions;
create policy push_subscriptions_delete on public.push_subscriptions
  for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists notification_categories_select on public.notification_categories;
create policy notification_categories_select on public.notification_categories
  for select to authenticated
  using (public.is_member(household_id));

drop policy if exists notification_categories_insert on public.notification_categories;
create policy notification_categories_insert on public.notification_categories
  for insert to authenticated
  with check (public.is_member(household_id));

drop policy if exists notification_categories_update on public.notification_categories;
create policy notification_categories_update on public.notification_categories
  for update to authenticated
  using (public.is_member(household_id))
  with check (public.is_member(household_id));

drop policy if exists notification_categories_delete on public.notification_categories;
create policy notification_categories_delete on public.notification_categories
  for delete to authenticated
  using (public.is_member(household_id));

drop policy if exists reminder_items_select on public.reminder_items;
create policy reminder_items_select on public.reminder_items
  for select to authenticated
  using (public.is_member(household_id));

drop policy if exists reminder_items_insert on public.reminder_items;
create policy reminder_items_insert on public.reminder_items
  for insert to authenticated
  with check (public.is_member(household_id));

drop policy if exists reminder_items_update on public.reminder_items;
create policy reminder_items_update on public.reminder_items
  for update to authenticated
  using (public.is_member(household_id))
  with check (public.is_member(household_id));

drop policy if exists reminder_items_delete on public.reminder_items;
create policy reminder_items_delete on public.reminder_items
  for delete to authenticated
  using (public.is_member(household_id));

-- Edge Function だけが Vault の通知秘密を読む。anon / authenticated は実行できない。
create or replace function public.get_push_secret(secret_name text)
returns text
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  value text;
begin
  if secret_name is null or secret_name !~ '^[A-Z0-9_]{1,80}$' then
    raise exception 'bad secret name';
  end if;
  select decrypted_secret into value
  from vault.decrypted_secrets
  where name = secret_name
  limit 1;
  return value;
end;
$$;

revoke all on function public.get_push_secret(text) from public, anon, authenticated;
grant execute on function public.get_push_secret(text) to service_role;
