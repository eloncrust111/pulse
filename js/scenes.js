// The moving pictures behind "Watch your week". Everything here draws on one canvas, so the phone
// moves a single picture instead of dozens of page elements.
//
// A scene is a function: scene(S) sets itself up and returns draw(t, dt), called every frame.
// S has: c (canvas context), W, H, top (where the words end), bot (safe bottom), h (bot - top),
// bg/a/b (this slide's colors), days (the seven days), d (this slide's own data), rnd (seeded),
// at(t, when, fn) (fires once), burst(x, y, n), rain(), shake(px).

const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const seg = (t, from, len) => clamp((t - from) / len);
const lerp = (a, b, k) => a + (b - a) * k;
const out = k => 1 - Math.pow(1 - k, 3);
const back = (k, s = 1.7) => k <= 0 ? 0 : k >= 1 ? 1 : 1 + (s + 1) * Math.pow(k - 1, 3) + s * Math.pow(k - 1, 2);
const FONT = "Geist, system-ui, -apple-system, sans-serif";

// ---------- little drawing helpers ----------
const sprites = new Map();
function sprite(key, w, h, paint) {
  if (!sprites.has(key)) {
    const cv = document.createElement('canvas');
    cv.width = w * 2; cv.height = h * 2;
    const c = cv.getContext('2d'); c.scale(2, 2); paint(c);
    sprites.set(key, cv);
  }
  return sprites.get(key);
}
export const clearSprites = () => sprites.clear();
const BALL = () => sprite('ball', 120, 120, c => {
  const g = c.createRadialGradient(42, 36, 6, 60, 60, 60);
  g.addColorStop(0, '#ffb066'); g.addColorStop(.55, '#ee7f2d'); g.addColorStop(1, '#b8500f');
  c.fillStyle = g; c.beginPath(); c.arc(60, 60, 58, 0, TAU); c.fill();
  c.save(); c.clip(); c.strokeStyle = '#2a1206'; c.lineWidth = 3.4;
  c.beginPath(); c.moveTo(0, 60); c.lineTo(120, 60); c.moveTo(60, 0); c.lineTo(60, 120);
  c.moveTo(16, 12); c.bezierCurveTo(44, 38, 44, 82, 16, 108); c.moveTo(104, 12); c.bezierCurveTo(76, 38, 76, 82, 104, 108); c.stroke(); c.restore();
});
const EMO = e => sprite('e' + e, 96, 96, c => { c.font = '74px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.fillText(e, 48, 53); });
const pics = new Map();
function pic(src) {
  if (!src) return null;
  if (!pics.has(src)) { const im = new Image(); im.decoding = 'async'; im.src = src; pics.set(src, im); }
  const im = pics.get(src);
  return im.complete && im.naturalWidth ? im : null;
}
export const warm = list => list.forEach(pic);

function ball(c, x, y, r, rot = 0, sq = 0) {
  c.save(); c.translate(x, y + r * sq); c.scale(1 + sq * .7, 1 - sq); c.rotate(rot);
  c.drawImage(BALL(), -r, -r, r * 2, r * 2); c.restore();
}
// A food: her photo in a circle if there is one, otherwise its emoji.
function food(c, f, x, y, r, rot = 0, k = 1) {
  if (k <= 0) return;
  c.save(); c.translate(x, y); c.rotate(rot); c.scale(k, k);
  const im = pic(f.photo);
  if (im) {
    c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fillStyle = '#fff'; c.fill();
    c.beginPath(); c.arc(0, 0, r * .92, 0, TAU); c.clip();
    const s = Math.max(r * 2 / im.naturalWidth, r * 2 / im.naturalHeight), w = im.naturalWidth * s, h = im.naturalHeight * s;
    c.drawImage(im, -w / 2, -h / 2, w, h);
  } else c.drawImage(EMO(f.e || '🍽️'), -r * 1.22, -r * 1.22, r * 2.44, r * 2.44);
  c.restore();
}
function text(c, s, x, y, size, o = {}) {
  c.save(); c.globalAlpha *= o.alpha ?? 1; c.fillStyle = o.color || '#fff';
  c.font = `${o.w || 500} ${size}px ${FONT}`; c.textAlign = o.align || 'center'; c.textBaseline = o.base || 'middle';
  if (o.max) { const w = c.measureText(s).width; if (w > o.max) c.font = `${o.w || 500} ${size * o.max / w}px ${FONT}`; }
  c.fillText(s, x, y); c.restore();
}
function box(c, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
const fillBox = (c, x, y, w, h, r, col, al = 1) => { if (w <= 0 || h <= 0) return; c.save(); c.globalAlpha *= al; c.fillStyle = col; box(c, x, y, w, h, r); c.fill(); c.restore(); };
function rays(S, x, y, t, al = .16, n = 12, col) {
  const { c } = S, R = Math.hypot(S.W, S.H);
  c.save(); c.globalAlpha *= al; c.fillStyle = col || S.b; c.translate(x, y); c.rotate(t * .16);
  c.beginPath();
  for (let i = 0; i < n; i++) { const a = i / n * TAU; c.moveTo(0, 0); c.lineTo(Math.cos(a) * R, Math.sin(a) * R); c.lineTo(Math.cos(a + TAU / n / 2) * R, Math.sin(a + TAU / n / 2) * R); }
  c.fill(); c.restore();
}
function star(c, x, y, r) { c.moveTo(x, y - r); c.quadraticCurveTo(x, y, x + r, y); c.quadraticCurveTo(x, y, x, y + r); c.quadraticCurveTo(x, y, x - r, y); c.quadraticCurveTo(x, y, x, y - r); }
function tick(c, x, y, s, k, col = '#fff', w = s * .22) {
  if (k <= 0) return;
  const pts = [[-.5, .02], [-.14, .38], [.52, -.36]].map(([a, b]) => [x + a * s, y + b * s]);
  c.save(); c.strokeStyle = col; c.lineWidth = w; c.lineCap = c.lineJoin = 'round'; c.beginPath(); c.moveTo(...pts[0]);
  const k1 = clamp(k / .35), k2 = clamp((k - .35) / .65);
  c.lineTo(lerp(pts[0][0], pts[1][0], k1), lerp(pts[0][1], pts[1][1], k1));
  if (k2 > 0) c.lineTo(lerp(pts[1][0], pts[2][0], k2), lerp(pts[1][1], pts[2][1], k2));
  c.stroke(); c.restore();
}
// Seven even columns across the screen.
const cols = (S, pad = 22, gap = 8) => { const w = (S.W - pad * 2 - gap * 6) / 7; return S.days.map((d, i) => ({ d, i, x: pad + i * (w + gap), w, cx: pad + i * (w + gap) + w / 2 })); };

// Falling circles that bump into each other and pile up.
function pile(S, items, r, every) {
  const P = [], floor = S.bot + 14, W = S.W;
  new Set(items.map(f => f.photo ? '' : f.e || '🍽️')).forEach(e => e && EMO(e)); // drawn up front, so the first drops don't stutter
  let made = 0, next = .25;
  return (t, dt) => {
    while (made < items.length && t > next) { P.push({ f: items[made], x: lerp(r, W - r, S.rnd()), y: -r - S.rnd() * 60, px: 0, py: 0, rot: S.rnd() * TAU, r: r * (.88 + S.rnd() * .24), n: 1 }); const p = P[P.length - 1]; p.px = p.x + (S.rnd() - .5) * 2; p.py = p.y - 5; made++; next += every; }
    const steps = 2, h = Math.min(dt, .034) / steps;
    for (let s = 0; s < steps && dt; s++) {
      for (const p of P) { const vx = (p.x - p.px) * .992, vy = (p.y - p.py) * .996; p.px = p.x; p.py = p.y; p.x += vx; p.y += vy + 1900 * h * h; }
      for (let q = 0; q < 2; q++) {
        for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
          const A = P[i], B = P[j], dx = B.x - A.x, dy = B.y - A.y, m = (A.r + B.r) * .94;
          if (dx > m || dx < -m || dy > m || dy < -m) continue;
          const d2 = dx * dx + dy * dy;
          if (d2 < m * m && d2 > .01) { const d = Math.sqrt(d2), k = (m - d) / d * .5; A.x -= dx * k; A.y -= dy * k; B.x += dx * k; B.y += dy * k; }
        }
        for (const p of P) { if (p.x < p.r) p.x = p.r; if (p.x > W - p.r) p.x = W - p.r; if (p.y > floor - p.r) { p.y = floor - p.r; p.px += (p.x - p.px) * .25; } }
      }
    }
    for (const p of P) { p.rot += (p.x - p.px) / p.r * .8; S.c.globalAlpha = p.y < S.top ? .3 : clamp(.3 + (p.y - S.top) / 60, .3, 1); food(S.c, p.f, p.x, p.y, p.r, p.rot); } S.c.globalAlpha = 1;
  };
}
const pileR = (S, n) => clamp(Math.sqrt(S.W * S.h * .62 / (Math.max(n, 6) * Math.PI)), 15, 46);

// ---------- scenes ----------
export const SCENES = {
  // Intro: a ball drops in and gets dribbled, the floor ringing with every bounce.
  tipoff(S) {
    const { c, W } = S, r = clamp(S.h * .17, 40, 74), fl = S.bot - 34, A = Math.min(S.h - r * 2 - 40, 270), hits = []; let last = -1;
    return t => {
      const u = (t - .5) / .72, k = Math.floor(u), f = u - k;
      let y, sq = 0;
      if (u < 0) y = lerp(-r, fl - r, Math.pow(clamp(t / .5), 2));
      else { const amp = A * (k === 0 ? 1 : .72); y = fl - r - amp * 4 * f * (1 - f); sq = Math.max(0, .22 - Math.min(f, 1 - f) * 2.2); if (k > last) { last = k; hits.push(t); if (hits.length > 4) hits.shift(); S.shake(k ? 2 : 7); if (!k) S.burst(W / 2, fl, 26); } }
      const near = u < 0 ? 0 : 1 - Math.min(f, 1 - f) * 2;
      for (let j = 4; j > 0; j--) { c.globalAlpha = .1; c.fillStyle = S.b; c.beginPath(); c.arc(W / 2, fl - A * .45, j * W * .17 * (1 + near * .05), 0, TAU); c.fill(); }
      c.globalAlpha = 1; c.strokeStyle = '#fff'; c.lineWidth = 2;
      for (const h of hits) { const k2 = clamp((t - h) / .9); c.globalAlpha = (1 - k2) * .8; c.beginPath(); c.ellipse(W / 2, fl, 30 + k2 * W * .55, (30 + k2 * W * .55) * .2, 0, 0, TAU); c.stroke(); }
      c.globalAlpha = .28; c.fillStyle = '#000'; c.beginPath(); c.ellipse(W / 2, fl, r * lerp(.45, .95, near), r * .13, 0, 0, TAU); c.fill(); c.globalAlpha = 1;
      ball(c, W / 2, y, r, t * 2.6, sq);
    };
  },
  // Intro: her number, carved out of a block and swinging around.
  jersey(S) {
    const { c, W } = S, s = Math.min(W * .74, S.h * .95), cy = S.top + S.h * .5, n = String(S.d.number);
    const cut = (key, col, line) => sprite(key + n + col + Math.round(s), s * 1.5, s * 1.2, q => { q.font = `800 ${s}px ${FONT}`; q.textAlign = 'center'; q.textBaseline = 'middle'; q.lineJoin = 'round'; if (line) { q.strokeStyle = line; q.lineWidth = s * .045; q.strokeText(n, s * .75, s * .62); } q.fillStyle = col; q.fillText(n, s * .75, s * .62); });
    return t => {
      const k = back(seg(t, .1, .8), 1.4), sw = Math.sin(t * 1.15), dx = sw * 3.4, dy = 2.1 + Math.cos(t * .9) * .9;
      rays(S, W / 2, cy, t, .2, 14);
      S.at(t, .55, () => { S.shake(6); S.burst(W / 2, cy, 34); });
      c.save(); c.translate(W / 2, cy); c.scale(k * (1 - Math.abs(sw) * .05), k); c.rotate(sw * .03);
      const side = cut('js', S.a, S.a), front = cut('jf', '#fff', S.bg);
      for (let j = 13; j > 0; j--) c.drawImage(side, -s * .75 + dx * j, -s * .6 + dy * j, s * 1.5, s * 1.2);
      c.drawImage(front, -s * .75, -s * .6, s * 1.5, s * 1.2); c.restore();
    };
  },
  // Intro: a heartbeat racing through a field of streaks.
  pulse(S) {
    const { c, W } = S, cy = S.top + S.h * .5, st = Array.from({ length: 70 }, () => ({ a: S.rnd() * TAU, d: S.rnd(), v: .25 + S.rnd() * .5 }));
    const wave = x => { const p = ((x % 190) + 190) % 190; return p < 62 || p > 128 ? 0 : p < 74 ? (p - 62) * -1.6 : p < 88 ? -19 + (p - 74) * 6.6 : p < 104 ? 73 - (p - 88) * 10.2 : p < 118 ? -90 + (p - 104) * 7.6 : 16 - (p - 118) * 1.6; };
    return (t, dt) => {
      c.strokeStyle = S.b; c.lineWidth = 3; c.lineCap = 'round'; c.beginPath();
      for (const s of st) { s.d += s.v * dt * (.4 + s.d * 1.6); if (s.d > 1) { s.d = .04; s.a = S.rnd() * TAU; } const R = s.d * W * .95, L = 6 + s.d * 46; c.moveTo(W / 2 + Math.cos(s.a) * R, cy + Math.sin(s.a) * R); c.lineTo(W / 2 + Math.cos(s.a) * (R + L), cy + Math.sin(s.a) * (R + L)); }
      c.stroke();
      const head = Math.min(W * .8, t * 460), off = Math.max(0, t * 460 - W * .8), am = clamp(S.h / 260, .6, 1.25);
      for (const [w, al] of [[14, .18], [5, 1]]) { c.globalAlpha = al; c.strokeStyle = S.a; c.lineWidth = w; c.lineJoin = 'round'; c.beginPath(); for (let x = -5; x <= head; x += 3) { const y = cy + wave(x + off) * am; x < 0 ? c.moveTo(x, y) : c.lineTo(x, y); } c.stroke(); }
      c.globalAlpha = 1; const hy = cy + wave(head + off) * am; c.fillStyle = '#fff'; c.beginPath(); c.arc(head, hy, 9, 0, TAU); c.fill();
      c.globalAlpha = .3; c.beginPath(); c.arc(head, hy, 18 + Math.sin(t * 9) * 4, 0, TAU); c.fill(); c.globalAlpha = 1;
    };
  },

  // Sleep: a skyline, one building a night, with the moon over the best one.
  skyline(S) {
    const { c, W } = S, gr = S.bot + 40, base = S.bot - 24, max = S.h - 96, goal = S.d.goal, hi = Math.max(goal, ...S.days.map(d => d.sleep || 0)) + 20, lo = Math.min(300, ...S.days.map(d => d.sleep || 999)) - 40;
    const C = cols(S, 14, 5), H = v => max * lerp(.16, 1, clamp((v - lo) / (hi - lo))), bi = S.d.best;
    const stars = Array.from({ length: 46 }, () => [S.rnd() * W, S.top * .15 + S.rnd() * (base - S.top * .15) * .8, .8 + S.rnd() * 1.7, S.rnd() * 6]);
    const lit = C.map(() => Array.from({ length: 60 }, () => S.rnd()));
    return t => {
      c.fillStyle = '#fff';
      for (const [x, y, r, p] of stars) { c.globalAlpha = .25 + .5 * Math.abs(Math.sin(t * 1.3 + p)); c.fillRect(x, y, r, r); }
      const sh = (t + 1) % 4.2; if (sh < .7) { const k = sh / .7; c.globalAlpha = Math.sin(k * Math.PI); c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); const x = W * (.15 + k * .6), y = S.top * .5 + k * 90; c.moveTo(x, y); c.lineTo(x - 50, y - 22); c.stroke(); }
      c.globalAlpha = 1;
      const m = out(seg(t, .5, 1.5)), mr = clamp(W * .085, 24, 40), mx = lerp(-60, clamp(C[bi].cx, 46, W - 46), m), my = lerp(base, base - H(S.days[bi].sleep || lo) - mr - 16, m) - Math.sin(m * Math.PI) * 40;
      c.globalAlpha = .14; c.fillStyle = S.a; c.beginPath(); c.arc(mx, my, mr * (1.75 + Math.sin(t * 1.6) * .08), 0, TAU); c.fill(); c.globalAlpha = 1;
      c.beginPath(); c.arc(mx, my, mr, 0, TAU); c.fill(); c.globalAlpha = .16; c.fillStyle = '#000'; for (const [a, b, r] of [[-.35, -.2, .22], [.3, .25, .28], [.1, -.5, .13]]) { c.beginPath(); c.arc(mx + a * mr, my + b * mr, r * mr, 0, TAU); c.fill(); } c.globalAlpha = 1;
      C.forEach(({ d, i, x, w, cx }) => {
        const k = back(seg(t, .15 + i * .09, .75), 1.1), h = d.sleep ? H(d.sleep) * k : 14, hit = d.sleep >= goal - 10;
        fillBox(c, x, base - h, w, h + gr - base + 60, 5, S.b, d.sleep ? (hit ? 1 : .62) : .25);
        if (!d.sleep) return text(c, d.l, cx, S.bot - 6, 14, { alpha: .6 });
        const cw = (w - 12) / 3; let q = 0;
        for (let y = base - h + 11; y < base - 18; y += 15) for (let j = 0; j < 3; j++, q++) { const L = lit[i][q % 60]; const on = t > 1 + L * 1.6 && (L > .3 || Math.sin(t * .8 + L * 40) > 0); c.globalAlpha = on ? (hit ? .95 : .6) : .13; c.fillStyle = on ? S.a : '#fff'; c.fillRect(x + 6 + j * cw + 1, y, cw - 2, 8); }
        c.globalAlpha = 1; text(c, d.l, cx, S.bot - 6, 14, { w: 600 });
      });
      const gk = out(seg(t, 1, .8)), gy = base - H(goal); c.save(); c.globalAlpha = .75; c.strokeStyle = '#fff'; c.setLineDash([5, 6]); c.lineWidth = 1.5; c.beginPath(); c.moveTo(0, gy); c.lineTo(W * gk, gy); c.stroke(); c.restore();
      text(c, 'goal', W - 14, gy - 10, 12, { align: 'right', alpha: .85 * gk });
    };
  },
  // Sleep: seven moons, each as full as the night was.
  moons(S) {
    const { c, W } = S, R = clamp((W - 60) / 4 / 2 - 6, 26, 44), rows = [S.days.slice(0, 4), S.days.slice(4)], gapY = Math.min(R * 2 + 46, S.h / 2), y0 = S.top + (S.h - gapY) / 2 - 8;
    const stars = Array.from({ length: 40 }, () => [S.rnd() * W, S.rnd() * S.H, S.rnd() * 6, 2 + S.rnd() * 5]);
    return t => {
      c.fillStyle = '#fff'; c.globalAlpha = .55; c.beginPath(); for (const [x, y, p, r] of stars) star(c, x, y, r * (.5 + .5 * Math.abs(Math.sin(t + p)))); c.fill(); c.globalAlpha = 1;
      let n = 0;
      rows.forEach((row, j) => row.forEach((d, i) => {
        const idx = n++, k = back(seg(t, .15 + idx * .12, .7)), x = W / 2 + (i - (row.length - 1) / 2) * (R * 2 + 14), y = y0 + j * gapY + Math.sin(t * 1.4 + idx) * 5;
        if (k <= 0) return;
        const p = clamp((d.sleep || 0) / S.d.goal) * out(seg(t, .5 + idx * .12, 1.1)), full = d.sleep >= S.d.goal - 10, r = R * k;
        c.fillStyle = S.b; c.globalAlpha = .55; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.globalAlpha = 1;
        if (p > 0) { // the lit part: a half circle plus (or minus) an ellipse
          const e = r * (1 - 2 * p); c.fillStyle = full ? S.a : '#fff'; c.beginPath(); c.arc(x, y, r, -Math.PI / 2, Math.PI / 2); c.ellipse(x, y, Math.abs(e), r, 0, Math.PI / 2, -Math.PI / 2, e > 0); c.fill();
          if (full && p >= .97) { c.globalAlpha = .16; c.beginPath(); c.arc(x, y, r * (1.25 + .06 * Math.sin(t * 3 + idx)), 0, TAU); c.fill(); c.globalAlpha = 1; }
        }
        text(c, d.sleep ? (d.sleep / 60).toFixed(1) + 'h' : '–', x, y + R + 15, 13, { w: 600, alpha: k }); text(c, d.l, x, y + R + 31, 12, { alpha: .7 * k });
      }));
    };
  },
  // Sleep: count the sheep, one a night. Goal nights get the gold fleece.
  sheep(S) {
    const { c, W } = S, gy = S.bot - 26, z = clamp(S.h / 300, .75, 1.35), sp = 128 * z, span = sp * 7, fx = W * .52;
    const stars = Array.from({ length: 34 }, () => [S.rnd() * W, S.top * .3 + S.rnd() * S.h * .7, S.rnd() * 6]);
    const one = (x, y, d, tilt, leg) => {
      c.save(); c.translate(x, y); c.rotate(tilt); c.scale(z, z); const gold = d.sleep >= S.d.goal - 10;
      c.strokeStyle = '#1a1430'; c.lineWidth = 6; c.lineCap = 'round'; c.beginPath(); for (const [q, s] of [[-18, 1], [-8, -1], [10, 1], [20, -1]]) { c.moveTo(q, 14); c.lineTo(q + leg * s * 7, 32); } c.stroke();
      c.fillStyle = gold ? S.a : '#fff'; c.beginPath(); for (const [a, b, r] of [[-24, 2, 16], [-12, -12, 17], [8, -14, 18], [24, -2, 16], [10, 10, 17], [-12, 11, 16], [0, 0, 20]]) { c.moveTo(a + r, b); c.arc(a, b, r, 0, TAU); } c.fill();
      c.fillStyle = '#1a1430'; c.beginPath(); c.ellipse(38, -8, 12, 14, .3, 0, TAU); c.fill(); c.beginPath(); c.ellipse(28, -16, 8, 4, -.5, 0, TAU); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(42, -11, 2.6, 0, TAU); c.fill();
      text(c, d.sleep ? (d.sleep / 60).toFixed(1) : '?', -2, 0, 17, { color: '#1a1430', w: 700 }); c.restore();
    };
    return t => {
      c.fillStyle = '#fff'; for (const [x, y, p] of stars) { c.globalAlpha = .2 + .5 * Math.abs(Math.sin(t * 1.2 + p)); c.fillRect(x, y, 2, 2); } c.globalAlpha = 1;
      fillBox(c, 0, gy, W, S.H, 0, S.b, .55); c.fillStyle = S.b; c.globalAlpha = .55; c.beginPath(); c.ellipse(W * .2, gy + 6, W * .5, 40 * z, 0, Math.PI, TAU); c.fill(); c.globalAlpha = 1;
      const fence = () => { for (const q of [-17, 17]) fillBox(c, fx + q * z - 4 * z, gy - 62 * z, 8 * z, 64 * z, 4, '#fff', .92); for (const q of [-48, -26]) fillBox(c, fx - 34 * z, gy + q * z, 68 * z, 8 * z, 4, '#fff', .92); };
      fence();
      S.days.forEach((d, i) => {
        let x = (t * 105 * z - i * sp + sp * .2); x = ((x % (span + 60)) + span + 60) % (span + 60) - 60; if (t * 105 * z - i * sp + sp * .2 < -60) return;
        const j = clamp((x - (fx - 88 * z)) / (176 * z)), hop = Math.sin(j * Math.PI) * 104 * z;
        one(x, gy - 34 * z - hop - Math.abs(Math.sin(t * 7 + i)) * (hop ? 0 : 4), d, hop ? (j - .5) * .7 : 0, hop ? 1.6 : Math.sin(t * 9 + i));
        if (j > .3 && j < .75) text(c, d.l2, x, gy - 88 * z - hop, 14 * z, { w: 600, alpha: Math.sin(j * Math.PI) });
      });
    };
  },
  // Bedtime: the clock spins to lights out, with a dot for each night.
  clock(S) {
    const { c, W } = S, R = Math.min(W * .36, S.h * .36), cx = W / 2, cy = S.top + (S.h - 58) / 2, plan = S.d.plan, ang = m => (m % 720) / 720 * TAU - Math.PI / 2;
    return t => {
      const k = back(seg(t, .05, .7), 1.2), sp = out(seg(t, .3, 1.9)), now = lerp(plan - 720 * 3, plan, sp);
      c.save(); c.translate(cx, cy); c.scale(k, k); c.fillStyle = S.b; c.globalAlpha = .45; c.beginPath(); c.arc(0, 0, R * 1.12, 0, TAU); c.fill(); c.globalAlpha = 1; c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, R, 0, TAU); c.fill();
      c.strokeStyle = S.bg; c.lineCap = 'round'; for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; c.lineWidth = i % 3 ? 3 : 6; c.beginPath(); c.moveTo(Math.cos(a) * R * .8, Math.sin(a) * R * .8); c.lineTo(Math.cos(a) * R * .88, Math.sin(a) * R * .88); c.stroke(); }
      const win = seg(t, 1.7, .6); if (win) { c.globalAlpha = .3 * win; c.fillStyle = S.a; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, R * .74, ang(plan - 30), ang(plan + 30)); c.fill(); c.globalAlpha = 1; }
      const hand = (a, l, w, col) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(-Math.cos(a) * l * .15, -Math.sin(a) * l * .15); c.lineTo(Math.cos(a) * l, Math.sin(a) * l); c.stroke(); };
      hand(ang(now), R * .48, 9, S.bg); hand((now % 60) / 60 * TAU - Math.PI / 2, R * .7, 5, S.bg); c.fillStyle = S.a; c.beginPath(); c.arc(0, 0, 8, 0, TAU); c.fill();
      c.restore(); S.at(t, 2.1, () => S.shake(4));
      cols(S, 22, 8).forEach(({ d, i, cx }) => { const q = back(seg(t, 1.9 + i * .13, .45)), y = S.bot - 24; if (q <= 0) return; c.globalAlpha = d.bed == null ? .3 : 1; c.fillStyle = d.near ? S.a : S.b; c.beginPath(); c.arc(cx, y, 20 * q, 0, TAU); c.fill(); c.globalAlpha = 1; text(c, d.l, cx, y + 1, 16 * q, { w: 700, color: d.near ? '#17131f' : '#fff', alpha: d.bed == null ? .5 : 1 }); S.at(t, 2.1 + i * .13, () => { if (d.near) S.spark(cx, y, 6, S.a); }); });
    };
  },

  // Protein: a barbell that gains a pair of plates for every day she hit it.
  barbell(S) {
    const { c, W } = S, n = S.d.hits, cy = S.top + S.h * .52, pw = clamp(W * .036, 12, 17), in0 = W * .17, done = .5 + n * .3 + .2;
    return t => {
      rays(S, W / 2, cy, t, .13, 12);
      const lift = back(seg(t, done, .5), 1.6), y = cy - lift * Math.min(46, S.h * .12) + Math.sin(t * 5) * lift * 2, load = n * 1.7, sag = load * (1 + Math.sin(t * 11) * .25 * Math.exp(-Math.max(0, t - done) * 2));
      const bar = x => y + Math.pow(x / (W / 2), 2) * sag;
      c.strokeStyle = '#dfe3ec'; c.lineWidth = 9; c.lineCap = 'round'; c.beginPath(); c.moveTo(-20, bar(-W / 2 - 20)); c.quadraticCurveTo(W / 2, y * 2 - bar(W / 2), W + 20, bar(W / 2 + 20)); c.stroke();
      for (const s of [-1, 1]) for (let i = 0; i < 7; i++) {
        const x = in0 + i * (pw + 2.5), H = clamp(S.h * .3, 60, 118) - i * 6, got = i < n, st = .5 + i * .3, k = got ? seg(t, st, .28) : 1, px = W / 2 + s * lerp(W * .75, x + pw / 2, got ? k * k : 1);
        if (!got) { c.globalAlpha = .28; c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.setLineDash([4, 4]); box(c, px - pw / 2, bar(s * x) - H, pw, H * 2, 5); c.stroke(); c.setLineDash([]); c.globalAlpha = 1; continue; }
        if (!k) continue;
        fillBox(c, px - pw / 2, bar(s * x) - H, pw, H * 2, 5, [S.a, '#fff', S.b][i % 3]); fillBox(c, px - pw / 2 + 3, bar(s * x) - H * .55, 3, H * 1.1, 2, '#000', .16);
        if (s > 0) S.at(t, st + .28, () => { S.shake(5); S.spark(W / 2 + in0 + i * pw, y, 7); S.spark(W / 2 - in0 - i * pw, y, 7); });
      }
      S.at(t, done + .3, () => { if (n >= 5) S.burst(W / 2, y, 40); });
    };
  },
  // Protein: blocks stacking up day by day, 20 grams each.
  blocks(S) {
    const { c, W } = S, C = cols(S, 18, 6), base = S.bot - 24, mx = Math.max(S.d.goal, ...S.days.map(d => d.p || 0)), un = 20, rows = Math.ceil(mx / un), bh = Math.min(26, (S.h - 66) / rows);
    return t => {
      C.forEach(({ d, i, x, w, cx }) => {
        const n = Math.round((d.p || 0) / un), hit = d.p >= S.d.goal * .95, t0 = .15 + i * .16;
        for (let j = 0; j < n; j++) {
          const k = seg(t, t0 + j * .07, .34); if (!k) break; const y = lerp(-40, base - (j + 1) * bh, k * k), f = k >= 1 ? Math.max(0, 1 - (t - t0 - j * .07 - .34) * 4) : 0;
          fillBox(c, x, y + 1.5, w, bh - 3, 5, hit ? S.a : S.b, hit ? 1 : .9); if (f) fillBox(c, x, y + 1.5, w, bh - 3, 5, '#fff', f * .8); fillBox(c, x + 5, y + 5, w - 10, 2.5, 1, '#fff', .35);
        }
        S.at(t, t0 + n * .07 + .3, () => { if (hit) { S.shake(3); S.spark(cx, base - n * bh, 8); } });
        text(c, d.l, cx, S.bot - 6, 14, { w: 600, alpha: .85 });
      });
      const g = out(seg(t, .4, .8)), gy = base - S.d.goal / un * bh; c.save(); c.setLineDash([5, 6]); c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.globalAlpha = .8; c.beginPath(); c.moveTo(0, gy); c.lineTo(W * g, gy); c.stroke(); c.restore();
      C.forEach(({ d, i, cx }) => { const n = Math.round((d.p || 0) / un), e = seg(t, .15 + i * .16 + n * .07 + .35, .3), y = base - n * bh - 13; if (!n || !e) return; fillBox(c, cx - 17, y - 9, 34, 18, 5, S.bg, e); text(c, String(Math.round(d.p)), cx, y, 13, { w: 600, alpha: e }); });
    };
  },

  // Everything she ate, or something the week adds up to, raining down and piling up.
  pile(S) { const it = S.d.items.slice(0, 64), run = pile(S, it, pileR(S, it.length), Math.min(.16, 3.2 / it.length)); return run; },
  // Top foods on a podium.
  podium(S) {
    const { c, W } = S, w = Math.min(112, (W - 44) / 3), P = [[1, .62, .35], [0, .86, .85], [2, .44, .1]], bh = S.h * .74;
    return t => {
      const cx = W / 2; rays(S, cx, S.top + S.h * .3, t, .22 * seg(t, 1.2, .5), 14, S.a);
      P.forEach(([i, hh, t0], s) => {
        const f = S.d.top[i], k = back(seg(t, t0, .65), 1.2), h = bh * hh * k, x = cx + (s - 1) * (w + 6) - w / 2, y = S.bot - h + 6, r = Math.min(w * .36, S.h * .13), pop = back(seg(t, t0 + .45, .5)), hop = i ? 0 : Math.abs(Math.sin(t * 3.4)) * 14 * seg(t, 1.8, .4);
        fillBox(c, x, y, w, S.H - y, 10, i ? S.b : S.a, i === 2 ? .7 : 1); text(c, String(i + 1), x + w / 2, y + 34, 38, { w: 700, color: i ? '#fff' : '#17131f', alpha: seg(t, t0 + .3, .3) });
        text(c, f.n + '×', x + w / 2, y + 66, 15, { w: 600, color: i ? '#fff' : '#17131f', alpha: .85 * seg(t, t0 + .5, .3) });
        food(c, f, x + w / 2, y - r - 5 - hop, r, i ? 0 : Math.sin(t * 3.4) * .12, pop); S.at(t, t0 + .5, () => { S.shake(i ? 3 : 6); if (!i) S.burst(cx, y - r, 30); });
      });
    };
  },
  // Top foods circling the favorite.
  orbit(S) {
    const { c, W } = S, cx = W / 2, cy = S.top + S.h * .52, R = W * .37, r0 = clamp(S.h * .19, 42, 72), rest = S.d.top.slice(1, 6);
    return t => {
      for (let j = 3; j > 0; j--) { c.globalAlpha = .16; c.fillStyle = S.b; c.beginPath(); c.arc(cx, cy, r0 * (.8 + j * .55) * (1 + .03 * Math.sin(t * 2.4 - j)), 0, TAU); c.fill(); } c.globalAlpha = 1;
      const it = rest.map((f, i) => { const a = t * .95 + i / rest.length * TAU; return { f, z: Math.sin(a), x: cx + Math.cos(a) * R, y: cy + Math.sin(a) * R * .34 - Math.cos(a) * 24, k: back(seg(t, .5 + i * .12, .6)) }; });
      const put = o => { c.globalAlpha = .6 + .4 * (o.z + 1) / 2; food(c, o.f, o.x, o.y, r0 * lerp(.3, .52, (o.z + 1) / 2), 0, o.k); c.globalAlpha = 1; };
      c.save(); c.translate(cx, cy); c.rotate(-.06); c.strokeStyle = '#fff'; c.globalAlpha = .22; c.lineWidth = 1.5; c.beginPath(); c.ellipse(0, 0, R, R * .4, 0, 0, TAU); c.stroke(); c.restore();
      it.filter(o => o.z < 0).forEach(put); food(c, S.d.top[0], cx, cy, r0, Math.sin(t * 2.2) * .1, back(seg(t, .1, .7), 2) * (1 + .04 * Math.sin(t * 4))); it.filter(o => o.z >= 0).forEach(put);
    };
  },
  // A new food, under the silver dome.
  cloche(S) {
    const { c, W } = S, cx = W / 2, R = Math.min(W * .34, S.h * .46), y = Math.min(S.bot - 26, S.top + S.h * .68), sp = Array.from({ length: 14 }, (_, i) => [i / 14 * Math.PI, .9 + S.rnd() * .6, S.rnd() * 6]);
    return t => {
      const wob = t < 1 ? Math.sin(t * 34) * .035 * seg(t, .35, .3) : 0, up = out(seg(t, 1, .8)), op = seg(t, 1, .4);
      rays(S, cx, y - R * .5, t, .3 * op, 14, S.a); S.at(t, 1.05, () => { S.shake(5); S.burst(cx, y - R * .4, 34); });
      food(c, S.d.item, cx, y - R * .5 - Math.abs(Math.sin(t * 2.6)) * 7 * op, R * .47, Math.sin(t * 2) * .07, back(seg(t, .95, .6)));
      c.fillStyle = '#fff'; c.beginPath(); for (const [a, d, p] of sp) star(c, cx - Math.cos(a) * R * d, y - Math.sin(a) * R * d - 12, 9 * op * Math.abs(Math.sin(t * 2.2 + p))); c.fill();
      fillBox(c, cx - R * 1.2, y, R * 2.4, 13, 7, '#e8ebf2');
      c.save(); c.translate(cx + up * W * .1, y - up * (S.h * .55 + R)); c.rotate(wob + up * .5); c.globalAlpha = 1 - seg(t, 1.45, .4); c.fillStyle = '#cfd5e2'; c.beginPath(); c.arc(0, 0, R, Math.PI, 0); c.fill(); c.globalAlpha *= .6; c.strokeStyle = '#fff'; c.lineWidth = 7; c.lineCap = 'round'; c.beginPath(); c.arc(0, 0, R * .8, Math.PI * 1.12, Math.PI * 1.36); c.stroke(); c.globalAlpha /= .6; c.fillStyle = '#eef1f7'; c.beginPath(); c.arc(0, -R - 7, 10, 0, TAU); c.fill(); c.restore();
    };
  },

  // Water: the screen fills up, with a ball riding the waves.
  fill(S) {
    const { c, W, H } = S, lvl = lerp(H, S.top + 58, clamp(.3 + .7 * S.d.pct)), bub = Array.from({ length: 22 }, () => ({ x: S.rnd() * W, y: S.rnd(), r: 2 + S.rnd() * 7, v: .1 + S.rnd() * .16 })), R = clamp(W * .1, 30, 44);
    const wv = (x, t, p, a) => Math.sin(x * .017 + t * 2.1 + p) * a + Math.sin(x * .031 - t * 1.5 + p) * a * .45;
    const sea = (y, t, p, a, col, al) => { c.globalAlpha = al; c.fillStyle = col; c.beginPath(); c.moveTo(0, H); for (let x = 0; x <= W + 8; x += 8) c.lineTo(x, y + wv(x, t, p, a)); c.lineTo(W + 8, H); c.fill(); c.globalAlpha = 1; };
    return (t, dt) => {
      const k = out(seg(t, .1, 2.2)), y = lerp(H + 50, lvl, k), a = 9 + 16 * (1 - k), bx = W * .5 + Math.sin(t * .5) * W * .27;
      sea(y - 13, t * .8, 2, a, S.b, .55); ball(c, bx, y - R * .35 + wv(bx, t, 0, a), R, Math.sin(t * .9) * .7); sea(y, t, 0, a, S.b, .93);
      c.strokeStyle = '#fff'; c.lineWidth = 1.6; for (const b of bub) { b.y -= b.v * dt; if (b.y < 0) { b.y = 1; b.x = S.rnd() * W; } const by = lerp(y + 24, H, b.y); if (by > H) continue; c.globalAlpha = .55 * Math.min(1, b.y * 5); c.beginPath(); c.arc(b.x + Math.sin(t * 2 + b.r) * 5, by, b.r, 0, TAU); c.stroke(); } c.globalAlpha = 1;
      const n = S.days.length, sp = (W - 44) / n; S.days.forEach((d, i) => { const q = back(seg(t, 1.6 + i * .1, .4)), x = 22 + sp * (i + .5), yy = S.bot - 18, hit = d.water >= S.d.goal; if (q <= 0) return; c.fillStyle = hit ? S.a : S.bg; c.globalAlpha = hit ? 1 : .5; c.beginPath(); c.arc(x, yy, 17 * q, 0, TAU); c.fill(); c.globalAlpha = 1; text(c, d.l, x, yy + 1, 14 * q, { w: 700, color: hit ? '#10222b' : '#fff' }); });
    };
  },
  // Water: seven glasses poured one after another.
  glasses(S) {
    const { c, W } = S, C = cols(S, 18, 7), gh = Math.min(S.h * .7, 300), base = S.bot - 28, top = base - gh;
    return t => {
      C.forEach(({ d, i, x, w, cx }) => {
        const pct = clamp((d.water || 0) / S.d.goal, 0, 1), t0 = .3 + i * .28, k = out(seg(t, t0, .65)), lv = pct * k * (gh - 12), hit = d.water >= S.d.goal, e = back(seg(t, i * .05, .5));
        const bw = w * .78, shape = () => { c.beginPath(); c.moveTo(cx - w / 2, top); c.lineTo(cx - bw / 2, base - 4); c.quadraticCurveTo(cx, base + 3, cx + bw / 2, base - 4); c.lineTo(cx + w / 2, top); };
        c.save(); c.translate(0, (1 - e) * 60); c.globalAlpha = clamp(e);
        if (k > 0 && k < .97) fillBox(c, cx - 3, S.top - 20, 6, base - lv - S.top + 14, 3, S.a, .9);
        c.save(); shape(); c.closePath(); c.globalAlpha *= .16; c.fillStyle = '#fff'; c.fill(); c.globalAlpha /= .16; c.clip(); c.fillStyle = hit ? S.a : S.b; c.beginPath(); c.moveTo(x - 4, base + 9); for (let q = -4; q <= w + 4; q += 4) c.lineTo(x + q, base - lv + Math.sin(q * .16 + t * 5 + i) * (1.6 + 5 * (1 - k)) * (lv > 4 ? 1 : 0)); c.lineTo(x + w + 4, base + 9); c.fill(); c.restore();
        c.strokeStyle = '#fff'; c.lineWidth = 2.4; c.lineJoin = 'round'; c.globalAlpha *= .9; shape(); c.stroke(); c.restore();
        S.at(t, t0 + .6, () => { if (hit) S.spark(cx, top, 8, S.a); });
        text(c, d.l, cx, S.bot - 6, 14, { w: 600, alpha: .9 }); if (hit) tick(c, cx, top - 18, 15, seg(t, t0 + .6, .3), S.a, 3.6);
      });
    };
  },

  // The game: a ball arcs in from different spots and drops through the net.
  shot(S) {
    const { c, W } = S, hx = W * .7, hy = S.top + S.h * .36, rw = clamp(W * .105, 32, 46), R = rw * .62, T = 2.5; let last = -1, rip = -9;
    const spots = [[W * .1, S.bot - 30], [W * .34, S.bot - 10], [-10, S.top + S.h * .62]];
    const net = t => { const q = Math.max(0, 1 - (t - rip) * 1.7), sw = Math.sin((t - rip) * 17) * 9 * q; c.strokeStyle = '#fff'; c.lineWidth = 2; c.globalAlpha = .9; c.beginPath(); const L = rw * 1.5 * (1 + q * .14), n = 6; for (let i = 0; i <= n; i++) { const u = i / n * 2 - 1; for (const s of [-1, 1]) { c.moveTo(hx + u * rw, hy); for (let j = 1; j <= 4; j++) { const v = j / 4, sh = lerp(1, .52, v), un = clamp(u + s * j / n, -1, 1); c.lineTo(hx + un * rw * sh + sw * v, hy + L * v); } } } c.stroke(); c.globalAlpha = 1; };
    return t => {
      rays(S, hx, hy, t, .13, 12); const tt = t - .35, k = Math.floor(tt / T), u = tt - k * T, sp = spots[((k % 3) + 3) % 3];
      fillBox(c, hx + rw + 12, hy - rw * 2.3, 12, rw * 3, 3, '#fff'); fillBox(c, hx + rw + 24, hy - 14, W, 16, 3, S.b); fillBox(c, hx + rw - 2, hy - 3, 16, 7, 2, S.a);
      c.strokeStyle = S.a; c.lineWidth = 6; c.beginPath(); c.ellipse(hx, hy, rw, rw * .24, 0, Math.PI, TAU); c.stroke();
      let after = null;
      if (tt > 0) {
        const f = .95, drop = .5;
        if (u < f) { const q = u / f, x = lerp(sp[0], hx, q), peak = Math.min(sp[1], hy) - S.h * .34, y = (1 - q) * (1 - q) * sp[1] + 2 * q * (1 - q) * (peak * 1.35 - hy * .35) + q * q * hy; c.fillStyle = '#fff'; for (let j = 1; j < 7; j++) { const q2 = q - j * .045; if (q2 < 0) break; c.globalAlpha = .34 - j * .045; c.beginPath(); c.arc(lerp(sp[0], hx, q2), (1 - q2) * (1 - q2) * sp[1] + 2 * q2 * (1 - q2) * (peak * 1.35 - hy * .35) + q2 * q2 * hy, R * (.8 - j * .08), 0, TAU); c.fill(); } c.globalAlpha = 1; ball(c, x, y, R, -q * 7); }
        else { const q = u - f; if (k > last) { last = k; rip = t; if (S.d.win) { S.burst(hx, hy + rw, k ? 18 : 48); S.shake(k ? 3 : 7); } } after = q < drop ? hy + q * 260 + q * q * 900 : null; if (q >= drop) { const y0 = hy + drop * 260 + drop * drop * 900, fl = S.bot - R + 10, y = Math.min(fl, y0 + (q - drop) * 1000); ball(c, hx - (y >= fl ? (q - drop) * 60 : 0), y - (y >= fl ? Math.abs(Math.sin((q - drop) * 7)) * 46 * Math.exp(-(q - drop) * 1.6) : 0), R, -7 - q * 3); } }
      }
      if (after != null) ball(c, hx, after, R, -7); net(t); c.strokeStyle = S.a; c.lineWidth = 6; c.beginPath(); c.ellipse(hx, hy, rw, rw * .24, 0, 0, Math.PI); c.stroke();
    };
  },
  // The game: the arena scoreboard lights up bulb by bulb.
  board(S) {
    const { c, W } = S, D = { 0: '0e11191513110e', 1: '040c040404040e', 2: '0e11010204081f', 3: '1f02040201110e', 4: '02060a121f0202', 5: '1f101e0101110e', 6: '0608101e11110e', 7: '1f010204080808', 8: '0e11110e11110e', 9: '0e11110f01020c' };
    const w = Math.min(W - 32, 400), x0 = (W - w) / 2, bh = Math.min(S.h * .78, w * .74), y0 = S.top + (S.h - bh) / 2, half = w / 2;
    const dots = (str, cx) => { const n = str.length, st = Math.min((half - 30) / (n * 6 - 1), bh * .44 / 7), W2 = (n * 6 - 1) * st, o = []; [...str].forEach((ch, k) => { for (let r = 0; r < 7; r++) { const bits = parseInt(D[ch].slice(r * 2, r * 2 + 2), 16); for (let q = 0; q < 5; q++) o.push([cx - W2 / 2 + (k * 6 + q + .5) * st, y0 + bh * .42 + (r + .5) * st, bits >> (4 - q) & 1, S.rnd()]); } }); return { o, r: st * .4 }; };
    const A = dots(String(S.d.us), x0 + half / 2), B = dots(String(S.d.them), x0 + half * 1.5), spot = [0, 1, 2, 3];
    return t => {
      for (const i of spot) { const a = Math.sin(t * .8 + i * 1.6) * .5 + (i - 1.5) * .22, X = W * (.1 + i * .27); c.globalAlpha = .13; c.fillStyle = S.a; c.beginPath(); c.moveTo(X, S.H + 20); c.lineTo(X + Math.sin(a - .1) * S.H * 1.2, S.H - Math.cos(a - .1) * S.H * 1.2); c.lineTo(X + Math.sin(a + .1) * S.H * 1.2, S.H - Math.cos(a + .1) * S.H * 1.2); c.fill(); } c.globalAlpha = 1;
      const k = back(seg(t, .05, .65), 1.2), sw = Math.sin(t * 2) * .012 * Math.exp(-t * .3); c.save(); c.translate(W / 2, y0 - 200); c.rotate(sw); c.translate(-W / 2, -y0 + 200 - (1 - k) * (y0 + bh));
      fillBox(c, x0 + w * .2 - 2, -400, 4, y0 + 410, 0, '#fff', .35); fillBox(c, x0 + w * .8 - 2, -400, 4, y0 + 410, 0, '#fff', .35); fillBox(c, x0 - 5, y0 - 5, w + 10, bh + 10, 20, S.b); fillBox(c, x0, y0, w, bh, 16, '#0c0a12');
      const run = Math.floor(t * 9); for (let i = 0; i < 22; i++) { c.fillStyle = (i + run) % 3 ? '#4a3d2a' : S.a; for (const y of [y0 + 11, y0 + bh - 11]) { c.beginPath(); c.arc(x0 + 16 + i * (w - 32) / 21, y, 3, 0, TAU); c.fill(); } }
      [[S.d.logo, 'Pilots', x0 + half / 2], [S.d.oppLogo, S.d.opp, x0 + half * 1.5]].forEach(([src, name, cx]) => { const im = pic(src), s = bh * .17; if (im) { fillBox(c, cx - s / 2, y0 + bh * .085, s, s, s * .2, '#fff', .96); c.drawImage(im, cx - s * .43, y0 + bh * .085 + s * .07, s * .86, s * .86); } text(c, name, cx, y0 + bh * .335, 15, { w: 600, max: half - 24 }); });
      const draw = (g, col, t0) => { for (const [x, y, on, r] of g.o) { const lit = on && t > t0 + r * .9; c.fillStyle = lit ? col : '#251f30'; c.beginPath(); c.arc(x, y, g.r * (lit ? 1.08 : .9), 0, TAU); c.fill(); } };
      draw(B, S.d.win ? '#b9b3c9' : S.a, .8); draw(A, S.d.win ? S.a : '#b9b3c9', 1.15); text(c, S.d.win ? 'FINAL · PILOTS WIN' : 'FINAL', W / 2, y0 + bh * .925, 13, { w: 700, color: S.a, alpha: S.d.win && Math.sin(t * 5) < -.4 ? .35 : 1 }); c.restore();
      S.at(t, .5, () => S.shake(5)); S.at(t, 2.1, () => { if (S.d.win) S.rain(); });
    };
  },

  // Training: a shot chart. The court draws itself, then one make per session.
  chart(S) {
    const { c, W } = S, w = Math.min(W - 36, S.h * 1.05), x0 = (W - w) / 2, y0 = S.top + (S.h - w * .88) / 2, h = w * .88, hx = W / 2, hy = y0 + h * .13, n = Math.min(S.d.list.length, 14);
    const sp = Array.from({ length: n }, (_, i) => { const a = lerp(.14, .86, (i * .618 + .2) % 1) * Math.PI, r = w * (.27 + ((i * .37) % 1) * .26); return [hx + Math.cos(a) * r, hy + Math.sin(a) * r * .98]; });
    const lines = new Path2D(); lines.rect(x0, y0, w, h); lines.rect(hx - w * .16, y0, w * .32, h * .4); lines.moveTo(hx + w * .11, y0 + h * .4); lines.arc(hx, y0 + h * .4, w * .11, 0, TAU); lines.moveTo(x0 + w * .06, y0); lines.lineTo(x0 + w * .06, y0 + h * .2); lines.arc(hx, hy, w * .455, Math.PI - .16, .16, true); lines.lineTo(x0 + w * .94, y0);
    return t => {
      fillBox(c, x0, y0, w, h, 6, S.b, .35 * seg(t, 0, .5)); c.save(); c.strokeStyle = '#fff'; c.globalAlpha = .8; c.lineWidth = 2.4; const L = w * 9; c.setLineDash([L * out(seg(t, .1, 1.5)), L]); c.stroke(lines); c.restore();
      fillBox(c, hx - w * .07, y0 + h * .055, w * .14, 4, 2, '#fff'); c.strokeStyle = S.a; c.lineWidth = 4; c.beginPath(); c.arc(hx, hy, w * .035, 0, TAU); c.stroke();
      sp.forEach(([x, y], i) => {
        const t0 = .8 + i * Math.min(.42, 3.6 / n), k = seg(t, t0, .62); if (!k) return; const e = back(seg(t, t0, .3)), mx = (x + hx) / 2, my = Math.min(y, hy) - w * .16, P = q => [(1 - q) * (1 - q) * x + 2 * q * (1 - q) * mx + q * q * hx, (1 - q) * (1 - q) * y + 2 * q * (1 - q) * my + q * q * hy];
        c.strokeStyle = S.a; c.globalAlpha = .55 * (1 - .55 * seg(t, t0 + .7, .8)); c.lineWidth = 2.5; c.setLineDash([2, 7]); c.lineCap = 'round'; c.beginPath(); c.moveTo(x, y); for (let q = .08; q <= k; q += .08) c.lineTo(...P(q)); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
        c.fillStyle = S.a; c.beginPath(); c.arc(x, y, 12 * e, 0, TAU); c.fill(); text(c, S.d.list[i], x, y + 1, 12 * e, { w: 700, color: '#17131f' }); if (k < 1) { const [bx, by] = P(k); ball(c, bx, by, 11 + Math.sin(k * Math.PI) * 6, k * 8); } S.at(t, t0 + .62, () => S.spark(hx, hy, 9, S.a));
      });
    };
  },
  // Training: a ball bouncing along the week, higher on the bigger days.
  bounce(S) {
    const { c, W } = S, C = cols(S, 14, 5), y0 = S.bot - 52, R = clamp(W * .062, 20, 30), P = .5, lit = Array(7).fill(-9), mx = Math.max(1, ...S.days.map(d => d.acts)); let last = -1;
    return t => {
      const u = Math.max(0, t - .3) / P, k = Math.floor(u), f = u - k, a = C[k % 7], b = C[(k + 1) % 7], wrap = k % 7 === 6;
      if (k > last) { last = k; lit[k % 7] = t; const n = a.d.acts; if (n) { S.shake(1.5 * n); S.spark(a.cx, y0, 4 + n * 4, S.a); } }
      C.forEach(({ d, i, x, w, cx }) => { const g = Math.max(0, 1 - (t - lit[i]) * 2.4), seen = t - lit[i] < 90, dn = g * 9; fillBox(c, x, y0 + dn, w, 62, 10, d.acts && seen ? S.a : S.b, d.acts ? 1 : .5); text(c, d.l, cx, y0 + 22 + dn, 16, { w: 700, color: d.acts && seen ? '#17131f' : '#fff' }); text(c, d.acts ? '×' + d.acts : 'rest', cx, y0 + 43 + dn, 12, { w: 600, color: d.acts && seen ? '#17131f' : '#fff', alpha: .8 }); if (g) { c.strokeStyle = '#fff'; c.globalAlpha = g * .7; c.lineWidth = 2; c.beginPath(); c.ellipse(cx, y0, (1 - g) * 60 + 10, (1 - g) * 14 + 3, 0, 0, TAU); c.stroke(); c.globalAlpha = 1; } });
      const hgt = (S.h - 110) * lerp(.3, .98, (b.d.acts || .2) / mx), at = q => [wrap ? (q < .5 ? lerp(a.cx, W + 60, q * 2) : lerp(-60, b.cx, q * 2 - 1)) : lerp(a.cx, b.cx, q), y0 - R - hgt * 4 * q * (1 - q)];
      for (let j = 5; j > 0; j--) { const q = f - j * .06; if (q < 0) continue; const [x, y] = at(q); c.globalAlpha = .26 - j * .04; c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, R * (1 - j * .1), 0, TAU); c.fill(); } c.globalAlpha = 1;
      const [x, y] = t < .3 ? [C[0].cx, lerp(-R, y0 - R, Math.pow(t / .3, 2))] : at(f); ball(c, x, y, R, t * 5, Math.max(0, .2 - Math.min(f, 1 - f) * 2.4));
    };
  },

  // Recovery: a heart made of a few hundred sparks.
  heart(S) {
    const { c, W } = S, z = Math.min(W * .42, S.h * .5) / 17, cx = W / 2, cy = S.top + S.h * .47, N = 380;
    const pts = Array.from({ length: N }, (_, i) => { const a = i / N * TAU * 21, r = i % 3 ? Math.pow(S.rnd(), .42) : 1, x = 16 * Math.pow(Math.sin(a), 3), y = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)); return { x: x * r, y: y * r, sx: S.rnd() * W - cx, sy: S.rnd() * S.H - cy, d: S.rnd() * .7, s: 2 + S.rnd() * 3.6, p: S.rnd() * 6, e: r === 1 }; });
    return t => {
      const bt = (t % .95) / .95, beat = bt < .14 ? Math.sin(bt / .14 * Math.PI) * .09 : bt > .2 && bt < .36 ? Math.sin((bt - .2) / .16 * Math.PI) * .05 : 0, on = seg(t, 1.1, .4);
      if (on) { const r = bt; c.globalAlpha = (1 - r) * .3 * on; c.strokeStyle = S.a; c.lineWidth = 3; c.beginPath(); c.arc(cx, cy, z * (13 + r * 14), 0, TAU); c.stroke(); }
      // Once the sparks land, they fuse into a solid heart.
      const fuse = seg(t, 1, .5); if (fuse) { c.globalAlpha = fuse; c.fillStyle = S.a; c.beginPath(); for (let j = 0; j <= 60; j++) { const a = j / 60 * TAU, q = z * (1 + beat * on) * 1.02; c.lineTo(cx + 16 * Math.pow(Math.sin(a), 3) * q, cy - (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) * q); } c.fill(); c.globalAlpha = 1; }
      for (const g of [0, 1]) { c.fillStyle = g ? S.a : '#fff'; c.globalAlpha = g ? 1 : .8 - .35 * fuse; c.beginPath(); for (const p of pts) { if (p.e !== !!g) continue; const k = out(seg(t, p.d, 1)), q = z * (1 + beat * on), x = cx + lerp(p.sx, p.x * q + Math.sin(t * 2 + p.p) * 1.5, k), y = cy + lerp(p.sy, p.y * q + Math.cos(t * 1.7 + p.p) * 1.5, k); c.rect(x - p.s / 2, y - p.s / 2, p.s, p.s); } c.fill(); } c.globalAlpha = 1;
      text(c, S.d.pct + '%', cx, cy - z * 1.8, z * 8.4 * (1 + beat * on), { w: 700, alpha: seg(t, 1.3, .3), color: S.bg });
    };
  },
  // Recovery: a big battery, and a cell for each day.
  battery(S) {
    const { c, W } = S, w = Math.min(W * .74, 300), h = Math.min(S.h * .5, w * .52), x = (W - w) / 2 - 6, y = S.top + (S.h - h - 74) / 2, C = cols(S, 22, 8);
    return t => {
      const k = out(seg(t, .3, 1.7)), p = S.d.pct / 100 * k; fillBox(c, x + w + 4, y + h * .3, 13, h * .4, 5, '#fff'); c.strokeStyle = '#fff'; c.lineWidth = 6; box(c, x, y, w, h, 22); c.stroke();
      c.save(); box(c, x + 9, y + 9, w - 18, h - 18, 14); c.clip(); c.fillStyle = S.a; const X = x + 9 + (w - 18) * p; c.beginPath(); c.moveTo(x, y); for (let q = 0; q <= h; q += 6) c.lineTo(X + Math.sin(q * .07 + t * 4) * 5 * (p < 1 ? 1 : 0), y + q); c.lineTo(x, y + h); c.fill();
      c.fillStyle = '#fff'; c.globalAlpha = .35; for (let i = 0; i < 6; i++) { const q = (t * .5 + i / 6) % 1; c.fillRect(x + q * (X - x), y, 14, h); } c.restore(); c.globalAlpha = 1;
      text(c, Math.round(S.d.pct * k) + '%', x + w / 2, y + h / 2 + 2, h * .36, { w: 700, color: p > .55 ? '#10231a' : '#fff' }); S.at(t, 1.9, () => { S.shake(5); S.spark(x + w, y + h / 2, 22, S.a); });
      C.forEach(({ d, i, x, w, cx }) => { const e = back(seg(t, .9 + i * .09, .5)), H = 40, v = (d.rec || 0) / 100, by = y + h + 74; if (e <= 0) return; fillBox(c, x, by - H, w, H, 7, '#fff', .16); fillBox(c, x, by - H * v * e, w, H * v * e, 7, i === S.d.best ? S.a : S.b); text(c, d.l, cx, by + 14, 13, { w: 600, alpha: .85 }); });
    };
  },

  // To-dos: each one balled up and shot into the bin.
  toss(S) {
    const { c, W } = S, n = S.d.count, m = Math.min(n, 9), bx = W * .74, bw = clamp(W * .15, 48, 66), bt = S.bot - clamp(S.h * .34, 84, 130), bb = S.bot, dt0 = Math.min(.62, 4 / m), F = .85; let jig = -9;
    const lump = Array.from({ length: 11 }, () => .82 + S.rnd() * .3);
    const paper = (x, y, r, rot) => { c.save(); c.translate(x, y); c.rotate(rot); c.fillStyle = '#fff'; c.beginPath(); lump.forEach((q, i) => { const a = i / 11 * TAU; c.lineTo(Math.cos(a) * r * q, Math.sin(a) * r * q); }); c.closePath(); c.fill(); c.strokeStyle = S.bg; c.globalAlpha = .4; c.lineWidth = 1.6; c.beginPath(); c.moveTo(-r * .6, -r * .1); c.lineTo(0, r * .15); c.lineTo(r * .5, -r * .4); c.moveTo(0, r * .15); c.lineTo(r * .1, r * .7); c.stroke(); c.restore(); };
    return t => {
      const inn = Math.floor(clamp((t - .5 - F) / dt0 + 1, 0, m)), wob = Math.sin((t - jig) * 24) * .06 * Math.exp(-(t - jig) * 5);
      c.globalAlpha = .3; c.fillStyle = S.b; c.beginPath(); c.arc(bx, bt - 10, W * .3, 0, TAU); c.fill(); c.globalAlpha = 1;
      c.save(); c.translate(bx, bb); c.rotate(wob); c.translate(-bx, -bb); c.fillStyle = '#0c0b10'; c.globalAlpha = .5; c.beginPath(); c.ellipse(bx, bt, bw, bw * .2, 0, 0, TAU); c.fill(); c.globalAlpha = 1;
      for (let i = 0; i < Math.min(inn, 7); i++) paper(bx + [-.5, .1, .55, -.2, .35, -.45, .05][i] * bw, bt + 4 - (i > 3 ? 14 : 0), 17, i * 1.7); c.restore();
      for (let i = 0; i < m; i++) { const q = (t - .5 - i * dt0) / F; if (q < 0) { if (i === Math.ceil((t - .5) / dt0) || (t < .5 && !i)) paper(W * .13, S.bot - 26, 20 * back(seg(t, i ? .5 + i * dt0 - .25 : .1, .25)), i); continue; } if (q >= 1) { S.at(t, .5 + i * dt0 + F, () => { jig = t; S.shake(3); S.spark(bx, bt, 8, S.a); if (i === m - 1 && n >= 4) S.burst(bx, bt, 40); }); continue; } const x = lerp(W * .13, bx, q), y = lerp(S.bot - 26, bt, q) - Math.sin(q * Math.PI) * (S.h * .62); paper(x, y, lerp(20, 17, q), q * 9 + i); }
      c.save(); c.translate(bx, bb); c.rotate(wob); c.translate(-bx, -bb); c.fillStyle = S.a; c.beginPath(); c.moveTo(bx - bw, bt); c.ellipse(bx, bt, bw, bw * .2, 0, Math.PI, 0, true); c.lineTo(bx + bw * .76, bb); c.ellipse(bx, bb, bw * .76, bw * .15, 0, 0, Math.PI); c.closePath(); c.fill(); c.strokeStyle = S.bg; c.globalAlpha = .28; c.lineWidth = 3; c.beginPath(); for (const q of [-.55, 0, .55]) { c.moveTo(bx + q * bw, bt + 26); c.lineTo(bx + q * bw * .8, bb - 10); } c.stroke(); c.globalAlpha = 1; text(c, String(inn), bx, (bt + bb) / 2 + 10, 40, { w: 700, color: '#17131f' }); c.restore();
    };
  },
  // To-dos: a wall of sticky notes with her real ones, stamped done.
  stickies(S) {
    const { c, W } = S, L = S.d.titles.slice(0, S.h > 330 ? 9 : 6), nc = L.length <= 2 ? L.length : L.length <= 4 ? 2 : 3, nr = Math.ceil(L.length / nc), s = Math.min((W - 36 - (nc - 1) * 12) / nc, (S.h - 12 - (nr - 1) * 12) / nr, 190), y0 = S.top + (S.h - nr * s - (nr - 1) * 12) / 2, col = ['#ffe27a', '#ffb3c7', '#a8e6ff', '#c6f0a4', '#ffcf9a', '#d9c6ff'];
    const wrap = (str, w, size) => { c.font = `600 ${size}px ${FONT}`; const o = []; let q = ''; for (const wd of str.split(/\s+/)) { const n = q ? q + ' ' + wd : wd; if (c.measureText(n).width > w && q) { o.push(q); q = wd; } else q = n; } o.push(q); if (o.length > 4) { o.length = 4; o[3] += '…'; } return o; };
    const size = clamp(s * .115, 11, 18), N = L.map((x, i) => ({ ln: wrap(x, s - 22, size), rot: (S.rnd() - .5) * .12, col: col[(i + S.d.n) % 6] }));
    return t => N.forEach((n, i) => {
      const rw = Math.floor(i / nc), inRow = Math.min(nc, L.length - rw * nc), x = W / 2 + ((i % nc) - (inRow - 1) / 2) * (s + 12), y = y0 + rw * (s + 12) + s / 2, t0 = .1 + i * .1, k = back(seg(t, t0, .5)), ts = 1 + i * .3, d = seg(t, ts, .22);
      if (k <= 0) return; c.save(); c.translate(x, y + (1 - k) * 90); c.rotate(n.rot + (1 - k) * .6 + Math.sin(t * 1.6 + i) * .012); c.scale(k, k); fillBox(c, -s / 2 + 3, -s / 2 + 6, s, s, 5, '#000', .22); fillBox(c, -s / 2, -s / 2, s, s, 5, n.col); fillBox(c, -s * .16, -s / 2 - 5, s * .32, 13, 2, '#fff', .55);
      n.ln.forEach((l, j) => text(c, l, -s / 2 + 11, -s / 2 + 22 + size * .4 + j * size * 1.28, size, { align: 'left', w: 600, color: '#2a2233', alpha: d ? .55 : 1 }));
      if (d) { const z = lerp(2.4, 1, out(d)); c.save(); c.globalAlpha = d; c.translate(s * .2, s * .24); c.rotate(-.18); c.scale(z, z); c.fillStyle = '#1c9a5b'; c.beginPath(); c.arc(0, 0, s * .19, 0, TAU); c.fill(); tick(c, 0, 0, s * .2, 1, '#fff'); c.restore(); } c.restore();
      S.at(t, ts + .2, () => { S.shake(4); S.spark(x + s * .2, y + s * .24, 7); if (i === N.length - 1 && S.d.count >= 4) S.burst(W / 2, S.top + S.h / 2, 40); });
    });
  },

  // Phone bricked: a wall goes up over the phone.
  wall(S) {
    const { c, W } = S, pw = Math.min(W * .4, S.h * .46), ph = Math.min(pw * 1.95, S.h - 10), px = (W - pw) / 2, py = S.top + (S.h - ph) / 2, bw = 58, bh = 25, B = [];
    for (let r = 0, y = S.bot + 16; y > py + ph * .16; r++, y -= bh + 3) for (let x = r % 2 ? -bw / 2 : 0; x < W; x += bw + 3) B.push({ x, y: y - bh, t: 1.1 + r * .24 + S.rnd() * .2, q: S.rnd() });
    return t => {
      const bz = t < 1.5 ? Math.sin(t * 60) * 2.4 * (Math.sin(t * 5) > 0 ? 1 : 0) : 0; fillBox(c, px + bz, py, pw, ph, 24, '#f2f3f8'); const off = seg(t, 2.6, .5); fillBox(c, px + 7 + bz, py + 7, pw - 14, ph - 14, 18, '#17131f');
      if (off < 1) for (let i = 0; i < 4; i++) { const k = back(seg(t, .15 + i * .2, .35)) * (1 - off); fillBox(c, px + 15 + bz, py + 30 + i * 40, (pw - 30) * k, 32, 8, [S.a, '#fff', S.b, '#fff'][i], .92); }
      if (t > 3) { const n = 3; for (let i = 0; i < n; i++) { const q = ((t - 3) * .4 + i / n) % 1; text(c, 'z', W / 2 + pw * .16 + q * 58 + Math.sin(q * 7) * 8, py + ph * .2 - q * 70, 20 + q * 26, { w: 700, alpha: Math.sin(q * Math.PI), color: S.a }); } }
      for (const b of B) { const k = seg(t, b.t, .3); if (!k) continue; const y = lerp(-60, b.y, k * k); fillBox(c, b.x, y, bw, bh, 4, S.b, 1); fillBox(c, b.x, y, bw, bh, 4, b.q > .5 ? '#fff' : '#000', b.q > .5 ? .1 : .12); }
      for (let r = 0; r < 5; r++) S.at(t, 1.5 + r * .4, () => S.shake(4));
    };
  },
  // Logged days: seven tiles flip over, with a fire underneath.
  tiles(S) {
    const { c, W } = S, C = cols(S, 18, 7), w = C[0].w, h = w * 1.35, y = S.top + S.h * .4, fl = Array.from({ length: 11 }, () => [S.rnd() * 6, 3.4 + S.rnd() * 2.6, .7 + S.rnd() * .5]), em = Array.from({ length: 26 }, () => [S.rnd(), S.rnd(), .25 + S.rnd() * .3]), FH = S.H - y - h * .75;
    return t => {
      const heat = seg(t, .8, 1.6) * S.d.count / 7;
      for (const [q, col, ph] of [[1, S.b, 0], [.68, S.a, 2], [.36, '#fff6d8', 4]]) {
        const n = 7, w2 = W / n; c.fillStyle = col; c.beginPath(); c.moveTo(-20, S.H + 20);
        for (let i = -1; i <= n; i++) { const [p, v, m] = fl[(i + 1 + ph) % 11], x = i * w2 + (ph ? w2 / 2 * (ph % 4 ? 1 : 0) : 0), lick = .62 + .3 * Math.sin(t * v + p) + .08 * Math.sin(t * v * 2.3), top = S.H - FH * q * heat * m * lick, sway = Math.sin(t * 2.6 + p) * 13, dip = S.H - FH * q * heat * .2; c.quadraticCurveTo(x + w2 * .12, lerp(dip, top, .45), x + w2 * .5 + sway, top); c.quadraticCurveTo(x + w2 * .88, lerp(dip, top, .45), x + w2, dip); }
        c.lineTo(W + 20, S.H + 20); c.fill();
      }
      c.fillStyle = S.a; for (const [x, p, v] of em) { const k = (p + t * v) % 1; c.globalAlpha = (1 - k) * heat; c.fillRect(x * W + Math.sin(k * 9 + p * 9) * 12, S.H - k * (FH + h), 4, 4); } c.globalAlpha = 1;
      C.forEach(({ d, i, cx }) => { const t0 = .35 + i * .15, k = seg(t, t0, .4), sx = Math.abs(Math.cos(k * Math.PI)), f = k > .5, on = f && d.logged, hop = Math.sin(k * Math.PI) * 24; c.save(); c.translate(cx, y - hop + Math.sin(t * 2.4 + i * .7) * 3); c.scale(Math.max(.03, sx), 1); fillBox(c, -w / 2, -h / 2, w, h, 10, on ? '#fff' : S.b, on ? 1 : .8); if (f) { text(c, d.l, 0, -h * .2, w * .36, { w: 700, color: on ? '#17131f' : '#fff' }); on ? tick(c, 0, h * .18, w * .42, 1, '#1c9a5b') : text(c, '–', 0, h * .18, 18); } c.restore(); S.at(t, t0 + .4, () => { if (d.logged) S.spark(cx, y, 6, S.a); }); });
      S.at(t, 1.9, () => { if (S.d.count === 7) { S.shake(5); S.burst(W / 2, y, 44); } });
    };
  },
  // Journal: the pen writes a line for every day she wrote.
  pen(S) {
    const { c, W } = S, n = Math.min(S.d.count, 6), pw = W - 48, y0 = S.top + 28, ph = Math.min(S.h - 36, 110 * (n + 1)), lh = ph / (n + 1), pts = [];
    for (let r = 0; r < n; r++) for (let q = 0; q <= 90; q++) { const a = q / 90 * TAU * (6 + r % 3), end = r === n - 1 ? .7 : 1; pts.push([24 + 26 + q / 90 * (pw - 60) * end + Math.cos(a) * 9, y0 + lh * (r + 1) + Math.sin(a) * lh * .19 * (1 + .5 * Math.sin(q * .3 + r)), q === 0]); }
    return t => {
      const e = back(seg(t, 0, .6), 1); c.save(); c.translate(0, (1 - e) * 200); c.rotate((1 - e) * .1 - .012); fillBox(c, 24, y0, pw, ph, 12, '#fffaf0'); c.strokeStyle = S.b; c.globalAlpha = .3; c.lineWidth = 1.4; c.beginPath(); for (let r = 1; r <= n; r++) { c.moveTo(38, y0 + lh * r + lh * .28); c.lineTo(W - 38, y0 + lh * r + lh * .28); } c.stroke(); c.globalAlpha = 1;
      const m = Math.floor(seg(t, .5, 3.6) * (pts.length - 1)); c.strokeStyle = S.bg; c.lineWidth = 3.4; c.lineCap = c.lineJoin = 'round'; c.beginPath(); for (let i = 0; i <= m; i++) pts[i][2] ? c.moveTo(pts[i][0], pts[i][1]) : c.lineTo(pts[i][0], pts[i][1]); c.stroke();
      const [x, y] = pts[m]; c.translate(x, y); c.rotate(.62 + (t < 4.1 ? Math.sin(t * 22) * .05 : 0)); fillBox(c, -7, -104, 14, 84, 4, S.a); fillBox(c, -7, -114, 14, 14, 5, '#fff'); c.fillStyle = '#e9c9a0'; c.beginPath(); c.moveTo(-7, -20); c.lineTo(7, -20); c.lineTo(0, 0); c.fill(); c.fillStyle = '#17131f'; c.beginPath(); c.moveTo(-2.4, -7); c.lineTo(2.4, -7); c.lineTo(0, 0); c.fill(); c.restore();
    };
  },
  // Caffeine: a bolt throwing sparks.
  bolt(S) {
    const { c, W } = S, cx = W / 2, cy = S.top + S.h * .5, z = Math.min(W * .3, S.h * .42) / 50, arcs = []; let next = .5;
    const shape = [[8, -50], [-28, 8], [-4, 8], [-12, 50], [28, -12], [4, -12], [22, -50]];
    return t => {
      if (t > next) { next = t + .1 + S.rnd() * .2; const a = S.rnd() * TAU; let r = 30 * z, x = Math.cos(a) * r, y = Math.sin(a) * r; const p = [[x, y]]; for (let i = 0; i < 7; i++) { r += 11 * z; const q = a + (S.rnd() - .5) * .5; p.push([Math.cos(q) * r, Math.sin(q) * r]); } arcs.push({ t, p }); if (arcs.length > 7) arcs.shift(); }
      for (let j = 3; j > 0; j--) { c.globalAlpha = .15; c.fillStyle = S.b; c.beginPath(); c.arc(cx, cy, z * (30 + j * 16) * (1 + .04 * Math.sin(t * 7 + j)), 0, TAU); c.fill(); }
      c.save(); c.translate(cx, cy); c.lineJoin = 'round'; for (const a of arcs) { const k = 1 - (t - a.t) / .4; if (k <= 0) continue; c.globalAlpha = k; c.strokeStyle = S.a; c.lineWidth = 4 * k + 1; c.beginPath(); a.p.forEach(q => c.lineTo(q[0], q[1])); c.stroke(); } c.globalAlpha = 1;
      const k = back(seg(t, .1, .5), 2.4) * (1 + .03 * Math.sin(t * 26)); c.scale(k * z, k * z); c.rotate(Math.sin(t * 2) * .05); c.fillStyle = '#fff'; c.beginPath(); shape.forEach(p => c.lineTo(...p)); c.closePath(); c.fill(); c.strokeStyle = S.a; c.lineWidth = 3; c.stroke(); c.restore(); S.at(t, .45, () => { S.shake(6); S.spark(cx, cy, 24, S.a); });
    };
  },
  // Feeling better: a jagged line that settles down.
  calm(S) {
    const { c, W } = S, cy = S.top + S.h * .5, A = Math.min(S.h * .36, 120), r = clamp(S.d.now / Math.max(.1, S.d.was), .08, .9);
    return t => {
      const e = out(seg(t, .1, 2.4)) * W; for (const [w, al] of [[16, .16], [6, 1]]) { c.globalAlpha = al; c.lineWidth = w; c.strokeStyle = S.a; c.lineJoin = c.lineCap = 'round'; c.beginPath(); for (let x = 0; x <= e; x += 4) { const k = x / W, am = lerp(1, r, clamp((k - .2) / .45)), j = 1 - clamp((k - .25) / .35), p = x * .07 - t * 5, tri = Math.asin(Math.sin(p)) * .64; c.lineTo(x, cy + (tri * j + Math.sin(p * .55) * (1 - j)) * A * am); } c.stroke(); } c.globalAlpha = 1;
      text(c, 'Last week ' + S.d.was, 24, S.bot - 12, 15, { align: 'left', w: 600, alpha: .8 * seg(t, .4, .5) }); text(c, 'This week ' + S.d.now, W - 24, S.bot - 12, 15, { align: 'right', w: 600, alpha: seg(t, 1.8, .5) });
    };
  },

  // This week against last week, category by category.
  versus(S) {
    const { c, W } = S, R = S.d.rows, rh = Math.min(66, (S.h - 34) / R.length), y0 = S.top + 30 + (S.h - 34 - rh * R.length) / 2, cx = W / 2, mw = W / 2 - 74;
    return t => {
      text(c, 'Last week', cx - 14, y0 - 14, 13, { align: 'right', alpha: .75 }); text(c, 'This week', cx + 14, y0 - 14, 13, { align: 'left', w: 600 });
      fillBox(c, cx - 1, y0, 2, rh * R.length * out(seg(t, .1, .6)), 1, '#fff', .4);
      R.forEach((r, i) => { const y = y0 + i * rh, t0 = .35 + i * .3, k = back(seg(t, t0, .6), 1), mx = Math.max(r.a, r.b) || 1, bh = Math.min(20, rh * .36), by = y + rh * .5, e = seg(t, t0 + .3, .3), won = r.b > r.a, tie = r.a === r.b;
        text(c, r.l, 20, y + rh * .2, 12.5, { align: 'left', alpha: .8 * seg(t, t0, .3) }); const l = Math.max(4, r.a / mx * mw * k), q = Math.max(4, r.b / mx * mw * k); fillBox(c, cx - 8 - l, by - bh * .1, l, bh, 6, !won && !tie ? '#fff' : S.b, 1); fillBox(c, cx + 8, by - bh * .1, q, bh, 6, won ? S.a : S.b, 1);
        text(c, r.at, cx - 16 - l, by + bh * .42, 13, { align: 'right', w: 600, alpha: e * .85 }); text(c, r.bt, cx + 16 + q, by + bh * .42, 13, { align: 'left', w: 700, alpha: e }); if (won) S.at(t, t0 + .5, () => { S.spark(cx + 8 + q, by + bh * .4, 8, S.a); S.shake(2); }); });
      S.at(t, .6 + R.length * .3, () => { if (S.d.won) S.burst(W * .75, S.top + S.h * .4, 40); });
    };
  },
  // Her best day, picked out by a spotlight.
  spotlight(S) {
    const { c, W } = S, C = cols(S, 10, 2), y = S.bot - 40, b = S.d.best, T = 2;
    return t => {
      const k = seg(t, .2, T), hunt = k < 1 ? (Math.sin(t * 5.2) * .5 + .5) * 6 : 0, x = lerp(C[Math.round(clamp(hunt, 0, 6))].cx * .3 + lerp(C[0].cx, C[6].cx, hunt / 6) * .7, C[b].cx, out(seg(t, T - .45, .5))), on = seg(t, T, .3), rx = lerp(34, 54, on);
      if (on) rays(S, C[b].cx, y - 40, t, .2 * on, 14, S.a);
      c.globalAlpha = .3; c.fillStyle = S.a; c.beginPath(); c.moveTo(lerp(x, W / 2, .5) - 10, -10); c.lineTo(lerp(x, W / 2, .5) + 10, -10); c.lineTo(x + rx, y + 14); c.lineTo(x - rx, y + 14); c.fill(); c.globalAlpha = .5; c.beginPath(); c.ellipse(x, y + 14, rx, 11, 0, 0, TAU); c.fill(); c.globalAlpha = 1;
      C.forEach(({ d, i, cx }) => { const w = i === b, g = clamp(1 - Math.abs(cx - x) / 46), s = 26 + (w ? back(on, 2.2) * 54 : g * 6); text(c, d.l, cx, y - (w ? back(on) * 38 + Math.abs(Math.sin(t * 3)) * 12 * on : 0), s, { w: 700, color: w && on ? '#fff' : '#fff', alpha: w ? Math.max(.35 + g * .65, on) : (.35 + g * .5) * (1 - on * .55) }); });
      S.at(t, T, () => { S.shake(7); S.burst(C[b].cx, y - 50, 54); });
    };
  },
  // The small stuff: bubbles bumping around with one thing in each.
  bubbles(S) {
    const { c, W } = S, L = S.d.items, n = L.length, r0 = clamp(Math.sqrt(W * S.h * .42 / (n * Math.PI)), 40, 84), B = L.map((x, i) => ({ x, r: r0 * (i ? .92 : 1.04), px: W * (.28 + .44 * (i % 2)), py: S.top + S.h * (i + .5) / n, vx: (S.rnd() - .5) * 70, vy: (S.rnd() - .5) * 70 }));
    // Each bubble is painted once and then just moved around.
    const face = B.map((b, i) => sprite('bub' + i + b.x + S.bg, b.r * 2 + 4, b.r * 2 + 4, c => { c.translate(b.r + 2, b.r + 2); c.fillStyle = [S.a, '#fff', S.b][i % 3]; c.beginPath(); c.arc(0, 0, b.r, 0, TAU); c.fill(); c.fillStyle = '#fff'; c.globalAlpha = .4; c.beginPath(); c.ellipse(-b.r * .45, -b.r * .55, b.r * .2, b.r * .1, -.7, 0, TAU); c.fill(); c.globalAlpha = 1; const col = i % 3 === 2 ? '#fff' : '#17131f'; text(c, b.x[0], 0, -b.r * .16, b.r * .62, { w: 700, color: col, max: b.r * 1.6 }); b.x[1].split('\n').forEach((q, j) => text(c, q, 0, b.r * (.3 + j * .23), 13.5, { w: 600, color: col, max: b.r * 1.66 - j * 12 })); }));
    return (t, dt) => {
      for (const b of B) { b.px += b.vx * dt; b.py += b.vy * dt; if (b.px < b.r + 6) { b.px = b.r + 6; b.vx = Math.abs(b.vx); } if (b.px > W - b.r - 6) { b.px = W - b.r - 6; b.vx = -Math.abs(b.vx); } if (b.py < S.top + b.r + 16) { b.py = S.top + b.r + 16; b.vy = Math.abs(b.vy); } if (b.py > S.bot - b.r) { b.py = S.bot - b.r; b.vy = -Math.abs(b.vy); } }
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const A = B[i], Z = B[j], dx = Z.px - A.px, dy = Z.py - A.py, d = Math.hypot(dx, dy) || 1, m = A.r + Z.r + 4; if (d < m) { const k = (m - d) / d / 2; A.px -= dx * k; A.py -= dy * k; Z.px += dx * k; Z.py += dy * k; const rv = ((Z.vx - A.vx) * dx + (Z.vy - A.vy) * dy) / d; if (rv < 0) { const q = rv / d; A.vx += dx * q; A.vy += dy * q; Z.vx -= dx * q; Z.vy -= dy * q; } } }
      B.forEach((b, i) => { b.px = clamp(b.px, b.r + 6, W - b.r - 6); b.py = clamp(b.py, S.top + b.r + 16, S.bot - b.r); const k = back(seg(t, .1 + i * .14, .6), 2); if (k <= 0) return; c.save(); c.translate(b.px, b.py); c.scale(k * (1 + .015 * Math.sin(t * 3 + i)), k * (1 - .015 * Math.sin(t * 3 + i))); c.drawImage(face[i], -b.r - 2, -b.r - 2, b.r * 2 + 4, b.r * 2 + 4); c.restore(); });
    };
  },
  // The end: light behind her card, confetti coming down.
  finale(S) {
    const { c, W, H } = S, cy = H * .48;
    return t => { rays(S, W / 2, cy, t, .28, 16); c.globalAlpha = .2; c.fillStyle = S.a; c.beginPath(); c.arc(W / 2, cy, W * .52 * (1 + .03 * Math.sin(t * 2)), 0, TAU); c.fill(); c.globalAlpha = 1; S.at(t, .45, () => S.burst(W / 2, cy, 50)); S.at(t, .9, S.rain); S.at(t, 2.6, S.rain); };
  },
};
