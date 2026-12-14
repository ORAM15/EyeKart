(function () {
  'use strict';

  const recovery = document.querySelector('[data-password-recovery]');
  if (!recovery) return;
  const endpoint = '/api/auth/password-reset/';
  const requestForm = recovery.querySelector('[data-reset-request]');
  const confirmForm = recovery.querySelector('[data-reset-confirm]');
  const status = recovery.querySelector('[role="status"]');

  async function reset(stage, form, success) {
    const button = form.querySelector('button[type="submit"]');
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = 'Submitting…';
    try {
      const response = await fetch(endpoint + stage, {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(new FormData(form)))
      });
      if (response.status === 429) {
        status.textContent = 'Too many attempts. Wait before trying again.';
      } else if (response.ok) {
        status.textContent = success;
        if (stage === 'confirm') form.reset();
      } else {
        status.textContent = stage === 'confirm' && response.status === 400
          ? 'Check the recovery code and new password, then try again.'
          : 'Password recovery is unavailable. Try again later.';
      }
    } catch {
      status.textContent = 'Could not reach Spexlens. Reconnect and try again.';
    } finally {
      button.disabled = false;
    }
  }

  requestForm.addEventListener('submit', event => {
    event.preventDefault();
    reset('request', requestForm, 'If the demo account can be recovered, its code will appear in the private demo mailbox.');
  });
  confirmForm.addEventListener('submit', event => {
    event.preventDefault();
    reset('confirm', confirmForm, 'Password updated. Sign in again with your new password.');
  });

  fetch(endpoint + 'status', { credentials: 'same-origin', cache: 'no-store' })
    .then(response => response.ok && response.json())
    .then(result => { recovery.hidden = result?.enabled !== true; })
    .catch(() => {});
})();
