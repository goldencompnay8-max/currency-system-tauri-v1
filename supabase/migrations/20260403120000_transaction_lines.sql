-- One logical transaction (invoice) with multiple display lines (sell/buy legs), like POS grouped view.

create table if not exists public.transaction_line (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions (id) on delete cascade,
  sort_order integer not null check (sort_order >= 1),
  side text not null check (side in ('sell', 'buy')),
  currency_code text not null check (char_length(trim(currency_code)) > 0),
  amount numeric(18, 8) not null check (amount > 0),
  display_rate numeric(18, 8),
  created_at timestamptz not null default now(),
  unique (transaction_id, sort_order)
);

create index if not exists transaction_line_transaction_id_idx
  on public.transaction_line (transaction_id);

alter table public.transaction_line enable row level security;

create policy "transaction_line_select"
  on public.transaction_line
  for select
  to anon, authenticated
  using (true);

create policy "transaction_line_insert"
  on public.transaction_line
  for insert
  to anon, authenticated
  with check (true);

create policy "transaction_line_update"
  on public.transaction_line
  for update
  to anon, authenticated
  using (true);

create policy "transaction_line_delete"
  on public.transaction_line
  for delete
  to anon, authenticated
  using (true);
