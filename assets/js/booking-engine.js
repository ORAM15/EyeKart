/**
 * EyeKart 28-Point Clinical Exam Booking Engine
 * Manages physical clinic hubs, date/time scheduling, and patient dossier persistence.
 * Conforms to Protocol v1.1, Phase 1 Remediation.
 *
 * F06 (Wave 2) status semantics: a submitted booking is a REQUEST
 * (store status REQUESTED), not a held slot, until the clinic confirms it
 * by phone. The account Appointments tab displays REQUESTED (and legacy
 * CONFIRMED_DEMO) as "Pending — clinic confirms by phone"; only an
 * explicit CONFIRMED ever displays as Confirmed.
 *
 * F06 date/time rule: the date chips show the next 5 real calendar days
 * (rewritten at init — the static markup carried frozen November dates)
 * and time buttons are only offered inside clinic hours (Mon–Sat
 * 08:30–19:30, Sun 10:00–17:00 EAT, 45-minute exams). No slot inventory
 * is invented: no "N left", no "Booked" slots, no live-sync counts.
 *
 * QA2 (guarded, not built here — see docs/enterprise/TASKS.md QA2): the
 * saved-request ref is created in EyeKartStore.bookAppointment()
 * (assets/js/eyekart-store.js) and, as a fallback, in
 * bookingConfirmation() in eyekart-actions.js. The QA2 guard refuses
 * offline submissions at both call sites plus inside bookAppointment()
 * itself — so this engine's direct bookAppointment() call (below) is
 * covered too. NOTE (found during QA2): _bindBookingConfirmation binds
 * 'button[onclick*="alert"]' but NO page carries such a button, so that
 * call site is currently dead in the browser; the live submission paths
 * are the 'booking-confirm' action case and the 'booking-form' submit
 * handler in eyekart-actions.js. Do not revive the engine binding
 * without routing it through the same guard.
 * QA6 plug-in (separate slice): when the backend lands, this engine's
 * picks feed EyeKartApiAdapter.getAppointmentAvailability() /
 * bookAppointment() / getAppointments() / cancelAppointment() /
 * rescheduleAppointment() (assets/js/eyekart-api-adapter.js); the store
 * currently saves requests on-device only.
 */
