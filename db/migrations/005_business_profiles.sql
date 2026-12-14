-- 005 — Multiple business profiles ("workspaces") under one login.
-- 100% additive and idempotent: only CREATE ... IF NOT EXISTS / ADD COLUMN IF NOT EXISTS, and the
-- backfill only fills rows that don't have a profile yet. No existing data is dropped or overwritten.

begin;

create table if not exists public.business_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,                       -- Better Auth user id (same value as profiles.user_id)
  profile_label text not null,
  business_name text not null,
  legal_name text,
  gst_status text not null default 'unregistered',
  gstin text, pan text,
  address_line1 text, address_line2 text, city text, state text, state_code text, pincode text,
  phone text, email text,
  bank_name text, account_name text, account_number text, ifsc text, bank_branch text, upi_id text,
  logo_url text, signature_url text,           -- branding storage path or blob URL (same as profiles.logo_path / signature_path)
  signatory_designation text,
  default_template_id text default 'default',
  invoice_prefix text default 'INV',
  next_invoice_number integer default 1,
  default_due_days integer not null default 7,
  default_notes text, default_terms text,
  round_off_default boolean not null default true,
  template_accent text not null default 'pine',
  show_logo boolean not null default true,
  is_default boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists business_profiles_user_created_idx on public.business_profiles (user_id, created_at);
-- At most one default profile per user (also makes the backfill / auto-create race-safe).
create unique index if not exists business_profiles_one_default_idx on public.business_profiles (user_id) where is_default;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'set_updated_at' and tgrelid = 'public.business_profiles'::regclass) then
    create trigger set_updated_at before update on public.business_profiles
      for each row execute function public.set_updated_at();
  end if;
end $$;

-- Same row-level security shape as the other tables.
alter table public.business_profiles enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'business_profiles' and policyname = 'own rows') then
    create policy "own rows" on public.business_profiles for all to authenticated
      using (user_id = (select auth.uid())::text) with check (user_id = (select auth.uid())::text);
  end if;
end $$;
grant select, insert, update, delete on public.business_profiles to authenticated;

alter table public.invoices add column if not exists profile_id uuid references public.business_profiles(id) on delete set null;
alter table public.clients  add column if not exists profile_id uuid references public.business_profiles(id) on delete set null;
alter table public.items    add column if not exists profile_id uuid references public.business_profiles(id) on delete set null;

create index if not exists invoices_profile_idx on public.invoices (profile_id);
create index if not exists clients_profile_idx  on public.clients (profile_id);
create index if not exists items_profile_idx    on public.items (profile_id);

-- Backfill: one default profile per existing user, copied from their current settings.
insert into public.business_profiles (
  user_id, profile_label, business_name, legal_name, gst_status, gstin, pan,
  address_line1, address_line2, city, state_code, pincode, phone, email,
  bank_name, account_name, account_number, ifsc, bank_branch, upi_id,
  logo_url, signature_url, signatory_designation, default_template_id, invoice_prefix,
  default_due_days, default_notes, default_terms, round_off_default, template_accent, show_logo,
  is_default
)
select
  p.user_id::text,
  coalesce(nullif(trim(p.business_name), ''), nullif(trim(p.legal_name), ''), 'Personal'),
  coalesce(nullif(trim(p.business_name), ''), nullif(trim(p.legal_name), ''), 'My business'),
  p.legal_name, coalesce(p.gst_status, 'unregistered'), p.gstin, p.pan,
  p.address_line1, p.address_line2, p.city, trim(p.state_code), p.pincode, p.phone, p.email,
  p.bank_name, p.bank_account_name, p.bank_account_number, p.bank_ifsc, p.bank_branch, p.upi_id,
  p.logo_path, p.signature_path, p.signatory_designation, coalesce(p.default_template_id, 'default'), coalesce(p.invoice_prefix, 'INV'),
  coalesce(p.default_due_days, 7), p.default_notes, p.default_terms, coalesce(p.round_off_default, true),
  coalesce(p.template_accent, 'pine'), coalesce(p.show_logo, true),
  true
from public.profiles p
where not exists (select 1 from public.business_profiles b where b.user_id = p.user_id::text);

-- Point existing invoices, clients and items (only those without a profile) at the user's default profile.
-- The updated_at triggers are paused for this transaction only, so existing timestamps stay exactly as they were.
do $$ declare t text; begin
  foreach t in array array['invoices','clients','items'] loop
    if exists (select 1 from pg_trigger where tgname = 'set_updated_at' and tgrelid = ('public.' || t)::regclass) then
      execute format('alter table public.%I disable trigger set_updated_at', t);
    end if;
  end loop;
end $$;
update public.invoices t set profile_id = b.id
  from public.business_profiles b
  where b.is_default and b.user_id = t.user_id::text and t.profile_id is null;
update public.clients t set profile_id = b.id
  from public.business_profiles b
  where b.is_default and b.user_id = t.user_id::text and t.profile_id is null;
update public.items t set profile_id = b.id
  from public.business_profiles b
  where b.is_default and b.user_id = t.user_id::text and t.profile_id is null;

do $$ declare t text; begin
  foreach t in array array['invoices','clients','items'] loop
    if exists (select 1 from pg_trigger where tgname = 'set_updated_at' and tgrelid = ('public.' || t)::regclass) then
      execute format('alter table public.%I enable trigger set_updated_at', t);
    end if;
  end loop;
end $$;

commit;
