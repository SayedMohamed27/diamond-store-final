#!/usr/bin/env node
// Regenerates sitemap.xml from the live catalog.
// Usage: node tools/build-sitemap.mjs [baseUrl]
// Credentials come from admin-app/config.js (local, not committed) or from
// SUPABASE_URL / SUPABASE_ANON_KEY in the environment.
//
// Also writes the static product pages (p/<id>.html): each one carries its
// title, description, social card and Product JSON-LD in the HTML itself, so
// link previews and crawlers do not depend on JavaScript; a small script tells
// app.js which product to render.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

function readConfig() {
  const fromEnv = {
    url: process.env.SUPABASE_URL || '',
    key: process.env.SUPABASE_ANON_KEY || ''
  };
  if (fromEnv.url && fromEnv.key) return fromEnv;
  const file = path.join(root, 'admin-app', 'config.js');
  if (!fs.existsSync(file)) {
    throw new Error('admin-app/config.js not found and SUPABASE_URL / SUPABASE_ANON_KEY are not set');
  }
  const text = fs.readFileSync(file, 'utf8');
  const url = (text.match(/url:\s*["']([^"']+)["']/) || [])[1];
  const key = (text.match(/anonKey:\s*["']([^"']+)["']/) || [])[1];
  if (!url || !key) throw new Error('could not read url / anonKey from admin-app/config.js');
  return { url, key };
}

const { url: supabaseUrl, key: anonKey } = readConfig();
const base = (process.argv[2] || 'https://diamondstore-eg.com').replace(/\/+$/, '');
const today = new Date().toISOString().slice(0, 10);
const priceValidUntil = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

const headers = { apikey: anonKey, Authorization: `Bearer ${anonKey}` };

async function rest(query) {
  const res = await fetch(`${supabaseUrl}/rest/v1/${query}`, { headers });
  if (!res.ok) throw new Error(`${query} -> ${res.status} ${await res.text()}`);
  return res.json();
}

