// Match the existing storefront preference. All navigation also works without JS.
(() => {
  const button = document.getElementById('appearance');
  const root = document.documentElement;
  function apply(dark) {
    root.dataset.theme = dark ? 'dark' : 'light';
    button.textContent = dark ? 'Light theme' : 'Dark theme';
  }
  let dark = true;
  try { dark = localStorage.getItem('eyekart-theme') !== 'light'; } catch {}
  apply(dark);
  button.hidden = false;
  button.addEventListener('click', () => {
    apply(root.dataset.theme !== 'dark');
    try { localStorage.setItem('eyekart-theme', root.dataset.theme); } catch {}
  });
})();
