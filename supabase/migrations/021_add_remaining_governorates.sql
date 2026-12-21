-- 021_add_remaining_governorates.sql
-- Adds the three governorates missing from earlier governorateShipping maps
-- (New Valley, North Sinai, South Sinai) to store_settings.data. Existing fees are kept;
-- only missing keys get the default fee. Safe to run whether or not 020 was applied.

update public.store_settings
set data = data
  || jsonb_build_object('governorateShipping',
       coalesce(case when jsonb_typeof(data->'governorateShipping') = 'object' then data->'governorateShipping' end, '{}'::jsonb)
       || jsonb_build_object(
            'الوادي الجديد', coalesce(data->'governorateShipping'->'الوادي الجديد', '120'::jsonb),
            'شمال سيناء', coalesce(data->'governorateShipping'->'شمال سيناء', '120'::jsonb),
            'جنوب سيناء', coalesce(data->'governorateShipping'->'جنوب سيناء', '130'::jsonb)
          ))
where id = 'default';
