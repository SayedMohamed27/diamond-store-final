import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");

const legalPages = ["returns.html", "refund.html", "shipping.html", "warranty.html", "privacy.html", "terms.html"];
const pages = ["index.html", "category.html", "product.html", "login.html", "admin-app/index.html", ...legalPages];
const scripts = ["app.js", "store-data.js", "products.js", "login.js", "admin-app/app.js", "admin-app/analytics.js"];
const styles = ["styles.css", "legal.css", "login.css", "admin-app/styles.css"];

for (const page of pages) {
  test(`${page}: every local asset reference exists`, () => {
    const html = read(page);
    const base = dirname(page);
    const missing = [];
    for (const [, ref] of html.matchAll(/(?:src|href)="([^"#]+)"/g)) {
      if (/^(?:https?:)?\/\//.test(ref) || /^(?:data|mailto|tel|javascript):/.test(ref)) continue;
      const file = ref.split("?")[0];
      if (!existsSync(join(root, base, file)) && !existsSync(join(root, file))) missing.push(ref);
    }
    assert.deepEqual(missing, []);
  });

  test(`${page}: declares a viewport meta tag`, () => {
    assert.match(read(page), /<meta[^>]+name="viewport"/i);
  });
}

for (const file of scripts) {
  test(`${file}: parses without syntax errors`, () => {
    assert.doesNotThrow(() => new vm.Script(read(file), { filename: file }));
  });
}

for (const file of styles) {
  test(`${file}: braces are balanced`, () => {
    const css = read(file);
    const open = (css.match(/\{/g) || []).length;
    const close = (css.match(/\}/g) || []).length;
    assert.equal(open, close, `${open} opening vs ${close} closing braces`);
  });
}

test("styles.css: catalog card price keeps its compact size instead of the global 1.55rem price", () => {
  const css = read("styles.css");
  assert.match(
    css,
    /\.products-grid \.price-now \{[^}]*font-size:[^;}]*!important/,
    "the grid price must win over the global .price-now !important rule"
  );
  assert.match(
    css,
    /\.products-grid \.card-footer-row \{[^}]*flex-direction: column/,
    "price and the two card buttons must stack so neither overflows the card"
  );
});

test("index.html: featured grid and cart trigger are present for the purchase journey", () => {
  const html = read("index.html");
  assert.match(html, /id="productsGrid"/);
  assert.match(html, /id="cartTriggerBtn"/);
});

test("admin-app/index.html: invoices tab and new-invoice action are present", () => {
  const html = read("admin-app/index.html");
  assert.match(html, /data-tab="invoices"/);
  assert.match(html, /id="btnNewInvoice"/);
});

function storeDataApi() {
  const storage = { getItem: () => null, setItem() {}, removeItem() {} };
  const ctx = {
    console,
    setTimeout,
    clearTimeout,
    document: { addEventListener() {} },
    sessionStorage: storage,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("store-data.js"), ctx, { filename: "store-data.js" });
  return ctx.DiamondStoreData;
}

const heroProduct = (over = {}) => ({
  id: "SK-10113",
  name: "قلاية هوائية سوكاني ديجيتال 10 لتر",
  model: "SK-10113",
  wattage: "2000 وات",
  capacity: "10 لتر",
  price: 5100,
  image: "assets/products/airfryer.jpg",
  shortDesc: "قلاية هوائية بسعة 10 لتر\nسطر تاني",
  category: "kitchen",
  ...over,
});

test("hero slider: a linked slide shows the live product name, price, model, power, capacity and photo", () => {
  const { mergeHeroSlides } = storeDataApi();
  const slides = [{ id: "hero-01", title: "اسم قديم", price: "1,000 ج.م", model: "OLD", image: "old.jpg", productId: "SK-10113" }];
  const [merged] = mergeHeroSlides(slides, [heroProduct()]);
  assert.equal(merged.title, "قلاية هوائية سوكاني ديجيتال 10 لتر");
  assert.equal(merged.price, "5,100 ج.م");
  assert.equal(merged.model, "SK-10113");
  assert.equal(merged.power, "2000 وات");
  assert.equal(merged.capacity, "10 لتر");
  assert.equal(merged.image, "assets/products/airfryer.jpg");
  assert.equal(merged.subtitle, "قلاية هوائية بسعة 10 لتر");
  assert.equal(merged.categoryId, "kitchen");
});

test("hero slider: editing the product changes the slide without re-saving the slide", () => {
  const { mergeHeroSlides } = storeDataApi();
  const slides = [{ id: "hero-01", title: "x", price: "0", productId: "SK-10113" }];
  const [before] = mergeHeroSlides(slides, [heroProduct()]);
  const [after] = mergeHeroSlides(slides, [heroProduct({ name: "اسم محدَّث", price: 4750, wattage: "1800 وات", image: "new.jpg" })]);
  assert.notEqual(before.price, after.price);
  assert.equal(after.title, "اسم محدَّث");
  assert.equal(after.price, "4,750 ج.م");
  assert.equal(after.power, "1800 وات");
  assert.equal(after.image, "new.jpg");
});

test("hero slider: a slide whose product is gone or switched off is dropped, unlinked slides stay", () => {
  const { mergeHeroSlides } = storeDataApi();
  const slides = [
    { id: "hero-01", title: "مرتبطة", productId: "SK-10113" },
    { id: "hero-02", title: "مرتبطة بمنتج متوقف", productId: "SK-99999" },
    { id: "hero-03", title: "حرة" },
  ];
  const merged = mergeHeroSlides(slides, [heroProduct()]);
  assert.deepEqual(merged.map((s) => s.id), ["hero-01", "hero-03"]);
  assert.equal(merged[1].title, "حرة");
});

test("hero slider: slides link to the catalog product even when id case differs or only the model matches", () => {
  const { mergeHeroSlides } = storeDataApi();
  const slides = [
    { id: "hero-01", title: "قديم", productId: "SK-10113" },
    { id: "hero-02", title: "قديم", productId: "sk-10113" },
    { id: "hero-03", title: "قديم", model: "sk-10113" },
  ];
  const merged = mergeHeroSlides(slides, [heroProduct({ id: "sk-10113" })]);
  assert.equal(merged.length, 3);
  merged.forEach((s) => {
    assert.equal(s.productId, "sk-10113");
    assert.equal(s.title, "قلاية هوائية سوكاني ديجيتال 10 لتر");
    assert.equal(s.price, "5,100 ج.م");
  });
});

test("hero slider: an empty catalog keeps the last known slides instead of blanking the hero", () => {
  const { mergeHeroSlides } = storeDataApi();
  const slides = [{ id: "hero-01", title: "آخر نسخة", productId: "SK-10113" }];
  assert.deepEqual(mergeHeroSlides(slides, []).map((s) => s.title), ["آخر نسخة"]);
});

test("hero slider: the admin-picked technical fields ride along with the slide", () => {
  const { mergeHeroSlides } = storeDataApi();
  const slides = [{ id: "hero-01", title: "x", productId: "SK-10113" }];
  const settings = { heroPartFields: { "hero-01": ["الملحقات", "القدرة الكهربائية", "السعة"] } };
  const [merged] = mergeHeroSlides(slides, [heroProduct()], settings);
  assert.equal(merged.partFields.join("|"), "الملحقات|القدرة الكهربائية|السعة");
  const [unpicked] = mergeHeroSlides(slides, [heroProduct()], { heroPartFields: {} });
  assert.equal(unpicked.partFields, undefined);
  const [capped] = mergeHeroSlides(slides, [heroProduct()], { heroPartFields: { "hero-01": ["a", "b", "c", "d", "e"] } });
  assert.equal(capped.partFields.length, 4);
});

test("hero arrows: picked fields drive the arrows in the chosen order", () => {
  const api = appApi();
  const product = {
    model: "SK-11022",
    specs: {
      "القدرة الكهربائية": "2400 وات",
      "السعة": "300 مل",
      "نظام التشغيل": "ديجيتال باللمس",
      "الملحقات": "كوب قياس + قاعدة",
      "الخامة": "ستانلس ستيل"
    }
  };
  const picked = api.getHotspotsForAppliance("steamer", {}, product, ["الملحقات", "الخامة"]);
  // The hero always keeps four arrows: the picked ones come first, in order,
  // and the rest of the technical table fills the remaining places.
  assert.equal(picked.length, 4);
  assert.equal(picked.slice(0, 2).map((h) => h.label).join("|"), "الملحقات|الخامة");
  assert.equal(picked.slice(0, 2).map((h) => h.val).join("|"), "كوب قياس + قاعدة|ستانلس ستيل");
  assert.equal(picked.map((h) => h.pos).join("|"), "top-right|mid-left|bottom-right|bottom-left");
  assert.equal(new Set(picked.map((h) => h.val)).size, 4);
  const auto = api.getHotspotsForAppliance("steamer", {}, product, []);
  assert.equal(auto.length, 4);
  assert.equal(auto[0].label, "القدرة");
});

test("hero arrows: a picked field whose table label differs still draws", () => {
  const api = appApi();
  const product = {
    model: "SK-10113",
    specs: { "القدرة الكهربائية": "2000 وات", "عدد القطع": "2 سخان", "الضمان": "سنة" }
  };
  const picked = api.getHotspotsForAppliance("airfryer", {}, product, ["القدرة", "الملحقات", "الضمان"]);
  assert.equal(picked.map((h) => h.label).join("|"), "القدرة|الملحقات|الضمان");
  assert.equal(picked.map((h) => h.val).join("|"), "2000 وات|2 سخان|سنة");
});

test("admin hero editor: the parts picker and its settings save exist", () => {
  const html = read("admin-app/index.html");
  const app = read("admin-app/app.js");
  assert.match(html, /id="hsPartsPicker"/);
  assert.match(app, /function renderHeroPartsPicker/);
  assert.match(app, /heroPartFields/);
  assert.match(app, /from\("store_settings"\)\s*\.upsert\(\{ id: "default", data: nextSettings \}\)/);
  // ticked boxes save on the spot, not only with the slide's save button
  assert.match(app, /hsPartsPicker"?\)\?\.addEventListener\("change", async/);
  assert.match(app, /await saveHeroPartsFields\(slideId, picked\)/);
});

test("admin-app/app.js: saving a product pushes the new values to its hero slides", () => {
  const app = read("admin-app/app.js");
  assert.match(app, /function syncHeroSlidesForProduct/);
  assert.match(app, /await syncHeroSlidesForProduct\(payload\)/);
  assert.match(app, /from\("hero_slides"\)\.update\(patch\)\.eq\("product_id"/);
});

function appApi() {
  const noop = () => {};
  const storage = { getItem: () => null, setItem: noop, removeItem: noop };
  const el = () => ({ classList: { add: noop, remove: noop, toggle: noop, contains: () => false }, style: {}, addEventListener: noop, querySelectorAll: () => [], setAttribute: noop, appendChild: noop, textContent: "" });
  const ctx = {
    console, Promise,
    setTimeout: noop, clearTimeout: noop, setInterval: noop, clearInterval: noop,
    fetch: () => Promise.reject(new Error("offline")),
    localStorage: storage, sessionStorage: storage,
    navigator: { language: "ar" }, location: { hash: "", search: "", href: "" },
    matchMedia: () => ({ matches: false, addEventListener: noop }),
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    requestAnimationFrame: noop, cancelAnimationFrame: noop, addEventListener: noop
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, body: el(), head: el(), createElement: el, documentElement: el };
  vm.createContext(ctx);
  vm.runInContext(read("app.js"), ctx, { filename: "app.js" });
  return ctx;
}

test("hero parts come from the product description instead of a fixed script", () => {
  const api = appApi();
  const product = {
    model: "SK-10113", wattage: "2000", capacity: "10 لتر",
    shortDesc: "قلاية هوائية سوكاني SK-10113 ديجيتال بسعة 10 لتر وقدرة 2000 وات.\nميزة السخانين بتخلي التسوية أسرع ومتساوية.\nشاشة ديجيتال باللمس فيها برامج جاهزة."
  };
  const parts = api.buildProductParts(product, {}, 3);
  assert.ok(parts.some((p) => p.text.includes("السخانين")), "description clause is not used");
  const hotspots = api.getHotspotsForAppliance("airfryer", {}, product);
  assert.equal(hotspots.length, 4);
  assert.ok(hotspots.some((h) => h.val.includes("السخانين")));
  assert.ok(hotspots.some((h) => h.val.includes("شاشة ديجيتال")));
});

test("a one-line product description still drives the parts and the type library never contradicts it", () => {
  const api = appApi();
  const product = {
    model: "KJ-852", wattage: "1400", capacity: "3 ألواح",
    shortDesc: "قدرة عالية 1400 وات لتسخين فائق السرعة مع 3 ألواح قابلة للفك وإمكانية فتح الجهاز 180 درجة كشواية مسطحة.",
    features: [
      "3 ألواح قابلة للتبديل (وافل – جريل – ساندوتش) بضغطة زر",
      "مقبض عازل للحرارة مع قفل أمان محكم"
    ],
    specs: { "الخامة": "ستانلس ستيل + تيفال غير لاصق" }
  };
  const parts = api.buildProductParts(product, {}, 3);
  assert.ok(parts.some((p) => p.text.includes("ألواح")), "one-line description gave no parts");
  const hotspots = api.getHotspotsForAppliance("sandwich", {}, product);
  assert.equal(hotspots.length, 4);
  const text = [parts, hotspots].flat().map((p) => `${p.label || ""} ${p.text || ""} ${p.val || ""}`).join(" | ");
  assert.ok(!/7 غيارات|7 أطقم/.test(text), "type-library copy contradicts the product: " + text);
  assert.ok(hotspots.some((h) => /ألواح|مقبض/.test(h.val)), "features are not used: " + text);
});

test("hero arrows follow the technical table: power, capacity, control, accessories", () => {
  const api = appApi();
  const product = {
    model: "SK-11022", shortDesc: "مكواة بخار سوكاني بقدرة عالية.",
    specs: {
      "الموديل": "SK-11022",
      "القدرة الكهربائية": "2400 وات",
      "السعة": "300 مل",
      "نظام التشغيل": "ديجيتال باللمس",
      "الملحقات": "كوب قياس + قاعدة",
      "الضمان": "سنتان"
    }
  };
  const hotspots = api.getHotspotsForAppliance("steamer", {}, product);
  assert.equal(hotspots.length, 4);
  assert.equal(hotspots.map((h) => h.label).join("|"), "القدرة|السعة|نظام التشغيل|الملحقات");
  assert.equal(hotspots.map((h) => h.val).join("|"), "2400 وات|300 مل|ديجيتال باللمس|كوب قياس + قاعدة");
  assert.equal(hotspots.map((h) => h.pos).join("|"), "top-right|mid-left|bottom-right|bottom-left");
  assert.ok(!hotspots.some((h) => /SK-11022|سنتان/.test(h.val)), "model and warranty must not take an arrow");
});

function productsApi() {
  const noop = () => {};
  const ctx = {
    console, setTimeout, clearTimeout,
    location: { href: "", pathname: "/" },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener: noop,
  };
  ctx.window = ctx;
  ctx.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, body: { appendChild() {}, classList: { add() {}, remove() {} } }, createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, setAttribute() {} }) };
  vm.createContext(ctx);
  vm.runInContext(read("products.js"), ctx, { filename: "products.js" });
  return ctx;
}

