-- ============================================================================
-- 015_insert_air_fryers.sql
--
-- Air fryers sold on takaastore.com that the catalog was missing. Matched by
-- product code, so a row that already exists is never inserted twice.
--
-- SK-10044 - digital 9.5 L, 2200 W, top and bottom heating elements.
-- SK-10152 is listed on the source with no price, no specs and no brand copy,
-- so it is deliberately not imported.
--
-- Images point at the source CDN; they can be copied into product-media later.
-- ============================================================================

insert into public.products (
  id, model, name, category, category_label, wattage, capacity,
  warranty, shipping, price, old_price, rating, reviews_count, badge,
  in_stock, stock_qty, image, gallery, short_desc, specs, features,
  video_url, is_active, sort_order
)
values (
  'SK-10044',
  'SK-10044',
  'قلاية هوائية سوكاني ديجيتال 9.5 لتر 2200 وات موديل SK-10044',
  'kitchen',
  'قلايات هوائية',
  '2200 وات',
  '9.5 لتر',
  'سنة بضمان المغربي',
  'شحن مجاني لجميع المحافظات',
  4900,
  null,
  4.5,
  10,
  '',
  true,
  5,
  'https://cdn.shopify.com/s/files/1/0743/8021/4423/files/SK-10044.webp?v=1793504061',
  jsonb_build_array(
    'https://cdn.shopify.com/s/files/1/0743/8021/4423/files/SK-10044.webp?v=1793504061',
    'https://cdn.shopify.com/s/files/1/0743/8021/4423/files/jpg90-t3-scale100-2-2.webp?v=1787780902',
    'https://cdn.shopify.com/s/files/1/0743/8021/4423/files/jpg90-t3-scale100-4-1.webp?v=1787780902',
    'https://cdn.shopify.com/s/files/1/0743/8021/4423/files/jpg90-t3-scale100-26.webp?v=1787780902',
    'https://cdn.shopify.com/s/files/1/0743/8021/4423/files/jpg90-t3-scale100-27.webp?v=1787780902'
  ),
  'قلاية هوائية سوكاني ديجيتال 9.5 لتر 2200 وات موديل SK-10044 هي الجهاز المثالي لكل ست بيت بتحب تجمع بين الأكل الصحي والطعم اللذيذ. القلاية دي بتقدملك سعة كبيرة 9.5 لتر تكفي العيلة كلها أو حتى العزومات، يعني تقدري تعملي وجبات متنوعة في مرة واحدة من غير مجهود إضافي. ومع القدرة القوية 2200 وات هتحصلي على تسوية سريعة وحرارة متوزعة بشكل مثالي عشان الأكل يطلع مظبوط في كل مرة.

الميزة اللي بتميز قلاية هوائية سوكاني ديجيتال 9.5 لتر 2200 وات عن غيرها إنها مزودة بسخان علوي وسخان سفلي، وده بيوفر توزيع حرارة مزدوج يخلي الأكل يستوي من كل الاتجاهات. النتيجة إن الأكل بيطلع مقرمش من بره وطري من جوه، سواء كنتي بتجهزي بطاطس، فراخ، أو حتى مخبوزات.

قلاية هوائية سوكاني SK-10044 مزودة بشاشة ديجيتال حديثة بتسهل التحكم في الوقت ودرجة الحرارة، وكمان فيها برامج متعددة للطهي تناسب كل أنواع الأكلات زي اللحوم، الأسماك، الخضار والحلويات. التصميم عصري وشيك وهيكون إضافة أنيقة وعملية في مطبخك، بالإضافة إن خامتها القوية بتضمنلك استخدام آمن وطويل المدى.

قلاية هوائية سوكاني ديجيتال 9.5 لتر 2200 وات موديل SK-10044 مش مجرد جهاز للقلي، لكنها حل متكامل للطهي الصحي من غير زيت كتير. لو بتدوري على قلاية عملية، قوية وسعتها كبيرة يبقى دي هي الاختيار الأمثل ليكي ولعيلتك.',
  jsonb_build_object(
    'الماركة', 'سوكاني',
    'الموديل', 'SK-10044',
    'نوع المنتج', 'قلاية هوائية ديجيتال',
    'السعة', '9.5 لتر',
    'القدرة الكهربائية', '2200 وات',
    'نظام التسخين', 'سخان علوي وسخان سفلي',
    'الضمان', 'سنة بضمان المغربي'
  ),
  jsonb_build_array(
    'SK-10044 قلايه سوكانى ديجيتال 9.5لتر 2200وات 2سخان'
  ),
  'https://youtu.be/suavwBKDUnc',
  true,
  3299
)
on conflict (id) do nothing;
