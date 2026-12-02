-- ============================================================================
-- 016_clean_product_copy.sql
--
-- Text fixes for rows imported from the supplier feed:
--   * a bare YouTube link sitting at the top of the description goes to
--     video_url instead of showing as the first line of the product copy;
--   * emoji the feed delivered as runs of question marks are dropped;
--   * product codes written "SK 13044" become "SK-13044";
--   * two rows show a model code that contradicts their own name
--     (SK-1711 / SK-1714 were imported under a shortened code).
--
-- Idempotent: every statement matches only rows that still need it.
-- ============================================================================

begin;

update public.products
   set video_url = coalesce(nullif(btrim(video_url), ''), substring(short_desc from '^\s*(https?://\S+)')),
       short_desc = btrim(regexp_replace(short_desc, '^\s*https?://\S+\s*', ''))
 where short_desc ~ '^\s*https?://';

update public.products
   set short_desc = btrim(regexp_replace(regexp_replace(regexp_replace(short_desc, '[?]{2,}', ' ', 'g'), U&'\200D', '', 'g'), U&'\FE0F', '', 'g'))
 where short_desc ~ '[?]{2,}';

update public.products
   set short_desc = btrim(regexp_replace(short_desc, '[ \t]{2,}', ' ', 'g'))
 where short_desc ~ '[ \t]{2,}';

update public.products
   set name = replace(name, 'موديل SK ', 'موديل SK-')
 where name like '%موديل SK %';

update public.products
   set model = 'SK-1711-4'
 where id = 'SK-1711'
   and name like '%SK-1711-4%';

update public.products
   set model = 'SK-1714-5'
 where id = 'SK-1714'
   and name like '%SK-1714-5%';

commit;