test("product descriptions lose links, broken placeholders and emoji before display", () => {
  const api = productsApi();
  const out = api.formatDescription("شوف https://x.com/y ???? سعر www.abc.com/z كلام(لصق)😀\n\nفقرة تانية");
  assert.ok(!/https?:|www\.|abc\.com/.test(out), "link survived: " + out);
  assert.ok(!/\?|�|😀/.test(out), "broken placeholder or emoji survived: " + out);
  assert.ok(out.includes("كلام (لصق)"), "glued words were not spaced: " + out);
  assert.ok(out.includes("<br><br>فقرة تانية"), "paragraph break was lost: " + out);
  assert.equal(api.formatDescription(null), "");
});

test("clean gallery urls carry the rebuild version and listed originals map to their cleaned file", async () => {
  const host = "https://x.supabase.co";
  const base = "/storage/v1/object/public/product-media/";
  const clean = host + base + "clean-gallery/abc123.webp";
  const original = host + base + "uploads/abc123.jpg";
  const other = host + base + "uploads/zzz.jpg";
  const rebuilt = host + base + "clean-gallery/9f2c1a7b3d4e5f60.webp";
  const storage = { getItem: () => null, setItem() {}, removeItem() {} };
  const ctx = {
    console,
    setTimeout,
    clearTimeout,
    document: { addEventListener() {} },
    sessionStorage: storage,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    GALLERY_CLEAN_MAP: "uploads/abc123.jpg=9f2c1a7b3d4e5f60",
    GALLERY_DUPLICATE_MAP: "9f2c1a7b3d4e5f60=abc123",
    getStoreProducts: () => [{ id: "TEST-1", gallery: [original, rebuilt, clean, other] }],
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("store-data.js"), ctx, { filename: "store-data.js" });
  const version = read("store-data.js").match(/CLEAN_GALLERY_VERSION = '([^']+)'/)[1];
  const { products } = await ctx.DiamondStoreData.loadCatalog({ skipCache: true });
  assert.deepEqual([...products[0].gallery], [clean + "?v=" + version, other]);
});

