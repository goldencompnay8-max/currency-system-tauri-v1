-- Initial company table (extend in later migrations, e.g. add columns)
create table public.company (
  id uuid primary key default gen_random_uuid(),
  name text not null
);

alter table public.company enable row level security;

create policy "company_select" on public.company for select to anon, authenticated using (true);
create policy "company_insert" on public.company for insert to anon, authenticated with check (true);
create policy "company_update" on public.company for update to anon, authenticated using (true);
create policy "company_delete" on public.company for delete to anon, authenticated using (true);
