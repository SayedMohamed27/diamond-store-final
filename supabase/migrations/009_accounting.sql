-- Order accounting: product cost, order payment tracking, and operating expenses.

alter table products add column if not exists cost_price numeric not null default 0;

alter table orders add column if not exists payment_status text not null default 'pending';
alter table orders add column if not exists paid_amount numeric not null default 0;

create table if not exists expenses (
  id bigserial primary key,
  expense_date date not null default current_date,
  category text not null default 'other',
  description text not null,
  amount numeric not null check (amount >= 0),
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists expenses_date_idx on expenses (expense_date desc);

alter table expenses enable row level security;

drop policy if exists "admins manage expenses" on expenses;
create policy "admins manage expenses" on expenses
  for all
  using (is_store_admin())
  with check (is_store_admin());

grant select, insert, update, delete on expenses to authenticated;
grant select, insert, update, delete on expenses to anon;
grant usage, select on sequence expenses_id_seq to authenticated;
