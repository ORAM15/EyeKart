(function (global) {
  'use strict';

  const page = document.getElementById('server-checkout');
  if (!page) return;

  const api = new global.EyeKartApiAdapterClass('');
  const status = document.getElementById('checkout-status');
  const login = document.getElementById('checkout-login');
  const form = document.getElementById('checkout-quote');
  const review = document.getElementById('checkout-review');
  const lines = document.getElementById('checkout-lines');
  const total = document.getElementById('checkout-total');
  const pay = document.getElementById('checkout-pay');
  const money = new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES' });
  let pending;
  let busy = false;

  function checkOnline() {
    if (navigator.onLine === false) throw new Error('Reconnect to continue checkout.');
  }

  function required(result) {
    if (result.ok && result.data?.success !== false) return result.data;
    const error = result.data?.error;
    throw new Error(error?.message || (typeof error === 'string' && error) || result.data?.message || 'Spexlens is unavailable. Try again.');
  }

  async function run(action) {
    if (busy) return;
    busy = true;
    const controls = [...page.querySelectorAll('button, input')];
    controls.forEach(control => { control.disabled = true; });
    try {
      checkOnline();
      await action();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = false;
      controls.forEach(control => { control.disabled = false; });
    }
  }

  async function prepare() {
    const health = required(await api.checkHealth());
    if (health.mode !== 'demo') {
      status.textContent = 'Online checkout is currently unavailable.';
      return;
    }
    const user = await api.getCurrentUser();
    login.hidden = Boolean(user);
    form.hidden = !user;
    status.textContent = user
      ? 'Demonstration checkout. No payment will be collected.'
      : 'Sign in to review and place your demo order.';
  }

  login.addEventListener('submit', event => {
    event.preventDefault();
    run(async () => {
      required(await api.login(login.elements.email.value, login.elements.password.value));
      login.reset();
      await prepare();
    });
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    run(async () => {
      if (pending?.order || pending?.orderRequested) return;
      const items = (global.EyeKartStore?.getCart().items || []).map(({ sku, variant, qty, lensConfig }) => (
        { sku, variant, qty, lensConfig }
      ));
      if (!items.length) throw new Error('Your bag is empty. Add a frame before checking out.');
      const { quote } = required(await api.getCheckoutQuote({
        items, promotionCode: form.elements.promotion.value.trim()
      }));
      pending = { quote, address: form.elements.address.value.trim(), key: global.crypto.randomUUID() };
      lines.replaceChildren(...quote.items.map(item => {
        const line = document.createElement('li');
        line.textContent = `${item.name} × ${item.qty} — ${money.format(item.totalPrice)}`;
        return line;
      }));
      total.textContent = `Total ${money.format(quote.total)}${quote.discountAmount ? ' · Discount ' + money.format(quote.discountAmount) : ''}`;
      review.hidden = false;
      status.textContent = 'Review your server-calculated total, then confirm to simulate payment.';
    });
  });

  form.addEventListener('input', () => {
    if (pending && !pending.orderRequested) {
      pending = undefined;
      review.hidden = true;
    }
  });

  pay.addEventListener('click', () => {
    run(async () => {
      if (!pending) return;
      status.textContent = 'Submitting the demo order…';
      if (!pending.order) {
        pending.orderRequested = true;
        form.hidden = true;
        const result = await api.createOrder({
          quoteId: pending.quote.id,
          deliveryAddress: pending.address,
          idempotencyKey: pending.key
        });
        if (!result.ok && [400, 409, 422].includes(result.status)) {
          pending = undefined;
          form.hidden = false;
          review.hidden = true;
        }
        const order = required(result).order;
        pending.order = order;
        global.EyeKartStore?.clearCart();
      }
      const reference = pending.order.order_number;
      status.textContent = `Order ${reference} saved. Recording simulated payment…`;
      try {
        if (!pending.attemptId) {
          const payment = required(await api.initiateDemoPayment({
            orderId: pending.order.id,
            idempotencyKey: pending.key
          }));
          pending.attemptId = payment.attempt.attemptId;
        }
        required(await api.confirmDemoPayment(pending.attemptId));
      } catch (error) {
        pay.textContent = 'Retry simulated payment';
        throw new Error(`Order ${reference} saved. ${error.message}`);
      }
      status.textContent = `Order ${reference} saved and simulated payment recorded. No money was collected.`;
      review.hidden = true;
      pending = undefined;
    });
  });

  run(prepare);
})(window);
