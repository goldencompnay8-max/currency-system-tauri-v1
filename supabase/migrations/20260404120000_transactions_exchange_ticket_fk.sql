-- Link invoice rows to the exchange ticket so wallet snapshots can be shown on Transactions.
alter table public.transactions
  add column if not exists exchange_ticket_id uuid references public.exchange_ticket (id) on delete set null;

create index if not exists transactions_exchange_ticket_id_idx
  on public.transactions (exchange_ticket_id);

comment on column public.transactions.exchange_ticket_id is 'Source exchange ticket (wallet before/after per currency on exchange_ticket_line).';
