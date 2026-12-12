-- アカウント帳をふたりの同期に載せる。
-- 001 のあとに、SQL Editor で一度実行する。二度実行しても同じ結果になる。
-- サーバーに残るのは、これまで通り暗号文と ID・更新時刻・書いた人の ID だけ。
-- kind = 'account' を足す。RLS と会員チェックはそのまま。

alter table public.sync_records drop constraint if exists sync_records_kind;

alter table public.sync_records
  add constraint sync_records_kind check (kind in ('category', 'entry', 'account'));

-- 001 と同じ関数。kind の許可リストに account を足しただけ。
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
    if v_kind not in ('category', 'entry', 'account') or v_id is null or v_id !~ '^[A-Za-z0-9_-]{1,80}$' then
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
