-- 019_customer_orders_and_tracking.sql
-- Links orders to the signed-in customer (via the JWT default) so the account
-- page can list "طلباتي", and adds a phone + order-code lookup for guests.

alter table public.orders
  add column if not exists customer_id uuid references auth.users(id) on delete set null;

-- Orders created by a signed-in customer through create_order get their user id automatically.
alter table public.orders
  alter column customer_id set default auth.uid();

create index if not exists orders_customer_id_created_at_idx
  on public.orders (customer_id, created_at desc);

drop policy if exists "customers read own orders" on public.orders;
create policy "customers read own orders" on public.orders
  for select to authenticated
  using (customer_id = auth.uid());

drop policy if exists "customers read own order items" on public.order_items;
create policy "customers read own order items" on public.order_items
  for select to authenticated
  using (exists (
    select 1 from public.orders o
    where o.id = order_items.order_id and o.customer_id = auth.uid()
  ));

create or replace function public.lookup_order(p_order_code text, p_phone text)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'order_code', o.order_code,
    'status', o.status,
    'payment', o.payment,
    'subtotal', o.subtotal,
    'discount', o.discount,
    'shipping', o.shipping,
    'total', o.total,
    'customer', o.customer,
    'gov', o.gov,
    'created_at', o.created_at,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', i.name,
        'model', i.model,
        'qty', i.qty,
        'unit_price', i.unit_price,
        'line_total', i.line_total
      ))
      from public.order_items i
      where i.order_id = o.id
    ), '[]'::jsonb)
  )
  from public.orders o
  where upper(o.order_code) = upper(trim(coalesce(p_order_code, '')))
    and regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') ~ '^01[0125][0-9]{8}$'
    and o.phone = regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g')
  limit 1;
$$;

grant execute on function public.lookup_order(text, text) to anon, authenticated;
