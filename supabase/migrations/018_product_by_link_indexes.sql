-- 018_product_by_link_indexes.sql
-- product_by_link matched lower(id) OR lower(coalesce(model,'')) with no
-- supporting index, so every deep-link lookup scanned the whole products table.
-- These expression indexes serve each branch; the function now runs two indexed
-- lookups (id first, then model) instead of one OR scan.
create index if not exists idx_products_lower_id
  on public.products (lower(id));

create index if not exists idx_products_lower_model
  on public.products (lower(coalesce(model, '')));

create or replace function public.product_by_link(p_key text)
returns setof products
language sql
stable
security definer
set search_path = public
as $$
  with k as (select lower(trim(p_key)) as v)
  select p.*
  from products p, k
  where lower(p.id) = k.v
  union all
  select p.*
  from products p, k
  where lower(coalesce(p.model, '')) = k.v
    and not exists (
      select 1 from products p2, k as k2 where lower(p2.id) = k2.v
    )
  limit 1;
$$;

revoke all on function public.product_by_link(text) from public;
grant execute on function public.product_by_link(text) to anon, authenticated;
