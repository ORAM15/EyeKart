/**
 * EyeKart M-PESA Express & Courier Telemetry Service (DEMO / SIMULATION)
 * Simulates Safaricom STK Push, 1:42 countdown timer, receipt issuance, and motorbike courier tracking.
 * Conforms to Protocol v1.1, Phase 5.0 Core Commerce & Order Lifecycle (Strictly DEMO / SIMULATION).
 */
(function (global) {
  'use strict';

  class MPESAService {
    constructor() {
      this.isEditingPhone = false;
      this.countdownSeconds = 102;
      this.timerInterval = null;
      this.telemetryInterval = null;
      this.isDemoSimulation = true;
      this.paymentState = 'NOT_STARTED'; // NOT_STARTED, INITIATED, PENDING, SUCCESS, FAILED, CANCELLED, EXPIRED
      this.isProcessing = false;
      this.simulateFailure = false; // Test flag for payment rejection verification
      this.autoNavigate = true; // Set to false during tests to verify in-situ order snapshot
      this.lastCreatedOrder = null;
    }

    init() {
      console.info('[EyeKart MPESA] Initializing M-PESA Service (Classified: DEMO / SIMULATION)...');
      const DOM = (global.EyeKartDOMMap && global.EyeKartDOMMap.checkout) || {};

      this._bindDesktopCheckout(DOM);
      this._bindMobileStkPush();
      this._bindCourierTelemetry();
      this._bindKraInvoice();
      this._bindInsurancePreAuth();
      this._bindAlternativePayments();
      this.syncConfirmationOrderDetails();

      // Subscribe to reactive cart updates
      if (global.EyeKartStore) {
        global.EyeKartStore.subscribe('cart', () => {
          this._syncOrderSummary();
          this._syncMobileOrderSummary();
        });
        global.EyeKartStore.subscribe('orders', () => {
          this.syncConfirmationOrderDetails();
          // AUD-1-P0-01: an order landing (e.g. the post-payment navigate
          // to this page) must re-render the dossier from the real order.
          this._syncMobileOrderSummary();
        });
      }
    }

    getPaymentState() {
      return this.paymentState;
    }

    setPaymentState(state) {
      this.paymentState = state;
      console.info(`[EyeKart MPESA] State transition: -> ${state}`);
    }

    // --- Desktop Checkout Flow ---
    _bindDesktopCheckout(dom) {
      const editBtn = document.querySelector(dom.toggleEditBtn || '#toggle-edit-btn');
      const phoneInput = document.querySelector(dom.mpesaNumber || '#mpesa-number');
      const triggerBtn = document.querySelector(dom.triggerStkBtn || '#trigger-stk-button');

      if (editBtn && phoneInput && !editBtn.__eyekart_bound) {
        editBtn.__eyekart_bound = true;
        editBtn.addEventListener('click', (e) => {
          e.preventDefault();
          this.isEditingPhone = !this.isEditingPhone;
          if (this.isEditingPhone) {
            phoneInput.removeAttribute('readonly');
            phoneInput.focus();
            phoneInput.select();
            editBtn.innerHTML = '<span class="material-symbols-outlined text-[14px]">check</span> Save Number';
          } else {
            phoneInput.setAttribute('readonly', 'true');
            editBtn.innerHTML = '<span class="material-symbols-outlined text-[14px]">edit</span> Change Number';
          }
        });
      }

      if (triggerBtn && !triggerBtn.__eyekart_bound) {
        triggerBtn.__eyekart_bound = true;
        triggerBtn.addEventListener('click', (e) => {
          e.preventDefault();
          const phone = phoneInput ? phoneInput.value.trim() : '+254 712 345 678';
          this.triggerStkPush(phone);
        });
      }

      // B3: bag edit controls (quantity -/+, remove) — delegated from the
      // item list so re-renders keep working. Bound once; the list only
      // exists on the desktop checkout page. Minus clamps at 1 in the
      // store (updateCartQty); Remove is the removal path.
      const bagList = document.getElementById('desktopBagItems');
      if (bagList && !bagList.__eyekart_bag_bound) {
        bagList.__eyekart_bag_bound = true;
        bagList.addEventListener('click', (e) => {
          if (!global.EyeKartStore) return;
          const qtyBtn = e.target.closest('[data-ek-bag-qty]');
          const rmBtn = e.target.closest('[data-ek-bag-remove]');
          if (qtyBtn) {
            e.preventDefault();
            global.EyeKartStore.updateCartQty(qtyBtn.getAttribute('data-ek-bag-id'), Number(qtyBtn.getAttribute('data-ek-bag-qty')) || 0);
          } else if (rmBtn) {
            e.preventDefault();
            global.EyeKartStore.removeCartItem(rmBtn.getAttribute('data-ek-bag-remove'));
          }
        });
      }

      // Sync Order Summary from Cart
      this._syncOrderSummary();
    }

    _syncOrderSummary() {
      if (!global.EyeKartStore) return;
      const cart = global.EyeKartStore.state.cart;
      const items = cart && Array.isArray(cart.items) ? cart.items : [];
      // B3/B7: the desktop checkout page owns the bag ledger (its card
      // carries id="desktopSummaryCard"). Every other M-PESA page keeps
      // the legacy sync below, untouched.
      const onDesktopCheckout = !!document.getElementById('desktopSummaryCard');
      if (items.length === 0) {
        // Old behaviour everywhere else: nothing to sync from an empty bag.
        if (!onDesktopCheckout) return;
        this._syncDesktopEmptyBag();
        return;
      }
      if (onDesktopCheckout) {
        this._syncDesktopBag(items, cart);
        return;
      }
      this._syncLegacyOrderSummary(cart);
    }

    // B7: empty bag on the desktop checkout — no phantom order. Hide the
    // ledger, show the honest empty state, zero every amount the page
    // displays, and disable "Save pending order": placeOrder() snapshots
    // the selected SKU when the bag is empty, so an enabled button would
    // mint a phantom EK-902 order out of an empty bag. (Mirror of
    // _syncMobileOrderSummary's empty branch.)
    _syncDesktopEmptyBag() {
      const fmt = (n) => global.CatalogService ? global.CatalogService.formatPriceKSh(n) : `KSh ${Number(n).toLocaleString('en-KE')}`;
      const show = (el, on) => { if (el) el.style.display = on ? '' : 'none'; };
      show(document.getElementById('desktopSummaryCard'), false);
      show(document.getElementById('desktopEmptyBag'), true);
      const listEl = document.getElementById('desktopBagItems');
      if (listEl) listEl.innerHTML = '';
      const triggerBtn = document.getElementById('trigger-stk-button');
      if (triggerBtn) {
        triggerBtn.disabled = true;
        triggerBtn.classList.add('opacity-50', 'cursor-not-allowed');
      }
      const buttonLabel = document.getElementById('button-label');
      if (buttonLabel && this.paymentState === 'NOT_STARTED') {
        buttonLabel.textContent = 'Save pending order — pay at clinic / Till 889211';
      }
      const promptEl = document.getElementById('stk-prompt-text');
      if (promptEl) {
        promptEl.textContent = 'Demo checkout — no payment is requested. Your bag is empty — add a frame to see the amount here, then pay Spexlens (EYE KART HEALTHCARE LIMITED) via M-PESA Till 889211 at the clinic.';
      }
      const authAmountEls = document.querySelectorAll('[class*="col-span-7"] .font-data-metric, .auth-amount-val');
      authAmountEls.forEach(el => { if (!el.matches('input')) el.textContent = fmt(0); });
      // Zero the ledger totals too (the card is hidden, but
      // triggerStkPush() falls back to reading the displayed total).
      const totalEls = document.querySelectorAll('[class*="col-span-5"] .font-display-lg, .checkout-total-amount, [data-checkout-total]');
      totalEls.forEach(el => { el.textContent = fmt(0); });
      const subtotalEls = Array.from(document.querySelectorAll('[class*="col-span-5"] span')).filter(el =>
        el.previousElementSibling && el.previousElementSibling.textContent.includes('Subtotal')
      );
      subtotalEls.forEach(el => { el.textContent = fmt(0); });
      const vatEls = Array.from(document.querySelectorAll('[class*="col-span-5"] span')).filter(el =>
        el.textContent && (el.textContent.includes('VAT') || el.textContent.includes('KRA ETR Compliant'))
      );
      vatEls.forEach(el => { el.textContent = 'Inclusive of 16% VAT (KRA ETR Compliant)'; });
    }

    // B3/B7: non-empty bag on the desktop checkout — render EVERY bag item
    // with its real price, quantity -/+ and remove, and the correct cart
    // totals. (The old code showed only the most recent item, and the
    // static prices whenever the bag was empty.)
    _syncDesktopBag(items, cart) {
      const fmt = (n) => global.CatalogService ? global.CatalogService.formatPriceKSh(n) : `KSh ${Number(n).toLocaleString('en-KE')}`;
      const show = (el, on) => { if (el) el.style.display = on ? '' : 'none'; };
      show(document.getElementById('desktopSummaryCard'), true);
      show(document.getElementById('desktopEmptyBag'), false);
      const triggerBtn = document.getElementById('trigger-stk-button');
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.classList.remove('opacity-50', 'cursor-not-allowed');
      }

      const listEl = document.getElementById('desktopBagItems');
      if (listEl) this._renderDesktopBagItems(listEl, items, fmt);

      const primaryItem = items[items.length - 1]; // Most recent item

      // Lens breakdown row — scoped to the breakdown list so the item
      // rows above (which also name lenses) are never picked up.
      const breakdown = document.getElementById('desktopBreakdownList') || document.querySelector('[class*="col-span-5"]');
      const lensTitleEl = breakdown ? Array.from(breakdown.querySelectorAll('span')).find(el =>
        el.textContent && (el.textContent.includes('Index') || el.textContent.includes('Vision') || el.textContent.includes('Aspheric') || el.textContent.includes('Lenses'))
      ) : null;
      if (primaryItem.lensConfig) {
        if (lensTitleEl) {
          lensTitleEl.textContent = `${primaryItem.lensConfig.lensType || 'Precision Lenses'} (Index ${primaryItem.lensConfig.index || '1.67'})`;
        }
        const lensRow = lensTitleEl ? (lensTitleEl.closest('.flex.items-start.justify-between') || lensTitleEl.parentElement?.parentElement) : null;
        const lensPriceEl = lensRow ? lensRow.querySelector('.font-label-md') : null;
        if (lensPriceEl && primaryItem.lensConfig.lensPrice !== undefined) {
          lensPriceEl.textContent = fmt(primaryItem.lensConfig.lensPrice);
        }
      } else {
        if (lensTitleEl) {
          lensTitleEl.textContent = `Standard Demo Lenses (Non-Prescription)`;
        }
        const lensRow = lensTitleEl ? (lensTitleEl.closest('.flex.items-start.justify-between') || lensTitleEl.parentElement?.parentElement) : null;
        const lensPriceEl = lensRow ? lensRow.querySelector('.font-label-md') : null;
        if (lensPriceEl) {
          lensPriceEl.textContent = `KSh 0 (Included)`;
        }
      }

      // Subtotal & Total — from the cart, never from the page.
      const subtotalEls = Array.from(document.querySelectorAll('[class*="col-span-5"] span')).filter(el =>
        el.previousElementSibling && el.previousElementSibling.textContent.includes('Subtotal')
      );
      subtotalEls.forEach(el => { el.textContent = fmt(cart.subtotal); });

      const totalEls = document.querySelectorAll('[class*="col-span-5"] .font-display-lg, .checkout-total-amount, [data-checkout-total]');
      totalEls.forEach(el => { el.textContent = fmt(cart.total); });

      // VAT component display for transparency (VAT-inclusive pricing)
      const vatFormatted = fmt(cart.vat);
      const vatEls = Array.from(document.querySelectorAll('[class*="col-span-5"] span')).filter(el =>
        el.textContent && (el.textContent.includes('VAT') || el.textContent.includes('KRA ETR Compliant'))
      );
      vatEls.forEach(el => {
        el.textContent = `VAT included (16%): ${vatFormatted} (KRA ETR Compliant)`;
      });

      // Left Column Authorization Amount
      const authAmountEls = document.querySelectorAll('[class*="col-span-7"] .font-data-metric, .auth-amount-val');
      authAmountEls.forEach(el => {
        if (!el.matches('input')) {
          el.textContent = fmt(cart.total);
        }
      });

      // Button Label with dynamic total
      const buttonLabel = document.getElementById('button-label');
      if (buttonLabel && this.paymentState === 'NOT_STARTED') {
        buttonLabel.textContent = `Save pending order — pay at clinic / Till 889211 (${fmt(cart.total)})`;
      }

      // SIM Toolkit alert text with the real order total
      const promptEl = document.getElementById('stk-prompt-text');
      if (promptEl) {
        promptEl.innerHTML = 'Demo checkout — no payment is requested. To pay <span class="text-mpesa-green font-bold">' + fmt(cart.total) + '</span> to Spexlens (EYE KART HEALTHCARE LIMITED), use M-PESA Till 889211 at the clinic.';
      }
    }

    // B3: one row per bag item — thumb, name (SKU), variant + lens, a
    // quantity stepper (-/+, 44px targets) and a Remove button. Clicks are
    // delegated from the container (bound once in _bindDesktopCheckout),
    // so re-renders never drop the bindings. Prices are the store's real
    // per-item totals (frame + fitted lenses) times quantity.
    _renderDesktopBagItems(listEl, items, fmt) {
      const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
      const rows = items.map((it) => {
        const frameData = global.CatalogService ? global.CatalogService.getBySku(it.sku) : null;
        const img = (it.productSnapshot && it.productSnapshot.image) || (frameData && frameData.gallery && frameData.gallery[0]) || '';
        const qty = it.qty || 1;
        const lineTotal = (it.totalPrice || it.framePrice || 0) * qty;
        const lensShort = it.lensConfig && it.lensConfig.lensType
          ? esc(it.lensConfig.lensType) + ' lenses'
          : 'Standard demo lenses';
        const thumb = img
          ? '<img class="w-full h-full object-cover" alt="' + esc(it.name) + ' (' + esc(it.sku) + ') frame" src="' + esc(img) + '"/>'
          : '<span class="material-symbols-outlined text-[28px] text-on-surface-variant">shopping_bag</span>';
        return '<div class="flex items-center gap-space-md p-space-sm bg-surface-cream rounded" data-ek-bag-item="' + esc(it.id) + '">' +
          '<div class="w-24 h-20 bg-optical-white rounded overflow-hidden flex items-center justify-center shrink-0 shadow-inner">' + thumb + '</div>' +
          '<div class="flex flex-col min-w-0 flex-1">' +
          '<h3 class="font-title-md text-title-md text-primary truncate">' + esc(it.name) + ' (' + esc(it.sku) + ')</h3>' +
          '<p class="font-body-sm text-[11px] text-on-surface-variant">' + esc(it.variant || 'Standard') + ' &bull; ' + lensShort + '</p>' +
          '<div class="flex items-center justify-between mt-1 gap-2 flex-wrap">' +
          '<div class="flex items-center gap-1" role="group" aria-label="Quantity for ' + esc(it.name) + '">' +
          '<button type="button" class="w-11 h-11 rounded border border-outline-variant bg-optical-white text-primary font-bold flex items-center justify-center shrink-0" data-ek-bag-qty="-1" data-ek-bag-id="' + esc(it.id) + '" aria-label="Decrease quantity of ' + esc(it.name) + '">&minus;</button>' +
          '<span class="min-w-8 text-center font-label-md text-label-md text-primary" aria-live="polite">' + qty + '</span>' +
          '<button type="button" class="w-11 h-11 rounded border border-outline-variant bg-optical-white text-primary font-bold flex items-center justify-center shrink-0" data-ek-bag-qty="1" data-ek-bag-id="' + esc(it.id) + '" aria-label="Increase quantity of ' + esc(it.name) + '">+</button>' +
          '</div>' +
          '<span class="font-label-md text-label-md text-primary whitespace-nowrap ml-auto">' + fmt(lineTotal) + '</span>' +
          '</div>' +
          '<button type="button" class="self-start font-label-sm text-label-sm text-error underline underline-offset-2" data-ek-bag-remove="' + esc(it.id) + '" aria-label="Remove ' + esc(it.name) + ' from bag">Remove</button>' +
          '</div></div>';
      }).join('');
      listEl.innerHTML = rows;
    }

    // Pre-B3/B7 desktop sync, kept verbatim for the OTHER M-PESA pages
    // (order confirmation, courier dispatch, KRA invoice, insurance):
    // their col-span-5 ledgers are synced from the cart the same way they
    // always were — this method is no longer called on the desktop
    // checkout page itself.
    _syncLegacyOrderSummary(cart) {

      const primaryItem = cart.items[cart.items.length - 1]; // Most recent item
      const frameData = global.CatalogService?.getBySku(primaryItem.sku);

      // 1. Update Preview Image
      const previewImg = document.querySelector('[class*="col-span-5"] img');
      if (previewImg && frameData && frameData.gallery && frameData.gallery[0]) {
        previewImg.src = frameData.gallery[0];
      }

      // 2. Update Frame Title & SKU & Variant
      const titleEl = document.querySelector('[class*="col-span-5"] h4');
      if (titleEl) {
        const variantSuffix = primaryItem.variant && primaryItem.variant !== 'Standard' ? ` • ${primaryItem.variant}` : '';
        titleEl.textContent = `${primaryItem.name} (${primaryItem.sku})${variantSuffix}`;
      }

      // 3. Update Frame Price
      const framePriceLine = Array.from(document.querySelectorAll('[class*="col-span-5"] span')).find(el => 
        el.textContent.includes('KSh 18,500') || (el.previousElementSibling && el.previousElementSibling.textContent.includes('Frame Silhouette'))
      );
      if (framePriceLine) {
        framePriceLine.textContent = global.CatalogService ? global.CatalogService.formatPriceKSh(primaryItem.framePrice) : `KSh ${Number(primaryItem.framePrice).toLocaleString('en-KE')}`;
      }

      // 4. Update Lens Config Title & Price
      const rightCol = document.querySelector('[class*="col-span-5"]');
      const lensTitleEl = rightCol ? Array.from(rightCol.querySelectorAll('span')).find(el => 
        el.textContent && (el.textContent.includes('Index') || el.textContent.includes('Vision') || el.textContent.includes('Aspheric') || el.textContent.includes('Lenses'))
      ) : null;
      if (primaryItem.lensConfig) {
        if (lensTitleEl) {
          lensTitleEl.textContent = `${primaryItem.lensConfig.lensType || 'Precision Lenses'} (Index ${primaryItem.lensConfig.index || '1.67'})`;
        }
        const lensRow = lensTitleEl ? (lensTitleEl.closest('.flex.items-start.justify-between') || lensTitleEl.parentElement?.parentElement) : null;
        const lensPriceEl = lensRow ? lensRow.querySelector('.font-label-md') : null;
        if (lensPriceEl && primaryItem.lensConfig.lensPrice !== undefined) {
          lensPriceEl.textContent = global.CatalogService ? global.CatalogService.formatPriceKSh(primaryItem.lensConfig.lensPrice) : `KSh ${Number(primaryItem.lensConfig.lensPrice).toLocaleString('en-KE')}`;
        }
      } else {
        if (lensTitleEl) {
          lensTitleEl.textContent = `Standard Demo Lenses (Non-Prescription)`;
        }
        const lensRow = lensTitleEl ? (lensTitleEl.closest('.flex.items-start.justify-between') || lensTitleEl.parentElement?.parentElement) : null;
        const lensPriceEl = lensRow ? lensRow.querySelector('.font-label-md') : null;
        if (lensPriceEl) {
          lensPriceEl.textContent = `KSh 0 (Included)`;
        }
      }

      // 5. Update Subtotal & Total
      const subtotalEls = Array.from(document.querySelectorAll('[class*="col-span-5"] span')).filter(el => 
        el.textContent.includes('KSh 26,700') || (el.previousElementSibling && el.previousElementSibling.textContent.includes('Subtotal'))
      );
      subtotalEls.forEach(el => {
        el.textContent = global.CatalogService ? global.CatalogService.formatPriceKSh(cart.subtotal) : `KSh ${Number(cart.subtotal).toLocaleString('en-KE')}`;
      });

      const totalEls = document.querySelectorAll('[class*="col-span-5"] .font-display-lg, .checkout-total-amount, [data-checkout-total]');
      totalEls.forEach(el => {
        el.textContent = global.CatalogService ? global.CatalogService.formatPriceKSh(cart.total) : `KSh ${Number(cart.total).toLocaleString('en-KE')}`;
      });

      // Update VAT component display for transparency (VAT-inclusive pricing)
      const vatFormatted = global.CatalogService ? global.CatalogService.formatPriceKSh(cart.vat) : `KSh ${Number(cart.vat).toLocaleString('en-KE')}`;
      const vatEls = Array.from(document.querySelectorAll('[class*="col-span-5"] span')).filter(el =>
        el.textContent && (el.textContent.includes('VAT') || el.textContent.includes('KRA ETR Compliant'))
      );
      vatEls.forEach(el => {
        el.textContent = `VAT included (16%): ${vatFormatted} (KRA ETR Compliant)`;
      });

      // Update Left Column Authorization Amount
      const authAmountEls = document.querySelectorAll('[class*="col-span-7"] .font-data-metric, .auth-amount-val');
      authAmountEls.forEach(el => {
        if (!el.matches('input')) {
          el.textContent = global.CatalogService ? global.CatalogService.formatPriceKSh(cart.total) : `KSh ${Number(cart.total).toLocaleString('en-KE')}`;
        }
      });

      // 6. Update Button Label with dynamic total
      const buttonLabel = document.getElementById('button-label');
      if (buttonLabel && this.paymentState === 'NOT_STARTED') {
        const totalStr = global.CatalogService ? global.CatalogService.formatPriceKSh(cart.total) : `KSh ${Number(cart.total).toLocaleString('en-KE')}`;
        buttonLabel.textContent = `Save pending order — pay at clinic / Till 889211 (${totalStr})`;
      }

      // 7. Update the SIM Toolkit alert text with the real order total and
      // honest demo wording — it used to keep the stale KSh 23,200 even
      // after the ledger was rewritten to the cart total.
      const promptEl = document.getElementById('stk-prompt-text');
      if (promptEl) {
        const totalStr = global.CatalogService ? global.CatalogService.formatPriceKSh(cart.total) : `KSh ${Number(cart.total).toLocaleString('en-KE')}`;
        promptEl.innerHTML = 'Demo checkout — no payment is requested. To pay <span class="text-mpesa-green font-bold">' + totalStr + '</span> to Spexlens (EYE KART HEALTHCARE LIMITED), use M-PESA Till 889211 at the clinic.';
      }
    }

    // --- Mobile Checkout Sync ---
    // AUD-1-P0-01: the mobile checkout page has no col-span-5 ledger, so
    // the desktop _syncOrderSummary never touches it. This syncs the WHOLE
    // order dossier from the same source of truth the desktop uses — the
    // bag — instead of the static EK-902 text baked into the HTML. The old
    // version only synced the totals, so with EK-804 in the bag the page
    // showed the right KSh 13,800 next to the wrong frame ("EK-902 Kibera
    // Titanium", ref #EK-78420-NB) and, with an empty bag, the full EK-902
    // dossier at KSh 18,500.
    //
    // Source, in order:
    //   1. The bag (non-empty): primary item = most recent, as desktop.
    //   2. The latest real order (bag empty because the order was just
    //      placed — this page is the post-payment landing for narrow
    //      screens, see _completePaymentDemo): its primary item, total
    //      and real orderId as the ref.
    //   3. Neither: an honest empty state — no frame, no price, no ref —
    //      and the "Save pending order" buttons disabled, because
    //      placeOrder() snapshots the selected SKU (EK-902) when the bag
    //      is empty, so an enabled button would mint a phantom EK-902
    //      order out of an empty bag. The buttons are likewise disabled
    //      in case 2: the order already exists, re-saving would duplicate
    //      it. The QA6 backend section is untouched — its own quote flow
    //      already refuses an empty bag.
    // The ref is never invented: before any order exists no ref is shown
    // at all (the desktop checkout shows none either); the manual-paybill
    // account code follows the same rule.
    _syncMobileOrderSummary() {
      if (!global.EyeKartStore) return;
      const fmt = (n) => global.CatalogService ? global.CatalogService.formatPriceKSh(n) : `KSh ${Number(n).toLocaleString('en-KE')}`;
      const cart = global.EyeKartStore.state.cart;
      const items = cart && Array.isArray(cart.items) ? cart.items : [];
      const order = global.EyeKartStore.state.orders && global.EyeKartStore.state.orders[0];
      // Ids exist only on the mobile checkout page; every lookup is
      // guarded so this stays a no-op on the desktop/other pages.
      const $ = (id) => document.getElementById(id);
      const totalEl = $('mobileCheckoutTotal');
      const stkEl = $('mobileStkAmount');
      const refEl = $('mobileOrderRef');
      const titleEl = $('mobileFrameTitle');
      const variantEl = $('mobileFrameVariant');
      const thumbEl = $('mobileFrameThumb');
      const lineItemEl = $('mobileFrameLineItem');
      const lensLabelEl = $('mobileLensLabel');
      const frameEl = $('mobileFramePrice');
      const lensEl = $('mobileLensPrice');
      const headerEl = $('mobileDossierHeader');
      const cardEl = $('mobileSummaryCard');
      const emptyEl = $('mobileEmptyBag');
      const accountEl = $('mobilePaybillAccount');
      const payBtns = Array.from(document.querySelectorAll('[data-ek-action="pay-pending"]'));
      // The pay buttons exist on the desktop checkout too — only ever
      // enable/disable them on the mobile page this sync owns, so the
      // desktop flow is untouched.
      const onMobileCheckout = !!$('mobileCheckoutTotal');
      const setPayEnabled = (on) => { if (onMobileCheckout) payBtns.forEach(b => { b.disabled = !on; b.classList.toggle('opacity-50', !on); }); };
      const show = (el, on) => { if (el) el.style.display = on ? '' : 'none'; };

      var source = null; // { item, total, ref }
      if (items.length > 0) {
        source = { item: items[items.length - 1], total: cart.total, ref: null };
      } else if (order && order.items && order.items[0]) {
        source = { item: order.items[0], total: order.total, ref: order.orderId };
      }

      if (!source) {
        show(headerEl, false);
        show(cardEl, false);
        show(emptyEl, true);
        if (totalEl) totalEl.textContent = fmt(0);
        if (stkEl) stkEl.textContent = 'KES 0';
        if (accountEl) accountEl.textContent = '—';
        setPayEnabled(false);
        return;
      }

      show(headerEl, true);
      show(cardEl, true);
      show(emptyEl, false);
      setPayEnabled(!source.ref);

      const item = source.item;
      const variantSuffix = item.variant && item.variant !== 'Standard' ? ` • ${item.variant}` : '';
      const lensText = item.lensConfig && item.lensConfig.lensType
        ? `${item.lensConfig.lensType} (Index ${item.lensConfig.index || '1.67'})`
        : 'Standard demo lenses';
      // Title / line item mirror the desktop ledger format: name (SKU).
      if (titleEl) titleEl.textContent = `${item.name} (${item.sku})${variantSuffix}`;
      if (variantEl) variantEl.textContent = `${item.variant || 'Standard'} • ${lensText}`;
      if (lineItemEl) lineItemEl.textContent = `${item.name} (${item.sku})`;
      if (lensLabelEl) lensLabelEl.textContent = item.lensConfig && item.lensConfig.lensType
        ? `${item.lensConfig.lensType} (Index ${item.lensConfig.index || '1.67'})`
        : 'Standard Demo Lenses (Non-Prescription)';
      const img = item.productSnapshot && item.productSnapshot.image;
      if (thumbEl && img) {
        thumbEl.src = img;
        thumbEl.alt = `${item.name} (${item.sku}) frame`;
      }
      if (refEl) {
        if (source.ref) { refEl.textContent = 'Ref #' + source.ref; refEl.style.display = ''; }
        else refEl.style.display = 'none';
      }
      if (accountEl) accountEl.textContent = source.ref ? source.ref.replace(/-/g, '') : '—';
      if (totalEl) totalEl.textContent = fmt(source.total);
      if (stkEl) stkEl.textContent = 'KES ' + Number(source.total).toLocaleString('en-KE');
      if (frameEl) frameEl.textContent = fmt(item.framePrice);
      if (lensEl) {
        lensEl.textContent = (item.lensConfig && item.lensConfig.lensPrice !== undefined)
          ? fmt(item.lensConfig.lensPrice)
          : 'KSh 0 (Included)';
      }
    }

    triggerStkPush(phone) {
      // QA1 — shared transaction guard (see requireOnlineForCheckout
      // below): refuse while offline, create nothing.
      if (!requireOnlineForCheckout()) return false;

      if (this.isProcessing) {
        console.warn('[EyeKart MPESA] Double-trigger ignored: payment handshake already in progress.');
        return false;
      }

      this.isProcessing = true;
      this.setPaymentState('INITIATED');

      const triggerBtn = document.getElementById('trigger-stk-button');
      const buttonLabel = document.getElementById('button-label');
      const simulatorStatus = document.getElementById('simulator-status');
      const promptText = document.getElementById('stk-prompt-text');
      const cart = global.EyeKartStore ? global.EyeKartStore.state.cart : null;
      // The total comes from the order (cart). If there is no cart, read
      // the total the page actually displays — never a hardcoded stale
      // number (the old fallback did not match the order).
      let total = cart && cart.total ? cart.total : 0;
      if (!total) {
        const totalEl = document.querySelector('[class*="col-span-5"] .font-display-lg');
        const m = totalEl ? (totalEl.textContent || '').match(/([\d,]+)/) : null;
        total = m ? Number(m[1].replace(/,/g, '')) : 0;
      }
      const totalStr = global.CatalogService ? global.CatalogService.formatPriceKSh(total) : `KSh ${Number(total).toLocaleString('en-KE')}`;

      // Update button to processing state
      if (triggerBtn) {
        triggerBtn.disabled = true;
        triggerBtn.classList.add('opacity-75', 'cursor-not-allowed');
      }
      if (buttonLabel) {
        buttonLabel.textContent = 'Connecting to Safaricom Daraja Gateway...';
      }
      if (simulatorStatus) {
        simulatorStatus.textContent = 'STK Request Transmitted';
        simulatorStatus.className = 'font-label-sm text-[11px] text-mpesa-green font-bold uppercase';
      }
      if (promptText) {
        promptText.innerHTML = `<span class="text-mpesa-green">Pinging Handset (${phone})...</span> Please enter your 4-digit M-PESA PIN.`;
      }

      if (global.EyeKartStore) {
        global.EyeKartStore.showToast(`[DEMO] No STK push sent — this checkout saves the order locally only.`, 'payments');
      }

      // Step 2: Transition to PENDING
      setTimeout(() => {
        this.setPaymentState('PENDING');
        if (buttonLabel) {
          buttonLabel.textContent = `Waiting for PIN Entry on ${phone}...`;
        }
        if (simulatorStatus) {
          simulatorStatus.textContent = 'Awaiting PIN Verification (0:14)';
        }

        // Step 3: Check failure simulation condition
        const isFailureTest = this.simulateFailure || (typeof phone === 'string' && (phone.endsWith('999') || phone === '0700000000'));

        setTimeout(() => {
          if (isFailureTest) {
            // PAYMENT REJECTED / FAILED FLOW: Cart preserved, no order created
            this.setPaymentState('FAILED');
            this.isProcessing = false;

            if (triggerBtn) {
              triggerBtn.disabled = false;
              triggerBtn.classList.remove('opacity-75', 'cursor-not-allowed');
            }
            if (buttonLabel) {
              buttonLabel.textContent = `Retry save — pay at clinic / Till 889211 (${totalStr})`;
            }
            if (simulatorStatus) {
              simulatorStatus.textContent = 'Payment Failed: Transaction Cancelled';
              simulatorStatus.className = 'font-label-sm text-[11px] text-error font-bold uppercase';
            }
            if (promptText) {
              promptText.innerHTML = `<span class="text-error font-semibold">Payment cancelled or PIN timeout.</span> Your cart has been safely preserved. Please retry or choose an alternative payment channel.`;
            }
            if (global.EyeKartStore) {
              global.EyeKartStore.showToast('[DEMO SIMULATION] M-PESA payment cancelled. Cart items preserved.', 'cancel');
            }
          } else {
            // PAYMENT SUCCESS FLOW: Order snapshot created
            this.setPaymentState('SUCCESS');
            if (buttonLabel) {
              buttonLabel.textContent = 'Payment Received • Directing to Live Dispatch...';
            }
            if (simulatorStatus) {
              simulatorStatus.textContent = 'Payment pending — demo checkout, no M-PESA push sent';
              simulatorStatus.className = 'font-label-sm text-[11px] text-mpesa-green font-bold uppercase';
            }
            if (promptText) {
              promptText.innerHTML = `<span class="text-secondary-fixed">${totalStr} paid to Spexlens (EYE KART HEALTHCARE LIMITED).</span> Verification token generated.`;
            }

            this._completePaymentDemo(phone);
          }
        }, 700);
      }, 500);

      return true;
    }

    _completePaymentDemo(phone) {
      // QA1 — shared transaction guard (see requireOnlineForCheckout
      // below): the mobile checkout button calls this directly, bypassing
      // triggerStkPush. Never create an order while offline.
      if (!requireOnlineForCheckout()) {
        this.isProcessing = false;
        return false;
      }

      if (global.EyeKartStore) {
        const order = global.EyeKartStore.placeOrder({
          paymentMethod: 'M-PESA Express STK (Demo)',
          userPhone: phone
        });
        this.lastCreatedOrder = order;
        global.EyeKartStore.showToast(`[DEMO] Order #${order.orderId} saved locally. No M-PESA payment was made.`, 'verified');

        if (this.autoNavigate !== false) {
          setTimeout(() => {
            this.isProcessing = false;
            if (window.innerWidth < 768) {
              if (global.EyeKartRouter) global.EyeKartRouter.navigate('mobile-checkout');
            } else {
              if (global.EyeKartRouter) global.EyeKartRouter.navigate('courier-dispatch');
            }
          }, 1200);
        } else {
          this.isProcessing = false;
        }
      }
    }

    // --- Dynamic Order Confirmation & Courier Dispatch Hydration ---
    syncConfirmationOrderDetails() {
      if (!global.EyeKartStore) return;
      const order = global.EyeKartStore.state.orders && global.EyeKartStore.state.orders[0];
      if (!order) return;

      const totalFormatted = global.CatalogService ? global.CatalogService.formatPriceKSh(order.total) : `KSh ${Number(order.total).toLocaleString('en-KE')}`;
      const primary = order.items && order.items[0] ? order.items[0] : null;

      // 1. Hydrate Receipt Displays
      document.querySelectorAll('strong, span, p').forEach(el => {
        if (el.textContent && (el.textContent === 'QHK92837L1' || el.textContent === 'QKL902814MP' || el.textContent.includes('Receipt No: QHK') || el.textContent.includes('Receipt #QKL'))) {
          el.textContent = el.textContent.replace(/QHK92837L1|QKL902814MP/, order.mpesaReceipt);
          // The receipt shown here is a local demo reference, not a real
          // M-PESA receipt — label it as such wherever the page says Receipt.
          el.textContent = el.textContent.replace(/Receipt No:\s*/i, 'Demo reference (no payment made): ').replace(/Receipt #\s*/i, 'Demo reference (no payment made): ');
        }
      });

      // 2. Hydrate Order ID Displays
      document.querySelectorAll('h2, p, span').forEach(el => {
        if (el.textContent && (el.textContent.includes('#EK-78420-NB') || el.textContent.includes('EK-NRB-1904'))) {
          el.textContent = el.textContent.replace(/#EK-78420-NB|EK-NRB-1904/g, '#' + order.orderId);
        }
      });

      // 3. Hydrate Total / Amount Paid Displays
      const amountPaidEls = document.querySelectorAll('.text-mpesa-green, .font-data-metric, .font-headline-sm');
      amountPaidEls.forEach(el => {
        if (el.textContent && (el.textContent.includes('KSh 23,000') || el.textContent.includes('KSh 23,200.00') || el.textContent.includes('KSh 23,200'))) {
          el.textContent = totalFormatted;
        }
      });

      // 4. Hydrate Recipient & Destination
      if (order.customer && order.customer.name) {
        document.querySelectorAll('h4, p').forEach(el => {
          if (el.textContent && el.textContent.includes('Wanjiku Muthoni')) {
            el.textContent = el.textContent.replace(/Wanjiku Muthoni/g, order.customer.name);
          }
        });
      }

      // 5. Hydrate Primary Item Name & Details
      if (primary) {
        const itemTitleEls = document.querySelectorAll('h3');
        itemTitleEls.forEach(el => {
          if (el.textContent && (el.textContent.includes('Kibera Minimalist') || el.textContent.includes('EK-902'))) {
            el.textContent = `${primary.name} (${primary.sku})`;
          }
        });

        const itemImg = document.querySelector('[class*="col-span-5"] img, [class*="col-span-4"] img');
        if (itemImg && primary.productSnapshot && primary.productSnapshot.image) {
          itemImg.src = primary.productSnapshot.image;
        }
      }

      // 6. Hydrate KRA ETR Invoice Number
      const invoiceEl = document.getElementById('etr-invoice-num');
      if (invoiceEl && order.kraInvoiceNumber) {
        invoiceEl.textContent = order.kraInvoiceNumber;
      }
    }

    // --- Mobile STK Push Sheet Simulation ---
    _bindMobileStkPush() {
      // Sync the mobile checkout amounts from the cart (header total,
      // line items, SIM Toolkit amount) — the desktop sync never touches
      // this page's layout.
      this._syncMobileOrderSummary();
      const timerDisplay = document.getElementById('countdownTimer');
      const resendBtn = document.getElementById('btn-resend-stk');

      if (timerDisplay) {
        this.countdownSeconds = 102;
        clearInterval(this.timerInterval);
        this.timerInterval = setInterval(() => {
          this.countdownSeconds--;
          if (this.countdownSeconds <= 0) {
            clearInterval(this.timerInterval);
            timerDisplay.textContent = '00:00 (Expired)';
            this.setPaymentState('EXPIRED');
            return;
          }
          const mins = Math.floor(this.countdownSeconds / 60);
          const secs = this.countdownSeconds % 60;
          timerDisplay.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        }, 1000);
      }

      if (resendBtn && !resendBtn.__eyekart_bound) {
        resendBtn.__eyekart_bound = true;
        resendBtn.addEventListener('click', (e) => {
          e.preventDefault();
          this.countdownSeconds = 102;
          this.setPaymentState('INITIATED');
          if (global.EyeKartStore) global.EyeKartStore.showToast('[DEMO] No STK push sent (demo only)', 'refresh');
        });
      }

      const mobileAuthorizeBtn = document.getElementById('btn-mobile-auth-pin');
      if (mobileAuthorizeBtn && !mobileAuthorizeBtn.__eyekart_bound) {
        mobileAuthorizeBtn.__eyekart_bound = true;
        mobileAuthorizeBtn.addEventListener('click', (e) => {
          e.preventDefault();
          this._completePaymentDemo('+254 712 345 678');
        });
      }
    }

    // --- Motorbike Courier Telemetry Loop ---
    _bindCourierTelemetry() {
      let speedEl = document.getElementById('courier-speed');
      let tempEl = document.getElementById('courier-temp');

      if (!speedEl) {
        speedEl = Array.from(document.querySelectorAll('.font-data-metric')).find(el => el.textContent && el.textContent.includes('km/h'));
      }
      if (!tempEl) {
        tempEl = Array.from(document.querySelectorAll('.text-mpesa-green, span')).find(el => el.textContent && el.textContent.includes('Optical Case:'));
      }

      const isCourierView = typeof window !== 'undefined' && (
        window.location.pathname.includes('courier_dispatch') || 
        window.location.pathname.includes('courier_tracking') ||
        !!speedEl || !!tempEl
      );

      if (!isCourierView) return;

      clearInterval(this.telemetryInterval);
      this.telemetryInterval = setInterval(() => {
        const speed = Math.floor(32 + Math.random() * 12);
        if (speedEl) speedEl.textContent = `${speed} km/h`;
        if (tempEl) tempEl.textContent = `Optical Case: ${(21.2 + (Math.random() * 0.4)).toFixed(1)}°C`;
      }, 3000);
    }

    // --- KRA ETR Tax Invoice Auto-Populate ---
    _bindKraInvoice() {
      const invoiceEl = document.getElementById('etr-invoice-num');
      const timeEl = document.getElementById('invoice-timestamp');
      if (invoiceEl) {
        const order = global.EyeKartStore?.state.orders[0];
        if (order && order.kraInvoiceNumber) {
          invoiceEl.textContent = order.kraInvoiceNumber;
        }
      }
      if (timeEl) {
        timeEl.textContent = new Date().toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' });
      }
    }

    // --- Insurance Direct Pre-Auth Demo Form ---
    _bindInsurancePreAuth() {
      const claimBtn = document.getElementById('btn-submit-preauth');
      if (claimBtn && !claimBtn.__eyekart_bound) {
        claimBtn.__eyekart_bound = true;
        claimBtn.addEventListener('click', (e) => {
          e.preventDefault();
          if (global.EyeKartStore) {
            global.EyeKartStore.submitPreAuth({});
            if (global.EyeKartRouter) {
              global.EyeKartRouter.navigate('insurance-voucher');
            }
          }
        });
      }
    }

    // --- Alternative Payment Accordion Bindings ---
    _bindAlternativePayments() {
      // Switch to Card Terminal button
      const cardBtns = Array.from(document.querySelectorAll('button')).filter(b => b.textContent && b.textContent.includes('Switch to Card Terminal'));
      cardBtns.forEach(btn => {
        if (!btn.__eyekart_bound) {
          btn.__eyekart_bound = true;
          btn.addEventListener('click', (e) => {
            e.preventDefault();
            if (global.EyeKartStore) {
              global.EyeKartStore.showToast('[DEMO SIMULATION] Kenyan Bank 3D-Secure 2.0 Gateway activated.', 'credit_card');
            }
          });
        }
      });

      // Submit Smartcard Pre-Auth Claim button
      const smartcardBtns = Array.from(document.querySelectorAll('button')).filter(b => b.textContent && b.textContent.includes('Submit Smartcard Pre-Auth Claim'));
      smartcardBtns.forEach(btn => {
        if (!btn.__eyekart_bound) {
          btn.__eyekart_bound = true;
          btn.addEventListener('click', (e) => {
            e.preventDefault();
            if (global.EyeKartStore) {
              global.EyeKartStore.submitPreAuth({});
              if (global.EyeKartRouter) {
                global.EyeKartRouter.navigate('insurance-voucher');
              }
            }
          });
        }
      });
    }
  }

  // --- QA1: ONE shared transaction guard -------------------------------
  // Every visible payment control must pass through this function before
  // any order/quote/payment work. While offline it refuses with an honest
  // message and creates NOTHING (no quote, no order id, no localStorage
  // order, no payment attempt). Returns true when the transaction may
  // proceed, false when refused.
  //
  // Call sites (all three route through this one function):
  //   1. MPESAService.triggerStkPush — desktop checkout button's own
  //      listener (shadowed in practice by the actions layer, kept
  //      guarded as defense in depth).
  //   2. MPESAService._completePaymentDemo — mobile authorize path.
  //   3. The 'pay-pending' case in eyekart-actions.js — the LIVE click
  //      path for all five visible payment controls (the actions layer's
  //      capture-phase delegation stops propagation, so the service's own
  //      button listeners never fire for those buttons).
  // QA6 note: when the backend adapter lands, the quote/order/simulator
  // calls (POST /api/checkout/quote, POST /api/orders,
  // POST /api/payments/demo/initiate + /confirm) must call this guard
  // FIRST — no quote while offline. See TASKS.md QA1/QA6.
  function requireOnlineForCheckout() {
    // QA2: the connectivity test is the shared window.EyeKartIsOnline
    // helper (eyekart-store.js, which loads before this service).
    // Fallback to the inline check if the store failed to load — this
    // guard's message and semantics are unchanged, only the test moved.
    var online = (typeof global.EyeKartIsOnline === 'function')
      ? global.EyeKartIsOnline()
      : !(typeof navigator !== 'undefined' && navigator.onLine === false);
    if (!online) {
      if (global.EyeKartStore && global.EyeKartStore.showToast) {
        global.EyeKartStore.showToast("You're offline — checkout needs a connection. No order was created.", 'wifi_off');
      }
      return false;
    }
    return true;
  }
  // Exposed so the site-wide actions layer (eyekart-actions.js) can route
  // its pay-pending case through the same guard. mpesa-service.js loads
  // before eyekart-actions.js on every page that carries a payment
  // control, so the global exists by the time any click can happen.
  global.EyeKartCheckoutGuard = requireOnlineForCheckout;

  const mpesaInstance = new MPESAService();
  global.EyeKartMPESA = mpesaInstance;

  // (The global delegation for the inline fake STK-push handler was
  // removed with that function — the checkout button is owned by the
  // honest pay-pending handler.)

})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
