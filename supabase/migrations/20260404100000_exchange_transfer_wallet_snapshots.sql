-- Per-currency wallet snapshot on each exchange line (employee wallet before/after this leg).
alter table public.exchange_ticket_line
  add column if not exists wallet_balance_before numeric(18, 4),
  add column if not exists wallet_balance_after numeric(18, 4);

comment on column public.exchange_ticket_line.wallet_balance_before is 'User wallet amount in this currency immediately before this line is applied.';
comment on column public.exchange_ticket_line.wallet_balance_after is 'User wallet amount in this currency immediately after this line is applied.';

-- Transfer ticket: who initiated it and their balance in that currency before/after.
alter table public.transfer_ticket
  add column if not exists app_user_id uuid references public.app_user (id) on delete set null;

alter table public.transfer_ticket
  add column if not exists balance_before numeric(18, 4),
  add column if not exists balance_after numeric(18, 4);

comment on column public.transfer_ticket.balance_before is 'User wallet in currency_code before transfer amount is sent.';
comment on column public.transfer_ticket.balance_after is 'User wallet in currency_code after transfer amount is deducted.';

create index if not exists transfer_ticket_app_user_idx on public.transfer_ticket (app_user_id);
