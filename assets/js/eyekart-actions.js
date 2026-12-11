/* EyeKart site-wide actions layer — "no showpieces".
 *
 * Every button the 2026-10-25 dead-button audit found (228 dead + 15
 * fake-feedback) carries a data-ek-action attribute in its panel markup
 * (see ~/workspace/eyekart-dead-buttons-audit.md). This script gives each
 * one a real job. It is loaded last on every panel, after the store,
 * router, catalog data and runtime.
 *
 * Honesty rules baked in:
 * - Nothing here claims a real-world outcome that does not happen. There
 *   is no backend behind checkout, booking, insurance or invoicing, so
 *   payments are recorded as PENDING, appointments as saved requests the
 *   clinic confirms by phone, claims as local drafts, and downloads as
 *   real files generated on the device from on-screen data.
 * - Nothing invents product data. Showcase cards that are not catalog
 *   SKUs save under SHOWCASE:NAME|PRICE and render as showcase saves.
 * - Delegation runs in the CAPTURE phase and stops propagation for
 *   tagged elements. That is deliberate: several tagged buttons still
 *   carry older fake handlers (inline alerts, demo toasts in
 *   account-engine.js / eyekart-runtime.js / mpesa-service.js) that this
 *   layer replaces. Tagged buttons were verified to carry no data-path,
 *   so stopping propagation cannot break router navigation.
 * - The runtime's own wishlist binding (catalog, title="Save Frame"
 *   hearts) is untouched: tagged hearts are a disjoint set.
 */
