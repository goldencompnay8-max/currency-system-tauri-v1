-- Cashier duty: manager sets opening float once per shift; closing is recorded once when shift ends.
-- Transactions do not store per-invoice opening/closing — that lives on the shift.

create table public.cashier_shift (
  id uuid primary key default gen_random_uuid (),
  company_id uuid not null references public.company (id) on delete cascade,
  app_user_id uuid not null references public.app_user (id) on delete cascade,
  started_at timestamptz not null default now (),
  ended_at timestamptz,
  opened_by_app_user_id uuid references public.app_user (id) on delete set null,
  created_at timestamptz not null default now ()
);

comment on table public.cashier_shift is 'One open shift per cashier at a time; closing balances written once at end of duty.';

create unique index cashier_shift_one_open_per_user on public.cashier_shift (app_user_id) where ended_at is null;

create index cashier_shift_company_started_idx on public.cashier_shift (company_id, started_at desc);

create table public.cashier_shift_balance (
  id uuid primary key default gen_random_uuid (),
  cashier_shift_id uuid not null references public.cashier_shift (id) on delete cascade,
  currency_code text not null check (
    char_length(trim(currency_code)) = 3
    and currency_code = upper(currency_code)
  ),
  opening_amount numeric(18, 4) not null,
  closing_amount numeric(18, 4),
  unique (cashier_shift_id, currency_code)
);

create index cashier_shift_balance_shift_idx on public.cashier_shift_balance (cashier_shift_id);

alter table public.cashier_shift enable row level security;
alter table public.cashier_shift_balance enable row level security;

create policy "cashier_shift_all" on public.cashier_shift for all to anon, authenticated using (true) with check (true);

create policy "cashier_shift_balance_all" on public.cashier_shift_balance for all to anon, authenticated using (true) with check (true);
