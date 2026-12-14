-- 006 — Link separate logins (each with its own email/password or Google) into one switcher group.
-- Additive and idempotent: creates one table and its indexes. Nothing existing is changed.

begin;

create table if not exists public.linked_account_groups (
  id uuid primary key default gen_random_uuid(),
  group_key text not null,
  user_id text not null,            -- Better Auth user id
  created_at timestamptz default now(),
  unique (group_key, user_id)
);

create index if not exists linked_account_groups_user_idx on public.linked_account_groups (user_id);

alter table public.linked_account_groups enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'linked_account_groups' and policyname = 'own rows') then
    create policy "own rows" on public.linked_account_groups for select to authenticated
      using (user_id = (select auth.uid())::text);
  end if;
end $$;
grant select on public.linked_account_groups to authenticated;

commit;
