-- Each manager/admin balance top-up is a separate line with time (like opening-balance lines).

create table public.wallet_balance_entry (
  id uuid primary key default gen_random_uuid (),
  app_user_id uuid not null references public.app_user (id) on delete cascade,
  currency_code text not null check (
    char_length(trim(currency_code)) = 3
    and currency_code = upper(currency_code)
  ),
  amount numeric(18, 4) not null check (amount > 0),
  created_at timestamptz not null default now (),
  created_by_app_user_id uuid not null references public.app_user (id) on delete restrict
);

comment on table public.wallet_balance_entry is 'Audit lines when staff adds cash to a user wallet; amount increases wallet_balance for that currency.';

create index wallet_balance_entry_user_created_idx on public.wallet_balance_entry (app_user_id, created_at desc);

create index wallet_balance_entry_created_by_idx on public.wallet_balance_entry (created_by_app_user_id);

alter table public.wallet_balance_entry enable row level security;

create policy "wallet_balance_entry_all" on public.wallet_balance_entry for all to anon, authenticated using (true) with check (true);
