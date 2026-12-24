-- 008 — Opt-in visibility for the business email and phone printed in the FROM header.
-- Both default to false, so every existing and new business starts with them hidden.
-- Added to `profiles` (legacy settings row, mirrored from the default profile) and to
-- `business_profiles` (the per-business values the app reads). Additive and idempotent.
-- Nothing is run automatically: apply to Neon manually before deploying the code that reads these columns.

begin;

alter table public.profiles add column if not exists show_seller_email boolean not null default false;
alter table public.profiles add column if not exists show_seller_phone boolean not null default false;

alter table public.business_profiles add column if not exists show_seller_email boolean not null default false;
alter table public.business_profiles add column if not exists show_seller_phone boolean not null default false;

commit;
