-- Keep every hero slide that is linked to a product in step with that product:
-- renaming, re-pricing, changing the model/power/capacity or the main photo in the
-- dashboard updates the slide rows in the same transaction.
create or replace function public.sync_hero_slides_from_product()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.hero_slides
     set title = new.name,
         model = coalesce(new.model, ''),
         power = coalesce(new.wattage, ''),
         capacity = coalesce(new.capacity, ''),
         price = case
                   when new.price > 0 then trim(to_char(new.price, 'FM999,999,990')) || ' ج.م'
                   else price
                 end,
         image = new.image,
         updated_at = now()
   where product_id = new.id;
  return new;
end;
$$;

drop trigger if exists trg_products_sync_hero_slides on public.products;
create trigger trg_products_sync_hero_slides
  after update of name, model, wattage, capacity, price, image on public.products
  for each row
  execute function public.sync_hero_slides_from_product();

revoke all on function public.sync_hero_slides_from_product() from public;
