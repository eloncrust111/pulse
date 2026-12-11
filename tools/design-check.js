// Pulse design checker. Paste into the browser console on any screen (or run it
// through a test tool). It lists what breaks the rules in dev/DESIGN.md:
// small tap targets, text under 11px, low text contrast and sideways overflow.
(() => {
  const out = [], seen = new Set();
  // Read final colors, not ones halfway through a fade.
  const still = document.createElement('style');
  still.textContent = '*, *::before, *::after { transition: none !important; }';
  document.head.appendChild(still);
  const vis = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0 && r.top < innerHeight && !hidden(el); };
  const hidden = el => { for (let e = el; e; e = e.parentElement) if (+getComputedStyle(e).opacity < .05) return true; return false; };
  const name = el => (el.getAttribute('aria-label') || el.textContent || el.className || el.tagName).toString().trim().replace(/\s+/g, ' ').slice(0, 40);
  const add = (kind, el, detail) => { const k = kind + name(el); if (seen.has(k)) return; seen.add(k); out.push({ kind, what: name(el), detail }); };
  const rgb = c => { const m = c.match(/[\d.]+/g); if (!m) return null; const v = m.map(Number); return c.startsWith('color(') ? [v[0] * 255, v[1] * 255, v[2] * 255, v[3]] : v; };
  const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
  const bgOf = el => { for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c && (c[3] === undefined || c[3] > .9)) return c; } return rgb(getComputedStyle(document.body).backgroundColor) || [255, 255, 255]; };

  // Tap targets: 44px is the smallest comfortable size on a phone.
  document.querySelectorAll('button, a[href], [role="button"], input:not([type="hidden"]), select, [data-act]').forEach(el => {
    if (!vis(el) || el instanceof SVGElement || el.closest('.tour, .demo-tag, .look-swap')) return;
    // A ::after with a negative inset widens the tap area without changing the look.
    const r = el.getBoundingClientRect(), a = getComputedStyle(el, '::after'), grow = a.content !== 'none' && a.position === 'absolute' ? Math.max(0, -parseFloat(a.top) || 0) * 2 : 0;
    if (Math.min(r.width, r.height) + grow < 32) add('tap target', el, `${Math.round(r.width)}x${Math.round(r.height)}px`);
  });
  // Text: nothing under 11px, and at least 4.5:1 contrast (3:1 for 18px+ text).
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) {
    const el = n.parentElement;
    if (!n.nodeValue.trim() || !el || !vis(el) || el.closest('script, style, svg, .demo-tag, .look-swap')) continue;
    const s = getComputedStyle(el), px = parseFloat(s.fontSize) * (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--zoom')) || 1);
    if (px < 11) add('small text', el, `${px.toFixed(1)}px`);
    const fg = rgb(s.color); if (!fg || (fg[3] !== undefined && fg[3] < .5)) continue;
    const L1 = lum(fg), L2 = lum(bgOf(el)), ratio = (Math.max(L1, L2) + .05) / (Math.min(L1, L2) + .05);
    const need = px >= 18 || (px >= 14 && +s.fontWeight >= 600) ? 3 : 4.5;
    if (ratio < need) add('contrast', el, `${ratio.toFixed(2)}:1 (needs ${need})`);
  }
  // Sideways overflow: the page should never scroll left and right.
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push({ kind: 'overflow', what: 'page', detail: `${document.documentElement.scrollWidth}px wide in a ${innerWidth}px screen` });
  still.remove();
  console.table(out);
  return out;
})();
