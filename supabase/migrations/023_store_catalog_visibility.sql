-- Storefront catalog feed: every product (including hidden ones, is_active = false)
-- so the static catalog lets the site open a hidden product from a code/name
-- search while keeping it out of browsing. Never exposes stock quantity.
create or replace function public.store_catalog_products()
returns table(
  id text,
  model text,
  name text,
  category text,
  category_label text,
  wattage text,
  capacity text,
  warranty text,
  shipping text,
  price numeric,
  old_price numeric,
  rating numeric,
  reviews_count integer,
  badge text,
  in_stock boolean,
  is_active boolean,
  image text,
  fallback_image text,
  short_desc text,
  sort_order integer,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id, p.model, p.name, p.category, p.category_label, p.wattage, p.capacity,
    p.warranty, p.shipping, p.price, p.old_price, p.rating, p.reviews_count,
    p.badge, p.in_stock, p.is_active, p.image, p.fallback_image, p.short_desc,
    p.sort_order, p.updated_at
  from public.products p
  order by p.sort_order asc, p.id asc;
$$;

revoke all on function public.store_catalog_products() from public;
grant execute on function public.store_catalog_products() to anon, authenticated;

-- Deep links resolve hidden products too; never leak stock quantity through
-- this public lookup.
create or replace function public.product_by_link(p_key text)
returns setof public.products
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r public.products%rowtype;
begin
  select * into r
  from public.products
  where lower(id) = lower(trim(p_key))
     or lower(coalesce(model, '')) = lower(trim(p_key))
  limit 1;
  if found then
    r.stock_qty := null;
    return next r;
  end if;
  return;
end;
$$;

revoke all on function public.product_by_link(text) from public;
grant execute on function public.product_by_link(text) to anon, authenticated;
