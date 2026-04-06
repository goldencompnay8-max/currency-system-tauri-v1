-- Staff users and per-role permissions (desktop app session, not Supabase Auth)

create type public.app_role as enum ('owner', 'admin', 'manager', 'employee');

create table public.app_user (
  id uuid primary key default gen_random_uuid(),
  display_name text not null,
  role public.app_role not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.role_permission (
  role public.app_role not null,
  permission text not null,
  primary key (role, permission)
);

create index role_permission_role_idx on public.role_permission (role);

alter table public.app_user enable row level security;
alter table public.role_permission enable row level security;

create policy "app_user_select" on public.app_user for select to anon, authenticated using (true);
create policy "app_user_insert" on public.app_user for insert to anon, authenticated with check (true);
create policy "app_user_update" on public.app_user for update to anon, authenticated using (true) with check (true);
create policy "app_user_delete" on public.app_user for delete to anon, authenticated using (true);

create policy "role_permission_select" on public.role_permission for select to anon, authenticated using (true);
create policy "role_permission_insert" on public.role_permission for insert to anon, authenticated with check (true);
create policy "role_permission_update" on public.role_permission for update to anon, authenticated using (true) with check (true);
create policy "role_permission_delete" on public.role_permission for delete to anon, authenticated using (true);

insert into public.app_user (display_name, role) values
  ('Alice Owner', 'owner'),
  ('Bob Admin', 'admin'),
  ('Carol Manager', 'manager'),
  ('Dan Employee', 'employee');

-- At least one permission per role is required or login is blocked in the app.
insert into public.role_permission (role, permission) values
  ('owner', 'screen.exchange'),
  ('owner', 'screen.transfers'),
  ('owner', 'screen.wallets'),
  ('owner', 'screen.management'),
  ('owner', 'screen.reports'),
  ('admin', 'screen.exchange'),
  ('admin', 'screen.transfers'),
  ('admin', 'screen.wallets'),
  ('admin', 'screen.management'),
  ('admin', 'screen.reports'),
  ('manager', 'screen.exchange'),
  ('manager', 'screen.transfers'),
  ('manager', 'screen.wallets'),
  ('manager', 'screen.reports'),
  ('employee', 'screen.exchange'),
  ('employee', 'screen.wallets');
