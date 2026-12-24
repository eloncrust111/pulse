// The first open after a big update: a welcome, a tour she does with her own hands
// (tap the real card, swipe the real tabs), and a finish with whatever's left.
// app.js passes in what the steps need, so nothing here knows about her data.

const SEAMS = '<path d="M0 50h100M50 0v100M18 14c16 14 16 58 0 72M82 14c-16 14-16 58 0 72"/>';
const ball = (cls = '') => `<svg class="hb ${cls}" viewBox="0 0 100 100" aria-hidden="true"><circle class="hb-f" cx="50" cy="50" r="50"/><g class="hb-s">${SEAMS}</g></svg>`;
const COURT = `<svg class="hi-court" viewBox="0 0 300 600" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><path pathLength="1" d="M-10 430H310"/><path pathLength="1" d="M90 610V430H210V610"/><path pathLength="1" d="M90 430a60 60 0 0 1 120 0"/><path pathLength="1" d="M20 610V500C20 330 280 330 280 500V610"/></svg>`;
const CHECK = '<svg class="try-ok" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12"/><path pathLength="1" d="M7 12.5l3.4 3.4L17 9"/></svg>';
const wait = ms => new Promise(r => setTimeout(r, ms));
const DROP = [
  { transform: 'translateY(-75vh) scale(1)', easing: 'cubic-bezier(.5,0,.9,.6)' },
  { transform: 'translateY(0) scale(1.12,.86)', offset: .42, easing: 'cubic-bezier(.1,.5,.4,1)' },
  { transform: 'translateY(-110px) scale(1)', offset: .6, easing: 'cubic-bezier(.6,0,.9,.5)' },
  { transform: 'translateY(0) scale(1.07,.93)', offset: .78, easing: 'cubic-bezier(.1,.5,.4,1)' },
  { transform: 'translateY(-34px) scale(1)', offset: .88, easing: 'cubic-bezier(.6,0,.9,.5)' },
  { transform: 'none' },
];
const HOP = [{ transform: 'none', easing: 'cubic-bezier(.1,.5,.4,1)' }, { transform: 'translateY(-90px) rotate(90deg)', offset: .4, easing: 'cubic-bezier(.6,0,.9,.5)' }, { transform: 'translateY(0) rotate(180deg) scale(1.09,.91)', offset: .82 }, { transform: 'rotate(180deg)' }];

function screen(cls, label, html) {
  const el = document.createElement('div');
  el.className = 'hi ' + cls;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', label);
  el.innerHTML = COURT + html;
  document.body.appendChild(el);
  document.documentElement.classList.add('try-lock');
  return el;
}
const unlock = () => { if (!document.querySelector('.hi, .try')) document.documentElement.classList.remove('try-lock'); };

