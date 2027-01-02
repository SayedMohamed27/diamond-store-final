// ============================================================================
// DIAMOND STORE - ADMIN APP DASHBOARD ENGINE (admin-app/app.js)
// ============================================================================

(() => {
  const $ = (id) => document.getElementById(id);
  const config = window.DIAMOND_SUPABASE_CONFIG;
  const isReady = Boolean(
    config?.url &&
    config?.anonKey &&
    !config.url.includes("YOUR-PROJECT-REF") &&
    !config.anonKey.includes("YOUR_SUPABASE")
  );

  const show = (id) => { const el = $(id); if (el) el.hidden = false; };
  const hide = (id) => { const el = $(id); if (el) el.hidden = true; };

  if (!isReady || !window.supabase?.createClient) {
    show("setupNotice");
    return;
  }

  // Initialize client with authenticated session persistence
  const client = window.supabase.createClient(config.url, config.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  });

  // الكمية المتاحة من كل منتج (قطعتان)
  const AVAILABLE_STOCK_QTY = 2;

  // المنتجات الافتراضية لباكدج العروسة (نفس قائمة المتجر عند عدم الحفظ من اللوحة)
  const DEFAULT_BUNDLE_POOL_IDS = ['sk-10085', 'sk-b907', 'sk-999n', 'sk-10071', 'sk-7027n', 'sk-4007', 'sk-09122'];
  let bundlePoolDraft = [];
  let bundleDefaultDraft = [];
  let bundleDraftsReady = false;

  // Admin panel sections (tab keys) and their Arabic labels for per-user permissions
  const ADMIN_SECTIONS = [
    { key: "overview", label: "نظرة عامة" },
    { key: "products", label: "المنتجات" },
    { key: "categories", label: "الأقسام والفئات" },
    { key: "bridal", label: "باكدج العروسة" },
    { key: "orders", label: "الطلبات" },
    { key: "accounting", label: "المحاسبة" },
    { key: "analytics", label: "التحليلات" },
    { key: "invoices", label: "الفواتير" },
    { key: "hero", label: "سلايدر الهيرو" },
    { key: "coupons", label: "الكوبونات" },
    { key: "reviews", label: "التقييمات" },
    { key: "content", label: "محتوى الموقع" },
    { key: "homepage", label: "الصفحة الرئيسية" },
    { key: "settings", label: "إعدادات المتجر" },
  ];
  const ALL_SECTION_KEYS = ADMIN_SECTIONS.map((s) => s.key);
  const sectionLabel = (key) => ADMIN_SECTIONS.find((s) => s.key === key)?.label || key;

  function adminAllowedSections(admin) {
    if (!admin) return [];
    if (admin.role === "super_admin") return [...ALL_SECTION_KEYS];
    // permissions = null means full access (accounts created before permissions existed)
    if (!Array.isArray(admin.permissions)) return [...ALL_SECTION_KEYS];
    return admin.permissions.filter((k) => ALL_SECTION_KEYS.includes(k));
  }

  function applyAdminPermissions(admin) {
    const allowed = new Set(adminAllowedSections(admin));
    document.querySelectorAll(".nav-tab-btn").forEach((btn) => {
      const tab = btn.getAttribute("data-tab");
      if (tab === "users") {
        btn.style.display = admin?.role === "super_admin" ? "" : "none";
        return;
      }
      btn.style.display = allowed.has(tab) ? "" : "none";
    });
    const current = document.querySelector(".tab-section.active")?.id.replace("tab-", "");
    if (!current || !allowed.has(current)) {
      const firstKey = ADMIN_SECTIONS.find((s) => allowed.has(s.key))?.key;
      if (firstKey) window.switchTab(firstKey);
    }
    return allowed;
  }

  // State
  let currentAdmin = null;
  let productsCache = [];
  let categoriesCache = [];
  let ordersCache = [];
  let orderItemsCache = [];
  let expensesCache = [];
  let accAllPeriods = false;
  let heroSlidesCache = [];
  let couponsCache = [];
  let reviewsCache = [];
  let siteContentCache = {};
  let settingsCache = {};
  const GOV_SHIPPING_DEFAULTS = {
    "القاهرة": 40, "الجيزة": 40, "القليوبية": 45, "الإسكندرية": 50,
    "الدقهلية": 55, "الشرقية": 55, "الغربية": 55, "المنوفية": 55,
    "البحيرة": 60, "كفر الشيخ": 60, "دمياط": 60, "بورسعيد": 60,
    "الإسماعيلية": 60, "السويس": 60, "الفيوم": 65, "بني سويف": 65,
    "المنيا": 75, "أسيوط": 80, "سوهاج": 85, "قنا": 90,
    "الأقصر": 95, "أسوان": 100, "البحر الأحمر": 120, "مطروح": 100,
    "الوادي الجديد": 120, "شمال سيناء": 120, "جنوب سيناء": 130
  };
  let selectedOrderId = null;
  let galleryUrls = [];
  let specsData = [];   // [{label, value}]
  let featuresData = []; // [string]

  // Toast Helper
  function showAdminToast(msg, type = "info") {
    const stack = $("adminToastStack");
    if (!stack) return;
    const toast = document.createElement("div");
    toast.className = `admin-toast ${type}`;
    const icon = type === "success" ? "fa-circle-check" : type === "error" ? "fa-circle-xmark" : "fa-circle-info";
    toast.innerHTML = `<i class="fa-solid ${icon}"></i> <span></span>`;
    toast.querySelector("span").textContent = msg;
    stack.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transition = "opacity 0.3s";
      setTimeout(() => toast.remove(), 300);
    }, 3500);
  }

  function formatEGP(num) {
    return (Number(num) || 0).toLocaleString('en-US') + ' ج.م';
  }

  function escapeHTML(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function resolveAdminImageUrl(img) {
    const raw = String(img || '').trim().replace(/(assets\/(?!og-image\.|icons\/)[^"'\s?#]+)\.(?:jpe?g|png)(?=$|[?#])/i, '$1.webp');
    if (!raw) return '../assets/products/airfryer.webp';
    if (/^(https?:|data:|blob:|\/)/i.test(raw)) return raw;
    return '../' + raw.replace(/^\.?\//, '');
  }

  // Modals
  window.openAdminModal = function(id) {
    const el = $(id);
    if (el) el.classList.add("active");
  };

  window.closeAdminModal = function(id) {
    const el = $(id);
    if (el) el.classList.remove("active");
  };

  // Switch Tabs
  window.switchTab = function(tabName) {
    if (currentAdmin) {
      if (tabName === "users" && currentAdmin.role !== "super_admin") return;
      if (tabName !== "users" && !adminAllowedSections(currentAdmin).includes(tabName)) {
        showAdminToast("ليس لديك صلاحية لفتح هذا القسم", "error");
        return;
      }
    }
    document.querySelectorAll(".nav-tab-btn").forEach(btn => {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === tabName);
    });
    document.querySelectorAll(".tab-section").forEach(sec => {
      sec.classList.toggle("active", sec.id === `tab-${tabName}`);
    });
    const activeBtn = document.querySelector(`.nav-tab-btn[data-tab="${tabName}"]`);
    const title = document.getElementById("pageTitle");
    if (activeBtn && title) {
      title.textContent = activeBtn.textContent.replace(/\d+/g, "").trim();
    }
    if (tabName === "accounting") renderAccounting();
    if (tabName === "analytics" && window.DiamondAnalytics) window.DiamondAnalytics.render();
    if (tabName === "invoices") renderInvoicesTable();
    if (tabName === "bridal") renderBundlePicker();
  };

  // Filter the sidebar menu from the header search
  const navSearch = document.getElementById("navSearch");
  if (navSearch) {
    navSearch.addEventListener("input", () => {
      const query = navSearch.value.trim();
      let visible = 0;
      document.querySelectorAll(".nav-tab-btn").forEach((btn) => {
        const matches = !query || btn.textContent.includes(query);
        btn.classList.toggle("nav-hidden", !matches);
        if (matches) visible += 1;
      });
      const empty = document.getElementById("navSearchEmpty");
      if (empty) empty.hidden = visible > 0;
      document.querySelector(".admin-nav-bar")?.classList.toggle("is-searching", Boolean(query));
    });
  }

  // Auth & Session Handling
  async function renderSession(session) {
    if (!session?.user) {
      hide("dashboardPanel");
      show("loginPanel");
      $("appShell").classList.add("auth-mode");
      return;
    }

    try {
      const { data: admin, error } = await client
        .from("admin_users")
        .select("role, active, display_name, permissions")
        .eq("user_id", session.user.id)
        .maybeSingle();

      if (error) {
        hide("dashboardPanel");
        show("loginPanel");
        $("appShell").classList.add("auth-mode");
        $("loginMessage").textContent = "تعذّر الاتصال بالخادم للتحقق من صلاحيات الحساب. تحقق من الإنترنت وحاول مرة أخرى.";
        return;
      }

      if (!admin?.active) {
        await client.auth.signOut();
        hide("dashboardPanel");
        show("loginPanel");
        $("appShell").classList.add("auth-mode");
        $("loginMessage").textContent = "هذا الحساب غير معتمد كمسؤول في المتجر. يرجى التواصل مع مالك المتجر.";
        return;
      }

      currentAdmin = admin;
      hide("loginPanel");
      show("dashboardPanel");
      $("appShell").classList.remove("auth-mode");

      $("signedInAs").textContent = `${(session.user.email || "").split("@")[0]} (${admin.display_name || 'مسؤول المتجر'})`;
      const allowedSections = applyAdminPermissions(admin);
      const isLimited = admin.role !== 'super_admin' && allowedSections.length < ALL_SECTION_KEYS.length;
      $("roleBadge").textContent = admin.role === 'super_admin'
        ? 'مشرف رئيسي (Super Admin)'
        : (isLimited ? `مشرف — ${allowedSections.length} من ${ALL_SECTION_KEYS.length} أقسام` : 'مشرف (Admin)');
      if (admin.role === 'super_admin') loadAdminUsers();

      // Initial data fetch
      await loadAllAdminData();
      startShippingPolling();
    } catch (err) {
      console.error("[Admin App] Session verification error:", err);
      hide("dashboardPanel");
      show("loginPanel");
      $("appShell").classList.add("auth-mode");
      $("loginMessage").textContent = "حدث خطأ أثناء التحقق من صلاحيات الحساب.";
    }
  }

  // Master Data Loader
  async function loadAllAdminData() {
    try {
      await Promise.all([
        loadProducts(),
        loadCategories(),
        loadOrders(),
        loadAccounting(),
        loadInvoices(),
        loadHeroSlides(),
        loadCoupons(),
        loadReviews(),
        loadSiteContent(),
        loadStoreSettings()
      ]);
      renderOverviewKPIs();
      renderAccounting();
      renderInvoicesTable();
      if (window.DiamondAnalytics) window.DiamondAnalytics.render();
    } catch (err) {
      console.error("[Admin App] Master load error:", err);
      showAdminToast("تعذر تحميل بعض البيانات من السيرفر", "error");
    }
  }

  // ==========================================================================
  // 1. PRODUCTS MANAGEMENT
  // ==========================================================================
  async function loadProducts() {
    const { data, error } = await client
      .from("products")
      .select("*")
      .order("sort_order", { ascending: true });

    if (error) {
      console.error("loadProducts error:", error);
      return;
    }

    const costsRes = await client
      .from("product_costs")
      .select("product_id,cost_price");
    if (costsRes.error) console.error("loadProductCosts error:", costsRes.error);
    const costById = new Map(
      (costsRes.data || []).map(c => [String(c.product_id), Number(c.cost_price) || 0])
    );
    productsCache = (data || []).map(p => ({
      ...p,
      cost_price: costById.get(String(p.id)) || 0
    }));

    $("badgeProductsCount").textContent = productsCache.length;
    renderProductsTable();
    if (heroSlidesCache.length) renderHeroSlidesTable();
    renderBundlePicker();
  }

  // ==========================================================================
  // BRIDAL BUNDLE (باكدج العروسة) — اختيار المنتجات من لوحة التحكم
  // ==========================================================================
  function resetBundleDrafts() {
    const savedPool = Array.isArray(settingsCache.bundleProductIds) ? settingsCache.bundleProductIds : [];
    const savedDefaults = Array.isArray(settingsCache.bundleDefaultSelectedIds)
      ? settingsCache.bundleDefaultSelectedIds
      : [];
    const knownIds = new Set(productsCache.map(p => p.id));
    const pool = savedPool.length ? savedPool : DEFAULT_BUNDLE_POOL_IDS;
    bundlePoolDraft = knownIds.size ? pool.filter(id => knownIds.has(id)) : [...pool];
    const defaults = savedDefaults.length ? savedDefaults : pool.slice(0, 3);
    bundleDefaultDraft = defaults.filter(id => bundlePoolDraft.includes(id));
    bundleDraftsReady = true;
  }

  function renderBundlePicker() {
    const picker = $("bundleProductPicker");
    if (!picker) return;
    if (!bundleDraftsReady) resetBundleDrafts();

    const term = ($("bundleSearch")?.value || "").trim().toLowerCase();
    const list = productsCache.filter(p =>
      !term ||
      (p.name && p.name.toLowerCase().includes(term)) ||
      (p.model && String(p.model).toLowerCase().includes(term)) ||
      (p.id && p.id.toLowerCase().includes(term))
    );

    if (!list.length) {
      picker.innerHTML = '<p class="muted" style="padding:18px; text-align:center;">مفيش منتجات مطابقة للبحث.</p>';
      $("bundleCount").textContent = "";
      return;
    }

    const visible = list.slice(0, 80);
    picker.innerHTML = visible.map(p => {
      const inPool = bundlePoolDraft.includes(p.id);
      const isDefault = bundleDefaultDraft.includes(p.id);
      const price = Number(p.price || 0);
      return `
        <div class="bundle-pick-row${inPool ? " picked" : ""}" data-id="${p.id}">
          <input type="checkbox" class="bundle-pool-check" data-id="${p.id}" ${inPool ? "checked" : ""} aria-label="ضمن الباكدج" />
          <img src="${escapeHTML(resolveAdminImageUrl(p.image))}" alt="" width="44" height="44" loading="lazy" onerror="this.src='../assets/products/airfryer.webp'" />
          <div class="bundle-pick-info">
            <strong>${escapeHTML(p.name || p.id)}</strong>
            <span class="muted">${escapeHTML(p.model || p.id)}${price ? " · " + price.toLocaleString("ar-EG") + " ج.م" : ""}</span>
          </div>
          <label class="bundle-default-toggle${inPool ? "" : " disabled"}">
            <input type="checkbox" class="bundle-default-check" data-id="${p.id}" ${isDefault ? "checked" : ""} ${inPool ? "" : "disabled"} />
            <span>أساسي</span>
          </label>
        </div>`;
    }).join("");

    const moreHint = list.length > visible.length
      ? ` · بتعرض ${visible.length} من ${list.length} (استخدم البحث للوصول للباقي)`
      : "";
    $("bundleCount").textContent = `${bundlePoolDraft.length} جهاز داخل الباكدج · ${bundleDefaultDraft.length} أساسي${moreHint}`;
  }

  function toggleBundlePick(id, inPool) {
    const idx = bundlePoolDraft.indexOf(id);
    if (inPool && idx === -1) bundlePoolDraft.push(id);
    if (!inPool && idx !== -1) {
      bundlePoolDraft.splice(idx, 1);
      bundleDefaultDraft = bundleDefaultDraft.filter(x => x !== id);
    }
    renderBundlePicker();
  }

  function toggleBundleDefault(id, isDefault) {
    const idx = bundleDefaultDraft.indexOf(id);
    if (isDefault && idx === -1 && bundlePoolDraft.includes(id)) bundleDefaultDraft.push(id);
    if (!isDefault && idx !== -1) bundleDefaultDraft.splice(idx, 1);
    renderBundlePicker();
  }

  async function saveBundleSettings() {
    if (!bundlePoolDraft.length) {
      showAdminToast("اختر جهازاً واحداً على الأقل للباكدج", "error");
      return;
    }
    const btn = $("btnSaveBundle");
    if (btn) { btn.disabled = true; btn.textContent = "جارٍ الحفظ..."; }

    const updatedData = {
      ...settingsCache,
      bundleEnabled: !!$("setBundleEnabled")?.checked,
      bundleTier2: Number($("setBundleTier2")?.value) || 0,
      bundleTier3: Number($("setBundleTier3")?.value) || 0,
      bundleTier4: Number($("setBundleTier4")?.value) || 0,
      bundleCustomFixedPrice: Number($("setBundleCustomFixedPrice")?.value) || 0,
      bundleProductIds: [...bundlePoolDraft],
      bundleDefaultSelectedIds: [...bundleDefaultDraft]
    };

    const { error } = await client
      .from("store_settings")
      .upsert({ id: "default", data: updatedData, updated_at: new Date().toISOString() });

    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> حفظ الباكدج'; }

    if (error) {
      console.error("saveBundleSettings error:", error);
      showAdminToast("تعذر حفظ الباكدج", "error");
      return;
    }

    settingsCache = updatedData;
    bundleDraftsReady = false;
    markCatalogDirty();
    showAdminToast("تم حفظ باكدج العروسة", "success");
  }


  function renderProductsTable() {
    const body = $("productsTableBody");
    if (!body) return;

    const searchTerm = ($("prodSearchInput")?.value || "").trim().toLowerCase();
    const catFilter = $("prodCategoryFilter")?.value || "all";
    const stockFilter = $("prodStockFilter")?.value || "all";

    const filtered = productsCache.filter(p => {
      const matchSearch = !searchTerm ||
        (p.name && p.name.toLowerCase().includes(searchTerm)) ||
        (p.model && p.model.toLowerCase().includes(searchTerm)) ||
        (p.id && p.id.toLowerCase().includes(searchTerm));
      const matchCat = catFilter === "all" || p.category === catFilter;
      const matchStock = stockFilter === "all" ||
        (stockFilter === "inStock" && p.in_stock) ||
        (stockFilter === "outStock" && !p.in_stock);
      return matchSearch && matchCat && matchStock;
    });

    if (filtered.length === 0) {
      body.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:32px;" class="muted">لا توجد أجهزة مطابقة للبحث أو التصفية.</td></tr>`;
      return;
    }

    body.innerHTML = filtered.map(p => `
      <tr>
        <td>
          <img src="${escapeHTML(resolveAdminImageUrl(p.image))}" alt="${escapeHTML(p.name)}" class="thumb-img" loading="lazy" decoding="async" width="64" height="64" onerror="this.src='../assets/products/airfryer.webp'" />
        </td>
        <td><strong>${escapeHTML(p.model || '—')}</strong></td>
        <td>
          <div style="font-weight:800; max-width:280px;">${escapeHTML(p.name)}</div>
          <div style="font-size:0.75rem; color:var(--text-muted);">${escapeHTML(p.id)}</div>
        </td>
        <td><span class="badge badge-gray">${escapeHTML(p.category_label || p.category)}</span></td>
        <td>
          <div style="font-weight:900; color:var(--brand-dark);">${formatEGP(p.price)}</div>
          ${p.old_price ? `<div style="text-decoration:line-through; font-size:0.75rem; color:var(--text-muted);">${formatEGP(p.old_price)}</div>` : ''}
        </td>
        <td>
          <span style="font-weight:800;">${p.stock_qty ?? AVAILABLE_STOCK_QTY}</span> قطعة
        </td>
        <td>
          <button type="button" class="badge ${p.in_stock ? 'badge-success' : 'badge-danger'}" style="cursor:pointer;" onclick="toggleProductStock('${escapeHTML(p.id)}', ${!p.in_stock})">
            ${p.in_stock ? 'متوفر' : 'غير متوفر'}
          </button>
        </td>
        <td>
          <button type="button" class="badge ${p.is_active !== false ? 'badge-success' : 'badge-gray'}" style="cursor:pointer;" title="${p.is_active !== false ? 'اضغط للإخفاء من الموقع' : 'اضغط للإظهار على الموقع'}" onclick="toggleProductVisibility('${escapeHTML(p.id)}', ${p.is_active === false})">
            ${p.is_active !== false ? 'ظاهر' : 'مخفي'}
          </button>
        </td>
        <td>
          <div class="action-btns">
            <button type="button" class="btn-outline btn-sm" onclick="editProductModal('${escapeHTML(p.id)}')">
              <i class="fa-solid fa-pen-to-square"></i> تعديل
            </button>
            <button type="button" class="btn-danger btn-sm" onclick="deleteProduct('${escapeHTML(p.id)}')">
              <i class="fa-solid fa-trash"></i>
            </button>
          </div>
        </td>
      </tr>
    `).join("");
  }

  window.toggleProductVisibility = async function(id, nextActive) {
    const { error } = await client
      .from("products")
      .update({ is_active: nextActive })
      .eq("id", id);

    if (error) {
      showAdminToast("تعذر تحديث ظهور المنتج على الموقع", "error");
    } else {
      markCatalogDirty();
      showAdminToast(nextActive ? "المنتج ظاهر الآن على الموقع" : "تم إخفاء المنتج من الموقع (يظهر فقط في البحث بكود الصنف أو الاسم)", "success");
      await loadProducts();
      renderOverviewKPIs();
    }
  };

  window.toggleProductStock = async function(id, nextState) {
    const { error } = await client
      .from("products")
      .update({ in_stock: nextState })
      .eq("id", id);

    if (error) {
      showAdminToast("تعذر تحديث حالة المخزون", "error");
    } else {
      markCatalogDirty();
      showAdminToast(`تم تحديث حالة المنتج إلى ${nextState ? 'متوفر' : 'غير متوفر'}`, "success");
      await loadProducts();
      renderOverviewKPIs();
    }
  };

  function subCategoryLabelsFor(catId) {
    const cat = categoriesCache.find(c => c.id === catId);
    const list = (cat && Array.isArray(cat.sub_items)) ? cat.sub_items : [];
    return list.map(s => String((s && s.label) || '').trim()).filter(Boolean);
  }

  function syncCustomCategoryLabel() {
    const isCustom = $("pCategoryLabel").value === "__custom";
    $("pCategoryLabelCustom").style.display = isCustom ? "" : "none";
  }

  function renderSubCategoryOptions(currentLabel) {
    const labels = subCategoryLabelsFor($("pCategory").value);
    const cur = String(currentLabel || "").trim();
    if (cur && !labels.includes(cur)) labels.push(cur);
    $("pCategoryLabel").innerHTML = labels
      .map(l => `<option value="${escapeHTML(l)}">${escapeHTML(l)}</option>`)
      .join("") + '<option value="__custom">أخرى (كتابة يدوية)</option>';
    $("pCategoryLabel").value = cur || labels[0] || "__custom";
    syncCustomCategoryLabel();
  }

  $("pCategory").addEventListener("change", () => renderSubCategoryOptions(""));
  $("pCategoryLabel").addEventListener("change", syncCustomCategoryLabel);

  window.editProductModal = function(id) {
    const p = productsCache.find(x => x.id === id);
    if (!p) return;

    $("productModalTitle").innerHTML = `<i class="fa-solid fa-pen-to-square"></i> تعديل جهاز: ${escapeHTML(p.model || p.name)}`;
    $("pIsEdit").value = "true";
    $("pId").value = p.id;
    $("pId").disabled = true;
    $("pModel").value = p.model || "";
    $("pName").value = p.name || "";
    $("pCategory").value = p.category || "kitchen";
    renderSubCategoryOptions(p.category_label || "");
    $("pPrice").value = p.price || 0;
    $("pOldPrice").value = p.old_price || "";
    $("pCostPrice").value = p.cost_price || 0;
    $("pWattage").value = p.wattage || "";
    $("pCapacity").value = p.capacity || "";
    $("pBadge").value = p.badge || "";
    $("pStockQty").value = Math.min(Number(p.stock_qty ?? AVAILABLE_STOCK_QTY), AVAILABLE_STOCK_QTY);
    $("pImage").value = p.image || "";
    // Gallery: skip the first entry if it is just the main image repeated
    const gallery = Array.isArray(p.gallery) ? p.gallery.filter(Boolean) : [];
    galleryUrls = (gallery.length && gallery[0] === (p.image || "")) ? gallery.slice(1) : gallery;
    renderGalleryRows();
    specsData = (p.specs && typeof p.specs === "object" && !Array.isArray(p.specs))
      ? Object.entries(p.specs).map(([label, value]) => ({ label: String(label), value: String(value) }))
      : [];
    featuresData = Array.isArray(p.features) ? p.features.map((f) => String(f)) : [];
    renderSpecsRows();
    renderFeaturesRows();
    $("pVideoUrl").value = p.video_url || "";
    $("pShortDesc").value = p.short_desc || "";
    $("pInStock").checked = p.in_stock !== false;
    $("pIsActive").checked = p.is_active !== false;

    window.openAdminModal("productModal");
  };

  window.deleteProduct = async function(id) {
    const p = productsCache.find(x => x.id === id);
    if (!confirm(`هل أنت متأكد من حذف المنتج "${p?.name || id}" نهائياً؟`)) return;

    // Deactivate the hero slide first: deleting the product clears hero_slides.product_id.
    await client.from("hero_slides").update({ is_active: false }).eq("product_id", id);

    const { error } = await client
      .from("products")
      .delete()
      .eq("id", id);

    if (error) {
      showAdminToast("تعذر حذف المنتج من قاعدة البيانات", "error");
    } else {
      markCatalogDirty(); showAdminToast("تم حذف المنتج بنجاح", "success");
      await loadProducts();
      if (heroSlidesCache.length) await loadHeroSlides();
      renderOverviewKPIs();
    }
  };

  $("btnAddProduct").addEventListener("click", () => {
    $("productModalTitle").innerHTML = `<i class="fa-solid fa-plus"></i> إضافة جهاز جديد إلى المتجر`;
    $("pIsEdit").value = "false";
    $("pId").value = "";
    $("pId").disabled = false;
    $("productForm").reset();
    renderSubCategoryOptions("");
    $("pCategoryLabelCustom").value = "";
    galleryUrls = [];
    specsData = [];
    featuresData = [];
    renderGalleryRows();
    renderSpecsRows();
    renderFeaturesRows();
    $("pVideoUrl").value = "";
    $("pInStock").checked = true;
    $("pIsActive").checked = true;
    $("pStockQty").value = AVAILABLE_STOCK_QTY;
    window.openAdminModal("productModal");
  });

  // Shared image upload into the product-media bucket (products, categories, sub-categories)
  async function uploadImageToProductMedia(file, folder) {
    const ext = file.name.split('.').pop() || 'jpg';
    const filePath = `${folder}/${folder === 'products' ? 'prod' : 'media'}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}.${ext}`;
    const { error } = await client.storage
      .from("product-media")
      .upload(filePath, file, { upsert: true });
    if (error) {
      console.error("Storage upload error:", error);
      showAdminToast("تعذر رفع الصورة إلى التخزين: " + error.message, "error");
      return null;
    }
    return client.storage.from("product-media").getPublicUrl(filePath).data.publicUrl;
  }

  // Live Font Awesome icon preview next to an icon input
  function wireIconPreview(input, previewEl) {
    if (!input || !previewEl) return;
    const update = () => {
      const icon = (input.value.trim() || "fa-tag").replace(/[^a-zA-Z0-9_-]/g, "");
      previewEl.innerHTML = `<i class="fa-solid ${escapeHTML(icon)}"></i>`;
    };
    input.addEventListener("input", update);
    update();
  }

  $("pImageUpload").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    showAdminToast("جارٍ رفع الصورة إلى مساحة التخزين...", "info");
    const publicUrl = await uploadImageToProductMedia(file, "products");
    if (publicUrl) {
      $("pImage").value = publicUrl;
      showAdminToast("تم رفع الصورة بنجاح وتعيين الرابط", "success");
    }
  });

  // ---- Product gallery (extra images, no limit) ----
  function renderGalleryRows() {
    const list = $("galleryList");
    if (!list) return;
    list.innerHTML = "";
    galleryUrls.forEach((url, index) => {
      const row = document.createElement("div");
      row.className = "gallery-row";
      row.innerHTML = `
        <img class="gallery-thumb" alt="" width="48" height="48" onerror="this.style.visibility='hidden'" />
        <input type="text" class="gallery-url" placeholder="رابط الصورة (https:// أو assets/...)" />
        <label class="btn-outline btn-sm" style="margin:0; cursor:pointer; display:flex; align-items:center; white-space:nowrap;">
          <i class="fa-solid fa-cloud-arrow-up"></i> رفع صورة
          <input type="file" class="gallery-row-upload" accept="image/*" style="display:none;" />
        </label>
        <button type="button" class="gallery-remove" title="إزالة الصورة">&times;</button>`;
      const urlInput = row.querySelector(".gallery-url");
      const thumb = row.querySelector(".gallery-thumb");
      urlInput.value = url || "";
      thumb.src = resolveAdminImageUrl(url);
      urlInput.addEventListener("input", () => {
        galleryUrls[index] = urlInput.value.trim();
        thumb.src = resolveAdminImageUrl(galleryUrls[index]);
        thumb.style.visibility = "visible";
      });
      row.querySelector(".gallery-row-upload").addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        showAdminToast("جارٍ رفع الصورة إلى مساحة التخزين...", "info");
        const publicUrl = await uploadImageToProductMedia(file, "products");
        if (publicUrl) {
          galleryUrls[index] = publicUrl;
          urlInput.value = publicUrl;
          thumb.src = publicUrl;
          thumb.style.visibility = "visible";
          showAdminToast("تم رفع الصورة بنجاح وتعيين الرابط", "success");
        }
      });
      row.querySelector(".gallery-remove").addEventListener("click", () => {
        galleryUrls.splice(index, 1);
        renderGalleryRows();
      });
      list.appendChild(row);
    });
  }

  // The "إضافة صورة" button is a <label for="pGalleryUpload">: the browser opens
  // the file picker natively (a programmatic .click() on a hidden input is
  // unreliable on some mobile browsers), so no JS handler is needed here.

  // Add one row per selected file (multiple selection allowed, no maximum)
  $("pGalleryUpload")?.addEventListener("change", async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    for (const file of files) {
      galleryUrls.push("");
      renderGalleryRows();
      const index = galleryUrls.length - 1;
      showAdminToast("جارٍ رفع الصورة إلى مساحة التخزين...", "info");
      const publicUrl = await uploadImageToProductMedia(file, "products");
      if (publicUrl) {
        galleryUrls[index] = publicUrl;
        renderGalleryRows();
      }
    }
    showAdminToast(`تمت إضافة ${files.length} صورة إلى المعرض`, "success");
  });

  // ---- Product page tabs: specs, features, demo video ----
  const COMMON_SPEC_LABELS = [
    "الضمان", "الشحن", "الموديل", "القدرة الكهربائية", "السعة",
    "الجهد الكهربائي", "بلد الصنع", "اللون", "الخامة", "عدد السرعات",
    "الأبعاد", "الوزن", "السعة اللترية", "نوع التغذية"
  ];

  function renderSpecsChips() {
    const wrap = $("specsChips");
    if (!wrap) return;
    const existing = new Set(specsData.map((s) => (s.label || "").trim()).filter(Boolean));
    wrap.innerHTML = COMMON_SPEC_LABELS
      .filter((l) => !existing.has(l))
      .map((l) => `<button type="button" class="spec-chip" data-label="${l}"><i class="fa-solid fa-plus"></i> ${l}</button>`)
      .join("");
    wrap.querySelectorAll(".spec-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        specsData.push({ label: chip.dataset.label, value: "" });
        renderSpecsRows();
        renderSpecsChips();
        const rows = document.querySelectorAll("#specsList .spec-row");
        rows[rows.length - 1]?.querySelector(".spec-value")?.focus();
      });
    });
  }

  function renderSpecsRows() {
    const list = $("specsList");
    if (!list) return;
    list.innerHTML = "";
    specsData.forEach((item, index) => {
      const row = document.createElement("div");
      row.className = "spec-row";
      row.innerHTML = `
        <input type="text" class="spec-label" placeholder="اسم المواصفة (مثال: القدرة)" />
        <input type="text" class="spec-value" placeholder="القيمة (مثال: 1800 وات)" />
        <button type="button" class="gallery-remove" title="إزالة المواصفة">&times;</button>`;
      const labelInput = row.querySelector(".spec-label");
      const valueInput = row.querySelector(".spec-value");
      labelInput.value = item.label || "";
      valueInput.value = item.value || "";
      labelInput.addEventListener("input", () => { specsData[index].label = labelInput.value.trim(); renderSpecsChips(); });
      valueInput.addEventListener("input", () => { specsData[index].value = valueInput.value.trim(); });
      row.querySelector(".gallery-remove").addEventListener("click", () => {
        specsData.splice(index, 1);
        renderSpecsRows();
        renderSpecsChips();
      });
      list.appendChild(row);
    });
    renderSpecsChips();
  }

  $("btnAddSpecRow")?.addEventListener("click", () => {
    specsData.push({ label: "", value: "" });
    renderSpecsRows();
    const rows = document.querySelectorAll("#specsList .spec-row");
    rows[rows.length - 1]?.querySelector(".spec-label")?.focus();
  });

  function renderFeaturesRows() {
    const list = $("featuresList");
    if (!list) return;
    list.innerHTML = "";
    featuresData.forEach((text, index) => {
      const row = document.createElement("div");
      row.className = "feature-row";
      row.innerHTML = `
        <input type="text" class="feature-text" placeholder="مثال: شاشة رقمية مع مؤقت زمني" />
        <button type="button" class="gallery-remove" title="إزالة الميزة">&times;</button>`;
      const textInput = row.querySelector(".feature-text");
      textInput.value = text || "";
      textInput.addEventListener("input", () => { featuresData[index] = textInput.value.trim(); });
      row.querySelector(".gallery-remove").addEventListener("click", () => {
        featuresData.splice(index, 1);
        renderFeaturesRows();
      });
      list.appendChild(row);
    });
  }

  $("btnAddFeatureRow")?.addEventListener("click", () => {
    featuresData.push("");
    renderFeaturesRows();
    const rows = document.querySelectorAll("#featuresList .feature-row");
    rows[rows.length - 1]?.querySelector(".feature-text")?.focus();
  });

  // Mark the storefront catalog cache stale so the next storefront load in this
  // browser session refetches fresh data instead of serving the 5-minute cache.
  function markCatalogDirty() {
    const stamp = String(Date.now());
    try { localStorage.setItem('diamond_catalog_dirty_at', stamp); } catch (e) {}
    try { sessionStorage.setItem('diamond_catalog_dirty_at', stamp); } catch (e) {}
  }

  // A hero slide that is linked to a product shows that product's current name,
  // price, model, power, capacity and photo, so the slide rows are refreshed as
  // soon as the product is saved here.
  async function syncHeroSlidesForProduct(product) {
    if (!product || !product.id) return;
    const patch = {
      title: product.name,
      model: product.model || "",
      power: product.wattage || "",
      capacity: product.capacity || "",
      image: product.image || ""
    };
    const price = Number(product.price);
    if (price > 0) patch.price = price.toLocaleString("en-US") + " ج.م";
    const { error } = await client.from("hero_slides").update(patch).eq("product_id", product.id);
    if (error) console.error("hero slides sync error:", error);
  }

  $("productForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("btnSaveProduct");
    btn.disabled = true;
    btn.textContent = "جارٍ الحفظ...";

    const isEdit = $("pIsEdit").value === "true";
    const payload = {
      id: $("pId").value.trim(),
      model: $("pModel").value.trim(),
      name: $("pName").value.trim(),
      category: $("pCategory").value,
      category_label: $("pCategoryLabel").value === "__custom"
        ? $("pCategoryLabelCustom").value.trim()
        : $("pCategoryLabel").value,
      price: Number($("pPrice").value) || 0,
      old_price: $("pOldPrice").value ? Number($("pOldPrice").value) : null,
      wattage: $("pWattage").value.trim(),
      capacity: $("pCapacity").value.trim(),
      badge: $("pBadge").value.trim(),
      stock_qty: Math.min(Number($("pStockQty").value) || AVAILABLE_STOCK_QTY, AVAILABLE_STOCK_QTY),
      image: $("pImage").value.trim(),
      gallery: [$("pImage").value.trim(), ...galleryUrls.map((u) => String(u || "").trim()).filter(Boolean)],
      short_desc: $("pShortDesc").value.trim(),
      specs: specsData.reduce((acc, s) => {
        const label = String(s.label || "").trim();
        const value = String(s.value || "").trim();
        if (label && value) acc[label] = value;
        return acc;
      }, {}),
      features: featuresData.map((f) => String(f || "").trim()).filter(Boolean),
      video_url: $("pVideoUrl").value.trim() || null,
      in_stock: $("pInStock").checked,
      is_active: $("pIsActive").checked
    };

    let result;
    if (isEdit) {
      result = await client.from("products").update(payload).eq("id", payload.id);
    } else {
      payload.sort_order = productsCache.length + 1;
      result = await client.from("products").insert(payload);
    }

    btn.disabled = false;
    btn.textContent = "حفظ الجهاز";

    if (result.error) {
      console.error("Save product error:", result.error);
      showAdminToast("حدث خطأ أثناء الحفظ: " + result.error.message, "error");
    } else {
      const costRes = await client
        .from("product_costs")
        .upsert(
          { product_id: payload.id, cost_price: Number($("pCostPrice").value) || 0 },
          { onConflict: "product_id" }
        );
      if (costRes.error) {
        console.error("Save product cost error:", costRes.error);
        showAdminToast("تم حفظ المنتج لكن تعذر حفظ سعر التكلفة", "error");
      } else {
        showAdminToast("تم حفظ بيانات الجهاز بنجاح", "success");
      }
      markCatalogDirty();
      window.closeAdminModal("productModal");
      await syncHeroSlidesForProduct(payload);
      await loadProducts();
      if (heroSlidesCache.length) await loadHeroSlides();
      renderOverviewKPIs();
    }
  });

  // Filter Listeners
  $("prodSearchInput")?.addEventListener("input", renderProductsTable);
  $("prodCategoryFilter")?.addEventListener("change", renderProductsTable);
  $("prodStockFilter")?.addEventListener("change", renderProductsTable);

  // ==========================================================================
  // 2. CATEGORIES MANAGEMENT
  // ==========================================================================
  async function loadCategories() {
    const { data, error } = await client
      .from("categories")
      .select("*")
      .order("sort_order", { ascending: true });

    if (error) {
      console.error("loadCategories error:", error);
      return;
    }

    categoriesCache = data || [];
    renderCategoriesTable();
  }

  function renderCategoriesTable() {
    const body = $("categoriesTableBody");
    if (!body) return;

    body.innerHTML = categoriesCache.map((c, idx) => `
      <tr>
        <td><strong>${escapeHTML(c.id)}</strong></td>
        <td>
          <div style="font-weight:800;">${escapeHTML(c.name)}</div>
          <div style="font-size:0.75rem; color:var(--text-muted);">${escapeHTML(c.subtitle || '')}</div>
        </td>
        <td><i class="fa-solid ${escapeHTML(c.icon || 'fa-tag')}"></i> ${escapeHTML(c.icon || '')}</td>
        <td>
          <span class="badge badge-brand">${Array.isArray(c.sub_items) ? c.sub_items.length : 0} فئات فرعية</span>
        </td>
        <td>
          <button type="button" class="btn-outline btn-sm" title="تحريك لأعلى" ${idx === 0 ? "disabled" : ""} onclick="moveCategory('${escapeHTML(c.id)}', -1)"><i class="fa-solid fa-arrow-up"></i></button>
          <button type="button" class="btn-outline btn-sm" title="تحريك لأسفل" ${idx === categoriesCache.length - 1 ? "disabled" : ""} onclick="moveCategory('${escapeHTML(c.id)}', 1)"><i class="fa-solid fa-arrow-down"></i></button>
        </td>
        <td>
          <span class="badge ${c.is_active === false ? 'badge-danger' : 'badge-success'}">${c.is_active === false ? 'مخفي' : 'ظاهر'}</span>
        </td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn-outline btn-sm" onclick="editSubcategoriesModal('${escapeHTML(c.id)}')">
            <i class="fa-solid fa-pen"></i> تعديل
          </button>
          <button type="button" class="btn-outline btn-sm" onclick="toggleCategoryActive('${escapeHTML(c.id)}')">
            <i class="fa-solid ${c.is_active === false ? 'fa-eye' : 'fa-eye-slash'}"></i>
          </button>
          <button type="button" class="btn-danger btn-sm" onclick="deleteCategory('${escapeHTML(c.id)}')">
            <i class="fa-solid fa-trash"></i>
          </button>
        </td>
      </tr>
    `).join("");
  }

  window.moveCategory = async function(catId, dir) {
    const idx = categoriesCache.findIndex(x => x.id === catId);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= categoriesCache.length) return;

    const a = categoriesCache[idx];
    const b = categoriesCache[swapIdx];
    const { error } = await client.from("categories").upsert([
      { id: a.id, sort_order: b.sort_order },
      { id: b.id, sort_order: a.sort_order }
    ]);
    if (error) {
      showAdminToast("تعذر تغيير الترتيب: " + error.message, "error");
      return;
    }
    await loadCategories();
  };

  window.toggleCategoryActive = async function(catId) {
    const c = categoriesCache.find(x => x.id === catId);
    if (!c) return;
    const next = c.is_active === false;
    const { error } = await client.from("categories").update({ is_active: next }).eq("id", catId);
    if (error) {
      showAdminToast("تعذر التغيير: " + error.message, "error");
      return;
    }
    showAdminToast(next ? "القسم ظاهر في الموقع الآن" : "تم إخفاء القسم من الموقع", "success");
    await loadCategories();
  };

  window.deleteCategory = async function(catId) {
    if (!confirm("سيتم حذف القسم وكل فئاته الفرعية نهائياً. هل أنت متأكد؟")) return;

    // Block the delete while any product still uses this category
    const { count, error: cntError } = await client
      .from("products")
      .select("id", { count: "exact", head: true })
      .eq("category", catId);
    if (!cntError && count > 0) {
      showAdminToast(`لا يمكن حذف القسم: يوجد ${count} جهاز يستخدمه. انقل الأجهزة لقسم آخر أولاً.`, "error");
      return;
    }

    const { error } = await client.from("categories").delete().eq("id", catId);
    if (error) {
      showAdminToast("تعذر الحذف: " + error.message, "error");
      return;
    }
    markCatalogDirty(); showAdminToast("تم حذف القسم", "success");
    await loadCategories();
  };

  // Structured sub-items editor inside the category modal
  function subItemRow(item = {}) {
    const row = document.createElement("div");
    row.className = "subitem-row";
    // Keep the existing sub-item id stable; a new id is only minted if the item has none
    row.dataset.subId = item.id || "";
    row.style.cssText = "display:grid; grid-template-columns: 1.3fr 0.9fr 0.9fr 1.1fr auto; gap:8px; align-items:center;";
    row.innerHTML = `
      <input type="text" class="si-label" placeholder="الاسم (خلاطات)" value="${escapeHTML(item.label || '')}" />
      <input type="text" class="si-query" placeholder="كلمة البحث (خلاط)" value="${escapeHTML(item.query || '')}" />
      <span style="display:flex; gap:4px; align-items:center;">
        <input type="text" class="si-icon" placeholder="fa-blender" value="${escapeHTML(item.icon || 'fa-tag')}" style="min-width:0;" />
        <span class="si-icon-preview" title="معاينة الأيقونة" style="font-size:0.95rem;"></span>
      </span>
      <span style="display:flex; gap:4px; align-items:center; min-width:0;">
        <input type="text" class="si-image" placeholder="رابط الصورة" value="${escapeHTML(item.image || '')}" style="min-width:0;" />
        <label class="btn-outline btn-sm" style="margin:0; cursor:pointer; display:flex; align-items:center;" title="رفع صورة">
          <i class="fa-solid fa-cloud-arrow-up"></i>
          <input type="file" class="si-image-upload" accept="image/*" style="display:none;" />
        </label>
      </span>
      <span style="display:flex; gap:4px;">
        <button type="button" class="btn-outline btn-sm si-up" title="لأعلى"><i class="fa-solid fa-arrow-up"></i></button>
        <button type="button" class="btn-outline btn-sm si-down" title="لأسفل"><i class="fa-solid fa-arrow-down"></i></button>
        <button type="button" class="btn-danger btn-sm si-del" title="حذف"><i class="fa-solid fa-times"></i></button>
      </span>
    `;
    wireIconPreview(row.querySelector(".si-icon"), row.querySelector(".si-icon-preview"));
    row.querySelector(".si-image-upload").addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      showAdminToast("جارٍ رفع الصورة إلى مساحة التخزين...", "info");
      const publicUrl = await uploadImageToProductMedia(file, "categories");
      if (publicUrl) {
        row.querySelector(".si-image").value = publicUrl;
        showAdminToast("تم رفع الصورة بنجاح وتعيين الرابط", "success");
      }
    });
    row.querySelector(".si-del").addEventListener("click", () => row.remove());
    row.querySelector(".si-up").addEventListener("click", () => {
      const list = $("catSubItemsList");
      if (row.previousElementSibling) list.insertBefore(row, row.previousElementSibling);
    });
    row.querySelector(".si-down").addEventListener("click", () => {
      const list = $("catSubItemsList");
      if (row.nextElementSibling) list.insertBefore(row.nextElementSibling, row);
    });
    return row;
  }

  window.editSubcategoriesModal = function(catId) {
    const c = categoriesCache.find(x => x.id === catId);
    if (!c) return;
    $("categoryModalTitle").innerHTML = '<i class="fa-solid fa-layer-group"></i> تعديل القسم والفئات الفرعية';
    $("catIdInput").value = c.id;
    $("catIdInput").readOnly = true;
    $("catNameInput").value = c.name || "";
    $("catIconInput").value = c.icon || "fa-tag";
    $("catImage").value = c.image || "";
    $("catSubtitleInput").value = c.subtitle || "";
    $("catActiveInput").checked = c.is_active !== false;
    $("catFormError").style.display = "none";
    wireIconPreview($("catIconInput"), $("catIconPreview"));

    const list = $("catSubItemsList");
    list.innerHTML = "";
    (Array.isArray(c.sub_items) ? c.sub_items : []).forEach(s => list.appendChild(subItemRow(s)));
    window.openAdminModal("categoryModal");
  };

  $("btnAddCategory")?.addEventListener("click", () => {
    $("categoryModalTitle").innerHTML = '<i class="fa-solid fa-plus"></i> إضافة قسم جديد';
    $("catIdInput").value = "";
    $("catIdInput").readOnly = false;
    $("catNameInput").value = "";
    $("catIconInput").value = "fa-tag";
    $("catImage").value = "";
    $("catSubtitleInput").value = "";
    $("catActiveInput").checked = true;
    $("catFormError").style.display = "none";
    wireIconPreview($("catIconInput"), $("catIconPreview"));
    $("catSubItemsList").innerHTML = "";
    window.openAdminModal("categoryModal");
  });

  $("btnAddSubItem")?.addEventListener("click", () => {
    $("catSubItemsList").appendChild(subItemRow({}));
  });

  // Category image upload into the product-media bucket
  $("catImageUpload")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    showAdminToast("جارٍ رفع الصورة إلى مساحة التخزين...", "info");
    const publicUrl = await uploadImageToProductMedia(file, "categories");
    if (publicUrl) {
      $("catImage").value = publicUrl;
      showAdminToast("تم رفع الصورة بنجاح وتعيين الرابط", "success");
    }
  });

  $("categoryForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errBox = $("catFormError");
    const showCatError = (msg) => {
      errBox.textContent = msg;
      errBox.style.display = "block";
      showAdminToast(msg, "error");
    };
    errBox.style.display = "none";

    // Category code: use what's typed, or auto-generate from the name; never fail silently
    let catId = $("catIdInput").value.trim();
    if (!catId) {
      const slug = $("catNameInput").value.trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 30);
      catId = slug || `cat-${Date.now().toString(36)}`;
      $("catIdInput").value = catId;
    }
    if (!/^[A-Za-z0-9_-]+$/.test(catId)) {
      showCatError("كود القسم يجب أن يكون حروفًا إنجليزية وأرقامًا فقط بدون مسافات (مثال: kitchen)");
      return;
    }
    const isNewCategory = !categoriesCache.some(x => x.id === catId);

    const btn = $("btnSaveCategory");
    btn.disabled = true;
    btn.textContent = "جارٍ الحفظ...";

    const sub_items = Array.from($("catSubItemsList").querySelectorAll(".subitem-row")).map((row, idx) => {
      const label = row.querySelector(".si-label").value.trim() || `فئة ${idx + 1}`;
      const query = row.querySelector(".si-query").value.trim() || label;
      const icon = row.querySelector(".si-icon").value.trim() || "fa-tag";
      const image = row.querySelector(".si-image").value.trim();
      // Keep the stored sub-item id; mint one only for rows that never had an id
      let subId = row.dataset.subId;
      if (!subId) {
        subId = `${catId}-sub-${Date.now().toString(36)}-${idx}`;
        row.dataset.subId = subId;
      }
      return { id: subId, label, query, icon, image };
    });

    const payload = {
      id: catId,
      name: $("catNameInput").value.trim(),
      icon: $("catIconInput").value.trim() || "fa-tag",
      image: $("catImage").value.trim(),
      subtitle: $("catSubtitleInput").value.trim(),
      sub_items,
      is_active: $("catActiveInput").checked
    };
    // New categories go to the end of the list
    if (isNewCategory) {
      payload.sort_order = categoriesCache.reduce((max, c) => Math.max(max, Number(c.sort_order) || 0), 0) + 1;
    }
    const { error } = await client.from("categories").upsert(payload);

    btn.disabled = false;
    btn.innerHTML = `<i class="fa-solid fa-check"></i> حفظ القسم والفئات`;

    if (error) {
      showCatError("تعذر حفظ القسم: " + error.message);
    } else {
      markCatalogDirty(); showAdminToast("تم حفظ بيانات القسم والفئات الفرعية بنجاح", "success");
      window.closeAdminModal("categoryModal");
      await loadCategories();
    }
  });

  // ==========================================================================
  // 3. ORDERS MANAGEMENT
  // ==========================================================================
  // ---- Shipping WhatsApp notifications for new orders ----
  const SHIPPING_NOTIFIED_KEY = "diamond_admin_shipping_notified_v1";
  let shippingPending = [];
  let shippingPollTimer = null;

  function readShippingNotifiedIds() {
    try {
      const raw = JSON.parse(localStorage.getItem(SHIPPING_NOTIFIED_KEY) || "null");
      return Array.isArray(raw) ? raw : null;
    } catch {
      return null;
    }
  }

  function writeShippingNotifiedIds(ids) {
    try {
      localStorage.setItem(SHIPPING_NOTIFIED_KEY, JSON.stringify(ids.slice(-1000)));
    } catch { /* storage unavailable */ }
  }

  function normalizeWaNumber(raw) {
    let digits = String(raw || "").replace(/\D/g, "");
    if (!digits) return "";
    if (digits.startsWith("00")) digits = digits.slice(2);
    if (digits.startsWith("0")) digits = "20" + digits.slice(1);
    else if (digits.length === 10 && digits.startsWith("1")) digits = "20" + digits;
    return digits;
  }

  const DEFAULT_SHIPPING_WHATSAPP = "201507115242";

  function getShippingWhatsappNumber() {
    return normalizeWaNumber(settingsCache.shippingWhatsappNumber || DEFAULT_SHIPPING_WHATSAPP);
  }

  function buildShippingNotifyMessage(o) {
    const created = o.created_at ? new Date(o.created_at).toLocaleString("ar-EG", { dateStyle: "short", timeStyle: "short" }) : "";
    const lines = [
      "🚚 طلب جديد في متجر " + (settingsCache.storeName || "Diamond Store"),
      "رقم الطلب: " + (o.order_code || o.id),
      "العميل: " + (o.customer || ""),
      "الهاتف: " + (o.phone || ""),
      "المحافظة: " + (o.gov || ""),
      "العنوان: " + (o.address || ""),
      "طريقة الدفع: " + (o.payment || ""),
      "الإجمالي: " + Number(o.total || 0).toLocaleString("ar-EG") + " ج.م"
    ];
    if (o.notes) lines.push("ملاحظات: " + o.notes);
    if (created) lines.push("وقت الطلب: " + created);
    return lines.join("\n");
  }

  function buildShippingNotifyLink(o) {
    const phone = getShippingWhatsappNumber();
    if (!phone) return null;
    return `https://wa.me/${phone}?text=${encodeURIComponent(buildShippingNotifyMessage(o))}`;
  }

  function renderShippingNotifyBar() {
    const bar = $("shippingNotifyBar");
    if (!bar) return;
    if (!shippingPending.length) {
      bar.hidden = true;
      bar.innerHTML = "";
      return;
    }
    bar.hidden = false;
    bar.innerHTML = `
      <div class="shipping-notify-head"><i class="fa-brands fa-whatsapp"></i> إشعارات طلبات جديدة لمسؤول الشحن</div>
      ${shippingPending.map(o => {
        const link = buildShippingNotifyLink(o);
        return `<div class="shipping-notify-item">
          <span>طلب <strong>#${escapeHTML(o.order_code || o.id)}</strong> — ${escapeHTML(o.customer || "")}</span>
          ${link
            ? `<a href="${escapeHTML(link)}" target="_blank" rel="noopener noreferrer">إرسال على واتساب</a>`
            : `<span>حدّد رقم واتساب مسؤول الشحن من الإعدادات</span>`}
          <button type="button" data-dismiss="${escapeHTML(o.id)}" title="إخفاء"><i class="fa-solid fa-xmark"></i></button>
        </div>`;
      }).join("")}`;
    bar.querySelectorAll("button[data-dismiss]").forEach(btn => {
      btn.addEventListener("click", () => {
        shippingPending = shippingPending.filter(x => x.id !== btn.dataset.dismiss);
        renderShippingNotifyBar();
      });
    });
  }

  function notifyShippingOrder(o) {
    const link = buildShippingNotifyLink(o);
    if (!link) {
      shippingPending.push(o);
      renderShippingNotifyBar();
      showAdminToast("حدّد رقم واتساب مسؤول الشحن من إعدادات المتجر عشان تصله إشعارات الطلبات", "error");
      return;
    }
    let opened = null;
    try { opened = window.open(link, "_blank", "noopener,noreferrer"); } catch { opened = null; }
    if (!opened) {
      shippingPending.push(o);
      renderShippingNotifyBar();
    }
    showAdminToast(`طلب جديد ${o.order_code || ""} — تم تجهيز إشعار واتساب لمسؤول الشحن`, "info");
  }

  function processNewOrdersForShipping() {
    if (!currentAdmin || !ordersCache.length) return;
    const known = readShippingNotifiedIds();
    if (known === null) {
      // First run: treat existing orders as already handled so old orders don't trigger notifications
      writeShippingNotifiedIds(ordersCache.map(o => o.id));
      return;
    }
    const knownSet = new Set(known);
    const fresh = ordersCache
      .filter(o => !knownSet.has(o.id))
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    if (!fresh.length) return;
    ordersCache.forEach(o => knownSet.add(o.id));
    writeShippingNotifiedIds([...knownSet]);
    if (settingsCache.orderNotifyEnabled === false) return;
    fresh.filter(o => o.status === "جديد").forEach(notifyShippingOrder);
  }

  function startShippingPolling() {
    if (shippingPollTimer) return;
    shippingPollTimer = window.setInterval(() => {
      if (document.visibilityState === "visible" && currentAdmin) loadOrders();
    }, 30000);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && currentAdmin) loadOrders();
    });
  }

  async function loadOrders() {
    const { data, error } = await client
      .from("orders")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("loadOrders error:", error);
      return;
    }

    ordersCache = data || [];
    $("badgeOrdersCount").textContent = ordersCache.length;
    renderOrdersTable();
    renderOverviewOrders();
    processNewOrdersForShipping();
  }

  function getStatusPillClass(status) {
    switch (status) {
      case 'جديد': return 'status-new';
      case 'قيد التجهيز': return 'status-processing';
      case 'تم الشحن': return 'status-shipped';
      case 'تم التوصيل': return 'status-delivered';
      case 'ملغي': return 'status-cancelled';
      case 'مؤجل': return 'status-postponed';
      default: return 'status-new';
    }
  }

  function renderOrdersTable() {
    const body = $("ordersTableBody");
    if (!body) return;

    const searchTerm = ($("orderSearchInput")?.value || "").trim().toLowerCase();
    const statusFilter = $("orderStatusFilter")?.value || "all";

    const filtered = ordersCache.filter(o => {
      const matchSearch = !searchTerm ||
        (o.order_code && o.order_code.toLowerCase().includes(searchTerm)) ||
        (o.customer && o.customer.toLowerCase().includes(searchTerm)) ||
        (o.phone && o.phone.includes(searchTerm));
      const matchStatus = statusFilter === "all" || o.status === statusFilter;
      return matchSearch && matchStatus;
    });

    if (filtered.length === 0) {
      body.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:32px;" class="muted">لا توجد طلبات مطابقة للبحث أو التصفية.</td></tr>`;
      return;
    }

    body.innerHTML = filtered.map(o => `
      <tr>
        <td><strong style="color:var(--brand-dark);">${escapeHTML(o.order_code)}</strong></td>
        <td><strong>${escapeHTML(o.customer)}</strong></td>
        <td><a href="tel:${escapeHTML(o.phone)}" style="color:inherit; text-decoration:none;">${escapeHTML(o.phone)}</a></td>
        <td>${escapeHTML(o.gov)}</td>
        <td><span class="badge badge-gray">${escapeHTML(o.payment)}</span></td>
        <td><strong>${formatEGP(o.total)}</strong></td>
        <td><span class="status-pill ${getStatusPillClass(o.status)}">${escapeHTML(o.status)}</span></td>
        <td style="font-size:0.75rem; color:var(--text-muted);">${new Date(o.created_at).toLocaleDateString('ar-EG')}</td>
        <td>
          <button type="button" class="btn-outline btn-sm" onclick="viewOrderDetailsModal('${escapeHTML(o.id)}')">
            <i class="fa-solid fa-eye"></i> تفاصيل
          </button>
        </td>
      </tr>
    `).join("");
  }

  function renderOverviewOrders() {
    const body = $("overviewOrdersBody");
    if (!body) return;

    const recent = ordersCache.slice(0, 5);
    if (recent.length === 0) {
      body.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:24px;" class="muted">لا توجد طلبات مسجلة بعد في قاعدة البيانات.</td></tr>`;
      return;
    }

    body.innerHTML = recent.map(o => `
      <tr>
        <td><strong style="color:var(--brand-dark);">${escapeHTML(o.order_code)}</strong></td>
        <td><strong>${escapeHTML(o.customer)}</strong></td>
        <td>${escapeHTML(o.gov)}</td>
        <td>${escapeHTML(o.payment)}</td>
        <td><strong>${formatEGP(o.total)}</strong></td>
        <td><span class="status-pill ${getStatusPillClass(o.status)}">${escapeHTML(o.status)}</span></td>
        <td style="font-size:0.75rem; color:var(--text-muted);">${new Date(o.created_at).toLocaleDateString('ar-EG')}</td>
        <td>
          <button type="button" class="row-action" title="تفاصيل الطلب" onclick="viewOrderDetailsModal('${escapeHTML(o.id)}')">
            <i class="fa-solid fa-arrow-up-right-from-square"></i>
          </button>
        </td>
      </tr>
    `).join("");
  }

  function renderTopCategories() {
    const list = $("topCategoriesList");
    if (!list) return;

    const counts = new Map();
    productsCache.forEach(p => {
      const key = p.category_label || p.category;
      if (!key) return;
      counts.set(key, (counts.get(key) || 0) + 1);
    });

    if (counts.size === 0) {
      list.innerHTML = `<p class="muted" style="font-size:0.82rem; margin:0;">لا توجد منتجات بعد.</p>`;
      return;
    }

    const groups = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const max = groups[0][1] || 1;
    const palette = ["#EA580C", "#0EA5E9", "#15803D", "#B45309"];

    list.innerHTML = groups.map(([name, count], i) => `
      <div class="top-cat-row">
        <span class="top-cat-dot" style="background:${palette[i % palette.length]}"></span>
        <div class="top-cat-body">
          <strong class="top-cat-name">${escapeHTML(name)}</strong>
          <span class="top-cat-bar"><i style="width:${Math.round((count / max) * 100)}%; background:${palette[i % palette.length]}"></i></span>
        </div>
        <span class="top-cat-count">${count}</span>
      </div>
    `).join("");
  }

  window.viewOrderDetailsModal = async function(orderId) {
    selectedOrderId = orderId;
    const o = ordersCache.find(x => x.id === orderId);
    if (!o) return;

    $("modalOrderCode").textContent = o.order_code;
    $("modalOrderStatusSelect").value = o.status;

    // Fetch order items from public.order_items
    const { data: items, error } = await client
      .from("order_items")
      .select("*")
      .eq("order_id", orderId);

    const itemsList = items || [];
    const { data: orderInvoice } = await client
      .from("invoices")
      .select("id, invoice_no")
      .eq("order_id", orderId)
      .maybeSingle();
    const waPhone = o.phone.startsWith("0") ? "2" + o.phone : o.phone;
    const waText = `مرحباً ${o.customer}، نتواصل معك من متجر Diamond Store بخصوص طلبك رقم ${o.order_code}`;
    $("modalOrderWaBtn").href = `https://wa.me/${waPhone}?text=${encodeURIComponent(waText)}`;

    let receiptSignedUrl = null;
    if (o.payment_screenshot_path) {
      const { data: signedData } = await client.storage
        .from("payment-proofs")
        .createSignedUrl(o.payment_screenshot_path, 3600);
      if (signedData?.signedUrl) {
        receiptSignedUrl = signedData.signedUrl;
      }
    }

    $("modalOrderDetailsBody").innerHTML = `
      <div style="background:#FAF8F5; border:1px solid var(--border); border-radius:12px; padding:16px; margin-bottom:16px; font-size:0.88rem;">
        <div style="display:grid; grid-template-columns:repeat(2, 1fr); gap:10px;">
          <div><strong>الاسم:</strong> ${escapeHTML(o.customer)}</div>
          <div><strong>الهاتف:</strong> ${escapeHTML(o.phone)}</div>
          <div><strong>المحافظة:</strong> ${escapeHTML(o.gov)}</div>
          <div><strong>العنوان:</strong> ${escapeHTML(o.address)}</div>
          <div><strong>طريقة الدفع:</strong> ${escapeHTML(o.payment)}</div>
          <div><strong>تاريخ الطلب:</strong> ${new Date(o.created_at).toLocaleString('ar-EG')}</div>
          ${o.transfer_ref ? `<div style="grid-column:span 2;"><strong>رقم إيصال التحويل:</strong> ${escapeHTML(o.transfer_ref)}</div>` : ''}
          ${receiptSignedUrl ? `<div style="grid-column:span 2; margin-top:4px;"><strong>صورة إيصال التحويل:</strong> <a href="${escapeHTML(receiptSignedUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--brand-dark); font-weight:800;">فتح صورة الإيصال في تبويب جديد</a></div>` : ''}
          ${o.notes ? `<div style="grid-column:span 2;"><strong>ملاحظات العميل:</strong> ${escapeHTML(o.notes)}</div>` : ''}
        </div>
      </div>

      <h4 style="margin-bottom:8px; font-size:0.95rem;">المنتجات المطلوبة:</h4>
      <div class="table-responsive" style="margin-bottom:16px;">
        <table>
          <thead>
            <tr>
              <th>المنتج</th>
              <th>الموديل</th>
              <th>الكمية</th>
              <th>سعر القطعة</th>
              <th>الإجمالي</th>
            </tr>
          </thead>
          <tbody>
            ${itemsList.map(it => `
              <tr>
                <td><strong>${escapeHTML(it.name)}</strong></td>
                <td>${escapeHTML(it.model || '—')}</td>
                <td>${it.qty}</td>
                <td>${formatEGP(it.unit_price)}</td>
                <td><strong>${formatEGP(it.line_total)}</strong></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <div style="background:#fff; border:1.5px solid var(--border); border-radius:12px; padding:14px; text-align:left;">
        <div style="display:flex; justify-content:space-between; margin-bottom:4px; font-size:0.86rem;">
          <span>المجموع الفرعي:</span>
          <span>${formatEGP(o.subtotal)}</span>
        </div>
        ${o.discount > 0 ? `
          <div style="display:flex; justify-content:space-between; margin-bottom:4px; color:var(--brand-dark); font-size:0.86rem; font-weight:800;">
            <span>الخصم المطبق:</span>
            <span>- ${formatEGP(o.discount)}</span>
          </div>
        ` : ''}
        <div style="display:flex; justify-content:space-between; margin-bottom:4px; font-size:0.86rem;">
          <span>مصاريف الشحن:</span>
          <span>مجاني (0 ج.م)</span>
        </div>
        <div style="display:flex; justify-content:space-between; font-size:1.1rem; font-weight:900; color:var(--text-dark); border-top:1px solid var(--border); padding-top:8px; margin-top:6px;">
          <span>الإجمالي النهائي:</span>
          <span>${formatEGP(o.total)}</span>
        </div>
      </div>

      ${orderInvoice ? `
        <div style="margin-top:12px;">
          <button type="button" class="btn-primary btn-sm order-invoice-btn" data-invoice-id="${escapeHTML(orderInvoice.id)}">
            <i class="fa-solid fa-file-invoice"></i> فاتورة الطلب ${escapeHTML(orderInvoice.invoice_no)}
          </button>
        </div>
      ` : ''}
    `;

    window.openAdminModal("orderModal");
  };

  $("btnUpdateOrderStatus")?.addEventListener("click", async () => {
    if (!selectedOrderId) return;
    const newStatus = $("modalOrderStatusSelect").value;
    const btn = $("btnUpdateOrderStatus");
    btn.disabled = true;
    btn.textContent = "جارٍ التحديث...";

    const { error } = await client
      .from("orders")
      .update({ status: newStatus })
      .eq("id", selectedOrderId);

    btn.disabled = false;
    btn.textContent = "تحديث";

    if (error) {
      showAdminToast("تعذر تحديث حالة الطلب: " + error.message, "error");
    } else {
      showAdminToast(`تم تحديث حالة الطلب إلى "${newStatus}" وتسجيل السجل`, "success");
      await loadOrders();
      renderOverviewKPIs();
    }
  });

  $("btnNotifyShipping")?.addEventListener("click", () => {
    if (!selectedOrderId) return;
    const o = ordersCache.find(x => x.id === selectedOrderId);
    if (!o) return;
    const link = buildShippingNotifyLink(o);
    if (!link) {
      showAdminToast("حدّد رقم واتساب مسؤول الشحن من إعدادات المتجر", "error");
      return;
    }
    window.open(link, "_blank", "noopener,noreferrer");
  });

  $("btnCancelAllOrders")?.addEventListener("click", async () => {
    const targets = ordersCache.filter(o => o.status !== "ملغي");
    if (!targets.length) {
      showAdminToast("لا توجد طلبات غير ملغاة حالياً", "info");
      return;
    }
    if (!window.confirm(`سيتم تغيير حالة ${targets.length} طلب إلى "ملغي". هل تريد المتابعة؟`)) return;
    const btn = $("btnCancelAllOrders");
    btn.disabled = true;
    const ids = targets.map(o => o.id);
    let failed = null;
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await client
        .from("orders")
        .update({ status: "ملغي" })
        .in("id", ids.slice(i, i + 100));
      if (error) { failed = error; break; }
    }
    const known = new Set(readShippingNotifiedIds() || []);
    ids.forEach(id => known.add(id));
    writeShippingNotifiedIds([...known]);
    btn.disabled = false;
    if (failed) {
      showAdminToast("تعذر إلغاء بعض الطلبات: " + failed.message, "error");
    } else {
      showAdminToast(`تم إلغاء ${ids.length} طلب`, "success");
    }
    await loadOrders();
    renderOverviewKPIs();
  });

  $("btnRefreshOrders")?.addEventListener("click", loadOrders);
  $("orderSearchInput")?.addEventListener("input", renderOrdersTable);
  $("orderStatusFilter")?.addEventListener("change", renderOrdersTable);

  // ==========================================================================
  // 4. HERO SLIDES MANAGEMENT
  // ==========================================================================
  async function loadHeroSlides() {
    const { data, error } = await client
      .from("hero_slides")
      .select("*")
      .order("sort_order", { ascending: true });

    if (error) {
      console.error("loadHeroSlides error:", error);
      return;
    }

    heroSlidesCache = data || [];
    renderHeroSlidesTable();
  }

  function heroProductById(productId) {
    return productsCache.find(p => String(p.id) === String(productId)) || null;
  }

  const HERO_PARTS_LIMIT = 4;

  function heroPartFieldsMap() {
    const map = settingsCache && settingsCache.heroPartFields;
    return map && typeof map === "object" ? map : {};
  }

  function heroSpecKeys(product) {
    const specs = (product && product.specs) || {};
    return Object.keys(specs).filter(key => String(specs[key] == null ? "" : specs[key]).trim());
  }

  // The hero reads these picks straight from store_settings, so a ticked box is
  // saved on the spot instead of waiting for the slide's own save button.
  // Writes go through a queue: ticking four boxes quickly must not let an earlier
  // write land last and leave the hero showing three.
  let heroPartsSaveQueue = Promise.resolve();

  async function writeHeroPartsFields(slideId, picked) {
    if (!slideId) return null;
    if (!settingsCache) {
      const { data } = await client.from("store_settings").select("data").eq("id", "default").maybeSingle();
      settingsCache = (data && typeof data.data === "object" && data.data) || {};
    }
    const fieldMap = { ...heroPartFieldsMap() };
    if (picked.length) fieldMap[slideId] = picked;
    else delete fieldMap[slideId];
    const nextSettings = { ...settingsCache, heroPartFields: fieldMap };
    const { error } = await client.from("store_settings").upsert({ id: "default", data: nextSettings });
    if (!error) {
      settingsCache = nextSettings;
      markCatalogDirty();
    }
    return error;
  }

  function saveHeroPartsFields(slideId, picked) {
    const run = heroPartsSaveQueue.then(() => writeHeroPartsFields(slideId, picked));
    heroPartsSaveQueue = run.catch(() => {});
    return run;
  }

  function updateHeroPartsLimit() {
    const boxes = Array.from(document.querySelectorAll("#hsPartsPicker input[type=checkbox]"));
    if (!boxes.length) return;
    const checked = boxes.filter(box => box.checked);
    boxes.forEach(box => { box.disabled = !box.checked && checked.length >= HERO_PARTS_LIMIT; });
    const counter = $("hsPartsCounter");
    if (counter) counter.textContent = `${checked.length} / ${HERO_PARTS_LIMIT} محددة`;
  }

  function renderHeroPartsPicker(product, selected) {
    const box = $("hsPartsPicker");
    if (!box) return;
    const keys = heroSpecKeys(product);
    const picked = new Set((selected || []).filter(key => keys.includes(key)));
    if (!product) {
      box.innerHTML = '<p class="hs-parts-hint">اختر منتجاً أولاً لعرض حقول جدوله الفني.</p>';
      return;
    }
    if (!keys.length) {
      box.innerHTML = '<p class="hs-parts-hint">المنتج ده مالوش حقول في الجدول الفني، فالهيرو هيستخدم الوصف.</p>';
      return;
    }
    box.innerHTML = keys.map(key => `
      <label class="hs-part-option">
        <input type="checkbox" value="${escapeHTML(key)}" ${picked.has(key) ? "checked" : ""} />
        <span><strong>${escapeHTML(key)}</strong><em>${escapeHTML(String(product.specs[key]).slice(0, 46))}</em></span>
      </label>
    `).join("") + `<p class="hs-parts-hint" id="hsPartsCounter"></p>`;
    updateHeroPartsLimit();
  }

  function formatHeroPrice(value) {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return "";
    return num.toLocaleString("en-US") + " ج.م";
  }

  function populateHeroCategorySelect(selectedCategory) {
    const sel = $("hsCategorySelect");
    if (!sel) return;
    const options = categoriesCache
      .filter(c => c.id !== "contact")
      .map(c => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.name)}</option>`)
      .join("");
    sel.innerHTML = `<option value="">— اختر قسماً —</option>${options}`;
    sel.value = selectedCategory || "";
  }

  function populateHeroProductSelect(categoryId, selectedProduct) {
    const sel = $("hsProductSelect");
    if (!sel) return;
    const list = productsCache
      .filter(p => !categoryId || p.category === categoryId)
      .filter(p => p.is_active !== false)
      .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "ar"));
    const options = list.map(p => {
      const label = `${p.name || p.id}${p.model ? " · " + p.model : ""}`;
      return `<option value="${escapeHTML(p.id)}">${escapeHTML(label)}</option>`;
    }).join("");
    sel.innerHTML = `<option value="">— بدون ربط بمنتج —</option>${options}`;
    sel.value = selectedProduct || "";
  }

  function autofillHeroFromProduct(product) {
    if (!product) return;
    $("hsTitleInput").value = product.name || "";
    $("hsSubtitleInput").value = String(product.short_desc || "").split("\n")[0].slice(0, 220);
    $("hsModelInput").value = product.model || "";
    $("hsPriceInput").value = formatHeroPrice(product.price);
    $("hsPowerInput").value = product.wattage || "";
    $("hsCapacityInput").value = product.capacity || "";
    $("hsImageInput").value = product.image || "";
    if (product.category) populateHeroCategorySelect(product.category);
  }

  function renderHeroSlidesTable() {
    const body = $("heroSlidesTableBody");
    if (!body) return;

    if (!heroSlidesCache.length) {
      body.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:24px;" class="muted">لا توجد شرائح — اضغط «إضافة شريحة».</td></tr>`;
      return;
    }

    body.innerHTML = heroSlidesCache.map((s, idx) => {
      const linked = s.product_id ? heroProductById(s.product_id) : null;
      return `
      <tr>
        <td data-label="الترتيب">
          <strong style="display:block;">#${escapeHTML(s.num || String(idx + 1))}</strong>
          <div style="display:flex; gap:4px; margin-top:4px;">
            <button type="button" class="btn-outline btn-sm" title="تحريك لأعلى" ${idx === 0 ? "disabled" : ""} onclick="moveHeroSlide('${escapeHTML(s.id)}', -1)"><i class="fa-solid fa-arrow-up"></i></button>
            <button type="button" class="btn-outline btn-sm" title="تحريك لأسفل" ${idx === heroSlidesCache.length - 1 ? "disabled" : ""} onclick="moveHeroSlide('${escapeHTML(s.id)}', 1)"><i class="fa-solid fa-arrow-down"></i></button>
          </div>
        </td>
        <td data-label="الصورة">
          <img src="${escapeHTML(resolveAdminImageUrl(s.image))}" alt="${escapeHTML(s.title)}" class="thumb-img" loading="lazy" decoding="async" width="64" height="64" onerror="this.src='../assets/products/airfryer.webp'" />
        </td>
        <td data-label="المنتج" style="max-width:220px;">
          ${linked
            ? `<div style="font-weight:700; font-size:0.82rem;">${escapeHTML(linked.name)}</div><div style="font-size:0.72rem; color:var(--text-muted);">${escapeHTML(linked.category_label || linked.category || "")}</div>`
            : `<span class="muted" style="font-size:0.8rem;">${s.product_id ? escapeHTML(s.product_id) : "غير مرتبطة بمنتج"}</span>`}
        </td>
        <td data-label="العنوان">
          <div style="font-weight:800; max-width:280px;">${escapeHTML(s.title)}</div>
          <div style="font-size:0.75rem; color:var(--text-muted);">${escapeHTML(s.subtitle || "")}</div>
        </td>
        <td data-label="الموديل"><strong>${escapeHTML(s.model || "—")}</strong></td>
        <td data-label="السعر"><strong style="color:var(--brand-dark);">${escapeHTML(s.price || "")}</strong></td>
        <td data-label="الحالة">
          <button type="button" class="badge ${s.is_active === false ? "badge-danger" : "badge-success"}" style="border:0; cursor:pointer;" onclick="toggleHeroSlide('${escapeHTML(s.id)}', ${s.is_active === false})">
            ${s.is_active === false ? "مخفية" : "مفعلة"}
          </button>
        </td>
        <td data-label="إجراءات" style="white-space:nowrap;">
          <span class="hero-row-actions" style="display:flex; gap:8px; flex-wrap:nowrap;">
          <button type="button" class="btn-outline btn-sm" onclick="editHeroSlideModal('${escapeHTML(s.id)}')">
            <i class="fa-solid fa-pen"></i> تعديل
          </button>
          <button type="button" class="btn-outline btn-sm" style="color:var(--danger);" title="حذف" onclick="deleteHeroSlide('${escapeHTML(s.id)}')">
            <i class="fa-solid fa-trash"></i>
          </button>
          </span>
        </td>
      </tr>`;
    }).join("");
  }

  window.editHeroSlideModal = function(slideId) {
    const s = heroSlidesCache.find(x => String(x.id) === String(slideId));
    if (!s) return;
    $("heroSlideModalTitle").innerHTML = `<i class="fa-solid fa-images"></i> تعديل شريحة الهيرو`;
    $("hsIdInput").value = s.id;
    populateHeroCategorySelect(
      (categoriesCache.some(c => c.id === s.category_id) ? s.category_id : "")
      || heroProductById(s.product_id)?.category
      || ""
    );
    populateHeroProductSelect($("hsCategorySelect").value, s.product_id || "");
    $("hsTitleInput").value = s.title || "";
    $("hsSubtitleInput").value = s.subtitle || "";
    $("hsTagInput").value = s.tag || "";
    $("hsModelInput").value = s.model || "";
    $("hsPriceInput").value = s.price || "";
    $("hsPowerInput").value = s.power || "";
    $("hsCapacityInput").value = s.capacity || "";
    $("hsImageInput").value = s.image || "";
    $("hsSortInput").value = Number(s.sort_order) || heroSlidesCache.length + 1;
    $("hsNumInput").value = s.num || "";
    $("hsActiveInput").checked = s.is_active !== false;
    renderHeroPartsPicker(heroProductById(s.product_id), heroPartFieldsMap()[String(s.id)] || []);
    window.openAdminModal("heroSlideModal");
  };

  window.addHeroSlideModal = function() {
    const nextSort = heroSlidesCache.reduce((m, s) => Math.max(m, Number(s.sort_order) || 0), 0) + 1;
    $("heroSlideModalTitle").innerHTML = `<i class="fa-solid fa-plus"></i> شريحة هيرو جديدة`;
    $("heroSlideForm").reset();
    $("hsIdInput").value = `hero-${String(nextSort).padStart(2, "0")}-${Date.now().toString().slice(-5)}`;
    populateHeroCategorySelect("");
    populateHeroProductSelect("", "");
    $("hsSortInput").value = nextSort;
    $("hsNumInput").value = String(nextSort).padStart(2, "0");
    $("hsActiveInput").checked = true;
    renderHeroPartsPicker(null, []);
    window.openAdminModal("heroSlideModal");
  };

  window.deleteHeroSlide = async function(slideId) {
    if (!window.confirm("حذف الشريحة نهائيًا من سلايدر الهيرو؟")) return;
    const { error } = await client.from("hero_slides").delete().eq("id", slideId);
    if (error) {
      showAdminToast("تعذر حذف الشريحة: " + error.message, "error");
      return;
    }
    markCatalogDirty();
    showAdminToast("تم حذف الشريحة", "success");
    await loadHeroSlides();
  };

  window.toggleHeroSlide = async function(slideId, nextActive) {
    const { error } = await client.from("hero_slides").update({ is_active: nextActive }).eq("id", slideId);
    if (error) {
      showAdminToast("تعذر تغيير حالة الشريحة: " + error.message, "error");
      return;
    }
    markCatalogDirty();
    await loadHeroSlides();
  };

  window.moveHeroSlide = async function(slideId, direction) {
    const idx = heroSlidesCache.findIndex(x => String(x.id) === String(slideId));
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= heroSlidesCache.length) return;
    const a = heroSlidesCache[idx];
    const b = heroSlidesCache[swapIdx];
    const [errA, errB] = await Promise.all([
      client.from("hero_slides").update({ sort_order: Number(b.sort_order) }).eq("id", a.id),
      client.from("hero_slides").update({ sort_order: Number(a.sort_order) }).eq("id", b.id)
    ]).then(rs => rs.map(r => r.error));
    if (errA || errB) {
      showAdminToast("تعذر تغيير الترتيب", "error");
      return;
    }
    markCatalogDirty();
    await loadHeroSlides();
  };

  $("btnAddHeroSlide")?.addEventListener("click", () => window.addHeroSlideModal());

  $("hsCategorySelect")?.addEventListener("change", (e) => {
    const currentProduct = $("hsProductSelect").value;
    populateHeroProductSelect(e.target.value, currentProduct);
  });

  $("hsProductSelect")?.addEventListener("change", (e) => {
    const product = heroProductById(e.target.value);
    autofillHeroFromProduct(product);
    renderHeroPartsPicker(product, []);
  });

  $("hsPartsPicker")?.addEventListener("change", async (e) => {
    if (!e.target.matches("input[type=checkbox]")) return;
    const boxes = Array.from(document.querySelectorAll("#hsPartsPicker input[type=checkbox]:checked"));
    if (boxes.length > HERO_PARTS_LIMIT) {
      e.target.checked = false;
      showAdminToast(`الحد الأقصى ${HERO_PARTS_LIMIT} أسهم للشرح`, "error");
    }
    updateHeroPartsLimit();
    const slideId = $("hsIdInput")?.value.trim();
    const picked = Array.from(document.querySelectorAll("#hsPartsPicker input[type=checkbox]:checked"))
      .map(box => box.value)
      .slice(0, HERO_PARTS_LIMIT);
    const error = await saveHeroPartsFields(slideId, picked);
    if (error) showAdminToast("تعذّر حفظ أسهم الشرح: " + error.message, "error");
    else showAdminToast("اتحفظت أسهم الشرح — هتظهر في الهيرو على طول", "success");
  });

  $("heroSlideForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const slideId = $("hsIdInput").value.trim();
    if (!slideId) return;

    const btn = $("btnSaveHeroSlide");
    btn.disabled = true;
    btn.textContent = "جارٍ الحفظ...";

    const payload = {
      title: $("hsTitleInput").value.trim(),
      subtitle: $("hsSubtitleInput").value.trim(),
      tag: $("hsTagInput").value.trim(),
      model: $("hsModelInput").value.trim(),
      price: $("hsPriceInput").value.trim(),
      power: $("hsPowerInput").value.trim(),
      capacity: $("hsCapacityInput").value.trim(),
      image: $("hsImageInput").value.trim(),
      product_id: $("hsProductSelect").value || null,
      category_id: $("hsCategorySelect").value || heroProductById($("hsProductSelect").value)?.category || null,
      sort_order: Number($("hsSortInput").value) || heroSlidesCache.length + 1,
      num: $("hsNumInput").value.trim() || String(Number($("hsSortInput").value) || heroSlidesCache.length + 1).padStart(2, "0"),
      is_active: $("hsActiveInput").checked
    };

    const isExisting = heroSlidesCache.some(s => String(s.id) === slideId);
    const { error } = isExisting
      ? await client.from("hero_slides").update(payload).eq("id", slideId)
      : await client.from("hero_slides").insert({ id: slideId, ...payload });

    btn.disabled = false;
    btn.innerHTML = `<i class="fa-solid fa-check"></i> حفظ الشريحة`;

    if (error) {
      showAdminToast("تعذر حفظ الشريحة: " + error.message, "error");
    } else {
      const picked = Array.from(document.querySelectorAll("#hsPartsPicker input[type=checkbox]:checked"))
        .map(box => box.value)
        .slice(0, HERO_PARTS_LIMIT);
      const fieldsError = await saveHeroPartsFields(slideId, picked);
      markCatalogDirty();
      showAdminToast(
        fieldsError
          ? "تم حفظ الشريحة بس تعذّر حفظ أسهم الشرح: " + fieldsError.message
          : isExisting ? "تم تحديث شريحة الهيرو بنجاح" : "تمت إضافة شريحة هيرو جديدة",
        fieldsError ? "error" : "success"
      );
      window.closeAdminModal("heroSlideModal");
      await loadHeroSlides();
    }
  });

  // ==========================================================================
  // 5. COUPONS MANAGEMENT
  // ==========================================================================
  async function loadCoupons() {
    const { data, error } = await client
      .from("coupons")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("loadCoupons error:", error);
      return;
    }

    couponsCache = data || [];
    renderCouponsTable();
  }

  function renderCouponsTable() {
    const body = $("couponsTableBody");
    if (!body) return;

    body.innerHTML = couponsCache.map(c => `
      <tr>
        <td><strong style="color:var(--brand-dark); font-size:1rem;">${escapeHTML(c.code)}</strong></td>
        <td><span class="badge badge-gray">${c.discount_type === 'percent' ? 'نسبة مئوية' : 'خصم ثابت'}</span></td>
        <td><strong>${c.discount_type === 'percent' ? c.discount_value + '%' : formatEGP(c.discount_value)}</strong></td>
        <td>${c.min_order_total > 0 ? formatEGP(c.min_order_total) : 'بدون حد أدنى'}</td>
        <td>${c.used_count || 0} مرات</td>
        <td>
          <button type="button" class="badge ${c.is_active ? 'badge-success' : 'badge-danger'}" style="border:0; cursor:pointer;" title="${c.is_active ? 'اضغط لإيقاف الكود مؤقتاً' : 'اضغط لتفعيل الكود'}" onclick="toggleCoupon('${escapeHTML(c.code)}')">
            ${c.is_active ? 'مفعل' : 'معطل'}
          </button>
        </td>
        <td>
          <button type="button" class="btn-brand btn-sm" onclick="toggleCoupon('${escapeHTML(c.code)}')" title="${c.is_active ? 'إيقاف التفعيل' : 'تفعيل'}">
            <i class="fa-solid ${c.is_active ? 'fa-toggle-on' : 'fa-toggle-off'}"></i>
            ${c.is_active ? 'إيقاف' : 'تفعيل'}
          </button>
          <button type="button" class="btn-danger btn-sm" onclick="deleteCoupon('${escapeHTML(c.code)}')">
            <i class="fa-solid fa-trash"></i>
          </button>
        </td>
      </tr>
    `).join("");
  }

  $("btnAddCoupon")?.addEventListener("click", async () => {
    const code = prompt("أدخل كود الخصم الجديد (مثال: SUMMER10):");
    if (!code) return;
    const val = prompt("أدخل نسبة الخصم المئوية (مثال: 10):", "10");
    if (!val) return;

    const { error } = await client
      .from("coupons")
      .insert({
        code: code.trim().toUpperCase(),
        discount_type: "percent",
        discount_value: Number(val) || 10,
        min_order_total: 0,
        is_active: true
      });

    if (error) {
      showAdminToast("تعذر إضافة الكود: " + error.message, "error");
    } else {
      markCatalogDirty(); showAdminToast("تم إضافة كود الخصم بنجاح", "success");
      await loadCoupons();
    }
  });

  window.toggleCoupon = async function(code) {
    const c = couponsCache.find(x => x.code === code);
    if (!c) return;
    const next = !c.is_active;
    const { error } = await client.from("coupons").update({ is_active: next }).eq("code", code);
    if (error) {
      showAdminToast("تعذر تغيير حالة الكود: " + error.message, "error");
      return;
    }
    markCatalogDirty();
    showAdminToast(next ? `تم تفعيل كود الخصم ${code}` : `تم إيقاف كود الخصم ${code} مؤقتاً`, "success");
    await loadCoupons();
  };

  window.deleteCoupon = async function(code) {
    if (!confirm(`هل أنت متأكد من حذف كود الخصم "${code}"؟`)) return;
    const { error } = await client.from("coupons").delete().eq("code", code);
    if (error) showAdminToast("تعذر حذف الكود", "error");
    else {
      markCatalogDirty(); showAdminToast("تم حذف الكود بنجاح", "success");
      await loadCoupons();
    }
  };

  // ==========================================================================
  // 5b. CUSTOMER REVIEWS MANAGEMENT
  // ==========================================================================
  async function loadReviews() {
    const { data, error } = await client
      .from("customer_reviews")
      .select("*")
      .order("sort_order", { ascending: true });

    if (error) {
      console.error("loadReviews error:", error);
      return;
    }

    reviewsCache = data || [];
    const badge = $("badgeReviewsCount");
    if (badge) badge.textContent = String(reviewsCache.filter(r => r.is_active !== false).length);
    const hint = $("reviewsImportHint");
    if (hint) {
      hint.textContent = `${reviewsCache.length} رأي مسجّل — الهدف 320 رأي مربوط بمنتج.`;
    }
    renderReviewsTable();
  }

  function renderReviewsTable() {
    const body = $("reviewsTableBody");
    if (!body) return;

    if (!reviewsCache.length) {
      body.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:24px;" class="muted">لا توجد تقييمات بعد — أضف أول تقييم.</td></tr>';
      return;
    }

    body.innerHTML = reviewsCache.map((r, idx) => `
      <tr>
        <td style="font-weight:800;">${escapeHTML(r.author_name)}</td>
        <td>${escapeHTML(r.location_line || '')}</td>
        <td style="max-width:280px; font-size:0.8rem;">${escapeHTML((r.review_text || '').slice(0, 90))}${(r.review_text || '').length > 90 ? '…' : ''}</td>
        <td>${escapeHTML(r.product_tag || '')}</td>
        <td>${r.rating} <i class="fa-solid fa-star" style="color:#f5a623;"></i></td>
        <td>
          <span class="badge ${r.is_active === false ? 'badge-danger' : 'badge-success'}">${r.is_active === false ? 'مخفي' : 'ظاهر'}</span>
        </td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn-outline btn-sm" title="تحريك لأعلى" ${idx === 0 ? "disabled" : ""} onclick="moveReview('${r.id}', -1)"><i class="fa-solid fa-arrow-up"></i></button>
          <button type="button" class="btn-outline btn-sm" title="تحريك لأسفل" ${idx === reviewsCache.length - 1 ? "disabled" : ""} onclick="moveReview('${r.id}', 1)"><i class="fa-solid fa-arrow-down"></i></button>
          <button type="button" class="btn-outline btn-sm" onclick="editReviewModal('${r.id}')"><i class="fa-solid fa-pen"></i></button>
          <button type="button" class="btn-outline btn-sm" onclick="toggleReviewActive('${r.id}')">
            <i class="fa-solid ${r.is_active === false ? 'fa-eye' : 'fa-eye-slash'}"></i>
          </button>
          <button type="button" class="btn-danger btn-sm" onclick="deleteReview('${r.id}')"><i class="fa-solid fa-trash"></i></button>
        </td>
      </tr>
    `).join("");
  }

  window.editReviewModal = function(reviewId) {
    const r = reviewsCache.find(x => x.id === reviewId);
    if (!r) return;
    $("reviewModalTitle").innerHTML = '<i class="fa-solid fa-star"></i> تعديل التقييم';
    $("reviewIdInput").value = r.id;
    $("reviewNameInput").value = r.author_name || "";
    $("reviewInitialsInput").value = r.avatar_initials || "";
    $("reviewMetaInput").value = r.location_line || "";
    $("reviewTextInput").value = r.review_text || "";
    $("reviewTagInput").value = r.product_tag || "";
    $("reviewRatingInput").value = String(r.rating || 5);
    $("reviewActiveInput").checked = r.is_active !== false;
    window.openAdminModal("reviewModal");
  };

  async function importCatalogReviews() {
    if (!window.ProductReviews) {
      showAdminToast("ملف التقييمات مش محمّل، حدّث الصفحة", "error");
      return;
    }
    const btn = $("btnImportCatalogReviews");
    if (btn) { btn.disabled = true; btn.textContent = "جارٍ الإضافة..."; }

    try {
      if (!productsCache.length) await loadProducts();
      if (!productsCache.length) {
        showAdminToast("مفيش منتجات في المتجر لإضافة آراء لها", "error");
        return;
      }

      const TARGET = 320;
      let maxOrder = reviewsCache.reduce((m, r) => Math.max(m, Number(r.sort_order) || 0), 0);
      const takenTags = new Set(reviewsCache.map(r => String(r.product_tag || "").trim()).filter(Boolean));
      const rows = [];

      productsCache.forEach((p, i) => {
        if (reviewsCache.length + rows.length >= TARGET) return;
        const tag = `${p.name || ""}${p.model && !String(p.name || "").includes(p.model) ? " " + p.model : ""}`.trim();
        if (!tag || takenTags.has(tag)) return;
        const reviews = window.ProductReviews.list(p);
        const r = reviews[(i + 1) % reviews.length];
        if (!r) return;
        const parts = String(r.author).split("—");
        const name = (parts[0] || "").trim();
        takenTags.add(tag);
        maxOrder += 10;
        rows.push({
          author_name: name || "عميل",
          avatar_initials: name.charAt(0) || "م",
          location_line: (parts[1] || "").trim(),
          review_text: r.comment,
          product_tag: tag,
          rating: r.rating,
          is_active: true,
          sort_order: maxOrder
        });
      });

      if (!rows.length) {
        showAdminToast("كل الأجهزة ليها تقييمات مسجّلة بالفعل", "info");
        return;
      }

      for (let i = 0; i < rows.length; i += 40) {
        const { error } = await client.from("customer_reviews").insert(rows.slice(i, i + 40));
        if (error) {
          console.error("importCatalogReviews error:", error);
          showAdminToast("تعذر إضافة الآراء: " + error.message, "error");
          return;
        }
      }

      markCatalogDirty();
      await loadReviews();
      showAdminToast(`تمت إضافة ${rows.length} رأي من الكتالوج`, "success");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> إضافة آراء الكتالوج (320)';
      }
    }
  }

  $("btnImportCatalogReviews")?.addEventListener("click", importCatalogReviews);

  $("btnAddReview")?.addEventListener("click", () => {
    $("reviewModalTitle").innerHTML = '<i class="fa-solid fa-plus"></i> تقييم جديد';
    $("reviewIdInput").value = "";
    $("reviewNameInput").value = "";
    $("reviewInitialsInput").value = "";
    $("reviewMetaInput").value = "";
    $("reviewTextInput").value = "";
    $("reviewTagInput").value = "";
    $("reviewRatingInput").value = "5";
    $("reviewActiveInput").checked = true;
    window.openAdminModal("reviewModal");
  });

  $("reviewForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("btnSaveReview");
    btn.disabled = true;
    btn.textContent = "جارٍ الحفظ...";

    const editId = $("reviewIdInput").value;
    const payload = {
      author_name: $("reviewNameInput").value.trim(),
      avatar_initials: $("reviewInitialsInput").value.trim(),
      location_line: $("reviewMetaInput").value.trim(),
      review_text: $("reviewTextInput").value.trim(),
      product_tag: $("reviewTagInput").value.trim(),
      rating: Number($("reviewRatingInput").value) || 5,
      is_active: $("reviewActiveInput").checked
    };

    let error;
    if (editId) {
      ({ error } = await client.from("customer_reviews").update(payload).eq("id", editId));
    } else {
      const maxOrder = reviewsCache.reduce((m, r) => Math.max(m, Number(r.sort_order) || 0), 0);
      ({ error } = await client.from("customer_reviews").insert({ ...payload, sort_order: maxOrder + 10 }));
    }

    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-check"></i> حفظ التقييم';

    if (error) {
      showAdminToast("تعذر حفظ التقييم: " + error.message, "error");
    } else {
      markCatalogDirty(); showAdminToast("تم حفظ التقييم — يظهر في الموقع مباشرة", "success");
      window.closeAdminModal("reviewModal");
      await loadReviews();
    }
  });

  window.toggleReviewActive = async function(reviewId) {
    const r = reviewsCache.find(x => x.id === reviewId);
    if (!r) return;
    const next = r.is_active === false;
    const { error } = await client.from("customer_reviews").update({ is_active: next }).eq("id", reviewId);
    if (error) {
      showAdminToast("تعذر التغيير: " + error.message, "error");
      return;
    }
    showAdminToast(next ? "التقييم ظاهر في الموقع الآن" : "تم إخفاء التقييم", "success");
    await loadReviews();
  };

  window.deleteReview = async function(reviewId) {
    if (!confirm("سيتم حذف هذا التقييم نهائياً. هل أنت متأكد؟")) return;
    const { error } = await client.from("customer_reviews").delete().eq("id", reviewId);
    if (error) {
      showAdminToast("تعذر الحذف: " + error.message, "error");
      return;
    }
    markCatalogDirty(); showAdminToast("تم حذف التقييم", "success");
    await loadReviews();
  };

  window.moveReview = async function(reviewId, dir) {
    const idx = reviewsCache.findIndex(x => x.id === reviewId);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= reviewsCache.length) return;
    const a = reviewsCache[idx];
    const b = reviewsCache[swapIdx];
    const { error } = await client.from("customer_reviews").upsert([
      { id: a.id, sort_order: b.sort_order },
      { id: b.id, sort_order: a.sort_order }
    ]);
    if (error) {
      showAdminToast("تعذر تغيير الترتيب: " + error.message, "error");
      return;
    }
    await loadReviews();
  };

  // ==========================================================================
  // 5c. SITE CONTENT MANAGEMENT (topbar, footer, social, shipping)
  // ==========================================================================
  async function loadSiteContent() {
    const { data, error } = await client.from("site_content").select("key, value");
    if (error) {
      console.error("loadSiteContent error:", error);
      return;
    }
    siteContentCache = {};
    (data || []).forEach(row => { siteContentCache[row.key] = row.value; });
    renderSiteContentEditors();
    renderHomepageEditors();
  }

  function topbarLineRow(line = {}) {
    const row = document.createElement("div");
    row.style.cssText = "display:grid; grid-template-columns: 1fr 1fr auto auto; gap:8px; align-items:center;";
    row.innerHTML = `
      <input type="text" class="tb-text" placeholder="نص السطر" value="${escapeHTML(line.text || '')}" />
      <input type="text" class="tb-icon" placeholder="fa-truck-fast" value="${escapeHTML(line.icon || 'fa-circle-info')}" />
      <label style="display:flex; align-items:center; gap:6px; font-size:0.8rem;"><input type="checkbox" class="tb-active" ${line.active !== false ? "checked" : ""} style="width:16px; height:16px;" /> ظاهر</label>
      <button type="button" class="btn-danger btn-sm tb-del" title="حذف"><i class="fa-solid fa-times"></i></button>
    `;
    row.querySelector(".tb-del").addEventListener("click", () => row.remove());
    return row;
  }

  function socialLinkRow(link = {}) {
    const row = document.createElement("div");
    row.style.cssText = "display:grid; grid-template-columns: 1fr 2fr 1fr auto auto; gap:8px; align-items:center;";
    row.innerHTML = `
      <input type="text" class="so-label" placeholder="Facebook" value="${escapeHTML(link.label || '')}" />
      <input type="text" class="so-url" placeholder="https://..." value="${escapeHTML(link.url || '')}" />
      <input type="text" class="so-icon" placeholder="fa-facebook-f" value="${escapeHTML(link.icon || 'fa-link')}" />
      <label style="display:flex; align-items:center; gap:6px; font-size:0.8rem;"><input type="checkbox" class="so-active" ${link.active !== false ? "checked" : ""} style="width:16px; height:16px;" /> ظاهر</label>
      <button type="button" class="btn-danger btn-sm so-del" title="حذف"><i class="fa-solid fa-times"></i></button>
    `;
    row.querySelector(".so-del").addEventListener("click", () => row.remove());
    return row;
  }

  function renderSiteContentEditors() {
    const tb = $("topbarEditor");
    if (tb) {
      tb.innerHTML = "";
      (Array.isArray(siteContentCache.topbar) ? siteContentCache.topbar : []).forEach(l => tb.appendChild(topbarLineRow(l)));
    }
    const so = $("socialEditor");
    if (so) {
      so.innerHTML = "";
      (Array.isArray(siteContentCache.social_links) ? siteContentCache.social_links : []).forEach(l => so.appendChild(socialLinkRow(l)));
    }
    const ship = siteContentCache.shipping || {};
    if ($("shippingBadgeInput")) $("shippingBadgeInput").value = ship.hero_badge || "";
    if ($("shippingNoteInput")) $("shippingNoteInput").value = ship.note || "";
    const footer = siteContentCache.footer || {};
    if ($("footerAboutInput")) $("footerAboutInput").value = footer.about || "";
  }

  $("btnAddTopbarLine")?.addEventListener("click", () => $("topbarEditor")?.appendChild(topbarLineRow({})));
  $("btnAddSocialLink")?.addEventListener("click", () => $("socialEditor")?.appendChild(socialLinkRow({})));

  $("btnSaveSiteContent")?.addEventListener("click", async () => {
    const btn = $("btnSaveSiteContent");
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> جارٍ الحفظ...';

    const topbar = Array.from($("topbarEditor").querySelectorAll(":scope > div")).map(row => ({
      text: row.querySelector(".tb-text").value.trim(),
      icon: row.querySelector(".tb-icon").value.trim() || "fa-circle-info",
      active: row.querySelector(".tb-active").checked
    })).filter(l => l.text);

    const social_links = Array.from($("socialEditor").querySelectorAll(":scope > div")).map(row => ({
      label: row.querySelector(".so-label").value.trim(),
      url: row.querySelector(".so-url").value.trim(),
      icon: row.querySelector(".so-icon").value.trim() || "fa-link",
      active: row.querySelector(".so-active").checked
    })).filter(l => l.label || l.url);

    const updates = [
      { key: "topbar", value: topbar },
      { key: "social_links", value: social_links },
      {
        key: "shipping",
        value: {
          hero_badge: $("shippingBadgeInput").value.trim(),
          note: $("shippingNoteInput").value.trim()
        }
      },
      {
        key: "footer",
        value: { about: $("footerAboutInput").value.trim() }
      }
    ];

    const { error } = await client.from("site_content").upsert(updates, { onConflict: "key" });

    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-check"></i> حفظ كل التغييرات';

    if (error) {
      showAdminToast("تعذر حفظ المحتوى: " + error.message, "error");
    } else {
      markCatalogDirty(); showAdminToast("تم حفظ محتوى الموقع — يظهر للزوار مباشرة", "success");
      await loadSiteContent();
    }
  });

  // ==========================================================================
  // 5d. HOMEPAGE SECTIONS (triptych cards + guarantees strip)
  // ==========================================================================
  const DEFAULT_TRIPTYCH = [
    { eyebrow: "أجهزة المطبخ", icon: "fa-kitchen-set", title: "كل أجهزة المطبخ", subtitle: "أفران • قلايات هوائية • خلاطات • ميكروويف", image: "assets/products/hero-cat-kitchen.webp?v=8", link: "category.html?cat=kitchen", cta: "ادخل القسم", active: true },
    { eyebrow: "الأجهزة المنزلية", icon: "fa-house-chimney", title: "تنظيف وراحة البيت", subtitle: "مكانس • بخار • مكاوي • منظفات", image: "assets/products/hero-cat-home.webp?v=5", link: "category.html?cat=home", cta: "ادخل القسم", active: true },
    { eyebrow: "العناية الشخصية", icon: "fa-wand-magic-sparkles", title: "جمالك يبدأ هنا", subtitle: "سيشوار • مملس شعر • استشوار • تجفيف", image: "assets/products/hero-cat-care.webp?v=5", link: "category.html?cat=care", cta: "ادخل القسم", active: true }
  ];

  const DEFAULT_FEATURES = {
    kicker: "مزايا التسوق من",
    kickerIcon: "fa-award",
    title: "لماذا يثق آلاف العملاء في",
    titleHighlight: "أجهزتنا وخدماتنا؟",
    items: [
      { icon: "fa-truck-fast", title: "شحن لكل محافظات مصر", desc: "شحن مجاني للطلبات من 1000 ج.م، وللطلبات الأقل تُحسب رسوم الشحن حسب المحافظة، والتوصيل خلال 24 - 48 ساعة", active: true },
      { icon: "fa-shield-halved", title: "ضمان معتمد رسمي من شركة المغربي لمدة سنة", desc: "شهادة ضمان رسمية معتمدة لمدة عام كامل ضد عيوب الصناعة على جميع الأجهزة", active: true },
      { icon: "fa-hand-holding-dollar", title: "الدفع عند الاستلام بعد المعاينة", desc: "افحص وعاين طلبك بنفسك عند الاستلام وادفع نقداً أو عبر إنستا باي وفودافون كاش", active: true },
      { icon: "fa-award", title: "موزع معتمد", desc: "أجهزة سوكاني أصلية بضمان الوكيل", active: true }
    ]
  };

  function triptychRow(card = {}) {
    const row = document.createElement("div");
    row.className = "homepage-editor-row";
    row.style.cssText = "border:1px solid var(--border); border-radius:12px; padding:12px; display:grid; grid-template-columns:1fr 1fr; gap:10px;";
    row.innerHTML = `
      <label class="mini-field">اسم القسم<br><input type="text" class="tc-eyebrow" placeholder="أجهزة المطبخ" value="${escapeHTML(card.eyebrow || '')}" /></label>
      <label class="mini-field">الأيقونة<br><input type="text" class="tc-icon" placeholder="fa-kitchen-set" value="${escapeHTML(card.icon || 'fa-store')}" /></label>
      <label class="mini-field">العنوان<br><input type="text" class="tc-title" placeholder="كل أجهزة المطبخ" value="${escapeHTML(card.title || '')}" /></label>
      <label class="mini-field">السطر الصغير<br><input type="text" class="tc-subtitle" placeholder="أفران • خلاطات" value="${escapeHTML(card.subtitle || '')}" /></label>
      <label class="mini-field">رابط الصورة<br><input type="text" class="tc-image" placeholder="assets/products/hero-cat-kitchen.webp" value="${escapeHTML(card.image || '')}" /></label>
      <label class="mini-field">رابط الكارت<br><input type="text" class="tc-link" placeholder="category.html?cat=kitchen" value="${escapeHTML(card.link || 'category.html')}" /></label>
      <label class="mini-field">نص الزر<br><input type="text" class="tc-cta" placeholder="ادخل القسم" value="${escapeHTML(card.cta || 'ادخل القسم')}" /></label>
      <div style="display:flex; align-items:center; gap:10px; justify-content:space-between;">
        <label style="display:flex; align-items:center; gap:6px; font-size:0.85rem;"><input type="checkbox" class="tc-active" ${card.active !== false ? "checked" : ""} style="width:16px; height:16px;" /> ظاهر</label>
        <button type="button" class="btn-danger btn-sm tc-del" title="حذف الكارت"><i class="fa-solid fa-trash"></i> حذف</button>
      </div>
    `;
    row.querySelector(".tc-del").addEventListener("click", () => row.remove());
    return row;
  }

  function featureItemRow(item = {}) {
    const row = document.createElement("div");
    row.style.cssText = "border:1px solid var(--border); border-radius:12px; padding:12px; display:grid; grid-template-columns:1fr 2fr auto; gap:10px; align-items:end;";
    row.innerHTML = `
      <label class="mini-field">الأيقونة<br><input type="text" class="fi-icon" placeholder="fa-truck-fast" value="${escapeHTML(item.icon || 'fa-circle-check')}" /></label>
      <label class="mini-field">العنوان<br><input type="text" class="fi-title" placeholder="شحن مجاني" value="${escapeHTML(item.title || '')}" /></label>
      <button type="button" class="btn-danger btn-sm fi-del" title="حذف"><i class="fa-solid fa-trash"></i></button>
      <label class="mini-field" style="grid-column:1 / -1;">الوصف<br><input type="text" class="fi-desc" placeholder="تفاصيل الميزة" value="${escapeHTML(item.desc || '')}" /></label>
      <label style="display:flex; align-items:center; gap:6px; font-size:0.85rem; grid-column:1 / -1;"><input type="checkbox" class="fi-active" ${item.active !== false ? "checked" : ""} style="width:16px; height:16px;" /> ظاهرة</label>
    `;
    row.querySelector(".fi-del").addEventListener("click", () => row.remove());
    return row;
  }

  function renderHomepageEditors() {
    const trip = $("triptychEditor");
    if (trip) {
      trip.innerHTML = "";
      const cards = Array.isArray(siteContentCache.triptych) ? siteContentCache.triptych : DEFAULT_TRIPTYCH;
      cards.forEach(c => trip.appendChild(triptychRow(c)));
    }

    const feats = siteContentCache.features && typeof siteContentCache.features === "object" ? siteContentCache.features : DEFAULT_FEATURES;
    if ($("featKicker")) $("featKicker").value = feats.kicker || "";
    if ($("featKickerIcon")) $("featKickerIcon").value = feats.kickerIcon || "fa-award";
    if ($("featTitle")) $("featTitle").value = feats.title || "";
    if ($("featTitleHighlight")) $("featTitleHighlight").value = feats.titleHighlight || "";

    const grid = $("featuresEditor");
    if (grid) {
      grid.innerHTML = "";
      const items = Array.isArray(feats.items) ? feats.items : DEFAULT_FEATURES.items;
      items.forEach(i => grid.appendChild(featureItemRow(i)));
    }
  }

  $("btnAddTriptychCard")?.addEventListener("click", () => $("triptychEditor")?.appendChild(triptychRow({})));
  $("btnAddFeatureItem")?.addEventListener("click", () => $("featuresEditor")?.appendChild(featureItemRow({})));

  $("btnSaveHomepage")?.addEventListener("click", async () => {
    const btn = $("btnSaveHomepage");
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> جارٍ الحفظ...';

    const triptych = Array.from($("triptychEditor").querySelectorAll(":scope > div")).map(row => ({
      eyebrow: row.querySelector(".tc-eyebrow").value.trim(),
      icon: row.querySelector(".tc-icon").value.trim() || "fa-store",
      title: row.querySelector(".tc-title").value.trim(),
      subtitle: row.querySelector(".tc-subtitle").value.trim(),
      image: row.querySelector(".tc-image").value.trim(),
      link: row.querySelector(".tc-link").value.trim() || "category.html",
      cta: row.querySelector(".tc-cta").value.trim() || "ادخل القسم",
      active: row.querySelector(".tc-active").checked
    })).filter(c => c.title || c.image);

    const features = {
      kicker: $("featKicker").value.trim(),
      kickerIcon: $("featKickerIcon").value.trim() || "fa-award",
      title: $("featTitle").value.trim(),
      titleHighlight: $("featTitleHighlight").value.trim(),
      items: Array.from($("featuresEditor").querySelectorAll(":scope > div")).map(row => ({
        icon: row.querySelector(".fi-icon").value.trim() || "fa-circle-check",
        title: row.querySelector(".fi-title").value.trim(),
        desc: row.querySelector(".fi-desc").value.trim(),
        active: row.querySelector(".fi-active").checked
      })).filter(i => i.title)
    };

    const { error } = await client.from("site_content").upsert([
      { key: "triptych", value: triptych },
      { key: "features", value: features }
    ], { onConflict: "key" });

    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-check"></i> حفظ الصفحة الرئيسية';

    if (error) {
      showAdminToast("تعذر حفظ الصفحة الرئيسية: " + error.message, "error");
    } else {
      markCatalogDirty();
      showAdminToast("تم حفظ الصفحة الرئيسية — يظهر للزوار مباشرة", "success");
      await loadSiteContent();
    }
  });

  // ==========================================================================
  // 6. STORE SETTINGS & LOCAL DATA MIGRATION
  // ==========================================================================
  function renderGovShippingInputs(fees) {
    const grid = $("setGovShippingGrid");
    if (!grid) return;
    const map = (fees && typeof fees === "object") ? fees : {};
    grid.innerHTML = Object.keys(GOV_SHIPPING_DEFAULTS).map((gov) => {
      const val = map[gov] !== undefined && map[gov] !== null && map[gov] !== "" && Number.isFinite(Number(map[gov]))
        ? Number(map[gov])
        : GOV_SHIPPING_DEFAULTS[gov];
      return `<div><label style="font-size:0.8rem; display:block; margin-bottom:4px;">${gov}</label><input type="number" min="0" step="1" data-gov="${gov}" value="${val}" style="width:100%;" /></div>`;
    }).join("");
  }

  async function loadStoreSettings() {
    const { data, error } = await client
      .from("store_settings")
      .select("data")
      .eq("id", "default")
      .maybeSingle();

    if (error || !data) return;

    settingsCache = data.data || {};
    $("setStoreName").value = settingsCache.storeName || "Diamond Store";
    $("setWhatsapp").value = settingsCache.whatsappNumber || "201000000000";
    if ($("setShippingWhatsapp")) $("setShippingWhatsapp").value = normalizeWaNumber(settingsCache.shippingWhatsappNumber || DEFAULT_SHIPPING_WHATSAPP);
    if ($("setOrderNotifyEnabled")) $("setOrderNotifyEnabled").checked = settingsCache.orderNotifyEnabled !== false;
    $("setWarranty").value = settingsCache.warrantyText || "ضمان معتمد رسمي من شركة المغربي لمدة سنة";
    $("setShipping").value = settingsCache.shippingText || "شحن مجاني للطلبات من 1000 ج.م وحسب المحافظة للأقل";
    if ($("setFreeShippingThreshold")) $("setFreeShippingThreshold").value = settingsCache.freeShippingThreshold ?? 1000;
    renderGovShippingInputs(settingsCache.governorateShipping);
    $("setVodafone").value = settingsCache.vodafoneCashNumber || "";
    $("setInstapay").value = settingsCache.instapayHandle || "";
    if ($("setInstapayNumber")) $("setInstapayNumber").value = settingsCache.instapayNumber || "";
    if ($("setInstapayLink")) $("setInstapayLink").value = settingsCache.instapayLink || "";
    $("setTopBar1").value = settingsCache.topBarText1 || "";
    $("setTopBar2").value = settingsCache.topBarText2 || "";

    if ($("setRateLimitEnabled")) $("setRateLimitEnabled").checked = settingsCache.rateLimitEnabled !== false;
    if ($("setRateLimitMaxOrders")) $("setRateLimitMaxOrders").value = settingsCache.rateLimitMaxOrders ?? 3;
    if ($("setRateLimitWindowMinutes")) $("setRateLimitWindowMinutes").value = settingsCache.rateLimitWindowMinutes ?? 10;

    if ($("setBundleEnabled")) $("setBundleEnabled").checked = settingsCache.bundleEnabled !== false;
    if ($("setBundleTier2")) $("setBundleTier2").value = settingsCache.bundleTier2 ?? 10;
    if ($("setBundleTier3")) $("setBundleTier3").value = settingsCache.bundleTier3 ?? 18;
    if ($("setBundleTier4")) $("setBundleTier4").value = settingsCache.bundleTier4 ?? 25;
    if ($("setBundleCustomFixedPrice")) $("setBundleCustomFixedPrice").value = settingsCache.bundleCustomFixedPrice ?? 0;

    bundleDraftsReady = false;
    renderBundlePicker();
  }

  $("storeSettingsForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("btnSaveSettings");
    btn.disabled = true;
    btn.textContent = "جارٍ الحفظ...";

    const badNum = (v) => v === "01000000000" || !/^01[0125]\d{8}$/.test(v);
    const ewNumber = $("setVodafone").value.trim();
    const ipNumber = $("setInstapayNumber") ? $("setInstapayNumber").value.trim() : "";
    const ipLink = $("setInstapayLink") ? $("setInstapayLink").value.trim() : "";
    const shippingWaRaw = $("setShippingWhatsapp") ? $("setShippingWhatsapp").value.trim() : "";
    const shippingWa = normalizeWaNumber(shippingWaRaw);
    let settingsErr = "";
    if (ewNumber && badNum(ewNumber)) settingsErr = "رقم فودافون كاش غير صحيح — اكتب رقم مصري من 11 رقم أو اتركه فارغًا";
    else if (ipNumber && badNum(ipNumber)) settingsErr = "رقم إنستا باي غير صحيح — اكتب رقم مصري من 11 رقم أو اتركه فارغًا";
    else if (ipLink && (!/^https?:\/\//i.test(ipLink) || /\/0{4,}\/?$/.test(ipLink))) settingsErr = "لينك إنستا باي غير صحيح — أدخل الرابط الحقيقي أو اتركه فارغًا";
    else if (shippingWaRaw && (shippingWa.length < 10 || shippingWa.length > 15)) settingsErr = "رقم واتساب مسؤول الشحن غير صحيح — اكتب رقم موبايل صحيح مثال 01012345678";
    else if ($("setInstapay").value.trim() === "diamondstore@instapay") settingsErr = "عنوان إنستا باي ما زال القيمة التجريبية — أدخل العنوان الحقيقي أو اتركه فارغًا";
    const thresholdRaw = $("setFreeShippingThreshold") ? $("setFreeShippingThreshold").value.trim() : "";
    const thresholdVal = thresholdRaw === "" ? 1000 : Number(thresholdRaw);
    if (!Number.isFinite(thresholdVal) || thresholdVal < 0) settingsErr = "حد الشحن المجاني غير صحيح — أدخل رقمًا صحيحًا أكبر من أو يساوي 0";
    const governorateShipping = {};
    document.querySelectorAll("#setGovShippingGrid input[data-gov]").forEach((inp) => {
      const n = Number(inp.value);
      governorateShipping[inp.dataset.gov] = (inp.value.trim() !== "" && Number.isFinite(n) && n >= 0) ? n : GOV_SHIPPING_DEFAULTS[inp.dataset.gov];
    });
    if (settingsErr) {
      btn.disabled = false;
      btn.textContent = "حفظ الإعدادات";
      showAdminToast(settingsErr, "error");
      return;
    }

    const updatedData = {
      ...settingsCache,
      storeName: $("setStoreName").value.trim(),
      whatsappNumber: $("setWhatsapp").value.trim(),
      shippingWhatsappNumber: shippingWa,
      orderNotifyEnabled: $("setOrderNotifyEnabled") ? $("setOrderNotifyEnabled").checked : true,
      warrantyText: $("setWarranty").value.trim(),
      shippingText: $("setShipping").value.trim(),
      freeShippingThreshold: thresholdVal,
      governorateShipping,
      vodafoneCashNumber: $("setVodafone").value.trim(),
      instapayHandle: $("setInstapay").value.trim(),
      instapayNumber: $("setInstapayNumber") ? $("setInstapayNumber").value.trim() : (settingsCache.instapayNumber || ""),
      instapayLink: $("setInstapayLink") ? $("setInstapayLink").value.trim() : (settingsCache.instapayLink || ""),
      topBarText1: $("setTopBar1").value.trim(),
      topBarText2: $("setTopBar2").value.trim(),
      rateLimitEnabled: $("setRateLimitEnabled") ? $("setRateLimitEnabled").checked : true,
      rateLimitMaxOrders: Math.max(1, Number($("setRateLimitMaxOrders")?.value) || 3),
      rateLimitWindowMinutes: Math.max(1, Number($("setRateLimitWindowMinutes")?.value) || 10)
    };

    const { error } = await client
      .from("store_settings")
      .upsert({ id: "default", data: updatedData });

    btn.disabled = false;
    btn.textContent = "حفظ الإعدادات";

    if (error) {
      showAdminToast("تعذر حفظ الإعدادات: " + error.message, "error");
    } else {
      settingsCache = updatedData;
      markCatalogDirty(); showAdminToast("تم حفظ إعدادات المتجر بنجاح على السيرفر", "success");
    }
  });

  // Bridal bundle (باكدج العروسة)
  $("btnSaveBundle")?.addEventListener("click", saveBundleSettings);
  $("bundleSearch")?.addEventListener("input", renderBundlePicker);
  $("btnBundleSelectAll")?.addEventListener("click", () => {
    bundlePoolDraft = productsCache.map(p => p.id);
    renderBundlePicker();
  });
  $("btnBundleClearAll")?.addEventListener("click", () => {
    bundlePoolDraft = [];
    bundleDefaultDraft = [];
    renderBundlePicker();
  });
  $("btnBundleAddProduct")?.addEventListener("click", () => {
    $("btnAddProduct")?.click();
  });
  $("bundleProductPicker")?.addEventListener("change", (e) => {
    const poolCheck = e.target.closest(".bundle-pool-check");
    if (poolCheck) { toggleBundlePick(poolCheck.dataset.id, poolCheck.checked); return; }
    const defCheck = e.target.closest(".bundle-default-check");
    if (defCheck) toggleBundleDefault(defCheck.dataset.id, defCheck.checked);
  });

  // LocalStorage Migration Tool
  $("btnInspectLocalData")?.addEventListener("click", () => {
    const box = $("localDataInspectBox");
    box.hidden = false;
    const cat = localStorage.getItem("diamond_catalog_v4");
    const parsedCat = cat ? JSON.parse(cat) : [];
    const orders = localStorage.getItem("diamond_orders");
    const parsedOrders = orders ? JSON.parse(orders) : [];

    box.innerHTML = `
      <div style="background:#fff; border:1px solid var(--border); padding:12px; border-radius:8px;">
        <strong>نتائج فحص المتصفح الحالي:</strong><br />
        • عدد المنتجات المخزنة محلياً: <strong>${parsedCat.length}</strong> جهاز.<br />
        • عدد الطلبات القديمة بالمتصفح: <strong>${parsedOrders.length}</strong> طلب.<br />
        ${parsedCat.length > 0 ? '<span style="color:var(--brand-dark);">جاهز للمزامنة مع قاعدة البيانات السحابية.</span>' : 'لا توجد بيانات محلية معدلة على هذا المتصفح.'}
      </div>
    `;
  });

  $("btnImportLocalData")?.addEventListener("click", async () => {
    const rawProds = localStorage.getItem("diamond_catalog_v4");
    if (!rawProds) {
      showAdminToast("لا توجد منتجات محلية لنقلها في هذا المتصفح", "info");
      return;
    }

    try {
      const prods = JSON.parse(rawProds);
      if (!Array.isArray(prods) || prods.length === 0) return;

      if (!confirm(`هل ترغب في رفع ومزامنة ${prods.length} منتج من المتصفح إلى Supabase؟`)) return;

      showAdminToast("جارٍ رفع المنتجات إلى قاعدة البيانات...", "info");
      // Single batched upsert (one round-trip) instead of one request per product
      const rows = prods.map(p => ({
        id: p.id,
        model: p.model || "",
        name: p.name,
        category: p.category || "kitchen",
        category_label: p.categoryLabel || "",
        price: Number(p.price) || 0,
        old_price: p.oldPrice ? Number(p.oldPrice) : null,
        wattage: p.wattage || "",
        capacity: p.capacity || "",
        badge: p.badge || "",
        in_stock: p.inStock !== false,
        image: p.image || "",
        short_desc: p.shortDesc || "",
        specs: p.specs || {},
        features: p.features || []
      }));
      const { error: upsertError } = await client.from("products").upsert(rows);
      if (upsertError) throw upsertError;
      const count = rows.length;

      showAdminToast(`تم رفع ${count} منتج بنجاح إلى Supabase!`, "success");
      await loadProducts();
      renderOverviewKPIs();
    } catch (err) {
      console.error("Migration error:", err);
      showAdminToast("حدث خطأ أثناء نقل البيانات", "error");
    }
  });

  // ==========================================================================
  // 9. ORDER ACCOUNTING
  // ==========================================================================
  const EXPENSE_CATEGORY_LABELS = {
    shipping: "شحن وتوصيل",
    ads: "إعلانات وتسويق",
    salaries: "رواتب وأجور",
    rent: "إيجار ومقر",
    packaging: "تغليف ومستلزمات",
    returns: "مرتجعات وتعويضات",
    other: "أخرى"
  };
  const PAYMENT_STATUS_LABELS = {
    pending: "غير محصّل",
    paid: "محصّل",
    refunded: "مرتجع"
  };

  async function loadAccounting() {
    const [itemsRes, expRes] = await Promise.all([
      client.from("order_items").select("*"),
      client.from("expenses").select("*").order("expense_date", { ascending: false })
    ]);
    if (itemsRes.error) console.error("loadAccounting items error:", itemsRes.error);
    if (expRes.error) console.error("loadAccounting expenses error:", expRes.error);
    orderItemsCache = itemsRes.data || [];
    expensesCache = expRes.data || [];
  }

  function accMonthValue() {
    const input = $("accMonth");
    if (input && input.value) return input.value;
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  }

  function orderCost(o) {
    const items = orderItemsCache.filter(it => it.order_id === o.id);
    return items.reduce((sum, it) => {
      const product = productsCache.find(p => p.id === it.product_id)
        || productsCache.find(p => p.model && it.model && p.model === it.model);
      const unitCost = Number(product?.cost_price) || 0;
      return sum + unitCost * (Number(it.qty) || 0);
    }, 0);
  }

  function orderProfit(o) {
    if (o.status === "ملغي") return 0;
    return (Number(o.total) || 0) - orderCost(o);
  }

  function accountingOrders() {
    const month = accMonthValue();
    if (accAllPeriods) return ordersCache.slice();
    return ordersCache.filter(o => (o.created_at || "").slice(0, 7) === month);
  }

  function accountingExpenses(orders) {
    if (accAllPeriods) return expensesCache.slice();
    const month = accMonthValue();
    return expensesCache.filter(e => (e.expense_date || "").slice(0, 7) === month);
  }

  function renderAccounting() {
    const body = $("accLedgerBody");
    if (!body) return;

    const orders = accountingOrders();
    const expenses = accountingExpenses(orders);
    const activeOrders = orders.filter(o => o.status !== "ملغي");

    const revenue = activeOrders.reduce((s, o) => s + (Number(o.total) || 0), 0);
    const cogs = activeOrders.reduce((s, o) => s + orderCost(o), 0);
    const expensesTotal = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const profit = revenue - cogs - expensesTotal;
    const collected = orders.reduce((s, o) => s + (Number(o.paid_amount) || 0), 0);
    const outstanding = activeOrders.reduce((s, o) =>
      s + Math.max(0, (Number(o.total) || 0) - (Number(o.paid_amount) || 0)), 0);

    $("accKpiRevenue").textContent = formatEGP(revenue);
    $("accKpiCogs").textContent = formatEGP(cogs);
    $("accKpiExpenses").textContent = formatEGP(expensesTotal);
    $("accKpiProfit").textContent = formatEGP(profit);
    $("accKpiProfit").style.color = profit < 0 ? "var(--danger, #b91c1c)" : "var(--success, #15803d)";
    $("accKpiCollected").textContent = formatEGP(collected);
    $("accKpiOutstanding").textContent = formatEGP(outstanding);
    $("accLedgerCount").textContent = `${orders.length} طلب`;

    if (orders.length === 0) {
      body.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:32px;" class="muted">لا توجد طلبات في هذه الفترة.</td></tr>`;
    } else {
      body.innerHTML = orders.map(o => {
        const cost = orderCost(o);
        const p = orderProfit(o);
        const paid = Number(o.paid_amount) || 0;
        return `
          <tr>
            <td style="font-size:0.78rem; color:var(--text-muted);">${new Date(o.created_at).toLocaleDateString('ar-EG')}</td>
            <td><strong style="color:#C2410C;">${escapeHTML(o.order_code || "")}</strong></td>
            <td>${escapeHTML(o.customer || "")}</td>
            <td><strong>${formatEGP(o.total)}</strong></td>
            <td>${formatEGP(cost)}</td>
            <td style="font-weight:800; color:${p < 0 ? '#B91C1C' : '#15803D'};">${formatEGP(p)}</td>
            <td>
              <select class="acc-input acc-pay-status" data-order-id="${escapeHTML(o.id)}">
                ${Object.entries(PAYMENT_STATUS_LABELS).map(([val, label]) =>
                  `<option value="${val}" ${(o.payment_status || "pending") === val ? "selected" : ""}>${label}</option>`
                ).join("")}
              </select>
            </td>
            <td>
              <input type="number" min="0" step="0.01" class="acc-input acc-paid-amount"
                data-order-id="${escapeHTML(o.id)}" value="${paid}" style="width:110px;" />
            </td>
          </tr>`;
      }).join("");
    }

    renderExpensesTable(expenses);
    renderAccountingBars();
  }

  function renderExpensesTable(expenses) {
    const body = $("expensesBody");
    if (!body) return;
    if (expenses.length === 0) {
      body.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:24px;" class="muted">لا توجد مصاريف مسجلة في هذه الفترة.</td></tr>`;
      return;
    }
    body.innerHTML = expenses.map(e => `
      <tr>
        <td style="font-size:0.78rem; color:var(--text-muted);">${escapeHTML(e.expense_date || "")}</td>
        <td><span class="badge badge-gray">${escapeHTML(EXPENSE_CATEGORY_LABELS[e.category] || e.category)}</span></td>
        <td>${escapeHTML(e.description)}</td>
        <td><strong>${formatEGP(e.amount)}</strong></td>
        <td>
          <button type="button" class="btn-outline btn-sm acc-del-expense" data-expense-id="${e.id}">
            <i class="fa-solid fa-trash"></i>
          </button>
        </td>
      </tr>
    `).join("");
  }

  function renderAccountingBars() {
    const holder = $("accMonthlyBars");
    if (!holder) return;

    const months = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    }

    const rows = months.map(m => {
      const orders = ordersCache.filter(o => (o.created_at || "").slice(0, 7) === m && o.status !== "ملغي");
      const revenue = orders.reduce((s, o) => s + (Number(o.total) || 0), 0);
      const cost = orders.reduce((s, o) => s + orderCost(o), 0);
      const exp = expensesCache
        .filter(e => (e.expense_date || "").slice(0, 7) === m)
        .reduce((s, e) => s + (Number(e.amount) || 0), 0);
      return { m, revenue, profit: revenue - cost - exp };
    });

    const max = Math.max(1, ...rows.map(r => Math.abs(r.revenue)), ...rows.map(r => Math.abs(r.profit)));
    const monthLabel = m => {
      const [y, mo] = m.split("-");
      return new Date(Number(y), Number(mo) - 1, 1).toLocaleDateString("ar-EG", { month: "long", year: "numeric" });
    };

    holder.innerHTML = rows.map(r => `
      <div class="acc-bar-row">
        <div class="acc-bar-label">${escapeHTML(monthLabel(r.m))}</div>
        <div class="acc-bar-track">
          <div class="acc-bar acc-bar-revenue" style="width:${Math.round((r.revenue / max) * 100)}%"></div>
          <div class="acc-bar acc-bar-profit ${r.profit < 0 ? 'negative' : ''}" style="width:${Math.round((Math.abs(r.profit) / max) * 100)}%"></div>
        </div>
        <div class="acc-bar-value">${formatEGP(r.revenue)} · ربح ${formatEGP(r.profit)}</div>
      </div>
    `).join("");
  }

  function downloadAccountingCsv() {
    const orders = accountingOrders();
    const lines = [["التاريخ", "رقم الطلب", "العميل", "الإجمالي", "تكلفة البضاعة", "الربح", "حالة الدفع", "المحصّل"]];
    orders.forEach(o => {
      lines.push([
        (o.created_at || "").slice(0, 10),
        o.order_code || "",
        o.customer || "",
        Number(o.total) || 0,
        orderCost(o),
        orderProfit(o),
        PAYMENT_STATUS_LABELS[o.payment_status || "pending"],
        Number(o.paid_amount) || 0
      ]);
    });
    const csv = "\uFEFF" + lines.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `orders-accounting-${accAllPeriods ? "all" : accMonthValue()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function bindAccountingEvents() {
    const monthInput = $("accMonth");
    if (monthInput && !monthInput.value) {
      monthInput.value = accMonthValue();
    }

    monthInput?.addEventListener("change", () => renderAccounting());

    $("accAllPeriods")?.addEventListener("change", (e) => {
      accAllPeriods = e.target.checked;
      if (monthInput) monthInput.disabled = accAllPeriods;
      renderAccounting();
    });

    $("btnRefreshAccounting")?.addEventListener("click", async () => {
      await Promise.all([loadOrders(), loadAccounting()]);
      renderAccounting();
      showAdminToast("تم تحديث بيانات المحاسبة", "success");
    });

    $("btnExportAccounting")?.addEventListener("click", downloadAccountingCsv);

    $("accLedgerBody")?.addEventListener("change", async (e) => {
      const orderId = e.target.dataset.orderId;
      if (!orderId) return;
      const order = ordersCache.find(o => o.id === orderId);
      if (!order) return;

      const patch = {};
      if (e.target.classList.contains("acc-pay-status")) {
        patch.payment_status = e.target.value;
        if (e.target.value === "paid") {
          patch.paid_amount = Number(order.total) || 0;
        } else if (e.target.value === "pending") {
          patch.paid_amount = 0;
        } else if (e.target.value === "refunded") {
          patch.paid_amount = 0;
        }
      } else if (e.target.classList.contains("acc-paid-amount")) {
        patch.paid_amount = Math.max(0, Number(e.target.value) || 0);
      } else {
        return;
      }

      const { error } = await client.from("orders").update(patch).eq("id", orderId);
      if (error) {
        showAdminToast("تعذر حفظ التعديل: " + error.message, "error");
        return;
      }
      Object.assign(order, patch);
      renderAccounting();
      showAdminToast("تم حفظ بيانات الدفع", "success");
    });

    $("expensesBody")?.addEventListener("click", async (e) => {
      const btn = e.target.closest(".acc-del-expense");
      if (!btn) return;
      if (!confirm("حذف هذا المصروف نهائياً؟")) return;
      const { error } = await client.from("expenses").delete().eq("id", btn.dataset.expenseId);
      if (error) {
        showAdminToast("تعذر حذف المصروف: " + error.message, "error");
        return;
      }
      expensesCache = expensesCache.filter(x => String(x.id) !== String(btn.dataset.expenseId));
      renderAccounting();
      showAdminToast("تم حذف المصروف", "success");
    });

    const EMPLOYEES_KEY = "diamond_admin_employees_v1";
    const ExpenseTypes = window.StoreExpenseTypes;
    let activeExpenseType = "general";

    function todayValue() {
      return new Date().toISOString().slice(0, 10);
    }

    function arMonthLabel(dateStr) {
      const d = new Date(String(dateStr || todayValue()) + "T00:00:00");
      if (Number.isNaN(d.getTime())) return "";
      return d.toLocaleDateString("ar-EG", { month: "long", year: "numeric" });
    }

    function loadEmployees() {
      try {
        const list = JSON.parse(localStorage.getItem(EMPLOYEES_KEY) || "[]");
        return Array.isArray(list) ? list : [];
      } catch (err) {
        return [];
      }
    }

    function saveEmployees(list) {
      try { localStorage.setItem(EMPLOYEES_KEY, JSON.stringify(list)); } catch (err) {}
    }

    function renderEmployees() {
      const panel = $("employeesPanel");
      const holder = $("employeesList");
      if (!panel || !holder) return;
      panel.hidden = activeExpenseType !== "employee";
      const employees = loadEmployees();
      if (!employees.length) {
        holder.innerHTML = `<p class="muted" style="font-size:0.84rem;">لسه مفيش موظفين مسجلين. أضف موظف من النموذج فوق وهيبان هنا.</p>`;
        return;
      }
      holder.innerHTML = employees.map(emp => `
        <div class="employee-row">
          <div class="emp-main">
            <div class="emp-name">${escapeHTML(emp.name)}</div>
            <div class="emp-meta">${escapeHTML(emp.role || "موظف")}</div>
          </div>
          <div class="emp-salary">${Number(emp.salary).toLocaleString("ar-EG")} ج.م / شهر</div>
          <div class="emp-actions">
            <button type="button" class="btn-outline btn-sm emp-pay-btn" data-emp-id="${escapeHTML(emp.id)}"><i class="fa-solid fa-money-bill-wave"></i> صرف راتب الشهر</button>
            <button type="button" class="btn-outline btn-sm emp-del-btn" data-emp-id="${escapeHTML(emp.id)}"><i class="fa-solid fa-trash"></i> حذف</button>
          </div>
        </div>
      `).join("");
    }

    function setExpenseType(type) {
      activeExpenseType = ExpenseTypes.normalizeType(type);
      document.querySelectorAll(".exp-type-btn").forEach(btn => {
        const on = btn.dataset.expType === activeExpenseType;
        btn.classList.toggle("active", on);
        btn.setAttribute("aria-selected", on ? "true" : "false");
      });
      document.querySelectorAll(".exp-pane").forEach(pane => {
        const on = pane.dataset.expPane === activeExpenseType;
        pane.hidden = !on;
        pane.querySelectorAll("input, select, textarea").forEach(field => {
          field.disabled = !on;
        });
      });
      const label = $("btnAddExpenseLabel");
      if (label) label.textContent = ExpenseTypes.LABELS[activeExpenseType];
      renderEmployees();
    }

    async function insertExpense(payload) {
      const { data, error } = await client.from("expenses").insert(payload).select().single();
      if (error) {
        showAdminToast("تعذر حفظ المصروف: " + error.message, "error");
        return null;
      }
      expensesCache.unshift(data);
      renderAccounting();
      return data;
    }

    const today = todayValue();
    ["expDate", "expEmpDate", "expAdsDate", "expShipDate"].forEach(id => {
      const input = $(id);
      if (input && !input.value) input.value = today;
    });
    document.querySelectorAll(".exp-type-btn").forEach(btn => {
      btn.addEventListener("click", () => setExpenseType(btn.dataset.expType));
    });
    setExpenseType("general");

    $("employeesList")?.addEventListener("click", async (e) => {
      const delBtn = e.target.closest(".emp-del-btn");
      if (delBtn) {
        if (!confirm("حذف هذا الموظف من القائمة؟ المصاريف المسجلة له هتفضل زي ما هي.")) return;
        saveEmployees(ExpenseTypes.removeEmployee(loadEmployees(), delBtn.dataset.empId));
        renderEmployees();
        showAdminToast("تم حذف الموظف", "success");
        return;
      }
      const payBtn = e.target.closest(".emp-pay-btn");
      if (!payBtn) return;
      const emp = loadEmployees().find(item => item.id === payBtn.dataset.empId);
      if (!emp) return;
      const date = todayValue();
      const saved = await insertExpense({
        expense_date: date,
        category: "salaries",
        description: ExpenseTypes.salaryDescription(emp.name, emp.role, arMonthLabel(date)),
        amount: Number(emp.salary) || 0
      });
      if (saved) showAdminToast(`تم تسجيل راتب ${emp.name}`, "success");
    });

    $("expenseForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const type = activeExpenseType;
      const today = todayValue();
      const readValues = {
        general: () => ({ date: $("expDate").value, category: $("expCategory").value, description: $("expDescription").value, amount: $("expAmount").value }),
        employee: () => ({ date: $("expEmpDate").value, name: $("expEmpName").value, role: $("expEmpRole").value, salary: $("expEmpSalary").value, recordOnly: $("expEmpRecordOnly").checked }),
        ads: () => ({ date: $("expAdsDate").value, description: $("expAdsDescription").value, amount: $("expAdsAmount").value }),
        shipping: () => ({ date: $("expShipDate").value, kind: $("expShipKind").value, description: $("expShipDescription").value, amount: $("expShipAmount").value })
      }[type];
      const values = readValues();
      const result = ExpenseTypes.buildExpensePayload(type, values, today, arMonthLabel(values.date || today));
      if (result.error) {
        showAdminToast(result.error, "error");
        return;
      }

      if (type === "employee") {
        const { list } = ExpenseTypes.upsertEmployee(loadEmployees(), result.employee, Date.now());
        saveEmployees(list);
        if (result.payload && !await insertExpense(result.payload)) return;
        $("expEmpName").value = "";
        $("expEmpRole").value = "";
        $("expEmpSalary").value = "";
        $("expEmpRecordOnly").checked = false;
        $("expEmpDate").value = result.payload ? result.payload.expense_date : today;
        renderEmployees();
        showAdminToast(result.payload ? `تم حفظ الموظف وتسجيل راتب ${result.employee.name}` : "تم حفظ الموظف", "success");
        return;
      }

      if (!await insertExpense(result.payload)) return;
      if (type === "ads") {
        $("expAdsDescription").value = "";
        $("expAdsAmount").value = "";
        $("expAdsDate").value = result.payload.expense_date;
        showAdminToast("تم تسجيل مصروف الإعلانات", "success");
      } else if (type === "shipping") {
        $("expShipDescription").value = "";
        $("expShipAmount").value = "";
        $("expShipDate").value = result.payload.expense_date;
        showAdminToast(result.payload.category === "packaging" ? "تم تسجيل مصروف التغليف" : "تم تسجيل مصروف الشحن", "success");
      } else {
        $("expenseForm").reset();
        setExpenseType("general");
        $("expDate").value = result.payload.expense_date;
        showAdminToast("تم تسجيل المصروف", "success");
      }
    });
  }

  // ==========================================================================
  // 10. INVOICES
  // ==========================================================================
  let invoicesCache = [];
  let invoiceDraft = { id: null, invoice_no: null, items: [] };

  async function loadInvoices() {
    const { data, error } = await client
      .from("invoices")
      .select("*, orders(order_code)")
      .order("created_at", { ascending: false })
      .limit(300);
    if (error) {
      console.error("loadInvoices error:", error);
      return;
    }
    invoicesCache = data || [];
  }

  function renderInvoicesTable() {
    const body = $("invoicesBody");
    if (!body) return;
    if (!invoicesCache.length) {
      body.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:28px;" class="muted">لا توجد فواتير بعد. اضغط «فاتورة جديدة» للبدء.</td></tr>`;
      return;
    }
    body.innerHTML = invoicesCache.map(inv => `
      <tr>
        <td><strong style="color:#C2410C;">${escapeHTML(inv.invoice_no)}</strong></td>
        <td style="font-size:0.8rem; color:var(--text-muted);">${new Date(inv.created_at).toLocaleDateString("ar-EG")}</td>
        <td>${escapeHTML(inv.customer_name)}</td>
        <td style="font-size:0.8rem;">${inv.orders?.order_code ? `<span class="status-pill">${escapeHTML(inv.orders.order_code)}</span>` : '<span class="muted">—</span>'}</td>
        <td>${escapeHTML(inv.shipping_city || "—")}</td>
        <td><strong>${formatEGP(inv.total)}</strong></td>
        <td style="display:flex; gap:6px;">
          <button type="button" class="btn-outline btn-sm inv-preview-btn" data-invoice-id="${escapeHTML(inv.id)}" title="معاينة وطباعة"><i class="fa-solid fa-print"></i></button>
          <button type="button" class="btn-outline btn-sm inv-delete-btn" data-invoice-id="${escapeHTML(inv.id)}" title="حذف"><i class="fa-solid fa-trash"></i></button>
        </td>
      </tr>
    `).join("");
  }

  function populateInvoiceProductSelect() {
    const select = $("invProductSelect");
    if (!select) return;
    const term = ($("invProductSearch")?.value || "").trim().toLowerCase();
    const list = productsCache
      .filter(p => !term || `${p.name} ${p.model || ""} ${p.id}`.toLowerCase().includes(term))
      .sort((a, b) => String(a.name).localeCompare(String(b.name), "ar"));
    select.innerHTML = list.map(p =>
      `<option value="${escapeHTML(p.id)}">${escapeHTML(p.name)} — ${formatEGP(p.price)}</option>`
    ).join("") || `<option value="">لا توجد نتائج</option>`;
  }

  function invoiceItemImage(p) {
    const gallery = Array.isArray(p.gallery) ? p.gallery : [];
    return resolveAdminImageUrl(p.image || gallery[0] || p.fallback_image || "");
  }

  function openInvoiceEditor() {
    invoiceDraft = { id: null, invoice_no: null, items: [] };
    ["invCustomerName", "invCustomerPhone", "invCity", "invAddress", "invShippingNotes"].forEach(id => {
      const el = $(id);
      if (el) el.value = "";
    });
    $("invShippingCost").value = 0;
    $("invDiscount").value = 0;
    $("invQty").value = 1;
    $("invProductSearch").value = "";
    populateInvoiceProductSelect();
    renderInvoiceItems();
    openAdminModal("invoiceModal");
  }

  function renderInvoiceItems() {
    const body = $("invItemsBody");
    if (!body) return;
    if (!invoiceDraft.items.length) {
      body.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:20px;" class="muted">أضف منتجات من القائمة أعلاه.</td></tr>`;
      updateInvoiceTotals();
      return;
    }
    body.innerHTML = invoiceDraft.items.map((it, i) => `
      <tr>
        <td><img src="${escapeHTML(it.image)}" alt="" class="inv-thumb" /></td>
        <td>
          <strong style="font-size:0.85rem;">${escapeHTML(it.name)}</strong>
          <div class="inv-item-desc">${escapeHTML(it.description || "")}</div>
        </td>
        <td>${formatEGP(it.unit_price)}</td>
        <td><input type="number" min="1" value="${it.qty}" class="acc-input inv-qty-input" data-index="${i}" style="width:70px;" /></td>
        <td><strong>${formatEGP(it.unit_price * it.qty)}</strong></td>
        <td><button type="button" class="btn-outline btn-sm inv-remove-item" data-index="${i}"><i class="fa-solid fa-xmark"></i></button></td>
      </tr>
    `).join("");
    updateInvoiceTotals();
  }

  function invoiceSubtotal() {
    return invoiceDraft.items.reduce((s, it) => s + it.unit_price * it.qty, 0);
  }

  function invoiceNumbers() {
    const subtotal = invoiceSubtotal();
    const shipping = Number($("invShippingCost")?.value) || 0;
    const discount = Number($("invDiscount")?.value) || 0;
    const total = Math.max(0, subtotal + shipping - discount);
    return { subtotal, shipping, discount, total };
  }

  function updateInvoiceTotals() {
    const { subtotal, shipping, discount, total } = invoiceNumbers();
    $("invSubtotal").textContent = formatEGP(subtotal);
    $("invShippingOut").textContent = formatEGP(shipping);
    $("invDiscountOut").textContent = formatEGP(discount);
    $("invTotalOut").textContent = formatEGP(total);
  }

  function addInvoiceItem() {
    const productId = $("invProductSelect").value;
    const qty = Math.max(1, Number($("invQty").value) || 1);
    const product = productsCache.find(p => String(p.id) === String(productId));
    if (!product) {
      showAdminToast("اختر منتجاً صالحاً", "error");
      return;
    }
    const existing = invoiceDraft.items.find(it => String(it.product_id) === String(product.id));
    if (existing) {
      existing.qty += qty;
    } else {
      invoiceDraft.items.push({
        product_id: product.id,
        model: product.model || "",
        name: product.name,
        description: product.short_desc || product.specs_summary || "",
        image: invoiceItemImage(product),
        unit_price: Number(product.price) || 0,
        qty
      });
    }
    $("invQty").value = 1;
    renderInvoiceItems();
  }

  function invoiceDraftCustomer() {
    return {
      customer_name: ($("invCustomerName").value || "").trim(),
      customer_phone: ($("invCustomerPhone").value || "").trim(),
      shipping_city: ($("invCity").value || "").trim(),
      shipping_address: ($("invAddress").value || "").trim(),
      shipping_notes: ($("invShippingNotes").value || "").trim(),
      shipping_cost: Number($("invShippingCost").value) || 0,
      discount: Number($("invDiscount").value) || 0
    };
  }

  function invoiceSheetHtml(inv) {
    const items = inv.items || [];
    const subtotal = items.reduce((s, it) => s + (Number(it.unit_price) || 0) * (Number(it.qty) || 0), 0);
    const shipping = Number(inv.shipping_cost) || 0;
    const discount = Number(inv.discount) || 0;
    const total = Number(inv.total) || subtotal + shipping - discount;
    const orderCode = inv.orders?.order_code || inv.order_code || "";
    const date = inv.created_at
      ? new Date(inv.created_at).toLocaleDateString("ar-EG", { year: "numeric", month: "long", day: "numeric" })
      : new Date().toLocaleDateString("ar-EG", { year: "numeric", month: "long", day: "numeric" });

    return `
      <div class="inv-head">
        <div class="inv-brand">
          <img src="../assets/logo.webp" alt="Diamond Store" class="inv-logo" onerror="this.style.display='none'" />
          <div>
            <div class="inv-store-name">Diamond Store</div>
            <div class="inv-store-sub">الأجهزة المنزلية والمطبخية</div>
          </div>
        </div>
        <div class="inv-meta">
          <div class="inv-title">فاتورة</div>
          <div class="inv-no">${escapeHTML(inv.invoice_no || "مسودة")}</div>
          <div class="inv-date">${escapeHTML(date)}</div>
          ${orderCode ? `<div class="inv-date">رقم الطلب: <span style="direction:ltr;">${escapeHTML(orderCode)}</span></div>` : ""}
        </div>
      </div>

      <div class="inv-parties">
        <div class="inv-box">
          <div class="inv-box-title">بيانات العميل</div>
          <div class="inv-line"><span>الاسم</span><strong>${escapeHTML(inv.customer_name || "—")}</strong></div>
          <div class="inv-line"><span>الهاتف</span><strong>${escapeHTML(inv.customer_phone || "—")}</strong></div>
          <div class="inv-line"><span>المحافظة</span><strong>${escapeHTML(inv.shipping_city || "—")}</strong></div>
          <div class="inv-line"><span>العنوان</span><strong>${escapeHTML(inv.shipping_address || "—")}</strong></div>
        </div>
        <div class="inv-box">
          <div class="inv-box-title">بيانات الشحن</div>
          <div class="inv-line"><span>طريقة الشحن</span><strong>توصيل للمنزل</strong></div>
          <div class="inv-line"><span>مصاريف الشحن</span><strong>${formatEGP(shipping)}</strong></div>
          <div class="inv-line"><span>ملاحظات</span><strong>${escapeHTML(inv.shipping_notes || "—")}</strong></div>
        </div>
      </div>

      <table class="inv-table">
        <thead>
          <tr>
            <th style="width:64px;">الصورة</th>
            <th>المنتج</th>
            <th style="width:90px;">السعر</th>
            <th style="width:60px;">الكمية</th>
            <th style="width:100px;">الإجمالي</th>
          </tr>
        </thead>
        <tbody>
          ${items.map(it => `
            <tr>
              <td><img src="${escapeHTML(it.image || "")}" alt="" class="inv-sheet-thumb" onerror="this.style.visibility='hidden'" /></td>
              <td>
                <div class="inv-prod-name">${escapeHTML(it.name)}</div>
                ${it.model ? `<div class="inv-prod-model">موديل: ${escapeHTML(it.model)}</div>` : ""}
                ${it.description ? `<div class="inv-prod-desc">${escapeHTML(it.description)}</div>` : ""}
              </td>
              <td>${formatEGP(it.unit_price)}</td>
              <td>${it.qty}</td>
              <td><strong>${formatEGP((Number(it.unit_price) || 0) * (Number(it.qty) || 0))}</strong></td>
            </tr>
          `).join("") || `<tr><td colspan="5" class="muted" style="text-align:center; padding:16px;">لا توجد منتجات</td></tr>`}
        </tbody>
      </table>

      <div class="inv-summary">
        <div class="inv-summary-row"><span>المجموع الفرعي</span><strong>${formatEGP(subtotal)}</strong></div>
        <div class="inv-summary-row"><span>مصاريف الشحن</span><strong>${formatEGP(shipping)}</strong></div>
        ${discount ? `<div class="inv-summary-row"><span>الخصم</span><strong>− ${formatEGP(discount)}</strong></div>` : ""}
        <div class="inv-summary-row inv-grand"><span>الإجمالي المستحق</span><strong>${formatEGP(total)}</strong></div>
      </div>

      ${inv.notes ? `<div class="inv-notes"><strong>ملاحظات:</strong> ${escapeHTML(inv.notes)}</div>` : ""}
      <div class="inv-signs">
        <div class="inv-sign"><span>توقيع البائع</span></div>
        <div class="inv-sign"><span>توقيع المستلم</span></div>
      </div>
      <div class="inv-foot">شكراً لتعاملكم مع Diamond Store — هذه الفاتورة صادرة إلكترونياً.</div>
    `;
  }

  let invoicePreviewData = null;

  function showInvoicePreview(inv) {
    invoicePreviewData = inv || null;
    const sheet = $("invoiceSheet");
    if (sheet) sheet.innerHTML = invoiceSheetHtml(invoicePreviewData || {});
    openAdminModal("invoicePreviewModal");
  }

  function waitForSheetImages(root) {
    const pending = Array.from(root.querySelectorAll("img")).map(img =>
      img.complete ? Promise.resolve() : new Promise(res => {
        img.addEventListener("load", res, { once: true });
        img.addEventListener("error", res, { once: true });
      })
    );
    return Promise.race([Promise.all(pending), new Promise(res => setTimeout(res, 3000))]);
  }

  async function printInvoiceSheet() {
    const area = $("printArea");
    if (!area) return;
    if (!invoicePreviewData) {
      showAdminToast("افتح معاينة الفاتورة أولاً وراجعها قبل الطباعة", "error");
      return;
    }
    area.innerHTML = `<div class="invoice-sheet">${invoiceSheetHtml(invoicePreviewData)}</div>`;
    await waitForSheetImages(area);
    const cleanup = () => {
      area.innerHTML = "";
      document.removeEventListener("afterprint", cleanup);
    };
    document.addEventListener("afterprint", cleanup);
    window.print();
    setTimeout(cleanup, 1500);
  }

  async function saveInvoice() {
    const customer = invoiceDraftCustomer();
    if (!customer.customer_name) {
      showAdminToast("اكتب اسم العميل أولاً", "error");
      return;
    }
    if (!invoiceDraft.items.length) {
      showAdminToast("أضف منتجاً واحداً على الأقل", "error");
      return;
    }
    const { subtotal, total } = invoiceNumbers();
    const payload = {
      ...customer,
      subtotal,
      total,
      items: invoiceDraft.items,
      notes: ""
    };
    const btn = $("btnSaveInvoice");
    btn.disabled = true;
    const { data, error } = await client.from("invoices").insert(payload).select().single();
    btn.disabled = false;
    if (error) {
      showAdminToast("تعذر حفظ الفاتورة: " + error.message, "error");
      return;
    }
    invoiceDraft.id = data.id;
    invoiceDraft.invoice_no = data.invoice_no;
    invoicesCache.unshift(data);
    renderInvoicesTable();
    closeAdminModal("invoiceModal");
    showInvoicePreview(data);
    showAdminToast(`تم حفظ الفاتورة ${data.invoice_no}`, "success");
  }

  function bindInvoiceEvents() {
    $("btnNewInvoice")?.addEventListener("click", openInvoiceEditor);
    $("btnRefreshInvoices")?.addEventListener("click", async () => {
      await loadInvoices();
      renderInvoicesTable();
      showAdminToast("تم تحديث الفواتير", "success");
    });
    $("invProductSearch")?.addEventListener("input", populateInvoiceProductSelect);
    $("btnAddInvoiceItem")?.addEventListener("click", addInvoiceItem);
    $("invQty")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); addInvoiceItem(); }
    });
    ["invShippingCost", "invDiscount"].forEach(id => {
      $(id)?.addEventListener("input", updateInvoiceTotals);
    });

    $("invItemsBody")?.addEventListener("input", (e) => {
      if (!e.target.classList.contains("inv-qty-input")) return;
      const idx = Number(e.target.dataset.index);
      const qty = Math.max(1, Number(e.target.value) || 1);
      if (invoiceDraft.items[idx]) {
        invoiceDraft.items[idx].qty = qty;
        renderInvoiceItems();
      }
    });
    $("invItemsBody")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".inv-remove-item");
      if (!btn) return;
      invoiceDraft.items.splice(Number(btn.dataset.index), 1);
      renderInvoiceItems();
    });

    $("btnSaveInvoice")?.addEventListener("click", saveInvoice);
    $("btnPreviewInvoice")?.addEventListener("click", () => {
      const customer = invoiceDraftCustomer();
      if (!customer.customer_name || !invoiceDraft.items.length) {
        showAdminToast("اكتب اسم العميل وأضف منتجاً للمعاينة", "error");
        return;
      }
      const { subtotal, total } = invoiceNumbers();
      showInvoicePreview({ ...customer, subtotal, total, items: invoiceDraft.items, invoice_no: invoiceDraft.invoice_no });
    });
    $("btnPrintInvoice")?.addEventListener("click", printInvoiceSheet);

    $("modalOrderDetailsBody")?.addEventListener("click", async (e) => {
      const btn = e.target.closest(".order-invoice-btn");
      if (!btn) return;
      const id = btn.dataset.invoiceId;
      let inv = invoicesCache.find(x => String(x.id) === String(id));
      if (!inv) {
        const { data, error } = await client.from("invoices").select("*").eq("id", id).maybeSingle();
        if (error || !data) {
          showAdminToast("تعذر تحميل فاتورة الطلب", "error");
          return;
        }
        inv = data;
      }
      showInvoicePreview(inv);
    });

    $("invoicesBody")?.addEventListener("click", async (e) => {
      const previewBtn = e.target.closest(".inv-preview-btn");
      const deleteBtn = e.target.closest(".inv-delete-btn");
      if (previewBtn) {
        const inv = invoicesCache.find(x => String(x.id) === String(previewBtn.dataset.invoiceId));
        if (inv) showInvoicePreview(inv);
      } else if (deleteBtn) {
        if (!confirm("حذف هذه الفاتورة نهائياً؟")) return;
        const { error } = await client.from("invoices").delete().eq("id", deleteBtn.dataset.invoiceId);
        if (error) {
          showAdminToast("تعذر حذف الفاتورة: " + error.message, "error");
          return;
        }
        invoicesCache = invoicesCache.filter(x => String(x.id) !== String(deleteBtn.dataset.invoiceId));
        renderInvoicesTable();
        showAdminToast("تم حذف الفاتورة", "success");
      }
    });
  }

  // Overview KPIs Calculator
  function renderOverviewKPIs() {
    $("kpiTotalProducts").textContent = productsCache.length;
    const inStock = productsCache.filter(p => p.in_stock).length;
    $("kpiInStockProducts").textContent = inStock;
    $("kpiTotalOrders").textContent = ordersCache.length;

    const revenue = ordersCache
      .filter(o => o.status === 'تم التوصيل' || o.status === 'تم الشحن' || o.status === 'قيد التجهيز')
      .reduce((sum, o) => sum + (Number(o.total) || 0), 0);
    $("kpiTotalRevenue").textContent = formatEGP(revenue);
    renderTopCategories();
  }

  // ============================
  // ADMIN USERS MANAGEMENT (super admin only, via admin-users Edge Function)
  // ============================
  let adminUsersCache = [];
  let currentAdminUser = null;

  async function callAdminUsersApi(payload) {
    const { data: sessionData } = await client.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) throw new Error("لا توجد جلسة نشطة");

    const res = await fetch(`${config.url}/functions/v1/admin-users`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "فشل الاتصال بالسيرفر");
    return data;
  }

  async function loadAdminUsers() {
    const tbody = $("adminUsersTableBody");
    if (!tbody) return;
    try {
      const data = await callAdminUsersApi({ action: "list" });
      adminUsersCache = data.users || [];
      if (adminUsersCache.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:24px;" class="muted">لا يوجد مستخدمون مسجلون.</td></tr>';
        return;
      }
      tbody.innerHTML = adminUsersCache.map((u) => `
        <tr>
          <td><strong>${escapeHTML(u.username || (u.email || '—').split('@')[0])}</strong></td>
          <td>${escapeHTML(u.display_name || '—')}</td>
          <td><span class="user-badge">${u.role === 'super_admin' ? 'مشرف رئيسي' : 'مشرف'}</span></td>
          <td class="user-perms">${u.role === 'super_admin' || !Array.isArray(u.permissions)
            ? '<span class="perms-all">كل الأقسام</span>'
            : (u.permissions.length
              ? u.permissions.map((k) => `<span class="perm-chip">${escapeHTML(sectionLabel(k))}</span>`).join('')
              : '<span class="muted">—</span>')}</td>
          <td>${u.active ? '<i class="fa-solid fa-circle-check" style="color:#15803d;"></i> نشط' : '<i class="fa-solid fa-circle-xmark" style="color:#b91c1c;"></i> معطّل'}</td>
          <td class="muted">${u.last_sign_in_at ? new Date(u.last_sign_in_at).toLocaleDateString('ar-EG') : 'لم يسجّل بعد'}</td>
          <td>
            <button class="btn-outline btn-sm" onclick="openEditAdminUser('${escapeHTML(u.user_id)}')"><i class="fa-solid fa-pen"></i> تعديل</button>
            <button class="btn-secondary btn-sm" onclick="deleteAdminUser('${escapeHTML(u.user_id)}')"><i class="fa-solid fa-trash"></i> حذف</button>
          </td>
        </tr>`).join('');
    } catch (err) {
      console.error("loadAdminUsers error:", err);
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:24px;" class="muted">تعذر تحميل المستخدمين.</td></tr>';
      showAdminToast("تعذر تحميل المستخدمين: " + err.message, "error");
    }
  }

  function renderPermissionChecks(selectedKeys) {
    const list = $("auPermissionsList");
    if (!list) return;
    const selected = new Set(selectedKeys || []);
    list.innerHTML = ADMIN_SECTIONS.map((s) => `
      <label class="perm-item">
        <input type="checkbox" value="${s.key}" ${selected.has(s.key) ? "checked" : ""}>
        <span>${s.label}</span>
      </label>`).join("");
  }

  function getSelectedPermissions() {
    return [...document.querySelectorAll("#auPermissionsList input[type=checkbox]:checked")].map((cb) => cb.value);
  }

  function syncPermissionVisibility() {
    const group = $("auPermissionsGroup");
    const list = $("auPermissionsList");
    const hint = $("auPermissionsHint");
    if (!group || !list) return;
    const isSuper = $("auRole").value === "super_admin";
    group.classList.toggle("is-super", isSuper);
    list.querySelectorAll("input").forEach((cb) => {
      cb.disabled = isSuper;
      if (isSuper) cb.checked = true;
    });
    hint.textContent = isSuper
      ? "المشرف الرئيسي يملك جميع الأقسام دائمًا، بالإضافة إلى إدارة المستخدمين."
      : "إدارة المستخدمين متاحة للمشرف الرئيسي فقط.";
  }

  window.openAddAdminUser = function() {
    currentAdminUser = null;
    $("adminUserModalTitle").innerHTML = '<i class="fa-solid fa-user-plus"></i> إضافة مشرف جديد';
    $("auUserId").value = "";
    $("auUsername").value = "";
    $("auUsername").disabled = false;
    $("auDisplayName").value = "";
    $("auRole").value = "admin";
    $("auPassword").value = "";
    $("auPassword").required = true;
    $("auPasswordHint").textContent = "";
    $("auActiveGroup").style.display = "none";
    renderPermissionChecks(ALL_SECTION_KEYS);
    syncPermissionVisibility();
    window.openAdminModal("adminUserModal");
  };

  window.openEditAdminUser = function(userId) {
    const u = adminUsersCache.find(x => x.user_id === userId);
    if (!u) return;
    currentAdminUser = u;
    $("adminUserModalTitle").innerHTML = '<i class="fa-solid fa-user-pen"></i> تعديل بيانات المشرف';
    $("auUserId").value = u.user_id;
    $("auUsername").value = u.username || (u.email || "").split("@")[0] || "";
    $("auUsername").disabled = false;
    $("auDisplayName").value = u.display_name || "";
    $("auRole").value = u.role;
    $("auPassword").value = "";
    $("auPassword").required = false;
    $("auPasswordHint").textContent = "(اتركها فارغة للاحتفاظ بالحالية)";
    $("auActiveGroup").style.display = "";
    $("auActive").checked = Boolean(u.active);
    renderPermissionChecks(adminAllowedSections(u));
    syncPermissionVisibility();
    window.openAdminModal("adminUserModal");
  };

  $("auRole")?.addEventListener("change", syncPermissionVisibility);
  $("btnPermAll")?.addEventListener("click", () => {
    document.querySelectorAll("#auPermissionsList input[type=checkbox]").forEach((cb) => { cb.checked = true; });
  });
  $("btnPermNone")?.addEventListener("click", () => {
    document.querySelectorAll("#auPermissionsList input[type=checkbox]").forEach((cb) => { cb.checked = false; });
  });

  window.deleteAdminUser = async function(userId) {
    const u = adminUsersCache.find(x => x.user_id === userId);
    if (!u) return;
    if (!confirm(`هل أنت متأكد من حذف المشرف ${u.username || u.display_name || userId} نهائياً؟`)) return;
    try {
      await callAdminUsersApi({ action: "delete", user_id: userId });
      showAdminToast("تم حذف المشرف من Supabase", "success");
      await loadAdminUsers();
    } catch (err) {
      showAdminToast("تعذر الحذف: " + err.message, "error");
    }
  };

  $("btnAddAdminUser")?.addEventListener("click", () => window.openAddAdminUser());

  $("adminUserForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("btnSaveAdminUser");
    btn.disabled = true;
    btn.textContent = "جارٍ الحفظ في Supabase...";
    try {
      const role = $("auRole").value;
      const permsPayload = role === "super_admin" ? {} : { permissions: getSelectedPermissions() };
      if (role !== "super_admin" && permsPayload.permissions.length === 0) {
        showAdminToast("اختر قسمًا واحدًا على الأقل لهذا المستخدم", "error");
        return;
      }
      if (currentAdminUser) {
        await callAdminUsersApi({
          action: "update",
          user_id: $("auUserId").value,
          username: $("auUsername").value.trim(),
          display_name: $("auDisplayName").value,
          role,
          active: $("auActive").checked,
          password: $("auPassword").value || undefined,
          ...permsPayload
        });
        showAdminToast("تم تحديث بيانات المشرف مباشرة في Supabase", "success");
      } else {
        await callAdminUsersApi({
          action: "create",
          username: $("auUsername").value.trim(),
          password: $("auPassword").value,
          display_name: $("auDisplayName").value,
          role,
          ...permsPayload
        });
        showAdminToast("تم إنشاء المشرف ويمكنه تسجيل الدخول فوراً", "success");
      }
      window.closeAdminModal("adminUserModal");
      await loadAdminUsers();
    } catch (err) {
      showAdminToast("تعذر الحفظ: " + err.message, "error");
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-check"></i> حفظ المشرف';
    }
  });

  // Navigation tab clicks
  document.querySelectorAll(".nav-tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const tab = btn.getAttribute("data-tab");
      window.switchTab(tab);
    });
  });

  // Login Form Submission
  $("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("loginButton");
    btn.disabled = true;
    btn.textContent = "جارٍ التحقق والتسجيل...";
    $("loginMessage").textContent = "";

    const loginValue = $("loginEmail").value.trim().toLowerCase();
    const password = $("password").value;

    // Login is by username; Supabase Auth stores it as <username>@admin.diamondstore.local
    const email = loginValue.includes("@") ? loginValue : `${loginValue}@admin.diamondstore.local`;
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    btn.disabled = false;
    btn.innerHTML = `<i class="fa-solid fa-lock"></i> دخول آمن`;

    if (error) {
      $("loginMessage").textContent = "تعذر تسجيل الدخول. يرجى التأكد من اسم المستخدم وكلمة المرور.";
      return;
    }

    await renderSession(data.session);
  });

  // Logout Button
  $("logoutButton").addEventListener("click", async () => {
    await client.auth.signOut();
    currentAdmin = null;
    hide("dashboardPanel");
    show("loginPanel");
    $("appShell").classList.add("auth-mode");
    showAdminToast("تم تسجيل الخروج بأمان", "info");
  });

  // Listen to Auth State changes
  client.auth.onAuthStateChange((_event, session) => {
    window.setTimeout(() => renderSession(session), 0);
  });

  // Analytics tab (daily / monthly / yearly reports)
  if (window.DiamondAnalytics) {
    window.DiamondAnalytics.init({
      getData: () => ({
        orders: ordersCache,
        orderItems: orderItemsCache,
        products: productsCache,
        expenses: expensesCache
      }),
      onRefresh: async () => {
        await Promise.all([loadOrders(), loadAccounting()]);
        renderOverviewKPIs();
        renderAccounting();
      },
      toast: showAdminToast
    });
  }

  // Check initial session
  bindAccountingEvents();
  bindInvoiceEvents();
  client.auth.getSession().then(({ data }) => renderSession(data.session));
})();
