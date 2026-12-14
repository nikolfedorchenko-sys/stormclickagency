/* Спільне для всіх сторінок: мобільне меню, мобільна панель дій, тексти з config.js, події аналітики. Без бібліотек. */
(function () {
  var C = window.SV_CONFIG || {};

  /* ---------- мобільне меню (бургер видно до 1260 px) ---------- */
  var menu = document.getElementById('menu'), burger = document.querySelector('.burger');
  if (menu && burger) {
    var closeBtn = menu.querySelector('.close');
    var focusables = function () { return menu.querySelectorAll('a[href], button:not([disabled])'); };
    var open = function () {
      menu.hidden = false; document.body.classList.add('menu-open');
      burger.setAttribute('aria-expanded', 'true'); closeBtn.focus();
    };
    var close = function (back) {
      menu.hidden = true; document.body.classList.remove('menu-open');
      burger.setAttribute('aria-expanded', 'false');
      if (back !== false) burger.focus();
    };
    burger.addEventListener('click', open);
    closeBtn.addEventListener('click', function () { close(); });
    menu.addEventListener('click', function (e) { if (e.target.closest('a[href]')) close(false); });
    document.addEventListener('keydown', function (e) {
      if (menu.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      if (e.key === 'Tab') { // утримуємо фокус у меню
        var f = focusables(), first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
    addEventListener('resize', function () { if (!menu.hidden && innerWidth > 1260) close(false); });
  }

  /* ---------- мобільна панель дій (≤640): видно, коли не видно ні першого екрана, ні заявки ---------- */
  var mbar = document.querySelector('.mbar');
  var watch = [document.querySelector('.cover, .phead'), document.getElementById('zaiavka')].filter(Boolean);
  if (mbar && 'IntersectionObserver' in window && watch.length) {
    var seen = new Map();
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { seen.set(e.target, e.isIntersecting); });
      var hide = false; seen.forEach(function (v) { if (v) hide = true; });
      mbar.classList.toggle('on', !hide);
      if (hide) mbar.setAttribute('inert', ''); else mbar.removeAttribute('inert');
    });
    watch.forEach(function (el) { io.observe(el); });
  } else if (mbar) { mbar.classList.add('on'); mbar.removeAttribute('inert'); }

  /* ---------- тексти з config.js замість позначок [уточнити] ---------- */
  function fill(key, build) {
    document.querySelectorAll('[data-cfg="' + key + '"]').forEach(function (el) {
      el.classList.remove('todo'); el.textContent = '';
      var r = build(el); if (typeof r === 'string') el.textContent = r; else el.appendChild(r);
    });
  }
  function link(href, text) { var a = document.createElement('a'); a.href = href; a.textContent = text; if (/^https?:/.test(href)) a.rel = 'noopener'; return a; }
  if (C.LINE_HOURS) fill('hours', function () { return C.LINE_HOURS; });
  if (C.CALLBACK_TIME) fill('callback', function () { return C.CALLBACK_TIME; });
  if (C.EMAIL) fill('email', function () { return link('mailto:' + C.EMAIL, C.EMAIL); });
  if (C.TELEGRAM_URL || C.VIBER_URL) fill('messengers', function (el) {
    el.classList.add('cfg-links');
    var f = document.createDocumentFragment();
    if (C.TELEGRAM_URL) f.appendChild(link(C.TELEGRAM_URL, 'Telegram'));
    if (C.VIBER_URL) f.appendChild(link(C.VIBER_URL, 'Viber'));
    return f;
  });

  /* ---------- аналітика: лише передаємо події, якщо лічильник підключено (див. config.js) ---------- */
  function track(name, params) {
    params = params || {};
    try {
      if (typeof window.gtag === 'function') window.gtag('event', name, params);
      if (typeof window.fbq === 'function') {
        if (name === 'generate_lead') window.fbq('track', 'Lead', params);
        else if (name === 'click_call') window.fbq('track', 'Contact', params);
        else window.fbq('trackCustom', name, params);
      }
    } catch (e) { /* аналітика не повинна ламати сайт */ }
  }
  function place(a) {
    var z = a.closest('.hdr, .menu, .cover, .spread, .pers, .faq, .lead, .cts, .seo, .mbar, .ftr, .phead, .doc-main');
    return z ? z.classList[0] : 'page';
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
    var h = a.getAttribute('href');
    if (/^tel:/.test(h)) track('click_call', { place: place(a) });
    else if (/#zaiavka$/.test(h)) track('click_wizard', { place: place(a), service: a.dataset.wizard || '' });
  });

  window.SV = { track: track, config: C };
})();
