-- Per-company currency quotes vs USD: ISO code, USD reference bundle, buy and sell legs.

create table public.exchange_rate (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company (id) on delete cascade,
  currency_code text not null,
  -- Size of the USD “bundle” this row applies to (e.g. 1 = per 1 USD notional).
  usd_reference_bundle numeric(18, 8) not null default 1,
  -- Desk buy vs USD (foreign bought from customer / USD leg).
  buy_usd numeric(18, 8) not null,
  -- Desk sell vs USD (foreign sold to customer / USD leg).
  sell_usd numeric(18, 8) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint exchange_rate_iso_len check (char_length(trim(currency_code)) = 3),
  constraint exchange_rate_iso_upper check (currency_code = upper(currency_code)),
  constraint exchange_rate_unique_company_currency_bundle unique (company_id, currency_code, usd_reference_bundle),
  constraint exchange_rate_bundle_positive check (usd_reference_bundle > 0)
);

create index exchange_rate_company_idx on public.exchange_rate (company_id);

alter table public.exchange_rate enable row level security;

create policy "exchange_rate_all" on public.exchange_rate for all to anon, authenticated using (true) with check (true);

comment on table public.exchange_rate is 'Company-scoped FX rows: ISO 4217 code, USD reference bundle, buy-USD and sell-USD legs.';
