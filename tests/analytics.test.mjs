import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const require = createRequire(import.meta.url);
const analyticsPath = require.resolve("../admin-app/analytics.js");
const loadAnalytics = () => {
  delete require.cache[analyticsPath];
  return require("../admin-app/analytics.js");
};

const analyticsFixture = () => ({
  now: new Date("2026-12-19T12:00:00Z"),
  products: [
    { id: "p1", model: "SK-1", name: "خلاط سوكاني", cost_price: 300 },
    { id: "p2", model: "SK-2", name: "غلاية سوكاني", cost_price: 500 }
  ],
  orders: [
    { id: "o1", created_at: "2026-12-19T10:00:00Z", status: "تم التوصيل", total: 1000, shipping: 60, paid_amount: 1000, gov: "القاهرة" },
    { id: "o2", created_at: "2026-12-19T11:00:00Z", status: "تم الشحن", total: 700, shipping: 50, paid_amount: 200, gov: "الجيزة" },
    { id: "o3", created_at: "2026-12-19T12:00:00Z", status: "ملغي", total: 900, shipping: 40, paid_amount: 0, gov: "الإسكندرية" },
    { id: "o4", created_at: "2026-11-10T10:00:00Z", status: "تم التوصيل", total: 500, shipping: 50, paid_amount: 500, gov: "الدقهلية" }
  ],
  orderItems: [
    { order_id: "o1", product_id: "p1", model: "SK-1", qty: 2, line_total: 900 },
    { order_id: "o2", product_id: "p2", model: "SK-2", qty: 1, line_total: 700 },
    { order_id: "o3", product_id: "p1", model: "SK-1", qty: 3, line_total: 900 },
    { order_id: "o4", product_id: "p2", model: "SK-2", qty: 1, line_total: 500 }
  ],
  expenses: [
    { expense_date: "2026-12-19", category: "ads", amount: 100 },
    { expense_date: "2026-12-19", category: "shipping", amount: 40 },
    { expense_date: "2026-12-19", category: "packaging", amount: 30 },
    { expense_date: "2026-11-05", category: "ads", amount: 50 }
  ]
});

test("admin analytics: daily figures exclude cancelled orders and split ads, shipping and other expenses", () => {
  const { buildAnalytics } = loadAnalytics();
  const r = buildAnalytics({ ...analyticsFixture(), mode: "day", anchor: "2026-12-19" });
  assert.equal(r.kpis.orders, 2);
  assert.equal(r.kpis.allOrders, 3);
  assert.equal(r.kpis.cancelled, 1);
  assert.equal(r.kpis.revenue, 1700);
  assert.equal(r.kpis.aov, 850);
  assert.equal(r.kpis.cogs, 1100);
  assert.equal(r.kpis.grossProfit, 600);
  assert.equal(r.kpis.adsSpend, 100);
  assert.equal(r.kpis.shippingSpend, 40);
  assert.equal(r.kpis.otherExpenses, 30);
  assert.equal(r.kpis.totalExpenses, 170);
  assert.equal(r.kpis.netProfit, 430);
  assert.ok(Math.abs(r.kpis.marginPct - (430 / 1700) * 100) < 1e-9);
  assert.equal(r.kpis.shippingCollected, 110);
  assert.equal(r.kpis.shippingNet, -70);
  assert.equal(r.kpis.collected, 1200);
  assert.equal(r.kpis.outstanding, 500);
  assert.equal(r.kpis.roas, 17);
  assert.equal(r.series.length, 14);
  assert.equal(r.series[r.series.length - 1].key, "2026-12-19");
  assert.equal(r.series[r.series.length - 1].profit, 430);
  assert.equal(r.statusBreakdown.reduce((s, x) => s + x.count, 0), 3);
});

test("admin analytics: best-selling products rank by units sold with revenue share and profit", () => {
  const { buildAnalytics } = loadAnalytics();
  const r = buildAnalytics({ ...analyticsFixture(), mode: "day", anchor: "2026-12-19" });
  assert.deepEqual(r.topProducts.map(p => p.key), ["p1", "p2"]);
  const [p1, p2] = r.topProducts;
  assert.equal(p1.qty, 2);
  assert.equal(p1.revenue, 900);
  assert.equal(p1.profit, 300);
  assert.equal(p1.orders, 1);
  assert.ok(Math.abs(p1.sharePct - 56.25) < 1e-9);
  assert.equal(p2.qty, 1);
  assert.equal(p2.profit, 200);
  assert.ok(Math.abs(p2.sharePct - 43.75) < 1e-9);
  assert.equal(r.topProducts.some(p => p.qty === 3), false, "cancelled order items must not count");
});

test("admin analytics: monthly and yearly ledgers include only their own period and expose every bucket", () => {
  const { buildAnalytics } = loadAnalytics();
  const month = buildAnalytics({ ...analyticsFixture(), mode: "month", anchor: "2026-12" });
  assert.equal(month.kpis.revenue, 1700);
  assert.equal(month.kpis.netProfit, 430);
  assert.equal(month.series.length, 12);
  const nov = month.series.find(row => row.key === "2026-11");
  assert.equal(nov.revenue, 500);
  assert.equal(nov.ads, 50);
  assert.equal(nov.profit, -50);
  assert.equal(month.governorates[0].gov, "القاهرة");

  const year = buildAnalytics({ ...analyticsFixture(), mode: "year", anchor: "2026" });
  assert.equal(year.kpis.orders, 3);
  assert.equal(year.kpis.revenue, 2200);
  assert.equal(year.kpis.cogs, 1600);
  assert.equal(year.kpis.totalExpenses, 220);
  assert.equal(year.kpis.netProfit, 380);
  const row2026 = year.series.find(row => row.key === "2026");
  assert.equal(row2026.revenue, 2200);
  assert.equal(row2026.profit, 380);
});

