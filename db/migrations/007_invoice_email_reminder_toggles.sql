-- 007 — Per-invoice opt-in toggles: print the client's email on BILL TO, and send overdue reminders.
-- Both default to false, so every existing and new invoice starts OFF.
-- Additive and idempotent. Nothing is run automatically: apply this to Neon manually before deploying
-- the code that reads these columns.
--
-- Note: the existing auto_remind column (001) defaults to true and is left unchanged. The cron now
-- also requires send_reminders = true, so existing invoices stop receiving reminders until the
-- toggle is turned on for each one.

begin;

alter table public.invoices add column if not exists show_client_email boolean not null default false;
alter table public.invoices add column if not exists send_reminders boolean not null default false;

commit;
