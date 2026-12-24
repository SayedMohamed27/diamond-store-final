-- 024: Per-user section permissions for admin panel users
-- permissions holds the list of admin panel sections (tab keys) a user may use:
--   overview, products, categories, bridal, orders, accounting, analytics,
--   invoices, hero, coupons, reviews, content, homepage, settings
-- NULL means all sections (existing admins keep full access).
-- super_admin always has every section plus the users management tab.

alter table public.admin_users add column if not exists permissions jsonb;

alter table public.admin_users drop constraint if exists admin_users_permissions_is_array;
alter table public.admin_users
  add constraint admin_users_permissions_is_array
  check (permissions is null or jsonb_typeof(permissions) = 'array');

comment on column public.admin_users.permissions is
  'Array of allowed admin panel tab keys; NULL means all sections.';