async function restRpc(fn, body = {}) {
  const res = await fetch(`${supabaseUrl}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`rpc/${fn} -> ${res.status} ${await res.text()}`);
  return res.json();
}

function normalizeDigits(value) {
  return String(value || '')
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0));
}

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

function webpAssetUrl(url) {
  return String(url || '').replace(/(assets\/(?!og-image\.|icons\/)[^"'\s?#]+)\.(?:jpe?g|png)(?=$|[?#])/i, '$1.webp');
}

function absoluteUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return `${base}/assets/og-image.jpg`;
  if (/^https?:\/\//i.test(raw)) return raw;
  return `${base}/${raw.replace(/^\.?\//, '')}`;
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function valueWithUnit(value, unit) {
  const text = String(value || '').trim();
  if (!text) return '';
  if (/[^\d.,\s]/.test(text)) return text;
  return `${text} ${unit}`;
}

const TITLE_MAX = 60;
const TITLE_WARRANTY = ' | ضمان سنة';

function clipWords(text, max) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return (space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s—–\-،,:;.]+$/u, '');
}

// Keyword first, model code kept, no store-name suffix: a title over ~60
// characters is cut in the results page, so every character has to work.
function productSeoTitle(p) {
  const name = normalizeDigits(p.name).replace(/\s+/g, ' ').replace(/موديل(?=[A-Za-z0-9])/g, 'موديل ').trim();
  const code = normalizeDigits(p.model || '').replace(/\s+/g, ' ').trim();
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

function cleanGallery(p) {
  const list = Array.isArray(p.gallery) ? p.gallery : [];
  const urls = list.filter(u => typeof u === 'string' && /^https?:\/\//.test(u));
  const fallback = p.image ? [p.image] : [];
  return [...new Set([...urls, ...fallback])];
}

function clipMetaDescription(text, max = 160) {
  return clipWords(text, max);
}

function productFallbackDescription(p) {
  const name = normalizeDigits(p.name).replace(/\s+/g, ' ').trim();
  const watt = valueWithUnit(p.wattage, 'وات');
  const capacity = valueWithUnit(p.capacity, 'لتر');
  const bits = [];
  if (watt && !/وات/.test(name)) bits.push(`بقدرة ${watt}`);
  if (capacity && !/(لتر|مل)/.test(name)) bits.push(`سعة ${capacity}`);
  const specs = bits.length ? ` ${bits.join(' و')}` : '';
  return `${name}${specs} من سوكاني SOKANY — جهاز أصلي بضمان سنة وشحن لكل محافظات مصر.`;
}

function reviewTagKey(value) {
  return String(value || '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[×xX]/g, 'x')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// Ratings in the products table are seeded defaults (the same 4.5 and 10 for
// almost every row). Structured data may only carry ratings that published
// customer reviews back up, so aggregates come from customer_reviews alone.
function buildReviewAggregates(rows) {
  const map = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || Number(r.rating) <= 0) continue;
    const key = reviewTagKey(r.product_tag);
    if (!key) continue;
    const entry = map.get(key) || { sum: 0, count: 0 };
    entry.sum += Number(r.rating);
    entry.count += 1;
    map.set(key, entry);
  }
  return map;
}

function aggregateForProduct(p, map) {
  let entry = map.get(reviewTagKey(p.name));
  if (!entry && p.model) {
    const modelKey = reviewTagKey(p.model);
    for (const [tag, value] of map) {
      if (modelKey && tag.includes(modelKey)) { entry = value; break; }
    }
  }
  if (!entry || !entry.count) return null;
  return { ratingValue: Math.round((entry.sum / entry.count) * 10) / 10, reviewCount: entry.count };
}

function productMeta(p, aggregate = null) {
  const id = String(p.id);
  const staticUrl = `${base}/p/${encodeURIComponent(id)}.html`;
  const name = normalizeDigits(p.name);
  const price = Number(p.price) || 0;
  const oldPrice = Number(p.old_price) || 0;
  const desc = clipWords(sanitizeDescription(p.short_desc || ''), 200);
  const categoryLabel = p.category_label || '';
  const short = desc || productFallbackDescription(p);
  const warranty = String(p.warranty || '').trim();
  const shipping = String(p.shipping || '').trim();
  const metaDesc = clipMetaDescription([
    `${name} بسعر ${price.toLocaleString('en-US')} ج.م${oldPrice > price ? ` بدل ${oldPrice.toLocaleString('en-US')}` : ''}`,
    short,
    warranty,
    shipping
  ].filter(Boolean).join(' — '));
  const gallery = cleanGallery(p).map(webpAssetUrl);
  const image = absoluteUrl(gallery[0] || p.image);
  const imageAlt = name;
  const specs = [
    p.wattage ? { '@type': 'PropertyValue', 'name': 'القدرة', 'value': String(p.wattage) } : null,
    p.capacity ? { '@type': 'PropertyValue', 'name': 'السعة', 'value': String(p.capacity) } : null,
    warranty ? { '@type': 'PropertyValue', 'name': 'الضمان', 'value': warranty } : null
  ].filter(Boolean);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Product',
        '@id': `${staticUrl}#product`,
        'name': name,
        'description': short,
        'sku': id,
        ...(p.model ? { 'mpn': String(p.model) } : {}),
        'image': gallery.map(absoluteUrl),
        'brand': { '@type': 'Brand', 'name': 'SOKANY' },
        'category': categoryLabel || p.category || '',
        'url': staticUrl,
        ...(specs.length ? { 'additionalProperty': specs } : {}),
        ...(aggregate
          ? { 'aggregateRating': { '@type': 'AggregateRating', 'ratingValue': aggregate.ratingValue, 'reviewCount': aggregate.reviewCount, 'bestRating': 5, 'worstRating': 1 } }
          : {}),
        ...(price > 0
          ? {
              'offers': {
                '@type': 'Offer',
                'url': staticUrl,
                'priceCurrency': 'EGP',
                'price': String(price),
                'availability': p.in_stock === false ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
                'itemCondition': 'https://schema.org/NewCondition',
                'priceValidUntil': priceValidUntil,
                'seller': { '@type': 'Organization', 'name': 'Diamond Store' }
              }
            }
          : {})
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${staticUrl}#breadcrumb`,
        'itemListElement': [
          { '@type': 'ListItem', 'position': 1, 'name': 'الرئيسية', 'item': `${base}/` },
          {
            '@type': 'ListItem',
            'position': 2,
            'name': categoryLabel || 'المنتجات',
            'item': categoryHref(p.category)
          },
          { '@type': 'ListItem', 'position': 3, 'name': name, 'item': staticUrl }
        ]
      }
    ]
  };
  const title = productSeoTitle(p);
  const block = [
    '  <!-- SEO: static product metadata generated by tools/build-sitemap.mjs -->',
    `  <meta name="description" content="${escapeHtml(metaDesc)}" />`,
    '  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />',
    `  <link rel="canonical" id="seoCanonical" href="${escapeHtml(staticUrl)}" />`,
    '  <meta property="og:type" content="product" />',
    '  <meta property="og:site_name" content="Diamond Store" />',
    '  <meta property="og:locale" content="ar_EG" />',
    `  <meta property="og:title" content="${escapeHtml(title)}" />`,
    `  <meta property="og:description" content="${escapeHtml(metaDesc)}" />`,
    `  <meta property="og:url" content="${escapeHtml(staticUrl)}" />`,
    `  <meta property="og:image" content="${escapeHtml(image)}" />`,
    ...(image === `${base}/assets/og-image.jpg`
      ? ['  <meta property="og:image:type" content="image/jpeg" />',
         '  <meta property="og:image:width" content="1200" />',
         '  <meta property="og:image:height" content="630" />']
      : []),
    `  <meta property="og:image:alt" content="${escapeHtml(imageAlt)}" />`,
    '  <meta name="twitter:card" content="summary_large_image" />',
    `  <meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `  <meta name="twitter:description" content="${escapeHtml(metaDesc)}" />`,
    `  <meta name="twitter:image" content="${escapeHtml(image)}" />`,
    `  <meta property="product:price:amount" content="${price}" />`,
    '  <meta property="product:price:currency" content="EGP" />',
    '  <script type="application/ld+json" id="seoStructuredData">',
    JSON.stringify(jsonLd, null, 2),
    '  </script>',
    `  <script>window.__STATIC_PRODUCT_ID__ = ${JSON.stringify(id).replace(/</g, '\\u003c')};</script>`,
    ''
  ].join('\n');
  return { id, staticUrl, title, metaDesc, image, block, updated: (p.updated_at || '').slice(0, 10) || today };
}

const template = fs.readFileSync(path.join(root, 'product.html'), 'utf8');
const headEnd = template.indexOf('  <!-- SEO: description');
const tailStart = template.indexOf('  <link rel="icon"');
if (headEnd < 0 || tailStart < 0 || tailStart <= headEnd) {
  throw new Error('product.html: could not find the SEO head block to replace');
}
const headTemplate = template.slice(0, headEnd);
const tailTemplate = template.slice(tailStart);

const CATEGORY_NAMES = {
  kitchen: 'أجهزة المطبخ',
  home: 'الأجهزة المنزلية',
  care: 'العناية الشخصية'
};
const CATEGORY_ORDER = ['kitchen', 'home', 'care'];

const CATEGORY_META = {
  kitchen: {
    name: 'أجهزة المطبخ',
    title: 'أجهزة المطبخ من سوكاني SOKANY | ضمان سنة وشحن لكل مصر',
    desc: 'خلاطات، كبات، عجانات، قلايات هوائية، ساندوتش ميكر، أفران، ماكينات قهوة، غلايات وعصارات من سوكاني SOKANY في متجر Diamond Store — ضمان سنة وشحن لكل محافظات مصر.',
    intro: 'تشكيلة أجهزة المطبخ من سوكاني SOKANY في متجر Diamond Store: خلاطات وكبات وعجانات وقلايات هوائية وساندوتش ميكر وأفران وماكينات قهوة وغلايات وعصارات. كل الأجهزة أصلية بضمان سنة وشحن لكل محافظات مصر، والأسعار محدثة يوميًا من المتجر.'
  },
  home: {
    name: 'الأجهزة المنزلية',
    title: 'الأجهزة المنزلية من سوكاني SOKANY | ضمان سنة وشحن لكل مصر',
    desc: 'مكاوي بخار سيراميك وعمودية ومكانس كهربائية وأجهزة منزلية من سوكاني SOKANY في متجر Diamond Store — ضمان سنة وشحن لكل محافظات مصر.',
    intro: 'الأجهزة المنزلية من سوكاني SOKANY في متجر Diamond Store: مكاوي بخار سيراميك وعمودية، مكانس كهربائية، وأجهزة منزلية عملية للاستخدام اليومي. جميع المنتجات أصلية بضمان سنة وشحن لكل محافظات مصر.'
  },
  care: {
    name: 'العناية الشخصية',
    title: 'العناية الشخصية من سوكاني SOKANY | ضمان سنة وشحن لكل مصر',
    desc: 'مكاوي شعر سيراميك ومجففات شعر واستايلر وأجهزة العناية الشخصية من سوكاني SOKANY في متجر Diamond Store — ضمان سنة وشحن لكل محافظات مصر.',
    intro: 'أجهزة العناية الشخصية من سوكاني SOKANY في متجر Diamond Store: مكاوي شعر سيراميك، مجففات شعر، استايلر وأجهزة تجميل. منتجات أصلية بضمان سنة وشحن لكل محافظات مصر.'
  }
};

function categoryHref(catId) {
  return CATEGORY_META[catId]
    ? `${base}/c/${catId}.html`
    : `${base}/category.html?cat=${encodeURIComponent(catId || 'all')}`;
}

function productHref(id) {
  return `${base}/p/${encodeURIComponent(String(id))}.html`;
}

function renderStaticProductBody(p, related) {
  const name = normalizeDigits(p.name);
  const gallery = cleanGallery(p).map(webpAssetUrl);
  const img = absoluteUrl(gallery[0] || p.image);
  const price = Number(p.price) || 0;
  const oldPrice = Number(p.old_price) || 0;
  const desc = sanitizeDescription(p.short_desc || '').trim();
  const catId = p.category || '';
  const catName = CATEGORY_NAMES[catId] || p.category_label || 'المنتجات';
  const model = normalizeDigits(p.model || '');
  const features = Array.isArray(p.features)
    ? p.features.filter(f => typeof f === 'string' && f.trim()).slice(0, 6)
    : [];
  const specEntries = p.specs && typeof p.specs === 'object' && !Array.isArray(p.specs)
    ? Object.entries(p.specs).filter(([, v]) => v !== null && v !== undefined && String(v).trim()).slice(0, 8)
    : [];
  const rows = [
    p.wattage ? ['القدرة', normalizeDigits(p.wattage)] : null,
    p.capacity ? ['السعة / الحجم', normalizeDigits(p.capacity)] : null,
    p.warranty ? ['الضمان', p.warranty] : null,
    p.shipping ? ['الشحن', p.shipping] : null,
    ...specEntries
  ].filter(Boolean);
  const paragraphs = desc.split(/\n+/).map(t => t.trim()).filter(t => t.length > 2).slice(0, 4);
  const relatedItems = related.slice(0, 10).map(r =>
    `              <li><a href="${escapeHtml(productHref(r.id))}">${escapeHtml(normalizeDigits(r.name))}</a></li>`).join('\n');
  return [
    '        <article class="pdp-main-card pdp-static-server" itemscope itemtype="https://schema.org/Product">',
    '          <div class="pdp-grid">',
    '            <div class="pdp-gallery-sticky">',
    '              <div class="pdp-main-img-stage is-primary-image">',
    `                <img src="${escapeHtml(img)}" alt="${escapeHtml(name)}" width="600" height="600" decoding="async" fetchpriority="high" />`,
    '              </div>',
    '            </div>',
    '            <div class="pdp-info-col">',
    '              <div class="pdp-badges-top">',
    ...(model ? [`                <span class="sku-tag">موديل: ${escapeHtml(model)}</span>`] : []),
    ...(catId ? [`                <a class="card-badge" href="${escapeHtml(categoryHref(catId))}">${escapeHtml(catName)}</a>`] : []),
    '              </div>',
    `              <h1 class="pdp-title" itemprop="name">${escapeHtml(name)}</h1>`,
    '              <div class="pdp-price-box">',
    '                <div>',
    `                  <div class="pdp-price-current">${price.toLocaleString('en-US')} <small>ج.م</small></div>`,
    ...(oldPrice > price ? [`                  <div class="pdp-price-old">${oldPrice.toLocaleString('en-US')} ج.م</div>`] : []),
    '                </div>',
    '              </div>',
    ...(paragraphs.length
      ? ['              <div class="pdp-static-desc">',
          ...paragraphs.map(t => `                <p itemprop="description">${escapeHtml(t)}</p>`),
          '              </div>']
      : []),
    ...(features.length
      ? ['              <ul class="pdp-static-list">',
          ...features.map(f => `                <li>${escapeHtml(f)}</li>`),
          '              </ul>']
      : []),
    ...(rows.length
      ? ['              <ul class="pdp-static-specs">',
          ...rows.map(([k, v]) => `                <li><strong>${escapeHtml(k)}:</strong> ${escapeHtml(String(v))}</li>`),
          '              </ul>']
      : []),
    ...(catId
      ? [`              <p class="pdp-static-cat-link"><a href="${escapeHtml(categoryHref(catId))}">تصفح كل منتجات ${escapeHtml(catName)}</a></p>`]
      : []),
    '            </div>',
    '          </div>',
    '        </article>',
    ...(relatedItems
      ? ['        <nav class="pdp-static-related" aria-label="منتجات أخرى من نفس القسم">',
          `          <h2>منتجات أخرى من ${escapeHtml(catName)}</h2>`,
          '          <ul>',
          relatedItems,
          '          </ul>',
          '        </nav>']
      : [])
  ].filter(line => line !== '').join('\n').replace(/^\s*\n/gm, '');
}

function renderProductPage(meta, staticBody) {
  let head = headTemplate.replace('<meta charset="UTF-8" />', '<meta charset="UTF-8" />\n  <base href="../" />');
  head = head.replace(/<title id="pdpPageTitle">[^<]*<\/title>/, `<title id="pdpPageTitle">${escapeHtml(meta.title)}</title>`);
  const startMark = '<!-- PDP:STATIC:START -->';
  const endMark = '<!-- PDP:STATIC:END -->';
  const s = tailTemplate.indexOf(startMark);
  const e = tailTemplate.indexOf(endMark);
  if (s < 0 || e < 0 || e <= s) {
    throw new Error('product.html: could not find PDP:STATIC markers around the skeleton');
  }
  const tail = tailTemplate.slice(0, s + startMark.length)
    + '\n' + staticBody + '\n        '
    + tailTemplate.slice(e);
  return head + meta.block
    + tail;
}

function renderAllProductsLinks(list) {
  const byCat = new Map(CATEGORY_ORDER.map(c => [c, []]));
  for (const p of list) {
    if (byCat.has(p.category)) byCat.get(p.category).push(p);
  }
  const groups = CATEGORY_ORDER.filter(c => byCat.get(c).length).map(c => [
    `          <h2>${escapeHtml(CATEGORY_NAMES[c])}</h2>`,
    '          <ul class="seo-all-list">',
    ...byCat.get(c).map(p => `            <li><a href="${escapeHtml(productHref(p.id))}">${escapeHtml(normalizeDigits(p.name))}</a></li>`),
    '          </ul>'
  ].join('\n'));
  return [
    '  <section class="seo-all-products" aria-label="كل منتجات المتجر">',
    '    <div class="container">',
    '      <details>',
    `        <summary>كل منتجات متجر Diamond Store (${list.length} منتجًا)</summary>`,
    '        <nav class="seo-all-products-nav" aria-label="فهرس المنتجات">',
    ...groups,
    '          <h2>أقسام المتجر</h2>',
    '          <ul class="seo-all-list">',
    ...CATEGORY_ORDER.filter(c => byCat.get(c).length).map(c => `            <li><a href="${escapeHtml(categoryHref(c))}">${escapeHtml(CATEGORY_NAMES[c])}</a></li>`),
    '          </ul>',
    '        </nav>',
    '      </details>',
    '    </div>',
    '  </section>'
  ].join('\n');
}

function replaceBetweenMarkers(html, start, end, content, label) {
  const s = html.indexOf(start);
  const e = html.indexOf(end);
  if (s < 0 || e < 0 || e <= s) throw new Error(`could not find markers for ${label}`);
  return html.slice(0, s + start.length) + content + html.slice(e);
}

function renderStaticCategoryCard(p) {
  const name = normalizeDigits(p.name);
  const gallery = cleanGallery(p).map(webpAssetUrl);
  const img = absoluteUrl(gallery[0] || p.image);
  const price = Number(p.price) || 0;
  const oldPrice = Number(p.old_price) || 0;
  const href = escapeHtml(productHref(p.id));
  const discount = oldPrice > price ? Math.round(((oldPrice - price) / oldPrice) * 100) : 0;
  const model = normalizeDigits(p.model || '');
  const specBits = [p.wattage, p.capacity].filter(Boolean).map(normalizeDigits).join(' • ');
  const desc = sanitizeDescription(p.short_desc || '').replace(/\s+/g, ' ').trim();
  return [
    '            <article class="product-card" data-product-id="' + escapeHtml(String(p.id)) + '">',
    '              <div class="card-header-row">',
    `                <span class="card-badge">${escapeHtml(p.category_label || CATEGORY_NAMES[p.category] || 'Diamond Store')}</span>`,
    ...(discount ? [`                <span class="discount-pill">خصم ${discount}%</span>`] : []),
    '              </div>',
    '              <div class="card-image-stage">',
    `                <a href="${href}"><img src="${escapeHtml(img)}" alt="${escapeHtml(name)}" width="400" height="400" loading="lazy" decoding="async" /></a>`,
    '              </div>',
    '              <div class="card-meta-row">',
    ...(model ? [`                <span class="sku-tag">${escapeHtml(model)}</span>`] : []),
    ...(specBits ? [`                <span class="spec-mini">${escapeHtml(specBits)}</span>`] : []),
    '              </div>',
    `              <h3 class="card-title"><a href="${href}">${escapeHtml(name)}</a></h3>`,
    ...(desc ? [`              <p class="card-desc">${escapeHtml(desc.slice(0, 110))}</p>`] : []),
    '              <div class="card-footer-row">',
    '                <div class="price-col">',
    ...(oldPrice > price ? [`                  <span class="price-was">${oldPrice.toLocaleString('en-US')} ج.م</span>`] : []),
    `                  <span class="price-now">${price.toLocaleString('en-US')} <small>ج.م</small></span>`,
    '                </div>',
    '              </div>',
    '            </article>'
  ].join('\n');
}

function buildCategoryPages(products) {
  const template = fs.readFileSync(path.join(root, 'category.html'), 'utf8');
  const outDir = path.join(root, 'c');
  fs.mkdirSync(outDir, { recursive: true });
  const built = [];
  for (const catId of CATEGORY_ORDER) {
    const meta = CATEGORY_META[catId];
    const list = products.filter(p => p.category === catId);
    if (!meta || !list.length) continue;
    const pageUrl = `${base}/c/${catId}.html`;
    const title = meta.title || meta.name;
    let html = template;
    html = html.replace(/(<meta charset="[^"]+"\s*\/?>)/, '$1\n  <base href="../" />');
    html = html.replace(/<title[^>]*>[\s\S]*?<\/title>/, () => `<title>${escapeHtml(title)}</title>`);
    html = html.replace(/(<meta name="description" content=")[^"]*(")/, (m, a, b) => `${a}${escapeHtml(meta.desc)}${b}`);
    html = html.replace(/(<link rel="canonical" href=")[^"]*(")/, (m, a, b) => `${a}${pageUrl}${b}`);
    html = html.replace(/(<meta property="og:url" content=")[^"]*(")/, (m, a, b) => `${a}${pageUrl}${b}`);
    html = html.replace(/(<meta property="og:title" content=")[^"]*(")/, (m, a, b) => `${a}${escapeHtml(title)}${b}`);
    html = html.replace(/(<meta property="og:description" content=")[^"]*(")/, (m, a, b) => `${a}${escapeHtml(meta.desc)}${b}`);
    html = html.replace(/(<meta name="twitter:title" content=")[^"]*(")/, (m, a, b) => `${a}${escapeHtml(title)}${b}`);
    html = html.replace(/(<meta name="twitter:description" content=")[^"]*(")/, (m, a, b) => `${a}${escapeHtml(meta.desc)}${b}`);
    html = html.replace(/\n  <script>\n  \(function \(\) \{\n    var MAP = \{[\s\S]*?\}\)\(\);\n  <\/script>/, '');
    html = html.replace(/\n          <script>if \(window\.__CAT_PRELOAD__\)[^\n]*<\/script>/, '');
    const jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'CollectionPage',
          '@id': `${pageUrl}#page`,
          'name': title,
          'description': meta.desc,
          'url': pageUrl,
          'inLanguage': 'ar',
          'isPartOf': { '@id': `${base}/#website` },
          'mainEntity': {
            '@type': 'ItemList',
            'numberOfItems': list.length,
            'itemListElement': list.map((p, i) => ({
              '@type': 'ListItem',
              'position': i + 1,
              'url': productHref(p.id),
              'name': normalizeDigits(p.name)
            }))
          }
        },
        {
          '@type': 'BreadcrumbList',
          '@id': `${pageUrl}#breadcrumb`,
          'itemListElement': [
            { '@type': 'ListItem', 'position': 1, 'name': 'الرئيسية', 'item': `${base}/` },
            { '@type': 'ListItem', 'position': 2, 'name': meta.name, 'item': pageUrl }
          ]
        }
      ]
    };
    const jsonLdText = JSON.stringify(jsonLd, null, 2).split('\n').map(l => '  ' + l).join('\n');
    html = html.replace(
      /(<script type="application\/ld\+json" id="seoStructuredData">)[\s\S]*?(<\/script>)/,
      (m, a, b) => `${a}\n${jsonLdText}\n  ${b}`
    );
    html = html.replace('<div id="categoryPageRoot">', `<div id="categoryPageRoot" data-cat="${catId}">`);
    html = html.replace(
      '<h1 class="section-title" id="catPageTitle">أقسام المتجر</h1>',
      `<h1 class="section-title" id="catPageTitle">${escapeHtml(meta.name)}</h1>`
    );
    html = html.replace(
      /(<ol class="breadcrumb-list" id="catPageBreadcrumb">)[\s\S]*?(<\/ol>)/,
      (m, a, b) => `${a}\n            <li><a href="/">الرئيسية</a></li>\n            <li class="current">${escapeHtml(meta.name)}</li>\n          ${b}`
    );
    html = html.replace(
      '<p class="cat-page-count" id="catPageCount"></p>',
      `<p class="cat-page-count" id="catPageCount">${list.length} منتج في القسم</p>`
    );
    html = html.replace(
      '<p class="cat-page-intro" id="catPageIntro"></p>',
      `<div class="cat-page-intro" id="catPageIntro"><p>${escapeHtml(meta.intro)}</p></div>`
    );
    const PAGE_SIZE = 36;
    const pageCount = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    const cards = list.map(renderStaticCategoryCard);
    // Full grid stays in the initial HTML for crawlers and no-JS visitors;
    // continuation files serve only their slice, and JS swaps them in place.
    const grid = cards.join('\n');
    const pageSlices = [];
    for (let n = 2; n <= pageCount; n += 1) {
      pageSlices.push(
        `<!-- CAT:PAGE:${n}:START -->\n${cards.slice((n - 1) * PAGE_SIZE, n * PAGE_SIZE).join('\n')}\n<!-- CAT:PAGE:${n}:END -->`
      );
    }
    html = replaceBetweenMarkers(html, '<!-- CAT:STATIC:START -->', '<!-- CAT:STATIC:END -->', '\n' + grid + '\n          ', `c/${catId}.html grid`);
    if (pageSlices.length) {
      html = html.replace(/(<!-- CAT:STATIC:END -->)/, `$1\n${pageSlices.join('\n')}`);
    }
    fs.writeFileSync(path.join(outDir, `${catId}.html`), html);
    for (let n = 2; n <= pageCount; n += 1) {
      let slice = html
        .replace(/<!-- CAT:STATIC:START -->[\s\S]*?<!-- CAT:STATIC:END -->/, `<!-- CAT:STATIC:START -->\n${cards.slice((n - 1) * PAGE_SIZE, n * PAGE_SIZE).join('\n')}\n          <!-- CAT:STATIC:END -->`)
        .replace(/<!-- CAT:PAGE:\d+:START -->[\s\S]*?<!-- CAT:PAGE:\d+:END -->/g, '');
      slice = slice.replace(/(<link rel="canonical" href=")[^"]*(")/, (m, a, b) => `${a}${pageUrl}?page=${n}${b}`);
      slice = slice.replace(/(<meta property="og:url" content=")[^"]*(")/, (m, a, b) => `${a}${pageUrl}?page=${n}${b}`);
      if (/name="robots"/.test(slice)) {
        slice = slice.replace(/(<meta name="robots" content=")[^"]*(")/, (m, a, b) => `${a}noindex,follow${b}`);
      } else {
        slice = slice.replace(/(<meta charset="[^"]+"\s*\/?>)/, `$1\n  <meta name="robots" content="noindex,follow" />`);
      }
      slice = slice.replace(/(<title[^>]*>)([\s\S]*?)(<\/title>)/, (m, a, t, b) => `${a}${escapeHtml(`${meta.name} — الصفحة ${n}`)}${b}`);
      slice = slice.replace(/(<p class="cat-page-count" id="catPageCount">)[^<]*(<\/p>)/, (m, a, b) => `${a}صفحة ${n} من ${pageCount} — ${list.length} منتج في القسم${b}`);
      fs.writeFileSync(path.join(outDir, `${catId}-${n}.html`), slice);
    }
    built.push({ catId, pageUrl, count: list.length, pages: pageCount });
  }
  return built;
}

function injectLinksBlock(file, content) {
  const full = path.join(root, file);
  const html = fs.readFileSync(full, 'utf8');
  const start = '<!-- SEO:LINKS:START -->';
  const end = '<!-- SEO:LINKS:END -->';
  const s = html.indexOf(start);
  const e = html.indexOf(end);
  if (s < 0 || e < 0 || e <= s) throw new Error(`${file}: could not find SEO:LINKS markers`);
  fs.writeFileSync(full, html.slice(0, s + start.length) + '\n' + content + '\n  ' + html.slice(e));
}

const reviewAggregates = buildReviewAggregates(await rest('customer_reviews?select=product_tag,rating&is_active=eq.true'));
const products = (await rest('products?select=id,name,model,category,category_label,wattage,capacity,warranty,shipping,price,old_price,rating,reviews_count,badge,short_desc,image,gallery,fallback_image,specs,features,video_url,in_stock,is_active,updated_at&is_active=eq.true&order=id&limit=2000'))
  .filter(p => p && p.is_active !== false);

const pagesDir = path.join(root, 'p');
fs.mkdirSync(pagesDir, { recursive: true });
const written = new Set();
const metas = [];
const entries = [];
const byCategory = new Map(CATEGORY_ORDER.map(c => [c, []]));
for (const p of products) {
  const meta = productMeta(p, aggregateForProduct(p, reviewAggregates));
  const file = `${encodeURIComponent(meta.id)}.html`;
  if (!/^[A-Za-z0-9._%-]+\.html$/.test(file)) throw new Error(`unsafe product id: ${meta.id}`);
  if (byCategory.has(p.category)) byCategory.get(p.category).push(p);
  entries.push({ p, meta, file });
  metas.push(meta);
}
for (const { p, meta, file } of entries) {
  const related = (byCategory.get(p.category) || []).filter(x => String(x.id) !== String(meta.id));
  fs.writeFileSync(path.join(pagesDir, file), renderProductPage(meta, renderStaticProductBody(p, related)));
  written.add(file);
}
for (const name of fs.readdirSync(pagesDir)) {
  if (name.endsWith('.html') && !written.has(name)) fs.rmSync(path.join(pagesDir, name));
}

function xmlEscape(value) {
  return String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const urls = [];
function addUrl(loc, lastmod, extra = '') {
  urls.push(`  <url>\n    <loc>${xmlEscape(loc)}</loc>\n    <lastmod>${lastmod}</lastmod>${extra}\n  </url>`);
}

addUrl(`${base}/`, today);
addUrl(`${base}/category.html`, today);
const linksBlock = renderAllProductsLinks(products);
injectLinksBlock('index.html', linksBlock);
injectLinksBlock('category.html', linksBlock);
console.log(`static product index: ${products.length} links injected into index.html and category.html`);

const builtCategories = buildCategoryPages(products);
for (const cat of builtCategories) {
  addUrl(
    cat.pageUrl,
    today,
    '\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>'
  );
}
console.log(`static category pages: ${builtCategories.map(c => `c/${c.catId}.html (${c.count})`).join(', ')}`);
for (const page of ['about.html', 'contact.html', 'faq.html', 'returns.html', 'refund.html', 'shipping.html', 'warranty.html', 'privacy.html', 'terms.html']) {
  addUrl(`${base}/${page}`, today);
}
for (const meta of metas) {
  const img = meta.image ? `\n    <image:image><image:loc>${xmlEscape(meta.image)}</image:loc></image:image>` : '';
  addUrl(meta.staticUrl, meta.updated, img);
}

const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
  ...urls,
  '</urlset>',
  ''
].join('\n');

fs.writeFileSync(path.join(root, 'sitemap.xml'), sitemap);
console.log(`sitemap.xml: ${urls.length} URLs (${metas.length} active products, ${written.size} static pages, ${builtCategories.length} category pages)`);

// Static catalog snapshot for the storefront: one file on the CDN instead of
// five shell queries plus a ~740KB product list from Supabase per cold visit.
// store-data.js falls back to live Supabase queries when this file is missing
// or when the admin just saved something in the same browser.
// store_catalog_products() returns active and hidden products (hidden ones carry
// is_active=false so the storefront only surfaces them on a code/name search).
// It never returns stock quantity, so the public catalog cannot leak it.
const [catalogProducts, catalogCategories, catalogHeroSlides, catalogSettings, catalogReviews, catalogSiteContent] = await Promise.all([
  restRpc('store_catalog_products'),
  rest('categories?select=*&is_active=eq.true&order=sort_order.asc'),
  rest('hero_slides?select=*&is_active=eq.true&order=sort_order.asc'),
  rest('store_settings?select=data&id=eq.default'),
  rest('customer_reviews?select=*&is_active=eq.true&order=sort_order.asc'),
  rest('site_content?select=key,value')
]);
const heroProductIds = [...new Set((Array.isArray(catalogHeroSlides) ? catalogHeroSlides : [])
  .map(slide => slide && (slide.product_id || slide.model))
  .filter(Boolean)
  .map(String))];
const heroSpecRows = heroProductIds.length
  ? await rest(`products?select=id,specs&id=in.(${heroProductIds.map(encodeURIComponent).join(',')})`)
  : [];
const heroSpecs = {};
for (const row of Array.isArray(heroSpecRows) ? heroSpecRows : []) {
  if (row && row.id && row.specs && typeof row.specs === 'object') heroSpecs[row.id] = row.specs;
}
const detailById = new Map(products.map(p => [p.id, p]));
const detailKeys = ['specs', 'features', 'gallery', 'fallback_image', 'video_url', 'badge'];
const enrichedCatalogProducts = catalogProducts.filter(p => p && p.id).map(cp => {
  const d = detailById.get(cp.id);
  if (!d) return cp;
  const extra = {};
  for (const k of detailKeys) extra[k] = d[k] ?? null;
  return { ...cp, ...extra };
});
const catalog = {
  source: 'supabase',
  generatedAt: new Date().toISOString(),
  products: enrichedCatalogProducts,
  heroSpecs,
  shell: {
    categories: catalogCategories,
    heroSlides: catalogHeroSlides,
    settingsRow: Array.isArray(catalogSettings) ? (catalogSettings[0] || null) : null,
    reviews: catalogReviews,
    siteContent: catalogSiteContent
  }
};
const dataDir = path.join(root, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const catalogJson = JSON.stringify(catalog);
fs.writeFileSync(path.join(dataDir, 'catalog.json'), catalogJson);
console.log(`data/catalog.json: ${catalog.products.length} products, ${(Buffer.byteLength(catalogJson) / 1024).toFixed(0)} KB`);

// Card-only snapshot for the homepage: detail blobs (specs, features, gallery,
// short_desc) are fetched per product on demand for quick view and compare.
const LITE_PRODUCT_DROP = new Set(['short_desc', 'gallery', 'features', 'specs', 'updated_at']);
const catalogLite = {
  ...catalog,
  lite: true,
  products: catalog.products.map(p => {
    const out = {};
    for (const k of Object.keys(p)) if (!LITE_PRODUCT_DROP.has(k)) out[k] = p[k];
    return out;
  })
};
const catalogLiteJson = JSON.stringify(catalogLite);
fs.writeFileSync(path.join(dataDir, 'catalog-lite.json'), catalogLiteJson);
console.log(`data/catalog-lite.json: ${catalogLite.products.length} products, ${(Buffer.byteLength(catalogLiteJson) / 1024).toFixed(0)} KB`);
