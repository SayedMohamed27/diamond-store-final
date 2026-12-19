#!/usr/bin/env node
// Regenerates sitemap.xml from the live catalog.
// Usage: node tools/build-sitemap.mjs [baseUrl]
// Credentials come from admin-app/config.js (local, not committed) or from
// SUPABASE_URL / SUPABASE_ANON_KEY in the environment.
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
const base = (process.argv[2] || 'https://sayedmohamed27.github.io/diamond-store-final').replace(/\/+$/, '');
const today = new Date().toISOString().slice(0, 10);

const headers = { apikey: anonKey, Authorization: `Bearer ${anonKey}` };

async function rest(query) {
  const res = await fetch(`${supabaseUrl}/rest/v1/${query}`, { headers });
  if (!res.ok) throw new Error(`${query} -> ${res.status} ${await res.text()}`);
  return res.json();
}

const escapeXml = value => String(value || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

function entry(loc, priority, changefreq, image) {
  return [
    '  <url>',
    `    <loc>${escapeXml(loc)}</loc>`,
    `    <lastmod>${today}</lastmod>`,
    `    <changefreq>${changefreq}</changefreq>`,
    `    <priority>${priority}</priority>`,
    image ? `    <image:image><image:loc>${escapeXml(image)}</image:loc></image:image>` : '',
    '  </url>'
  ].filter(Boolean).join('\n');
}

const products = await rest('products?select=id,is_active,sort_order&order=sort_order.asc');
const categories = await rest('categories?select=id,name,sort_order&order=sort_order.asc').catch(() => []);
const liveProducts = products.filter(p => p && p.id && p.is_active !== false);

const urls = [
  entry(`${base}/`, '1.0', 'daily', `${base}/assets/og-image.jpg`),
  entry(`${base}/category.html`, '0.9', 'daily'),
  ...categories.filter(c => c && c.id && c.id !== 'contact').map(c => entry(`${base}/category.html?cat=${encodeURIComponent(c.id)}`, '0.9', 'daily')),
  ...liveProducts.map(p => entry(`${base}/product.html?id=${encodeURIComponent(p.id)}`, '0.7', 'weekly')),
  ...['returns', 'shipping', 'warranty', 'privacy', 'terms'].map(page => entry(`${base}/${page}.html`, '0.4', 'monthly'))
];

const xml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
  ...urls,
  '</urlset>',
  ''
].join('\n');

const out = path.join(root, 'sitemap.xml');
fs.writeFileSync(out, xml, 'utf8');
console.log(`sitemap.xml written: ${urls.length} urls (${liveProducts.length} products, ${categories.length} categories) -> ${out}`);
