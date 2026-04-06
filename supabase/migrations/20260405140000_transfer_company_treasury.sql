-- Inter-company transfers use treasury (company_currency_balance); drop employee wallet snapshots.

alter table public.transfer_ticket
  drop column if exists balance_before,
  drop column if exists balance_after;

alter table public.transfer_ticket
  add column from_company_id uuid references public.company (id) on delete restrict,
  add column to_company_id uuid references public.company (id) on delete restrict,
  add column from_company_available numeric(18, 2),
  add column to_company_available numeric(18, 2);

create index if not exists transfer_ticket_from_company_idx on public.transfer_ticket (from_company_id);
create index if not exists transfer_ticket_to_company_idx on public.transfer_ticket (to_company_id);

comment on column public.transfer_ticket.from_company_id is 'Source company treasury for this transfer.';
comment on column public.transfer_ticket.to_company_id is 'Destination company treasury.';
comment on column public.transfer_ticket.from_company_available is 'Treasury balance in this currency at from_company before the transfer.';
comment on column public.transfer_ticket.to_company_available is 'Treasury balance in this currency at to_company before the transfer.';
