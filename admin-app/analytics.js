// ============================================================================
// DIAMOND STORE - ADMIN ANALYTICS ENGINE (admin-app/analytics.js)
// Period accounting (daily / monthly / yearly), best-selling products,
// ad spend, shipping, profit margin, order status and governorate breakdowns.
// Pure computation is exposed on window.DiamondAnalytics.buildAnalytics for tests.
// ============================================================================
(function (global) {
  "use strict";

  const CANCELLED_STATUS = "ملغي";
  const STATUS_ORDER = ["جديد", "قيد التجهيز", "تم الشحن", "تم التوصيل", "مؤجل", "ملغي"];
  const MODES = ["day", "month", "year"];

  function num(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function todayParts(now) {
    const d = now instanceof Date ? now : new Date();
    return { y: d.getFullYear(), m: pad2(d.getMonth() + 1), d: pad2(d.getDate()) };
  }

  function dayKey(iso) {
    return String(iso || "").slice(0, 10);
  }

  function monthKey(iso) {
    return String(iso || "").slice(0, 7);
  }

  function yearKey(iso) {
    return String(iso || "").slice(0, 4);
  }

  function defaultAnchor(mode, now) {
    const t = todayParts(now);
    if (mode === "day") return `${t.y}-${t.m}-${t.d}`;
    if (mode === "year") return String(t.y);
    return `${t.y}-${t.m}`;
  }

  function normalizeAnchor(mode, anchor, now) {
    const fallback = defaultAnchor(mode, now);
    const value = String(anchor || "").trim();
    if (mode === "day") return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : fallback;
    if (mode === "month") return /^\d{4}-\d{2}$/.test(value) ? value : fallback;
    if (mode === "year") return /^\d{4}$/.test(value) ? value : fallback;
    return fallback;
  }

  function periodKeyOf(mode, iso) {
    if (mode === "day") return dayKey(iso || "");
    if (mode === "year") return yearKey(iso || "");
    return monthKey(iso || "");
  }

  function costResolver(products) {
    const byId = new Map();
    const byModel = new Map();
    (products || []).forEach(p => {
      const cost = num(p && p.cost_price);
      if (p && p.id) byId.set(String(p.id), cost);
      if (p && p.model) byModel.set(String(p.model).trim().toLowerCase(), cost);
    });
    return function resolveCost(item) {
      if (!item) return 0;
      if (item.product_id && byId.has(String(item.product_id))) return byId.get(String(item.product_id));
      if (item.model) {
        const model = String(item.model).trim().toLowerCase();
        if (byModel.has(model)) return byModel.get(model);
      }
      return 0;
    };
  }

  function emptyBucket() {
    return {
      orders: 0,
      revenue: 0,
      cogs: 0,
      ads: 0,
      shipping: 0,
      salaries: 0,
      otherExpenses: 0,
      expenses: 0,
      grossProfit: 0,
      profit: 0,
      marginPct: 0,
      aov: 0
    };
  }

  function finalizeBucket(bucket) {
    bucket.expenses = bucket.ads + bucket.shipping + bucket.salaries + bucket.otherExpenses;
    bucket.grossProfit = bucket.revenue - bucket.cogs;
    bucket.profit = bucket.grossProfit - bucket.expenses;
    bucket.marginPct = bucket.revenue > 0 ? (bucket.profit / bucket.revenue) * 100 : 0;
    bucket.aov = bucket.orders > 0 ? bucket.revenue / bucket.orders : 0;
    return bucket;
  }

  function addExpenseToBucket(bucket, expense) {
    const amount = num(expense && expense.amount);
    const category = String((expense && expense.category) || "other");
    if (category === "ads") bucket.ads += amount;
    else if (category === "shipping") bucket.shipping += amount;
    else if (category === "salaries") bucket.salaries += amount;
    else bucket.otherExpenses += amount;
  }

  function expenseDate(expense) {
    return dayKey((expense && (expense.expense_date || expense.created_at)) || "");
  }

  function intlDate(date, options) {
    try {
      return new Intl.DateTimeFormat("ar-EG", options).format(date);
    } catch (err) {
      return dayKey(date.toISOString());
    }
  }

  function buildProductIndex(products) {
    const byId = new Map();
    const byModel = new Map();
    (products || []).forEach(p => {
      if (!p) return;
      if (p.id) byId.set(String(p.id), p);
      if (p.model) byModel.set(String(p.model).trim().toLowerCase(), p);
    });
    return { byId, byModel };
  }

  function productLabel(index, item, productId) {
    const product = (item.product_id && index.byId.get(String(item.product_id)))
      || (item.model && index.byModel.get(String(item.model).trim().toLowerCase()));
    if (product && product.name) return product.name;
    return item.name || item.model || productId || "منتج غير معروف";
  }

  function buildSeries(mode, anchor, orders, expenses, costOfOrder) {
    const keys = [];
    if (mode === "day") {
      const end = new Date(`${anchor}T00:00:00Z`);
      for (let i = 13; i >= 0; i--) {
        const d = new Date(end.getTime() - i * 86400000);
        keys.push(d.toISOString().slice(0, 10));
      }
    } else if (mode === "month") {
      const year = Number(anchor.slice(0, 4));
      for (let m = 1; m <= 12; m++) keys.push(`${year}-${pad2(m)}`);
    } else {
      const yearSet = new Set([anchor]);
      orders.forEach(o => { const y = yearKey(o.created_at); if (y) yearSet.add(y); });
      expenses.forEach(e => { const y = yearKey(expenseDate(e)); if (y) yearSet.add(y); });
      const nowYear = Number(defaultAnchor("year"));
      yearSet.add(String(nowYear));
      Array.from(yearSet).filter(Boolean).sort().forEach(y => keys.push(y));
    }

    const buckets = new Map();
    keys.forEach(k => buckets.set(k, emptyBucket()));

    orders.forEach(o => {
      if (o.status === CANCELLED_STATUS) return;
      const k = periodKeyOf(mode, o.created_at);
      const bucket = buckets.get(k);
      if (!bucket) return;
      bucket.orders += 1;
      bucket.revenue += num(o.total);
      bucket.cogs += costOfOrder(o);
    });

    expenses.forEach(e => {
      const k = periodKeyOf(mode, expenseDate(e));
      const bucket = buckets.get(k);
      if (bucket) addExpenseToBucket(bucket, e);
    });

    return keys.map(k => {
      const bucket = finalizeBucket(buckets.get(k));
      let label = k;
      try {
        if (mode === "day") {
          const d = new Date(`${k}T00:00:00Z`);
          label = intlDate(d, { day: "numeric", month: "long", timeZone: "UTC" });
        } else if (mode === "month") {
          const [y, m] = k.split("-");
          const d = new Date(Date.UTC(Number(y), Number(m) - 1, 1));
          label = intlDate(d, { month: "long", timeZone: "UTC" });
        }
      } catch (err) {
        label = k;
      }
      return { key: k, label, ...bucket };
    });
  }

  function buildAnalytics(input) {
    const data = input || {};
    const orders = Array.isArray(data.orders) ? data.orders : [];
    const orderItems = Array.isArray(data.orderItems) ? data.orderItems : [];
    const products = Array.isArray(data.products) ? data.products : [];
    const expenses = Array.isArray(data.expenses) ? data.expenses : [];
    const mode = MODES.includes(data.mode) ? data.mode : "month";
    const anchor = normalizeAnchor(mode, data.anchor, data.now);

    const resolveCost = costResolver(products);
    const productIndex = buildProductIndex(products);

    const itemsByOrder = new Map();
    orderItems.forEach(it => {
      if (!it || !it.order_id) return;
      const key = String(it.order_id);
      if (!itemsByOrder.has(key)) itemsByOrder.set(key, []);
      itemsByOrder.get(key).push(it);
    });

    function costOfOrder(order) {
      const items = itemsByOrder.get(String(order.id)) || [];
      return items.reduce((sum, it) => sum + resolveCost(it) * num(it.qty), 0);
    }

    const ordersInPeriod = orders.filter(o => o && periodKeyOf(mode, o.created_at) === anchor);
    const activeOrdersInPeriod = ordersInPeriod.filter(o => o.status !== CANCELLED_STATUS);
    const expensesInPeriod = expenses.filter(e => e && periodKeyOf(mode, expenseDate(e)) === anchor);

    const total = emptyBucket();
    let shippingCollected = 0;
    let cogsOrdersTotal = 0;

    activeOrdersInPeriod.forEach(o => {
      const cost = costOfOrder(o);
      total.orders += 1;
      total.revenue += num(o.total);
      total.cogs += cost;
      shippingCollected += num(o.shipping);
    });
    expensesInPeriod.forEach(e => addExpenseToBucket(total, e));
    finalizeBucket(total);
    cogsOrdersTotal = total.cogs;

    const collected = ordersInPeriod.reduce((sum, o) => sum + num(o.paid_amount), 0);
    const outstanding = activeOrdersInPeriod.reduce(
      (sum, o) => sum + Math.max(0, num(o.total) - num(o.paid_amount)), 0
    );
    const cancelledCount = ordersInPeriod.length - activeOrdersInPeriod.length;
    const cancellationRatePct = ordersInPeriod.length > 0
      ? (cancelledCount / ordersInPeriod.length) * 100
      : 0;
    const grossMarginPct = total.revenue > 0 ? (total.grossProfit / total.revenue) * 100 : 0;
    const roas = total.ads > 0 ? total.revenue / total.ads : null;
    const adCostPct = total.revenue > 0 ? (total.ads / total.revenue) * 100 : 0;
    const shippingNet = total.shipping - shippingCollected;
    const salaryEntries = expensesInPeriod.filter(e => String((e && e.category) || "") === "salaries");
    const salariesCount = salaryEntries.length;
    const salaryAvg = salariesCount > 0 ? total.salaries / salariesCount : 0;

    const productMap = new Map();
    let productRevenueTotal = 0;
    activeOrdersInPeriod.forEach(o => {
      const items = itemsByOrder.get(String(o.id)) || [];
      items.forEach(it => {
        const key = it.product_id
          ? String(it.product_id)
          : `m:${String(it.model || it.name || "").trim().toLowerCase()}`;
        const itemRevenue = num(it.line_total) || num(it.unit_price) * num(it.qty);
        const itemCost = resolveCost(it) * num(it.qty);
        if (!productMap.has(key)) {
          productMap.set(key, {
            key,
            name: productLabel(productIndex, it, it.product_id),
            model: it.model || "",
            qty: 0,
            revenue: 0,
            cost: 0,
            profit: 0,
            orders: new Set()
          });
        }
        const row = productMap.get(key);
        row.qty += num(it.qty);
        row.revenue += itemRevenue;
        row.cost += itemCost;
        row.orders.add(String(o.id));
        productRevenueTotal += itemRevenue;
      });
    });

    const topProducts = Array.from(productMap.values())
      .map(row => ({
        key: row.key,
        name: row.name,
        model: row.model,
        qty: row.qty,
        orders: row.orders.size,
        revenue: row.revenue,
        cost: row.cost,
        profit: row.revenue - row.cost,
        sharePct: productRevenueTotal > 0 ? (row.revenue / productRevenueTotal) * 100 : 0,
        marginPct: row.revenue > 0 ? ((row.revenue - row.cost) / row.revenue) * 100 : 0
      }))
      .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue);

    const statusMap = new Map();
    ordersInPeriod.forEach(o => {
      const status = o.status || "غير محدد";
      statusMap.set(status, (statusMap.get(status) || 0) + 1);
    });
    const statusKeys = Array.from(new Set([...STATUS_ORDER, ...statusMap.keys()]));
    const statusBreakdown = statusKeys
      .filter(s => statusMap.has(s))
      .map(s => {
        const count = statusMap.get(s);
        return {
          status: s,
          count,
          sharePct: ordersInPeriod.length > 0 ? (count / ordersInPeriod.length) * 100 : 0
        };
      })
      .sort((a, b) => b.count - a.count);

    const govMap = new Map();
    activeOrdersInPeriod.forEach(o => {
      const gov = o.gov || "غير محدد";
      if (!govMap.has(gov)) govMap.set(gov, { gov, orders: 0, revenue: 0 });
      const row = govMap.get(gov);
      row.orders += 1;
      row.revenue += num(o.total);
    });
    const governorates = Array.from(govMap.values())
      .sort((a, b) => b.revenue - a.revenue || b.orders - a.orders)
      .slice(0, 8);

    const series = buildSeries(mode, anchor, orders, expenses, costOfOrder);

    let periodLabel = anchor;
    try {
      if (mode === "day") {
        periodLabel = intlDate(new Date(`${anchor}T00:00:00Z`), {
          weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC"
        });
      } else if (mode === "month") {
        const [y, m] = anchor.split("-");
        periodLabel = intlDate(new Date(Date.UTC(Number(y), Number(m) - 1, 1)), {
          month: "long", year: "numeric", timeZone: "UTC"
        });
      } else {
        periodLabel = anchor;
      }
    } catch (err) {
      periodLabel = anchor;
    }

    return {
      mode,
      anchor,
      periodLabel,
      kpis: {
        revenue: total.revenue,
        orders: total.orders,
        allOrders: ordersInPeriod.length,
        cancelled: cancelledCount,
        cancellationRatePct,
        aov: total.aov,
        cogs: total.cogs,
        grossProfit: total.grossProfit,
        grossMarginPct,
        adsSpend: total.ads,
        adCostPct,
        roas,
        shippingSpend: total.shipping,
        shippingCollected,
        shippingNet,
        salariesSpend: total.salaries,
        salariesCount,
        salaryAvg,
        otherExpenses: total.otherExpenses,
        totalExpenses: total.expenses,
        netProfit: total.profit,
        marginPct: total.marginPct,
        collected,
        outstanding
      },
      cogsOrdersTotal,
      topProducts,
      statusBreakdown,
      governorates,
      series
    };
  }

  const KPI_METRICS = ["revenue", "orders", "aov", "cogs", "ads", "shipping", "salaries", "profit", "margin"];

  function pickPeriod(series, field, pickMax, onlyWithRevenue) {
    const rows = series.filter(r => (!onlyWithRevenue || r.revenue > 0) && Number.isFinite(num(r[field])));
    if (!rows.length) return null;
    return rows.reduce((best, row) => {
      if (!best) return row;
      return pickMax ? (num(row[field]) > num(best[field]) ? row : best)
        : (num(row[field]) < num(best[field]) ? row : best);
    }, null);
  }

  function buildKpiDetail(result, metric) {
    if (!result || !KPI_METRICS.includes(metric)) return null;
    const k = result.kpis;
    const series = result.series || [];
    const topProduct = (result.topProducts || [])[0] || null;
    const topGov = (result.governorates || [])[0] || null;
    const topStatus = (result.statusBreakdown || [])[0] || null;
    const bestRevenue = pickPeriod(series, "revenue", true);
    const bestOrders = pickPeriod(series, "orders", true);
    const bestAov = pickPeriod(series, "aov", true, true);
    const worstAov = pickPeriod(series, "aov", false, true);
    const bestAds = pickPeriod(series, "ads", true);
    const bestShipping = pickPeriod(series, "shipping", true);
    const bestSalaries = pickPeriod(series, "salaries", true);
    const bestProfit = pickPeriod(series, "profit", true);
    const worstProfit = pickPeriod(series, "profit", false);
    const bestMargin = pickPeriod(series, "marginPct", true, true);
    const worstMargin = pickPeriod(series, "marginPct", false, true);
    const costliest = [...(result.topProducts || [])].sort((a, b) => b.cost - a.cost)[0] || null;

    const periodStat = (label, row, field, kind) => ({
      label,
      kind: "text",
      value: row ? `${row.label}: ${formatKind(row[field], kind)}` : "لا توجد بيانات"
    });

    let title = "";
    let subtitle = "";
    let stats = [];
    let field = "revenue";
    let extraField = "orders";
    let extraKind = "num";
    let extraLabel = "الطلبات";
    let primaryKind = "money";
    let primaryLabel = "المبيعات";

    switch (metric) {
      case "revenue":
        title = "إحصائيات المبيعات";
        subtitle = "تفصيل المبيعات داخل الفترة المختارة";
        stats = [
          { label: "إجمالي المبيعات", value: k.revenue, kind: "money" },
          { label: "الطلبات النشطة", value: k.orders, kind: "num" },
          { label: "متوسط قيمة الطلب", value: k.aov, kind: "money" },
          { label: "المحصّل", value: k.collected, kind: "money" },
          { label: "مستحق للتحصيل", value: k.outstanding, kind: "money" },
          { label: "الطلبات الملغاة", value: k.cancelled, kind: "num" },
          { label: "نسبة الإلغاء", value: k.cancellationRatePct, kind: "pct" },
          periodStat("أعلى فترة مبيعًا", bestRevenue, "revenue", "money"),
          { label: "أعلى محافظة", value: topGov ? `${topGov.gov} (${fmtMoney(topGov.revenue)})` : "لا توجد بيانات", kind: "text" },
          { label: "أفضل منتج", value: topProduct ? `${topProduct.name} (${fmtMoney(topProduct.revenue)})` : "لا توجد بيانات", kind: "text" }
        ];
        field = "revenue"; extraField = "orders"; extraKind = "num"; extraLabel = "الطلبات";
        primaryKind = "money"; primaryLabel = "المبيعات";
        break;
      case "orders":
        title = "إحصائيات الطلبات";
        subtitle = "أعداد وحالات الطلبات في الفترة";
        stats = [
          { label: "إجمالي الطلبات", value: k.allOrders, kind: "num" },
          { label: "الطلبات النشطة", value: k.orders, kind: "num" },
          { label: "الطلبات الملغاة", value: k.cancelled, kind: "num" },
          { label: "نسبة الإلغاء", value: k.cancellationRatePct, kind: "pct" },
          { label: "متوسط قيمة الطلب", value: k.aov, kind: "money" },
          { label: "أكثر حالة", value: topStatus ? `${topStatus.status} (${fmtNumber(topStatus.count)})` : "لا توجد بيانات", kind: "text" },
          { label: "أعلى محافظة", value: topGov ? `${topGov.gov} (${fmtNumber(topGov.orders)} طلب)` : "لا توجد بيانات", kind: "text" },
          periodStat("أكثر فترة طلبات", bestOrders, "orders", "num")
        ];
        field = "orders"; extraField = "revenue"; extraKind = "money"; extraLabel = "المبيعات";
        primaryKind = "num"; primaryLabel = "الطلبات";
        break;
      case "aov":
        title = "إحصائيات متوسط قيمة الطلب";
        subtitle = "متوسط قيمة الطلب مقارنة بالفترات";
        stats = [
          { label: "متوسط قيمة الطلب", value: k.aov, kind: "money" },
          { label: "الطلبات النشطة", value: k.orders, kind: "num" },
          { label: "إجمالي المبيعات", value: k.revenue, kind: "money" },
          periodStat("أعلى فترة", bestAov, "aov", "money"),
          periodStat("أقل فترة", worstAov, "aov", "money")
        ];
        field = "aov"; extraField = "orders"; extraKind = "num"; extraLabel = "الطلبات";
        primaryKind = "money"; primaryLabel = "متوسط الطلب";
        break;
      case "cogs":
        title = "إحصائيات تكلفة البضاعة المباعة";
        subtitle = "تكلفة المنتجات المباعة وأثرها على الربح";
        stats = [
          { label: "تكلفة البضاعة", value: k.cogs, kind: "money" },
          { label: "نسبتها من المبيعات", value: k.revenue > 0 ? (k.cogs / k.revenue) * 100 : 0, kind: "pct" },
          { label: "الربح الإجمالي", value: k.grossProfit, kind: "money" },
          { label: "هامش الربح الإجمالي", value: k.grossMarginPct, kind: "pct" },
          { label: "أعلى منتج تكلفة", value: costliest ? `${costliest.name} (${fmtMoney(costliest.cost)})` : "لا توجد بيانات", kind: "text" }
        ];
        field = "cogs"; extraField = "revenue"; extraKind = "money"; extraLabel = "المبيعات";
        primaryKind = "money"; primaryLabel = "تكلفة البضاعة";
        break;
      case "ads":
        title = "إحصائيات الإنفاق على الإعلانات";
        subtitle = "الإنفاق الإعلاني وعائده";
        stats = [
          { label: "الإنفاق على الإعلانات", value: k.adsSpend, kind: "money" },
          { label: "نسبته من المبيعات", value: k.adCostPct, kind: "pct" },
          { label: "ROAS", value: k.roas == null ? "—" : (Math.round(k.roas * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "x", kind: "text" },
          { label: "صافي الربح", value: k.netProfit, kind: "money" },
          { label: "إجمالي المصاريف", value: k.totalExpenses, kind: "money" },
          periodStat("أعلى فترة إعلانات", bestAds, "ads", "money")
        ];
        field = "ads"; extraField = "revenue"; extraKind = "money"; extraLabel = "المبيعات";
        primaryKind = "money"; primaryLabel = "الإعلانات";
        break;
      case "shipping":
        title = "إحصائيات الشحن";
        subtitle = "مصاريف الشحن وما تم تحصيله من العملاء";
        stats = [
          { label: "مصاريف الشحن", value: k.shippingSpend, kind: "money" },
          { label: "شحن محصّل", value: k.shippingCollected, kind: "money" },
          { label: "صافي الشحن", value: k.shippingNet, kind: "money" },
          { label: "نسبة الشحن من المبيعات", value: k.revenue > 0 ? (k.shippingSpend / k.revenue) * 100 : 0, kind: "pct" },
          { label: "عدد الطلبات النشطة", value: k.orders, kind: "num" },
          periodStat("أعلى فترة شحن", bestShipping, "shipping", "money")
        ];
        field = "shipping"; extraField = "revenue"; extraKind = "money"; extraLabel = "المبيعات";
        primaryKind = "money"; primaryLabel = "الشحن";
        break;
      case "salaries":
        title = "إحصائيات المرتبات";
        subtitle = "الرواتب والأجور المدفوعة خلال الفترة";
        stats = [
          { label: "إجمالي المرتبات", value: k.salariesSpend, kind: "money" },
          { label: "نسبة المرتبات من المبيعات", value: k.revenue > 0 ? (k.salariesSpend / k.revenue) * 100 : 0, kind: "pct" },
          { label: "عدد عمليات الصرف", value: k.salariesCount, kind: "num" },
          { label: "متوسط عملية الصرف", value: k.salaryAvg, kind: "money" },
          { label: "إجمالي المصاريف", value: k.totalExpenses, kind: "money" },
          periodStat("أعلى فترة مرتبات", bestSalaries, "salaries", "money")
        ];
        field = "salaries"; extraField = "revenue"; extraKind = "money"; extraLabel = "المبيعات";
        primaryKind = "money"; primaryLabel = "المرتبات";
        break;
      case "profit":
        title = "إحصائيات صافي الربح";
        subtitle = "الربح بعد تكلفة البضاعة وكل المصاريف";
        stats = [
          { label: "صافي الربح", value: k.netProfit, kind: "money" },
          { label: "هامش الربح", value: k.marginPct, kind: "pct" },
          { label: "الربح الإجمالي", value: k.grossProfit, kind: "money" },
          { label: "إجمالي المصاريف", value: k.totalExpenses, kind: "money" },
          periodStat("أعلى فترة ربح", bestProfit, "profit", "money"),
          periodStat("أقل فترة ربح", worstProfit, "profit", "money")
        ];
        field = "profit"; extraField = "revenue"; extraKind = "money"; extraLabel = "المبيعات";
        primaryKind = "money"; primaryLabel = "صافي الربح";
        break;
      case "margin":
        title = "إحصائيات هامش الربح";
        subtitle = "نسبة الربح من المبيعات";
        stats = [
          { label: "هامش الربح", value: k.marginPct, kind: "pct" },
          { label: "هامش الربح الإجمالي", value: k.grossMarginPct, kind: "pct" },
          { label: "صافي الربح", value: k.netProfit, kind: "money" },
          { label: "الربح الإجمالي", value: k.grossProfit, kind: "money" },
          periodStat("أفضل فترة", bestMargin, "marginPct", "pct"),
          periodStat("أضعف فترة", worstMargin, "marginPct", "pct")
        ];
        field = "marginPct"; extraField = "profit"; extraKind = "money"; extraLabel = "صافي الربح";
        primaryKind = "pct"; primaryLabel = "الهامش";
        break;
      default:
        return null;
    }

    const rows = series
      .filter(r => num(r[field]) !== 0 || num(r[extraField]) !== 0)
      .slice(-8)
      .map(r => ({
        key: r.key,
        label: r.label,
        value: r[field],
        secondary: r[extraField]
      }));

    return {
      metric,
      title,
      subtitle,
      stats,
      rows,
      primaryLabel,
      primaryKind,
      secondaryLabel: extraLabel,
      secondaryKind: extraKind
    };
  }

  function formatKind(value, kind) {
    if (kind === "money") return fmtMoney(value);
    if (kind === "pct") return fmtPct(value);
    if (kind === "num") return fmtNumber(value);
    return String(value == null ? "—" : value);
  }

  // ==========================================================================
  // RENDERING
  // ==========================================================================
  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function fmtMoney(value) {
    return (Number(value) || 0).toLocaleString("en-US", { maximumFractionDigits: 0 }) + " ج.م";
  }

  function fmtPct(value) {
    const rounded = Math.round((Number(value) || 0) * 10) / 10;
    return rounded.toLocaleString("en-US", { maximumFractionDigits: 1 }) + "%";
  }

  function fmtNumber(value) {
    return (Number(value) || 0).toLocaleString("en-US", { maximumFractionDigits: 0 });
  }

  const MODE_LABELS = { day: "يومي", month: "شهري", year: "سنوي" };
  const LEDGER_TITLES = {
    day: "الحسابات اليومية — آخر 14 يومًا",
    month: "الحسابات الشهرية — أشهر السنة",
    year: "الحسابات السنوية"
  };
  const LEDGER_COLUMNS = { day: "اليوم", month: "الشهر", year: "السنة" };

  const analytics = {
    buildAnalytics,
    dayKey,
    monthKey,
    yearKey,
    defaultAnchor,
    state: { mode: "month", tool: "profit", metric: null, anchors: {} },
    _options: null,
    _bound: false
  };

  function q(id) {
    return document.getElementById(id);
  }

  function setText(id, text) {
    const el = q(id);
    if (el) el.textContent = text;
  }

  function toneClass(value) {
    if (value > 0) return "an-pos";
    if (value < 0) return "an-neg";
    return "an-flat";
  }

  function currentAnchor() {
    const mode = analytics.state.mode;
    const value = analytics.state.anchors[mode];
    return normalizeAnchor(mode, value);
  }

  function syncControls() {
    const mode = analytics.state.mode;
    document.querySelectorAll(".an-mode-btn").forEach(btn => {
      const active = btn.getAttribute("data-mode") === mode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
    document.querySelectorAll(".an-field").forEach(field => {
      field.hidden = field.getAttribute("data-mode") !== mode;
    });
    const dayInput = q("anDay");
    const monthInput = q("anMonth");
    const yearInput = q("anYear");
    const defaults = todayParts();
    if (dayInput) dayInput.value = normalizeAnchor("day", analytics.state.anchors.day);
    if (monthInput) monthInput.value = normalizeAnchor("month", analytics.state.anchors.month);
    if (yearInput) {
      if (!yearInput.value) yearInput.value = String(defaults.y);
      yearInput.value = normalizeAnchor("year", analytics.state.anchors.year);
    }
  }

  function syncTools() {
    const tool = analytics.state.tool || "profit";
    document.querySelectorAll(".an-subnav-btn").forEach(btn => {
      const active = btn.getAttribute("data-an-tool") === tool;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll(".an-pane").forEach(pane => {
      const active = pane.getAttribute("data-an-pane") === tool;
      pane.classList.toggle("active", active);
      pane.hidden = !active;
    });
  }

  function setTool(tool) {
    if (!["profit", "orders", "products", "ledger"].includes(tool)) return;
    analytics.state.tool = tool;
    syncTools();
  }

  function syncMetrics() {
    const metric = analytics.state.metric || null;
    document.querySelectorAll(".an-metric-card").forEach(card => {
      const active = card.getAttribute("data-an-metric") === metric;
      card.classList.toggle("active", active);
      card.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  function setMetric(metric) {
    if (!KPI_METRICS.includes(metric)) return;
    analytics.state.metric = analytics.state.metric === metric ? null : metric;
    render();
  }

  function render() {
    const root = q("tab-analytics");
    if (!root) return;
    syncControls();
    syncTools();
    const mode = analytics.state.mode;
    const anchor = currentAnchor();
    analytics.state.anchors[mode] = anchor;

    const options = analytics._options || {};
    const data = typeof options.getData === "function" ? options.getData() : {};
    const result = buildAnalytics({
      orders: data.orders || [],
      orderItems: data.orderItems || [],
      products: data.products || [],
      expenses: data.expenses || [],
      mode,
      anchor
    });
    const k = result.kpis;

    const emptyState = q("anEmptyState");
    if (emptyState) {
      const noOrders = !data.orders || !data.orders.length;
      const noExpenses = !data.expenses || !data.expenses.length;
      emptyState.hidden = !(noOrders && noExpenses);
    }

    setText("anPeriodLabel", result.periodLabel);
    setText("anOrdersCount", `${fmtNumber(k.orders)} طلب نشط · ${fmtNumber(k.allOrders)} إجمالي في الفترة`);

    setText("anKpiRevenue", fmtMoney(k.revenue));
    setText("anKpiOrders", fmtNumber(k.orders));
    setText("anKpiAov", fmtMoney(k.aov));
    setText("anKpiCogs", fmtMoney(k.cogs));
    setText("anKpiAds", fmtMoney(k.adsSpend));
    setText("anKpiShipping", fmtMoney(k.shippingSpend));
    setText("anKpiSalaries", fmtMoney(k.salariesSpend));
    setText("anKpiProfit", fmtMoney(k.netProfit));
    setText("anKpiMargin", fmtPct(k.marginPct));

    const profitEl = q("anKpiProfit");
    if (profitEl) profitEl.className = "kpi-value " + toneClass(k.netProfit);
    const marginEl = q("anKpiMargin");
    if (marginEl) marginEl.className = "kpi-value " + toneClass(k.marginPct);

    setText("anRoas", k.roas == null ? "—" : (Math.round(k.roas * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "x");
    setText("anAdCostPct", fmtPct(k.adCostPct));
    setText("anGrossProfit", fmtMoney(k.grossProfit));
    setText("anGrossMargin", fmtPct(k.grossMarginPct));
    setText("anShippingCollected", fmtMoney(k.shippingCollected));
    setText("anShippingNet", fmtMoney(k.shippingNet));
    setText("anSalaries", fmtMoney(k.salariesSpend));
    setText("anOtherExpenses", fmtMoney(k.otherExpenses));
    setText("anTotalExpenses", fmtMoney(k.totalExpenses));
    setText("anCollected", fmtMoney(k.collected));
    setText("anOutstanding", fmtMoney(k.outstanding));
    setText("anCancelled", `${fmtNumber(k.cancelled)} طلب (${fmtPct(k.cancellationRatePct)})`);

    renderKpiDetail(result);
    renderBreakdown(k);
    renderProducts(result.topProducts);
    renderLedger(result, mode);
    renderStatus(result.statusBreakdown, k.allOrders);
    renderGovernorates(result.governorates);
  }

  function renderKpiDetail(result) {
    const holder = q("anKpiDetail");
    syncMetrics();
    if (!holder) return;
    const detail = buildKpiDetail(result, analytics.state.metric);
    if (!detail) {
      holder.hidden = true;
      holder.innerHTML = "";
      return;
    }
    const statsHtml = detail.stats.map(s => `
      <div class="an-detail-stat">
        <span>${esc(s.label)}</span>
        <strong class="${s.kind === "text" ? "an-text" : toneClass(Number(s.value))}">${esc(formatKind(s.value, s.kind))}</strong>
      </div>`).join("");
    const rowsHtml = detail.rows.length
      ? `<div class="table-responsive"><table class="an-table an-detail-table">
          <thead><tr><th>الفترة</th><th>${esc(detail.primaryLabel)}</th><th>${esc(detail.secondaryLabel)}</th></tr></thead>
          <tbody>${detail.rows.map(r => `
            <tr class="${r.key === currentAnchor() ? "is-current" : ""}">
              <td><strong>${esc(r.label)}</strong></td>
              <td class="an-num">${esc(formatKind(r.value, detail.primaryKind))}</td>
              <td class="an-num">${esc(formatKind(r.secondary, detail.secondaryKind))}</td>
            </tr>`).join("")}</tbody>
        </table></div>`
      : '<p class="an-empty">لا توجد بيانات في الفترات السابقة لهذا المؤشر.</p>';
    holder.hidden = false;
    holder.innerHTML = `
      <div class="an-detail-head">
        <div>
          <h3>${esc(detail.title)}</h3>
          <p class="muted">${esc(detail.subtitle)}</p>
        </div>
        <button type="button" class="an-detail-close" id="anDetailClose" aria-label="إغلاق التفاصيل"><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="an-detail-stats">${statsHtml}</div>
      <h4 class="accounting-subtitle">التفصيل حسب الفترة</h4>
      ${rowsHtml}`;
  }

  function renderBreakdown(k) {
    const holder = q("anBreakdownBars");
    if (!holder) return;
    const rows = [
      { label: "المبيعات", value: k.revenue, cls: "an-bar-revenue", base: Math.max(1, k.revenue) },
      { label: "تكلفة البضاعة", value: k.cogs, cls: "an-bar-cogs", base: Math.max(1, k.revenue) },
      { label: "الإعلانات", value: k.adsSpend, cls: "an-bar-ads", base: Math.max(1, k.revenue) },
      { label: "الشحن", value: k.shippingSpend, cls: "an-bar-shipping", base: Math.max(1, k.revenue) },
      { label: "المرتبات", value: k.salariesSpend, cls: "an-bar-salaries", base: Math.max(1, k.revenue) },
      { label: "مصاريف أخرى", value: k.otherExpenses, cls: "an-bar-other", base: Math.max(1, k.revenue) },
      { label: "صافي الربح", value: k.netProfit, cls: "an-bar-profit", base: Math.max(1, k.revenue) }
    ];
    if (!k.orders && !k.totalExpenses) {
      holder.innerHTML = '<p class="an-empty">لا توجد حركة مالية في هذه الفترة.</p>';
      return;
    }
    holder.innerHTML = rows.map(r => {
      const width = Math.min(100, Math.max(0, Math.round((Math.abs(r.value) / r.base) * 100)));
      const negative = r.value < 0;
      const share = k.revenue > 0 ? fmtPct((r.value / k.revenue) * 100) : "—";
      return `
        <div class="acc-bar-row an-bar-row">
          <div class="acc-bar-label">${esc(r.label)}</div>
          <div class="an-bar-track">
            <div class="acc-bar ${r.cls}${negative ? " negative" : ""}" style="width:${width}%"></div>
          </div>
          <div class="acc-bar-value">${fmtMoney(r.value)} <span class="an-share">${share}</span></div>
        </div>`;
    }).join("");
  }

  function renderProducts(products) {
    const body = q("anProductsBody");
    if (!body) return;
    setText("anProductsCount", products.length ? `${fmtNumber(products.length)} منتج مباع` : "");
    if (!products.length) {
      body.innerHTML = '<tr><td colspan="7" class="an-table-empty">لا توجد مبيعات منتجات في هذه الفترة.</td></tr>';
      return;
    }
    const top = products.slice(0, 10);
    const maxQty = Math.max(1, ...top.map(p => p.qty));
    body.innerHTML = top.map((p, idx) => `
      <tr>
        <td class="an-rank">${idx + 1}</td>
        <td data-label="المنتج">
          <strong>${esc(p.name)}</strong>
          ${p.model ? `<span class="an-sub">${esc(p.model)}</span>` : ""}
        </td>
        <td data-label="الكمية" class="an-num">${fmtNumber(p.qty)}</td>
        <td data-label="الطلبات" class="an-num">${fmtNumber(p.orders)}</td>
        <td data-label="المبيعات" class="an-num">
          <div>${fmtMoney(p.revenue)}</div>
          <div class="an-mini-track"><span style="width:${Math.round((p.qty / maxQty) * 100)}%"></span></div>
        </td>
        <td data-label="الربح" class="an-num ${toneClass(p.profit)}">${fmtMoney(p.profit)}</td>
        <td data-label="الحصة" class="an-num">${fmtPct(p.sharePct)}</td>
      </tr>`).join("");
  }

  function renderLedger(result, mode) {
    const body = q("anLedgerBody");
    if (!body) return;
    setText("anLedgerTitle", LEDGER_TITLES[mode]);
    setText("anLedgerCol", LEDGER_COLUMNS[mode]);
    const none = result.series.every(r => !r.orders && !r.expenses);
    if (none) {
      body.innerHTML = '<tr><td colspan="8" class="an-table-empty">لا توجد حسابات مسجلة في هذه الفترة.</td></tr>';
      return;
    }
    body.innerHTML = result.series.map(row => {
      const active = row.key === result.anchor;
      return `
        <tr class="an-ledger-row${active ? " active" : ""}" data-an-key="${esc(row.key)}" tabindex="0" title="اعرض تفاصيل ${esc(row.label)}">
          <td data-label="${esc(LEDGER_COLUMNS[mode])}">
            <strong>${esc(row.label)}</strong>
            ${mode === "year" ? "" : `<span class="an-sub">${esc(row.key)}</span>`}
          </td>
          <td data-label="الطلبات" class="an-num">${fmtNumber(row.orders)}</td>
          <td data-label="المبيعات" class="an-num">${fmtMoney(row.revenue)}</td>
          <td data-label="تكلفة البضاعة" class="an-num">${fmtMoney(row.cogs)}</td>
          <td data-label="المرتبات" class="an-num">${fmtMoney(row.salaries)}</td>
          <td data-label="المصاريف" class="an-num">${fmtMoney(row.expenses)}</td>
          <td data-label="صافي الربح" class="an-num ${toneClass(row.profit)}"><strong>${fmtMoney(row.profit)}</strong></td>
          <td data-label="الهامش" class="an-num ${toneClass(row.marginPct)}">${fmtPct(row.marginPct)}</td>
        </tr>`;
    }).join("");
  }

  function renderStatus(rows, totalOrders) {
    const holder = q("anStatusBars");
    if (!holder) return;
    if (!rows.length) {
      holder.innerHTML = '<p class="an-empty">لا توجد طلبات في هذه الفترة.</p>';
      return;
    }
    setText("anStatusTotal", `${fmtNumber(totalOrders)} طلب`);
    holder.innerHTML = rows.map(r => {
      const width = Math.max(4, Math.round(r.sharePct));
      const cls = r.status === CANCELLED_STATUS ? "an-status-cancelled" : "an-status-live";
      return `
        <div class="acc-bar-row an-bar-row">
          <div class="acc-bar-label">${esc(r.status)}</div>
          <div class="an-bar-track">
            <div class="acc-bar ${cls}" style="width:${width}%"></div>
          </div>
          <div class="acc-bar-value">${fmtNumber(r.count)} <span class="an-share">${fmtPct(r.sharePct)}</span></div>
        </div>`;
    }).join("");
  }

  function renderGovernorates(rows) {
    const body = q("anGovsBody");
    if (!body) return;
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="3" class="an-table-empty">لا توجد طلبات في هذه الفترة.</td></tr>';
      return;
    }
    body.innerHTML = rows.map(r => `
      <tr>
        <td>${esc(r.gov)}</td>
        <td class="an-num">${fmtNumber(r.orders)}</td>
        <td class="an-num">${fmtMoney(r.revenue)}</td>
      </tr>`).join("");
  }

  function setMode(mode) {
    if (!MODES.includes(mode)) return;
    analytics.state.mode = mode;
    render();
  }

  function exportCsv() {
    const options = analytics._options || {};
    const data = typeof options.getData === "function" ? options.getData() : {};
    const mode = analytics.state.mode;
    const anchor = currentAnchor();
    const result = buildAnalytics({
      orders: data.orders || [],
      orderItems: data.orderItems || [],
      products: data.products || [],
      expenses: data.expenses || [],
      mode,
      anchor
    });

    const lines = [
      ["تقرير التحليلات", result.periodLabel, MODE_LABELS[mode]],
      [],
      ["المؤشر", "القيمة"],
      ["المبيعات", result.kpis.revenue],
      ["عدد الطلبات النشطة", result.kpis.orders],
      ["متوسط قيمة الطلب", Math.round(result.kpis.aov)],
      ["تكلفة البضاعة المباعة", result.kpis.cogs],
      ["الإعلانات", result.kpis.adsSpend],
      ["الشحن (مصاريف)", result.kpis.shippingSpend],
      ["الشحن المحصّل من العملاء", result.kpis.shippingCollected],
      ["المرتبات", result.kpis.salariesSpend],
      ["مصاريف أخرى", result.kpis.otherExpenses],
      ["إجمالي المصاريف", result.kpis.totalExpenses],
      ["صافي الربح", Math.round(result.kpis.netProfit)],
      ["هامش الربح %", Math.round(result.kpis.marginPct * 10) / 10],
      ["ROAS", result.kpis.roas == null ? "" : Math.round(result.kpis.roas * 100) / 100],
      ["المحصّل", result.kpis.collected],
      ["مستحق للتحصيل", result.kpis.outstanding],
      [],
      ["الحسابات حسب الفترة"],
      [LEDGER_COLUMNS[mode], "الطلبات", "المبيعات", "تكلفة البضاعة", "الإعلانات", "الشحن", "المرتبات", "مصاريف أخرى", "صافي الربح", "الهامش %"]
    ];
    result.series.forEach(row => {
      lines.push([
        row.key, row.orders, row.revenue, row.cogs, row.ads, row.shipping,
        row.salaries, row.otherExpenses, row.profit, Math.round(row.marginPct * 10) / 10
      ]);
    });
    lines.push([], ["الأكثر مبيعًا"], ["المنتج", "الموديل", "الكمية", "عدد الطلبات", "المبيعات", "الربح", "الحصة %"]);
    result.topProducts.forEach(p => {
      lines.push([
        p.name, p.model, p.qty, p.orders, p.revenue, Math.round(p.profit),
        Math.round(p.sharePct * 10) / 10
      ]);
    });

    const csv = "\uFEFF" + lines.map(r =>
      r.map(c => `"${String(c == null ? "" : c).replace(/"/g, '""')}"`).join(",")
    ).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `analytics-${mode}-${anchor}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    if (typeof options.toast === "function") options.toast("تم تصدير تقرير التحليلات", "success");
  }

  function bindEvents() {
    if (analytics._bound) return;
    analytics._bound = true;

    document.querySelectorAll(".an-mode-btn").forEach(btn => {
      btn.addEventListener("click", () => setMode(btn.getAttribute("data-mode")));
    });

    document.querySelectorAll(".an-subnav-btn").forEach(btn => {
      btn.addEventListener("click", () => setTool(btn.getAttribute("data-an-tool")));
    });

    document.querySelectorAll(".an-metric-card").forEach(card => {
      const activate = () => setMetric(card.getAttribute("data-an-metric"));
      card.addEventListener("click", activate);
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          activate();
        }
      });
    });
    q("anKpiDetail")?.addEventListener("click", (e) => {
      if (e.target && e.target.closest && e.target.closest("#anDetailClose")) {
        analytics.state.metric = null;
        render();
      }
    });

    const dayInput = q("anDay");
    const monthInput = q("anMonth");
    const yearInput = q("anYear");
    dayInput?.addEventListener("change", () => {
      analytics.state.anchors.day = dayInput.value;
      render();
    });
    monthInput?.addEventListener("change", () => {
      analytics.state.anchors.month = monthInput.value;
      render();
    });
    yearInput?.addEventListener("change", () => {
      analytics.state.anchors.year = yearInput.value;
      render();
    });

    q("btnAnExport")?.addEventListener("click", exportCsv);

    q("btnAnRefresh")?.addEventListener("click", async () => {
      const options = analytics._options || {};
      const btn = q("btnAnRefresh");
      if (btn) btn.disabled = true;
      try {
        if (typeof options.onRefresh === "function") await options.onRefresh();
        render();
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    const ledgerBody = q("anLedgerBody");
    const activateLedgerRow = (target) => {
      const row = target && target.closest ? target.closest("tr[data-an-key]") : null;
      if (!row) return;
      const mode = analytics.state.mode;
      analytics.state.anchors[mode] = row.getAttribute("data-an-key");
      render();
    };
    ledgerBody?.addEventListener("click", (e) => activateLedgerRow(e.target));
    ledgerBody?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        activateLedgerRow(e.target);
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") return;
    });
  }

  analytics.init = function init(options) {
    analytics._options = options || {};
    const t = todayParts();
    analytics.state.mode = "month";
    analytics.state.anchors = {
      day: `${t.y}-${t.m}-${t.d}`,
      month: `${t.y}-${t.m}`,
      year: String(t.y)
    };
    analytics._bound = false;
    bindEvents();
    render();
  };

  analytics.render = render;
  analytics.setMode = setMode;
  analytics.setTool = setTool;
  analytics.setMetric = setMetric;
  analytics.buildKpiDetail = buildKpiDetail;
  analytics.exportCsv = exportCsv;

  global.DiamondAnalytics = analytics;
})(typeof window !== "undefined" ? window : globalThis);

if (typeof module !== "undefined" && module.exports) {
  module.exports = globalThis.DiamondAnalytics;
}
