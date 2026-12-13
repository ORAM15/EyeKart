(() => {
  'use strict';

  const business = window.SpexlensBusinessAuthority.customerFacing;
  const endpoint = '/api/admin/google/hub';
  const get = id => document.getElementById(id);
  const names = {
    drive: 'Drive', sheets: 'Sheets', docs: 'Docs', calendar: 'Calendar',
    forms: 'Forms', gmail: 'Gmail', analytics: 'Analytics'
  };
  const date = new Intl.DateTimeFormat('en-KE', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Nairobi'
  });
  const when = value => value && Number.isFinite(Date.parse(value)) ? date.format(new Date(value)) : 'No success yet';
  const human = value => String(value || 'unknown').toLowerCase().replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
  const label = key => Object.hasOwn(names, key) ? names[key] : human(key);
  const dialog = document.querySelector('dialog');
  let hub;
  let busy = false;

  document.title += ' · ' + business.tradingName;
  document.querySelector('.email').textContent = business.contactEmail;
  function node(tag, text, className) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (className) el.className = className;
    return el;
  }

  function message(text, error = false) {
    get('message').textContent = text;
    get('message').classList.toggle('bad', error);
  }

  function status(value) {
    const key = String(value).toLowerCase();
    const badge = node('span', human(value), 'state');
    if (['connected', 'sent', 'succeeded', 'done', 'completed'].includes(key)) badge.classList.add('good');
    if (['pending', 'running', 'synchronizing', 'queued'].includes(key)) badge.classList.add('active');
    if (/fail|dead|ambiguous|degraded|quota/.test(key)) badge.classList.add('bad');
    return badge;
  }

  function button(title, action, params) {
    const el = node('button', title);
    Object.assign(el.dataset, { action }, params);
    return el;
  }

  function table(id, headers, rows, empty) {
    const wrapper = get(id);
    if (!rows.length) {
      wrapper.replaceChildren(node('p', empty));
      return;
    }
    const grid = node('table');
    const head = grid.createTHead().insertRow();
    for (const title of headers) {
      const cell = node('th', title);
      cell.scope = 'col';
      head.append(cell);
    }
    const body = grid.createTBody();
    for (const row of rows) {
      const tr = body.insertRow();
      row.forEach((content, index) => {
        const cell = tr.insertCell();
        if (index > 0 && headers[index] !== 'Action') cell.dataset.label = headers[index];
        cell.append(content ?? '—');
      });
    }
    wrapper.replaceChildren(grid);
  }

  function renderQueue() {
    const query = get('search').value.trim().toLowerCase();
    const filter = get('state').value;
    const rows = hub.jobs.filter(job => {
      const key = [job.service, job.kind, job.entity_id, job.id].join(' ').toLowerCase();
      return (!filter || job.status === filter) && key.includes(query);
    }).map(job => {
      const title = node('div', label(job.service) + ' · ' + human(job.kind));
      title.append(node('small', job.entity_id), node('small', 'Job ' + job.id));
      const state = node('div');
      state.append(status(job.status));
      if (job.last_error) state.append(node('small', job.last_error));
      let action = '—';
      if (['failed', 'dead'].includes(job.status)) action = button('Retry', 'retry', { id: job.id });
      if (job.status === 'ambiguous') action = button('Reconcile', 'reconcile', { id: job.id });
      return [title, state, job.attempts, when(job.updated_at), action];
    });
    table('queue', ['Job', 'State', 'Attempts', 'Updated · Nairobi', 'Action'], rows,
      hub.jobs.length ? 'No recent jobs match those filters.' : 'No synchronization jobs yet.');
  }

  function render() {
    const { services, account, jobs, resources, audit, quota, counts } = hub;
    get('account').textContent = account.email || human(account.state);
    get('mode').textContent = hub.enabled ? 'Sandbox · Sync enabled' : 'Sandbox · Sync paused';
    get('revoke').hidden = !account.email && account.state !== 'REVOCATION_PENDING';
    get('connect').textContent = account.email ? 'Manage access' : 'Set up access';
    get('connected').textContent = services.filter(s => s.status.toLowerCase() === 'connected').length + ' / ' + services.length;
    get('pending').textContent = counts.pending;
    get('failed').textContent = counts.failed;
    const successes = services.map(row => row.last_success_at).filter(Boolean);
    get('last').textContent = when(successes.sort((a, b) => Date.parse(b) - Date.parse(a))[0]);
    const rows = services.map(s => {
      const service = node('div', label(s.service));
      service.append(node('small', account.services.includes(s.service) ? 'Access granted' : 'Access required'));
      const control = button(s.enabled ? 'Disable' : 'Enable', s.enabled ? 'disable' : 'enable', { service: s.service });
      control.setAttribute('aria-label', control.textContent + ' ' + label(s.service));
      return [service, status(s.status), when(s.last_success_at), control];
    });
    table('connections', ['Service', 'Status', 'Last success · Nairobi', 'Action'], rows, 'No services available.');
    const filter = get('state');
    const previous = filter.value;
    filter.replaceChildren(new Option('All states', ''));
    for (const value of new Set(jobs.map(job => job.status))) filter.add(new Option(human(value), value));
    if (jobs.some(job => job.status === previous)) filter.value = previous;
    renderQueue();
    const bytes = value => (Number(value) / 1e9).toLocaleString('en-KE', { maximumFractionDigits: 2 }) + ' GB';
    get('quota').textContent = quota?.usage == null ? 'Drive storage has not been checked.' :
      'Drive storage · ' + bytes(quota.usage) + (quota.limit ? ' of ' + bytes(quota.limit) : ' used');
    const links = resources.map(item => {
      let target;
      try { target = new URL(item.url); } catch { /* No authorized provider link. */ }
      if (!['https://drive.google.com', 'https://docs.google.com', 'https://calendar.google.com'].includes(target?.origin)) {
        return [label(item.service), item.resource_key, 'Link unavailable'];
      }
      const link = node('a', 'Open in ' + label(item.service));
      link.href = target.href;
      link.rel = 'noopener noreferrer';
      link.target = '_blank';
      return [label(item.service), item.resource_key, link];
    });
    table('files', ['Service', 'Resource', 'Action'], links, 'No private resources have been registered.');
    table('audit', ['Action', 'Time · Nairobi'], audit.map(a => [human(a.action), when(a.created_at)]), 'No recorded actions.');
    const {periods, stock, traffic, items, feedback} = hub.reports;
    get('ratings').textContent = feedback.ratings ? feedback.average + ' / 5 from ' + feedback.ratings + ' ratings in the last 90 days.' : 'No ratings in the last 90 days.';
    table('periods',['Period','Orders','Verified sales · KES'],periods.map(r=>[human(r.period),r.orders,Number(r.verified_kes).toLocaleString('en-KE')]),'No orders.');
    get('stock').textContent = stock.low + ' of ' + stock.active + ' active products have three or fewer units available.';
    table('items',['SKU','Units ordered · excluding cancellations'],items.map(r=>[r.sku,r.units]),'No order lines yet.');
    get('traffic').textContent = traffic ? traffic.sessions + ' sessions and ' + traffic.purchases +
      ' purchases over seven complete days. Checked ' + when(traffic.recorded_at) : 'No authorized traffic report yet.';
    get('login').hidden = true;
    get('dashboard').hidden = false;
    get('logout').hidden = false;
  }

  function clearAccess(signedIn = false) {
    hub = null;
    dialog.close();
    get('dashboard').hidden = true;
    get('login').hidden = signedIn;
    get('logout').hidden = !signedIn;
    for (const id of ['ratings','periods','stock','traffic','items','connections', 'queue', 'audit', 'files', 'account', 'last', 'quota', 'choices']) get(id).replaceChildren();
    get('search').value = '';
    get('state').replaceChildren();
  }

  async function request(path, body) {
    const headers = { Accept: 'application/json' };
    if (body) headers['Content-Type'] = 'application/json';
    if (path.startsWith(endpoint + '/')) headers['x-google-csrf'] = hub.csrf;
    const response = await fetch(path, {
      method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers, body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(45000)
    });
    const data = await response.json().catch(() => null);
    if (response.status === 401) {
      clearAccess();
      throw new Error(path === '/api/auth/login' ? 'Check your email address and password.' : 'Please sign in to continue.');
    }
    if (response.status === 403 && path === endpoint) {
      clearAccess(true);
      throw new Error('Administrator access is required. Sign out to switch accounts.');
    }
    if (!response.ok || !data || data.success === false) {
      const code = /^[A-Z0-9_]{2,80}$/.test(data?.code) ? human(data.code) : 'Request failed';
      throw new Error(code + ' (' + response.status + '). Check configuration and refresh before retrying.');
    }
    return data;
  }

  async function run(task) {
    if (busy) return;
    busy = true;
    document.querySelectorAll('button').forEach(el => { el.disabled = true; });
    message('Checking status…');
    try {
      await task();
    } catch (error) {
      message(error.name === 'TimeoutError' ? 'Request timed out. Refresh to check the outcome before retrying.' : error.message, true);
      get('message').focus();
    } finally {
      busy = false;
      document.querySelectorAll('button').forEach(el => { el.disabled = false; });
    }
  }

  async function refresh(text = '') {
    hub = await request(endpoint);
    render();
    message(text);
  }

  function confirmAction(title, explanation, content, accept) {
    get('prompt').textContent = title;
    get('explanation').textContent = explanation;
    get('choices').replaceChildren(...content);
    get('accept').textContent = accept;
    dialog.showModal();
    return new Promise(resolve => {
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'), { once: true });
      dialog.returnValue = '';
    });
  }

  get('cancel').onclick = () => dialog.close('no');
  get('confirm').onsubmit = event => {
    event.preventDefault();
    dialog.close('yes');
  };

  get('connect').onclick = async () => {
    const checks = Object.keys(names).map(key => {
      const option = node('label');
      const check = node('input');
      check.type = 'checkbox';
      check.value = key;
      check.checked = hub.account.services.includes(key);
      option.append(check, names[key]);
      return option;
    });
    const ok = await confirmAction('Choose Google access', 'Continue as ' + business.contactEmail +
      '. Include every service that should retain access. Sheets and Docs use private Drive storage.', checks, 'Continue to Google');
    if (!ok) return;
    const services = Array.from(get('choices').querySelectorAll(':checked'), input => input.value);
    if (!services.length) {
      message('Choose at least one service to authorize.', true);
      get('message').focus();
      return;
    }
    run(async () => {
      const result = await request(endpoint + '/authorize', { services });
      const url = new URL(result.url);
      if (url.origin !== 'https://accounts.google.com') throw new Error('Authorization destination could not be verified.');
      location.assign(url.href);
    });
  };

  get('dashboard').addEventListener('click', async event => {
    const trigger = event.target.closest('[data-action]');
    if (!trigger || busy) return;
    let { action, ...body } = trigger.dataset;
    if (action === 'plan') {
      let plan;
      await run(async () => {
        const result = await request(endpoint + '/plan', {});
        plan = result.plan;
        body.nonce = result.nonce;
        message('');
      });
      if (!plan?.length) {
        if (plan) message('No resources are planned for creation.');
        return;
      }
      const list = node('ul');
      for (const entry of plan) list.append(node('li', entry));
      if (!await confirmAction('Review private resources', 'Confirm only after the owner approves creation in the sandbox.', [list], 'Provision resources')) return;
      action = 'provision';
    } else {
      const descriptions = {
        revoke: 'Disconnect the business account and revoke its Google access.',
        disable: 'Pause ' + label(body.service) + ' operations. Existing Google resources will be retained.',
        enable: 'Allow scheduled ' + label(body.service) + ' operations when the integration and account are authorized.',
        backfill: 'Queue existing ' + body.register + ' records for one-way export to the private spreadsheet.',
        retry: 'Retry job ' + body.id + ' after correcting the failure.',
        reconcile: 'Check the provider outcome of job ' + body.id + ' before any further action.',
        run: 'Process the next eligible job using current sandbox permissions.',
        ingest: 'Request feedback responses from the authorized private form.',
        summaries: 'Create or update private daily, monthly and inventory reports for the current Nairobi period.',
        report: 'Read aggregate sessions and purchases from the authorized sandbox property.',
        quota: 'Request a new storage reading from the authorized Drive account.'
      };
      if (!await confirmAction(trigger.textContent, descriptions[action], [], 'Confirm')) return;
    }
    run(async () => {
      const result = await request(endpoint + '/' + action, body);
      await refresh(result.message || 'Request processed. Review the current synchronization state.');
      get('message').focus();
    });
  });

  get('login').onsubmit = event => {
    event.preventDefault();
    run(async () => {
      const form = get('login');
      const credentials = Object.fromEntries(new FormData(form));
      form.elements.password.value = '';
      await request('/api/auth/login', credentials);
      form.reset();
      await refresh();
    });
  };
  get('logout').onclick = () => run(async () => {
    await request('/api/auth/logout', {});
    clearAccess();
    message('Signed out.');
  });
  get('refresh').onclick = () => run(() => refresh('Status refreshed.'));
  get('search').oninput = renderQueue;
  get('state').onchange = renderQueue;

  function showSection() {
    const links = [...document.querySelectorAll('nav a')];
    const selected = links.find(link => link.hash === location.hash) || links[0];
    for (const link of links) {
      get(link.hash.slice(1)).hidden = link !== selected;
      if (link === selected) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  window.addEventListener('hashchange', showSection);
  window.addEventListener('pagehide', () => clearAccess());
  window.addEventListener('pageshow', event => { if (event.persisted) run(() => refresh()); });
  showSection();
  run(() => refresh());
})();