(function (global) {
  'use strict';

  var doc = global.document;
  var store = global.EyeKartStore || null;
  var catalog = global.CatalogService || null;
  var router = global.EyeKartRouter || null;
  var WA = 'https://wa.me/254700393527?text=';
  var TEL = 'tel:+254700393527';
  var CLINICS = ['Westlands Square', 'Sarit Centre', 'Junction Mall', 'Village Market'];
  var selectedSlot = null;
  var poseLocked = false;
  try { poseLocked = global.localStorage.getItem('eyekart-pose-lock') === '1'; } catch (e) { /* ignore */ }

  /* ---------------- helpers ---------------- */

  function $(sel, root) { return (root || doc).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(sel)); }
  function enc(s) { return encodeURIComponent(s); }

  function toast(msg, icon) {
    if (store && store.showToast) { store.showToast(msg, icon || 'info'); return; }
    var t = doc.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#2A2E35;color:#fff;padding:10px 16px;border-radius:8px;z-index:10001;max-width:90vw;text-align:center;box-shadow:0 4px 16px rgba(0,0,0,.3)';
    doc.body.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 3200);
  }

  function nav(path, query) {
    if (router && router.navigate) { router.navigate(path, query || ''); return; }
    var base = '/Stitch/stitch_eyekart_optical_commerce_platform/';
    global.location.href = base + path + '/code.html' + (query ? '?' + query : '');
  }

  function download(filename, text) {
    var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    var a = doc.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    doc.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); if (a.parentNode) a.parentNode.removeChild(a); }, 500);
  }

  function copyText(text) {
    if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
      return global.navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
    }
    var ta = doc.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0';
    doc.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = doc.execCommand('copy'); } catch (e) { ok = false; }
    if (ta.parentNode) ta.parentNode.removeChild(ta);
    return Promise.resolve(ok);
  }

  function fmtKSh(n) { return 'KSh ' + Number(n).toLocaleString('en-KE'); }

  // WKF-1 — the JS-built action modal had no keyboard escape and no
  // focus management (the audit-log modal stayed open on Escape and
  // focus stayed on the button behind it). Escape closes it, focus
  // moves to the close button on open and returns to the opener on
  // close. (P2-04 fixed Escape for the two modal *pages*; this is the
  // separate JS-built modal surface.)
  var modalLastFocused = null;
  var modalEscHandler = null;

  function modal(title, bodyHtml) {
    closeModal();
    modalLastFocused = doc.activeElement;
    var overlay = doc.createElement('div');
    overlay.id = 'ek-action-modal';
    overlay.className = 'fixed inset-0 z-[10000] flex items-center justify-center p-4';
    overlay.style.background = 'rgba(0,0,0,0.5)';
    overlay.innerHTML = '<div class="bg-optical-white text-on-surface rounded-xl shadow-xl max-w-lg w-full max-h-[85vh] overflow-y-auto p-6">' +
      '<div class="flex items-start justify-between gap-4"><h3 class="font-bold text-lg">' + title + '</h3>' +
      '<button type="button" class="ek-modal-close text-2xl leading-none px-2" aria-label="Close">&times;</button></div>' +
      '<div class="mt-3 space-y-3 text-sm">' + bodyHtml + '</div></div>';
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || e.target.classList.contains('ek-modal-close')) closeModal();
    });
    modalEscHandler = function (e) {
      if (e.key === 'Escape') closeModal();
    };
    doc.addEventListener('keydown', modalEscHandler);
    doc.body.appendChild(overlay);
    var closeBtn = overlay.querySelector('.ek-modal-close');
    if (closeBtn) closeBtn.focus();
  }

  function closeModal() {
    var m = doc.getElementById('ek-action-modal');
    if (m && m.parentNode) m.parentNode.removeChild(m);
    if (modalEscHandler) { doc.removeEventListener('keydown', modalEscHandler); modalEscHandler = null; }
    if (modalLastFocused && typeof modalLastFocused.focus === 'function') {
      try { modalLastFocused.focus(); } catch (e) {}
    }
    modalLastFocused = null;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /* AUD-1-P2-02 — read the M-PESA number the customer actually entered
   * (desktop #mpesa-number, mobile #mpesaPhone). A 0-prefixed Kenyan
   * number is normalised to the +254 form the store already uses, so an
   * untouched demo value saves exactly as before; anything else is kept
   * verbatim. Returns '' when the page has no M-PESA field. */
  function readCheckoutPhone(d) {
    var el = (d || doc).querySelector('#mpesa-number') || (d || doc).querySelector('#mpesaPhone');
    var phone = el ? el.value.trim() : '';
    if (!phone) return '';
    var digits = phone.replace(/[\s-]/g, '');
    if (/^0\d{9}$/.test(digits)) {
      return '+254 ' + digits.slice(1, 4) + ' ' + digits.slice(4, 7) + ' ' + digits.slice(7);
    }
    return phone;
  }

  /* Resolve a catalog SKU for a button: explicit attribute, enclosing
   * card, "EK-123 Name" tile heading, or catalog name lookup. Returns
   * null rather than guessing when nothing matches. */
  function resolveSku(btn) {
    if (btn.dataset.ekSku) return btn.dataset.ekSku.split(',')[0].trim();
    var card = btn.closest('[data-sku]');
    if (card) return card.getAttribute('data-sku');
    var node = btn;
    for (var i = 0; i < 6 && node; i++) {
      node = node.parentElement;
      if (!node) break;
      var m = (node.textContent || '').match(/EK-\d{3}/);
      if (m) return m[0];
    }
    return null;
  }

  function resolveSkuList(btn) {
    if (btn.dataset.ekSku) return btn.dataset.ekSku.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    var one = resolveSku(btn);
    return one ? [one] : [];
  }

  function findFrameByName(text) {
    if (!catalog || !text) return null;
    var words = text.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(function (w) { return w && w !== 'the'; });
    if (!words.length) return null;
    var all = catalog.getAll ? catalog.getAll() : [];
    for (var i = 0; i < all.length; i++) {
      var name = (all[i].name || '').toLowerCase();
      if (words.every(function (w) { return name.indexOf(w) !== -1; })) return all[i];
    }
    return null;
  }

  /* Card identity for wishlist saves: a real SKU when derivable, else a
   * SHOWCASE save of exactly what the card displays (name + price). */
  function cardKey(btn) {
    var sku = resolveSku(btn);
    if (sku) return { key: sku.toUpperCase(), label: sku.toUpperCase() };
    var card = btn.closest('.frame-card') || btn.closest('.group') || btn.parentElement;
    var name = '';
    var head = card ? card.querySelector('h2, h3, h4') : null;
    if (head) name = (head.textContent || '').trim();
    if (!name && card) {
      var m2 = (card.textContent || '').match(/(The [A-Za-z ]+?)(?:\n|KSh|$)/);
      if (m2) name = m2[1].trim();
    }
    var price = '';
    if (card) {
      var pm = (card.textContent || '').match(/KSh\s*([\d,]+)/);
      if (pm) price = pm[1].replace(/,/g, '');
    }
    if (name) return { key: 'SHOWCASE:' + name.toUpperCase() + '|' + price, label: name };
    return null;
  }

  function syncHeart(btn) {
    if (!store) return;
    var ck = cardKey(btn);
    if (!ck) return;
    var icon = btn.querySelector('.material-symbols-outlined');
    if (!icon) return;
    var saved = store.isInWishlist(ck.key);
    icon.textContent = saved ? 'favorite' : 'favorite_border';
    if (saved) { icon.classList.add('text-alert-clinical'); icon.style.fontVariationSettings = "'FILL' 1"; }
    else { icon.classList.remove('text-alert-clinical'); icon.style.fontVariationSettings = "'FILL' 0"; }
  }

  function closestCard(btn) {
    return btn.closest('.frame-card') || btn.closest('.group') || btn.parentElement;
  }

  function cardImage(btn) {
    var card = closestCard(btn);
    return card ? card.querySelector('img') : null;
  }

  function cardHeading(btn) {
    var card = closestCard(btn);
    return card ? card.querySelector('h2, h3, h4') : null;
  }

  /* ---------------- location menu ---------------- */

  var locMenu = null;
  var locMenuBtn = null;
  function closeLocMenu() {
    if (locMenu && locMenu.parentNode) locMenu.parentNode.removeChild(locMenu);
    locMenu = null;
    // F02: keep the location button's expanded state honest.
    if (locMenuBtn) { locMenuBtn.setAttribute('aria-expanded', 'false'); locMenuBtn = null; }
  }

  function openLocMenu(btn) {
    closeLocMenu();
    locMenuBtn = btn;
    btn.setAttribute('aria-expanded', 'true');
    locMenu = doc.createElement('div');
    locMenu.className = 'bg-optical-white text-on-surface rounded-xl shadow-xl border border-outline-variant/30 py-2 z-[10000]';
    locMenu.style.cssText = 'position:fixed;min-width:230px;';
    var rect = btn.getBoundingClientRect();
    locMenu.style.left = Math.max(8, Math.min(global.innerWidth - 250, rect.left)) + 'px';
    locMenu.style.top = (rect.bottom + 6) + 'px';
    var html = '<div class="px-4 py-2 text-xs uppercase tracking-widest text-outline font-bold">Choose a clinic</div>';
    CLINICS.forEach(function (c) {
      html += '<button type="button" class="block w-full text-left px-4 py-2 hover:bg-surface-container-low" data-clinic="' + c + '">' + c + '</button>';
    });
    html += '<div class="border-t border-outline-variant/30 mt-1 pt-1"><button type="button" class="block w-full text-left px-4 py-2 font-bold text-secondary" data-clinic-book="1">Book an eye test here</button></div>';
    locMenu.innerHTML = html;
    locMenu.addEventListener('click', function (e) {
      var book = e.target.closest('[data-clinic-book]');
      var item = e.target.closest('[data-clinic]');
      if (book) { closeLocMenu(); nav('book-eye-test'); return; }
      if (!item) return;
      var clinic = item.getAttribute('data-clinic');
      try { global.localStorage.setItem('eyekart-clinic', clinic); } catch (err) { /* ignore */ }
      var first = null;
      for (var i = 0; i < btn.childNodes.length; i++) {
        if (btn.childNodes[i].nodeType === 3 && btn.childNodes[i].textContent.trim()) { first = btn.childNodes[i]; break; }
      }
      if (first) first.textContent = clinic + ' ';
      else btn.insertBefore(doc.createTextNode(clinic + ' '), btn.firstChild);
      closeLocMenu();
      toast('Preferred clinic: ' + clinic + ' — used for bookings.', 'location_on');
    });
    doc.body.appendChild(locMenu);
    setTimeout(function () {
      doc.addEventListener('click', function closer(ev) {
        if (locMenu && !locMenu.contains(ev.target) && ev.target !== btn) { closeLocMenu(); doc.removeEventListener('click', closer); }
      });
      doc.addEventListener('keydown', function escCloser(ev) {
        if (ev.key === 'Escape') { closeLocMenu(); doc.removeEventListener('keydown', escCloser); }
      });
    }, 0);
  }

  function savedClinic() {
    try { return global.localStorage.getItem('eyekart-clinic') || ''; } catch (e) { return ''; }
  }

  /* ---------------- catalog: pagination + view modes ---------------- */

  function catalogCards() {
    var all = $$('[data-sku]').filter(function (el) {
      return el.tagName !== 'BUTTON' && el.tagName !== 'A' && (el.textContent || '').indexOf('KSh') !== -1;
    });
    // Keep outermost card containers only (a card's children may also carry data-sku).
    return all.filter(function (el) {
      var p = el.parentElement;
      while (p) { if (all.indexOf(p) !== -1) return false; p = p.parentElement; }
      return true;
    });
  }

  var PAGE_SIZE = 6;
  var currentPage = 1;

  // Page-button + prev-chevron state for a given total page count.
  // Shared by applyPage() (which slices) and resetPageState() (which does
  // not slice — see below).
  function updatePageControls(totalPages) {
    $$('[data-ek-action="page"]').forEach(function (b) {
      var v = b.getAttribute('data-ek-page');
      var num = parseInt(v, 10);
      if (!isNaN(num)) {
        b.style.opacity = num > totalPages ? '0.4' : '';
        b.setAttribute('aria-disabled', num > totalPages ? 'true' : 'false');
        if (num === currentPage) { b.classList.add('bg-primary', 'text-on-primary'); }
        else { b.classList.remove('bg-primary', 'text-on-primary'); }
      }
    });
    // The prev chevron is only usable past page 1; applyPage() owns this
    // state (the catalog markup carries no hard-coded disabled attribute).
    $$('[data-ek-action="page"][data-ek-page="prev"]').forEach(function (b) {
      b.disabled = currentPage <= 1;
    });
  }

  // F03: reset pagination STATE without slicing the grid. A filter change
  // shows the full filtered set (that is the behaviour the F02 suite
  // verifies: closing a chip or RESET restores all 13 frames); pagination
  // slices only when the shopper explicitly clicks a page button. Resetting
  // here also clears the stale ekPaged flags: without this, applyPage()'s
  // pool (display !== 'none' OR ekPaged) could resurrect a card the new
  // filter hides, because the flag survived the filter change.
  function resetPageState() {
    var cards = catalogCards();
    if (!cards.length) return;
    currentPage = 1;
    cards.forEach(function (c) { delete c.dataset.ekPaged; });
    var shown = cards.filter(function (c) { return c.style.display !== 'none'; }).length;
    updatePageControls(Math.max(1, Math.ceil(shown / PAGE_SIZE)));
  }

  // F03: the runtime's catalog filter owns the filter state; the actions
  // layer owns pagination. This bridge is the only coupling between them.
  global.EyeKartCatalogPagination = {
    resetPageState: resetPageState,
    getPage: function () { return currentPage; },
    setPage: function (n) {
      n = parseInt(n, 10);
      if (isNaN(n) || n < 1) return;
      currentPage = n;
      applyPage();
    }
  };

  function applyPage() {
    var cards = catalogCards();
    if (!cards.length) return;
    var pool = cards.filter(function (c) { return c.style.display !== 'none' || c.dataset.ekPaged === '1'; });
    var totalPages = Math.max(1, Math.ceil(pool.length / PAGE_SIZE));
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;
    pool.forEach(function (c, i) {
      var show = i >= (currentPage - 1) * PAGE_SIZE && i < currentPage * PAGE_SIZE;
      c.style.display = show ? '' : 'none';
      if (show) delete c.dataset.ekPaged; else c.dataset.ekPaged = '1';
    });
    updatePageControls(totalPages);
    // Showing line: the paged range of the filtered list (e.g. page 1 of
    // 13 frames shows "Showing 1 – 6 of 13"). The runtime's
    // applyCatalogFilters sets the same line to the filtered total when
    // the filter changes; this refines it to the page once pagination
    // applies.
    var showingEl = document.getElementById('catalogShowingLine');
    if (showingEl) {
      if (!pool.length) showingEl.textContent = 'Showing 0 of 0 calibrated optical frames';
      else {
        var start = (currentPage - 1) * PAGE_SIZE + 1;
        var end = Math.min(currentPage * PAGE_SIZE, pool.length);
        showingEl.textContent = 'Showing ' + start + ' – ' + end + ' of ' + pool.length + ' calibrated optical frames';
      }
    }
  }

  function catalogGrid() {
    var cards = catalogCards();
    return cards.length ? cards[0].parentElement : null;
  }

  function setGridClasses(el, classes) {
    if (!el) return;
    var keep = el.className.split(/\s+/).filter(function (c) {
      return !/^(grid-cols-\d+|md:grid-cols-\d+|lg:grid-cols-\d+|xl:grid-cols-\d+|gap-\d+|gap-x-\d+|gap-y-\d+)$/.test(c);
    });
    el.className = keep.concat(classes).join(' ');
  }

  /* ---------------- viewer helpers (split panels) ---------------- */

  function viewerImages() {
    var imgs = $$('img').filter(function (img) {
      return /Frame [AB]/i.test(img.alt || '');
    });
    if (imgs.length >= 2) return imgs;
    var main = $('main') || doc.body;
    return $$('img', main).filter(function (img) { return img.offsetWidth > 250; }).slice(0, 2);
  }

  function viewerBox() {
    var imgs = viewerImages();
    if (imgs.length < 2) return null;
    var a = imgs[0], b = imgs[1];
    var node = a;
    while (node && !node.contains(b)) node = node.parentElement;
    return { box: node || a.parentElement, imgA: a, imgB: b };
  }

  function viewerSlider(kind) {
    var old = doc.getElementById('ek-view-slider');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var wrap = doc.createElement('div');
    wrap.id = 'ek-view-slider';
    wrap.className = 'flex items-center gap-3 px-2 py-3';
    wrap.innerHTML = '<span class="text-xs font-bold">Frame A</span>' +
      '<input type="range" min="0" max="100" value="50" class="flex-1" data-ek-mode-slider="1">' +
      '<span class="text-xs font-bold">Frame B</span>';
    var v = viewerBox();
    if (v && v.box && v.box.parentElement) v.box.parentElement.insertBefore(wrap, v.box.nextSibling);
    else doc.body.appendChild(wrap);
    return wrap.querySelector('input');
  }

  /* ---------------- try-on box (local) ---------------- */

  function getBox() {
    try { return JSON.parse(global.localStorage.getItem('eyekart-tryon-box') || '[]'); }
    catch (e) { return []; }
  }

  function addToBox(keys) {
    var box = getBox();
    var added = 0;
    keys.forEach(function (k) {
      if (box.length >= 4) return;
      if (box.indexOf(k) === -1) { box.push(k); added++; }
    });
    try { global.localStorage.setItem('eyekart-tryon-box', JSON.stringify(box)); } catch (e) { /* ignore */ }
    return { box: box, added: added };
  }

  function updateBoxLabel(btn, box) {
    var t = btn.textContent || '';
    if (/\(\d+\/\d+\)/.test(t)) btn.textContent = t.replace(/\(\d+\/\d+\)/, '(' + box.length + '/4)');
  }

  /* ---------------- booking gather ---------------- */

  // The clinic the user actually selected on this page: the clinic card
  // carrying the selected border. This wins over the saved clinic — the
  // Sarit card ships pre-selected, and submitting without clicking a card
  // used to name the stale clinic saved from an earlier visit (Westlands)
  // instead of the card the page shows as selected. The name/address come
  // from the card's selectClinic() arguments (decoded by getAttribute).
  function selectedClinicOnPage() {
    var cards = $$('[onclick*="selectClinic"]');
    for (var i = 0; i < cards.length; i++) {
      var cls = cards[i].className || '';
      if (cls.indexOf('border-primary') === -1) continue;
      var oc = cards[i].getAttribute('onclick') || '';
      var m = oc.match(/selectClinic\s*\(\s*this\s*,\s*'([^']+)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'/);
      if (m) return { name: m[1], lead: m[2], address: m[3] };
      var h = cards[i].querySelector('h3, h4, .font-bold');
      if (h) return { name: (h.textContent || '').trim(), lead: '', address: '' };
    }
    return null;
  }

  // F06: the booking flow carries the user's real picks into the saved
  // request. Before F06, gatherBooking() read only the clinic + contact
  // fields: the date/time chips, the practitioner card and the service
  // tier never reached the submitted request, so a booking made after
  // picking "Friday, 2:00 PM, Dr. Farida Maina, OCT Deep Scan" was saved
  // as the store defaults (today, 10:30 AM, Sarit lead). The picks are
  // read in this order: the booking engine's live state (it tracks every
  // chip click), then the dossier summary the page scripts maintain,
  // then the actions-layer selectedSlot (10:30 AM time-slot button).
  //
  // QA6 plug-in (separate slice, no adapter code here): when the backend
  // lands, this data object is the payload for
  // EyeKartApiAdapter.bookAppointment() (POST /api/appointments), and
  // the date/time/clinic choices should first be validated against
  // EyeKartApiAdapter.getAppointmentAvailability() (GET
  // /api/appointments/availability). Until then the request is saved
  // on-device only by EyeKartStore.bookAppointment() with status
  // REQUESTED — a request, not a held slot (see eyekart-store.js).
  function gatherBooking(form) {
    var scope = form || doc;
    var onPage = selectedClinicOnPage();
    var data = { clinicName: (onPage && onPage.name) || savedClinic() || 'Sarit Centre Atelier' };
    if (onPage && onPage.address) data.clinicAddress = onPage.address;
    // Practitioner: the selected clinic's lead, or the doctor card the
    // user picked (the dossier shows whichever was picked last).
    var clinicianEl = doc.getElementById('dossier-clinician');
    if (clinicianEl && clinicianEl.textContent.trim()) data.optometrist = clinicianEl.textContent.trim();
    else if (onPage && onPage.lead) data.optometrist = onPage.lead;
    // Service tier: the package card the user picked (dossier summary).
    var packageEl = doc.getElementById('dossier-package');
    if (packageEl && packageEl.textContent.trim()) data.service = packageEl.textContent.trim();
    var nameInput = scope.querySelector('input[name="patient_name"]') || scope.querySelector('input[type="text"]');
    var telInput = scope.querySelector('input[name="patient_phone"]') || scope.querySelector('input[type="tel"]');
    var emailInput = scope.querySelector('input[type="email"]');
    var dateInput = scope.querySelector('input[type="date"]');
    if (nameInput && nameInput.value) data.name = nameInput.value;
    if (telInput && telInput.value) data.phone = telInput.value;
    if (emailInput && emailInput.value) data.email = emailInput.value;
    if (dateInput && dateInput.value) data.date = dateInput.value;
    // Date/time: the booking engine's live state first (it tracks chip
    // clicks, including the dynamic real-date chips), then the
    // actions-layer selectedSlot, then the dossier line.
    var eng = global.EyeKartBooking;
    if (!data.date && eng && eng.selectedDate) data.date = eng.selectedDate;
    if (selectedSlot) data.time = selectedSlot;
    else if (eng && eng.selectedTime) data.time = eng.selectedTime;
    // Homepage/spatial forms pick time from a <select> (no time-slot
    // buttons there) — the form's own picker wins on those pages.
    var timeSelect = scope.querySelector('select');
    if (timeSelect && timeSelect.value) data.time = timeSelect.value.split('\u2013')[0].trim();
    // Practitioner: the engine tracks the lead of the clinic the user
    // picked (booking-page cards and homepage radio cards alike) — use
    // it when the page itself names no practitioner, so a Westlands
    // request does not keep the Sarit lead as its practitioner.
    if (!data.optometrist && eng && eng.selectedOptometrist) data.optometrist = eng.selectedOptometrist;
    return data;
  }

  function bookingConfirmation(data, apt) {
    // QA2: the fallback ref is minted ONLY when the store is absent AND
    // the browser is online. Both callers refuse offline before reaching
    // here, and bookAppointment() returns null offline — but if this is
    // ever reached offline without a saved appointment, return null so
    // no ref can be minted, displayed or persisted for a submission that
    // was not saved. The callers treat null as "nothing was saved" and
    // show nothing (no confirmation block, dossier ref untouched).
    if (!apt && typeof navigator !== 'undefined' && navigator.onLine === false) return null;
    var ref = (apt && apt.id) || 'APT-' + new Date().getFullYear() + '-' + Math.floor(1000 + Math.random() * 9000);
    var when = [data.date || '', data.time || ''].join(' ').trim();
    return { ref: ref, html: '<p><strong>Request saved — ref ' + esc(ref) + ' (Demo)</strong></p>' +
      '<p>' + esc(data.clinicName) + (when ? ' — ' + esc(when) : '') + '</p>' +
      '<p class="text-on-surface-variant">Demo request. The clinic confirms by phone. No SMS is sent automatically, and no slot is held until the clinic confirms.</p>' };
  }

  function showBookingConfirmation(anchor, data) {
    var apt = null;
    if (store && store.bookAppointment) apt = store.bookAppointment(data);
    var conf = bookingConfirmation(data, apt);
    // QA2: null means the submission was refused offline (or the store
    // refused it) — nothing was saved, so show nothing: no confirmation
    // block, no ref, dossier untouched.
    if (!conf) return null;
    var div = doc.createElement('div');
    div.className = 'bg-surface-container-low rounded-xl p-4 mt-4';
    div.innerHTML = conf.html;
    anchor.parentNode.insertBefore(div, anchor.nextSibling);
    // The dossier summary must show the name and clinic the user actually
    // submitted — it used to keep the demo patient and the pre-selected
    // clinic even after the form was re-filled.
    var patientEl = doc.getElementById('dossier-patient');
    if (patientEl && data.name) patientEl.textContent = data.name;
    var clinicNameEl = doc.getElementById('dossier-clinic-name');
    if (clinicNameEl && data.clinicName) clinicNameEl.textContent = data.clinicName;
    var clinicAddrEl = doc.getElementById('dossier-clinic-address');
    if (clinicAddrEl && data.clinicAddress) clinicAddrEl.textContent = data.clinicAddress;
    // F06: the dossier showed a static pre-submission ref (EK-RES-2025)
    // that looked like a saved reservation before anything was submitted.
    // It now reads "Ref issued on submit" until a real ref exists.
    var refEl = doc.getElementById('dossier-ref');
    if (refEl) refEl.textContent = conf.ref;
    // bookAppointment already toasts when the store exists; only toast here as a fallback.
    if (!apt) toast('Exam request saved (' + conf.ref + ') — the clinic confirms by phone.', 'event_available');
    return conf;
  }

  /* ---------------- downloads ---------------- */

  function downloadText(btn, kind, ref) {
    var today = new Date().toLocaleString('en-KE');
    var section = btn.closest('section') || btn.closest('div') || doc.body;
    var amounts = [];
    var text = section.textContent || '';
    var re = /([A-Za-z][A-Za-z ]{0,40}?)\s*KSh\s*([\d,]+)/g;
    var m;
    while ((m = re.exec(text)) && amounts.length < 12) amounts.push(m[1].trim() + ': KSh ' + m[2]);
    var disclaimers = {
      dossier: 'Summary export generated on this device from the on-screen record. It is not a signed clinical document.',
      invoice: 'Receipt summary generated on this device. Keep it with your clinic receipt.',
      taxinvoice: 'Tax invoice summary generated on this device. Keep it with your clinic receipt.',
      ordercard: 'Order summary generated on this device.',
      preauth: 'Draft pre-authorization letter prepared on this device — not filed with the insurer.',
      claimform: 'Pre-filled claim form draft prepared on this device — file it with your insurer.',
      certificate: 'Certificate summary generated on this device. Verify serial numbers at the clinic.'
    };
    var lines = ['Spexlens — ' + kind, 'Reference: ' + (ref || 'not shown on page'), 'Generated: ' + today, 'Page: ' + doc.title];
    if (amounts.length) { lines.push('', 'Amounts shown on screen:'); amounts.forEach(function (a) { lines.push('- ' + a); }); }
    lines.push('', disclaimers[kind] || 'Generated on this device.');
    download(((ref || 'spexlens') + '-' + kind + '.txt').replace(/[^A-Za-z0-9._-]+/g, '_'), lines.join('\n'));
    toast('Downloaded ' + kind + ' summary.', 'download');
  }

  function scrapeRef(patterns) {
    var text = doc.body.innerText || '';
    for (var i = 0; i < patterns.length; i++) {
      var m = text.match(patterns[i]);
      if (m) return m[0];
    }
    return '';
  }

  /* ---------------- action dispatcher ---------------- */

  function pillTarget(label) {
    var l = (label || '').toLowerCase();
    if (l.indexOf('titanium') !== -1) return { type: 'material', value: 'titanium' };
    if (l.indexOf('screen') !== -1) return { type: 'cat', value: 'screen' };
    if (l.indexOf('safari sun') !== -1 || l.indexOf('polarized') !== -1) return { type: 'cat', value: 'sunglasses' };
    if (l.indexOf("women's") !== -1) return { type: 'gender', value: 'women' };
    if (l.indexOf("men's") !== -1) return { type: 'gender', value: 'men' };
    if (l.indexOf('kids') !== -1) return { type: 'gender', value: 'teens' };
    return null;
  }

  function shapeTarget(label) {
    var l = (label || '').toLowerCase();
    if (l.indexOf('aviator') !== -1) return 'aviator';
    if (l.indexOf('rectangle') !== -1) return 'rectangle';
    if (l.indexOf('browline') !== -1) return 'browline';
    if (l.indexOf('cat') !== -1) return 'cat-eye';
    if (l.indexOf('geometric') !== -1 || l.indexOf('hex') !== -1) return 'octagonal';
    // F02: "Architectural Round" is the round shape (EK-902, EK-102,
    // EK-001 are all shape: round in catalog-data.js); previously this
    // returned null and the pill showed all frames.
    if (l.indexOf('architectural') !== -1 || l.indexOf('round') !== -1) return 'round';
    return null;
  }

  function widthTarget(label) {
    var l = (label || '').toLowerCase();
    if (l.indexOf('narrow') !== -1) return 'narrow';
    if (l.indexOf('medium') !== -1) return 'medium';
    if (l.indexOf('wide') !== -1) return 'wide';
    return null;
  }

  function catalogNav(query) {
    nav('catalog', query || '');
  }

  function setViewerMode(mode) {
    var v = viewerBox();
    if (!v) { toast('No comparison viewer on this page.', 'info'); return; }
    var box = v.box, a = v.imgA, b = v.imgB;
    var wa = a.parentElement, wb = b.parentElement;
    var slider = doc.getElementById('ek-view-slider');
    if (slider && slider.parentNode) slider.parentNode.removeChild(slider);
    [box, wa, wb].forEach(function (el) {
      if (!el) return;
      el.style.display = ''; el.style.position = ''; el.style.width = '';
      el.style.gridTemplateColumns = ''; el.style.clipPath = ''; el.style.opacity = '';
    });
    b.style.clipPath = ''; b.style.opacity = '';
    if (mode === 'split') {
      box.style.display = 'flex';
      wa.style.width = '50%'; wb.style.width = '50%';
      toast('Split view — Frame A next to Frame B.', 'splitscreen');
    } else if (mode === 'swipe' || mode === 'fade') {
      box.style.position = 'relative';
      wa.style.position = 'relative';
      wb.style.position = 'absolute'; wb.style.top = '0'; wb.style.left = '0'; wb.style.width = '100%'; wb.style.height = '100%';
      var input = viewerSlider(mode);
      if (mode === 'swipe') {
        b.style.clipPath = 'inset(0 0 0 50%)';
        input.addEventListener('input', function () { b.style.clipPath = 'inset(0 0 0 ' + input.value + '%)'; });
      } else {
        b.style.opacity = '0.5';
        input.addEventListener('input', function () { b.style.opacity = String(input.value / 100); });
      }
      input.disabled = poseLocked;
      toast(mode === 'swipe' ? 'Swipe view — drag the slider to reveal Frame B.' : 'Fade view — drag the slider to crossfade.', 'tune');
    } else if (mode === 'quad') {
      box.style.display = 'grid';
      box.style.gridTemplateColumns = '1fr 1fr';
      var trayImgs = $$('[data-ek-action="tray-swap"]').map(function (t) { return t.closest('div') ? t.closest('div').parentElement.querySelector('img') : null; }).filter(Boolean).slice(0, 2);
      trayImgs.forEach(function (img) {
        var wrap = doc.createElement('div');
        var clone = img.cloneNode(true);
        clone.removeAttribute('id');
        clone.style.cssText = 'width:100%;height:100%;object-fit:cover';
        wrap.appendChild(clone);
        box.appendChild(wrap);
      });
      toast('Quad view — both frames plus tray views.', 'grid_view');
    }
  }

  function swapFrameB(btn) {
    var v = viewerBox();
    var trayCard = closestCard(btn);
    var trayImg = trayCard ? trayCard.querySelector('img') : null;
    var trayHead = trayCard ? trayCard.querySelector('h2, h3, h4') : null;
    var trayName = trayHead ? trayHead.textContent.trim() : 'this frame';
    if (v && trayImg) {
      v.imgB.src = trayImg.src;
      v.imgB.alt = trayImg.alt || ('Frame B — ' + trayName);
      var bHead = v.imgB.parentElement ? v.imgB.parentElement.querySelector('h2, h3, h4') : null;
      if (bHead && bHead.textContent.indexOf('Frame B') === -1) bHead.textContent = trayName;
      toast('Frame B is now ' + trayName + '.', 'swap_horiz');
      return;
    }
    var orig = btn.textContent;
    btn.textContent = 'Frame B ✓';
    setTimeout(function () { btn.textContent = orig; }, 2500);
    toast('Frame B set to ' + trayName + '.', 'swap_horiz');
  }

  /* Footer email input next to a Join/Subscribe button: the input sits
   * in the same div as the button on every page. Returns the trimmed
   * address, or '' when there is no input or it is empty. */
  function footerEmail(btn) {
    var input = null;
    if (btn.parentElement) input = btn.parentElement.querySelector('input[type="email"]');
    if (!input && btn.closest) {
      var div = btn.closest('div');
      if (div) input = div.querySelector('input[type="email"]');
    }
    return input ? (input.value || '').trim() : '';
  }

  function isValidEmail(addr) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr);
  }

  /* Booking validation: first missing field wins — toast the specific
   * missing field, focus/scroll to it, and return false (do not save).
   * Scope is the booking <form> on the homepage/spatial pages, or the
   * whole document on the booking page (which has no <form>).
   * Name/phone read the patient_name / patient_phone inputs when they
   * carry those names, else the first text/tel input in scope. The
   * pre-filled demo values count as present. */
  function validateBooking(scope) {
    var nameInput = scope.querySelector('input[name="patient_name"]') || scope.querySelector('input[type="text"]');
    if (!nameInput || !(nameInput.value || '').trim()) {
      toast('Please enter your name.', 'info');
      if (nameInput) nameInput.focus();
      return false;
    }
    var phoneInput = scope.querySelector('input[name="patient_phone"]') || scope.querySelector('input[type="tel"]');
    if (!phoneInput || !(phoneInput.value || '').trim()) {
      toast('Please enter a phone number.', 'info');
      if (phoneInput) phoneInput.focus();
      return false;
    }
    var stage = doc.getElementById('stage-datetime');
    function scrollToStage() {
      if (!stage) return;
      stage.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (!stage.hasAttribute('tabindex')) stage.setAttribute('tabindex', '-1');
      stage.focus();
    }
    function hasSelected(sel) {
      return $$(sel).some(function (b) {
        return b.classList.contains('border-2') && b.classList.contains('border-primary') && b.classList.contains('bg-primary');
      });
    }
    var dateInput = scope.querySelector('input[type="date"]');
    if (dateInput) {
      if (!(dateInput.value || '').trim()) {
        toast('Please pick a date.', 'info');
        dateInput.focus();
        return false;
      }
    } else if (!hasSelected('#stage-datetime .overflow-x-auto button')) {
      toast('Please pick a date.', 'info');
      scrollToStage();
      return false;
    }
    var timeSelect = scope.querySelector('select');
    if (timeSelect) {
      if (!(timeSelect.value || '').trim()) {
        toast('Please pick a time slot.', 'info');
        timeSelect.focus();
        return false;
      }
    } else if (!selectedSlot && !hasSelected('#stage-datetime .grid button')) {
      toast('Please pick a time slot.', 'info');
      scrollToStage();
      return false;
    }
    return true;
  }

  function handleAction(btn) {
    var action = btn.getAttribute('data-ek-action');
    var ref = btn.getAttribute('data-ek-ref') || '';

    switch (action) {
      case 'wishlist': {
        var ck = cardKey(btn);
        if (!ck) { toast('Could not identify this frame to save it.', 'info'); break; }
        if (store) { store.toggleWishlist(ck.key); syncHeart(btn); }
        else toast('Wishlist is unavailable on this page.', 'info');
        break;
      }
      case 'location': openLocMenu(btn); break;
      case 'join': {
        var addrJ = footerEmail(btn);
        if (addrJ) {
          if (isValidEmail(addrJ)) {
            global.open(WA + enc("Hi Spexlens, I'd like to join the Inner Circle. My email is " + addrJ + "."), '_blank');
          } else {
            toast('Please enter a valid email address.', 'info');
          }
        } else {
          global.open(WA + enc("Hi Spexlens, I'd like to join the Inner Circle."), '_blank');
        }
        break;
      }
      case 'subscribe': {
        var addrS = footerEmail(btn);
        if (addrS) {
          if (isValidEmail(addrS)) {
            global.open(WA + enc('Hi Spexlens, please add me to your updates list. My email is ' + addrS + '.'), '_blank');
          } else {
            toast('Please enter a valid email address.', 'info');
          }
        } else {
          global.open(WA + enc('Hi Spexlens, please add me to your updates list.'), '_blank');
        }
        break;
      }
      case 'pill': {
        var t = pillTarget(btn.getAttribute('data-ek-pill') || btn.textContent);
        var bridge = global.EyeKartCatalog;
        if (!t) { catalogNav(''); break; }
        var q = t.type === 'material' ? 'material=' + t.value : t.type === 'cat' ? 'cat=' + t.value : 'gender=' + t.value;
        // AUD-1-P1-02: on the catalog page EyeKartCatalog is the runtime
        // bridge (eyekart-runtime.js) with setGender/setMaterial/setCategory,
        // so the pill filters in place. On every other page it is the raw
        // catalog-data ARRAY of SKUs, which has none of those methods — the
        // old truthy check called bridge.setGender() on the array and threw
        // a TypeError, so the pill did nothing. Only call the bridge when
        // the method the pill needs actually exists; otherwise navigate to
        // the catalog with the same filter in the URL, which the runtime
        // applies on load (?gender= / ?material= / ?cat=).
        var method = t.type === 'material' ? 'setMaterial' : t.type === 'cat' ? 'setCategory' : 'setGender';
        if (bridge && typeof bridge[method] === 'function') {
          bridge[method](t.value);
          toast('Showing ' + t.value + ' frames.', 'filter_alt');
        } else {
          catalogNav(q);
        }
        break;
      }
      case 'lens-index': {
        if (store) store.setLensConfig({ index: btn.getAttribute('data-ek-index') || '' });
        toast((btn.getAttribute('data-ek-index') || '') + ' saved as your lens preference on this device.', 'lens');
        break;
      }
      case 'coating': {
        if (store) store.setLensConfig({ coating: (btn.textContent || '').trim() });
        toast('Coating preference saved on this device.', 'verified');
        break;
      }
      case 'spin360': {
        var s = resolveSku(btn);
        nav('product-details', s ? 'sku=' + enc(s) : '');
        break;
      }
      case 'chip-close': {
        var chip = (btn.getAttribute('data-ek-chip') || '').toLowerCase();
        var bridge2 = global.EyeKartCatalog;
        var done = false;
        // Uncheck the sidebar checkbox whose label contains a keyword, and
        // let its change event re-derive the filters.
        var uncheckByKeyword = function (kw) {
          var cb = $$('input[type="checkbox"]').filter(function (c) {
            return (c.closest('label') ? c.closest('label').textContent : '').toLowerCase().indexOf(kw) !== -1;
          })[0];
          if (cb && cb.checked) { cb.checked = false; cb.dispatchEvent(new Event('change', { bubbles: true })); return true; }
          return false;
        };
        // Search chips first: the query itself may contain a keyword below
        // ("Search: round" is a search, not a shape filter).
        if (chip.indexOf('search:') === 0) {
          $$('input[placeholder*="Search" i]').forEach(function (i) { i.value = ''; });
          if (bridge2) { bridge2.setQuery(''); done = true; }
        } else if (chip.indexOf("women's") !== -1 || chip.indexOf("men's") !== -1 || chip.indexOf('teens') !== -1 || chip.indexOf('unisex') !== -1) {
          if (bridge2) { bridge2.setGender('all'); done = true; }
          $$('button').forEach(function (b) {
            var t = b.textContent || '';
            if (t.indexOf("Men's") !== -1 || t.indexOf("Women's") !== -1 || t.indexOf('Teens') !== -1) b.classList.remove('bg-primary', 'text-on-primary');
          });
        } else if (chip.indexOf('titanium') !== -1) { done = uncheckByKeyword('titanium'); }
        else if (chip.indexOf('acetate') !== -1) { done = uncheckByKeyword('acetate'); }
        else if (chip.indexOf('tr90') !== -1 || chip.indexOf('polymer') !== -1) { done = uncheckByKeyword('tr90') || uncheckByKeyword('polymer'); }
        else if (chip.indexOf('wire') !== -1 || chip.indexOf('alloy') !== -1) { done = uncheckByKeyword('stainless') || uncheckByKeyword('alloy') || uncheckByKeyword('wire'); }
        else if (chip.indexOf('horn') !== -1) { done = uncheckByKeyword('horn'); }
        // B4: Atelier Blends has no sidebar checkbox (it is the material
        // family fallthrough), so closing its chip clears the material
        // filter through the bridge.
        else if (chip.indexOf('atelier') !== -1) { if (bridge2) { bridge2.setMaterial(''); done = true; } }
        else if (chip.indexOf('nairobi edit') !== -1) {
          if (bridge2) { bridge2.setCollection([]); done = true; }
        }
        else if (chip.indexOf('prescription') !== -1) { done = uncheckByKeyword('prescription'); }
        else if (chip.indexOf('sunglasses') !== -1) { done = uncheckByKeyword('equatorial sun'); }
        else if (chip.indexOf('screen glasses') !== -1) { done = uncheckByKeyword('blue defend'); }
        else if (chip.indexOf('progressive') !== -1) { done = uncheckByKeyword('progressive'); }
        else if (chip.indexOf('narrow') !== -1 || chip.indexOf('medium') !== -1 || chip.indexOf('wide') !== -1) {
          if (bridge2) { bridge2.setWidth('all'); done = true; }
          $$('[data-ek-action="width-pill"]').forEach(function (b) { b.classList.remove('bg-primary', 'text-on-primary'); });
        }
        else if (chip.indexOf('full rim') !== -1) { done = uncheckByKeyword('full rim'); }
        else if (chip.indexOf('round') !== -1 || chip.indexOf('square') !== -1 || chip.indexOf('aviator') !== -1 || chip.indexOf('cat eye') !== -1 || chip.indexOf('browline') !== -1 || chip.indexOf('rectangle') !== -1 || chip.indexOf('rimless') !== -1 || chip.indexOf('semi-rimless') !== -1 || chip.indexOf('octagonal') !== -1 || chip.indexOf('geometric') !== -1) {
          if (bridge2) { bridge2.setShape([]); done = true; }
        }
        else if (chip.indexOf('bridge') !== -1) {
          if (bridge2) { bridge2.setBridge(0); done = true; }
          var bs = document.querySelector('input[type="range"]');
          if (bs) bs.value = 18;
          var bd = document.getElementById('bridgeValueDisplay');
          if (bd) bd.textContent = '18 mm';
        }
        else if (chip.indexOf('under ksh') !== -1) {
          if (bridge2) { bridge2.setPriceMax(38000); done = true; }
          var ps = document.querySelectorAll('input[type="range"]')[1];
          if (ps) ps.value = 38000;
        }
        var chipNode = btn.closest('span') || btn;
        if (chipNode.parentNode) chipNode.parentNode.removeChild(chipNode);
        toast(done ? 'Filter removed.' : 'Filter chip removed from view.', 'filter_alt_off');
        break;
      }
      case 'shape-pill': {
        var sh = shapeTarget(btn.getAttribute('data-ek-shape') || btn.textContent);
        var br = global.EyeKartCatalog;
        if (br) { br.setShape(sh || []); toast(sh ? 'Showing ' + sh + ' frames.' : 'Showing all frames.', 'filter_alt'); }
        else catalogNav(sh ? 'shape=' + sh : '');
        break;
      }
      case 'width-pill': {
        var w = widthTarget(btn.getAttribute('data-ek-width') || btn.textContent);
        var brw = global.EyeKartCatalog;
        if (brw) {
          brw.setWidth(w || 'all');
          // Highlight the chosen width pill (the runtime's gender buttons
          // do the same for their pills).
          $$('[data-ek-action="width-pill"]').forEach(function (b) { b.classList.remove('bg-primary', 'text-on-primary'); });
          if (w) btn.classList.add('bg-primary', 'text-on-primary');
          toast(w ? 'Showing ' + w + ' frames.' : 'Showing all frames.', 'filter_alt');
        }
        else catalogNav(w ? 'width=' + w : '');
        break;
      }
      case 'gender-pill': {
        var g = (btn.getAttribute('data-ek-gender') || '').toLowerCase() || 'unisex';
        var brg = global.EyeKartCatalog;
        if (brg) { brg.setGender(g); toast('Showing ' + g + ' frames.', 'filter_alt'); }
        else catalogNav('gender=' + g);
        break;
      }
      case 'apply-filters': {
        var visible = catalogCards().filter(function (c) { return c.style.display !== 'none'; }).length;
        var grid = catalogGrid();
        // F03: on a phone the filters live in the drawer — applying closes
        // it so the shopper sees the results.
        if (global.EyeKartCatalogDrawer) global.EyeKartCatalogDrawer.close();
        if (grid) grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
        toast('Filters applied — ' + visible + ' frame' + (visible === 1 ? '' : 's') + ' shown.', 'filter_alt');
        break;
      }
      case 'view-mode': {
        var mode = btn.getAttribute('data-ek-mode') || '';
        if (mode === 'grid' || mode === 'editorial') {
          var gridEl = catalogGrid();
          if (mode === 'grid') setGridClasses(gridEl, ['grid', 'grid-cols-1', 'md:grid-cols-2', 'xl:grid-cols-3', 'gap-6']);
          else setGridClasses(gridEl, ['grid', 'grid-cols-1', 'lg:grid-cols-2', 'gap-10']);
          try { global.localStorage.setItem('eyekart-catalog-view', mode); } catch (e) { /* ignore */ }
          toast(mode === 'grid' ? 'Grid view.' : 'Editorial view.', 'grid_view');
        } else if (mode === 'vto') {
          nav('eyekart_catalog_collection_live_try_on_studio_active_mode');
        } else {
          setViewerMode(mode);
          // The document-level capture listener stops propagation for every
          // [data-ek-action] click, so the mobile/split-AB pages' inline
          // pill-highlight handler never runs. Update the Split/Swipe/Fade
          // pill highlight here instead; the three ids exist on the mobile
          // page and (Split/Fade) on the split-AB page, so do nothing when
          // absent. Toggle only the active-state classes — never replace
          // className wholesale: the mobile pills (rounded-full, bg-primary
          // when active) and the split-AB pills (rounded,
          // bg-surface-container-lowest when active) have different base
          // styling, and wholesale replacement would clobber it.
          if (mode === 'split' || mode === 'swipe' || mode === 'fade') {
            ['btn-split', 'btn-swipe', 'btn-fade'].forEach(function (id) {
              var pill = doc.getElementById(id);
              if (!pill) return;
              var active = pill.getAttribute('data-ek-mode') === mode;
              var mobile = pill.className.indexOf('rounded-full') !== -1;
              pill.classList.remove('bg-primary', 'text-on-primary', 'bg-surface-container-lowest', 'text-primary', 'shadow-sm', 'font-bold', 'text-on-surface-variant');
              if (active) {
                if (mobile) pill.classList.add('bg-primary', 'text-on-primary', 'shadow-sm');
                else pill.classList.add('bg-surface-container-lowest', 'text-primary', 'shadow-sm', 'font-bold');
              } else {
                pill.classList.add('text-on-surface-variant');
              }
            });
          }
        }
        break;
      }
      case 'page': {
        var cards = catalogCards();
        var pool = cards.filter(function (c) { return c.style.display !== 'none' || c.dataset.ekPaged === '1'; });
        var totalPages = Math.max(1, Math.ceil(pool.length / PAGE_SIZE));
        var v = btn.getAttribute('data-ek-page');
        var target = v === 'prev' ? currentPage - 1 : v === 'next' ? currentPage + 1 : parseInt(v, 10);
        if (isNaN(target) || target < 1 || target > totalPages) {
          toast(v === 'prev' ? "You're on the first page." : v === 'next' ? "You're on the last page." : 'This catalog has ' + totalPages + ' page' + (totalPages === 1 ? '' : 's') + ' — page ' + v + " doesn't exist.", 'info');
        } else {
          currentPage = target;
          applyPage();
          // F03: the URL gains ?page=N so the page is shareable and
          // back/forward works (best-effort: the bridge is absent when
          // the runtime has not bootstrapped yet).
          if (global.EyeKartCatalog && typeof global.EyeKartCatalog.syncUrl === 'function') global.EyeKartCatalog.syncUrl();
          var gridEl2 = catalogGrid();
          if (gridEl2) gridEl2.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        break;
      }
      case 'buy-frame': {
        var skuB = resolveSku(btn);
        if (!skuB) {
          var headB = cardHeading(btn);
          var frB = headB ? findFrameByName(headB.textContent) : null;
          if (frB) skuB = frB.sku;
        }
        if (skuB && store) store.addCartItem({ sku: skuB });
        else if (skuB) toast('Added ' + skuB + ' to your bag.', 'shopping_bag');
        else { toast("Couldn't identify this frame — open it in the catalog to buy it.", 'info'); catalogNav(''); }
        break;
      }
      case 'tryon-face': {
        var skuT = resolveSku(btn);
        if (!skuT) {
          var headT = cardHeading(btn);
          var frT = headT ? findFrameByName(headT.textContent) : null;
          if (frT) skuT = frT.sku;
        }
        nav('virtual-try-on', skuT ? 'sku=' + enc(skuT) : '');
        break;
      }
      case 'rotate': {
        var img = cardImage(btn);
        if (!img) { toast('Nothing to rotate on this tile.', 'info'); break; }
        var dir = btn.getAttribute('data-ek-dir') || 'front';
        var angle = dir === 'front' ? 0 : (parseFloat(img.dataset.ekRot || '0') + parseFloat(dir));
        img.dataset.ekRot = String(angle);
        img.style.transition = 'transform .4s ease';
        img.style.transform = 'rotate(' + angle + 'deg)';
        break;
      }
      case 'light': {
        var imgL = cardImage(btn);
        if (!imgL) { toast('Nothing to light on this tile.', 'info'); break; }
        var preset = (btn.getAttribute('data-ek-light') || '').toLowerCase();
        imgL.style.filter = preset.indexOf('amber') !== -1 ? 'sepia(0.45) saturate(1.2) brightness(0.95)'
          : preset.indexOf('sun') !== -1 ? 'brightness(1.15) saturate(1.1)' : '';
        toast('Lighting preview applied to this tile.', 'light_mode');
        break;
      }
      case 'snapshot': {
        var cardS = closestCard(btn);
        var canvas = cardS ? cardS.querySelector('canvas') : null;
        if (canvas) {
          try {
            var a = doc.createElement('a');
            a.href = canvas.toDataURL('image/png');
            a.download = 'eyekart-snapshot.png';
            doc.body.appendChild(a); a.click();
            if (a.parentNode) a.parentNode.removeChild(a);
            toast('Snapshot downloaded.', 'photo_camera');
          } catch (e) { toast('This view cannot be captured as an image.', 'info'); }
          break;
        }
        var imgS = cardS ? cardS.querySelector('img') : null;
        if (imgS && imgS.src) {
          fetch(imgS.src).then(function (r) { return r.blob(); }).then(function (blob) {
            var a2 = doc.createElement('a');
            a2.href = URL.createObjectURL(blob);
            a2.download = 'eyekart-frame.png';
            doc.body.appendChild(a2); a2.click();
            setTimeout(function () { URL.revokeObjectURL(a2.href); if (a2.parentNode) a2.parentNode.removeChild(a2); }, 500);
            toast('Photo downloaded.', 'photo_camera');
          }).catch(function () {
            global.open(imgS.src, '_blank');
            toast('Opened the photo — your browser blocked a direct download, so save it from there.', 'info');
          });
        } else {
          nav('virtual-try-on');
        }
        break;
      }
      case 'compare-add': {
        var skuC = resolveSku(btn);
        if (!skuC) {
          var headC = cardHeading(btn);
          var frC = headC ? findFrameByName(headC.textContent) : null;
          if (frC) skuC = frC.sku;
        }
        if (skuC && store) {
          store.toggleCompare(skuC);
          var n = store.getComparison().length;
          btn.textContent = btn.textContent.replace(/\(\d+\/\d+\)/, '(' + n + ')');
        } else toast("Couldn't identify this frame to compare it.", 'info');
        break;
      }
      case 'quick-compare': {
        // 2026-11-30: this button was dead (no case existed, so the click did
        // nothing). It now does the same real thing as 'compare-add': add the
        // frame to the Technical Spec Matrix (max 4 frames, kept on this
        // device). The store shows its own toast confirming add/remove.
        var skuQ = resolveSku(btn);
        if (!skuQ) {
          var headQ = cardHeading(btn);
          var frQ = headQ ? findFrameByName(headQ.textContent) : null;
          if (frQ) skuQ = frQ.sku;
        }
        if (skuQ && store) {
          // toggleCompare returns true only when the frame was added (false
          // on remove or when the 4-frame limit blocks it). The store shows
          // its own toast for remove/limit; this one replaces the store's
          // "Added" toast with the count and where to see the comparison
          // (the toast is a single slot, so only one message shows).
          var addedQ = store.toggleCompare(skuQ);
          if (addedQ) {
            var nQ = store.getComparison().length;
            toast('In the Technical Spec Matrix (' + nQ + ' of 4). Open Compare to see them side by side.', 'compare_arrows');
          }
        } else toast("Couldn't identify this frame to compare it.", 'info');
        break;
      }
      case 'swatch': {
        // Tint keys are the only finishes the viewer knows how to tint.
        // data-ek-finish carries one of these exactly; data-finish carries
        // a longer display name ("Milled Obsidian Midnight Black"), so fall
        // back to it and match by the words it shares with a tint key.
        var filters = {
          'champagne gold': 'sepia(0.5) saturate(1.3) hue-rotate(-10deg)',
          'honey amber': 'sepia(0.6) hue-rotate(10deg) saturate(1.2)',
          'matte graphite': 'grayscale(0.7) brightness(0.9)',
          'matte obsidian': 'grayscale(0.9) brightness(0.7)',
          'rose gold': 'sepia(0.4) hue-rotate(300deg) saturate(1.2)',
          'tokyo tortoise': 'sepia(0.7) hue-rotate(-15deg) saturate(1.1)'
        };
        var rawFinish = btn.getAttribute('data-ek-finish') || btn.getAttribute('data-finish') || '';
        var finishLower = rawFinish.toLowerCase();
        var finishKey = filters[finishLower] ? finishLower : null;
        if (!finishKey) {
          // Best key wins: most shared words, then the earliest shared word
          // in the display name (e.g. "Matte Obsidian Black" shares both
          // words with "matte obsidian" but only "matte" with "matte
          // graphite"; "Havana Tortoise & Rose Titanium" mentions tortoise
          // before rose). No shared word means no tint and no variant.
          var bestScore = 0, bestPos = Infinity;
          Object.keys(filters).forEach(function (key) {
            var score = 0, pos = Infinity;
            key.split(' ').forEach(function (word) {
              if (word.length > 3) {
                var at = finishLower.indexOf(word);
                if (at !== -1) { score++; if (at < pos) pos = at; }
              }
            });
            if (score > bestScore || (score === bestScore && score > 0 && pos < bestPos)) {
              bestScore = score; bestPos = pos; finishKey = key;
            }
          });
        }
        // Canonical display name for the store ("Matte Obsidian"); the raw
        // display name is kept when no tint key matches.
        var finish = finishKey
          ? finishKey.split(' ').map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(' ')
          : rawFinish;
        if (store) store.setActiveVariant(finish);
        var f = finishKey ? filters[finishKey] : '';
        viewerImages().forEach(function (img) { img.style.filter = f; });
        toast(finish ? finish + ' selected.' : 'Finish selected.', 'palette');
        break;
      }
      case 'face-pill': {
        var fl = (btn.getAttribute('data-ek-shape') || btn.textContent || '').toLowerCase();
        // Only round/square exist as catalog shapes; oval faces suit the
        // same square frames the site recommends for them, heart faces suit
        // cat-eye, diamond faces suit rectangle. Never ship a shape the
        // catalog has no frames for (oval/heart/diamond would empty the grid).
        var sh2 = fl.indexOf('round') !== -1 ? 'round'
          : fl.indexOf('square') !== -1 ? 'square'
          : fl.indexOf('oval') !== -1 ? 'square'
          : fl.indexOf('heart') !== -1 ? 'cat-eye'
          : fl.indexOf('diamond') !== -1 ? 'rectangle' : null;
        catalogNav(sh2 ? 'shape=' + sh2 : '');
        break;
      }
      case 'light-toggle': {
        var canvasL = doc.querySelector('canvas');
        if (!canvasL) { toast('No 3D stage on this page — lighting lives in the product studio.', 'info'); break; }
        var warm = canvasL.dataset.ekWarm !== '1';
        canvasL.dataset.ekWarm = warm ? '1' : '0';
        canvasL.style.filter = warm ? 'sepia(0.25) saturate(1.25)' : '';
        toast(warm ? 'Warm atelier lighting.' : 'Daylight lighting.', 'light_mode');
        break;
      }
      case 'dim-hud': {
        // Exclude the triggering button itself: its id (#btn-dimension-hud
        // on the homepage) matches the selector below, so the first click
        // used to hide the button and the toggle could never be switched
        // back. #hero-pitch-yaw-hud on the spatial page still toggles with
        // the rest of the dimension HUD, as before.
        var hud = $$('[id*="dimension" i]:not(#btn-dimension-hud), [id*="hud" i]:not(#btn-dimension-hud), [id*="caliper" i]:not(#btn-dimension-hud)').filter(function (el) { return el !== btn; });
        if (hud.length) {
          var anyVisible = hud.some(function (el) { return el.style.display !== 'none'; });
          hud.forEach(function (el) { el.style.display = anyVisible ? 'none' : ''; });
          toast(anyVisible ? 'Dimensions hidden.' : 'Dimensions shown.', 'square_foot');
          break;
        }
        var skuD = store ? store.getSelectedSku() : null;
        var frameD = skuD && catalog ? catalog.getBySku(skuD) : null;
        if (!frameD) { toast('Open a frame first to see its dimensions.', 'info'); break; }
        var overlay = doc.createElement('div');
        overlay.className = 'fixed top-24 right-4 z-[9999] bg-optical-white text-on-surface rounded-xl shadow-xl border border-outline-variant/30 p-4 max-w-[240px]';
        overlay.innerHTML = '<div class="flex justify-between gap-3"><strong>' + esc(frameD.name) + '</strong>' +
          '<button type="button" class="ek-hud-close text-xl leading-none px-1" aria-label="Close">&times;</button></div>' +
          '<p class="text-sm mt-1">Dimensions: ' + esc(frameD.dimensions || 'not listed') + '</p>' +
          '<p class="text-sm">Price: ' + fmtKSh(frameD.price) + '</p>';
        overlay.querySelector('.ek-hud-close').addEventListener('click', function () {
          if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
        });
        doc.body.appendChild(overlay);
        break;
      }
      case 'booking-confirm': {
        // QA2 — refuse offline BEFORE any validation or save: no request
        // is created, no ref is issued, the dossier keeps "Ref issued on
        // submit" and the form stays usable. Route through the ONE shared
        // appointment guard in eyekart-store.js
        // (window.EyeKartAppointmentGuard). Fallback: if the store failed
        // to load, the same refusal applies from navigator.onLine
        // directly, so an offline click can never save a request even
        // without the store. (The guard definition itself lives in
        // exactly one place: eyekart-store.js.)
        var aptGuard = global.EyeKartAppointmentGuard;
        if (aptGuard) { if (!aptGuard()) break; }
        else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          toast("You're offline — your eye-test request was not saved. Reconnect and submit again — no reference was issued.", 'wifi_off');
          break;
        }
        var formC = btn.closest('form') || doc;
        if (!validateBooking(formC)) break;
        var dataC = gatherBooking(formC);
        showBookingConfirmation(btn, dataC);
        break;
      }
      case 'time-slot': {
        var label = btn.getAttribute('data-ek-time') || (btn.textContent || '').trim();
        if (/booked/i.test(btn.textContent || '')) { toast(label + ' is already booked — pick another slot.', 'info'); break; }
        selectedSlot = label;
        $$('[data-ek-action="time-slot"]').forEach(function (b) { b.classList.remove('bg-primary', 'text-on-primary'); });
        btn.classList.add('bg-primary', 'text-on-primary');
        toast(label + ' selected — confirm below to save it.', 'calendar_month');
        break;
      }
      case 'cal-add': {
        var kind = btn.getAttribute('data-ek-cal') || 'google';
        var dateStr = '';
        var dateInput = doc.querySelector('input[type="date"]');
        if (dateInput && dateInput.value) dateStr = dateInput.value.replace(/-/g, '');
        else {
          var tmr = new Date(Date.now() + 86400000);
          dateStr = tmr.toISOString().slice(0, 10).replace(/-/g, '');
        }
        var start = dateStr + 'T103000';
        var end = dateStr + 'T113000';
        if (kind === 'google') {
          global.open('https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + enc('Spexlens eye test') +
            '&dates=' + start + '/' + end + '&details=' + enc('28-point eye exam — Spexlens clinic. Request — clinic confirms by phone.') +
            '&location=' + enc('Nairobi'), '_blank');
        } else {
          var ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'SUMMARY:Spexlens eye test',
            'DTSTART:' + start, 'DTEND:' + end, 'LOCATION:Nairobi',
            'DESCRIPTION:28-point eye exam - Spexlens clinic. Request - clinic confirms by phone.', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
          download('spexlens-eye-test.ics', ics);
        }
        break;
      }
      case 'cal-focus': {
        var di = doc.querySelector('input[type="date"], input[type="datetime-local"], select');
        if (di) { di.scrollIntoView({ behavior: 'smooth', block: 'center' }); di.focus(); }
        else toast('No date field on this page.', 'info');
        break;
      }
      case 'map': {
        var clinic = btn.getAttribute('data-ek-clinic') || savedClinic() || 'Spexlens Westlands Square Nairobi';
        global.open('https://www.google.com/maps/search/?api=1&query=' + enc(clinic), '_blank');
        break;
      }
      case 'pay-method': {
        var method = btn.getAttribute('data-ek-pay') || '';
        try { global.localStorage.setItem('eyekart-pay-method', method); } catch (e) { /* ignore */ }
        $$('[data-ek-action="pay-method"]').forEach(function (b) { b.classList.remove('ring-2', 'ring-primary'); });
        btn.classList.add('ring-2', 'ring-primary');
        toast(method === 'airtel' ? 'Airtel Money selected — pay via Airtel at the clinic; no online Airtel checkout is connected.'
          : 'Card selected — pay by card at the clinic or at checkout.', 'payments');
        break;
      }
      case 'pay-pending': {
        // QA1 — the LIVE click path for ALL FIVE visible payment controls
        // (desktop checkout #trigger-stk-button; both mobile-checkout
        // "Save pending order" buttons; the 3D studio "Express M-PESA
        // Checkout" button; the booking-page "Save order" button) runs
        // through this one case — the capture-phase delegation above stops
        // propagation, so the M-PESA service's own button listeners never
        // fire for these buttons. Route it through the ONE shared
        // transaction guard in mpesa-service.js
        // (window.EyeKartCheckoutGuard). While offline: refuse, show the
        // honest message, create NO order — no quote, no order id, no
        // localStorage order, no payment attempt. Fallback: if the M-PESA
        // service failed to load, the same refusal applies from
        // navigator.onLine directly, so an offline click can never create
        // an order even without the service. (The guard definition itself
        // lives in exactly one place: mpesa-service.js.)
        var guard = global.EyeKartCheckoutGuard;
        if (guard) { if (!guard()) break; }
        else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          toast("You're offline — checkout needs a connection. No order was created.", 'wifi_off');
          break;
        }
        // AUD-1-P2-02 — the number the customer entered (readCheckoutPhone
        // above) is the number the saved order must carry. placeOrder()
        // accepts orderData.userPhone for exactly this; passing {} always
        // fell back to the hardcoded demo number even after the customer
        // typed their own line. The no-number path below is the original
        // call, unchanged.
        var enteredPhone = readCheckoutPhone(doc);
        var order = null;
        if (enteredPhone) {
          if (store && store.placeOrder) { try { order = store.placeOrder({ userPhone: enteredPhone }); } catch (e) { order = null; } }
        } else {
          if (store && store.placeOrder) { try { order = store.placeOrder({}); } catch (e) { order = null; } }
        }
        var oid = (order && (order.orderId || order.id)) || ('EK-PENDING-' + Date.now());
        // WKF-1: replace the previous pending notice in place instead of
        // stacking a new one per click (two clicks used to stack two
        // notices with different order refs).
        var prevPending = doc.getElementById('ek-pay-pending-notice');
        if (prevPending && prevPending.parentNode) prevPending.parentNode.removeChild(prevPending);
        var div = doc.createElement('div');
        div.id = 'ek-pay-pending-notice';
        div.className = 'bg-surface-container-low rounded-xl p-4 mt-4';
        div.innerHTML = '<p><strong>Payment pending — no M-PESA push was sent.</strong></p>' +
          '<p>Order ' + esc(oid) + ' is saved on this device. Pay at the clinic or via M-PESA Till 889211, then show this reference.</p>';
        btn.parentNode.insertBefore(div, btn.nextSibling);
        toast('Payment pending — order ' + oid + ' saved. No M-PESA push was sent.', 'payments');
        break;
      }
      case 'download': {
        downloadText(btn, btn.getAttribute('data-ek-download') || 'file', ref);
        break;
      }
      case 'sync-copy': {
        var syncKind = btn.getAttribute('data-ek-sync') || '';
        var pat = syncKind === 'itax' ? [/ETR-[0-9]+-[A-Z]+/, /ETR-[A-Z0-9-]+/] : [/MOH-[A-Z0-9-]+/];
        var found = scrapeRef(pat);
        if (found) {
          copyText(found).then(function (ok) {
            toast(ok ? 'Reference copied: ' + found : 'Copy failed — the reference is ' + found, 'content_copy');
          });
        } else toast('No registry reference shown on this page to copy.', 'info');
        break;
      }
      case 'mailto-hr': {
        var subject = 'Spexlens invoice / pre-auth' + (ref ? ' — ' + ref : '');
        var body = 'Hello,%0D%0A%0D%0APlease find my Spexlens details below.%0D%0AReference: ' + enc(ref || 'not shown') +
          '%0D%0APage: ' + enc(doc.title) + '%0D%0A%0D%0A(Details prepared on this device.)';
        global.location.href = 'mailto:?subject=' + enc(subject) + '&body=' + body;
        break;
      }
      case 'share-copy':
      case 'vto-share': {
        var skuS = resolveSku(btn);
        var url = global.location.href + (skuS ? ' — Frame ' + skuS : '');
        copyText(url).then(function (ok) {
          toast(ok ? 'Link copied to clipboard.' : 'Copy failed — long-press the address bar to copy this page link.', 'share');
        });
        break;
      }
      case 'tel': global.location.href = TEL; break;
      case 'claim-save': {
        var consent = doc.getElementById('patientConsentCheckbox');
        if (consent && !consent.checked) {
          toast('Tick the patient consent checkbox first.', 'info');
          consent.focus();
          break;
        }
        var result = null;
        if (store && store.submitPreAuth) { try { result = store.submitPreAuth({}); } catch (e) { result = null; } }
        var code = (result && result.preAuthCode) || ('JUB-OPT-' + new Date().getFullYear() + '-' + Math.floor(1000 + Math.random() * 9000) + 'X');
        // WKF-1: replace the previous draft notice in place instead of
        // stacking a new one per click (two clicks used to stack two
        // drafts with different refs).
        var prevDraft = doc.getElementById('ek-claim-draft-notice');
        if (prevDraft && prevDraft.parentNode) prevDraft.parentNode.removeChild(prevDraft);
        var div2 = doc.createElement('div');
        div2.id = 'ek-claim-draft-notice';
        div2.className = 'bg-surface-container-low rounded-xl p-4 mt-4';
        div2.innerHTML = '<p><strong>Draft saved — ref ' + esc(code) + '</strong></p>' +
          '<p class="text-on-surface-variant">Not yet filed with the insurer. File it from the clinic or send it via WhatsApp.</p>';
        btn.parentNode.insertBefore(div2, btn.nextSibling);
        break;
      }
      case 'file-pick': {
        var input = doc.createElement('input');
        input.type = 'file'; input.multiple = true; input.style.display = 'none';
        input.addEventListener('change', function () {
          var names = Array.prototype.map.call(input.files, function (f) { return f.name; });
          var list = doc.createElement('div');
          list.className = 'text-sm mt-2 text-on-surface-variant';
          list.textContent = names.length ? 'Selected: ' + names.join(', ') + ' — attach these when you submit the claim.' : 'No files selected.';
          btn.parentNode.insertBefore(list, btn.nextSibling);
          toast(names.length + ' file(s) selected.', 'upload_file');
        });
        doc.body.appendChild(input);
        input.click();
        break;
      }
      case 'audit-log': {
        var ins = store ? store.state.insurance : null;
        var body = ins && ins.preAuthCode
          ? '<p><strong>Pre-auth draft ' + esc(ins.preAuthCode) + '</strong></p><p>Status: ' + esc(ins.status || 'draft') + '</p><p class="text-on-surface-variant">Saved on this device only — nothing is filed with an insurer from this site.</p>'
          : '<p>No claims saved on this device yet.</p><p class="text-on-surface-variant">Claims you save here will be listed in this view.</p>';
        modal('Claim audit log', body);
        break;
      }
      case 'reorder': nav('lens-customizer'); break;
      case 'reglaze': nav('lens-customizer'); break;
      // F05: sign-out. The actions layer owns dispatch for every
      // [data-ek-action] button (capture phase + stopPropagation), so a
      // sign-out control MUST be handled here — a click handler bound on
      // the button itself never fires. The account engine owns the demo
      // session; this case clears it, purges the PWA caches, and shows
      // the signed-out view. (Before F05 there was no sign-out control and
      // no case here, so the theme.js purge listener could never fire.)
      case 'sign-out': {
        if (global.EyeKartPWA && global.EyeKartPWA.purgeCaches) global.EyeKartPWA.purgeCaches();
        if (global.EyeKartAccount) {
          global.EyeKartAccount._setSignedIn(false);
          global.EyeKartAccount._renderSession();
        }
        toast('Signed out of the demonstration account — your saved frames, orders and prescriptions stay saved on this device', 'logout');
        break;
      }
      case 'reroute': {
        var savedAddr = '';
        try { savedAddr = global.localStorage.getItem('eyekart-delivery-address') || ''; } catch (e) { /* ignore */ }
        modal('Reroute delivery address',
          '<p>New delivery address for future orders:</p>' +
          '<input id="ek-reroute-input" type="text" class="w-full px-3 py-2 rounded bg-surface border border-border-hairline" value="' + esc(savedAddr) + '" placeholder="Estate, building, city">' +
          '<button type="button" id="ek-reroute-save" class="px-4 py-2 bg-primary text-on-primary rounded font-bold">Save address</button>' +
          '<p class="text-on-surface-variant">Saved on this device only. For orders already dispatched, call the concierge.</p>');
        var saveBtn = doc.getElementById('ek-reroute-save');
        if (saveBtn) saveBtn.addEventListener('click', function () {
          var val = doc.getElementById('ek-reroute-input').value.trim();
          try { global.localStorage.setItem('eyekart-delivery-address', val); } catch (e) { /* ignore */ }
          closeModal();
          toast(val ? 'Delivery address updated on this device for future orders.' : 'Delivery address cleared.', 'location_on');
        });
        break;
      }
      case 'apply-rx': {
        if (store && store.setPrescriptionMode) store.setPrescriptionMode('saved');
        toast('Active Rx applied — it will be used when you configure lenses.', 'verified');
        setTimeout(function () { nav('catalog'); }, 900);
        break;
      }
      case 'consult':
        global.open(WA + enc("Hi Spexlens, I'd like a tele-optometry consult with Dr. Farida."), '_blank');
        break;
      case 'print': global.print(); break;
      case 'book': nav('book-eye-test'); break;
      case 'pd-mode': {
        var pdMode = btn.getAttribute('data-ek-pd') || 'single';
        try { global.localStorage.setItem('eyekart-pd-mode', pdMode); } catch (e) { /* ignore */ }
        $$('[data-ek-action="pd-mode"]').forEach(function (b) {
          var on = b === btn;
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
          if (on) b.classList.add('bg-primary', 'text-on-primary'); else b.classList.remove('bg-primary', 'text-on-primary');
        });
        var pdInputs = $$('input[id*="pd" i], input[name*="pd" i], input[placeholder*="pd" i]');
        pdInputs.forEach(function (inp, idx) {
          if (pdMode === 'single' && idx > 0) inp.style.display = 'none';
          else inp.style.display = '';
        });
        toast(pdMode === 'single' ? 'Single PD mode.' : 'Dual (monocular) PD mode.', 'straighten');
        break;
      }
      case 'form-reset': {
        var formR = btn.closest('form');
        if (formR) formR.reset();
        toast('Form cleared.', 'restart_alt');
        break;
      }
      case 'save-config': {
        var formS = btn.closest('form') || doc;
        var cfg = {};
        $$('input, select, textarea', formS).forEach(function (el) {
          var key = el.name || el.id || el.placeholder || '';
          if (key && el.value !== undefined) cfg[key] = el.value;
        });
        if (store) store.setLensConfig(cfg);
        toast('Configuration saved on this device.', 'bookmark');
        break;
      }
      case 'rx-help': {
        modal('How to read an Rx',
          '<p><strong>SPH (sphere):</strong> the main lens power. Minus (−) corrects short-sightedness, plus (+) corrects long-sightedness.</p>' +
          '<p><strong>CYL (cylinder):</strong> the power that corrects astigmatism. If it is 0.00, there is no astigmatism correction.</p>' +
          '<p><strong>AXIS:</strong> the angle (0–180°) at which the CYL power sits.</p>' +
          '<p><strong>ADD:</strong> the extra power for near vision, used in bifocal and progressive lenses.</p>' +
          '<p><strong>PD (pupillary distance):</strong> the distance between your pupils in millimetres. It centres the lenses in front of your eyes.</p>' +
          '<p class="text-on-surface-variant">If any value on your prescription is unclear, ask the clinic before ordering — do not guess it.</p>');
        break;
      }
      case 'scroll-tray': {
        // The chevrons may name their tray explicitly (data-ek-tray): on the
        // split-AB page they sit in the header ABOVE the tray, so the tray
        // is a sibling, never an ancestor, and the ancestor walk below can
        // never reach it. Fall back to the ancestor walk for pages whose
        // chevrons sit inside a scrollable container.
        var trayId = btn.getAttribute('data-ek-tray');
        var target = trayId ? doc.getElementById(trayId) : null;
        if (!target) {
          var node = btn;
          for (var i = 0; i < 6 && node; i++) {
            node = node.parentElement;
            if (node && node.scrollWidth > node.clientWidth + 10) { target = node; break; }
          }
        }
        if (target) {
          var dir = btn.getAttribute('data-ek-dir') === 'prev' ? -1 : 1;
          // Honest ends — but only when the page reports real layout
          // metrics (scrollWidth 0 means no layout, e.g. jsdom: assume
          // scrollable and just scroll).
          var atStart = target.scrollLeft <= 0;
          var atEnd = target.scrollLeft >= target.scrollWidth - target.clientWidth - 10;
          if (target.scrollWidth > 0 && ((dir < 0 && atStart) || (dir > 0 && atEnd))) {
            toast(dir < 0 ? "You're at the start of the tray." : "You're at the end of the tray.", 'info');
          } else {
            target.scrollBy({ left: dir * 320, behavior: 'smooth' });
          }
        } else toast('Nothing more to scroll here.', 'info');
        break;
      }
      case 'tray-swap': swapFrameB(btn); break;
      case 'swap-b': {
        if (!catalog) { toast('Catalog is unavailable on this page.', 'info'); break; }
        var all = catalog.getAll ? catalog.getAll() : [];
        if (!all.length) { toast('Catalog is empty.', 'info'); break; }
        var cur = (store && store.getSelectedSku()) || all[0].sku;
        var idx = all.findIndex(function (f) { return f.sku === cur; });
        var next = all[(idx + 1) % all.length];
        var vB = viewerBox();
        if (vB && next.gallery && next.gallery[0]) {
          vB.imgB.src = next.gallery[0];
          vB.imgB.alt = 'Frame B — ' + next.name;
          toast('Frame B is now ' + next.name + '.', 'swap_horiz');
        } else {
          nav('product-details', 'sku=' + enc(next.sku));
        }
        break;
      }
      case 'homebox': {
        var keys = resolveSkuList(btn);
        if (!keys.length) {
          var sel = store ? store.getSelectedSku() : null;
          if (sel) keys = [sel];
        }
        if (!keys.length) { toast("Couldn't identify these frames — open them from the catalog first.", 'info'); break; }
        var res = addToBox(keys);
        updateBoxLabel(btn, res.box);
        toast(res.added ? 'Trial shortlist: ' + res.box.length + '/4.' : 'Already in your trial shortlist (' + res.box.length + '/4).', 'inventory_2');
        break;
      }
      case 'vto-back': nav('virtual-try-on'); break;
      case 'pose-lock': {
        poseLocked = !poseLocked;
        try { global.localStorage.setItem('eyekart-pose-lock', poseLocked ? '1' : '0'); } catch (e) { /* ignore */ }
        for (var n = 0; n < btn.childNodes.length; n++) {
          var tn = btn.childNodes[n];
          if (tn.nodeType === 3) {
            if (tn.textContent.indexOf('Locked') !== -1) tn.textContent = tn.textContent.replace('Locked', 'Free');
            else if (tn.textContent.indexOf('Free') !== -1) tn.textContent = tn.textContent.replace('Free', 'Locked');
          }
        }
        if (poseLocked) { btn.classList.add('bg-primary', 'text-on-primary'); btn.classList.remove('bg-surface-container-highest', 'text-on-surface'); }
        else { btn.classList.remove('bg-primary', 'text-on-primary'); btn.classList.add('bg-surface-container-highest', 'text-on-surface'); }
        $$('[data-ek-mode-slider]').forEach(function (s) { s.disabled = poseLocked; });
        toast(poseLocked ? 'Pose lock on — comparison sliders paused.' : 'Pose lock off — sliders live again.', 'lock');
        break;
      }
      case 'light-menu': {
        var menuId = 'ek-light-menu';
        var existing = doc.getElementById(menuId);
        if (existing) { existing.parentNode.removeChild(existing); break; }
        var menu = doc.createElement('div');
        menu.id = menuId;
        menu.className = 'bg-optical-white text-on-surface rounded-xl shadow-xl border border-outline-variant/30 py-2 z-[10000]';
        menu.style.cssText = 'position:fixed;min-width:220px;';
        var r = btn.getBoundingClientRect();
        menu.style.left = Math.max(8, Math.min(global.innerWidth - 240, r.left)) + 'px';
        menu.style.top = (r.bottom + 6) + 'px';
        menu.innerHTML = '<button type="button" class="block w-full text-left px-4 py-2 hover:bg-surface-container-low" data-light="">Equatorial Daylight (5600K)</button>' +
          '<button type="button" class="block w-full text-left px-4 py-2 hover:bg-surface-container-low" data-light="sepia(0.45) saturate(1.2) brightness(0.95)">Atelier Amber (3000K)</button>' +
          '<button type="button" class="block w-full text-left px-4 py-2 hover:bg-surface-container-low" data-light="brightness(1.15) saturate(1.1)">Savannah Sun (5500K)</button>';
        menu.addEventListener('click', function (e) {
          var item = e.target.closest('[data-light]');
          if (!item) return;
          viewerImages().forEach(function (img) { img.style.filter = item.getAttribute('data-light'); });
          if (menu.parentNode) menu.parentNode.removeChild(menu);
          toast('Studio lighting updated.', 'light_mode');
        });
        doc.body.appendChild(menu);
        break;
      }
      case 'retake': {
        var pdEl = doc.getElementById('displayPdTotal');
        if (pdEl) pdEl.textContent = '—';
        var cap = doc.querySelector('[id*="capture" i], [id*="camera" i], [id*="start" i]');
        if (cap) cap.focus();
        toast('Ready to measure again — position your face in the guide.', 'refresh');
        break;
      }
      case 'configurator': {
        var skuF = resolveSku(btn);
        nav('lens-customizer', skuF ? 'sku=' + enc(skuF) : '');
        break;
      }
      case 'wa-track': {
        var oref = ref || scrapeRef([/EK-[A-Z0-9-]+/]) || 'your order';
        global.open(WA + enc('Hi Spexlens, tracking order ' + oref + '.'), '_blank');
        break;
      }
      default:
        break;
    }
  }

  /* ---------------- delegation + init ---------------- */

  doc.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var btn = t.closest('[data-ek-action]');
    if (!btn) return;
    // F06: a FORM carrying data-ek-action (the homepage/spatial booking
    // forms) must NOT be treated as an action button. closest() from
    // the submit button — or from any input inside the form — finds the
    // form itself, and the preventDefault() below then swallowed the
    // click, so the form never submitted in a real browser (the submit
    // listener never fired and no request was ever saved from those
    // forms). Buttons with their own data-ek-action still resolve to
    // themselves (closest starts at the target), so this only lets
    // form-owned clicks through to the submit listener.
    if (btn.tagName === 'FORM') return;
    e.preventDefault();
    e.stopPropagation();
    handleAction(btn);
  }, true);

  doc.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || !form.getAttribute || form.getAttribute('data-ek-action') !== 'booking-form') return;
    e.preventDefault();
    e.stopPropagation();
    // QA2 — refuse offline BEFORE any validation or save (same guard as
    // the 'booking-confirm' case above): no request is created, no ref is
    // issued, the form stays visible and the dossier keeps "Ref issued on
    // submit". Fallback from navigator.onLine directly if the store
    // guard failed to load.
    var aptGuard2 = global.EyeKartAppointmentGuard;
    if (aptGuard2) { if (!aptGuard2()) return; }
    else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      toast("You're offline — your eye-test request was not saved. Reconnect and submit again — no reference was issued.", 'wifi_off');
      return;
    }
    if (!validateBooking(form)) return;
    var data = gatherBooking(form);
    var apt = store && store.bookAppointment ? store.bookAppointment(data) : null;
    var conf = bookingConfirmation(data, apt);
    // QA2: null means the submission was refused offline — show nothing
    // and leave the form visible for a retry once back online.
    if (!conf) return;
    var div = doc.createElement('div');
    div.className = 'bg-surface-container-low rounded-xl p-4 mt-4';
    div.innerHTML = conf.html;
    form.parentNode.insertBefore(div, form.nextSibling);
    var refEl2 = doc.getElementById('dossier-ref');
    if (refEl2) refEl2.textContent = conf.ref;
    form.style.display = 'none';
    if (!apt) toast('Exam request saved (' + conf.ref + ') — the clinic confirms by phone.', 'event_available');
  }, true);

  // Filter changes reset pagination to page 1 (runtime filters run first:
  // they are bound on the controls themselves, this listener is on document).
  // F03: reset STATE only — do not slice. A filter change shows the full
  // filtered set; pagination slices only on an explicit page-button click
  // (that is the behaviour the F02 suite verifies).
  function resetPage() {
    if (!catalogCards().length) return;
    resetPageState();
  }
  doc.addEventListener('change', function (e) {
    if (e.target && (e.target.tagName === 'SELECT' || e.target.type === 'checkbox' || e.target.type === 'range')) resetPage();
  });
  doc.addEventListener('input', function (e) {
    if (e.target && (e.target.tagName === 'SELECT' || e.target.type === 'checkbox' || e.target.type === 'range')) resetPage();
  });

  // Init: wishlist icon sync, saved clinic label, catalog view restore.
  // Page 1 at first paint: the prev chevron starts disabled. applyPage()
  // owns this state afterwards, but it must NOT run on load — it would
  // hide cards 7–12 and change the initial view. The one exception is an
  // explicit ?page=N deep link (F03 URL sync): the runtime applies it at
  // the end of its catalog bootstrap, after the first filter pass, so
  // there is nothing to apply here.
  $$('[data-ek-action="page"][data-ek-page="prev"]').forEach(function (b) { b.disabled = true; });
  $$('[data-ek-action="wishlist"]').forEach(syncHeart);
  var clinic = savedClinic();
  if (clinic) {
    $$('[data-ek-action="location"]').forEach(function (b) {
      for (var i = 0; i < b.childNodes.length; i++) {
        if (b.childNodes[i].nodeType === 3 && b.childNodes[i].textContent.trim()) {
          b.childNodes[i].textContent = clinic + ' ';
          break;
        }
      }
    });
  }
  try {
    var savedView = global.localStorage.getItem('eyekart-catalog-view');
    var grid0 = catalogGrid();
    if (savedView && grid0) {
      if (savedView === 'editorial') setGridClasses(grid0, ['grid', 'grid-cols-1', 'lg:grid-cols-2', 'gap-10']);
      else setGridClasses(grid0, ['grid', 'grid-cols-1', 'md:grid-cols-2', 'xl:grid-cols-3', 'gap-6']);
    }
  } catch (e) { /* ignore */ }

})(typeof window !== 'undefined' ? window : this);
