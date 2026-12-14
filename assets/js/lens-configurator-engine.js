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
      this.framePrice = null;
      this.selectedLensType = 'Digital Single Vision';
      this.selectedLensKey = 'Digital Single Vision';
      this.lensBasePrice = 0;
      this.selectedIndex = '1.67';
      this.indexPrice = 8200;
      this.selectedCoatings = ['Crizal-Grade Hydrophobic Anti-Glare', 'BlueShield UV420 High-Energy Filter', 'Diamond Hard-Coat Scratch Armour'];
      this.coatingsPrice = 0;
      this.prescriptionMode = 'manual';
      this.verificationStatus = 'USER_ENTERED';
    }

    isPlanoLens() {
      return this.selectedLensType === 'Digital Non-Rx Screen' || this.selectedLensKey === 'Blue Defense Plano';
    }

    effectiveIndexPrice() {
      return this.isPlanoLens() ? 0 : (this.indexPrice || 0);
    }

    async init() {
      if (!document.getElementById('lens-checkout') || this.initializing) return;
      this.initializing = true;
      const DOM = global.EyeKartDOMMap?.lensConfigurator || {};
      const store = global.EyeKartStore;
      const params = new URLSearchParams(global.location.search);
      this.activeSku = (params.get('sku') ?? store?.getSelectedSku() ?? 'EK-902').trim().toUpperCase();
      const requestedVariant = params.get('variant')?.trim() || store?.getActiveVariant();
      const [{ frame, status }, lensPrices, clinical] = await Promise.all([
        global.CatalogService.getExactBySku(this.activeSku), this._getLensPrices(), this._getClinicalAvailability()
      ]);
      this.lensPrices = lensPrices;
      this.clinical = clinical;
      const verified = status === 'verified';
      const variant = frame?.variants.find(option => option.name === requestedVariant) || frame?.variants[0];
      this.activeVariant = variant?.name || 'Standard';
      this.framePrice = verified ? (variant?.price ?? frame.price) : null;
      if (verified) {
        store?.setSelectedSku(frame.sku);
        store?.setActiveVariant(this.activeVariant);
      }
      const priorMode = store?.getPrescriptionMode();
      this.prescriptionMode = ['manual', 'upload', 'saved'].includes(priorMode) ? priorMode : 'manual';

      this._bindFrameSummary(frame, status);
      this._bindPurchaseAvailability(frame, status);
      this._setClinicalAvailability();
      this._bindPrescriptionTabs(DOM);
      this._bindPrescriptionGrid(DOM);
      this._bindLensOptions(DOM);
      this._bindCoatings(DOM);
      this._bindUvSlider(DOM);
      this._bindPdSliders(DOM);
      this._bindRxUpload(DOM);
      this._bindFormReset(DOM);
      this._bindSubmitCta(frame);
      this._updateIndexGuidance();
      this.updateTotal();
    }

    async _getLensPrices() {
      try {
        const response = await global.fetch('/api/pricing/lens-options', {
          signal: global.AbortSignal.timeout(3500), cache: 'no-store'
        });
        if (!response.ok) return null;
        const { pricesMinor } = await response.json();
        return pricesMinor?.type && pricesMinor?.index && pricesMinor?.coating ? pricesMinor : null;
      } catch {
        return null;
      }
    }

    async _getClinicalAvailability() {
      try {
        const response = await global.fetch('/api/prescriptions/intake-status', {
          signal: global.AbortSignal.timeout(3500), cache: 'no-store'
        });
        if (response.ok) return await response.json();
      } catch {
        // Keep clinical controls unavailable until the server confirms intake.
      }
      return { enabled: false, uploadsEnabled: false };
    }

    _setClinicalAvailability() {
      const section = document.querySelector('[data-prescription-input]');
      const notice = document.getElementById('lens-clinical-status');
      if (section) section.hidden = this.clinical.enabled !== true;
      if (notice) notice.hidden = this.clinical.enabled === true;
      if (this.clinical.enabled) return;
      this.prescriptionMode = 'no_rx';
      this.verificationStatus = 'PLANO_NO_RX';
      for (const input of document.querySelectorAll('input[name="vision_type"]')) {
        const plano = input.value === 'screen_zeropower';
        input.disabled = !plano;
        input.checked = plano;
        if (plano) input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }

    _bindFrameSummary(frame, status) {
      const name = frame?.name || 'Frame unavailable';
      const subtitle = frame ? [this.activeVariant, frame.material].filter(Boolean).join(' · ') : '';
      for (const element of document.querySelectorAll('[data-lens-frame-name]')) element.textContent = name;
      for (const element of document.querySelectorAll('[data-lens-frame-variant]')) element.textContent = subtitle;
      const skuEl = document.querySelector('[data-lens-frame-sku]');
      if (skuEl) skuEl.textContent = frame ? `SKU: ${frame.sku}` : '';
      const availability = document.querySelector('[data-lens-frame-availability]');
      if (availability) {
        availability.textContent = status === 'verified' ? (frame.stock > 0 ? 'In stock' : 'Out of stock')
          : (status === 'preview' ? 'Catalog preview' : 'Unavailable');
      }
      const image = frame?.gallery?.[0];
      for (const thumbnail of document.querySelectorAll('[data-lens-frame-photo]')) {
        if (image) {
          thumbnail.src = image;
          thumbnail.alt = name;
          thumbnail.hidden = false;
        }
      }
    }

    _bindPurchaseAvailability(frame, status) {
      const notice = document.getElementById('lens-frame-status');
      const checkout = document.getElementById('lens-checkout');
      const verified = status === 'verified';
      const setMessage = (error = '') => {
        this.purchasable = !error;
        if (checkout) checkout.disabled = !!error;
        if (notice) {
          notice.textContent = error;
          notice.hidden = !error;
        }
      };
      if (status === 'missing') setMessage('This frame is no longer in the catalog. Choose another frame to continue.');
      else if (!verified || !navigator.onLine) setMessage('Reconnect and reload to check the selected frame and current prices.');
      else if (frame.stock <= 0) setMessage('This frame is out of stock. Choose another frame before checkout.');
      else if (!this.lensPrices) setMessage('Current lens prices are unavailable. Reload to try again.');
      else setMessage();

      global.addEventListener('offline', () => {
        this.framePrice = null;
        setMessage('You are offline. Reconnect and reload to check current pricing.');
        this.updateTotal();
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

          if (this.isPlanoLens()) {
            this.verificationStatus = 'PLANO_NO_RX';
          } else if (method === 'upload') {
            this.verificationStatus = 'PENDING_OPTOMETRIST_REVIEW';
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
          // stored Rx into the OD/OS grid.
          const uploadPanel = document.getElementById('rx-upload-panel');
          if (uploadPanel) uploadPanel.classList.toggle('hidden', method !== 'upload');
          if (method === 'saved') this._loadSavedRx();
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

    // A selection is provisional until storage and the clinical queue confirm it.
    _bindRxUpload() {
      const input = document.getElementById('rx-upload-input');
      const list = document.getElementById('rx-upload-list');
      const status = document.getElementById('rx-upload-status');
      if (!input || !status || input.__eyekart_bound) return;
      input.__eyekart_bound = true;
      input.multiple = false;
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Retry prescription submission';
      retry.hidden = true;
      status.after(retry);
      let documentId;
      const submit = async () => {
        const file = input.files?.[0];
        if (!file) return;
        if (!this.clinical.uploadsEnabled) {
          status.textContent = 'Prescription uploads are currently unavailable.';
          retry.hidden = false;
          input.value = '';
          if (list) list.textContent = '';
          return;
        }
        input.disabled = true;
        retry.disabled = true;
        status.textContent = 'Saving prescription and requesting review…';
        try {
          const api = new global.EyeKartApiAdapterClass('');
          const prescription = await api.uploadPrescriptionForReview(file, documentId, id => { documentId = id; });
          this.uploadedPrescriptionId = prescription.id;
          global.EyeKartStore?.setPrescriptionMode('upload');
          status.textContent = 'Prescription saved. Optometrist review requested.';
          retry.hidden = true;
        } catch (error) {
          status.textContent = documentId ? 'File saved. Review request pending. ' + error.message : error.message;
          retry.hidden = false;
        } finally {
          input.disabled = false;
          retry.disabled = false;
        }
      };
      retry.addEventListener('click', submit);
      input.addEventListener('change', () => {
        const file = input.files?.[0];
        this.uploadedPrescriptionId = undefined;
        documentId = undefined;
        retry.hidden = true;
        if (list) list.textContent = file?.name || '';
        if (file) submit();
        else status.textContent = 'No file chosen yet.';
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
      this.uploadedPrescriptionId = undefined;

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

    _showOptionPrice(input, minor) {
      if (minor == null) return;
      const price = [...(input.closest('label')?.querySelectorAll('.font-data-metric') || [])]
        .find(node => node.textContent.includes('KSh'));
      if (price) {
        const amount = new Intl.NumberFormat('en-KE', { maximumFractionDigits: 2 }).format(minor / 100);
        price.textContent = (minor ? '+ ' : '') + 'KSh ' + amount;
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

      const lensKeys = {
        single_distance: 'Single Vision (Distance)',
        single_reading: 'Single Vision (Near)',
        screen_zeropower: 'Blue Defense Plano',
        anti_fatigue: 'anti_fatigue',
        progressive: 'Free-Form Progressive'
      };
      const selectVision = value => {
        this.selectedLensKey = lensKeys[value] || 'Digital Single Vision';
        const storedPrice = this.lensPrices?.type[this.selectedLensKey];
        this.lensBasePrice = storedPrice == null ? (visionPrices[value] || 0) : storedPrice / 100;
        this.selectedLensType = visionTitles[value] || 'Digital Single Vision';
      };
      visionInputs.forEach(input => {
        this._showOptionPrice(input, this.lensPrices?.type[lensKeys[input.value] || 'Digital Single Vision']);
        if (input.checked) {
          selectVision(input.value);
        }
        if (input.__eyekart_bound) return;
        input.__eyekart_bound = true;
        input.addEventListener('change', () => {
          selectVision(input.value);
          if (input.value === 'screen_zeropower') {
            this.verificationStatus = 'PLANO_NO_RX';
          } else if (this.prescriptionMode === 'upload') {
            this.verificationStatus = 'PENDING_OPTOMETRIST_REVIEW';
          } else {
            this.verificationStatus = 'USER_ENTERED';
          }
          this._updateIndexGuidance();
          this.updateTotal();
        });
      });

      // Lens Index radio options
      const indexInputs = document.querySelectorAll(dom.lensIndexRadios || 'input[name="lens_index"]');
      const indexPrices = {
        '1.50': 0,
        '1.56': 2400,
        '1.60': 4800,
        '1.61': 5000,
        '1.67': 8200,
        '1.74': 14500
      };

      indexInputs.forEach(input => {
        this._showOptionPrice(input, this.lensPrices?.index[input.value]);
        if (input.checked) {
          this.indexPrice = (this.lensPrices?.index[input.value] ?? (indexPrices[input.value] ?? 8200) * 100) / 100;
          this.selectedIndex = input.value;
        }
        if (input.__eyekart_bound) return;
        input.__eyekart_bound = true;
        input.addEventListener('change', () => {
          this.indexPrice = (this.lensPrices?.index[input.value] ?? (indexPrices[input.value] ?? 8200) * 100) / 100;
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

        const title = label.querySelector('.font-title-md')?.textContent?.trim();
        this._showOptionPrice(cb, this.lensPrices?.coating[title]);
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
          const storedPrice = this.lensPrices?.coating[title];
          if (storedPrice != null) {
            extraCoatPrice += storedPrice / 100;
          } else if (lbl.textContent.includes('+ KSh')) {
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
      const lensAddons = this.lensBasePrice + this.effectiveIndexPrice() + this.coatingsPrice;
      const hasFramePrice = Number.isFinite(this.framePrice);
      const total = hasFramePrice && this.lensPrices ? this.framePrice + lensAddons : null;
      for (const node of document.querySelectorAll('[data-lens-frame-price]')) {
        node.textContent = hasFramePrice ? global.CatalogService.formatPriceKSh(this.framePrice) : 'Unavailable';
      }
      const addonEl = document.querySelector('[data-lens-addon-price]');
      if (addonEl) addonEl.textContent = total == null ? 'Unavailable' : global.CatalogService.formatPriceKSh(lensAddons);
      const totalEl = document.querySelector('[data-lens-total-price]');
      if (totalEl) totalEl.textContent = total == null ? 'Unavailable' : global.CatalogService.formatPriceKSh(total);

      // Update bottom bar subtitle
      const bottomBarSubtitle = document.querySelector('.fixed.bottom-0 .font-body-sm.text-xs.text-on-surface-variant');
      if (bottomBarSubtitle) {
        bottomBarSubtitle.textContent = `${this.selectedLensType} • ${this.selectedIndex} Index`;
      }

      return total;
    }

    _bindSubmitCta(frame) {
      const checkout = document.getElementById('lens-checkout');
      if (!checkout) return;
      checkout.addEventListener('click', async event => {
        event.preventDefault();
        if (!this.purchasable || this.savingCart || !navigator.onLine) return;
        if (!this.clinical.enabled && this.selectedLensKey !== 'Blue Defense Plano') return;

        if (this.prescriptionMode === 'upload' && !this.uploadedPrescriptionId && !this.isPlanoLens()) {
          global.EyeKartStore?.showToast('Submit the prescription for review before adding these lenses.', 'warning');
          return;
        }

        // Prescription Validation Rule:
        // If in manual mode, verify that any non-zero CYL has a valid AXIS (1-180)
        if (this.prescriptionMode === 'manual' && !this.isPlanoLens()) {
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

        if (this.clinical.enabled && this.selectedLensKey !== 'Blue Defense Plano') this._saveInputsToStore();
        const total = this.updateTotal();

        if (global.EyeKartStore) {
          const lensConfigData = {
            lensType: this.selectedLensKey,
            index: this.selectedIndex,
            coatings: this.selectedCoatings,
            lensPrice: this.lensBasePrice + this.effectiveIndexPrice() + this.coatingsPrice,
            prescriptionMode: this.selectedLensKey === 'Blue Defense Plano' ? 'no_rx' : this.prescriptionMode,
            prescriptionId: this.prescriptionMode === 'upload' ? this.uploadedPrescriptionId : undefined,
            verificationStatus: this.verificationStatus
          };
          global.EyeKartStore.setLensConfig(lensConfigData);

          const cartItem = {
            sku: frame.sku,
            name: frame.name,
            variant: this.activeVariant,
            lensConfig: lensConfigData,
            framePrice: this.framePrice,
            totalPrice: total,
            qty: 1
          };

          this.savingCart = true;
          checkout.disabled = true;
          try {
            const saved = await global.EyeKartStore.addCartItem(cartItem);
            if (saved) global.EyeKartRouter?.navigate('cart');
          } finally {
            this.savingCart = false;
            checkout.disabled = !this.purchasable;
          }
        }
      });
    }
  }

  const lensInstance = new LensConfiguratorEngine();
  global.EyeKartLensEngine = lensInstance;

})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
