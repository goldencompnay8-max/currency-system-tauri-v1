alter table public.transactions
  add column sell_rate numeric(18, 8),
  add column buy_rate numeric(18, 8);
