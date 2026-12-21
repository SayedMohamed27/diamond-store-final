// ============================================================================
// DIAMOND STORE - SOKANY OFFICIAL CATALOG, CMS SETTINGS & SMART ARABIC SEARCH
// ============================================================================

const DEFAULT_STORE_SETTINGS = {
  storeName: 'Diamond Store',
  tagline: 'أجهزة SOKANY المنزلية الحديثة',
  whatsappNumber: '201095688105',
  warrantyText: 'ضمان معتمد رسمي من شركة المغربي لمدة سنة',
  shippingText: 'شحن مجاني للطلبات من 1000 ج.م وحسب المحافظة للأقل',
  topBarText1: 'شحن مجاني للطلبات من 1000 ج.م — والتوصيل لجميع المحافظات خلال 24 - 48 ساعة',
  topBarText2: 'ضمان معتمد رسمي من شركة المغربي لمدة سنة على جميع الأجهزة',
  topBarText3: 'خصم إضافي 10% باستخدام كود: DIAMOND10 — الدفع عند الاستلام',
  bundleEnabled: true,
  bundleKicker: 'باكدج العروسة والتوفير الذكي',
  bundleTitle: 'جهّزي مطبخك بأقوى باكدج عروسة بخصم يصل إلى 25% فوري',
  bundleSubtitle: 'اختاري الأجهزة التي ترغبين بها من القائمة ليتم احتساب خصم باكدج العروسة تلقائياً مع شحن مجاني وضمان معتمد رسمي من شركة المغربي لمدة سنة',
  bundleTier2: 10,
  bundleTier3: 18,
  bundleTier4: 25,
  bundleCustomFixedPrice: 0,
  bundleProductIds: ['sk-10085', 'sk-b907', 'sk-999n', 'sk-10071', 'sk-7027n', 'sk-4007', 'sk-09122'],
  bundleDefaultSelectedIds: ['sk-10085', 'sk-b907', 'sk-999n', 'sk-09122'],
  instapayLink: 'https://ipn.eg/S/diamondstore/instapay/0000',
  instapayNumber: '01000000000',
  instapayHandle: 'diamondstore@instapay',
  instapayAccountName: 'Diamond Store',
  instapayQrImage: '',
  vodafoneCashNumber: '01000000000',
  paymentInstructions: 'بعد إتمام التحويل عبر إنستا باي أو المحفظة، يرجى أخذ لقطة شاشة (اسكرين شوت Screenshot) لإيصال التحويل وإرفاقها مع الطلب أو إرسالها مباشرة مع رسالة تأكيد الأوردر على واتساب ليتم شحن طلبك فوراً.',
  rateLimitEnabled: true,
  rateLimitMaxOrders: 3,
  rateLimitWindowMinutes: 10,
  freeShippingThreshold: 1000,
  governorateShipping: {
    'القاهرة': 40, 'الجيزة': 40, 'القليوبية': 45, 'الإسكندرية': 50,
    'الدقهلية': 55, 'الشرقية': 55, 'الغربية': 55, 'المنوفية': 55,
    'البحيرة': 60, 'كفر الشيخ': 60, 'دمياط': 60, 'بورسعيد': 60,
    'الإسماعيلية': 60, 'السويس': 60, 'الفيوم': 65, 'بني سويف': 65,
    'المنيا': 75, 'أسيوط': 80, 'سوهاج': 85, 'قنا': 90,
    'الأقصر': 95, 'أسوان': 100, 'البحر الأحمر': 120, 'مطروح': 100,
    'الوادي الجديد': 120, 'شمال سيناء': 120, 'جنوب سيناء': 130
  }
};

