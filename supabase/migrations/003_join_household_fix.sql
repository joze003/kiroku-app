-- join_household の戻り値 household_id と、household_members.household_id が
-- 「column reference household_id is ambiguous」になるのを直す。
-- 001 のあとに、SQL Editor で実行する。二度実行しても同じ関数になる。
-- すでにその家のメンバーなら、表示名を更新して同じ家を返す。エラーにはしない。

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
#variable_conflict use_column
declare
  v_house public.households%rowtype;
  v_name text;
  n int;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if p_code is null or p_code !~ '^[A-Z2-9]{8,12}$' then
    raise exception 'invalid invite';
  end if;
  select hh.* into v_house
  from public.households hh
  where hh.invite_code = p_code;
  if not found then
    raise exception 'invalid invite';
  end if;
  v_name := left(coalesce(nullif(trim(p_display_name), ''), 'なまえ'), 40);
  if exists (
    select 1
    from public.household_members m
    where m.household_id = v_house.id
      and m.user_id = auth.uid()
  ) then
    update public.household_members m
      set display_name = v_name
      where m.household_id = v_house.id
        and m.user_id = auth.uid();
    return query
      select hh.id, hh.invite_code, hh.kdf_salt, hh.kdf_iterations, hh.key_check_iv, hh.key_check_ct
      from public.households hh
      where hh.id = v_house.id;
    return;
  end if;
  if exists (
    select 1
    from public.household_members m
    where m.user_id = auth.uid()
  ) then
    raise exception 'already in household';
  end if;
  select count(*) into n
  from public.household_members m
  where m.household_id = v_house.id;
  if n >= 2 then
    raise exception 'household full';
  end if;
  insert into public.household_members (household_id, user_id, display_name)
  values (v_house.id, auth.uid(), v_name);
  return query
    select hh.id, hh.invite_code, hh.kdf_salt, hh.kdf_iterations, hh.key_check_iv, hh.key_check_ct
    from public.households hh
    where hh.id = v_house.id;
end;
$$;

revoke all on function public.join_household(text, text) from public, anon;
grant execute on function public.join_household(text, text) to authenticated;
