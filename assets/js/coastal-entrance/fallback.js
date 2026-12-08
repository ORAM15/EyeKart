// fallback.js — poster fallback for the coastal entrance.
//
// Shown immediately on mount (so there is never a blank screen) and kept
// as the fallback when WebGPU is unavailable, the device is lost, or the
// user prefers reduced motion. The poster is our own procedural image
// (assets/coastal/data/poster.png) until a frame captured from our own
// renderer replaces it. A short looped recording from our own renderer
// can be layered on later via showVideo(); nothing here pretends a
// recording is live.

export function showFallback(container, options = {}) {
  const { posterUrl = '/assets/coastal/data/poster.png', label = '', interactive = false } = options;
  const el = document.createElement('div');
  el.className = 'coastal-poster';
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', 'Coastal scene');
  const img = document.createElement('img');
  img.className = 'coastal-poster-img';
  img.src = posterUrl;
  img.alt = '';
  img.draggable = false;
  el.appendChild(img);
  const caption = document.createElement('div');
  caption.className = 'coastal-poster-label';
  caption.textContent = label;
  el.appendChild(caption);
  if (!interactive) el.style.pointerEvents = 'none';
  container.appendChild(el);
  let disposed = false;
  return {
    element: el,
    show() { if (!disposed) el.style.display = ''; },
    hide() { if (!disposed) el.style.display = 'none'; },
    setLabel(text) { if (!disposed) caption.textContent = text; },
    dispose() {
      if (disposed) return;
      disposed = true;
      el.remove();
    },
  };
}