const DEFAULT_CATEGORIES = [
  {
    id: 'kitchen',
    name: 'أجهزة المطبخ',
    navTitle: 'أجهزة المطبخ',
    enName: 'Kitchen Appliances',
    subtitle: 'خلاطات، كبات، عجانات، قلايات هوائية، ساندوتش ميكر، أفران وماكينات قهوة',
    icon: 'fa-blender',
    image: 'assets/products/blender-cutout.webp',
    subItems: [
      { label: 'خلاطات كهربائية احترافية', cat: 'kitchen', query: 'خلاط', icon: 'fa-blender' },
      { label: 'كبات ومفارم لحوم', cat: 'kitchen', query: 'كبة', icon: 'fa-utensils' },
      { label: 'عجانات استانلس ثقيلة', cat: 'kitchen', query: 'عجان', icon: 'fa-bowl-food' },
      { label: 'قلايات هوائية ديجيتال', cat: 'kitchen', query: 'قلاية', icon: 'fa-fire-burner' },
      { label: 'ساندوتش ميكر وجريل ووافل', cat: 'kitchen', query: 'ساندوتش', icon: 'fa-bread-slice' },
      { label: 'أفران كهربائية ومايكروويف', cat: 'kitchen', query: 'فرن', icon: 'fa-temperature-high' },
      { label: 'ماكينات القهوة والغلايات', cat: 'kitchen', query: 'قهوة', icon: 'fa-mug-hot' },
      { label: 'عرض كل أجهزة المطبخ', cat: 'kitchen', query: '', icon: 'fa-border-all' }
    ]
  },
  {
    id: 'home',
    name: 'الأجهزة المنزلية',
    navTitle: 'الأجهزة المنزلية',
    enName: 'Home Appliances',
    subtitle: 'مكاوي بخار سيراميك وعمودية ومكانس كهربائية وأجهزة المنزل',
    icon: 'fa-shirt',
    image: 'assets/products/home.webp',
    subItems: [
      { label: 'مكاوي بخار سيراميك وعمودية', cat: 'home', query: 'مكواة', icon: 'fa-shirt' },
      { label: 'مكانس كهربائية برميلية وعصا', cat: 'home', query: 'مكنسة', icon: 'fa-broom' },
      { label: 'عرض كل الأجهزة المنزلية', cat: 'home', query: '', icon: 'fa-border-all' }
    ]
  },
  {
    id: 'care',
    name: 'العناية الشخصية',
    navTitle: 'العناية الشخصية',
    enName: 'Personal Care',
    subtitle: 'مكاوي شعر سيراميك، مجففات شعر، استايلر وأجهزة العناية الشخصية',
    icon: 'fa-wand-magic-sparkles',
    image: 'assets/products/care.webp',
    subItems: [
      { label: 'مكواة شعر سيراميك وبيبي ليس', cat: 'care', query: 'مكواة', icon: 'fa-wand-magic-sparkles' },
      { label: 'سشوار ومجففات شعر احترافية', cat: 'care', query: 'مجفف', icon: 'fa-wind' },
      { label: 'فرشاة شعر حرارية ومصففات', cat: 'care', query: 'فرشاة', icon: 'fa-spa' },
      { label: 'عرض كل أجهزة العناية الشخصية', cat: 'care', query: '', icon: 'fa-border-all' }
    ]
  },
  {
    id: 'contact',
    name: 'قسم اتصل بنا',
    navTitle: 'قسم اتصل بنا',
    enName: 'Contact Us',
    subtitle: 'تواصل مباشر مع خدمة عملاء Diamond Store عبر واتساب ومراكز الصيانة',
    icon: 'fa-headset',
    image: 'assets/logo.webp',
    subItems: [
      { label: 'تواصل مباشر عبر واتساب', cat: 'contact', query: 'whatsapp', icon: 'fa-comment-dots' },
      { label: 'طلب استبدال أو استرجاع (14 يوم)', cat: 'contact', query: 'refund', icon: 'fa-rotate-left' },
      { label: 'عناوين مراكز صيانة سوكاني المعتمدة', cat: 'contact', query: 'service', icon: 'fa-screwdriver-wrench' },
      { label: 'أرقام ومواعيد خدمة العملاء', cat: 'contact', query: 'info', icon: 'fa-phone-volume' }
    ]
  }
];

const KITCHEN_SUB_CATEGORY_IDS = ['kitchen', 'sandwich', 'airfryer', 'oven', 'blender', 'coffee'];

function doesProductMatchCategory(prod, catId) {
  if (!prod) return false;
  if (!catId || catId === 'all') return true;
  if (catId === 'contact') return false;
  const pCat = String(prod.category || '').toLowerCase();
  const target = String(catId || '').toLowerCase();
  if (target === 'kitchen') {
    return KITCHEN_SUB_CATEGORY_IDS.includes(pCat);
  }
  if (KITCHEN_SUB_CATEGORY_IDS.includes(target) && pCat === 'kitchen') {
    const keywordMap = {
      sandwich: 'ساندوتش جريل وافل بانيني',
      airfryer: 'قلايه هوائيه ايرفراير',
      oven: 'فرن مايكروويف شوايه',
      blender: 'خلاط كبه عجان هاند بليندر مضرب مفرمه',
      coffee: 'قهوه اسبريسو غلايه كاتل كنكه'
    };
    const kw = keywordMap[target] || '';
    const text = normalizeArabicText(`${prod.name || ''} ${prod.categoryLabel || ''} ${prod.subCategory || ''}`);
    return kw.split(' ').some(w => w && text.includes(w));
  }
  return pCat === target;
}

