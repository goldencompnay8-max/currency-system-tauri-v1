-- Link each invoice to the cashier shift it belongs to (for filtering Transactions per shift).
alter table public.transactions
  add column if not exists cashier_shift_id uuid references public.cashier_shift (id) on delete set null;

create index if not exists transactions_cashier_shift_id_idx on public.transactions (cashier_shift_id);

comment on column public.transactions.cashier_shift_id is 'Cashier shift during which this exchange was recorded.';

-- Who received the drawer when this shift ended (optional audit).
alter table public.cashier_shift
  add column if not exists handed_over_to_app_user_id uuid references public.app_user (id) on delete set null;

comment on column public.cashier_shift.handed_over_to_app_user_id is 'Cashier who received the closing wallet at handover.';
