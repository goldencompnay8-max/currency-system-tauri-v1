-- Operational grids: transfers, wallet balances, audit log (expand as the domain grows)

alter table public.app_user
  add column if not exists company_id uuid references public.company (id);

create table if not exists public.transfer_ticket (
  id uuid primary key default gen_random_uuid(),
  source_city text not null,
  destination_city text not null,
  currency_code text not null,
  amount numeric(18, 2) not null,
  created_at timestamptz not null default now()
);

create index if not exists transfer_ticket_created_at_idx on public.transfer_ticket (created_at desc);

create table if not exists public.wallet_balance (
  id uuid primary key default gen_random_uuid(),
  app_user_id uuid not null references public.app_user (id) on delete cascade,
  currency_code text not null,
  amount numeric(18, 2) not null default 0,
  updated_at timestamptz not null default now(),
  unique (app_user_id, currency_code)
);

create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  app_user_id uuid references public.app_user (id) on delete set null,
  action text not null,
  detail jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_log_created_at_idx on public.audit_log (created_at desc);

alter table public.transfer_ticket enable row level security;
alter table public.wallet_balance enable row level security;
alter table public.audit_log enable row level security;

create policy "transfer_ticket_all" on public.transfer_ticket for all to anon, authenticated using (true) with check (true);
create policy "wallet_balance_all" on public.wallet_balance for all to anon, authenticated using (true) with check (true);
create policy "audit_log_all" on public.audit_log for all to anon, authenticated using (true) with check (true);