const DEFAULT_HERO_SLIDES = [
  {
    num: '01',
    tag: 'SOKANY FLAGSHIP SERIES • DIGITAL AIR FRYER',
    title: 'قلاية سوكاني الديجيتال الهوائية 360° موديل SK-10085',
    subtitle: 'تصميم عصري بشاشة لمس ديجيتال LED بـ 10 برامج طهي، قدرة 2200 وات، وحلة عائلية غير لاصقة سعة 7.5 لتر لطهي صحي بدون زيت.',
    model: 'SK-10085',
    power: '2200W',
    capacity: '7.5 Liters',
    price: '3,850 ج.م',
    image: 'assets/products/airfryer-cutout.webp',
    fitMode: 'contain',
    productId: 'sk-10085',
    categoryId: 'airfryer'
  },
  {
    num: '02',
    tag: 'SOKANY 7×1 MULTI-MAKER • GRANITE SERIES',
    title: 'ساندوتش ميكر وجريل ووافل سوكاني 7×1 الأصلي SK-B907',
    subtitle: 'جهاز متكامل بـ 7 أطقم ألواح تيفال غير لاصقة قابلة للفك والغسيل لتحضير الساندوتش، البانيني، الوافل، الدونات، والمعمول بسهولة.',
    model: 'SK-B907',
    power: '750W - 1400W',
    capacity: '7 غيارات تيفال',
    price: '2,150 ج.م',
    image: 'assets/products/sandwich-cutout.webp',
    fitMode: 'contain',
    productId: 'sk-b907',
    categoryId: 'sandwich'
  },
  {
    num: '03',
    tag: 'SOKANY HEAVY DUTY • TURBO BLENDER PRO',
    title: 'خلاط سوكاني العملاق ومحضرة الطعام SK-999N',
    subtitle: 'قوة جبارة 6000 وات لجرش الثلج والسموذي وفرم اللحوم بشفرات تيتانيوم سداسية وتروس معدنية فائقة التحمل.',
    model: 'SK-999N',
    power: '6000W',
    capacity: '2.5L + Chopper',
    price: '2,150 ج.م',
    image: 'assets/products/blender-cutout.webp',
    fitMode: 'contain',
    productId: 'sk-999n',
    categoryId: 'blender'
  },
  {
    num: '04',
    tag: 'SOKANY CONVECTION & ROTISSERIE • DIGITAL OVEN',
    title: 'فرن سوكاني الديجيتال بالشواية الدوارة والمروحة SK-10071',
    subtitle: 'تسوية احترافية للمشويات والمخبوزات مع شواية دوارة 360°، شاشة تحكم رقمية، مروحة توزيع حراري، وباب زجاجي مزدوج مضيء.',
    model: 'SK-10071',
    power: '3000W',
    capacity: 'Convection Pro',
    price: '3,890 ج.م',
    image: 'assets/products/oven-cutout.webp',
    fitMode: 'contain',
    productId: 'sk-10071',
    categoryId: 'oven'
  },
  {
    num: '05',
    tag: 'SOKANY PLANETARY MIXING • STAND MIXER PRO',
    title: 'عجان سوكاني الاحترافي استانلس 8 لتر موديل SK-05022',
    subtitle: 'نظام خفق وعجن كوكبي بـ 6 سرعات وموتور نحاسي قوي 2000 وات مع وعاء استانلس 304 و3 مضارب للعجن والخفق.',
    model: 'SK-05022',
    power: '2000W',
    capacity: '8L Stainless',
    price: '4,490 ج.م',
    image: 'assets/products/mixer-cutout.webp',
    fitMode: 'contain',
    productId: 'sk-05022',
    categoryId: 'blender'
  }
];

