-- Additive columns for Proforma / Corporate GST invoice template.
-- Safe to run multiple times; existing rows are untouched.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS bank_branch text,
  ADD COLUMN IF NOT EXISTS signatory_designation text;

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS is_proforma boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reference_date date;
