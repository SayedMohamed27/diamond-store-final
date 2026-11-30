-- Printable invoices: product snapshot lines + shipping data + totals.

create sequence if not exists invoices_seq;

create table if not exists invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_no text not null unique
    default 'INV-' || to_char(now(), 'YYYYMM') || '-' || lpad(nextval('invoices_seq')::text, 4, '0'),
  customer_name text not null,
  customer_phone text,
  shipping_city text,
  shipping_address text,
  shipping_notes text,
  shipping_cost numeric not null default 0,
  discount numeric not null default 0,
  subtotal numeric not null default 0,
  total numeric not null default 0,
  status text not null default 'issued',
  notes text,
  items jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists invoices_created_idx on invoices (created_at desc);

alter table invoices enable row level security;

drop policy if exists "admins manage invoices" on invoices;
create policy "admins manage invoices" on invoices
  for all
  using (is_store_admin())
  with check (is_store_admin());

grant select, insert, update, delete on invoices to authenticated, anon;
grant usage, select on sequence invoices_seq to authenticated, anon;