// ============================================================================
// SMART ARABIC & ENGLISH NORMALIZATION + SUBSTRING SEARCH ENGINE
// Handles ة/ه, أ/إ/آ/ا, ى/ي, ؤ/و, ئ/ي, diacritics, and any-position word tokens
// ============================================================================
function normalizeArabicText(text) {
  if (!text) return '';
  return String(text)
    .toLowerCase()
    // Remove Arabic diacritics (Tashkeel) and Tatweel
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    // Normalize Alef variants (أ, إ, آ, ٱ -> ا)
    .replace(/[أإآٱ]/g, 'ا')
    // Normalize Teh Marbuta to Heh (ة -> ه) so قلاية == قلايه
    .replace(/ة/g, 'ه')
    // Normalize Alef Maksura to Yeh (ى -> ي)
    .replace(/ى/g, 'ي')
    // Normalize Hamza on Waw/Yeh
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    // Normalize "7x1" / "7×1" dimension separators (only between digits, so English words with "x" still work)
    .replace(/(\d)\s*[x×]\s*(\d)/g, '$1 $2')
    // Normalize punctuation/hyphens into spaces
    .replace(/[-_×/\\.,()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stemArabicApplianceToken(token) {
  if (!token) return token;
  const map = {
    'خلاطات': 'خلاط',
    'الخلاطات': 'خلاط',
    'عجانات': 'عجان',
    'العجانات': 'عجان',
    'كبات': 'كبه',
    'الكبات': 'كبه',
    'مفارم': 'فرم',
    'المفارم': 'فرم',
    'قلايات': 'قلايه',
    'القلايات': 'قلايه',
    'افران': 'فرن',
    'الافران': 'فرن',
    'شوايات': 'شوايه',
    'الشوايات': 'شوايه',
    'غلايات': 'غلايه',
    'الغلايات': 'غلايه',
    'ماكينات': 'ماكينه',
    'الماكينات': 'ماكينه',
    'مكاوي': 'مكواه',
    'المكاوي': 'مكواه',
    'مكانس': 'مكنسه',
    'المكانس': 'مكنسه',
    'مجففات': 'مجفف',
    'المجففات': 'مجفف',
    'سشوارات': 'سشوار',
    'مصففات': 'مصفف',
    'ساندوتشات': 'ساندوتش',
    'دفايات': 'دفايه'
  };
  return map[token] || token;
}

function smartProductSearchMatch(product, rawQuery) {
  if (!rawQuery || !rawQuery.trim()) return true;
  const normalizedQuery = normalizeArabicText(rawQuery);
  if (!normalizedQuery) return true;

  // Build comprehensive searchable corpus for the product
  const specsStr = product.specs ? Object.entries(product.specs).map(([k, v]) => `${k} ${v}`).join(' ') : '';
  const featuresStr = Array.isArray(product.features) ? product.features.join(' ') : '';
  const corpus = normalizeArabicText([
    product.name,
    product.model,
    product.model ? product.model.replace(/[^a-zA-Z0-9]/g, '') : '',
    product.categoryLabel,
    product.subCategory,
    product.category,
    product.wattage,
    product.capacity,
    product.badge,
    product.shortDesc,
    specsStr,
    featuresStr
  ].join(' '));

  // Split query into words so writing "ميكر" or "قلايه ديجيتال" or plural "خلاطات / كبات" matches anywhere in the text
  const tokens = normalizedQuery.split(' ').filter(Boolean);
  return tokens.every(token => {
    const stemmed = stemArabicApplianceToken(token);
    return corpus.includes(token) || corpus.includes(stemmed);
  });
}

// ============================================================================
// SECURITY HELPER — escape any user/admin text before injecting it into HTML
// ============================================================================
function escapeHTML(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Convert Arabic-Indic digits (٠١٢٣...) to Latin digits (0123...)
function normalizeDigits(value) {
  return String(value || '')
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0));
}

// Descriptions in the catalog carry links, broken placeholders ("????") and
// glued words; they are cleaned before display (and migration 013 cleans the
// stored rows with the same rules).
function sanitizeDescription(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/www\.\S+/gi, ' ')
    .replace(/\b[\w.-]+\.(com|net|org|me|io|ly|be|co|shop|store)\/\S*/gi, ' ')
    .replace(/\?{2,}|�+/g, ' ')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\)(?=\S)/g, ') ')
    .replace(/(\S)\(/g, '$1 (')
    .replace(/،(?=\S)/g, '، ')
    .replace(/([\u0600-\u06FF])([A-Za-z])/g, '$1 $2')
    .replace(/([A-Za-z])([\u0600-\u06FF])/g, '$1 $2')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s+([،.!?:;])/g, '$1')
    .replace(/([،.:;!?])(?=[^\s\d])/g, '$1 ')
    .replace(/\.{3,}/g, '…')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^[ \t,،.؛:•\u2013\u2014-]+/gm, '')
    .trim();
}

