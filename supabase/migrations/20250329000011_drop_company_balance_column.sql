-- Treasury is only in company_currency_balance per currency; drop legacy company.balance.

create or replace function public.ensure_company_default_currency_balances ()
returns trigger
language plpgsql
as $$
begin
  insert into public.company_currency_balance (company_id, currency_code, balance)
  values (new.id, 'USD', 0)
  on conflict (company_id, currency_code) do nothing;
  return new;
end;
$$;

alter table public.company drop column if exists balance;
