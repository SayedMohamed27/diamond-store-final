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

function productSeoTitle(p) {
  const name = normalizeDigits(p.name).trim();
  const bits = [];
  const watt = valueWithUnit(p.wattage, 'وات');
  const capacity = valueWithUnit(p.capacity, 'لتر');
  if (watt && !/وات/.test(name)) bits.push(watt);
  if (capacity && !/(لتر|مل)/.test(name)) bits.push(capacity);
  const head = bits.length ? `${name} — ${bits.join(' • ')}` : name;
  return `${head} | ضمان سنة | Diamond Store`;
}

function cleanGallery(p) {
  const list = Array.isArray(p.gallery) ? p.gallery : [];
  const urls = list.filter(u => typeof u === 'string' && /^https?:\/\//.test(u));
  const fallback = p.image ? [p.image] : [];
  return [...new Set([...urls, ...fallback])];
}

function clipMetaDescription(text, max = 160) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  const base = (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s—–\-،,:;.]+$/u, '');
  return base + '…';
}

function productMeta(p) {
  const id = String(p.id);
  const staticUrl = `${base}/p/${encodeURIComponent(id)}.html`;
  const name = normalizeDigits(p.name);
  const price = Number(p.price) || 0;
  const oldPrice = Number(p.old_price) || 0;
  const desc = sanitizeDescription(p.short_desc || '').slice(0, 200);
  const categoryLabel = p.category_label || '';
  const short = desc || `${categoryLabel ? categoryLabel + ' — ' : ''}جهاز سوكاني SOKANY بمواصفات كاملة وضمان سنة من شركة المغربي.`;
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
  const rating = Number(p.rating) || 0;
  const reviews = Number(p.reviews_count) || 0;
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
        ...(reviews > 0 && rating > 0
          ? { 'aggregateRating': { '@type': 'AggregateRating', 'ratingValue': rating, 'reviewCount': reviews } }
          : {}),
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
            'item': `${base}/category.html?cat=${encodeURIComponent(p.category || 'all')}`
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

function renderProductPage(meta) {
  let head = headTemplate.replace('<meta charset="UTF-8" />', '<meta charset="UTF-8" />\n  <base href="../" />');
  head = head.replace(/<title id="pdpPageTitle">[^<]*<\/title>/, `<title id="pdpPageTitle">${escapeHtml(meta.title)}</title>`);
  return head + meta.block
    + tailTemplate;
}

const products = (await rest('products?select=id,name,model,category,category_label,wattage,capacity,warranty,shipping,price,old_price,rating,reviews_count,badge,short_desc,image,gallery,fallback_image,specs,features,video_url,in_stock,is_active,updated_at&is_active=eq.true&order=id&limit=2000'))
  .filter(p => p && p.is_active !== false);

const pagesDir = path.join(root, 'p');
fs.mkdirSync(pagesDir, { recursive: true });
const written = new Set();
const metas = [];
for (const p of products) {
  const meta = productMeta(p);
  const file = `${encodeURIComponent(meta.id)}.html`;
  if (!/^[A-Za-z0-9._%-]+\.html$/.test(file)) throw new Error(`unsafe product id: ${meta.id}`);
  fs.writeFileSync(path.join(pagesDir, file), renderProductPage(meta));
  written.add(file);
  metas.push(meta);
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
for (const cat of ['kitchen', 'home', 'care']) {
  addUrl(
    `${base}/category.html?cat=${cat}`,
    today,
    '\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>'
  );
}
for (const page of ['returns.html', 'refund.html', 'shipping.html', 'warranty.html', 'privacy.html', 'terms.html']) {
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
console.log(`sitemap.xml: ${urls.length} URLs (${metas.length} active products, ${written.size} static pages)`);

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