function formatDescription(value) {
  return escapeHTML(normalizeDigits(sanitizeDescription(value)))
    .replace(/\n{2,}/g, '<br><br>')
    .replace(/\n/g, '<br>');
}

// Catalog cards get a short teaser only (about 140 characters); the full copy
// stays on the product page.
function formatCardDescription(value, maxLength = 140) {
  const text = normalizeDigits(sanitizeDescription(value)).replace(/\s+/g, ' ').trim();
  if (text.length <= maxLength) return escapeHTML(text);
  const cut = text.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(' ');
  const clipped = (lastSpace > maxLength * 0.6 ? cut.slice(0, lastSpace) : cut)
    .replace(/[،,؛;:.!?\s]+$/, '');
  return `${escapeHTML(clipped)}…`;
}

// Safe localStorage write (handles QuotaExceededError when storage is full, e.g. big uploaded images)
function safeSetItem(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    console.error('localStorage write failed for', key, e);
    alert('تعذر الحفظ: مساحة التخزين في المتصفح ممتلئة. استخدم روابط صور (assets/...) بدلاً من رفع صور كبيرة، أو احذف بعض الصور المرفوعة.');
    return false;
  }
}

// ============================================================================
// STORAGE HELPERS (SYNCHRONIZED BETWEEN STOREFRONT, PRODUCT PAGE & ADMIN)
// ============================================================================
const OFFICIAL_WARRANTY_TEXT = 'ضمان معتمد رسمي من شركة المغربي لمدة سنة';
const LEGACY_WARRANTY_VALUES = new Set(['ضمان سنة', 'ضمان سنة كاملة', 'ضمان لمدة سنة كاملة', 'ضمان شامل لمدة سنة كاملة']);

// كل صيغ الضمان القديمة في الكتالوج بتتكلم عن سنة واحدة من المغربي، بس كل واحدة
// مكتوبة بشكل مختلف — بنوحّدها لصيغة واحدة على طول.
function normalizeWarrantyText(value) {
  const text = String(value || '').trim();
  if (!text) return OFFICIAL_WARRANTY_TEXT;
  if (text === OFFICIAL_WARRANTY_TEXT) return text;
  const mentionsYear = /سنة|سنه|1\s*سنة/.test(text);
  const mentionsMaghrabi = /مغر/.test(text);
  if (mentionsYear && mentionsMaghrabi) return OFFICIAL_WARRANTY_TEXT;
  if (LEGACY_WARRANTY_VALUES.has(text)) return OFFICIAL_WARRANTY_TEXT;
  return text;
}

function upgradeProductWarranty(p) {
  if (!p || typeof p !== 'object') return p;
  p.warranty = normalizeWarrantyText(p.warranty);
  if (p.specs && typeof p.specs === 'object' && p.specs['الضمان']) {
    p.specs['الضمان'] = normalizeWarrantyText(p.specs['الضمان']);
  }
  return p;
}

function getStoreProducts() {
  // The built-in catalog was removed on purpose: Supabase is the only product
  // source now, so a stale localStorage copy from before an admin edit (or from
  // before the catalog lived in the database) can never resurface on screen.
  // Until the fetch resolves, the storefront shows its loading skeleton.
  const dbList = window.DIAMOND_DB_PRODUCTS;
  if (Array.isArray(dbList) && dbList.length > 0) {
    try { localStorage.setItem('diamond_catalog_v4', JSON.stringify(dbList)); } catch (e) {}
    return dbList.map(upgradeProductWarranty);
  }
  const saved = localStorage.getItem('diamond_catalog_v4');
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed.map(upgradeProductWarranty);
    } catch (e) {}
  }
  return [];
}

function saveStoreProducts(list) {
  return safeSetItem('diamond_catalog_v4', JSON.stringify(list));
}

