// Frame A mirrors the current catalog selection. The comparison page uses
// catalog photography; no image or tracking result from the Studio is carried here.
(() => {
  'use strict';
  const params = new URLSearchParams(location.search);
  const store = window.EyeKartStore;
  const catalog = window.CatalogService;
  const sku = params.get('sku') || store?.getSelectedSku() || 'EK-902';
  const frame = catalog?.getAll().find(product => product.sku === sku);
  const name = document.getElementById('compareFrameAName');
  const actions = document.querySelectorAll('[data-compare-frame-a]');
  const select = document.getElementById('compareFrameAFinish');
  if (!frame || !frame.variants?.length) {
    name.textContent = 'Selected frame unavailable';
    for (const link of actions) {
      link.removeAttribute('data-path');
      link.removeAttribute('href');
      link.setAttribute('aria-disabled', 'true');
    }
    return;
  }

  const label = frame.name + ' ' + frame.sku;
  name.textContent = label;
  document.getElementById('compareFrameAColumn').textContent = 'Frame A · ' + frame.sku;
  document.getElementById('compareFrameADescription').textContent = [frame.material, frame.dimensions].filter(Boolean).join(' · ');
  const image = document.getElementById('compareFrameAPhoto');
  const imageStatus = document.getElementById('compareFrameAPhotoStatus');
  if (frame.gallery?.[0]) {
    imageStatus.textContent = 'Loading catalog photo…';
    image.alt = 'Frame A catalog photo · ' + label;
    image.addEventListener('load', () => { imageStatus.hidden = true; image.hidden = false; });
    image.addEventListener('error', () => {
      image.hidden = true;
      imageStatus.textContent = 'Catalog photo unavailable.';
      imageStatus.hidden = false;
    });
    image.src = frame.gallery[0];
  }

  const specs = {
    lensWidth: frame.lensWidth && frame.lensWidth + ' mm',
    bridge: frame.bridge && frame.bridge + ' mm',
    temple: frame.temple && frame.temple + ' mm temple',
    weight: frame.weight,
    prescription: 'Confirm prescription suitability with an optometrist.',
    progressive: frame.lensCompatibility?.includes('progressive') ? 'Progressive option listed' : 'Confirm available lens options',
    availability: 'See the current product listing'
  };
  for (const el of document.querySelectorAll('[data-compare-spec]')) {
    el.textContent = specs[el.dataset.compareSpec] || 'Unavailable';
  }

  const pair = document.getElementById('compareFramePair');
  // EK-804 is the existing default Frame B in the trial shortlist action.
  pair.dataset.ekSku = [sku, 'EK-804'].join(',');
  pair.disabled = false;
  for (const variant of frame.variants) select.add(new Option(variant.name, variant.name));
  const requested = params.get('variant') || store?.getActiveVariant();
  select.value = frame.variants.some(variant => variant.name === requested) ? requested : frame.variants[0].name;
  select.disabled = false;

  function syncSelection() {
    const variant = frame.variants.find(item => item.name === select.value);
    store?.setSelectedSku(sku);
    store?.setActiveVariant(variant.name);
    document.getElementById('compareFrameAPrice').textContent = catalog.formatPriceKSh(variant.price ?? frame.price);
    const query = new URLSearchParams({ sku, variant: variant.name });
    for (const link of actions) {
      link.href = window.EyeKartRouter.resolveTarget(link.dataset.path, query.toString());
      link.dataset.sku = sku;
      link.dataset.variant = variant.name;
    }
  }
  select.addEventListener('change', () => {
    syncSelection();
    const url = new URL(location.href);
    url.searchParams.set('sku', sku);
    url.searchParams.set('variant', select.value);
    history.replaceState(history.state, '', url);
  });
  syncSelection();
})();
