(function (global) {
  'use strict';

  const page = document.getElementById('server-customer');
  if (!page) return;
  const api = new global.EyeKartApiAdapterClass('');
  const status = document.getElementById('customer-status');
  const login = document.getElementById('customer-login');
  const data = document.getElementById('customer-data');
  const booking = page.dataset.view === 'booking';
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
    throw new Error(error?.message || (typeof error === 'string' && error) || 'EyeKart is unavailable. Try again.');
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
      row.textContent = value;
      return row;
    }));
  }

  async function prepare() {
    user = await api.getCurrentUser();
    login.hidden = Boolean(user);
    data.hidden = !user;
    if (!user) {
      status.textContent = 'Sign in with your EyeKart account.';
      return;
    }
    status.textContent = `Signed in as ${user.full_name || user.email}.`;
    if (booking) {
      data.elements.name.value = user.full_name || '';
      data.elements.phone.value = user.phone || '';
      data.elements.date.min = dayFormat.format(new Date());
      return;
    }
    const [orders, appointments, prescriptions] = await Promise.all([
      api.getOrders(), api.getAppointments(), api.getPrescriptions()
    ]).then(results => results.map(required));
    records('#customer-orders', orders.orders, order =>
      `${order.order_number} · ${money.format(order.total)} · ${order.status}`, 'No orders yet.');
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

  run(prepare);
})(window);
