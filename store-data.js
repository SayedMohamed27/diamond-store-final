// ============================================================================
// DIAMOND STORE - DATA LAYER ADAPTER (store-data.js)
// ============================================================================
// Provides a resilient data layer for the Diamond Store frontend.
// Automatically connects to Supabase when configured, with seamless fallback
// to local defaults if offline or unconfigured.
// ============================================================================

(() => {
  let supabaseClient = null;

  // نفس توحيد صيغة الضمان الموجود في products.js — مكرر هنا لأن store-data.js
  // بيتحمّل قبله.
  const UNIFIED_WARRANTY = 'ضمان معتمد رسمي من شركة المغربي لمدة سنة';
  // قدرة 1000 أو سعة 5.5 من غير وحدة بتبان ناقصة في جدول المواصفات —
  // بنضيف الوحدة حسب اسم الخاصية، من غير ما نلمس القيم اللي فيها وحدة أصلًا.
  function withSpecUnits(specs, product) {
    if (!specs || typeof specs !== 'object') return {};
    const out = {};
    Object.keys(specs).forEach((key) => {
      const label = String(key).trim();
      const raw = String(specs[key] == null ? '' : specs[key]).trim()
        .replace(/(\d)\s*[Ww]\b/g, '$1 وات')
        .replace(/(\d)\s*[Ll]\b/g, '$1 لتر');
      let value = raw;
      if (/^(القدرة|القوة|الواط|الوات|الطاقة)/.test(label) && /^\d+(?:[.,]\d+)?$/.test(raw)) {
        value = `${raw} وات`;
      } else if (/^(السعة|الحجم|اللترية)/.test(label) && /^\d+(?:[.,]\d+)?$/.test(raw)) {
        value = `${raw} لتر`;
      }
      out[label] = value;
    });
    return out;
  }

  function unifiedWarranty(value) {
    const text = String(value || '').trim();
    if (!text) return UNIFIED_WARRANTY;
    if (/سنة|سنه/.test(text) && /مغر/.test(text)) return UNIFIED_WARRANTY;
    return text;
  }

  const SUPABASE_SCRIPT_URL = 'vendor/supabase.min.js?v=20261212b';
  let supabaseScriptPromise = null;

  function hasSupabaseConfig() {
    const cfg = window.DIAMOND_SUPABASE_CONFIG;
    return Boolean(
      cfg &&
      typeof cfg.url === 'string' &&
      typeof cfg.anonKey === 'string' &&
      cfg.url.trim() !== '' &&
      cfg.anonKey.trim() !== '' &&
      !cfg.url.includes('YOUR-PROJECT-REF') &&
      !cfg.anonKey.includes('YOUR_SUPABASE')
    );
  }

  function isSupabaseConfigured() {
    return hasSupabaseConfig() && Boolean(window.supabase && typeof window.supabase.createClient === 'function');
  }

  // The Supabase SDK is fetched only when a page runs a live query; the
  // storefront catalog and shell are served statically.
  function ensureSupabaseScript() {
    if (window.supabase && typeof window.supabase.createClient === 'function') return Promise.resolve(true);
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return Promise.resolve(false);
    if (!supabaseScriptPromise) {
      supabaseScriptPromise = new Promise((resolve) => {
        const script = document.createElement('script');
        script.src = SUPABASE_SCRIPT_URL;
        script.async = true;
        script.onload = () => resolve(Boolean(window.supabase && typeof window.supabase.createClient === 'function'));
        script.onerror = () => { supabaseScriptPromise = null; resolve(false); };
        (document.head || document.documentElement).appendChild(script);
      });
    }
    return supabaseScriptPromise;
  }

  async function ensureClient() {
    if (!hasSupabaseConfig()) return null;
    if (getClient()) return supabaseClient;
    await ensureSupabaseScript();
    return getClient();
  }

  function getClient() {
    if (!isSupabaseConfigured()) return null;
    if (!supabaseClient) {
      supabaseClient = window.supabase.createClient(
        window.DIAMOND_SUPABASE_CONFIG.url,
        window.DIAMOND_SUPABASE_CONFIG.anonKey,
        {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: false
          }
        }
      );
    }
    return supabaseClient;
  }

  function getLocalFallbackProducts() {
    const list = typeof getStoreProducts === 'function' ? getStoreProducts()
      : (typeof DEFAULT_PRODUCTS !== 'undefined' && Array.isArray(DEFAULT_PRODUCTS) ? DEFAULT_PRODUCTS : []);
    return list.map(p => (Array.isArray(p.gallery) && p.gallery.length
      ? { ...p, gallery: dedupeGallery(p.gallery.map(cleanGalleryUrl)) }
      : p));
  }

  function getLocalFallbackCategories() {
    if (typeof getStoreCategories === 'function') return getStoreCategories();
    if (typeof DEFAULT_CATEGORIES !== 'undefined' && Array.isArray(DEFAULT_CATEGORIES)) return DEFAULT_CATEGORIES;
    return [];
  }

  function getLocalFallbackHeroSlides() {
    if (typeof getHeroSlides === 'function') return getHeroSlides();
    if (typeof DEFAULT_HERO_SLIDES !== 'undefined' && Array.isArray(DEFAULT_HERO_SLIDES)) return DEFAULT_HERO_SLIDES;
    return [];
  }

  const DEFAULT_CUSTOMER_REVIEWS = [
    { id: 'a1000000-0000-4000-8000-000000000001', author_name: 'أمنية عبد الرحمن', avatar_initials: 'أم', location_line: 'مدينة نصر، القاهرة', review_text: 'استلمتها وبدأت أستخدمها من أول يوم. البطاطس بتطلع مقرمشة في حدود ١٨ دقيقة من غير زيت تقريبًا، والسخانين اللي فوق وتحت بيفرقوا فعلاً في الاستواء. الدرج واسع وبياخد كمية تكفي ٤ أفراد.', product_tag: 'قلاية هوائية سوكاني 7.5 لتر 2200 وات', rating: 5, is_active: true, sort_order: 1, created_at: '2026-11-25T22:36:55.647666+00:00' },
    { id: 'a1000000-0000-4000-8000-000000000002', author_name: 'محمود سيد', avatar_initials: 'م', location_line: 'سموحة، الإسكندرية', review_text: 'بتفرم اللحمة والبصل كويس جدًا والكوباية كبيرة فعلاً. ملاحظتي الوحيدة إن صوتها عالي شوية وبتتحرك من مكانها لو حطيت كمية كبيرة، فبقيت أثبتها بإيدي.', product_tag: 'كبة سوكاني ستانلس ستيل 2 لتر 400 وات', rating: 4, is_active: true, sort_order: 2, created_at: '2026-11-23T22:36:57.391903+00:00' },
    { id: 'a1000000-0000-4000-8000-000000000003', author_name: 'هبة مصطفى', avatar_initials: 'هـ', location_line: '٦ أكتوبر، الجيزة', review_text: 'شعري تقيل وكان بياخد وقت طويل مع الاستشوار القديم، ده بينشفه في أقل من نص الوقت. الحرارة بتتظبط على ٣ درجات والسلك طويل ومريح في الاستخدام.', product_tag: 'استشوار سوكاني 2400 وات SK-14021', rating: 5, is_active: true, sort_order: 3, created_at: '2026-11-20T22:36:58.592196+00:00' },
    { id: 'a1000000-0000-4000-8000-000000000004', author_name: 'كريم فتحي', avatar_initials: 'ك', location_line: 'المنصورة، الدقهلية', review_text: 'بتعمل قهوة تركي مظبوطة والرغوة حلوة، وسهلة التنضيف. الكمية ٢٥٠ مل يعني فنجانين تلاتة بالكتير، فلو البيت بيشرب قهوة كتير خدوا الحجم الأكبر.', product_tag: 'ماكينة قهوة تركي سوكاني 250 مل 550 وات', rating: 4, is_active: true, sort_order: 4, created_at: '2026-11-16T22:36:59.276077+00:00' },
    { id: 'a1000000-0000-4000-8000-000000000005', author_name: 'سارة إبراهيم', avatar_initials: 'س', location_line: 'طنطا، الغربية', review_text: 'استخدامه سهل في الشوربة والصوص ومش بينطر زي الخلاط العادي. الكوباية والفرامة اللي معاه عمليين، وبغسله تحت الحنفية عادي من غير مشاكل.', product_tag: 'هاند بلندر سوكاني ستانلس 1200 وات SK-02043', rating: 5, is_active: true, sort_order: 5, created_at: '2026-11-11T22:36:59.954296+00:00' },
    { id: 'a1000000-0000-4000-8000-000000000006', author_name: 'أحمد شعبان', avatar_initials: 'أ', location_line: 'الإسماعيلية', review_text: 'بتفرد الشعر كويس ومن غير ما يتحرق، والسخونة بتوصل بسرعة. في الأيام اللي الرطوبة فيها عالية محتاجة تمريرة زيادة، بس النتيجة بتعجبني.', product_tag: 'مكواة شعر سوكاني سيراميك 220°C SK-15068', rating: 4, is_active: true, sort_order: 6, created_at: '2026-11-04T22:37:00.627939+00:00' },
    { id: 'a1000000-0000-4000-8000-000000000007', author_name: 'منى عبد العاطي', avatar_initials: 'م', location_line: 'الزقازيق، الشرقية', review_text: 'الخزان الكبير أحسن حاجة فيها، بكوي هدوم الأسبوع كله بمرة واحدة والبخار قوي. بتسخن في دقيقة تقريبًا، بس تقيلة شوية لو هتنقليها من أوضة لأوضة.', product_tag: 'مكواة ملابس بخار ستاند سوكاني 2.9 لتر 6000 وات', rating: 5, is_active: true, sort_order: 7, created_at: '2026-10-24T22:37:01.684201+00:00' },
    { id: 'a1000000-0000-4000-8000-000000000008', author_name: 'يوسف رمضان', avatar_initials: 'ي', location_line: 'أسيوط', review_text: 'بتطحن البن ناعم على مزاجي ومش بتسخنه زي المطحنة القديمة. صوتها هادي بالنسبة لحجمها وسهلة التنضيف بفرشاة صغيرة.', product_tag: 'مطحنة بن سوكاني 500 مل 350 وات SK-04050', rating: 5, is_active: true, sort_order: 8, created_at: '2026-09-30T22:37:02.377575+00:00' }
  ];

  function getLocalFallbackReviews() {
    // Real published reviews, exported from the customer_reviews table so the
    // storefront still shows them when Supabase is unreachable. Kept in sync
    // with the dashboard.
    if (typeof getStoreCustomerReviews === 'function') return getStoreCustomerReviews();
    if (typeof DEFAULT_CUSTOMER_REVIEWS !== 'undefined' && Array.isArray(DEFAULT_CUSTOMER_REVIEWS)) {
      return DEFAULT_CUSTOMER_REVIEWS.map(mapDbReviewToLocal).filter(Boolean);
    }
    return [];
  }

  function getLocalFallbackSettings() {
    if (typeof getStoreSettings === 'function') return getStoreSettings();
    if (typeof DEFAULT_STORE_SETTINGS !== 'undefined' && DEFAULT_STORE_SETTINGS) return { ...DEFAULT_STORE_SETTINGS };
    return {};
  }

  // Listing payload: everything a card / filter needs, without the heavy
  // per-product jsonb blobs (gallery, specs, features, video). findProduct()
  // returns the full row on demand for the product page, quick view and compare.
  const PRODUCT_LIST_COLUMNS = [
    'id', 'model', 'name', 'category', 'category_label', 'wattage', 'capacity',
    'warranty', 'shipping', 'price', 'old_price', 'rating', 'reviews_count',
    'badge', 'in_stock', 'stock_qty', 'image', 'fallback_image', 'short_desc',
    'sort_order', 'updated_at'
  ].join(',');

  // Cleaned inner photos live in the same bucket under clean-gallery/, one
  // 900x900 product-only file per original, named after the hash of the
  // original URL. gallery-clean.js maps each original path to its file;
  // anything not listed keeps its original URL.
  const CLEAN_GALLERY_BUCKET = '/storage/v1/object/public/product-media/clean-gallery/';
  const CLEAN_GALLERY_PREFIX = '/storage/v1/object/public/product-media/';
  const cleanGalleryRaw = (typeof window !== 'undefined' && window.GALLERY_CLEAN_MAP) || null;
  let cleanGalleryLookup = null;
  const duplicateGalleryRaw = (typeof window !== 'undefined' && window.GALLERY_DUPLICATE_MAP) || null;
  let duplicateGalleryLookup = null;
  // The query string is what makes browsers fetch a rebuilt file instead of
  // a cached copy.
  const CLEAN_GALLERY_VERSION = '20261208a';

  function cleanGalleryName(path) {
    if (!cleanGalleryRaw) return null;
    if (!cleanGalleryLookup) {
      cleanGalleryLookup = new Map();
      for (const row of String(cleanGalleryRaw).split('\n')) {
        const at = row.indexOf('=');
        if (at > 0) cleanGalleryLookup.set(row.slice(0, at), row.slice(at + 1));
      }
    }
    return cleanGalleryLookup.get(path) || null;
  }

  function duplicateGalleryName(name) {
    if (!duplicateGalleryRaw || !name) return name;
    if (!duplicateGalleryLookup) {
      duplicateGalleryLookup = new Map();
      for (const row of String(duplicateGalleryRaw).split('\n')) {
        const at = row.indexOf('=');
        if (at > 0) duplicateGalleryLookup.set(row.slice(0, at), row.slice(at + 1));
      }
    }
    return duplicateGalleryLookup.get(name) || name;
  }

  // Product photos are served from a local copy under assets/media/ so the
  // storefront does not depend on the external storage bucket.
  const PRODUCT_MEDIA_PREFIX = '/storage/v1/object/public/product-media/';
  function localMediaUrl(url) {
    if (typeof url !== 'string' || !url) return url;
    const mediaMap = typeof window !== 'undefined' && window.LOCAL_MEDIA_MAP;
    if (!mediaMap) return url;
    const at = url.indexOf(PRODUCT_MEDIA_PREFIX);
    if (at < 0) return url;
    const path = url.slice(at + PRODUCT_MEDIA_PREFIX.length).split(/[?#]/)[0];
    let name = mediaMap[path];
    if (!name) return url;
    // Compacted map: values may be the 8-char hash prefix only; the unique
    // local file keeps "<hash>-<original name>", so rebuild it from the key.
    if (!/[.-]/.test(name)) {
      const base = path.split('/').pop();
      name = `${name}-${base}`;
    }
    const prefix = /\/p\/[^/]*$/.test(location.pathname) ? '../' : '';
    return prefix + 'assets/media/' + name;
  }

  function cleanGalleryUrl(url) {
    if (typeof url !== 'string') return url;
    if (url.includes(CLEAN_GALLERY_BUCKET)) {
      const base = url.split('?')[0];
      const at = base.indexOf(CLEAN_GALLERY_BUCKET) + CLEAN_GALLERY_BUCKET.length;
      const name = duplicateGalleryName(base.slice(at, base.length - '.webp'.length));
      return url.slice(0, base.indexOf(CLEAN_GALLERY_BUCKET)) + CLEAN_GALLERY_BUCKET +
        name + '.webp?v=' + CLEAN_GALLERY_VERSION;
    }
    const at = url.indexOf(CLEAN_GALLERY_PREFIX);
    if (at < 0) return url;
    const name = duplicateGalleryName(cleanGalleryName(url.slice(at + CLEAN_GALLERY_PREFIX.length).split(/[?#]/)[0]));
    if (!name) return url;
    return url.slice(0, at) + CLEAN_GALLERY_BUCKET + name + '.webp?v=' + CLEAN_GALLERY_VERSION;
  }

  // A product's gallery sometimes lists the same photo twice; keep the first.
  function dedupeGallery(urls) {
    const seen = new Set();
    const out = [];
    for (const url of urls) {
      if (typeof url !== 'string' || !url) continue;
      const key = url.split('?')[0];
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(url);
    }
    return out;
  }

  // Map database product row to frontend product format (matching products.js structure)
  // Source copy from the supplier feed sometimes starts with a bare video link
  // and lost its emoji as runs of question marks. Both read as broken text on
  // the product page, so they are cleaned on the way in.
  function leadingVideoUrl(text) {
    const match = String(text || '').match(/^\s*(https?:\/\/\S+)/i);
    return match ? match[1] : null;
  }

  function cleanProductCopy(text) {
    return String(text || '')
      .replace(/^\s*https?:\/\/\S+\s*/i, '')
      .replace(/[?\u200d\ufe0f]{2,}/g, ' ')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }

  function mapDbProductToLocal(dbProd) {
    if (!dbProd) return null;
    // Bust any cached copy of the product photo whenever the product row (and
    // therefore a replaced image) is saved, even if the storage path is reused.
    const mediaVersion = dbProd.updated_at ? encodeURIComponent(String(dbProd.updated_at)) : '';
    const versionMediaUrl = (u) => {
      const url = String(u || '');
      if (!url || !mediaVersion || !/\/storage\/v1\/object\/public\/product-media\//.test(url) || /[?&]v=/.test(url)) return url;
      return url + (url.includes('?') ? '&' : '?') + 'v=' + mediaVersion;
    };
    const isActive = dbProd.is_active !== false;
    return {
      id: dbProd.id,
      active: isActive,
      model: dbProd.model || '',
      name: dbProd.name || '',
      category: dbProd.category || 'kitchen',
      categoryLabel: dbProd.category_label || '',
      wattage: dbProd.wattage || '',
      capacity: dbProd.capacity || '',
      warranty: unifiedWarranty(dbProd.warranty),
      shipping: dbProd.shipping || 'شحن مجاني للطلبات من 1000 ج.م',
      price: Number(dbProd.price) || 0,
      oldPrice: dbProd.old_price ? Number(dbProd.old_price) : null,
      rating: Number(dbProd.rating) || 0,
      reviewsCount: Number(dbProd.reviews_count) || 0,
      badge: dbProd.badge || '',
      // Hidden products are treated as unavailable on the storefront; the stock
      // quantity itself is never exposed to the storefront.
      inStock: isActive && dbProd.in_stock !== false,
      image: localMediaUrl(versionMediaUrl(dbProd.image || '')),
      gallery: dedupeGallery((Array.isArray(dbProd.gallery) && dbProd.gallery.length ? dbProd.gallery : [dbProd.image]).map(localMediaUrl).map(cleanGalleryUrl).map(versionMediaUrl).map(localMediaUrl)),
      detailsLoaded: ['specs', 'features', 'gallery'].some(k => Object.prototype.hasOwnProperty.call(dbProd, k)),
      fallbackImage: dbProd.fallback_image || '',
      shortDesc: cleanProductCopy(dbProd.short_desc),
      specs: withSpecUnits(dbProd.specs, dbProd),
      features: Array.isArray(dbProd.features) ? dbProd.features : [],
      videoUrl: dbProd.video_url || leadingVideoUrl(dbProd.short_desc),
      sortOrder: Number(dbProd.sort_order) || 0
    };
  }

  // Map database category row to frontend category format
  function mapDbCategoryToLocal(dbCat) {
    if (!dbCat) return null;
    return {
      id: dbCat.id,
      name: dbCat.name,
      navTitle: dbCat.nav_title || dbCat.name,
      enName: dbCat.en_name || '',
      subtitle: dbCat.subtitle || '',
      icon: dbCat.icon || 'fa-tag',
      image: dbCat.image || '',
      subItems: Array.isArray(dbCat.sub_items) ? dbCat.sub_items : [],
      sortOrder: Number(dbCat.sort_order) || 0
    };
  }

  // A hero slide linked to a product follows that product: name, model, power,
  // capacity, image and price always come from the live product row, so any edit in
  // the dashboard shows up in the hero without re-saving the slide. A slide whose
  // product was deleted or switched off is dropped altogether.
  function mergeHeroSlideWithProduct(slide, products, settings) {
    if (!slide) return null;
    const fieldMap = (settings && settings.heroPartFields) || {};
    const picked = Array.isArray(fieldMap[String(slide.id)]) ? fieldMap[String(slide.id)].slice(0, 4) : [];
    const withFields = picked.length ? { ...slide, partFields: picked } : slide;
    const catalog = products || [];
    // Product ids arrive uppercase from the database and lowercase from the
    // local fallback list, so match on id or model regardless of case. Slides
    // without a productId still link by model when one matches.
    const linkKey = String(withFields.productId || withFields.model || '').trim().toLowerCase();
    const product = linkKey && catalog.length
      ? (catalog.find(p => String(p.id || '').trim().toLowerCase() === linkKey)
        || catalog.find(p => String(p.model || '').trim().toLowerCase() === linkKey))
      : null;
    if (!product) {
      if (withFields.productId && catalog.length) return null;
      return withFields;
    }
    const price = Number(product.price);
    const productImage = product.image || (Array.isArray(product.gallery) && product.gallery[0]) || '';
    return {
      ...withFields,
      productId: product.id,
      title: product.name || withFields.title,
      subtitle: String(product.shortDesc || '').split('\n')[0] || withFields.subtitle,
      model: product.model || '',
      power: product.wattage || withFields.power || '',
      capacity: product.capacity || withFields.capacity || '',
      price: price > 0 ? price.toLocaleString('en-US') + ' ج.م' : withFields.price,
      image: productImage || withFields.image,
      categoryId: product.category || withFields.categoryId || null
    };
  }

  // Map database hero slide row to frontend hero format
  function mapDbHeroSlideToLocal(dbSlide) {
    if (!dbSlide) return null;
    return {
      id: dbSlide.id,
      num: dbSlide.num,
      tag: dbSlide.tag || '',
      title: dbSlide.title || '',
      subtitle: dbSlide.subtitle || '',
      model: dbSlide.model || '',
      power: dbSlide.power || '',
      capacity: dbSlide.capacity || '',
      price: dbSlide.price || '',
      image: localMediaUrl(dbSlide.image || ''),
      fitMode: dbSlide.fit_mode || 'contain',
      productId: dbSlide.product_id || null,
      categoryId: dbSlide.category_id || null,
      sortOrder: Number(dbSlide.sort_order) || 0
    };
  }

  // Map database review row to frontend review format
  function relDate(iso) {
    if (!iso) return '';
    const then = new Date(iso).getTime();
    if (!then) return '';
    const days = Math.floor((Date.now() - then) / 86400000);
    if (days <= 0) return 'منذ ساعات';
    if (days === 1) return 'منذ يوم';
    if (days === 2) return 'منذ يومين';
    if (days < 11) return `منذ ${days} أيام`;
    if (days < 30) return `منذ ${Math.floor(days / 7)} أسابيع`;
    const months = Math.floor(days / 30);
    return months === 1 ? 'منذ شهر' : months === 2 ? 'منذ شهرين' : `منذ ${months} شهور`;
  }

  function mapDbReviewToLocal(dbRev) {
    if (!dbRev) return null;
    return {
      id: dbRev.id,
      name: dbRev.author_name || '',
      initials: dbRev.avatar_initials || (dbRev.author_name || 'م').trim().charAt(0),
      meta: dbRev.location_line || '',
      date: relDate(dbRev.created_at),
      text: dbRev.review_text || '',
      tag: dbRev.product_tag || '',
      rating: Number(dbRev.rating) || 5,
      active: dbRev.is_active !== false,
      sortOrder: Number(dbRev.sort_order) || 0
    };
  }

  // Map database site_content row to frontend section data
  function mapDbSiteContent(key, value) {
    if (key === 'topbar' && Array.isArray(value)) {
      return value.filter(l => l && l.active !== false).map(l => ({
        text: l.text || '',
        icon: l.icon || 'fa-circle-info'
      }));
    }
    if (key === 'social_links' && Array.isArray(value)) {
      return value.filter(l => l && l.active !== false).map(l => ({
        label: l.label || '',
        url: l.url || '',
        icon: l.icon || 'fa-link'
      }));
    }
    return value || null;
  }

  // Helper to convert DataURL string into a Blob for Supabase Storage upload
  function dataUrlToBlob(dataUrl) {
    const parts = String(dataUrl).split(',');
    if (parts.length !== 2) return null;
    const mimeMatch = parts[0].match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const bstr = atob(parts[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    return new Blob([u8arr], { type: mime });
  }

  const CATALOG_CACHE_KEY = 'diamond_catalog_cache_v2';
  const PRODUCTS_CACHE_KEY = 'diamond_products_cache_v2';
  const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes; the admin panel marks the cache dirty on save
  // Static snapshot written by tools/build-sitemap.mjs at deploy time. Reading
  // it from the CDN keeps a burst of visitors off Supabase entirely.
  const STATIC_CATALOG_URL = 'data/catalog.json';
  // Card-only snapshot (no specs/features/gallery/short_desc) for the homepage.
  // Detail-heavy fields are fetched on demand by findProduct() for quick view
  // and compare, so the home page never downloads the full ~190KB snapshot.
  const STATIC_CATALOG_LITE_URL = 'data/catalog-lite.json';
  const staticCatalogPromises = {};

  function isStaticCatalogAllowed() {
    try {
      const dirtyAt = Number(localStorage.getItem(CATALOG_DIRTY_KEY) || sessionStorage.getItem(CATALOG_DIRTY_KEY) || 0);
      return !dirtyAt;
    } catch (e) {
      return true;
    }
  }

  function isLiteSnapshot(data) {
    return !!(data && data.lite === true);
  }

  function prefersLiteCatalog() {
    try {
      return location.pathname === '/' || /\/index\.html$/i.test(location.pathname);
    } catch (e) {
      return false;
    }
  }

  function loadStaticCatalog(url = STATIC_CATALOG_URL) {
    if (typeof fetch !== 'function' || !isStaticCatalogAllowed()) return Promise.resolve(null);
    if (!staticCatalogPromises[url]) {
      staticCatalogPromises[url] = fetch(url, { cache: 'no-cache' })
        .then(res => (res && res.ok ? res.json() : null))
        .then(data => (data && data.source === 'supabase' && Array.isArray(data.products) && data.products.length ? data : null))
        .catch(() => null)
        .then(data => {
          if (!data) delete staticCatalogPromises[url];
          return data;
        });
    }
    return staticCatalogPromises[url];
  }

  async function loadStaticCatalogForPage() {
    if (prefersLiteCatalog()) {
      const lite = await loadStaticCatalog(STATIC_CATALOG_LITE_URL);
      if (lite) return lite;
    }
    return loadStaticCatalog(STATIC_CATALOG_URL);
  }
  // Set by the admin panel right after a successful save: the cached catalog is
  // stale, so the storefront must refetch from Supabase on its next load.
  // localStorage (shared across all tabs of this origin, unlike sessionStorage)
  // so a save in the admin tab instantly invalidates the storefront tab's cache.
  const CATALOG_DIRTY_KEY = 'diamond_catalog_dirty_at';

  function readCatalogCache(allowStale = false) {
    try {
      const raw = sessionStorage.getItem(CATALOG_CACHE_KEY) || localStorage.getItem(CATALOG_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.ts) return null;
      if (!allowStale) {
        if ((Date.now() - parsed.ts) > CATALOG_CACHE_TTL_MS) return null;
        const dirtyAt = Number(localStorage.getItem(CATALOG_DIRTY_KEY) || sessionStorage.getItem(CATALOG_DIRTY_KEY) || 0);
        if (dirtyAt && dirtyAt > parsed.ts) return null; // admin saved after this cache was written
      }
      return parsed.data && parsed.data.source === 'supabase' ? parsed.data : null;
    } catch (e) {
      return null;
    }
  }

  function writeCatalogCache(data) {
    try {
      const payload = JSON.stringify({ ts: Date.now(), data });
      sessionStorage.setItem(CATALOG_CACHE_KEY, payload);
      // Share the catalog with other tabs and with the next visit, so a shopper
      // hopping home > category > product does not refetch ~230KB every time.
      try { localStorage.setItem(CATALOG_CACHE_KEY, payload); } catch (e) { /* quota */ }
      // Fresh data just arrived from Supabase: clear the dirty marker.
      localStorage.removeItem(CATALOG_DIRTY_KEY);
      sessionStorage.removeItem(CATALOG_DIRTY_KEY);
    } catch (e) {
      // Storage full or unavailable: caching is best-effort only
    }
  }

  // Product list cache: the storefront list is ~230KB, so remember it for the
  // same short TTL as the catalog. Shared through localStorage because the
  // shopper moves between index/category/product in separate navigations.
  function readProductsCache(allowStale = false) {
    try {
      const raw = localStorage.getItem(PRODUCTS_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.ts || !Array.isArray(parsed.products)) return null;
      if (!allowStale) {
        if ((Date.now() - parsed.ts) > CATALOG_CACHE_TTL_MS) return null;
        const dirtyAt = Number(localStorage.getItem(CATALOG_DIRTY_KEY) || sessionStorage.getItem(CATALOG_DIRTY_KEY) || 0);
        if (dirtyAt && dirtyAt > parsed.ts) return null;
      }
      return parsed.products;
    } catch (e) {
      return null;
    }
  }

  function writeProductsCache(products) {
    try {
      localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify({ ts: Date.now(), products }));
    } catch (e) {
      // best-effort only
    }
  }

  function applyStaticHeroSpecs(catalog, products, wanted) {
    const heroSpecs = catalog && catalog.heroSpecs && typeof catalog.heroSpecs === 'object' ? catalog.heroSpecs : null;
    if (!heroSpecs || !wanted.length) return;
    const byId = new Map(Object.entries(heroSpecs).map(([k, v]) => [String(k).toLowerCase(), v]));
    products.forEach(prod => {
      const specs = byId.get(String(prod.id).toLowerCase());
      if (specs && typeof specs === 'object') prod.specs = specs;
    });
  }

  async function ensureSpecs(products, wanted) {
    const missing = wanted.filter(id => {
      const prod = products.find(p => String(p.id).toLowerCase() === String(id).toLowerCase());
      return !prod || !prod.specs || typeof prod.specs !== 'object';
    });
    if (!missing.length) return;
    const client = await ensureClient();
    if (client) await mergeSpecs(client, products, missing);
  }

  async function mergeSpecs(client, products, wanted) {
    try {
      const candidates = [...new Set(wanted.flatMap(id => [id, id.toUpperCase(), id.toLowerCase()]))];
      const timeout = new Promise(resolve => setTimeout(() => resolve({ data: null, error: new Error('specs timeout') }), 1500));
      const specRes = await Promise.race([client.from('products').select('id,specs').in('id', candidates), timeout]);
      if (!specRes || specRes.error || !Array.isArray(specRes.data)) return;
      const byId = new Map(specRes.data.map(row => [String(row.id).toLowerCase(), row.specs]));
      products.forEach(prod => {
        const specs = byId.get(String(prod.id).toLowerCase());
        if (specs && typeof specs === 'object') prod.specs = specs;
      });
    } catch (e) {
      // specs are optional decoration
    }
  }

  const StoreData = {
    isConfigured: hasSupabaseConfig,
    getClient,
    ensureClient,

    // Shell payload only — hero, nav, settings, reviews and editable copy.
    // Small, fast queries so the page can paint before the catalog lands.
    async loadShell() {
      const localShell = () => ({
        source: 'local_fallback',
        categories: getLocalFallbackCategories(),
        heroSlides: getLocalFallbackHeroSlides(),
        settings: getLocalFallbackSettings(),
        reviews: getLocalFallbackReviews(),
        siteContent: {}
      });
      if (!hasSupabaseConfig()) return localShell();

      const staticData = await loadStaticCatalogForPage();
      if (staticData && staticData.shell) {
        const shell = staticData.shell;
        const catRows = Array.isArray(shell.categories) ? shell.categories : [];
        const heroRows = Array.isArray(shell.heroSlides) ? shell.heroSlides : [];
        if (catRows.length && heroRows.length) {
          const defaultSettings = getLocalFallbackSettings();
          const settings = (shell.settingsRow && typeof shell.settingsRow.data === 'object')
            ? { ...defaultSettings, ...shell.settingsRow.data }
            : defaultSettings;
          const siteContent = {};
          if (Array.isArray(shell.siteContent)) {
            shell.siteContent.forEach(row => {
              siteContent[row.key] = mapDbSiteContent(row.key, row.value);
            });
          }
          const heroSlides = heroRows.map(mapDbHeroSlideToLocal).filter(Boolean);
          return {
            source: 'supabase',
            categories: catRows.map(mapDbCategoryToLocal),
            settings,
            reviews: Array.isArray(shell.reviews) ? shell.reviews.map(mapDbReviewToLocal) : getLocalFallbackReviews(),
            siteContent,
            heroSlides: heroSlides.map(slide => mergeHeroSlideWithProduct(slide, [], settings)),
            fromStaticCatalog: true
          };
        }
      }

      const client = await ensureClient();
      if (!client) return localShell();
      const stale = readCatalogCache(true);

      try {
        const [catRes, heroRes, setRes, revRes, contentRes] = await Promise.all([
          client.from('categories').select('*').eq('is_active', true).order('sort_order', { ascending: true }),
          client.from('hero_slides').select('*').eq('is_active', true).order('sort_order', { ascending: true }),
          client.from('store_settings').select('data').eq('id', 'default').maybeSingle(),
          client.from('customer_reviews').select('*').eq('is_active', true).order('sort_order', { ascending: true }),
          client.from('site_content').select('key, value')
        ]);

        const hasDbCategories = !catRes.error && Array.isArray(catRes.data) && catRes.data.length > 0;
        const categories = hasDbCategories
          ? catRes.data.map(mapDbCategoryToLocal)
          : (stale && Array.isArray(stale.categories) && stale.categories.length ? stale.categories : getLocalFallbackCategories());

        const hasDbHero = !heroRes.error && Array.isArray(heroRes.data) && heroRes.data.length > 0;
        const heroSlides = hasDbHero
          ? heroRes.data.map(mapDbHeroSlideToLocal).filter(Boolean)
          : (stale && Array.isArray(stale.heroSlides) && stale.heroSlides.length ? stale.heroSlides : getLocalFallbackHeroSlides());

        const defaultSettings = getLocalFallbackSettings();
        const settings = (!setRes.error && setRes.data && typeof setRes.data.data === 'object')
          ? { ...defaultSettings, ...setRes.data.data }
          : (stale && stale.settings ? { ...defaultSettings, ...stale.settings } : defaultSettings);

        const reviews = (!revRes.error && Array.isArray(revRes.data))
          ? revRes.data.map(mapDbReviewToLocal)
          : (stale && Array.isArray(stale.reviews) ? stale.reviews : getLocalFallbackReviews());

        const siteContent = {};
        if (!contentRes.error && Array.isArray(contentRes.data)) {
          contentRes.data.forEach(row => {
            siteContent[row.key] = mapDbSiteContent(row.key, row.value);
          });
        } else if (stale && stale.siteContent && typeof stale.siteContent === 'object') {
          Object.assign(siteContent, stale.siteContent);
        }

        return {
          source: 'supabase', categories, settings, reviews, siteContent,
          // The dashboard's picked explanation arrows ride on the slide from the
          // first paint, before the product list arrives.
          heroSlides: heroSlides.map(slide => mergeHeroSlideWithProduct(slide, [], settings))
        };
      } catch (err) {
        if (stale) {
          const settings = { ...getLocalFallbackSettings(), ...(stale.settings || {}) };
          return {
            source: 'supabase',
            fromStaleCache: true,
            categories: stale.categories || getLocalFallbackCategories(),
            settings,
            reviews: Array.isArray(stale.reviews) ? stale.reviews : [],
            siteContent: stale.siteContent || {},
            heroSlides: (stale.heroSlides && stale.heroSlides.length ? stale.heroSlides : getLocalFallbackHeroSlides())
              .map(slide => mergeHeroSlideWithProduct(slide, [], settings))
          };
        }
        console.warn('[Diamond StoreData] Shell fetch failed, using local fallback:', err);
        return localShell();
      }
    },

    // Product list only, on the slim column set above. specIds pulls the
    // technical table for just those products (the hero's linked slides), so
    // the dashboard's picked arrows can be read without sending every specs
    // blob to the browser.
    async loadProducts({ specIds = [] } = {}) {
      if (!hasSupabaseConfig()) return { source: 'local_fallback', products: getLocalFallbackProducts() };

      const wanted = [...new Set(specIds.filter(Boolean).map(String))];

      const cached = readProductsCache();
      if (cached) {
        const cachedProducts = cached.map(p => ({ ...p }));
        if (wanted.length) await ensureSpecs(cachedProducts, wanted);
        window.DIAMOND_DB_PRODUCTS = cachedProducts;
        return { source: 'supabase', products: cachedProducts };
      }

      const staticData = await loadStaticCatalogForPage();
      if (staticData) {
        const products = staticData.products.map(mapDbProductToLocal);
        if (wanted.length) {
          applyStaticHeroSpecs(staticData, products, wanted);
          await ensureSpecs(products, wanted);
        }
        window.DIAMOND_DB_PRODUCTS = products;
        // Never let the card-only homepage snapshot overwrite the shared
        // products cache read by product and category pages.
        if (!isLiteSnapshot(staticData)) writeProductsCache(products);
        return { source: 'supabase', products, fromStaticCatalog: true };
      }

      const client = await ensureClient();
      if (!client) {
        const stale = readProductsCache(true);
        if (stale && stale.length) {
          window.DIAMOND_DB_PRODUCTS = stale;
          return { source: 'supabase', products: stale, fromStaleCache: true };
        }
        return { source: 'local_fallback', products: getLocalFallbackProducts() };
      }

      try {
        const query = client
          .from('products')
          .select(PRODUCT_LIST_COLUMNS)
          .eq('is_active', true)
          .order('sort_order', { ascending: true });
        const timeout = new Promise((_, reject) => {
          setTimeout(() => reject(new Error('products fetch timeout')), 10000);
        });
        timeout.catch(() => {});
        const { data, error } = await Promise.race([query, timeout]);

        const hasDbProducts = !error && Array.isArray(data) && data.length > 0;
        if (!hasDbProducts) {
          const stale = readProductsCache(true);
          if (stale && stale.length) {
            const staleProducts = stale.map(p => ({ ...p }));
            if (wanted.length) await mergeSpecs(client, staleProducts, wanted);
            window.DIAMOND_DB_PRODUCTS = staleProducts;
            return { source: 'supabase', products: staleProducts, fromStaleCache: true };
          }
        }
        const products = hasDbProducts ? data.map(mapDbProductToLocal) : getLocalFallbackProducts();

        if (hasDbProducts && wanted.length) await mergeSpecs(client, products, wanted);

        if (hasDbProducts) {
          window.DIAMOND_DB_PRODUCTS = products;
          writeProductsCache(products);
        }
        return { source: hasDbProducts ? 'supabase' : 'local_fallback', products };
      } catch (err) {
        const stale = readProductsCache(true);
        if (stale && stale.length) {
          const staleProducts = stale.map(p => ({ ...p }));
          if (wanted.length) await mergeSpecs(client, staleProducts, wanted);
          window.DIAMOND_DB_PRODUCTS = staleProducts;
          return { source: 'supabase', products: staleProducts, fromStaleCache: true };
        }
        console.warn('[Diamond StoreData] Product list fetch failed, using local fallback:', err);
        return { source: 'local_fallback', products: getLocalFallbackProducts() };
      }
    },

    // Hero slides can leave price/model blank and borrow them from the linked
    // product, which is only known once the catalog has arrived.
    mergeHeroSlides(slides, products, settings) {
      // Hidden products (is_active=false) never feed hero slides.
      const visibleProducts = (products || []).filter(p => p && p.active !== false);
      return (slides || []).map(slide => mergeHeroSlideWithProduct(slide, visibleProducts, settings)).filter(Boolean);
    },

    // Fetch store catalog from Supabase with fallback to local defaults.
    // Served from a 5-minute sessionStorage cache when fresh to avoid
    // re-querying Supabase on every page visit.
    async loadCatalog({ skipCache = false } = {}) {
      if (!skipCache) {
        const cached = readCatalogCache();
        if (cached) return { ...cached, fromCache: true };
      }

      const client = await ensureClient();
      if (!client) {
        return {
          source: 'local_fallback',
          products: getLocalFallbackProducts(),
          categories: getLocalFallbackCategories(),
          heroSlides: getLocalFallbackHeroSlides(),
          settings: getLocalFallbackSettings(),
          reviews: [],
          siteContent: {}
        };
      }

      const stale = readCatalogCache(true);
      try {
        const queries = Promise.all([
          client.from('products').select('*').eq('is_active', true).order('sort_order', { ascending: true }),
          client.from('categories').select('*').eq('is_active', true).order('sort_order', { ascending: true }),
          client.from('hero_slides').select('*').eq('is_active', true).order('sort_order', { ascending: true }),
          client.from('store_settings').select('data').eq('id', 'default').maybeSingle(),
          client.from('customer_reviews').select('*').eq('is_active', true).order('sort_order', { ascending: true }),
          client.from('site_content').select('key, value')
        ]);
        // Never leave the storefront stuck on its loading skeleton: if Supabase
        // is unreachable or slow, fall back to the last real catalog after 8s.
        queries.catch(() => {});
        const timeout = new Promise((_, reject) => {
          setTimeout(() => reject(new Error('catalog fetch timeout')), 8000);
        });
        timeout.catch(() => {});
        const [prodRes, catRes, heroRes, setRes, revRes, contentRes] = await Promise.race([queries, timeout]);

        const hasDbProducts = !prodRes.error && Array.isArray(prodRes.data) && prodRes.data.length > 0;
        const products = hasDbProducts
          ? prodRes.data.map(mapDbProductToLocal)
          : (stale && Array.isArray(stale.products) && stale.products.length ? stale.products : getLocalFallbackProducts());

        // Expose the fresh Supabase products so getStoreProducts() (products.js)
        // prefers them over any stale localStorage copy on this visitor's browser.
        if (hasDbProducts) window.DIAMOND_DB_PRODUCTS = products;
        else if (stale && Array.isArray(stale.products) && stale.products.length) window.DIAMOND_DB_PRODUCTS = stale.products;

        const hasDbCategories = !catRes.error && Array.isArray(catRes.data) && catRes.data.length > 0;
        const categories = hasDbCategories
          ? catRes.data.map(mapDbCategoryToLocal)
          : (stale && Array.isArray(stale.categories) && stale.categories.length ? stale.categories : getLocalFallbackCategories());

        const defaultSettings = getLocalFallbackSettings();
        const settings = (!setRes.error && setRes.data && typeof setRes.data.data === 'object')
          ? { ...defaultSettings, ...setRes.data.data }
          : (stale && stale.settings ? { ...defaultSettings, ...stale.settings } : defaultSettings);

        const hasDbHero = !heroRes.error && Array.isArray(heroRes.data) && heroRes.data.length > 0;
        const heroSlides = hasDbHero
          ? heroRes.data
              .map(mapDbHeroSlideToLocal)
              .map(slide => mergeHeroSlideWithProduct(slide, products, settings))
              .filter(Boolean)
          : (stale && Array.isArray(stale.heroSlides) && stale.heroSlides.length ? stale.heroSlides : getLocalFallbackHeroSlides());

        // Editable homepage content (admin-managed)
        const reviews = (!revRes.error && Array.isArray(revRes.data))
          ? revRes.data.map(mapDbReviewToLocal)
          : (stale && Array.isArray(stale.reviews) ? stale.reviews : getLocalFallbackReviews());

        const siteContentRaw = {};
        if (!contentRes.error && Array.isArray(contentRes.data)) {
          contentRes.data.forEach(row => { siteContentRaw[row.key] = mapDbSiteContent(row.key, row.value); });
        } else if (stale && stale.siteContent && typeof stale.siteContent === 'object') {
          Object.assign(siteContentRaw, stale.siteContent);
        }

        const catalog = {
          source: 'supabase',
          products,
          categories,
          heroSlides,
          settings,
          reviews,
          siteContent: siteContentRaw
        };
        if (hasDbProducts) writeCatalogCache(catalog);
        return catalog;
      } catch (err) {
        if (stale) {
          if (Array.isArray(stale.products) && stale.products.length) window.DIAMOND_DB_PRODUCTS = stale.products;
          return { ...stale, source: 'supabase', fromStaleCache: true };
        }
        console.warn('[Diamond StoreData] Supabase catalog fetch failed, using local fallback:', err);
        return {
          source: 'local_fallback',
          products: getLocalFallbackProducts(),
          categories: getLocalFallbackCategories(),
          heroSlides: getLocalFallbackHeroSlides(),
          settings: getLocalFallbackSettings(),
          reviews: [],
          siteContent: {}
        };
      }
    },

    // Resolve a single product by id or model, including products that are
    // hidden from the catalog, so old/bookmarked deep links still open.
    async findProduct(key) {
      const raw = String(key || '').trim();
      const client = await ensureClient();
      if (!raw || !client) return null;
      try {
        const { data, error } = await client
          .from('products')
          .select('*')
          .or(`id.eq.${raw},model.eq.${raw}`)
          .limit(1);
        if (error || !Array.isArray(data) || !data.length) {
          // Hidden products are not readable through RLS, so ask the narrow
          // lookup function for that exact id/model instead.
          const { data: viaRpc, error: rpcError } = await client.rpc('product_by_link', { p_key: raw });
          if (rpcError || !viaRpc || !viaRpc.length) return null;
          const rpcMapped = mapDbProductToLocal(viaRpc[0]);
          if (rpcMapped && viaRpc[0].is_active === false) rpcMapped.inStock = false;
          return rpcMapped;
        }
        const mapped = mapDbProductToLocal(data[0]);
        if (mapped && data[0].is_active === false) mapped.inStock = false;
        return mapped;
      } catch (err) {
        console.warn('[Diamond StoreData] findProduct failed:', err);
        return null;
      }
    },

    // Server-side price quotation RPC
    async quoteCart({ items, coupon = null, bundleIds = null }) {
      const client = await ensureClient();
      if (!client) {
        return { success: false, reason: 'unconfigured' };
      }

      try {
        const payload = {
          p_items: items.map(it => ({ id: it.id, qty: Number(it.qty) || 1 })),
          p_coupon: coupon ? String(coupon).trim() : null,
          p_bundle_ids: Array.isArray(bundleIds) && bundleIds.length ? bundleIds : null
        };

        const { data, error } = await client.rpc('quote_cart', payload);
        if (error) throw error;
        return { success: true, quote: data };
      } catch (err) {
        console.warn('[Diamond StoreData] quote_cart RPC error:', err);
        return { success: false, error: err.message || 'خطأ في حساب الأسعار من السيرفر' };
      }
    },

    // Server-side safe order creation RPC
    async createOrder({ customer, items, coupon = null, bundleIds = null }) {
      const client = await ensureClient();
      if (!client) {
        return { success: false, reason: 'unconfigured' };
      }

      try {
        const payload = {
          p_customer: customer,
          p_items: items.map(it => ({ id: it.id, qty: Number(it.qty) || 1 })),
          p_coupon: coupon ? String(coupon).trim() : null,
          p_bundle_ids: Array.isArray(bundleIds) && bundleIds.length ? bundleIds : null
        };

        const { data, error } = await client.rpc('create_order', payload);
        if (error) throw error;
        return { success: true, result: data };
      } catch (err) {
        console.error('[Diamond StoreData] create_order RPC error:', err);
        return { success: false, error: err.message || 'تعذر تسجيل الطلب على السيرفر' };
      }
    },

    // Upload of customer payment proof screenshot (accepts File, Blob, or DataURL string)
    async uploadPaymentProof(fileOrDataUrl) {
      const client = await ensureClient();
      if (!client || !fileOrDataUrl) return null;

      try {
        let uploadBlob = fileOrDataUrl;
        let ext = 'jpg';
        let contentType = 'image/jpeg';

        if (typeof fileOrDataUrl === 'string' && fileOrDataUrl.startsWith('data:')) {
          uploadBlob = dataUrlToBlob(fileOrDataUrl);
          if (!uploadBlob) return null;
          contentType = uploadBlob.type || 'image/jpeg';
          ext = contentType.split('/')[1] || 'jpg';
          if (ext === 'jpeg') ext = 'jpg';
        } else if (fileOrDataUrl.name) {
          ext = fileOrDataUrl.name.split('.').pop().toLowerCase() || 'jpg';
          contentType = fileOrDataUrl.type || 'image/jpeg';
        }

        const fileName = `proof-${Date.now()}-${Math.random().toString(36).substring(2, 9)}.${ext}`;
        const filePath = `receipts/${fileName}`;

        const { data, error } = await client.storage
          .from('payment-proofs')
          .upload(filePath, uploadBlob, {
            contentType,
            cacheControl: '3600',
            upsert: false
          });

        if (error) throw error;
        return data?.path || filePath;
      } catch (err) {
        console.warn('[Diamond StoreData] Payment proof upload error:', err);
        return null;
      }
    }
  };

  window.DiamondStoreData = StoreData;
})();
