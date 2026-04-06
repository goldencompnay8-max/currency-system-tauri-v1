-- Resource-based permissions: CanView / CanEdit per logical resource (source of truth for UI).

drop table if exists public.role_permission cascade;

create table public.role_permission (
  role public.app_role not null,
  resource text not null,
  can_view boolean not null default false,
  can_edit boolean not null default false,
  primary key (role, resource)
);

create index role_permission_role_idx on public.role_permission (role);

alter table public.role_permission enable row level security;

create policy "role_permission_select" on public.role_permission for select to anon, authenticated using (true);
create policy "role_permission_insert" on public.role_permission for insert to anon, authenticated with check (true);
create policy "role_permission_update" on public.role_permission for update to anon, authenticated using (true) with check (true);
create policy "role_permission_delete" on public.role_permission for delete to anon, authenticated using (true);

-- Resources: exchange, transfers, wallets, reports, manager (Companies + Admin access inner), admin (Rates + shared setup with Manager for Currencies/Users/Balances when Admin).
-- Employee: cashier Exchange + Transfers only (no Wallets / Management / Reports).
-- Admin: company-scoped operator — no manager resource (no Companies / Admin access inner tabs).
-- Manager / Owner: full manager + admin resources in seed (Owner behaves like Manager for permissions).

insert into public.role_permission (role, resource, can_view, can_edit) values
  ('employee', 'exchange', true, true),
  ('employee', 'transfers', true, true),

  ('admin', 'exchange', true, true),
  ('admin', 'transfers', true, true),
  ('admin', 'wallets', true, true),
  ('admin', 'reports', true, true),
  ('admin', 'admin', true, true),

  ('manager', 'exchange', true, true),
  ('manager', 'transfers', true, true),
  ('manager', 'wallets', true, true),
  ('manager', 'reports', true, true),
  ('manager', 'manager', true, true),
  ('manager', 'admin', true, true),

  ('owner', 'exchange', true, true),
  ('owner', 'transfers', true, true),
  ('owner', 'wallets', true, true),
  ('owner', 'reports', true, true),
  ('owner', 'manager', true, true),
  ('owner', 'admin', true, true);
