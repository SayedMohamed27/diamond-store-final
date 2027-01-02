// ============================================================================
// DIAMOND STORE — CUSTOMER STOREFRONT & PRODUCT PAGE ENGINE (app.js)
// Supports index.html + product.html + Smart Arabic Search + Live CMS Sync
// ============================================================================

function readJSONStorage(key, fallback) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || 'null');
    return parsed === null ? fallback : parsed;
  } catch (e) {
    return fallback;
  }
}

// ============================================================================
// SEO — per-page title, description, canonical, social cards and JSON-LD.
// The three static pages ship sensible defaults; these helpers rewrite them
// for the category or product actually requested so every URL indexes and
// shares as its own page instead of the generic one.
// ============================================================================
const SEO_SITE_URL = 'https://diamondstore-eg.com/';
const SEO_OG_IMAGE = SEO_SITE_URL + 'assets/og-image.jpg';
const STATIC_CATEGORY_SLUGS = { kitchen: 'c/kitchen.html', home: 'c/home.html', care: 'c/care.html' };
function categoryHref(catId) {
  return STATIC_CATEGORY_SLUGS[catId] || ('category.html?cat=' + encodeURIComponent(catId || 'all'));
}
function categoryCanonicalUrl(catId) {
  return catId === 'all' ? SEO_SITE_URL + 'category.html' : SEO_SITE_URL + categoryHref(catId);
}
function productPath(id) {
  const product = (state.products || []).find(x => String(x.id) === String(id));
  return productPageUrl(product || { id }).replace(SEO_SITE_URL, '');
}

function seoAbsoluteUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return SEO_OG_IMAGE;
  if (/^https?:\/\//i.test(raw)) return raw;
  return SEO_SITE_URL + raw.replace(/^\.?\//, '');
}

function seoSetMeta(attrName, attrValue, content) {
  if (!content) return;
  let el = document.head.querySelector(`meta[${attrName}="${attrValue}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function seoSetLink(rel, href) {
  let el = document.head.querySelector(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement('link');
    el.rel = rel;
    document.head.appendChild(el);
  }
  el.href = href;
}

function setPageSeo({ title, description, canonical, image, imageAlt, type, robots, jsonLd } = {}) {
  if (title) {
    document.title = title;
    seoSetMeta('property', 'og:title', title);
    seoSetMeta('name', 'twitter:title', title);
  }
  if (description) {
    const desc = String(description).replace(/\s+/g, ' ').trim().slice(0, 300);
    seoSetMeta('name', 'description', desc);
    seoSetMeta('property', 'og:description', desc);
    seoSetMeta('name', 'twitter:description', desc);
  }
  if (canonical) {
    const url = seoAbsoluteUrl(canonical);
    seoSetLink('canonical', url);
    seoSetMeta('property', 'og:url', url);
  }
  const img = seoAbsoluteUrl(image);
  seoSetMeta('property', 'og:image', img);
  seoSetMeta('name', 'twitter:image', img);
  // The 1200×630 dimensions belong to the site card only; a product photo has
  // its own size, and a wrong width/height makes some sharers crop it badly.
  document.head.querySelectorAll('meta[property="og:image:width"], meta[property="og:image:height"]').forEach(el => el.remove());
  if (img === SEO_OG_IMAGE) {
    seoSetMeta('property', 'og:image:width', '1200');
    seoSetMeta('property', 'og:image:height', '630');
  }
  if (imageAlt) seoSetMeta('property', 'og:image:alt', imageAlt);
  if (type) seoSetMeta('property', 'og:type', type);
  if (robots) seoSetMeta('name', 'robots', robots);
  if (jsonLd) {
    let script = document.getElementById('seoStructuredData');
    if (!script) {
      script = document.createElement('script');
      script.type = 'application/ld+json';
      script.id = 'seoStructuredData';
      document.head.appendChild(script);
    }
    script.textContent = JSON.stringify(jsonLd, null, 2);
  }
}

let state = {
  products: [],
  catalogLoading: true,
  categories: [],
  heroSlides: [],
  settings: {},
  reviews: [],
  siteContent: {},
  activeCategory: 'all',
  searchQuery: '',
  subLabel: '',
  sortBy: 'popular',
  maxPrice: 8000,
  priceCeiling: 8000,
  minPrice: 0,
  priceFloor: 0,
  cart: readJSONStorage('diamond_cart', []),
  wishlist: readJSONStorage('diamond_wishlist', []),
  compare: readJSONStorage('diamond_compare', []),
  bundleSelected: ['sk-10085', 'sk-b907', 'sk-999n'],
  bundleInitialized: false,
  activeHeroSlide: 0,
  heroTimer: null,
  heroElapsed: 0,
  heroPaused: false,
  heroEngaged: false,
  heroInView: true,
  heroPrefersReducedMotion: false,
  hero3DViewMode: 'live', // 'live' (with explanation arrows, default) | 'exploded' (component breakdown) | 'photo' (clean)
  heroDrawerOpen: true,   // toggles the explanation arrows/callouts on the stage
  activeWorkspaceTab: 'catalog',
  compareDiffOnly: false,
  appliedCoupon: null,
  pdpQty: 1,
  catalogLoading: false,
  visibleCount: 12
};

const CATALOG_PAGE_SIZE = 16;
// الرئيسية بتعرض «أميز المنتجات» بس، وكل ضغطة على «تحميل المزيد» بتزيد دفعة واحدة.
const HOME_FEATURED_INITIAL = 12;
const HOME_FEATURED_STEP = 12;

// الكمية المتاحة لكل منتج: قطعتان فقط.
const MAX_PIECES_PER_PRODUCT = 2;

function maxPiecesFor(prod) {
  const stock = Number(prod && prod.stockQty);
  return Number.isFinite(stock) && stock > 0
    ? Math.min(MAX_PIECES_PER_PRODUCT, stock)
    : MAX_PIECES_PER_PRODUCT;
}

function formatEGP(val) {
  return Number(val || 0).toLocaleString('en-US') + ' ج.م';
}

const PRICE_ON_REQUEST = 'السعر عند الطلب';

// المنتجات اللي سعرها صفر أو ناقص في الكتالوج ليها سعر «عند الطلب» وحدها،
// ومش بتتباع أونلاين — منعرضش «0 ج.م» ولا ندخّلها السلة.
function hasProductPrice(prod) {
  return Number(prod && prod.price) > 0;
}

function formatProductPrice(prod) {
  return hasProductPrice(prod) ? formatEGP(prod.price) : PRICE_ON_REQUEST;
}

// حالة التوفر فقط — كمية المخزون لا تظهر للزوار إطلاقاً.
function stockStatusLabel(product) {
  if (!product || product.active === false || product.inStock === false) return 'تم نفذ الكمية';
  return 'متاح للطلب';
}

// «1000» لوحدها مبقتش كفاية: بنضيف الوحدة لو القيمة رقمية من غير وحدة.
function valueWithUnit(value, unit) {
  const raw = normalizeDigits(String(value || '')).trim()
    .replace(/(\d)\s*[Ww]\b/g, '$1 وات')
    .replace(/(\d)\s*[Ll]\b/g, '$1 لتر');
  if (!raw) return '';
  if (unit === 'وات') return /وات/.test(raw) || !/^\d+(?:[.,]\d+)?$/.test(raw) ? raw : `${raw} وات`;
  if (unit === 'لتر') return /(لتر|مل)/.test(raw) || !/^\d+(?:[.,]\d+)?$/.test(raw) ? raw : `${raw} لتر`;
  return raw;
}

function clipWords(text, max) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return (space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s—–\-،,:;.]+$/u, '');
}

// عنوان صفحة المنتج: الكلمات المفتاحية أولاً ثم كود الموديل، وبحد 60 حرفًا
// لأن ما بعده يُقتطع في نتائج البحث. اسم المتجر لا يُضاف (جوجل يضيفه بنفسه).
// نفس المنطق في tools/build-sitemap.mjs حتى تتطابق الصفحة الثابتة مع المحرّك.
function productSeoTitle(product) {
  const TITLE_MAX = 60;
  const TITLE_WARRANTY = ' | ضمان سنة';
  const name = normalizeDigits(product.name).replace(/\s+/g, ' ').replace(/موديل(?=[A-Za-z0-9])/g, 'موديل ').trim();
  const code = normalizeDigits(product.model || '').replace(/\s+/g, ' ').trim();
  let head = name;
  const leadingCode = head.match(/^([A-Za-z0-9][A-Za-z0-9-]{2,})\s+(.+)$/);
  if (leadingCode) head = `${leadingCode[2]} ${leadingCode[1]}`;
  if (head.length > TITLE_MAX) {
    const withoutModelWord = head.replace(/\s*موديل\s*/g, ' ').replace(/\s+/g, ' ').trim();
    if (withoutModelWord.length < head.length) head = withoutModelWord;
  }
  if (head.length > TITLE_MAX) {
    if (code && head.endsWith(code)) {
      const prefix = head.slice(0, head.length - code.length);
      head = `${clipWords(prefix, TITLE_MAX - code.length - 1)} ${code}`;
    } else {
      head = clipWords(head, TITLE_MAX);
    }
  }
  if (head.length + TITLE_WARRANTY.length <= TITLE_MAX) head += TITLE_WARRANTY;
  return head;
}

function productFallbackDescription(product) {
  const name = normalizeDigits(product.name).replace(/\s+/g, ' ').trim();
  const watt = valueWithUnit(product.wattage, 'وات');
  const capacity = valueWithUnit(product.capacity, 'لتر');
  const bits = [];
  if (watt && !/وات/.test(name)) bits.push(`بقدرة ${watt}`);
  if (capacity && !/(لتر|مل)/.test(name)) bits.push(`سعة ${capacity}`);
  const specs = bits.length ? ` ${bits.join(' و')}` : '';
  return `${name}${specs} من سوكاني SOKANY — جهاز أصلي بضمان سنة وشحن لكل محافظات مصر.`;
}

// Last rung of the image chain: an inline neutral tile, so a dead external
// URL (Supabase/GitHub storage) never leaves a broken-image icon on the page.
const IMAGE_LAST_RESORT = 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22600%22%20height%3D%22600%22%3E%3Crect%20width%3D%22600%22%20height%3D%22600%22%20fill%3D%22%23f6f2ea%22%2F%3E%3Cpath%20d%3D%22M250%20250h100l20%20130H230z%22%20fill%3D%22%23e3d8c4%22%2F%3E%3Ccircle%20cx%3D%22275%22%20cy%3D%22235%22%20r%3D%2225%22%20fill%3D%22none%22%20stroke%3D%22%23e3d8c4%22%20stroke-width%3D%2212%22%2F%3E%3Ccircle%20cx%3D%22325%22%20cy%3D%22235%22%20r%3D%2225%22%20fill%3D%22none%22%20stroke%3D%22%23e3d8c4%22%20stroke-width%3D%2212%22%2F%3E%3C%2Fsvg%3E';

// Legacy rows saved before the switch to WebP still point at .jpg/.png copies
// of the bundled images; send them to the WebP twin so no stored link 404s.
function webpAssetUrl(url) {
  return String(url || '').replace(/(assets\/(?!og-image\.|icons\/|media\/)[^"'\s?#]+)\.(?:jpe?g|png)(?=$|[?#])/i, '$1.webp');
}

function imgFallbackOnError(fallback = 'assets/products/placeholder.webp') {
  fallback = webpAssetUrl(fallback);
  return `if(!this.dataset.imgFallback){this.dataset.imgFallback='1';this.src='${escapeHTML(fallback)}';}else{this.onerror=null;this.src='${IMAGE_LAST_RESORT}';}`;
}

function getSafeImageAttr(prod, customSrc = null) {
  const primary = webpAssetUrl(customSrc || prod.image || 'assets/products/airfryer.webp');
  // Prefer the product's own bundled copy before the shared banner: a square
  // placeholder is closer to the real shot than a wide hero banner.
  const fallback = webpAssetUrl(prod.fallbackImage || 'assets/products/placeholder.webp');
  return `src="${escapeHTML(primary)}" onerror="${imgFallbackOnError(fallback)}" alt="${escapeHTML(prod.name)}" loading="lazy" decoding="async" width="600" height="600"`;
}

function isProductAvailable(prod) {
  return !!prod && prod.active !== false && prod.inStock !== false && hasProductPrice(prod);
}

function unavailableActionLabel(prod) {
  return hasProductPrice(prod) ? 'تم نفذ الكمية' : PRICE_ON_REQUEST;
}

function isProductHidden(prod) {
  return !!prod && prod.active === false;
}

// Hidden products (is_active=false) only surface on a code/model or name search.
function hiddenProductSearchMatch(product, rawQuery) {
  if (!product || product.active !== false) return false;
  const q = normalizeArabicText(normalizeDigits(String(rawQuery || '')));
  const tokens = q.split(/\s+/).filter(Boolean);
  if (!tokens.length) return false;
  const codeCompact = normalizeArabicText(normalizeDigits(
    [product.id, product.model].filter(Boolean).join(' ')
  )).replace(/[^a-z0-9]/g, '');
  const nameCorpus = normalizeArabicText(product.name || '');
  return tokens.every(token => {
    const compact = token.replace(/[^a-z0-9]/g, '');
    if (compact && codeCompact.includes(compact)) return true;
    return nameCorpus.includes(token) || nameCorpus.includes(stemArabicApplianceToken(token));
  });
}

// Remove cart/wishlist/bundle entries that point to products deleted from the catalog
function sanitizeStoredSelections() {
  const activeIds = new Set(state.products.filter(p => p && p.active !== false).map(p => p.id));
  const purchasableIds = new Set(state.products.filter(p => isProductAvailable(p)).map(p => p.id));
  if (!Array.isArray(state.cart)) state.cart = [];
  if (!Array.isArray(state.wishlist)) state.wishlist = [];
  if (!Array.isArray(state.compare)) state.compare = [];
  const cleanCart = state.cart
    .filter(c => c && purchasableIds.has(c.id) && Number(c.qty) > 0)
    .map(c => {
      const cap = maxPiecesFor(state.products.find(p => p.id === c.id));
      return Number(c.qty) > cap ? { ...c, qty: cap } : c;
    });
  const cleanWish = state.wishlist.filter(id => activeIds.has(id));
  const cleanCompare = state.compare.filter(id => activeIds.has(id)).slice(0, 4);
  if (cleanCart.length !== state.cart.length
      || cleanCart.some((c, i) => c.qty !== state.cart[i].qty)) {
    state.cart = cleanCart;
    localStorage.setItem('diamond_cart', JSON.stringify(state.cart));
  }
  if (cleanWish.length !== state.wishlist.length) {
    state.wishlist = cleanWish;
    localStorage.setItem('diamond_wishlist', JSON.stringify(state.wishlist));
  }
  if (cleanCompare.length !== state.compare.length) {
    state.compare = cleanCompare;
    localStorage.setItem('diamond_compare', JSON.stringify(state.compare));
  }
  state.bundleSelected = state.bundleSelected.filter(id => purchasableIds.has(id));
}

// Price slider max follows the most expensive product (so products above 8000 are not hidden)
function syncPriceSliderBounds() {
  const highest = state.products.reduce((m, p) => Math.max(m, Number(p.price) || 0), 0);
  const ceiling = Math.max(1000, Math.ceil(highest / 500) * 500);
  const wasAtMax = state.maxPrice >= state.priceCeiling;
  state.priceCeiling = ceiling;
  if (wasAtMax || state.maxPrice > ceiling) state.maxPrice = ceiling;

  const slider = document.getElementById('priceSlider');
  if (slider) {
    slider.max = ceiling;
    slider.value = state.maxPrice;
  }
  const valEl = document.getElementById('priceSliderVal');
  if (valEl) valEl.textContent = formatEGP(state.maxPrice);
}

// ==================== INITIALIZATION ====================
// Registers the service worker so the store can be installed as an app and
// keeps working offline; failures (private mode, file://) are non-fatal.
function registerStoreAppWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') return;
  navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
}

// The browser fires this once the site qualifies as installable; only then is
// the "install app" button worth showing, and the same event is replayed on tap.
let deferredInstallPrompt = null;

function showInstallAppButton() {
  initInstallAppButton();
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  showInstallAppButton();
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  const btn = document.getElementById('installAppBtn');
  if (btn) btn.remove();
});

function promptInstallApp() {
  if (!deferredInstallPrompt) {
    showToast('لتثبيت التطبيق: افتح قائمة المتصفح واختر «إضافة إلى الشاشة الرئيسية»');
    return;
  }
  deferredInstallPrompt.prompt();
  deferredInstallPrompt.userChoice.finally(() => {
    deferredInstallPrompt = null;
    const btn = document.getElementById('installAppBtn');
    if (btn) btn.remove();
  });
}

// Already installed (or opened from the home screen): no button needed.
function initInstallAppButton() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
  if (standalone || document.getElementById('installAppBtn')) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'installAppBtn';
  btn.className = 'install-app-fab';
  btn.setAttribute('aria-label', 'تثبيت تطبيق المتجر');
  btn.innerHTML = '<i class="fa-solid fa-mobile-screen-button"></i><span>ثبّت التطبيق</span>';
  btn.addEventListener('click', promptInstallApp);
  document.body.appendChild(btn);
}

document.addEventListener('DOMContentLoaded', () => {
  registerStoreAppWorker();
  initInstallAppButton();
  loadAllStoreData();
  applyDynamicCMSSettings();
  refreshDiscountUi();

  // Check URL parameters (?cat=... or ?q=... or ?id=...)
  const params = new URLSearchParams(window.location.search);
  const catParam = params.get('cat');
  const qParam = params.get('q');
  const subParam = (params.get('sub') || '').trim();
  if (subParam && catParam !== 'contact') state.subLabel = subParam;

  if (catParam) {
    if (catParam === 'contact') {
      setTimeout(() => handleContactCategoryAction(qParam || 'info'), 250);
    } else {
      state.activeCategory = catParam;
    }
  }
  if (qParam && catParam !== 'contact') {
    state.searchQuery = qParam;
    const catSearch = document.getElementById('catalogSearchInput');
    const headSearch = document.getElementById('headerSearchInput');
    if (catSearch) catSearch.value = qParam;
    if (headSearch) headSearch.value = qParam;
  }

  state.catalogLoading = !!(window.DiamondStoreData && window.DiamondStoreData.isConfigured());

  renderHeaderCategoriesNav();

  // Homepage initializers (only run if elements exist on page)
  if (document.getElementById('heroStudioStage')) {
    initHeroShowcase();
  }
  if (document.getElementById('categoriesGrid')) {
    renderCategoriesGrid();
  }
  if (document.getElementById('productsGrid')) {
    renderCatalogGrid();
    if (((catParam && catParam !== 'all' && catParam !== 'contact') || qParam) && catParam !== 'contact') {
      setTimeout(() => {
        document.getElementById('catalogSection')?.scrollIntoView({ behavior: 'smooth' });
      }, 250);
    }
  }
  if (document.getElementById('bundleItemsGrid')) {
    renderBundleSection();
  }

  // Dedicated Product Details Page initializer (product.html)
  if (document.getElementById('productDetailPageRoot')) {
    initProductDetailsPage();
  }

  // Dedicated Category Page initializer (category.html)
  if (document.getElementById('categoryPageRoot')) {
    initCategoryDetailsPage();
  }

  updateCartView();
  updateCounters();
  renderCompareBar();
  renderCompareStudioTab();
  if (params.get('tab') === 'compare' || window.location.hash === '#compareSection') {
    switchStoreWorkspaceTab('compare', true);
  }
  initScrollReveal();
  bindStoreEvents();
  initTopUtilityTicker();
  initReviewsCarousel();
  renderEditableSiteSections();
  checkPolicyQueryOrHash();

  // Live sync if Admin Panel (admin.html) updates catalog/settings in another tab
  window.addEventListener('storage', (e) => {
    if (['diamond_catalog_v4', 'diamond_categories_v4', 'diamond_categories_v5', 'diamond_hero_v4', 'diamond_hero_v5', 'diamond_hero_v6', 'diamond_settings_v4'].includes(e.key)) {
      if (e.key === 'diamond_settings_v4') state.bundleInitialized = false;
      loadAllStoreData();
      // The other tab wrote what it fetched from the database; stop waiting.
      state.catalogLoading = false;
      applyDynamicCMSSettings();
      renderHeaderCategoriesNav();
      renderEditableSiteSections();
      if (document.getElementById('heroStudioStage')) renderHeroSlide(state.activeHeroSlide);
      renderCategoriesGrid();
      renderCatalogGrid();
      renderCompareStudioTab();
      renderBundleSection();
      updateCartView();
      updateCounters();
      if (document.getElementById('productDetailPageRoot')) {
        initProductDetailsPage();
      }
      if (document.getElementById('categoryPageRoot')) {
        initCategoryDetailsPage();
      }
    } else if (e.key === 'diamond_cart' || e.key === 'diamond_wishlist' || e.key === 'diamond_compare') {
      // Keep cart, wishlist & compare in sync between open tabs
      state.cart = readJSONStorage('diamond_cart', []);
      state.wishlist = readJSONStorage('diamond_wishlist', []);
      state.compare = readJSONStorage('diamond_compare', []);
      sanitizeStoredSelections();
      updateCartView();
      updateCounters();
      renderCompareBar();
      renderCompareStudioTab();
    }
  });
});

// تقييم المنتج على الموقع = متوسط التقييمات المنشورة له فعليًا. لو مفيش تقييمات
// بتفضل صفر ونقولها للعميل، بدل رقم افتراضي يبان لكل المنتجات.
function applyRealRatings() {
  const tagKey = value => String(value || '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  const byTag = new Map();
  (state.reviews || []).filter(r => r && r.active !== false && Number(r.rating) > 0).forEach(r => {
    const k = tagKey(r.tag);
    if (!k) return;
    const entry = byTag.get(k) || { sum: 0, count: 0 };
    entry.sum += Number(r.rating);
    entry.count += 1;
    byTag.set(k, entry);
  });
  (state.products || []).forEach(p => {
    let entry = byTag.get(tagKey(p.name));
    if (!entry && p.model) {
      const modelKey = tagKey(p.model);
      for (const [tag, value] of byTag) {
        if (modelKey && tag.includes(modelKey)) { entry = value; break; }
      }
    }
    if (entry && entry.count) {
      p.rating = Math.round((entry.sum / entry.count) * 10) / 10;
      p.reviewsCount = entry.count;
    } else {
      p.rating = 0;
      p.reviewsCount = 0;
    }
  });
}

// Rotate the featured-products order daily: a deterministic day-seeded shuffle
// of the admin-managed slide list. Same list for every visitor on a given day,
// different from yesterday's, so the showcase keeps changing on its own
// without anyone editing it.
function rotateHeroSlidesByDay(slides) {
  const list = Array.isArray(slides) ? slides.filter(Boolean) : [];
  if (list.length < 3) return list;
  // Days since epoch in Cairo time keeps the rotation aligned with the store.
  const day = Math.floor((Date.now() + 2 * 3600 * 1000) / 86400000);
  // Splitmix-style integer hash of the day number.
  let seed = (day ^ 0x9e3779b9) >>> 0;
  seed = Math.imul(seed ^ (seed >>> 15), 0x85ebca6b) >>> 0;
  seed = Math.imul(seed ^ (seed >>> 13), 0xc2b2ae35) >>> 0;
  seed = (seed ^ (seed >>> 16)) >>> 0;
  const rotated = list.slice();
  // Fisher-Yates from the seeded generator; rotates the lineup daily while
  // preserving the admin's set of slides.
  for (let i = rotated.length - 1; i > 0; i -= 1) {
    seed = (Math.imul(seed ^ (seed >>> 13), 0x45d9f3b) + 0x165667b1) >>> 0;
    const j = seed % (i + 1);
    const tmp = rotated[i];
    rotated[i] = rotated[j];
    rotated[j] = tmp;
  }
  return rotated;
}

function loadAllStoreData() {
  state.products = getStoreProducts();
  state.categories = getStoreCategories();
  state.heroSlides = rotateHeroSlidesByDay(getHeroSlides());
  state.settings = getStoreSettings();
  if (!state.bundleInitialized) {
    const defIds = Array.isArray(state.settings.bundleDefaultSelectedIds) && state.settings.bundleDefaultSelectedIds.length
      ? state.settings.bundleDefaultSelectedIds
      : ['sk-10085', 'sk-b907', 'sk-999n'];
    state.bundleSelected = [...defIds];
    state.bundleInitialized = true;
  }
  sanitizeStoredSelections();
  syncPriceSliderBounds();

  // Async sync from Supabase if configured.
  // Cached catalogs (sessionStorage, 5-min TTL) render instantly with no skeleton.
  if (window.DiamondStoreData && window.DiamondStoreData.isConfigured()) {
    state.catalogLoading = true;
    window.setTimeout(revealHeroPending, 5000);
    window.setTimeout(() => {
      if (!state.catalogLoading) return;
      state.catalogLoading = false;
      revealHeroPending();
      if (document.getElementById('categoryPageRoot') && typeof initCategoryDetailsPage === 'function') {
        initCategoryDetailsPage();
      }
    }, 4000);
    if (document.getElementById('productsGrid')) renderCatalogSkeleton();

    let catalogLoaded = false;

    // Ties every hero slide to the product catalog actually on screen, so the
    // hero always shows available products with their real name, price and photo.
    function bindHeroSlidesToProducts() {
      const data = window.DiamondStoreData;
      if (!data || typeof data.mergeHeroSlides !== 'function') return;
      const products = state.products || [];
      if (!products.length) return;
      const slides = Array.isArray(state.heroSlides) ? state.heroSlides : [];
      let merged = slides.length ? data.mergeHeroSlides(slides, products, state.settings) : [];
      if (!merged.length && typeof DEFAULT_HERO_SLIDES !== 'undefined') {
        merged = data.mergeHeroSlides(DEFAULT_HERO_SLIDES, products, state.settings);
      }
      if (!merged.length) return;
      state.heroSlides = rotateHeroSlidesByDay(merged);
      state.activeHeroSlide = Math.min(state.activeHeroSlide || 0, merged.length - 1);
      if (document.getElementById('heroStudioStage')) renderHeroSlide(state.activeHeroSlide);
    }

    // Shell first (hero, nav, settings, reviews, copy) so the top of the page
    // paints in a few hundred ms instead of waiting for the whole catalog.
    const shellReady = window.DiamondStoreData.loadShell().then(shell => {
      if (!shell) return;
      state.categories = shell.categories;
      state.heroSlides = rotateHeroSlidesByDay(shell.heroSlides);
      state.settings = shell.settings;
      state.reviews = shell.reviews || [];
      applyRealRatings();
      state.siteContent = shell.siteContent || {};
      applyDynamicCMSSettings();
      renderHeaderCategoriesNav();
      renderEditableSiteSections();
      if (catalogLoaded) bindHeroSlidesToProducts();
      else if (document.getElementById('heroStudioStage')) renderHeroSlide(state.activeHeroSlide);
      revealHeroPending();
    }).catch(err => {
      console.warn('[Diamond] Shell sync notice:', err);
      revealHeroPending();
      renderHeaderCategoriesNav();
    });

    // Products stream in on their own, in parallel with the shell.
    const heroSpecIds = (state.heroSlides || [])
      .map(slide => slide && slide.productId)
      .filter(Boolean);
    // Switching back from the dashboard should show the arrows it just saved,
    // without asking the shopper for a reload.
    let lastHeroSyncAt = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastHeroSyncAt < 30000) return;
      lastHeroSyncAt = Date.now();
      if (!window.DiamondStoreData || typeof window.DiamondStoreData.loadShell !== 'function') return;
      window.DiamondStoreData.loadShell().then(shell => {
        if (!shell || !Array.isArray(shell.heroSlides) || !shell.heroSlides.length) return;
        if (shell.settings) state.settings = shell.settings;
        state.heroSlides = rotateHeroSlidesByDay(shell.heroSlides);
        if (state.products && state.products.length) bindHeroSlidesToProducts();
        else if (!state.heroSlides.length) return;
        else if (document.getElementById('heroStudioStage')) renderHeroSlide(state.activeHeroSlide);
      }).catch(() => {});
    });

    const productsReady = window.DiamondStoreData.loadProducts({ specIds: heroSpecIds }).then(res => {
      state.catalogLoading = false;
      const products = (res && Array.isArray(res.products)) ? res.products : [];
      if (products.length) {
        state.products = products;
        state.catalogLoading = false;
        applyRealRatings();
        sanitizeStoredSelections();
        syncPriceSliderBounds();
        catalogLoaded = true;
        bindHeroSlidesToProducts();
        applyDynamicCMSSettings();
        renderEditableSiteSections();
      }
      revealHeroPending();
      if (document.getElementById('categoriesGrid')) renderCategoriesGrid();
      if (document.getElementById('productsGrid')) renderCatalogGrid();
      if (typeof renderCompareStudioTab === 'function') renderCompareStudioTab();
      if (document.getElementById('bundleItemsGrid')) renderBundleSection();
      if (typeof updateCartView === 'function') updateCartView();
      if (typeof updateCounters === 'function') updateCounters();
      if (document.getElementById('productDetailPageRoot') && typeof initProductDetailsPage === 'function') {
        initProductDetailsPage();
      }
      if (document.getElementById('categoryPageRoot') && typeof initCategoryDetailsPage === 'function') {
        initCategoryDetailsPage();
      }
    }).catch(err => {
      state.catalogLoading = false;
      console.warn('[Diamond] Catalog sync notice:', err);
      revealHeroPending();
      if (document.getElementById('productsGrid')) renderCatalogGrid();
      if (document.getElementById('categoryPageRoot') && typeof initCategoryDetailsPage === 'function') {
        initCategoryDetailsPage();
      }
      if (document.getElementById('productDetailPageRoot') && typeof initProductDetailsPage === 'function') {
        initProductDetailsPage();
      }
    });

    Promise.all([shellReady, productsReady]).catch(() => {});
  } else {
    revealHeroPending();
  }
}

function formatBrandNameHTML(rawName) {
  const clean = (rawName || 'Diamond Store').trim();
  const parts = clean.split(/\s+/);
  const last = parts.length > 1 ? parts.pop() : '';
  return `${escapeHTML(parts.join(' '))}${last ? ` <span>${escapeHTML(last)}</span>` : ''}`;
}

function applyDynamicCMSSettings() {
  const s = state.settings;
  if (!s) return;

  const storeName = (s.storeName || 'Diamond Store').trim();
  const warrantyText = (s.warrantyText || 'ضمان معتمد رسمي من شركة المغربي لمدة سنة').trim();

  const tb1 = document.getElementById('topBarText1');
  const tb2 = document.getElementById('topBarText2');
  const tb3 = document.getElementById('topBarText3');
  if (tb1 && s.topBarText1) tb1.innerHTML = `<i class="fa-solid fa-truck-fast"></i> ${escapeHTML(normalizeDigits(s.topBarText1))}`;
  if (tb2 && s.topBarText2) tb2.innerHTML = `<i class="fa-solid fa-shield-halved"></i> ${escapeHTML(normalizeDigits(s.topBarText2))}`;
  if (tb3) {
    if (s.topBarText3) tb3.innerHTML = `<i class="fa-solid fa-tag"></i> ${escapeHTML(normalizeDigits(s.topBarText3))}`;
    else tb3.style.display = 'none';
  }

  const nameEl = document.getElementById('headerStoreName');
  if (nameEl) nameEl.innerHTML = formatBrandNameHTML(storeName);

  const footerNameEl = document.getElementById('footerStoreName');
  if (footerNameEl) footerNameEl.innerHTML = formatBrandNameHTML(storeName);

  document.querySelectorAll('.js-store-name-inline').forEach(el => {
    el.textContent = storeName;
  });

  document.querySelectorAll('.js-warranty-text').forEach(el => {
    el.textContent = warrantyText;
  });

  const taglineEl = document.getElementById('headerStoreTagline');
  if (taglineEl && s.tagline) taglineEl.textContent = s.tagline;

  const footerTaglineEl = document.getElementById('footerStoreTagline');
  if (footerTaglineEl && s.tagline) footerTaglineEl.textContent = s.tagline;

  const homeTitle = document.getElementById('homePageTitle');
  if (homeTitle) {
    setPageSeo({
      title: `${storeName} | ${s.tagline || 'متجر أجهزة سوكاني SOKANY المنزلية'} — شحن مجاني و${warrantyText}`,
      canonical: SEO_SITE_URL
    });
  }

  const navBrideTxt = document.getElementById('navBridePromoTxt');
  const wsBrideTxt = document.getElementById('wsBrideTabTxt');
  const t4 = s.bundleTier4 ?? 25;
  if (navBrideTxt) navBrideTxt.textContent = `باكدج العروسة (خصم ${t4}%)`;
  if (wsBrideTxt) wsBrideTxt.textContent = `باكدج العروسة والتوفير (خصم ${t4}%)`;

  const waFloat = document.getElementById('floatingWhatsappLink');
  if (waFloat && s.whatsappNumber) {
    waFloat.href = `https://wa.me/${getStoreWhatsapp()}?text=${encodeURIComponent('مرحباً ' + storeName + '، أرغب في الاستفسار عن أجهزة سوكاني')}`;
  }
}

// WhatsApp number of the store, digits only (wa.me rejects "+", spaces or dashes)
function getStoreWhatsapp() {
  const digits = normalizeDigits(state.settings.whatsappNumber || '').replace(/\D/g, '');
  return digits || '201515075360';
}

// ==================== INTERSECTION OBSERVER SCROLL REVEAL ====================
let revealObserver;
function resolveCategoryDisplayName(catId) {
  const cats = state.categories.length ? state.categories : DEFAULT_CATEGORIES;
  for (const cat of cats) {
    if (cat.id === catId) return cat.name || cat.label || catId;
    const sub = (cat.subItems || []).find(s => (s.sCat || s.cat) === catId);
    if (sub) return sub.label || sub.sCat;
  }
  const matching = state.products.filter(p => !isProductHidden(p) && doesProductMatchCategory(p, catId));
  const label = matching.find(p => p.categoryLabel)?.categoryLabel;
  return label || catId;
}

function initCategoryDetailsPage() {
  const root = document.getElementById('categoryPageRoot');
  if (!root) return;

  const params = new URLSearchParams(window.location.search);
  const catId = root.dataset.cat || params.get('cat') || 'all';
  const q = (params.get('q') || '').trim();
  state.activeCategory = catId;
  state.searchQuery = q;
  const headSearch = document.getElementById('headerSearchInput');
  if (headSearch && q) headSearch.value = q;

  renderHeaderCategoriesNav();

  const titleEl = document.getElementById('catPageTitle');
  const bcEl = document.getElementById('catPageBreadcrumb');
  const name = catId === 'all' ? 'كل الأقسام' : resolveCategoryDisplayName(catId);
  const qLabel = q ? ` — "${q}"` : (state.subLabel ? ` — ${state.subLabel}` : '');
  if (titleEl) titleEl.textContent = name + qLabel;
  if (bcEl) {
    bcEl.innerHTML = `
      <li><a href="/">الرئيسية</a></li>
      <li><span class="bc-sep">/</span></li>
      <li class="bc-current">${escapeHTML(name + qLabel)}</li>`;
  }
  const catProducts = state.products.filter(p => !isProductHidden(p) && doesProductMatchCategory(p, catId));
  const prices = catProducts.map(p => Number(p.price)).filter(v => v > 0);
  state.priceFloor = prices.length ? Math.max(0, Math.floor(Math.min(...prices))) : 0;
  state.priceCeiling = prices.length ? Math.ceil(Math.max(...prices)) : 8000;
  if (!prices.length) state.priceCeiling = Math.max(state.priceCeiling, 1000);
  state.minPrice = state.priceFloor;
  state.maxPrice = state.priceCeiling;
  state.catVisibleCount = 16;
  state.catGridDirty = false;
  // Per-category SEO: the query string makes each category its own indexable URL.
  const catUrl = q
    ? SEO_SITE_URL + 'category.html?cat=' + encodeURIComponent(catId) + '&q=' + encodeURIComponent(q)
    : categoryCanonicalUrl(catId);
  const catCount = catProducts.length;
  const catFrom = prices.length ? Math.floor(Math.min(...prices)) : 0;
  const catDesc = q
    ? `نتائج البحث عن "${q}" في متجر Diamond Store — ${catCount} جهاز من أجهزة سوكاني المنزلية بعروض وضمان سنة.`
    : `${name} من سوكاني SOKANY في متجر Diamond Store — ${catCount || 'كل'} جهاز${catFrom ? ` بأسعار تبدأ من ${catFrom.toLocaleString('en-US')} ج.م` : ''}، ضمان سنة وشحن لكل محافظات مصر.`;
  const catList = state.categories.length ? state.categories : DEFAULT_CATEGORIES;
  const isKnownCat = catId === 'all' || catProducts.length > 0 || catList.some(c =>
    c.id === catId || (c.subItems || []).some(s => (s.sCat || s.cat) === catId));
  setPageSeo({
    title: `${name}${qLabel} — Diamond Store`,
    description: catDesc,
    canonical: catUrl,
    image: 'assets/og-image.jpg',
    imageAlt: `${name} — أجهزة سوكاني من متجر Diamond Store`,
    type: 'website',
    robots: q || !isKnownCat ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1',
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'CollectionPage',
          '@id': catUrl,
          'name': `${name}${qLabel} | Diamond Store`,
          'description': catDesc,
          'url': catUrl,
          'inLanguage': 'ar',
          'isPartOf': { '@id': SEO_SITE_URL + '#website' }
        },
        {
          '@type': 'BreadcrumbList',
          'itemListElement': [
            { '@type': 'ListItem', 'position': 1, 'name': 'الرئيسية', 'item': SEO_SITE_URL },
            { '@type': 'ListItem', 'position': 2, 'name': name, 'item': catUrl }
          ]
        },
        ...(catCount ? [{
          '@type': 'ItemList',
          'name': name,
          'numberOfItems': catCount,
          'itemListElement': catProducts.slice(0, 20).map((p, i) => ({
            '@type': 'ListItem',
            'position': i + 1,
            'url': SEO_SITE_URL + 'p/' + encodeURIComponent(p.id) + '.html',
            'name': p.name
          }))
        }] : [])
      ]
    }
  });

  const minSlider = document.getElementById('catPriceMin');
  const maxSlider = document.getElementById('catPriceMax');
  if (minSlider && maxSlider && !minSlider.dataset.bound) {
    minSlider.dataset.bound = '1';
    minSlider.min = maxSlider.min = state.priceFloor;
    minSlider.max = maxSlider.max = state.priceCeiling;
    minSlider.step = maxSlider.step = Math.max(1, Math.round((state.priceCeiling - state.priceFloor) / 500) * 5);
    minSlider.value = state.priceFloor;
    maxSlider.value = state.priceCeiling;
    const updateLabels = () => {
      const lbl = document.getElementById('catPriceLabel');
      if (lbl) lbl.textContent = `${Number(state.minPrice).toLocaleString('ar-EG')} — ${Number(state.maxPrice).toLocaleString('ar-EG')} ج.م`;
    };
    minSlider.addEventListener('input', () => {
      let v = Number(minSlider.value);
      if (v > state.maxPrice) { v = state.maxPrice; minSlider.value = v; }
      state.minPrice = v;
      updateLabels();
      state.catVisibleCount = 16;
      state.catGridDirty = true;
      renderCategoryPageGrid();
    });
    maxSlider.addEventListener('input', () => {
      let v = Number(maxSlider.value);
      if (v < state.minPrice) { v = state.minPrice; maxSlider.value = v; }
      state.maxPrice = v;
      updateLabels();
      state.catVisibleCount = 16;
      state.catGridDirty = true;
      renderCategoryPageGrid();
    });
    updateLabels();
  }

  const sortSel = document.getElementById('catSortSelect');
  if (sortSel && !sortSel.dataset.bound) {
    sortSel.dataset.bound = '1';
    sortSel.value = state.sortBy;
    sortSel.addEventListener('change', () => {
      state.sortBy = sortSel.value;
      state.catVisibleCount = 16;
      state.catGridDirty = true;
      renderCategoryPageGrid();
    });
  }

  const resetBtn = document.getElementById('catFiltersReset');
  if (resetBtn && !resetBtn.dataset.bound) {
    resetBtn.dataset.bound = '1';
    resetBtn.addEventListener('click', () => {
      state.minPrice = state.priceFloor;
      state.maxPrice = state.priceCeiling;
      state.sortBy = 'popular';
      state.catVisibleCount = 16;
      state.catGridDirty = true;
      if (minSlider) minSlider.value = state.priceFloor;
      if (maxSlider) maxSlider.value = state.priceCeiling;
      if (minSlider || maxSlider) {
        const lbl = document.getElementById('catPriceLabel');
        if (lbl) lbl.textContent = `${Number(state.minPrice).toLocaleString('ar-EG')} — ${Number(state.maxPrice).toLocaleString('ar-EG')} ج.م`;
      }
      if (sortSel) sortSel.value = 'popular';
      renderCategoryPageGrid();
    });
  }

  // One delegated click handler on the persistent wrap: re-renders replace the
  // button element, but clicks keep working through the wrap itself.
  const loadMoreWrap = document.getElementById('catLoadMoreWrap');
  if (loadMoreWrap && !loadMoreWrap.dataset.catDelegated) {
    loadMoreWrap.dataset.catDelegated = '1';
    loadMoreWrap.addEventListener('click', (event) => {
      if (!event.target.closest('#catLoadMoreBtn')) return;
      state.catVisibleCount += CATALOG_PAGE_SIZE;
      renderCategoryPageGrid();
    });
  }

  renderCategoryPageGrid();
  initScrollReveal();
}

function renderCategoryPageGrid() {
  const grid = document.getElementById('categoryProductsGrid');
  if (!grid) return;

  // The static HTML ships the whole grid pre-rendered. While the visitor has
  // not touched any filter, keep that baked grid in charge — even while the
  // catalogue is still loading — instead of wiping it with a skeleton: hide
  // cards past the visible count on the baked order itself. Re-renders never
  // rebuild the button, so clicks stay stable.
  const staticCards = grid.querySelectorAll(':scope > article[data-product-id]');
  const bakedCount = staticCards.length;
  const filtersAtDefault = (
    !state.catGridDirty &&
    !String(state.searchQuery || '').trim() &&
    !state.subLabel &&
    state.sortBy !== 'price-asc' && state.sortBy !== 'price-desc' &&
    state.sortBy !== 'rating' && state.sortBy !== 'name-asc' &&
    state.sortBy !== 'discount' && state.sortBy !== 'newest' &&
    Number(state.minPrice) <= Number(state.priceFloor || 0) &&
    Number(state.maxPrice) >= Number(state.priceCeiling || 0)
  );
  if (bakedCount > 0 && filtersAtDefault) {
    state.categoryPageList = Array.from(staticCards, el => el.dataset.productId);
    staticCards.forEach((el, i) => { el.hidden = i >= state.catVisibleCount; });
    const more = document.getElementById('catLoadMoreWrap');
    if (more) {
      const rest = bakedCount - Math.min(state.catVisibleCount, bakedCount);
      more.innerHTML = rest > 0
        ? `<button type="button" class="btn btn-outline-gold" id="catLoadMoreBtn">عرض المزيد (${rest.toLocaleString('ar-EG')} منتج)</button>`
        : '';
    }
    return;
  }

  const countEl = document.getElementById('catPageCount');
  const all = state.products.filter(p => !isProductHidden(p) && doesProductMatchCategory(p, state.activeCategory));
  const list = getFilteredProducts();

  // IDs of the filtered list, used to validate the pre-rendered static cards.
  state.categoryPageList = list.map(p => p.id);

  if (countEl) {
    countEl.textContent = `${list.length.toLocaleString('ar-EG')} منتج في هذا القسم`;
  }
  const rangeNote = document.getElementById('catPriceRangeNote');
  if (rangeNote) {
    rangeNote.textContent = list.length === all.length
      ? ''
      : `معروض بعد الفرز والسعر: ${list.length.toLocaleString('ar-EG')} من ${all.length.toLocaleString('ar-EG')}`;
  }

  if (!list.length) {
    // Unknown / removed category (e.g. an outdated ?cat= link): show a helpful
    // message with the real categories instead of the filter-reset notice.
    const knownCats = (state.categories.length ? state.categories : DEFAULT_CATEGORIES)
      .filter(cat => cat && !GRID_SKIP_CATEGORIES.has(cat.id));
    const catExists = knownCats.some(cat => {
      const ids = [cat.id, ...((cat.subItems || []).map(s => (s.sCat || s.cat)))];
      return ids.includes(String(state.activeCategory || '').toLowerCase());
    }) || state.activeCategory === 'all';
    const catHasProducts = all.length > 0;

    if (!catExists || !catHasProducts) {
      if (countEl) countEl.textContent = '';
      const rangeNoteEl = document.getElementById('catPriceRangeNote');
      if (rangeNoteEl) rangeNoteEl.textContent = '';
      grid.innerHTML = `
        <div class="catalog-empty">
          <i class="fa-solid fa-box-open"></i>
          <p>${catExists
            ? `القسم «${escapeHTML(String(state.activeCategory))}» مش متاح حاليًا — تصفّح أقسامنا المتاحة:`
            : 'القسم ده مش موجود — تصفّح أقسامنا المتاحة:'}</p>
          <div class="catalog-empty-links" style="display:flex; gap:0.6rem; flex-wrap:wrap; justify-content:center;">
            ${knownCats.map(cat => `<a class="btn btn-outline-gold" href="${categoryHref(cat.id)}">${escapeHTML(cat.name || cat.id)}</a>`).join('')}
          </div>
          <a class="btn btn-outline-gold" href="/">الرئيسية</a>
        </div>`;
      const more = document.getElementById('catLoadMoreWrap');
      if (more) more.innerHTML = '';
      return;
    }

    grid.innerHTML = `
      <div class="catalog-empty">
        <i class="fa-solid fa-box-open"></i>
        <p>مفيش منتجات مطابقة في هذا القسم بالفلتر الحالي.</p>
        <button type="button" id="catEmptyReset" class="btn btn-outline-gold">إعادة ضبط الفلتر</button>
      </div>`;
    const emptyReset = document.getElementById('catEmptyReset');
    if (emptyReset) emptyReset.addEventListener('click', () => {
      const btn = document.getElementById('catFiltersReset');
      if (btn) btn.click();
    });
    const more = document.getElementById('catLoadMoreWrap');
    if (more) more.innerHTML = '';
    return;
  }

  const visible = list.slice(0, state.catVisibleCount);
  grid.innerHTML = visible.map((p, idx) => buildProductCardHTML(p, idx)).join('');
  if (typeof observeNewElements === 'function') observeNewElements();

  const more = document.getElementById('catLoadMoreWrap');
  if (more) {
    more.innerHTML = list.length > visible.length
      ? `<button type="button" class="btn btn-outline-gold" id="catLoadMoreBtn">عرض المزيد (${(list.length - visible.length).toLocaleString('ar-EG')} منتج)</button><div id="catLoadMoreSentinel" aria-hidden="true" style="height:1px;"></div>`
      : '';
    const btn = document.getElementById('catLoadMoreBtn');
    if (btn) btn.addEventListener('click', () => {
      state.catVisibleCount += CATALOG_PAGE_SIZE;
      renderCategoryPageGrid();
    });
    observeLoadMore(document.getElementById('catLoadMoreSentinel'), () => {
      state.catVisibleCount += CATALOG_PAGE_SIZE;
      renderCategoryPageGrid();
    });
  }
}

function initScrollReveal() {
  revealObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        revealObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.08, rootMargin: '0px 0px -30px 0px' });

  observeNewElements();
}

function observeNewElements() {
  if (!revealObserver) return;
  document.querySelectorAll('.section-head:not(.reveal-up), .trust-item:not(.reveal-up), .feature-card:not(.reveal-up), .bundle-shell:not(.reveal-up)').forEach((el, idx) => {
    el.classList.add('reveal-up');
    el.style.setProperty('--delay', `${(idx % 5) * 45}ms`);
  });
  document.querySelectorAll('.reveal-up:not(.is-visible)').forEach(el => {
    revealObserver.observe(el);
  });
  bind3DProductCards();
}

function bind3DProductCards() {
  if (!window.matchMedia('(min-width: 992px)').matches) return;
  document.querySelectorAll('.product-card:not([data-tilt-bound])').forEach(card => {
    card.setAttribute('data-tilt-bound', '1');
    card.addEventListener('mousemove', (e) => {
      const r = card.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width;
      const py = (e.clientY - r.top) / r.height;
      const rx = ((py - 0.5) * -7).toFixed(2);
      const ry = ((px - 0.5) * 8).toFixed(2);
      card.style.transform = `translateY(-8px) rotateX(${rx}deg) rotateY(${ry}deg)`;
      card.style.setProperty('--card-mx', `${(px * 100).toFixed(1)}%`);
      card.style.setProperty('--card-my', `${(py * 100).toFixed(1)}%`);
    });
    card.addEventListener('mouseleave', () => {
      card.style.transform = '';
    });
  });
}

// ==================== INTERACTIVE PRODUCT EXHIBITION STAGE (3D PEDESTAL & REAL PRODUCT) ====================
function revealHeroPending() {
  const section = document.getElementById('heroShowcaseSection');
  if (!section || section.dataset.revealScheduled) return;
  section.dataset.revealScheduled = '1';
  const fallback = section.querySelector('.hero-lcp-fallback');
  const reveal = () => requestAnimationFrame(() => requestAnimationFrame(() => section.classList.remove('hero-pending')));
  if (!fallback) {
    section.classList.remove('hero-pending');
    return;
  }
  // Let the static hero photo paint at least once before the live hero replaces it,
  // so the Largest Contentful Paint always lands on that first, cached image.
  const decoded = fallback.decode ? fallback.decode().catch(() => {}) : Promise.resolve();
  decoded.then(reveal);
}

function initHeroShowcase() {
  renderHeroSlide(0);
  startHeroLoop();

  const stage = document.getElementById('heroStudioStage');
  const rig = document.getElementById('hero3DRig');
  const card = document.getElementById('heroGalleryCard');
  const frame = document.getElementById('heroProductFrame');
  const pedShadow = document.getElementById('heroPedestalShadow');

  if (!stage) return;

  // The entrance animation uses fill-mode "both", which pins the inline
  // parallax transform. Drop the class once it has played so the product can
  // still rotate under the cursor on every later slide.
  if (frame) {
    frame.addEventListener('animationend', (e) => {
      if (e.animationName === 'stageProductTransition') frame.classList.remove('stage-switching');
    });
  }

  // Pause the rotation while the visitor is picking a product or reading the
  // price badge, but not simply because the cursor is over the stage.
  pauseHeroWhileHovering(document.getElementById('heroNavStrip'));
  pauseHeroWhileHovering(document.getElementById('heroFloatPriceBadge'));
  const heroSection = document.getElementById('heroShowcaseSection');
  state.heroPrefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (heroSection) {
    heroSection.addEventListener('pointerdown', () => { state.heroEngaged = true; syncHeroPlayback(); }, { passive: true });
    heroSection.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;
      e.preventDefault();
      // RTL: the left arrow moves forward to the next product.
      stepHeroSlide(e.key === 'ArrowLeft' ? 1 : -1);
    });
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver((entries) => {
        state.heroInView = !!entries[0]?.isIntersecting;
        syncHeroPlayback();
      }, { threshold: 0.15 });
      observer.observe(heroSection);
    }
    // The slideshow advances only after the visitor interacts with the hero:
    // auto-advancing swaps in a new large product photo, which the browser
    // records as a late Largest Contentful Paint.
  }
  document.addEventListener('visibilitychange', syncHeroPlayback);
  syncHeroPlayback();

  let isDraggingStage = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let currentRotY = 0;
  let currentRotX = 0;

  const applyStageTransform = (rotX, rotY, glareX = 50, glareY = 42) => {
    if (rig) {
      rig.style.transform = `rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg)`;
    }
    if (card) {
      card.style.setProperty('--glare-x', `${glareX.toFixed(1)}%`);
      card.style.setProperty('--glare-y', `${glareY.toFixed(1)}%`);
    }
    if (frame) {
      frame.style.transform = `translate3d(${(rotY * -0.9).toFixed(1)}px, ${(rotX * 0.7).toFixed(1)}px, 44px)`;
    }
    if (pedShadow) {
      pedShadow.style.transform = `translate3d(${(rotY * 1.1).toFixed(1)}px, ${(rotX * -0.5).toFixed(1)}px, 0) scale(${1 - Math.abs(rotY) * 0.003})`;
    }
  };

  // Pointer parallax only — hovering the stage must not stop the slideshow,
  // otherwise the products look frozen as soon as the cursor rests on them.
  stage.addEventListener('mouseenter', () => {
    stage.classList.add('is-interacting');
  });

  stage.addEventListener('mouseleave', () => {
    isDraggingStage = false;
    stage.classList.remove('is-interacting', 'is-dragging');
    currentRotX = 0;
    currentRotY = 0;
    if (rig) rig.style.transform = '';
    if (frame) frame.style.transform = '';
    if (pedShadow) pedShadow.style.transform = '';
  });

  stage.addEventListener('mousedown', (e) => {
    if (e.target.closest('button, a, .exploded-layer-card, .stage-hotspot-pin')) return;
    isDraggingStage = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    state.heroPaused = true;
    stage.classList.add('is-dragging');
    syncHeroPlayback();
  });

  window.addEventListener('mouseup', () => {
    if (isDraggingStage) {
      isDraggingStage = false;
      state.heroPaused = false;
      stage.classList.remove('is-dragging');
      syncHeroPlayback();
    }
  });

  stage.addEventListener('mousemove', (e) => {
    const r = (card || stage).getBoundingClientRect();
    if (!r.width || !r.height) return;
    const px = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const py = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));

    if (isDraggingStage) {
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      currentRotY = Math.max(-24, Math.min(24, dx * 0.14));
      currentRotX = Math.max(-12, Math.min(12, dy * -0.08));
      applyStageTransform(currentRotX, currentRotY, px * 100, py * 100);
    } else if (window.matchMedia('(min-width: 992px)').matches) {
      const x = px - 0.5;
      const y = py - 0.5;
      const rotX = y * -9;
      const rotY = x * 12;
      applyStageTransform(rotX, rotY, px * 100, py * 100);
    }
  });

  // Touch rotation & swipe support on mobile / tablet
  let touchStartX = 0;
  let touchStartY = 0;
  stage.addEventListener('touchstart', (e) => {
    state.heroEngaged = true;
    state.heroPaused = true;
    touchStartX = e.changedTouches[0]?.clientX || 0;
    touchStartY = e.changedTouches[0]?.clientY || 0;
  }, { passive: true });

  stage.addEventListener('touchmove', (e) => {
    const cx = e.changedTouches[0]?.clientX || 0;
    const cy = e.changedTouches[0]?.clientY || 0;
    const dx = cx - touchStartX;
    const dy = cy - touchStartY;
    if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
      const rotY = Math.max(-18, Math.min(18, dx * 0.12));
      const rotX = Math.max(-8, Math.min(8, dy * -0.06));
      applyStageTransform(rotX, rotY, 50 + rotY * 1.5, 45 - rotX * 1.5);
    }
  }, { passive: true });

  stage.addEventListener('touchend', (e) => {
    state.heroPaused = false;
    const dx = (e.changedTouches[0]?.clientX || 0) - touchStartX;
    if (rig) rig.style.transform = '';
    if (frame) frame.style.transform = '';
    if (pedShadow) pedShadow.style.transform = '';
    if (Math.abs(dx) > 65) {
      stepHeroSlide(dx > 0 ? 1 : -1);
    }
  }, { passive: true });
}

const HERO_CYCLE_MS = 6500;
const HERO_TICK_MS = 100;

// The CSS progress bar and the JS countdown must pause on the same events.
function syncHeroPlayback() {
  const section = document.getElementById('heroShowcaseSection');
  if (!section) return;
  const autoplay = state.heroEngaged && !state.heroPrefersReducedMotion;
  section.classList.toggle('hero-autoplay', autoplay);
  section.classList.toggle('is-player-paused', autoplay && (state.heroPaused || document.hidden || !state.heroInView));
}

function startHeroLoop() {
  clearInterval(state.heroTimer);
  state.heroElapsed = 0;
  const section = document.getElementById('heroShowcaseSection');
  if (section) section.style.setProperty('--hero-cycle', `${HERO_CYCLE_MS}ms`);
  const progress = document.querySelector('#heroNavStrip .hero-thumb-item.active .thumb-progress');
  if (progress) {
    progress.style.animation = 'none';
    void progress.offsetWidth;
    progress.style.animation = '';
  }
  syncHeroPlayback();
  state.heroTimer = setInterval(() => {
    if (!state.heroEngaged || state.heroPrefersReducedMotion) return;
    // Never advance while the tab is hidden, the hero is off-screen or the visitor is choosing a slide.
    if (state.heroPaused || document.hidden || !state.heroInView) return;
    const slides = state.heroSlides.length ? state.heroSlides : DEFAULT_HERO_SLIDES;
    if (slides.length < 2) return;
    state.heroElapsed += HERO_TICK_MS;
    if (state.heroElapsed < HERO_CYCLE_MS) return;
    state.heroElapsed = 0;
    renderHeroSlide((state.activeHeroSlide + 1) % slides.length);
  }, HERO_TICK_MS);
}

function pauseHeroWhileHovering(el) {
  if (!el) return;
  el.addEventListener('mouseenter', () => { state.heroEngaged = true; state.heroPaused = true; syncHeroPlayback(); });
  el.addEventListener('mouseleave', () => { state.heroPaused = false; syncHeroPlayback(); });
  el.addEventListener('focusin', () => { state.heroEngaged = true; state.heroPaused = true; syncHeroPlayback(); });
  el.addEventListener('focusout', () => { state.heroPaused = false; syncHeroPlayback(); });
}

window.stepHeroSlide = function(delta) {
  state.heroEngaged = true;
  const slides = state.heroSlides.length ? state.heroSlides : DEFAULT_HERO_SLIDES;
  const next = (state.activeHeroSlide + delta + slides.length) % slides.length;
  renderHeroSlide(next);
  startHeroLoop();
};

window.addHeroActiveProductToCart = function(evt) {
  const slides = state.heroSlides.length ? state.heroSlides : DEFAULT_HERO_SLIDES;
  const s = slides[state.activeHeroSlide];
  if (!s || !s.productId) return;
  addToCartWithAnimation(s.productId, evt, false);
};

window.compareHeroActiveProduct = function() {
  const slides = state.heroSlides.length ? state.heroSlides : DEFAULT_HERO_SLIDES;
  const s = slides[state.activeHeroSlide];
  if (!s || !s.productId) return;
  toggleCompareProduct(s.productId);
  const cmpBtn = document.getElementById('stageCompareBtn');
  if (cmpBtn) cmpBtn.classList.toggle('active', state.compare.includes(s.productId));
};

window.quickViewHeroActiveProduct = function() {
  const slides = state.heroSlides.length ? state.heroSlides : DEFAULT_HERO_SLIDES;
  const s = slides[state.activeHeroSlide];
  if (!s || !s.productId) return;
  if (typeof openQuickView === 'function') {
    openQuickView(s.productId);
  } else {
    openProductPage(s.productId);
  }
};

function renderHeroSlide(index) {
  const slides = state.heroSlides.length ? state.heroSlides : DEFAULT_HERO_SLIDES;
  state.activeHeroSlide = ((index % slides.length) + slides.length) % slides.length;
  const s = slides[state.activeHeroSlide];
  if (!s) return;

  const tagEl = document.getElementById('heroTagText');
  const titleEl = document.getElementById('heroHeading');
  const descEl = document.getElementById('heroDescription');
  const imgWrap = document.getElementById('heroProductFrame');

  if (tagEl) tagEl.textContent = s.tag;

  const counterEl = document.getElementById('heroSlideCounter');
  if (counterEl) {
    const pad = (n) => String(n).padStart(2, '0');
    counterEl.textContent = `${pad(state.activeHeroSlide + 1)} / ${pad(slides.length)}`;
  }

  if (titleEl) {
    titleEl.style.animation = 'none';
    void titleEl.offsetWidth;
    titleEl.style.animation = null;
    titleEl.textContent = s.title;
  }
  if (descEl) {
    descEl.style.animation = 'none';
    void descEl.offsetWidth;
    descEl.style.animation = null;
    descEl.textContent = s.subtitle;
  }

  const mModel = document.getElementById('heroMetricModel');
  const mPower = document.getElementById('heroMetricPower');
  const mCap = document.getElementById('heroMetricCap');
  const mPrice = document.getElementById('heroMetricPrice');
  if (mModel) mModel.textContent = normalizeDigits(s.model);
  if (mPower) mPower.textContent = normalizeDigits(s.power);
  if (mCap) mCap.textContent = normalizeDigits(s.capacity);
  if (mPrice) mPrice.textContent = normalizeDigits(s.price);

  if (imgWrap) {
    imgWrap.classList.remove('stage-switching');
    void imgWrap.offsetWidth;
    imgWrap.classList.add('stage-switching');
    imgWrap.innerHTML = buildHero3DApplianceHTML(s);
    imgWrap.querySelectorAll('img').forEach(img => applyHeroCutout(img, img.getAttribute('src')));
  }

  const galleryCard = document.querySelector('.hero-gallery-card');
  if (galleryCard) {
    galleryCard.classList.toggle('clean-photo-mode', state.hero3DViewMode === 'photo');
    // One-shot spotlight sweep across the stage on every product change.
    galleryCard.classList.remove('is-switching');
    void galleryCard.offsetWidth;
    galleryCard.classList.add('is-switching');
  }

  // Sync compact toolbar mode & explanation arrows buttons
  document.querySelectorAll('#hero3DModeBar .hero-mode-btn[data-mode]').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-mode') === state.hero3DViewMode);
  });

  const inspBtn = document.getElementById('stageInspectBtn');
  if (inspBtn) inspBtn.classList.toggle('active', !!state.heroDrawerOpen && state.hero3DViewMode === 'live');

  const cmpBtn = document.getElementById('stageCompareBtn');
  if (cmpBtn) cmpBtn.classList.toggle('active', state.compare.includes(s.productId));

  const expBtnTxt = document.getElementById('heroExplodeBtnTxt');
  if (expBtnTxt) {
    expBtnTxt.textContent = state.hero3DViewMode === 'exploded' ? 'شرح أجزاء الجهاز' : 'المكونات بالتفصيل';
  }

  const floatTop = document.getElementById('heroFloatTopText');
  const floatBot = document.getElementById('heroFloatBottomText');
  const floatPrice = document.getElementById('heroFloatPriceVal');
  const warrantyTxt = state.settings?.warrantyText || 'ضمان معتمد رسمي من شركة المغربي لمدة سنة';
  if (floatTop) floatTop.textContent = normalizeDigits(`${s.model} • ${s.power}`);
  if (floatBot) floatBot.textContent = warrantyTxt;
  if (floatPrice) floatPrice.textContent = normalizeDigits(s.price || 'شحن مجاني');

  const primaryBtn = document.getElementById('heroShopCatBtn');
  if (primaryBtn) {
    primaryBtn.onclick = () => s.categoryId
      ? selectCategory(s.categoryId, true)
      : document.getElementById('catalogSection')?.scrollIntoView({ behavior: 'smooth' });
  }
  const detailBtn = document.getElementById('heroDetailBtn');
  if (detailBtn) {
    detailBtn.onclick = () => openProductPage(s.productId);
  }

  // Thumbnail sidebar: build the list once, then only move the active state.
  // Rebuilding it on every autoplay tick reloaded the images, re-ran the
  // white-background cutout and reset the rail's scroll position.
  const navStrip = document.getElementById('heroNavStrip');
  if (navStrip) {
    const signature = slides
      .map(item => [item.productId, item.model, item.image, item.price, item.power].join('|'))
      .join('~');
    if (navStrip.dataset.signature !== signature) {
      navStrip.dataset.signature = signature;
      navStrip.innerHTML = slides.map((item, idx) => `
        <div class="hero-thumb-item" onclick="goToHeroSlide(${idx})"
             role="button" tabindex="0" aria-label="معاينة ${escapeHTML(item.model)}"
             onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();goToHeroSlide(${idx})}">
          <div class="thumb-img-box">
            <img src="${escapeHTML(webpAssetUrl(item.image))}" alt="${escapeHTML(item.model)}" data-cutout-key="${escapeHTML(item.productId || '')}" loading="lazy" decoding="async" width="80" height="80" onerror="${imgFallbackOnError()}" />
          </div>
          <div class="thumb-meta-col">
            <div class="thumb-sku-row">
              <span class="thumb-model">${escapeHTML(item.model)}</span>
              <span class="thumb-power">${escapeHTML(item.power)}</span>
            </div>
            <div class="thumb-price">${escapeHTML(item.price)}</div>
          </div>
          <div class="thumb-progress"></div>
        </div>
      `).join('');
      navStrip.querySelectorAll('.thumb-img-box img').forEach(img => applyHeroCutout(img, img.getAttribute('src')));
    }
    const thumbs = navStrip.querySelectorAll('.hero-thumb-item');
    thumbs.forEach((el, idx) => el.classList.toggle('active', idx === state.activeHeroSlide));
    const activeThumb = thumbs[state.activeHeroSlide];
    if (activeThumb && navStrip.dataset.lastActive !== String(state.activeHeroSlide)) {
      navStrip.dataset.lastActive = String(state.activeHeroSlide);
      // scrollIntoView dragged the whole page back up to the hero whenever the
      // slider advanced while a visitor was reading further down, so only the
      // rail itself moves, and only when it actually overflows.
      if (navStrip.scrollWidth > navStrip.clientWidth + 4) {
        const stripRect = navStrip.getBoundingClientRect();
        const thumbRect = activeThumb.getBoundingClientRect();
        const target = navStrip.scrollLeft + (thumbRect.left - stripRect.left)
          - (navStrip.clientWidth - thumbRect.width) / 2;
        if (Math.abs(navStrip.scrollLeft - target) > 4) {
          navStrip.scrollTo({ left: Math.max(0, target), behavior: 'smooth' });
        }
      }
    }
  }

  const dots = document.getElementById('heroDots');
  if (dots) {
    const signature = slides.map(item => item.model).join('|');
    if (dots.dataset.signature !== signature) {
      dots.dataset.signature = signature;
      dots.innerHTML = slides.map((item, idx) => `
        <button type="button" class="hero-dot" onclick="goToHeroSlide(${idx})" aria-label="عرض ${escapeHTML(item.model)}"><span></span></button>
      `).join('');
    }
    dots.querySelectorAll('.hero-dot').forEach((dot, idx) => {
      const active = idx === state.activeHeroSlide;
      dot.classList.toggle('active', active);
      if (active) dot.setAttribute('aria-current', 'true'); else dot.removeAttribute('aria-current');
    });
  }

  // Warm up the next slide's photo while the visitor is still looking at this one.
  const nextSlide = slides[(state.activeHeroSlide + 1) % slides.length];
  if (nextSlide && nextSlide.image) {
    const preload = () => { const img = new Image(); img.decoding = 'async'; img.src = webpAssetUrl(nextSlide.image); };
    if ('requestIdleCallback' in window) requestIdleCallback(preload, { timeout: 1500 }); else setTimeout(preload, 600);
  }

  syncHeroPlayback();
}

window.setHero3DViewMode = function(mode) {
  state.hero3DViewMode = mode;
  renderHeroSlide(state.activeHeroSlide);
  startHeroLoop();
};

window.toggleHero3DExplodeMode = function() {
  state.hero3DViewMode = state.hero3DViewMode === 'exploded' ? 'live' : 'exploded';
  renderHeroSlide(state.activeHeroSlide);
  startHeroLoop();
};

window.toggleHero3DDrawer = function(evt) {
  if (evt) evt.stopPropagation();
  if (state.hero3DViewMode !== 'live') {
    state.hero3DViewMode = 'live';
    state.heroDrawerOpen = true;
  } else {
    state.heroDrawerOpen = !state.heroDrawerOpen;
  }
  renderHeroSlide(state.activeHeroSlide);
};

function detectSlideSimType(s, product) {
  if (s && s.simType) return s.simType;
  const p = product || {};
  const cat = String((s && s.categoryId) || p.category || '').toLowerCase();
  const text = [s && s.title, s && s.subtitle, s && s.model, p.name, p.model, p.shortDesc, p.categoryLabel]
    .filter(Boolean).join(' ').toLowerCase();
  const has = (...words) => words.some(w => text.includes(w));

  if (has('مكنسة', 'vacuum', 'مكنس')) return 'vacuum';
  if (has('ساندوتش', 'وافل', 'sandwich')) return 'sandwich';
  if (has('قلاية', 'ايرفراير', 'air fryer', 'airfryer')) return 'airfryer';
  if (has('قهوة', 'اسبريسو', 'إسبريسو', 'coffee', 'espresso')) return 'coffee';
  if (has('عجان', 'عجانات', 'stand mixer')) return 'mixer';
  if (has('خلاط', 'بلندر', 'blender')) return 'blender';
  if (has('مفرمة', 'فرامة', 'كبة', 'chopper')) return 'chopper';
  if (has('مطحنة', 'توابل', 'grinder')) return 'grinder';
  if (has('عصارة', 'juicer')) return 'juicer';
  if (has('غلاية', 'كاتل', 'kettle')) return 'kettle';
  if (has('مكواة', 'iron', 'steamer')) return 'iron';
  if (has('مجفف شعر', 'استشوار', 'سيشوار', 'hairdryer', 'hair dryer')) return 'hairdryer';
  if (has('مروحة', 'fan')) return 'fan';
  if (has('فرن', 'ميكروويف', 'oven', 'microwave')) return 'oven';
  if (cat === 'airfryer') return 'airfryer';
  return 'generic';
}

const APPLIANCE_PART_POSITIONS = ['top-right', 'mid-left', 'bottom-right', 'bottom-left'];

/* The hero explanation is driven by the product's own technical table: power,
   capacity, control system and accessories come first, in that order, and the
   rest of the table fills any remaining arrow. */
const HERO_SPEC_GROUPS = [
  { label: 'القدرة', icon: 'fa-bolt', match: /^(القدرة|القوة|الواط|الوات)/ },
  { label: 'السعة', icon: 'fa-box-open', match: /^(السعة|الحجم)|سعة|اللترية/ },
  { label: 'نظام التشغيل', icon: 'fa-sliders', match: /^(نظام التشغيل|طريقة التشغيل|نوع التحكم|التحكم|السرعات?|عدد السرعات|مانوال)/ },
  { label: 'الملحقات', icon: 'fa-toolbox', match: /^(الملحقات|القطع|الإكسسوار)/ }
];

function heroSpecParts(product, limit) {
  const specs = (product && product.specs) || {};
  const rows = Object.keys(specs)
    .map(k => [String(k).trim(), String(specs[k] == null ? '' : specs[k]).trim()])
    .filter(([k, v]) => k && v && !/^(الشحن|الضمان|الماركة|الموديل|اللون|الكود|SKU)$/.test(k));
  const taken = new Set();
  const parts = [];
  HERO_SPEC_GROUPS.forEach((group) => {
    if (parts.length >= limit) return;
    const row = rows.find(([k]) => group.match.test(k) && !taken.has(k));
    if (!row) return;
    taken.add(row[0]);
    parts.push({ label: group.label, icon: group.icon, text: row[1], fromSpec: true });
  });
  rows.forEach(([k, v]) => {
    if (parts.length >= limit || taken.has(k)) return;
    const hit = partKeyword(k);
    taken.add(k);
    parts.push({ label: k, icon: hit ? hit[1] : 'fa-circle-info', text: v, fromSpec: true });
  });
  return parts;
}

function specValue(product, keys) {
  const specs = (product && product.specs) || {};
  const entries = Object.keys(specs).map(k => [k.trim(), String(specs[k] == null ? '' : specs[k]).trim()]);
  for (const key of keys) {
    const exact = entries.find(([k]) => k === key);
    if (exact && exact[1]) return exact[1];
  }
  for (const key of keys) {
    const partial = entries.find(([k, v]) => v && k.includes(key));
    if (partial) return partial[1];
  }
  return '';
}

function partValue(template, s, product) {
  let power = (product && product.wattage) || specValue(product, ['القدرة الكهربائية', 'القدرة', 'الوات']) || (s && s.power) || '';
  if (/^\d+$/.test(String(power).trim())) power = `${String(power).trim()} وات`;
  const capacity = (product && product.capacity) || specValue(product, ['السعة', 'سعة', 'الحجم']) || (s && s.capacity) || '';
  const capacityText = /^\d+(?:[.,]\d+)?$/.test(String(capacity).trim()) ? `${String(capacity).trim()} لتر` : capacity;
  const pressure = specValue(product, ['ضغط المضخة', 'الضغط', 'ضغط']);
  const model = (product && product.model) || (s && s.model) || '';
  const raw = String(template);
  // No power/capacity on the product means the whole claim is left out, not
  // filled with a generic phrase the device may not match.
  if ((!power && raw.includes('{power}')) || (!capacityText && raw.includes('{capacity}'))) return '';
  if ((!model && raw.includes('{model}')) || (!pressure && raw.includes('{pressure}'))) return '';
  return raw
    .replace('{power}', power ? valueWithUnit(power, 'وات') : '')
    .replace('{capacity}', capacityText || '')
    .replace('{pressure}', pressure || '')
    .replace('{model}', model || '');
}

function productSpecRows(product, count) {
  const specs = (product && product.specs) || {};
  return Object.keys(specs)
    .map(k => [k.trim(), String(specs[k] == null ? '' : specs[k]).trim()])
    .filter(([k, v]) => v && !/^(الشحن|الضمان|الماركة|اللون)$/.test(k))
    .slice(0, count);
}

const APPLIANCE_PARTS_LIBRARY = {
  airfryer: {
    hot: [
      ['top-right', 'fa-tablet-screen-button', 'شاشة اللمس الذكية', 'برامج طهي متعددة بلمسة واحدة'],
      ['mid-left', 'fa-fan', 'نظام التسخين الهوائي', 'توزيع 360° بقدرة {power}'],
      ['bottom-right', 'fa-box-open', 'الدرج العائلي غير اللاصق', 'سعة {capacity} سهل التنظيف']
    ],
    layers: [
      ['fa-tablet-screen-button', '40px', '01 • الشاشة الذكية', 'لوحة تحكم ديجيتال تاتش LED', 'برامج طهي جاهزة + ضبط وقت وحرارة'],
      ['fa-fan', '30px', '02 • تكنولوجيا الهواء', 'مروحة تربو + هيتر ({power})', 'توزيع هواء ساخن 360° لقرمشة بدون زيت'],
      ['fa-filter', '20px', '03 • تصفية الدهون', 'شبكة شوي لعزل الدهون', 'فتحات دوران هواء لتسوية متكاملة'],
      ['fa-box-open', '10px', '04 • الحلة العائلية', 'درج غير لاصق ({capacity})', 'قابل للفك الكامل والغسيل السريع بأمان']
    ]
  },
  vacuum: {
    hot: [
      ['top-right', 'fa-wind', 'محرك الشفط التوربيني', 'قوة شفط {power}'],
      ['mid-left', 'fa-box-open', 'خزان الغبار القابل للفك', 'سعة {capacity} + فلتر قابل للغسل'],
      ['bottom-right', 'fa-broom', 'رأس الفرشاة متعدد الاستخدام', 'أرضيات + سجاد + باركيه 3×1']
    ],
    layers: [
      ['fa-wind', '40px', '01 • المحرك', 'موتور شفط عالي العزم', 'قوة شفط ثابتة مع مروحة تبريد ذاتية'],
      ['fa-box-open', '30px', '02 • خزان الغبار', 'خزان شفاف سهل التفريغ', 'فصل سريع بضغطة واحدة بدون لمس الأتربة'],
      ['fa-filter', '20px', '03 • نظام الفلترة', 'فلتر HEPA قابل للغسل', 'يحبس الغبار الدقيق والروائح قبل خروج الهواء'],
      ['fa-broom', '10px', '04 • رأس التنظيف', 'رأس 3×1 متعدد الأسطح', 'باركيه + سجاد + زوايا بفرشاة مرنة']
    ]
  },
  coffee: {
    hot: [
      ['top-right', 'fa-mug-hot', 'لوحة التحكم الذكية', 'طحن + إسبريسو + كابتشينو بلمسة'],
      ['mid-left', 'fa-gauge-high', 'مضخة الضغط العالي', 'ضغط {pressure} وكريمة قهوة غنية'],
      ['bottom-right', 'fa-droplet', 'خزان الماء وفوم الحليب', 'سعة {capacity} + صانعة رغوة']
    ],
    layers: [
      ['fa-gear', '40px', '01 • المطحنة', 'مطحنة بن مدمجة متعددة الدرجات', 'طحن طازج قبل كل كوب للحفاظ على النكهة'],
      ['fa-gauge-high', '30px', '02 • المضخة', 'مضخة ضغط عالي لاستخلاص كريمي', 'ضغط ثابت يحافظ على طعم الإسبريسو'],
      ['fa-mug-hot', '20px', '03 • رأس التحضير', 'رأس 4×1 (إسبريسو/كابتشينو/لاتيه)', 'تحويل بين المشروبات بمجرد تدوير الرأس'],
      ['fa-droplet', '10px', '04 • الخزان والفوم', 'خزان ماء قابل للفك + فوم حليب', 'تنظيف سهل ومقبض عازل للحرارة']
    ]
  },
  iron: {
    hot: [
      ['top-right', 'fa-bolt', 'لوحة التحكم والبخار', 'بخار قوي + ضبط حرارة {power}'],
      ['mid-left', 'fa-layer-group', 'القاعدة السيراميك', 'انزلاق سلس بدون التصاق أو حرق'],
      ['bottom-right', 'fa-droplet', 'خزان الماء والرشاش', 'سعة {capacity} + رشاش ماء']
    ],
    layers: [
      ['fa-fire-flame-curved', '40px', '01 • التسخين', 'قاعدة سيراميك حرارية متساوية', 'توزيع حراري موحد مع مؤشر جاهزية مضيء'],
      ['fa-wind', '30px', '02 • البخار', 'فتحات بخار قوية ضد التجاعيد', 'ضربة بخار إضافية لطبقات القماش السميك'],
      ['fa-droplet', '20px', '03 • خزان الماء', 'خزان شفاف قابل للتفريغ', 'رشاش أمامي لترطيب القماش قبل الكي'],
      ['fa-shield-halved', '10px', '04 • الأمان', 'فصل أوتوماتيكي عند السكون', 'مقبض عازل وسلك دوار 360°']
    ]
  },
  hairdryer: {
    hot: [
      ['top-right', 'fa-wind', 'الموتور ومجفف الهواء', 'قدرة {power} + موزع هواء مركّز'],
      ['mid-left', 'fa-temperature-half', 'إعدادات الحرارة والسرعة', '3 حرارة × 2 سرعة + زر هواء بارد'],
      ['bottom-right', 'fa-plug', 'المرفقات والسلك', 'ديفيوزر + سلك دوار وسلك تعليق']
    ],
    layers: [
      ['fa-wind', '40px', '01 • الموتور', 'موتور نحاسي طويل العمر', 'تدفق هواء قوي مع تبريد ذاتي'],
      ['fa-temperature-half', '30px', '02 • التسخين', 'ملفات تسخين متعددة الدرجات', 'حرارة متدرجة مع حماية ضد السخونة الزائدة'],
      ['fa-spray-can-sparkles', '20px', '03 • الأيونات', 'تقنية أيونات ضد الكهرباء الساكنة', 'شعر ناعم ولامع بدون تطاير'],
      ['fa-filter', '10px', '04 • الفلتر', 'شبكة سحب هواء قابلة للفك', 'تنظيف سريع يحافظ على قوة الهواء']
    ]
  },
  kettle: {
    hot: [
      ['top-right', 'fa-temperature-half', 'مؤشر الحرارة والتحكم', 'غليان سريع بقدرة {power}'],
      ['mid-left', 'fa-droplet', 'جسم الغلاية الاستانلس', 'سعة {capacity} بغطاء محكم'],
      ['bottom-right', 'fa-shield-halved', 'قاعدة الأمان', 'فصل أوتوماتيكي + حماية من الجفاف']
    ],
    layers: [
      ['fa-fire-flame-curved', '40px', '01 • التسخين', 'قاعدة تسخين مخفية', 'غليان سريع وصامت'],
      ['fa-shield-halved', '30px', '02 • الأمان', 'فصل تلقائي عند الغليان', 'حماية مزدوجة ضد الحرارة الزائدة والجفاف'],
      ['fa-droplet', '20px', '03 • الوعاء', 'جسم استانلس سهل التنظيف', 'فتحة صب مانعة للتنقيط'],
      ['fa-plug', '10px', '04 • القاعدة', 'قاعدة دوارة 360°', 'سلك مختفي وقبضة باردة']
    ]
  },
  juicer: {
    hot: [
      ['top-right', 'fa-blender-phone', 'ذراع الضغط والفلترة', 'عصر بارد يحفظ الفيتامينات'],
      ['mid-left', 'fa-filter', 'المصفاة الدقيقة', 'فصل العصير عن اللب بكفاءة'],
      ['bottom-right', 'fa-bolt', 'المحرك وفتحة التغذية', 'قدرة {power} + فتحة واسعة']
    ],
    layers: [
      ['fa-bolt', '40px', '01 • الموتور', 'محرك قوي هادئ', 'دوران ثابت للعصر المتواصل'],
      ['fa-filter', '30px', '02 • المصفاة', 'مصفاة استانلس دقيقة', 'استخلاص أعلى نسبة عصير'],
      ['fa-blender-phone', '20px', '03 • الذراع', 'ذراع ضغط بعدة أوضاع', 'أوضاع مخصصة للحمضيات والتفاح'],
      ['fa-box-open', '10px', '04 • الأوعية', 'أوعية عصير ولُبّ منفصلة', 'تنظيف سريع بعد الاستخدام']
    ]
  },
  chopper: {
    hot: [
      ['top-right', 'fa-bowl-food', 'الوعاء الزجاجي', 'سعة {capacity} + غطاء مانع للطرطشة'],
      ['mid-left', 'fa-dharmachakra', 'الشفرات الفولاذية', 'شفرات مزدوجة للفرم والتقطيع'],
      ['bottom-right', 'fa-bolt', 'المحرك وأزرار التشغيل', 'قدرة {power} + تشغيل نبضي']
    ],
    layers: [
      ['fa-bolt', '40px', '01 • الموتور', 'محرك نحاسي قوي', 'تشغيل هادئ مع حماية من السخونة'],
      ['fa-dharmachakra', '30px', '02 • الشفرات', 'شفرات استانلس حادة', 'فرم اللحم والبصل في ثوانٍ'],
      ['fa-bowl-food', '20px', '03 • الوعاء', 'وعاء شفاف سهل التنظيف', 'قاعدة مانعة للانزلاق'],
      ['fa-shield-halved', '10px', '04 • الأمان', 'قفل أمان للغطاء', 'لا يعمل إلا بعد إحكام الغطاء']
    ]
  },
  grinder: {
    hot: [
      ['top-right', 'fa-mortar-pestle', 'وعاء الطحن', 'سعة {capacity} استانلس'],
      ['mid-left', 'fa-dharmachakra', 'شفرات الطحن', 'طحن ناعم للتوابل والقهوة'],
      ['bottom-right', 'fa-bolt', 'المحرك والتحكم', 'قدرة {power} + تشغيل نبضي']
    ],
    layers: [
      ['fa-bolt', '40px', '01 • الموتور', 'محرك سريع الدوران', 'طحن متجانس بدون حرارة زائدة'],
      ['fa-dharmachakra', '30px', '02 • الشفرات', 'شفرات فولاذية 4 حواف', 'طحن التوابل والبن والمكسرات'],
      ['fa-mortar-pestle', '20px', '03 • الوعاء', 'وعاء استانلس قابل للفك', 'غسيل سريع وآمن'],
      ['fa-shield-halved', '10px', '04 • الأمان', 'قفل غطاء وحماية حرارية', 'تشغيل آمن بضغطة']
    ]
  },
  fan: {
    hot: [
      ['top-right', 'fa-fan', 'المروحة والريش', 'تدفق هواء قوي بقدرة {power}'],
      ['mid-left', 'fa-sliders', 'السرعات والتحكم', '3 سرعات + دوران تلقائي'],
      ['bottom-right', 'fa-arrows-up-down', 'الحامل القابل للتعديل', 'ارتفاع وزاوية حسب الاستخدام']
    ],
    layers: [
      ['fa-fan', '40px', '01 • الريش', 'ريش متوازنة قليلة الضوضاء', 'تيار هواء ثابت حتى على أقل سرعة'],
      ['fa-bolt', '30px', '02 • الموتور', 'محرك نحاسي هادئ', 'تشغيل طويل بدون سخونة'],
      ['fa-sliders', '20px', '03 • التحكم', 'مفاتيح سرعات وتأرجيح', 'تغطية الغرفة بحركة تلقائية'],
      ['fa-shield-halved', '10px', '04 • الأمان', 'شبكة حماية وأرضية ثابتة', 'قاعدة موزونة تمنع الاهتزاز']
    ]
  }
};


/* Parts shown in "شرح أجزاء المنتج" and "المكونات بالتفصيل" are read from the
   product's own description and specs, so the explanation always matches what
   the product page says instead of a fixed script per appliance type. */
const PART_KEYWORDS = [
  [/لوح|ألواح|غيار|وافل|جريل|دونات/, 'fa-layer-group', 'الألواح والإكسسوار'],
  [/وات|واط|قدرة|قوة/, 'fa-bolt', 'القدرة'],
  [/سعة|لتر|حجم/, 'fa-box-open', 'السعة'],
  [/شاشة|تاتش|ديجيتال|رقمي|برامج|تايمر/, 'fa-tablet-screen-button', 'التحكم والبرامج'],
  [/سخان|تسخين|حرار|بخار/, 'fa-fire-flame-curved', 'التسخين'],
  [/شفر|تيتانيوم|جرش|طحن|عجن|خفق|كبة/, 'fa-dharmachakra', 'الشفرات والتحضير'],
  [/مروحة|هواء|كونفكشن|توزيع/, 'fa-fan', 'توزيع الهواء'],
  [/ستانلس|تيفال|خام|معدن|زجاج|سيراميك/, 'fa-gem', 'الخامات'],
  [/مقبض|قفل|أمان|عزل|حماية/, 'fa-shield-halved', 'الأمان'],
  [/فلتر|تنظيف|غسيل|قابل للفك|سهل/, 'fa-filter', 'التنظيف'],
  [/ضمان|سنة/, 'fa-shield-halved', 'الضمان'],
  [/دورق|حلة|وعاء|درج|سلة/, 'fa-jar', 'الوعاء'],
  [/طهي|الأكل|الطعام|مقرمش|ذهبي/, 'fa-utensils', 'الطهي والنتيجة'],
  [/عائل|أطفال|تجمعات/, 'fa-house', 'مناسب للعائلة'],
  [/بيت|كافيه|مطعم|محل/, 'fa-shop', 'الاستخدام'],
  [/شفاف|نافذة|متابعة/, 'fa-eye', 'المتابعة أثناء الطهي'],
  [/درجة|حرارة|حرار|سخان/, 'fa-temperature-half', 'الحرارة'],
  [/هادئ|صوت/, 'fa-volume-low', 'الهدوء'],
  [/خفيف|وزن/, 'fa-feather', 'الوزن'],
  [/سلك|كابل/, 'fa-plug', 'السلك']
];

function descriptionChunks(product, s) {
  const features = product && Array.isArray(product.features) ? product.features : [];
  const raw = [
    product && product.shortDesc,
    product && product.description,
    features.join(' • '),
    s && s.subtitle
  ].filter(Boolean).join(' • ');
  if (!raw) return [];
  const normalize = (t) => t.replace(/[\s-]/g, '').toUpperCase();
  const model = product && product.model ? normalize(String(product.model)) : '';
  const promo = /تكة ستور|توصيل مجاني|معاينة قبل الاستلام|اطلب|خصم|سعر/;
  // Links are removed before any splitting: a video URL contains "?" and the
  // sentence splitter would keep a fragment such as "be/YzoGEYQnMFg" as a part.
  const clean = (t) => String(t)
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/www\.\S+/g, ' ')
    .replace(/\?{2,}|�+/g, ' ')
    .replace(/[•|]+/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{2B00}-\u{2BFF}]/gu, ' ')
    // Some descriptions write "…(وافل – جريل – ساندوتش)تقدري…" with no space
    // after the bracket, which glues two words into one.
    .replace(/\)(?=\S)/g, ') ')
    .replace(/(\S)\(/g, '$1 (')
    .replace(/،(?=\S)/g, '، ')
    .replace(/\s+/g, ' ')
    .trim();
  const sentences = clean(raw).split(/[.؛!?؟…\n]+/).map(clean).filter(Boolean);
  const clauses = [];
  sentences.forEach((sentence) => {
    // A long sentence usually lists several features separated by commas;
    // splitting keeps each callout a complete, readable phrase.
    const pieces = sentence.length <= 110 ? [sentence] : sentence.split(/\s*[،,؛:]\s*/);
    const merged = [];
    pieces.map(clean).filter(Boolean).forEach((piece) => {
      // A piece that starts with a conjunction or is very short is the tail of
      // the phrase before it ("… ساندوتشات سخنة، وافل مقرمش، أو جريل …"), so it
      // is joined back instead of becoming a callout of its own.
      const fragment = /^(أو|و|أما|بل|لكن|ثم|حتى|سواء)\s/.test(piece) || piece.length < 25;
      if (fragment && merged.length) merged[merged.length - 1] += `، ${piece}`;
      else merged.push(piece);
    });
    merged.forEach((piece) => {
      if (piece.length >= 25) clauses.push(piece);
    });
  });
  const seen = new Set();
  // The product's own name at the start of a clause ("ساندوتش ميكر سوكاني
  // KJ-852 بييجي بـ 3 ألواح …") repeats the title; it is stripped so the
  // sentence itself, which does explain parts, is kept.
  const nameWords = String((product && product.name) || '').trim().split(/\s+/).slice(0, 3);
  const modelText = String((product && product.model) || '').trim();
  const stripName = (text) => {
    let words = text.split(/\s+/);
    let k = 0;
    while (k < nameWords.length && words[k] === nameWords[k]) k += 1;
    if (k >= 3) words = words.slice(k);
    let t = words.join(' ');
    if (modelText) {
      const escaped = modelText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      t = t.replace(new RegExp(`^\\s*${escaped}\\s*`, 'i'), '');
    }
    return t.replace(/^[-–—:،,)\s]+/, '').trim();
  };
  const unique = clauses
    .map((c) => stripName(c.replace(/^(و|ثم|كما|مع)\s+/, '').replace(/\s+/g, ' ').trim())
      .replace(/^(وده|ده|كمان|أيضًا|معناه|يعني|بمعنى)\s+/, ''))
    .filter((c) => c.length >= 25 && !seen.has(c) && seen.add(c))
    // A clause opening with "سواء …" only lists examples of what you can cook;
    // it explains no part of the appliance.
    .filter((c) => !/^سواء\s/.test(c))
    // A clause left starting with a figure ("3×1 بقدرة 1400 وات هو الحل …")
    // only reads as an unfinished sentence after the name was stripped.
    .filter((c) => !/^([\d\u0660-\u0669]|[A-Za-z])/.test(c))
    // A short line that only repeats the model says nothing about a part; a
    // longer one that mentions it mid-way is still a real feature sentence.
    .filter((c) => !promo.test(c) && !(model && normalize(c).includes(model) && c.length < 70));
  // One clause per part: the callouts explain different parts, so two clauses
  // sharing a label (say two about the plates) become one. Marketing lines with
  // no part in them are skipped.
  const vague = /معمول مخصوص|الحل المثالي|كل حاجة|جهاز واحد|مخصوص ليكي|أنيق وصغير|بكل سهولة|مساعدك|يوفر عليكي|هتحصلي|مساحة وفلوس/;
  const picked = [];
  const usedLabels = new Set();
  // Labelled clauses first, so a fragment that matches no part never pushes a
  // real part explanation out of the callouts.
  unique.forEach((c) => {
    if (vague.test(c)) return;
    const hit = partKeyword(c);
    if (!hit) return;
    if (usedLabels.has(hit[2])) return;
    usedLabels.add(hit[2]);
    picked.push(c);
  });
  unique.forEach((c) => {
    if (picked.length >= 4) return;
    if (vague.test(c) || picked.includes(c)) return;
    picked.push(c);
  });
  return picked.slice(0, 4);
}

function partKeyword(text) {
  // A sentence may name the appliance itself ("قلاية ديجيتال مزودة بـ 2 سخان")
  // or a control ("ديجيتال") before the part it explains; real parts and
  // features therefore win over the control/appliance wording, and among them
  // the one named earliest wins.
  const priority = ['التسخين', 'الشفرات والتحضير', 'الألواح والإكسسوار', 'الوعاء', 'الأمان', 'الخامات', 'توزيع الهواء'];
  const found = [];
  PART_KEYWORDS.forEach((entry) => {
    const m = entry[0].exec(String(text));
    if (m) found.push({ entry, at: m.index });
  });
  if (!found.length) return null;
  found.sort((a, b) => a.at - b.at);
  const strong = found.find((f) => priority.includes(f.entry[2]));
  return (strong || found[0]).entry;
}

function partFromClause(clause) {
  const hit = partKeyword(clause);
  return {
    label: hit ? hit[2] : 'مميزات',
    icon: hit ? hit[1] : 'fa-star',
    text: clause.length > 96 ? `${clause.slice(0, 94).replace(/\s+\S*$/, '').trim()}…` : clause
  };
}

function buildProductParts(product, s, count) {
  const target = Math.max(1, count || 3);
  const parts = [];
  const usedLabels = new Set();
  const push = (label, icon, text, fromSpec) => {
    // "القدرة" and "القدرة الكهربائية" (or "السعة" and "السعة اللترية") explain
    // the same thing, so they count as one part.
    const group = String(label || '')
      .replace(/^(عدد|خامة|نوع)\s+/, '')
      .replace(/(الكهربائية|اللترية|الفعّالة)/g, '')
      .replace(/^الحجم$/, 'السعة')
      .replace(/\s+/g, ' ')
      .trim();
    if (!label || !text || usedLabels.has(group) || parts.length >= target) return;
    usedLabels.add(group);
    parts.push({ label, icon, text: String(text), fromSpec: !!fromSpec });
  };

  heroSpecParts(product, target).forEach((part) => {
    push(part.label, part.icon, part.text, true);
  });

  descriptionChunks(product, s).slice(0, 2).forEach((clause) => {
    const part = partFromClause(clause);
    push(part.label, part.icon, part.text);
  });

  productSpecRows(product, target).forEach(([label, value]) => {
    // The model and brand repeat the product's own name, so they say nothing
    // about a part of the appliance.
    if (/^(الموديل|الماركة|الكود|SKU)$/i.test(String(label).trim())) return;
    const hit = partKeyword(label);
    push(label, hit ? hit[1] : 'fa-circle-info', value, true);
  });

  const withUnit = (value, unit) => {
    if (!value) return '';
    const text = String(value).trim();
    return /[^\d.,\s]/.test(text) ? text : `${text} ${unit}`;
  };
  [
    [withUnit(product && product.wattage, 'وات'), 'fa-bolt', 'القدرة'],
    [withUnit(product && product.capacity, 'لتر'), 'fa-box-open', 'السعة'],
    [product && product.warranty, 'fa-shield-halved', 'الضمان']
  ].forEach(([value, icon, label]) => push(label, icon, value, true));

  return parts;
}

function specFieldGroup(label) {
  const name = String(label || '').trim();
  // "عدد القطع" is the accessories field even though the group pattern is
  // anchored on "القطع", so a key may match anywhere in its name.
  const group = HERO_SPEC_GROUPS.find(item => item.match.test(name))
    || HERO_SPEC_GROUPS.find(item => new RegExp(item.match.source.replace(/^\^/, '')).test(name));
  if (group) return group.label;
  const hit = partKeyword(name);
  return hit ? hit[2] : '';
}

/* The dashboard stores the label it showed, but the product's technical table
   may name the same field slightly differently ("القدرة" against "القدرة
   الكهربائية"). Resolve the pick against the real keys instead of dropping the
   arrow, then fall back to the field's own group. */
function findSpecField(specs, wanted) {
  const keys = Object.keys(specs || {}).filter(key => String(specs[key] == null ? '' : specs[key]).trim());
  if (!wanted || !keys.length) return '';
  const name = String(wanted).trim();
  const exact = keys.find(key => key.trim() === name);
  if (exact) return exact;
  const sameGroup = specFieldGroup(name);
  if (sameGroup) {
    const byGroup = keys.find(key => specFieldGroup(key) === sameGroup);
    if (byGroup) return byGroup;
  }
  return keys.find(key => key.includes(name) || name.includes(key.trim())) || '';
}

function hotspotsFromSelectedSpecs(product, fields) {
  const specs = (product && product.specs) || {};
  const parts = [];
  const seen = new Set();
  (fields || []).forEach((key) => {
    const field = findSpecField(specs, key);
    if (!field || seen.has(field)) return;
    seen.add(field);
    const hit = partKeyword(key);
    parts.push({
      key: field,
      label: String(key).trim(),
      icon: hit ? hit[1] : 'fa-circle-info',
      val: String(specs[field]).trim()
    });
  });
  return parts.slice(0, 4);
}

function getHotspotsForAppliance(type, s, product, selectedFields) {
  const lib = APPLIANCE_PARTS_LIBRARY[type];
  const chosen = Array.isArray(selectedFields) ? hotspotsFromSelectedSpecs(product, selectedFields) : [];
  if (chosen.length) {
    // The hero always shows four arrows: a picked field this product does not
    // carry must not leave the explanation short, so the rest of the technical
    // table (then the description) fills the empty places.
    const usedValues = new Set(chosen.map(part => part.val));
    const fillFrom = (parts) => (parts || []).forEach((part) => {
      const text = part.text || part.val;
      if (chosen.length >= 4 || !text || usedValues.has(text)) return;
      usedValues.add(text);
      chosen.push({ icon: part.icon, label: part.label, val: text });
    });
    if (chosen.length < 4) fillFrom(heroSpecParts(product, 8));
    if (chosen.length < 4) fillFrom(buildProductParts(product, s, 8));
    return chosen.slice(0, 4).map((part, i) => ({
      pos: APPLIANCE_PART_POSITIONS[i],
      icon: part.icon,
      label: part.label,
      val: part.val
    }));
  }
  const descParts = buildProductParts(product, s, 4);
  if (descParts.length >= 2) {
    const usedLabels = new Set();
    const list = descParts.map((part, i) => {
      const val = part.text.length > 72
        ? `${part.text.slice(0, 72).replace(/\s+\S*$/, '').trim()}…`
        : part.text;
      // The label must name a part the reader can see in the callout, so a
      // description clause is relabelled from its shown text; a spec row
      // already carries a precise label ("عدد الغيارات") and keeps it. Two
      // callouts never carry the same label: the second falls back to its own.
      const shown = part.fromSpec ? null : partKeyword(val);
      let label = shown ? shown[2] : part.label;
      let icon = shown ? shown[1] : part.icon;
      if (usedLabels.has(label) && !usedLabels.has(part.label)) {
        label = part.label;
        icon = part.icon;
      }
      usedLabels.add(label);
      return { pos: APPLIANCE_PART_POSITIONS[i], icon, label, val };
    });
    // The product's own description and specs are the source of truth here:
    // topping up from the type library would contradict the product (a 3-plate
    // sandwich maker shown with the library's "7 plates" text), so it is left out.
    return list;
  }
  if (lib) {
    const list = lib.hot.map(([pos, icon, label, val]) => ({
      pos,
      icon,
      label: partValue(label, s, product),
      val: partValue(val, s, product)
    })).filter(item => item.label && item.val);
    // A library entry only fills the fourth arrow when the product's technical
    // table has no field of its own for it.
    if (list.length < 4) {
      const used = new Set(list.map(item => item.label));
      heroSpecParts(product, 4).forEach((part) => {
        if (list.length >= 4 || used.has(part.label)) return;
        used.add(part.label);
        list.push({
          pos: APPLIANCE_PART_POSITIONS[list.length],
          icon: part.icon,
          label: part.label,
          val: part.text
        });
      });
    }
    return list;
  }
  if (type === 'generic') {
    const rows = productSpecRows(product, 4);
    if (rows.length) {
      const icons = ['fa-circle-info', 'fa-gears', 'fa-shield-halved', 'fa-toolbox'];
      return rows.map((row, i) => ({ pos: APPLIANCE_PART_POSITIONS[i], icon: icons[i] || 'fa-circle-info', label: row[0], val: row[1] }));
    }
    return [
      { pos: 'top-right', icon: 'fa-tag', label: 'الموديل', val: partValue('{model}', s, product) },
      { pos: 'mid-left', icon: 'fa-bolt', label: 'القدرة الكهربائية', val: partValue('{power}', s, product) },
      { pos: 'bottom-right', icon: 'fa-shield-halved', label: 'الضمان', val: (product && product.warranty) || 'ضمان سنة معتمد من المغربي' }
    ];
  }
  if (type === 'sandwich') {
    return [
      { pos: 'top-right', icon: 'fa-fire-flame-curved', label: 'لمبات البيان والتسخين', val: `تسخين مزدوج ${s.power || '750W-1400W'}` },
      { pos: 'mid-left', icon: 'fa-layer-group', label: 'الألواح القابلة للفك', val: 'ألواح تيفال قابلة للتبديل بضغطة زر' },
      { pos: 'bottom-right', icon: 'fa-shield-halved', label: 'مقبض الأمان والعزل', val: 'عازل للحرارة + قفل محكم' }
    ];
  }
  if (type === 'blender') {
    return [
      { pos: 'top-right', icon: 'fa-jar', label: 'الدورق العملاق', val: '2.5 لتر مضاد للكسر + كبة' },
      { pos: 'mid-left', icon: 'fa-dharmachakra', label: 'الشفرات والتروس', val: '6 شفرات تيتانيوم لجرش الثلج' },
      { pos: 'bottom-right', icon: 'fa-sliders', label: 'لوحة التحكم والمحرك', val: `${s.power || '6000W'} + سرعات تربو` }
    ];
  }
  if (type === 'oven') {
    return [
      { pos: 'top-right', icon: 'fa-tv', label: 'شاشة التحكم الرقمية', val: 'برامج ذكية + تايمر وحرارة 230°C' },
      { pos: 'mid-left', icon: 'fa-drumstick-bite', label: 'الشواية والمروحة', val: 'شواية دوارة 360° + مروحة توزيع' },
      { pos: 'bottom-right', icon: 'fa-fire-burner', label: 'سخانات الكوارتز', val: `قدرة ${s.power || '3000W'} وعزل مزدوج` }
    ];
  }
  if (type === 'mixer') {
    return [
      { pos: 'top-right', icon: 'fa-sliders', label: 'مفتاح التحكم والسرعات', val: '6 سرعات + نبضات Pulse' },
      { pos: 'mid-left', icon: 'fa-bowl-food', label: 'وعاء العجن الاستانلس', val: `استانلس 304 سعة ${s.capacity || '8 لتر'}` },
      { pos: 'bottom-right', icon: 'fa-gears', label: 'الموتور النحاسي', val: `${s.power || '2000W'} خدمة شاقة` }
    ];
  }
  // Default: Air Fryer
  return [
    { pos: 'top-right', icon: 'fa-tablet-screen-button', label: 'شاشة اللمس الذكية', val: '10 برامج طهي • حتى 200°C' },
    { pos: 'mid-left', icon: 'fa-fan', label: 'نظام التسخين الهوائي', val: `توزيع 360° بقدرة ${s.power || '2200W'}` },
    { pos: 'bottom-right', icon: 'fa-box-open', label: 'الدرج العائلي غير اللاصق', val: `سعة ${s.capacity || '7.5L'} سهل التنظيف` }
  ];
}

function getExplodedLayersForAppliance(type, s, product) {
  const lib = APPLIANCE_PARTS_LIBRARY[type];
  const descParts = buildProductParts(product, s, 4);
  if (descParts.length >= 2) {
    const zs = ['40px', '30px', '20px', '10px'];
    const list = descParts.map((part, i) => ({
      icon: part.icon,
      z: zs[i],
      tag: `0${i + 1} • ${part.label}`,
      title: part.label,
      desc: part.text
    }));
    // Same rule as the callouts: the product's own text wins, and the type
    // library is not mixed in because it can state parts the product lacks.
    return list;
  }
  if (lib) {
    return lib.layers.map(([icon, z, tag, title, desc]) => ({
      icon,
      z,
      tag,
      title: partValue(title, s, product),
      desc: partValue(desc, s, product)
    }));
  }
  if (type === 'generic') {
    const rows = productSpecRows(product, 4);
    if (rows.length) {
      const icons = ['fa-circle-info', 'fa-gears', 'fa-bolt', 'fa-shield-halved'];
      const zs = ['40px', '30px', '20px', '10px'];
      return rows.map((row, i) => ({
        icon: icons[i],
        z: zs[i],
        tag: `0${i + 1} • ${row[0]}`,
        title: `${row[0]}: ${row[1]}`,
        desc: (product && product.name) || (s && s.title) || ''
      }));
    }
    return [
      { icon: 'fa-tag', z: '40px', tag: '01 • الموديل', title: partValue('{model}', s, product), desc: (product && product.name) || '' },
      { icon: 'fa-bolt', z: '30px', tag: '02 • القدرة', title: partValue('{power}', s, product), desc: 'حسب بيانات المنتج المسجلة' },
      { icon: 'fa-box-open', z: '20px', tag: '03 • السعة', title: partValue('{capacity}', s, product), desc: 'السعة المعلنة للموديل' },
      { icon: 'fa-shield-halved', z: '10px', tag: '04 • الضمان', title: (product && product.warranty) || 'ضمان سنة معتمد', desc: 'ضمان رسمي من المغربي' }
    ];
  }
  if (type === 'sandwich') {
    return [
      { icon: 'fa-shield-halved', z: '40px', tag: '01 • الغطاء العلوي', title: 'غطاء عازل للحرارة + قفل أمان', desc: 'مقبض بارد الملمس مع لمبات بيان للجاهزية' },
      { icon: 'fa-fire-flame-curved', z: '30px', tag: '02 • التسخين السريع', title: `ملفات تسخين مزدوجة (${s.power || '750W'})`, desc: 'توزيع حراري متساوٍ لتحميص مقرمش في دقائق' },
      { icon: 'fa-layer-group', z: '20px', tag: '03 • ألواح قابلة للفك', title: 'أطقم ألواح قابلة للتبديل بضغطة زر', desc: 'ساندوتش + وافل + جريل حسب الموديل، وتنظيف سهل بعد الفك' },
      { icon: 'fa-microchip', z: '10px', tag: '04 • القاعدة الذكية', title: 'ثرموستات فصل أوتوماتيكي', desc: 'حماية كاملة ضد زيادة الحرارة مع ضمان سنة' }
    ];
  }
  if (type === 'blender') {
    return [
      { icon: 'fa-jar', z: '40px', tag: '01 • الدورق العملاق', title: 'دورق مضاد للكسر 2.5L + كبة', desc: 'خامات صحية تتحمل الصدمات والحرارة' },
      { icon: 'fa-dharmachakra', z: '30px', tag: '02 • شفرات التيتانيوم', title: '6 شفرات فولاذية لجرش الثلج', desc: 'تطحن الثلج والمكسرات واللحوم في ثوانٍ' },
      { icon: 'fa-gears', z: '20px', tag: '03 • التروس المعدنية', title: 'تروس تعشيق معدنية 100%', desc: 'نقل حركة فائق القوة مع الاستخدام الشاق' },
      { icon: 'fa-bolt', z: '10px', tag: '04 • الموتور النحاسي', title: `موتور نحاسي ${s.power || '6000W'} تربو`, desc: 'مزود بمروحة تبريد ذاتية وفيوز حماية' }
    ];
  }
  if (type === 'oven') {
    return [
      { icon: 'fa-tv', z: '40px', tag: '01 • التحكم الرقمي', title: 'شاشة ديجيتال LED + برامج ذكية', desc: 'تحكم دقيق في الحرارة حتى 230°C والتايمر' },
      { icon: 'fa-drumstick-bite', z: '30px', tag: '02 • الشواية الدوارة', title: 'شواية 360° + مروحة Convection', desc: 'تحمير متساوٍ للمشويات والمخبوزات' },
      { icon: 'fa-fire-burner', z: '20px', tag: '03 • سخانات الكوارتز', title: `4 سخانات استانلس (${s.power || '3000W'})`, desc: 'تسخين فوري علوي وسفلي مزدوج' },
      { icon: 'fa-window-maximize', z: '10px', tag: '04 • العزل الحراري', title: 'باب زجاجي مزدوج + إضاءة داخلية', desc: 'يحفظ الحرارة ويوفر استهلاك الكهرباء' }
    ];
  }
  if (type === 'mixer') {
    return [
      { icon: 'fa-sliders', z: '40px', tag: '01 • الرأس المتحرك', title: 'رأس قابل للإمالة بـ 6 سرعات', desc: 'قفل أمان محكم لرفع الرأس وتبديل المضارب' },
      { icon: 'fa-hurricane', z: '30px', tag: '02 • الحركة الكوكبية', title: '3 مضارب (عجين + خفق + تقليب)', desc: 'دوران كوكبي يغطي كافة جوانب الوعاء' },
      { icon: 'fa-bowl-food', z: '20px', tag: '03 • وعاء الاستانلس', title: `حلة استانلس 304 سعة ${s.capacity || '8 لتر'}`, desc: 'غطاء شفاف مانع للطرطشة بفتحة إضافية' },
      { icon: 'fa-gears', z: '10px', tag: '04 • الموتور والتروس', title: `موتور نحاسي ${s.power || '2000W'}`, desc: 'ثبات كامل على الرخامة مع العجين الثقيل' }
    ];
  }
  // Default: Air Fryer ('airfryer')
  return [
    { icon: 'fa-tablet-screen-button', z: '40px', tag: '01 • الشاشة الذكية', title: 'لوحة تحكم ديجيتال تاتش LED', desc: '10 برامج طهي (80°C - 200°C) بلمسة واحدة' },
    { icon: 'fa-fan', z: '30px', tag: '02 • تكنولوجيا الهواء', title: `مروحة تربو + هيتر (${s.power || '2200W'})`, desc: 'توزيع هواء ساخن 360° لقرمشة بدون زيت' },
    { icon: 'fa-filter', z: '20px', tag: '03 • تصفية الدهون', title: 'شبكة شوي لعزل الدهون 90%', desc: 'فتحات دوران هواء لتسوية متكاملة' },
    { icon: 'fa-box-open', z: '10px', tag: '04 • الحلة العائلية', title: `درج تيفال غير لاصق (${s.capacity || '7.5L'})`, desc: 'قابل للفك الكامل والغسيل السريع بأمان' }
  ];
}

/* Hero photos come from the catalog as JPEGs on a solid white sheet. A 3D-transformed
   element never blends with its backdrop in Chrome (mix-blend-mode is ignored there),
   so the white sheet is removed from the pixels themselves. */
const heroCutoutCache = new Map();
const HERO_CUTOUT_CACHE_MAX = 24;

function loadImageForCutout(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image load failed'));
    img.src = url;
  });
}

function cutoutDataUrl(img) {
  const maxSide = 640;
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) return null;
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);

  let imageData;
  try {
    imageData = ctx.getImageData(0, 0, w, h);
  } catch (err) {
    return null; // tainted canvas (no CORS) — keep the original photo
  }
  const px = imageData.data;
  const total = w * h;

  // Only near-white pixels connected to the photo border count as the sheet, so white
  // parts inside the appliance itself stay visible.
  // A white photo sheet is not pure #fff all the way through: JPEG/webp
  // compression and the soft studio shadow leave it in the 215–250 range.
  // Treating any border-connected light neutral pixel as sheet removes the
  // whole panel instead of leaving a pale rectangle around the product.
  const isSheetPixel = (i) => {
    const o = i * 4;
    const r = px[o], g = px[o + 1], b = px[o + 2];
    const lo = Math.min(r, g, b);
    const hi = Math.max(r, g, b);
    return lo >= 216 && hi - lo <= 22;
  };

  const removed = new Uint8Array(total);
  const stack = [];
  const visit = (i) => {
    if (!removed[i] && isSheetPixel(i)) {
      removed[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    visit(x);
    visit((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    visit(y * w);
    visit(y * w + w - 1);
  }
  while (stack.length) {
    const i = stack.pop();
    const x = i % w;
    const y = (i - x) / w;
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (y > 0) visit(i - w);
    if (y < h - 1) visit(i + w);
  }

  let removedCount = 0;
  for (let i = 0; i < total; i++) {
    if (removed[i]) {
      px[i * 4 + 3] = 0;
      removedCount++;
    }
  }
  // Not a white-sheet photo (or the product fills the frame) — leave it untouched.
  if (removedCount < total * 0.05) return null;

  // Soften the cut edge so it does not look like a hard stencil.
  for (let i = 0; i < total; i++) {
    if (removed[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    const touchesCut =
      (x > 0 && removed[i - 1]) ||
      (x < w - 1 && removed[i + 1]) ||
      (y > 0 && removed[i - w]) ||
      (y < h - 1 && removed[i + w]);
    if (!touchesCut) continue;
    const o = i * 4;
    const lightest = Math.min(px[o], px[o + 1], px[o + 2]);
    if (lightest >= 210) {
      px[o + 3] = Math.round(Math.max(0, Math.min(1, (236 - lightest) / 26)) * 255);
    }
  }

  // Product sheets often show spare plates or attachments next to the appliance.
  // Keep the main appliance (largest opaque cluster plus pieces sitting right
  // beside it) and crop the transparent margins so the hero stages one clean,
  // large product instead of a spread of parts.
  const label = new Int32Array(total).fill(-1);
  const comps = [];
  const flood = [];
  for (let i = 0; i < total; i++) {
    if (label[i] !== -1 || px[i * 4 + 3] === 0) continue;
    const id = comps.length;
    const c = { id, size: 0, minX: w, maxX: 0, minY: h, maxY: 0 };
    label[i] = id;
    flood.push(i);
    while (flood.length) {
      const j = flood.pop();
      c.size++;
      const x = j % w;
      const y = (j - x) / w;
      if (x < c.minX) c.minX = x;
      if (x > c.maxX) c.maxX = x;
      if (y < c.minY) c.minY = y;
      if (y > c.maxY) c.maxY = y;
      if (x > 0 && label[j - 1] === -1 && px[(j - 1) * 4 + 3] > 0) { label[j - 1] = id; flood.push(j - 1); }
      if (x < w - 1 && label[j + 1] === -1 && px[(j + 1) * 4 + 3] > 0) { label[j + 1] = id; flood.push(j + 1); }
      if (y > 0 && label[j - w] === -1 && px[(j - w) * 4 + 3] > 0) { label[j - w] = id; flood.push(j - w); }
      if (y < h - 1 && label[j + w] === -1 && px[(j + w) * 4 + 3] > 0) { label[j + w] = id; flood.push(j + w); }
    }
    comps.push(c);
  }
  let crop = { minX: 0, minY: 0, maxX: w - 1, maxY: h - 1 };
  if (comps.length > 1) {
    const main = comps.reduce((a, b) => (b.size > a.size ? b : a));
    const gap = Math.max(w, h) * 0.012;
    const keep = new Uint8Array(comps.length);
    keep[main.id] = 1;
    crop = { minX: main.minX, minY: main.minY, maxX: main.maxX, maxY: main.maxY };
    comps.forEach((c) => {
      if (c.id === main.id) return;
      const near = c.maxX >= main.minX - gap && c.minX <= main.maxX + gap
        && c.maxY >= main.minY - gap && c.minY <= main.maxY + gap;
      if (!near) return;
      keep[c.id] = 1;
      crop.minX = Math.min(crop.minX, c.minX);
      crop.minY = Math.min(crop.minY, c.minY);
      crop.maxX = Math.max(crop.maxX, c.maxX);
      crop.maxY = Math.max(crop.maxY, c.maxY);
    });
    for (let i = 0; i < total; i++) {
      if (!keep[label[i]]) px[i * 4 + 3] = 0;
    }
  }

  ctx.putImageData(imageData, 0, 0);
  try {
    const pad = Math.round(Math.max(w, h) * 0.02);
    const x0 = Math.max(0, crop.minX - pad);
    const y0 = Math.max(0, crop.minY - pad);
    const x1 = Math.min(w, crop.maxX + 1 + pad);
    const y1 = Math.min(h, crop.maxY + 1 + pad);
    if (x1 - x0 < w || y1 - y0 < h) {
      const cropped = document.createElement('canvas');
      cropped.width = x1 - x0;
      cropped.height = y1 - y0;
      cropped.getContext('2d').drawImage(canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0);
      return cropped.toDataURL('image/png');
    }
    return canvas.toDataURL('image/png');
  } catch (err) {
    return null;
  }
}

const heroCutoutAssetCache = new Map();

function heroCutoutAssetPath(imgEl) {
  let pid = (imgEl && imgEl.dataset && imgEl.dataset.cutoutKey) || '';
  if (!pid) {
    const m = /^hero-img-(.+)$/.exec((imgEl && imgEl.id) || '');
    if (!m) return '';
    pid = m[1];
    try { pid = decodeURIComponent(pid); } catch (e) { /* keep raw */ }
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(pid)) return '';
  return `assets/hero-cutouts/${pid}.webp`;
}

function applyHeroCutout(imgEl, url) {
  if (!imgEl || !url || /^data:/.test(url)) return;
  if (/-cutout\.(?:webp|png|jpe?g)(?:\?|$)/i.test(url)) return;
  const assetPath = heroCutoutAssetPath(imgEl);
  if (assetPath) {
    if (imgEl.getAttribute('src') === assetPath) return;
    const st = heroCutoutAssetCache.get(assetPath);
    if (st === true) { imgEl.src = assetPath; return; }
    if (st !== false) {
      if (!st) {
        heroCutoutAssetCache.set(assetPath, null);
        const probe = new Image();
        probe.onload = () => {
          heroCutoutAssetCache.set(assetPath, true);
          if (imgEl.isConnected) imgEl.src = assetPath;
        };
        probe.onerror = () => {
          heroCutoutAssetCache.set(assetPath, false);
          applyHeroCutoutCanvas(imgEl, url);
        };
        probe.src = assetPath;
      }
      return;
    }
  }
  applyHeroCutoutCanvas(imgEl, url);
}

function applyHeroCutoutCanvas(imgEl, url) {
  const cached = heroCutoutCache.get(url);
  if (cached) {
    imgEl.src = cached;
    return;
  }
  if (cached === '') return; // already tried, no cutout possible
  if (heroCutoutCache.has(url)) return; // in flight

  heroCutoutCache.set(url, null);
  loadImageForCutout(url)
    .then((img) => {
      const out = cutoutDataUrl(img);
      heroCutoutCache.set(url, out || '');
      if (out && imgEl.isConnected) imgEl.src = out;
    })
    .catch(() => heroCutoutCache.set(url, ''))
    .finally(() => {
      while (heroCutoutCache.size > HERO_CUTOUT_CACHE_MAX) {
        const oldestKey = heroCutoutCache.keys().next().value;
        if (oldestKey === url) break;
        heroCutoutCache.delete(oldestKey);
      }
    });
}

function buildHero3DApplianceHTML(s) {
  const linkedProduct = (state.products || []).find(p => String(p.id) === String(s.productId));
  const simType = detectSlideSimType(s, linkedProduct);
  const mode = state.hero3DViewMode || 'live';

  // Show the slide's own product photo. A cutout is only used when the slide
  // actually has one — guessing `-cutout.png` from a .jpg URL 404s and made the
  // stage fall back to a different product's picture.
  const heroImage = webpAssetUrl(String(s.cutoutImage || s.cutout || s.image || linkedProduct?.image || '').trim());
  const heroImgTag = (alt) => `
        <img id="hero-img-${escapeHTML(s.productId)}"
             src="${escapeHTML(heroImage)}"
             alt="${escapeHTML(alt)}"
             class="stage-centerpiece-img"
             width="600" height="600"
             decoding="async" fetchpriority="high"
             onerror="${imgFallbackOnError('assets/products/placeholder.webp')}" />`;

  // Support real interactive 3D <model-viewer> if a .glb/.gltf model URL is configured on the slide,
  // otherwise display the frameless real product on the 3D circular exhibition pedestal
  const productCenterpieceHTML = s.model3dUrl
    ? `<model-viewer src="${escapeHTML(s.model3dUrl)}" poster="${escapeHTML(heroImage)}" alt="${escapeHTML(s.title)}" camera-controls auto-rotate shadow-intensity="1" class="stage-model-viewer"></model-viewer>`
    : `
      <div class="stage-product-spotlight" onclick="openProductPage('${escapeHTML(s.productId)}')" title="اضغط لفتح صفحة المنتج الكاملة">
        ${heroImgTag(s.title)}
      </div>
    `;

  // Mode 3: Pure Studio View (No Explanation Callouts)
  if (mode === 'photo') {
    return `
      <div class="sim3d-stage studio-clean-mode">
        ${productCenterpieceHTML}
      </div>
    `;
  }

  // Mode 2: Detailed Component Breakdown View (Real Product + 4 Component Explanation Cards)
  if (mode === 'exploded') {
    const layers = getExplodedLayersForAppliance(simType, s, linkedProduct);
    return `
      <div class="sim3d-stage exploded-anatomy-mode">
        <div class="exploded-center-preview" onclick="openProductPage('${escapeHTML(s.productId)}')">
          <img id="hero-img-${escapeHTML(s.productId)}"
               src="${escapeHTML(heroImage)}"
               alt="${escapeHTML(s.model)}"
               onerror="${imgFallbackOnError('assets/products/placeholder.webp')}" />
        </div>
        <div class="sim3d-exploded-stack">
          ${layers.map(l => `
            <div class="exploded-layer-card" style="--layer-z:${l.z};" onclick="openProductPage('${escapeHTML(s.productId)}')">
              <div class="exploded-layer-icon"><i class="fa-solid ${l.icon}"></i></div>
              <div class="exploded-layer-info">
                <div class="exploded-layer-title">
                  <span>${escapeHTML(l.title)}</span>
                  <span class="exploded-layer-tag">${escapeHTML(l.tag)}</span>
                </div>
                <div class="exploded-layer-desc">${escapeHTML(l.desc)}</div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  // Mode 1 (Default): Interactive Exhibition Stage with Product Explanation Arrows & Callouts (No Fake Power/Steam)
  const hotspots = getHotspotsForAppliance(simType, s, linkedProduct, s.partFields);

  return `
    <div class="sim3d-stage live-exhibition-mode">
      ${productCenterpieceHTML}

      ${state.heroDrawerOpen ? `
        <div class="stage-hotspots-layer">
          ${hotspots.map((h, idx) => `
            <div class="stage-hotspot-pin pos-${h.pos}" style="--hs-delay:${idx * 90}ms" onclick="openProductPage('${escapeHTML(s.productId)}')" title="اضغط لعرض التفاصيل الكاملة">
              <span class="hotspot-beacon"><i class="fa-solid ${h.icon}"></i></span>
              <div class="hotspot-card">
                <small>${escapeHTML(h.label)}</small>
                <strong>${escapeHTML(h.val)}</strong>
              </div>
              <span class="hotspot-pointer-arrow" aria-hidden="true"></span>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </div>
  `;
}

window.goToHeroSlide = function(idx) {
  renderHeroSlide(idx);
  startHeroLoop();
};

// ==================== NAVIGATION TO DEDICATED PRODUCT PAGE ====================
window.openProductPage = function(productId) {
  if (!productId) return;
  window.location.href = productPath(productId);
};

// ==================== CATEGORIES VISUAL GRID & TOP DROPDOWN MENUS ====================
let catDropdownTimer = null;
let openDropdownCatId = null;

function ensureHeaderDropdownHost() {
  const bar = document.querySelector('.header-cat-bar');
  if (!bar) return null;
  let host = document.getElementById('headerCatDropdownHost');
  if (!host) {
    host = document.createElement('div');
    host.id = 'headerCatDropdownHost';
    host.className = 'header-cat-dropdown-host';
    host.addEventListener('mouseenter', () => {
      if (catDropdownTimer) {
        clearTimeout(catDropdownTimer);
        catDropdownTimer = null;
      }
    });
    host.addEventListener('mouseleave', () => {
      scheduleCloseCategoryDropdown(240);
    });
    bar.appendChild(host);
  }
  return host;
}

function scheduleCloseCategoryDropdown(delayMs = 240) {
  if (catDropdownTimer) clearTimeout(catDropdownTimer);
  catDropdownTimer = setTimeout(() => {
    closeHeaderCategoryDropdown();
  }, delayMs);
}

window.closeHeaderCategoryDropdown = function() {
  if (catDropdownTimer) {
    clearTimeout(catDropdownTimer);
    catDropdownTimer = null;
  }
  openDropdownCatId = null;
  const host = document.getElementById('headerCatDropdownHost');
  if (host) {
    host.classList.remove('open');
  }
  document.querySelectorAll('#headerCatNav .cat-nav-item').forEach(li => {
    li.classList.remove('dropdown-open');
  });
};

window.handleContactCategoryAction = function(actionKey = 'info', labelText = '') {
  closeHeaderCategoryDropdown();
  const key = String(actionKey || '').toLowerCase();
  const lbl = String(labelText || '');
  if (key === 'whatsapp' || lbl.includes('واتساب')) {
    if (typeof openStorePolicyModal === 'function') {
      openStorePolicyModal('contact');
    } else if (typeof openStoreWhatsappChat === 'function') {
      openStoreWhatsappChat();
    }
    return;
  }
  if (key === 'refund' || lbl.includes('استرجاع') || lbl.includes('استبدال')) {
    if (typeof openStorePolicyModal === 'function') openStorePolicyModal('refund');
    return;
  }
  if (key === 'service' || key === 'warranty' || lbl.includes('صيانة') || lbl.includes('ضمان')) {
    if (typeof openStorePolicyModal === 'function') openStorePolicyModal('warranty');
    return;
  }
  if (typeof openStorePolicyModal === 'function') {
    openStorePolicyModal('contact');
  } else if (typeof openStoreWhatsappChat === 'function') {
    openStoreWhatsappChat();
  }
};

function deriveQueryFromSubItem(sub) {
  const explicit = String(sub.query || '').trim();
  if (explicit) return explicit;
  const lbl = String(sub.label || '').trim();
  if (!lbl || /^(عرض\s*كل|جميع|كل\s)/i.test(lbl)) return '';
  // Extract primary appliance keyword if admin left the query field blank
  const stopWords = new Set(['كهربائية', 'كهربائيه', 'احترافية', 'احترافيه', 'سوكاني', 'اصلية', 'اصليه', 'ديجيتال', 'استانلس', 'ثقيلة', 'ثقيله', 'حديثة', 'حديثه', 'منزلية', 'منزليه']);
  const words = lbl.split(/\s+/).filter(w => w.length > 1 && !stopWords.has(w));
  return words[0] || lbl;
}

const SUB_CATEGORY_ICON_RULES = [
  [/عرض\s*كل|كل\s*الأجهزة|كل\s*اجهزة/, 'fa-border-all'],
  [/مكانس|مكنسة|شفاط/, 'fa-broom'],
  [/مكاوي\s*بخار|مكواة\s*بخار|كوي/, 'fa-temperature-high'],
  [/مكواه\s*شعر|مكواة\s*شعر|بيبي\s*ليس/, 'fa-wand-magic-sparkles'],
  [/اسشوار|استشوار|مجفف\s*شعر|سيشوار/, 'fa-wind'],
  [/فرشاة\s*شعر|مصفف/, 'fa-brush'],
  [/ازالة\s*شعر|إزالة\s*شعر/, 'fa-spray-can-sparkles'],
  [/حلاقة|حلاق/, 'fa-scissors'],
  [/عناي[ةه]\s*شخصي/, 'fa-hand-sparkles'],
  [/مزيل\s*وبر|وبرة|وبر/, 'fa-feather'],
  [/اجهزة\s*بخار|أجهزة\s*بخار|بخار/, 'fa-water'],
  [/مراوح|مبرد|تكييف/, 'fa-fan'],
  [/شاشات|شاشة|تلفزيون/, 'fa-tv'],
  [/قلاي[ةه]\s*هوائي|قلايات/, 'fa-fire-flame-curved'],
  [/ساندوتش|وافل|جريل/, 'fa-bread-slice'],
  [/خلاط/, 'fa-blender'],
  [/كبات|كبة|فرامة/, 'fa-utensils'],
  [/عجان|عجانات/, 'fa-bowl-food'],
  [/ميكروويف/, 'fa-temperature-high'],
  [/فرن|أفران|افران/, 'fa-fire-burner'],
  [/نسكافيه|كابتشينو|اسبريسو|إسبريسو/, 'fa-mug-hot'],
  [/قهوة|قهوه/, 'fa-mug-hot'],
  [/غلاي|كاتل/, 'fa-mug-saucer'],
  [/هاند\s*بلندر/, 'fa-blender'],
  [/مفرم|مفرمه|فرم\s*لحم/, 'fa-drumstick-bite'],
  [/عصار|عصير/, 'fa-lemon'],
  [/حل[ةه]\s*ضغط/, 'fa-temperature-arrow-up'],
  [/سخان|تسخين/, 'fa-fire-flame-simple'],
  [/مضرب\s*بيض|خفق|بيض/, 'fa-egg'],
  [/مطحن|طاحون/, 'fa-mortar-pestle'],
  [/متنوع|أخرى|اخرى/, 'fa-shapes'],
  [/قط[عا]ع\s*غيار|اكسسوار|إكسسوار/, 'fa-screwdriver-wrench']
];

function resolveSubItemIcon(sub, fallbackIcon) {
  const raw = String((sub && sub.icon) || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const label = String((sub && sub.label) || '');
  // The icon follows the subcategory name: the stored icon is often a leftover
  // tag/placeholder that does not describe the appliance it sits next to.
  for (const [pattern, iconName] of SUB_CATEGORY_ICON_RULES) {
    if (pattern.test(label)) return iconName;
  }
  const isGeneric = !raw || raw === 'fa-tag' || raw === 'fa-angle-left' || raw === 'fa-circle-info';
  if (!isGeneric) return raw;
  return raw || fallbackIcon || 'fa-tag';
}

function buildCategoryDropdownInnerHTML(cat) {
  const isHomePage = !!document.getElementById('catalogSection');
  const icon = (cat.icon || 'fa-cube').replace(/[^a-zA-Z0-9_-]/g, '');
  const subItems = Array.isArray(cat.subItems) && cat.subItems.length
    ? cat.subItems
    : (cat.id === 'contact'
        ? [
            { label: 'تواصل مباشر عبر واتساب', cat: 'contact', query: 'whatsapp', icon: 'fa-comment-dots' },
            { label: 'طلب استبدال أو استرجاع (14 يوم)', cat: 'contact', query: 'refund', icon: 'fa-rotate-left' },
            { label: 'عناوين مراكز صيانة سوكاني المعتمدة', cat: 'contact', query: 'service', icon: 'fa-screwdriver-wrench' }
          ]
        : [{ label: `عرض كل ${cat.name}`, cat: cat.id, query: '', icon }]);

  const subLinksHTML = subItems.map(sub => {
    const sIcon = resolveSubItemIcon(sub, icon);
    const sCat = sub.cat || cat.id;
    const sQuery = sCat === 'contact' ? (sub.query || 'info') : deriveQueryFromSubItem(sub);
    const sLabel = sQuery ? String(sub.label || '').trim() : '';

    if (sCat === 'contact') {
      return `
        <button type="button" class="cat-dropdown-item" onclick="handleContactCategoryAction('${escapeHTML(sQuery)}', '${escapeHTML(sub.label)}'); event.stopPropagation();">
          <span class="cat-dd-item-lbl"><i class="fa-solid ${sIcon}"></i> ${escapeHTML(sub.label)}</span>
          <i class="fa-solid fa-arrow-left cat-dd-arrow"></i>
        </button>
      `;
    }

    if (isHomePage) {
      return `
        <button type="button" class="cat-dropdown-item" onclick="filterBySubCategory('${escapeHTML(sCat)}', '${escapeHTML(sQuery)}', '${escapeHTML(sLabel)}'); event.stopPropagation();">
          <span class="cat-dd-item-lbl"><i class="fa-solid ${sIcon}"></i> ${escapeHTML(sub.label)}</span>
          <i class="fa-solid fa-arrow-left cat-dd-arrow"></i>
        </button>
      `;
    }
    const url = sCat === 'contact'
      ? `/?cat=contact#catalogSection`
      : `category.html?cat=${encodeURIComponent(sCat)}${sLabel ? `&sub=${encodeURIComponent(sLabel)}` : ''}${sQuery ? `&q=${encodeURIComponent(sQuery)}` : ''}`;
    return `
      <a href="${url}" class="cat-dropdown-item">
        <span class="cat-dd-item-lbl"><i class="fa-solid ${sIcon}"></i> ${escapeHTML(sub.label)}</span>
        <i class="fa-solid fa-arrow-left cat-dd-arrow"></i>
      </a>
    `;
  }).join('');

  const topModelsHTML = cat.id === 'contact' ? `
    <div class="cat-dropdown-models">
      <div class="cat-dd-models-title">خدمة عملاء Diamond Store المباشرة:</div>
      <div style="display:grid; gap:8px;">
        <button type="button" class="btn-brand" style="width:100%; justify-content:center; padding:10px 14px; font-size:0.84rem; border-radius:12px;" onclick="openStoreWhatsappChat(); closeHeaderCategoryDropdown();">
          <i class="fa-brands fa-whatsapp" style="font-size:1.05rem;"></i> محادثة فورية عبر واتساب
        </button>
      </div>
    </div>
  ` : '';

  const viewAllAction = cat.id === 'contact'
    ? `onclick="handleContactCategoryAction('info'); event.stopPropagation();"`
    : (isHomePage
        ? `onclick="filterBySubCategory('${escapeHTML(cat.id)}', ''); event.stopPropagation();"`
        : `onclick="window.location.href='${cat.id === 'contact' ? `/?cat=contact#catalogSection` : categoryHref(cat.id)}'"`);

  return `
    <div class="cat-dropdown-panel" id="catDropdownPanelCard">
      <div class="cat-dropdown-head">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
          <span><i class="fa-solid ${icon}"></i> ${escapeHTML(cat.navTitle || cat.name)}</span>
          <div style="display:flex; align-items:center; gap:8px;">
            <button type="button" class="cat-dd-viewall-btn" ${viewAllAction}>
              ${cat.id === 'contact' ? 'تواصل معنا' : 'عرض الكل'} <i class="fa-solid fa-arrow-left"></i>
            </button>
            <button type="button" class="cat-dd-close-btn" onclick="closeHeaderCategoryDropdown(); event.stopPropagation();" aria-label="إغلاق القائمة">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
        </div>
        <small>${escapeHTML(cat.subtitle || 'تشكيلة أجهزة سوكاني الأصلية بضمان شركة المغربي')}</small>
      </div>
      <div class="cat-dropdown-list">
        ${subLinksHTML}
      </div>
      ${topModelsHTML}
    </div>
  `;
}

window.openHeaderCategoryDropdown = function(catId, liEl) {
  if (catDropdownTimer) {
    clearTimeout(catDropdownTimer);
    catDropdownTimer = null;
  }
  const cats = state.categories.length ? state.categories : DEFAULT_CATEGORIES;
  const cat = cats.find(c => c.id === catId);
  if (!cat) return;

  const host = ensureHeaderDropdownHost();
  if (!host) return;

  openDropdownCatId = catId;
  host.innerHTML = buildCategoryDropdownInnerHTML(cat);
  host.classList.add('open');

  document.querySelectorAll('#headerCatNav .cat-nav-item').forEach(li => {
    li.classList.toggle('dropdown-open', li.getAttribute('data-cat-li') === catId);
  });

  // Align panel horizontally under the hovered/clicked category button on desktop
  const panel = document.getElementById('catDropdownPanelCard');
  if (panel && liEl && window.innerWidth > 768) {
    const barRect = host.parentElement.getBoundingClientRect();
    const liRect = liEl.getBoundingClientRect();
    const panelWidth = Math.min(380, window.innerWidth - 24);
    // Align right edge of panel with right edge of the category button (RTL)
    let rightOffset = barRect.right - liRect.right;
    const maxRight = Math.max(12, barRect.width - panelWidth - 12);
    rightOffset = Math.max(12, Math.min(maxRight, rightOffset));
    panel.style.right = `${Math.round(rightOffset)}px`;
    panel.style.left = 'auto';
  } else if (panel) {
    panel.style.right = '';
    panel.style.left = '';
  }
};

window.handleHeaderCategoryClick = function(evt, catId, liEl) {
  evt.preventDefault();
  evt.stopPropagation();

  const isMobileOrTouch = window.innerWidth <= 991 || ('ontouchstart' in window && openDropdownCatId !== catId);

  // On mobile/tablet (or first tap on touch device), tapping opens/toggles the dropdown menu underneath!
  if (isMobileOrTouch) {
    if (openDropdownCatId === catId) {
      closeHeaderCategoryDropdown();
    } else {
      openHeaderCategoryDropdown(catId, liEl);
    }
    return false;
  }

  // On desktop when dropdown is already open via hover, clicking selects the category and scrolls
  closeHeaderCategoryDropdown();
  if (catId === 'contact') {
    handleContactCategoryAction('info');
    return false;
  }
  window.location.href = categoryHref(catId);
  return false;
};

function renderHeaderCategoriesNav() {
  const nav = document.getElementById('headerCatNav');
  if (!nav) return;
  const cats = state.categories.length ? state.categories : DEFAULT_CATEGORIES;
  ensureHeaderDropdownHost();

  nav.innerHTML = cats.map(cat => {
    const label = cat.navTitle || cat.name;
    const icon = (cat.icon || 'fa-cube').replace(/[^a-zA-Z0-9_-]/g, '');
    const active = state.activeCategory === cat.id ? 'active' : '';

  const isSectionsCatalog = cat.id === 'sections';

  return `
      <li class="cat-nav-item has-dropdown"
          data-cat-li="${escapeHTML(cat.id)}"
          ${isSectionsCatalog ? '' : `onmouseenter="if(window.innerWidth > 991) openHeaderCategoryDropdown('${escapeHTML(cat.id)}', this)"
          onmouseleave="if(window.innerWidth > 991) scheduleCloseCategoryDropdown(240)"`}>
        <a href="#catalogSection"
           data-cat="${escapeHTML(cat.id)}"
           class="cat-nav-link ${active}"
           onclick="return handleHeaderCategoryClick(event, '${escapeHTML(cat.id)}', this.parentElement)">
          <i class="fa-solid ${icon}"></i>
          <span>${escapeHTML(label)}</span>
          ${isSectionsCatalog ? '' : '<i class="fa-solid fa-chevron-down cat-chevron"></i>'}
        </a>
      </li>
    `;
  }).join('');
}

window.filterBySubCategory = function(catId, query = '', label = '') {
  closeHeaderCategoryDropdown();
  if (catId === 'contact') {
    handleContactCategoryAction(query || 'info');
    return;
  }
  const sub = String(label || '').trim();
  const url = `category.html?cat=${encodeURIComponent(catId || 'all')}${sub ? `&sub=${encodeURIComponent(sub)}` : ''}${query ? `&q=${encodeURIComponent(query)}` : ''}`;
  window.location.href = url;
};

window.submitHeaderSearch = function() {
  const val = (document.getElementById('headerSearchInput')?.value || '').trim();
  closeLiveSearchDropdown();
  if (document.getElementById('categoryPageRoot')) {
    const catNow = new URLSearchParams(window.location.search).get('cat') || 'all';
    window.location.href = val
      ? `category.html?cat=${encodeURIComponent(catNow)}&q=${encodeURIComponent(val)}`
      : `category.html?cat=${encodeURIComponent(catNow)}`;
  } else if (val) {
    window.location.href = `category.html?cat=all&q=${encodeURIComponent(val)}`;
  } else {
    window.location.href = 'category.html?cat=all';
  }
};

const SUB_LABEL_STOPWORDS = new Set([
  'كل', 'جميع', 'موديلات', 'انواع', 'كافه', 'الان', 'المتوفره', 'عرض', 'منتج', 'و', 'في', 'من',
  'استانلس', 'ستانلس', 'ستنلس', 'استنلس', 'ستيل', 'ديجيتال', 'ديچيتال', 'كهربائيه', 'كهرباييه', 'احترافيه', 'حراريه', 'سعه', 'وات'
]);

function normalizeArabicWords(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/[ىي]/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0621-\u064Aa-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function stemArabicWord(word) {
  const stripped = word.replace(/(ات|ون|ين|ها|هم|ه)$/, '');
  return stripped.length > 3 && stripped.endsWith('ا') ? stripped.slice(0, -1) : stripped;
}

function labelStems(text) {
  return [...new Set(
    normalizeArabicWords(text)
      .filter(w => w.length > 1 && !SUB_LABEL_STOPWORDS.has(w))
      .map(stemArabicWord)
  )];
}

// "استشوار" vs "اسشوار", "افران" vs "فرن": tolerate one typo and a leading alef.
function wordsClose(a, b) {
  if (a === b) return true;
  const x = a.length > 3 && a.startsWith('ا') ? a.slice(1) : a;
  const y = b.length > 3 && b.startsWith('ا') ? b.slice(1) : b;
  if (x === y) return true;
  if (Math.min(x.length, y.length) < 4 || Math.abs(x.length - y.length) > 1) return false;
  let i = 0, j = 0, diff = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) { i++; j++; continue; }
    if (++diff > 1) return false;
    if (x.length > y.length) i++;
    else if (y.length > x.length) j++;
    else { i++; j++; }
  }
  return true;
}

// Picks the product whose name best matches the sub-category label, so the card
// image shows the device the label promises instead of an unrelated first match.
// The label's own first word counts most, then the search query, then the rest.
function pickBestImageProduct(products, label, query) {
  const labelWords = labelStems(label);
  const queryWords = labelStems(query);
  const weighted = [];
  if (labelWords[0]) weighted.push({ stem: labelWords[0], weight: 6 });
  queryWords.forEach(stem => {
    if (!weighted.some(w => w.stem === stem)) weighted.push({ stem, weight: 4 });
  });
  labelWords.slice(1).forEach(stem => {
    if (!weighted.some(w => w.stem === stem)) weighted.push({ stem, weight: 2 });
  });
  if (!weighted.length) return null;

  let best = null;
  let bestScore = 0;
  (products || []).forEach(p => {
    if (!p || !p.image) return;
    const titleWords = normalizeArabicWords(p.name).map(stemArabicWord);
    let score = 0;
    weighted.forEach(({ stem, weight }) => {
      titleWords.forEach((word, index) => {
        if (!wordsClose(word, stem)) return;
        score += weight * (index === 0 ? 3 : index === 1 ? 2 : 1);
      });
    });
    if (score > bestScore) { bestScore = score; best = p; }
  });
  return best;
}

function buildCategoryGridGroups(cats) {
  return cats.map(cat => {
    const catProducts = state.products.filter(p => !isProductHidden(p) && doesProductMatchCategory(p, cat.id));
    const subs = Array.isArray(cat.subItems) && cat.subItems.length
      ? cat.subItems
      : [{ label: `كل ${cat.name}`, query: '', icon: cat.icon, image: cat.image }];

    const items = subs.map(sub => {
      const query = deriveQueryFromSubItem(sub);
      const label = String(sub.label || '').trim();
      const matched = query
        ? catProducts.filter(p => subLabelIsKnown(label) ? productMatchesSubLabel(p, label) : smartProductSearchMatch(p, query))
        : catProducts;
      return {
        label: sub.label || cat.name,
        query,
        sub: query ? label : '',
        icon: resolveSubItemIcon(sub, cat.icon || 'fa-cube'),
        image: webpAssetUrl((pickBestImageProduct(matched, sub.label || cat.name, query) || {}).image
          || (matched[0] && matched[0].image) || sub.image || cat.image || 'assets/logo.webp'),
        count: matched.length
      };
    }).filter(it => it.count > 0);

    return { cat, items };
  }).filter(group => group.items.length);
}

const GRID_SKIP_CATEGORIES = new Set(['contact', 'sections']);

function renderCategoriesGrid() {
  const container = document.getElementById('categoriesGrid');
  if (!container) return;

  const isGridCategory = cat => cat && !GRID_SKIP_CATEGORIES.has(cat.id);
  const liveCats = (Array.isArray(state.categories) && state.categories.length
    ? state.categories
    : DEFAULT_CATEGORIES).filter(isGridCategory);
  const fallbackCats = DEFAULT_CATEGORIES.filter(isGridCategory);

  let groups = [];
  try {
    groups = buildCategoryGridGroups(liveCats);
  } catch (err) {
    groups = [];
  }
  if (!groups.length) {
    try {
      groups = buildCategoryGridGroups(fallbackCats);
    } catch (err) {
      groups = [];
    }
  }
  // Never blank the strip: if nothing can be built, keep whatever is already rendered.
  if (!groups.length) return;

  const allItems = [];
  groups.forEach(({ cat, items }) => {
    const badge = (cat.enName || '').split(' ')[0] || 'قسم';
    items.forEach(it => allItems.push({ ...it, catId: cat.id, badge }));
  });
  if (!allItems.length) return;

  const cardHTML = (it, isClone) => {
    // "عرض كل أجهزة المطبخ" already starts with عرض — avoid "عرض عرض ..."
    const shortLabel = String(it.label).replace(/^عرض\s+/, '').trim() || it.label;
    return `
    <a class="cat-showcard${isClone ? ' is-marquee-clone' : ''}"
       href="category.html?cat=${encodeURIComponent(it.catId)}${it.sub ? `&sub=${encodeURIComponent(it.sub)}` : ''}${it.query ? `&q=${encodeURIComponent(it.query)}` : ''}"
       ${isClone ? 'tabindex="-1" aria-hidden="true"' : ''}>
      <span class="cat-showcard-body">
        <span class="cat-showcard-badge">${escapeHTML(it.badge)}</span>
        <span class="cat-showcard-titlerow">
          <span class="cat-showcard-title">${escapeHTML(it.label)}</span>
          <span class="cat-showcard-count"><i class="fa-solid fa-box-open" aria-hidden="true"></i> ${it.count.toLocaleString('ar-EG')} منتج</span>
        </span>
        <span class="cat-showcard-desc">${escapeHTML(`كل موديلات ${shortLabel} المتوفرة الآن بأسعارها`)}</span>
        <span class="cat-showcard-foot">
          <span class="cat-showcard-btn">ادخل القسم</span>
        </span>
      </span>
      <span class="cat-showcard-media">
        <img src="${escapeHTML(webpAssetUrl(it.image))}" alt="${escapeHTML(it.label)}" loading="lazy" decoding="async" width="240" height="240"
             onerror="this.onerror=null;this.remove();" />
        <i class="fa-solid ${it.icon}" aria-hidden="true"></i>
      </span>
    </a>`;
  };

  // One continuous row: the set is duplicated so the loop has no visible jump
  const seconds = Math.max(30, Math.round(allItems.length * 6));
  container.innerHTML = `
    <div class="cat-marquee-track" style="--marquee-duration: ${seconds}s">
      ${allItems.map(it => cardHTML(it, false)).join('')}
      ${allItems.map(it => cardHTML(it, true)).join('')}
    </div>`;

  // Sync navbar active category state
  document.querySelectorAll('#headerCatNav a').forEach(link => {
    link.classList.toggle('active', link.getAttribute('data-cat') === state.activeCategory);
  });

  observeNewElements();
}

// Safety net: if the strip is still empty (data arrived late or a renderer above failed),
// paint it again from the built-in fallback so the section is never blank.
function ensureCategoriesGrid() {
  const container = document.getElementById('categoriesGrid');
  if (!container) return;
  const track = container.querySelector('.cat-marquee-track');
  if (!track || track.children.length < 2) renderCategoriesGrid();
}

window.addEventListener('load', () => setTimeout(ensureCategoriesGrid, 800));
setTimeout(ensureCategoriesGrid, 2500);

// Start the category row gliding once the visitor begins scrolling or tapping the page,
// so cards are still until someone interacts and the row is already moving when they reach it.
function initCategoriesMarqueeMotion() {
  const marquee = document.getElementById('categoriesGrid');
  if (!marquee || marquee.dataset.motionBound === '1') return;
  marquee.dataset.motionBound = '1';
  const start = () => marquee.classList.add('is-cycling');
  window.addEventListener('wheel', start, { passive: true, once: true });
  window.addEventListener('touchmove', start, { passive: true, once: true });
  window.addEventListener('keydown', start, { once: true });
}
initCategoriesMarqueeMotion();

window.selectCategory = function(catId, scroll = false) {
  if (catId === 'contact') {
    handleContactCategoryAction('info');
    return;
  }
  window.location.href = categoryHref(catId);
};

// ==================== SMART ARABIC SEARCH & CATALOG FILTER ====================
function productMatchesSubLabel(prod, label) {
  const want = normalizeArabicText(label || '');
  if (!want || !prod) return false;
  return normalizeArabicText(prod.categoryLabel || '') === want;
}

function subLabelIsKnown(label) {
  const want = normalizeArabicText(label || '');
  return !!want && state.products.some(p => normalizeArabicText(p.categoryLabel || '') === want);
}

function getFilteredProducts() {
  const query = String(state.searchQuery || '').trim();
  const inSubLabel = state.subLabel && subLabelIsKnown(state.subLabel);
  return state.products
    .filter(p => {
      // Hidden products are kept out of browsing; they only appear when the
      // visitor searches by product code or name.
      if (isProductHidden(p) && (!query || inSubLabel)) return false;
      const matchCat = doesProductMatchCategory(p, state.activeCategory);
      const matchSearch = inSubLabel
        ? productMatchesSubLabel(p, state.subLabel)
        : isProductHidden(p)
          ? hiddenProductSearchMatch(p, query)
          : smartProductSearchMatch(p, state.searchQuery);
      const matchPrice = Number(p.price) >= (state.minPrice || 0) && Number(p.price) <= state.maxPrice;
      return matchCat && matchSearch && matchPrice;
    })
    .sort((a, b) => {
      if (state.sortBy === 'price-asc') return a.price - b.price;
      if (state.sortBy === 'price-desc') return b.price - a.price;
      if (state.sortBy === 'rating') return (b.rating || 0) - (a.rating || 0);
      if (state.sortBy === 'name-asc') return String(a.name || '').localeCompare(String(b.name || ''), 'ar');
      if (state.sortBy === 'discount') {
        const disc = (p) => (p.oldPrice && p.oldPrice > p.price ? (p.oldPrice - p.price) / p.oldPrice : 0);
        return disc(b) - disc(a);
      }
      if (state.sortBy === 'newest') return (b.sortOrder || 0) - (a.sortOrder || 0);
      return (b.reviewsCount || 0) - (a.reviewsCount || 0);
    });
}

// أميز المنتجات: كل قسم بياخد دوره، فالمعروض بيغطي الأقسام كلها بدل ما يتكدس
// في أقوى قسم. جوه كل قسم بنرتب بالأولوية (شارة، خصم، تقييم، عدد تقييمات).
// ولما الزائر يفلتر أو يغيّر الترتيب بنرجع للفلترة العادية زي ما هي.
function getHomeFeaturedProducts() {
  const list = getFilteredProducts();
  const isDefaultView = state.sortBy === 'popular'
    && !state.searchQuery
    && (!state.activeCategory || state.activeCategory === 'all');
  if (!isDefaultView) return list;
  const score = (p) => {
    const reviews = Math.min(Number(p.reviewsCount) || 0, 400) / 400;
    const discount = p.oldPrice && p.oldPrice > p.price ? Math.min((p.oldPrice - p.price) / p.oldPrice, 0.6) : 0;
    return (p.badge ? 2 : 0) + discount * 2 + (Number(p.rating) >= 4.8 ? 1 : 0) + reviews;
  };
  const groups = new Map();
  for (const p of list) {
    const key = p.category || 'other';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  const sorted = [...groups.values()].map(g => g.slice().sort((a, b) => score(b) - score(a)));
  sorted.sort((a, b) => score(b[0]) - score(a[0]));
  const out = [];
  for (let round = 0; out.length < list.length; round++) {
    let added = false;
    for (const g of sorted) {
      if (round < g.length) {
        out.push(g[round]);
        added = true;
      }
    }
    if (!added) break;
  }
  return out;
}

function buildProductCardHTML(prod, idx = 0) {
  const discountPct = prod.oldPrice > prod.price
    ? Math.round(((prod.oldPrice - prod.price) / prod.oldPrice) * 100)
    : 0;
  const isWish = state.wishlist.includes(prod.id);
  const isComp = state.compare.includes(prod.id);
  const warrantyTxt = prod.warranty || state.settings.warrantyText || 'ضمان معتمد رسمي من شركة المغربي لمدة سنة';

  return `
    <article class="product-card reveal-up" style="--delay: ${(idx % 8) * 45}ms" data-id="${prod.id}">
      <div class="card-header-row">
        <span class="card-badge">${escapeHTML(prod.badge || prod.categoryLabel)}</span>
        ${!isProductAvailable(prod) ? '<span class="discount-pill" style="background:#FEE2E2; color:#B91C1C;">تم نفذ الكمية</span>' : ''}
        ${discountPct > 0 ? `<span class="discount-pill">خصم ${discountPct}%</span>` : ''}
      </div>

      <div class="card-image-stage" onclick="openProductPage('${prod.id}')">
        <div class="card-hover-tools" onclick="event.stopPropagation()">
          <button class="hover-icon-btn ${isWish ? 'active' : ''}" onclick="toggleWishlist('${prod.id}')" title="أضف للمفضلة">
            <i class="fa-regular fa-heart"></i>
          </button>
          <button class="hover-icon-btn" onclick="openQuickView('${prod.id}')" aria-label="معاينة سريعة للجهاز" title="معاينة سريعة للجهاز">
            <i class="fa-regular fa-eye"></i>
          </button>
          <button class="hover-icon-btn ${isComp ? 'active' : ''}" onclick="toggleCompareProduct('${prod.id}')" title="مقارنة المواصفات">
            <i class="fa-solid fa-scale-balanced"></i>
          </button>
        </div>
        <img id="img-${prod.id}" ${getSafeImageAttr(prod)} />
      </div>

      <div class="card-meta-row">
        <span class="sku-tag">${escapeHTML(normalizeDigits(prod.model))}</span>
        <span class="spec-mini">${escapeHTML(valueWithUnit(prod.wattage, 'وات'))} • ${escapeHTML(valueWithUnit(prod.capacity, 'لتر'))}</span>
      </div>

      <h3 class="card-title" onclick="openProductPage('${prod.id}')">${escapeHTML(normalizeDigits(prod.name))}</h3>

      <div class="card-trust-row">
        <span class="trust-mini-pill"><i class="fa-solid fa-truck-fast"></i> شحن مجاني</span>
        <span class="trust-mini-pill warranty-pill"><i class="fa-solid fa-shield-halved"></i> ${escapeHTML(warrantyTxt)}</span>
      </div>

      <p class="card-desc">${formatCardDescription(prod.shortDesc)}</p>

      <div class="card-footer-row">
        <div class="price-col">
          ${hasProductPrice(prod) && prod.oldPrice > prod.price ? `<span class="price-was">${formatEGP(prod.oldPrice)}</span>` : ''}
          <span class="price-now">${hasProductPrice(prod) ? `${Number(prod.price).toLocaleString('en-US')} <small>ج.م</small>` : PRICE_ON_REQUEST}</span>
        </div>
        <div style="display:flex; gap:6px; align-items:center;">
          <button class="btn-outline" style="padding:9px 11px; border-radius:11px; font-size:0.8rem;" onclick="openProductPage('${prod.id}')" title="صفحة تفاصيل المنتج">
            التفاصيل
          </button>
          <button class="btn-card-add" onclick="addToCartWithAnimation('${prod.id}', event)" ${isProductAvailable(prod) ? '' : `disabled style="opacity:0.55; cursor:not-allowed;" title="${unavailableActionLabel(prod)}"`}>
            ${isProductAvailable(prod) ? '<i class="fa-solid fa-plus" aria-hidden="true"></i>للسلة' : unavailableActionLabel(prod)}
          </button>
        </div>
      </div>
    </article>
  `;
}

function renderCatalogGrid() {
  const grid = document.getElementById('productsGrid');
  const countEl = document.getElementById('catalogCountText');
  if (!grid) return;

  const list = getHomeFeaturedProducts();
  const filterSignature = `${state.activeCategory}|${state.searchQuery}`;
  if (filterSignature !== renderCatalogGrid.lastFilterSignature) {
    renderCatalogGrid.lastFilterSignature = filterSignature;
    state.visibleCount = HOME_FEATURED_INITIAL;
  }
  if (state.catalogLoading) {
    renderCatalogSkeleton();
    return;
  }
  if (countEl) {
    const activeCatObj = (state.categories || []).find(c => c.id === state.activeCategory);
    const activeCatLabel = activeCatObj ? (activeCatObj.navTitle || activeCatObj.name) : '';
    const hasFilter = (state.activeCategory && state.activeCategory !== 'all') || !!state.searchQuery;
    const filterInfo = hasFilter
      ? ` <span style="color:var(--brand-dark); font-size:0.84rem;">(${activeCatLabel ? escapeHTML(activeCatLabel) : 'الكل'}${state.searchQuery ? ' • ' + escapeHTML(state.searchQuery) : ''})</span> <button type="button" onclick="resetCatalogFilters()" style="margin-right:8px; background:var(--brand-soft); border:1px solid var(--brand-tint); color:var(--brand-dark); padding:3px 10px; border-radius:99px; font-family:inherit; font-size:0.76rem; font-weight:800; cursor:pointer;"><i class="fa-solid fa-rotate-left"></i> عرض كل المنتجات</button>`
      : '';
    const shown = Math.min(state.visibleCount, list.length);
    countEl.innerHTML = `أميز المنتجات: معروض ${shown} من أصل ${list.length} جهاز${filterInfo}`;
  }

  if (list.length === 0) {
    grid.innerHTML = `
      <div style="grid-column:1/-1; text-align:center; padding:60px 20px; background:var(--bg-white); border-radius:20px; border:1.5px solid var(--border);">
        <i class="fa-solid fa-magnifying-glass" style="font-size:2.4rem; color:var(--brand); margin-bottom:12px;"></i>
        <h3>لم يتم العثور على نتائج مطابقة${state.searchQuery ? ` لـ "${escapeHTML(state.searchQuery)}"` : ''}</h3>
        <p style="color:var(--text-muted); margin:6px 0 18px;">جرب كتابة كلمة مثل: قلايه، ميكر، فرن، خلاط، كبه، أو عرض جميع المنتجات.</p>
        <button class="btn-brand" onclick="resetCatalogFilters()">عرض جميع المنتجات</button>
      </div>
    `;
    return;
  }

  // «أميز المنتجات» on the home page is a static grid, four cards to a row.
  const cards = list.slice(0, state.visibleCount).map((prod, idx) => buildProductCardHTML(prod, idx));
  grid.classList.remove('is-moving-rail');
  grid.innerHTML = cards.join('');
  observeNewElements();
  renderLoadMoreButton(list.length);
}

let loadMoreObserver = null;
let pendingLoadMore = null;

function runPendingLoadMore() {
  const pending = pendingLoadMore;
  if (!pending) return;
  if (!pending.el.isConnected) {
    pendingLoadMore = null;
    return;
  }
  const rect = pending.el.getBoundingClientRect();
  if (rect.top > window.innerHeight + 400) return;
  pendingLoadMore = null;
  if (loadMoreObserver) {
    loadMoreObserver.disconnect();
    loadMoreObserver = null;
  }
  pending.fn();
}

if (typeof window !== 'undefined' && !window.__loadMoreScrollBound) {
  window.__loadMoreScrollBound = true;
  window.addEventListener('scroll', runPendingLoadMore, { passive: true });
  window.addEventListener('resize', runPendingLoadMore, { passive: true });
}

// Auto-load the next batch as soon as the end of the grid comes into view,
// whether the visitor scrolls down gradually or jumps straight to the bottom.
function observeLoadMore(sentinel, onLoad) {
  if (!sentinel) return;
  pendingLoadMore = { el: sentinel, fn: onLoad };
  if (loadMoreObserver) loadMoreObserver.disconnect();
  if (typeof IntersectionObserver === 'undefined') return;
  loadMoreObserver = new IntersectionObserver((entries) => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    if (loadMoreObserver) {
      loadMoreObserver.disconnect();
      loadMoreObserver = null;
    }
    runPendingLoadMore();
  }, { rootMargin: '400px 0px', threshold: 0 });
  loadMoreObserver.observe(sentinel);
}

function renderLoadMoreButton(totalCount) {
  let holder = document.getElementById('loadMoreHolder');
  if (!holder) {
    holder = document.createElement('div');
    holder.id = 'loadMoreHolder';
    holder.style.cssText = 'grid-column:1/-1; text-align:center; padding:8px 0 24px;';
    const grid = document.getElementById('productsGrid');
    if (grid) grid.after(holder);
  }
  if (totalCount > state.visibleCount) {
    const remaining = totalCount - state.visibleCount;
    holder.innerHTML = `<button class="btn-brand" type="button" onclick="loadMoreProducts()"><i class="fa-solid fa-chevron-down"></i> تحميل المزيد (${remaining} منتج)</button>`;
    if (loadMoreObserver) {
      loadMoreObserver.disconnect();
      loadMoreObserver = null;
    }
    pendingLoadMore = null;
  } else {
    holder.innerHTML = '';
    if (loadMoreObserver) {
      loadMoreObserver.disconnect();
      loadMoreObserver = null;
    }
  }
}

window.loadMoreProducts = function() {
  state.visibleCount += HOME_FEATURED_STEP;
  renderCatalogGrid();
};

function renderCatalogSkeleton(gridId) {
  const grid = document.getElementById(gridId || 'productsGrid');
  if (!grid) return;
  const card = `
    <div class="product-card-skeleton" aria-hidden="true" style="background:var(--bg-white); border-radius:20px; border:1.5px solid var(--border); padding:16px;">
      <div style="width:100%; aspect-ratio:1; border-radius:14px; background:linear-gradient(90deg,#eceff3 25%,#f6f8fa 50%,#eceff3 75%); background-size:200% 100%; animation:diamondSkeletonShimmer 1.3s infinite;"></div>
      <div style="height:14px; width:70%; margin:14px 0 8px; border-radius:7px; background:linear-gradient(90deg,#eceff3 25%,#f6f8fa 50%,#eceff3 75%); background-size:200% 100%; animation:diamondSkeletonShimmer 1.3s infinite;"></div>
      <div style="height:12px; width:45%; margin:0 0 12px; border-radius:6px; background:linear-gradient(90deg,#eceff3 25%,#f6f8fa 50%,#eceff3 75%); background-size:200% 100%; animation:diamondSkeletonShimmer 1.3s infinite;"></div>
      <div style="height:30px; width:100%; border-radius:10px; background:linear-gradient(90deg,#eceff3 25%,#f6f8fa 50%,#eceff3 75%); background-size:200% 100%; animation:diamondSkeletonShimmer 1.3s infinite;"></div>
    </div>`;
  grid.innerHTML = Array.from({ length: gridId === 'productsGrid' ? HOME_FEATURED_INITIAL : CATALOG_PAGE_SIZE }, () => card).join('');
}

window.resetCatalogFilters = function() {
  state.activeCategory = 'all';
  state.searchQuery = '';
  state.subLabel = '';
  state.maxPrice = state.priceCeiling;
  const s1 = document.getElementById('catalogSearchInput');
  const s2 = document.getElementById('headerSearchInput');
  if (s1) s1.value = '';
  if (s2) s2.value = '';
  syncPriceSliderBounds();
  closeLiveSearchDropdown();
  renderCategoriesGrid();
  renderCatalogGrid();
};

// ==================== INSTANT LIVE SEARCH DROPDOWN ====================
function renderLiveSearchDropdown(rawQuery) {
  const dropdown = document.getElementById('headerLiveSearchDropdown');
  if (!dropdown) return;

  const q = (rawQuery || '').trim();
  if (!q) {
    dropdown.classList.remove('open');
    dropdown.innerHTML = '';
    return;
  }

  // Search across ALL products regardless of active category so user always finds what they type.
  // Hidden products only match by product code or name and are labelled «تم نفذ الكمية».
  const matched = state.products.filter(p => isProductHidden(p)
    ? hiddenProductSearchMatch(p, q)
    : smartProductSearchMatch(p, q));

  if (matched.length === 0) {
    dropdown.innerHTML = `
      <div style="padding:18px; text-align:center; color:var(--text-muted); font-size:0.86rem;">
        لا توجد أجهزة مطابقة لـ "<strong>${escapeHTML(q)}</strong>" — جرب كتابة: قلايه، ميكر، فرن، خلاط، مكواه
      </div>
    `;
    dropdown.classList.add('open');
    return;
  }

  dropdown.innerHTML = `
    <div class="search-live-header">
      <span>نتائج البحث الذكي (${matched.length} جهاز)</span>
      <span style="color:var(--brand-dark);">شحن مجاني + ضمان سنة</span>
    </div>
    ${matched.slice(0, 8).map(p => `
      <a href="${productPath(p.id)}" class="search-live-item">
        <img ${getSafeImageAttr(p)} />
        <div class="search-live-info">
          <div class="search-live-title">${escapeHTML(p.name)}</div>
          <div class="search-live-meta">
            <span class="sku-tag" style="font-size:0.75rem;">${escapeHTML(p.model)}</span>
            <span>${escapeHTML(p.categoryLabel)}</span>
            <span>• ${escapeHTML(p.wattage)}</span>
          </div>
        </div>
        <div class="search-live-price">${formatProductPrice(p)}</div>
      </a>
    `).join('')}
  `;
  dropdown.classList.add('open');
}

function closeLiveSearchDropdown() {
  const dropdown = document.getElementById('headerLiveSearchDropdown');
  if (dropdown) dropdown.classList.remove('open');
}

window.focusMobileSearch = function() {
  const input = document.getElementById('headerSearchInput');
  if (input) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => input.focus(), 300);
  }
};

// ==================== VOICE SEARCH ====================
// Uses the browser Speech Recognition API (Chrome / Android). The mic button sits
// inside the search bar; speaking fills the field and opens the results.
let voiceSearchRecognition = null;

window.startVoiceSearch = function() {
  const input = document.getElementById('headerSearchInput');
  const btn = document.getElementById('voiceSearchBtn');
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  if (!Recognition || !input) {
    showToast('البحث الصوتي غير مدعوم في هذا المتصفح — جرّب Chrome أو متصفح الموبايل');
    return;
  }

  if (voiceSearchRecognition) {
    voiceSearchRecognition.onend = null;
    voiceSearchRecognition.abort();
    voiceSearchRecognition = null;
    if (btn) {
      btn.classList.remove('listening');
      btn.setAttribute('aria-pressed', 'false');
    }
    return;
  }

  const recognition = new Recognition();
  recognition.lang = 'ar-EG';
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;

  const setListening = (on) => {
    if (!btn) return;
    btn.classList.toggle('listening', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.title = on ? 'جاري الاستماع… اضغط للإلغاء' : 'البحث بالصوت';
  };

  recognition.onstart = () => {
    setListening(true);
    showToast('اتكلم دلوقتي… قول اسم المنتج');
  };

  recognition.onresult = (event) => {
    const transcript = Array.from(event.results)
      .map((result) => result[0].transcript)
      .join(' ')
      .trim();
    if (!transcript) return;
    input.value = transcript;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const last = event.results[event.results.length - 1];
    if (last.isFinal) {
      setTimeout(() => submitHeaderSearch(), 250);
    }
  };

  recognition.onerror = (event) => {
    const code = event && event.error;
    if (code === 'not-allowed' || code === 'service-not-allowed') {
      showToast('لازم تسمح للموقع باستخدام المايك من إعدادات المتصفح');
    } else if (code === 'no-speech') {
      showToast('مسِمتش صوت — اضغط المايك وجرّب تاني');
    } else if (code !== 'aborted') {
      showToast('حصلت مشكلة في البحث الصوتي — جرّب تاني');
    }
  };

  recognition.onend = () => {
    voiceSearchRecognition = null;
    setListening(false);
  };

  voiceSearchRecognition = recognition;
  try {
    recognition.start();
  } catch (err) {
    voiceSearchRecognition = null;
    setListening(false);
    showToast('حصلت مشكلة في تشغيل المايك — جرّب تاني');
  }
};

// ==================== PRODUCT VIDEO EMBED & SHOWCASE ENGINE ====================
function parseVideoEmbedInfo(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return null;

  // 0. Admin-uploaded video stored in IndexedDB (idb://video_...)
  if (url.startsWith('idb://')) {
    return { type: 'idb-video', videoKey: url };
  }

  // 1. Direct video file (.mp4, .webm, .ogg, .mov) or Data URL (data:video/...)
  if (/^(data:video\/|.*\.(mp4|webm|ogg|mov)(\?.*)?$)/i.test(url)) {
    return { type: 'video', src: url };
  }

  // 2. YouTube (watch?v=, youtu.be/, youtube.com/shorts/, youtube.com/embed/)
  const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{6,15})/);
  if (ytMatch && ytMatch[1]) {
    return {
      type: 'iframe',
      src: `https://www.youtube.com/embed/${ytMatch[1]}?rel=0`,
      externalUrl: url,
      platform: 'YouTube'
    };
  }

  // 3. Facebook video / Reel
  if (/facebook\.com|fb\.watch/i.test(url)) {
    return {
      type: 'iframe',
      src: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url)}&show_text=false`,
      externalUrl: url,
      platform: 'Facebook'
    };
  }

  // 4. Generic embeddable URL or external link
  return {
    type: 'iframe',
    src: url,
    externalUrl: url,
    platform: 'الفيديو'
  };
}

function buildProductVideoTabHTML(product) {
  const embed = parseVideoEmbedInfo(product.videoUrl);
  const warrantyTxt = product.warranty || state.settings.warrantyText || 'ضمان معتمد رسمي من شركة المغربي لمدة سنة';
  const gallery = Array.isArray(product.gallery) && product.gallery.length ? product.gallery : [product.image];

  if (embed) {
    let playerHTML = '';
    if (embed.type === 'idb-video') {
      playerHTML = `
        <video id="pdpIdbVideoPlayer"
               data-idb-key="${escapeHTML(embed.videoKey)}"
               class="pdp-video-native"
               controls
               playsinline
               preload="metadata"
               poster="${escapeHTML(webpAssetUrl(product.image) || 'assets/products/hero-showcase.webp')}">
          متصفحك لا يدعم تشغيل الفيديو المباشر.
        </video>
      `;
    } else if (embed.type === 'video') {
      playerHTML = `
        <video class="pdp-video-native" controls playsinline preload="metadata" poster="${escapeHTML(webpAssetUrl(product.image) || 'assets/products/hero-showcase.webp')}">
          <source src="${escapeHTML(embed.src)}" />
          متصفحك لا يدعم تشغيل الفيديو المباشر.
        </video>
      `;
    } else {
      playerHTML = `
        <iframe class="pdp-video-iframe"
                src="${escapeHTML(embed.src)}"
                title="${escapeHTML(product.name)}"
                frameborder="0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowfullscreen></iframe>
      `;
    }

    return `
      <div class="pdp-video-showcase">
        <div class="pdp-video-header">
          <div>
            <span class="section-kicker"><i class="fa-solid fa-circle-play"></i> فيديو توضيحي رسمي للجهاز</span>
            <h3 style="font-size:1.2rem; font-weight:900; margin-top:4px;">شاهد ${escapeHTML(normalizeDigits(product.name))} على الطبيعة</h3>
          </div>
          ${embed.externalUrl ? `
            <a href="${escapeHTML(embed.externalUrl)}" target="_blank" rel="noopener noreferrer" class="btn-outline" style="padding:8px 16px; font-size:0.84rem;">
              <i class="fa-solid fa-up-right-from-square"></i> فتح الفيديو في نافذة مستقلة
            </a>
          ` : ''}
        </div>

        <div class="pdp-video-frame">
          ${playerHTML}
        </div>

        <div class="pdp-video-footer-bar">
          <div>
            <strong><i class="fa-solid fa-shield-halved" style="color:var(--brand-dark);"></i> ${escapeHTML(warrantyTxt)}</strong>
            <span> • مع إمكانية معاينة وتجربة الجهاز عند الاستلام قبل الدفع</span>
          </div>
          <button type="button" class="btn-brand" style="padding:10px 20px; font-size:0.86rem;" onclick="addPdpProductToCart('${escapeHTML(product.id)}', true)">
            <i class="fa-solid fa-bolt"></i> اطلب الجهاز الآن بشحن مجاني
          </button>
        </div>
      </div>
    `;
  }

  // No video uploaded for this product: render nothing instead of a fake
  // studio placeholder that promises a video the store does not have.
  return '';
}

async function hydratePdpIdbVideo() {
  const videoEl = document.getElementById('pdpIdbVideoPlayer');
  if (!videoEl || typeof getAdminVideoBlob !== 'function') return;
  const key = videoEl.getAttribute('data-idb-key');
  if (!key) return;
  const blob = await getAdminVideoBlob(key);
  if (blob) {
    videoEl.src = URL.createObjectURL(blob);
  }
}

// ==================== DEDICATED PRODUCT DETAILS PAGE (product.html) ====================
// Product id from ?id= / ?model=, or from the static page p/<id>.html that
// tools/build-sitemap.mjs generates for every active product.
function currentProductKey() {
  const params = new URLSearchParams(window.location.search);
  const fromQuery = params.get('id') || params.get('model');
  if (fromQuery) return fromQuery;
  if (typeof window.__STATIC_PRODUCT_ID__ === 'string' && window.__STATIC_PRODUCT_ID__) {
    return window.__STATIC_PRODUCT_ID__;
  }
  const match = window.location.pathname.match(/\/p\/([^/]+)\.html$/);
  if (match) {
    try { return decodeURIComponent(match[1]); } catch (e) { return match[1]; }
  }
  return '';
}

// One canonical URL per product: the static page when one is generated
// (active catalogue), the query URL otherwise (hidden rows, local fallback).
function productPageUrl(product) {
  const id = String((product && product.id) || '').trim();
  if (!id) return SEO_SITE_URL + 'product.html';
  const hasStaticPage = product && product.active !== false && (state.products || []).some(p => p.id === id);
  return hasStaticPage
    ? SEO_SITE_URL + 'p/' + encodeURIComponent(id) + '.html'
    : SEO_SITE_URL + 'product.html?id=' + encodeURIComponent(id);
}

function findCatalogProductByKey(key) {
  const raw = String(key || '').trim();
  if (!raw) return null;
  let decoded = raw;
  try { decoded = decodeURIComponent(raw); } catch (e) { /* keep raw */ }
  const keys = Array.from(new Set([raw, decoded, raw.toLowerCase(), decoded.toLowerCase()]));
  return state.products.find(p => keys.includes(String(p.id || '').toLowerCase()) )
    || state.products.find(p => p.model && keys.includes(String(p.model).toLowerCase()))
    || null;
}

async function initProductDetailsPage() {
  const root = document.getElementById('productDetailPageRoot');
  if (!root) return;

  // Keep the static deep-content blocks (specs / suitable-for / FAQ) in the DOM
  // for crawlers and no-JS visitors: move them out of the replaced container
  // into a persistent sibling before the dynamic UI takes over.
  let staticDeep = null;
  const staticRoot = root.querySelector('.pdp-static-deep');
  if (staticRoot) {
    staticDeep = staticRoot;
    staticRoot.remove();
    staticRoot.style.display = '';
    root.insertAdjacentElement('afterend', staticDeep);
  }

  const prodId = currentProductKey();
  // While the live catalog is still loading, wait instead of rendering the
  // stale localStorage copy (which may predate an admin edit); the catalog
  // load completion re-runs this initializer with the fresh products.
  if (state.catalogLoading) {
    // Keep the prerendered skeleton on product pages so the layout does not
    // collapse to a spinner and jump when the live catalog arrives.
    if (!root.querySelector('.pdp-main-card')) {
      root.innerHTML = '<div style="padding:60px; text-align:center;"><h3>جارٍ تحميل المنتج…</h3></div>';
    }
    return;
  }
  // No ?id= means there is no product to show; never fall back to an
  // arbitrary catalog row, or every bare product.html link looks like a bug.
  let product = prodId ? findCatalogProductByKey(prodId) : null;

  // A deep link can point at a product that is not in the active catalog
  // (hidden SKU, or an old link/bookmark). Ask Supabase for that exact row so
  // the page shows the real product instead of "deleted from the store".
  if (!product && prodId && window.DiamondStoreData && typeof window.DiamondStoreData.findProduct === 'function') {
    root.innerHTML = '<div style="padding:60px; text-align:center;"><h3>جارٍ تحميل المنتج…</h3></div>';
    const fromDb = await window.DiamondStoreData.findProduct(prodId);
    if (fromDb) {
      product = fromDb;
      if (!state.products.some(p => p.id === fromDb.id) && fromDb.inStock !== false) {
        state.products = state.products.concat(fromDb);
      }
    }
  }

  if (!product) {
    // A dead ?id= is a soft 404: keep it out of the index and never let it
    // advertise a Product that does not exist.
    setPageSeo({
      title: 'المنتج غير موجود | Diamond Store',
      description: 'هذا المنتج غير متاح حاليًا في متجر Diamond Store — تصفح باقي أجهزة سوكاني المنزلية بأسعار المصنع وشحن لكل المحافظات.',
      image: 'assets/og-image.jpg',
      robots: 'noindex, follow',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        'name': 'المنتج غير موجود | Diamond Store',
        'inLanguage': 'ar',
        'isPartOf': { '@id': SEO_SITE_URL + '#website' }
      }
    });
    const bcCurrent = document.getElementById('bcProductName');
    if (bcCurrent) bcCurrent.textContent = 'المنتج غير موجود';
    const bcCat = document.getElementById('bcCategoryLink');
    if (bcCat) {
      bcCat.textContent = 'كل الأجهزة';
      bcCat.href = '/#catalogSection';
    }
    root.innerHTML = `
      <div class="pdp-notfound">
        <span class="pdp-notfound-icon"><i class="fa-solid fa-box-open"></i></span>
        <h1 class="pdp-notfound-title">المنتج غير موجود</h1>
        <p class="pdp-notfound-text">
          الرابط قديم أو الجهاز ده لم يعد متاحًا في المتجر.
          تقدر تتصفح كل أجهزة سوكاني المنزلية، أو تدور على الموديل من البحث فوق.
        </p>
        <div class="pdp-notfound-actions">
          <a href="/#catalogSection" class="btn-brand">تصفح كل المنتجات <i class="fa-solid fa-arrow-left"></i></a>
          <a href="/#contactSection" class="btn-outline">تواصل معنا</a>
        </div>
        <div class="pdp-notfound-cats">
          <a href="${categoryHref('kitchen')}"><i class="fa-solid fa-utensils"></i> أجهزة المطبخ</a>
          <a href="${categoryHref('home')}"><i class="fa-solid fa-house"></i> الأجهزة المنزلية</a>
          <a href="${categoryHref('care')}"><i class="fa-solid fa-sparkles"></i> العناية الشخصية</a>
        </div>
      </div>`;
    const relGrid = document.getElementById('relatedProductsGrid');
    const relSection = relGrid ? relGrid.closest('.related-products-section') : null;
    if (relGrid) {
      const suggestions = state.products.filter(p => isProductAvailable(p)).slice(0, 4);
      relGrid.innerHTML = suggestions.map(p => `
        <a class="pdp-notfound-suggestion" href="${productPath(p.id)}">
          <img src="${escapeHTML(webpAssetUrl(p.image) || 'assets/products/placeholder.webp')}" alt="${escapeHTML(normalizeDigits(p.name))}" loading="lazy" />
          <span>${escapeHTML(normalizeDigits(p.name))}</span>
          <strong>${formatProductPrice(p)}</strong>
        </a>`).join('');
      if (relSection) relSection.hidden = suggestions.length === 0;
    }
    return;
  }

  // The listing payload skips the heavy detail fields (specs, features,
  // gallery, video). Pull the full row so those tabs are never empty.
  if (needsProductDetails(product) && window.DiamondStoreData && typeof window.DiamondStoreData.findProduct === 'function') {
    try {
      const fullProduct = await window.DiamondStoreData.findProduct(product.id || prodId);
      if (fullProduct) product = { ...product, ...fullProduct };
    } catch (err) {
      console.warn('[Diamond] Product detail fetch notice:', err);
    }
  }
  const available = isProductAvailable(product);
  const storeName = state.settings?.storeName || 'Diamond Store';
  const warrantyTxt = product.warranty || state.settings?.warrantyText || 'ضمان معتمد رسمي من شركة المغربي لمدة سنة';
  // No fake "official studio" section when the store has not uploaded a video.
  const productVideoEmbed = parseVideoEmbedInfo(product.videoUrl);
  const hasProductVideo = Boolean(productVideoEmbed);

  state.pdpQty = 1;
  document.title = productSeoTitle(product, storeName);

  // Update Breadcrumb
  const bcCat = document.getElementById('bcCategoryLink');
  const bcName = document.getElementById('bcProductName');
  if (bcCat) {
    bcCat.textContent = product.categoryLabel;
    bcCat.href = categoryHref(product.category);
  }
  if (bcName) bcName.textContent = normalizeDigits(product.name);

  // Highlight active category in navbar
  document.querySelectorAll('#headerCatNav a.cat-nav-link').forEach(link => {
    link.classList.toggle('active', link.getAttribute('data-cat') === product.category);
  });

  // Build Gallery images array
  const galleryImages = Array.isArray(product.gallery) && product.gallery.length > 0
    ? product.gallery.map(webpAssetUrl)
    : [product.image, product.fallbackImage || 'assets/products/placeholder.webp'].filter(Boolean).map(webpAssetUrl);

  const discountPct = product.oldPrice > product.price
    ? Math.round(((product.oldPrice - product.price) / product.oldPrice) * 100)
    : 0;
  const savedAmount = product.oldPrice > product.price ? product.oldPrice - product.price : 0;
  const isWish = state.wishlist.includes(product.id);

  const featuresListHTML = (product.features || []).map(f => `
    <li><i class="fa-solid fa-circle-check"></i> <span>${escapeHTML(normalizeDigits(f))}</span></li>
  `).join('');

  const specsRowsHTML = Object.entries(product.specs || {
    'الموديل': product.model,
    'القدرة الكهربائية': product.wattage,
    'السعة / الغيارات': product.capacity,
    'الضمان': warrantyTxt,
    'الشحن': 'شحن مجاني للطلبات من 1000 ج.م'
  }).map(([k, v]) => `
    <tr>
      <td>${escapeHTML(k)}</td>
      <td style="font-weight:700; color:var(--text-dark);">${escapeHTML(normalizeDigits(k === 'الضمان' ? warrantyTxt : v))}</td>
    </tr>
  `).join('');

  // تقييمات المنتج: تقييمات العملاء الحقيقية من قاعدة البيانات + أي تقييم محفوظ
  // محليًا من المتصفح. مفيش تقييمات مولّدة، ولو مفيش تقييم بنقولها صريحة.
  const storedReviews = readJSONStorage(`diamond_reviews_${product.id}`, null);
  const localReviews = Array.isArray(storedReviews) ? storedReviews : [];
  const reviewTagKey = value => String(value || '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[×xX]/g, 'x')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  const catalogReviews = (Array.isArray(state.reviews) ? state.reviews : [])
    .filter(r => {
      if (!r) return false;
      const tag = reviewTagKey(r.tag);
      if (!tag) return false;
      if (tag === reviewTagKey(product.name)) return true;
      return Boolean(product.model) && tag.includes(reviewTagKey(product.model));
    })
    .map(r => ({ author: r.name, date: r.date, rating: r.rating, comment: r.text }));
  const savedReviews = [...localReviews, ...catalogReviews];
  const reviewSummary = savedReviews.length
    ? {
        rating: Math.round((savedReviews.reduce((sum, r) => sum + (Number(r.rating) || 5), 0) / savedReviews.length) * 10) / 10,
        count: savedReviews.length
      }
    : { rating: 0, count: 0 };

  // Product SEO: each ?id= URL gets its own title, description, card and rich result.
  const pdpUrl = productPageUrl(product);
  const pdpPrice = Number(product.price) || 0;
  const pdpOldPrice = Number(product.oldPrice) || 0;
  // Real copy from the catalogue row (short_desc) beats a generated filler line.
  const pdpRawDesc = typeof sanitizeDescription === 'function'
    ? sanitizeDescription(product.shortDesc || product.description || '')
    : String(product.shortDesc || product.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const pdpDesc = clipWords(pdpRawDesc, 200);
  const pdpShort = pdpDesc || productFallbackDescription(product);
  const pdpWarranty = String(product.warranty || '').trim();
  const pdpShipping = String(product.shipping || '').trim();
  const pdpMetaDesc = clipWords([
    `${normalizeDigits(product.name)} بسعر ${pdpPrice.toLocaleString('en-US')} ج.م${pdpOldPrice > pdpPrice ? ` بدل ${pdpOldPrice.toLocaleString('en-US')}` : ''}`,
    pdpShort,
    pdpWarranty,
    pdpShipping
  ].filter(Boolean).join(' — '), 160);
  // التقييم في البيانات المنظمة من التقييمات المنشورة فقط (نفس reviewSummary
  // المعروض على الصفحة)، وليس من قيم rating/reviews_count الافتراضية في الجدول.
  const pdpAggregate = reviewSummary.count > 0
    ? { ratingValue: reviewSummary.rating, reviewCount: reviewSummary.count }
    : null;
  const pdpSpecs = [
    product.wattage ? { '@type': 'PropertyValue', 'name': 'القدرة', 'value': String(product.wattage) } : null,
    product.capacity ? { '@type': 'PropertyValue', 'name': 'السعة', 'value': String(product.capacity) } : null,
    pdpWarranty ? { '@type': 'PropertyValue', 'name': 'الضمان', 'value': pdpWarranty } : null
  ].filter(Boolean);
  setPageSeo({
    title: productSeoTitle(product, storeName),
    description: pdpMetaDesc,
    canonical: pdpUrl,
    image: galleryImages[0],
    imageAlt: normalizeDigits(product.name),
    type: 'product',
    robots: 'index, follow, max-image-preview:large, max-snippet:-1',
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Product',
          '@id': pdpUrl + '#product',
          'name': normalizeDigits(product.name),
          'description': pdpShort,
          'sku': String(product.id),
          ...(product.model ? { 'mpn': String(product.model) } : {}),
          'image': galleryImages.map(seoAbsoluteUrl),
          'brand': { '@type': 'Brand', 'name': 'SOKANY' },
          'url': pdpUrl,
          ...(product.categoryLabel ? { 'category': product.categoryLabel } : {}),
          ...(pdpSpecs.length ? { 'additionalProperty': pdpSpecs } : {}),
          ...(pdpAggregate ? {
            'aggregateRating': {
              '@type': 'AggregateRating',
              'ratingValue': pdpAggregate.ratingValue,
              'reviewCount': pdpAggregate.reviewCount,
              'bestRating': 5,
              'worstRating': 1
            }
          } : {}),
          ...(pdpPrice > 0 ? {
            'offers': {
              '@type': 'Offer',
              'url': pdpUrl,
              'priceCurrency': 'EGP',
              'price': pdpPrice,
              'availability': available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
              'itemCondition': 'https://schema.org/NewCondition',
              'priceValidUntil': new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
              'seller': { '@type': 'Organization', 'name': storeName }
            }
          } : {})
        },
        {
          '@type': 'BreadcrumbList',
          'itemListElement': [
            { '@type': 'ListItem', 'position': 1, 'name': 'الرئيسية', 'item': SEO_SITE_URL },
            {
              '@type': 'ListItem',
              'position': 2,
              'name': product.categoryLabel || 'الأقسام',
              'item': SEO_SITE_URL + (product.category ? categoryHref(product.category) : 'category.html')
            },
            { '@type': 'ListItem', 'position': 3, 'name': normalizeDigits(product.name), 'item': pdpUrl }
          ]
        }
      ]
    }
  });

  // Price is what chat and social previews show for a shop link.
  if (pdpPrice > 0) {
    seoSetMeta('property', 'product:price:amount', String(pdpPrice));
    seoSetMeta('property', 'product:price:currency', 'EGP');
  }

  root.innerHTML = `
    <div class="pdp-main-card">
      <div class="pdp-grid">
        <!-- Right Column: Studio Image Gallery -->
        <div class="pdp-gallery-sticky">
          <div class="pdp-main-img-stage is-primary-image" id="pdpMainImgStage" data-primary-img="${escapeHTML(galleryImages[0])}">
            <img id="img-${product.id}" src="${escapeHTML(galleryImages[0])}" alt="${escapeHTML(product.name)}" width="600" height="600" decoding="async" fetchpriority="high" onerror="${imgFallbackOnError()}" />
          </div>

          <div class="pdp-thumbs-row" id="pdpThumbsRow">
            ${galleryImages.map((imgUrl, idx) => `
              <button type="button" class="pdp-thumb-btn ${idx === 0 ? 'active' : ''}" data-img="${escapeHTML(imgUrl)}" onclick="switchPdpGalleryImage('${product.id}', this.dataset.img, this)">
                <img src="${escapeHTML(imgUrl)}" alt="${escapeHTML(product.name)}" loading="lazy" decoding="async" width="80" height="80" onerror="${imgFallbackOnError()}" />
              </button>
            `).join('')}
            ${hasProductVideo ? `
            <button type="button" class="pdp-thumb-btn pdp-video-thumb-shortcut" onclick="openPdpVideoTab()" title="مشاهدة فيديو توضيحي للمنتج">
              <i class="fa-solid fa-circle-play"></i>
              <span>فيديو</span>
            </button>` : ''}
          </div>
        </div>

        <!-- Left Column: Product Information & Purchase Controls -->
        <div class="pdp-info-col">
          <div class="pdp-badges-top">
            <span class="sku-tag" style="font-size:0.86rem; padding:4px 12px;">موديل: ${escapeHTML(normalizeDigits(product.model))}</span>
            <span class="card-badge">${escapeHTML(normalizeDigits(product.badge || product.categoryLabel))}</span>
            <span class="card-badge" style="${available ? 'background:#e8f5e9; color:#1b5e20; border-color:#c8e6c9;' : 'background:#ffebee; color:#b71c1c; border-color:#ffcdd2;'}">
              <i class="fa-solid ${available ? 'fa-circle-check' : 'fa-circle-xmark'}"></i> ${stockStatusLabel(product)}
            </span>
          </div>

          <h1 class="pdp-title">${escapeHTML(normalizeDigits(product.name))}</h1>

          <div class="pdp-rating-row">
            ${reviewSummary.count > 0 ? `
            <div class="pdp-stars">
              ${Array.from({ length: 5 }, (_, i) => `<i class="fa-solid fa-star${i < Math.round(reviewSummary.rating) ? '' : ' fa-star-half-stroke opacity-star'}"></i>`).join('')}
              <span style="color:var(--text-dark); margin-right:6px;">${reviewSummary.rating}</span>
            </div>
            <span style="color:var(--text-muted);">(${reviewSummary.count} تقييم من عملاء اشتروا المنتج)</span>
            ` : `
            <span class="pdp-no-reviews"><i class="fa-regular fa-star"></i> لسه مفيش تقييمات لهذا المنتج — كن أول من يقيّمه</span>
            `}
            <span style="color:var(--brand-dark); font-weight:800;"><i class="fa-solid fa-bolt"></i> القدرة: ${escapeHTML(normalizeDigits(product.wattage))}</span>
          </div>

          <!-- Price Box -->
          <div class="pdp-price-box">
            <div>
              <div style="font-size:0.84rem; font-weight:800; color:var(--text-muted); margin-bottom:4px;">${hasProductPrice(product) ? 'سعر العرض شامل الضريبة والشحن:' : 'تواصل معنا لمعرفة السعر:'}</div>
              <div style="display:flex; align-items:baseline; gap:12px; flex-wrap:wrap;">
                <span class="pdp-price-current">${hasProductPrice(product) ? `${Number(product.price).toLocaleString('en-US')} <small>ج.م</small>` : PRICE_ON_REQUEST}</span>
                ${hasProductPrice(product) && product.oldPrice > product.price ? `<span class="pdp-price-old">${formatEGP(product.oldPrice)}</span>` : ''}
              </div>
            </div>
            ${hasProductPrice(product) && discountPct > 0 ? `<div class="pdp-save-badge">وفر ${formatEGP(savedAmount)} (${discountPct}%)</div>` : ''}
          </div>

          <!-- Mandatory Trust Banners: Free Shipping + Official El-Maghraby 1 Year Warranty -->
          <div class="pdp-trust-banners">
            <div class="pdp-trust-card highlight">
              <div class="pdp-trust-icon"><i class="fa-solid fa-truck-fast"></i></div>
              <div>
                <strong>شحن مجاني للطلبات من 1000 ج.م</strong>
                <span>توصيل سريع لباب المنزل خلال 24 - 48 ساعة مجاناً</span>
              </div>
            </div>

            <div class="pdp-trust-card highlight">
              <div class="pdp-trust-icon"><i class="fa-solid fa-shield-halved"></i></div>
              <div>
                <strong>${escapeHTML(warrantyTxt)}</strong>
                <span>ضمان معتمد رسمي لمدة عام ضد عيوب الصناعة</span>
              </div>
            </div>

            <div class="pdp-trust-card">
              <div class="pdp-trust-icon"><i class="fa-solid fa-hand-holding-dollar"></i></div>
              <div>
                <strong>الدفع عند الاستلام</strong>
                <span>معاينة وفحص الجهاز قبل الدفع نقداً أو إنستا باي</span>
              </div>
            </div>

            <div class="pdp-trust-card">
              <div class="pdp-trust-icon"><i class="fa-solid fa-award"></i></div>
              <div>
                <strong>منتج سوكاني SOKANY أصلي</strong>
                <span>مكونات قياسية عالية الجودة بكتالوج المصنع</span>
              </div>
            </div>
          </div>

          <p style="font-size:0.96rem; color:var(--text-body); margin-bottom:20px; line-height:1.75;">
            ${formatDescription(product.shortDesc)}
          </p>

          <!-- Key Features Summary -->
          ${featuresListHTML ? `
            <div class="pdp-highlights-box">
              <h4><i class="fa-solid fa-star" style="color:var(--brand);"></i> أبرز مميزات ومواصفات الجهاز:</h4>
              <ul class="pdp-feature-list">${featuresListHTML}</ul>
            </div>
          ` : ''}

          <!-- Upgraded Purchase Action Module -->
          <div class="pdp-purchase-box">
            <div class="pdp-purchase-top-row">
              <div class="pdp-qty-wrap">
                <span class="pdp-qty-label">الكمية المطلوبة:</span>
                <div class="pdp-qty-selector">
                  <button type="button" onclick="changePdpQty(-1)" aria-label="تقليل الكمية">-</button>
                  <span id="pdpQtyVal">1</span>
                  <button type="button" onclick="changePdpQty(1)" aria-label="زيادة الكمية">+</button>
                </div>
                <span class="pdp-qty-subtotal" id="pdpQtySubtotal" data-unit-price="${Number(product.price)}">
                  ${hasProductPrice(product) ? `الإجمالي: ${formatEGP(product.price)}` : PRICE_ON_REQUEST}
                </span>
              </div>

              <div class="pdp-aux-btns">
                <button type="button" class="pdp-aux-pill ${isWish ? 'active' : ''}" id="pdpWishBtn" onclick="toggleWishlist('${product.id}')" title="إضافة للمفضلة">
                  <i class="fa-regular fa-heart"></i>
                  <span>المفضلة</span>
                </button>
                <button type="button" class="pdp-aux-pill ${state.compare.includes(product.id) ? 'active' : ''}" id="pdpCompareBtn" onclick="toggleCompareProduct('${product.id}')" title="إضافة للمقارنة">
                  <i class="fa-solid fa-scale-balanced"></i>
                  <span>قارن</span>
                </button>
              </div>
            </div>

            <div class="pdp-cta-grid">
              <button type="button" class="pdp-btn-add-cart" id="pdpAddCartBtn" ${available ? '' : 'disabled style="opacity:0.55; cursor:not-allowed;"'} onclick="addPdpProductToCart('${product.id}', false)">
                <i class="fa-solid fa-bag-shopping"></i>
                <span id="pdpAddCartBtnTxt">${available ? 'أضف للسلة' : unavailableActionLabel(product)}</span>
              </button>

              <button type="button" class="pdp-btn-buy-now" ${available ? '' : 'disabled style="opacity:0.55; cursor:not-allowed;"'} onclick="addPdpProductToCart('${product.id}', true)">
                <i class="fa-solid fa-bolt"></i>
                <span>اطلب الآن (شحن مجاني)</span>
              </button>
            </div>

            <button type="button" class="pdp-whatsapp-btn" onclick="orderDirectWhatsApp('${product.id}')">
              <i class="fa-brands fa-whatsapp" style="font-size:1.25rem; color:#16a34a;"></i>
              <span>طلب سريع عبر واتساب (شحن مجاني + ${escapeHTML(warrantyTxt)})</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Detailed Information Tabs (Features / Technical Specs / Shipping & Warranty / Reviews / Product Video) -->
    <div class="pdp-tabs-card" id="pdpTabsCard">
      <div class="pdp-tabs-header">
        <button type="button" class="pdp-tab-btn active" onclick="switchPdpTab('tab-specs', this)">
          <i class="fa-solid fa-sliders"></i> المواصفات الفنية الكاملة
        </button>
        <button type="button" class="pdp-tab-btn" onclick="switchPdpTab('tab-features', this)">
          <i class="fa-solid fa-list-check"></i> مميزات وتفاصيل التشغيل
        </button>
        <button type="button" class="pdp-tab-btn" onclick="switchPdpTab('tab-warranty', this)">
          <i class="fa-solid fa-shield-halved"></i> الضمان والشحن المجاني
        </button>
        <button type="button" class="pdp-tab-btn" onclick="switchPdpTab('tab-reviews', this)">
          <i class="fa-solid fa-comments"></i> تقييمات العملاء (${savedReviews.length})
        </button>
        ${hasProductVideo ? `<button type="button" class="pdp-tab-btn pdp-video-tab-btn" id="pdpVideoTabBtn" onclick="switchPdpTab('tab-video', this)">
          <i class="fa-solid fa-circle-play"></i> فيديو توضيحي للمنتج
          <span class="video-live-dot"></span>
        </button>` : ''}
      </div>

      <div class="pdp-tab-panel active" id="tab-specs">
        <h3 style="font-size:1.15rem; font-weight:900; margin-bottom:14px;">الجدول الفني لموديل ${escapeHTML(normalizeDigits(product.model))}</h3>
        <table class="clean-table" style="font-size:0.94rem;">
          <tbody>${specsRowsHTML}</tbody>
        </table>
      </div>

      <div class="pdp-tab-panel" id="tab-features">
        <h3 style="font-size:1.15rem; font-weight:900; margin-bottom:14px;">لماذا تختار ${escapeHTML(normalizeDigits(product.name))}؟</h3>
        <p style="margin-bottom:16px; color:var(--text-body);">${formatDescription(product.shortDesc)}</p>
        <ul class="pdp-feature-list" style="font-size:0.96rem; gap:12px;">
          ${featuresListHTML}
          <li><i class="fa-solid fa-circle-check"></i> <span>تصميم عصري متين يتحمل الاستخدام اليومي المكثف في المطبخ والمنزل.</span></li>
          <li><i class="fa-solid fa-circle-check"></i> <span>يأتي في العبوة الأصلية الكاملة مع دليل الاستخدام وشهادة ${escapeHTML(warrantyTxt)}.</span></li>
        </ul>
      </div>

      <div class="pdp-tab-panel" id="tab-warranty">
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:20px;">
          <div style="background:var(--brand-soft); border:1.5px solid var(--brand-tint); border-radius:16px; padding:20px;">
            <h4 style="color:var(--brand-dark); font-size:1.05rem; margin-bottom:8px;"><i class="fa-solid fa-truck-fast"></i> سياسة الشحن المجاني لجميع المحافظات</h4>
            <p style="font-size:0.9rem; color:var(--text-body);">
              يقدم متجر <strong>${escapeHTML(storeName)}</strong> شحناً لكل محافظات مصر (القاهرة، الجيزة، الإسكندرية، الدلتا، القناة، الصعيد، وسيناء) خلال 24 إلى 48 ساعة عمل لباب المنزل. الشحن مجاني للطلبات من ${escapeHTML(String(state.settings?.freeShippingThreshold ?? 1000))} ج.م، وللطلبات الأقل تُحسب رسوم الشحن حسب المحافظة وتظهر تلقائياً قبل تأكيد الطلب.
            </p>
          </div>
          <div style="background:var(--bg-page); border:1.5px solid var(--border); border-radius:16px; padding:20px;">
            <h4 style="color:var(--text-dark); font-size:1.05rem; margin-bottom:8px;"><i class="fa-solid fa-shield-halved" style="color:var(--brand);"></i> ${escapeHTML(warrantyTxt)}</h4>
            <p style="font-size:0.9rem; color:var(--text-body);">
              جميع أجهزة سوكاني مشمولة بـ <strong>${escapeHTML(warrantyTxt)}</strong> من تاريخ الاستلام ضد أي عيوب صناعة، مع إمكانية معاينة وتجربة الطلب عند الاستلام.
            </p>
          </div>
        </div>
      </div>

      <div class="pdp-tab-panel" id="tab-reviews">
        ${savedReviews.length ? '' : `<p style="color:var(--text-muted); margin-bottom:18px;"><i class="fa-regular fa-star"></i> لسه مفيش تقييمات منشورة لهذا المنتج — كن أول من يقيّمه من الفورم تحت.</p>`}
        <div class="reviews-grid" style="margin-bottom:24px;">
          ${savedReviews.map(r => `
            <div class="review-card">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                <strong style="font-size:0.92rem;">${escapeHTML(r.author)}</strong>
                <span style="font-size:0.75rem; color:var(--text-muted);">${escapeHTML(normalizeDigits(r.date))}</span>
              </div>
              <div style="color:#f59e0b; font-size:0.82rem; margin-bottom:8px;">
                ${'<i class="fa-solid fa-star"></i>'.repeat(Math.min(5, Math.max(1, Number(r.rating) || 5)))}
              </div>
              <p style="font-size:0.86rem; color:var(--text-body);">${escapeHTML(normalizeDigits(r.comment))}</p>
            </div>
          `).join('')}
        </div>

        <form onsubmit="submitProductReview(event, '${product.id}')" style="background:var(--bg-page); padding:20px; border-radius:16px; border:1px solid var(--border);">
          <h4 style="margin-bottom:12px; font-size:0.98rem;">أضف تقييمك لهذا المنتج</h4>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:12px; margin-bottom:12px;">
            <input type="text" id="revAuthor" required placeholder="الاسم والمحافظة" style="padding:10px 14px; border-radius:10px; border:1px solid var(--border); font-family:inherit;" />
            <select id="revStars" class="clean-select">
              <option value="5">5 نجوم — ممتاز جداً</option>
              <option value="4">4 نجوم — جيد جداً</option>
            </select>
          </div>
          <textarea id="revComment" required rows="2" placeholder="اكتب رأيك في الجهاز..." style="width:100%; padding:10px 14px; border-radius:10px; border:1px solid var(--border); font-family:inherit; margin-bottom:10px;"></textarea>
          <button type="submit" class="btn-brand" style="padding:10px 20px; font-size:0.86rem;">نشر التقييم</button>
        </form>
      </div>

      ${hasProductVideo ? `<div class="pdp-tab-panel" id="tab-video">
        ${buildProductVideoTabHTML(product)}
      </div>` : ''}
    </div>
  `;

  // Render Related Products Section (منتجات ذات صلة)
  renderRelatedProducts(product);
  bindPdpZoomLens();
  renderPdpStickyBuyBar(product);
  hydratePdpIdbVideo();
}

window.openPdpVideoTab = function() {
  const btn = document.getElementById('pdpVideoTabBtn');
  if (btn) {
    switchPdpTab('tab-video', btn);
    document.getElementById('pdpTabsCard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
};

function bindPdpZoomLens() {
  const stage = document.getElementById('pdpMainImgStage');
  if (!stage || !window.matchMedia('(min-width: 992px)').matches) return;
  const img = stage.querySelector('img');
  if (!img) return;

  stage.addEventListener('mousemove', (e) => {
    const r = stage.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 100;
    const y = ((e.clientY - r.top) / r.height) * 100;
    stage.classList.add('is-zooming');
    img.style.transformOrigin = `${x.toFixed(1)}% ${y.toFixed(1)}%`;
  });

  stage.addEventListener('mouseleave', () => {
    stage.classList.remove('is-zooming');
    img.style.transformOrigin = 'center center';
  });
}

function renderPdpStickyBuyBar(product) {
  const bar = document.getElementById('pdpStickyBuyBar');
  if (!bar || !product) return;
  const available = isProductAvailable(product);
  bar.innerHTML = `
    <div class="container pdp-sticky-inner">
      <div style="display:flex; align-items:center; gap:12px; min-width:0;">
        <img ${getSafeImageAttr(product)} style="width:46px; height:46px; object-fit:contain; border-radius:10px; border:1px solid var(--border); background:#fff; padding:3px;" />
        <div style="min-width:0;">
          <div style="font-size:0.88rem; font-weight:900; color:var(--text-dark); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHTML(product.name)}</div>
          <div style="font-size:0.78rem; color:var(--brand-dark); font-weight:800;">${formatProductPrice(product)} • شحن مجاني + ضمان سنة</div>
        </div>
      </div>
      <div style="display:flex; align-items:center; gap:10px;">
        <button type="button" class="btn-brand" style="padding:10px 20px; font-size:0.86rem; ${available ? '' : 'opacity:0.55; cursor:not-allowed;'}" ${available ? '' : 'disabled'} onclick="addPdpProductToCart('${product.id}', false)">
          <i class="fa-solid fa-bag-shopping"></i> <span>${available ? 'أضف للسلة' : unavailableActionLabel(product)}</span>
        </button>
        <button type="button" class="btn-brand" style="background:#1E1B18; padding:10px 18px; font-size:0.86rem; ${available ? '' : 'opacity:0.55; cursor:not-allowed;'}" ${available ? '' : 'disabled'} onclick="addPdpProductToCart('${product.id}', true)">
          <i class="fa-solid fa-bolt"></i> <span>اطلب الآن</span>
        </button>
      </div>
    </div>
  `;
}

window.switchPdpGalleryImage = function(productId, imgUrl, btnEl) {
  const mainImg = document.getElementById(`img-${productId}`);
  if (mainImg && mainImg.getAttribute('src') !== imgUrl) {
    mainImg.classList.add('img-switching');
    setTimeout(() => {
      mainImg.src = imgUrl;
      requestAnimationFrame(() => mainImg.classList.remove('img-switching'));
    }, 150);
  }
  const stage = document.getElementById('pdpMainImgStage');
  if (stage) stage.classList.toggle('is-primary-image', imgUrl === stage.dataset.primaryImg);
  document.querySelectorAll('#pdpThumbsRow .pdp-thumb-btn').forEach(b => b.classList.remove('active'));
  if (btnEl) btnEl.classList.add('active');
};

window.changePdpQty = function(delta) {
  const wasAtMax = state.pdpQty >= MAX_PIECES_PER_PRODUCT;
  state.pdpQty = Math.max(1, Math.min(MAX_PIECES_PER_PRODUCT, state.pdpQty + delta));
  if (delta > 0 && wasAtMax) showToast('الكمية المتاحة قطعتان فقط لكل منتج');
  const el = document.getElementById('pdpQtyVal');
  if (el) el.textContent = state.pdpQty;
  const subEl = document.getElementById('pdpQtySubtotal');
  if (subEl) {
    const unit = Number(subEl.getAttribute('data-unit-price') || 0);
    if (unit > 0) subEl.textContent = `الإجمالي: ${formatEGP(unit * state.pdpQty)}`;
  }
};

window.addPdpProductToCart = function(productId, openCheckoutImmediately = false) {
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return;
  if (!hasProductPrice(prod)) {
    showToast(`${PRICE_ON_REQUEST} — تواصل معنا عبر واتساب لمعرفة السعر`);
    return;
  }
  if (!isProductAvailable(prod)) {
    showToast('عذراً، تم نفذ الكمية');
    return;
  }

  const cap = maxPiecesFor(prod);
  const found = state.cart.find(c => c.id === productId);
  const inCart = found ? Number(found.qty) || 0 : 0;
  const qtyToAdd = Math.min(
    Math.max(1, Number(state.pdpQty) || 1),
    Math.max(0, cap - inCart)
  );
  if (qtyToAdd <= 0) {
    showToast('الكمية المتاحة قطعتان فقط لكل منتج');
    return;
  }
  if (found) found.qty = inCart + qtyToAdd;
  else state.cart.push({ id: prod.id, qty: qtyToAdd });

  localStorage.setItem('diamond_cart', JSON.stringify(state.cart));
  updateCartView();

  if (openCheckoutImmediately) {
    openCheckoutWindow();
  } else {
    addToCartWithAnimation(productId, null, true);
    const btn = document.getElementById('pdpAddCartBtn');
    const txt = document.getElementById('pdpAddCartBtnTxt');
    if (btn && txt) {
      btn.classList.add('added-flash');
      txt.textContent = `تمت إضافة (${qtyToAdd}) للسلة بنجاح ✓`;
      setTimeout(() => {
        btn.classList.remove('added-flash');
        txt.textContent = 'أضف للسلة';
      }, 2000);
    }
    showRichCartToast(prod, qtyToAdd);
    setTimeout(() => {
      openDrawer('cartDrawer');
    }, 620);
  }
};

window.switchPdpTab = function(panelId, btnEl) {
  document.querySelectorAll('.pdp-tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.pdp-tab-panel').forEach(p => p.classList.remove('active'));
  if (btnEl) btnEl.classList.add('active');
  document.getElementById(panelId)?.classList.add('active');
};

window.submitProductReview = function(e, productId) {
  e.preventDefault();
  const author = document.getElementById('revAuthor').value.trim();
  const rating = Number(document.getElementById('revStars').value || 5);
  const comment = document.getElementById('revComment').value.trim();
  if (!author || !comment) return;

  const key = `diamond_reviews_${productId}`;
  const current = JSON.parse(localStorage.getItem(key) || '[]');
  current.unshift({ author, rating, date: 'الآن', comment });
  localStorage.setItem(key, JSON.stringify(current));
  showToast('شكراً لك! تم إضافة تقييمك بنجاح');
  initProductDetailsPage();
};

function renderRelatedProducts(currentProduct) {
  const relGrid = document.getElementById('relatedProductsGrid');
  if (!relGrid) return;

  // Related products stay inside the product's own sub-category (the badge on
  // the card), so the row never mixes a meat grinder with a sandwich maker.
  // When nothing else shares the sub-category the row is hidden instead of
  // falling back to the broader category, which used to mix devices.
  const wantLabel = normalizeArabicText(currentProduct.categoryLabel || '');
  const relatedList = !wantLabel ? [] : state.products
    .filter(p => !isProductHidden(p) && p.id !== currentProduct.id && normalizeArabicText(p.categoryLabel || '') === wantLabel)
    .slice(0, 4);

  relGrid.innerHTML = relatedList.map((prod, idx) => buildProductCardHTML(prod, idx)).join('');
  const section = relGrid.closest('.related-products-section');
  if (section) section.hidden = relatedList.length === 0;
  observeNewElements();
}

// ==================== SPECTACULAR 3D PARABOLIC FLY-TO-CART ANIMATION ====================
function spawnCartImpactEffects(targetX, targetY, targetBtn) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  // 1. Expanding Shockwave Ring
  const wave = document.createElement('span');
  wave.className = 'cart-impact-shockwave';
  wave.style.left = `${targetX}px`;
  wave.style.top = `${targetY}px`;
  document.body.appendChild(wave);
  setTimeout(() => wave.remove(), 650);

  // 2. Radial Spark Particles (Brand Orange + Gold Palette)
  const palette = ['#E85D04', '#FF7B29', '#C84B00', '#FFB703', '#181512'];
  const sparkCount = 12;
  for (let i = 0; i < sparkCount; i++) {
    const spark = document.createElement('span');
    spark.className = 'cart-spark-particle';
    const angle = (Math.PI * 2 * i) / sparkCount + (Math.random() * 0.25 - 0.12);
    const dist = 28 + Math.random() * 28;
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist;
    spark.style.left = `${targetX - 4}px`;
    spark.style.top = `${targetY - 4}px`;
    spark.style.setProperty('--dx', `${dx.toFixed(1)}px`);
    spark.style.setProperty('--dy', `${dy.toFixed(1)}px`);
    spark.style.setProperty('--spark-color', palette[i % palette.length]);
    document.body.appendChild(spark);
    setTimeout(() => spark.remove(), 680);
  }

  // 3. Floating "+1" Celebration Pill
  const plusOne = document.createElement('div');
  plusOne.className = 'cart-plus-one-float';
  plusOne.style.left = `${targetX}px`;
  plusOne.style.top = `${targetY - 12}px`;
  plusOne.innerHTML = `<i class="fa-solid fa-check"></i> +1`;
  document.body.appendChild(plusOne);
  setTimeout(() => plusOne.remove(), 880);

  // 4. Elastic Bounce on Cart Button & Badge Pop
  if (targetBtn) {
    targetBtn.classList.remove('cart-hit-bounce');
    void targetBtn.offsetWidth;
    targetBtn.classList.add('cart-hit-bounce');
    setTimeout(() => targetBtn.classList.remove('cart-hit-bounce'), 600);
  }
  triggerBadgePop('cartCountPill');
  triggerBadgePop('mobCartBadge');
}

function triggerBadgePop(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove('badge-pop');
  void el.offsetWidth;
  el.classList.add('badge-pop');
}

window.addToCartWithAnimation = function(productId, evt, skipCartAdd = false) {
  const prodForAnim = state.products.find(p => p.id === productId);
  if (!skipCartAdd && prodForAnim && !hasProductPrice(prodForAnim)) {
    showToast(`${PRICE_ON_REQUEST} — تواصل معنا عبر واتساب لمعرفة السعر`);
    return;
  }
  if (!skipCartAdd && !isProductAvailable(prodForAnim)) {
    showToast('عذراً، تم نفذ الكمية');
    return;
  }

  // Visual Button Feedback on the clicked Add-to-Cart Button
  const clickedBtn = evt?.currentTarget || (evt?.target && evt.target.closest ? evt.target.closest('button') : null);
  if (clickedBtn && clickedBtn.classList.contains('btn-card-add') && !clickedBtn.dataset.animating) {
    clickedBtn.dataset.animating = '1';
    const origHTML = clickedBtn.innerHTML;
    clickedBtn.classList.add('is-added');
    clickedBtn.innerHTML = `<i class="fa-solid fa-check"></i> تمت الإضافة`;
    setTimeout(() => {
      clickedBtn.classList.remove('is-added');
      clickedBtn.innerHTML = origHTML;
      delete clickedBtn.dataset.animating;
    }, 1350);
  }

  const cardOrHeroContainer = evt?.target?.closest ? evt.target.closest('.product-card, .hero-showcase') : null;
  const sourceImg =
    (cardOrHeroContainer && cardOrHeroContainer.querySelector('img')) ||
    document.getElementById(`img-${productId}`) ||
    document.getElementById(`hero-img-${productId}`);
  const headerCartBtn = document.getElementById('cartTriggerBtn');
  const mobCartBtn = document.getElementById('mobCartBadge')?.closest('button');
  const cartBtn = (headerCartBtn && headerCartBtn.offsetWidth > 0) ? headerCartBtn : (mobCartBtn || headerCartBtn);

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (sourceImg && cartBtn && !reduceMotion) {
    const srcRect = sourceImg.getBoundingClientRect();
    const destRect = cartBtn.getBoundingClientRect();

    const startX = srcRect.left + srcRect.width / 2;
    const startY = srcRect.top + srcRect.height / 2;
    const endX = destRect.left + destRect.width / 2;
    const endY = destRect.top + destRect.height / 2;

    const clone = document.createElement('img');
    clone.src = sourceImg.src;
    clone.className = 'flying-img-clone';
    clone.style.top = `${startY - 36}px`;
    clone.style.left = `${startX - 36}px`;
    document.body.appendChild(clone);

    const dx = endX - startX;
    const dy = endY - startY;
    const midX = dx * 0.5;
    const arcLift = Math.min(-95, Math.max(-210, dy * 0.45 - 90));

    if (typeof clone.animate === 'function') {
      clone.style.transition = 'none';
      clone.animate([
        { transform: 'translate3d(0, 0, 0) scale(0.9) rotate(0deg)', opacity: 1, offset: 0 },
        { transform: `translate3d(${midX.toFixed(1)}px, ${arcLift.toFixed(1)}px, 0) scale(1.06) rotate(-14deg)`, opacity: 0.96, offset: 0.44 },
        { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(0.22) rotate(18deg)`, opacity: 0.25, offset: 1 }
      ], {
        duration: 740,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'forwards'
      });
    } else {
      requestAnimationFrame(() => {
        clone.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(0.24) rotate(16deg)`;
        clone.style.opacity = '0.2';
      });
    }

    // Spawn 3 subtle glowing trail dots along the parabolic curve
    [140, 280, 420].forEach((ms, idx) => {
      setTimeout(() => {
        const r = clone.getBoundingClientRect();
        if (!r.width) return;
        const dot = document.createElement('span');
        dot.className = 'cart-trail-dot';
        dot.style.left = `${r.left + r.width / 2 - 4}px`;
        dot.style.top = `${r.top + r.height / 2 - 4}px`;
        dot.style.transform = `scale(${1 - idx * 0.2})`;
        document.body.appendChild(dot);
        setTimeout(() => dot.remove(), 480);
      }, ms);
    });

    setTimeout(() => {
      clone.remove();
      spawnCartImpactEffects(endX, endY, cartBtn);
    }, 730);
  } else if (cartBtn) {
    const destRect = cartBtn.getBoundingClientRect();
    spawnCartImpactEffects(destRect.left + destRect.width / 2, destRect.top + destRect.height / 2, cartBtn);
  }

  if (!skipCartAdd) {
    addToCart(productId, true);
  }
};

// ==================== BUNDLE BUILDER (ADMIN-CONTROLLED BRIDE PACKAGE) ====================
const DEFAULT_BUNDLE_POOL = ['sk-10085', 'sk-b907', 'sk-999n', 'sk-10071', 'sk-7027n', 'sk-4007', 'sk-09122'];

function getBundlePoolIds() {
  const configured = state.settings?.bundleProductIds;
  if (Array.isArray(configured) && configured.length > 0) {
    return configured;
  }
  return DEFAULT_BUNDLE_POOL;
}

function getBundleDefaultSelectedIds() {
  const pool = getBundlePoolIds();
  const configured = state.settings?.bundleDefaultSelectedIds;
  if (Array.isArray(configured) && configured.length > 0) {
    const valid = configured.filter(id => pool.includes(id));
    if (valid.length > 0) return valid;
  }
  return pool.slice(0, 3);
}

function getBundleTierPercents() {
  const pick = (val, def) => {
    const n = Number(val);
    return Number.isFinite(n) && val !== '' && val !== null && val !== undefined ? n : def;
  };
  return {
    t2: pick(state.settings.bundleTier2, 10),
    t3: pick(state.settings.bundleTier3, 18),
    t4: pick(state.settings.bundleTier4, 25)
  };
}

function getBundlePercentForCount(count) {
  const percents = getBundleTierPercents();
  const steps = [
    { min: 4, percent: percents.t4 },
    { min: 3, percent: percents.t3 },
    { min: 2, percent: percents.t2 }
  ];
  const step = steps.find(s => count >= s.min);
  return step ? step.percent : 0;
}

function isDefaultBrideBundleSelection(selectedIds) {
  const defIds = getBundleDefaultSelectedIds();
  if (!defIds.length || selectedIds.length !== defIds.length) return false;
  const setA = new Set(selectedIds);
  return defIds.every(id => setA.has(id));
}

function calculateBundlePricing(selectedIds) {
  const count = selectedIds.length;
  const raw = selectedIds.reduce((sum, id) => {
    const item = state.products.find(x => x.id === id);
    return sum + (item ? Number(item.price) : 0);
  }, 0);

  const customFixed = Number(state.settings?.bundleCustomFixedPrice) || 0;
  if (customFixed > 0 && customFixed < raw && isDefaultBrideBundleSelection(selectedIds)) {
    const net = Math.round(customFixed);
    const saved = Math.max(0, raw - net);
    const effPct = raw > 0 ? Math.round((saved / raw) * 100) : 0;
    return { raw, net, saved, percent: effPct, isCustomFixed: true };
  }

  const pct = getBundlePercentForCount(count);
  const net = Math.round(raw * (1 - pct / 100));
  const saved = Math.max(0, raw - net);
  return { raw, net, saved, percent: pct, isCustomFixed: false };
}

async function refreshDiscountUi() {
  let hasActiveCoupons = false;
  try {
    const client = window.DiamondStoreData?.getClient?.();
    if (client) {
      const { data, error } = await client.from('coupons').select('code').eq('is_active', true).limit(1);
      hasActiveCoupons = !error && Array.isArray(data) && data.length > 0;
    }
  } catch (_) {}
  document.querySelectorAll('[data-discount-ui]').forEach(el => {
    el.style.display = hasActiveCoupons ? '' : 'none';
  });
}

function renderBundleSection() {
  const secEl = document.getElementById('bundleSection');
  const navPromoBtn = document.getElementById('navBridePromoBtn');
  const wsBrideBtn = document.getElementById('wsBrideTabBtn');
  const isEnabled = state.settings?.bundleEnabled !== false;

  if (secEl) secEl.style.display = isEnabled ? '' : 'none';
  if (navPromoBtn) navPromoBtn.style.display = isEnabled ? '' : 'none';
  if (wsBrideBtn) wsBrideBtn.style.display = isEnabled ? '' : 'none';
  if (!isEnabled) return;

  // Dynamic CMS Texts for Bride Package
  const kickerEl = document.getElementById('bundleSectionKicker');
  const titleEl = document.getElementById('bundleSectionTitle');
  const subEl = document.getElementById('bundleSectionSubtitle');
  if (kickerEl) kickerEl.textContent = state.settings.bundleKicker || 'عروض التجهيز والباكدجات المخصصة';
  if (titleEl) titleEl.textContent = state.settings.bundleTitle || 'كوّن باكدج العروسة واحصل على خصم تصاعدي حتى 25%';
  if (subEl) subEl.textContent = state.settings.bundleSubtitle || 'اختر أجهزتك المفضلة من سوكاني وشاهد التوفير الفوري مع شحن مجاني وضمان سنة كاملة';

  const grid = document.getElementById('bundleItemsGrid');
  if (!grid) return;

  const poolIds = getBundlePoolIds();
  const poolProducts = poolIds
    .map(id => state.products.find(p => p.id === id))
    .filter(p => isProductAvailable(p));
  state.bundleSelected = state.bundleSelected.filter(id => poolProducts.some(p => p.id === id));

  const defIds = getBundleDefaultSelectedIds();

  grid.innerHTML = poolProducts.map(p => {
    const sel = state.bundleSelected.includes(p.id);
    const isBridePick = defIds.includes(p.id);
    return `
      <div class="bundle-select-card ${sel ? 'selected' : ''}" onclick="toggleBundleProduct('${escapeHTML(p.id)}')">
        ${isBridePick ? `<span style="position:absolute; top:8px; right:8px; background:rgba(16,185,129,0.12); color:var(--brand-dark); font-size:0.75rem; font-weight:900; padding:2px 7px; border-radius:99px;"><i class="fa-solid fa-crown"></i> أساسي للعروسة</span>` : ''}
        <img ${getSafeImageAttr(p)} loading="lazy" />
        <div class="sku-tag" style="display:inline-block; margin-bottom:4px;">${escapeHTML(p.model)}</div>
        <h4 style="font-size:0.86rem; font-weight:800; line-height:1.35; margin-bottom:6px;">${escapeHTML(p.name)}</h4>
        <div style="font-weight:900; color:var(--brand-dark); font-size:0.94rem;">${formatProductPrice(p)}</div>
        <div style="margin-top:8px; font-size:0.76rem; font-weight:800; color:${sel ? 'var(--brand-dark)' : 'var(--text-muted)'};">
          <i class="fa-solid ${sel ? 'fa-circle-check' : 'fa-circle-plus'}"></i>
          ${sel ? 'مُختار ضمن الباكدج' : 'إضافة للباكدج'}
        </div>
      </div>
    `;
  }).join('');

  const count = state.bundleSelected.length;
  const tiers = getBundleTierPercents();

  // Keep the tier labels in sync with the admin settings
  const stepLabels = document.querySelectorAll('.bundle-steps span');
  const tierStepTexts = [
    `جهازين = خصم ${tiers.t2}% + شحن مجاني`,
    `3 أجهزة = خصم ${tiers.t3}% + شحن مجاني`,
    `4 أجهزة فأكثر = خصم ${tiers.t4}% + شحن مجاني`
  ];
  stepLabels.forEach((label, index) => {
    if (index < tierStepTexts.length) label.textContent = tierStepTexts[index];
  });

  const pricing = calculateBundlePricing(state.bundleSelected);

  let msg = 'اختر جهازين أو أكثر لتفعيل خصم المجموعة الفوري + شحن مجاني وضمان سنة';
  if (pricing.isCustomFixed) {
    msg = `عرض باكدج العروسة الخاص مُفعّل: سعر موحد ${formatEGP(pricing.net)} بدلاً من ${formatEGP(pricing.raw)} + شحن مجاني`;
  } else if (count === 2) {
    msg = `تم تفعيل خصم ${tiers.t2}% + شحن مجاني وضمان سنة على المجموعة المختارة`;
  } else if (count === 3) {
    msg = `تم تفعيل خصم ${tiers.t3}% + شحن مجاني وضمان سنة على الـ 3 أجهزة`;
  } else if (count >= 4) {
    msg = `تم تفعيل أعلى شريحة توفير: خصم ${tiers.t4}% فوري + شحن مجاني وضمان سنة`;
  }

  const fillEl = document.getElementById('bundleFillBar');
  const msgEl = document.getElementById('bundleStatusMsg');
  if (fillEl) fillEl.style.width = `${Math.min((count / 4) * 100, 100)}%`;
  if (msgEl) msgEl.textContent = msg;

  const befEl = document.getElementById('bundleBeforePrice');
  const aftEl = document.getElementById('bundleAfterPrice');
  const savEl = document.getElementById('bundleSavingBadge');
  if (befEl) befEl.textContent = formatEGP(pricing.raw);
  if (aftEl) aftEl.textContent = formatEGP(pricing.net);
  if (savEl) {
    savEl.textContent = pricing.isCustomFixed
      ? `سعر خاص للعروسة! توفير فوري: ${formatEGP(pricing.saved)} (${pricing.percent}%) + شحن مجاني`
      : `إجمالي التوفير: ${formatEGP(pricing.saved)} (${pricing.percent}%) + شحن مجاني`;
  }
}

window.selectBrideBundlePreset = function(mode) {
  const poolIds = getBundlePoolIds().filter(id => {
    const p = state.products.find(x => x.id === id);
    return isProductAvailable(p);
  });
  if (mode === 'all') {
    state.bundleSelected = [...poolIds];
  } else if (mode === 'clear') {
    state.bundleSelected = [];
  } else {
    state.bundleSelected = getBundleDefaultSelectedIds().filter(id => poolIds.includes(id));
  }
  renderBundleSection();
};

window.toggleBundleProduct = function(id) {
  const i = state.bundleSelected.indexOf(id);
  if (i > -1) state.bundleSelected.splice(i, 1);
  else state.bundleSelected.push(id);
  renderBundleSection();
};

window.addSelectedBundleToCart = function() {
  if (state.bundleSelected.length === 0) {
    showToast('اختر جهازاً واحداً على الأقل');
    return;
  }
  state.bundleSelected.forEach(id => addToCart(id, false));
  const pricing = calculateBundlePricing(state.bundleSelected);
  if (pricing.saved > 0) {
    state.appliedCoupon = {
      code: pricing.isCustomFixed ? 'BRIDE_SPECIAL' : `BUNDLE${pricing.percent}`,
      percent: pricing.percent,
      fixedDiscount: pricing.isCustomFixed ? pricing.saved : 0,
      bundleIds: [...state.bundleSelected]
    };
  }

  updateCartView();
  openDrawer('cartDrawer');
  showToast('تمت إضافة باكدج العروسة مع خصم المجموعة والشحن المجاني إلى السلة');
};

// ==================== SHOPPING CART & COUPONS ====================
window.addToCart = function(productId, notify = true) {
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return;
  if (!hasProductPrice(prod)) {
    if (notify) showToast(`${PRICE_ON_REQUEST} — تواصل معنا عبر واتساب لمعرفة السعر`);
    return;
  }
  if (!isProductAvailable(prod)) {
    if (notify) showToast('عذراً، تم نفذ الكمية');
    return;
  }
  const cap = maxPiecesFor(prod);
  const found = state.cart.find(c => c.id === productId);
  const inCart = found ? Number(found.qty) || 0 : 0;
  if (inCart >= cap) {
    if (notify) showToast('الكمية المتاحة قطعتان فقط لكل منتج');
    return;
  }
  if (found) found.qty = inCart + 1;
  else state.cart.push({ id: prod.id, qty: 1 });

  localStorage.setItem('diamond_cart', JSON.stringify(state.cart));
  updateCartView();
  if (notify) showRichCartToast(prod, 1);
};

window.updateCartQty = function(productId, delta) {
  const item = state.cart.find(c => c.id === productId);
  if (!item) return;
  const prod = state.products.find(p => p.id === productId);
  item.qty = Math.min(maxPiecesFor(prod), item.qty + delta);
  if (delta > 0 && item.qty >= maxPiecesFor(prod)) {
    showToast('الكمية المتاحة قطعتان فقط لكل منتج');
  }
  if (item.qty <= 0) {
    state.cart = state.cart.filter(c => c.id !== productId);
  }
  localStorage.setItem('diamond_cart', JSON.stringify(state.cart));
  updateCartView();
};

const DEFAULT_GOVERNORATE_SHIPPING = {
  'القاهرة': 40, 'الجيزة': 40, 'القليوبية': 45, 'الإسكندرية': 50,
  'الدقهلية': 55, 'الشرقية': 55, 'الغربية': 55, 'المنوفية': 55,
  'البحيرة': 60, 'كفر الشيخ': 60, 'دمياط': 60, 'بورسعيد': 60,
  'الإسماعيلية': 60, 'السويس': 60, 'الفيوم': 65, 'بني سويف': 65,
  'المنيا': 75, 'أسيوط': 80, 'سوهاج': 85, 'قنا': 90,
  'الأقصر': 95, 'أسوان': 100, 'البحر الأحمر': 120, 'مطروح': 100,
  'الوادي الجديد': 120, 'شمال سيناء': 120, 'جنوب سيناء': 130
};
const DEFAULT_FREE_SHIPPING_THRESHOLD = 1000;

function getGovernorateShippingFees() {
  const custom = state.settings && state.settings.governorateShipping;
  return { ...DEFAULT_GOVERNORATE_SHIPPING, ...(custom && typeof custom === 'object' ? custom : {}) };
}

function getFreeShippingThreshold() {
  const raw = state.settings ? Number(state.settings.freeShippingThreshold) : NaN;
  return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_FREE_SHIPPING_THRESHOLD;
}

function calculateCheckoutShipping(gov, goodsTotal) {
  const g = Number(goodsTotal) || 0;
  if (g <= 0) return 0;
  if (g >= getFreeShippingThreshold()) return 0;
  const fees = getGovernorateShippingFees();
  const fee = Number(fees[gov]);
  return Number.isFinite(fee) && fee >= 0 ? fee : 100;
}

function calculateCheckoutTotals(gov) {
  const totals = calculateTotals();
  const selectedGov = gov || (document.getElementById('ordGov') && document.getElementById('ordGov').value) || 'القاهرة';
  const shipping = calculateCheckoutShipping(selectedGov, totals.total);
  return { ...totals, shipping, grandTotal: totals.total + shipping };
}

function updateCheckoutGovLabels() {
  const sel = document.getElementById('ordGov');
  if (!sel) return;
  const fees = getGovernorateShippingFees();
  Array.from(sel.options).forEach(opt => {
    if (!opt.dataset.baseLabel) opt.dataset.baseLabel = opt.textContent.trim();
    const fee = Number(fees[opt.value]);
    opt.textContent = Number.isFinite(fee) && fee >= 0
      ? `${opt.dataset.baseLabel} (الشحن ${fee} ج.م)`
      : opt.dataset.baseLabel;
  });
}

function updateCheckoutSummaryLine() {
  const banner = document.getElementById('checkoutSummaryBanner');
  if (!banner) return;
  const { count, grandTotal, shipping } = calculateCheckoutTotals();
  const gov = (document.getElementById('ordGov') && document.getElementById('ordGov').value) || '';
  const threshold = getFreeShippingThreshold();
  const shipTxt = shipping > 0
    ? `${formatEGP(shipping)} (${gov}) — مجاني للطلبات من ${formatEGP(threshold)}`
    : 'مجاني';
  banner.textContent = `إجمالي الطلب (${count} قطعة): ${formatEGP(grandTotal)} — الشحن: ${shipTxt} + ضمان سنة كاملة`;
}

window.onCheckoutGovChange = function() {
  updateCheckoutSummaryLine();
  const payEl = document.getElementById('ordPay');
  if (payEl && state.cart.length) renderPaymentGatewayPanel(payEl.value || 'الدفع عند الاستلام');
};

function calculateTotals() {
  const subtotal = state.cart.reduce((sum, item) => {
    const p = state.products.find(x => x.id === item.id);
    return sum + (p ? Number(p.price) * item.qty : 0);
  }, 0);

  let discount = 0;
  const coupon = state.appliedCoupon;
  if (coupon && coupon.serverDiscount != null) {
    discount = Math.round(Number(coupon.serverDiscount));
  } else if (coupon && coupon.bundleIds) {
    // Bundle coupon stays valid only while every bundle item is still in the cart
    const stillValid = coupon.bundleIds.every(id => state.cart.some(c => c.id === id));
    if (!stillValid) {
      state.appliedCoupon = null;
    } else if (Number(coupon.fixedDiscount) > 0) {
      discount = Math.round(Number(coupon.fixedDiscount));
    } else {
      const bundleValue = coupon.bundleIds.reduce((sum, id) => {
        const p = state.products.find(x => x.id === id);
        return sum + (p ? Number(p.price) : 0);
      }, 0);
      discount = Math.round((bundleValue * coupon.percent) / 100);
    }
  } else if (coupon) {
    discount = Math.round((subtotal * coupon.percent) / 100);
  }
  if (state.cart.length === 0) state.appliedCoupon = null;

  const total = Math.max(0, subtotal - discount);
  const count = state.cart.reduce((sum, item) => sum + item.qty, 0);
  return { subtotal, discount, total, count };
}

function updateCartView() {
  const { subtotal, discount, total, count } = calculateTotals();
  const badge = document.getElementById('cartCountPill');
  const mobBadge = document.getElementById('mobCartBadge');
  if (badge) badge.textContent = count;
  if (mobBadge) mobBadge.textContent = count;

  const listEl = document.getElementById('cartDrawerList');
  if (!listEl) return;

  if (state.cart.length === 0) {
    listEl.innerHTML = `
      <div style="text-align:center; padding:55px 16px; color:var(--text-muted);">
        <i class="fa-solid fa-bag-shopping" style="font-size:2.8rem; color:var(--brand); margin-bottom:12px;"></i>
        <h4>سلة التسوق فارغة</h4>
        <p style="font-size:0.84rem; margin-top:4px;">تصفح أقسام المتجر وأضف منتجات سوكاني المفضلة لديك بشحن مجاني وضمان سنة.</p>
        <button type="button" class="btn-brand" style="margin-top:16px;" onclick="closeAllOverlays(); document.getElementById('catalogSection')?.scrollIntoView({ behavior: 'smooth' });">تصفح المنتجات</button>
      </div>
    `;
  } else {
    listEl.innerHTML = state.cart.map(item => {
      const p = state.products.find(x => x.id === item.id);
      if (!p) return '';
      return `
        <div class="cart-row">
          <img ${getSafeImageAttr(p)} style="cursor:pointer;" onclick="openProductPage('${p.id}')" />
          <div style="flex:1;">
            <span class="sku-tag" style="font-size:0.7rem;">${escapeHTML(p.model)}</span>
            <h5 style="font-size:0.86rem; margin:3px 0 6px; color:var(--text-dark); cursor:pointer;" onclick="openProductPage('${p.id}')">${escapeHTML(p.name)}</h5>
            <div style="display:flex; align-items:center; justify-content:space-between;">
              <strong style="color:var(--brand-dark); font-size:0.9rem;">${formatEGP(p.price * item.qty)}</strong>
              <div class="qty-box">
                <button onclick="updateCartQty('${p.id}', -1)">-</button>
                <span>${item.qty}</span>
                <button onclick="updateCartQty('${p.id}', 1)">+</button>
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  const subEl = document.getElementById('cartSubTotal');
  const discEl = document.getElementById('cartDiscountTotal');
  const grandEl = document.getElementById('cartGrandTotal');
  if (subEl) subEl.textContent = formatEGP(subtotal);
  if (discEl) discEl.textContent = discount > 0 ? `- ${formatEGP(discount)} (${state.appliedCoupon.code})` : '0 ج.م';
  if (grandEl) grandEl.textContent = formatEGP(total);
}

window.applyPromoCoupon = async function() {
  const code = (document.getElementById('promoInput')?.value || '').trim().toUpperCase();
  if (state.cart.length === 0) {
    showToast('أضف منتجات إلى السلة أولاً ثم طبّق كود الخصم');
    return;
  }
  if (!code) {
    showToast('يرجى إدخال كود الخصم');
    return;
  }

  // If Supabase is connected, validate server-side via quote_cart RPC
  if (window.DiamondStoreData && window.DiamondStoreData.isConfigured()) {
    const currentBundleIds = Array.isArray(state.appliedCoupon?.bundleIds) ? state.appliedCoupon.bundleIds : null;
    const res = await window.DiamondStoreData.quoteCart({
      items: state.cart,
      coupon: code,
      bundleIds: currentBundleIds
    });
    if (res.success && res.quote) {
      if (res.quote.coupon_valid) {
        if (res.quote.discount_type === 'bundle' && currentBundleIds) {
          showToast('خصم باكدج العروسة المطبق حالياً أكبر من قيمة الكوبون (لا يمكن الجمع بين خصمين)');
          return;
        }
        state.appliedCoupon = {
          code,
          serverDiscount: res.quote.coupon_discount,
          discountType: 'coupon'
        };
        updateCartView();
        showToast(`تم تفعيل كود الخصم ${escapeHTML(code)} بنجاح`);
        return;
      } else {
        showToast(res.quote.coupon_message || 'كود الخصم غير صحيح أو غير متاح حالياً');
        return;
      }
    }
  }

  // Local fallback
  const customCoupons = readJSONStorage('diamond_coupons', {});
  const pct = Number(customCoupons[code]);
  if (code && pct > 0 && pct <= 100) {
    state.appliedCoupon = { code, percent: pct };
    updateCartView();
    showToast(`تم تفعيل كود الخصم ${escapeHTML(code)} (${pct}%)`);
  } else {
    showToast('كود الخصم غير متاح حالياً');
  }
};

// ==================== WISHLIST ====================
window.toggleWishlist = function(id) {
  const i = state.wishlist.indexOf(id);
  if (i > -1) {
    state.wishlist.splice(i, 1);
    showToast('تمت الإزالة من المفضلة');
  } else {
    state.wishlist.push(id);
    showToast('تم الحفظ في قائمة المفضلة');
  }
  localStorage.setItem('diamond_wishlist', JSON.stringify(state.wishlist));
  updateCounters();
  renderCatalogGrid();
  // On product.html: refresh related cards so their heart icons reflect the new state
  const pdpProduct = state.products.find(p => p.id === currentProductKey());
  if (pdpProduct && document.getElementById('relatedProductsGrid')) renderRelatedProducts(pdpProduct);
  const pdpWishBtn = document.getElementById('pdpWishBtn');
  if (pdpWishBtn) pdpWishBtn.classList.toggle('active', state.wishlist.includes(id));
};

function updateCounters() {
  const w = document.getElementById('wishCountPill');
  const mw = document.getElementById('mobWishBadge');
  if (w) {
    if (w.textContent !== String(state.wishlist.length)) triggerBadgePop('wishCountPill');
    w.textContent = state.wishlist.length;
  }
  if (mw) mw.textContent = state.wishlist.length;

  const c1 = document.getElementById('compareCountPill');
  const c2 = document.getElementById('navCompareBadge');
  const c3 = document.getElementById('wsCompareTabBadge');
  if (c1) {
    if (c1.textContent !== String(state.compare.length)) triggerBadgePop('compareCountPill');
    c1.textContent = state.compare.length;
  }
  if (c2) c2.textContent = state.compare.length;
  if (c3) c3.textContent = state.compare.length;
}

window.openWishlistModal = function() {
  const body = document.getElementById('wishlistModalContent');
  if (!body) return;
  if (state.wishlist.length === 0) {
    body.innerHTML = `<p style="text-align:center; padding:32px; color:var(--text-muted);">قائمة المفضلة فارغة حالياً.</p>`;
  } else {
    const items = state.wishlist.map(id => state.products.find(p => p.id === id)).filter(Boolean);
    body.innerHTML = `
      <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(220px, 1fr)); gap:16px;">
        ${items.map(p => `
          <div style="border:1px solid var(--border); border-radius:16px; padding:14px; text-align:center;">
            <img ${getSafeImageAttr(p)} style="width:110px; height:110px; object-fit:contain; margin-bottom:8px; cursor:pointer;" onclick="openProductPage('${p.id}')" />
            <div class="sku-tag" style="display:inline-block;">${escapeHTML(p.model)}</div>
            <h4 style="font-size:0.9rem; margin:6px 0; cursor:pointer;" onclick="openProductPage('${p.id}')">${escapeHTML(p.name)}</h4>
            <div style="font-weight:900; color:var(--brand-dark); margin-bottom:10px;">${formatProductPrice(p)}</div>
            <div style="display:flex; gap:8px; justify-content:center;">
              <button class="btn-card-add" onclick="openProductPage('${p.id}')">التفاصيل</button>
              <button class="btn-card-add" ${isProductAvailable(p) ? '' : 'disabled style="opacity:0.55; cursor:not-allowed;"'} onclick="addToCart('${p.id}')">${isProductAvailable(p) ? 'للسلة' : unavailableActionLabel(p)}</button>
              <button class="tool-btn" style="width:36px; height:36px; padding:0;" onclick="toggleWishlist('${p.id}'); openWishlistModal();">
                <i class="fa-solid fa-trash"></i>
              </button>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }
  openModal('wishlistModal');
};

// ==================== PROFESSIONAL PRODUCT COMPARISON STUDIO & TAB ENGINE ====================
window.switchStoreWorkspaceTab = function(tabName, scroll = true) {
  state.activeWorkspaceTab = tabName === 'compare' ? 'compare' : 'catalog';
  const catSec = document.getElementById('catalogSection');
  const compSec = document.getElementById('compareSection');
  const btnCat = document.getElementById('wsTabCatalogBtn');
  const btnComp = document.getElementById('wsTabCompareBtn');

  if (catSec && compSec) {
    if (state.activeWorkspaceTab === 'compare') {
      catSec.style.display = 'none';
      compSec.style.display = 'block';
      renderCompareStudioTab();
    } else {
      compSec.style.display = 'none';
      catSec.style.display = 'block';
    }
  }

  if (btnCat) btnCat.classList.toggle('active', state.activeWorkspaceTab === 'catalog');
  if (btnComp) btnComp.classList.toggle('active', state.activeWorkspaceTab === 'compare');

  if (scroll) {
    const anchor = document.getElementById('workspaceTabsAnchor') || compSec || catSec;
    anchor?.scrollIntoView({ behavior: 'smooth' });
  }
};

window.openCompareTab = function() {
  closeAllOverlays();
  if (document.getElementById('compareSection')) {
    if (state.compare.length === 0) {
      // Pre-load default comparison on first open so user immediately sees a rich pro matrix
      const defaults = ['sk-10085', 'sk-b907', 'sk-999n'].filter(id => state.products.some(p => p.id === id));
      state.compare = defaults;
      localStorage.setItem('diamond_compare', JSON.stringify(state.compare));
      updateCounters();
      renderCompareBar();
      renderCatalogGrid();
    }
    switchStoreWorkspaceTab('compare', true);
  } else {
    // On product.html: ensure current product is in comparison, then open modal or navigate to tab
    const curId = currentProductKey();
    if (curId && !state.compare.includes(curId) && state.compare.length < 4) {
      state.compare.push(curId);
      localStorage.setItem('diamond_compare', JSON.stringify(state.compare));
    }
    window.location.href = '/?tab=compare#workspaceTabsAnchor';
  }
};

window.loadComparePreset = function(categoryKey) {
  const matches = state.products.filter(p => !isProductHidden(p) && p.category === categoryKey).slice(0, 4);
  if (matches.length === 0) return;
  state.compare = matches.map(p => p.id);
  localStorage.setItem('diamond_compare', JSON.stringify(state.compare));
  updateCounters();
  renderCompareBar();
  renderCatalogGrid();
  renderCompareStudioTab();
  showToast('تم تحميل المقارنة الاحترافية الجاهزة بنجاح');
};

window.toggleCompareDiffOnly = function(checked) {
  state.compareDiffOnly = !!checked;
  renderCompareStudioTab();
};

window.addAllComparedToCart = function() {
  const items = state.compare.map(id => state.products.find(p => p.id === id)).filter(p => isProductAvailable(p));
  if (items.length === 0) {
    showToast('اختر أجهزة متوفرة في المقارنة أولاً');
    return;
  }
  items.forEach(p => addToCart(p.id, false));
  showToast(`تمت إضافة ${items.length} أجهزة من المقارنة إلى السلة`);
  openDrawer('cartDrawer');
};

window.addCompareSlotProduct = function(productId) {
  if (!productId) return;
  if (!state.compare.includes(productId) && state.compare.length < 4) {
    state.compare.push(productId);
    localStorage.setItem('diamond_compare', JSON.stringify(state.compare));
    updateCounters();
    renderCompareBar();
    renderCatalogGrid();
    renderCompareStudioTab();
    showToast('تمت إضافة الجهاز إلى جدول المقارنة');
  }
};

window.toggleCompareProduct = function(id) {
  const i = state.compare.indexOf(id);
  if (i > -1) {
    state.compare.splice(i, 1);
    showToast('تمت الإزالة من المقارنة');
  } else {
    if (state.compare.length >= 4) {
      showToast('يمكنك مقارنة حتى 4 أجهزة في نفس الوقت');
      return;
    }
    state.compare.push(id);
    showToast('تمت الإضافة لتابه المقارنة الاحترافية');
  }
  localStorage.setItem('diamond_compare', JSON.stringify(state.compare));
  updateCounters();
  renderCompareBar();
  renderCatalogGrid();
  renderCompareStudioTab();
  const pdpProduct = state.products.find(p => p.id === currentProductKey());
  if (pdpProduct && document.getElementById('relatedProductsGrid')) renderRelatedProducts(pdpProduct);
  const pdpCompareBtn = document.getElementById('pdpCompareBtn');
  if (pdpCompareBtn) pdpCompareBtn.classList.toggle('active', state.compare.includes(id));
};

window.clearCompareProducts = function() {
  state.compare = [];
  localStorage.setItem('diamond_compare', JSON.stringify(state.compare));
  updateCounters();
  renderCompareBar();
  renderCatalogGrid();
  renderCompareStudioTab();
  const pdpCompareBtn = document.getElementById('pdpCompareBtn');
  if (pdpCompareBtn) pdpCompareBtn.classList.remove('active');
};

function renderCompareBar() {
  const bar = document.getElementById('compareFloatingBar');
  if (!bar) return;

  const items = state.compare.map(id => state.products.find(p => p.id === id)).filter(Boolean);
  if (items.length === 0) {
    bar.classList.remove('visible', 'open');
    bar.innerHTML = '';
    return;
  }

  bar.classList.add('visible');
  bar.innerHTML = `
    <div style="display:flex; align-items:center; gap:10px;">
      <i class="fa-solid fa-scale-balanced" style="color:var(--brand-light); font-size:1.1rem;"></i>
      <div>
        <div style="font-size:0.82rem; font-weight:900;">مقارنة الأجهزة الذكية</div>
        <div style="font-size:0.72rem; color:#FFE2CC;" id="compareBarCount">${items.length} من 4 أجهزة مختارة</div>
      </div>
    </div>
    <div class="compare-thumbs-strip" id="compareBarThumbs">
      ${items.map(p => `
        <div class="compare-thumb-chip" title="${escapeHTML(p.name)}">
          <img ${getSafeImageAttr(p)} />
          <button type="button" onclick="toggleCompareProduct('${p.id}')" aria-label="إزالة">&times;</button>
        </div>
      `).join('')}
    </div>
    <div style="display:flex; align-items:center; gap:8px;">
      <button type="button" class="btn-brand" style="padding:8px 16px; font-size:0.82rem;" onclick="openCompareTab()">
        <i class="fa-solid fa-table-columns"></i> فتح تابه المقارنة (${items.length})
      </button>
      <button type="button" class="tool-btn" style="height:36px; padding:0 10px; background:rgba(255,255,255,0.1); color:#fff; border-color:rgba(255,255,255,0.2);" onclick="clearCompareProducts()" title="مسح المقارنة">
        <i class="fa-solid fa-trash-can"></i>
      </button>
    </div>
  `;
}

function parseWattageNum(wStr) {
  const nums = String(wStr || '').match(/\d+/g);
  if (!nums || !nums.length) return 800;
  return Math.max(...nums.map(Number));
}

function buildProCompareMatrixHTML(items, allowEmptyPickerSlots = true) {
  const remainingChoices = state.products.filter(p => !isProductHidden(p) && !state.compare.includes(p.id));
  const emptyCount = allowEmptyPickerSlots ? Math.max(0, Math.min(4 - items.length, items.length === 0 ? 3 : 1)) : 0;
  const emptyCols = Array.from({ length: emptyCount });

  if (items.length === 0 && !allowEmptyPickerSlots) {
    return `<p style="text-align:center; padding:32px; color:var(--text-muted);">اختر جهازين أو أكثر للمقارنة بين المواصفات والأسعار.</p>`;
  }

  // Calculate Winner Benchmarks
  const maxWatt = items.length ? Math.max(...items.map(p => parseWattageNum(p.wattage))) : 1;
  const minPrice = items.length ? Math.min(...items.map(p => Number(p.price) || 999999)) : 0;
  const maxRating = items.length ? Math.max(...items.map(p => Number(p.rating) || 0)) : 5;
  const maxSaving = items.length ? Math.max(...items.map(p => Math.max(0, (Number(p.oldPrice) || 0) - (Number(p.price) || 0)))) : 0;

  const isDiff = (vals) => {
    if (vals.length <= 1) return true;
    const norm = vals.map(v => String(v || '').trim());
    return new Set(norm).size > 1;
  };

  // Collect all spec keys across selected items
  const allSpecKeys = [];
  items.forEach(p => {
    Object.keys(p.specs || {}).forEach(k => {
      if (!allSpecKeys.includes(k) && k !== 'الموديل' && k !== 'الضمان' && k !== 'الشحن') {
        allSpecKeys.push(k);
      }
    });
  });

  const emptyTd = () => `<td style="color:var(--text-muted); font-size:0.8rem;">—</td>`;

  const renderRow = (label, valuesArr, cellHtmlFn) => {
    const diff = isDiff(valuesArr);
    if (state.compareDiffOnly && !diff) return '';
    return `
      <tr class="${diff && items.length > 1 ? 'diff-highlight' : ''}">
        <th>${escapeHTML(label)}</th>
        ${items.map((p, idx) => `<td>${cellHtmlFn(p, idx)}</td>`).join('')}
        ${emptyCols.map(() => emptyTd()).join('')}
      </tr>
    `;
  };

  return `
    <div class="compare-matrix-scroll">
      <table class="compare-pro-table">
        <thead>
          <tr>
            <th>الجهاز والموديل</th>
            ${items.map(p => {
              const pWatt = parseWattageNum(p.wattage);
              const isPowerKing = items.length > 1 && pWatt === maxWatt;
              const isValueKing = items.length > 1 && Number(p.price) === minPrice;
              const crownText = isPowerKing ? '🏆 الأعلى قدرة وأداء' : (isValueKing ? '💎 الأوفر سعراً' : '✨ سوكاني أصلي');
              return `
                <td style="min-width:215px;">
                  <div class="compare-winner-crown">${crownText}</div>
                  <div style="position:relative; width:120px; height:120px; margin:0 auto 10px; cursor:pointer;" onclick="openProductPage('${p.id}')">
                    <img ${getSafeImageAttr(p)} style="width:100%; height:100%; object-fit:contain; border-radius:14px; border:1px solid var(--border); padding:6px; background:#fff;" />
                  </div>
                  <span class="sku-tag" style="display:inline-block; margin-bottom:4px;">${escapeHTML(p.model)}</span>
                  <h4 style="font-size:0.9rem; font-weight:900; line-height:1.35; margin:4px 0 10px; cursor:pointer; color:var(--text-dark);" onclick="openProductPage('${p.id}')">${escapeHTML(p.name)}</h4>
                  <button type="button" class="pdp-aux-pill" style="height:32px; font-size:0.75rem; padding:0 10px; color:#dc2626; border-color:#fecaca;" onclick="toggleCompareProduct('${p.id}')">
                    <i class="fa-solid fa-xmark"></i> إزالة
                  </button>
                </td>
              `;
            }).join('')}
            ${emptyCols.map((_, slotIdx) => `
              <td style="min-width:215px;">
                <div class="compare-slot-empty">
                  <div style="width:48px; height:48px; border-radius:50%; background:var(--brand-soft); color:var(--brand-dark); display:flex; align-items:center; justify-content:center; font-size:1.2rem;">
                    <i class="fa-solid fa-plus"></i>
                  </div>
                  <strong style="font-size:0.84rem; color:var(--text-dark);">إضافة جهاز للمقارنة #${items.length + slotIdx + 1}</strong>
                  <select class="compare-slot-select" onchange="addCompareSlotProduct(this.value)">
                    <option value="">+ اختر جهازاً من القائمة...</option>
                    ${remainingChoices.map(rp => `
                      <option value="${escapeHTML(rp.id)}">${escapeHTML(rp.model)} — ${escapeHTML(rp.name)} (${formatProductPrice(rp)})</option>
                    `).join('')}
                  </select>
                </div>
              </td>
            `).join('')}
          </tr>
        </thead>
        <tbody>
          ${renderRow(
            'السعر الحالي والتوفير',
            items.map(p => p.price),
            (p) => {
              const sav = Math.max(0, (Number(p.oldPrice) || 0) - (Number(p.price) || 0));
              const isBest = items.length > 1 && Number(p.price) === minPrice;
              return `
                <div style="font-size:1.22rem; font-weight:900; color:${isBest ? '#15803d' : 'var(--brand-dark)'};">${formatProductPrice(p)}</div>
                ${hasProductPrice(p) && p.oldPrice > p.price ? `<div style="font-size:0.76rem; text-decoration:line-through; color:var(--text-muted);">${formatEGP(p.oldPrice)}</div>` : ''}
                ${hasProductPrice(p) && sav > 0 ? `<span class="card-badge" style="display:inline-block; margin-top:4px; ${sav === maxSaving && items.length > 1 ? 'background:#dcfce7; color:#166534; border-color:#86efac;' : ''}">وفر ${formatEGP(sav)}</span>` : ''}
              `;
            }
          )}
          ${renderRow(
            'مؤشر القدرة الفعلية (الوات)',
            items.map(p => p.wattage),
            (p) => {
              const wNum = parseWattageNum(p.wattage);
              const pct = Math.min(100, Math.max(18, Math.round((wNum / maxWatt) * 100)));
              return `
                <div class="compare-meter-wrap">
                  <strong style="font-size:0.92rem; color:var(--text-dark);">${escapeHTML(p.wattage || 'قياسي')}</strong>
                  <div class="compare-meter-track">
                    <div class="compare-meter-fill" style="width:${pct}%;"></div>
                  </div>
                </div>
              `;
            }
          )}
          ${renderRow(
            'السعة / عدد الغيارات',
            items.map(p => p.capacity),
            (p) => `<span style="font-weight:800; color:var(--text-dark);">${escapeHTML(p.capacity || 'قياسي')}</span>`
          )}
          ${renderRow(
            'الفئة والقسم',
            items.map(p => p.categoryLabel),
            (p) => `<span>${escapeHTML(p.categoryLabel)}</span>`
          )}
          ${renderRow(
            'تقييم العملاء',
            items.map(p => p.rating),
            (p) => {
              const r = Number(p.rating) || 0;
              const count = Number(p.reviewsCount) || 0;
              const isTop = r > 0 && items.length > 1 && r === maxRating;
              if (!count) {
                return `
                <div style="color:var(--text-muted); font-weight:800;">
                  <i class="fa-regular fa-star"></i> لسه مفيش تقييمات
                </div>
                <small style="color:var(--text-muted);">كن أول من يقيّمه</small>
              `;
              }
              return `
                <div style="color:#f59e0b; font-weight:900;">
                  <i class="fa-solid fa-star"></i> ${r} / 5.0
                  ${isTop ? '<span style="color:#15803d; font-size:0.72rem; display:block;">الأعلى تقييماً ⭐</span>' : ''}
                </div>
                <small style="color:var(--text-muted);">(${count} تقييم)</small>
              `;
            }
          )}
          ${allSpecKeys.map(specKey => renderRow(
            specKey,
            items.map(p => (p.specs && p.specs[specKey]) || '—'),
            (p) => `<span style="font-size:0.84rem; font-weight:700;">${escapeHTML((p.specs && p.specs[specKey]) || '—')}</span>`
          )).join('')}
          ${renderRow(
            'أبرز المميزات ونقاط القوة',
            items.map(p => (p.features || []).join('|')),
            (p) => `
              <ul style="list-style:none; text-align:right; font-size:0.8rem; line-height:1.65; display:grid; gap:5px;">
                ${(p.features || []).slice(0, 4).map(f => `<li><i class="fa-solid fa-circle-check" style="color:var(--brand); margin-left:5px;"></i>${escapeHTML(f)}</li>`).join('')}
              </ul>
            `
          )}
          <tr>
            <th>الضمان والشحن</th>
            ${items.map(() => `<td style="color:var(--brand-dark); font-weight:900; font-size:0.84rem;"><i class="fa-solid fa-truck-fast"></i> شحن مجاني + ضمان سنة</td>`).join('')}
            ${emptyCols.map(() => emptyTd()).join('')}
          </tr>
          <tr>
            <th>الشراء السريع</th>
            ${items.map(p => {
              const avail = isProductAvailable(p);
              return `
                <td>
                  <div style="display:grid; gap:8px;">
                    <button type="button" class="btn-brand" style="padding:10px 14px; font-size:0.84rem; justify-content:center; width:100%;" ${avail ? '' : 'disabled style="opacity:0.5;cursor:not-allowed;"'} onclick="addToCart('${p.id}')">
                      <i class="fa-solid fa-bag-shopping"></i> ${avail ? 'إضافة إلى السلة' : unavailableActionLabel(p)}
                    </button>
                    <button type="button" class="btn-outline" style="padding:8px 12px; font-size:0.8rem; justify-content:center; width:100%;" onclick="openProductPage('${p.id}')">
                      صفحة المنتج الكاملة
                    </button>
                  </div>
                </td>
              `;
            }).join('')}
            ${emptyCols.map(() => emptyTd()).join('')}
          </tr>
        </tbody>
      </table>
    </div>
  `;
}

function needsProductDetails(p) {
  if (!p) return false;
  if (p.detailsLoaded) return false;
  const hasSpecs = p.specs && Object.keys(p.specs).length > 0;
  const hasFeatures = Array.isArray(p.features) && p.features.length > 0;
  const hasGallery = Array.isArray(p.gallery) && p.gallery.length > 1;
  return !hasSpecs || !hasFeatures || !hasGallery;
}

async function ensureProductDetails(items) {
  if (!window.DiamondStoreData || typeof window.DiamondStoreData.findProduct !== 'function') return items;
  const pendingItems = items.filter(needsProductDetails);
  if (!pendingItems.length) return items;
  const full = await Promise.all(pendingItems.map(p => window.DiamondStoreData.findProduct(p.id).catch(() => null)));
  const enriched = new Map();
  pendingItems.forEach((p, i) => {
    if (full[i]) enriched.set(p.id, { ...p, ...full[i] });
  });
  return items.map(p => enriched.get(p.id) || p);
}

function renderCompareStudioTab() {
  const root = document.getElementById('compareStudioRoot');
  if (!root) return;
  const items = state.compare.map(id => state.products.find(p => p.id === id)).filter(Boolean);
  root.innerHTML = buildProCompareMatrixHTML(items, true);
  if (items.some(needsProductDetails)) {
    ensureProductDetails(items).then(full => {
      if (document.body.contains(root)) root.innerHTML = buildProCompareMatrixHTML(full, true);
    }).catch(() => {});
  }
}

window.openCompareModal = function() {
  if (document.getElementById('compareSection')) {
    openCompareTab();
    return;
  }
  const body = document.getElementById('compareModalBody');
  if (!body) return;
  const items = state.compare.map(id => state.products.find(p => p.id === id)).filter(Boolean);
  body.innerHTML = buildProCompareMatrixHTML(items, false);
  openModal('compareModal');
  if (items.some(needsProductDetails)) {
    ensureProductDetails(items).then(full => {
      body.innerHTML = buildProCompareMatrixHTML(full, false);
    }).catch(() => {});
  }
};

// ==================== QUICK VIEW MODAL ====================
window.openQuickView = function(productId) {
  const p = state.products.find(x => x.id === productId);
  if (!p) return;
  if (needsProductDetails(p) && window.DiamondStoreData && typeof window.DiamondStoreData.findProduct === 'function') {
    window.DiamondStoreData.findProduct(p.id)
      .then(full => window.openQuickViewFull(full ? { ...p, ...full } : p))
      .catch(() => window.openQuickViewFull(p));
    return;
  }
  window.openQuickViewFull(p);
};

window.openQuickViewFull = function(p) {
  const available = isProductAvailable(p);

  const specsHTML = Object.entries(p.specs || {}).map(([k, v]) => `
    <tr><td>${escapeHTML(k)}</td><td>${escapeHTML(v)}</td></tr>
  `).join('');

  const featuresHTML = (p.features || []).map(f => `
    <li style="margin-bottom:6px; display:flex; align-items:center; gap:8px; font-size:0.88rem; color:var(--text-body);">
      <i class="fa-solid fa-check" style="color:var(--brand);"></i> ${escapeHTML(f)}
    </li>
  `).join('');

  document.getElementById('quickViewBody').innerHTML = `
    <div class="qv-layout">
      <div style="background:var(--bg-page); border:1.5px solid var(--border); border-radius:20px; padding:24px; text-align:center;">
        <img ${getSafeImageAttr(p)} style="width:100%; max-height:290px; object-fit:contain; border-radius:14px; background:#fff; padding:12px;" />
        <div style="display:flex; justify-content:center; gap:10px; margin-top:14px; flex-wrap:wrap;">
          <span class="sku-tag">الموديل: ${escapeHTML(p.model)}</span>
          <span class="card-badge">${escapeHTML(p.wattage)}</span>
          <span class="card-badge">شحن مجاني + ضمان سنة</span>
        </div>
      </div>

      <div>
        <span class="section-kicker">${escapeHTML(p.categoryLabel)}</span>
        <h2 style="font-size:1.35rem; font-weight:900; margin:6px 0 10px;">${escapeHTML(p.name)}</h2>
        <p style="color:var(--text-muted); font-size:0.9rem; margin-bottom:14px;">${formatCardDescription(p.shortDesc, 160)}</p>

        <div style="display:flex; align-items:baseline; gap:14px; margin-bottom:16px;">
          <span style="font-size:1.75rem; font-weight:900; color:var(--brand-dark);">${formatProductPrice(p)}</span>
          ${hasProductPrice(p) && p.oldPrice > p.price ? `<span style="text-decoration:line-through; color:var(--text-muted);">${formatEGP(p.oldPrice)}</span>` : ''}
        </div>

        ${featuresHTML ? `<h4 style="font-size:0.92rem; margin-bottom:8px;">أبرز المميزات:</h4><ul style="list-style:none; margin-bottom:16px;">${featuresHTML}</ul>` : ''}
        ${specsHTML ? `<h4 style="font-size:0.92rem; margin-bottom:6px;">المواصفات الفنية:</h4><table class="clean-table">${specsHTML}</table>` : ''}

        <div style="display:flex; gap:10px; margin-top:20px; flex-wrap:wrap;">
          <button class="btn-brand" ${available ? '' : 'disabled style="opacity:0.55; cursor:not-allowed;"'} onclick="addToCart('${p.id}'); closeAllOverlays();">
            <i class="fa-solid fa-bag-shopping"></i> ${available ? 'أضف إلى السلة' : unavailableActionLabel(p)}
          </button>
          <button class="btn-outline" onclick="openProductPage('${p.id}')">
            <i class="fa-solid fa-up-right-from-square"></i> فتح صفحة المنتج الكاملة
          </button>
        </div>
      </div>
    </div>
  `;

  openModal('quickViewModal');
};

// ==================== CHECKOUT & PRO INSTAPAY / QR / SCREENSHOT GATEWAY ====================
let pendingOrderScreenshotDataUrl = '';

window.copyPaymentText = function(val, msg = 'تم النسخ بنجاح') {
  if (!val) return;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(val).then(() => showToast(msg)).catch(() => fallbackCopyText(val, msg));
  } else {
    fallbackCopyText(val, msg);
  }
};

function fallbackCopyText(val, msg) {
  const ta = document.createElement('textarea');
  ta.value = val;
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); } catch (e) {}
  ta.remove();
  showToast(msg);
}

window.handleCustomerScreenshotUpload = function(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 650;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      pendingOrderScreenshotDataUrl = canvas.toDataURL('image/jpeg', 0.8);

      const lblTxt = document.getElementById('ordScreenshotLblTxt');
      const prevImg = document.getElementById('ordScreenshotPreviewImg');
      if (lblTxt) lblTxt.textContent = 'تم إرفاق اسكرين شوت التحويل بنجاح ✓';
      if (prevImg) {
        prevImg.src = pendingOrderScreenshotDataUrl;
        prevImg.style.display = 'inline-block';
      }
      showToast('تم إرفاق صورة اسكرين شوت التحويل مع الأوردر بنجاح');
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
};

function getFallbackQrSvgDataUri() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" fill="#3b0764"><rect width="120" height="120" fill="#fff"/><path d="M10 10h34v34H10V10zm6 6v22h22V16H16zm6 6h10v10H22V22zm54-12h34v34H76V10zm6 6v22h22V16H82zm6 6h10v10H88V22zM10 76h34v34H10V76zm6 6v22h22V82H16zm6 6h10v10H22V88zm30-78h8v8h-8v-8zm12 8h8v16h-8V18zm-12 16h8v16h-8V34zm-34 22h16v8H16v-8zm24 0h16v8H40v-8zm24 0h16v8H64v-8zm24 0h22v8H88v-8zM52 72h16v8H52v-8zm24 8h16v8H76v-8zm-24 16h16v14H52V96zm28 0h14v14H80V96zm18-12h12v26H98V84z"/></svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

window.selectCheckoutPaymentMethod = function(methodName) {
  const sel = document.getElementById('ordPay');
  if (sel) sel.value = methodName;

  document.querySelectorAll('#payMethodsSelector .pay-method-card').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-pay') === methodName);
  });

  renderPaymentGatewayPanel(methodName);
};

function getPaymentConfig() {
  const s = state.settings || DEFAULT_STORE_SETTINGS;
  const realNumber = v => {
    const t = String(v || '').trim();
    return /^01[0125]\d{8}$/.test(t) && t !== '01000000000';
  };
  const linkRaw = String(s.instapayLink || '').trim();
  const linkOk = /^https?:\/\//i.test(linkRaw) && !/\/0{4,}\/?$/.test(linkRaw);
  const handleRaw = String(s.instapayHandle || '').trim();
  const handleOk = handleRaw !== '' && handleRaw !== 'diamondstore@instapay';
  return {
    ipLink: linkOk ? linkRaw : '',
    ipNum: realNumber(s.instapayNumber) ? String(s.instapayNumber).trim() : '',
    ipHandle: handleOk ? handleRaw : '',
    vfNum: realNumber(s.vodafoneCashNumber) ? String(s.vodafoneCashNumber).trim() : '',
    instapayReady: linkOk && realNumber(s.instapayNumber),
    walletReady: realNumber(s.vodafoneCashNumber)
  };
}

function renderPaymentGatewayPanel(methodName) {
  const panel = document.getElementById('paymentGatewayPanel');
  if (!panel) return;

  const { grandTotal: total, shipping } = calculateCheckoutTotals();
  const s = state.settings || DEFAULT_STORE_SETTINGS;
  const cfg = getPaymentConfig();
  const ipLink = cfg.ipLink;
  const ipNum = cfg.ipNum;
  const ipHandle = cfg.ipHandle;
  const ipName = s.instapayAccountName || s.storeName || 'diamond store';
  const vfNum = cfg.vfNum;
  const customQr = (s.instapayQrImage || '').trim();
  const autoQrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&color=3b0764&bgcolor=ffffff&data=${encodeURIComponent(ipLink)}`;
  const qrSrc = customQr || autoQrUrl;
  const fallbackSvg = getFallbackQrSvgDataUri();
  const instructionsTxt = s.paymentInstructions || DEFAULT_STORE_SETTINGS.paymentInstructions;
  const unconfiguredHtml = (label) => `
    <div role="note" style="margin-top:12px; background:#fef3c7; border:1.5px solid #f59e0b; border-radius:12px; padding:12px 14px; font-size:0.85rem; font-weight:800; color:#92400e; line-height:1.7;">
      <i class="fa-solid fa-triangle-exclamation"></i>
      الدفع عبر ${escapeHTML(label)} غير مفعّل حاليًا. اختر «الدفع عند الاستلام» أو تواصل معنا عبر واتساب لإتمام الطلب.
    </div>
  `;

  if (methodName === 'InstaPay' && !cfg.instapayReady) {
    panel.innerHTML = unconfiguredHtml('إنستا باي');
    return;
  }

  if (methodName === 'Vodafone Cash' && !cfg.walletReady) {
    panel.innerHTML = unconfiguredHtml('فودافون كاش');
    return;
  }

  if (methodName === 'InstaPay') {
    panel.innerHTML = `
      <div class="instapay-pro-gateway">
        <div class="instapay-top-banner">
          <span class="instapay-badge-pill">
            <i class="fa-solid fa-bolt"></i> بوابة الدفع اللحظي — InstaPay Egypt
          </span>
          <span class="instapay-amount-pill">
            المبلغ المطلوب تحويله: ${formatEGP(total)}
          </span>
        </div>

        <div class="instapay-grid">
          <div>
            <!-- 1. Direct Payment Link Button -->
            <a href="${escapeHTML(ipLink)}" target="_blank" rel="noopener noreferrer" class="instapay-direct-btn">
              <i class="fa-solid fa-up-right-from-square"></i>
              <span>اضغط هنا للدفع مباشرة عبر لينك InstaPay</span>
            </a>

            <!-- 2. Copyable Link -->
            <div class="copy-field-row">
              <div class="copy-field-info">
                <small>لينك الدفع المباشر (InstaPay Link):</small>
                <strong>${escapeHTML(ipLink)}</strong>
              </div>
              <button type="button" class="copy-mini-btn" data-copy="${escapeHTML(ipLink)}" onclick="copyPaymentText(this.dataset.copy, 'تم نسخ لينك إنستا باي بنجاح')">
                <i class="fa-regular fa-copy"></i> نسخ اللينك
              </button>
            </div>

            <!-- 3. Copyable Phone Number -->
            <div class="copy-field-row">
              <div class="copy-field-info">
                <small>رقم موبايل حساب إنستا باي (${escapeHTML(ipName)}):</small>
                <strong>${escapeHTML(ipNum)}</strong>
              </div>
              <button type="button" class="copy-mini-btn" data-copy="${escapeHTML(ipNum)}" onclick="copyPaymentText(this.dataset.copy, 'تم نسخ رقم إنستا باي بنجاح')">
                <i class="fa-regular fa-copy"></i> نسخ الرقم
              </button>
            </div>

            <!-- 4. Copyable IPA Handle -->
            <div class="copy-field-row" style="margin-bottom:0;">
              <div class="copy-field-info">
                <small>عنوان الدفع اللحظي (IPA Address):</small>
                <strong>${escapeHTML(ipHandle)}</strong>
              </div>
              <button type="button" class="copy-mini-btn" data-copy="${escapeHTML(ipHandle)}" onclick="copyPaymentText(this.dataset.copy, 'تم نسخ عنوان إنستا باي بنجاح')">
                <i class="fa-regular fa-copy"></i> نسخ العنوان
              </button>
            </div>
          </div>

          <!-- 5. InstaPay QR Code Stand -->
          <div class="instapay-qr-stand">
            <div class="instapay-qr-frame">
              <img src="${escapeHTML(qrSrc)}" alt="InstaPay QR Code" onerror="this.onerror=null;this.src='${fallbackSvg}';" />
              ${!customQr ? `<span class="qr-center-badge">InstaPay</span>` : ''}
            </div>
            <strong style="font-size:0.78rem; color:#4c1d95; margin-top:8px;">كود QR إنستا باي</strong>
            <span style="font-size:0.75rem; color:var(--text-muted); font-weight:700;">امسح الكود من تطبيق InstaPay للدفع الفوري</span>
          </div>
        </div>

        <!-- 6. Screenshot & Order Confirmation Instructions -->
        <div class="screenshot-instructions-box">
          <h5><i class="fa-solid fa-camera-retro"></i> تعليمات هامة لتأكيد التحويل (إرسال الاسكرين شوت مع الأوردر):</h5>
          <p style="font-size:0.78rem; font-weight:700; margin-bottom:6px; line-height:1.55;">${escapeHTML(instructionsTxt)}</p>
          <ul class="screenshot-steps-list">
            <li><i class="fa-solid fa-circle-check" style="color:#d97706;"></i> 1. حوّل إجمالي المبلغ (<strong>${formatEGP(total)}</strong>) عبر اللينك المباشر أو الرقم أو مسح الـ QR Code.</li>
            <li><i class="fa-solid fa-circle-check" style="color:#d97706;"></i> 2. خُد <strong>لقطة شاشة (اسكرين شوت Screenshot)</strong> لإيصال التحويل الناجح من تطبيق إنستا باي.</li>
            <li><i class="fa-solid fa-circle-check" style="color:#d97706;"></i> 3. أرفق صورة الاسكرين شوت بالأسفل أو أرسلها في محادثة واتساب مع رسالة تأكيد الأوردر.</li>
          </ul>
        </div>

        <!-- 7. Customer Transfer Reference & Screenshot Upload -->
        <div class="transfer-proof-box">
          <input type="text" id="ordTransferRef" placeholder="رقم الموبايل أو الحساب المحوّل منه (لتأكيد أسرع)"
                 style="background:var(--bg-page); border:1.5px solid var(--border); padding:10px 12px; border-radius:10px; font-family:inherit; font-size:0.82rem; font-weight:700;" />

          <div style="display:flex; align-items:center; gap:8px;">
            <label class="screenshot-upload-label" style="flex:1;">
              <i class="fa-solid fa-camera"></i>
              <span id="ordScreenshotLblTxt">إرفاق اسكرين شوت التحويل مع الأوردر</span>
              <input type="file" id="ordScreenshotFile" accept="image/*" style="display:none;" onchange="handleCustomerScreenshotUpload(event)" />
            </label>
            <img id="ordScreenshotPreviewImg" src="" alt="Screenshot" style="display:none; width:42px; height:42px; object-fit:cover; border-radius:8px; border:1.5px solid #6d28d9;" />
          </div>
        </div>
      </div>
    `;
    return;
  }

  if (methodName === 'Vodafone Cash') {
    panel.innerHTML = `
      <div class="instapay-pro-gateway wallet-theme">
        <div class="instapay-top-banner" style="border-bottom-color:#fecaca;">
          <span class="instapay-badge-pill" style="background:linear-gradient(135deg,#dc2626,#991b1b);">
            <i class="fa-solid fa-mobile-screen-button" style="color:#fff;"></i> الدفع عبر محفظة فودافون كاش (Vodafone Cash)
          </span>
          <span class="instapay-amount-pill" style="background:#fef2f2; border-color:#fecaca; color:#991b1b;">
            المبلغ المطلوب تحويله: ${formatEGP(total)}
          </span>
        </div>

        <div class="copy-field-row">
          <div class="copy-field-info">
            <small>رقم محفظة فودافون كاش للتحويل الفوري:</small>
            <strong style="font-size:1.05rem; color:#991b1b;">${escapeHTML(vfNum)}</strong>
          </div>
          <button type="button" class="copy-mini-btn" style="background:#fee2e2; border-color:#fca5a5; color:#991b1b;" data-copy="${escapeHTML(vfNum)}" onclick="copyPaymentText(this.dataset.copy, 'تم نسخ رقم فودافون كاش بنجاح')">
            <i class="fa-regular fa-copy"></i> نسخ رقم المحفظة
          </button>
        </div>

        <div class="screenshot-instructions-box">
          <h5><i class="fa-solid fa-camera-retro"></i> تعليمات تأكيد تحويل المحفظة (إرسال الاسكرين شوت مع الأوردر):</h5>
          <ul class="screenshot-steps-list">
            <li><i class="fa-solid fa-circle-check" style="color:#d97706;"></i> 1. حوّل مبلغ الطلب (<strong>${formatEGP(total)}</strong>) إلى رقم المحفظة الموضح أعلاه.</li>
            <li><i class="fa-solid fa-circle-check" style="color:#d97706;"></i> 2. صوّر رسالة أو إيصال التحويل <strong>(اسكرين شوت Screenshot)</strong>.</li>
            <li><i class="fa-solid fa-circle-check" style="color:#d97706;"></i> 3. أرفق الاسكرين شوت بالأسفل أو أرسله مباشرة على واتساب مع الأوردر.</li>
          </ul>
        </div>

        <div class="transfer-proof-box">
          <input type="text" id="ordTransferRef" placeholder="رقم الموبايل المحوّل منه (لتأكيد التحويل)"
                 style="background:var(--bg-page); border:1.5px solid var(--border); padding:10px 12px; border-radius:10px; font-family:inherit; font-size:0.82rem; font-weight:700;" />

          <div style="display:flex; align-items:center; gap:8px;">
            <label class="screenshot-upload-label" style="flex:1; background:#fef2f2; border-color:#f87171; color:#991b1b;">
              <i class="fa-solid fa-camera"></i>
              <span id="ordScreenshotLblTxt">إرفاق اسكرين شوت التحويل مع الأوردر</span>
              <input type="file" id="ordScreenshotFile" accept="image/*" style="display:none;" onchange="handleCustomerScreenshotUpload(event)" />
            </label>
            <img id="ordScreenshotPreviewImg" src="" alt="Screenshot" style="display:none; width:42px; height:42px; object-fit:cover; border-radius:8px; border:1.5px solid #dc2626;" />
          </div>
        </div>
      </div>
    `;
    return;
  }

  // Default: Cash on Delivery
  panel.innerHTML = `
    <div style="margin-top:12px; background:var(--brand-soft); border:1.5px solid var(--brand-tint); border-radius:12px; padding:10px 14px; font-size:0.82rem; font-weight:800; color:var(--brand-dark); display:flex; align-items:center; gap:8px;">
      <i class="fa-solid fa-shield-halved"></i>
      <span>الدفع نقداً عند الاستلام بعد معاينة وفحص الجهاز بنفسك (${shipping > 0 ? 'الشحن: ' + formatEGP(shipping) : 'شحن مجاني'} وضمان سنة كاملة).</span>
    </div>
  `;
}

window.openCheckoutWindow = function() {
  if (state.cart.length === 0) {
    showToast('السلة فارغة، أضف منتجات أولاً');
    return;
  }
  closeAllOverlays();
  pendingOrderScreenshotDataUrl = '';
  updateCheckoutGovLabels();
  updateCheckoutSummaryLine();
  document.getElementById('checkoutResultBox').style.display = 'none';
  const form = document.querySelector('#checkoutModal form');
  if (form) form.style.display = 'grid';
  const currentMethod = document.getElementById('ordPay')?.value || 'الدفع عند الاستلام';
  selectCheckoutPaymentMethod(currentMethod);
  openModal('checkoutModal');
};

window.submitCustomerOrder = async function(e) {
  e.preventDefault();
  if (state.cart.length === 0) {
    showToast('السلة فارغة، لا يمكن إرسال طلب بدون منتجات');
    return;
  }
  const name = document.getElementById('ordName').value.trim();
  const phone = normalizeDigits(document.getElementById('ordPhone').value).replace(/[\s-]/g, '').replace(/^\+?20(?=1)/, '0');
  const gov = document.getElementById('ordGov').value;
  const addr = document.getElementById('ordAddr').value.trim();
  const pay = document.getElementById('ordPay').value;
  const transferRef = (document.getElementById('ordTransferRef')?.value || '').trim();

  if (!/^01[0125]\d{8}$/.test(phone)) {
    showToast('رقم الموبايل غير صحيح — اكتب رقم مصري من 11 رقم يبدأ بـ 010 أو 011 أو 012 أو 015');
    document.getElementById('ordPhone').focus();
    return;
  }

  const payCfg = getPaymentConfig();
  if ((pay === 'InstaPay' && !payCfg.instapayReady) || (pay === 'Vodafone Cash' && !payCfg.walletReady)) {
    showToast('الدفع الإلكتروني غير مفعّل حاليًا — اختر الدفع عند الاستلام أو تواصل معنا عبر واتساب');
    return;
  }

  const btnSubmit = document.querySelector('#checkoutModal form button[type="submit"]');
  if (btnSubmit) {
    btnSubmit.disabled = true;
    btnSubmit.textContent = 'جارٍ تسجيل وتأكيد الطلب...';
  }

  let finalOrderCode = 'DM-' + Math.floor(100000 + Math.random() * 900000);
  let finalSubtotal = 0;
  let finalDiscount = 0;
  let finalShipping = 0;
  let finalAmount = 0;
  let serverOrderRecorded = false;

  const itemsDetailed = state.cart.map(item => {
    const p = state.products.find(x => x.id === item.id);
    return p ? { id: p.id, model: p.model, name: p.name, qty: item.qty, price: p.price } : null;
  }).filter(Boolean);

  // If Supabase is connected, call server-side create_order RPC
  if (window.DiamondStoreData && window.DiamondStoreData.isConfigured()) {
    try {
      let uploadedProofPath = null;
      if (pendingOrderScreenshotDataUrl) {
        uploadedProofPath = await window.DiamondStoreData.uploadPaymentProof(pendingOrderScreenshotDataUrl);
      }

      const isBundleCoupon = Array.isArray(state.appliedCoupon?.bundleIds) && state.appliedCoupon.bundleIds.length > 0;
      const serverRes = await window.DiamondStoreData.createOrder({
        customer: {
          customer: name,
          phone,
          gov,
          address: addr,
          payment: pay,
          transferRef,
          paymentScreenshotPath: uploadedProofPath
        },
        items: state.cart,
        coupon: isBundleCoupon ? null : (state.appliedCoupon?.code || null),
        bundleIds: isBundleCoupon ? state.appliedCoupon.bundleIds : null
      });

      if (serverRes.success && serverRes.result) {
        finalOrderCode = serverRes.result.order_code;
        finalSubtotal = Number(serverRes.result.subtotal) || 0;
        finalDiscount = Number(serverRes.result.discount) || 0;
        finalShipping = Number(serverRes.result.shipping) || 0;
        finalAmount = Number(serverRes.result.total) || 0;
        serverOrderRecorded = true;
      } else {
        showToast(serverRes.error || 'تعذر تسجيل الطلب على السيرفر، يرجى المحاولة مرة أخرى');
        if (btnSubmit) {
          btnSubmit.disabled = false;
          btnSubmit.textContent = 'تأكيد الطلب الآن';
        }
        return;
      }
    } catch (rpcErr) {
      console.error('[Diamond Checkout] Server RPC error:', rpcErr);
      showToast('تعذر تسجيل الطلب على السيرفر، يرجى المحاولة مرة أخرى');
      if (btnSubmit) {
        btnSubmit.disabled = false;
        btnSubmit.textContent = 'تأكيد الطلب الآن';
      }
      return;
    }
  }

  if (!serverOrderRecorded) {
    // No Supabase configured (local/dev only): price locally so WhatsApp still works
    const { subtotal, discount, shipping, grandTotal } = calculateCheckoutTotals(gov);
    finalSubtotal = subtotal;
    finalDiscount = discount;
    finalShipping = shipping;
    finalAmount = grandTotal;
  }

  // Also record in localStorage for quick client-side reference
  const existingOrders = readJSONStorage('diamond_orders', []);
  existingOrders.unshift({
    id: finalOrderCode,
    date: normalizeDigits(new Date().toLocaleString('en-GB')),
    customer: name,
    phone,
    gov,
    address: addr,
    payment: pay,
    transferRef,
    paymentScreenshot: pendingOrderScreenshotDataUrl || '',
    items: itemsDetailed,
    subtotal: finalSubtotal,
    discount: finalDiscount,
    coupon: state.appliedCoupon ? state.appliedCoupon.code : '',
    shipping: finalShipping,
    warranty: state.settings?.warrantyText || 'ضمان معتمد رسمي من شركة المغربي لمدة سنة',
    total: finalAmount,
    status: 'جديد'
  });
  safeSetItem('diamond_orders', JSON.stringify(existingOrders));

  const isElectronicPay = pay === 'InstaPay' || pay === 'Vodafone Cash';
  const waPhone = getStoreWhatsapp();
  const storeName = state.settings?.storeName || 'Diamond Store';
  const warrantyTxt = state.settings?.warrantyText || 'ضمان معتمد رسمي من شركة المغربي لمدة سنة';
  const waLines = itemsDetailed.map(i => `• ${i.name} (${i.model}) × ${i.qty}`).join('\n');
  const discountLine = finalDiscount > 0 ? `\nالخصم: ${formatEGP(finalDiscount)}${state.appliedCoupon ? ` (${state.appliedCoupon.code})` : ''}` : '';
  const transferLine = isElectronicPay
    ? `\nبيانات التحويل: ${pay}${transferRef ? ` (محول من: ${transferRef})` : ''}\n📸 مرفق مع هذه الرسالة صورة (اسكرين شوت) إيصال التحويل لتأكيد الأوردر.`
    : '';
  const waMsg = `مرحباً ${storeName}،\nأرغب في تأكيد طلبي رقم: ${finalOrderCode}\nالاسم: ${name}\nالموبايل: ${phone}\nالمحافظة والعنوان: ${gov} - ${addr}\nطريقة الدفع: ${pay}${transferLine}\n\nالمنتجات:\n${waLines}${discountLine}\n\nالشحن: ${finalShipping > 0 ? formatEGP(finalShipping) + ' (' + gov + ')' : 'مجاني'}\nالضمان: ${warrantyTxt}\nالإجمالي المطلوب: ${formatEGP(finalAmount)}`;

  const resBox = document.getElementById('checkoutResultBox');
  resBox.style.display = 'block';
  resBox.innerHTML = `
    <h4 style="color:var(--brand-dark); margin-bottom:6px;"><i class="fa-solid fa-circle-check"></i> تم تسجيل طلبك بنجاح رقم ${finalOrderCode}</h4>
    <p style="font-size:0.86rem; color:var(--text-body);">الإجمالي الكلي: <strong>${formatEGP(finalAmount)}</strong> (شامل ${finalShipping > 0 ? 'الشحن: ' + formatEGP(finalShipping) : 'الشحن المجاني'} + شهادة ضمان سنة كاملة)</p>
    ${isElectronicPay ? `
      <div style="margin-top:10px; background:#fffbeb; border:1.5px solid #f59e0b; border-radius:12px; padding:10px 14px; color:#92400e; font-size:0.84rem; font-weight:800;">
        <i class="fa-solid fa-camera-retro"></i> تنبيه هام للدفع عبر ${escapeHTML(pay)}:
        بعد الضغط على زر الواتساب بالأسفل، أرسل <strong>صورة اسكرين شوت إيصال التحويل</strong> في المحادثة مع رسالة الأوردر ليتم شحن طلبك فوراً!
      </div>
    ` : ''}
    <p style="font-size:0.84rem; color:var(--brand-dark); font-weight:800; margin-top:8px;">مهم: اضغط على الزر بالأسفل لإرسال الطلب${isElectronicPay ? ' واسكرين التحويل' : ''} لنا على واتساب لتأكيده فوراً.</p>
    <div style="margin-top:12px;">
      <a class="btn-brand" target="_blank" rel="noopener noreferrer" href="https://wa.me/${encodeURIComponent(waPhone)}?text=${encodeURIComponent(waMsg)}">
        <i class="fa-brands fa-whatsapp"></i> تأكيد الطلب${isElectronicPay ? ' وإرسال اسكرين التحويل' : ''} عبر واتساب
      </a>
    </div>
  `;

  // Auto-open WhatsApp with the order details (falls back to the button if blocked)
  const waUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(waMsg)}`;
  let waOpened = false;
  try {
    waOpened = !!window.open(waUrl, '_blank', 'noopener,noreferrer');
  } catch (waErr) {
    console.warn('[Diamond Checkout] WhatsApp auto-open blocked:', waErr);
  }
  if (!waOpened) {
    showToast('المتصفح منع فتح واتساب تلقائياً — اضغط زر واتساب بالأسفل لتأكيد الطلب');
  }

  // Prevent duplicate/empty submissions and reset the checkout state
  if (btnSubmit) {
    btnSubmit.disabled = false;
    btnSubmit.textContent = 'تأكيد الطلب الآن';
  }
  const form = document.querySelector('#checkoutModal form');
  if (form) {
    form.reset();
    form.style.display = 'none';
  }
  const promo = document.getElementById('promoInput');
  if (promo) promo.value = '';
  pendingOrderScreenshotDataUrl = '';
  state.appliedCoupon = null;
  state.cart = [];
  localStorage.setItem('diamond_cart', JSON.stringify(state.cart));
  updateCartView();
};

window.orderDirectWhatsApp = function(productId) {
  const p = state.products.find(x => x.id === productId);
  if (!p) return;
  const waPhone = getStoreWhatsapp();
  const text = `مرحباً diamond store، أرغب في طلب:\n• ${p.name}\n• الموديل: ${p.model}\n• السعر: ${formatProductPrice(p)}\n• شامل الشحن المجاني لجميع المحافظات وضمان سنة كاملة`;
  window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`, '_blank');
};

// ==================== OVERLAYS & GLOBAL EVENTS ====================
window.openDrawer = function(id) {
  closeAllOverlays();
  document.getElementById('overlayBackdrop')?.classList.add('open');
  document.getElementById(id)?.classList.add('open');
};

window.openModal = function(id) {
  closeAllOverlays();
  document.getElementById('overlayBackdrop')?.classList.add('open');
  document.getElementById(id)?.classList.add('open');
};

window.closeAllOverlays = function() {
  document.getElementById('overlayBackdrop')?.classList.remove('open');
  document.querySelectorAll('.cart-drawer, .center-modal').forEach(el => el.classList.remove('open'));
};

function showToast(msg) {
  const stack = document.getElementById('toastStack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = 'toast-item';
  el.innerHTML = `<i class="fa-solid fa-circle-check" style="color:var(--brand-light);"></i> <span>${escapeHTML(msg)}</span>`;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }, 3200);
}

function showRichCartToast(prod, qty = 1) {
  const stack = document.getElementById('toastStack');
  if (!stack || !prod) return;
  // Keep stack clean (max 2 rich toasts at once)
  const existingRich = stack.querySelectorAll('.rich-cart-toast');
  if (existingRich.length >= 2) existingRich[0].remove();

  const el = document.createElement('div');
  el.className = 'toast-item rich-cart-toast';
  el.innerHTML = `
    <img class="rich-toast-thumb" ${getSafeImageAttr(prod)} />
    <div class="rich-toast-info">
      <div class="rich-toast-kicker">
        <i class="fa-solid fa-circle-check"></i>
        <span>تمت الإضافة للسلة (${qty}×) • ${escapeHTML(prod.model)}</span>
      </div>
      <div class="rich-toast-title">${escapeHTML(prod.name)}</div>
    </div>
    <button type="button" class="rich-toast-action" onclick="openDrawer('cartDrawer'); this.closest('.toast-item')?.remove();">
      عرض السلة
    </button>
  `;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(10px) scale(0.95)';
    el.style.transition = 'opacity 0.28s ease, transform 0.28s ease';
    setTimeout(() => el.remove(), 300);
  }, 3800);
}

function bindStoreEvents() {
  window.addEventListener('scroll', () => {
    const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
    const header = document.getElementById('siteHeader');
    if (header) {
      header.classList.toggle('scrolled', scrollTop > 24);
      const docHeight = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const progressPct = Math.min(100, Math.max(0, (scrollTop / docHeight) * 100));
      header.style.setProperty('--scroll-progress', `${progressPct.toFixed(1)}%`);
    }
    const scrollBtn = document.getElementById('scrollTopBtn');
    if (scrollBtn) scrollBtn.classList.toggle('visible', scrollTop > 360);
    const stickyPdp = document.getElementById('pdpStickyBuyBar');
    if (stickyPdp) stickyPdp.classList.toggle('visible', scrollTop > 520);
  }, { passive: true });

  const handleCatalogSearch = (val) => {
    state.searchQuery = val;
    state.subLabel = '';
    renderCatalogGrid();
  };

  const catSearchInput = document.getElementById('catalogSearchInput');
  const headSearchInput = document.getElementById('headerSearchInput');

  if (catSearchInput) {
    catSearchInput.addEventListener('input', (e) => {
      if (headSearchInput) headSearchInput.value = e.target.value;
      handleCatalogSearch(e.target.value);
    });
  }

  if (headSearchInput) {
    headSearchInput.addEventListener('input', (e) => {
      const val = e.target.value;
      if (catSearchInput) catSearchInput.value = val;
      handleCatalogSearch(val);
      renderLiveSearchDropdown(val);
    });

    headSearchInput.addEventListener('focus', (e) => {
      if (e.target.value.trim()) {
        renderLiveSearchDropdown(e.target.value);
      }
    });

    headSearchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitHeaderSearch();
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeLiveSearchDropdown();
      closeAllOverlays();
    }
  });

  // Close live search dropdown & category dropdown when clicking outside
  document.addEventListener('click', (e) => {
    const wrap = document.getElementById('headerSearchWrap');
    if (wrap && !wrap.contains(e.target)) {
      closeLiveSearchDropdown();
    }
    const catBar = document.querySelector('.header-cat-bar');
    if (catBar && !catBar.contains(e.target)) {
      closeHeaderCategoryDropdown();
    }
  });

  document.getElementById('sortSelect')?.addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    renderCatalogGrid();
  });

  document.getElementById('priceSlider')?.addEventListener('input', (e) => {
    state.maxPrice = Number(e.target.value);
    const valEl = document.getElementById('priceSliderVal');
    if (valEl) valEl.textContent = formatEGP(state.maxPrice);
    renderCatalogGrid();
  });
}

// ==================== 1. TOP UTILITY BAR 100% AUTO-ANIMATED RIGHT FLOW ====================
let topUtilityIndex = 0;
let topUtilityTimer = null;

function initTopUtilityTicker() {
  const track = document.getElementById('utilityTickerTrack');
  if (!track) return;
  const items = Array.from(track.querySelectorAll('.utility-item'));
  if (!items.length) return;

  items.forEach((el, idx) => {
    el.classList.toggle('active-ticker-item', idx === 0);
  });
  topUtilityIndex = 0;

  if (topUtilityTimer) clearInterval(topUtilityTimer);
  topUtilityTimer = setInterval(() => {
    stepTopUtilityItem(1);
  }, 3400);
}

window.stepTopUtilityItem = function(delta = 1) {
  const track = document.getElementById('utilityTickerTrack');
  if (!track) return;
  const items = Array.from(track.querySelectorAll('.utility-item'));
  if (items.length <= 1) return;

  items[topUtilityIndex]?.classList.remove('active-ticker-item');
  topUtilityIndex = (topUtilityIndex + delta + items.length) % items.length;
  const nextEl = items[topUtilityIndex];
  if (nextEl) {
    nextEl.classList.remove('active-ticker-item');
    void nextEl.offsetWidth;
    nextEl.classList.add('active-ticker-item');
  }
};

// ==================== 2. 100% AUTO-MOVING MULTI-CARD CUSTOMER REVIEWS MARQUEE ====================
function initReviewsCarousel() {
  const track = document.getElementById('egyReviewsTrack');
  const viewport = document.getElementById('egyReviewsCarouselViewport');
  if (!track || !viewport) return;

  if (!track.hasAttribute('data-marquee-cloned')) {
    const originalCards = Array.from(track.querySelectorAll('.egy-review-card'));
    if (!originalCards.length) return;

    originalCards.forEach(card => {
      const clone = card.cloneNode(true);
      clone.setAttribute('aria-hidden', 'true');
      clone.classList.add('is-marquee-clone');
      track.appendChild(clone);
    });
    track.setAttribute('data-marquee-cloned', '1');
  }

  track.classList.add('auto-marquee-ready');
}

// ==================== 2b. EDITABLE SITE SECTIONS (Supabase-driven) ====================
// Renders the admin-editable homepage sections from state.reviews / state.siteContent.
// Falls back silently to the static HTML already in index.html when empty.
function renderEditableSiteSections() {
  const sc = state.siteContent || {};

  // --- Top utility bar lines ---
  if (Array.isArray(sc.topbar) && sc.topbar.length) {
    const track = document.getElementById('utilityTickerTrack');
    if (track) {
      track.innerHTML = sc.topbar.map(line => `
        <div class="utility-item">
          <i class="fa-solid ${escapeHTML(line.icon || 'fa-circle-info')}"></i>
          <span>${escapeHTML(line.text || '')}</span>
        </div>
      `).join('');
      initTopUtilityTicker();
    }
  }

  // --- Homepage triptych cards (3 main categories) ---
  if (Array.isArray(sc.triptych) && sc.triptych.some(c => c && c.active !== false)) {
    const grid = document.getElementById('triptychGrid');
    if (grid) {
      const triptychCards = sc.triptych.filter(c => c && c.active !== false);
      const normVal = (v) => String(v == null ? '' : v).replace(/\?v=\d+/g, '').trim();
      const wantedSig = triptychCards.map(c => [
        normVal(c.link || 'category.html'),
        normVal(c.image ? webpAssetUrl(c.image) : ''),
        normVal(c.title),
        normVal(c.subtitle),
        normVal(c.eyebrow),
        normVal(c.cta || 'ادخل القسم'),
        normVal(c.icon || 'fa-store')
      ].join('|')).join('~');
      const currentSig = Array.from(grid.querySelectorAll('.trip-card')).map(a => {
        const img = a.querySelector('img.trip-img');
        const icon = a.querySelector('.trip-eyebrow i');
        return [
          normVal(a.getAttribute('href')),
          normVal(img ? img.getAttribute('src') : ''),
          normVal((a.querySelector('.trip-title') || {}).textContent),
          normVal((a.querySelector('.trip-sub') || {}).textContent),
          normVal((a.querySelector('.trip-eyebrow') || {}).textContent),
          normVal((a.querySelector('.trip-cta') || {}).textContent),
          normVal(icon ? String(icon.className || '').replace(/^fa-solid\s+/, '') : 'fa-store')
        ].join('|');
      }).join('~');
      if (currentSig !== wantedSig) {
        grid.innerHTML = triptychCards.map(c => `
        <a class="trip-card" href="${escapeHTML(c.link || 'category.html')}" aria-label="${escapeHTML(c.title || '')}">
          ${c.image ? `<img class="trip-img" src="${escapeHTML(webpAssetUrl(c.image))}" alt="${escapeHTML(c.title || '')}" loading="lazy" />` : ''}
          <span class="trip-shade" aria-hidden="true"></span>
          <span class="trip-body">
            <span class="trip-eyebrow"><i class="fa-solid ${escapeHTML(c.icon || 'fa-store')}"></i> ${escapeHTML(c.eyebrow || '')}</span>
            <span class="trip-title">${escapeHTML(c.title || '')}</span>
            <span class="trip-sub">${escapeHTML(c.subtitle || '')}</span>
            <span class="trip-cta">${escapeHTML(c.cta || 'ادخل القسم')} <i class="fa-solid fa-arrow-left"></i></span>
          </span>
        </a>`).join('');
      }
    }
  }

  // --- Bottom guarantees strip ---
  if (sc.features && Array.isArray(sc.features.items) && sc.features.items.some(i => i && i.active !== false)) {
    const kicker = document.getElementById('featuresKicker');
    const title = document.getElementById('featuresTitle');
    const grid = document.getElementById('featuresGrid');
    if (kicker && sc.features.kicker) {
      kicker.innerHTML = `<i class="fa-solid ${escapeHTML(sc.features.kickerIcon || 'fa-award')}"></i> ${escapeHTML(sc.features.kicker)}`;
    }
    if (title && sc.features.title) {
      const highlight = sc.features.titleHighlight ? ` <span>${escapeHTML(sc.features.titleHighlight)}</span>` : '';
      title.innerHTML = `${escapeHTML(sc.features.title)}${highlight}`;
    }
    if (grid) {
      const featurePhotoFor = (item) => {
        if (item.image) return webpAssetUrl(item.image);
        const text = `${item.title || ''} ${item.desc || ''}`;
        if (/شحن|توصيل/.test(text)) return 'assets/features/feature-shipping.webp';
        if (/دفع|كاش|استلام|إنستا/.test(text)) return 'assets/features/feature-pay.webp';
        if (/موزع|أصلية|وكيل/.test(text)) return 'assets/features/feature-distributor.webp';
        if (/ضمان|صيانة/.test(text)) return 'assets/features/feature-service.webp';
        return 'assets/features/feature-distributor.webp';
      };
      const normalizeFeature = (item) => {
        if (String(item.title || '').trim() !== 'تشكيلة سوكاني الأصلية 100%') return item;
        return { ...item, title: 'موزع معتمد', icon: 'fa-award' };
      };
      grid.innerHTML = sc.features.items.filter(i => i && i.active !== false).map(normalizeFeature).map((item, idx) => `
        <article class="feature-pill reveal-up" style="--delay: ${idx * 70}ms">
          <div class="feature-media">
            <img src="${escapeHTML(featurePhotoFor(item))}" alt="${escapeHTML(item.title || '')}" loading="lazy" width="960" height="540">
          </div>
          <div class="feature-icon"><i class="fa-solid ${escapeHTML(item.icon || 'fa-circle-check')}"></i></div>
          <div class="feature-body">
            <h4>${escapeHTML(item.title || '')}</h4>
            <p>${escapeHTML(item.desc || '')}</p>
          </div>
        </article>`).join('');
      if (typeof observeNewElements === 'function') observeNewElements();
    }
  }

  // --- Customer reviews carousel ---
  // Only reviews the store actually has: saved in the dashboard, plus any a
  // shopper left from this browser. No filler review is ever printed.
  const savedReviews = Array.isArray(state.reviews) ? state.reviews : [];
  const carouselReviews = savedReviews.slice();

  // The score pill prints the average of the reviews that actually exist.
  const reviewsScoreEl = document.querySelector('.js-reviews-score');
  const reviewsCountEl = document.querySelector('.js-reviews-count');
  if (carouselReviews.length) {
    const avgRating = carouselReviews.reduce((sum, r) => sum + (Number(r.rating) || 5), 0) / carouselReviews.length;
    if (reviewsScoreEl) reviewsScoreEl.textContent = (Math.round(avgRating * 10) / 10).toString();
    if (reviewsCountEl) reviewsCountEl.textContent = `من ${carouselReviews.length} تقييم موثّق`;
    const reviewsSection = document.getElementById('customerReviewsSection');
    if (reviewsSection) reviewsSection.style.display = '';
  } else if (reviewsCountEl) {
    reviewsCountEl.textContent = 'لسه مفيش تقييمات منشورة';
    // Nothing real to show: hide the strip instead of printing filler reviews.
    const reviewsSection = document.getElementById('customerReviewsSection');
    if (reviewsSection) reviewsSection.style.display = 'none';
  }

  if (carouselReviews.length) {
    const track = document.getElementById('egyReviewsTrack');
    if (track) {
      const starHTML = n => Array.from({ length: 5 }, (_, i) =>
        `<i class="fa-solid fa-star${i < n ? '' : ' fa-star-half-stroke opacity-star'}"></i>`).join('');
      // قص عند نهاية جملة كاملة بدل قطع الكلام في النص
      const reviewSnippet = value => {
        const text = String(value || '').trim();
        const sentenceWords = text.split(/\s+/);
        if (sentenceWords.length <= 40) return text;
        const sentences = text.split(/(?<=[.!؟])\s+/);
        let out = '';
        for (const sentence of sentences) {
          if (out && (out + ' ' + sentence).split(/\s+/).length > 40) break;
          out = out ? `${out} ${sentence}` : sentence;
        }
        return out || sentenceWords.slice(0, 36).join(' ');
      };
      track.innerHTML = carouselReviews.map((r, i) => `
        <article class="egy-review-card ${i % 2 === 0 ? 'egy-card-orange' : 'egy-card-navy'}">
          <div class="egy-review-top">
            <div class="egy-avatar">${escapeHTML(r.initials || (r.name || 'م').trim().charAt(0))}</div>
            <div class="egy-author-meta">
              <div class="egy-author-line">
                <strong>${escapeHTML(r.name)}</strong>
                <div class="egy-stars" aria-label="${r.rating || 5} من 5">${starHTML(r.rating || 5)}</div>
              </div>
              ${(r.meta || r.date) ? `<span class="egy-review-loc"><i class="fa-solid fa-location-dot"></i> ${escapeHTML(r.meta)}${r.meta && r.date ? '<i class="fa-solid fa-circle egy-dot-sep"></i>' : ''}${escapeHTML(r.date || '')}</span>` : ''}
            </div>
          </div>
          <p class="egy-review-text">${escapeHTML(reviewSnippet(r.short || r.text))}</p>
          <div class="egy-review-foot">
            ${r.productId
              ? `<a class="egy-prod-tag" href="product.html?id=${encodeURIComponent(r.productId)}" title="${escapeHTML(r.tag)}"><i class="fa-solid fa-cart-shopping"></i> <span>${escapeHTML(r.tag)}</span></a>`
              : `<span class="egy-prod-tag" title="${escapeHTML(r.tag)}"><i class="fa-solid fa-cart-shopping"></i> <span>${escapeHTML(r.tag)}</span></span>`}
            <span class="egy-verified-pill"><i class="fa-solid fa-check"></i> شراء موثّق</span>
          </div>
        </article>
      `).join('');
      // Keep the glide speed constant no matter how many cards are on the track.
      track.style.animationDuration = `${Math.round(Math.max(42, carouselReviews.length * 5.7))}s`;
      track.removeAttribute('data-marquee-cloned');
      initReviewsCarousel();
    }
  }

  // --- Footer about text ---
  if (sc.footer && typeof sc.footer === 'object') {
    const aboutEl = document.querySelector('.js-footer-about');
    if (aboutEl && sc.footer.about) aboutEl.textContent = sc.footer.about;
    const noteEl = document.querySelector('.js-footer-note');
    if (noteEl && sc.footer.note) noteEl.textContent = sc.footer.note;
  }

  // --- Social links ---
  if (Array.isArray(sc.social_links) && sc.social_links.length) {
    const wrap = document.querySelector('.js-footer-social');
    if (wrap) {
      // Keep the same circular button markup the other pages ship statically,
      // otherwise the home footer icons render as bare small icons.
      // A profile link must point at the store's own page. A bare platform root
      // (facebook.com, instagram.com…) is a placeholder, not a destination.
      const isWhatsappLink = (l) => /whatsapp/i.test(l.icon || '') || /whatsapp/i.test(l.label || '');
      const socialLinks = (Array.isArray(sc.social_links) ? sc.social_links.slice() : []);
      const orderedLinks = socialLinks
        .filter(l => l && (isWhatsappLink(l) || String(l.url || '').trim()))
        .sort((a, b) => Number(isWhatsappLink(b)) - Number(isWhatsappLink(a)));
      wrap.innerHTML = orderedLinks.map(l => {
        const label = escapeHTML(l.label || '');
        const isWhatsapp = /whatsapp/i.test(l.icon || '') || /whatsapp/i.test(l.label || '');
        const attrs = isWhatsapp || !l.url
          ? 'href="/contact.html" onclick="openStoreWhatsappChat(); return false;"'
          : `href="${escapeHTML(l.url)}" target="_blank" rel="noopener noreferrer"`;
        return `<a ${attrs} class="footer-social-btn" aria-label="${label}" title="${label}"><i class="fa-brands ${escapeHTML(l.icon || 'fa-link')}"></i></a>`;
      }).join('');
    }
  }

  // --- Shipping text ---
  if (sc.shipping && typeof sc.shipping === 'object') {
    const badge = document.querySelector('.js-shipping-badge');
    if (badge && sc.shipping.hero_badge) badge.textContent = sc.shipping.hero_badge;
    const note = document.querySelector('.js-shipping-note');
    if (note && sc.shipping.note) note.textContent = sc.shipping.note;
  }
}
window.renderEditableSiteSections = renderEditableSiteSections;

// ==================== 3. STORE POLICIES ("صفحات تهمك" & RETURN/EXCHANGE POLICY MODAL) ====================
const SOKANY_BEST_CHOPPER_IDS = [
  'sk-7044a',
  'sk-7077n',
  'sk-06028',
  'sk-7033a',
  'sk-06020n',
  'sk-7099a',
  'sk-7000n'
];

window.requestReturnOrExchangeWhatsApp = function(mode = 'exchange') {
  const waPhone = getStoreWhatsapp();
  const storeName = (state.settings && state.settings.storeName) ? state.settings.storeName : 'Diamond Store';
  const text = mode === 'refund'
    ? `مرحباً ${storeName}، أريد تقديم طلب استرجاع منتج 🔙`
    : `مرحباً ${storeName}، أريد تقديم طلب استبدال منتج 🔄`;
  window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`, '_blank');
};

window.openStoreWhatsappChat = function() {
  const waPhone = getStoreWhatsapp();
  const storeName = (state.settings && state.settings.storeName) ? state.settings.storeName : 'Diamond Store';
  const text = `مرحباً ${storeName}، أرغب في الاستفسار عن أجهزة سوكاني الأصلية`;
  window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`, '_blank');
};

window.submitNewsletterForm = function(e) {
  if (e) e.preventDefault();
  const inp = e.target?.querySelector('input[type="email"]');
  if (inp) inp.value = '';
  showToast('شكراً لاشتراكك في نشرة عروض Diamond Store!');
};

window.scrollPolicyBestSellers = function(delta = 1) {
  const track = document.getElementById('policyBestSellersTrack');
  if (!track) return;
  const step = 280;
  track.scrollBy({ left: -delta * step, behavior: 'smooth' });
};

function renderPolicyBestSellersHTML() {
  const bestProducts = SOKANY_BEST_CHOPPER_IDS
    .map(id => state.products.find(p => p.id === id))
    .filter(Boolean);

  const list = bestProducts.length ? bestProducts : state.products.slice(0, 7);

  return `
    <div class="policy-bestsellers-block">
      <div class="policy-bestsellers-head">
        <div>
          <span class="section-kicker"><i class="fa-solid fa-fire"></i> الأكثر مبيعًا في Diamond Store</span>
          <h4>الأكثر مبيعًا — كبات سوكاني الأصلية</h4>
        </div>
        <div class="policy-bs-nav">
          <button type="button" class="rev-nav-btn" onclick="scrollPolicyBestSellers(-1)" title="السابق">
            <i class="fa-solid fa-chevron-right"></i> <span>السابق</span>
          </button>
          <button type="button" class="rev-nav-btn" onclick="scrollPolicyBestSellers(1)" title="التالي">
            <span>التالي</span> <i class="fa-solid fa-chevron-left"></i>
          </button>
        </div>
      </div>

      <div class="policy-bestsellers-track" id="policyBestSellersTrack">
        ${list.map(p => `
          <div class="policy-bs-card">
            <div class="policy-bs-img" onclick="closeAllOverlays(); openProductPage('${p.id}')">
              <img ${getSafeImageAttr(p)} />
              <span class="policy-bs-sku">${escapeHTML(p.model)}</span>
            </div>
            <h5 onclick="closeAllOverlays(); openProductPage('${p.id}')">${escapeHTML(p.name)}</h5>
            <div class="policy-bs-price">${hasProductPrice(p) ? `LE ${Number(p.price).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : PRICE_ON_REQUEST}</div>
            <button type="button" class="btn-brand policy-bs-add" ${isProductAvailable(p) ? '' : 'disabled style="opacity:0.55; cursor:not-allowed;"'} onclick="addToCart('${p.id}')">
              <i class="fa-solid fa-bag-shopping"></i> ${isProductAvailable(p) ? 'أضف إلى السلة' : unavailableActionLabel(p)}
            </button>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

window.openStorePolicyModal = function(policyKey = 'refund') {
  const modal = document.getElementById('storePolicyModal');
  const body = document.getElementById('storePolicyModalBody');
  if (!modal || !body) return;
  if (policyKey === 'service') policyKey = 'warranty';

  const storeName = (state.settings && state.settings.storeName) ? state.settings.storeName : 'Diamond Store';
  const warrantyTxt = (state.settings && state.settings.warrantyText) ? state.settings.warrantyText : 'ضمان معتمد رسمي من شركة المغربي لمدة سنة';

  const tabs = [
    { key: 'refund', label: 'سياسة الاسترجاع والاستبدال', icon: 'fa-rotate-left' },
    { key: 'shipping', label: 'سياسة الشحن والتوصيل', icon: 'fa-truck-fast' },
    { key: 'warranty', label: 'مراكز صيانة وضمان سوكاني', icon: 'fa-screwdriver-wrench' },
    { key: 'privacy', label: 'سياسة الخصوصية', icon: 'fa-user-shield' },
    { key: 'terms', label: 'الشروط والأحكام', icon: 'fa-file-contract' },
    { key: 'contact', label: 'اتصل بنا', icon: 'fa-headset' }
  ];

  let mainContentHTML = '';

  if (policyKey === 'shipping') {
    mainContentHTML = `
      <div class="policy-hero-banner">
        <span class="policy-badge"><i class="fa-solid fa-truck-fast"></i> الشحن والتوصيل السريع</span>
        <h2>سياسة الشحن والتوصيل في دايموند ستور (${escapeHTML(storeName)})</h2>
        <p>بنوصلك كل أجهزة سوكاني الأصلية لحد باب البيت في جميع محافظات مصر مع معاينة الطلب قبل الاستلام.</p>
      </div>
      <div class="policy-cards-grid">
        <div class="policy-info-card">
          <h4><i class="fa-solid fa-clock"></i> مدة التوصيل</h4>
          <ul>
            <li>القاهرة والجيزة والإسكندرية: خلال <strong>24 إلى 48 ساعة</strong>.</li>
            <li>محافظات الدلتا والقناة والصعيد: خلال <strong>48 إلى 72 ساعة عمل</strong>.</li>
          </ul>
        </div>
        <div class="policy-info-card">
          <h4><i class="fa-solid fa-gift"></i> مصاريف الشحن والمعاينة</h4>
          <ul>
            <li>شحن مجاني للطلبات من 1000 ج.م فأكثر على عروض المتجر.</li>
            <li>حق المعاينة والتأكد من سلامة الكرتونة والموديل الأصلي قبل الدفع للمندوب.</li>
          </ul>
        </div>
      </div>
    `;
  } else if (policyKey === 'warranty') {
    mainContentHTML = `
      <div class="policy-hero-banner">
        <span class="policy-badge"><i class="fa-solid fa-award"></i> الضمان المعتمد والصيانة</span>
        <h2>عناوين مراكز صيانة سوكاني والضمان الرسمي</h2>
        <p>${escapeHTML(warrantyTxt)} ضد عيوب الصناعة مع توافر جميع قطع الغيار الأصلية.</p>
      </div>
      <div class="policy-cards-grid">
        <div class="policy-info-card">
          <h4><i class="fa-solid fa-shield-halved"></i> تغطية الضمان الرسمي</h4>
          <ul>
            <li><strong>${escapeHTML(warrantyTxt)}</strong> مختوم مع فاتورة الشراء الرسمية من دايموند ستور.</li>
            <li>استبدال فوري مجاناً خلال أول 14 يوم في حال ظهور أي عيب صناعة.</li>
            <li>صيانة مجانية وقطع غيار أصلية طوال فترة الضمان.</li>
          </ul>
        </div>
        <div class="policy-info-card">
          <h4><i class="fa-solid fa-location-dot"></i> التواصل مع خدمة الصيانة والضمان</h4>
          <ul>
            <li>تقدر تتواصل مع فريق خدمة عملاء دايموند ستور مباشرة على واتساب بإرسال صورة الفاتورة، وهنوجهك لأقرب مركز خدمة معتمد لشركة المغربي أو نبعتلك مندوب يستلم الجهاز من باب البيت.</li>
          </ul>
        </div>
      </div>
    `;
  } else if (policyKey === 'privacy') {
    mainContentHTML = `
      <div class="policy-hero-banner">
        <span class="policy-badge"><i class="fa-solid fa-lock"></i> حماية بيانات العملاء</span>
        <h2>سياسة الخصوصية والأمان — ${escapeHTML(storeName)}</h2>
        <p>خصوصية بياناتك وأمان معاملاتك في دايموند ستور أولوية قصوى لدينا.</p>
      </div>
      <div class="policy-cards-grid">
        <div class="policy-info-card">
          <h4><i class="fa-solid fa-user-check"></i> كيف نستخدم بياناتك؟</h4>
          <ul>
            <li>نستخدم الاسم ورقم الموبايل والعنوان فقط لتوصيل طلبك وإصدار شهادة الضمان الرسمية.</li>
            <li>لا نقوم بمشاركة بياناتك مع أي جهة خارجية غير شركة الشحن المسؤولة عن تسليم الأوردر.</li>
          </ul>
        </div>
        <div class="policy-info-card">
          <h4><i class="fa-solid fa-credit-card"></i> أمان الدفع</h4>
          <ul>
            <li>جميع عمليات الدفع عند الاستلام أو عبر InstaPay وفودافون كاش مؤمنة بالكامل ويتم توثيقها بفاتورة رسمية.</li>
          </ul>
        </div>
      </div>
    `;
  } else if (policyKey === 'terms') {
    mainContentHTML = `
      <div class="policy-hero-banner">
        <span class="policy-badge"><i class="fa-solid fa-file-signature"></i> الشروط والأحكام</span>
        <h2>الشروط والأحكام — دايموند ستور (${escapeHTML(storeName)})</h2>
        <p>بتسوقك من متجر دايموند ستور فإنك تحصل على منتجات سوكاني الأصلية بضمان رسمي كامل.</p>
      </div>
      <div class="policy-cards-grid">
        <div class="policy-info-card">
          <h4><i class="fa-solid fa-circle-check"></i> التزامات المتجر</h4>
          <ul>
            <li>توريد أجهزة سوكاني الأصلية 100% مطابقة للمواصفات والقدرة المعلنة في صفحة كل منتج.</li>
            <li>إرفاق فاتورة شراء رسمية وشهادة ${escapeHTML(warrantyTxt)}.</li>
          </ul>
        </div>
        <div class="policy-info-card">
          <h4><i class="fa-solid fa-scale-balanced"></i> الأسعار والطلبات</h4>
          <ul>
            <li>الأسعار الموضحة بالجنيه المصري شاملة الضريبة وعروض الشحن المجاني المعلنة.</li>
            <li>يحق للعميل إلغاء أو تعديل الطلب قبل خروج الشحنة بدون أي رسوم.</li>
          </ul>
        </div>
      </div>
    `;
  } else if (policyKey === 'contact') {
    const waNum = getStoreWhatsapp();
    mainContentHTML = `
      <div class="policy-hero-banner">
        <span class="policy-badge"><i class="fa-solid fa-headset"></i> خدمة العملاء السريعة 24/7</span>
        <h2>قسم اتصل بنا — فريق دعم دايموند ستور (${escapeHTML(storeName)})</h2>
        <p>متواجدين يومياً للرد الفوري على استفساراتكم، حجز الطلبات، باكدج العروسة، ومتابعة الشحن والضمان.</p>
      </div>
      <div class="policy-cards-grid">
        <div class="policy-info-card highlight-card">
          <h4><i class="fa-brands fa-whatsapp"></i> التواصل المباشر عبر واتساب</h4>
          <p class="policy-lead-text">تواصل مباشرة مع فريق مبيعات وخدمة عملاء <strong>${escapeHTML(storeName)}</strong> للرد السريع وتأكيد الطلبات:</p>
          <div style="margin-top:12px;">
            <button type="button" class="policy-wa-btn exchange" style="width:100%; justify-content:center;" onclick="openStoreWhatsappChat()">
              <i class="fa-brands fa-whatsapp"></i> محادثة فورية عبر واتساب (${escapeHTML(waNum)})
            </button>
          </div>
        </div>
        <div class="policy-info-card">
          <h4><i class="fa-solid fa-clock"></i> مواعيد العمل وخدمة الشحن</h4>
          <ul>
            <li><i class="fa-solid fa-check"></i> <strong>خدمة العملاء والواتساب:</strong> متاحون يومياً طوال أيام الأسبوع.</li>
            <li><i class="fa-solid fa-check"></i> <strong>الشحن والتوصيل:</strong> شحن مجاني للطلبات من 1000 ج.م فأكثر — والتوصيل لجميع المحافظات خلال 24 - 48 ساعة.</li>
            <li><i class="fa-solid fa-check"></i> <strong>الضمان الرسمي:</strong> ${escapeHTML(warrantyTxt)}.</li>
          </ul>
        </div>
      </div>
      <div class="policy-cta-banner">
        <div class="policy-cta-text">
          <h3>خدمات سريعة للعملاء</h3>
          <p>اختر الخدمة المطلوبة للتوجه مباشرة أو فتح محادثة واتساب مخصصة:</p>
        </div>
        <div class="policy-wa-actions">
          <button type="button" class="policy-wa-btn exchange" onclick="openStoreWhatsappChat()">
            <i class="fa-brands fa-whatsapp"></i> استفسار عن منتج أو باكدج العروسة
          </button>
          <button type="button" class="policy-wa-btn refund" onclick="openStorePolicyModal('refund')">
            <i class="fa-solid fa-rotate-left"></i> طلب استبدال أو استرجاع (14 يوم)
          </button>
        </div>
      </div>
    `;
  } else {
    // Default & Primary: FULL RETURN & EXCHANGE POLICY ("سياسة الاسترجاع والاستبدال")
    mainContentHTML = `
      <div class="policy-hero-banner">
        <span class="policy-badge"><i class="fa-solid fa-shield-heart"></i> حقك محفوظ 100%</span>
        <h2>سياسة الاسترجاع والاستبدال</h2>
        <p>في <strong>دايموند ستور (${escapeHTML(storeName)})</strong>، حقك محفوظ بالكامل… وعلشان كده بنوفرلك سياسة استرجاع واستبدال واضحة وسهلة.</p>
      </div>

      <div class="policy-cards-grid">
        <!-- 1. المدة المسموحة -->
        <div class="policy-info-card highlight-card">
          <h4><i class="fa-solid fa-calendar-check"></i> إيه هي المدة المسموحة للإرجاع أو الاستبدال؟</h4>
          <p class="policy-lead-text">عندك <strong>14 يوم من تاريخ الاستلام</strong> للاسترجاع أو الاستبدال بدون أي سبب.</p>
        </div>

        <!-- 2. مصاريف الشحن -->
        <div class="policy-info-card">
          <h4><i class="fa-solid fa-truck-ramp-box"></i> هل فيه مصاريف شحن عند الإرجاع أو الاستبدال؟</h4>
          <ul>
            <li><i class="fa-solid fa-circle-dot"></i> <strong>في حالة تغيير رأي العميل:</strong> يتم خصم مصاريف الشحن من المبلغ المُسترجع.</li>
            <li><i class="fa-solid fa-circle-check"></i> <strong>في حالة توصيل منتج غلط للعميل:</strong> الشحن والاستبدال مجانًا بالكامل.</li>
            <li><i class="fa-solid fa-circle-check"></i> <strong>في حالة المنتج به عيب:</strong> الشحن والاستبدال أو الاسترجاع مجانًا بالكامل.</li>
          </ul>
        </div>

        <!-- 3. شروط قبول المنتج -->
        <div class="policy-info-card">
          <h4><i class="fa-solid fa-box-open"></i> إيه شروط قبول المنتج؟</h4>
          <ul>
            <li><i class="fa-solid fa-check"></i> يكون المنتج في عبوتـه الأصلية.</li>
            <li><i class="fa-solid fa-check"></i> لم يتم فتحه أو استخدامه.</li>
            <li><i class="fa-solid fa-check"></i> تضمين كل الملحقات وفواتير الضمان.</li>
            <li><i class="fa-solid fa-check"></i> في حالة الفتح، لازم يكون <strong>فتح تجريبي فقط</strong> (بدون استخدام).</li>
          </ul>
        </div>

        <!-- 4. خطوات استرجاع أو استبدال المنتج -->
        <div class="policy-info-card">
          <h4><i class="fa-solid fa-list-check"></i> خطوات استرجاع أو استبدال المنتج</h4>
          <ol class="policy-numbered-steps">
            <li><span>1</span> إرسال صورة الفاتورة وصور أو فيديو توضيحي للمشكلة.</li>
            <li><span>2</span> يتم فحص المنتج من فريق مختص للتأكد من وجود المشكلة.</li>
            <li><span>3</span> بعد الموافقة، يتم استرجاع المبلغ أو استبدال المنتج.</li>
            <li><span>4</span> في حالة الاسترجاع، يتم استلام المبلغ خلال <strong>48 ساعة</strong> على الحساب البنكي أو المحفظة الإلكترونية.</li>
          </ol>
        </div>

        <!-- 5. لو المنتج فيه مشكلة بعد التشغيل & عدم وجود نفس المنتج -->
        <div class="policy-info-card">
          <h4><i class="fa-solid fa-bolt"></i> لو المنتج فيه مشكلة بعد التشغيل</h4>
          <p class="policy-lead-text">لو ظهر عيب خلال <strong>أول 14 يوم</strong>، يتم الاستبدال فورًا بدون أي مصاريف.</p>
          <div class="policy-sub-divider"></div>
          <h4><i class="fa-solid fa-arrows-rotate"></i> في حالة عدم وجود نفس المنتج</h4>
          <p class="policy-lead-text">بيتم اختيار بديل مناسب بنفس السعر أو أعلى (مع دفع الفرق فقط)، أو استرجاع المبلغ كامل.</p>
        </div>

        <!-- 6. متى يتم رفض طلب الاسترجاع؟ & إمتى يوصل الفلوس؟ -->
        <div class="policy-info-card reject-card">
          <h4><i class="fa-solid fa-triangle-exclamation"></i> متى يتم رفض طلب الاسترجاع؟</h4>
          <ul>
            <li><i class="fa-solid fa-xmark"></i> لو المنتج مستخدم استخدام كامل.</li>
            <li><i class="fa-solid fa-xmark"></i> لو ناقص أي ملحقات أو العبوة مفقودة.</li>
            <li><i class="fa-solid fa-xmark"></i> لو حصل كسر نتيجة سوء استخدام.</li>
            <li><i class="fa-solid fa-xmark"></i> لو المنتج اشتغل استعمال واضح وليس تجربة بسيطة.</li>
          </ul>
          <div class="policy-sub-divider"></div>
          <h4><i class="fa-solid fa-wallet"></i> إمتى يوصل الفلوس؟</h4>
          <p class="policy-lead-text">بعد فحص المنتج خلال <strong>2 إلى 6 أيام عمل</strong>، المبلغ بيتحول فورًا على حساب بنكي أو محفظة إلكترونية.</p>
        </div>
      </div>

      <!-- جاهز لتقديم طلبك؟ -->
      <div class="policy-cta-banner">
        <div class="policy-cta-text">
          <h3>جاهز لتقديم طلبك؟</h3>
          <p>اضغط على الزر المناسب وهيفتح معاك واتساب خدمة عملاء <strong>${escapeHTML(storeName)}</strong> مباشرة ببيانات الطلب:</p>
        </div>
        <div class="policy-wa-actions">
          <button type="button" class="policy-wa-btn exchange" onclick="requestReturnOrExchangeWhatsApp('exchange')">
            <i class="fa-solid fa-arrows-rotate"></i> طلب استبدال منتج 🔄
          </button>
          <button type="button" class="policy-wa-btn refund" onclick="requestReturnOrExchangeWhatsApp('refund')">
            <i class="fa-solid fa-rotate-left"></i> طلب استرجاع منتج 🔙
          </button>
        </div>
      </div>

      <!-- شكرا + ثقة أكثر من 50 ألف عميل -->
      <div class="policy-thanks-strip">
        <div class="policy-thanks-info">
          <span class="thanks-badge">شكراً لثقتكم</span>
          <h4>كل منتجات سوكاني الأصلية في مكان واحد، وثقة أكتر من 50 ألف عميل في ${escapeHTML(storeName)}</h4>
        </div>
        <div class="policy-thanks-actions">
          <button type="button" class="btn-brand" onclick="closeAllOverlays(); setActiveCategory('all');">
            <i class="fa-solid fa-bag-shopping"></i> تسوق الآن
          </button>
          <div class="policy-social-pills">
            <a href="https://www.facebook.com/profile.php?id=61568903775302" target="_blank" rel="noopener noreferrer" title="Facebook"><i class="fa-brands fa-facebook-f"></i></a>
            <a href="https://www.instagram.com/diamond__stores22/" target="_blank" rel="noopener noreferrer" title="Instagram"><i class="fa-brands fa-instagram"></i></a>
            <a href="#whatsapp" onclick="openStoreWhatsappChat(); return false;" title="WhatsApp"><i class="fa-brands fa-whatsapp"></i></a>
          </div>
        </div>
      </div>

      <!-- الأكثر مبيعًا (كبات سوكاني) -->
      ${renderPolicyBestSellersHTML()}
    `;
  }

  const legalPageHref = {
    refund: 'returns.html',
    shipping: 'shipping.html',
    warranty: 'warranty.html',
    privacy: 'privacy.html',
    terms: 'terms.html',
    contact: '/?cat=contact'
  }[policyKey] || 'returns.html';

  body.innerHTML = `
    <div class="policy-modal-shell">
      <div class="policy-modal-topbar">
        <div class="policy-tabs-nav">
          ${tabs.map(t => `
            <button type="button" class="policy-tab-pill ${t.key === policyKey ? 'active' : ''}" onclick="openStorePolicyModal('${t.key}')">
              <i class="fa-solid ${t.icon}"></i>
              <span>${t.label}</span>
            </button>
          `).join('')}
        </div>
        <button type="button" class="modal-close-btn" onclick="closeAllOverlays()" aria-label="إغلاق">&times;</button>
      </div>

      <div class="policy-modal-scroll-content" id="policyModalScrollRoot">
        ${mainContentHTML}

        <div class="policy-modal-bottom-bar">
          <button type="button" class="btn-outline" onclick="document.getElementById('policyModalScrollRoot')?.scrollTo({top:0, behavior:'smooth'})">
            <i class="fa-solid fa-arrow-up"></i> العودة إلى الأعلى
          </button>
          <a href="${legalPageHref}" class="btn-outline">
            <i class="fa-solid fa-file-lines"></i> فتح الصفحة الكاملة
          </a>
          <button type="button" class="btn-brand" onclick="closeAllOverlays()">
            <i class="fa-solid fa-check"></i> إغلاق والعودة للمتجر
          </button>
        </div>
      </div>
    </div>
  `;

  closeAllOverlays();
  document.getElementById('overlayBackdrop')?.classList.add('open');
  modal.classList.add('open');
};

function checkPolicyQueryOrHash() {
  const hash = (window.location.hash || '').replace('#', '');
  if (hash.startsWith('policy-')) {
    const key = hash.replace('policy-', '') || 'refund';
    setTimeout(() => openStorePolicyModal(key), 200);
  }
}

