-- Link invoices to orders: one invoice is created automatically for every new order.

alter table public.invoices
  add column if not exists order_id uuid references public.orders(id) on delete set null;

create unique index if not exists invoices_order_id_key
  on public.invoices (order_id) where order_id is not null;

-- Build an invoice for an order (idempotent: returns the existing invoice id if present).
create or replace function public.ensure_invoice_for_order(p_order_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_invoice_id uuid;
  v_items jsonb;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then
    return null;
  end if;

  select id into v_invoice_id from public.invoices where order_id = p_order_id;
  if v_invoice_id is not null then
    return v_invoice_id;
  end if;

  select coalesce(jsonb_agg(
           jsonb_build_object(
             'product_id', oi.product_id,
             'model', oi.model,
             'name', oi.name,
             'qty', oi.qty,
             'unit_price', oi.unit_price,
             'line_total', oi.line_total,
             'image', coalesce(nullif(p.image, ''), nullif(p.fallback_image, ''), '')
           ) order by oi.id
         ), '[]'::jsonb)
    into v_items
  from public.order_items oi
  left join public.products p on p.id = oi.product_id
  where oi.order_id = p_order_id;

  insert into public.invoices (
    order_id, customer_name, customer_phone,
    shipping_city, shipping_address, shipping_notes,
    shipping_cost, discount, subtotal, total,
    status, notes, items
  )
  values (
    v_order.id, v_order.customer, v_order.phone,
    v_order.gov, v_order.address, v_order.notes,
    coalesce(v_order.shipping, 0), coalesce(v_order.discount, 0),
    coalesce(v_order.subtotal, 0), coalesce(v_order.total, 0),
    'issued', 'فاتورة الطلب ' || v_order.order_code, v_items
  )
  returning id into v_invoice_id;

  return v_invoice_id;
end;
$$;

-- Deferred so the order's line items have been written before the invoice is built.
create or replace function public.create_invoice_for_order()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.ensure_invoice_for_order(new.id);
  return new;
end;
$$;

drop trigger if exists trg_invoice_for_order on public.orders;
create constraint trigger trg_invoice_for_order
  after insert on public.orders
  deferrable initially deferred
  for each row
  execute function public.create_invoice_for_order();

revoke all on function public.ensure_invoice_for_order(uuid) from public;
grant execute on function public.ensure_invoice_for_order(uuid) to authenticated;

-- Backfill: give every existing order its invoice.
do $$
declare
  r record;
begin
  for r in
    select o.id from public.orders o
    where not exists (select 1 from public.invoices i where i.order_id = o.id)
  loop
    perform public.ensure_invoice_for_order(r.id);
  end loop;
end;
$$;