test("the built-in catalog is gone: no database data and empty storage means no products", () => {
  const ctx = { console };
  ctx.window = ctx;
  ctx.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  vm.createContext(ctx);
  vm.runInContext(read("products.js"), ctx, { filename: "products.js" });
  assert.equal(typeof ctx.DEFAULT_PRODUCTS, "undefined", "the bundled DEFAULT_PRODUCTS array is back");
  const local = ctx.getStoreProducts();
  assert.ok(Array.isArray(local) && local.length === 0, "a local product catalog resurfaced");
});

test("the admin dashboard never bulk-writes stock quantities", () => {
  const src = read("admin-app/app.js");
  assert.ok(!/stock_qty: AVAILABLE_STOCK_QTY/.test(src), "stock normalization write is back");
  assert.ok(!/btnSetStockTwo/.test(src), "bulk stock-two button handler is back");
  assert.ok(!read("admin-app/index.html").includes("btnSetStockTwo"), "bulk stock-two button is back in the markup");
});

for (const page of legalPages) {
  test(`${page}: has canonical link, h1 and table-of-contents links that resolve to sections`, () => {
    const html = read(page);
    assert.match(html, /<link rel="canonical" href="https:\/\/sayedmohamed27\.github\.io\/diamond-store-final\/[a-z]+\.html"/);
    assert.match(html, /<h1>[^<]+<\/h1>/);
    const tocStart = html.indexOf('class="legal-toc"');
    const toc = html.slice(tocStart, html.indexOf("</aside>", tocStart));
    assert.ok(tocStart > 0, `${page}: missing table of contents`);
    const links = [...toc.matchAll(/href="#([^"]+)"/g)].map(m => m[1]);
    assert.ok(links.length >= 5, `${page}: expected at least 5 toc links, got ${links.length}`);
    for (const id of links) {
      assert.ok(html.includes(`id="${id}"`), `${page}: toc link #${id} has no matching section`);
    }
    assert.match(html, /legal\.css\?v=/);
  });
}