test("admin analytics: empty data returns zeros without NaN", () => {
  const { buildAnalytics } = loadAnalytics();
  const r = buildAnalytics({ mode: "month", anchor: "2026-12", now: new Date("2026-12-19T12:00:00Z") });
  assert.equal(r.kpis.revenue, 0);
  assert.equal(r.kpis.netProfit, 0);
  assert.equal(r.kpis.marginPct, 0);
  assert.equal(r.kpis.roas, null);
  assert.equal(r.topProducts.length, 0);
  assert.equal(r.statusBreakdown.length, 0);
  assert.equal(r.series.length, 12);
  assert.ok(r.series.every(row => Number.isFinite(row.profit) && Number.isFinite(row.marginPct)));
});

test("admin dashboard: analytics tab and engine are wired", () => {
  const html = read("admin-app/index.html");
  const app = read("admin-app/app.js");
  assert.ok(html.includes('data-tab="analytics"'), "analytics nav button missing");
  assert.ok(html.includes('id="tab-analytics"'), "analytics tab section missing");
  assert.ok(html.includes("analytics.js"), "analytics script not included");
  assert.ok(app.includes("DiamondAnalytics.render"), "analytics render hook missing");
  for (const tool of ["profit", "orders", "products", "ledger"]) {
    assert.ok(html.includes(`data-an-tool="${tool}"`), `analytics tool button missing: ${tool}`);
    assert.ok(html.includes(`data-an-pane="${tool}"`), `analytics pane missing: ${tool}`);
  }
  const engine = read("admin-app/analytics.js");
  assert.ok(engine.includes("syncTools"), "analytics tool switching missing");
  for (const metric of ["revenue", "orders", "aov", "cogs", "ads", "shipping", "salaries", "profit", "margin"]) {
    assert.ok(html.includes(`data-an-metric="${metric}"`), `analytics metric card missing: ${metric}`);
  }
  assert.ok(html.includes('id="anKpiDetail"'), "analytics KPI detail holder missing");
});

test("KPI detail is built for every metric and rejects unknown ones", () => {
  const { buildAnalytics, buildKpiDetail } = loadAnalytics();
  const orders = [
    { id: "o1", created_at: "2026-12-19T10:00:00Z", status: "تم التوصيل", total: 1000, shipping: 60, paid_amount: 1000, gov: "القاهرة" },
    { id: "o2", created_at: "2026-11-10T10:00:00Z", status: "تم التوصيل", total: 700, shipping: 50, paid_amount: 700, gov: "الجيزة" }
  ];
  const orderItems = [
    { order_id: "o1", product_id: "p1", qty: 1, line_total: 1000 },
    { order_id: "o2", product_id: "p2", qty: 1, line_total: 700 }
  ];
  const products = [
    { id: "p1", name: "خلاط", cost_price: 300 },
    { id: "p2", name: "غلاية", cost_price: 500 }
  ];
  const expenses = [{ expense_date: "2026-12-19", category: "ads", amount: 100 }];
  const result = buildAnalytics({ orders, orderItems, products, expenses, mode: "month", anchor: "2026-12", now: new Date("2026-12-19T12:00:00Z") });
  for (const metric of ["revenue", "orders", "aov", "cogs", "ads", "shipping", "salaries", "profit", "margin"]) {
    const d = buildKpiDetail(result, metric);
    assert.ok(d && d.title && d.stats.length >= 4, `detail missing for ${metric}`);
    assert.ok(Array.isArray(d.rows) && d.rows.length > 0, `detail rows missing for ${metric}`);
    assert.ok(d.rows.every(r => typeof r.label === "string" && Number.isFinite(r.value)), `bad row for ${metric}`);
  }
  assert.equal(buildKpiDetail(result, "unknown"), null);
});

test("salaries are tracked separately from other expenses", () => {
  const { buildAnalytics } = loadAnalytics();
  const result = buildAnalytics({
    orders: [{ id: "o1", created_at: "2026-12-19T10:00:00Z", status: "تم التوصيل", total: 1000, shipping: 50, paid_amount: 1000, gov: "القاهرة" }],
    orderItems: [{ order_id: "o1", product_id: "p1", qty: 1, line_total: 1000 }],
    products: [{ id: "p1", name: "خلاط", cost_price: 300 }],
    expenses: [
      { expense_date: "2026-12-19", category: "salaries", amount: 400 },
      { expense_date: "2026-12-19", category: "salaries", amount: 200 },
      { expense_date: "2026-12-19", category: "ads", amount: 100 },
      { expense_date: "2026-12-19", category: "packaging", amount: 30 }
    ],
    mode: "month", anchor: "2026-12", now: new Date("2026-12-19T12:00:00Z")
  });
  assert.equal(result.kpis.salariesSpend, 600);
  assert.equal(result.kpis.salariesCount, 2);
  assert.equal(result.kpis.salaryAvg, 300);
  assert.equal(result.kpis.otherExpenses, 30);
  assert.equal(result.kpis.totalExpenses, 730);
  assert.equal(result.kpis.netProfit, 1000 - 300 - 730);
  const dec = result.series.find(r => r.key === "2026-12");
  assert.equal(dec.salaries, 600);
  assert.equal(dec.expenses, 730);
});
