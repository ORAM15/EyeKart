(function (global) {
  'use strict';

  const page = document.getElementById('server-customer');
  if (!page) return;
  const api = new global.EyeKartApiAdapterClass('');
  const status = document.getElementById('customer-status');
  const login = document.getElementById('customer-login');
  const recovery = document.getElementById('customer-recovery');
  const data = document.getElementById('customer-data');
  const booking = page.dataset.view === 'booking';
  const tracking = page.dataset.view === 'tracking';
  const money = new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES' });
  const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' });
  let user;
  let slots;
  let bookingKey;
  let busy = false;

  function required(result) {
    if (result.ok && result.data?.success !== false) return result.data;
    if (result.status === 401) {
      login.hidden = false;
      data.hidden = true;
      throw new Error('Sign in to continue.');
    }
    const error = result.data?.error;
    throw new Error(error?.message || (typeof error === 'string' && error) || 'Spexlens is unavailable. Try again.');
  }

  async function run(action) {
    if (busy) return;
    busy = true;
    const buttons = [...page.querySelectorAll('button')];
    buttons.forEach(button => { button.disabled = true; });
    try {
      if (navigator.onLine === false) throw new Error('Reconnect to continue.');
      await action();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = false;
      buttons.forEach(button => { button.disabled = false; });
    }
  }

  function records(selector, list, describe, empty) {
    const target = document.querySelector(selector);
    const rows = list.length ? list.map(describe) : [empty];
    target.replaceChildren(...rows.map(value => {
      const row = document.createElement('li');
      row.className = 'rounded border p-3';
      if (typeof value === 'string') row.textContent = value;
      else row.append(value);
      return row;
    }));
  }

  function trackingLink(order) {
    const link = document.createElement('a');
    link.href = '../eyekart_order_confirmation_live_nairobi_courier_tracking/code.html?order=' + encodeURIComponent(order.id);
    link.textContent = `${order.order_number} · ${money.format(order.total)} · ${order.status}`;
    return link;
  }

  async function loadTracking() {
    const select = document.getElementById('tracking-order');
    const summary = document.getElementById('tracking-status');
    const details = document.getElementById('tracking-details');
    const eventList = document.getElementById('tracking-events');
    details.replaceChildren();
    eventList.replaceChildren();
    const order = select.value;
    delete select.dataset.loaded;
    if (!order) {
      summary.textContent = 'No orders available.';
      return;
    }
    summary.textContent = 'Loading order tracking…';
    try {
      const result = required(await api.getOrderTracking(order));
      if (select.value !== order) return;
      const delivery = result.tracking;
      select.dataset.loaded = 'true';
      const label = value => value.replaceAll('_', ' ').toLowerCase();
      summary.textContent = 'Status: ' + label(delivery.status);
      for (const [key, value] of [
        ['Carrier', delivery.carrier], ['Tracking reference', delivery.trackingNumber],
        ['Delivery address', delivery.shippingAddress]
      ]) {
        if (!value) continue;
        const name = document.createElement('dt');
        name.className = 'font-bold';
        name.textContent = key;
        const text = document.createElement('dd');
        text.textContent = value;
        details.append(name, text);
      }
      records('#tracking-events', delivery.events, event => [
        label(event.to_status || 'Update'),
        event.created_at ? new Date(event.created_at).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' }) + ' EAT' : ''
      ].filter(Boolean).join(' · '), 'No delivery events recorded yet.');
    } catch (error) {
      if (select.value === order) summary.textContent = error.message;
    }
  }

  async function prepare() {
    user = await api.getCurrentUser();
    login.hidden = Boolean(user);
    if (recovery) recovery.hidden = Boolean(user);
    data.hidden = !user;
    if (!user) {
      status.textContent = 'Sign in with your Spexlens account.';
      return;
    }
    status.textContent = `Signed in as ${user.fullName || user.full_name || user.email}.`;
    if (booking) {
      data.elements.name.value = user.fullName || user.full_name || '';
      data.elements.phone.value = user.phone || '';
      data.elements.date.min = dayFormat.format(new Date());
      return;
    }
    if (tracking) {
      const [orders, health] = await Promise.all([api.getOrders(), api.checkHealth()]).then(results => results.map(required));
      document.getElementById('tracking-mode').hidden = health.mode !== 'demo';
      const select = document.getElementById('tracking-order');
      select.replaceChildren(...orders.orders.map(order => new Option(order.order_number, order.id)));
      const requested = new URLSearchParams(location.search).get('order');
      if (requested && orders.orders.some(order => order.id === requested)) select.value = requested;
      await loadTracking();
      return;
    }
    const [orders, appointments, prescriptions] = await Promise.all([
      api.getOrders(), api.getAppointments(), api.getPrescriptions()
    ]).then(results => results.map(required));
    records('#customer-orders', orders.orders, trackingLink, 'No orders yet.');
    records('#customer-appointments', appointments.appointments, appointment =>
      `${appointment.booking_reference} · ${appointment.clinic_name || 'Clinic'} · ${appointment.date_eat || ''} ${appointment.time_eat || ''} · ${appointment.status}`, 'No appointments yet.');
    records('#customer-prescriptions', prescriptions.prescriptions, prescription =>
      `${prescription.created_at?.slice(0, 10) || 'Prescription'} · ${prescription.status.replaceAll('_', ' ').toLowerCase()}`, 'No prescriptions yet.');
  }

  login.addEventListener('submit', event => {
    event.preventDefault();
    run(async () => {
      required(await api.login(login.elements.email.value, login.elements.password.value));
      login.reset();
      await prepare();
    });
  });

  document.getElementById('customer-logout')?.addEventListener('click', () => run(async () => {
    required(await api.logout());
    await prepare();
  }));

  document.getElementById('tracking-order')?.addEventListener('change', loadTracking);

  if (booking) {
    data.elements.date.addEventListener('change', async () => {
      const date = data.elements.date.value;
      const select = data.elements.slot;
      slots = [];
      bookingKey = undefined;
      select.replaceChildren(new Option('Loading available times…', ''));
      if (!date) {
        select.replaceChildren(new Option('Choose a date first', ''));
        return;
      }
      try {
        const result = required(await api.getAppointmentAvailability({ date }));
        if (date !== data.elements.date.value) return;
        slots = result.slots;
        select.replaceChildren(new Option(slots.length ? 'Select an available time' : 'No slots for this date', ''), ...slots.map(slot =>
          new Option(`${slot.time_eat} · ${slot.clinic_name}`, slot.id)
        ));
      } catch (error) {
        if (date !== data.elements.date.value) return;
        status.textContent = error.message;
        select.replaceChildren(new Option('Availability could not be loaded', ''));
      }
    });
    data.addEventListener('input', () => { bookingKey = undefined; });
    data.addEventListener('submit', event => {
      event.preventDefault();
      run(async () => {
        const slot = slots?.find(item => item.id === data.elements.slot.value);
        if (!slot) throw new Error('Choose an available clinic and time.');
        bookingKey ||= global.crypto.randomUUID();
        const { appointment } = required(await api.bookAppointment({
          clinicId: slot.clinic_id, slotId: slot.id,
          patientName: data.elements.name.value.trim(),
          patientPhone: data.elements.phone.value.trim(),
          idempotencyKey: bookingKey
        }));
        status.textContent = `Appointment ${appointment.booking_reference} recorded for ${slot.clinic_name}, ${slot.date_eat} at ${slot.time_eat}.`;
        data.hidden = true;
      });
    });
  }

  function renderLegalTab(overrideTab) {
    const legal = document.getElementById('customer-legal');
    if (!legal) return;
    const raw = overrideTab || new URLSearchParams(location.search).get('tab');
    const tab = raw === 'privacy' || raw === 'terms' || raw === 'warranty' ? raw : '';
    legal.hidden = !tab;
    legal.style.display = tab ? '' : 'none';
    for (const key of ['privacy', 'terms', 'warranty']) {
      const panel = document.getElementById('legal-' + key);
      if (panel) {
        const active = tab === key;
        panel.hidden = !active;
        panel.style.display = active ? '' : 'none';
      }
    }
    legal.querySelectorAll('[data-legal-tab]').forEach(link => {
      const active = link.dataset.legalTab === tab;
      link.setAttribute('aria-current', active ? 'page' : 'false');
    });
  }

  renderLegalTab();
  global.addEventListener('popstate', () => renderLegalTab());

  run(prepare);
})(window);
