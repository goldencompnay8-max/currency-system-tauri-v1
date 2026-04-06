-- Normalize wallet currency codes; allow employees to manage their own multi-currency wallets.

update public.wallet_balance
set currency_code = upper(trim(currency_code))
where currency_code is not null;

-- Keep one row per (user, currency) if normalization created duplicates.
delete from public.wallet_balance w
using (
  select id,
    row_number() over (
      partition by app_user_id, currency_code
      order by updated_at desc nulls last, id
    ) as rn
  from public.wallet_balance
) d
where w.id = d.id and d.rn > 1;

alter table public.wallet_balance
  add constraint wallet_balance_iso_len check (char_length(trim(currency_code)) = 3);

alter table public.wallet_balance
  add constraint wallet_balance_iso_upper check (currency_code = upper(currency_code));

comment on table public.wallet_balance is 'Per-user balance per ISO 4217 currency; users add rows for currencies they track.';

insert into public.role_permission (role, resource, can_view, can_edit) values
  ('employee', 'wallets', true, true)
on conflict (role, resource) do update set
  can_view = excluded.can_view,
  can_edit = excluded.can_edit;
