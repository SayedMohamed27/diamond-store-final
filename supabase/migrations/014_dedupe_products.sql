-- ============================================================================
-- 014_dedupe_products.sql
--
-- The catalog holds the same appliance twice: an early hand-entered row and the
-- row imported from takaastore.com. The imported row is the one to keep - it
-- carries the source price and a full gallery of photos - so the hand-entered
-- twin goes.
--
-- Idempotent: a row that is already gone is simply skipped.
-- order_items and hero_slides keep working: both store their own snapshot and
-- their product_id FK is "on delete set null".
-- ============================================================================

begin;

-- SK-7040 shipped without its specs table; its duplicate carried one.
update public.products p
   set specs = d.specs
  from public.products d
 where p.id = 'SK-7040'
   and d.id = 'SK-7040-2'
   and d.specs is not null
   and (p.specs is null or p.specs = '{}'::jsonb);

with duplicate_of(keep_id, drop_id) as (
  values
    -- kitchen appliances, takaastore row kept
    ('SK-04029', 'SK-04029-2'),
    ('SK-04050', 'SK-04050-2'),
    ('SK-10132', 'SK-10132-2'),
    ('SK-11062', 'SK-11062-2'),
    ('SK-11063', 'SK-11063-2'),
    ('SK-7040',  'SK-7040-2'),
    ('SK-7099A', 'SK-7099A-2'),
    -- the takaastore row is the "-2" one here (the twin had an old price)
    ('SY-6505-2', 'SY-6505'),
    ('CS-8288-2', 'CS-8288'),
    ('JE-651E-2', 'JE-651E'),
    ('WJ-507-2',  'WJ-507'),
    ('LH-952-2',  'LH-952'),
    ('SC-206-2',  'SC-206'),
    ('MD-3000-2', 'MD-3000'),
    -- kibbeh: legacy rows whose model spelling differs from the source
    ('SK-06020N', 'SK-06020'),
    ('SK-06028',  'SK-06028N'),
    ('SK-7077N',  'SK-7077A'),
    ('SK-7033A',  'SK-7033N'),
    ('SK-7011N',  '7011N'),
    ('SK-7015A',  'SK-7015N')
)
update public.hero_slides h
   set product_id = d.keep_id
  from duplicate_of d
 where h.product_id = d.drop_id
   and exists (select 1 from public.products k where k.id = d.keep_id);

with duplicate_of(keep_id, drop_id) as (
  values
    ('SK-04029', 'SK-04029-2'),
    ('SK-04050', 'SK-04050-2'),
    ('SK-10132', 'SK-10132-2'),
    ('SK-11062', 'SK-11062-2'),
    ('SK-11063', 'SK-11063-2'),
    ('SK-7040',  'SK-7040-2'),
    ('SK-7099A', 'SK-7099A-2'),
    ('SY-6505-2', 'SY-6505'),
    ('CS-8288-2', 'CS-8288'),
    ('JE-651E-2', 'JE-651E'),
    ('WJ-507-2',  'WJ-507'),
    ('LH-952-2',  'LH-952'),
    ('SC-206-2',  'SC-206'),
    ('MD-3000-2', 'MD-3000'),
    ('SK-06020N', 'SK-06020'),
    ('SK-06028',  'SK-06028N'),
    ('SK-7077N',  'SK-7077A'),
    ('SK-7033A',  'SK-7033N'),
    ('SK-7011N',  '7011N'),
    ('SK-7015A',  'SK-7015N')
)
delete from public.products p
 using duplicate_of d
 where p.id = d.drop_id
   and exists (select 1 from public.products k where k.id = d.keep_id);

commit;
