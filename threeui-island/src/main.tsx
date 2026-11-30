import React from 'react';
import { createRoot } from 'react-dom/client';
import { PredictiveArcCanvas } from '@designcodeio/threeui/components/PredictiveArcCanvas';
import '@designcodeio/threeui/style.css';

// EyeKart homepage hero — isolated ThreeUI island.
// Mounts PredictiveArcCanvas (ThreeUI v1.2.0, MIT) as the animated arc
// background of the hero section. Light mode matches the ivory hero.
// The canvas is opaque and fills #threeui-hero-root; the hero content
// sits above it (relative z-10). The component pauses its animation
// loop when off-screen (its own IntersectionObserver) and when the tab
// is hidden. Respects prefers-reduced-motion: no mount in that case.
// This is the only React on the site; everything else stays plain HTML.
const ROOT_ID = 'threeui-hero-root';

function mount() {
  const el = document.getElementById(ROOT_ID);
  if (!el) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (el.dataset.threeuiMounted) return;
  el.dataset.threeuiMounted = 'true';
  const root = createRoot(el);
  root.render(<PredictiveArcCanvas variant="predictive" mode="light" speed={1} />);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount);
} else {
  mount();
}
