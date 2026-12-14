/* Майстер заявки на головній (#zaiavka): 4 кроки, як у макеті v7. Без бібліотек.
   Надсилання – як на сайті site/: POST на SV_CONFIG.ENDPOINT (js/config.js), JSON або форма.
     2xx                         → «Заявку отримали»
     інша відповідь, збій, тайм-аут → «Не вдалося надіслати» над кнопкою, відповіді лишаються у формі
     ENDPOINT порожній / антиспам  → «Залишився один крок – подзвоніть» з усіма відповідями (успіх НЕ імітуємо)
   Сервер-приймач (integrations/cloudflare-worker.js) перевіряє все ще раз: браузеру не довіряємо. */
(function () {
  var form = document.getElementById('wizard'); if (!form) return;
  var C = window.SV_CONFIG || {};
  var SV = window.SV || { track: function () {} };
  var box = document.getElementById('wiz-box');
  var panes = [].slice.call(form.querySelectorAll('.pane'));
  var wizLis = [].slice.call(form.querySelectorAll('.wiz li'));
  var now = form.querySelector('.wiz-now'), live = document.getElementById('wiz-live');
  var NAMES = ['Що охороняти', 'Що саме', 'Графік і коли почати', 'Контакти'];
  var done = box.querySelector('[data-done]'), off = box.querySelector('[data-offline]');
  var alertBox = form.querySelector('[data-server-error]'), submitBtn = form.querySelector('[data-submit]');
  var nm = form.elements.name, tel = form.elements.tel, hp = form.elements.hp_url;
  var TS = C.TURNSTILE_SITEKEY || '', tsToken = '', tsLoading = false;
  var step = 1, lastTracked = 0, sending = false, tried = false, T0 = 0;

  function motion() { return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'; }
  function say(t) { live.textContent = ''; setTimeout(function () { live.textContent = t; }, 60); }
  function started() { if (!T0) T0 = Date.now(); } // антиспам: час від першої дії у формі
  form.addEventListener('focusin', started); form.addEventListener('change', started);

  /* ---------- кроки ---------- */
  function what() { return form.querySelector('input[name="what"]:checked').value; }
  var PH = { build: 'Напр.: техніка на майданчику, один в’їзд', cargo: 'Напр.: склад, кілька в’їздів, нічні відвантаження', dispute: 'Напр.: офісна будівля, один вхід', person: 'Напр.: зустрічі, поїздки, скільки людей', other: 'Що потрібно охороняти' };
  function applyWhat() {
    var w = what();
    form.querySelectorAll('[data-only]').forEach(function (el) { el.hidden = el.dataset.only !== w; });
    form.querySelectorAll('[data-not]').forEach(function (el) { el.hidden = el.dataset.not === w; });
    document.getElementById('q2').textContent = w === 'person' ? 'Який формат охорони?' : 'Що саме охороняти?';
    form.elements.about.placeholder = PH[w];
  }
  function visible(el) { return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length); }
  function show(n, focus) {
    step = n;
    applyWhat();
    panes.forEach(function (p) { p.hidden = +p.dataset.step !== n; });
    wizLis.forEach(function (li, i) {
      li.classList.toggle('on', i === n - 1); li.classList.toggle('done', i < n - 1);
      if (i === n - 1) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
    now.textContent = 'Крок ' + n + ' з 4 – ' + NAMES[n - 1];
    if (n !== lastTracked) { lastTracked = n; SV.track('wizard_step', { step: n }); }
    if (TS && n === 4) tsMount();
    if (!focus) return;
    say('Крок ' + n + ' з 4: ' + NAMES[n - 1]);
    var pane = panes[n - 1];
    var target = [].slice.call(pane.querySelectorAll('input:checked, input:not([type="radio"]), textarea')).filter(function (el) { return el.name !== 'hp_url' && visible(el); })[0];
    if (target) target.focus({ preventScroll: true });
    var r = box.getBoundingClientRect();
    if (r.top < 0 || r.top > innerHeight * 0.6) box.scrollIntoView({ block: 'start', behavior: motion() });
  }
  form.addEventListener('click', function (e) {
    if (sending) return;
    if (e.target.closest('[data-next]')) show(Math.min(step + 1, 4), true);
    if (e.target.closest('[data-back]')) show(Math.max(step - 1, 1), true);
  });
  form.addEventListener('change', function (e) { if (e.target.name === 'what') applyWhat(); });
  // Enter у текстовому полі кроку 2 не надсилає форму, а веде далі
  form.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && step < 4 && e.target.tagName === 'INPUT') { e.preventDefault(); show(step + 1, true); }
  });

  /* ---------- телефон: маска +380 XX XXX XX XX ----------
     Поле порожнє, поки його не торкнулись (видно підказку-плейсхолдер); у фокусі – префікс «+380 » і до 9 цифр номера.
     core() нормалізує довільний рядок: «+380…», «380…», «+38 (0…)», «0…» і «67…» дають той самий номер. */
  var PFX = '+380 ';
  function digits(v) { return (v || '').replace(/\D/g, ''); }
  function core(v) {
    var d = digits(v);
    if (d.slice(0, 3) === '380' && d.length - 3 >= 9) d = d.slice(3);
    if (d.slice(0, 2) === '38') d = d.slice(2);
    if (d[0] === '0') d = d.slice(1);
    return d;
  }
  function fmtN(n) { return PFX + [n.slice(0, 2), n.slice(2, 5), n.slice(5, 7), n.slice(7, 9)].filter(Boolean).join(' '); }
  function fmt(v) { return fmtN(core(v).slice(0, 9)); }
  // як номер показано на сайті: +380 67 549 5710 (у полі лишається маска +380 XX XXX XX XX)
  function disp(v) { var n = core(v).slice(0, 9); return '+380 ' + [n.slice(0, 2), n.slice(2, 5), n.slice(5, 9)].filter(Boolean).join(' '); }
  function natOf(v) { return digits(v.slice(PFX.length)).slice(0, 9); }
  function idxAt(v, pos) { return pos <= PFX.length ? 0 : digits(v.slice(PFX.length, pos)).length; }
  function posOf(v, k) {
    if (k <= 0) return PFX.length;
    for (var i = PFX.length, c = 0; i < v.length; i++) if (/\d/.test(v[i]) && ++c === k) return i + 1;
    return v.length;
  }
  var pend = ''; // «3», «38», «380», «0», набрані в порожнє поле: ще не ясно, префікс це чи номер
  function isPend(c) { return c === '0' || c === '3' || c === '38' || c === '380'; }
  function edit(v, s, e, text) {
    if (v.indexOf(PFX) !== 0) { v = fmt(v); s = e = v.length; }
    var n = natOf(v), ds = idxAt(v, s), de = idxAt(v, e), t = digits(text), full = core(text);
    if (full.length >= 9) { pend = ''; return { v: fmtN(full.slice(0, 9)), k: 9 }; }
    var head = n.slice(0, ds), tail = n.slice(de);
    if (!head && !tail) {
      var c = pend + t;
      if (isPend(c)) { pend = c; return { v: PFX, k: 0 }; }
      pend = ''; t = core(c);
    } else pend = '';
    n = (head + t + tail).slice(0, 9);
    return { v: fmtN(n), k: Math.min(head.length + t.length, n.length) };
  }
  tel.addEventListener('beforeinput', function (e) {
    if (!e.cancelable) return;
    var v = tel.value, s = tel.selectionStart, en = tel.selectionEnd, it = e.inputType, r;
    if (it === 'insertText' || it === 'insertFromPaste' || it === 'insertReplacementText') {
      r = edit(v, s, en, (e.data != null ? e.data : (e.dataTransfer ? e.dataTransfer.getData('text/plain') : '')) || '');
    } else if (it === 'deleteContentBackward' || it === 'deleteContentForward') {
      if (v.indexOf(PFX) !== 0) return;
      if (s === en) {
        var k = idxAt(v, s);
        if (it === 'deleteContentBackward') { if (k === 0) { pend = pend.slice(0, -1); e.preventDefault(); return; } s = posOf(v, k - 1); en = posOf(v, k); }
        else { if (k >= natOf(v).length) { e.preventDefault(); return; } en = posOf(v, k + 1); s = posOf(v, k); }
      }
      pend = ''; r = edit(v, s, en, '');
    } else return;
    e.preventDefault();
    tel.value = r.v; var p = posOf(r.v, r.k); tel.setSelectionRange(p, p);
    telChanged();
  });
  // запасний шлях: автозаповнення, перетягування, IME
  tel.addEventListener('input', function () {
    var v = fmt(tel.value); if (v !== tel.value) { pend = ''; tel.value = v; tel.setSelectionRange(v.length, v.length); }
    telChanged();
  });
  function caretOut() { if (document.activeElement === tel && tel.selectionStart === tel.selectionEnd && tel.selectionStart < PFX.length) tel.setSelectionRange(tel.value.length, tel.value.length); }
  tel.addEventListener('focus', function () { if (!tel.value) tel.value = PFX; setTimeout(caretOut, 0); });
  tel.addEventListener('mouseup', function () { setTimeout(caretOut, 0); });

  /* ---------- перевірка кроку 4 ---------- */
  function nameOk() { return /\p{L}.*\p{L}/u.test(nm.value.trim()); }
  function telOk() { var d = digits(tel.value); return d.length === 12 && d.slice(0, 3) === '380'; }
  function setErr(input, bad) {
    input.closest('.field').classList.toggle('is-error', bad);
    // текст помилки прив’язуємо лише тоді, коли він видимий
    if (bad) { input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', input === nm ? 'e-name' : 'e-tel'); }
    else { input.removeAttribute('aria-invalid'); input.removeAttribute('aria-describedby'); }
  }
  function checkName() { var bad = !nameOk(); setErr(nm, bad); return !bad; }
  function checkTel() { var bad = !telOk(); setErr(tel, bad); return !bad; }
  function isErr(input) { return input.closest('.field').classList.contains('is-error'); }
  function telChanged() { if (isErr(tel)) checkTel(); }
  // помилка зникає під час набору; з’являється на blur (якщо щось введено) або при «Надіслати»
  nm.addEventListener('input', function () { if (isErr(nm)) checkName(); });
  nm.addEventListener('blur', function () { if (nm.value.trim() || tried) checkName(); });
  tel.addEventListener('blur', function () {
    if (digits(tel.value).length <= 3) { pend = ''; tel.value = ''; if (tried) checkTel(); return; } // лише префікс – очищаємо, видно підказку
    checkTel();
  });

  /* ---------- відповіді ---------- */
  function labelOf(name) {
    var i = form.querySelector('input[name="' + name + '"]:checked');
    return i ? i.closest('label').querySelector('span').childNodes[0].textContent.trim() : '';
  }
  function answers() {
    var w = what(), person = w === 'person';
    return {
      service: labelOf('what'), service_code: w,
      details: person ? labelOf('fmt') : '', address: person ? '' : form.elements.addr.value.trim().slice(0, 120),
      about: form.elements.about.value.trim().slice(0, 500),
      schedule: labelOf('sched'), start: labelOf('when'),
      name: nm.value.trim().slice(0, 60), phone: '+' + digits(tel.value)
    };
  }
  function sumRows(a) {
    return [['Що охороняти', a.service], a.service_code === 'person' ? ['Формат', a.details] : ['Адреса', a.address],
      ['Про об’єкт', a.about], ['Графік', a.schedule], ['Коли почати', a.start], ['Ім’я', a.name], ['Телефон', disp(a.phone)]];
  }
  function sumText(a) { return sumRows(a).map(function (r) { return r[0] + ': ' + (r[1] || 'не вказано'); }).join('\n'); }
  function payload(a) {
    var u = new URLSearchParams(location.search), d = {};
    Object.keys(a).forEach(function (k) { d[k] = a[k]; });
    d.channel = 'Дзвінок'; d.message = sumText(a);
    d.page = location.href.split('#')[0]; d.referrer = document.referrer;
    d.elapsed_ms = T0 ? Date.now() - T0 : 0;
    d.hp_url = ''; // антиспам-поле: приймач відкидає заявки, де воно не порожнє
    if (TS) d.cf_turnstile = tsToken;
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'].forEach(function (k) { if (u.get(k)) d[k] = u.get(k).slice(0, 200); });
    return d;
  }

  /* ---------- стани після надсилання ---------- */
  function reveal(pane) {
    form.hidden = true; done.hidden = pane !== done; off.hidden = pane !== off;
    pane.focus({ preventScroll: true });
    var r = box.getBoundingClientRect(); if (r.top < 0 || r.top > innerHeight * 0.6) box.scrollIntoView({ block: 'start', behavior: motion() });
  }
  function success(a) {
    done.querySelector('[data-out="name"]').textContent = a.name;
    done.querySelector('[data-out="tel"]').textContent = disp(a.phone);
    done.querySelector('[data-out="what"]').textContent = a.service;
    done.querySelector('[data-out="sched"]').textContent = a.schedule;
    done.querySelector('[data-out="when"]').textContent = a.start;
    reveal(done);
  }
  function offline(a) {
    var dl = off.querySelector('[data-off-sum]'); dl.textContent = '';
    sumRows(a).forEach(function (r) {
      var row = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = r[0]; dd.textContent = r[1] || 'не вказано'; if (!r[1]) dd.className = 'empty';
      row.appendChild(dt); row.appendChild(dd); dl.appendChild(row);
    });
    var acts = off.querySelector('[data-off-acts]');
    acts.querySelectorAll('.btn-ghost').forEach(function (x) { x.remove(); });
    function alt(href, text) { var l = document.createElement('a'); l.className = 'btn-ghost'; l.href = href; l.textContent = text; if (/^https?:/.test(href)) l.rel = 'noopener'; acts.appendChild(l); }
    if (C.EMAIL) alt('mailto:' + C.EMAIL + '?subject=' + encodeURIComponent('Заявка з сайту – Штурмова варта') + '&body=' + encodeURIComponent(sumText(a) + '\n'), 'Надіслати e-mail');
    if (C.TELEGRAM_URL) alt(C.TELEGRAM_URL, 'Telegram');
    if (C.VIBER_URL) alt(C.VIBER_URL, 'Viber');
    reveal(off);
    say('Заявку онлайн не надіслано. Подзвоніть, щоб завершити заявку');
  }
  off.querySelector('[data-edit]').addEventListener('click', function () { off.hidden = true; form.hidden = false; show(4, true); });

  function setSending(on) {
    sending = on;
    form.setAttribute('aria-busy', on ? 'true' : 'false');
    submitBtn.disabled = on; submitBtn.classList.toggle('is-loading', on);
    submitBtn.textContent = on ? 'Надсилаємо…' : 'Надіслати заявку';
    form.querySelectorAll('[data-back]').forEach(function (b) { b.disabled = on; });
  }
  function post(d) {
    var ctl = 'AbortController' in window ? new AbortController() : null;
    var tm = ctl && setTimeout(function () { ctl.abort(); }, C.TIMEOUT_MS || 15000);
    var asForm = C.ENDPOINT_FORMAT === 'form';
    return fetch(C.ENDPOINT, {
      method: 'POST', signal: ctl ? ctl.signal : undefined,
      headers: { 'Accept': 'application/json', 'Content-Type': asForm ? 'application/x-www-form-urlencoded' : 'application/json' },
      body: asForm ? new URLSearchParams(d).toString() : JSON.stringify(d)
    }).then(function (r) { clearTimeout(tm); if (!r.ok) throw new Error('HTTP ' + r.status); return r; },
      function (e) { clearTimeout(tm); throw e; });
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (sending) return;
    if (step !== 4) { show(step + 1, true); return; }
    tried = true; alertBox.hidden = true;
    var okN = checkName(), okT = checkTel();
    if (!okN || !okT) {
      say(!okN && !okT ? 'Перевірте два поля: ім’я і телефон' : 'Перевірте поле: ' + (!okN ? 'ім’я' : 'телефон'));
      (!okN ? nm : tel).focus(); return;
    }
    var a = answers();
    var bot = !!hp.value || !T0 || Date.now() - T0 < (C.MIN_FILL_MS || 0);
    SV.track('lead_submit', { service: a.service_code });
    // немає куди надсилати або схоже на бота – нічого не відправляємо і НЕ показуємо «отримали»
    if (!C.ENDPOINT || bot) { SV.track('lead_offline', { reason: !C.ENDPOINT ? 'no_endpoint' : 'antispam' }); offline(a); return; }
    setSending(true); say('Надсилаємо заявку');
    post(payload(a)).then(function () {
      setSending(false); SV.track('generate_lead', { service: a.service_code }); success(a); say('Заявку отримали');
    }, function () {
      setSending(false); SV.track('lead_error', { service: a.service_code });
      alertBox.hidden = false; alertBox.focus({ preventScroll: true });
      var r = alertBox.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) alertBox.scrollIntoView({ block: 'center', behavior: motion() });
      if (TS) tsMount(); // токен Turnstile одноразовий – новий для повтору
    });
  });

  /* ---------- Turnstile: лише з TURNSTILE_SITEKEY, скрипт вантажимо на кроці 4 ---------- */
  function tsMount() {
    var el = document.getElementById('ts'); if (!el) return;
    el.hidden = false;
    if (!window.turnstile) {
      if (!tsLoading) {
        tsLoading = true;
        var sc = document.createElement('script'); sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; sc.async = true;
        sc.onload = function () { tsMount(); };
        sc.onerror = function () { tsLoading = false; sc.remove(); };
        document.head.appendChild(sc);
      }
      return;
    }
    tsToken = '';
    try {
      el.textContent = '';
      window.turnstile.render(el, { sitekey: TS, size: 'flexible', appearance: 'interaction-only', language: 'uk',
        callback: function (t) { tsToken = t; }, 'expired-callback': function () { tsToken = ''; }, 'error-callback': function () { tsToken = ''; } });
    } catch (e) { /* без токена приймач відмовить – людина побачить «Не вдалося надіслати» і телефон */ }
  }

  /* ---------- передвибір з кнопок напрямів (data-wizard) ---------- */
  document.querySelectorAll('[data-wizard]').forEach(function (a) {
    a.addEventListener('click', function () {
      var r = form.querySelector('input[name="what"][value="' + a.dataset.wizard + '"]');
      if (!r || sending) return;
      r.checked = true; form.hidden = false; done.hidden = true; off.hidden = true; alertBox.hidden = true;
      show(1, false);
      setTimeout(function () { r.focus({ preventScroll: true }); }, 0); // після переходу за якорем
    });
  });

  show(1, false);
})();
