/**
 * EyeKart Precision Lens Configurator & Prescription Engine
 * Manages OD/OS diopter matrices, refractive index, coatings, and real-time pair pricing.
 * Conforms to Protocol v1.1, Phase 2.0 Core Commerce State.
 */
(function (global) {
  'use strict';

  class LensConfiguratorEngine {
    constructor() {
      this.activeSku = 'EK-902';
      this.activeVariant = 'Standard';
      this.framePrice = 18500;
      this.selectedLensType = 'Digital Single Vision';
      this.lensBasePrice = 0;
      this.selectedIndex = '1.67';
      this.indexPrice = 8200;
      this.selectedCoatings = ['Crizal-Grade Hydrophobic Anti-Glare', 'BlueShield UV420 High-Energy Filter', 'Diamond Hard-Coat Scratch Armour'];
      this.coatingsPrice = 0;
      this.prescriptionMode = 'manual';
      this.verificationStatus = 'USER_ENTERED';
    }

    // Launch sprint 2026-12-07 — plano (non-Rx) lenses: a zero-power
    // lens gains nothing from high-index material, so the selected index
    // surcharge must not stack on top of the KSh 1,800 plano filter.
    // Before this fix the default 1.67 index silently added KSh 8,200
    // to every non-Rx pair (frame 18,500 + 1,800 + 8,200 = 28,500).
    // effectiveIndexPrice() is the single place that zeroes it, used by
    // updateTotal() and by the lensConfig submitted to the bag — and the
    // server zeroes it the same way (pricingService + isNonRxLensConfig),
    // so the displayed total and the backend quote agree.
    isPlanoLens() {
      return this.selectedLensType === 'Digital Non-Rx Screen';
    }

    effectiveIndexPrice() {
      return this.isPlanoLens() ? 0 : (this.indexPrice || 0);
    }

    init() {
      console.info('[EyeKart Lens Engine] Initializing Lens Configurator...');
      const DOM = (global.EyeKartDOMMap && global.EyeKartDOMMap.lensConfigurator) || {};

      // 1. Resolve active SKU and variant from URL or store with fallback
      let hasUrlSku = false;
      let activeVariant = null;
      if (typeof window !== 'undefined' && window.location && window.location.search) {
        const params = new URLSearchParams(window.location.search);
        const urlSku = params.get('sku');
        if (urlSku) {
          this.activeSku = urlSku.replace(/[^A-Za-z0-9\-_]/g, '').trim() || 'EK-902';
          hasUrlSku = true;
        }
        const urlVariant = params.get('variant');
        if (urlVariant) {
          activeVariant = decodeURIComponent(urlVariant).trim();
        }
      }
      if (!hasUrlSku && global.EyeKartStore) {
        this.activeSku = global.EyeKartStore.getSelectedSku() || 'EK-902';
      }
      if (!activeVariant && global.EyeKartStore) {
        activeVariant = global.EyeKartStore.getActiveVariant();
      }

      const frame = global.CatalogService ? global.CatalogService.getBySku(this.activeSku) : null;
      if (frame) {
        // GAL-1 (QA7a): the frame price is the ACTIVE VARIANT's price,
        // not the base — a variant with its own price must flow into the
        // frame line and the total. All variants are base-priced today,
        // so this is a no-op on live data. (Falls back to the first
        // variant when no variant was specified anywhere yet.)
        this.framePrice = frame.price;
        const vName = activeVariant || (frame.variants && frame.variants[0] && frame.variants[0].name);
        const activeV = (frame.variants || []).find(v => v.name === vName);
        if (activeV && typeof activeV.price === 'number') this.framePrice = activeV.price;
        else if (activeV && typeof activeV.priceDelta === 'number') this.framePrice = frame.price + activeV.priceDelta;
        // Launch sprint 2026-12-07: the store default activeVariant is
        // the COLOR name 'Obsidian Black', not a catalog variant name
        // (EK-902's variants are 'Matte Obsidian Black' etc.). The old
        // code only fell back to variants[0] when activeVariant was
        // EMPTY, so a fresh store carried the bogus name into the bag —
        // and the backend quote then failed 400 INVALID_VARIANT with no
        // way for the shopper to fix it (found by the journey retest: a
        // direct configurator visit quotes 400, a product-page visit
        // first repairs the variant and quotes 201). Repair it here
        // whenever the resolved name is not one of this frame's variants.
        if ((!activeV || !activeVariant) && frame.variants && frame.variants.length > 0) {
          activeVariant = frame.variants[0].name;
        }
        if (global.EyeKartStore) {
          global.EyeKartStore.setSelectedSku(frame.sku);
        }
      }

      this.activeVariant = activeVariant || 'Standard';
      if (global.EyeKartStore) {
        global.EyeKartStore.setActiveVariant(this.activeVariant);
        this.prescriptionMode = global.EyeKartStore.getPrescriptionMode() || 'manual';
      }

      this._bindFrameSummary(frame);
      this._bindPrescriptionTabs(DOM);
      this._bindPrescriptionGrid(DOM);
      this._bindLensOptions(DOM);
      this._bindCoatings(DOM);
      this._bindUvSlider(DOM);
      this._bindPdSliders(DOM);
      this._bindRxUpload(DOM);
      this._bindFormReset(DOM);
      this._bindSubmitCta(frame, DOM);
      this._updateIndexGuidance();
      this.updateTotal();
    }

    _bindFrameSummary(frame) {
      if (!frame) return;
      // Silhouette Confirmation card title
      // J02: scope the rewrite away from the footer — the old document-wide
      // match also rewrote the footer "The Nairobi Optical Gazette" heading
      // (font-title-md + 'The ') to the frame name. The card title + badge
      // rewrites below are the intended targets and are unaffected.
      const cardTitles = Array.from(document.querySelectorAll('span, h2, h3, h4')).filter(s =>
        s.textContent && (s.textContent.includes('Mara Round') || s.textContent.includes('EK-') || s.textContent.includes('The ')) &&
        !s.closest('footer')
      );
      cardTitles.forEach(el => {
        if (el.classList.contains('font-title-md') || (el.classList.contains('uppercase') && el.classList.contains('font-bold'))) {
          el.textContent = `${frame.sku} — ${frame.name}`;
        }
      });

      // Update frame subtitle / variant on Silhouette card
      const cardSubtitles = document.querySelectorAll('span.font-body-sm.text-body-sm.text-outline, .font-body-sm.text-on-surface-variant');
      cardSubtitles.forEach(el => {
        if (el.textContent.includes('Obsidian') || el.textContent.includes('Titanium Core') || el.textContent.includes('Japanese Acetate')) {
          el.textContent = `${this.activeVariant} • ${frame.material}`;
        }
      });

      // Bottom bar frame title
      const bottomBarTitle = document.querySelector('.fixed.bottom-0 .font-label-md.text-primary');
      if (bottomBarTitle) {
        bottomBarTitle.textContent = `${frame.sku} — ${frame.name}`;
      }

      // Update frame base price line in bottom bar
      // QA B2 follow-up: match the <strong> price element ONLY. The old
      // 'strong, span' query matched the outer "Frame:" label span first
      // (its parent div contains 'Frame:'), and writing the price into
      // it wiped the "Frame:" label — then updateTotal()'s lens finder
      // overwrote the same span with the lens amount, so the bottom bar
      // showed "KSh 8,200 + 1.67 BlueShield: KSh 8,200" and no frame
      // price at all (pre-existing on main, verified on pristine
      // 99092a7). The <strong>'s own parent is the "Frame:" span, so
      // this still matches the right element.
      const framePriceSpan = Array.from(document.querySelectorAll('.fixed.bottom-0 strong')).find(s =>
        s.parentElement?.textContent?.includes('Frame:') || s.textContent.includes('18,500') || s.textContent.includes('13,800')
      );
      if (framePriceSpan) {
        framePriceSpan.textContent = global.CatalogService ? global.CatalogService.formatPriceKSh(this.framePrice) : `KSh ${Number(this.framePrice).toLocaleString('en-KE')}`;
      }

      // Update Base Frame display price on the Silhouette card
      const baseFrameLabel = Array.from(document.querySelectorAll('span, p')).find(el => 
        el.textContent.trim() === 'Base Frame' || el.textContent.includes('Frame Silhouette')
      );
      if (baseFrameLabel && baseFrameLabel.nextElementSibling) {
        baseFrameLabel.nextElementSibling.textContent = global.CatalogService ? global.CatalogService.formatPriceKSh(this.framePrice) : `KSh ${Number(this.framePrice).toLocaleString('en-KE')}`;
      }

      // Update thumbnail image
      const thumbImgs = document.querySelectorAll('img');
      thumbImgs.forEach(img => {
        if (img.src && (img.src.includes('A-A0OcWm8xlyml') || img.src.includes('AqBDCZmb2Whb'))) {
          if (frame.gallery && frame.gallery[0]) {
            img.src = frame.gallery[0];
            img.alt = `${frame.sku} ${frame.name}`;
          }
        }
      });
    }

    _bindPrescriptionTabs(dom) {
      const tabs = document.querySelectorAll(dom.prescriptionTabs || '.prescription-tab');
      tabs.forEach(tab => {
        if (tab.__eyekart_tab_bound) return;
        tab.__eyekart_tab_bound = true;
        tab.addEventListener('click', () => {
          const method = tab.getAttribute('data-method') || 'manual';
          this.prescriptionMode = method;

          if (this.selectedLensType === 'Digital Non-Rx Screen') {
            this.verificationStatus = 'PLANO_NO_RX';
          } else if (method === 'upload') {
            this.verificationStatus = 'PENDING_OPTOMETRIST_REVIEW';
          } else if (method === 'whatsapp') {
            this.verificationStatus = 'PENDING_SUBMISSION';
          } else {
            this.verificationStatus = 'USER_ENTERED';
          }

          if (global.EyeKartStore) {
            global.EyeKartStore.setPrescriptionMode(method);
            if (global.EyeKartStore.state.prescription) {
              global.EyeKartStore.state.prescription.verificationStatus = this.verificationStatus;
            }
          }

          // Tab side-effects: upload shows its file panel, saved loads the
          // stored Rx into the OD/OS grid, WhatsApp opens the handoff.
          const uploadPanel = document.getElementById('rx-upload-panel');
          if (uploadPanel) uploadPanel.classList.toggle('hidden', method !== 'upload');
          if (method === 'saved') this._loadSavedRx();
          if (method === 'whatsapp') this._openPrescriptionWhatsApp();
        });
      });

      // Restore the upload panel if a previous session left upload mode on.
      if (this.prescriptionMode === 'upload') {
        const uploadPanel = document.getElementById('rx-upload-panel');
        if (uploadPanel) uploadPanel.classList.remove('hidden');
      }
    }

    // "Saved Rx" tab: load the stored prescription into the OD/OS fields.
    _loadSavedRx() {
      if (!global.EyeKartStore || !global.EyeKartStore.getPrescription) return;
      const rx = global.EyeKartStore.getPrescription();
      if (!rx || (!rx.od && !rx.os)) {
        if (global.EyeKartStore.showToast) {
          global.EyeKartStore.showToast('No saved prescription found on this device yet.', 'info');
        }
        return;
      }
      this._syncInputsFromStore();
      const odSph = (rx.od && rx.od.sph) || '—';
      const osSph = (rx.os && rx.os.sph) || '—';
      if (global.EyeKartStore.showToast) {
        global.EyeKartStore.showToast(`Saved Rx loaded — OD ${odSph}, OS ${osSph}. Check the values, then continue.`, 'folder_shared');
      }
    }

    // "WhatsApp / Email" tab: open the WhatsApp handoff with the current
    // prescription summary, same pattern as the dispatcher's join action
    // (wa.me link, EyeKart clinic number already used across the site).
    _openPrescriptionWhatsApp() {
      this._saveInputsToStore();
      const rx = (global.EyeKartStore && global.EyeKartStore.getPrescription)
        ? global.EyeKartStore.getPrescription() : null;
      const frame = global.CatalogService ? global.CatalogService.getBySku(this.activeSku) : null;
      const fmtEye = (eye) => eye
        ? `SPH ${eye.sph || '—'} / CYL ${eye.cyl || '—'} / AXIS ${eye.axis || '—'} / ADD ${eye.add || '—'}`
        : 'not entered';
      const lines = [
        'Hi EyeKart, here is my prescription for ' + (frame ? frame.sku + ' — ' + frame.name : this.activeSku) + ':',
        'Right eye (OD): ' + fmtEye(rx && rx.od),
        'Left eye (OS): ' + fmtEye(rx && rx.os),
        'PD: ' + (rx && rx.pd ? rx.pd + ' mm' : 'not measured yet'),
        'Lens: ' + this.selectedLensType + ' • ' + this.selectedIndex + ' index',
        'Please confirm this prescription before glazing.'
      ];
      const url = 'https://wa.me/254700393527?text=' + encodeURIComponent(lines.join('\n'));
      if (typeof window !== 'undefined' && window.open) window.open(url, '_blank');
    }

    // Upload tab: real file picker — list the chosen filenames and mark the
    // prescription as pending optometrist review.
    _bindRxUpload(dom) {
      const input = document.getElementById('rx-upload-input');
      const list = document.getElementById('rx-upload-list');
      const status = document.getElementById('rx-upload-status');
      if (!input || input.__eyekart_bound) return;
      input.__eyekart_bound = true;
      input.addEventListener('change', () => {
        const files = Array.prototype.slice.call(input.files || []);
        this.uploadedRxFiles = files.map(f => f.name);
        if (list) {
          list.innerHTML = '';
          files.forEach(f => {
            const li = document.createElement('li');
            li.textContent = '• ' + f.name;
            list.appendChild(li);
          });
        }
        if (status) {
          status.textContent = files.length
            ? files.length + ' file' + (files.length === 1 ? '' : 's') + ' chosen — our optometrist will review before glazing.'
            : 'No file chosen yet.';
        }
        if (files.length && global.EyeKartStore) {
          global.EyeKartStore.setPrescriptionMode('upload');
          if (global.EyeKartStore.showToast) {
            global.EyeKartStore.showToast(files.length + ' prescription file' + (files.length === 1 ? '' : 's') + ' attached for optometrist review.', 'upload_file');
          }
        }
      });
    }

    // PD sliders (same pattern as the UV slider): live readout + save to store.
    _bindPdSliders(dom) {
      const odSlider = document.getElementById('pd-od-slider');
      const osSlider = document.getElementById('pd-os-slider');
      const odReadout = document.getElementById('pd-od-readout');
      const osReadout = document.getElementById('pd-os-readout');
      this.pdOd = odSlider ? parseFloat(odSlider.value) || 31.5 : 31.5;
      this.pdOs = osSlider ? parseFloat(osSlider.value) || 32.0 : 32.0;

      const savePd = () => {
        if (odReadout) odReadout.textContent = this.pdOd.toFixed(1) + ' mm';
        if (osReadout) osReadout.textContent = this.pdOs.toFixed(1) + ' mm';
        if (global.EyeKartStore && global.EyeKartStore.setPrescription) {
          global.EyeKartStore.setPrescription({ pd: +(this.pdOd + this.pdOs).toFixed(1) });
        }
      };

      if (odSlider && !odSlider.__eyekart_bound) {
        odSlider.__eyekart_bound = true;
        odSlider.addEventListener('input', (e) => {
          this.pdOd = parseFloat(e.target.value) || 0;
          savePd();
        });
      }
      if (osSlider && !osSlider.__eyekart_bound) {
        osSlider.__eyekart_bound = true;
        osSlider.addEventListener('input', (e) => {
          this.pdOs = parseFloat(e.target.value) || 0;
          savePd();
        });
      }
    }

    // "Reset Form": the dispatcher calls form.reset() on the wrapped form.
    // The reset event fires BEFORE the controls are restored, so the engine
    // re-sync runs on the next tick, after the native reset has run.
    _bindFormReset(dom) {
      const form = document.getElementById('lens-configurator-form');
      if (!form || form.__eyekart_reset_bound) return;
      form.__eyekart_reset_bound = true;
      form.addEventListener('reset', () => {
        setTimeout(() => this._afterFormReset(), 0);
      });
      // No submit button exists, but guard Enter keys from navigating away.
      form.addEventListener('submit', (e) => e.preventDefault());
    }

    _afterFormReset() {
      // Mode + tabs back to Manual Entry.
      this.prescriptionMode = 'manual';
      this.verificationStatus = 'USER_ENTERED';
      if (global.EyeKartStore) {
        global.EyeKartStore.setPrescriptionMode('manual');
      }
      document.querySelectorAll('.prescription-tab').forEach(tab => {
        const isManual = (tab.getAttribute('data-method') || '') === 'manual';
        tab.classList.toggle('bg-surface-container-highest', isManual);
        tab.classList.toggle('bg-surface-container-lowest', !isManual);
        const icon = tab.querySelector('.material-symbols-outlined');
        if (icon) icon.className = 'material-symbols-outlined text-[20px] ' + (isManual ? 'text-secondary' : 'text-outline');
      });
      const panel = document.getElementById('rx-upload-panel');
      if (panel) panel.classList.add('hidden');
      const uploadList = document.getElementById('rx-upload-list');
      if (uploadList) uploadList.innerHTML = '';
      const uploadStatus = document.getElementById('rx-upload-status');
      if (uploadStatus) uploadStatus.textContent = 'No file chosen yet.';
      this.uploadedRxFiles = [];

      // Vision-card highlight follows the (reset) checked radio.
      const checkedVision = document.querySelector('input[name="vision_type"]:checked');
      document.querySelectorAll('.vision-card').forEach(card => {
        const isActive = !!(checkedVision && card.contains(checkedVision));
        card.classList.toggle('selected-vision', isActive);
        card.classList.toggle('ring-2', isActive);
        card.classList.toggle('ring-graphite', isActive);
        const check = card.querySelector('.check-icon');
        if (check) {
          check.classList.toggle('bg-graphite', isActive);
          check.classList.toggle('text-white', isActive);
          check.classList.toggle('bg-surface-container-high', !isActive);
          check.classList.toggle('text-transparent', !isActive);
        }
      });

      // Re-fire the controls' own events so every existing listener
      // (engine + page inline script) re-reads the restored defaults:
      // Rx selects/numbers, PD sliders, UV slider, vision + index radios,
      // coating checkboxes.
      const fire = (el, type) => {
        if (el) el.dispatchEvent(new Event(type, { bubbles: true }));
      };
      document.querySelectorAll('select').forEach(sel => fire(sel, 'change'));
      document.querySelectorAll('input[type="number"]').forEach(inp => fire(inp, 'input'));
      fire(document.getElementById('pd-od-slider'), 'input');
      fire(document.getElementById('pd-os-slider'), 'input');
      fire(document.getElementById('uv-range'), 'input');
      if (checkedVision) fire(checkedVision, 'change');
      const checkedIndex = document.querySelector('input[name="lens_index"]:checked');
      if (checkedIndex) fire(checkedIndex, 'change');
      document.querySelectorAll('input[type="checkbox"]').forEach(cb => fire(cb, 'change'));

      this._saveInputsToStore();
      this._updateIndexGuidance();
      this.updateTotal();
    }

    _bindPrescriptionGrid(dom) {
      // SPH / CYL transpose button
      const transposeBtns = document.querySelectorAll('#toggle-units, [data-action="transpose-rx"], button');
      transposeBtns.forEach(btn => {
        if (btn.textContent && (btn.textContent.includes('Transpose') || btn.textContent.includes('Transpose SPH / CYL') || btn.id === 'toggle-units')) {
          if (btn.__eyekart_bound) return;
          btn.__eyekart_bound = true;
          btn.addEventListener('click', (e) => {
            e.preventDefault();
            if (global.EyeKartStore) {
              global.EyeKartStore.transposePrescription();
              this._syncInputsFromStore();
            }
          });
        }
      });

      // Listen to OD / OS selects and inputs
      const selects = document.querySelectorAll(dom.rxSelects || 'select');
      selects.forEach(sel => {
        if (sel.__eyekart_bound) return;
        sel.__eyekart_bound = true;
        sel.addEventListener('change', () => {
          this._saveInputsToStore();
        });
      });

      const numInputs = document.querySelectorAll(dom.rxInputs || 'input[type="number"]');
      numInputs.forEach(inp => {
        if (inp.__eyekart_bound) return;
        inp.__eyekart_bound = true;
        inp.addEventListener('input', () => {
          this._saveInputsToStore();
        });
      });
    }

    transpose() {
      if (global.EyeKartStore) {
        global.EyeKartStore.transposePrescription();
        this._syncInputsFromStore();
      }
    }

    _syncInputsFromStore() {
      if (!global.EyeKartStore) return;
      const rx = global.EyeKartStore.state.prescription;
      if (!rx) return;

      const setSelectValue = (sel, val) => {
        if (!sel || val === undefined) return;
        let opt = sel.querySelector(`option[value="${val}"]`);
        if (!opt) {
          opt = document.createElement('option');
          opt.value = val;
          opt.textContent = val;
          sel.appendChild(opt);
        }
        sel.value = val;
      };

      const selects = document.querySelectorAll('select');
      if (selects.length >= 6) {
        if (rx.od) {
          setSelectValue(selects[0], rx.od.sph);
          setSelectValue(selects[1], rx.od.cyl);
          setSelectValue(selects[2], rx.od.add);
        }
        if (rx.os) {
          setSelectValue(selects[3], rx.os.sph);
          setSelectValue(selects[4], rx.os.cyl);
          setSelectValue(selects[5], rx.os.add);
        }
      }

      const numInputs = document.querySelectorAll('input[type="number"]');
      if (numInputs.length >= 2) {
        if (rx.od && rx.od.axis) numInputs[0].value = parseInt(rx.od.axis, 10) || 95;
        if (rx.os && rx.os.axis) numInputs[1].value = parseInt(rx.os.axis, 10) || 85;
      }
    }

    _saveInputsToStore() {
      if (!global.EyeKartStore) return;
      const selects = document.querySelectorAll('select');
      const numInputs = document.querySelectorAll('input[type="number"]');

      const rx = {
        type: this.prescriptionMode || 'manual',
        od: {
          sph: selects[0] ? selects[0].value : '-2.00',
          cyl: selects[1] ? selects[1].value : '-0.50',
          axis: numInputs[0] ? numInputs[0].value : '95',
          add: selects[2] ? selects[2].value : '+1.25'
        },
        os: {
          sph: selects[3] ? selects[3].value : '-1.75',
          cyl: selects[4] ? selects[4].value : '-0.75',
          axis: numInputs[1] ? numInputs[1].value : '85',
          add: selects[5] ? selects[5].value : '+1.25'
        },
        pd: (typeof this.pdOd === 'number' && typeof this.pdOs === 'number')
          ? +(this.pdOd + this.pdOs).toFixed(1) : 63.5,
        verified: true,
        verificationStatus: this.verificationStatus
      };

      global.EyeKartStore.setPrescription(rx);
      this._updateIndexGuidance();
    }

    _updateIndexGuidance() {
      const selects = document.querySelectorAll('select');
      const odSph = Math.abs(parseFloat(selects[0]?.value) || 0);
      const osSph = Math.abs(parseFloat(selects[3]?.value) || 0);
      const maxSph = Math.max(odSph, osSph);

      let suggestedIndex = '1.50';
      let suggestedLabel = 'Suggested lens index: 1.50 / 1.56 (Standard)';
      let description = `Based on your diopter load (|SPH| ${maxSph.toFixed(2)}D), standard or thin profile lenses provide excellent visual clarity with minimal thickness.`;

      // Launch sprint 2026-12-07 — plano (non-Rx) lenses: no index
      // surcharge applies. A zero-power lens has no thickness for a
      // high index to thin, so the KSh 8,200 default 1.67 surcharge was
      // an unexplained upcharge. The KSh 1,800 on the vision card is the
      // blue-light filter lens itself, and it still applies.
      if (this.isPlanoLens()) {
        suggestedIndex = '1.50';
        suggestedLabel = 'Plano lenses: no index surcharge';
        description = 'Plano (non-prescription) lenses have no optical power, so lens index cannot change thickness — no index surcharge applies. The KSh 1,800 is the blue-light filter lens itself.';
      } else if (maxSph > 6.00) {
        suggestedIndex = '1.74';
        suggestedLabel = 'Suggested lens index: 1.74 (Ultra-Thin)';
        description = `Based on your high diopter load (|SPH| ${maxSph.toFixed(2)}D), 1.74 high-index lenses prevent unsightly lens edge protrusion and reduce optical weight by up to 45%.`;
      } else if (maxSph >= 4.25) {
        suggestedIndex = '1.67';
        suggestedLabel = 'Suggested lens index: 1.67 (Thin Profile)';
        description = `Based on your diopter load (|SPH| ${maxSph.toFixed(2)}D), 1.67 ultra-thin lenses ensure optical precision with slender lens margins.`;
      } else if (maxSph >= 2.25) {
        suggestedIndex = '1.61';
        suggestedLabel = 'Suggested lens index: 1.61 (Lightweight)';
        description = `Based on your diopter load (|SPH| ${maxSph.toFixed(2)}D), 1.61 index lenses offer a lightweight profile with enhanced impact resistance.`;
      }

      this.suggestedIndex = suggestedIndex;

      // Update recommendation badge in Step 4
      const badge = Array.from(document.querySelectorAll('span')).find(s =>
        s.textContent && (s.textContent.includes('Recommendation:') || s.textContent.includes('Suggested lens index:') || s.textContent.includes('Plano lenses:'))
      );
      if (badge) {
        badge.textContent = suggestedLabel;
      }

      // Update explanatory paragraph in Step 4
      const pDesc = Array.from(document.querySelectorAll('p')).find(p =>
        p.textContent && (p.textContent.includes('high-index lenses prevent unsightly') || p.textContent.includes('Based on your') || p.textContent.includes('Plano (non-prescription)'))
      );
      if (pDesc) {
        pDesc.textContent = description;
      }
    }

    _bindLensOptions(dom) {
      // Vision Type radio options
      const visionInputs = document.querySelectorAll(dom.visionTypeRadios || 'input[name="vision_type"]');
      const visionPrices = {
        'single': 0,
        'single_distance': 0,
        'single_reading': 0,
        'digital_single': 0,
        'screen_zeropower': 1800,
        'anti_fatigue': 1800,
        'progressive': 8500
      };

      const visionTitles = {
        'single': 'Digital Single Vision',
        'digital_single': 'Digital Single Vision',
        'single_distance': 'Single Vision (Distance)',
        'single_reading': 'Single Vision (Near)',
        'screen_zeropower': 'Digital Non-Rx Screen',
        'progressive': 'Free-Form Progressive'
      };

      visionInputs.forEach(input => {
        if (input.checked) {
          this.lensBasePrice = visionPrices[input.value] !== undefined ? visionPrices[input.value] : 0;
          this.selectedLensType = visionTitles[input.value] || 'Digital Single Vision';
        }
        if (input.__eyekart_bound) return;
        input.__eyekart_bound = true;
        input.addEventListener('change', () => {
          this.lensBasePrice = visionPrices[input.value] !== undefined ? visionPrices[input.value] : 0;
          this.selectedLensType = visionTitles[input.value] || 'Digital Single Vision';
          if (input.value === 'screen_zeropower') {
            this.verificationStatus = 'PLANO_NO_RX';
          } else if (this.prescriptionMode === 'upload') {
            this.verificationStatus = 'PENDING_OPTOMETRIST_REVIEW';
          } else if (this.prescriptionMode === 'whatsapp') {
            this.verificationStatus = 'PENDING_SUBMISSION';
          } else {
            this.verificationStatus = 'USER_ENTERED';
          }
          // Launch sprint 2026-12-07: re-run the index guidance on a
          // vision-type change so a plano pick immediately explains
          // that no index surcharge applies (and vice versa).
          this._updateIndexGuidance();
          this.updateTotal();
        });
      });

      // Lens Index radio options
      // Launch sprint 2026-12-07: these prices must match the server's
      // authoritative LENS_INDICES (opticalConfigService) — the backend
      // re-prices every quote and ignores client totals, so a displayed
      // price that differs from the server's is a false total. 1.56 was
      // 2,500 (server 2,400), 1.74 was 13,000 (server 14,500). 1.61 was
      // left untouched in the sprint because the server had no 1.61 key
      // and rejected it — Oram decided 2026-12-07 to add it to the
      // server at KSh 5,000, so the panel and server now agree.
      const indexInputs = document.querySelectorAll(dom.lensIndexRadios || 'input[name="lens_index"]');
      const indexPrices = {
        '1.50': 0,
        '1.56': 2400,
        '1.60': 4800, // no 1.60 radio on the panel (it offers 1.61 instead); kept at the server value
        '1.61': 5000,
        '1.67': 8200,
        '1.74': 14500
      };

      indexInputs.forEach(input => {
        if (input.checked) {
          this.indexPrice = indexPrices[input.value] !== undefined ? indexPrices[input.value] : 8200;
          this.selectedIndex = input.value;
        }
        if (input.__eyekart_bound) return;
        input.__eyekart_bound = true;
        input.addEventListener('change', () => {
          this.indexPrice = indexPrices[input.value] !== undefined ? indexPrices[input.value] : 8200;
          this.selectedIndex = input.value;
          this.updateTotal();
        });
      });
    }

    _bindCoatings(dom) {
      const coatingCheckboxes = document.querySelectorAll('.space-y-3 input[type="checkbox"], input[type="checkbox"]');
      coatingCheckboxes.forEach(cb => {
        const label = cb.closest('label');
        if (!label || (!label.textContent.includes('Anti-Glare') && !label.textContent.includes('BlueShield') && !label.textContent.includes('Hard-Coat'))) return;

        if (cb.__eyekart_coating_bound) return;
        cb.__eyekart_coating_bound = true;
        cb.addEventListener('change', () => {
          this._syncCoatings();
          this.updateTotal();
        });
      });
      this._syncCoatings();
    }

    _syncCoatings() {
      const coatingLabels = Array.from(document.querySelectorAll('.space-y-3 label, label')).filter(lbl => 
        lbl.textContent.includes('Anti-Glare') || lbl.textContent.includes('BlueShield') || lbl.textContent.includes('Hard-Coat')
      );
      this.selectedCoatings = [];
      let extraCoatPrice = 0;
      coatingLabels.forEach(lbl => {
        const cb = lbl.querySelector('input[type="checkbox"]');
        if (cb && cb.checked) {
          const title = lbl.querySelector('.font-title-md')?.textContent?.trim() || 'Coating';
          this.selectedCoatings.push(title);
          if (lbl.textContent.includes('+ KSh')) {
            const match = lbl.textContent.match(/\+\s*KSh\s*([0-9,]+)/);
            if (match) {
              extraCoatPrice += parseInt(match[1].replace(/,/g, ''), 10);
            }
          }
        }
      });
      this.coatingsPrice = extraCoatPrice;
    }

    _bindUvSlider(dom) {
      const uvSlider = document.querySelector(dom.uvSlider || '#uv-range');
      const uvReadout = document.querySelector(dom.uvReadout || '#uv-slider-readout');
      const leftTint = document.querySelector(dom.leftTintOverlay || '#left-tint-overlay');
      const rightTint = document.querySelector(dom.rightTintOverlay || '#right-tint-overlay');

      if (uvSlider && !uvSlider.__eyekart_bound) {
        uvSlider.__eyekart_bound = true;
        uvSlider.addEventListener('input', (e) => {
          const val = parseFloat(e.target.value) || 0;
          const opacity = Math.min(0.85, (val / 100) * 0.85);
          if (uvReadout) uvReadout.textContent = `${Math.round(350 + val * 0.7)}nm Active Shield`;
          if (leftTint) leftTint.style.opacity = opacity;
          if (rightTint) rightTint.style.opacity = opacity;
        });
      }
    }

    updateTotal() {
      // Launch sprint 2026-12-07: use the EFFECTIVE index price — 0 for
      // plano lenses (see effectiveIndexPrice). The raw this.indexPrice
      // still tracks the selected radio; only the charged amount is 0.
      const total = this.framePrice + this.lensBasePrice + this.effectiveIndexPrice() + this.coatingsPrice;
      
      // Update bottom bar breakdown
      // QA B2 follow-up: match <strong> price elements only (see the
      // note above _bindFrameSummary's framePriceSpan — the old
      // 'strong, span' queries matched the outer label spans and wiped
      // them). The frame amount is the <strong> inside the "Frame:"
      // label span; the lens amount is the <strong> inside the
      // "1.67 BlueShield:" label span.
      const frameSpan = Array.from(document.querySelectorAll('.fixed.bottom-0 strong')).find(s =>
        s.parentElement?.textContent?.includes('Frame:')
      );
      if (frameSpan) {
        frameSpan.textContent = `KSh ${Number(this.framePrice).toLocaleString('en-KE')}`;
      }

      const lensSpan = Array.from(document.querySelectorAll('.fixed.bottom-0 strong')).find(s =>
        s.parentElement?.textContent?.includes('BlueShield:')
      );
      if (lensSpan) {
        const lensAddons = this.lensBasePrice + this.effectiveIndexPrice() + this.coatingsPrice;
        lensSpan.textContent = `KSh ${Number(lensAddons).toLocaleString('en-KE')}`;
      }

      // Update bottom bar total price and any price metric
      const totalEls = Array.from(document.querySelectorAll('.font-data-metric, .price-display, .font-headline-sm, .font-display-lg')).filter(el => 
        el.closest('.fixed, [class*="bottom-0"]') || el.classList.contains('font-display-lg')
      );
      totalEls.forEach(el => {
        if (el.textContent.includes('KSh') || el.classList.contains('font-data-metric') || el.classList.contains('text-headline-sm')) {
          el.textContent = `KSh ${Number(total).toLocaleString('en-KE')}`;
        }
      });

      // Update bottom bar subtitle
      const bottomBarSubtitle = document.querySelector('.fixed.bottom-0 .font-body-sm.text-xs.text-on-surface-variant');
      if (bottomBarSubtitle) {
        bottomBarSubtitle.textContent = `${this.selectedLensType} • ${this.selectedIndex} Index`;
      }

      return total;
    }

    _bindSubmitCta(frame, dom) {
      // Find bottom bar checkout CTA button specifically
      const ctaBtns = Array.from(document.querySelectorAll('.fixed.bottom-0 a[data-path="cart"], .fixed.bottom-0 a, a[data-path="cart"]')).filter(a => 
        a.textContent && (a.textContent.includes('Continue to Review') || a.textContent.includes('Checkout'))
      );

      ctaBtns.forEach(btn => {
        if (btn.__eyekart_lens_cta_bound) return;
        btn.__eyekart_lens_cta_bound = true;
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopImmediatePropagation();

          // Prescription Validation Rule:
          // If in manual mode, verify that any non-zero CYL has a valid AXIS (1-180)
          if (this.prescriptionMode === 'manual' && this.selectedLensType !== 'Digital Non-Rx Screen') {
            const selects = document.querySelectorAll('select');
            const numInputs = document.querySelectorAll('input[type="number"]');

            const odCyl = parseFloat(selects[1]?.value) || 0;
            const osCyl = parseFloat(selects[4]?.value) || 0;
            const odAxisRaw = numInputs[0]?.value ? String(numInputs[0].value).trim() : '';
            const osAxisRaw = numInputs[1]?.value ? String(numInputs[1].value).trim() : '';
            const odAxis = parseInt(odAxisRaw, 10);
            const osAxis = parseInt(osAxisRaw, 10);

            const odInvalid = (odCyl !== 0) && (!odAxisRaw || isNaN(odAxis) || odAxis < 1 || odAxis > 180);
            const osInvalid = (osCyl !== 0) && (!osAxisRaw || isNaN(osAxis) || osAxis < 1 || osAxis > 180);

            if (odInvalid || osInvalid) {
              const eyeName = (odInvalid && osInvalid) ? 'both eyes (OD & OS)' : (odInvalid ? 'Right Eye (OD)' : 'Left Eye (OS)');
              const warnMsg = `Prescription Validation Warning: Astigmatism (CYL) in ${eyeName} requires an AXIS angle between 1° and 180°.`;
              if (global.EyeKartStore && global.EyeKartStore.showToast) {
                global.EyeKartStore.showToast(warnMsg, 'warning');
              }
              if (odInvalid && numInputs[0]) {
                numInputs[0].classList.add('border-alert-clinical', 'ring-2', 'ring-alert-clinical');
                numInputs[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
                numInputs[0].focus();
              } else if (osInvalid && numInputs[1]) {
                numInputs[1].classList.add('border-alert-clinical', 'ring-2', 'ring-alert-clinical');
                numInputs[1].scrollIntoView({ behavior: 'smooth', block: 'center' });
                numInputs[1].focus();
              }
              return false;
            }
          }

          // Clear any previous validation highlights
          const numInputs = document.querySelectorAll('input[type="number"]');
          numInputs.forEach(i => i.classList.remove('border-alert-clinical', 'ring-2', 'ring-alert-clinical'));

          this._saveInputsToStore();
          const total = this.updateTotal();

          if (global.EyeKartStore) {
            const activeFrame = frame || global.CatalogService?.getBySku(this.activeSku);
            const lensConfigData = {
              lensType: this.selectedLensType,
              index: this.selectedIndex,
              coatings: this.selectedCoatings,
              // Launch sprint 2026-12-07: effective (plano-zeroed) index
              // price — the bag must carry the same lens price the
              // bottom bar showed.
              lensPrice: this.lensBasePrice + this.effectiveIndexPrice() + this.coatingsPrice,
              prescriptionMode: this.prescriptionMode,
              verificationStatus: this.verificationStatus
            };
            global.EyeKartStore.setLensConfig(lensConfigData);

            const cartItem = {
              sku: activeFrame ? activeFrame.sku : this.activeSku,
              name: activeFrame ? activeFrame.name : 'Precision Optical Pair',
              variant: this.activeVariant || (activeFrame?.variants?.[0]?.name) || 'Standard',
              lensConfig: lensConfigData,
              framePrice: this.framePrice,
              totalPrice: total,
              qty: 1
            };

            global.EyeKartStore.addCartItem(cartItem);

            if (global.EyeKartRouter) {
              global.EyeKartRouter.navigate('cart');
            }
          }
        }, true);
      });
    }
  }

  const lensInstance = new LensConfiguratorEngine();
  global.EyeKartLensEngine = lensInstance;

})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
