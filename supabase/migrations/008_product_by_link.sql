-- Deep links (bookmarks, search engines, shared links) must still open a
-- product that is currently hidden from the catalog. This resolves one row by
-- exact id/model only, so it cannot be used to list or enumerate products.
create or replace function public.product_by_link(p_key text)
returns setof products
language sql
stable
security definer
set search_path = public
as $$
  select *
  from products
  where lower(id) = lower(trim(p_key))
     or lower(coalesce(model, '')) = lower(trim(p_key))
  limit 1;
$$;

revoke all on function public.product_by_link(text) from public;
grant execute on function public.product_by_link(text) to anon, authenticated;
