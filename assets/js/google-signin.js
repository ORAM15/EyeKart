// Spexlens customer identity. No Google code or requests until an explicit
// action. The server binds a short-lived challenge to the browser and user.
(function () {
  'use strict';
  const entry = document.querySelector('[data-google-entry]');
  if (!entry) return;
  const account = document.querySelector('[data-google-account]');
  const status = account?.querySelector('[data-session-status]');
  const message = document.createElement('p');
  message.setAttribute('role', 'status');
  entry.append(message);

  async function api(path, data) {
    const response = await fetch('/api/' + path, {
      credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(15000),
      ...(data ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {})
    });
    const result = await response.json();
    if (!response.ok || !result.success) {
      throw new Error(result.error?.message || result.error || 'Please try again.');
    }
    return result;
  }

  function explain(target, error) {
    target.textContent = error.name === 'Error' ? error.message : 'Service unavailable. Please try again.';
  }

  async function submit(button, path, data, feedback) {
    button.disabled = true;
    feedback.textContent = 'Working…';
    try {
      await api(path, data);
      if (path === 'auth/logout' || path === 'auth/google/revoke') {
        window.EyeKartPWA?.purgeCaches?.();
      }
      // Checkout rechecks the server session and keeps the local guest bag.
      location.reload();
    } catch (error) {
      button.disabled = false;
      explain(feedback, error);
    }
  }

  function showSession(session) {
    if (!session.signedIn) {
      status.textContent = 'Signed out';
      const form = account.querySelector('[data-session-form]');
      form.hidden = false;
      form.addEventListener('submit', event => {
        event.preventDefault();
        submit(form.querySelector('button'), 'auth/login', Object.fromEntries(new FormData(form)), status);
      });
      return;
    }
    status.textContent = 'Signed in as ' + session.email;
    account.querySelector('[data-session-actions]').hidden = false;
    account.querySelector('[data-logout]').onclick = e => submit(e.currentTarget, 'auth/logout', {}, status);
    account.querySelector('[data-revoke]').onclick = e => submit(e.currentTarget, 'auth/google/revoke', {}, status);
  }

  function loadGoogle() {
    if (window.google?.accounts?.id) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const fail = () => reject(new Error('Google could not load. Try again or use password sign-in.'));
      const timer = setTimeout(fail, 10000);
      script.onload = () => { clearTimeout(timer); resolve(); };
      script.onerror = () => { clearTimeout(timer); fail(); };
      script.src = 'https://accounts.google.com/gsi/client';
      document.head.append(script);
    });
  }

  async function setup() {
    const session = account ? await api('auth/google/status') : { signedIn: false };
    if (account) showSession(session);
    const config = await api('google/client-config');
    if (!config.googleSignInEnabled && (!session.linked || session.needsPassword)) {
      if (account) message.textContent = 'Google sign-in is unavailable until setup is complete.';
      return;
    }

    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'rounded border px-4 py-2 font-medium';
    action.textContent = session.needsPassword ? 'Verify Google to set password' : session.linked ? 'Disconnect Google' : session.signedIn ? 'Connect Google' : 'Use Google sign-in';
    const password = document.createElement('input');
    if (session.signedIn) {
      message.textContent = session.needsPassword
        ? 'To disconnect Google, set a password first. Other sessions will be signed out.'
        : session.linked
        ? 'Google connected. A working Spexlens password is required to disconnect.'
        : 'Use a Google account with the same email as your Spexlens account.';
      const label = document.createElement('label');
      label.textContent = session.needsPassword ? 'New Spexlens password (8–256 characters)' : 'Confirm your Spexlens password';
      label.className = 'block';
      password.type = 'password';
      password.autocomplete = session.needsPassword ? 'new-password' : 'current-password';
      if (session.needsPassword) password.minLength = 8;
      password.maxLength = 256;
      password.className = 'block rounded border p-2 w-full max-w-sm';
      password.required = true;
      label.append(password);
      entry.append(label);
    }
    const button = document.createElement('div');
    entry.append(action, button);
    action.onclick = async () => {
      if (session.signedIn && !password.reportValidity()) return;
      if (session.linked && !session.needsPassword) {
        return submit(action, 'auth/google/unlink', { currentPassword: password.value }, message);
      }
      action.disabled = true;
      message.textContent = 'Preparing Google sign-in…';
      try {
        await loadGoogle();
        const { nonce } = await api(session.needsPassword ? 'auth/google/nonce?purpose=password' : 'auth/google/nonce');
        const gis = window.google.accounts.id;
        gis.initialize({
          client_id: config.clientId, nonce, auto_select: false,
          callback: ({ credential }) => {
            button.replaceChildren();
            action.hidden = false;
            const payload = { idToken: credential };
            if (session.needsPassword) {
              payload.newPassword = password.value;
              return submit(action, 'auth/google/password', payload, message);
            }
            if (session.signedIn) payload.currentPassword = password.value;
            submit(action, session.signedIn ? 'auth/google/link' : 'auth/google', payload, message);
          }
        });
        gis.renderButton(button, { theme: 'outline', size: 'large' });
        message.textContent = 'Continue with your Google account.';
        action.hidden = true;
      } catch (error) {
        action.disabled = false;
        explain(message, error);
      }
    };
  }
  setup().catch(error => explain(status?.textContent === 'Checking session…' ? status : message, error));
})();