test("main pages link their footer and top bar to the legal pages", () => {
  for (const page of ["index.html", "category.html", "product.html", "login.html", "404.html"]) {
    const html = read(page);
    for (const target of legalPages) {
      assert.ok(html.includes(`href="${target}"`), `${page}: missing footer link to ${target}`);
    }
    assert.ok(!html.includes("openStorePolicyModal('refund')"), `${page}: top bar still opens the refund modal`);
  }
});

test("every legal page links to the refund policy from its footer", () => {
  for (const page of legalPages) {
    const html = read(page);
    const footer = html.slice(html.lastIndexOf("<footer"));
    assert.ok(footer.includes('href="refund.html"'), `${page}: footer missing link to refund.html`);
  }
});

test("shipping covers all 27 Egyptian governorates consistently", () => {
  const govs = ["القاهرة", "الجيزة", "الإسكندرية", "القليوبية", "الدقهلية", "الشرقية", "الغربية", "المنوفية", "البحيرة", "كفر الشيخ", "دمياط", "بورسعيد", "الإسماعيلية", "السويس", "الفيوم", "بني سويف", "المنيا", "أسيوط", "سوهاج", "قنا", "الأقصر", "أسوان", "البحر الأحمر", "مطروح", "الوادي الجديد", "شمال سيناء", "جنوب سيناء"];
  const index = read("index.html");
  const ordGov = index.slice(index.indexOf('id="ordGov"'), index.indexOf("</select>", index.indexOf('id="ordGov"')));
  const shipping = read("shipping.html");
  const app = read("app.js");
  const products = read("products.js");
  const admin = read("admin-app/app.js");
  for (const gov of govs) {
    assert.ok(ordGov.includes(`value="${gov}"`), `index.html checkout: missing governorate ${gov}`);
    assert.ok(shipping.includes(`>${gov}<`), `shipping.html: missing governorate ${gov}`);
    for (const [name, src] of [["app.js", app], ["products.js", products], ["admin-app/app.js", admin]]) {
      assert.ok(new RegExp(`["']${gov}["']\\s*:\\s*\\d+`).test(src), `${name}: missing shipping fee for ${gov}`);
    }
  }
});

