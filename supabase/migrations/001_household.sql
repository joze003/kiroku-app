-- ひびノート: ふたりの家（household）と、端末で暗号化した記録。
-- Supabase の SQL Editor にこのファイルを貼って、一度だけ実行する。
-- サーバーに残るのは暗号文と、ID・更新時刻・書いた人の ID だけ。
-- サービスロールキーはアプリに入れない。anon key とこの RLS で足りる。

create table public.households (
  id uuid primary key,
  invite_code text not null unique,
  kdf_salt text not null,
  kdf_iterations integer not null,
  key_check_iv text not null,
  key_check_ct text not null,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint households_invite_code_shape check (invite_code ~ '^[A-Z2-9]{8,12}$'),
  constraint households_kdf_iterations check (kdf_iterations between 1000 and 5000000)
);

create table public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  display_name text not null,
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

-- ひとりにつき、家はひとつ。
create unique index household_members_one_home on public.household_members (user_id);

create table public.sync_records (
  household_id uuid not null references public.households (id) on delete cascade,
  kind text not null,
  id text not null,
  updated_at bigint not null,
  deleted_at bigint,
  author_id uuid not null,
  iv text not null,
  ct text not null,
  primary key (household_id, kind, id),
  constraint sync_records_kind check (kind in ('category', 'entry')),
  constraint sync_records_id_shape check (id ~ '^[A-Za-z0-9_-]{1,80}$'),
  constraint sync_records_updated check (updated_at >= 0),
  constraint sync_records_sizes check (char_length(iv) between 8 and 64 and char_length(ct) between 8 and 200000)
);

alter table public.sync_records replica identity full;

create or replace function public.limit_household_members()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.household_id::text, 0));
  select count(*) into n from public.household_members where household_id = new.household_id;
  if n >= 2 then
    raise exception 'household full';
  end if;
  return new;
end;
$$;

drop trigger if exists household_members_limit on public.household_members;
create trigger household_members_limit
  before insert on public.household_members
  for each row execute function public.limit_household_members();

create or replace function public.is_member(p_household uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.household_members
    where household_id = p_household
      and user_id = auth.uid()
  );
$$;

