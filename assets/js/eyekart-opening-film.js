/* EyeKart's opening film. The existing Three.js loader and film lifecycle
 * now serve one optical lens, with the page rendered and interactive underneath. */
(function (window, document) {
  'use strict';

  const START_BUDGET = 1000;
  const SPIN_MS = 1200;
  const FADE_MS = 180;
  const SESSION_KEY = 'eyekart-opening-seen';
  const root = document.documentElement;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const setState = state => { root.dataset.ekFilm = state; };

  if (motion.matches) {
    setState('skipped-reduced-motion');
    return;
  }
  const referrer = document.referrer ? new URL(document.referrer) : null;
  const fromSite = referrer?.origin === location.origin && !['/', '/index.html'].includes(referrer.pathname);
  try {
    if (sessionStorage.getItem(SESSION_KEY) || fromSite) {
      setState('skipped-navigation');
      return;
    }
    sessionStorage.setItem(SESSION_KEY, '1');
  } catch {
    if (fromSite) return;
  }
  if (!window.EyeKartThree || window.scrollY > 0) return;

  const listeners = new AbortController();
  const signal = listeners.signal;
  let overlay;
  let skip;
  let renderer;
  let geometry;
  let glass;
  let frame;
  let finished = false;
  let timeout = window.setTimeout(() => finish('failed:load-timeout'), START_BUDGET);
  setState('loading');

  function finish(state, restoreFocus = true) {
    if (finished) return;
    finished = true;
    setState(state);
    listeners.abort();
    clearTimeout(timeout);
    cancelAnimationFrame(frame);
    if (restoreFocus && document.activeElement === skip) {
      const main = document.querySelector('main');
      if (main) {
        if (!main.hasAttribute('tabindex')) main.tabIndex = -1;
        main.focus({ preventScroll: true });
      }
    }
    overlay?.remove();
    geometry?.dispose();
    glass?.dispose();
    renderer?.dispose();
    renderer?.forceContextLoss();
    window.dispatchEvent(new Event('eyekart:opening-finished'));
  }

  // Dismiss immediately on an interaction with the underlying page. The
  // event continues to its original target, including links and touch scroll.
  window.addEventListener('pointerdown', event => {
    if (event.target !== skip) finish('skipped-user', false);
  }, { capture: true, passive: true, signal });
  window.addEventListener('scroll', () => finish('skipped-user'), { passive: true, signal });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') finish('skipped-user');
  }, { signal });
  window.addEventListener('pagehide', () => finish('skipped-navigation', false), { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) finish('skipped-navigation', false);
  }, { signal });
  motion.addEventListener('change', () => {
    if (motion.matches) finish('skipped-reduced-motion');
  }, { signal });

  function makeLens(THREE) {
    const profile = [];
    const radialSteps = 12;
    for (let i = 0; i <= radialSteps; i++) {
      const radius = 0.99 * i / radialSteps;
      profile.push(new THREE.Vector2(radius, -0.016 + 0.150 * (1 - radius * radius)));
    }
    // The small bevel separates the polished edge from the curved optical faces.
    profile.push(new THREE.Vector2(1, -0.009), new THREE.Vector2(1, 0.009));
    for (let i = radialSteps; i >= 0; i--) {
      const radius = 0.99 * i / radialSteps;
      profile.push(new THREE.Vector2(radius, 0.016 + 0.195 * (1 - radius * radius)));
    }
    geometry = new THREE.LatheGeometry(profile, 48);
    geometry.rotateX(Math.PI / 2);
    geometry.translate(0, 0, -0.09);

    // A single pass approximates clear glass using Fresnel falloff, an
    // angle-dependent studio reflection and a gently displaced light band.
    // No environment texture, post-processing or screen-sized refraction pass.
    glass = new THREE.ShaderMaterial({
      transparent: true,
      vertexShader: `
        varying vec3 normalView;
        varying vec3 positionView;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          positionView = view.xyz;
          normalView = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        varying vec3 normalView;
        varying vec3 positionView;
        void main() {
          vec3 normal = normalize(normalView);
          vec3 view = normalize(-positionView);
          float facing = max(0.0, dot(view, normal));
          float fresnel = 0.043 + 0.957 * pow(1.0 - facing, 4.0);
          vec3 reflection = reflect(-view, normal);
          float key = smoothstep(0.81, 0.98, dot(reflection, normalize(vec3(-0.55, 0.6, 0.72))));
          float fill = smoothstep(0.83, 0.99, dot(reflection, normalize(vec3(0.7, -0.32, 0.6))));
          vec3 transmission = refract(-view, normal, 1.0 / 1.52);
          float band = 1.0 - smoothstep(0.06, 0.42, abs(positionView.y + 0.32 * transmission.y - 0.23));
          vec3 color = vec3(0.86, 0.88, 0.90) + vec3(0.13) * max(key, fill);
          float opacity = min(0.80, 0.012 + 0.68 * fresnel + 0.17 * key + 0.095 * fill + 0.038 * band);
          gl_FragColor = vec4(color, opacity);
        }`
    });
    return new THREE.Mesh(geometry, glass);
  }

  function play(THREE) {
    if (finished) return;
    if (!THREE) return finish('failed:three-load');
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
      const size = Math.min(360, Math.round(window.innerWidth * 0.72));
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
      renderer.setSize(size, size, false);
      renderer.domElement.addEventListener('webglcontextlost', () => finish('failed:context-lost'), { signal });
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 12);
      camera.position.z = 4.2;
      const lens = makeLens(THREE);
      scene.add(lens);
      lens.rotation.set(0.18, -0.34, -0.15);
      renderer.render(scene, camera);
      if (finished) return;

      overlay = document.createElement('div');
      overlay.id = 'ek-opening-film';
      renderer.domElement.setAttribute('aria-hidden', 'true');
      skip = document.createElement('button');
      skip.type = 'button';
      skip.textContent = 'Skip intro';
      skip.addEventListener('click', () => finish('skipped-user'), { signal });
      overlay.append(renderer.domElement, skip);
      document.body.prepend(overlay);
      setState('playing');
      clearTimeout(timeout);
      timeout = setTimeout(() => finish('done'), SPIN_MS + FADE_MS + 100);

      const start = performance.now();
      function spin(now) {
        const elapsed = now - start;
        const progress = Math.min(1, elapsed / SPIN_MS);
        const turn = progress * progress * (3 - 2 * progress);
        lens.rotation.y = -0.34 + turn * 2 * Math.PI;
        lens.position.y = -0.14 * (1 - turn);
        overlay.style.opacity = String(Math.max(0, Math.min(1, elapsed / 125, (SPIN_MS + FADE_MS - elapsed) / FADE_MS)));
        try {
          renderer.render(scene, camera);
        } catch {
          finish('failed:render');
          return;
        }
        if (elapsed >= SPIN_MS + FADE_MS) finish('done');
        else frame = requestAnimationFrame(spin);
      }
      frame = requestAnimationFrame(spin);
    } catch {
      finish('failed:renderer');
    }
  }

  window.EyeKartThree.loadCore().then(play, () => finish('failed:three-load'));
})(window, document);
