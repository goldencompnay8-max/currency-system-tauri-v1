-- Add numeric code to exchange rates and persist exchange tickets/lines.

alter table public.exchange_rate
  add column if not exists numeric_code integer;

with numbered as (
  select id, row_number() over (partition by company_id order by currency_code) as rn
  from public.exchange_rate
)
update public.exchange_rate er
set numeric_code = n.rn
from numbered n
where er.id = n.id and er.numeric_code is null;

alter table public.exchange_rate
  alter column numeric_code set not null;

alter table public.exchange_rate
  add constraint exchange_rate_numeric_code_positive check (numeric_code > 0);

create unique index if not exists exchange_rate_unique_company_numeric_code
  on public.exchange_rate (company_id, numeric_code);

comment on column public.exchange_rate.numeric_code is 'Short numeric line code for POS exchange flow (e.g. USD=1, IQD=2).';

create table if not exists public.exchange_ticket (
  id uuid primary key default gen_random_uuid(),
  app_user_id uuid not null references public.app_user (id) on delete restrict,
  company_id uuid references public.company (id) on delete set null,
  memo text,
  sell_total_usd numeric(18, 4) not null,
  buy_total_usd numeric(18, 4) not null,
  balanced boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists exchange_ticket_created_at_idx on public.exchange_ticket (created_at desc);
create index if not exists exchange_ticket_user_idx on public.exchange_ticket (app_user_id);

create table if not exists public.exchange_ticket_line (
  id uuid primary key default gen_random_uuid(),
  exchange_ticket_id uuid not null references public.exchange_ticket (id) on delete cascade,
  side text not null check (side in ('sell', 'buy')),
  line_no integer not null check (line_no >= 1),
  numeric_code integer not null check (numeric_code > 0),
  currency_code text not null,
  amount numeric(18, 4) not null,
  usd_value numeric(18, 4) not null,
  usd_per_unit numeric(18, 8) not null,
  created_at timestamptz not null default now()
);

create unique index if not exists exchange_ticket_line_unique_side_line
  on public.exchange_ticket_line (exchange_ticket_id, side, line_no);

alter table public.exchange_ticket enable row level security;
alter table public.exchange_ticket_line enable row level security;

create policy "exchange_ticket_all" on public.exchange_ticket
  for all to anon, authenticated using (true) with check (true);

create policy "exchange_ticket_line_all" on public.exchange_ticket_line
  for all to anon, authenticated using (true) with check (true);
