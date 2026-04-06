-- One treasury balance per company per currency (ISO 4217).

create table public.company_currency_balance (
  company_id uuid not null references public.company (id) on delete cascade,
  currency_code text not null,
  balance numeric(18, 2) not null default 0,
  updated_at timestamptz not null default now(),
  primary key (company_id, currency_code),
  constraint ccb_iso_len check (char_length(trim(currency_code)) = 3),
  constraint ccb_iso_upper check (currency_code = upper(currency_code))
);

create index company_currency_balance_company_idx on public.company_currency_balance (company_id);

alter table public.company_currency_balance enable row level security;

create policy "company_currency_balance_all" on public.company_currency_balance for all to anon, authenticated using (true) with check (true);

-- Carry legacy single company.balance into USD row
insert into public.company_currency_balance (company_id, currency_code, balance)
select id, 'USD', coalesce(balance, 0)
from public.company;

-- Existing rate rows already imply currencies — open a zero balance if missing
insert into public.company_currency_balance (company_id, currency_code, balance)
select distinct company_id, currency_code, 0
from public.exchange_rate
on conflict (company_id, currency_code) do nothing;

-- When a new exchange rate is added, ensure a balance line exists for that company + currency
create or replace function public.sync_company_currency_balance_from_rate ()
returns trigger
language plpgsql
as $$
begin
  insert into public.company_currency_balance (company_id, currency_code, balance)
  values (new.company_id, new.currency_code, 0)
  on conflict (company_id, currency_code) do nothing;
  return new;
end;
$$;

create trigger trg_exchange_rate_ensure_balance
after insert on public.exchange_rate
for each row
execute function public.sync_company_currency_balance_from_rate ();

comment on table public.company_currency_balance is 'Company treasury balance per ISO currency; rows align with created rates (trigger) and manual edits.';

-- New company: seed USD line from legacy company.balance
create or replace function public.ensure_company_default_currency_balances ()
returns trigger
language plpgsql
as $$
begin
  insert into public.company_currency_balance (company_id, currency_code, balance)
  values (new.id, 'USD', coalesce(new.balance, 0))
  on conflict (company_id, currency_code) do update
  set balance = excluded.balance,
      updated_at = now();
  return new;
end;
$$;

create trigger trg_company_ensure_usd_balance
after insert on public.company
for each row
execute function public.ensure_company_default_currency_balances ();