create or replace function public.create_household(
  p_id uuid,
  p_invite_code text,
  p_kdf_salt text,
  p_kdf_iterations int,
  p_key_check_iv text,
  p_key_check_ct text,
  p_display_name text
)
returns table (
  household_id uuid,
  invite_code text,
  kdf_salt text,
  kdf_iterations int,
  key_check_iv text,
  key_check_ct text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if p_id is null or p_invite_code !~ '^[A-Z2-9]{8,12}$' then
    raise exception 'bad invite';
  end if;
  if p_kdf_iterations < 1000 or p_kdf_iterations > 5000000 then
    raise exception 'bad kdf';
  end if;
  if length(coalesce(p_kdf_salt, '')) < 8 or length(p_kdf_salt) > 200
     or length(coalesce(p_key_check_iv, '')) < 8 or length(p_key_check_iv) > 80
     or length(coalesce(p_key_check_ct, '')) < 8 or length(p_key_check_ct) > 400 then
    raise exception 'bad key check';
  end if;
  if exists (select 1 from public.household_members where user_id = auth.uid()) then
    raise exception 'already in household';
  end if;
  v_name := left(coalesce(nullif(trim(p_display_name), ''), 'なまえ'), 40);
  insert into public.households (
    id, invite_code, kdf_salt, kdf_iterations, key_check_iv, key_check_ct, created_by
  ) values (
    p_id, p_invite_code, p_kdf_salt, p_kdf_iterations, p_key_check_iv, p_key_check_ct, auth.uid()
  );
  insert into public.household_members (household_id, user_id, display_name)
  values (p_id, auth.uid(), v_name);
  return query
    select h.id, h.invite_code, h.kdf_salt, h.kdf_iterations, h.key_check_iv, h.key_check_ct
    from public.households h
    where h.id = p_id;
end;
$$;

create or replace function public.join_household(p_code text, p_display_name text)
returns table (
  household_id uuid,
  invite_code text,
  kdf_salt text,
  kdf_iterations int,
  key_check_iv text,
  key_check_ct text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  h public.households%rowtype;
  v_name text;
  n int;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if p_code is null or p_code !~ '^[A-Z2-9]{8,12}$' then
    raise exception 'invalid invite';
  end if;
  select * into h from public.households where households.invite_code = p_code;
  if not found then
    raise exception 'invalid invite';
  end if;
  v_name := left(coalesce(nullif(trim(p_display_name), ''), 'なまえ'), 40);
  if exists (
    select 1 from public.household_members
    where household_id = h.id and user_id = auth.uid()
  ) then
    update public.household_members
      set display_name = v_name
      where household_id = h.id and user_id = auth.uid();
    return query
      select h.id, h.invite_code, h.kdf_salt, h.kdf_iterations, h.key_check_iv, h.key_check_ct;
    return;
  end if;
  if exists (select 1 from public.household_members where user_id = auth.uid()) then
    raise exception 'already in household';
  end if;
  select count(*) into n from public.household_members where household_id = h.id;
  if n >= 2 then
    raise exception 'household full';
  end if;
  insert into public.household_members (household_id, user_id, display_name)
  values (h.id, auth.uid(), v_name);
  return query
    select h.id, h.invite_code, h.kdf_salt, h.kdf_iterations, h.key_check_iv, h.key_check_ct;
end;
$$;

create or replace function public.rotate_invite(p_household uuid, p_code text)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if p_code is null or p_code !~ '^[A-Z2-9]{8,12}$' then
    raise exception 'bad invite';
  end if;
  if not public.is_member(p_household) then
    raise exception 'forbidden';
  end if;
  update public.households set invite_code = p_code where id = p_household;
  return p_code;
end;
$$;

-- 古い更新では上書きしない。削除は同じ時刻なら編集より優先する。
create or replace function public.upsert_sync_records(p_household uuid, p_rows jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  row jsonb;
  v_kind text;
  v_id text;
  v_updated bigint;
  v_deleted bigint;
  v_iv text;
  v_ct text;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if not public.is_member(p_household) then
    raise exception 'forbidden';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 100 then
    raise exception 'bad rows';
  end if;
  for row in select value from jsonb_array_elements(p_rows)
  loop
    v_kind := row->>'kind';
    v_id := row->>'id';
    v_updated := (row->>'updated_at')::bigint;
    v_deleted := nullif(row->>'deleted_at', '')::bigint;
    v_iv := row->>'iv';
    v_ct := row->>'ct';
    if v_kind not in ('category', 'entry') or v_id is null or v_id !~ '^[A-Za-z0-9_-]{1,80}$' then
      raise exception 'bad row';
    end if;
    if v_updated is null or v_updated < 0 then
      raise exception 'bad row';
    end if;
    if v_iv is null or char_length(v_iv) < 8 or char_length(v_iv) > 64
       or v_ct is null or char_length(v_ct) < 8 or char_length(v_ct) > 200000 then
      raise exception 'bad row';
    end if;
    insert into public.sync_records (household_id, kind, id, updated_at, deleted_at, author_id, iv, ct)
    values (p_household, v_kind, v_id, v_updated, v_deleted, auth.uid(), v_iv, v_ct)
    on conflict (household_id, kind, id) do update
      set updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at,
          author_id = excluded.author_id,
          iv = excluded.iv,
          ct = excluded.ct
      where excluded.updated_at > public.sync_records.updated_at
         or (
           excluded.updated_at = public.sync_records.updated_at
           and excluded.deleted_at is not null
           and public.sync_records.deleted_at is null
         );
  end loop;
end;
$$;

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.sync_records enable row level security;

revoke all on table public.households from anon, public;
revoke all on table public.household_members from anon, public;
revoke all on table public.sync_records from anon, public;

grant select on table public.households to authenticated;
grant select, update, delete on table public.household_members to authenticated;
grant select on table public.sync_records to authenticated;

drop policy if exists households_select on public.households;
create policy households_select on public.households
  for select to authenticated
  using (public.is_member(id));

drop policy if exists members_select on public.household_members;
create policy members_select on public.household_members
  for select to authenticated
  using (public.is_member(household_id));

drop policy if exists members_update on public.household_members;
create policy members_update on public.household_members
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists members_delete on public.household_members;
create policy members_delete on public.household_members
  for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists sync_select on public.sync_records;
create policy sync_select on public.sync_records
  for select to authenticated
  using (public.is_member(household_id));

revoke all on function public.is_member(uuid) from public, anon;
revoke all on function public.limit_household_members() from public, anon;
revoke all on function public.create_household(uuid, text, text, int, text, text, text) from public, anon;
revoke all on function public.join_household(text, text) from public, anon;
revoke all on function public.rotate_invite(uuid, text) from public, anon;
revoke all on function public.upsert_sync_records(uuid, jsonb) from public, anon;

grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.create_household(uuid, text, text, int, text, text, text) to authenticated;
grant execute on function public.join_household(text, text) to authenticated;
grant execute on function public.rotate_invite(uuid, text) to authenticated;
grant execute on function public.upsert_sync_records(uuid, jsonb) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.sync_records;
    exception
      when duplicate_object then null;
    end;
  end if;
end $$;