(function (global) {
  'use strict';

  // F06: label for a day offset from today, e.g. 'Today, 3 Dec',
  // 'Tomorrow, 4 Dec', 'Saturday, 5 Dec'.
  function dateLabel(offset) {
    var d = new Date(Date.now() + offset * 86400000);
    var mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
    var day = d.getDate() + ' ' + mon;
    if (offset === 0) return 'Today, ' + day;
    if (offset === 1) return 'Tomorrow, ' + day;
    var wd = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()];
    return wd + ', ' + day;
  }

  class BookingEngine {
    constructor() {
      // F06: defaults match the booking page's pre-selected state (Sarit
      // Centre Atelier, lead Dr. Kevin Omondi, tomorrow, 10:30 AM). The
      // old defaults named a 'Sarit Centre Precision Clinic' that does
      // not exist on the page and lead 'Dr. Farida Onyango', who is the
      // Westlands lead — so a submit without clicking a card named the
      // wrong clinic and the wrong practitioner.
      this.selectedClinic = {
        id: 'sarit_centre',
        name: 'Sarit Centre Atelier',
        lead: 'Dr. Kevin Omondi, MCOptom',
        address: 'Ground Floor, New Wing • Karuna Rd, Westlands'
      };
      this.selectedDate = dateLabel(1);
      this.selectedTime = '10:30 AM';
      this.selectedOptometrist = 'Dr. Kevin Omondi, MCOptom';
    }

    init() {
      console.info('[EyeKart Booking] Initializing Clinical Exam Booking Engine...');
      const DOM = (global.EyeKartDOMMap && global.EyeKartDOMMap.booking) || {};

      this._bindClinicSelection(DOM);
      this._bindClinicRadios();
      this._initDateChips(DOM);
      this._bindDateSelection(DOM);
      this._bindTimeSlots(DOM);
      this._bindBookingConfirmation(DOM);
    }

    // F06: rewrite the static date chips to the next 5 real calendar days.
    // The markup ships frozen November demo dates ("Today, 15 Nov"); the
    // chips are the date picker, so they must show real upcoming days.
    // Idempotent (data-ek-f06-dates) — init() can run twice (homepage
    // form + booking page bootstrap) without re-anchoring the labels.
    _initDateChips(dom) {
      const chips = document.querySelectorAll(dom.dateChips || 'button[onclick*="selectDate"]');
      if (!chips.length) return;
      if (chips[0].dataset && chips[0].dataset.ekF06Dates) return;
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      chips.forEach((chip, i) => {
        if (i > 4) return;
        const d = new Date(Date.now() + i * 86400000);
        const lines = chip.querySelectorAll('p');
        if (lines.length >= 2) {
          lines[0].textContent = i === 0 ? 'Today' : (i === 1 ? 'Tomorrow' : weekdays[d.getDay()]);
          lines[1].textContent = d.getDate() + ' ' + months[d.getMonth()];
          if (lines.length >= 3 && lines[2].textContent.trim() !== 'Recommended') {
            lines[2].textContent = 'Request';
          }
        }
        chip.setAttribute('onclick', "selectDate(this, '" + dateLabel(i) + "')");
        if (chip.dataset) {
          chip.dataset.ekF06Dates = '1';
          chip.dataset.ekDate = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        }
      });
      // The pre-selected chip is tomorrow (index 1): sync the engine state
      // and the dossier line to the real date, then apply its hours rule.
      this.selectedDate = dateLabel(1);
      if (typeof global.updateDatetimeDossier === 'function') {
        try { global.updateDatetimeDossier(this.selectedTime); } catch (e) { /* ignore */ }
      }
      const sel = chips[1];
      if (sel && sel.dataset && sel.dataset.ekDate) {
        this._applyHoursForDate(new Date(sel.dataset.ekDate + 'T12:00:00'));
      }
    }

    // F06: only offer times inside clinic hours for the chosen day.
    // Mon–Sat 08:30–19:30, Sun 10:00–17:00 (EAT); exams run 45 minutes,
    // so a start time must leave the exam finishing by close. Times
    // outside the day's hours are disabled, never silently booked.
    // Returns the first enabled time button (or null).
    _applyHoursForDate(dateObj) {
      if (!dateObj || isNaN(dateObj.getTime())) return null;
      const isSunday = dateObj.getDay() === 0;
      const openMin = isSunday ? 600 : 510;   // 10:00 / 08:30
      const lastStart = isSunday ? 975 : 1125; // 16:15 / 18:45 (45-min exam ends at close)
      let firstEnabled = null;
      document.querySelectorAll('#stage-datetime .grid button').forEach(btn => {
        const m = (btn.textContent || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
        if (!m) return;
        let mins = (parseInt(m[1], 10) % 12) * 60 + parseInt(m[2], 10);
        if (/PM/i.test(m[3])) mins += 720;
        const allowed = mins >= openMin && mins <= lastStart;
        btn.disabled = !allowed;
        btn.classList.toggle('opacity-40', !allowed);
        btn.classList.toggle('cursor-not-allowed', !allowed);
        if (allowed && !firstEnabled) firstEnabled = btn;
      });
      const note = document.getElementById('ek-hours-note');
      if (note) {
        note.textContent = isSunday
          ? 'Sunday hours 10:00–17:00 (EAT) — morning and evening times outside those hours are not offered. Requested times are confirmed by the clinic by phone.'
          : 'Clinic hours: Mon–Sat 08:30–19:30, Sun 10:00–17:00 (EAT). Times below are requested times — the clinic confirms by phone.';
      }
      // If the currently selected time fell outside the new day's hours,
      // move the request to the first offered time (a real click, so the
      // dossier and the actions layer stay in sync).
      if (firstEnabled) {
        const selTime = (this.selectedTime || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
        let selMins = -1;
        if (selTime) {
          selMins = (parseInt(selTime[1], 10) % 12) * 60 + parseInt(selTime[2], 10);
          if (/PM/i.test(selTime[3])) selMins += 720;
        }
        if (selMins < openMin || selMins > lastStart) {
          try { firstEnabled.click(); } catch (e) { /* ignore */ }
        }
      }
      return firstEnabled;
    }

    /**
     * Clinic radio cards (homepage / spatial booking forms) carry the choice in
     * `input[name="clinic_location"]`. Nothing else reads those radios, so the
     * dispatcher (`gatherBooking` in eyekart-actions.js) used to fall back to
     * 'Sarit Centre Atelier' no matter which card was picked. The
     * dispatcher reads its clinic from localStorage key `eyekart-clinic`
     * (via savedClinic()), so a radio pick is written to that same key here —
     * and the checked radio is honoured on load when no clinic was saved yet
     * (e.g. via the header location picker, which must keep winning).
     */
    _bindClinicRadios() {
      const radios = document.querySelectorAll('input[name="clinic_location"]');
      if (!radios.length) return;

      const clinicNameFromRadio = (radio) => {
        const card = radio.closest('.clinic-radio-card') || radio.closest('div');
        const nameEl = card ? card.querySelector('h3, h4, .font-bold') : null;
        return nameEl ? nameEl.textContent.trim() : '';
      };

      // The radios name no lead doctor, so map the clinic to its lead
      // from the same demo data the booking page uses (Westlands ->
      // Dr. Farida Maina, Sarit -> Dr. Kevin Omondi, Junction ->
      // Dr. Amina Patel, Village Market -> Dr. David Kiprop). Without
      // this the request kept the engine's default practitioner no
      // matter which clinic the radio picked.
      const LEADS = [['Westlands', 'Dr. Farida Maina, OD'], ['Sarit', 'Dr. Kevin Omondi, MCOptom'], ['Junction', 'Dr. Amina Patel, OD'], ['Village Market', 'Dr. David Kiprop, OD']];
      const saveRadioClinic = (radio) => {
        const name = clinicNameFromRadio(radio);
        if (!name) return;
        this.selectedClinic.name = name;
        const lead = LEADS.find(([k]) => name.includes(k));
        if (lead) this.selectedOptometrist = lead[1];
        const card = radio.closest('.clinic-radio-card') || radio.closest('div');
        const addrEl = card ? card.querySelector('p') : null;
        if (addrEl) this.selectedClinic.address = addrEl.textContent.trim();
        try { global.localStorage.setItem('eyekart-clinic', name); } catch (e) { /* ignore */ }
        this._syncToStore();
      };

      radios.forEach(radio => {
        if (radio.__eyekart_bound) return;
        radio.__eyekart_bound = true;
        radio.addEventListener('change', () => {
          if (radio.checked) saveRadioClinic(radio);
        });
      });

      // Honour the radio that is already checked on load, but only when no
      // clinic was saved before (a header-picker choice must not be undone).
      let saved = null;
      try { saved = global.localStorage.getItem('eyekart-clinic'); } catch (e) { /* ignore */ }
      if (!saved) {
        const checked = document.querySelector('input[name="clinic_location"]:checked');
        if (checked) saveRadioClinic(checked);
      }
    }

    _bindClinicSelection(dom) {
      const clinicCards = document.querySelectorAll(dom.clinicCards || '[onclick*="selectClinic"]');
      // F06: the card's onclick carries (name, lead, address) — the lead
      // is the practitioner for that clinic, so picking a clinic also
      // picks its practitioner for the submitted request. The old code
      // only read the name/address and left the engine's practitioner at
      // its (wrong) default.
      const pickFromCard = (card) => {
        const oc = card.getAttribute('onclick') || '';
        const m = oc.match(/selectClinic\s*\(\s*this\s*,\s*'([^']+)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'/);
        if (m) {
          this.selectedClinic.name = m[1];
          if (m[2]) { this.selectedClinic.lead = m[2]; this.selectedOptometrist = m[2]; }
          if (m[3]) this.selectedClinic.address = m[3];
          return true;
        }
        const nameEl = card.querySelector('h3, h4, .font-bold');
        const addrEl = card.querySelector('p, .text-on-surface-variant');
        if (nameEl) this.selectedClinic.name = nameEl.textContent.trim();
        if (addrEl) this.selectedClinic.address = addrEl.textContent.trim();
        return false;
      };
      clinicCards.forEach(card => {
        if (card.__eyekart_bound) return;
        card.__eyekart_bound = true;
        card.addEventListener('click', () => {
          pickFromCard(card);
          this._syncToStore();
        });
      });

      // Honour the card that is already selected on load (the Sarit card
      // ships pre-selected with border-primary), but only when no clinic
      // was saved before — a header-picker choice must not be undone.
      // Without this, submitting without clicking a card names the stale
      // clinic saved from an earlier visit (e.g. Westlands) instead of
      // the card the page shows as selected.
      let saved = null;
      try { saved = global.localStorage.getItem('eyekart-clinic'); } catch (e) { /* ignore */ }
      if (!saved) {
        const preselected = Array.from(clinicCards).find(card => (card.className || '').indexOf('border-primary') !== -1);
        if (preselected) {
          pickFromCard(preselected);
          this._syncToStore();
        }
      }
    }

    _bindDateSelection(dom) {
      const dateChips = document.querySelectorAll(dom.dateChips || 'button[onclick*="selectDate"]');
      dateChips.forEach(chip => {
        if (chip.__eyekart_bound) return;
        chip.__eyekart_bound = true;
        chip.addEventListener('click', () => {
          const match = chip.getAttribute('onclick')?.match(/selectDate\s*\(\s*this\s*,\s*['"]([^'"]+)['"]/);
          if (match) {
            this.selectedDate = match[1];
          } else {
            this.selectedDate = chip.textContent.trim().replace(/\s+/g, ' ');
          }
          // F06: the chosen day's clinic hours decide which times are
          // offered (Sunday 10:00–17:00, other days 08:30–19:30).
          if (chip.dataset && chip.dataset.ekDate) {
            this._applyHoursForDate(new Date(chip.dataset.ekDate + 'T12:00:00'));
          }
          this._syncToStore();
        });
      });
    }

    _bindTimeSlots(dom) {
      const timeSlots = document.querySelectorAll(dom.timeChips || 'button[onclick*="selectTime"]');
      timeSlots.forEach(slot => {
        if (slot.__eyekart_bound) return;
        slot.__eyekart_bound = true;
        slot.addEventListener('click', () => {
          const match = slot.getAttribute('onclick')?.match(/selectTime\s*\(\s*this\s*,\s*['"]([^'"]+)['"]/);
          if (match) {
            this.selectedTime = match[1];
          } else {
            this.selectedTime = slot.textContent.trim();
          }
          this._syncToStore();
        });
      });
    }

    _syncToStore() {
      // The dispatcher reads the booking clinic from localStorage key
      // `eyekart-clinic` (via savedClinic()), so every clinic/date/time pick
      // the engine records is mirrored there — otherwise a clinic card picked
      // on the booking page would not be the clinic named in the confirmation.
      try { global.localStorage.setItem('eyekart-clinic', this.selectedClinic.name); } catch (e) { /* ignore */ }
      if (global.EyeKartStore && global.EyeKartStore.state) {
        if (!global.EyeKartStore.state.appointment) {
          global.EyeKartStore.state.appointment = {};
        }
        global.EyeKartStore.state.appointment.clinic = this.selectedClinic.name;
        global.EyeKartStore.state.appointment.date = this.selectedDate;
        global.EyeKartStore.state.appointment.time = this.selectedTime;
        global.EyeKartStore._saveState();
      }
    }

    _bindBookingConfirmation(dom) {
      const confirmBtns = document.querySelectorAll(dom.confirmBookingBtn || 'button[onclick*="alert"]');
      confirmBtns.forEach(btn => {
        if (btn.__eyekart_bound) return;
        btn.__eyekart_bound = true;
        btn.addEventListener('click', () => {
          const nameInput = document.querySelector('input[name="patient_name"], input[placeholder*="Full Name" i]');
          const phoneInput = document.querySelector('input[name="patient_phone"], input[placeholder*="Phone" i], input[type="tel"]');

          // Launch sprint 2026-12-07: NEVER silently book under a
          // fabricated patient. The old fallback minted the booking as
          // 'Zawadi Kamau' / '+254 712 345 678' when the fields were
          // empty — a real clinic request under a fake identity. This
          // binding is currently dead in the browser (no page carries a
          // button[onclick*="alert"]; the live paths are the
          // 'booking-confirm' action and 'booking-form' submit in
          // eyekart-actions.js, which already refuse empty name/phone
          // via validateBooking). If this binding is ever revived, empty
          // fields must refuse the same way — not invent a patient.
          const patientName = nameInput && nameInput.value.trim() ? nameInput.value.trim() : '';
          const phone = phoneInput && phoneInput.value.trim() ? phoneInput.value.trim() : '';
          if (!patientName || !phone) {
            if (global.EyeKartStore && global.EyeKartStore.showToast) {
              global.EyeKartStore.showToast('Please enter the patient name and phone number to book — demo details are never used for a real booking.', 'info');
            }
            return;
          }

          // F06: the practitioner and service the page shows in the
          // dossier are the ones the user picked (selectDoctor /
          // selectTier update #dossier-clinician / #dossier-package).
          // The engine never bound the doctor/tier cards, so read the
          // dossier at submit time instead of trusting the defaults.
          const clinicianEl = document.querySelector('#dossier-clinician');
          const packageEl = document.querySelector('#dossier-package');
          if (global.EyeKartStore) {
            global.EyeKartStore.bookAppointment({
              clinicId: this.selectedClinic.id,
              clinicName: this.selectedClinic.name,
              address: this.selectedClinic.address,
              date: this.selectedDate,
              time: this.selectedTime,
              optometrist: (clinicianEl && clinicianEl.textContent.trim()) || this.selectedOptometrist,
              service: (packageEl && packageEl.textContent.trim()) || 'Signature 28-Point Exam',
              patient: {
                name: patientName,
                phone: phone
              }
            });
          }
        });
      });
    }
  }

  global.EyeKartBooking = new BookingEngine();

})(typeof window !== 'undefined' ? window : this);