// o: { name, calm, buzz, fab, go, later }
export function hello(o) {
  if (document.querySelector('.hi, .try')) return;
  const el = screen('hi-in', "What's new", `
    <div class="hi-mid"><button class="hi-ball" aria-label="Bounce the ball">${ball()}</button><i class="hi-shade"></i>
      <p class="hi-k">Welcome back, ${o.name}</p><h1>Pulse just got a big update</h1><p class="hi-p">Everything you've logged is still here.<br>Want to try the new stuff?</p></div>
    <div class="hi-foot"><button class="hi-go">Show me</button><button class="hi-no">Maybe later</button></div>`);
  const b = el.querySelector('.hi-ball'), art = b.firstChild;
  let gone = false;
  if (!o.calm) {
    b.animate(DROP, { duration: 1250, delay: 150, fill: 'backwards' });
    el.querySelector('.hi-shade').animate([{ transform: 'scale(.2)', opacity: 0 }, { transform: 'scale(1)', opacity: 1, offset: .42 }, { transform: 'scale(.6)', opacity: .5, offset: .6 }, { transform: 'scale(1)', opacity: 1, offset: .78 }, { transform: 'none', opacity: 1 }], { duration: 1250, delay: 150, fill: 'backwards' });
    setTimeout(() => !gone && o.buzz(), 675);
  }
  b.onclick = () => { o.buzz(); if (!o.calm) art.animate(HOP, { duration: 620 }); };
  const key = e => { if (e.key === 'Escape') leave(false); };
  addEventListener('keydown', key);
  async function leave(show) {
    if (gone) return;
    gone = true; removeEventListener('keydown', key); o.buzz();
    if (show && !o.calm) {
      // Her ball flies down and becomes the + button.
      const f = o.fab(), r = b.getBoundingClientRect(), t = f?.getBoundingClientRect();
      if (t?.width) {
        const fly = document.createElement('div'), dx = t.left + t.width / 2 - r.left - r.width / 2, dy = t.top + t.height / 2 - r.top - r.height / 2, k = t.width / r.width;
        fly.className = 'hi-fly'; fly.innerHTML = `<div>${ball()}</div>`;
        Object.assign(fly.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
        document.body.appendChild(fly);
        b.style.visibility = 'hidden'; f.style.visibility = 'hidden';
        el.classList.add('out');
        fly.animate([{ transform: 'none' }, { transform: `translateX(${dx}px)` }], { duration: 720, easing: 'linear', fill: 'forwards' });
        const a = fly.firstChild.animate([{ transform: 'none', easing: 'cubic-bezier(.2,.6,.5,1)' }, { transform: `translateY(-70px) rotate(120deg) scale(${(1 + k) / 2})`, offset: .32, easing: 'cubic-bezier(.5,0,.85,.55)' }, { transform: `translateY(${dy}px) rotate(360deg) scale(${k})` }], { duration: 720, fill: 'forwards' });
        await Promise.race([a.finished.catch(() => {}), wait(900)]);
        fly.remove(); f.style.visibility = ''; o.buzz();
        f.animate([{ transform: 'scale(1.25,.8)' }, { transform: 'scale(.92,1.1)', offset: .45 }, { transform: 'none' }], { duration: 380, easing: 'ease-out' });
      }
    }
    el.classList.add('out');
    await wait(o.calm ? 0 : 180);
    el.remove(); unlock();
    show ? o.go() : o.later();
  }
  el.querySelector('.hi-go').onclick = () => leave(true);
  el.querySelector('.hi-no').onclick = () => leave(false);
  el.querySelector('.hi-go').focus({ preventScroll: true });
}

// steps: [{ on, t, s, hint, when, win: [title, line], act, leave, enter, allow, float, extra, then }]
//   on     what to light up (a selector, or a list to light as one); `at` aims the tap hint inside it
//   when   true once she's done it; steps without it just have a Next button
//   act    does it for her if she taps Next instead
//   then   a second thing to do in the same spot, once the first is done
export function handsOn(o, steps, done) {
  if (document.querySelector('.try')) return;
  const el = document.createElement('div');
  el.className = 'try';
  el.innerHTML = `<div class="try-hole"></div><div class="try-hint" aria-hidden="true"><i></i><i></i></div>
    <div class="try-card" role="dialog" aria-label="What's new"><div class="try-top"><div class="try-dots" aria-hidden="true">${steps.map(() => `<span>${ball()}</span>`).join('')}</div><button class="try-skip">Skip</button></div>
    <div class="try-body" aria-live="polite"></div></div>`;
  document.body.appendChild(el);
  document.documentElement.classList.add('try-lock');
  const q = s => el.querySelector(s), hole = q('.try-hole'), hint = q('.try-hint'), card = q('.try-card'), body = q('.try-body'), dots = [...el.querySelectorAll('.try-dots span')];
  let i = -1, st = null, won = false, closed = false, moving = false, auto = 0;
  let turn = 0, line = Promise.resolve(), want = false, at0 = null, did = 0;

  // Only the thing she's trying (and the card) can be touched, so a stray tap can't open something else.
  const guard = e => {
    if (e.target.closest?.('.try-card') || (!won && !moving && st?.allow && e.target.closest?.(st.allow))) return;
    e.stopPropagation();
    if (e.type === 'click') e.preventDefault();
  };
  const GUARDED = ['click', 'touchstart', 'pointerdown', 'mousedown', 'contextmenu'];
  GUARDED.forEach(t => document.addEventListener(t, guard, true));
  const key = e => { if (e.key === 'Escape') { e.stopPropagation(); end(false); } };
  addEventListener('keydown', key, true);
  addEventListener('resize', place);
  const eye = setInterval(() => { if (closed || moving) return; if (!won && st?.when?.()) win(); else place(); }, 120);

  const spot = () => {
    const rs = [].concat(st?.on || []).map(s => document.querySelector(s)?.getBoundingClientRect()).filter(r => r?.width);
    if (!rs.length) return null;
    const l = Math.min(...rs.map(r => r.left)), t = Math.min(...rs.map(r => r.top)), r = Math.max(...rs.map(r => r.right)), b = Math.max(...rs.map(r => r.bottom));
    return { l, t, w: r - l, h: b - t, r, b };
  };
  let last = '';
  function place() {
    if (!st) return;
    // Between steps the card stays put (just never off the bottom) until the next spot is ready.
    if (moving && at0 != null) {
      at0 = Math.min(at0, innerHeight - 12 - (o.floor?.() || 0) - card.offsetHeight);
      card.style.transform = `translateY(${Math.round(at0)}px)`;
      return;
    }
    const s = spot(), open = o.open?.(), H = innerHeight, h = card.offsetHeight, m = 12;
    const lit = s && !open && !st.float;
    el.classList.toggle('lit', !!lit);
    // The card goes wherever there's room: under the spot, over it, or above the tab bar.
    const box = open || (st.float ? null : s), floor = H - m - (o.floor?.() || 0);
    let top = floor - h;
    if (box) {
      const under = box.b + 18, over = box.t - 18 - h;
      top = under + h <= H - m ? (open ? Math.max(under, (box.b + H) / 2 - h / 2) : under) : over >= 40 ? over : H - m - h;
    }
    const k = [s && [s.l, s.t, s.w, s.h].map(Math.round), Math.round(top), !!lit, !!open, won].join();
    if (k === last) return;
    last = k; at0 = top;
    card.style.transform = `translateY(${Math.round(top)}px)`;
    if (lit) {
      const p = 8, rad = Math.min(30, (parseFloat(getComputedStyle(document.querySelector([].concat(st.on)[0])).borderTopLeftRadius) || 16) + p);
      Object.assign(hole.style, { transform: `translate(${s.l - p}px, ${s.t - p}px)`, width: s.w + p * 2 + 'px', height: s.h + p * 2 + 'px', borderRadius: rad + 'px' });
    }
    const aim = !open && st.at && document.querySelector(st.at)?.getBoundingClientRect(), at = (aim && { l: aim.left, r: aim.right, t: aim.top, b: aim.bottom }) || open || s || { l: 0, r: innerWidth, t: H * .25, b: H * .55 };
    hint.style.transform = `translate(${(at.l + at.r) / 2}px, ${(at.t + at.b) / 2}px)`;
  }
  const say = (t, s, extra = '', btn = 'Next', main = false) => {
    body.innerHTML = `<b class="try-t">${t}</b>${s ? `<p>${s}</p>` : ''}${extra}<button class="try-next${main ? ' main' : ''}"><i></i><span>${btn}</span></button>`;
    if (!o.calm) [...body.children].forEach((x, j) => x.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: j * 45, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }));
  };
  function ask() {
    won = false; did = 0; clearTimeout(auto);
    hint.className = 'try-hint ' + (moving ? 'none' : st.hint || 'none');
    card.classList.remove('won');
    say(st.t, st.s, st.extra?.() || '', st.when ? 'Show me' : st.btn || 'Next', !st.when);
    last = ''; place();
  }
  // The card changes the moment she taps, however fast. The page catches up behind it, in order,
  // and anything she has already skipped past is never opened.
  function next() {
    if (closed) return;
    clearTimeout(auto);
    dots[i]?.classList.add('got');
    if (i + 1 >= steps.length) { i++; return end(true); }
    const from = st, mine = ++turn;
    st = steps[++i];
    moving = true; won = false; want = false;
    dots[i].classList.add('on');
    const now = !st.on || spot();
    if (now) ask();
    line = line.then(async () => {
      if (from?.leave) await from.leave();
      if (closed || mine !== turn) return;
      if (st.enter) await st.enter();
      if (closed || mine !== turn) return;
      // A spot that isn't on her screen (she hid that card) is skipped.
      if (st.on && !spot()) return next();
      moving = false;
      if (!now) ask();
      hint.className = 'try-hint ' + (st.hint || 'none');
      last = ''; place();
      if (want) act();
    });
  }
  // "Show me" does it once. Tapping it again while it's happening would undo it or start it over.
  function act() {
    want = false;
    if (did && performance.now() - did < 1500) return;
    did = performance.now();
    st.act?.();
  }
  async function win() {
    if (st.then) {
      const n = st.then;
      st = { ...st, then: null, extra: null, enter: null, ...n }; o.buzz();
      if (n.enter) { const mine = turn; moving = true; await n.enter(); if (closed || mine !== turn) return; moving = false; }
      return ask();
    }
    won = true;
    hint.className = 'try-hint none';
    dots[i]?.classList.add('got');
    o.buzz();
    say(CHECK + st.win[0], st.win[1], '', 'Next', true);
    card.classList.add('won');
    pop();
    last = ''; place();
    // Moves on by itself; the button fills to show when. With less motion, it waits for her.
    if (!o.calm) { const ms = st.stay || 2600; q('.try-next i').animate([{ transform: 'scaleX(0)' }, { transform: 'none' }], { duration: ms, fill: 'forwards' }); auto = setTimeout(next, ms); }
  }
  // A few sparks off the check.
  function pop() {
    if (o.calm) return;
    const ok = q('.try-ok').getBoundingClientRect(), c = card.getBoundingClientRect(), box = document.createElement('div');
    box.className = 'try-pop'; box.style.left = ok.left - c.left + ok.width / 2 + 'px'; box.style.top = ok.top - c.top + ok.height / 2 + 'px';
    box.innerHTML = '<i></i>'.repeat(10); card.appendChild(box);
    [...box.children].forEach((x, j) => { const a = j / 10 * 6.283, d = 26 + j % 3 * 9; x.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) scale(0)`, opacity: 1 }], { duration: 560, easing: 'cubic-bezier(.1,.7,.3,1)', fill: 'forwards' }); });
    setTimeout(() => box.remove(), 600);
  }
  async function end(all) {
    if (closed) return;
    closed = true; clearTimeout(auto); clearInterval(eye);
    removeEventListener('keydown', key, true); removeEventListener('resize', place);
    await line;
    await st?.leave?.();
    el.classList.add('out');
    await wait(o.calm ? 0 : 220);
    GUARDED.forEach(t => document.removeEventListener(t, guard, true));
    el.remove(); unlock();
    done(all);
  }
  card.addEventListener('click', e => {
    if (e.target.closest('.try-skip')) { o.buzz(); return next(); }
    const x = e.target.closest('[data-pick]');
    if (x) { const s = st; line = line.then(() => s.pick?.(x.dataset.pick)); card.querySelectorAll('[data-pick]').forEach(y => y.classList.toggle('on', y === x)); o.buzz(); return; }
    if (!e.target.closest('.try-next')) return;
    if (st.when && !won) { if (moving) want = true; else act(); return; }
    o.buzz(); next();
  });
  requestAnimationFrame(() => { el.classList.add('in'); next(); });
}

// The last screen: a shot goes in, then everything else that's new.
export function finish(o, tiles, done) {
  const el = screen('hi-fin', "That's the tour", `
    <div class="fin-top"><svg class="fin-hoop" viewBox="0 0 160 110" aria-hidden="true"><rect x="38" y="2" width="84" height="56" rx="5"/><rect x="62" y="22" width="36" height="26" rx="2"/><g class="fin-net"><path d="M56 62l8 34M72 62l3 36M88 62l-3 36M104 62l-8 34M60 76h40M63 88h34"/></g><path class="fin-rim" d="M52 61h56"/></svg><div class="fin-ball">${ball()}</div></div>
    <h1>You're all set, ${o.name}</h1><p class="hi-p">A few more to find:</p>
    <div class="fin-grid">${tiles.map(([ic, t, s]) => `<div class="fin-t"><span>${ic}</span><b>${t}</b><small>${s}</small></div>`).join('')}</div>
    <div class="hi-foot"><button class="hi-go">Let's go</button></div>`);
  let gone = false;
  if (!o.calm) {
    const b = el.querySelector('.fin-ball');
    b.animate([{ transform: 'translate(-46vw, 60vh) rotate(-300deg)', easing: 'cubic-bezier(.2,.6,.5,1)' }, { transform: 'translate(-12vw, -34px) rotate(-90deg)', offset: .55, easing: 'cubic-bezier(.4,0,.8,.5)' }, { transform: 'translate(0, 14px) rotate(0)', offset: .8, easing: 'linear' }, { transform: 'translate(0, 74px) rotate(20deg)', opacity: 1, offset: .97 }, { transform: 'translate(0, 80px)', opacity: 0 }], { duration: 1050, delay: 150, fill: 'both' });
    setTimeout(() => { if (gone) return; o.buzz(); o.confetti(); el.querySelector('.fin-net').animate([{ transform: 'none' }, { transform: 'scale(.86, 1.25)', offset: .3 }, { transform: 'scale(1.05, .9)', offset: .6 }, { transform: 'none' }], { duration: 480 }); }, 1010);
    el.querySelectorAll('.fin-t').forEach((x, j) => x.animate([{ opacity: 0, transform: 'scale(.7)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: 1050 + j * 90, easing: 'cubic-bezier(.2,1.35,.35,1)', fill: 'backwards' }));
  } else el.querySelector('.fin-ball').remove();
  const close = async () => { if (gone) return; gone = true; o.buzz(); el.classList.add('out'); await wait(o.calm ? 0 : 260); el.remove(); unlock(); done?.(); };
  el.querySelector('.hi-go').onclick = close;
  el.querySelector('.hi-go').focus({ preventScroll: true });
}