function getStoreCategories() {
  const saved = localStorage.getItem('diamond_categories_v5');
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(c => {
          const def = DEFAULT_CATEGORIES.find(d => d.id === c.id);
          return def ? {
            ...def,
            ...c,
            navTitle: c.navTitle || def.navTitle,
            subItems: Array.isArray(c.subItems) ? c.subItems : def.subItems
          } : c;
        });
      }
    } catch (e) {}
  }
  return DEFAULT_CATEGORIES.map(c => ({
    ...c,
    subItems: Array.isArray(c.subItems) ? c.subItems.map(s => ({ ...s })) : []
  }));
}

function saveStoreCategories(list) {
  return safeSetItem('diamond_categories_v5', JSON.stringify(list));
}

function getHeroSlides() {
  const saved = localStorage.getItem('diamond_hero_v6');
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        // Auto-heal legacy slide 5 if it linked the Stand Mixer image to the Kettle ID (sk-09122)
        parsed.forEach(slide => {
          if (slide && slide.productId === 'sk-09122' && String(slide.image || '').includes('mixer')) {
            slide.productId = 'sk-05022';
            slide.model = 'SK-05022';
            slide.power = '2000W';
            slide.capacity = '8L Stainless';
            slide.price = '4,490 ج.م';
            slide.title = 'عجان سوكاني الاحترافي استانلس 8 لتر موديل SK-05022';
          }
          if (slide && slide.price) {
            slide.price = normalizeDigits(slide.price);
          }
        });
        return parsed;
      }
    } catch (e) {}
  }
  return DEFAULT_HERO_SLIDES;
}

function saveHeroSlides(list) {
  return safeSetItem('diamond_hero_v6', JSON.stringify(list));
}

function getStoreSettings() {
  const saved = localStorage.getItem('diamond_settings_v4');
  if (saved) {
    try {
      const merged = { ...DEFAULT_STORE_SETTINGS, ...JSON.parse(saved) };
      if (!merged.storeName || merged.storeName.trim() === 'diamond store') {
        merged.storeName = 'Diamond Store';
      }
      if (!merged.instapayAccountName || merged.instapayAccountName.trim() === 'diamond store') {
        merged.instapayAccountName = 'Diamond Store';
      }
      if (!merged.warrantyText || LEGACY_WARRANTY_VALUES.has(merged.warrantyText.trim())) {
        merged.warrantyText = OFFICIAL_WARRANTY_TEXT;
      }
      if (!merged.topBarText2 || merged.topBarText2.includes('ضمان لمدة سنة كاملة')) {
        merged.topBarText2 = DEFAULT_STORE_SETTINGS.topBarText2;
      }
      return merged;
    } catch (e) {}
  }
  return { ...DEFAULT_STORE_SETTINGS };
}

function saveStoreSettings(settingsObj) {
  return safeSetItem('diamond_settings_v4', JSON.stringify(settingsObj));
}

// ============================================================================
// INDEXEDDB VIDEO STORAGE (ALLOWS ADMIN TO UPLOAD FULL MP4 VIDEOS OF ANY SIZE)
// ============================================================================
const VIDEO_DB_NAME = 'diamond_videos_db_v1';
const VIDEO_STORE_NAME = 'product_videos';

function openVideoDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const req = indexedDB.open(VIDEO_DB_NAME, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(VIDEO_STORE_NAME)) {
        db.createObjectStore(VIDEO_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function saveAdminVideoBlob(videoKey, fileOrBlob) {
  return openVideoDatabase().then(db => {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(VIDEO_STORE_NAME, 'readwrite');
      tx.objectStore(VIDEO_STORE_NAME).put(fileOrBlob, videoKey);
      tx.oncomplete = () => resolve(videoKey);
      tx.onerror = () => reject(tx.error);
    });
  });
}

function getAdminVideoBlob(videoKey) {
  return openVideoDatabase().then(db => {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(VIDEO_STORE_NAME, 'readonly');
      const req = tx.objectStore(VIDEO_STORE_NAME).get(videoKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }).catch(() => null);
}

function deleteAdminVideoBlob(videoKey) {
  return openVideoDatabase().then(db => {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(VIDEO_STORE_NAME, 'readwrite');
      tx.objectStore(VIDEO_STORE_NAME).delete(videoKey);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }).catch(() => false);
}

// Legacy alias
const DIAMOND_CATEGORIES = DEFAULT_CATEGORIES;
const HERO_SHOWCASE_SLIDES = DEFAULT_HERO_SLIDES;
