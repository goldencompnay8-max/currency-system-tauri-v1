-- Example follow-up migration: add a column without editing prior migrations
alter table public.company
  add column balance numeric(18, 2) not null default 0;
