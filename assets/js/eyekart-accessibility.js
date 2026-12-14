(function () {
  'use strict';

  function name(control, label) {
    if (control && label && !control.hasAttribute('aria-label') && !control.hasAttribute('aria-labelledby')) {
      control.setAttribute('aria-label', label);
    }
  }

  function annotateLensInputs() {
    for (const [id, label] of [
      ['uv-range', 'UV simulation'],
      ['pd-od-slider', 'Right pupillary distance (mm)'],
      ['pd-os-slider', 'Left pupillary distance (mm)']
    ]) name(document.getElementById(id), label);

    const stepper = document.getElementById('stepper-rail');
    if (stepper) {
      stepper.tabIndex = 0;
      stepper.setAttribute('role', 'region');
      name(stepper, 'Lens configuration steps');
    }

    for (const table of document.querySelectorAll('table')) {
      const headings = Array.from(table.querySelectorAll('thead th'), cell => cell.textContent.trim());
      if (!headings.includes('Sphere (SPH)') || !headings.includes('Cylinder (CYL)')) continue;
      for (const row of table.querySelectorAll('tbody tr')) {
        const eye = row.cells[0]?.textContent.trim().replace(/\s+/g, ' ');
        if (!eye) continue;
        Array.from(row.cells).forEach((cell, index) => {
          for (const control of cell.querySelectorAll('input, select')) name(control, headings[index] && `${eye} ${headings[index]}`);
        });
      }
    }
  }

  function annotateCatalogInputs() {
    name(document.querySelector('aside input[type="range"][min="15"][max="23"]'), 'Bridge width (mm)');
    name(document.querySelector('aside input[type="range"][min="3500"][max="38000"]'), 'Maximum frame price (KES)');
    const tryOn = Array.from(document.querySelectorAll('aside input[type="checkbox"]'))
      .find(control => control.parentElement?.textContent.includes('Virtual Try-On 3D Only'));
    name(tryOn, 'Show only frames with virtual try-on');
    const sort = Array.from(document.querySelectorAll('main select'))
      .find(control => Array.from(control.options).some(option => /price: low to high/i.test(option.textContent)));
    name(sort, 'Sort frames');
  }

  function initialize() {
    const main = document.querySelector('main');
    if (main) {
      main.id ||= 'eyekart-main';
      if (!main.hasAttribute('tabindex')) main.tabIndex = -1;
      const skip = document.createElement('a');
      skip.className = 'eyekart-skip-link';
      skip.href = '#' + main.id;
      skip.textContent = 'Skip to main content';
      document.body.prepend(skip);
    }

    for (const image of document.querySelectorAll('img[data-alt]:not([alt])')) image.alt = image.dataset.alt;
    for (const swatch of document.querySelectorAll('button.color-btn[onclick^="setColorway"]')) {
      const match = /^setColorway\(['"]([^'"]+)['"]/.exec(swatch.getAttribute('onclick'));
      name(swatch, match?.[1]);
    }

    const path = location.pathname;
    if (path.includes('eyekart_optical_catalog_faceted_filters')) annotateCatalogInputs();
    if (path.includes('eyekart_precision_lens_configurator')) annotateLensInputs();
    name(document.getElementById('verticalOffsetSlider'), 'Frame vertical offset');

    const styles = document.createElement('style');
    styles.textContent = `
      .eyekart-skip-link {
        position: fixed; z-index: 2147483647; top: .75rem; left: .75rem;
        transform: translateY(calc(-100% - .75rem));
        padding: .75rem 1rem; border-radius: .5rem; color: #fff; background: #003b96;
      }
      .eyekart-skip-link:focus { transform: none; outline: 2px solid #fff; outline-offset: 2px; }
      html.spexlens-aurora-active .eyekart-skip-link { display: none !important; }
      .dark [data-sku] [class~="text-on-surface-variant/80"] { color: #aab3c2 !important; }
      .dark #stepper-rail .step-indicator { opacity: 1; }
      .dark #stepper-rail .text-outline { color: #aab3c2 !important; }
      .dark label[class~="bg-surface-container-high/40"] { background-color: #1f2937 !important; }
      #vtoTrackingStatus {
        color: #fff !important; background-color: #273243;
        border-radius: .25rem; padding: .05rem .25rem;
      }
      [data-path="book-eye-test"].bg-mpesa-green,
      [data-ek-action="pay-pending"].bg-mpesa-green {
        color: #fff !important; background-color: #007548 !important;
      }
      .dark [data-path="lens-customizer"] [class~="group-hover:translate-x-1"] { color: #111827 !important; }
      .dark [data-path="lens-customizer"]:hover [class~="group-hover:translate-x-1"] { color: #fff !important; }
    `;
    document.head.append(styles);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
  else initialize();
})();
