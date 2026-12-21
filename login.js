// ============================================================================
// DIAMOND STORE — CUSTOMER ACCOUNT PAGE (Supabase Auth)
// Sign in, sign up, password reset and the signed-in account summary.
// Uses the public publishable (anon) key only — never the service_role key.
// ============================================================================
(function () {
  'use strict';

  var CONFIG = window.DIAMOND_SUPABASE_CONFIG || {};
  var client = null;

  function isConfigured() {
    return Boolean(
      window.supabase &&
      typeof window.supabase.createClient === 'function' &&
      typeof CONFIG.url === 'string' && CONFIG.url.trim() !== '' &&
      typeof CONFIG.anonKey === 'string' && CONFIG.anonKey.trim() !== '' &&
      !CONFIG.url.includes('YOUR-PROJECT-REF') &&
      !CONFIG.anonKey.includes('YOUR_SUPABASE')
    );
  }

  function getClient() {
    if (!isConfigured()) return null;
    if (!client) {
      client = window.supabase.createClient(CONFIG.url.trim(), CONFIG.anonKey.trim(), {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });
    }
    return client;
  }

  // Only same-site relative paths are allowed as a post-login destination.
  function sanitizeNext(value) {
    var raw = String(value || '').trim();
    if (!raw) return '';
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|\\)/i.test(raw)) return '';
    if (raw.indexOf('\\') !== -1) return '';
    if (!/^[a-z0-9._~!$&'()*+,;=:@/?%#-]+$/i.test(raw) && raw.charAt(0) !== '/') return '';
    if (/^\/?login\.html/i.test(raw)) return '';
    return raw;
  }

  function nextParam() {
    try {
      return sanitizeNext(new URLSearchParams(window.location.search).get('next'));
    } catch (e) {
      return '';
    }
  }

  function translateError(error) {
    var code = error && (error.code || error.error_code) || '';
    var message = (error && error.message) || '';
    var map = {
      invalid_credentials: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
      email_not_confirmed: 'لطفاً فعّل حسابك من رابط التفعيل المرسل إلى بريدك الإلكتروني.',
      user_already_exists: 'هذا البريد الإلكتروني مسجّل بالفعل. جرّب تسجيل الدخول.',
      email_exists: 'هذا البريد الإلكتروني مسجّل بالفعل. جرّب تسجيل الدخول.',
      weak_password: 'كلمة المرور ضعيفة. استخدم 8 أحرف على الأقل.',
      over_request_rate_limit: 'محاولات كثيرة في وقت قصير. انتظر دقيقة وحاول مرة أخرى.',
      over_email_send_rate_limit: 'تم إرسال رسائل كثيرة. انتظر قليلاً وحاول مرة أخرى.',
      user_banned: 'تم إيقاف هذا الحساب. تواصل مع خدمة العملاء.',
      flow_state_invalid: 'رابط الاستعادة غير صالح أو انتهت صلاحيته. اطلب رابطاً جديداً.'
    };
    if (code && map[code]) return map[code];
    if (/invalid login credentials/i.test(message)) return map.invalid_credentials;
    if (/email not confirmed/i.test(message)) return map.email_not_confirmed;
    if (/already registered|already exists/i.test(message)) return map.user_already_exists;
    if (/password/i.test(message) && /weak|at least|characters/i.test(message)) return map.weak_password;
    if (/rate limit|too many/i.test(message)) return map.over_request_rate_limit;
    if (/failed to fetch|network|load failed/i.test(message)) {
      return 'تعذر الاتصال بخدمة الحسابات. تأكد من اتصالك بالإنترنت وحاول مرة أخرى.';
    }
    return message || 'حدث خطأ غير متوقع. حاول مرة أخرى.';
  }

  function isValidEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || '').trim());
  }

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  ready(function () {
    var views = {
      login: document.getElementById('loginForm'),
      signup: document.getElementById('signupForm'),
      forgot: document.getElementById('forgotForm'),
      reset: document.getElementById('resetForm'),
      account: document.getElementById('accountView')
    };
    var tabs = document.getElementById('authTabs');
    var cardTitle = document.getElementById('authCardTitle');
    var cardSub = document.getElementById('authCardSub');
    var messageBox = document.getElementById('authMessage');
    var currentView = 'login';

    function showMessage(text, type) {
      if (!messageBox) return;
      if (!text) {
        messageBox.hidden = true;
        messageBox.textContent = '';
        return;
      }
      messageBox.className = 'auth-message ' + (type === 'success' ? 'is-success' : type === 'info' ? 'is-info' : 'is-error');
      messageBox.textContent = text;
      messageBox.hidden = false;
    }

    function setFieldError(id, text) {
      var el = document.getElementById(id);
      if (!el) return;
      el.textContent = text || '';
      el.hidden = !text;
    }

    function clearErrors() {
      ['loginError', 'signupError', 'forgotError', 'resetError'].forEach(function (id) {
        setFieldError(id, '');
      });
    }

    var headings = {
      login: ['مرحباً بعودتك', 'سجل دخولك لمتابعة حسابك وعروضك.'],
      signup: ['إنشاء حساب جديد', 'خطوات بسيطة وهيكون عندك حسابك في Diamond Store.'],
      forgot: ['استعادة كلمة المرور', 'هنبعتلك رابط آمن لإعادة التعيين.'],
      reset: ['تعيين كلمة مرور جديدة', 'اختر كلمة مرور قوية لحسابك.'],
      account: ['حسابي', 'بيانات حسابك في Diamond Store.']
    };
    var headingIcons = {
      login: 'fa-solid fa-user-lock',
      signup: 'fa-solid fa-user-plus',
      forgot: 'fa-solid fa-key',
      reset: 'fa-solid fa-lock-open',
      account: 'fa-solid fa-user-check'
    };

    function viewFromUrl() {
      try {
        var mode = new URLSearchParams(window.location.search).get('mode');
        if (mode === 'signup' || mode === 'forgot') return mode;
      } catch (e) { /* ignore */ }
      return 'login';
    }

    function pushViewUrl(name) {
      if (name !== 'login' && name !== 'signup' && name !== 'forgot') return;
      try {
        var url = new URL(window.location.href);
        if (name === 'login') url.searchParams.delete('mode');
        else url.searchParams.set('mode', name);
        if (url.href === window.location.href) return;
        window.history.pushState({ authView: name }, '', url.pathname + url.search + url.hash);
      } catch (e) { /* ignore */ }
    }

    function clearModeUrl() {
      try {
        var url = new URL(window.location.href);
        var mode = url.searchParams.get('mode');
        if (mode !== 'signup' && mode !== 'forgot') return;
        url.searchParams.delete('mode');
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      } catch (e) { /* ignore */ }
    }

    function setView(name) {
      currentView = name;
      Object.keys(views).forEach(function (key) {
        if (views[key]) views[key].hidden = key !== name;
      });
      if (tabs) tabs.hidden = !(name === 'login' || name === 'signup');
      var heading = headings[name] || headings.login;
      if (cardTitle) cardTitle.textContent = heading[0];
      if (cardSub) cardSub.textContent = heading[1];
      var iconEl = document.querySelector('.auth-card-icon i');
      if (iconEl && headingIcons[name]) iconEl.className = headingIcons[name];
      ['tabLogin', 'tabSignup'].forEach(function (id) {
        var tab = document.getElementById(id);
        if (!tab) return;
        var active = (id === 'tabLogin' && name === 'login') || (id === 'tabSignup' && name === 'signup');
        tab.classList.toggle('is-active', active);
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      clearErrors();
      if (name === 'forgot') {
        var loginEmail = document.getElementById('loginEmail');
        var forgotEmail = document.getElementById('forgotEmail');
        if (loginEmail && forgotEmail && loginEmail.value && !forgotEmail.value) forgotEmail.value = loginEmail.value;
      }
      var firstInput = views[name] && views[name].querySelector('input');
      if (firstInput && name !== 'account') {
        try { firstInput.focus({ preventScroll: true }); } catch (e) { firstInput.focus(); }
      }
    }

    document.querySelectorAll('[data-auth-view]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var view = btn.getAttribute('data-auth-view');
        showMessage('', '');
        pushViewUrl(view);
        setView(view);
      });
    });

    window.addEventListener('popstate', function () {
      if (currentView === 'account' || currentView === 'reset') return;
      showMessage('', '');
      setView(viewFromUrl());
    });

    document.querySelectorAll('[data-toggle-password]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var input = document.getElementById(btn.getAttribute('data-toggle-password'));
        if (!input) return;
        var reveal = input.type === 'password';
        input.type = reveal ? 'text' : 'password';
        btn.setAttribute('aria-pressed', reveal ? 'true' : 'false');
        btn.setAttribute('aria-label', reveal ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
        var icon = btn.querySelector('i');
        if (icon) icon.className = reveal ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye';
      });
    });

    function setLoading(button, loading, label) {
      if (!button) return;
      button.disabled = loading;
      button.classList.toggle('is-loading', loading);
      var span = button.querySelector('span');
      if (span) span.textContent = loading ? label : button.getAttribute('data-label') || span.textContent;
    }

    function accountName(user) {
      var meta = (user && user.user_metadata) || {};
      var name = meta.full_name || meta.name || '';
      if (!name && user && user.email) name = user.email.split('@')[0];
      return String(name || 'عميلنا العزيز').trim();
    }

    function showAccount(user) {
      if (!user) return;
      var name = accountName(user);
      var greeting = document.getElementById('accountGreeting');
      var email = document.getElementById('accountEmail');
      var avatar = document.getElementById('accountAvatar');
      var since = document.getElementById('accountSince');
      if (greeting) greeting.textContent = 'أهلاً ' + name;
      if (email) email.textContent = user.email || '';
      if (avatar) avatar.textContent = (name.charAt(0) || 'D').toUpperCase();
      if (since) {
        var created = user.created_at ? new Date(user.created_at) : null;
        if (created && !isNaN(created.getTime())) {
          since.textContent = 'عضو معنا منذ ' + created.toLocaleDateString('ar-EG', { year: 'numeric', month: 'long' });
          since.hidden = false;
        } else {
          since.hidden = true;
        }
      }
      clearModeUrl();
      setView('account');
      loadAccountOrders(user);
    }

    function escHtml(value) {
      return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    }

    function orderStatusLabel(status) {
      var map = {
        pending: 'قيد المراجعة',
        new: 'جديد',
        confirmed: 'تم التأكيد',
        processing: 'قيد التجهيز',
        shipped: 'تم الشحن',
        delivered: 'تم التسليم',
        cancelled: 'ملغي',
        canceled: 'ملغي',
        returned: 'مرتجع',
        refunded: 'تم الاسترداد'
      };
      return map[String(status || '').toLowerCase()] || String(status || 'قيد المراجعة');
    }

    function formatMoney(value) {
      var n = Number(value) || 0;
      return n.toLocaleString('ar-EG') + ' ج.م';
    }

    function renderOrderCard(order) {
      var items = (order.order_items || []).map(function (it) {
        return '<li>' + escHtml(it.name) + ' × ' + escHtml(it.qty) + ' — ' + formatMoney(it.line_total) + '</li>';
      }).join('');
      var date = order.created_at ? new Date(order.created_at).toLocaleDateString('ar-EG') : '';
      return '<article class="order-card">' +
        '<div class="order-card-head"><span>' + escHtml(order.order_code) + '</span>' +
        '<span class="order-status-pill">' + escHtml(orderStatusLabel(order.status)) + '</span></div>' +
        (items ? '<ul class="order-card-items">' + items + '</ul>' : '') +
        '<div class="order-card-meta">الإجمالي: ' + formatMoney(order.total) + (date ? ' • ' + escHtml(date) : '') + '</div>' +
        '</article>';
    }

    async function loadAccountOrders(user) {
      var box = document.getElementById('accountOrdersList');
      if (!box || !user) return;
      var sb = getClient();
      if (!sb) {
        box.textContent = 'خدمة الطلبات غير متاحة حاليًا.';
        return;
      }
      box.textContent = 'جارٍ تحميل الطلبات...';
      try {
        var res = await sb
          .from('orders')
          .select('id, order_code, status, total, payment, created_at, order_items(name, qty, line_total)')
          .eq('customer_id', user.id)
          .order('created_at', { ascending: false })
          .limit(30);
        if (res.error) {
          box.textContent = 'تعذر تحميل الطلبات الآن. حاول لاحقًا.';
          return;
        }
        var orders = res.data || [];
        if (!orders.length) {
          box.textContent = 'لا توجد طلبات محفوظة على حسابك بعد. الطلبات التي تتم وأنت مسجّل الدخول ستظهر هنا.';
          return;
        }
        box.innerHTML = orders.map(renderOrderCard).join('');
      } catch (err) {
        box.textContent = 'تعذر تحميل الطلبات الآن. تحقق من اتصالك بالإنترنت.';
      }
    }

    function finishLogin(session) {
      var next = nextParam();
      if (next) {
        window.location.assign(next);
        return;
      }
      showAccount(session && session.user);
      showMessage('تم تسجيل الدخول بنجاح.', 'success');
    }

    // Login
    var loginForm = document.getElementById('loginForm');
    if (loginForm) {
      loginForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        clearErrors();
        showMessage('', '');
        var email = (document.getElementById('loginEmail').value || '').trim();
        var password = document.getElementById('loginPassword').value || '';
        if (!isValidEmail(email)) return setFieldError('loginError', 'اكتب بريداً إلكترونياً صحيحاً.');
        if (!password) return setFieldError('loginError', 'اكتب كلمة المرور.');
        var supabase = getClient();
        if (!supabase) return setFieldError('loginError', 'خدمة الحسابات غير متاحة حالياً. حاول لاحقاً.');
        var btn = document.getElementById('loginSubmit');
        btn.setAttribute('data-label', 'تسجيل الدخول');
        setLoading(btn, true, 'جارٍ تسجيل الدخول...');
        try {
          var result = await supabase.auth.signInWithPassword({ email: email, password: password });
          if (result.error) throw result.error;
          finishLogin(result.data && result.data.session);
        } catch (err) {
          setFieldError('loginError', translateError(err));
        } finally {
          setLoading(btn, false, 'تسجيل الدخول');
        }
      });
    }

    // Signup
    var signupForm = document.getElementById('signupForm');
    if (signupForm) {
      signupForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        clearErrors();
        showMessage('', '');
        var fullName = (document.getElementById('signupName').value || '').trim();
        var email = (document.getElementById('signupEmail').value || '').trim();
        var password = document.getElementById('signupPassword').value || '';
        var confirm = document.getElementById('signupConfirm').value || '';
        var terms = document.getElementById('signupTerms').checked;
        if (fullName.length < 2) return setFieldError('signupError', 'اكتب اسمك الكامل.');
        if (!isValidEmail(email)) return setFieldError('signupError', 'اكتب بريداً إلكترونياً صحيحاً.');
        if (password.length < 8) return setFieldError('signupError', 'كلمة المرور لازم تكون 8 أحرف على الأقل.');
        if (password !== confirm) return setFieldError('signupError', 'كلمتا المرور غير متطابقتين.');
        if (!terms) return setFieldError('signupError', 'يجب الموافقة على الشروط والأحكام وسياسة الخصوصية.');
        var supabase = getClient();
        if (!supabase) return setFieldError('signupError', 'خدمة الحسابات غير متاحة حالياً. حاول لاحقاً.');
        var btn = document.getElementById('signupSubmit');
        btn.setAttribute('data-label', 'إنشاء الحساب');
        setLoading(btn, true, 'جارٍ إنشاء الحساب...');
        try {
          var redirectTo = window.location.origin + window.location.pathname;
          var next = nextParam();
          if (next) redirectTo += '?next=' + encodeURIComponent(next);
          var result = await supabase.auth.signUp({
            email: email,
            password: password,
            options: {
              data: { full_name: fullName },
              emailRedirectTo: redirectTo
            }
          });
          if (result.error) throw result.error;
          if (result.data && result.data.session) {
            finishLogin(result.data.session);
          } else {
            signupForm.reset();
            clearModeUrl();
            setView('login');
            var loginEmail = document.getElementById('loginEmail');
            if (loginEmail) loginEmail.value = email;
            showMessage('تم إنشاء حسابك بنجاح. بعتنالك رابط تفعيل على بريدك الإلكتروني — افتحه وبعدها سجّل الدخول.', 'success');
          }
        } catch (err) {
          setFieldError('signupError', translateError(err));
        } finally {
          setLoading(btn, false, 'إنشاء الحساب');
        }
      });
    }

    // Forgot password
    var forgotForm = document.getElementById('forgotForm');
    if (forgotForm) {
      forgotForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        clearErrors();
        showMessage('', '');
        var email = (document.getElementById('forgotEmail').value || '').trim();
        if (!isValidEmail(email)) return setFieldError('forgotError', 'اكتب بريداً إلكترونياً صحيحاً.');
        var supabase = getClient();
        if (!supabase) return setFieldError('forgotError', 'خدمة الحسابات غير متاحة حالياً. حاول لاحقاً.');
        var btn = document.getElementById('forgotSubmit');
        btn.setAttribute('data-label', 'إرسال رابط الاستعادة');
        setLoading(btn, true, 'جارٍ الإرسال...');
        try {
          var redirectTo = window.location.origin + window.location.pathname + '?mode=reset';
          var result = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirectTo });
          if (result.error) throw result.error;
          forgotForm.reset();
          clearModeUrl();
          setView('login');
          showMessage('لو البريد ده مسجّل عندنا، هيوصلك رابط إعادة تعيين كلمة المرور خلال دقائق. راجع صندوق الوارد والسبام.', 'success');
        } catch (err) {
          setFieldError('forgotError', translateError(err));
        } finally {
          setLoading(btn, false, 'إرسال رابط الاستعادة');
        }
      });
    }

    // Reset password
    var resetForm = document.getElementById('resetForm');
    if (resetForm) {
      resetForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        clearErrors();
        showMessage('', '');
        var password = document.getElementById('resetPassword').value || '';
        var confirm = document.getElementById('resetConfirm').value || '';
        if (password.length < 8) return setFieldError('resetError', 'كلمة المرور لازم تكون 8 أحرف على الأقل.');
        if (password !== confirm) return setFieldError('resetError', 'كلمتا المرور غير متطابقتين.');
        var supabase = getClient();
        if (!supabase) return setFieldError('resetError', 'خدمة الحسابات غير متاحة حالياً. حاول لاحقاً.');
        var btn = document.getElementById('resetSubmit');
        btn.setAttribute('data-label', 'حفظ كلمة المرور');
        setLoading(btn, true, 'جارٍ الحفظ...');
        try {
          var result = await supabase.auth.updateUser({ password: password });
          if (result.error) throw result.error;
          resetForm.reset();
          var sessionResult = await supabase.auth.getSession();
          var session = sessionResult && sessionResult.data && sessionResult.data.session;
          if (session && session.user) showAccount(session.user);
          else setView('login');
          showMessage('تم تعيين كلمة المرور الجديدة بنجاح.', 'success');
        } catch (err) {
          setFieldError('resetError', translateError(err));
        } finally {
          setLoading(btn, false, 'حفظ كلمة المرور');
        }
      });
    }

    // Logout
    var logoutButton = document.getElementById('logoutButton');
    if (logoutButton) {
      logoutButton.addEventListener('click', async function () {
        var supabase = getClient();
        logoutButton.disabled = true;
        try {
          if (supabase) await supabase.auth.signOut();
        } catch (e) { /* session is cleared locally either way */ }
        logoutButton.disabled = false;
        clearModeUrl();
        setView('login');
        showMessage('تم تسجيل الخروج. نورت في أي وقت!', 'info');
      });
    }

    function isRecoveryUrl() {
      try {
        if (new URLSearchParams(window.location.search).get('mode') === 'reset') return true;
      } catch (e) { /* ignore */ }
      var hash = window.location.hash || '';
      return /(?:^|[#&])type=recovery(?:&|$)/.test(hash);
    }

    var trackForm = document.getElementById('trackOrderForm');
    if (trackForm) {
      trackForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        var errBox = document.getElementById('trackError');
        var out = document.getElementById('trackResult');
        if (errBox) errBox.hidden = true;
        if (out) out.innerHTML = '';
        var code = (document.getElementById('trackOrderCode').value || '').trim();
        var phone = (document.getElementById('trackPhone').value || '').replace(/[^0-9]/g, '');
        if (!code) {
          if (errBox) { errBox.textContent = 'اكتب رقم الطلب.'; errBox.hidden = false; }
          return;
        }
        if (!/^01[0125]\d{8}$/.test(phone)) {
          if (errBox) { errBox.textContent = 'اكتب رقم موبايل مصري صحيح من 11 رقم.'; errBox.hidden = false; }
          return;
        }
        var sb = getClient();
        if (!sb) {
          if (out) out.textContent = 'خدمة الطلبات غير متاحة حاليًا.';
          return;
        }
        var trackBtn = document.getElementById('trackSubmit');
        if (trackBtn) trackBtn.disabled = true;
        try {
          var res = await sb.rpc('lookup_order', { p_order_code: code, p_phone: phone });
          if (res.error) {
            if (out) out.textContent = 'تعذر تتبع الطلب الآن. حاول مرة أخرى.';
            return;
          }
          if (!res.data) {
            if (out) out.textContent = 'لم نعثر على طلب بهذا الرقم والموبايل. تأكد من البيانات وحاول مرة أخرى.';
            return;
          }
          var o = res.data;
          if (out) {
            out.innerHTML = renderOrderCard({
              order_code: o.order_code,
              status: o.status,
              total: o.total,
              created_at: o.created_at,
              order_items: (o.items || []).map(function (it) {
                return { name: it.name, qty: it.qty, line_total: it.line_total };
              })
            });
          }
        } catch (err) {
          if (out) out.textContent = 'تعذر تتبع الطلب الآن. تحقق من اتصالك بالإنترنت.';
        } finally {
          if (trackBtn) trackBtn.disabled = false;
        }
      });
    }

    var supabase = getClient();
    if (!supabase) {
      setFieldError('loginError', 'خدمة الحسابات غير متاحة حالياً. حاول لاحقاً.');
      showMessage('تعذر الاتصال بخدمة الحسابات. تأكد من إعداد الموقع أو حاول لاحقاً.', 'error');
      setView(isRecoveryUrl() ? 'reset' : viewFromUrl());
      return;
    }

    supabase.auth.onAuthStateChange(function (event, session) {
      if (event === 'PASSWORD_RECOVERY') {
        showMessage('رابط الاستعادة صالح. اختر كلمة المرور الجديدة.', 'info');
        setView('reset');
      } else if (event === 'SIGNED_OUT') {
        if (currentView === 'account') setView('login');
      }
    });

    if (isRecoveryUrl()) {
      showMessage('اختر كلمة مرور جديدة لحسابك.', 'info');
      setView('reset');
      return;
    }

    supabase.auth.getSession().then(function (result) {
      var session = result && result.data && result.data.session;
      if (session && session.user) showAccount(session.user);
      else setView(viewFromUrl());
    }).catch(function () {
      setView(viewFromUrl());
    });
  });

  // Small public surface for tests and debugging.
  window.DiamondAuth = {
    sanitizeNext: sanitizeNext,
    translateError: translateError,
    isValidEmail: isValidEmail
  };
})();