test("service worker precaches the legal pages and legal.css", () => {
  const sw = read("sw.js");
  for (const file of [...legalPages, "legal.css"]) {
    assert.ok(sw.includes(`./${file}`), `sw.js: ${file} missing from SHELL`);
  }
});

test("login.html: has sign-in, sign-up, password recovery and account views", () => {
  const html = read("login.html");
  for (const id of [
    "loginForm", "signupForm", "forgotForm", "resetForm", "accountView",
    "loginEmail", "loginPassword", "signupName", "signupEmail", "signupPassword",
    "signupConfirm", "forgotEmail", "resetPassword", "logoutButton"
  ]) {
    assert.ok(html.includes(`id="${id}"`), `login.html: missing #${id}`);
  }
  assert.match(html, /name="robots" content="noindex, nofollow"/);
  assert.match(html, /src="vendor\/supabase\.min\.js"/);
  assert.match(html, /src="login\.js/);
  assert.match(html, /href="login\.css/);
  assert.match(html, /href="terms\.html"/);
  assert.match(html, /href="privacy\.html"/);
  assert.match(read("login.css"), /\[hidden\]\s*\{\s*display:\s*none\s*!important/, "login.css must hide inactive views");
});

test("storefront pages link to the login page", () => {
  for (const page of ["index.html", "category.html", "product.html", ...legalPages]) {
    const html = read(page);
    assert.ok(html.includes('href="login.html"'), `${page}: missing link to login.html`);
  }
});

test("service worker precaches the login page assets", () => {
  const sw = read("sw.js");
  for (const file of ["login.html", "login.css", "login.js"]) {
    assert.ok(sw.includes(`./${file}`), `sw.js: ${file} missing from SHELL`);
  }
});

test("login.js: redirect helper only allows same-site paths and errors are translated", () => {
  const sandbox = {
    window: { location: { search: "", origin: "https://example.test", pathname: "/login.html" } },
    document: { readyState: "loading", addEventListener() {} },
    URLSearchParams
  };
  vm.runInNewContext(read("login.js"), sandbox, { filename: "login.js" });
  const api = sandbox.window.DiamondAuth;
  assert.ok(api, "login.js did not expose DiamondAuth");
  assert.equal(api.sanitizeNext("product.html?id=1"), "product.html?id=1");
  assert.equal(api.sanitizeNext("index.html#catalogSection"), "index.html#catalogSection");
  for (const bad of ["https://evil.example", "//evil.example", "javascript:alert(1)", "login.html", "\\evil"]) {
    assert.equal(api.sanitizeNext(bad), "", `should reject ${bad}`);
  }
  assert.match(api.translateError({ code: "invalid_credentials" }), /البريد الإلكتروني أو كلمة المرور/);
  assert.match(api.translateError(new Error("Failed to fetch")), /تعذر الاتصال/);
  assert.equal(api.isValidEmail("name@example.com"), true);
  assert.equal(api.isValidEmail("not-an-email"), false);
  const code = read("login.js").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(!/service_role/i.test(code), "login.js must never reference service_role in code");
});

test("every service center card has a phone link and a WhatsApp button", () => {
  const html = read("index.html");
  const cards = html.match(/<article class="service-center-card[\s\S]*?<\/article>/g) || [];
  assert.ok(cards.length >= 5, `expected at least 5 service center cards, got ${cards.length}`);
  for (const card of cards) {
    const name = (card.match(/<h3 class="sc-name">[\s\S]*?<\/svg>\s*([^<]+)<\/h3>/) || [])[1] || "unknown";
    assert.ok(/class="sc-phone"/.test(card), `${name}: missing phone link`);
    assert.match(card, /class="sc-wa" href="https:\/\/wa\.me\/20\d+"/, `${name}: missing WhatsApp button`);
  }
});

test("footer social row shows WhatsApp, Facebook, Instagram, TikTok and YouTube icons", () => {
  for (const page of ["index.html", "category.html", "product.html"]) {
    const html = read(page);
    const row = (html.match(/<div class="footer-social-row[^"]*">[\s\S]*?<\/div>/) || [])[0] || "";
    for (const icon of ["fa-whatsapp", "fa-facebook-f", "fa-instagram", "fa-tiktok", "fa-youtube"]) {
      assert.ok(row.includes(icon), `${page}: footer social row missing ${icon}`);
    }
    assert.ok(row.includes('aria-label="Facebook"') && row.includes('aria-label="Instagram"') && row.includes('aria-label="TikTok"') && row.includes('aria-label="YouTube"'), `${page}: social icons need accessible labels`);
  }
});

test("static catalog snapshot exists and matches the storefront shape", () => {
  assert.ok(existsSync(join(root, "data/catalog.json")), "data/catalog.json is missing; run node tools/build-sitemap.mjs");
  const raw = read("data/catalog.json");
  assert.ok(raw.length < 1200 * 1024, `data/catalog.json is too large: ${raw.length} bytes`);
  const catalog = JSON.parse(raw);
  assert.equal(catalog.source, "supabase");
  assert.ok(Array.isArray(catalog.products) && catalog.products.length > 0, "catalog has no products");
  for (const p of catalog.products) {
    assert.equal(typeof p.is_active, "boolean", `product ${p.id} must carry its visibility flag for hidden-product search`);
    assert.ok(!("stock_qty" in p), `product ${p.id} leaks stock_qty into the public catalog`);
    assert.ok(!("gallery" in p) && !("specs" in p), `product ${p.id} carries heavy fields into the list snapshot`);
  }
  const shell = catalog.shell || {};
  assert.ok(Array.isArray(shell.categories) && shell.categories.length > 0, "catalog shell has no categories");
  assert.ok(Array.isArray(shell.heroSlides) && shell.heroSlides.length > 0, "catalog shell has no hero slides");
  assert.ok(shell.settingsRow && typeof shell.settingsRow.data === "object", "catalog shell has no settings");
  assert.ok(Array.isArray(shell.reviews), "catalog shell has no reviews list");
  assert.ok(Array.isArray(shell.siteContent), "catalog shell has no site content list");
});

function storeDataEnv({ fetchImpl, dirty = false, clientSpy = { called: false } }) {
  const catalog = JSON.parse(read("data/catalog.json"));
  const store = new Map();
  const storage = {
    getItem: (k) => (k === "diamond_catalog_dirty_at" ? (dirty ? "123" : null) : (store.has(k) ? store.get(k) : null)),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  const ctx = {
    console,
    setTimeout,
    clearTimeout,
    fetch: fetchImpl || (async () => ({ ok: true, json: async () => catalog })),
    document: { addEventListener() {} },
    sessionStorage: storage,
    localStorage: storage,
    DIAMOND_SUPABASE_CONFIG: { url: "https://x.supabase.co", anonKey: "public-anon" },
    supabase: {
      createClient() {
        return {
          from(table) { clientSpy.called = table; throw new Error("live query should not run"); },
          rpc() { clientSpy.called = "rpc"; throw new Error("live rpc should not run"); },
        };
      },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("store-data.js"), ctx, { filename: "store-data.js" });
  return { ctx, catalog, clientSpy };
}

test("storefront serves products and shell from the static catalog without querying Supabase", async () => {
  let fetchedUrl = null;
  const catalogRaw = JSON.parse(read("data/catalog.json"));
  const clientSpy = { called: false };
  const { ctx } = storeDataEnv({
    clientSpy,
    fetchImpl: async (url) => { fetchedUrl = url; return { ok: true, json: async () => catalogRaw }; },
  });
  const { products } = await ctx.DiamondStoreData.loadProducts();
  assert.equal(fetchedUrl, "data/catalog.json");
  assert.equal(products.length, catalogRaw.products.length);
  assert.equal(products[0].id, catalogRaw.products[0].id);
  assert.equal(clientSpy.called, false, "Supabase client was queried despite the static catalog");
  const shell = await ctx.DiamondStoreData.loadShell();
  assert.ok(Array.isArray(shell.categories) && shell.categories.length > 0);
  assert.ok(Array.isArray(shell.heroSlides) && shell.heroSlides.length > 0);
  assert.ok(shell.settings && typeof shell.settings === "object");
  assert.equal(clientSpy.called, false, "Supabase client was queried for the shell despite the static catalog");
});

test("hidden products are flagged unavailable on the storefront and never expose stock quantity", async () => {
  const catalog = JSON.parse(read("data/catalog.json"));
  const hidden = { ...catalog.products[0], id: "TEST-HIDDEN", model: "TEST-HIDDEN", name: "جهاز اختبار مخفي", is_active: false, in_stock: true, stock_qty: 99 };
  catalog.products = [catalog.products[0], hidden];
  const { ctx } = storeDataEnv({ fetchImpl: async () => ({ ok: true, json: async () => catalog }) });
  const { products } = await ctx.DiamondStoreData.loadProducts();
  const mapped = products.find((p) => p.id === "TEST-HIDDEN");
  assert.ok(mapped, "hidden product should be present in the mapped storefront list for search");
  assert.equal(mapped.active, false);
  assert.equal(mapped.inStock, false, "hidden product must be treated as unavailable");
  assert.ok(!("stockQty" in mapped), "stock quantity must not reach the storefront");
  assert.ok(read("app.js").includes("hiddenProductSearchMatch"));
  assert.ok(read("app.js").includes("تم نفذ الكمية"));
});

test("admin exposes a visibility toggle for hiding unavailable products from the storefront", () => {
  const adminHtml = read("admin-app/index.html");
  const adminJs = read("admin-app/app.js");
  assert.ok(adminHtml.includes('id="pIsActive"'), "visibility checkbox is missing from the product form");
  assert.ok(adminJs.includes("toggleProductVisibility"), "visibility toggle handler is missing");
  assert.ok(/is_active:\s*\$\("pIsActive"\)\.checked/.test(adminJs), "visibility checkbox is not saved with the product");
});

test("after an admin save in this browser the static catalog is skipped for live Supabase data", async () => {
  let fetched = false;
  const clientSpy = { called: false };
  const { ctx } = storeDataEnv({
    dirty: true,
    clientSpy,
    fetchImpl: async () => { fetched = true; throw new Error("static catalog must be skipped"); },
  });
  await ctx.DiamondStoreData.loadProducts();
  await ctx.DiamondStoreData.loadShell();
  assert.equal(fetched, false, "static catalog was fetched while the dirty marker was set");
  assert.ok(clientSpy.called, "live Supabase was not queried after an admin save");
});
