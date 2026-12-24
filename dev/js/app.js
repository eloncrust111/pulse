import * as db from './db.js';
import * as sync from './sync.js';
import { $, $$, esc, uid, dateStr, timeStr, parseDate, addDays, toTs, fmtDay, fmtTime, fmtSleep, num, optNum, fmt,
  perGram, scale, sumMacros, recipeInfo, fileToDataURL } from './util.js';
import { barChart, lineChart, sleepChart } from './charts.js';
import { analyzeGut, guessTags, compareDays, median } from './patterns.js';
import { offSearch, offBarcode, startScanner, readLabel } from './lookup.js';
import { drawSummary } from './share-image.js';
import { GAMES, gameOn, nextGame, teamLogo } from './games.js';
import { parseHealth, SHORTCUT_NAME } from './health.js';
import * as notify from './notify.js';
import { playStory } from './story.js';
import { hello, handsOn, finish } from './tour.js';
import { CONFIG } from '../config.js';
const CONFIG_PUSH = () => CONFIG.PUSH_URL.replace(/\/$/, '');

// ---------- constants ----------
const MEALS = [
  { id: 'breakfast', name: 'Breakfast', icon: '🍳', time: '08:00' },
  { id: 'lunch', name: 'Lunch', icon: '🥗', time: '12:30' },
  { id: 'dinner', name: 'Dinner', icon: '🍝', time: '18:30' },
  { id: 'snack', name: 'Snacks', icon: '🍎', time: '15:30' },
];
const mealById = id => MEALS.find(m => m.id === id) || MEALS[3];
const TAGS = ['Dairy', 'Gluten', 'Spicy', 'Fried / greasy', 'Caffeine', 'Artificial sweetener', 'Sugar alcohol',
  'Beans / legumes', 'High fiber', 'Red meat', 'Carbonated', 'Protein powder', 'Onion / garlic', 'Acidic'];
const SYMPTOMS = ['Stomach ache', 'Bloating', 'Cramps', 'Nausea', 'Gas', 'Heartburn', 'Reflux', 'Diarrhea', 'Constipation', 'Sharp pain', 'Urgency'];
const CONTEXT = ['Stressed', 'Period', 'Hard workout', 'Competition', 'Traveling', 'Poor sleep', 'Ate quickly', 'Big meal',
  'Ate late', 'Not enough water', 'Ibuprofen / pain meds', 'Sick', 'Ate food I didn\'t make', 'Possible gluten cross-contact'];
// Gluten status for celiac: 'yes' gluten-free, 'maybe' may contain, 'no' contains gluten, '' not checked.
const GF = {
  yes: { b: '✅', t: 'Gluten-free', cls: 'gf-yes' },
  maybe: { b: '⚠️', t: 'May contain gluten', cls: 'gf-maybe' },
  no: { b: '🚫', t: 'Contains gluten', cls: 'gf-no' },
  '': { b: '❔', t: 'Not checked', cls: 'gf-unk' },
};
const ACTIVITIES = [['practice', '🏀', 'Practice'], ['shoot', '🎯', 'Shoot-around'], ['weights', '🏋️', 'Weights', 'with the team'], ['workout', '💪', 'Workout', 'on your own'], ['rest', '😌', 'Rest day']];
// Older logs said 'lift' for team weights.
const actsOf = day => (day?.activity || []).map(a => a === 'lift' ? 'weights' : a);
const MED_TIMES = ['Morning', 'Night', 'Anytime'];
// Older lists had 'With food' as its own time; that meant morning, with food.
const medWhen = m => m.when === 'With food' ? 'Morning' : m.when || 'Anytime';
const medFood = m => !!m.food || m.when === 'With food';
const WHERE = ['Upper stomach', 'Lower stomach', 'All over'];
const DURATION = ['Under 30 min', '1–2 hours', 'Several hours', 'All day'];
const SEVERITY = [
  { v: 1, e: '🙂', t: 'Very mild' }, { v: 2, e: '😕', t: 'Mild' }, { v: 3, e: '😣', t: 'Moderate' },
  { v: 4, e: '😖', t: 'Bad' }, { v: 5, e: '😫', t: 'Severe' }];
const FEELINGS = [['😵‍💫', 'Dizzy / lightheaded'], ['🥱', 'Tired / drained'], ['🫨', 'Shaky'], ['🤕', 'Headache'],
  ['🌫️', 'Brain fog'], ['🦵', 'Heavy legs'], ['🤢', 'Queasy'], ['😰', 'Anxious / on edge'], ['😔', 'Low mood'],
  ['😤', 'Irritable'], ['🥵', 'Hot / sweaty'], ['🥶', 'Chilled'], ['💓', 'Racing heart'], ['🍽️', 'No appetite'],
  ['🍩', 'Craving sugar'], ['🤷', 'Just off']];
const feelEmoji = t => FEELINGS.find(f => f[1] === t)?.[0] || '';
const OFF_LEVELS = [
  { v: 1, e: '😐', t: 'A little off' }, { v: 2, e: '😕', t: 'Off' }, { v: 3, e: '😟', t: 'Pretty off' },
  { v: 4, e: '😣', t: 'Bad' }, { v: 5, e: '😵', t: 'Really bad' }];
const DEFAULT_GOALS = { cal: 2400, p: 140, c: 300, f: 75, fiber: 30, water: 100 };
// This copy of Pulse is set up for Carly. Set to null to go back to asking each person.
const OWNER = { name: 'Carly', number: '11', glutenFree: true };
const APP_VERSION = '1.6';
// Developer mode: the test build lives in /dev/ with its own sample data.
// The live app sends a phone there once the hidden switch in Me is turned on.
const DEV = location.pathname.includes('/dev/');
// Dev only: ?style=court&mode=light previews a style without saving it (the theme options page uses it).
const PV = DEV ? new URLSearchParams(location.search) : new URLSearchParams();
const PV_STYLE = PV.get('style'), PV_MODE = PV.get('mode');
// ?demo opens a separate copy filled with sample data (see demo.js).
const DEMO = DEV || new URLSearchParams(location.search).has('demo');
const DEMO_KEY = DEV ? 'devdemo' : 'demo';
// Dev only: plays the first open after the update once per rig, on fresh sample data and with
// the dev labels hidden. ?whatsnew plays it again.
const RIG = '1.6-a';
const RIGGED = DEV && (() => { try {
  if (localStorage.getItem('pulseRig') === RIG && !PV.has('whatsnew')) return false;
  localStorage.setItem('pulseRig', RIG);
  ['pulseSeenVer-' + DEMO_KEY, 'pulseDemoDay-' + DEMO_KEY, 'pulseLook', 'pulseTourDemo'].forEach(k => localStorage.removeItem(k));
  ['pulseQuiet', 'pulseTab'].forEach(k => sessionStorage.removeItem(k));
  if (PV.has('whatsnew')) history.replaceState(null, '', location.pathname);
  return true;
} catch { return false; } })();
// New look is on everywhere; only developer mode can switch back to compare.
const NEWLOOK = !DEV || (() => { try { return localStorage.getItem('pulseLook') !== 'old'; } catch { return true; } })();
if (!NEWLOOK) document.getElementById('lookcss')?.setAttribute('disabled', '');
// ?new is a throwaway copy that starts at first-time setup every time it opens.
const NEW = !DEMO && new URLSearchParams(location.search).has('new');

const profile = () => db.get('settings', 'profile');
const goals = () => ({ ...DEFAULT_GOALS, ...(profile()?.goals || {}) });
// Calories, protein and water are always tracked; carbs, fat and fiber are optional.
const OPTIONAL_MACROS = [['c', 'Carbs'], ['f', 'Fat'], ['fiber', 'Fiber']];
const tracks = k => profile()?.track?.[k] ?? true;
const firstName = () => (profile()?.name || '').trim().split(/\s+/)[0] || 'there';

const ui = { tab: 'today', date: dateStr(), range: 30, foodQ: '', recipeQ: '', gutWindow: 12 };
let lastToday = dateStr();

function defaultMeal() {
  const d = new Date(), h = d.getHours() + d.getMinutes() / 60;
  if (h < 10.5) return 'breakfast';
  if (h < 14.5) return 'lunch';
  if (h < 17) return 'snack';
  if (h < 21.5) return 'dinner';
  return 'snack';
}
const defaultTime = (date, meal) => date === dateStr() ? timeStr() : mealById(meal).time;
const isStandalone = () => window.navigator.standalone || matchMedia('(display-mode: standalone)').matches;

// ---------- small UI helpers ----------
const main = $('#main');
const appEl = $('#app');

// A note drops in at the top: an icon for what it's about, what happened, and a detail when there is one.
// It stays long enough to read. A tap or a swipe up clears it, and typing clears one that asks for something.
const NOTE_K = { ok: ['check', '--good'], need: ['pencil', '--mid'], oops: ['alert', '--bad'], tip: ['info', '--accent-ink'], caf: ['bolt', '--k-caf'],
  water: ['water', '--k-water'], sleep: ['sleep', '--k-sleep'], meds: ['meds', '--k-meds'], food: ['food', '--k-food'], brick: ['brick', '--k-brick'], hurt: ['hurt', '--k-hurt'],
  gut: ['gut', '--k-gut'], feel: ['feel', '--k-feel'], journal: ['journal', '--k-journal'], todo: ['todo', '--k-todo'] };
const NOTE_EMO = /\s*(\p{Extended_Pictographic}\uFE0F?)\s*/u;
function toast(title, sub = '', kind = 'ok', undo = null) {
  const t = $('#toast'), [ic, tint] = NOTE_K[kind] || [IC[kind] ? kind : 'check', '--accent-ink'];
  let pic = icon(ic), txt = String(title || '');
  if (kind === 'win') { const m = NOTE_EMO.exec(txt.replace('✓', '')); pic = `<span class="keep-emo">${m && m[1] !== '✅' ? m[1] : '🎉'}</span>`; txt = txt.replace(/✓/g, '').replace(NOTE_EMO, ' ').trim(); }
  if (!sub && kind === 'oops' && txt.includes('. ')) { sub = txt.slice(txt.indexOf('. ') + 2).replace(/\.$/, ''); txt = txt.slice(0, txt.indexOf('. ')); }
  const up = t.classList.contains('show');
  t.dataset.kind = kind;
  t.style.setProperty('--nk', `var(${tint}, var(--accent-ink))`);
  t.innerHTML = `<div class="drop"><span class="drop-ic">${pic}</span><span class="drop-t"><b>${esc(txt)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</span>${undo ? '<button class="drop-undo">Undo</button>' : ''}</div>`;
  if (undo) t.querySelector('.drop-undo').onclick = () => { toast.hide(); undo(); };
  t.style.transform = '';
  if (up) t.firstChild.classList.add('swap');
  t.classList.add('show');
  toast.wait(undo ? 7000 : Math.min(8000, Math.max(NOTE_K[kind] && /need|oops|tip/.test(kind) ? 5500 : 4000, 2400 + 60 * (txt.length + sub.length))));
}
toast.wait = ms => { clearTimeout(toast._t); toast._t = setTimeout(toast.hide, ms); };
toast.hide = () => { clearTimeout(toast._t); const t = $('#toast'); t.classList.remove('show', 'held'); t.style.transform = ''; };
{
  const t = $('#toast'); let y0 = null, dy = 0;
  t.addEventListener('pointerdown', e => { if (e.target.closest('.drop-undo')) return; y0 = e.clientY; dy = 0; clearTimeout(toast._t); t.classList.add('held'); t.setPointerCapture?.(e.pointerId); });
  t.addEventListener('pointermove', e => { if (y0 == null) return; dy = e.clientY - y0; t.style.transform = `translateY(${dy < 0 ? dy : Math.min(10, dy / 4)}px)`; });
  const end = ok => { if (y0 == null) return; y0 = null; t.classList.remove('held'); if (ok && dy < 8) return toast.hide(); t.style.transform = ''; toast.wait(3000); };
  t.addEventListener('pointerup', () => end(true));
  t.addEventListener('pointercancel', () => end(dy < -8));
  document.addEventListener('input', () => { if (t.classList.contains('show') && t.dataset.kind === 'need') toast.hide(); }, true);
}

// Deletes right away, and the note that says so can put it back. back() is for anything else that changed with it.
function dropIt(kind, id, title, ic, back) {
  const old = db.get(kind, id);
  if (!old) return;
  db.remove(kind, id);
  toast(title, '', ic, () => { db.put(kind, old); back?.(); buzz(); });
}

// ---------- keyboard ----------
// The phone's keyboard slides over the page without resizing it, so whatever she's typing in makes
// room: a pop-up keeps its field, its buttons and its title in the part of the screen that's left.
const KB = { up: false, h: 0, top: 0, est: 0, until: 0, poll: 0 };
const KB_TYPE = 'textarea, input:not([type]), input[type="text"], input[type="search"], input[type="email"], input[type="password"], input[type="number"], input[type="url"], input[type="tel"]';
const kbField = () => { const a = document.activeElement; return a?.matches?.(KB_TYPE) && !a.readOnly ? a : null; };
const kbKind = el => (/numeric|decimal/.test(el.inputMode) ? 'n' : 't') + Math.round(innerWidth);
const kbSeen = () => { try { return JSON.parse(localStorage.getItem('pulseKb') || '{}'); } catch { return {}; } };
// The phone only says how tall the keyboard is once it's on its way up, so a pop-up that opens
// ready to type starts from the last height it saw (or the usual iPhone one the first time).
function kbGuess(el) {
  const saw = kbSeen()[kbKind(el)];
  if (saw) return saw;
  if (!/iPhone/.test(navigator.userAgent) || innerWidth > innerHeight) return 0;
  return (screen.height > 800 ? 335 : 260) + (kbKind(el)[0] === 't' ? 45 : 0);
}
function kbFit() {
  const el = kbField(), vv = window.visualViewport;
  if (!vv) return;
  const full = gapH(), hid = full - vv.height;
  if (!el) KB.full = full;
  let h = 0, top = 0;
  if (el && hid > 120 && vv.scale < 1.05) {
    top = Math.max(0, vv.offsetTop); h = Math.max(0, hid - top); KB.est = 0;
    const k = kbKind(el), seen = kbSeen();
    if (Math.abs((seen[k] || 0) - hid) > 2) try { localStorage.setItem('pulseKb', JSON.stringify({ ...seen, [k]: Math.round(hid) })); } catch {}
  } else if (el && KB.est && performance.now() < KB.until && !(KB.full - full > 120)) h = KB.est;
  else if (!el) KB.est = 0;
  kbSet(Math.round(h), Math.round(top));
}
function kbSet(h, top) {
  const vv = window.visualViewport, root = document.documentElement;
  if (h === KB.h && top === KB.top) return;
  KB.h = h; KB.top = top; KB.up = h > 0 || top > 0;
  root.style.setProperty('--kb', h + 'px'); root.style.setProperty('--kb-top', top + 'px');
  root.classList.toggle('kb-up', KB.up);
  kbArea(); flipFit();
  clearTimeout(KB.show); KB.show = setTimeout(kbShow, 280);
  // iOS can leave the page nudged after the keyboard goes; put it back.
  if (!KB.up) setTimeout(() => { if (!kbField() && vv.offsetTop > 1 && vv.scale < 1.05) scrollTo(0, sheets.length ? lockedY : scrollY); }, 400);
}
// A tall writing box (the journal) shrinks to the room that's left, so the line she's on stays in view.
function kbArea() {
  const el = kbField(), foot = el?.closest('.sheet')?.querySelector('.sheet-foot'), head = el?.closest('.sheet')?.querySelector('.sheet-head');
  document.querySelectorAll('textarea[data-kbm]').forEach(t => { if (!KB.up || t !== el) { t.style.maxHeight = ''; delete t.dataset.kbm; } });
  if (!KB.up || !head || !el.matches('textarea')) return;
  const room = gapH() - KB.top - Math.max(8, gapH() > 700 ? gapH() * .08 - KB.top : 24) - KB.h - 14 - head.offsetHeight - (foot ? foot.offsetHeight : 0) - 22;
  el.style.maxHeight = Math.max(52, Math.round(room)) + 'px'; el.dataset.kbm = 1;
}
// Brings the field she's in fully into view inside its pop-up.
function kbShow(now) {
  kbArea();
  const el = kbField(), box = el?.closest('.sheet-body, .flip-scroll');
  if (!el || !box || !KB.up) return;
  const b = box.getBoundingClientRect(), f = (el.closest('.field, .fg') || el).getBoundingClientRect(), e = el.getBoundingClientRect();
  const top = Math.max(b.top, KB.top) + 8, bot = Math.min(b.bottom, gapH() - KB.h) - 10, r = f.height <= bot - top ? f : e;
  const by = r.height > bot - top ? r.top - top : r.bottom > bot ? r.bottom - bot : r.top < top ? r.top - top : 0;
  if (Math.abs(by) > 1) box.scrollBy({ top: by, behavior: now === true ? 'auto' : smoothScroll() });
  // The pop-up shrinks in steps on some phones, so look once more when it has settled.
  if (now !== true) { clearTimeout(KB.show); KB.show = setTimeout(() => kbShow(true), 420); }
}
document.addEventListener('touchmove', () => clearTimeout(KB.show), { passive: true }); // she's scrolling it herself
// Some phones report the keyboard late or in steps, so look every frame for a second.
function kbWatch() {
  const end = performance.now() + 1100;
  cancelAnimationFrame(KB.poll);
  const step = () => { kbFit(); if (performance.now() < end) KB.poll = requestAnimationFrame(step); };
  step();
}
document.addEventListener('focusin', () => { if (!kbField()) return; kbWatch(); clearTimeout(KB.show); KB.show = setTimeout(kbShow, 320); });
document.addEventListener('focusout', () => setTimeout(kbFit, 80));
window.visualViewport?.addEventListener('resize', kbFit);
window.visualViewport?.addEventListener('scroll', kbFit);

const sheets = [];
function labelFields(root) {
  root.querySelectorAll('.field').forEach(f => {
    const l = f.querySelector(':scope > label'), cs = [...f.querySelectorAll('input:not([type="hidden"]), select, textarea')];
    if (!l || !cs.length || l.contains(cs[0])) return;
    const name = l.textContent.trim();
    cs.forEach((c, i) => {
      if (c.hasAttribute('aria-label') || (i === 0 && l.htmlFor)) return;
      if (i === 0 && c.id) l.htmlFor = c.id;
      else c.setAttribute('aria-label', cs.length > 1 ? `${name}, ${c.type === 'time' ? 'time' : c.type === 'date' ? 'date' : i + 1}` : name);
    });
  });
}
function openSheet({ title = '', body = '', footer = '', full = false, lock = false, onMount }) {
  fitGap();
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet-backdrop"></div>
    <div class="sheet ${full ? 'full' : ''}" role="dialog" aria-label="${esc(title)}">
      <div class="sheet-grab"></div>
      <div class="sheet-head"><button class="icon-btn" data-x="close" aria-label="Close">✕</button><h2>${title}</h2><div class="sheet-head-r"></div></div>
      <div class="sheet-body">${body}</div>
      ${footer ? `<div class="sheet-foot">${footer}</div>` : ''}
    </div>`;
  document.body.appendChild(wrap);
  labelFields(wrap);
  const api = {
    el: wrap,
    $: s => wrap.querySelector(s),
    $$: s => [...wrap.querySelectorAll(s)],
    // Once it's closing, extra taps don't count, so a double tap on Save adds one thing.
    on(evt, sel, fn) { wrap.addEventListener(evt, e => { if (evt === 'click' && !sheets.includes(api)) return; const t = e.target.closest(sel); if (t && wrap.contains(t)) fn(t, e); }); },
    // Ready to type as it opens. The field takes focus where it will end up, with room for the
    // keyboard already made, so the phone doesn't cover it and then jump to it.
    focus(sel) {
      const el = wrap.querySelector(sel), sh = wrap.querySelector('.sheet');
      if (!el) return;
      const g = kbGuess(el);
      const guess = () => { if (g && !KB.up && window.visualViewport) { KB.full = gapH(); KB.est = g; KB.until = performance.now() + 900; kbSet(g, 0); } };
      if (wrap.classList.contains('open')) { guess(); return el.focus({ preventScroll: true }); }
      sh.style.transition = 'none'; sh.style.transform = 'none';
      guess(); void sh.offsetHeight;
      el.focus({ preventScroll: true });
      kbFit(); kbShow(true);
      sh.style.transform = ''; void sh.offsetHeight; sh.style.transition = '';
    },
    close() { closeSheet(api); },
    onClose: null,
  };
  // The second tap of a double tap lands on the backdrop, so it can't close what just opened.
  const born = performance.now();
  if (!lock) wrap.querySelector('.sheet-backdrop').onclick = () => { if (performance.now() - born > 450) api.close(); };
  api.on('click', '[data-x="close"]', () => api.close());
  swipeSheet(api, lock);
  if (!sheets.length) lockScroll(true);
  requestAnimationFrame(() => growIn(wrap.querySelector('.sheet')));
  sheets.push(api);
  requestAnimationFrame(() => wrap.classList.add('open'));
  onMount?.(api);
  return api;
}
// Swipe a pop-up down to close it. It follows her finger from wherever it is, even while it's still
// sliding in, and a flick or a good pull lets it go. A form she's changed only gives a little, so a
// stray swipe can't lose what she typed.
function swipeSheet(api, lock) {
  const wrap = api.el, sh = wrap.querySelector('.sheet'), dim = wrap.querySelector('.sheet-backdrop');
  let t = null, changed = false;
  if (lock) {
    wrap.addEventListener('input', () => { changed = true; });
    wrap.addEventListener('click', e => { if (e.target.closest('.sheet-body button')) changed = true; });
  }
  // Only from the top bar, or from the page itself once it's scrolled all the way up.
  const canPull = el => {
    if (el.closest('.sheet-grab, .sheet-head')) return true;
    if (lock || el.closest('input[type="range"]') || (el.matches('textarea') && el === document.activeElement)) return false;
    for (; el && el !== sh; el = el.parentElement) if (el.scrollTop > 0) return false;
    return true;
  };
  const back = () => { sh.style.transition = dim.style.transition = ''; void sh.offsetHeight; sh.style.transform = dim.style.opacity = ''; };
  sh.addEventListener('touchstart', e => {
    if (t?.on) back();
    t = sheets.includes(api) && e.touches.length === 1 && canPull(e.target) ? { x: e.touches[0].clientX, y: e.touches[0].clientY, on: false, at: 0, pts: [] } : null;
  }, { passive: true });
  sh.addEventListener('touchmove', e => {
    if (!t) return;
    const p = e.touches[0], dx = p.clientX - t.x, dy = p.clientY - t.y;
    if (!t.on) {
      // Sideways, up, already scrolling, or a tile she's holding: not ours.
      if (dy < 0 || Math.abs(dx) > Math.max(dy, 3) || !e.cancelable || sh.querySelector('.lifting')) { if (dy < 0 || Math.abs(dx) > 3 || !e.cancelable) t = null; return; }
      e.preventDefault();
      if (dy < 6) return;
      t.on = true; t.y = p.clientY; t.from = new DOMMatrixReadOnly(getComputedStyle(sh).transform).m42; t.h = sh.offsetHeight;
      sh.style.transition = dim.style.transition = 'none';
    }
    e.preventDefault();
    const y = Math.max(0, t.from + p.clientY - t.y);
    t.at = changed ? 56 * (1 - Math.exp(-y / 130)) : y;
    t.pts.push([e.timeStamp, p.clientY]); if (t.pts.length > 6) t.pts.shift();
    sh.style.transform = `translate3d(0, ${t.at.toFixed(1)}px, 0)`;
    dim.style.opacity = Math.max(0, 1 - t.at / t.h).toFixed(3);
  }, { passive: false });
  const end = e => {
    const T = t; t = null;
    if (!T?.on) return;
    const [t1, p1] = T.pts[T.pts.length - 1], [t0, p0] = T.pts.find((x, i) => t1 - x[0] <= 80 || i === T.pts.length - 2) || [t1, p1];
    const v = e.timeStamp - t1 > 130 || t1 === t0 ? 0 : (p1 - p0) / (t1 - t0);
    if (changed) { back(); if (T.at > 24) toast('Not saved yet', 'Tap Save, or the X to leave without saving', 'tip'); return; }
    if (e.type !== 'touchend' || !sheets.includes(api) || !((T.at > Math.min(T.h * .35, 200) && v > -.2) || (T.at > 14 && v > .45))) return back();
    const ms = Math.round(Math.min(260, Math.max(130, (T.h - T.at) / Math.max(v, 1.4))));
    sh.style.transition = `transform ${ms}ms cubic-bezier(.25, .6, .4, 1)`; dim.style.transition = `opacity ${ms}ms linear`;
    void sh.offsetHeight;
    sh.style.transform = 'translate3d(0, 100%, 0)'; dim.style.opacity = 0;
    wrap.style.pointerEvents = 'none'; // the page behind it is hers again right away
    buzz(); api.close();
  };
  sh.addEventListener('touchend', end); sh.addEventListener('touchcancel', end);
}
function closeSheet(api) {
  const i = sheets.indexOf(api);
  if (i < 0) return;
  sheets.splice(i, 1);
  api.onClose?.();
  // The keyboard leaves with the pop-up. Nothing half-typed gets saved by it closing.
  const a = document.activeElement;
  if (a && api.el.contains(a)) {
    const hush = e => e.stopImmediatePropagation();
    ['blur', 'change', 'focusout'].forEach(t => api.el.addEventListener(t, hush, true));
    a.blur(); setTimeout(kbFit, 80);
  }
  api.el.classList.remove('open');
  setTimeout(() => api.el.remove(), 280);
  if (!sheets.length) lockScroll(false);
}
let lockedY = 0;
function lockScroll(on) {
  const b = document.body;
  if (on) { lockedY = scrollY; b.classList.add('noscroll'); }
  else { b.classList.remove('noscroll'); if (Math.abs(scrollY - lockedY) > 1) scrollTo(0, lockedY); }
}
function closeAllSheets() { [...sheets].reverse().forEach(closeSheet); }

function confirmSheet(msg, yes = 'Delete', danger = true) {
  return new Promise(res => {
    let answered = false;
    const s = openSheet({
      title: 'Are you sure?',
      body: `<p class="center">${msg}</p>`,
      footer: `<button class="btn ghost grow" data-x="no">Cancel</button><button class="btn ${danger ? 'danger' : 'primary'} grow" data-x="yes">${yes}</button>`,
    });
    s.on('click', '[data-x="no"]', () => s.close());
    s.on('click', '[data-x="yes"]', () => { answered = true; res(true); s.close(); });
    s.onClose = () => { if (!answered) res(false); };
  });
}

// The Brick device: a light gray rounded square with corner marks and BRICK on it.
const BRICK = `<svg class="brick-logo" viewBox="0 0 40 40" aria-hidden="true"><rect x="2.5" y="2.5" width="35" height="35" rx="9" fill="#dcdde0" stroke="#bfc1c5"/><path d="M9.5 14.5v-3a2 2 0 0 1 2-2h3M25.5 9.5h3a2 2 0 0 1 2 2v3M30.5 25.5v3a2 2 0 0 1-2 2h-3M14.5 30.5h-3a2 2 0 0 1-2-2v-3" stroke="#909297" stroke-width="2" fill="none" stroke-linecap="round"/><text x="20" y="23" text-anchor="middle" font-size="7.2" font-weight="600" font-family="ui-monospace,Menlo,monospace" fill="#5a5c61" letter-spacing=".4">BRICK</text></svg>`;
// A matching emoji for foods without a photo.
const FOOD_EMOJI = [[/shake|smoothie/, '🥤'], [/celsius|energy|red bull|monster|soda|coke|sprite|sparkling/, '🥫'], [/juice/, '🧃'], [/bean|lentil|chickpea|hummus/, '🫘'], [/egg/, '🥚'], [/banana/, '🍌'], [/apple/, '🍎'], [/strawberr|berr/, '🍓'], [/grape/, '🍇'], [/orange|clementine|mandarin/, '🍊'], [/pineapple/, '🍍'], [/mango/, '🥭'], [/peach/, '🍑'], [/watermelon|melon/, '🍉'], [/cherr/, '🍒'], [/lemon|lime/, '🍋'], [/avocado|guac/, '🥑'],
  [/broccoli/, '🥦'], [/carrot/, '🥕'], [/corn/, '🌽'], [/salad|lettuce|spinach|greens|kale/, '🥗'], [/sweet potato|potato|fries/, '🥔'], [/tomato/, '🍅'], [/cucumber|pickle/, '🥒'], [/pepper/, '🫑'], [/mushroom/, '🍄'],
  [/sandwich|sub\b|wrap|panini/, '🥪'], [/burger/, '🍔'], [/pizza/, '🍕'], [/taco|burrito|quesadilla/, '🌮'], [/sushi/, '🍣'], [/pasta|spaghetti|noodle|mac/, '🍝'], [/rice|bowl/, '🍚'], [/ramen|soup|chili|stew/, '🍜'],
  [/salmon|tuna|fish|shrimp/, '🐟'], [/chicken|turkey/, '🍗'], [/steak|beef|bacon|pork|ham/, '🥩'], [/bread|toast|bagel|bun/, '🍞'], [/oat|cereal|granola|chex|muesli/, '🥣'], [/pancake|waffle/, '🥞'], [/cracker|pretzel/, '🍘'],
  [/chip|crisp/, '🥨'], [/popcorn/, '🍿'], [/cookie/, '🍪'], [/chocolate|m&m|candy|reese/, '🍫'], [/ice cream|froyo/, '🍦'], [/cake|muffin|brownie/, '🧁'], [/donut|doughnut/, '🍩'], [/peanut butter|almond butter|\bnut|almond|cashew/, '🥜'],
  [/cheese/, '🧀'], [/yogurt|yoghurt/, '🥛'], [/milk/, '🥛'], [/butter/, '🧈'], [/honey/, '🍯'], [/shake|smoothie/, '🥤'], [/protein bar|bar\b/, '🍫'], [/celsius|energy|red bull|monster|soda|coke|sprite/, '🥫'], [/juice/, '🧃'], [/tea\b|matcha/, '🍵'], [/water|gatorade|electrolyte|liquid iv/, '💧']];
const foodEmoji = (name, fallback) => FOOD_EMOJI.find(([re]) => re.test(String(name || '').toLowerCase()))?.[1] || fallback;
// Foods without a photo: a colorful line icon for what kind of food it is (the
// old look keeps the emoji).
const FOOD_KIND = { fruit: ['food', '🍌🍎🍓🍇🍊🍍🥭🍑🍉🍒🍋'], veg: ['leaf', '🥑🥦🥕🌽🥗🥔🍅🥒🫑🍄🫘'], grain: ['wheat', '🍞🥞🍘🥨🍿'],
  bowl: ['bowl', '🥣🍚🍜🍝🍲'], meal: ['utensils', '🥪🍔🍕🌮🍣🥡😋'], egg: ['egg', '🥚'], fish: ['fish', '🐟'], meat: ['drumstick', '🍗🥩'],
  dairy: ['milk', '🧀🥛🧈'], drink: ['cup', '🥤🥫🧃💧🍵'], sweet: ['cookie', '🍪🍫🍦🧁🍩🍯'], nut: ['nut', '🥜'] };
const KIND_COLOR = { fruit: 'fruit', veg: 'veg', grain: 'grain', bowl: 'grain', meal: 'meal', egg: 'protein', fish: 'protein', meat: 'protein', dairy: 'dairy', drink: 'drink', sweet: 'sweet', nut: 'nut' };
function foodIcon(emoji) {
  const k = Object.keys(FOOD_KIND).find(x => FOOD_KIND[x][1].includes(emoji)) || 'meal';
  return `<span class="thumb ph fi k-${KIND_COLOR[k]}">${icon(FOOD_KIND[k][0])}</span>`;
}
const thumb = (photo, fallback) => photo ? `<img class="thumb" src="${photo}" alt="">` : NEWLOOK ? foodIcon(fallback) : `<span class="thumb ph">${fallback}</span>`;
const MEAL_IC = { breakfast: ['sun', 'break'], lunch: ['bowl', 'lunch'], dinner: ['utensils', 'dinner'], snack: ['food', 'snack'] };
const IC = {
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  barcode: '<path d="M3.5 8V5.5a1.5 1.5 0 0 1 1.5-1.5h2.5M16.5 4H19a1.5 1.5 0 0 1 1.5 1.5V8M20.5 16v2.5A1.5 1.5 0 0 1 19 20h-2.5M7.5 20H5a1.5 1.5 0 0 1-1.5-1.5V16M7.5 8.5v7M10.5 8.5v7M13.5 8.5v7M16.5 8.5v7"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
  bolt: '<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  food: '<path d="M12 6.5c-1.5-2-5-2.2-6.6-.3-2.2 2.6-1 8.2 1.7 11.3 1.3 1.5 2.9 2.2 4.9 1.2 2 1 3.6.3 4.9-1.2 2.7-3.1 3.9-8.7 1.7-11.3C17 4.3 13.5 4.5 12 6.5zM12 6.5c0-1.8.9-3.2 2.6-3.7"/>',
  water: '<path d="M12 2.7s6 6.1 6 11.3a6 6 0 0 1-12 0C6 8.8 12 2.7 12 2.7z"/>',
  sleep: '<path d="M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z"/>',
  meds: '<g transform="translate(1.5 -1.5)"><path d="M10.5 20.5 3.5 13.5a5 5 0 0 1 7-7l7 7a5 5 0 0 1-7 7zM8.5 8.5l7 7"/></g>',
  train: '<path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12"/>',
  hurt: '<path d="M18.5 5.5a3.5 3.5 0 0 0-5 0l-8 8a3.5 3.5 0 0 0 5 5l8-8a3.5 3.5 0 0 0 0-5zM10 10h.01M14 14h.01M12 12h.01"/>',
  gut: '<path d="M4 11h16a8 8 0 0 1-16 0zM9 7c0-1 1-1 1-2.5M14 7c0-1 1-1 1-2.5"/>',
  feel: '<path d="M3 12h4l2-5 4 10 2-5h6"/>',
  journal: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11"/>',
  todo: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>',
  protein: '<g transform="translate(1 0)"><path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 21V3c-2.2 0-3.5 2.5-3.5 6v4H17"/></g>',
  ball: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3v18M5.6 5.6c3.5 3.5 3.5 9.3 0 12.8M18.4 5.6c-3.5 3.5-3.5 9.3 0 12.8"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
  play: '<g transform="translate(-0.8 0)"><path d="M8 5.5v13l10.5-6.5z"/></g>',
  up: '<path d="m6 15 6-6 6 6"/>', down: '<path d="m6 9 6 6 6-6"/>', chevup: '<path d="m6 15 6-6 6 6"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  palette: '<path d="M12 3a9 9 0 0 0 0 18c1.2 0 2-.8 2-1.8 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="14.5" cy="7" r="1"/>',
  grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/>',
  eyeoff: '<path d="M4 4l16 16M9.9 5.7A9.9 9.9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.6 3.4M6.3 7.6A16 16 0 0 0 2.5 12s3.5 6.5 9.5 6.5c1.4 0 2.7-.3 3.8-.9M10 10a2.8 2.8 0 0 0 4 4"/>',
  leaf: '<path d="M5 19c0-8 5-14 15-15 0 9-5 15-13 15zM5 19l7-7"/>',
  bowl: '<path d="M3 11h18a9 9 0 0 1-18 0zM7.5 7.5c0-1 1-1.5 1-2.5M12 7.5c0-1 1-1.5 1-2.5M16.5 7.5c0-1 1-1.5 1-2.5"/>',
  utensils: '<g transform="translate(1 0)"><path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 21V3c-2.2 0-3.5 2.5-3.5 6v4H17"/></g>',
  egg: '<path d="M12 3c3.5 0 6.5 5.4 6.5 10a6.5 6.5 0 0 1-13 0C5.5 8.4 8.5 3 12 3z"/>',
  fish: '<path d="M3 12c3-4.5 7-6 11-6 3 0 5 2 6.5 6-1.5 4-3.5 6-6.5 6-4 0-8-1.5-11-6zM3 12l-1-3M3 12l-1 3M16 10.5h.01"/>',
  drumstick: '<path d="M15.5 4.5a4.5 4.5 0 0 1 0 9l-2 .2-4.7 4.7a2 2 0 1 1-2.8-2.8l4.7-4.7.2-2a4.5 4.5 0 0 1 4.6-4.4z"/>',
  milk: '<path d="M8 2h8v3l2 3v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V8l2-3zM6 8h12M10 13h4"/>',
  cup: '<path d="M6 8h12l-1.5 12a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1zM5 8h14M13 8l2-5"/>',
  cookie: '<path d="M12 3a9 9 0 1 0 9 9 3 3 0 0 1-3-3 3 3 0 0 1-3-3 3 3 0 0 1-3-3zM9 10h.01M8 15h.01M13 15h.01M15 12h.01"/>',
  nut: '<path d="M12 3c3 0 5 2.5 5 5 0 1.5-.8 2.5-.8 4s.8 2.5.8 4c0 2.5-2 5-5 5s-5-2.5-5-5c0-1.5.8-2.5.8-4S7 9.5 7 8c0-2.5 2-5 5-5zM9.5 8h5M9.5 16h5"/>',
  brick: '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><path d="M7.5 10V8.5a1 1 0 0 1 1-1H10M14 7.5h1.5a1 1 0 0 1 1 1V10M16.5 14v1.5a1 1 0 0 1-1 1H14M10 16.5H8.5a1 1 0 0 1-1-1V14"/>',
  flower: '<circle cx="12" cy="12" r="2.5"/><path d="M12 9.5a3 3 0 1 1 3-3M14.5 12a3 3 0 1 1 3 3M12 14.5a3 3 0 1 1-3 3M9.5 12a3 3 0 1 1-3-3"/>',
  bell: '<g transform="translate(0 -1)"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0"/></g>',
  heart: '<g transform="translate(0 -0.8)"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></g>',
  box: '<path d="M4 8h16v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM3 5h18v3H3zM10 12h4"/>',
  watch: '<rect x="6" y="6" width="12" height="12" rx="3"/><path d="M9 6l.5-3h5l.5 3M9 18l.5 3h5l.5-3M12 9.5V12l1.5 1.5"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>',
  scale: '<path d="M12 4v16M7 20h10M5 8h14M5 8l-2.5 6a3 3 0 0 0 5 0zM19 8l-2.5 6a3 3 0 0 0 5 0z"/>',
  tool: '<g transform="translate(2 -0.8)"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3.5 17.3a1.4 1.4 0 0 0 2 2l5.8-5.8a4 4 0 0 0 5.2-5.4l-2.3 2.3-2-.4-.4-2z"/></g>',
  wheat: '<path d="M12 21V9M12 13c-2.5 0-4-1.5-4-4 2.5 0 4 1.5 4 4zM12 13c2.5 0 4-1.5 4-4-2.5 0-4 1.5-4 4zM12 17c-2.5 0-4-1.5-4-4 2.5 0 4 1.5 4 4zM12 17c2.5 0 4-1.5 4-4-2.5 0-4 1.5-4 4zM12 9c-1.4-1-1.4-3 0-5 1.4 2 1.4 4 0 5z"/>',
  flame: '<g transform="translate(0 -1.5)"><path d="M12 21a6 6 0 0 0 6-6c0-4-3-5.5-4-9-2 2-3 3.5-3 5.5-1-.5-1.5-1.5-1.5-2.5C8 10.5 6 12.5 6 15a6 6 0 0 0 6 6z"/></g>',
  battery: '<rect x="3" y="7" width="16" height="10" rx="2"/><path d="M21 11v2M7 10v4M10.5 10v4"/>',
  bed: '<path d="M3 18V7M3 13h18v5M21 13v-2a3 3 0 0 0-3-3h-7v5M6.5 11a1.5 1.5 0 1 0 0-.01"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  steps: '<g transform="translate(0 -1.5)"><path d="M8 14c-2 0-3-2-3-5s1.5-5 3-5 3 2 3 5-1 5-3 5zM16 20c-2 0-3-2-3-5s1-5 3-5 3 2 3 5-1 5-3 5zM6 17h4M14 23h4"/></g>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M12 3 2 20h20zM12 10v4M12 17h.01"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  hoop: '<rect x="3.5" y="2.5" width="17" height="9" rx="1.5"/><path d="M9.5 11.5V8.5h5v3"/><path d="M6 11.5h12"/><path d="M7.2 11.5 9 20.5h6l1.8-9"/><path d="M7.2 11.5l3.3 4 1.5-4 1.5 4 3.3-4M8.1 15.5h7.8"/>',
  askp: '<path d="M2.5 14h3.5l2-4.5 3.5 9 2.5-6.5 1.5 2H18"/><path d="M19 2.8c.3 1.7 1.2 2.6 2.9 2.9-1.7.3-2.6 1.2-2.9 2.9-.3-1.7-1.2-2.6-2.9-2.9 1.7-.3 2.6-1.2 2.9-2.9z"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M9 20h6M10 17h4"/>',
  rest: '<path d="M4 18h16M6 18v-5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5M9 11V8a3 3 0 0 1 6 0v3"/>',
};
const EMO_IC = { '📚': 'todo', '💜': 'heart', '💚': 'heart', '🫀': 'heart', '💓': 'heart', '❤️': 'heart', '😴': 'sleep', '🌙': 'sleep', '⚡': 'bolt', '🛏️': 'bed', '☀️': 'sun', '🌅': 'sun',
  '🎯': 'target', '🔥': 'flame', '✨': 'spark', '🏀': 'ball', '🏋️': 'train', '💪': 'train', '🧘': 'rest', '😌': 'rest', '👟': 'steps', '⚖️': 'scale',
  '🔋': 'battery', '💧': 'water', '📊': 'chart', '📅': 'calendar', '🗓️': 'calendar', '⏰': 'clock', '⏱️': 'clock', '💡': 'bulb', '⚠️': 'alert',
  '✅': 'todo', '🔔': 'bell', '🌸': 'flower', '📓': 'journal', '💊': 'meds', '🩹': 'hurt', '🔍': 'search', '🔎': 'search', '🥡': 'box', '🥛': 'food', '⌚': 'watch',
  '🌾': 'wheat', '🛠️': 'tool', '📈': 'chart', '📉': 'chart', '🧭': 'target', '⚙️': 'gear', '🔗': 'calendar', '📸': 'camera', '📷': 'camera',
  '🧪': 'meds', '😵‍💫': 'feel', '🤢': 'gut', '🍽️': 'food', '🏆': 'trophy', '🍳': 'sun', '🥗': 'bowl', '🍝': 'utensils', '🍎': 'food', '📷': 'camera', '🥫': 'cup', '▦': 'barcode', '🔒': 'lock', '🎨': 'palette', '🔔': 'bell', '🔕': 'bell', '🍞': 'wheat', '🥩': 'drumstick', '🍗': 'drumstick', '🥛': 'milk', '🎯': 'target', '✨': 'spark', '💊': 'meds', '📓': 'journal', '🎒': 'box', '🧠': 'spark', '🥦': 'leaf', '🧈': 'nut', '🎙': 'mic', '📄': 'doc', '🕒': 'clock', '📝': 'pencil', '🚫': 'ban', '📏': 'info' };
// Symbols Geist doesn't draw (the phone would fall back to its own font): drawn
// icons or plain characters instead, everywhere, toasts and the story included.
const GLYPH = { '✓': 'check', '✔': 'check', '✕': 'x', '✖': 'x', '★': 'star', '⭐': 'star', '▶': 'play', '▲': 'up', '▼': 'down', '↺': 'refresh', '↻': 'refresh',
  '→': 'arrow', '⌃': 'chevup', '✏': 'pencil', '✍': 'pencil', 'ⓘ': 'info', '⬇': 'download', '⬆': 'upload', '🔒': 'lock' };
const GLYPH_TXT = { '＋': '+', '⋯': '…', '⋮': '…', '≈': '~', '❔': '?', '❓': '?' };
const GLYPH_RE = new RegExp('[' + Object.keys(GLYPH).join('') + ']\uFE0E?\uFE0F?|[' + Object.keys(GLYPH_TXT).join('') + ']', 'gu');
function glyphize(root) {
  if (!NEWLOOK || !root || root.nodeType !== 1) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), hits = [];
  for (let n; (n = w.nextNode());) { GLYPH_RE.lastIndex = 0; if (GLYPH_RE.test(n.nodeValue) && !n.parentElement.closest('textarea, input, script, style')) hits.push(n); }
  for (const n of hits) {
    const frag = document.createDocumentFragment(), text = n.nodeValue;
    let last = 0;
    text.replace(GLYPH_RE, (m, at) => {
      if (at > last) frag.appendChild(document.createTextNode(text.slice(last, at)));
      const ch = [...m][0];
      if (GLYPH_TXT[ch]) frag.appendChild(document.createTextNode(GLYPH_TXT[ch]));
      else { const t = document.createElement('template'); t.innerHTML = icon(GLYPH[ch]).replace('class="ic"', `class="ic gl gl-${GLYPH[ch]}"`); frag.appendChild(t.content.firstChild); }
      last = at + m.length; return m;
    });
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    n.parentNode.replaceChild(frag, n);
  }
}
const EMO_RE = new RegExp('^(\\s*)(' + Object.keys(EMO_IC).sort((a, b) => b.length - a.length).map(e => e.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\uFE0F?\\s*');
const EMO_SKIP = '.thumb, .meal-ico, .wrapped, .winscreen, .splash, .e-name, .row-name, .amt-name, .msg, textarea, input, .journal-txt, .tour, .try, .hi, .demo-tag, .look-swap, .keep-emo, .cal-c, .pr-tag, .ob, .welcome';
function iconize(root) {
  if (!NEWLOOK || !root || root.nodeType !== 1 || root.closest?.(EMO_SKIP)) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), hits = [];
  for (let n; (n = w.nextNode());) { const m = EMO_RE.exec(n.nodeValue); if (m && !n.parentElement.closest(EMO_SKIP)) hits.push([n, m]); }
  for (const [n, m] of hits) {
    const t = document.createElement('template');
    t.innerHTML = icon(EMO_IC[m[2]]).replace('class="ic"', 'class="ic ei"');
    n.nodeValue = n.nodeValue.slice(m[0].length);
    n.parentNode.insertBefore(t.content.firstChild, n);
  }
}
if (NEWLOOK) {
  let q = new Set();
  new MutationObserver(list => {
    list.forEach(r => r.addedNodes.forEach(n => n.nodeType === 1 && q.add(n)));
    if (q.size) { const batch = q; q = new Set(); batch.forEach(n => { if (n.isConnected) { iconize(n); glyphize(n); } }); }
  }).observe(document.body, { childList: true, subtree: true });
}
// Picks a line she hasn't seen lately: remembers the last few per kind of message,
// so a month of daily use doesn't show the same words over and over.
// Same idea, but one pick per day, so a card doesn't change every time it redraws.
function rotateDaily(key, list) {
  let m = {};
  try { m = JSON.parse(localStorage.getItem('pulseDaily') || '{}'); } catch {}
  const t = dateStr();
  if (m[key]?.d === t && list.includes(m[key].v)) return m[key].v;
  const v = rotate(key, list);
  m[key] = { d: t, v };
  try { localStorage.setItem('pulseDaily', JSON.stringify(m)); } catch {}
  return v;
}
function rotate(key, list) {
  const items = list.filter(Boolean);
  if (!items.length) return '';
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem('pulseSeen-' + key) || '[]'); } catch {}
  const keep = Math.min(items.length - 1, 30);
  const fresh = items.filter(x => !seen.slice(-keep).includes(x));
  const pick = (fresh.length ? fresh : items)[Math.floor(Math.random() * (fresh.length || items.length))];
  try { localStorage.setItem('pulseSeen-' + key, JSON.stringify([...seen, pick].slice(-40))); } catch {}
  return pick;
}
// New look: a line icon. Old look (dev compare): the emoji it had before.
const lab = (emoji, ic) => NEWLOOK ? icon(ic) : emoji + ' ';
const brickIc = (cls = '') => NEWLOOK ? icon('brick').replace('class="ic"', `class="ic brick-ic ${cls}"`) : BRICK;
const icon = n => `<svg class="ic" data-i="${n}" viewBox="0 0 24 24" aria-hidden="true">${IC[n]}</svg>`;
const macroLine = m => `<span class="mp">${fmt(m.p)}P</span> <span class="mc">${fmt(m.c)}C</span> <span class="mf">${fmt(m.f)}F</span>`;

function ring(val, goal) {
  const r = 54, c = 2 * Math.PI * r, pct = Math.min(val / (goal || 1), 1);
  return `<svg viewBox="0 0 128 128" class="ring"><circle cx="64" cy="64" r="${r}" class="ring-bg"/>
    <circle cx="64" cy="64" r="${r}" class="ring-fg ${val > goal * 1.05 ? 'over' : ''}" style="--c:${c}" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct)}" transform="rotate(-90 64 64)"/></svg>`;
}

function macroBar(label, k, v, goal) {
  const pct = Math.min(100, (v / (goal || 1)) * 100), left = goal - v;
  return `<div class="mb"><div class="mb-top"><span>${label}</span><span><b>${fmt(v)}</b> / ${fmt(goal)}g</span></div>
    <div class="mb-track"><i class="bg-${k}" style="width:${pct}%"></i></div>
    <div class="mb-left ${left > 0.5 ? '' : 'hit'}">${left > 0.5 ? fmt(left) + 'g to go' : 'Goal hit ✓'}</div></div>`;
}

// ---------- data helpers ----------
const dayEntries = date => db.list('entries').filter(e => e.date === date).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
const getFood = id => db.get('foods', id);

function itemFor(kind, obj) {
  if (kind === 'food') return { kind, id: obj.id, name: obj.name, brand: obj.brand || '', per: perGram(obj),
    servingG: num(obj.servingG), servingLabel: obj.servingLabel || '', photo: obj.photo };
  const info = recipeInfo(obj, getFood);
  return { kind, id: obj.id, name: obj.name, brand: 'Recipe', per: info.per, servingG: info.servingG,
    servingLabel: info.servingG ? 'serving' : '', photo: obj.photo };
}

function lastEntry(kind, id) {
  let best = null;
  for (const e of db.list('entries')) {
    if (e.kind === kind && e.refId === id && (!best || (e.date + e.time) > (best.date + best.time))) best = e;
  }
  return best;
}
const lastGrams = (kind, id) => lastEntry(kind, id)?.grams ?? null;
// How many pieces are in one serving: typed in, or read off the serving name
// ("2 slices", "about 13 pieces", "16 crackers"). Measuring words don't count.
const MEASURE = /^(cups?|c|tbsps?|tablespoons?|tsps?|teaspoons?|oz|ounces?|fl|g|grams?|ml|l|lbs?|pounds?|servings?|scoops?|packets?|bottles?|cans?|containers?)$/i;
function pieceInfo(food) {
  if (!food || !(num(food.servingG) > 0)) return null;
  let found = null;
  for (const m of String(food.servingLabel || '').matchAll(/(\d+(?:\.\d+)?)\s+([a-z][a-z-]*)/gi)) {
    if (MEASURE.test(m[2]) || !(+m[1] > 0)) continue;
    const w = m[2].toLowerCase();
    found = { n: +m[1], word: /s$/.test(w) ? w : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + 'ies' : w + 's' };
    break;
  }
  if (num(food.pieces) > 0) return { n: num(food.pieces), word: found?.word || 'pieces' };
  return found;
}
const pieceName = (n, word) => n === 1 ? word.replace(/ies$/, 'y').replace(/(?<!s)s$/, '') : word;

// A food's own tags, or ones guessed from its name if none were set.
function foodTags(f) {
  if (!f) return [];
  const t = f.tags?.length ? [...f.tags] : guessTags(f.name + ' ' + (f.brand || ''));
  if (f.gf === 'yes') return t.filter(x => x !== 'Gluten');
  if ((f.gf === 'no' || f.gf === 'maybe') && !t.includes('Gluten')) t.push('Gluten');
  return t;
}

// ---------- gluten (celiac) ----------
const gfOn = () => !!profile()?.glutenFree;
function gfStatus(kind, obj) {
  if (!obj) return '';
  if (kind === 'food') return obj.gf || '';
  const st = (obj.ingredients || []).map(i => getFood(i.foodId)?.gf || '');
  if (!st.length) return '';
  return st.includes('no') ? 'no' : st.includes('maybe') ? 'maybe' : st.every(s => s === 'yes') ? 'yes' : '';
}
const gfPicker = cur => `<div class="gf-pick">${['yes', 'maybe', 'no', ''].map(k => `<button class="${(cur || '') === k ? 'on ' + GF[k].cls : ''}" data-x="gf" data-v="${k}"><i class="gf-i">${GF[k].b}</i><span>${k === 'yes' ? 'Gluten-free' : k === 'maybe' ? 'May contain' : k === 'no' ? 'Has gluten' : 'Not sure'}</span></button>`).join('')}</div>`;
const looksGlutenish = obj => guessTags(obj?.name || '').includes('Gluten');
function gfBadge(kind, obj) {
  if (!gfOn()) return '';
  const s = gfStatus(kind, obj);
  return s ? `<span class="gf ${GF[s].cls}">${s === 'yes' ? 'GF' : s === 'no' ? 'Gluten' : 'May contain'}</span>` : '';
}
function gfWarning(kind, obj) {
  if (!gfOn() || !obj) return '';
  const s = gfStatus(kind, obj);
  if (s === 'no') return `<p class="tip gf-tip no">🚫 <b>Contains gluten.</b> ${kind === 'recipe' ? 'One of the ingredients is marked as containing gluten.' : 'This food is marked as containing gluten.'}</p>`;
  if (s === 'maybe') return `<p class="tip gf-tip">⚠️ <b>May contain gluten</b> (shared equipment or traces).</p>`;
  if (!s && looksGlutenish(obj)) return `<p class="tip gf-tip">❔ The name sounds like it could have gluten. Check the label and mark it in the food's details.</p>`;
  return '';
}
function entryTags(e) {
  if (e.kind === 'food') return foodTags(getFood(e.refId));
  if (e.kind === 'recipe') {
    const r = db.get('recipes', e.refId);
    return [...new Set([...(r?.ingredients || []).flatMap(i => foodTags(getFood(i.foodId))), ...guessTags(r?.name)])];
  }
  return [];
}

// Foods/recipes that stomach logs point to, keyed 'food:id' / 'recipe:id'.
function gutSuspects() {
  const a = analyzeGut(db.list('entries'), db.list('stomach'), entryTags, { windowH: 12 });
  // Warnings only for strong signals, so everyday staples don't get flagged.
  return new Map(a.episodes >= 3 ? a.foods.filter(f => f.lift >= 1.6 && f.rate >= 0.4).map(f => [f.key, f]) : []);
}

// One row per day with anything logged, for comparing "off" days to normal ones.
function dayRows() {
  const by = {};
  db.list('entries').forEach(e => (by[e.date] ||= []).push(e));
  const dates = new Set([...Object.keys(by), ...db.list('days').map(d => d.id)]);
  return [...dates].sort().map(d => {
    const t = by[d] ? sumMacros(by[d].map(e => e.macros)) : null;
    const x = db.get('days', d) || {}, y = db.get('days', addDays(d, -1)) || {};
    const last = by[d]?.reduce((m, e) => (e.time || '') > m ? e.time : m, '');
    return { date: d, cal: t?.cal, p: t?.p, c: t?.c, f: t?.f, fiber: t?.fiber, water: x.water || null,
      sleep: x.sleepMin != null ? x.sleepMin / 60 : null, recovery: x.recovery, strainPrev: y.strain,
      lastMeal: last ? +last.slice(0, 2) + +last.slice(3, 5) / 60 : null };
  });
}
const hrsMin = h => h == null ? '–' : fmtSleep(h * 60);
const clock = h => fmtTime(`${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round(h % 1 * 60)).padStart(2, '0')}`);
const DAY_METRICS = {
  sleep: { k: 'sleep', e: '😴', label: 'Sleep', fmt: hrsMin, min: 0.08 },
  recovery: { k: 'recovery', e: '💚', label: 'Recovery', fmt: x => Math.round(x) + '%' },
  cal: { k: 'cal', e: '🔥', label: 'Calories eaten', fmt: x => fmt(x) },
  c: { k: 'c', e: '🍞', label: 'Carbs', fmt: x => fmt(x) + ' g' },
  p: { k: 'p', e: '🥩', label: 'Protein', fmt: x => fmt(x) + ' g' },
  f: { k: 'f', e: '🧈', label: 'Fat', fmt: x => fmt(x) + ' g', min: 0.15 },
  fiber: { k: 'fiber', e: '🥦', label: 'Fiber', fmt: x => fmt(x) + ' g', min: 0.2 },
  water: { k: 'water', e: '💧', label: 'Water', fmt: x => fmt(x) + ' oz', min: 0.15 },
  strainPrev: { k: 'strainPrev', e: '⚡', label: "Day-before strain", fmt: x => (Math.round(x * 10) / 10).toString() },
  lastMeal: { k: 'lastMeal', e: '🌙', label: 'Last bite of the day', fmt: clock, min: 0.06 },
};
const diffRows = list => list.map(m => `<div class="diff"><span class="diff-ico">${m.e}</span><div class="grow"><b>${m.label}</b>
  <div class="muted tiny">${m.fmt(m.flag)} on those days vs ${m.fmt(m.other)} other days</div></div>
  <span class="badge ${m.rel > 0 ? 'up' : 'down'}">${m.rel > 0 ? '▲' : '▼'} ${Math.round(Math.abs(m.rel) * 100)}%</span></div>`).join('');

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function fmtIn(v) { return v == null || v === '' ? '' : String(Math.round(v * 10) / 10); }

// ---------- rendering ----------
const screens = { today: screenToday, food: screenFood, plan: screenPlan, body: screenBody, trends: trendsCached, me: screenMe };
// Trends only changes when her data, the day, the range or light/dark does, so it's built once per change.
let dbVer = 0;
db.onChange(() => { dbVer++; });
const trCache = { k: '', h: '' };
function trendsCached() {
  const k = [dbVer, dateStr(), new Date().getHours(), ui.range, ui.gutWindow, isDark(), document.documentElement.dataset.style || ''].join('|');
  if (trCache.k !== k) { trCache.h = screenTrends(); trCache.k = k; }
  return trCache.h;
}
const viewKey = () => [ui.tab, ui.date, ui.foodView || 'log', ui.planWeek || 0].join('|');
let renderQueued = false;
function render() {
  renderQueued = false;
  if (!appEl.classList.contains('ready')) return;
  const key = viewKey();
  const html = screens[ui.tab]();
  // Nothing changed: leave the screen alone, so bars and rings that are still
  // growing in don't start over (the double jump).
  if (key === ui.renderKey && html === ui.renderHtml && main.firstChild) { tabChrome(); syncChrome(); return; }
  // Something changed mid grow-in: finish it as a glide from where it is now, not a restart.
  const same = key === ui.renderKey;
  if (same && main.classList.contains('enter')) { main.classList.remove('enter'); clearTimeout(main._growT); }
  const before = NEWLOOK && same && !calmMotion() ? snapValues() : null;
  ui.renderHtml = html;
  main.innerHTML = html;
  labelFields(main);
  ui.renderKey = key;
  if (before) glideFrom(before);
  tabWarm();
  tabChrome();
  syncChrome();
  checkRings();
  flipRefresh();
  noteShape();
}
// The screen as plain shapes, kept for the next time Pulse opens: if that's slow, she sees her own
// screen's outline (drawn in index.html) instead of a blank page.
let shapeT = 0;
function noteShape() {
  clearTimeout(shapeT);
  shapeT = setTimeout(() => {
    if (scrollY > 2 || sheets.length || FLIP || document.hidden || PV_STYLE !== null || !appEl.classList.contains('ready') || TAB_ORDER.indexOf(ui.tab) < 0 || main.style.transform || document.querySelector('.splash, .tour, .try, .hi, .wrapped, .winscreen')) return;
    const out = [], H = innerHeight, W = innerWidth, clear = c => /^rgba\(.*, 0\)$|^transparent$/.test(c), card = getComputedStyle(main.querySelector('.card') || main).backgroundColor;
    let from = 0, to = W; // rows that scroll sideways are cut at their edges
    const add = (k, r, rad) => { const l = Math.max(r.left, from), w = Math.min(r.right, to) - l; if (w > 3 && r.height > 3 && r.top < H && r.bottom > 0) out.push([k, l, r.top, w, r.height, rad].map(Math.round)); };
    const walk = el => {
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      if (out.length > 150 || !r.width || r.top > H || cs.visibility === 'hidden' || +cs.opacity < .1) return;
      const tag = el.tagName.toLowerCase(), rad = Math.min(parseFloat(cs.borderTopLeftRadius) * (cs.borderTopLeftRadius.endsWith('%') ? r.width / 100 : 1) || 0, r.height / 2);
      if (tag === 'svg') return r.width > 43 && Math.abs(r.width - r.height) < 8 ? add(2, r, r.width / 2) : add(1, r, 7);
      if (tag === 'img') return add(1, r, rad);
      if (r.width < W - 4 && (!clear(cs.backgroundColor) || cs.backgroundImage !== 'none')) add(cs.backgroundColor === card ? 3 : 0, r, rad);
      const was = [from, to];
      if (cs.overflowX !== 'visible') { from = Math.max(from, r.left); to = Math.min(to, r.right); }
      for (const n of el.childNodes) {
        if (n.nodeType === 1) walk(n);
        else if (n.nodeType === 3 && n.nodeValue.trim()) { const q = document.createRange(); q.selectNodeContents(n); for (const b of q.getClientRects()) { const h = Math.min(b.height * .6, 26); add(1, { left: b.left, right: b.right, top: b.top + (b.height - h) / 2, bottom: b.bottom, height: h }, h / 2); } }
      }
      [from, to] = was;
    };
    walk(main);
    try { const all = JSON.parse(localStorage.getItem('pulseShape') || '{}'); localStorage.setItem('pulseShape', JSON.stringify({ ...(all.w === W ? all : {}), w: W, [ui.tab]: out })); } catch {}
  }, 2600);
}
// The real screen is in: the shapes fade away.
function bootDone() { const b = $('#boot'); if (b && !b.classList.contains('out')) { b.classList.add('out'); setTimeout(() => b.remove(), 220); } }
// The same idea inside the app, wherever something has to load.
const skel = (kind, say) => {
  const row = (a, b, end) => `<div class="sk-row">${kind === 'rows' ? '<i class="sk-pic"></i>' : ''}<div><i style="width:${a}%"></i><i style="width:${b}%"></i></div><i class="${end}"></i></div>`, ws = [[68, 40], [52, 46], [74, 34], [60, 42], [48, 38]];
  const item = w => `<div class="sk-item"><i style="width:${w}%"></i><div><i></i><i></i><i></i><i></i></div><div class="sk-ch"><i></i><i></i><i></i><i></i></div></div>`;
  return `${kind === 'plate' || kind === 'ideas' ? `<p class="sk-say">${say}</p>` : ''}<div class="sk sk-wave sk-${kind}" role="status" aria-label="${say}">${kind === 'plate' ? item(46) + item(34) : ws.slice(0, kind === 'ideas' ? 3 : 5).map(([a, b]) => row(a, b, kind === 'ideas' ? 'sk-end' : 'sk-dot')).join('')}</div>`;
};
const queueRender = () => { if (!renderQueued) { renderQueued = true; queueMicrotask(render); } };
// The tab bar matches the screen: which tab is lit, where its highlight sits, and the +.
function tabChrome() {
  tabLight(ui.tab);
  $('#fab').hidden = ui.tab === 'me' || (ui.tab === 'food' && (ui.foodView || 'log') !== 'log');
}
// Lights a tab. Part way to the next one (p from 0 to 1) the highlight sits between the two.
function tabLight(tab, next = tab, p = 0) {
  const nav = $('#nav'), at = t => nav.querySelector(`button[data-tab="${t}"]`), a = at(tab), b = at(next) || a, lit = p > .5 ? next : tab;
  nav.querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.tab === lit));
  nav.classList.toggle('no-tab', !a);
  if (!a) return;
  // Measured once: asking for sizes while her finger moves makes the phone lay the page out again.
  navAt ||= Object.fromEntries([...nav.querySelectorAll('button')].map(x => [x.dataset.tab, [x.offsetLeft, x.offsetWidth]]));
  const [ax, w] = navAt[a.dataset.tab], [bx] = navAt[b.dataset.tab];
  if (!w) { navAt = null; return; }
  nav.style.setProperty('--nx', (ax + (bx - ax) * p).toFixed(1) + 'px');
  nav.style.setProperty('--nw', w + 'px');
}
let navAt = null;
addEventListener('resize', () => { navAt = null; if (appEl.classList.contains('ready')) tabLight(ui.tab); });
// Opens a tab. With a direction (1 = the one to the right) the two pages slide past each other,
// starting from x0 if her finger already dragged them part of the way.
function go(tab, dir = 0, x0 = 0) {
  rememberScroll();
  if (calmMotion() || !NEWLOOK) dir = 0;
  tabSettle();
  const peek = TS.peek?.tab === tab ? TS.peek : null, out = dir ? tabLayer(tab, [...main.childNodes], scrollY) : null;
  ui.tab = tab;
  try { sessionStorage.setItem('pulseTab', tab); } catch {}
  if (peek && dir) { main.replaceChildren(...peek.inner.childNodes); ui.renderHtml = peek.html; ui.renderKey = viewKey(); }
  tabPeekOff();
  render(); restoreScroll(); syncChrome();
  if (!dir) return growIn(main);
  main.classList.remove('enter');
  // A tap brings a page she hasn't seen yet, so its rings and numbers fill as it arrives.
  if (!x0) growIn(main, true);
  tabSlide(main, x0 + dir * innerWidth, 0, out, x0, -dir * innerWidth, x0 ? Math.max(200, 340 * (1 - Math.abs(x0) / innerWidth)) : 340);
}
// ----- pages side by side -----
// While tabs change there are two pages: the real one in main, and a still copy of the other
// in a layer the size of the screen. TS keeps track of the copy and whatever is moving.
const TS = { peek: null, out: null, anims: [], warm: {}, warmT: 0 };
const TAB_EASE = 'cubic-bezier(.2,.8,.2,1)';
function tabLayer(tab, content, y, html) {
  const el = document.createElement('div');
  el.className = 'tab-layer'; el.setAttribute('aria-hidden', 'true'); el.inert = true;
  el.innerHTML = '<div class="tl-y"><div class="tl-in"></div></div>';
  const inner = el.querySelector('.tl-in');
  inner.append(...content);
  el.firstChild.style.transform = `translateY(${-y}px)`;
  appEl.classList.add('tabbing');
  appEl.appendChild(el);
  return { el, inner, tab, html };
}
function tabPeekOff() { TS.peek?.el.remove(); TS.peek = null; }
// Finishes whatever is still sliding, right now.
function tabSettle() {
  TS.anims.forEach(a => a.cancel()); TS.anims = [];
  TS.out?.el.remove(); TS.out = null;
  main.style.transform = '';
  if (!TS.peek) appEl.classList.remove('tabbing');
}
function tabSlide(a, a0, a1, layer, b0, b1, ms) {
  const x = v => `translate3d(${v}px,0,0)`, opt = { duration: ms, easing: TAB_EASE, fill: 'forwards' };
  main.style.transform = '';
  TS.out = layer;
  const an = [a.animate([{ transform: x(a0) }, { transform: x(a1) }], opt)];
  if (layer) an.push(layer.el.animate([{ transform: x(b0) }, { transform: x(b1) }], opt));
  TS.anims = an;
  const end = () => { if (TS.anims === an) { tabPeekOff(); tabSettle(); } };
  an[0].finished.then(end, () => {});
  setTimeout(end, ms + 120);
}
// The page beside this one, built when a drag starts that way.
function tabPeek(dir) {
  const o = navOrder(), t = o[o.indexOf(ui.tab) + dir];
  if (!t) { if (TS.peek) tabPeekOff(); return null; }
  if (TS.peek?.tab === t) return TS.peek;
  tabPeekOff();
  const w = tabBuild(t);
  delete TS.warm[t];
  return TS.peek = tabLayer(t, [...w.box.childNodes], scrollMem[t === 'food' ? 'food-' + (ui.foodView || 'log') : t] || 0, w.html);
}
// A page made ahead of time, off to the side. Used only if nothing has changed since.
const warmKey = () => [dbVer, ui.date, ui.foodView || 'log', ui.planWeek || 0, ui.range, isDark()].join('|');
function tabBuild(t) {
  const k = warmKey(), have = TS.warm[t], was = ui.tab;
  if (have?.k === k) return have;
  const box = document.createElement('div');
  let html = '';
  ui.tab = t;
  try { html = screens[t](); } finally { ui.tab = was; }
  box.innerHTML = html;
  labelFields(box); iconize(box); glyphize(box);
  return TS.warm[t] = { k, html, box };
}
// Once she's settled on a page, the two next to it get ready, one at a time.
function tabWarm() {
  clearTimeout(TS.warmT);
  if (!NEWLOOK || calmMotion()) return;
  const o = navOrder(), i = o.indexOf(ui.tab), near = i < 0 ? [] : [o[i + 1], o[i - 1]].filter(Boolean);
  Object.keys(TS.warm).forEach(t => { if (!near.includes(t)) delete TS.warm[t]; });
  const next = () => {
    if (touch || TS.anims.length || document.hidden) { TS.warmT = setTimeout(next, 500); return; }
    const t = near.shift();
    if (!t) return;
    tabBuild(t);
    TS.warmT = setTimeout(next, 120);
  };
  TS.warmT = setTimeout(next, 700);
}
function tabDrag(x) {
  const dir = x < 0 ? 1 : -1, pk = tabPeek(dir), W = innerWidth;
  appEl.classList.add('tabbing', 'tabbing-drag');
  // Nothing past the first and last tab: the page gives a little, then springs back.
  if (!pk) { x = Math.sign(x) * 90 * (1 - Math.exp(-Math.abs(x) / 180)); tabLight(ui.tab); }
  else { pk.el.style.transform = `translate3d(${x + dir * W}px,0,0)`; tabLight(ui.tab, pk.tab, Math.min(1, Math.abs(x) / W)); }
  main.style.transform = `translate3d(${x}px,0,0)`;
  return x;
}
function tabBack(x) {
  const pk = TS.peek, o = x < 0 ? innerWidth : -innerWidth;
  TS.peek = null;
  appEl.classList.remove('tabbing-drag');
  tabLight(ui.tab);
  tabSlide(main, x, 0, pk, x + o, o, 280);
  tabWarm();
}
// Each tab keeps its scroll spot while the app is open. A refresh or a fresh
// launch starts every tab at the top: the spots live in memory only.
const scrollMem = {};
try { localStorage.removeItem('pulseScroll-' + (DEMO ? DEMO_KEY : NEW ? 'new' : 'me')); } catch {}
try { history.scrollRestoration = 'manual'; } catch {}
const scrollKey = () => ui.tab === 'food' ? 'food-' + (ui.foodView || 'log') : ui.tab;
function rememberScroll() {
  // Not while a pop-up holds the page still (it reads 0 then).
  if (!appEl.classList.contains('ready') || document.body.classList.contains('noscroll')) return;
  scrollMem[scrollKey()] = Math.round(scrollY);
}
function restoreScroll() {
  const k = scrollKey(), y = scrollMem[k] || 0;
  window.scrollTo(0, y);
  if (y) requestAnimationFrame(() => { if (scrollKey() === k && Math.abs(scrollY - y) > 1) window.scrollTo(0, y); });
}
const GROW_MS = 750;
const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const smoothScroll = () => calmMotion() ? 'auto' : 'smooth';
// Numbers that count up: the big figures, stats and the values next to bars and rings.
const COUNT_SEL = '.ring-center .big, .kv b, .mb-top b, .gr small, .big-stats b, .stat-v, .sleep-big, .burn-total b, .tx, .meal-cal, .w-head b, .card-head .muted b, .rp-n';
// flat: the page is already sliding in, so its cards don't also rise.
function growIn(root, flat = false) {
  if (!NEWLOOK || !root) return;
  root.classList.toggle('flat', flat);
  root.classList.remove('enter'); void root.offsetWidth; root.classList.add('enter');
  clearTimeout(root._growT); root._growT = setTimeout(() => root.classList.remove('enter'), GROW_MS + 400);
  if (!calmMotion()) root.querySelectorAll(COUNT_SEL).forEach(el => countUp(el));
}
// One piece of a screen or pop-up that just switched to something else comes in the same way.
function growPart(el) { if (el) { el.classList.add('swap'); growIn(el); } }
// Any two- or three-way switch: the highlight glides over to the one she tapped, like the tab bar's.
document.addEventListener('click', e => {
  const seg = e.target.closest?.('.seg'), was = seg?.querySelector('button.on'), to = e.target.closest?.('.seg button');
  if (!NEWLOOK || !to || !was || to === was || calmMotion()) return;
  const spot = b => [b.offsetLeft, b.offsetTop, b.offsetWidth, b.offsetHeight], from = spot(was), root = seg.closest('.sheet') || main, at = [...root.querySelectorAll('.seg')].indexOf(seg);
  requestAnimationFrame(() => {
    // The tap may have drawn the switch again.
    const now = seg.isConnected ? seg : root.querySelectorAll('.seg')[at], on = now?.querySelector('button.on');
    if (!on || now.querySelector('.seg-g')) return;
    const [x, y, w, h] = spot(on), g = document.createElement('i');
    if (x === from[0] && y === from[1]) return;
    g.className = 'seg-g'; g.setAttribute('aria-hidden', 'true');
    Object.assign(g.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px', borderRadius: getComputedStyle(on).borderRadius });
    now.classList.add('gliding'); now.prepend(g);
    const done = () => { g.remove(); now.classList.remove('gliding'); };
    g.animate([{ transform: `translate(${from[0] - x}px, ${from[1] - y}px) scaleX(${from[2] / w})`, transformOrigin: 'left' }, { transform: 'none', transformOrigin: 'left' }], { duration: 340, easing: TAB_EASE });
    setTimeout(done, 340);
  });
}, true);
// When something is logged, the rings, bars and numbers already on screen move
// from where they were to the new value, and a box that just got checked pops.
const GLIDE_RING = '.ring-fg, .mring-fg', GLIDE_BAR = '.mb-track i, .w-track i', TOGGLES = '.med-box, .train, .todo, .gr, .switch, .tick, .todo-box';
const isOn = e => e.classList.contains('on') || e.classList.contains('done') || e.textContent.trim() === '✓' || !!e.querySelector(':scope > .gl-check');
function snapValues() {
  return {
    rings: [...main.querySelectorAll(GLIDE_RING)].map(e => e.getAttribute('stroke-dashoffset')),
    bars: [...main.querySelectorAll(GLIDE_BAR)].map(e => e.style.width),
    nums: [...main.querySelectorAll(COUNT_SEL)].map(e => e.textContent),
    on: [...main.querySelectorAll(TOGGLES)].map(isOn),
  };
}
function glideFrom(b) {
  const rings = [...main.querySelectorAll(GLIDE_RING)], bars = [...main.querySelectorAll(GLIDE_BAR)], nums = [...main.querySelectorAll(COUNT_SEL)], tog = [...main.querySelectorAll(TOGGLES)];
  const moves = [];
  if (rings.length === b.rings.length) rings.forEach((e, i) => { if (b.rings[i] !== e.getAttribute('stroke-dashoffset')) { e.style.strokeDashoffset = b.rings[i]; moves.push(() => { e.style.strokeDashoffset = ''; }); } });
  if (bars.length === b.bars.length) bars.forEach((e, i) => { const to = e.style.width; if (b.bars[i] !== to) { e.style.width = b.bars[i]; moves.push(() => { e.style.width = to; }); } });
  if (moves.length) {
    main.getBoundingClientRect();
    // A timer, not animation frames: frames pause in the background, timers still land.
    setTimeout(() => moves.forEach(f => f()), 20);
    // Belt and braces: whatever happened, the true values are showing after the glide.
    setTimeout(() => { rings.forEach(e => { e.style.strokeDashoffset = ''; }); }, 900);
  }
  if (nums.length === b.nums.length) nums.forEach((e, i) => { if (b.nums[i] !== e.textContent) countUp(e, b.nums[i], 450); });
  if (tog.length === b.on.length) tog.forEach((e, i) => { if (!b.on[i] && isOn(e)) { e.classList.add('just-on'); setTimeout(() => e.classList.remove('just-on'), 600); } });
}
function countUp(el, fromText = null, ms = GROW_MS) {
  // Count every number in the label, except a goal after a slash and clock times.
  const nodes = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) if (/\d/.test(n.nodeValue)) nodes.push(n);
  if (!nodes.length || /\d:\d/.test(el.textContent)) return;
  const parts = nodes.map(n => {
    const finalText = n.nodeValue, slash = finalText.indexOf('/');
    const nums = [];
    finalText.replace(/\d[\d,]*(?:\.\d+)?/g, (m, at) => { if (slash < 0 || at < slash) nums.push({ m, at, v: +m.replace(/,/g, ''), dec: (m.split('.')[1] || '').length, comma: m.includes(',') }); return m; });
    return { n, finalText, nums };
  }).filter(p => p.nums.length);
  if (!parts.length) return;
  // Starting points: the old numbers if we have them (same count), else zero.
  const fromNums = fromText ? (fromText.match(/\d[\d,]*(?:\.\d+)?/g) || []).map(x => +x.replace(/,/g, '')) : [];
  const flat = parts.flatMap(p => p.nums);
  flat.forEach((x, i) => { x.from = fromNums.length >= flat.length ? fromNums[i] : 0; });
  let t0 = 0;
  const frame = now => {
    if (done) return;
    t0 ||= now;
    const k = Math.min(1, Math.max(0, (now - t0) / ms)), e = 1 - Math.pow(1 - k, 3);
    for (const p of parts) {
      if (!p.n.isConnected) continue;
      if (k >= 1) { p.n.nodeValue = p.finalText; continue; }
      let out = '', last = 0;
      for (const x of p.nums) {
        const v = x.from + (x.v - x.from) * e, txt = x.dec ? v.toFixed(x.dec) : String(Math.round(v));
        out += p.finalText.slice(last, x.at) + (x.comma ? Number(txt).toLocaleString('en-US', { minimumFractionDigits: x.dec, maximumFractionDigits: x.dec }) : txt);
        last = x.at + x.m.length;
      }
      p.n.nodeValue = out + p.finalText.slice(last);
    }
    if (k < 1 && !done) requestAnimationFrame(frame);
  };
  // Whatever happens to frames (a background tab, a slow phone), the real values land on time.
  let done = false;
  setTimeout(() => { done = true; parts.forEach(p => { if (p.n.isConnected) p.n.nodeValue = p.finalText; }); }, ms + 60);
  requestAnimationFrame(frame);
}
const TAB_ORDER = { indexOf: t => navOrder().indexOf(t) };
const TAB_TITLE = { today: 'Today', food: 'Food', plan: 'Plan', body: 'Body', trends: 'Trends', me: 'Settings' };
// The big title shrinks into a small top bar, and the tab bar slims down while scrolling down.
const miniTop = document.createElement('div');
miniTop.className = 'mini-top';
document.body.appendChild(miniTop);
let lastY = 0;
function syncChrome() {
  const y = scrollY, nav = $('#nav');
  miniTop.textContent = ui.tab === 'today' || ui.tab === 'food' || ui.tab === 'body' ? (ui.tab === 'today' ? fmtDay(ui.date) : `${TAB_TITLE[ui.tab]} · ${fmtDay(ui.date)}`) : TAB_TITLE[ui.tab];
  document.body.classList.toggle('scrolled', y > 72);
  if (y < 40 || y < lastY - 6) nav?.classList.remove('mini');
  else if (y > lastY + 6) nav?.classList.add('mini');
  lastY = y;
}
addEventListener('scroll', () => { if (!document.body.classList.contains('noscroll')) { syncChrome(); rememberScroll(); } }, { passive: true });

function header(title, sub = '', extra = '') {
  return `<header class="top std-top">${meBtn(title === 'Settings')}${askPill()}<div class="top-row"><div><h1>${title}</h1>${sub ? `<div class="top-sub">${sub}</div>` : ''}</div>${extra ? `<div class="top-r">${extra}</div>` : ''}</div></header>`;
}
// Her initial in the corner opens Me (settings, goals, reminders).
const meBtn = (on = false) => `<button class="me-btn${on ? ' on' : ''}" data-act="tab" data-tab="${on ? 'today' : 'me'}" aria-label="${on ? 'Close settings' : 'Settings'}" aria-pressed="${on}"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/><circle cx="12" cy="12" r="6.6"/></svg></button><button class="me-btn search-btn" data-act="search" aria-label="Search">${icon('search')}</button>`;
function dateNav(d) {
  return `<div class="datenav">
      <button class="dn-btn" data-act="day" data-n="-1" aria-label="Previous day">‹</button>
      <button class="datebtn" data-act="calendar" aria-label="Open calendar">${fmtDay(d)}<span class="date-sub">${icon('calendar')}${d === dateStr() ? parseDate(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'Calendar'}</span></button>
      <button class="dn-btn" data-act="day" data-n="1" aria-label="Next day">›</button>
    </div>
    ${d !== dateStr() ? `<button class="pill-btn" data-act="today">Back to today</button>` : ''}`;
}
// Gear top left and Ask Pulse top right, in the same spot on every tab.
const askPill = () => `<button class="ask-pill" data-act="ask" aria-label="Ask Pulse">${icon('askp')}Ask Pulse</button>`;
// Food and Body follow the same day as Today, with the same day switcher.
const dayTop = (title, d, extra = '') => `<header class="top today-top day-top">${meBtn()}${askPill()}
    <div class="hello">${title}</div>${dateNav(d)}${extra}</header>`;

// ===== Floating flip cards =====
// A card lifts off the page into the middle of the screen, turns over to its back, and goes home
// the same way (Done, a tap outside, or Escape). Used for goals, the rings, the game timeline and Trends numbers.
let FLIP = null;
const flipWait = (an, ms) => Promise.race([an?.finished?.catch(() => {}) || Promise.resolve(), new Promise(r => setTimeout(r, ms))]);
const FLIP_TURN = [{ transform: 'rotateY(0deg) scale(1)' }, { transform: 'rotateY(90deg) scale(1.06)', offset: .5 }, { transform: 'rotateY(180deg) scale(1)' }];
// Where a card sitting at (L, T, W, H) starts when it lifts from rectangle r (and ends when it lands there).
// It's never stretched: one scale for both directions, and the extra height of the big card is
// clipped off top and bottom, so it grows open around what's on it instead of squishing.
const flipRad = el => parseFloat(getComputedStyle(el).borderTopLeftRadius) || 18;
const flipFrom = (r, L, T, W, H, rad) => {
  const s = r.width / W, e = Math.max(0, (H - r.height / s) / 2);
  return { transform: `translate(${r.left - L}px, ${r.top - T - s * e}px) scale(${s})`, clipPath: `inset(${e}px 0px ${e}px 0px round ${rad / s}px)` };
};
// The front side takes the card's own color and outline (the game card is orange-tinted), so as the
// big card shrinks home there's never a plain band around it.
function flipSkin(front, src) {
  const cs = getComputedStyle(src);
  front.style.backgroundColor = cs.backgroundColor;
  front.style.backgroundImage = cs.backgroundImage;
  front.style.boxShadow = (cs.boxShadow && cs.boxShadow !== 'none' ? cs.boxShadow + ', ' : '') + '0 18px 44px rgba(0, 0, 0, .32)';
}
const flipFull = rad => ({ transform: 'none', clipPath: `inset(0px 0px 0px 0px round ${rad}px)` });
function flipOpen(sel, back, opts = {}) {
  if (FLIP || document.querySelector('.winscreen')) return;
  const src = $(sel);
  if (!src) return;
  const r = src.getBoundingClientRect(), calm = calmMotion() || !src.animate;
  const wrap = document.createElement('div');
  wrap.className = 'flip-wrap';
  wrap.innerHTML = `<div class="flip-dim"></div><div class="flip-card" role="dialog" aria-modal="true" aria-label="${esc(opts.label || 'Details')}"><div class="flip-inner"><div class="flip-face flip-front" aria-hidden="true"></div><div class="flip-face flip-back ${opts.cls || ''}"><div class="flip-scroll"></div></div></div></div>`;
  const card = wrap.querySelector('.flip-card'), inner = wrap.querySelector('.flip-inner'), front = wrap.querySelector('.flip-front'), backFace = wrap.querySelector('.flip-back'), backEl = wrap.querySelector('.flip-scroll');
  front.appendChild(src.cloneNode(true));
  flipSkin(front, src);
  if (opts.pick) front.querySelector(`[data-k="${opts.pick}"]`)?.classList.add('picked');
  backEl.innerHTML = back();
  if (opts.pages?.labels && opts.pages.n > 1) {
    const L = opts.pages.labels;
    backFace.classList.add('has-pager');
    backFace.insertAdjacentHTML('beforeend', `<div class="flip-pg"><div class="flip-pager"><button class="fp-side l" data-flip="page" data-d="-1"></button><div class="flip-dots">${L.map((l, j) => `<button data-flip="page" data-j="${j}" aria-label="${esc(l)}"></button>`).join('')}<i class="fd-ind"></i></div><button class="fp-side r" data-flip="page" data-d="1"></button></div>${opts.pages.hint ? '<div class="fp-hint">Swipe left or right for your other rings</div>' : ''}</div>`);
    flipPagerSet(backFace, opts.pages, opts.pages.get());
  }
  document.body.appendChild(wrap);
  // As wide as where it sat (a bit wider on big screens), and one height for both sides so the turn is a clean flip.
  const W = r.width >= 300 ? r.width : Math.min(innerWidth - 24, 340);
  card.style.width = W + 'px';
  backFace.style.cssText = 'position:relative;height:auto'; backEl.style.height = 'auto';
  const bh = backFace.offsetHeight;
  const fh = front.firstElementChild.offsetHeight;
  backFace.style.cssText = ''; backEl.style.height = '';
  const H = Math.min(Math.max(fh, bh, r.height), innerHeight - 96), L = (innerWidth - W) / 2, T = Math.max(52, (innerHeight - H) / 2);
  Object.assign(card.style, { left: L + 'px', top: T + 'px', height: H + 'px' });
  const hide = document.createElement('style');
  hide.textContent = `#main ${sel} { visibility: hidden !important; }`;
  document.head.appendChild(hide);
  document.documentElement.classList.add('flip-lock');
  FLIP = { sel, back, opts, wrap, card, inner, front, backFace, backEl, hide, minH: Math.max(fh, r.height) };
  wrap.addEventListener('click', flipClick);
  wrap.querySelector('.flip-dim').addEventListener('touchmove', e => e.preventDefault(), { passive: false });
  addEventListener('keydown', flipKey);
  if (opts.pages) {
    let sx = 0, sy = 0, t0 = 0, axis = '', dx = 0;
    backFace.addEventListener('touchstart', e => {
      if (FLIP?.sliding || e.touches.length > 1) { axis = 'no'; return; }
      const t = e.touches[0]; sx = t.clientX; sy = t.clientY; t0 = performance.now(); axis = ''; dx = 0;
    }, { passive: true });
    backFace.addEventListener('touchmove', e => {
      if (axis === 'no' || axis === 'y') return;
      const t = e.touches[0], mx = t.clientX - sx, my = t.clientY - sy;
      if (!axis) { if (Math.abs(mx) < 8 && Math.abs(my) < 8) return; axis = Math.abs(mx) > Math.abs(my) ? 'x' : 'y'; if (axis === 'y') return; }
      dx = mx; flipDrag(dx);
    }, { passive: true });
    const up = () => {
      if (axis !== 'x') { axis = ''; return; }
      axis = '';
      const fast = Math.abs(dx) / Math.max(1, performance.now() - t0) > 0.45;
      if (Math.abs(dx) > card.offsetWidth * 0.28 || (fast && Math.abs(dx) > 24)) flipPage(dx < 0 ? 1 : -1, undefined, dx);
      else flipSnap(dx);
    };
    backFace.addEventListener('touchend', up); backFace.addEventListener('touchcancel', () => { if (axis === 'x') flipSnap(dx); axis = ''; });
  }
  buzz();
  requestAnimationFrame(() => wrap.classList.add('on'));
  if (calm) { inner.style.transform = 'rotateY(180deg)'; return; }
  // Moves and scales on the graphics chip only (no layout each frame), so it stays smooth on a phone.
  const rad = flipRad(front);
  card.animate([flipFrom(r, L, T, W, H, rad), flipFull(rad)], { duration: 300, easing: 'cubic-bezier(.2,.8,.2,1)' });
  inner.style.transform = 'rotateY(180deg)';
  // Its bar fills as it turns to face her.
  backEl.classList.add('enter'); setTimeout(() => backEl.classList.remove('enter'), 1200);
  inner.animate(FLIP_TURN, { duration: 440, delay: 90, easing: 'cubic-bezier(.45,.05,.2,1)', fill: 'backwards' });
}
async function flipClose(quick) {
  const F = FLIP;
  if (!F || F.closing) return;
  F.closing = true;
  removeEventListener('keydown', flipKey);
  const end = () => { F.wrap.remove(); F.hide.remove(); document.documentElement.classList.remove('flip-lock'); if (FLIP === F) FLIP = null; F.opts.onClose?.(); };
  const src = $(F.sel);
  if (quick || calmMotion() || !src || !src.animate) return end();
  // A fresh front: what's behind may have changed while she was on the back.
  F.front.replaceChildren(src.cloneNode(true));
  flipSkin(F.front, src);
  document.activeElement?.blur?.();
  F.card.style.transform = '';
  F.inner.getAnimations().forEach(x => x.cancel());
  F.inner.style.transform = '';
  // It turns and shrinks back to its spot at the same time, so it's never big on the front side.
  const r = src.getBoundingClientRect(), c = F.card.getBoundingClientRect(), rad = flipRad(F.front);
  const home = r.width && r.bottom > 0 && r.top < innerHeight;
  F.wrap.classList.remove('on');
  F.inner.animate([...FLIP_TURN].reverse(), { duration: 420, easing: 'cubic-bezier(.45,.05,.2,1)', fill: 'backwards' });
  await flipWait(home
    ? F.card.animate([flipFull(rad), flipFrom(r, c.left, c.top, c.width, c.height, rad)], { duration: 420, delay: 40, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' })
    : F.card.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.96)' }], { duration: 240, delay: 180, fill: 'forwards' }), 620);
  end();
}
function flipClick(e) {
  const x = e.target.closest('[data-flip]');
  if (e.target.classList.contains('flip-dim') || x?.dataset.flip === 'close') return flipClose();
  if (x?.dataset.flip === 'go') { flipClose(true); return quickGo(x.dataset.k); }
  if (x?.dataset.flip === 'page') return x.dataset.d ? flipPage(+x.dataset.d) : flipPage(0, +x.dataset.j);
  if (x?.dataset.flip === 'goals') { flipClose(true); go('today'); return setTimeout(() => acts.heroFlip(), 380); }
  // Taps that change what the back shows (tracking chips, meds, timeline steps) redraw it.
  if (e.target.closest('[data-act]')) setTimeout(() => flipRefresh(true), 40);
}
const flipKey = e => { if (e.key === 'Escape') flipClose(); else if (e.key === 'ArrowRight') flipPage(1); else if (e.key === 'ArrowLeft') flipPage(-1); };
// After the back changes, the card grows or shrinks to fit it, staying centered.
function flipFit() {
  const F = FLIP;
  if (!F || F.closing) return;
  const { card, backFace, backEl } = F;
  backFace.style.cssText = 'position:relative;height:auto'; backEl.style.height = 'auto';
  const bh = backFace.offsetHeight;
  backFace.style.cssText = ''; backEl.style.height = '';
  let H = Math.min(Math.max(F.minH, bh), innerHeight - 96), up = 0;
  const T = Math.max(52, (innerHeight - H) / 2);
  // With the keyboard up it moves (and shrinks, on a small phone) to sit above it.
  if (KB.up) { const min = KB.top + 52, max = gapH() - KB.h - 10; H = Math.min(H, max - min); up = Math.max(min, Math.min(T, max - H)) - T; }
  const tf = up ? `translateY(${Math.round(up)}px)` : '';
  if (Math.abs(H - parseFloat(card.style.height)) < 2 && Math.abs(T - parseFloat(card.style.top)) < 2 && card.style.transform === tf) return;
  card.style.transition = calmMotion() ? 'none' : 'height .32s cubic-bezier(.2,.8,.2,1), top .32s cubic-bezier(.2,.8,.2,1), transform .28s cubic-bezier(.2,.8,.2,1)';
  Object.assign(card.style, { height: H + 'px', top: T + 'px', transform: tf });
}
// Swiping the back of the rings card moves to the next or previous ring.
// The pager under the rings back: side labels name the ring each way, and the highlight
// glides along the dots (x is a position between dots while she drags).
const FD_STEP = 22;
function flipPagerSet(face, P, j, x = j, drag = false) {
  const pg = face.querySelector('.flip-pg');
  if (!pg) return;
  const n = P.n, L = P.labels, ind = pg.querySelector('.fd-ind');
  pg.querySelector('.fp-side.l').textContent = '‹ ' + L[(j - 1 + n) % n];
  pg.querySelector('.fp-side.r').textContent = L[(j + 1) % n] + ' ›';
  ind.style.transition = drag ? 'none' : '';
  ind.style.transform = `translateX(${(x * FD_STEP).toFixed(1)}px)`;
  pg.querySelectorAll('.flip-dots button').forEach((b, k) => b.classList.toggle('on', k === j));
}
// The neighbor page sits right beside the current one while she drags.
function flipPeek(dir) {
  const F = FLIP, P = F.opts.pages;
  if (F.peek?.dir === dir) return F.peek.el;
  F.peek?.el.remove();
  const at = P.get(), el = document.createElement('div');
  el.className = 'flip-scroll flip-peek';
  el.style.height = F.backEl.offsetHeight + 'px';
  P.set((at + dir + P.n) % P.n); el.innerHTML = F.back(); P.set(at);
  F.backFace.appendChild(el);
  F.peek = { dir, el };
  return el;
}
function flipDrag(dx) {
  const F = FLIP;
  if (!F || F.closing || F.sliding) return;
  const W = F.card.offsetWidth, P = F.opts.pages, cur = P.get(), dir = dx < 0 ? 1 : -1;
  if (cur + dir < 0 || cur + dir >= P.n) {
    F.peek?.el.remove(); F.peek = null;
    F.backEl.style.transform = `translate3d(${(dx * 0.35).toFixed(1)}px,0,0)`;
    return;
  }
  const peek = flipPeek(dir);
  if (P.labels) flipPagerSet(F.backFace, P, cur, cur + dir * Math.min(1, Math.abs(dx) / W), true);
  F.backEl.style.transform = `translate3d(${dx}px,0,0)`;
  peek.style.transform = `translate3d(${dx + (dx < 0 ? W : -W)}px,0,0)`;
}
function flipSnap(dx) {
  const F = FLIP;
  if (!F) return;
  const W = F.card.offsetWidth, peek = F.peek?.el, ease = 'cubic-bezier(.2,.8,.2,1)', P = F.opts.pages;
  if (P?.labels) flipPagerSet(F.backFace, P, P.get());
  const from = F.backEl.style.transform || `translate3d(${dx}px,0,0)`;
  F.backEl.animate([{ transform: from }, { transform: 'none' }], { duration: 240, easing: ease });
  F.backEl.style.transform = '';
  if (peek) { const o = dx < 0 ? W : -W; peek.animate([{ transform: `translate3d(${dx + o}px,0,0)` }, { transform: `translate3d(${o}px,0,0)` }], { duration: 240, easing: ease }).finished.catch(() => {}).then(() => { if (F.peek?.el === peek) { peek.remove(); F.peek = null; } }); }
}
// Next or previous ring (it loops past the ends), or straight to one with `to`.
// The current page slides off one side while the new one slides in from the other.
// Looping past an end slides the opposite way in one long glide, and the dot highlight glides
// all the way back with it, so it's clear she's back at the start (or the end).
async function flipPage(dir, to, fromX = 0) {
  const F = FLIP, P = F?.opts.pages;
  if (!P || F.closing || F.sliding || P.n < 2) return;
  const cur = P.get(), j = to ?? (cur + dir + P.n) % P.n;
  if (j === cur) return flipSnap(fromX);
  if (to != null) dir = j > cur ? 1 : -1;
  const loop = to == null && P.n > 2 && (cur + dir < 0 || cur + dir >= P.n);
  if (loop) { fromX = parseFloat(F.backEl.style.transform.slice(12)) || 0; dir = -dir; }
  F.sliding = true;
  const W = F.card.offsetWidth, out = dir > 0 ? -W : W, ease = loop ? 'cubic-bezier(.3,.7,.15,1)' : 'cubic-bezier(.2,.8,.2,1)', ms = calmMotion() ? 0 : loop ? 440 : Math.max(180, 300 * (1 - Math.abs(fromX) / W));
  // The page coming in, built for the ring she's going to.
  if (!F.peek || F.peek.dir !== dir || to != null) { F.peek?.el.remove(); F.peek = null; }
  let peek = F.peek?.el;
  if (!peek) { P.set(j); peek = document.createElement('div'); peek.className = 'flip-scroll flip-peek'; peek.style.height = F.backEl.offsetHeight + 'px'; peek.innerHTML = F.back(); P.set(cur); F.backFace.appendChild(peek); }
  buzz();
  if (P.labels) flipPagerSet(F.backFace, P, j);
  const ind = loop && F.backFace.querySelector('.fd-ind');
  if (ind) ind.style.transition = `transform ${ms}ms ${ease}`;
  const a1 = F.backEl.animate([{ transform: `translate3d(${fromX}px,0,0)` }, { transform: `translate3d(${out}px,0,0)` }], { duration: ms, easing: ease, fill: 'forwards' });
  const a2 = peek.animate([{ transform: `translate3d(${fromX - out}px,0,0)` }, { transform: 'none' }], { duration: ms, easing: ease, fill: 'forwards' });
  await Promise.all([a1.finished, a2.finished].map(p => p.catch(() => {})));
  if (FLIP !== F) return;
  P.set(j);
  F.backEl.innerHTML = F.back();
  F.backEl.scrollTop = 0;
  F.backEl.style.transform = '';
  a1.cancel();
  peek.remove(); F.peek = null; F.sliding = false;
  if (ind) ind.style.transition = '';
  flipFit();
}
function flipRefresh(force) {
  const F = FLIP;
  if (!F || F.closing || !(force || F.opts.live)) return;
  if (F.backEl.contains(document.activeElement) && document.activeElement.matches('input, select, textarea')) return;
  const y = F.backEl.scrollTop;
  F.backEl.innerHTML = F.back();
  F.backEl.scrollTop = y;
  if (F.opts.pages) flipFit();
}
// The back of the calorie card: every goal in a tight grid, saved as she types.
function goalsBack() {
  const g = goals(), f = (label, unit, val, attrs) => `<label class="fg"><span>${label}</span><span class="fg-in"><input inputmode="decimal" value="${val}" ${attrs}><i>${unit}</i></span></label>`;
  const gi = (k, label, unit) => f(label, unit, g[k], `data-change="goal" data-k="${k}"`);
  return `<div class="flip-head"><h3>Your goals</h3><button class="link" data-flip="close">Done</button></div>
    <div class="fg-grid">${gi('cal', 'Calories', 'cal')}${gi('p', 'Protein', 'g')}${OPTIONAL_MACROS.filter(([k]) => tracks(k)).map(([k, l]) => gi(k, l, 'g')).join('')}${gi('water', 'Water', 'oz')}${f('Caffeine', 'mg', cafMax(), 'data-change="cafMax"')}
      <label class="fg"><span>Sleep</span><select data-change="sleepGoal" aria-label="Sleep goal">${[420, 450, 480, 510, 540, 570, 600].map(m => `<option value="${m}" ${m === sleepGoal() ? 'selected' : ''}>${fmtSleep(m)}</option>`).join('')}</select></label></div>
    <div class="chip-row fg-track">${OPTIONAL_MACROS.map(([k, l]) => `<button class="chip sm ${tracks(k) ? 'on' : ''}" data-act="trackTog" data-k="${k}">${icon(tracks(k) ? 'check' : 'plus')}${l}</button>`).join('')}</div>`;
}
const cafMax = () => profile()?.cafMax || 400;
// The back of the rings card: today's details for the ring she tapped.
function ringBack(k) {
  const d = ui.date || dateStr(), day = db.get('days', d) || {}, g = goals(), ents = dayEntries(d);
  const r = ringsFor(d, day, sumMacros(ents.map(e => e.macros)), g).find(x => x.k === k);
  if (!r) return '';
  const pct = Math.round(Math.min(r.v, 9.99) * 100);
  const head = `<div class="flip-head"><h3>${icon(RING_IC[k] || 'todo')}${r.l}</h3><button class="link" data-flip="close">Done</button></div>
    <div class="fb-big"><b>${r.s}</b><span>${k === 'sleep' && day.sleepMin == null ? 'Not logged yet' : r.v >= 1 ? 'Goal hit' : `${pct}% of your goal`}</span></div><div class="fb-bar"><i style="width:${Math.min(pct, 100)}%"></i></div>`;
  const goBtn = (q, l) => `<button class="btn soft fb-go" data-flip="go" data-k="${q}">${icon('plus')} ${l}</button>`;
  if (k === 'protein') {
    const list = ents.filter(e => (e.macros?.p || 0) >= 1).sort((x, y) => y.macros.p - x.macros.p);
    return head + (list.length ? list.slice(0, 6).map(e => `<div class="fb-row"><span class="grow">${esc(e.name)}</span><span class="muted tiny">${e.time ? fmtTime(e.time) : ''}</span><b>${fmt(e.macros.p)} g</b></div>`).join('')
      + (list.length > 6 ? `<p class="fb-note">And ${list.length - 6} more</p>` : '') : '<p class="fb-note">No protein logged yet today.</p>') + goBtn('food', 'Log food');
  }
  if (k === 'water') {
    const left = Math.max(0, g.water - (day.water || 0)), b = Math.ceil(left / 16);
    return head + `<p class="fb-note">${left ? `${fmt(left)} oz to go, about ${b} more ${b === 1 ? 'bottle' : 'bottles'} of 16 oz.` : 'Water goal done for today.'}</p>` + goBtn('water', 'Log water');
  }
  if (k === 'sleep') {
    return head + (day.sleepMin != null
      ? `${day.bed ? `<div class="fb-row"><span class="grow">Bed</span><b>${fmtTime(day.bed)}</b></div>` : ''}${day.wake ? `<div class="fb-row"><span class="grow">Up</span><b>${fmtTime(day.wake)}</b></div>` : ''}<div class="fb-row"><span class="grow">What you needed</span><b>${fmtSleep(sleepNeed(addDays(d, -1)).min)}</b></div>`
      : "<p class=\"fb-note\">Last night isn't logged yet.</p>") + goBtn('sleep', day.sleepMin != null ? 'Edit sleep' : 'Log sleep');
  }
  if (k === 'meds') {
    const taken = day.meds || {};
    return head + medList().map(m => `<button class="fb-row ${taken[m.id] ? 'on' : ''}" data-act="med" data-id="${m.id}"><span class="fb-check">${taken[m.id] ? icon('check') : ''}</span><span class="grow">${esc(m.name)}</span><span class="muted tiny">${taken[m.id] ? fmtTime(taken[m.id]) : medWhen(m)}</span></button>`).join('');
  }
  const list = actsOf(day);
  return head + (list.length ? list.map(x => `<div class="fb-row"><span class="grow">${esc(trainLabel(x))}</span></div>`).join('') : '<p class="fb-note">No training logged today.</p>') + goBtn('train', 'Log training');
}
// Trends numbers: how each one is figured, and the same number for the period before.
function trendNums(n, end) {
  const dates = Array.from({ length: n }, (_, i) => addDays(end, i - n + 1)), by = {}, g = goals();
  for (const e of db.list('entries')) if (e.date >= dates[0] && e.date <= end) (by[e.date] ||= []).push(e.macros);
  const tots = dates.map(d => by[d] ? sumMacros(by[d]) : null), logged = tots.filter(Boolean);
  const days = dates.map(d => db.get('days', d) || {});
  const both = dates.map((d, i) => tots[i] && days[i].burned ? [tots[i].cal, days[i].burned] : null).filter(Boolean);
  const mean = x => x.length ? x.reduce((s, v) => s + v, 0) / x.length : 0;
  return { logged: logged.length, avgCal: mean(logged.map(t => t.cal)), onTarget: logged.filter(t => Math.abs(t.cal - g.cal) <= g.cal * 0.1).length,
    both: both.length, avgIn: mean(both.map(b => b[0])), avgOut: mean(both.map(b => b[1])) };
}
function statBack(k) {
  const n = ui.range, t = dateStr(), cur = trendNums(n, t), prev = trendNums(n, addDays(t, -n)), g = goals();
  const before = n === 7 ? 'the week before' : n === 30 ? 'the month before' : 'the 3 months before';
  const sign = x => `${x > 0 ? '+' : x < 0 ? '−' : ''}${fmt(Math.abs(x))}`;
  const S = {
    avg: ['Average a day', `${fmt(cur.avgCal)} cal`, `Everything you logged, divided by the ${cur.logged} ${cur.logged === 1 ? 'day' : 'days'} you logged food in the last ${n} days. Days with nothing logged don't count, so they don't pull it down.`, prev.logged && [`${fmt(prev.avgCal)} cal`, cur.avgCal - prev.avgCal, ' cal']],
    goal: ['Your goal', `${fmt(g.cal)} cal`, 'Your daily calorie goal. The dashed line on the chart is this number.', null],
    target: ['Days on target', `${cur.onTarget} of ${cur.logged}`, `Days you ate within 10% of your goal, so ${fmt(g.cal * 0.9)} to ${fmt(g.cal * 1.1)} cal.`, prev.logged && [`${prev.onTarget} of ${prev.logged}`, cur.onTarget - prev.onTarget, cur.onTarget - prev.onTarget === 1 || prev.onTarget - cur.onTarget === 1 ? ' day' : ' days']],
    in: ['Average eaten', `${fmt(cur.avgIn)} cal`, `Only days with both food and calories burned logged (${cur.both} in the last ${n} days), so the two numbers line up.`, prev.both && [`${fmt(prev.avgIn)} cal`, cur.avgIn - prev.avgIn, ' cal']],
    out: ['Average burned', `${fmt(cur.avgOut)} cal`, `Calories burned from your wearable, on those same ${cur.both} days.`, prev.both && [`${fmt(prev.avgOut)} cal`, cur.avgOut - prev.avgOut, ' cal']],
    net: ['Difference', `${sign(cur.avgIn - cur.avgOut)} cal`, 'Average eaten minus average burned. Under zero means you burned more than you ate. Staying more than 300 under can slow recovery.', prev.both && [`${sign(prev.avgIn - prev.avgOut)} cal`, (cur.avgIn - cur.avgOut) - (prev.avgIn - prev.avgOut), ' cal']],
  }[k];
  if (!S) return '';
  const [title, val, how, cmp] = S, ch = cmp ? Math.round(cmp[1]) : 0;
  return `<div class="flip-head"><h3>${title}</h3><button class="link" data-flip="close">Done</button></div>
    <div class="fb-big"><b>${val}</b><span>last ${n} days</span></div>
    <p class="fb-note">${how}</p>
    ${cmp ? `<div class="fb-cmp"><span>${before[0].toUpperCase() + before.slice(1)}</span><b>${cmp[0]}</b></div><p class="fb-note">${ch ? `${sign(ch)}${cmp[2]} compared with ${before}.` : `Same as ${before}.`}</p>`
      : k === 'goal' ? `<button class="btn soft fb-go" data-flip="goals">${icon('pencil')} Change it</button>` : `<p class="fb-note">Nothing logged ${before} to compare with.</p>`}`;
}

// ===== SEARCH =====
// One box for everything: spots in the app, her logs, her plan, foods and recipes, and days.
const sNorm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'");
// "eggs" finds "egg", "meds" finds "med".
const sWords = q => sNorm(q).split(/[^a-z0-9'%]+/).filter(Boolean)
  .map(w => w.length > 5 && /ing$/.test(w) ? w.slice(0, -3) : w.length > 5 && /ed$/.test(w) ? w.slice(0, -2) : w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);
function sMark(text, ws) {
  const h = esc(text), parts = [...new Set(ws)].filter(w => w.length > 1).sort((a, b) => b.length - a.length).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return parts.length ? h.replace(new RegExp(`(^|[^a-z0-9&#])(${parts.join('|')})`, 'gi'), '$1<mark>$2</mark>') : h;
}
const sDay = d => {
  const t = dateStr();
  if (d === t) return 'Today';
  if (d === addDays(t, -1)) return 'Yesterday';
  if (d === addDays(t, 1)) return 'Tomorrow';
  const x = parseDate(d);
  return x.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(x.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
};
// "yesterday", "friday", "last tuesday", "dec 12", "12 december", "12/12"
const S_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function sDate(q) {
  const s = sNorm(q).trim().replace(/\s+/g, ' '), t = dateStr();
  const rel = { today: 0, tonight: 0, yesterday: -1, tomorrow: 1, 'last night': -1 };
  if (s in rel) return addDays(t, rel[s]);
  let m = s.match(/^(last |next |this )?(sun|mon|tue|wed|thu|fri|sat)[a-z]*$/);
  if (m) {
    let diff = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(m[2]) - parseDate(t).getDay();
    if (m[1] === 'next ') diff = diff > 0 ? diff : diff + 7;
    else if (m[1] === 'last ') diff = diff < 0 ? diff : diff - 7;
    else if (!m[1]) diff = diff <= 0 ? diff : diff - 7;
    return addDays(t, diff);
  }
  let mo, day, yr;
  const mon = w => { const i = S_MONTHS.indexOf(w.slice(0, 3)); return i >= 0 && S_MONTHS[i] !== 'may' || w === 'may' ? i : -1; };
  if ((m = s.match(/^([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?$/)) && mon(m[1]) >= 0) { mo = mon(m[1]); day = +m[2]; yr = m[3] && +m[3]; }
  else if ((m = s.match(/^(\d{1,2})(?:st|nd|rd|th)? (?:of )?([a-z]{3,9})(?:,? (\d{4}))?$/)) && mon(m[2]) >= 0) { mo = mon(m[2]); day = +m[1]; yr = m[3] && +m[3]; }
  else if ((m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/))) { mo = +m[1] - 1; day = +m[2]; yr = m[3] && (+m[3] < 100 ? 2000 + +m[3] : +m[3]); }
  else return null;
  if (mo < 0 || mo > 11 || day < 1 || day > 31) return null;
  const now = parseDate(t);
  let d = new Date(yr || now.getFullYear(), mo, day);
  if (d.getMonth() !== mo) return null;
  if (!yr && d - now > 183 * 864e5) d = new Date(now.getFullYear() - 1, mo, day);
  else if (!yr && now - d > 183 * 864e5) d = new Date(now.getFullYear() + 1, mo, day);
  return dateStr(d);
}
function sDaySub(d) {
  const day = db.get('days', d) || {}, cal = Math.round(sumMacros(dayEntries(d).map(e => e.macros)).cal), g = gameOn(d);
  return [g ? `${vsAt(g)} ${g.opp}${g.result ? ' · ' + g.result : ''}` : '', cal ? `${fmt(cal)} cal` : '', ...actsOf(day).map(trainLabel), day.sleepMin ? fmtSleep(day.sleepMin) + ' sleep' : '']
    .filter(Boolean).slice(0, 3).join(' · ') || 'Nothing logged';
}

// Takes her to a spot and rings it for a moment. find: a selector, a list of
// selectors to try in order, or { head } for the card with that title.
function spotlight(tab, find, { date } = {}) {
  closeAllSheets();
  if (tab === 'food') ui.foodView = 'log';
  if (tab === 'plan') ui.planWeek = 0;
  ui.date = date || dateStr();
  const moved = viewKey();
  if (ui.tab !== tab) go(tab); else { render(); if (moved !== ui.renderKey) growIn(main); }
  setTimeout(() => {
    let el = find?.head ? $$('#main .card').find(c => sNorm(c.querySelector('h2, h3, h4')?.textContent).trim() === sNorm(find.head))
      : [].concat(find).map(s => $(s)).find(Boolean);
    if (el && !el.offsetParent && el.id !== 'fab') el = el.closest('label, .card');
    if (!el) return;
    if (el.id !== 'fab') el.scrollIntoView({ behavior: smoothScroll(), block: 'center' });
    el.classList.remove('found'); void el.offsetWidth; el.classList.add('found');
    setTimeout(() => el.classList.remove('found'), 2600);
  }, 80);
}
const goalsSpot = () => { closeAllSheets(); ui.date = dateStr(); if (ui.tab !== 'today') go('today'); else render(); window.scrollTo(0, 0); setTimeout(() => acts.heroFlip(), 380); };
// Opens Customize on a page and rings one of its sections.
const czJump = (page, head) => () => {
  openCustomize(page);
  setTimeout(() => {
    const s = sheets[sheets.length - 1], h = s && [...s.el.querySelectorAll('h4.sec')].find(x => sNorm(x.textContent).trim() === sNorm(head));
    const box = h?.nextElementSibling?.matches('p') ? h.nextElementSibling.nextElementSibling : h?.nextElementSibling;
    if (!box) return;
    box.scrollIntoView({ behavior: smoothScroll(), block: 'center' });
    box.classList.add('found'); setTimeout(() => box.classList.remove('found'), 2600);
  }, 420);
};
const toSpot = (tab, find) => () => spotlight(tab, find);
const sPlain = s => String(s).replace(/^[^\p{L}\p{N}]+/u, '').trim();
// [title, where it is, icon, more words she might type, how to get there]
const SEARCH_SPOTS = () => [
  ['Your goals', 'Today · calorie card', 'target', 'goal goals daily calories calorie protein carbs fat fiber macros targets change edit', goalsSpot],
  ['Caffeine limit', 'Your goals', 'bolt', 'caffeine max mg limit coffee energy drink goal', goalsSpot],
  ['Water goal', 'Your goals', 'water', 'water goal oz ounces hydration', goalsSpot],
  ['Rings', 'Today', 'target', 'rings protein water sleep meds training details progress', toSpot('today', '.card.rings')],
  ['Quick log', 'Today', 'plus', 'quick log shortcuts one tap buttons', toSpot('today', '.quick')],
  ['Up next', 'Today', 'calendar', 'up next schedule today events', toSpot('today', ['.nextup', '.quick'])],
  ['Log anything', 'The + button', 'plus', 'log add new entry plus button', toSpot('today', '#fab')],
  ['Next game', 'Today', 'ball', 'next game tip-off opponent upcoming game day timeline', () => { const g = GAMES.find(x => x.date >= dateStr() && !x.result); g ? spotlight('today', ['.game-banner', '.win-card'], { date: g.date }) : openGames(); }],
  ['Food log', 'Food', 'food', 'food log meals breakfast lunch dinner snacks eaten ate', toSpot('food', '.card.meal')],
  ['Water', 'Food', 'water', 'water bottle oz hydration log drink', toSpot('food', '.card.water')],
  ['Caffeine', 'Food', 'bolt', 'caffeine coffee energy drink celsius mg log', toSpot('food', '.caf-card')],
  ['Meal prep', 'Food', 'bowl', 'meal prep containers batch leftovers', () => activePreps().length ? spotlight('food', '.prep-card') : openPrep({})],
  ['My foods', 'Food', 'food', 'saved foods favorites my foods list', () => { closeAllSheets(); ui.foodView = 'foods'; go('food'); }],
  ['Recipes', 'Food', 'utensils', 'recipes my recipes cook', () => { closeAllSheets(); ui.foodView = 'recipes'; go('food'); }],
  ['New food', 'Food', 'plus', 'add create new food custom nutrition label', () => openFoodForm({ onSaved: f => openFoodDetail(f.id) })],
  ['New recipe', 'Food', 'plus', 'add create new recipe', () => openRecipeForm({})],
  ['Scan a barcode', 'Food', 'barcode', 'scan barcode camera package', () => scanFlow({ onFood: f => openFoodDetail(f.id) })],
  ['Look up a food', 'Food', 'search', 'online database nutrition lookup find food', () => openOnline({ onSaved: f => openFoodDetail(f.id) })],
  ['Your week', 'Plan', 'calendar', 'week plan schedule days planner this week', toSpot('plan', '.pday.today')],
  ['Link a calendar', 'Plan', 'calendar', 'link calendar teamworks google icloud canvas ics subscribe linked calendars', () => openCalLinks()],
  ['Add an event', 'Plan', 'plus', 'new event add class practice meeting', () => openEvent(null)],
  ['Add a to-do', 'Plan', 'todo', 'new to-do todo task homework assignment due', () => openTodo(null)],
  ['Games schedule', 'Settings', 'ball', 'games schedule season opponents pilots basketball', () => openGames()],
  ['Calendar', 'Pick any day', 'calendar', 'calendar month pick a day date', () => openCalendar()],
  ['Sleep', 'Body', 'sleep', 'sleep bed wake bedtime last night hours log', toSpot('body', '.sleep-card')],
  ["Tonight's bedtime", 'Body', 'bed', 'bedtime tonight plan wind down', () => openSleepPlan(dateStr())],
  ['Usual wake-up times', 'Settings', 'clock', 'wake up alarm morning usual times', () => openWakeTimes()],
  ['Sleep goal', 'Settings · Your setup', 'sleep', 'sleep goal hours need', toSpot('me', '[data-change="sleepGoal"]')],
  ["Today's training", 'Body', 'train', 'training practice shoot-around shootaround weights workout lift rest day', toSpot('body', '.train-card')],
  ['Recovery', 'Body', 'heart', 'recovery hrv resting heart rate strain readiness whoop', toSpot('body', '.body-card')],
  ['Meds & vitamins', 'Body', 'meds', 'meds vitamins pills supplements took checked', toSpot('body', '.card.meds')],
  ['Edit meds & vitamins', 'Settings', 'meds', 'add change meds vitamins times morning night', () => openMeds()],
  ['Injuries', 'Body', 'hurt', 'injury injuries hurt pain sore ache body', toSpot('body', '.inj-card')],
  ['Log where it hurts', 'Body', 'hurt', 'log injury pain sore', () => openInjury(null)],
  ['Phone brick', 'Body', 'brick', 'brick phone screen time focus', toSpot('body', '.brick-card')],
  ['How you feel', 'Body', 'feel', 'feel feeling off mood energy dizzy tired shaky', toSpot('body', '.card.feel')],
  ['Feeling-off log', 'Body', 'feel', 'feeling off history check-ins', () => openFeelHistory()],
  ['Digestion', 'Body', 'gut', 'digestion stomach gut bloated cramps celiac', toSpot('body', '.card.gut')],
  ['Stomach logs', 'Body', 'gut', 'stomach logs history gut', () => openGutHistory()],
  ['Journal', 'Body', 'journal', 'journal notes diary write talk photos', toSpot('body', '.journal-card')],
  ['Body weight', profile()?.showWeight ? 'Body' : 'Settings · Your setup', 'scale', 'weight scale lbs pounds', () => profile()?.showWeight ? openWeight() : spotlight('me', '[data-k="showWeight"]')],
  ['Period tracking', 'Settings · Your setup', 'flower', 'period cycle menstrual flow', toSpot('me', '[data-k="showPeriod"]')],
  ['Apple Health', 'Body', 'heart', 'apple health import steps sync shortcut', () => openHealthGuide()],
  ['Calorie trends', 'Trends', 'chart', 'calories average intake trend month week days on target', toSpot('trends', '#trCal')],
  ['Intake vs. burned', 'Trends', 'chart', 'burned calories out net difference active energy', toSpot('trends', '#trBurn')],
  ['Protein trend', 'Trends', 'chart', 'protein trend average', toSpot('trends', { head: 'Protein' })],
  ['Macro split', 'Trends', 'chart', 'average macro split carbs fat protein percent', toSpot('trends', { head: 'Average macro split' })],
  ['Sleep trends', 'Trends', 'chart', 'sleep trend average hours', toSpot('trends', { head: 'Sleep' })],
  ['Sleep schedule', 'Trends', 'chart', 'sleep schedule bedtime wake times consistency', toSpot('trends', { head: 'Sleep schedule' })],
  ['Recovery trends', 'Trends', 'chart', 'recovery trend hrv', toSpot('trends', { head: 'Recovery' })],
  ['Strain', 'Trends', 'chart', 'strain trend', toSpot('trends', { head: 'Strain' })],
  ['Most-logged foods', 'Trends', 'chart', 'most logged foods favorites top', toSpot('trends', { head: 'Most-logged foods' })],
  ['What helps you recover', 'Trends', 'chart', 'what helps recover stomach safe foods', toSpot('trends', { head: 'What helps you recover' })],
  ['What flares it up', 'Trends', 'chart', 'flares triggers stomach injuries patterns', toSpot('trends', { head: 'What flares it up' })],
  ['Phone brick trends', 'Trends', 'chart', 'brick trend screen time', toSpot('trends', { head: 'Phone brick' })],
  ['Feeling-off patterns', 'Trends', 'chart', 'feeling off patterns trend', toSpot('trends', { head: 'Feeling off' })],
  ['Digestion patterns', 'Trends', 'chart', 'digestion patterns stomach trend', toSpot('trends', { head: 'Digestion patterns' })],
  ...(periodOn() ? [['Cycle', 'Trends', 'flower', 'cycle period trend', toSpot('trends', { head: 'Cycle' })]] : []),
  ['Customize', 'Settings', 'palette', 'customize theme style look', () => openCustomize()],
  ['Dark mode', 'Customize', 'sleep', 'dark mode light mode match phone appearance theme night', () => openCustomize()],
  ['Style', 'Customize', 'palette', 'style courtside arena jersey plain look', czJump('theme', 'Style')],
  ['Colors', 'Customize', 'palette', 'colors theme color', czJump('theme', 'Colors')],
  ['Accent color', 'Customize', 'palette', 'accent color purple blue button color', czJump('theme', 'Accent')],
  ['Background', 'Customize', 'palette', 'background color dark light own', czJump('theme', 'Background')],
  ['Text size', 'Customize', 'palette', 'text size font bigger larger smaller zoom', czJump('theme', 'Text size')],
  ['Corners', 'Customize', 'palette', 'corners round sharp soft', czJump('theme', 'Corners')],
  ['Icon colors', 'Customize', 'palette', 'icon colors category colors', () => openCustomize('colors')],
  ['Home screen layout', 'Customize', 'grip', 'layout order rearrange home screen cards tabs quick log buttons', () => openCustomize('layout')],
  ['Notifications', 'Settings', 'bell', 'notifications reminders alerts push turn on', toSpot('me', '.notify-card')],
  ...NOTIFS.filter(n => n[0] !== 'n_period' || periodOn()).map(([k, l, d]) => [sPlain(l), 'Settings · Notifications', 'bell', 'reminder notification ' + d, toSpot('me', [`[data-k="${k}"]`, '.notify-card'])]),
  ['Daily goals', 'Settings', 'target', 'daily goals calories protein water', toSpot('me', { head: 'Daily goals' })],
  ['Your name', 'Settings', 'pencil', 'name profile', toSpot('me', '.card.profile')],
  ['Download backup', 'Settings', 'download', 'backup export save data download', toSpot('me', '[data-act="backup"]')],
  ['Restore from backup', 'Settings', 'refresh', 'restore import backup', toSpot('me', '[data-change="restore"]')],
  ['Save a summary to Photos', 'Settings', 'download', 'summary image share photos instagram', () => openShareImage()],
  ['Health report', 'For your dietitian or trainer', 'doc', 'report pdf dietitian trainer doctor export', () => exportReport()],
  ...(sync.enabled && sync.currentUser() ? [['Sign out', 'Settings · Account', 'lock', 'sign out log out account', toSpot('me', '[data-act="signOut"]')]] : []),
  ["What's new", 'Settings', 'spark', 'whats new updates changes version', () => showUpdate(true)],
  ['Show me around', 'Settings', 'target', 'tour help how to guide walkthrough', () => startTour()],
  ['Ask Pulse', 'Top right', 'askp', 'ask question ai help chat', () => openAsk()],
];
const S_GROUPS = [['day', 'Go to'], ['spots', 'In the app'], ['plan', 'Plan'], ['foods', 'Foods & recipes'], ['log', 'Food log'], ['body', 'Body & journal']];
// Text she can search, already lowercased and spaced, so typing only has to score it.
const sPrep = s => ' ' + sNorm(s).replace(/[^a-z0-9'%]+/g, ' ') + ' ';
function sHit(t, ws) {
  let s = 0;
  for (const w of ws) {
    const i = t.indexOf(' ' + w);
    if (i >= 0) s += t.startsWith(w + ' ', i + 1) ? 3 : 2;
    else if (w.length > 3 && t.includes(w)) s += 1;
    else return 0;
  }
  return s;
}
// Everything search can find, built once each time Search opens.
function searchIndex() {
  const items = [], t = dateStr();
  // how: 'spot' = the title counts double, 'title' = only the title counts, 'fav' = a favorite gets a nudge up
  const put = (g, title, all, r, how) => items.push({ g, t: sPrep(title), x: all == null ? null : sPrep(all), how, r });
  const snip = (txt, w) => { const s = String(txt), i = Math.max(0, s.toLowerCase().indexOf(w)); return (i > 30 ? '…' : '') + s.slice(Math.max(0, i - 30), i + 70).trim() + (s.length > i + 70 ? '…' : ''); };
  const when = date => date >= t ? 1e9 - parseDate(date) / 864e5 : parseDate(date) / 864e5; // soonest upcoming first, then most recent
  SEARCH_SPOTS().forEach(([title, where, ic, more, goTo]) => put('spots', title, `${title} ${where} ${more}`, { ic, t: title, sub: where, go: goTo }, 'spot'));
  GAMES.forEach(x => put('plan', '', `game ${x.home ? 'home vs' : 'away at'} ${x.opp} ${x.venue || ''} ${x.where || ''}`, {
    ic: 'ball', t: `${vsAt(x)} ${x.opp}`, sub: [sDay(x.date), x.result || (x.time ? gameTime(x, true) : ''), x.venue || x.where].filter(Boolean).join(' · '), rank: when(x.date),
    go: () => x.result ? openGames() : spotlight('today', ['.game-banner', '.win-card'], { date: x.date }) }));
  const lo = addDays(t, -90), hi = addDays(t, 180), seen = new Set();
  const own = db.list('events'), gone = new Set(own.map(e => e.replaces).filter(Boolean));
  [...own.filter(e => !e.deleted), ...calLinks().flatMap(l => (calCache(l.id)?.events || []).filter(e => !gone.has(e.id)).map(e => ({ ...e, cal: l.name })))]
    .filter(e => e.date >= lo && e.date <= hi && !seen.has(e.id + e.date) && seen.add(e.id + e.date))
    .forEach(e => put('plan', '', `${e.title} ${e.where || ''} ${e.cal || ''}`, {
      ic: 'calendar', t: sPlain(e.title) || 'Event', sub: [sDay(e.date), e.start ? fmtTime(e.start) : 'All day', e.where].filter(Boolean).join(' · '), rank: when(e.date), go: () => openEvent(e.id, e.date) }));
  db.list('todos').forEach(x => put('plan', '', `to-do todo ${x.title} ${x.cls || ''}`, {
    ic: 'todo', t: x.title, sub: [x.done ? 'Done' : '', x.cls, x.due ? sDay(x.due) : ''].filter(Boolean).join(' · '), rank: x.due ? when(x.due) : 0, go: () => openTodo(x.id, x.due) }));
  const log = (kind, obj) => () => openAmount({ item: itemFor(kind, obj), meal: defaultMeal(), date: dateStr(), onAdded: () => go('today') });
  db.list('foods').forEach(f => put('foods', '', `${f.name} ${f.brand || ''}`, { ic: 'food', t: f.name, sub: `${f.brand ? f.brand + ' · ' : ''}${fmt(num(f.cal))} cal / ${fmt(num(f.servingG))} g`, go: () => openFoodDetail(f.id), log: log('food', f) }, f.fav ? 'fav' : ''));
  db.list('recipes').forEach(r => put('foods', '', `recipe ${r.name}`, { ic: 'utensils', t: r.name, sub: `Recipe${r.ingredients?.length ? ` · ${plural(r.ingredients.length, 'ingredient')}` : ''}`, go: () => openRecipeDetail(r.id), log: log('recipe', r) }));
  activePreps().forEach(p => { const it = prepItem(p); put('foods', '', `meal prep ${it.name}`, { ic: 'bowl', t: it.name, sub: `Meal prep · ${fmt(p.left)} left`, go: () => openPrep({ prep: p }) }); });
  // Food log: one row per food, from her latest time logging it
  const byName = {};
  db.list('entries').forEach(e => { if (!e.name) return; const k = sNorm(e.name).trim(), b = byName[k] ||= { e, n: 0 }; b.n++; if ((e.date + (e.time || '')) > (b.e.date + (b.e.time || ''))) b.e = e; });
  Object.values(byName).forEach(({ e, n }) => put('log', '', e.name, {
    ic: e.macros?.caf && !e.macros?.p ? 'bolt' : 'food', t: e.name, rank: parseDate(e.date) / 864e5,
    sub: [sDay(e.date), mealById(e.meal).name, e.macros?.cal ? `${fmt(Math.round(e.macros.cal))} cal` : '', n > 1 ? `logged ${n} times` : ''].filter(Boolean).join(' · '),
    go: () => spotlight('food', [`[data-act="editEntry"][data-id="${e.id}"]`, '.card.meal'], { date: e.date }) }));
  db.list('days').forEach(day => {
    if (day.notes) put('body', '', `journal ${day.notes}`, { ic: 'journal', t: `Journal · ${sDay(day.date)}`, notes: day.notes, rank: parseDate(day.date) / 864e5, go: () => openJournal(day.date) });
    actsOf(day).forEach(k => put('body', trainLabel(k), null, { ic: k === 'shoot' ? 'hoop' : k === 'rest' ? 'rest' : 'train', t: trainLabel(k), sub: `${sDay(day.date)} · Training`, rank: parseDate(day.date) / 864e5, go: () => spotlight('body', '.train-card', { date: day.date }) }, 'title'));
  });
  db.list('stomach').forEach(x => put('body', '', `stomach log gut ${[].concat(x.symptoms || [], x.context || []).join(' ')} ${x.where || ''} ${x.notes || ''}`, {
    ic: 'gut', t: [].concat(x.symptoms || []).join(', ') || 'Stomach log', sub: [sDay(x.date), x.time ? fmtTime(x.time) : '', 'Stomach log'].filter(Boolean).join(' · '), rank: parseDate(x.date) / 864e5, go: () => openGut({ ep: x }) }));
  db.list('feel').forEach(x => put('body', '', `feeling off ${[].concat(x.feelings || [], x.context || []).join(' ')} ${x.notes || ''}`, {
    ic: 'feel', t: [].concat(x.feelings || []).join(', ') || 'Feeling off', sub: [sDay(x.date), x.time ? fmtTime(x.time) : '', 'Feeling off'].filter(Boolean).join(' · '), rank: parseDate(x.date) / 864e5, go: () => openFeel({ log: x }) }));
  db.list('injuries').forEach(x => put('body', '', `injury hurt ${spotName(x)} ${x.kind || ''} ${x.notes || ''}`, {
    ic: 'hurt', t: `${spotName(x)[0].toUpperCase()}${spotName(x).slice(1)} · ${String(x.kind || 'pain').toLowerCase()}`, sub: [sDay(x.date), x.pain ? `${x.pain}/10` : '', 'Injury'].filter(Boolean).join(' · '), rank: parseDate(x.date) / 864e5, go: () => openInjury(x.id) }));
  medList().forEach(m => put('body', '', `meds vitamin ${m.name}`, { ic: 'meds', t: m.name, sub: 'Meds & vitamins', go: () => openMeds() }));
  return { items, snip };
}
function searchAll(q, idx = searchIndex()) {
  const ws = sWords(q), g = {};
  if (!ws.length) return g;
  const d = sDate(q);
  if (d) g.day = [{ ic: 'calendar', t: sDay(d), sub: sDaySub(d), score: 99, go: () => { closeAllSheets(); ui.date = d; go('today'); window.scrollTo(0, 0); } }];
  for (const it of idx.items) {
    let s;
    if (it.how === 'spot') s = Math.max(sHit(it.t, ws) * 2, sHit(it.x, ws));
    else if (it.how === 'title') s = sHit(it.t, ws);
    else { s = sHit(it.x, ws); if (s && it.how === 'fav') s += 1; }
    if (!s) continue;
    const r = it.r.notes ? { ...it.r, sub: idx.snip(it.r.notes, ws[0]) } : it.r;
    (g[it.g] ||= []).push({ ...r, score: s });
  }
  for (const k in g) g[k].sort((a, b) => b.score - a.score || (b.rank || 0) - (a.rank || 0));
  return g;
}
const recentSearches = () => { try { return JSON.parse(localStorage.getItem('pulseSearch') || '[]'); } catch { return []; } };
function openSearch(q0 = '') {
  let q = q0, more = {}, rows = [], shown = new Set(), first = true, raf = 0, idx = null;
  // Built after the sheet has slid up, or on the first letter, whichever comes first.
  const index = () => idx ||= searchIndex();
  setTimeout(index, 360);
  const s = openSheet({ title: 'Search', full: true,
    body: `<div class="srch-top"><label class="srch-box">${icon('search')}<input id="sq" type="search" placeholder="Search Pulse" aria-label="Search Pulse" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" value="${esc(q)}"><button type="button" class="srch-clr" data-x="clr" aria-label="Clear" hidden>${icon('x')}</button></label></div><div id="sr" aria-live="polite"></div>` });
  s.$('.sheet').classList.add('search-sheet');
  const inp = s.$('#sq'), box = s.$('#sr');
  const remember = () => { const v = q.trim(); if (v.length < 2) return; try { localStorage.setItem('pulseSearch', JSON.stringify([v, ...recentSearches().filter(x => sNorm(x) !== sNorm(v))].slice(0, 6))); } catch {} };
  const chips = (list, from = 0) => `<div class="chips">${list.map((x, i) => `<button class="chip" data-q="${esc(x)}" style="--i:${from + i}">${esc(x)}</button>`).join('')}</div>`;
  // Rows that weren't on screen a moment ago rise in, one after another; the rest stay put.
  let fresh = 0, now = new Set();
  const row = (r, ws) => {
    const i = rows.push(r) - 1, key = r.t + '|' + (r.sub || ''), isNew = !shown.has(key);
    now.add(key);
    return `<div class="sr-row${isNew ? ' sr-new' : ''}"${isNew ? ` style="--i:${Math.min(fresh++, 9)}"` : ''}><button class="sr" data-r="${i}"><span class="sr-ic">${icon(r.ic)}</span><span class="grow"><span class="sr-t">${sMark(r.t, ws)}</span>${r.sub ? `<span class="sr-s">${esc(r.sub)}</span>` : ''}</span></button>${r.log ? `<button class="btn soft sr-log" data-log="${i}">Log</button>` : ''}</div>`;
  };
  const draw = () => {
    rows = []; fresh = 0; now = new Set();
    s.$('[data-x="clr"]').hidden = !q;
    box.classList.toggle('sr-first', first); first = false;
    const ws = sWords(q);
    if (!ws.length) {
      const rec = recentSearches();
      box.innerHTML = `${rec.length ? `<h4 class="sec">Recent</h4>${chips(rec)}` : ''}<h4 class="sec">Try</h4>${chips(['Protein goal', 'Next game', 'Yesterday', 'Stomach logs', 'Dark mode', 'Link calendar', 'Text size', 'Chicken'], rec.length)}`;
      shown = now;
      return;
    }
    const g = searchAll(q, index()), order = S_GROUPS.filter(([k]) => g[k]?.length).sort((a, b) => (a[0] === 'day' ? -1 : b[0] === 'day' ? 1 : g[b[0]][0].score - g[a[0]][0].score));
    const tail = [{ ic: 'askp', t: `Ask Pulse "${q.trim()}"`, sub: 'Answers from your logs', go: () => openAsk(q.trim()) },
      { ic: 'search', t: `Look up "${q.trim()}" online`, sub: 'Nutrition for any food', go: () => openOnline({ q: q.trim(), onSaved: f => openFoodDetail(f.id) }) }];
    box.innerHTML = (order.length ? '' : `<p class="sr-none">Nothing in Pulse matches "${esc(q.trim())}" yet.</p>`) + order.map(([k, label]) => {
      const list = g[k], n = more[k] ? list.length : Math.min(list.length, k === 'spots' ? 5 : 4);
      return `<div class="sr-g"><h4 class="sec">${label}</h4><div class="sr-list">${list.slice(0, n).map(r => row(r, ws)).join('')}${list.length > n ? `<button class="sr-more" data-more="${k}">Show all ${list.length}</button>` : ''}</div></div>`;
    }).join('') + `<div class="sr-g sr-tail"><div class="sr-list">${tail.map(r => row(r, [])).join('')}</div></div>`;
    shown = now;
  };
  const pick = (r, how = 'go') => { remember(); s.close(); setTimeout(r[how], 0); };
  // One redraw per frame, however fast she types.
  inp.addEventListener('input', () => { q = inp.value; more = {}; if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); s.$('.sheet-body').scrollTop = 0; }); });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (rows[0] && q.trim()) pick(rows[0]); else inp.blur(); } });
  s.on('click', '[data-r]', el => pick(rows[+el.dataset.r]));
  s.on('click', '[data-log]', el => pick(rows[+el.dataset.log], 'log'));
  s.on('click', '[data-more]', el => { more[el.dataset.more] = 1; draw(); });
  s.on('click', '[data-x="clr"]', () => { inp.value = q = ''; draw(); inp.focus(); });
  s.on('click', '[data-q]', el => { inp.value = q = el.dataset.q; draw(); });
  // Scrolling the results puts the keyboard away.
  s.$('.sheet-body').addEventListener('touchmove', e => { if (e.target !== inp && document.activeElement === inp) inp.blur(); }, { passive: true });
  draw();
  s.focus('#sq');
}

// iOS 26-27 Home Screen apps can open shorter than the screen, with a bar iOS paints
// under the page that nothing can draw into (WebKit bug 301994). When that happens the
// home-indicator space is already outside the app, so nothing adds it again, and sheets
// end in their own color so the bar reads as part of them.
let gapProbe = null;
const gapH = () => {
  if (!gapProbe) { gapProbe = document.createElement('div'); gapProbe.setAttribute('aria-hidden', 'true'); gapProbe.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:100%;visibility:hidden;pointer-events:none'; document.body.appendChild(gapProbe); }
  return gapProbe.getBoundingClientRect().height;
};
function iosGap() {
  if (!isStandalone() || !/iPhone|iPad|iPod/.test(navigator.userAgent) || !matchMedia('(orientation: portrait)').matches) return 0;
  if (window.visualViewport && visualViewport.height < innerHeight - 80) return 0; // keyboard up
  const h = Math.min(innerHeight, gapH() || innerHeight, document.documentElement.clientHeight || innerHeight);
  return Math.max(0, Math.round(screen.height - h));
}
function fitGap() { const gap = iosGap(); document.documentElement.classList.toggle('ios-gap', gap > 16 && gap < 160); }
addEventListener('resize', fitGap);
addEventListener('pageshow', fitGap);
addEventListener('orientationchange', () => setTimeout(fitGap, 300));
document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(fitGap, 200); });
// Dev only: what the phone reports, to check the bar above.
function screenCheck() {
  const pr = document.createElement('div');
  pr.style.cssText = 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
  document.body.appendChild(pr);
  const cs = getComputedStyle(pr), out = `Screen ${screen.height} · app ${innerHeight}/${Math.round(gapH())} · iOS bar ${iosGap()}${document.documentElement.classList.contains('ios-gap') ? ' (fixed)' : ''} · safe area ${parseFloat(cs.paddingTop)}/${parseFloat(cs.paddingBottom)} · ${isStandalone() ? 'Home Screen app' : 'browser'}`;
  pr.remove();
  return out;
}

// ===== TODAY =====
function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function screenToday() {
  const d = ui.date, g = goals(), ents = dayEntries(d), t = sumMacros(ents.map(e => e.macros));
  const day = db.get('days', d) || {};
  const left = g.cal - t.cal;
  return `
  <header class="top today-top">
    ${meBtn()}
    ${askPill()}
    <div class="hello">${greeting()}, ${esc(firstName())}</div>
    ${dateNav(d)}
  </header>
  ${`<section class="card hero" data-act="heroFlip" role="button" aria-label="Edit your goals"><span class="hero-edit" aria-hidden="true">${icon('pencil')}</span>
    <div class="hero-row">
      <div class="hero-ring ${t.cal >= g.cal * 0.9 ? 'hit' : ''}">${ring(t.cal, g.cal)}<div class="ring-center"><div class="big">${fmt(t.cal)}</div><div class="small">of ${fmt(g.cal)} cal</div></div>${t.cal >= g.cal * 0.9 ? '<span class="hero-check">✓</span>' : ''}</div>
      <div class="hero-side">
        <div class="kv"><span>Goal</span><b>${fmt(g.cal)}</b></div>
        <div class="kv"><span>${left > 0 ? 'To go' : 'Goal'}</span><b>${left > 0 ? fmt(left) : 'Hit ✓'}</b></div>
        ${day.burned ? `<div class="kv"><span>Burned</span><b>${fmt(day.burned)}</b></div>` : ''}
        ${tracks('fiber') ? `<div class="kv"><span>Fiber</span><b>${fmt(t.fiber)}<small>/${fmt(g.fiber)}g</small></b></div>` : ''}
      </div>
    </div>
    <div class="mbs">${macroBar('Protein', 'p', t.p, g.p)}${tracks('c') ? macroBar('Carbs', 'c', t.c, g.c) : ''}${tracks('f') ? macroBar('Fat', 'f', t.f, g.f) : ''}</div>
  </section>`}
  ${todayOrder().map(k => ({ rings: () => goalRings(d, day, t, g), fuel: () => fuelCard(d, day, t, g, ents), win: () => winCard(d), game: () => gameBanner(d),
    nextup: () => nextUpCard(d), quick: () => quickRow(d), week: () => weekCard(d) })[k]?.() || '').join('')}
  <div class="spacer"></div>`;
}
// Every kind of log, in Today's grid and in the + menu.
const QUICK = [['food', 'food', 'Food', '🍽️'], ['water', 'water', 'Water', '💧'], ['caf', 'bolt', 'Caffeine', '⚡'], ['sleep', 'sleep', 'Sleep', '😴'],
  ['meds', 'meds', 'Meds', '💊'], ['train', 'train', 'Training', '🏀'], ['brick', 'brick', 'Brick', ''], ['hurt', 'hurt', 'Hurt', '🩹'],
  ['gut', 'gut', 'Stomach', '🤢'], ['feel', 'feel', 'Feeling off', '😵‍💫'], ['journal', 'journal', 'Journal', '📓'], ['todo', 'todo', 'To-do', '✅']];
const orderOf = (all, order, hidden = []) => [...(order || []).filter(k => all.includes(k)), ...all.filter(k => !(order || []).includes(k))].filter(k => !hidden.includes(k));
const todayOrder = () => NEWLOOK ? orderOf(TODAY_CARDS.map(c => c[0]), custom().todayOrder, custom().todayHidden) : TODAY_CARDS.map(c => c[0]);
const quickList = () => NEWLOOK ? orderOf(QUICK.map(q => q[0]), custom().quickOrder, custom().quickHidden).map(k => QUICK.find(q => q[0] === k)) : QUICK;
function quickRow(d) {
  const q = (k, ico, label, cls = '') => `<button data-act="qgo" data-k="${k}" class="${cls}"><span>${ico}</span>${label}</button>`;
  return `<section class="quick">
${quickList().map(([k, ic, label, e]) => q(k, ic === 'brick' ? brickIc() : NEWLOOK ? icon(ic) : e, label)).join('')}
  </section>
`;
}
// Each quick button goes to the tab where that log lives, shows the spot, then opens it.
function quickGo(k) {
  const t = ui.date || dateStr();
  const to = (tab, sel, then) => {
    if (tab === 'food') ui.foodView = 'log';
    if (tab === 'plan') ui.planWeek = 0;
    ui.date = t; go(tab);
    setTimeout(() => {
      const el = document.querySelector(sel);
      if (el) { window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 90, behavior: smoothScroll() }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
      if (then) setTimeout(then, 450);
    }, 30);
  };
  ({
    food: () => to('food', '.card.meal', () => acts.add({})),
    water: () => to('food', '.card.water', openWater),
    caf: () => to('food', '.caf-card', () => openCaf()),
    sleep: () => to('body', '.sleep-card', () => openBody(t)),
    meds: () => to('body', '.card.meds'),
    train: () => to('body', '.train-card'),
    brick: () => to('body', '.brick-card', () => openBrickLog(t)),
    hurt: () => to('body', '.inj-card', () => openInjury(null)),
    gut: () => to('body', '.card.gut', () => openGut({ date: t })),
    feel: () => to('body', '.card.feel', () => openFeel({ date: t })),
    journal: () => to('body', '.journal-card', () => openJournal(t)),
    todo: () => to('plan', '.pday.today', () => openTodo(null, dateStr())),
  })[k]?.();
}
// Today's short look at what's next; the full week lives in Plan.
function nextUpCard(d) {
  if (d !== dateStr()) return '';
  const now = timeStr(), evs = eventsOn(d).filter(e => !e.game && (!e.start || (e.end || e.start) >= now)).slice(0, 3), soon = todosSoon().slice(0, 3);
  if (!evs.length && !soon.length) return `<button class="card nextup-empty" data-act="tab" data-tab="plan"><span>📅</span><span class="grow">Nothing else on today</span><span class="link">Planner ›</span></button>`;
  return `<section class="card nextup"><div class="card-head"><h3>${lab('📅', 'calendar')}Up next</h3><button class="link" data-act="tab" data-tab="plan">Planner ›</button></div>
    ${evs.map(e => `<button class="ev" data-act="eventEdit" data-id="${esc(e.id)}"><span class="ev-t">${evTime(e)}</span>${evIc(e)}<span class="grow">${esc(e.title)}${e.where ? `<span class="muted tiny"> · ${esc(e.where)}</span>` : ''}</span></button>`).join('')}
    ${soon.length ? `<div class="due-head">Due soon</div>${soon.map(todoRow).join('')}` : ''}
  </section>`;
}

// ===== FOOD =====
function screenFood() {
  const d = ui.date, g = goals(), ents = dayEntries(d), day = db.get('days', d) || {}, v = ui.foodView || 'log';
  const seg = `<div class="seg food-seg">${[['log', 'Log'], ['foods', 'My foods'], ['recipes', 'Recipes']].map(([k, l]) => `<button class="${v === k ? 'on' : ''}" data-act="foodView" data-v="${k}">${l}</button>`).join('')}</div>`;
  const bare = html => html.replace(/^\s*<header[\s\S]*?<\/header>/, '');
  if (v === 'foods') return `${header('Food', `${db.list('foods').length} saved`)}<div class="pad">${seg}</div>${bare(screenFoods())}`;
  if (v === 'recipes') return `${header('Food', 'Recipes & meal prep')}<div class="pad">${seg}</div>${bare(screenRecipes())}`;
  return `${dayTop('Food', d, seg)}
  ${gfPrompt()}
  ${prepCard()}
  ${MEALS.map(m => mealCard(m, ents.filter(e => e.meal === m.id), d)).join('')}
  ${waterCard(day, g)}
  ${cafCard(d)}
  <div class="spacer"></div>`;
}

// ===== BODY =====
function screenBody() {
  const d = ui.date, day = db.get('days', d) || {};
  return `${dayTop('Body', d)}
  ${readinessCard(d)}
  ${sleepCard(d, day)}
  ${activityRow(d, day)}
  ${bodyCard(day)}
  ${medsCard(d, day)}
  ${injuryRow(d)}
  ${brickRow(d)}
  ${feelCard(d)}
  ${gutCard(d)}
  ${profile()?.showWeight ? weightCard(Array.from({ length: 30 }, (_, i) => addDays(d, i - 29)), Array.from({ length: 30 }, (_, i) => { const x = parseDate(addDays(d, i - 29)); return `${x.getMonth() + 1}/${x.getDate()}`; })) : ''}
  ${periodRow(d, day)}
  ${journalCard(day)}
  <div class="spacer"></div>`;
}

// ===== PLAN =====
// Like her paper planner: the whole week at once, Monday to Sunday.
const weekStartOf = d => addDays(d, -((parseDate(d).getDay() + 6) % 7));
const shortDate = d => parseDate(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
function screenPlan() {
  const t = dateStr(), ws = addDays(weekStartOf(t), (ui.planWeek || 0) * 7), days = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const over = db.list('todos').filter(x => !x.done && x.due && x.due < t).sort((a, b) => a.due.localeCompare(b.due));
  const open = days.flatMap(d => todosDue(d)).filter(x => !x.done).length;
  return `${header('Plan', open ? `${open} to-do${open === 1 ? '' : 's'} this week` : 'All caught up this week ✓', `<button class="top-btn" data-act="calendar">${icon('calendar')} Month</button>`)}
  <div class="pad">
    <div class="wk-nav"><button class="icon-btn" data-act="planWeek" data-n="-1" aria-label="Last week">‹</button>
      <button class="wk-label" data-act="planWeek" data-n="0">${ui.planWeek ? `${shortDate(ws)} – ${shortDate(days[6])}` : 'This week'}</button>
      <button class="icon-btn" data-act="planWeek" data-n="1" aria-label="Next week">›</button></div>
    ${over.length && !ui.planWeek ? `<section class="card overdue"><div class="due-head">Overdue</div>${over.map(todoRow).join('')}</section>` : ''}
    ${planHero(days)}
    ${days.map(planDay).join('')}
    <div class="btn-row mt"><button class="btn soft grow" data-act="eventEdit">＋ Event</button><button class="btn primary grow" data-act="todoEdit">＋ To-do</button></div>
    <div class="btn-col mt"><button class="btn soft cal-link-btn" data-act="calLinks">🔗 ${calLinks().length ? `Linked calendars (${calLinks().length})` : 'Link team or school calendar'}</button><button class="btn soft" data-act="games">🏀 Games</button></div>
  </div>
  <div class="spacer"></div>`;
}
// What kind of event it is, for its color and icon.
function evKind(e) {
  if (e.game) return ['game', 'ball'];
  const t = (e.title || '').toLowerCase();
  if (/practice|shoot/.test(t)) return ['train', 'ball'];
  if (/lift|weights|workout|conditioning/.test(t)) return ['train', 'train'];
  if (/film/.test(t)) return ['film', 'chart'];
  if (/class|lecture|lab|exam|quiz|study|[a-z]{2,4} ?\d{3}/.test(t)) return ['class', 'journal'];
  if (/travel|flight|bus|depart/.test(t)) return ['travel', 'steps'];
  if (/treat|rehab|ice|trainer|physio/.test(t)) return ['care', 'hurt'];
  return ['other', 'calendar'];
}
const evIc = e => { const [k, ic] = evKind(e), sw = NEWLOOK && evSwatch(e); return `<span class="ev-ic k-${k}"${sw ? ` style="color:${swCat(sw)}"` : ''}>${icon(ic)}</span>`; };
// The week at a glance: a ring for to-dos done, plus what's on the schedule.
function planHero(days) {
  const tds = days.flatMap(d => todosDue(d)), done = tds.filter(x => x.done).length, all = tds.length;
  const kinds = {}; days.forEach(d => eventsOn(d).forEach(e => { const k = evKind(e)[0]; kinds[k] = (kinds[k] || 0) + 1; }));
  const C = 2 * Math.PI * 30, pct = all ? done / all : 0;
  const label = { train: ['Training', 'Training'], class: ['Class', 'Classes'], game: ['Game', 'Games'], film: ['Film', 'Film'], travel: ['Travel', 'Travel'], care: ['Treatment', 'Treatments'], other: ['Event', 'Events'] };
  const head = !all ? 'Nothing due this week' : done === all ? rotateDaily('plan-clear', ['Week cleared ✓', 'All caught up ✓', 'Everything checked off', 'Nothing left this week']) : `${all - done} to go this week`;
  return `<section class="card plan-hero">
    <div class="ph-ring"><svg viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="30" class="ring-bg"/><circle cx="36" cy="36" r="30" class="ring-fg ${all && done === all ? 'done' : ''}" style="--c:${C}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct)}" transform="rotate(-90 36 36)"/></svg>
      <div class="ph-n"><b class="rp-n">${done}</b><span>of ${all}</span></div></div>
    <div class="grow"><div class="ph-t">${head}</div><div class="ph-chips">${Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `<span class="ph-chip k-${k}">${v} ${label[k][v === 1 ? 0 : 1]}</span>`).join('')}</div></div>
  </section>`;
}
function planDay(d) {
  const t = dateStr(), evs = eventsOn(d), tds = todosDue(d), x = parseDate(d), allDone = tds.length && tds.every(z => z.done);
  return `<section class="card pday ${d === t ? 'today' : ''} ${d < t ? 'past' : ''}">
    <button class="pday-h" data-act="planDay" data-d="${d}"><span class="pday-dow">${x.toLocaleDateString('en-US', { weekday: 'short' })}</span><span class="pday-n">${x.getDate()}</span>
      ${d === t ? '<span class="pday-tag">Today</span>' : ''}${allDone ? '<span class="pday-done">✓ All done</span>' : ''}<span class="grow"></span><span class="chev">›</span></button>
    ${evs.map(e => `<button class="ev ${e.game ? 'game' : ''}" data-act="${e.game ? 'games' : 'eventEdit'}" data-id="${esc(e.id)}"><span class="ev-t">${e.start ? fmtTime(e.start) : 'All day'}</span>${evIc(e)}<span class="grow">${esc(e.title)}${e.where ? `<span class="muted tiny"> · ${esc(e.where)}</span>` : ''}</span></button>`).join('')}
    ${tds.map(todoRow).join('')}
    ${!evs.length && !tds.length ? '<p class="muted small pday-free">Free</p>' : ''}
  </section>`;
}
// Tap a day (in Plan or the month calendar): everything on it, then "Go to day".
function openDay(d) {
  const s = openSheet({ title: `${parseDate(d).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}`, body: '<div id="dy"></div>',
    footer: `<button class="btn soft" data-x="td">＋ To-do</button><button class="btn soft" data-x="ev">＋ Event</button><button class="btn primary grow" data-x="go">Go to day ›</button>` });
  const draw = () => {
    const evs = eventsOn(d), tds = todosDue(d), ents = dayEntries(d), tot = sumMacros(ents.map(e => e.macros)), day = db.get('days', d) || {};
    const logged = [ents.length ? `${fmt(tot.cal)} cal · ${fmt(tot.p)}g protein` : '', day.water ? `${fmt(day.water)} oz water` : '', day.sleepMin != null ? `slept ${fmtSleep(day.sleepMin)}` : '', actsOf(day).length ? actsOf(day).join(', ') : ''].filter(Boolean);
    s.$('#dy').innerHTML = `<div class="due-head">Schedule</div>${evs.length ? evs.map(e => `<button class="ev ${e.game ? 'game' : ''}" data-act="${e.game ? 'games' : 'eventEdit'}" data-id="${esc(e.id)}"><span class="ev-t">${evTime(e)}</span>${evIc(e)}<span class="grow">${esc(e.title)}${e.where ? `<span class="muted tiny"> · ${esc(e.where)}</span>` : ''}</span></button>`).join('') : '<p class="muted small">Nothing scheduled.</p>'}
      <div class="due-head">Due</div>${tds.length ? tds.map(todoRow).join('') : '<p class="muted small">Nothing due.</p>'}
      ${logged.length ? `<div class="due-head">Logged</div><p class="small">${logged.map(esc).join(' · ')}</p>` : ''}`;
  };
  live.add(draw);
  s.onClose = () => live.delete(draw);
  // Rows here are the same as in Plan (data-act), so pass their taps along.
  s.on('click', '[data-act]', el => acts[el.dataset.act]?.(el.dataset, el));
  s.on('click', '[data-x="td"]', () => openTodo(null, d));
  s.on('click', '[data-x="ev"]', () => openEvent(null, d));
  s.on('click', '[data-x="go"]', () => { while (sheets.length) sheets[sheets.length - 1].close(); ui.date = d; go('today'); });
  draw();
}
// Open sheets that show live data redraw when anything changes.
const live = new Set();
db.onChange(() => live.forEach(f => f()));

// ---------- caffeine log ----------
function cafCard(d) {
  const list = dayEntries(d).filter(hasCaf), total = list.reduce((s, e) => s + cafOf(e), 0);
  return `<section class="card caf-card"><div class="card-head"><h3>${lab('⚡', 'bolt')}Caffeine</h3><span class="muted">${total ? `<b class="tx">${fmt(total)}</b> of ${fmt(cafMax())} mg` : ''}</span></div>
    ${list.length ? list.map(e => `<button class="ev" data-act="editEntry" data-id="${e.id}"><span class="ev-t">${e.time ? fmtTime(e.time) : ''}</span><span class="grow">${esc(e.name)}</span><span class="muted small">${cafOf(e) ? fmt(cafOf(e)) + ' mg' : ''}</span></button>`).join('') : '<p class="muted small">None logged.</p>'}
    <button class="btn soft full mt" data-act="cafLog">⚡ Log caffeine</button></section>`;
}
const CAF_IDEAS = [['Celsius', 200, 10], ['Starbucks Refresher (grande)', 45, 90], ['Energy drink', 160, 0], ['Pre-workout', 150, 0], ['Iced tea', 30, 0], ['Soda', 35, 140]];
// Recent caffeine drinks re-log in one tap; anything else is a name and mg.
function openCaf(date = ui.date) {
  const seen = new Map();
  db.list('entries').filter(e => cafOf(e) > 0).sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || ''))).forEach(e => { if (!seen.has(e.name)) seen.set(e.name, e); });
  const recent = [...seen.values()].slice(0, 6);
  const s = openSheet({
    title: '⚡ Caffeine',
    body: `${recent.length ? `<div class="due-head">Again</div><div class="caf-recent">${recent.map(e => `<button class="row" data-x="again" data-id="${e.id}"><div class="row-main"><div class="row-name">${esc(e.name)}</div><div class="row-sub">${fmt(cafOf(e))} mg · ${fmt(e.macros.cal)} cal</div></div><span class="row-plus">＋</span></button>`).join('')}</div>` : ''}
      <div class="due-head">Something else</div>
      <div class="chips">${CAF_IDEAS.map(([n, mg, cal]) => `<button class="chip sm" data-x="idea" data-n="${esc(n)}" data-mg="${mg}" data-cal="${cal}">${esc(n)}</button>`).join('')}</div>
      <div class="field mt"><label>What</label><input id="cn" placeholder="Drink name" autocomplete="off"></div>
      <div class="grid2"><div class="field"><label>Caffeine (mg)</label><input id="cm" inputmode="decimal" placeholder="0"></div>
      <div class="field"><label>Calories</label><input id="cc" inputmode="decimal" placeholder="0"></div></div>
      <p class="muted tiny">Ideas are typical amounts. Check the cup or label and change them if needed.</p>`,
    footer: `<button class="btn primary grow" data-x="save">Log it</button>`,
  });
  const meal = defaultMeal();
  s.on('click', '[data-x="again"]', el => {
    const src = db.get('entries', el.dataset.id);
    db.put('entries', { ...src, id: uid(), date, meal, time: date === dateStr() ? timeStr() : defaultTime(date, meal), pcs: src.pcs });
    s.close(); buzz(); toast(`${src.name} logged`, '', 'caf');
  });
  s.on('click', '[data-x="idea"]', el => { s.$('#cn').value = el.dataset.n; s.$('#cm').value = el.dataset.mg; s.$('#cc').value = el.dataset.cal; });
  s.on('click', '[data-x="save"]', () => {
    const caf = num(s.$('#cm').value), cal = num(s.$('#cc').value);
    if (!(caf > 0)) return toast('How much caffeine?', 'Add the mg first', 'need');
    db.put('entries', { id: uid(), date, kind: 'quick', time: date === dateStr() ? timeStr() : defaultTime(date, meal), name: s.$('#cn').value.trim() || 'Caffeine', grams: null, meal, macros: { cal, p: 0, c: 0, f: 0, fiber: 0, sugar: 0, sodium: 0, caf } });
    s.close(); buzz(); toast(`${fmt(caf)} mg logged`, '', 'caf');
  });
}

// ---------- goal rings ----------
// Four small rings that fill as she logs. Closing one gets a little celebration.
function ringsFor(d, day = db.get('days', d) || {}, t = sumMacros(dayEntries(d).map(e => e.macros)), g = goals()) {
  const need = sleepNeed(addDays(d, -1)).min, acts = actsOf(day), meds = medList();
  return [
    { k: 'protein', e: '🥩', l: 'Protein', v: t.p / (g.p || 1), s: `${fmt(t.p)}/${fmt(g.p)}g`, go: 'meal', win: () => rotate('win-p', ['Protein goal hit 💪', 'Protein done for today', 'That\'s your protein ✓', 'Protein goal, check', 'Hit your protein 💪', 'Protein: done']) },
    { k: 'water', e: '💧', l: 'Water', v: (day.water || 0) / (g.water || 1), s: `${fmt(day.water || 0)}/${fmt(g.water)}oz`, go: 'water', win: () => rotate('win-w', ['Water goal hit 💧', 'Fully hydrated today', 'That\'s your water ✓', 'Water goal, check', 'Hydration done 💧']) },
    { k: 'sleep', e: '😴', l: 'Sleep', v: day.sleepMin != null ? day.sleepMin / need : 0, s: day.sleepMin != null ? fmtSleep(day.sleepMin) : '–', go: 'sleep-card', win: () => rotate('win-s', ['Sleep goal hit 😴', 'Full night of sleep ✓', 'You got your sleep in', 'Rested up 😴', 'Sleep goal, check']) },
    meds.length ? { k: 'meds', e: '💊', l: 'Meds', v: meds.filter(m => day.meds?.[m.id]).length / meds.length, s: `${meds.filter(m => day.meds?.[m.id]).length}/${meds.length}`, go: 'meds', win: () => rotate('win-m', ['Meds all done ✅', 'Meds checked off', 'All meds taken ✓', 'Meds: done for today']) }
      : { k: 'train', e: '🏀', l: 'Training', v: acts.length ? 1 : 0, s: acts.length ? '✓' : '–', go: 'train-card', win: () => rotate('win-t', ['Training logged 🏀', 'Work put in today 🏀', 'Training: done', 'Logged the work ✓']) },
  ];
}
function miniRing(pct, cls) {
  const r = 22, c = 2 * Math.PI * r;
  return `<svg viewBox="0 0 52 52" class="mring"><circle cx="26" cy="26" r="${r}" class="mring-bg"/>
    <circle cx="26" cy="26" r="${r}" class="mring-fg ${cls}" style="--c:${c}" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.min(pct, 1))}" transform="rotate(-90 26 26)"/></svg>`;
}
const RING_IC = { protein: 'protein', water: 'water', sleep: 'sleep', meds: 'meds', train: 'train' };
function goalRings(d, day, t, g) {
  const rs = ringsFor(d, day, t, g), closed = rs.filter(r => r.v >= 1).length;
  return `<section class="card rings">
    ${rs.map(r => `<button class="gr ${r.v >= 1 ? 'done' : ''}" data-act="ringFlip" data-k="${r.k}" aria-label="${r.l} details"><div class="gr-ring">${miniRing(r.v, r.k)}<span>${r.v >= 1 ? '✓' : NEWLOOK ? icon(RING_IC[r.k] || 'todo') : r.e}</span></div><b>${r.l}</b><small>${r.s}</small></button>`).join('')}
    ${closed === rs.length ? `<div class="rings-all">🔥 All rings closed</div>` : ''}
    <div class="rings-hint">Tap a ring for details <span aria-hidden="true">›</span></div>
  </section>`;
}
// Remembers which rings were already closed so each one celebrates once a day.
function checkRings() {
  if (ui.date !== dateStr()) return;
  const d = ui.date, rs = ringsFor(d), now = rs.filter(r => r.v >= 1).map(r => r.k);
  ui.ringSeen ||= {};
  // Reaching the calorie goal gets its own moment, once a day.
  const fed = sumMacros(dayEntries(d).map(e => e.macros)).cal >= goals().cal * 0.9;
  if (fed && ui.fedSeen === false) setTimeout(() => celebrate(rotate('win-cal', ['Calorie goal hit ✓ Fueled', 'Fueled for today ✓', 'Calories: done', 'That\'s a fueled day', 'Goal reached. Well fueled'])), 50);
  ui.fedSeen = ui.fedDay === d ? (ui.fedSeen || fed) : fed;
  ui.fedDay = d;
  const before = ui.ringSeen[d];
  ui.ringSeen[d] = now;
  if (!before) return;
  const fresh = rs.filter(r => r.v >= 1 && !before.includes(r.k));
  if (!fresh.length) return;
  const all = now.length === rs.length;
  const msg = all ? rotate('win-all', ['🔥 All rings closed today', 'Every ring closed 🔥', 'Clean sweep today', 'All four rings, done', 'Full day. Every ring closed']) : fresh[0].win;
  celebrate(typeof msg === 'function' ? msg() : msg, all);
}
function celebrate(msg, big = false) {
  if (msg) toast(msg, '', 'win');
  buzz();
  confetti(big);
}
// Each piece is its own element with a precomputed path, played by the browser's
// animation engine. It stays smooth even while the app is busy drawing a screen.
function confetti(big) {
  if (calmMotion() || document.querySelector('.confetti')) return;
  const W = innerWidth, H = innerHeight, F = 114, cols = ['#7b5cd6', '#b9a4f5', '#ffd166', '#06d6a0', '#ef476f', '#ffffff'];
  const box = document.createElement('div');
  box.className = 'confetti'; box.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < (big ? 90 : 50); i++) {
    const p = document.createElement('i'), s = 5 + Math.random() * 5;
    p.style.cssText = `width:${s.toFixed(1)}px;height:${(s / 2).toFixed(1)}px;background:${cols[Math.random() * cols.length | 0]}`;
    box.appendChild(p);
  }
  document.body.appendChild(box);
  for (const p of box.children) {
    let x = W / 2 + (Math.random() - 0.5) * W * 0.3, y = H * 0.35, vx = (Math.random() - 0.5) * 14, vy = -Math.random() * 17 - 5, r = Math.random() * 6;
    const vr = (Math.random() - 0.5) * 0.4, flip = 0.12 + Math.random() * 0.18, kf = [];
    for (let f = 0; f <= F; f++) {
      if (f % 3 === 0 || f === F) kf.push({ offset: f / F, opacity: f > F * 0.8 ? +(1 - (f - F * 0.8) / (F * 0.2)).toFixed(2) : 1,
        transform: `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) rotate(${r.toFixed(2)}rad) scaleY(${Math.cos(f * flip).toFixed(2)})` });
      vy += 0.55; vx *= 0.985; x += vx; y += vy; r += vr;
    }
    p.animate(kf, { duration: F * 16.7, easing: 'linear', fill: 'forwards' });
  }
  setTimeout(() => box.remove(), F * 16.7 + 100);
}
// Game day: confetti the first time she opens the app that day (a fresh launch, or
// coming back to it after a while), never on pull-to-refresh. Not once the game is on.
function gameCheer(ms) {
  const g = gameOn(dateStr()), key = 'pulseCheer-' + (DEMO ? DEMO_KEY : 'me');
  if (!g || g.result || !g.time || dayMin(timeStr()) >= dayMin(g.time)) return;
  try { if (localStorage.getItem(key) === dateStr()) return; localStorage.setItem(key, dateStr()); } catch {}
  setTimeout(() => celebrate(`Game day 🏀 ${vsAt(g)} ${g.opp}`), ms);
}
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (hiddenAt && Date.now() - hiddenAt > 5 * 60e3 && appEl.classList.contains('ready')) gameCheer(400);
});
// A small tap of haptics: vibrate() on Android, and on iPhone (Safari 18+)
// toggling a hidden switch makes the phone tick.
function buzz() {
  try { navigator.vibrate?.([12, 40, 12]); } catch {}
  try {
    const l = document.createElement('label'), i = document.createElement('input');
    i.type = 'checkbox'; i.setAttribute('switch', ''); l.appendChild(i); l.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.appendChild(l); l.click(); l.remove();
  } catch {}
}

// ---------- game results ----------
// The push server watches the Pilots' feed; results fill in the schedule.
function applyResults(res) {
  Object.entries(res || {}).forEach(([d, r]) => { const g = GAMES.find(x => x.date === d); if (g) g.result = `${r.r} ${r.us}-${r.them}`; });
}
try { applyResults(JSON.parse(localStorage.getItem('pulseResults') || '{}')); } catch {}
async function refreshResults() {
  refreshSchedule();
  try {
    const res = await notify.fetchResults();
    if (!res) return;
    const before = JSON.stringify(GAMES.map(g => g.result));
    applyResults(res);
    try { localStorage.setItem('pulseResults', JSON.stringify(res)); } catch {}
    if (JSON.stringify(GAMES.map(g => g.result)) !== before) queueRender();
  } catch {}
}
// While a game is on and the app is open, look for the final every minute.
setInterval(() => {
  if (document.visibilityState !== 'visible') return;
  const t = dateStr(), g = [gameOn(t), gameOn(addDays(t, -1))].find(x => x && !x.result);
  const since = g ? Date.now() - toTs(g.date, g.time || '12:00') : null;
  if (since != null && since > -3 * 3600e3 && since < 6 * 3600e3) refreshResults();
}, 60e3);
const winSeen = () => { try { return JSON.parse(localStorage.getItem('pulseWinSeen') || '[]'); } catch { return []; } };
// A win on this day or the day before, until she closes it.
function recentWin(date) {
  return [gameOn(date), gameOn(addDays(date, -1))].find(g => g?.result?.startsWith('W') && !winSeen().includes(g.date));
}
const winPartied = () => { try { return JSON.parse(localStorage.getItem('pulseWinParty') || '[]'); } catch { return []; } };
const setWinPartied = d => { try { localStorage.setItem('pulseWinParty', JSON.stringify([...winPartied(), d])); } catch {} };
// Full-screen final score the first time she opens the app after a W.
// It waits its turn: the final can come in while a flip card, pop-up, story or the tour is open,
// so it shows once she closes that. `now` skips the wait (the preview button).
let winDue = null;
function winScreen(g, now) {
  if (document.querySelector('.winscreen')) return;
  if (document.querySelector('.splash') || (!now && (FLIP || sheets.length || document.querySelector('.tour, .try, .hi, .wrapped, .ob')))) return setTimeout(() => winScreen(g, now), 300);
  // Counted as seen only once it's really on screen, so closing the app early doesn't lose it.
  if (!now) { setWinPartied(g.date); winDue = null; }
  const [us, them] = (g.result.match(/(\d+)-(\d+)/) || []).slice(1);
  const el = document.createElement('div');
  el.className = 'winscreen';
  el.innerHTML = `<div class="ws-in">
    <div class="ws-k">Final</div>
    <div class="ws-board">
      <div class="ws-team"><img src="icons/icon-192.png" alt=""><b>Pilots</b><span class="ws-score win">${us || 'W'}</span></div>
      <div class="ws-dash">–</div>
      <div class="ws-team"><img src="${teamLogo(g)}" alt=""><b>${esc(g.opp)}</b><span class="ws-score">${them || ''}</span></div>
    </div>
    <div class="ws-t">Pilots win 🏆</div>
    <div class="ws-s">${g.home ? 'At home' : esc(g.where || '')} · ${parseDate(g.date).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}</div>
    <div class="ws-tap">Tap to close</div></div>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('on'));
  celebrate('', true);
  setTimeout(() => celebrate('', true), 900);
  const close = () => { el.classList.remove('on'); setTimeout(() => el.remove(), 350); };
  el.addEventListener('click', close);
  setTimeout(close, 7000);
}
function winCard(date) {
  const g = recentWin(date);
  if (!g) return '';
  if (winDue !== g.date && !winPartied().includes(g.date)) { winDue = g.date; setTimeout(() => winScreen(g), 400); }
  return `<section class="card win-card"><button class="pr-x" data-act="winDone" data-d="${g.date}" aria-label="Close">✕</button>
    <div class="win-big">🏆</div><div class="win-t">Pilots win!</div>
    <div class="win-s">${vsAt(g)} ${esc(g.opp)} · ${esc(g.result)}</div>
    <div class="muted small">Congrats, ${esc(firstName())} 🎉</div></section>`;
}

// ---------- games & training days ----------
// The Pilots post every tip-off in Pacific time. Turn each into her phone's own
// time zone, so a 6 PM PT game in Provo reads 7:00 PM once she's there.
const PT = 'America/Los_Angeles';
// Her phone's zone, read fresh each time: she may open the app in another state.
const here = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
function ptToLocal(date, time) {
  const [y, mo, d] = date.split('-').map(Number), [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: PT, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(guess)).map(x => [x.type, +x.value]));
  const at = new Date(guess - (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - guess));
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
}
// Schedule changes: the Pilots' feed (postponed or moved games) plus her own edits,
// laid over the schedule that shipped with the app. Edits always win.
const BASE_GAMES = GAMES.map(g => ({ ...g, key: g.date + '|' + g.opp }));
const sameTeam = (a, b) => { const n = x => x.toLowerCase().replace(/[^a-z]/g, ''); return n(a) === n(b) || n(a).startsWith(n(b)) || n(b).startsWith(n(a)); };
function applySchedule() {
  let feed = [];
  try { feed = JSON.parse(localStorage.getItem('pulseSchedule') || '[]'); } catch {}
  const edits = profile()?.gameEdits || {};
  const out = BASE_GAMES.map(b => {
    const g = { ...b, ptTime: b.time, postponed: false };
    const f = feed.filter(x => sameTeam(x.opp, b.opp) && x.home === b.home)
      .sort((x, y) => Math.abs(parseDate(x.date) - parseDate(b.date)) - Math.abs(parseDate(y.date) - parseDate(b.date)))[0];
    if (f) Object.assign(g, { date: f.date, ptTime: f.time || g.ptTime, postponed: f.postponed, note: f.note || '' });
    const e = edits[b.key];
    if (e) {
      if (e.date) g.date = e.date;
      if (e.postponed != null) g.postponed = e.postponed;
      if (e.venue != null) g.venue = e.venue;
    }
    // Her own time is typed in her phone's time; feed times are Pacific.
    g.time = e?.time || (g.ptTime ? ptToLocal(g.date, g.ptTime) : null);
    g.edited = !!e;
    return g;
  }).sort((a, b) => a.date.localeCompare(b.date));
  GAMES.splice(0, GAMES.length, ...out);
  try { applyResults(JSON.parse(localStorage.getItem('pulseResults') || '{}')); } catch {}
}
async function refreshSchedule() {
  try {
    const r = await fetch(CONFIG_PUSH() + '/schedule');
    const list = await r.json();
    if (!Array.isArray(list) || !list.length) return;
    const before = JSON.stringify(GAMES);
    localStorage.setItem('pulseSchedule', JSON.stringify(list));
    applySchedule();
    if (JSON.stringify(GAMES) !== before) { queueRender(); scheduleNotify(); }
  } catch {}
}
try { applySchedule(); } catch {}
// Where each game is played, from the state in its city ("Provo, Utah").
const STATE_TZ = [[/ore\.?$|oregon|calif\.?$|california|wash\.?$|washington|nev\.?$|nevada|, ca$|, or$|, wa$/i, 'America/Los_Angeles'],
  [/ariz\.?$|arizona|, az$/i, 'America/Phoenix'],
  [/utah|mont\.?$|montana|colo\.?$|colorado|, nm$|n\.m\.$|new mexico|idaho|wyo\.?$|wyoming|, ut$|, co$|, mt$|, id$/i, 'America/Denver'],
  [/texas|, tx$|ill\.?$|illinois|minn\.?$|wis\.?$|iowa|mo\.?$|missouri|kan\.?$|okla\.?$|neb\.?$|la\.?$|louisiana|ala\.?$|tenn\.?$|miss\.?$|ark\.?$/i, 'America/Chicago'],
  [/, nj$|n\.j\.$|new jersey|n\.y\.$|, ny$|new york|mass\.?$|conn\.?$|pa\.?$|penn|md\.?$|va\.?$|n\.c\.$|s\.c\.$|ga\.?$|fla\.?$|florida|ohio|mich\.?$|ind\.?$|ky\.?$|d\.c\.$|maine|vt\.?$|n\.h\.$|r\.i\.$|del\.?$|w\.va\.$/i, 'America/New_York'],
  [/hawaii/i, 'Pacific/Honolulu'], [/alaska/i, 'America/Anchorage']];
const gameZone = g => g.home ? PT : (STATE_TZ.find(([re]) => re.test((g.where || '').trim()))?.[1] || null);
const zoneName = (tz, at = new Date()) => {
  for (const timeZoneName of ['shortGeneric', 'short']) {
    try { const v = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName }).formatToParts(at).find(x => x.type === 'timeZoneName')?.value; if (v && !/^GMT/.test(v)) return v; } catch {}
  }
  return '';
};
// Tip-off as a Date (her own edited time is in her phone's time).
const gameAt = g => g.time ? new Date(parseDate(g.date).setHours(+g.time.slice(0, 2), +g.time.slice(3, 5), 0, 0)) : null;
const clockIn = (at, tz) => at.toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
// One line for the game time. Same zone as her phone: "6:00 PM". A game in another
// zone: the time there with its zone, then hers ("4:00 PM ET · 1:00 PM your time").
function gameTime(g, short = false) {
  if (!g.time) return 'Time TBA';
  const at = gameAt(g), gz = gameZone(g), mine = here();
  if (!gz || zoneName(gz, at) === zoneName(mine, at)) return fmtTime(g.time);
  const there = `${clockIn(at, gz)} ${zoneName(gz, at)}`;
  // each time stays in one piece when the line wraps
  const whole = x => x.replace(/\s/g, '\u00a0');
  return short ? there : `${whole(there + ' ·')} ${whole(fmtTime(g.time) + ' your time')}`;
}
// Back from a trip: the phone's zone changed while the app slept, so re-time everything.
let lastZone = here();
document.addEventListener('visibilitychange', () => {
  if (document.hidden || here() === lastZone) return;
  lastZone = here();
  try { applySchedule(); queueRender(); scheduleNotify(); } catch {}
});
const vsAt = g => g.home ? 'vs' : '@';
// Plain minutes since midnight (toMin is shifted for bedtimes, so not used here).
const dayMin = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
// Game-day nudge, shown when she taps the card: just the one thing that matters
// right now, timed back from tip-off (standard sports-dietitian timing: carb-heavy,
// low-fat meal 3-4 h out, a small carb snack ~1 h out, carbs + protein within an
// hour after). It leans on her own logs: what she ate before past games, foods she
// eats a lot, foods her stomach logs flag (skipped), and her recent water/protein.
const dayClock = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
function herFoods(test, bad) {
  const by = new Map();
  db.list('entries').filter(e => e.date >= addDays(dateStr(), -45) && !bad.has(e.name)).forEach(e => { const x = by.get(e.name) || { n: 0, m: e.macros }; x.n++; by.set(e.name, x); });
  return [...by.entries()].filter(([, x]) => x.n >= 2 && test(x.m)).sort((a, b) => b[1].n - a[1].n).map(([n]) => n).slice(0, 4);
}
function gameNudge(date, g) {
  const t = dateStr(), tip = dayMin(g.time), now = date === t ? dayMin(timeStr()) : date < t ? 1e4 : -1;
  const seed = [...g.date].reduce((a, c) => a + c.charCodeAt(0), 0);
  const pick = (list, k = 0) => list[(seed + k) % list.length];
  const at = m => fmtTime(dayClock(Math.max(0, m)));
  const bad = new Set([...gutSuspects().values()].map(f => f.name));
  const gl = goals(), recent = Array.from({ length: 7 }, (_, i) => addDays(t, -1 - i));
  const avg = xs => xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null;
  const water = avg(recent.map(d => db.get('days', d)?.water).filter(x => x != null));
  const prot = avg(recent.map(d => db.list('entries').filter(e => e.date === d)).filter(e => e.length).map(e => sumMacros(e.map(x => x.macros)).p));
  const lastNight = db.get('days', date)?.sleepMin;
  // What she ate 2.5-5 h before earlier tip-offs this season, best first.
  const before = new Map();
  GAMES.filter(x => x.time && x.date < t).forEach(x => db.list('entries').filter(e => e.date === x.date && e.time && !bad.has(e.name)
    && dayMin(x.time) - dayMin(e.time) >= 150 && dayMin(x.time) - dayMin(e.time) <= 300 && (e.macros?.c || 0) >= 40 && (e.macros?.cal || 0) >= 300)
    .forEach(e => before.set(e.name, (before.get(e.name) || 0) + 1)));
  const usual = [...before.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const meal = usual || pick([...herFoods(m => m.c >= 45 && m.f <= 22 && m.cal >= 350, bad), 'GF pasta with chicken', 'a big rice bowl', 'a baked potato with turkey'], 1);
  const snack = pick([...herFoods(m => m.c >= 15 && m.f <= 6 && m.cal <= 300, bad), 'a banana', 'GF pretzels', 'applesauce', 'a rice cake with honey'], 2);
  const lowP = prot != null && prot < gl.p * 0.9;
  const refuel = pick([...herFoods(m => m.p >= 25 && m.c >= 30, bad), 'chocolate milk', 'a GF turkey wrap', 'a rice bowl with chicken'], 3);
  // What she already logged today checks steps off on its own; she can tick the rest.
  const ents = db.list('entries').filter(e => e.date === date && e.time);
  const ateIn = (a, b, c = 0) => ents.some(e => dayMin(e.time) >= a && dayMin(e.time) < b && (e.macros?.cal || 0) >= 50 && (e.macros?.c || 0) >= c);
  const day = db.get('days', date) || {}, ticked = new Set(profile()?.['gt-' + date] || []);
  const bedS = bedGoal(date), bed = dayMin(bedS) + (bedS < '12:00' ? 1440 : 0);
  const nap = lastNight && lastNight < sleepGoal() - 45 ? ` Short night (${fmtSleep(lastNight)}), so a 20-min nap early afternoon can help.` : '';
  const steps = [
    { k: 'meal', at: tip - 240, t: 'Game meal', b: (usual ? `${esc(meal)}, same as before your other games.` : `${esc(meal)}. Big on carbs, easy on fat.`) + nap, auto: ateIn(tip - 300, tip - 120, 40) },
    { k: 'water', at: tip - 180, t: 'Water', b: water != null && water < gl.water * 0.85 ? `You've averaged ${fmt(water)} oz lately (goal ${fmt(gl.water)}). Finish a full bottle before you leave.` : 'Sip through the afternoon and finish a bottle before you leave.', auto: (day.water || 0) >= gl.water * 0.5 },
    { k: 'snack', at: tip - 75, t: 'Quick snack', b: `${esc(snack)} for fast energy before warmups.`, auto: ateIn(tip - 100, tip - 15) },
    { k: 'tip', at: tip, t: `Tip-off ${vsAt(g)} ${esc(g.opp)}`, b: `${g.venue || g.where ? `${esc(g.venue || g.where)}. ` : ''}Warmups around ${fmtTime(dayClock(Math.max(0, tip - 60)))}.` },
  ];
  const rf = tip + 150;
  if (rf < Math.min(bed - 30, 1425)) steps.push({ k: 'refuel', at: rf, span: 90, t: 'Refuel', b: lowP ? `${esc(refuel)} within the hour. Your protein's been under goal this week, so go big on it.` : `${esc(refuel)} within the hour: carbs and protein.`, auto: ateIn(tip + 90, 2880) });
  steps.push({ k: 'bed', at: bed, span: 30, t: 'Bed', b: 'Sleep is the best recovery tonight.' });
  // A step fades once its time has passed, done or not; the dot sits on the next thing still to do.
  steps.forEach((x, i) => { x.end = Math.min(steps[i + 1]?.at ?? x.at + 30, x.at + (x.span || 1e4)); x.done = !!x.auto || ticked.has(x.k); x.past = now >= x.end; });
  const cur = now < 0 ? -1 : steps.findIndex(x => !x.past && !x.done);
  return `<ol class="gtl" data-act="gtl">${steps.map((x, i) => {
    const cls = `gt ${i === cur ? 'cur' : x.past ? 'past' : x.done ? 'done' : 'later'}${x.done ? ' ok' : ''}`;
    const inner = `<span class="gt-dot">${x.done ? icon('check') : ''}</span><span class="gt-main"><span class="gt-h"><span class="gt-time">${fmtTime(dayClock(x.at % 1440))}</span><b>${x.t}</b>${i === cur ? `<span class="gp-now">${now >= x.at ? 'Now' : 'Next'}</span>` : ''}</span><span class="gt-b">${x.b}</span></span>`;
    return `<li class="${cls}"><button class="gt-row" data-act="gtTick" data-d="${date}" data-k="${x.k}" data-auto="${x.auto ? 1 : ''}" aria-pressed="${x.done}">${inner}</button></li>`;
  }).join('')}</ol>`;
}
function tipIn(g) {
  const m = dayMin(g.time) - dayMin(timeStr());
  return m > 0 ? `Tip-off in ${m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`}` : m > -120 ? 'Game on 🔥' : '';
}
// The day before an away game: gluten-free snacks to pack, from what she eats most.
const PACK_DEFAULTS = ['Rice cakes + peanut butter', 'Bananas', 'GF granola bars', 'GF pretzels', 'Trail mix (GF label)', 'Electrolyte packets'];
function packList() {
  const since = addDays(dateStr(), -30), n = new Map();
  db.list('entries').forEach(e => { if (e.date >= since && e.kind === 'food') n.set(e.refId, (n.get(e.refId) || 0) + 1); });
  // Only things that travel as snacks: bars, fruit, crackers, shakes and the like.
  const travels = f => /\b(bars?|chips|crackers?|pretzels?|jerky|nuts|almonds?|cashews?|peanuts|trail mix|banana|apples?|oranges?|clementines?|grapes|berries|fruit|rice cakes?|shakes?|granola|popcorn|cookies?|gummies|dried|bites|cereal|pouch|applesauce|sandwich|bagels?|muffins?|seeds|puffs)\b/i.test(f.name);
  const mine = db.list('foods').filter(f => f.gf === 'yes' && (f.fav || n.get(f.id)) && travels(f))
    .sort((a, b) => (b.fav ? 5 : 0) + (n.get(b.id) || 0) - (a.fav ? 5 : 0) - (n.get(a.id) || 0)).map(f => f.name).slice(0, 5);
  return [...mine, ...PACK_DEFAULTS.filter(x => !mine.some(m => m.toLowerCase() === x.toLowerCase()))].slice(0, 6);
}
function packCard(g) {
  const got = new Set(profile()?.['pack-' + g.date] || []), list = packList();
  return `<section class="card pack-card">
    <div class="card-head"><h3>${lab('🎒', 'box')}Pack for ${esc(g.where || g.opp)}</h3><span class="muted small">${[...got].filter(x => list.includes(x)).length}/${list.length}</span></div>
    <p class="muted small">Gluten-free snacks for the trip. Road food is the riskiest part of an away game.</p>
    <div class="pack-list">${list.map(x => `<button class="pack-it ${got.has(x) ? 'on' : ''}" data-act="packTick" data-d="${g.date}" data-v="${esc(x)}" aria-pressed="${got.has(x)}"><span class="pack-box">${got.has(x) ? icon('check') : ''}</span>${esc(x)}</button>`).join('')}</div>
  </section>`;
}
function gameBanner(date) {
  const g = gameOn(date);
  // After a loss the card just moves on to the next game.
  if (g && !g.result?.startsWith('L')) {
    const plan = !g.result && g.time && date >= dateStr();
    return `<section class="game-banner ${plan ? 'gd' : ''}" ${plan ? 'data-act="gameTip" role="button"' : ''}><div class="gb-head">
    <img class="team-logo" src="${teamLogo(g)}" alt="">
    <div class="grow"><div class="gb-k">${lab('🏀', 'ball')}Game day${plan && date === dateStr() && tipIn(g) ? ` · ${tipIn(g)}` : ''}</div><div class="gb-t">${vsAt(g)} ${esc(g.opp)}</div>
    <div class="gb-s">${g.result ? esc(g.result) : gameTime(g)} · ${esc(g.venue || g.where)}</div>
    ${plan ? `<button class="gb-tap" data-act="gameTip">${lab('🍽️', 'food')}What's next</button>` : ''}</div></div></section>`;
  }
  const pp = date === dateStr() ? GAMES.find(x => x.postponed && x.date >= addDays(date, -3) && x.date <= addDays(date, 7) && !ppHidden().includes(x.key)) : null;
  const ppNote = pp ? `<div class="pp-note"><button class="grow" data-act="games">${vsAt(pp)} ${esc(pp.opp)} (${shortDate(pp.date)}) was postponed. New date not set yet.</button><button class="pp-x" data-act="ppHide" data-k="${esc(pp.key)}" aria-label="Hide">✕</button></div>` : '';
  const n = nextGame(addDays(date, 1));
  if (!n || date < dateStr()) return ppNote;
  const days = Math.round((parseDate(n.date) - parseDate(date)) / 864e5);
  if (days > 6) return ppNote;
  // In another zone the right side shows the time there; her own time goes on the line below.
  const [there, mine] = gameTime(n).split(' · ');
  return `${ppNote}<button class="next-game" data-act="calendar"><img class="team-logo sm" src="${teamLogo(n)}" alt="">
    <span class="grow">Next game <b>${days === 1 ? 'tomorrow' : parseDate(n.date).toLocaleDateString('en-US', { weekday: 'long' })}</b> ${vsAt(n)} ${esc(n.opp)}
    ${mine ? `<div class="muted tiny">${mine}</div>` : ''}
    ${days === 1 && date === dateStr() ? `<div class="muted tiny">Tonight: a carb-rich dinner and bed by ${fmtTime(bedGoal(date))}</div>` : ''}</span><span class="muted">${there}</span></button>
    ${days === 1 && date === dateStr() && !n.home ? packCard(n) : ''}`;
}
// ---------- "Other" on every picker ----------
// Each picker ends in an "Other" chip: she types her own, it gets picked, and it stays
// in that list from then on. It's saved as plain text like the built-in choices, so
// Trends, trigger-finding and Ask Pulse all read it the same way.
const myOpts = k => profile()?.myOpts?.[k] || [];
const saveOpt = (k, v) => saveProfile({ myOpts: { ...(profile()?.myOpts || {}), [k]: [...myOpts(k).filter(x => x.toLowerCase() !== v.toLowerCase()), v].slice(-16) } });
// The built-in list plus her own, plus anything an older log already holds.
const optsFor = (k, list, cur = []) => {
  const all = [...list];
  for (const v of [...myOpts(k), ...[].concat(cur || [])]) if (v && !all.some(x => x.toLowerCase() === String(v).toLowerCase())) all.push(v);
  return all;
};
const otherChip = k => `<button type="button" class="chip sm other-chip" data-other="${k}">${NEWLOOK ? icon('plus') : '＋ '}Other</button>`;
document.addEventListener('click', e => {
  const b = e.target.closest('[data-other]');
  if (!b) return;
  const k = b.dataset.other, wrap = b.parentElement;
  const tmpl = wrap.querySelector('[data-x]');
  const box = document.createElement('span');
  box.className = 'other-in';
  box.innerHTML = `<input type="text" maxlength="40" placeholder="Type your own" aria-label="Your own option" enterkeyhint="done" autocomplete="off"><button type="button" class="chip sm">Add</button>`;
  b.replaceWith(box);
  const inp = box.querySelector('input');
  inp.focus();
  let done = false;
  const add = () => {
    if (done) return;
    done = true;
    const v = inp.value.trim().replace(/\s+/g, ' ');
    box.replaceWith(b);
    if (!v || !tmpl) return;
    const vk = 'v' in tmpl.dataset ? 'v' : 't';
    let chip = [...wrap.querySelectorAll('[data-x]')].find(c => (c.dataset[vk] || '').toLowerCase() === v.toLowerCase());
    if (!chip) {
      chip = tmpl.cloneNode(false);
      chip.classList.remove('on');
      chip.dataset[vk] = v;
      chip.textContent = v;
      wrap.insertBefore(chip, b);
      saveOpt(k, v);
    }
    if (!chip.classList.contains('on')) chip.click();
  };
  inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); add(); } else if (ev.key === 'Escape') { done = true; box.replaceWith(b); } });
  box.querySelector('button').addEventListener('click', ev => { ev.stopPropagation(); add(); });
  inp.addEventListener('blur', () => setTimeout(() => { if (!done && inp.value.trim()) add(); else if (!done) { done = true; box.replaceWith(b); } }, 150));
});
// Training she adds herself ("Yoga", "Conditioning") is saved by its name.
const trainLabel = k => ACTIVITIES.find(a => a[0] === k)?.[2] || k;
function addTraining() {
  const s = openSheet({
    title: 'Other training',
    body: `<div class="field"><label for="ot">What did you do?</label><input id="ot" maxlength="40" placeholder="Yoga, conditioning, a run…" autocomplete="off" enterkeyhint="done"></div>
      ${myOpts('train').length ? `<div class="chips">${myOpts('train').map(v => `<button class="chip sm" data-x="pick" data-v="${esc(v)}">${esc(v)}</button>`).join('')}</div>` : ''}`,
    footer: `<button class="btn ghost" data-x="close">Cancel</button><button class="btn primary grow" data-x="save">Add</button>`,
  });
  const go = v => { v = (v || '').trim().replace(/\s+/g, ' '); if (!v) return; saveOpt('train', v); s.close(); if (!actsOf(db.get('days', ui.date)).includes(v)) toggleActivity(v); };
  s.on('click', '[data-x="pick"]', el => go(el.dataset.v));
  s.on('click', '[data-x="save"]', () => go(s.$('#ot').value));
  s.on('keydown', '#ot', (el, e) => { if (e.key === 'Enter') { e.preventDefault(); go(el.value); } });
  s.focus('#ot');
}
function activityRow(date, day) {
  const on = new Set(actsOf(day)), today = date === dateStr();
  return `<section class="card train-card">
    <div class="card-head"><h3>${today ? "Today's training" : 'Training'}</h3><span class="muted small">${on.size ? '' : today ? 'Tap what you did' : ''}</span></div>
    <div class="train-grid">${[...ACTIVITIES, ...optsFor('train', [], [...on].filter(k => !ACTIVITIES.some(a => a[0] === k))).map(v => [v, '✨', v])].map(([k, e, l, sub]) => `<button class="train ${on.has(k) ? 'on' : ''} ${k === 'rest' ? 'rest' : ''}" data-act="activity" data-k="${esc(k)}" aria-pressed="${on.has(k)}">
      <span class="tick">${on.has(k) ? '✓' : ''}</span><span class="train-e">${NEWLOOK && k === 'shoot' ? icon('hoop') : e}</span><span class="train-l">${esc(l)}${sub ? `<small>${sub}</small>` : ''}</span></button>`).join('')}
      <button class="train train-other" data-act="addTraining"><span class="tick"></span><span class="train-e">${NEWLOOK ? icon('plus') : '＋'}</span><span class="train-l">Other</span></button></div>
  </section>`;
}
function toggleActivity(k) {
  const d = { ...(db.get('days', ui.date) || { id: ui.date, date: ui.date }) };
  const on = new Set(actsOf(d));
  if (on.has(k)) on.delete(k);
  else if (k === 'rest') on.clear(), on.add('rest');
  else { on.add(k); on.delete('rest'); }
  d.activity = [...on];
  db.put('days', d);
}

// Asked once, so friends without celiac don't get gluten warnings.
function gfPrompt() {
  if (profile()?.glutenFree != null) return '';
  return `<section class="card ask-card"><b>🌾 Do you eat gluten-free?</b>
    <p class="muted small">If you have celiac or avoid gluten, Pulse will flag foods and recipes that contain or may contain gluten.</p>
    <div class="btn-row"><button class="btn primary grow" data-act="gfSet" data-v="1">Yes, gluten-free</button><button class="btn soft grow" data-act="gfSet" data-v="0">No</button></div></section>`;
}

// ---------- sleep ----------
// Bedtimes as minutes after noon, so 9 PM and 1 AM sort and average sensibly.
const toMin = t => { const [h, m] = t.split(':').map(Number); return ((h + 12) % 24) * 60 + m; };
const fromMin = x => { x = ((Math.round(x) % 1440) + 1440) % 1440; const h = (Math.floor(x / 60) + 12) % 24; return `${String(h).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
// Bedtime isn't one fixed time. It works back from when she has to be up the
// next morning, so a late class, a weekend or a game night moves it.
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const sleepGoal = () => profile()?.sleepGoal || 540;
const wakeUsual = dow => profile()?.wakeByDay?.[dow] || (dow === 0 || dow === 6 ? '07:00' : '06:00');
// Wake time on the morning of `date`.
const wakeOn = date => db.get('days', date)?.planWake || wakeUsual(parseDate(date).getDay());
// Sleep coach: how much sleep the night starting on `date` calls for. Her goal,
// plus more after a hard day, before a game, or after a few short nights.
function sleepNeed(date) {
  const base = sleepGoal(), day = db.get('days', date) || {}, acts = actsOf(day), why = [];
  let need = base;
  if (day.strain >= 17) { need += 45; why.push('very hard day'); }
  else if (day.strain >= 14 || (acts.includes('practice') && acts.includes('weights'))) { need += 30; why.push('hard day'); }
  else if (gameOn(date)) { need += 30; why.push('game today'); }
  if (gameOn(addDays(date, 1))) { need += 30; why.push('game tomorrow'); }
  // Only nights well under her goal count as debt; she earns back up to half an hour.
  const last = [0, 1, 2].map(i => db.get('days', addDays(date, -i))?.sleepMin).filter(x => x != null);
  const debt = last.reduce((a, x) => a + (base - x > 30 ? base - x : 0), 0);
  if (last.length >= 2 && debt >= 60) { need += 30; why.push('short nights lately'); }
  return { min: Math.min(need, base + 45), why };
}
// Plan for the night that starts on `date`.
function bedPlan(date) {
  const wake = wakeOn(addDays(date, 1)), need = sleepNeed(date);
  let bed = toMin(wake) - need.min + (toMin(wake) < 360 ? 1440 : 0), why = '';
  const g = gameOn(date);
  if (g?.time && g.time >= '15:00') { const after = toMin(g.time) + 210; if (after > bed) { bed = after; why = 'game'; } }
  const set = db.get('days', date)?.planBed;
  if (set) { bed = toMin(set); why = 'set'; }
  return { bed: fromMin(bed), wake, why, need, sleep: toMin(wake) + (toMin(wake) < 360 ? 1440 : 0) - bed };
}
const bedGoal = (date = dateStr()) => bedPlan(date).bed;
// A logged bedtime on day D's record is the night before D.
const nearPlan = x => Math.abs(toMin(x.bed) - toMin(bedGoal(addDays(x.date || x.id, -1)))) <= 30;
// Nights she forgot to log are skipped, not counted as misses (up to 3 in a row).
function sleepStreak() {
  let d = dateStr(), n = 0, gap = 0;
  while (gap <= 3) {
    const b = db.get('days', d)?.bed;
    if (!b) { gap++; d = addDays(d, -1); continue; }
    if (!nearPlan({ bed: b, date: d })) break;
    n++; gap = 0; d = addDays(d, -1);
  }
  return n;
}
// Caffeine: logged and shown, no goal. Within 8 hours of bed it gets a mention.
const cafOf = e => e.macros?.caf || 0;
const hasCaf = e => cafOf(e) > 0 || entryTags(e).includes('Caffeine');
function lateCaffeine(date) {
  if (date !== dateStr()) return null;
  // Plain clock time, so a morning coffee is early. A bedtime past midnight counts as tonight's.
  const at = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const bed = at(bedGoal(date)), cut = bed + (bed < 720 ? 1440 : 0) - 480;
  const late = dayEntries(date).filter(e => hasCaf(e) && e.time && at(e.time) >= cut);
  return late.length ? late[late.length - 1] : null;
}
function sleepCard(date, day) {
  const last7 = Array.from({ length: 7 }, (_, i) => db.get('days', addDays(date, -i))).filter(x => x?.bed);
  const near = last7.filter(nearPlan).length, plan = date >= dateStr() ? bedPlan(date) : null;
  const st = date === dateStr() ? sleepStreak() : 0;
  return `<section class="card sleep-card tap" data-act="body">
    <div class="card-head"><h3>${lab('🌙', 'sleep')}Sleep</h3><button type="button" class="link">${day.sleepMin != null || day.bed ? 'Edit' : 'Log'}</button></div>
    ${day.sleepMin != null || day.bed ? `<div class="sleep-main">
        <div><div class="sleep-big">${day.sleepMin != null ? fmtSleep(day.sleepMin) : '–'}</div><div class="muted small">${day.sleepPerf != null ? `${day.sleepPerf}% sleep performance` : 'last night'}</div></div>
        ${day.bed ? `<div class="sleep-times"><span>🛏️ ${fmtTime(day.bed)}</span><span>☀️ ${day.wake ? fmtTime(day.wake) : '–'}</span></div>` : ''}
      </div>` : `<p class="muted small">Tap to log last night.</p>`}
    ${plan ? tonightRow(date, plan) : ''}
    ${plan && lateCaffeine(date) ? `<p class="caf-note">⚡ Caffeine at ${fmtTime(lateCaffeine(date).time)}, within 8 hours of bed. It can make it harder to fall asleep tonight.</p>` : ''}
    ${last7.length ? `<div class="sleep-goal"><span>🎯 Near your planned bedtime <b>${near} of the last ${last7.length} nights</b></span>${st >= 2 ? `<span class="streak">🔥 ${st} in a row</span>` : ''}</div>` : ''}
  </section>`;
}

function tonightRow(date, p) {
  const short = p.sleep < p.need.min - 15;
  return `<button class="tonight" data-act="sleepPlan" data-d="${date}">
    <span class="grow">${date === dateStr() ? 'Tonight' : fmtDay(date)}: bed by <span class="nw"><b>${fmtTime(p.bed)}</b> ·</span> <span class="nw">up at ${fmtTime(p.wake)}</span>
    <div class="muted tiny">${p.why === 'game' && short && p.sleep < 420
      // A late tip-off means a short night no matter what; say so plainly instead of a scary gap.
      ? `🏀 Late game, so a short night: ${fmtSleep(p.sleep)} of the ${fmtSleep(p.need.min)} you need. Sleep in or nap tomorrow if you can.`
      : `${p.why === 'game' ? '🏀 Game night, so a bit later. ' : ''}Sleep need ${fmtSleep(p.need.min)}${p.need.why.length ? ` (${p.need.why.join(', ')})` : ''}${short ? `, you'll get ${fmtSleep(p.sleep)}` : ''}`}</div></span>
    <span class="link">Change</span></button>`;
}
function openSleepPlan(date) {
  const tom = addDays(date, 1), dd = { ...(db.get('days', date) || { id: date, date }) }, td = { ...(db.get('days', tom) || { id: tom, date: tom }) };
  const s = openSheet({
    title: date === dateStr() ? 'Tonight' : fmtDay(date) + ' night',
    body: `<div class="grid2">
        <div class="field"><label>Wake up ${parseDate(tom).toLocaleDateString('en-US', { weekday: 'long' })}</label><input type="time" id="pw" value="${wakeOn(tom)}"></div>
        <div class="field"><label>Bed by</label><input type="time" id="pb" value="${bedGoal(date)}"></div></div>
      <p class="muted small" id="pinfo"></p>
      <p class="muted tiny">Pulse works back from your wake-up time to get you ${fmtSleep(sleepNeed(date).min)} tonight. That's your ${fmtSleep(sleepGoal())} goal plus extra after hard days, before games or after short nights. Late class, weekend, something came up? Change either one. It only affects this night.</p>
      ${dd.planBed || td.planWake ? `<button class="btn ghost full" data-x="reset">Back to usual</button>` : ''}`,
    footer: `<button class="btn ghost" data-x="close">Cancel</button><button class="btn primary grow" data-x="save">Save</button>`,
  });
  let bedTouched = !!dd.planBed;
  const info = () => {
    const w = toMin(s.$('#pw').value || wakeOn(tom)), b = toMin(s.$('#pb').value || bedGoal(date));
    s.$('#pinfo').textContent = `That's ${fmtSleep(w + (w < 360 ? 1440 : 0) - b)} of sleep.`;
  };
  s.on('input', '#pw', () => { if (!bedTouched) { const w = toMin(s.$('#pw').value); s.$('#pb').value = fromMin(w + (w < 360 ? 1440 : 0) - sleepNeed(date).min); } info(); });
  s.on('input', '#pb', () => { bedTouched = true; info(); });
  s.on('click', '[data-x="reset"]', () => { delete dd.planBed; delete td.planWake; db.put('days', dd); db.put('days', td); s.close(); toast('Back to your usual', `Bed by ${fmtTime(bedGoal(date))}`, 'sleep'); });
  s.on('click', '[data-x="save"]', () => {
    const w = s.$('#pw').value, b = s.$('#pb').value;
    if (w && w !== wakeUsual(parseDate(tom).getDay())) td.planWake = w; else delete td.planWake;
    db.put('days', td);
    if (bedTouched && b && b !== bedPlan(date).bed) dd.planBed = b; else if (!bedTouched) delete dd.planBed;
    db.put('days', dd);
    s.close(); toast('Sleep plan saved', `Bed by ${fmtTime(bedGoal(date))}`, 'sleep');
  });
  info();
}
function openWakeTimes() {
  const s = openSheet({
    title: 'Usual wake-up times',
    body: `<p class="muted small">Your bedtime each night works back from these. Change a single night from the Sleep card.</p>
      ${[1, 2, 3, 4, 5, 6, 0].map(i => `<div class="kv-row"><span>${WEEKDAYS[i]}</span><input type="time" class="time-in" data-w="${i}" value="${wakeUsual(i)}"></div>`).join('')}`,
    footer: `<button class="btn ghost" data-x="close">Cancel</button><button class="btn primary grow" data-x="save">Save</button>`,
  });
  s.on('click', '[data-x="save"]', () => {
    const w = {}; s.$$('[data-w]').forEach(i => { if (i.value) w[i.dataset.w] = i.value; });
    saveProfile({ wakeByDay: w }); s.close(); toast('Wake-up times saved', '', 'sleep');
  });
}

// ---------- Apple Health (through an iPhone Shortcut) ----------
// Web apps can't read Health directly, so a Shortcut copies the numbers and
// Pulse pastes them. Only empty fields get filled; nothing she typed is replaced.
const HEALTH_FIELDS = { bed: ['today', 'bedtime', fmtTime], wake: ['today', 'wake time', fmtTime], sleepMin: ['today', 'sleep', fmtSleep],
  rhr: ['today', 'resting HR', v => v + ' bpm'], hrv: ['today', 'HRV', v => v + ' ms'],
  burned: ['yesterday', 'calories burned', v => fmt(v) + ' cal'], active: ['yesterday', 'active calories', v => fmt(v) + ' cal'],
  resting: ['yesterday', 'resting calories', v => fmt(v) + ' cal'], steps: ['yesterday', 'steps', v => fmt(v)] };
function applyHealth(h) {
  const t = dateStr(), y = addDays(t, -1);
  const recs = { today: { ...(db.get('days', t) || { id: t, date: t }) }, yesterday: { ...(db.get('days', y) || { id: y, date: y }) } };
  const added = [], kept = [];
  for (const [k, [when, label, show]] of Object.entries(HEALTH_FIELDS)) {
    if (h[k] == null) continue;
    if (recs[when][k] != null) { kept.push(label); continue; }
    recs[when][k] = h[k];
    added.push(`${label} ${show(h[k])}${when === 'yesterday' ? ' (yesterday)' : ''}`);
  }
  const r = recs.today;
  if (r.sleepMin == null && r.bed && r.wake) { r.sleepMin = (toMin(r.wake) - toMin(r.bed) + 1440) % 1440; added.push(`sleep ${fmtSleep(r.sleepMin)}`); }
  if (added.length) { db.put('days', recs.today); db.put('days', recs.yesterday); }
  return { added, kept };
}
function healthSync() {
  if (!profile()?.healthReady) return openHealthGuide();
  try { sessionStorage.setItem('pulseHealth', String(Date.now())); } catch {}
  location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}`;
}
async function healthPaste() {
  $('#pasteBar')?.remove();
  try { sessionStorage.removeItem('pulseHealth'); } catch {}
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch { return toast("Couldn't read the clipboard", 'Tap Paste when it asks', 'oops'); }
  const h = parseHealth(text);
  if (!h) return toast('No Health numbers found', 'Run the Pulse Sync shortcut first', 'oops');
  const { added, kept } = applyHealth(h);
  openSheet({
    title: '⌚ From Apple Health',
    body: `${added.length ? `<p class="small">Added:</p>${added.map(a => `<div class="kv-row"><span>✓ ${esc(a)}</span></div>`).join('')}` : '<p class="small">Nothing new to add.</p>'}
      ${kept.length ? `<p class="muted tiny mt">Kept what you'd already entered for ${esc(kept.join(', '))}.</p>` : ''}
      <p class="muted tiny">Anything Health didn't have just stays blank. You can fill it in by hand anytime.</p>`,
    footer: `<button class="btn primary grow" data-x="close">Done</button>`,
  });
}
// After the Shortcut runs and she comes back, offer a one-tap paste.
function offerPaste() {
  let t = 0;
  try { t = +sessionStorage.getItem('pulseHealth') || 0; } catch {}
  if (!t || Date.now() - t > 10 * 60e3 || $('#pasteBar')) return;
  const b = document.createElement('button');
  b.id = 'pasteBar'; b.className = 'paste-bar'; b.dataset.act = 'healthPaste';
  b.innerHTML = '📋 Tap to add your Apple Health numbers';
  document.body.appendChild(b);
}
// Setup is one tiny step per screen, since the Shortcuts app is a lot to read at once.
const HEALTH_TEXT = 'active: \nresting: \nsteps: \nrhr: ';
const findSamples = (type, sum) => `<li>Tap <b>Search</b> at the bottom, type <b>Find Health Samples</b>, tap it</li>
  <li>Tap <b>Type</b> → <b>${type}</b></li>
  ${sum ? `<li>Tap <b>Add Filter</b> → set it to <b>Start Date is Yesterday</b></li>
  <li>Search <b>Calculate Statistics</b>, tap it, set it to <b>Sum</b></li>` : `<li>Set <b>Sort by</b> Start Date, <b>Latest First</b>, <b>Limit</b> on, <b>1</b></li>`}`;
const HEALTH_STEPS = [
  { e: '⌚', t: 'Auto-fill from Apple Health', b: `<p class="hs-lead">One-time setup. About 5 minutes.</p><p class="muted small">Don't feel like it? Skip it and tap <b>✏️ Type it in</b> on the Recovery card. That works just as well.</p>` },
  { e: '1️⃣', t: 'Make a new shortcut', b: `<ul class="hs"><li>Open the <b>Shortcuts</b> app</li><li>Tap <b>＋</b> in the top right</li><li>Tap the name at the top → <b>Rename</b> → <b>${SHORTCUT_NAME}</b></li></ul><button class="btn soft full" data-x="copy" data-v="${SHORTCUT_NAME}">📋 Copy the name</button>` },
  { e: '🔥', t: 'Active calories', b: `<ul class="hs">${findSamples('Active Energy', true)}</ul>` },
  { e: '😴', t: 'Resting calories', b: `<ul class="hs">${findSamples('Resting Energy', true)}</ul><p class="muted tiny">Same as the last step, just a different type.</p>` },
  { e: '👟', t: 'Steps', b: `<ul class="hs">${findSamples('Steps', true)}</ul><p class="muted tiny">Same again.</p>` },
  { e: '🫀', t: 'Resting heart rate', b: `<ul class="hs">${findSamples('Resting Heart Rate', false)}</ul>` },
  { e: '📝', t: 'Put it together', b: `<ul class="hs"><li>Search <b>Text</b>, tap it</li><li>Paste this into the box:</li></ul><pre class="hs-pre">${HEALTH_TEXT}</pre>
    <button class="btn soft full" data-x="copy" data-v="${HEALTH_TEXT}">📋 Copy this text</button>
    <p class="small mt">Then tap right after each <b>:</b> and pick its blue bubble above the keyboard, top to bottom (same order as the steps you just did).</p>` },
  { e: '✅', t: 'Last step', b: `<ul class="hs"><li>Search <b>Copy to Clipboard</b>, tap it</li><li>Tap <b>Done</b></li></ul><p class="hs-lead">That's it 🎉</p><p class="muted small">From now on: tap <b>⌚ Apple Health</b>, then <b>◀ Pulse</b> in the top-left corner, then the purple bar.</p>` },
];
function openHealthGuide() {
  if (profile()?.healthReady) {
    const s = openSheet({ title: '⌚ Apple Health',
      body: `<p class="small">Runs your <b>${SHORTCUT_NAME}</b> shortcut, then brings the numbers back here.</p>`,
      footer: `<button class="btn ghost" data-x="redo">Setup steps</button><button class="btn ghost" data-x="paste">Paste</button><button class="btn primary grow" data-x="run">Run it</button>` });
    s.on('click', '[data-x="redo"]', () => { s.close(); saveProfile({ healthReady: false }); openHealthGuide(); });
    s.on('click', '[data-x="paste"]', () => { s.close(); healthPaste(); });
    s.on('click', '[data-x="run"]', () => { s.close(); healthSync(); });
    return;
  }
  let i = 0;
  const s = openSheet({ title: 'Apple Health', full: true, body: '<div id="hsb"></div>', footer: '<div id="hsf" class="btn-row grow"></div>' });
  const show = () => {
    const st = HEALTH_STEPS[i], last = i === HEALTH_STEPS.length - 1;
    s.$('#hsb').innerHTML = `<div class="hs-dots">${HEALTH_STEPS.map((_, k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('')}</div>
      <div class="hs-e">${st.e}</div><h2 class="hs-t">${st.t}</h2>${st.b}`;
    s.$('.sheet-body').scrollTop = 0;
    s.$('#hsf').innerHTML = i === 0
      ? `<button class="btn ghost grow" data-x="skip">✏️ I'll type it</button><button class="btn primary grow" data-x="next">Let's go</button>`
      : `<button class="btn ghost" data-x="back">Back</button><button class="btn primary grow" data-x="${last ? 'ready' : 'next'}">${last ? 'Try it now' : 'Done, next'}</button>`;
  };
  show();
  s.on('click', '[data-x="next"]', () => { i++; show(); });
  s.on('click', '[data-x="back"]', () => { i--; show(); });
  s.on('click', '[data-x="skip"]', () => { s.close(); openBody(ui.date); });
  s.on('click', '[data-x="copy"]', async el => { try { await navigator.clipboard.writeText(el.dataset.v); toast('Copied'); } catch { toast("Couldn't copy it", 'Type it instead', 'oops'); } });
  s.on('click', '[data-x="ready"]', () => { saveProfile({ healthReady: true }); s.close(); healthSync(); });
}

// ---------- meds & vitamins ----------
const medList = () => profile()?.meds || [];
function medsCard(date, day) {
  const meds = medList(), taken = day.meds || {};
  if (!meds.length) return `<section class="card"><div class="card-head"><h3>${lab('💊', 'meds')}Meds & vitamins</h3></div>
    <p class="muted small">Add what you take every day, then check things off with one tap.</p>
    <button class="btn soft full" data-act="editMeds">＋ Set up my list</button></section>`;
  const done = meds.filter(m => taken[m.id]).length;
  const groups = MED_TIMES.map(t => [t, meds.filter(m => medWhen(m) === t)]).filter(g => g[1].length);
  return `<section class="card meds">
    <div class="card-head"><h3>${lab('💊', 'meds')}Meds & vitamins</h3><span class="muted small">${done === meds.length ? '✅ All done' : `${done} of ${meds.length}`}</span></div>
    ${groups.map(([t, list]) => `<div class="med-group">${groups.length > 1 ? `<div class="med-when">${t}</div>` : ''}${list.map(m => `<button class="med ${taken[m.id] ? 'on' : ''}" data-act="med" data-id="${m.id}">
      <span class="med-box">${taken[m.id] ? '✓' : ''}</span><span class="grow">${esc(m.name)}${medFood(m) ? `<span class="med-food">🍽️ with food</span>` : ''}</span>${taken[m.id] ? `<span class="muted tiny">${fmtTime(taken[m.id])}</span>` : ''}</button>`).join('')}</div>`).join('')}
    <button class="link-btn" data-act="editMeds">Edit list</button>
  </section>`;
}
function toggleMed(id) {
  const d = { ...(db.get('days', ui.date) || { id: ui.date, date: ui.date }) };
  const taken = { ...(d.meds || {}) };
  if (taken[id]) delete taken[id]; else taken[id] = ui.date === dateStr() ? timeStr() : '12:00';
  d.meds = taken;
  db.put('days', d);
}
function openMeds() {
  let meds = medList().map(m => ({ ...m }));
  const s = openSheet({
    title: 'Meds & vitamins', full: true, lock: true,
    body: `<p class="muted small">Only you see this list. Add each thing you take and when you usually take it.</p>
      <div id="ml"></div>
      <div class="add-med"><input id="mn" placeholder="e.g. Vitamin D, Iron, Zyrtec" autocomplete="off">
      <div class="chips" id="mw">${MED_TIMES.map((t, i) => `<button class="chip sm ${i === 0 ? 'on' : ''}" data-x="when" data-v="${t}">${t === 'Morning' ? '☀️' : t === 'Night' ? '🌙' : '🕒'} ${t}</button>`).join('')}
        <button class="chip sm" data-x="food">🍽️ With food</button></div>
      <button class="btn soft full" data-x="add">＋ Add</button></div>`,
    footer: `<button class="btn ghost" data-x="close">Cancel</button><button class="btn primary grow" data-x="save">Save list</button>`,
  });
  let when = MED_TIMES[0], food = false;
  const draw = () => {
    s.$('#ml').innerHTML = meds.length ? meds.map((m, i) => `<div class="kv-row"><span>💊 ${esc(m.name)} <span class="muted tiny">${medWhen(m)}</span></span>
      <span class="med-edit"><button class="chip sm ${medFood(m) ? 'on' : ''}" data-x="mfood" data-n="${i}">🍽️ With food</button><button class="icon-btn" data-x="rm" data-n="${i}" aria-label="Remove">✕</button></span></div>`).join('')
      : `<p class="muted small center">Nothing added yet.</p>`;
  };
  s.on('click', '[data-x="when"]', el => { when = el.dataset.v; s.$$('[data-x="when"]').forEach(b => b.classList.toggle('on', b === el)); });
  s.on('click', '[data-x="food"]', el => { food = !food; el.classList.toggle('on', food); });
  s.on('click', '[data-x="mfood"]', el => { const m = meds[+el.dataset.n]; m.food = !medFood(m); m.when = medWhen(m); draw(); });
  s.on('click', '[data-x="add"]', () => {
    const name = s.$('#mn').value.trim();
    if (!name) return s.$('#mn').focus();
    meds.push({ id: uid(), name, when, food });
    s.$('#mn').value = ''; s.$('#mn').focus(); draw();
  });
  s.on('click', '[data-x="rm"]', el => { meds.splice(+el.dataset.n, 1); draw(); });
  s.on('click', '[data-x="save"]', () => { saveProfile({ meds }); s.close(); toast('Meds list saved', '', 'meds'); });
  draw();
  return s;
}

// ---------- period ----------
// Kept low-key: one slim row on Today. Period days line up with stomach and
// feeling-off logs so cycle symptoms don't get blamed on food.
// No flow levels: with an IUD there may be little or no bleeding, but the cycle
// still shows up in how she feels.
const PERIOD_FEELS = [['cramps', '😣', 'Cramps'], ['moody', '😤', 'Moody'], ['emotional', '🥺', 'Emotional'], ['bloated', '🎈', 'Bloated'],
  ['tired', '🥱', 'Tired'], ['cravings', '🍫', 'Cravings'], ['headache', '🤕', 'Headache']];
const periodOn = () => profile()?.showPeriod !== false;
const periodDays = () => db.list('days').filter(d => d.period).map(d => d.id).sort();
const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 864e5);
// A new period starts after 2+ days without one, so a skipped log mid-period doesn't split it.
function periodStarts() {
  const set = new Set(periodDays());
  return [...set].filter(d => !set.has(addDays(d, -1)) && !set.has(addDays(d, -2)));
}
function cycleInfo(date = dateStr()) {
  const starts = periodStarts(), set = new Set(periodDays());
  const last = [...starts].reverse().find(s => s <= date);
  const gaps = starts.slice(1).map((s, i) => daysBetween(starts[i], s)).filter(g => g >= 18 && g <= 50);
  const lens = starts.map(s => {
    let d = s;
    while (set.has(addDays(d, 1)) || set.has(addDays(d, 2))) d = set.has(addDays(d, 1)) ? addDays(d, 1) : addDays(d, 2);
    return daysBetween(s, d) + 1;
  });
  const avg = gaps.length ? Math.round(median(gaps)) : null;
  return { starts, last, day: last ? daysBetween(last, date) + 1 : null, avg,
    len: lens.length ? Math.round(median(lens)) : null, next: last && avg ? addDays(last, avg) : null };
}
// Period days plus the 2 days before each start, when cramps and stomach trouble often begin.
function periodWindow() {
  const w = new Set(periodDays());
  periodStarts().forEach(s => { w.add(addDays(s, -1)); w.add(addDays(s, -2)); });
  return w;
}
function periodRow(date, day) {
  if (!periodOn()) return '';
  const c = cycleInfo(date);
  if (day.period) return `<section class="period-row on"><div class="pr-top"><span>🌸 Period${c.day ? ` <span class="muted">· day ${c.day}</span>` : ''}</span><button class="pr-end" data-act="period" data-f="off">It ended</button></div>
    <div class="pr-flow">${PERIOD_FEELS.map(([k, , l]) => `<button class="pr-tag ${(day.periodFeel || []).includes(k) ? 'on' : ''}" data-act="periodFeel" data-k="${k}">${l}</button>`).join('')}</div></section>`;
  // The day after a period day, ask once instead of assuming either way.
  if (day.period === undefined && db.get('days', addDays(date, -1))?.period) return `<div class="period-row"><span class="grow">🌸 Still on your period?</span>
    <button class="pr-end" data-act="period" data-f="on">Yes</button><button class="pr-end" data-act="period" data-f="off">It ended</button></div>`;
  const soon = c.next && date >= dateStr() ? daysBetween(date, c.next) : null;
  const hint = soon != null && soon >= 0 && soon <= 4 ? (soon === 0 ? 'may start today' : `may start in ~${soon} day${soon === 1 ? '' : 's'}`) : c.day && c.day <= 60 ? `cycle day ${c.day}` : '';
  return `<button class="period-row" data-act="period" data-f="on"><span>🌸 Period</span><span class="muted small grow">${hint}</span><span class="link">Log</span></button>`;
}
function setPeriod(f) {
  const d = { ...(db.get('days', ui.date) || { id: ui.date, date: ui.date }) };
  // 'off' records that it ended, so tomorrow doesn't ask again.
  if (f === 'on') d.period = true; else { d.period = false; delete d.periodFeel; }
  db.put('days', d);
}
function togglePeriodFeel(k) {
  const d = { ...(db.get('days', ui.date) || { id: ui.date, date: ui.date }) };
  const on = new Set(d.periodFeel || []);
  on.has(k) ? on.delete(k) : on.add(k);
  d.periodFeel = [...on];
  db.put('days', d);
}
// "3 of 7 stomach logs were during or right before your period"
function periodShare(list, what) {
  if (!periodOn() || list.length < 3 || !periodStarts().length) return '';
  const w = periodWindow(), n = list.filter(e => w.has(e.date)).length;
  return n >= 2 ? `<div class="fact"><span>🌸</span><div><b>${n} of ${list.length}</b> ${what} were during or right before your period</div></div>` : '';
}
function cycleTrends() {
  if (!periodOn()) return '';
  const c = cycleInfo();
  if (!c.starts.length) return '';
  const fc = new Map();
  db.list('days').forEach(d => (d.periodFeel || []).forEach(k => fc.set(k, (fc.get(k) || 0) + 1)));
  const feelTop = [...fc.entries()].filter(([k]) => PERIOD_FEELS.some(f => f[0] === k)).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const short = d => parseDate(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `<section class="card gut-trends">
    <div class="card-head"><h3>${lab('🌸', 'flower')}Cycle</h3></div>
    <div class="big-stats"><div><b>${c.avg ?? '–'}</b><span>avg cycle (days)</span></div><div><b>${c.len ?? '–'}</b><span>avg period (days)</span></div><div><b>${c.day ?? '–'}</b><span>cycle day</span></div></div>
    <div class="facts">
      <div class="fact"><span>📅</span><div>Last started <b>${short(c.last)}</b>${c.next ? ` · next around <b>${short(c.next)}</b>` : ''}</div></div>
      ${periodShare(db.list('stomach'), 'stomach logs')}
      ${periodShare(db.list('feel'), 'feeling-off check-ins')}
    </div>
    ${!c.avg ? `<p class="muted small">Shows your usual cycle after a couple of periods.</p>` : ''}
    ${feelTop.length ? `<p class="small">Usually: ${feelTop.map(([k, n]) => { const f = PERIOD_FEELS.find(x => x[0] === k); return `<b>${f[2].toLowerCase()}</b> (${n})`; }).join(', ')}</p>` : ''}
  </section>`;
}

// ---------- notifications ----------
// A short list on purpose: at most a few a day, nothing after bedtime.
const NOTIFS = [
  ['n_bed', '🌙 Bedtime', "30 minutes before that night's planned bedtime.", true],
  ['n_week', '📊 Weekly recap', 'Sunday at 6 PM, when your week card is ready.', true],
  ['n_win', '🏆 Wins', 'A congrats right after the Pilots win.', true],
  ['n_game', '🏀 Game days', 'The morning of each game, with who you play and when.', true],
  ['n_prep', '🥡 Meal prep', "Once, when you're down to your last container.", true],
  ['n_gwater', '💧 Game-day water', "Two and a half hours before tip-off, if you're not near your water goal yet.", true],
  ['n_refuel', '🥛 Post-game refuel', "About half an hour after the final buzzer, if you haven't eaten yet.", true],
  ['n_due', '📚 Due tomorrow', "The night before something's due, if it's not checked off yet.", true],
  ['n_meds', '💊 Meds reminder', "Only if they're not checked off yet.", true],
  ['n_period', '🌸 Period heads-up', 'The evening before it might start. The lock screen just says "Heads-up".', false],
];
const hmMinus = (t, m) => { const x = +t.slice(0, 2) * 60 + +t.slice(3) - m; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
// Morning meds remind between 5 AM and 1 PM only; anything else saved (old versions
// stored other values) falls back to 9 AM, so the reminder can't fire overnight.
const medsAm = () => [profile()?.medsAm, profile()?.medsTime].find(v => /^\d{2}:\d{2}$/.test(v || '') && v >= '05:00' && v <= '13:00') || '09:00';
const medsPm = () => profile()?.medsPm || '20:00';
const nOn = k => profile()?.[k] ?? NOTIFS.find(n => n[0] === k)[3];
const shownNotifs = () => NOTIFS.filter(n => n[0] !== 'n_period' || periodOn());
const allNotifsOn = () => shownNotifs().every(n => nOn(n[0]));
function notifyItems() {
  const t = dateStr(), items = [];
  // Easter egg: no setting for this one.
  items.push({ id: 'wish', at: '11:11', ttl: 60, close: 60, keep: 1, title: '11:11', body: '🌠' });
  if (nOn('n_bed')) for (let i = -1; i < 8; i++) {
    const d = addDays(t, i), b = bedGoal(d), at = fromMin(toMin(b) - 30), on = at < '12:00' ? addDays(d, 1) : d;
    if (on > t || (on === t && at > timeStr())) items.push({ id: 'bed-' + d, date: on, at, ttl: 1800, keep: 30 + sleepGoal(), title: '🌙 Bedtime in 30 min', body: `Bed by ${fmtTime(b)} to get your sleep in.` });
  }
  if (nOn('n_game')) GAMES.filter(g => g.date >= t && !g.postponed).slice(0, 10).forEach(g =>
    items.push({ id: 'game-' + g.date, date: g.date, at: g.time && g.time < '12:00' ? hmMinus(g.time, 180) : '09:00', ttl: 10800, keep: 900, title: '🏀 GAME DAY', body: `${vsAt(g)} ${g.opp} · ${gameTime(g)}${g.venue ? ` · ${g.venue}` : ''}` }));
  if (nOn('n_week')) { const dow = parseDate(t).getDay(), sun = addDays(t, (7 - dow) % 7); items.push({ id: 'week-' + sun, date: sun, at: '18:00', ttl: 10800, keep: 360, open: 'wrapped', title: '📊 Your week', body: 'Sleep, recovery and fueling, all in one card.' }); }
  // Game-day water: 2.5 hours before tip-off (her phone's time), skipped once she's at 60% of her goal.
  if (nOn('n_gwater')) GAMES.filter(g => g.date >= t && g.time && !g.postponed && !g.result).slice(0, 10).forEach(g => {
    const at = hmMinus(g.time, 150), wet = g.date === t && (db.get('days', t)?.water || 0) >= goals().water * 0.6;
    if (at >= '06:00' && (g.date > t || at > timeStr())) items.push({ id: 'gwater-' + g.date, date: g.date, at, ttl: 5400, keep: 180, skip: wet ? [t] : [], title: '💧 Water before tip-off', body: `${vsAt(g)} ${g.opp} at ${gameTime(g, true)}. Get some water in now.` });
  });
  // Post-game refuel: ~30 min after the final buzzer (tip-off + 2.5 h), never past bedtime.
  if (nOn('n_refuel')) GAMES.filter(g => g.date >= t && g.time && !g.postponed && !g.result).slice(0, 10).forEach(g => {
    const at = refuelAt(g);
    if (!at || (g.date === t && at <= timeStr())) return;
    items.push({ id: 'refuel-' + g.date, date: g.date, at, ttl: 3600, keep: 90, skip: g.date === t && ateAfter(t, at) ? [t] : [], title: '🥛 Refuel now', body: `Carbs and protein in the next hour help you recover. Easy one: ${refuelIdea(g)}.` });
  });
  if (nOn('n_due')) for (let i = 0; i < 7; i++) {
    const d = addDays(t, i), due = db.list('todos').filter(x => !x.done && x.due === addDays(d, 1));
    // 8 PM, or two hours before bed on an early night.
    const at = [fromMin(toMin(bedGoal(d)) - 120), '20:00'].sort()[0];
    if (due.length && (d > t || at > timeStr())) items.push({ id: 'due-' + d, date: d, at, ttl: 7200, keep: 720, title: '📚 Due tomorrow', body: due.length === 1 ? due[0].title : `${due[0].title} and ${due.length - 1} more` });
  }
  const meds = medList();
  if (nOn('n_meds') && meds.length) {
    const taken = db.get('days', t)?.meds || {}, am = meds.filter(m => medWhen(m) !== 'Night'), pm = meds.filter(m => medWhen(m) === 'Night');
    if (am.length) items.push({ id: 'meds-am', at: medsAm(), ttl: 7200, keep: 720, skip: am.every(m => taken[m.id]) ? [t] : [], title: '💊 Morning meds', body: "Not checked off yet today." });
    if (pm.length) items.push({ id: 'meds-pm', at: medsPm(), ttl: 7200, keep: 360, skip: pm.every(m => taken[m.id]) ? [t] : [], title: '💊 Night meds', body: "Not checked off yet tonight." });
  }
  const preps = activePreps(), left = preps.reduce((a, p) => a + p.left, 0);
  if (nOn('n_prep') && left > 0 && left <= 1) {
    // Pick the day once so it can't turn into a daily nag.
    const key = preps.map(p => p.id).join(',');
    let note = {};
    try { note = JSON.parse(localStorage.getItem('pulsePrepNote') || '{}'); } catch {}
    if (note.key !== key) { note = { key, date: timeStr() < '17:00' ? t : addDays(t, 1) }; try { localStorage.setItem('pulsePrepNote', JSON.stringify(note)); } catch {} }
    if (note.date >= t) items.push({ id: 'prep', date: note.date, at: '17:00', ttl: 14400, keep: 360, title: '🥡 Last meal-prep container', body: 'Might be time to cook a new batch.' });
  }
  if (nOn('n_period') && periodOn()) {
    const c = cycleInfo();
    const eve = c.next && addDays(c.next, -1);
    if (eve && eve >= t) items.push({ id: 'period', date: eve, at: fromMin(toMin(bedGoal(eve)) - 120), ttl: 7200, keep: 720, title: 'Heads-up', body: '🌸 Might start tomorrow.' });
  }
  return items;
}
// Tip-off + 2.5 h in her phone's time, or null when that lands after bedtime or past midnight.
const refuelAt = g => {
  const m = dayMin(g.time) + 150;
  if (m >= 24 * 60 - 15) return null;
  const at = dayClock(m), bed = bedGoal(g.date);
  return bed > '12:00' && at >= bed ? null : at;
};
// She already ate something after the game: no need to ping.
const ateAfter = (d, at) => db.list('entries').some(e => e.date === d && e.time && e.time >= hmMinus(at, 30));
// Same pick as the game-day card: her own high-protein, high-carb foods first.
const refuelIdea = g => {
  const bad = new Set([...gutSuspects().values()].map(f => f.name));
  const list = [...herFoods(m => m.p >= 25 && m.c >= 30, bad).filter(n => !/\b(dinner|lunch|breakfast|meal|buffet)\b/i.test(n)), 'chocolate milk', 'a GF turkey wrap', 'a rice bowl with chicken'];
  const seed = [...g.date].reduce((a, c) => a + c.charCodeAt(0), 0);
  return list[(seed + 3) % list.length];
};
// Notifications she's already taken care of: meds checked off, or the night's sleep logged.
function handledNotes() {
  const t = dateStr(), y = addDays(t, -1), taken = db.get('days', t)?.meds || {}, meds = medList();
  const done = [];
  if (meds.filter(m => medWhen(m) !== 'Night').every(m => taken[m.id])) done.push('meds-am');
  if (meds.filter(m => medWhen(m) === 'Night').every(m => taken[m.id])) done.push('meds-pm');
  if (db.get('days', t)?.sleepMin || timeStr() > '05:00') done.push('bed-' + y);
  if (!db.list('todos').some(x => !x.done && x.due === addDays(t, 1))) done.push('due-' + t);
  if ((db.get('days', t)?.water || 0) >= goals().water * 0.6) done.push('gwater-' + t);
  { const g = GAMES.find(x => x.date === t && x.time), at = g && refuelAt(g); if (at && ateAfter(t, at)) done.push('refuel-' + t); }
  return done;
}
let notifyTimer;
function scheduleNotify(ms = 1500) {
  if (NEW || (DEMO && !DEV)) return;
  clearTimeout(notifyTimer);
  notifyTimer = setTimeout(() => {
    notify.clearStale(handledNotes());
    notify.saveSchedule(notifyItems(), { wins: nOn('n_win') }).catch(() => {});
  }, ms);
}
async function turnOnNotify() {
  if (NEW || (DEMO && !DEV)) return toast('Notifications are off here', 'This is a test version', 'tip');
  try { await notify.turnOn(); ui.notifyOn = true; toast('Notifications on', '', 'bell'); scheduleNotify(0); queueRender(); }
  catch (e) { toast(e.message, '', 'oops'); }
}
function notifyCard() {
  const intro = ui.notifyOn ? 'On. Never more than a few a day, and nothing after bedtime.'
    : !notify.installed() ? 'Add Pulse to your Home Screen first, then turn these on here.'
    : 'A few quiet reminders. Never more than a few a day.';
  return `<section class="card notify-card">
    <h3>${lab('🔔', 'bell')}Notifications</h3>
    <p class="muted small">${intro}</p>
    ${ui.notifyOn ? '' : `<button class="btn primary full" data-act="notifyOn">Turn on notifications</button>`}
    ${DEV ? `<button class="btn soft full mt" data-act="testNote">Send a test notification</button><p class="muted tiny center">Dev only. Reminders here come from the sample data.</p>` : ''}
    <button class="switch-row all-row" data-act="toggleAll"><span class="grow"><b>All reminders</b><div class="muted tiny">Turn every one below on or off at once.</div></span><span class="tick ${allNotifsOn() ? 'on' : ''}">${allNotifsOn() ? '✓' : ''}</span></button>
    ${NOTIFS.filter(n => n[0] !== 'n_period' || periodOn()).map(([k, l, sub, def]) => switchRow(k, l, sub, def) + (k === 'n_meds' && nOn('n_meds') ? medsTimeRow() : '')).join('')}
  </section>`;
}
// Two plain dropdowns instead of a clock: "Morning meds: 9:00 AM".
function medsTimeRow() {
  const meds = medList();
  if (!meds.length) return `<button class="btn soft full mb" data-act="editMeds">💊 Add your meds first</button>`;
  const opts = (from, to, cur) => { let o = ''; for (let m = from; m <= to; m += 30) { const v = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; o += `<option value="${v}" ${v === cur ? 'selected' : ''}>${fmtTime(v)}</option>`; } return o; };
  const row = (label, key, html) => `<div class="kv-row remind-row"><span>${label}</span><select class="time-in" data-change="${key}" aria-label="${label.replace(/^\S+\s/, '')} time">${html}</select></div>`;
  return `<div class="remind">
    ${meds.some(m => medWhen(m) !== 'Night') ? row('☀️ Morning meds', 'medsAm', opts(300, 780, medsAm())) : ''}
    ${meds.some(m => medWhen(m) === 'Night') ? row('🌙 Night meds', 'medsPm', opts(960, 1410, medsPm())) : ''}
  </div>`;
}
// If the app is open at 11:11 AM, a small note shows for that minute only.
function wishCheck() {
  const el = $('.wish-bar'), show = timeStr() === '11:11' && ui.wishGone !== dateStr();
  if (show && !el) {
    const b = document.createElement('button');
    b.className = 'wish-bar drop'; b.innerHTML = '<span class="drop-ic"><span class="keep-emo">🌠</span></span><span class="drop-t"><b>11:11</b><span>Make a wish</span></span>';
    b.onclick = () => { ui.wishGone = dateStr(); b.remove(); };
    document.body.appendChild(b);
  } else if (!show && el) el.remove();
}
setInterval(wishCheck, 5000);

// ---------- readiness (Whoop-style "how hard to go today") ----------
function readiness(date) {
  const day = db.get('days', date) || {}, need = sleepNeed(addDays(date, -1)).min;
  if (day.recovery == null && day.sleepMin == null) return null;
  const rec = day.recovery, pct = day.sleepMin != null ? day.sleepMin / need : null;
  let level = rec != null ? (rec >= 67 ? 2 : rec >= 34 ? 1 : 0) : pct >= 0.95 ? 2 : pct >= 0.8 ? 1 : 0;
  if (pct != null && pct < 0.8) level = Math.min(level, 1);
  const prev = db.get('days', addDays(date, -1)) || {}, game = gameOn(date);
  const facts = [rec != null && `💚 ${rec}% recovery`, day.sleepMin != null && `😴 ${fmtSleep(day.sleepMin)} of ${fmtSleep(need)} last night`, prev.strain != null && `⚡ ${prev.strain} strain yesterday`].filter(Boolean);
  const L = [
    { cls: 'red', t: 'Take it easier', d: rotateDaily('rd-r', ['Skip the extras. Fuel, fluids, early bed.', 'Your body is asking for an easy one. Eat well and get to bed early.', 'Recovery day energy. Extra water and a real dinner help most.', 'Go easy where you can today, and keep the fuel coming.']) },
    { cls: 'yellow', t: 'Steady', d: rotateDaily('rd-y', ['Normal day. No need for extra.', 'A regular day. Keep doing your thing.', 'Middle of the road today. Fuel and sleep keep it there.', 'Solid enough. Nothing extra needed.']) },
    { cls: 'green', t: 'Ready to go', d: rotateDaily('rd-g', ['Good day to push it.', 'You\'re recovered. Make it count.', 'Body\'s ready. Good day for a hard session.', 'Green light today.', 'Fully charged. Go get it.']) }][level];
  return { ...L, facts, game: game && !game.result ? `🏀 Carbs every meal + a GF snack 2 to 3 hrs before tip.` : '' };
}
function readinessCard(date) {
  if (date !== dateStr()) return '';
  const r = readiness(date);
  if (!r) return '';
  return `<section class="card readiness ${r.cls}"><div class="ready-top"><span class="ready-dot"></span><b>${r.t}</b><span class="muted small grow">Today's readiness</span></div>
    <p class="small">${r.d}</p><div class="ready-facts">${r.facts.map(f => `<span>${f}</span>`).join('')}</div>${r.game ? `<p class="small mt">${r.game}</p>` : ''}</section>`;
}

// ---------- weekly recap (Sunday and Monday) ----------
function weekRange(date) {
  const dow = parseDate(date).getDay();
  if (dow === 0) return [addDays(date, -6), date];
  if (dow === 1) return [addDays(date, -7), addDays(date, -1)];
  return null;
}
function weekStats([from, to]) {
  const dates = []; for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  const g = goals(), days = dates.map(d => db.get('days', d) || {});
  const tots = dates.map(d => { const e = dayEntries(d); return e.length ? sumMacros(e.map(x => x.macros)) : null; }).filter(Boolean);
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const sleeps = days.map(d => d.sleepMin).filter(x => x != null), recs = days.map(d => d.recovery).filter(x => x != null);
  const beds = days.map((d, i) => d.bed ? { ...d, date: dates[i] } : null).filter(Boolean);
  return {
    sleep: avg(sleeps), sleepN: sleeps.length, nearBed: beds.filter(nearPlan).length, bedN: beds.length, rec: avg(recs),
    foodDays: tots.length, cal: avg(tots.map(t => t.cal)), protein: tots.filter(t => t.p >= g.p * 0.95).length,
    water: days.filter(d => d.water >= g.water).length, stomach: db.list('stomach').filter(e => e.date >= from && e.date <= to).length,
    train: days.reduce((a, d) => a + actsOf(d).filter(x => x !== 'rest').length, 0),
    games: GAMES.filter(x => x.date >= from && x.date <= to && x.result?.startsWith('W')).map(x => `W ${vsAt(x)} ${x.opp}`),
    waterOz: days.reduce((a, d) => a + (d.water || 0), 0), logged: tots.length,
    todos: db.list('todos').filter(x => x.done && x.due >= from && x.due <= to).length,
    brick: dates.reduce((a, d) => a + brickOn(d), 0),
    caf: dates.reduce((a, d) => a + dayEntries(d).reduce((x, e) => x + cafOf(e), 0), 0),
    journal: days.filter(d => d.notes || d.photos?.length).length,
    pain: avg(db.list('injuries').filter(x => x.date >= from && x.date <= to).map(x => x.pain)),
    newFoods: db.list('foods').filter(f => { const first = db.list('entries').filter(e => e.refId === f.id).map(e => e.date).sort()[0]; return first && first >= from && first <= to; }).map(f => f.name),
    bestCal: tots.length ? Math.max(...tots.map(x => x.cal)) : null,
  };
}
const lastWeek = ([from, to]) => weekStats([addDays(from, -7), addDays(to, -7)]);
// "+40m vs last week", "2 more than last week" and so on.
function vsLast(now, before, fmtV = v => fmt(v), unit = '') {
  if (now == null || before == null) return '';
  const d = now - before;
  if (Math.abs(d) < 0.5) return 'same as last week';
  return `${d > 0 ? '+' : '−'}${fmtV(Math.abs(d))}${unit} vs last week`;
}
function weekCard(date) {
  // Ready Sunday at 6 PM, when the week is basically done (same time as the reminder), through Monday.
  const range = date === dateStr() && !(parseDate(date).getDay() === 0 && timeStr() < '18:00') && weekRange(date);
  if (!range || profile()?.['weekSeen-' + range[1]]) return '';
  const w = weekStats(range), g = goals();
  if (!w.foodDays && !w.sleepN) return '';
  const lw = lastWeek(range);
  const good = [], tryNext = [];
  if (w.bedN && w.nearBed >= w.bedN - 1) good.push(`On your bedtime plan ${w.nearBed} of ${w.bedN} nights`); else if (w.bedN) tryNext.push(`Bed on plan ${w.nearBed} of ${w.bedN} nights. Wind down at the 30-min reminder.`);
  if (w.foodDays && w.protein >= w.foodDays - 1) good.push(`Hit protein ${w.protein} of ${w.foodDays} days`); else if (w.foodDays) tryNext.push(`Protein hit ${w.protein} of ${w.foodDays} days. Add a shake after practice.`);
  if (w.cal != null && w.cal < g.cal * 0.9) tryNext.unshift(`Averaged ${fmt(w.cal)} cal, under your ${fmt(g.cal)} goal. Add a snack on heavy days.`);
  if (!w.stomach && w.foodDays >= 4) good.push('No stomach trouble all week');
  if (w.sleep != null && w.sleep >= sleepGoal() - 10) good.push(`Averaged ${fmtSleep(w.sleep)} of sleep`); else if (w.sleep != null) tryNext.push(`Sleep averaged ${fmtSleep(w.sleep)}, goal is ${fmtSleep(sleepGoal())}.`);
  if (w.water < 4 && w.foodDays >= 4) tryNext.push(`Hit your water goal ${w.water} of 7 days.`);
  if (w.sleep != null && lw.sleep != null && w.sleep - lw.sleep >= 15) good.push(`Slept ${fmtSleep(w.sleep - lw.sleep)} more a night than last week`);
  if (w.protein > lw.protein && lw.foodDays) good.push(`${w.protein - lw.protein} more protein day${w.protein - lw.protein === 1 ? '' : 's'} than last week`);
  if (w.todos >= 3) good.push(`Checked off ${w.todos} to-dos`);
  if (w.water >= 5) good.push(`Water goal ${w.water} of 7 days`);
  if (w.logged === 7) good.push('Logged every single day');
  if (w.journal >= 3) good.push(`Journaled ${w.journal} days`);
  if (w.brick >= 120) good.push(`${dur(w.brick)} with your phone bricked`);
  if (w.pain != null && lw.pain != null && lw.pain - w.pain >= 1) good.push(`Pain down from ${fmt(lw.pain)} to ${fmt(w.pain)} on average`);
  const short = d => parseDate(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const sameMonth = parseDate(range[0]).getMonth() === parseDate(range[1]).getMonth();
  const span = `${short(range[0])} – ${sameMonth ? parseDate(range[1]).getDate() : short(range[1])}`;
  // Headline: the week's best line, and the win if there was one.
  const win = GAMES.find(x => x.date >= range[0] && x.date <= range[1] && x.result?.startsWith('W'));
  const best = good.length ? rotateDaily('wk-good1-' + range[1], good) : `${w.logged} day${w.logged === 1 ? '' : 's'} logged`;
  const lead = `${esc(best)}${win ? `, and a <em>win over ${esc(win.opp)}</em>` : ''}`;
  // Sleep across the seven nights, against her goal, with game day marked.
  const dates = []; for (let x = range[0]; x <= range[1]; x = addDays(x, 1)) dates.push(x);
  const sl = dates.map(x => db.get('days', x)?.sleepMin ?? null), goal = sleepGoal(), have = sl.filter(v => v != null);
  let chart = '';
  if (have.length >= 3) {
    const lo = Math.min(goal, ...have) - 40, hi = Math.max(goal, ...have) + 20, X = k => 14 + k * (293 / 6), Y = v => 104 - (v - lo) / (hi - lo) * 92;
    const pts = sl.map((v, k) => v == null ? null : [X(k), Y(v)]).filter(Boolean);
    let ln = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let k = 1; k < pts.length; k++) { const [x0, y0] = pts[k - 1], [x1, y1] = pts[k], cx = (x0 + x1) / 2; ln += ` C${cx.toFixed(1)} ${y0.toFixed(1)},${cx.toFixed(1)} ${y1.toFixed(1)},${x1.toFixed(1)} ${y1.toFixed(1)}`; }
    const gd = new Set(dates.map((x, k) => gameOn(x) ? k : -1).filter(k => k >= 0)), gy = Y(goal);
    chart = `<svg class="wk-chart" viewBox="0 0 321 128" role="img" aria-label="Sleep each night this week">
      <line class="wk-base" x1="0" y1="104" x2="321" y2="104"/><line class="wk-goal" x1="0" y1="${gy.toFixed(1)}" x2="321" y2="${gy.toFixed(1)}"/><text x="0" y="${(gy - 6).toFixed(1)}">${fmtSleep(goal).replace(' 00m', '')} goal</text>
      <path class="wk-area" d="${ln} L${pts[pts.length - 1][0].toFixed(1)} 104 L${pts[0][0].toFixed(1)} 104 Z"/><path class="wk-ln" d="${ln}"/>
      ${sl.map((v, k) => v == null ? '' : `<circle class="${gd.has(k) ? 'wk-gd' : 'wk-dot'}" cx="${X(k).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="${gd.has(k) ? 4.5 : 3.5}"/>`).join('')}
      ${dates.map((x, k) => `<text class="${gd.has(k) ? 'g' : ''}" x="${X(k).toFixed(1)}" y="122" text-anchor="middle">${gd.has(k) ? 'Game' : parseDate(x).toLocaleDateString('en-US', { weekday: 'narrow' })}</text>`).join('')}
    </svg>`;
  }
  const vs = (now, before, f, unit = '') => { if (now == null || before == null) return ''; const dd = now - before; if (Math.abs(dd) < 0.5) return 'same as last week'; return `<span class="${dd > 0 ? 'up' : 'down'}">${dd > 0 ? '+' : '−'}${f(Math.abs(dd))}${unit}</span> vs last week`; };
  const mins = v => v >= 60 ? fmtSleep(Math.round(v)) : `${Math.round(v)} min`;
  const trio = [
    w.sleep != null && `<div><b>${fmtSleep(w.sleep)}</b><span>avg sleep<br>${vs(w.sleep, lw.sleep, mins)}</span></div>`,
    w.foodDays && `<div><b>${w.protein} of ${w.foodDays}</b><span>protein days<br>${lw.foodDays ? vs(w.protein, lw.protein, v => fmt(v)) : ''}</span></div>`,
    w.rec != null ? `<div><b>${Math.round(w.rec)}%</b><span>avg recovery<br>${vs(w.rec, lw.rec, v => Math.round(v), ' pts')}</span></div>`
      : w.cal != null && `<div><b>${fmt(w.cal)}</b><span>avg cal<br>goal ${fmt(g.cal)}</span></div>`,
  ].filter(Boolean).join('');
  return `<section class="card week-card wk2"><button class="pr-x" data-act="weekDone" data-d="${range[1]}" aria-label="Close">✕</button>
    <div class="wk2-kick">Your week · ${span}</div>
    <p class="wk2-lead">${lead}</p>
    ${chart}
    ${trio ? `<div class="wk2-trio">${trio}</div>` : ''}
    ${tryNext[0] ? `<div class="wk2-note">${icon('target')}<span><b>Next week</b> · ${esc(tryNext[0])}</span></div>` : ''}
    <div class="wk2-cta">${DEMO || parseDate(date).getDay() === 0 ? `<button class="btn primary grow" data-act="wrapped" data-from="${range[0]}" data-to="${range[1]}">${icon('play')} Watch your week</button>` : ''}
      <button class="link wk2-ask" data-act="ask" data-q="How did my week go? What should I focus on this week?">Ask Pulse</button></div>
  </section>`;
}

// The new look's "Watch your week" (story.js plays it). This gathers everything the week has.
function openStory(from, to) {
  if (document.querySelector('.wrapped')) return;
  const dates = []; for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  const g = goals(), inWeek = x => x.date >= from && x.date <= to, dn = (d, w) => parseDate(d).toLocaleDateString('en-US', { weekday: w });
  const short = d => parseDate(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), sameM = parseDate(from).getMonth() === parseDate(to).getMonth();
  const days = dates.map(d => {
    const x = db.get('days', d) || {}, e = dayEntries(d), t = e.length ? sumMacros(e.map(y => y.macros)) : null, pv = addDays(d, -1);
    return { l: dn(d, 'narrow'), l2: dn(d, 'short'), full: dn(d, 'long'), nl: dn(pv, 'narrow'), nl2: dn(pv, 'short'), night: `${dn(pv, 'long')} night`,
      sleep: x.sleepMin ?? null, bed: x.bed ? toMin(x.bed) : null, near: !!x.bed && nearPlan({ ...x, date: d }), water: x.water || 0, rec: x.recovery ?? null, active: x.active || 0,
      p: t?.p ?? null, logged: !!t, acts: actsOf(x).filter(a => a !== 'rest').length, won: !!gameOn(d)?.result?.startsWith('W') };
  });
  // Foods she logged by name, most often first, with a photo when there is one.
  const seen = new Map(), eaten = [], shot = e => e.photo || db.get(e.kind === 'recipe' ? 'recipes' : 'foods', e.refId)?.photo || '';
  db.list('entries').filter(inWeek).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))).forEach(e => {
    const f = { name: e.name, e: foodEmoji(e.name, '🍽️'), photo: shot(e) };
    eaten.push(f); if (e.kind === 'quick') return;
    const o = seen.get(e.name) || { ...f, n: 0 }; o.n++; seen.set(e.name, o);
  });
  const w = weekStats([from, to]), games = GAMES.filter(x => inWeek(x) && x.result), gm = games.find(x => x.result.startsWith('W')) || games[games.length - 1];
  const [, wl, us, them] = gm?.result.match(/^([WL])\s*(\d+)\s*[-–]\s*(\d+)/) || [];
  const tip = w.cal != null && w.cal < g.cal * 0.9 ? 'a snack after practice' : w.foodDays && w.protein < w.foodDays - 1 ? 'a shake after practice' : w.sleep != null && w.sleep < sleepGoal() - 10 ? 'lights out 30 minutes earlier' : w.water < 4 ? 'a water bottle at every class' : 'keep this going';
  const recs = dates.map(d => db.get('days', d)).filter(Boolean);
  const st = playStory({
    name: firstName(), number: profile()?.number || '11', span: `${short(from)} – ${sameM ? parseDate(to).getDate() : short(to)}`, week: Math.floor(parseDate(from) / 6048e5), tip,
    goals: { p: g.p, water: g.water, sleep: sleepGoal() }, days, w, lw: lastWeek([from, to]), eaten,
    foods: [...seen.values()].sort((a, b) => b.n - a.n), newFoods: [...new Set(w.newFoods)].map(n => ({ name: n, e: foodEmoji(n, '🍽️'), photo: db.list('foods').find(f => f.name === n)?.photo || '' })),
    todos: db.list('todos').filter(x => x.done && x.due >= from && x.due <= to), acts: dates.flatMap(d => actsOf(db.get('days', d)).filter(a => a !== 'rest').map(a => ({ label: trainLabel(a), day: dn(d, 'narrow') }))),
    game: wl ? { us: +us, them: +them, win: wl === 'W', opp: gm.opp, home: gm.home, venue: gm.venue, day: dn(gm.date, 'long'), logo: 'icons/icon-192.png', oppLogo: teamLogo(gm) } : null, gamesN: games.length,
    words: recs.reduce((a, d) => a + (d.notes || '').split(/\s+/).filter(Boolean).length, 0), steps: recs.reduce((a, d) => a + (d.steps || 0), 0), streak: streak(), bedPlan: toMin(bedGoal(addDays(to, -1))),
  }, { calm: calmMotion(), buzz, dev: DEV, look: DEV ? +PV.get('look') || 0 : 0 });
  if (DEV) window.__story = st; // for testing
}

// Weekly "Wrapped" in the old look: a tap-through story of the week. Slides with no data are
// skipped. Numbers count up, visuals grow in, emojis float, and big moments
// get confetti.
function openWrapped(from, to) {
  if (NEWLOOK) return openStory(from, to);
  const w = weekStats([from, to]), dates = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  const days = dates.map(d => ({ ...(db.get('days', d) || {}), date: d }));
  const wd = d => parseDate(d).toLocaleDateString('en-US', { weekday: 'long' });
  const best = k => days.filter(d => d[k] != null).sort((a, b) => b[k] - a[k])[0];
  const counts = new Map();
  db.list('entries').forEach(e => { if (e.date >= from && e.date <= to && e.kind !== 'quick') counts.set(e.name, (counts.get(e.name) || 0) + 1); });
  const fav = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const short = d => parseDate(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const sleepStr = v => fmtSleep(Math.round(v));
  const lw = lastWeek([from, to]), slides = [], wk = from.replace(/-/g, '');
  const say = (k, list) => rotate('wr-' + k, list);
  slides.push({ c: 'w1 wt-intro', fx: ['💜', '✨', '🏀'], k: say('intro', ['Your week in review', 'Here\'s your week', 'Week recap', 'How the week went', 'Your last 7 days']), big: esc(firstName()), sub: `${short(from)} – ${short(to)}`, foot: say('intro-f', ['Tap to go through it', 'Tap through', 'Tap the right side to go on']), art: '<div class="wr-orb">🏀</div>' });
  const pool = [];
  if (w.sleepN) {
    const b = best('sleepMin'), goal = sleepGoal(), max = Math.max(goal, ...days.map(d => d.sleepMin || 0)) + 15, lo = 300;
    const hgt = m => Math.max(0, Math.min(1, (m - lo) / (max - lo)));
    const bars = days.map((d, i) => `<div class="wr-bar ${d.sleepMin >= goal - 10 ? 'hit' : ''}"><i style="--h:${d.sleepMin ? Math.max(0.04, hgt(d.sleepMin)) : 0};--d:${0.3 + i * 0.08}s"></i><span>${parseDate(addDays(d.date, -1)).toLocaleDateString('en-US', { weekday: 'narrow' })}</span></div>`).join('');
    const good = w.sleep >= goal - 10;
    pool.push({ score: 9, c: 'w2 wt-sleep', fx: ['💤', '🌙', '⭐'], k: say('sleep', ['😴 Sleep', '😴 How you slept', '🌙 Your nights', '😴 Rest']), count: [w.sleep, sleepStr], sub: 'average a night', stamp: good ? 'Sleep goal ✓' : '',
      art: `<div class="wr-bars7" style="--goal:${hgt(goal)}">${bars}<div class="wr-goal"></div></div>`,
      foot: `Best night: <b>${fmtSleep(b.sleepMin)}</b>, ${wd(addDays(b.date, -1))} night${lw.sleep != null ? `<br>${vsLast(w.sleep, lw.sleep, v => v >= 60 ? fmtSleep(Math.round(v)) : `${Math.round(v)} min`)}` : ''}`, party: good });
  }
  if (w.foodDays) {
    const pct = w.protein / w.foodDays, C = 2 * Math.PI * 54;
    pool.push({ score: 8, c: 'w3 wt-protein', fx: ['🥩', '💪', '🍗'], k: say('protein', ['🥩 Protein', '💪 Protein days', '🥩 Protein check']), count: [w.protein, x => `${Math.round(x)}/${w.foodDays}`], sub: 'days you hit your protein goal', stamp: pct >= 0.8 ? 'Protein goal ✓' : '',
      art: `<svg class="wr-ring" viewBox="0 0 120 120"><circle cx="60" cy="60" r="54"/><circle class="fill" cx="60" cy="60" r="54" style="--c:${C};--o:${C * (1 - pct)}"/></svg>`,
      foot: `${fmt(w.cal)} cal a day on average${lw.foodDays ? `<br>${w.protein - lw.protein > 0 ? `${w.protein - lw.protein} more than last week` : w.protein === lw.protein ? 'Same as last week' : `${lw.protein - w.protein} fewer than last week`}` : ''}`, party: pct >= 0.8 });
  }
  if (w.waterOz >= 100) pool.push({ score: 5, c: 'w2 wt-water', fx: ['💧', '🥤', '💦'], k: say('water', ['💧 Water', '💧 Hydration', '💧 Sip count']), count: [w.waterOz, x => fmt(x)], sub: 'ounces this week',
    foot: `Goal hit <b>${w.water}</b> of 7 days${w.waterOz >= 128 ? `<br>That's about ${fmt(w.waterOz / 128)} gallons` : ''}`, art: '<div class="wr-orb">💧</div>', party: w.water >= 5 });
  if (fav && fav[1] >= 2) pool.push({ score: 6, c: 'w4 wt-food', fx: ['🍽️', '😋', '🔥'], k: say('fav', ['🍽️ Your go-to', '😋 On repeat', '🍽️ Most logged', '😋 Can\'t stop, won\'t stop']), big: esc(fav[0]), sub: `you had it <b>${fav[1]}×</b> this week`, foot: '', art: `<div class="wr-orb spin">${foodEmoji(fav[0], '😋')}</div>` });
  if (w.newFoods.length) pool.push({ score: 4, c: 'w4 wt-food', fx: ['🆕', '🍽️', '✨'], k: say('new', ['🆕 Something new', '🆕 New on your plate', '🆕 You tried']), big: esc(w.newFoods[0]), sub: w.newFoods.length > 1 ? `plus ${w.newFoods.length - 1} other new food${w.newFoods.length === 2 ? '' : 's'}` : 'first time logging it', foot: '' });
  if (w.train || w.games.length) pool.push({ score: 7, c: 'w5 wt-train', fx: ['🏀', '💪', '⚡'], k: say('grind', ['💪 The grind', '🏀 Work put in', '💪 Sessions', '🏀 On the court']), count: [w.train, x => String(Math.round(x))], sub: `training session${w.train === 1 ? '' : 's'}`,
    stamp: '', foot: lw.train != null ? vsLast(w.train, lw.train) : '', party: false });
  // The game: the score, big, on the court color.
  const wkGames = GAMES.filter(x => x.date >= from && x.date <= to && x.result), gm = wkGames.find(x => x.result.startsWith('W')) || wkGames[wkGames.length - 1];
  if (gm) {
    const [, wl, us, them] = gm.result.match(/^([WL])\s*(\d+)\s*[-–]\s*(\d+)/) || [];
    if (wl) pool.push({ score: 10, c: 'w5 wt-game', fx: ['🏀', '🏆', '🔥'], k: wd(gm.date), big: `${us}–${them}`, sub: `${wl === 'W' ? 'Pilots win' : 'Pilots fall'} ${gm.home ? 'vs' : 'at'} ${esc(gm.opp)}`, foot: [gm.venue, gm.where].filter(Boolean).map(esc).join(' · ') + (wkGames.length > 1 ? `<br>${wkGames.length} games this week` : ''), party: wl === 'W' });
  }
  const br = best('recovery');
  if (br) pool.push({ score: 5, c: 'w6 wt-rec', fx: ['💚', '🔋', '✨'], k: say('rec', ['💚 Recovery', '🔋 Your best day', '💚 Peak recovery']), count: [br.recovery, x => `${Math.round(x)}%`], sub: `your best, on ${wd(br.date)}`, foot: w.rec != null ? `${Math.round(w.rec)}% average${lw.rec != null ? ` · ${vsLast(w.rec, lw.rec, v => Math.round(v), '%')}` : ''}` : '', art: '<div class="wr-orb beat">💚</div>', stamp: br.recovery >= 90 ? '90%+ day' : '' });
  if (w.todos) pool.push({ score: 6, c: 'w7 wt-plan', fx: ['✅', '📚', '✨'], k: say('todos', ['✅ Checked off', '📚 Got it done', '✅ Off the list']), count: [w.todos, x => String(Math.round(x))], sub: `to-do${w.todos === 1 ? '' : 's'} done`, foot: lw.todos != null ? vsLast(w.todos, lw.todos) : '', party: w.todos >= 5 });
  if (w.brick >= 60) pool.push({ score: 5, c: 'wt-brick', fx: ['📵', '🧘', '✨'], k: say('brick', ['📵 Phone bricked', '📵 Offline time', '🧘 Time away']), count: [w.brick / 60, x => `${(Math.round(x * 10) / 10).toFixed(1)}h`], sub: 'with your phone bricked', foot: lw.brick ? vsLast(w.brick / 60, lw.brick / 60, v => (Math.round(v * 10) / 10).toFixed(1), 'h') : '' });
  if (w.logged >= 5) pool.push({ score: 4, c: 'w1 wt-streak', fx: ['🔥', '📅', '💜'], k: say('logged', ['🔥 Showed up', '📅 Consistency', '🔥 Logged']), count: [w.logged, x => `${Math.round(x)}/7`], sub: 'days logged', foot: streak() >= 7 ? `${streak()} days in a row and counting` : '', party: w.logged === 7 });
  if (w.bedN >= 4) pool.push({ score: 4, c: 'w2 wt-sleep', fx: ['🌙', '⏰', '⭐'], k: say('bed', ['⏰ Bedtime', '🌙 On schedule', '⏰ Lights out']), count: [w.nearBed, x => `${Math.round(x)}/${w.bedN}`], sub: 'nights near your planned bedtime', foot: '' });
  if (w.journal >= 2) pool.push({ score: 3, c: 'w4 wt-journal', fx: ['📓', '✍️', '💭'], k: say('journal', ['📓 Journal', '✍️ You wrote', '📓 Thoughts']), count: [w.journal, x => String(Math.round(x))], sub: `day${w.journal === 1 ? '' : 's'} you journaled`, foot: '' });
  if (w.caf > 0) pool.push({ score: 2, c: 'w4 wt-caf', fx: ['⚡', '🥤', '✨'], k: say('caf', ['⚡ Caffeine', '⚡ Energy drinks and co.']), count: [w.caf, x => fmt(x)], sub: 'mg of caffeine this week', foot: lw.caf != null ? vsLast(w.caf, lw.caf, v => fmt(v), ' mg') : '' });
  if (w.pain != null && lw.pain != null && lw.pain - w.pain >= 1) pool.push({ score: 6, c: 'w6 wt-rec', fx: ['🩹', '💚', '✨'], k: say('pain', ['🩹 Feeling better', '💚 On the mend']), count: [w.pain, x => (Math.round(x * 10) / 10).toFixed(1)], sub: `average pain, down from ${fmt(lw.pain)}`, foot: '', party: true });
  // The strongest few, in a mixed order, so no two weeks look the same.
  const picked = pool.sort((a2, b2) => b2.score - a2.score).slice(0, 7);
  for (let i2 = picked.length - 1; i2 > 0; i2--) { const j = Math.floor(Math.random() * (i2 + 1)); [picked[i2], picked[j]] = [picked[j], picked[i2]]; }
  slides.push(...picked);
  const wins = [w.bedN && w.nearBed >= w.bedN - 1 && `On your bedtime ${w.nearBed} of ${w.bedN} nights`, w.foodDays && w.protein >= w.foodDays - 1 && `Protein goal ${w.protein} of ${w.foodDays} days`, !w.stomach && w.foodDays >= 4 && 'No stomach issues', w.water >= 5 && `Water goal ${w.water} days`,
    w.logged === 7 && 'Logged all 7 days', w.todos >= 5 && `${w.todos} to-dos done`, w.games.length && w.games[0]].filter(Boolean);
  const winsMixed = wins.sort(() => Math.random() - 0.5);
  slides.push({ c: 'w7 wt-final', fx: ['🏆', '🎉', '💜', '✨'], k: wins.length ? say('final', ['🏆 Best of the week', '🏆 Highlights', '🎉 Week wins', '🏆 What you nailed']) : say('final0', ['🎯 Next week', '🎯 Fresh start', '🎯 New week ahead']), big: wins.length ? winsMixed[0] : 'New week', sub: wins.length ? winsMixed.slice(1, 3).join(' · ') : '', foot: `#${esc(profile()?.number || '11')} · Pulse`, party: true });

  const el = document.createElement('div');
  el.className = 'wrapped';
  document.body.appendChild(el);
  let i = 0, timer, raf;
  const close = () => { clearTimeout(timer); cancelAnimationFrame(raf); el.remove(); };
  const countUp = (node, to, f) => {
    const t0 = performance.now(), dur = 1100;
    const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); node.textContent = f(to * e); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
  };
  const show = () => {
    clearTimeout(timer); cancelAnimationFrame(raf);
    const x = slides[i], last = i === slides.length - 1;
    el.className = `wrapped ${x.c}`;
    const floaters = Array.from({ length: 14 }, (_, j) => `<span class="wr-fl" style="left:${Math.random() * 100}%;font-size:${16 + Math.random() * 22}px;animation-duration:${5 + Math.random() * 5}s;animation-delay:${-Math.random() * 8}s">${x.fx[j % x.fx.length]}</span>`).join('');
    el.innerHTML = `<div class="wr-blob a"></div><div class="wr-blob b"></div>${floaters}
      <div class="wr-bars">${slides.map((_, j) => `<i class="${j < i ? 'done' : j === i ? 'on' : ''}"></i>`).join('')}</div>
      <button class="wr-x" aria-label="Close">✕</button>
      <div class="wr-body">
        <div class="wr-k">${x.k}</div>
        <div class="wr-big">${x.big || ''}</div>
        <div class="wr-sub">${x.sub}</div>
        ${x.art ? `<div class="wr-art">${x.art}</div>` : ''}
        ${x.stamp ? `<div class="wr-stamp">${x.stamp}</div>` : ''}
        <div class="wr-foot">${x.foot}</div></div>
      ${last ? `<div class="wr-end">📸 Screenshot to share · tap to close</div>` : ''}`;
    if (x.count) countUp(el.querySelector('.wr-big'), x.count[0], x.count[1]);
    if (x.party) setTimeout(() => celebrate('', last), x.count ? 1000 : 400);
    if (!last) timer = setTimeout(() => { i++; show(); }, 6000);
  };
  el.addEventListener('click', e => {
    if (e.target.closest('.wr-x')) return close();
    if (e.clientX < innerWidth / 3) i = Math.max(0, i - 1);
    else if (i < slides.length - 1) i++;
    else return close();
    buzz(); show();
  });
  show();
}

// ---------- what helps her recover (like Whoop's journal insights) ----------
// Compares next-morning recovery after nights she did something vs didn't.
function recoveryHelpers() {
  const g = goals(), rows = [];
  for (const d of db.list('days')) {
    if (d.recovery == null) continue;
    const prev = addDays(d.id, -1), pd = db.get('days', prev) || {}, ents = dayEntries(prev);
    if (!ents.length && pd.water == null) continue;
    const t = ents.length ? sumMacros(ents.map(e => e.macros)) : null;
    const last = ents.reduce((m, e) => (e.time || '') > m ? e.time : m, '');
    rows.push({ rec: d.recovery, f: {
      dinner: last ? last < '19:00' : null,
      bed: d.bed ? nearPlan(d) : null,
      water: pd.water != null ? pd.water >= g.water : null,
      caffeine: ents.length ? !ents.some(e => e.time >= '14:00' && hasCaf(e)) : null,
      protein: t ? t.p >= g.p * 0.95 : null,
      sleep: d.sleepMin != null ? d.sleepMin >= sleepGoal() : null,
    } });
  }
  const LABELS = { dinner: 'Done eating by 7 PM', bed: 'In bed near your plan', water: 'Hit your water goal', caffeine: 'No caffeine after 2 PM', protein: 'Hit your protein goal', sleep: 'Slept your full goal' };
  const out = [];
  for (const k of Object.keys(LABELS)) {
    const yes = rows.filter(r => r.f[k] === true).map(r => r.rec), no = rows.filter(r => r.f[k] === false).map(r => r.rec);
    if (yes.length < 3 || no.length < 3) continue;
    const a = yes.reduce((x, y) => x + y, 0) / yes.length, b = no.reduce((x, y) => x + y, 0) / no.length;
    if (a - b >= 4) out.push({ k, label: LABELS[k], yes: Math.round(a), no: Math.round(b), n: yes.length + no.length });
  }
  return { rows: rows.length, list: out.sort((x, y) => (y.yes - y.no) - (x.yes - x.no)) };
}
function recoveryCard() {
  const h = recoveryHelpers();
  return `<section class="card gut-trends"><div class="card-head"><h3>${lab('💚', 'heart')}What helps you recover</h3></div>
    ${h.rows < 8 ? `<p class="muted small">Shows up after about 2 weeks of logging.</p>`
      : h.list.length ? `<div class="facts">${h.list.slice(0, 4).map(x => `<div class="fact"><span>✅</span><div><b>${x.label}</b><div class="muted small">${x.yes}% recovery the next morning vs ${x.no}% when you didn't</div></div></div>`).join('')}</div>
        <p class="muted tiny">From ${h.rows} mornings. Patterns, not proof.</p>`
      : `<p class="small">No clear pattern yet. Keep logging and check back.</p>`}
  </section>`;
}

// ---------- Ask Pulse ----------
// Each question sends a plain-text summary of what she's logged to the AI on
// the Pulse server. Nothing is saved there.
function askContext() {
  const p = profile() || {}, g = goals(), t = dateStr(), lines = [];
  const meds = medList().map(m => `${m.name} (${medWhen(m).toLowerCase()}${medFood(m) ? ', with food' : ''})`).join('; ');
  lines.push(`Name: ${p.name || 'Carly'}. University of Portland women's basketball, #${p.number || '11'}. Celiac: strictly gluten-free.`);
  lines.push(`Today: ${parseDate(t).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}, ${fmtTime(timeStr())} her time.`);
  lines.push(`Her phone is in the ${zoneName(here()) || here()} time zone right now${here() !== PT ? ' (not Pacific, so she may be traveling)' : ''}. All times in this log are her phone's time. Game times say the local time where the game is when that differs from hers.`);
  // Things she typed in herself with "Other", so the model treats them as hers and not as typos.
  { const mine = Object.entries(profile()?.myOpts || {}).filter(([, v]) => v.length), names = { feel: 'feelings', sym: 'stomach symptoms', ctx: 'what was going on', where: 'stomach spots', duration: 'how long', hurt: 'kinds of hurt', spot: 'body spots', tags: 'food tags', train: 'training' };
    if (mine.length) lines.push(`Options she added herself: ${mine.map(([k, v]) => `${names[k] || k}: ${v.join(', ')}`).join('; ')}.`); }
  lines.push('About the app, if she asks how to do something: tabs are Today, Food, Plan, Body and Trends, plus Settings behind the gear (top left on every tab; Ask Pulse is top right). The magnifying glass next to the gear searches everything: spots in the app, foods, logs, plans and days, and takes her right to it. Pulling down from the top of any screen refreshes. On game day, What\'s next on the game card opens a timeline of her day that checks off from her logs, and she can tap a step to check it. The + button (on every tab except Settings) opens the log menu: Food, Water, Caffeine, Sleep, Meds, Training, Brick, Hurt, Stomach, Feeling off, Journal and To-do; the same buttons sit on Today. Swipe between tabs; hold a tab for its shortcuts. Inside each log, the lists (symptoms, feelings, what was going on, where it hurts, kind of hurt, training, food tags) end with an Other chip: tap it, type her own, and it stays in that list. Only describe app steps listed here; do not invent menus. Settings > Customize has Match phone, Light or Dark at the top, then tabs Theme (styles Courtside, Arena, Jersey; color themes; Custom; accent; background), Icons (colors for each kind of log and calendar event) and Layout (button, card and tab order). Tap the calorie card on Today to flip it and change goals (calories, macros, water, caffeine limit, sleep); they save as she types, then Done flips it back. Goals are also in Settings. Tapping a ring (Protein, Water, Sleep, Meds) flips that card over to today\'s details, and tapping a number on Trends flips it to show how it is figured.')
  lines.push(`App how-to questions ("how do I...", "where is..."): skip the usual What I'm seeing / Try this sections. Reply with 2 to 4 short numbered steps and nothing else, then put the single most direct place on its own last line as [[show:KEY]]. Pick the place where she actually does it, not Settings when the thing lives elsewhere. Where things are, as KEY = place, tab: what it does: ${Object.entries(SHOW_ME).map(([k, [, t, n, tab]]) => `${k} = ${t}, ${TAB_NAME[tab] || tab} tab: ${n}`).join('; ')}. Base the steps on this map; for example linking a calendar is the Link calendar button on the Plan tab. Only use those keys, never put [[show:KEY]] inside a sentence, and leave it off if none fit.`);
  lines.push(' Settings has Show me around and What\'s new. Reminders include bedtime, meds, game day, the night before something is due, water on game day, and a refuel nudge about 30 minutes after a game ends.');
  const opt = OPTIONAL_MACROS.filter(([k]) => tracks(k)).map(([k, l]) => `${g[k]} g ${l.toLowerCase()}`), off = OPTIONAL_MACROS.filter(([k]) => !tracks(k)).map(([, l]) => l.toLowerCase());
  lines.push(`Daily goals: ${[`${g.cal} cal`, `${g.p} g protein`, ...opt, `${g.water} oz water`].join(', ')}. Sleep goal ${fmtSleep(sleepGoal())}.${p.goalsGuess ? " These goals are Pulse's generic starting point, NOT from her dietitian." : ''}${off.length ? ` She chose not to track ${off.join(' or ')}, so don't coach on those goals.` : ''}`);
  if (meds) lines.push(`Meds & vitamins: ${meds}.`);
  { const ev = eventsOn(t).filter(e => !e.game), tm = eventsOn(addDays(t, 1)).filter(e => !e.game); if (ev.length || tm.length) lines.push(`Schedule today: ${ev.map(e => `${e.start || 'all day'} ${e.title}`).join('; ') || 'nothing'}. Tomorrow: ${tm.map(e => `${e.start || 'all day'} ${e.title}`).join('; ') || 'nothing'}.`); }
  { const td = todosSoon(); if (td.length) lines.push(`To-dos due soon: ${td.map(x => `${x.title}${x.cls ? ` (${x.cls})` : ''} due ${x.due}${x.time ? ' ' + x.time : ''}`).join('; ')}.`); }
  { const ip = injuryPatterns().filter(x => x.found.length); if (ip.length) lines.push(`Injury patterns the app found: ${ip.map(x => `${x.name} worse ${x.found.map(f => f.label).join(', ')}`).join('; ')}.`); }

  lines.push('She weighs almost everything she eats on a food scale, so logged grams are exact. Give portion advice in grams.');
  const tp = bedPlan(t); lines.push(`Tonight: sleep need ${fmtSleep(tp.need.min)}${tp.need.why.length ? ` (${tp.need.why.join(', ')})` : ''}, bed by ${fmtTime(tp.bed)}, up at ${fmtTime(tp.wake)}.`);
  const r = readiness(t); if (r) lines.push(`Readiness today: ${r.t} (${r.facts.join(', ')}).`);
  const pp = GAMES.filter(x => x.postponed && x.date >= addDays(t, -14));
  if (pp.length) lines.push(`Postponed games (new date not set yet): ${pp.map(x => `${vsAt(x)} ${x.opp}, was ${x.date}`).join('; ')}.`);
  const next = GAMES.filter(x => x.date >= t && !x.result && !x.postponed).slice(0, 3).map(x => `${x.date} ${vsAt(x)} ${x.opp} ${gameTime(x)}`);
  const past = GAMES.filter(x => x.result).slice(-3).map(x => `${x.date} ${vsAt(x)} ${x.opp}: ${x.result}`);
  if (next.length) lines.push(`Next games: ${next.join('; ')}.`);
  if (past.length) lines.push(`Recent results: ${past.join('; ')}.`);
  const preps = activePreps(); if (preps.length) lines.push(`Meal prep in the fridge: ${preps.map(x => `${x.name} (${fmt(x.left)} left, made ${x.madeOn})`).join('; ')}.`);
  if (periodOn() && periodStarts().length) { const c = cycleInfo(); lines.push(`Cycle: last period started ${c.last}${c.avg ? `, usual cycle ${c.avg} days, next around ${c.next}` : ''}.`); }
  const gut = analyzeGut(db.list('entries'), db.list('stomach'), entryTags, { windowH: 12 });
  const strong = [...gutSuspects().values()], st = db.list('stomach');
  lines.push(`Stomach analysis (${st.length} episodes logged): ${strong.length ? `foods that stand out: ${strong.map(f => `${f.name} (trouble after ${f.hit} of ${f.eaten} times)`).join('; ')}` : 'no single food stands out yet; everyday foods show up before most episodes just because she eats them daily, so they are not suspects'}.`);
  if (gut.tags.length) lines.push(`Food types more often before stomach trouble: ${gut.tags.slice(0, 4).map(x => `${x.name} (${Math.round(x.rate * 100)}% of the time vs ${Math.round(gut.base * 100)}% normally)`).join('; ')}.`);
  if (periodOn() && st.length) { const pw = periodWindow(); lines.push(`${st.filter(e => pw.has(e.date)).length} of ${st.length} stomach episodes and ${db.list('feel').filter(e => pw.has(e.date)).length} of ${db.list('feel').length} felt-off check-ins were during or within 2 days before a period.`); }
  const ctx = new Map(); st.forEach(e => (e.context || []).forEach(c => ctx.set(c, (ctx.get(c) || 0) + 1)));
  if (ctx.size) lines.push(`What was going on during stomach episodes: ${[...ctx.entries()].sort((x, y) => y[1] - x[1]).map(([c, n]) => `${c} (${n})`).join(', ')}.`);
  if (gut.safe.length) lines.push(`Foods that seem fine: ${gut.safe.slice(0, 6).map(f => f.name).join(', ')}.`);
  const help = recoveryHelpers().list; if (help.length) lines.push(`What helps recovery: ${help.map(x => `${x.label} (${x.yes}% vs ${x.no}%)`).join('; ')}.`);
  // Averages worked out here so the model doesn't do its own math. Only logged
  // days count, and today is left out because it isn't over yet.
  const avgs = (from, n) => {
    const ds = Array.from({ length: n }, (_, i) => addDays(t, -(from + i))), out = [];
    const eat = ds.map(d => dayEntries(d)).filter(e => e.length).map(e => sumMacros(e.map(x => x.macros)));
    const avg = xs => xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null;
    const day = k => ds.map(d => db.get('days', d)?.[k]).filter(x => x != null);
    // "vs goal" spelled out so under is never read as on track.
    const vs = (v, goal, f) => { const pct = Math.round(v / goal * 100); return `${f(v)} vs goal ${f(goal)} (${pct}%, ${pct >= 95 ? 'on track' : pct >= 85 ? 'a bit under' : 'well under'})`; };
    const gr = x => fmt(x) + ' g';
    if (eat.length) {
      out.push(`eaten per day (${eat.length} days logged): calories ${vs(avg(eat.map(m => m.cal)), g.cal, fmt)}, protein ${vs(avg(eat.map(m => m.p)), g.p, gr)}`
        + OPTIONAL_MACROS.filter(([k]) => tracks(k)).map(([k, l]) => `, ${l.toLowerCase()} ${vs(avg(eat.map(m => m[k] || 0)), g[k], gr)}`).join(''));
    }
    const wv = day('water'); if (wv.length) out.push(`water ${vs(avg(wv), g.water, x => fmt(x) + ' oz')} (${wv.length} days)`);
    const sv = day('sleepMin'); if (sv.length) out.push(`sleep ${vs(avg(sv), sleepGoal(), x => fmtSleep(Math.round(x)))} (${sv.length} nights)`);
    [['recovery', '% recovery', fmt], ['burned', 'cal burned', fmt]].forEach(([k, l, f]) => {
      const v = day(k); if (v.length) out.push(`${f(avg(v))}${l.startsWith('%') ? '' : ' '}${l} (${v.length} days)`);
    });
    return out.join(', ') || 'nothing logged';
  };
  lines.push(`Averages, last 7 days before today: ${avgs(1, 7)}.`, `Averages, the 7 days before that: ${avgs(8, 7)}.`);
  lines.push(`Today so far is not a full day yet; don't treat today's totals as a finished day.`);
  lines.push('', 'Daily log, newest first (blank fields = not logged):');
  for (let i = 0; i < 35; i++) {
    const d = addDays(t, -i), day = db.get('days', d) || {}, ents = dayEntries(d);
    const st = db.list('stomach').filter(e => e.date === d), fl = db.list('feel').filter(e => e.date === d);
    const parts = [];
    if (ents.length) {
      const m = sumMacros(ents.map(e => e.macros));
      parts.push(`ate ${fmt(m.cal)} cal, P ${fmt(m.p)} C ${fmt(m.c)} F ${fmt(m.f)} fiber ${fmt(m.fiber)}`);
      parts.push(`food: ${ents.map(e => `${e.time || ''} ${e.name}`.trim()).slice(0, 14).join(', ')}`);
    }
    if (day.water) parts.push(`water ${day.water} oz`);
    { const cf = ents.filter(hasCaf); if (cf.length) parts.push(`caffeine ${fmt(cf.reduce((s, e) => s + cafOf(e), 0))} mg (last at ${cf[cf.length - 1].time || '?'})`); }
    if (day.sleepMin != null || day.bed) parts.push(`slept ${day.sleepMin != null ? fmtSleep(day.sleepMin) : '?'}${day.bed ? ` (bed ${day.bed}, up ${day.wake || '?'})` : ''}`);
    const w = [day.recovery != null && `recovery ${day.recovery}%`, day.hrv != null && `HRV ${day.hrv}`, day.rhr != null && `RHR ${day.rhr}`, day.strain != null && `strain ${day.strain}`, day.burned != null && `burned ${day.burned}`, day.active != null && `active cal ${day.active}`, day.resting != null && `resting cal ${day.resting}`,day.steps != null && `steps ${day.steps}`].filter(Boolean);
    if (w.length) parts.push(w.join(', '));
    if (actsOf(day).length) parts.push(`training: ${actsOf(day).map(trainLabel).join(', ')}`);
    if (day.energy) parts.push(`energy ${day.energy}/5`);
    const gm = gameOn(d); if (gm) parts.push(`GAME ${vsAt(gm)} ${gm.opp}${gm.result ? ` ${gm.result}` : ''}`);
    if (medList().length && day.meds) parts.push(`meds ${Object.keys(day.meds).length}/${medList().length}`);
    if (day.period) parts.push(`period day${day.periodFeel?.length ? ` (${day.periodFeel.join(', ')})` : ''}`);
    { const pn = painOf(d); if (pn.length) parts.push(`body: ${pn.map(x => `${spotName(x)} ${x.kind.toLowerCase()} ${x.pain}/10${x.notes ? ` "${x.notes}"` : ''}`).join(', ')}`); }
    { const bm = brickOn(d); if (bm >= 1) parts.push(`phone bricked ${dur(bm)}`); }
    if (day.photos?.length) parts.push(`journal photos: ${day.photos.map(p => p.desc || 'photo').join(' | ')}`);
    if (day.weight != null) parts.push(`weight ${day.weight} lb`);
    st.forEach(e => parts.push(`STOMACH ${e.time} severity ${e.severity}/5: ${(e.symptoms || []).join(', ')}${e.context?.length ? ` [${e.context.join(', ')}]` : ''}${e.notes ? ` "${e.notes}"` : ''}`));
    fl.forEach(e => parts.push(`FELT OFF ${e.time} level ${e.level}/5: ${(e.feelings || []).join(', ')}${e.context?.length ? ` [${e.context.join(', ')}]` : ''}${e.notes ? ` "${e.notes}"` : ''}`));
    if (day.notes) parts.push(`journal: "${day.notes.slice(0, 500)}"`);
    if (parts.length) lines.push(`${d} ${parseDate(d).toLocaleDateString('en-US', { weekday: 'short' })}: ${parts.join(' | ')}`);
  }
  return lines.join('\n');
}
const ASK_IDEAS = ['Why was I tired this week?', "What's been upsetting my stomach?", 'How has my sleep been?', 'Am I eating enough on practice days?', 'What should I eat before the next game?', 'How do I change my goals?', 'How do I link my calendar?'];
// Places Ask Pulse can point to when she asks how to do something: [spot, title, note, tab].
const SHOW_ME = {
  goals: ['.hero', 'Your goals', 'Tap this card to flip it over and change any goal.', 'today'],
  log: ['#fab', 'Log anything', 'Tap + to log food, water, sleep, meds, training and more.', 'today'],
  quick: ['.quick', 'Quick log', 'Each of these logs in one tap.', 'today'],
  games: ['.game-banner, .next-game', 'Games', "Your next game. On game day, tap What's next for your timeline.", 'today'],
  water: ['.water-card, [data-act="water"]', 'Water', 'Log water here, any amount.', 'food'],
  caffeine: ['.caf-card', 'Caffeine', 'Log drinks with their mg here.', 'food'],
  foods: ['.food-seg, .seg', 'My foods and Recipes', 'Your saved foods and recipes are up here.', 'food'],
  plan: ['.pday.today', 'Your week', "Tap a day to see everything on it and what's due.", 'plan'],
  calendar: ['.cal-link-btn', 'Link a calendar', 'Tap this under your week and paste your Teamworks, Google, iPhone or Canvas calendar link.', 'plan'],
  sleep: ['.sleep-card', 'Sleep', 'Log last night and see tonight\'s bedtime here.', 'body'],
  journal: ['.journal-card', 'Journal', 'Write or talk, and add photos. Just for you.', 'body'],
  brick: ['.brick-card', 'Brick', 'Add how long your phone was bricked.', 'body'],
  hurt: ['.inj-card', 'Injuries', 'Log where it hurts and how bad.', 'body'],
  trends: ['#nav [data-tab="trends"]', 'Trends', 'Your weeks and months, and what lines up with good and bad days.', 'today'],
  customize: ['.cz-entry', 'Customize', 'Styles, colors, light or dark, and your layout.', 'me'],
  notifications: ['.notify-card', 'Notifications', 'Turn reminders on and pick which ones you get.', 'me'],
  meds: ['[data-act="editMeds"]', 'Meds', 'Add or change your meds and vitamins.', 'me'],
  settings: ['.me-btn', 'Settings', 'Goals, meds, reminders and more are behind the gear.', 'today'],
  search: ['.search-btn', 'Search', 'Type anything: a food, a log, a game, a to-do or a setting, and Pulse takes you to it.', 'today'],
};
// "[[show:key]]" at the end of an answer becomes a Show me button.
const showKeys = t => [...String(t).matchAll(/\[\[show:([a-z]+)\]\]/g)].map(m => m[1]).filter(k => SHOW_ME[k]);
const noShow = t => String(t).split('\n').map(l => {
  if (!l.includes('[[show:')) return l;
  const r = l.replace(/\s*\[\[show:[a-z]+\]\]\s*/g, ' ').trim();
  return /^[\s.,:;!-]*$/.test(r) || /\b(in|at|on|to|under|here|below|from|tap|see|find it)\s*[:.,]?$/i.test(r) ? null : r;
}).filter(l => l !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();
const SHOW_GUESS = [[/goal|target/, 'goals'], [/calendar|teamworks|canvas|schedule/, 'calendar'], [/caffeine|coffee|energy drink/, 'caffeine'], [/water|hydrat/, 'water'],
  [/notif|remind/, 'notifications'], [/theme|colou?r|dark mode|light mode|customi|background|accent/, 'customize'], [/\bmeds?\b|vitamin|medic|supplement/, 'meds'],
  [/journal/, 'journal'], [/brick/, 'brick'], [/injur|hurt|pain|sore/, 'hurt'], [/sleep|bedtime|nap/, 'sleep'], [/trend|pattern/, 'trends'],
  [/recipe|my foods|saved food|favorite/, 'foods'], [/game|tip.?off/, 'games'], [/\blog\b|add (a )?food|track/, 'log'], [/\bsearch|\bfind\b/, 'search'], [/setting/, 'settings']];
const guessShow = q => /^\s*(how|where|can i|is there a way|help me|what's the way|show me)\b/i.test(q || '') ? SHOW_GUESS.find(([re]) => re.test(q.toLowerCase()))?.[1] : null;
// The model's pick wins, unless it just said "settings" and her question names something more exact.
const pickShow = (answer, q) => { const k = showKeys(answer)[0], g = guessShow(q); return [k && !(k === 'settings' && g) ? k : g].filter(Boolean); };
const TAB_NAME = { today: 'Today', food: 'Food', plan: 'Plan', body: 'Body', trends: 'Trends', me: 'Settings (gear, top left)' };
function askBar() {
  return `<section class="card ask-bar"><button class="ask-open" data-act="ask"><span class="ask-logo">${icon('askp')}</span><span class="grow">Ask Pulse anything about you</span></button>
    <div class="ask-ideas">${ASK_IDEAS.slice(0, 3).map(q => `<button class="pr-tag" data-act="ask" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div></section>`;
}
// Bold headline, then bullets, so answers read at a glance.
function fmtAnswer(t) {
  const bold = x => esc(x).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  let out = '', list = [];
  const flush = () => { if (list.length) out += `<ul>${list.map(l => `<li>${bold(l)}</li>`).join('')}</ul>`; list = []; };
  const head = x => { const m = NEWLOOK && x.match(/^(\p{Extended_Pictographic})\uFE0F?\s*/u), ic = m && EMO_IC[m[1]];
    return m ? (ic ? icon(ic) : '') + bold(x.slice(m[0].length)) : bold(x); };
  String(t).split(/\n+/).map(l => l.trim()).filter(Boolean).forEach(l => {
    const b = l.match(/^(?:[-*•]|\d+[.)])\s+(.*)/);
    // "💡 Try this: text…" on one line becomes a label plus a bullet per sentence.
    const h = !b && l.match(/^(\p{Extended_Pictographic}️?\s*[^:]{2,30}):\s*(.+)$/u);
    if (h) { flush(); out += `<p class="ans-h">${head(h[1])}</p>`; list.push(...h[2].split(/(?<=[.!?])\s+(?=[A-Z*])/)); }
    else if (b) list.push(b[1]);
    else { flush(); const cls = !out ? 'ans-top' : l.length < 32 && !/[.!?]$/.test(l) ? 'ans-h' : ''; out += `<p class="${cls}">${cls === 'ans-h' ? head(l) : bold(l)}</p>`; }
  });
  flush();
  return out;
}
function openAsk(q = '') {
  ui.chat ||= [];
  const s = openSheet({
    title: NEWLOOK ? `${icon('askp')} Ask Pulse` : '✨ Ask Pulse', full: true,
    body: `<div id="chat" class="chat"></div>`,
    footer: `<form class="ask-form" id="af"><button type="button" class="btn ghost mic" data-x="mic" aria-label="Talk"><svg class="mic-ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/></svg></button><input id="aq" placeholder="Ask anything…" autocomplete="off" enterkeyhint="send"><button class="btn primary" aria-label="Send">↑</button></form>`,
  });
  // Mic: voice typing into the box; she still taps send. Without speech support
  // (some home-screen apps) the keyboard's own dictation does the same.
  let rec = null;
  const stopMic = () => { if (rec) { const r = rec; rec = null; r.stop(); } s.$('[data-x="mic"]')?.classList.remove('on'); };
  s.on('click', '[data-x="mic"]', () => {
    if (rec) return stopMic();
    const inp = s.$('#aq');
    if (!Speech) { inp.focus(); return toast('Use your keyboard mic', 'Tap it and talk', 'mic'); }
    const base = inp.value.trim();
    rec = new Speech();
    Object.assign(rec, { continuous: true, interimResults: true, lang: navigator.language || 'en-US' });
    rec.onresult = e => { let said = ''; for (const r of e.results) said += r[0].transcript; inp.value = (base ? base + ' ' : '') + said.trim(); };
    rec.onend = () => stopMic();
    rec.onerror = () => { stopMic(); inp.focus(); toast('Use your keyboard mic', 'Tap it and talk', 'mic'); };
    try { rec.start(); s.$('[data-x="mic"]').classList.add('on'); buzz(); } catch { stopMic(); }
  });
  s.onClose = stopMic;
  s.on('click', '[data-x="show"]', el => { const p = SHOW_ME[el.dataset.k]; if (!p) return; s.close(); setTimeout(() => startTour([p]), 320); });
  const box = s.$('#chat');
  // Only messages that weren't on screen yet animate in; older ones stay still.
  let shown = ui.chat.length;
  const beat = `<svg class="ask-beat" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="27"/><path d="M12 33 H23 L27 23 L33 43 L38 29 L41 33 H52"/></svg>`;
  const draw = (thinking = false) => {
    box.innerHTML = (ui.chat.length ? '' : `<div class="chat-hi">${NEWLOOK ? beat : '<div class="chat-big">✨</div>'}<p>Ask anything about how you've been. Pulse reads everything you've logged to answer.</p>
        <div class="ask-ideas col">${ASK_IDEAS.map((x, i) => `<button class="pr-tag" data-x="idea" data-q="${esc(x)}" style="--i:${i}">${esc(x)}</button>`).join('')}</div></div>`)
      + ui.chat.map((m, i) => `<div class="msg ${m.role}${i >= shown ? ' new' : ''}">${m.role === 'user' ? esc(m.content) : fmtAnswer(noShow(m.content)) + (m.err ? [] : pickShow(m.content, ui.chat[i - 1]?.content)).map(k => `<button class="btn soft show-me" data-x="show" data-k="${k}">${NEWLOOK ? icon('target') : ''} Show me</button>`).join('')}</div>`).join('')
      + (thinking ? `<div class="msg assistant thinking">${NEWLOOK ? '<svg class="think-beat" viewBox="0 0 48 16" aria-hidden="true"><path d="M1 9 H13 L16 3 L21 14 L25 6 L28 9 H47"/></svg>' : '<span></span><span></span><span></span>'}</div>` : '');
    shown = ui.chat.length;
    box.parentElement.scrollTop = box.parentElement.scrollHeight;
  };
  async function send(text) {
    text = text.trim();
    if (!text || s.busy) return;
    if (rec) stopMic();
    s.busy = true; s.$('#aq').value = '';
    ui.chat.push({ role: 'user', content: text }); draw(true);
    try {
      const r = await fetch(CONFIG_PUSH() + '/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ context: askContext(), messages: ui.chat.slice(-10).map(({ role, content }) => ({ role, content })) }) });
      const j = await r.json();
      ui.chat.push(j.answer ? { role: 'assistant', content: j.answer } : { role: 'assistant', content: "Couldn't answer that one right now. Try again in a minute.", err: true });
    } catch { ui.chat.push({ role: 'assistant', err: true, content: "Can't reach Pulse right now. Check your connection and try again." }); }
    s.busy = false; draw();
  }
  s.on('submit', '#af', (el, e) => { e.preventDefault(); send(s.$('#aq').value); });
  s.on('click', '[data-x="idea"]', el => send(el.dataset.q));
  draw();
  if (q) send(q);
}

// ---------- tour ----------
// A quick look around after setup: one spotlight at a time, two lines each.
const TOUR = [
  ['.hero', "Today's numbers", 'Calories and protein so far, out of your goal. Tap the card and it flips over so you can change your goals.'],
  ['#fab', 'The + button', 'Log anything from here: food, water, sleep, meds, training or how you feel.'],
  ['.rings', 'Daily rings', "Protein, water, sleep and meds. Tap one and it flips over to today's details."],
  ['.game-banner, .next-game', 'Games', "Your next game shows up here. On game day, tap What's next and it flips over to a timeline of your day."],
  ['.nextup, .nextup-empty', 'Up next', "What's left on today's schedule and what's due soon."],
  ['.quick', 'Quick log', 'Water, caffeine, Brick and anything that hurts, in one tap.'],
  ['.ask-pill', 'Ask Pulse', 'Ask about your sleep, food, stomach or games. Answers come from what you log. Tap the mic to talk.'],
  ['.today-top', 'Refresh', 'Pull down from the top of any screen to refresh scores, your schedule and calendars.'],
  ['#nav', 'Your tabs', 'Swipe left or right anywhere to move between tabs. Hold a tab for its shortcuts.'],
  ['#nav [data-tab="food"]', 'Food', 'Meals, water and caffeine for the day, plus your saved foods and recipes. Foods show GF, May contain or Gluten, so you can check before you eat.'],
  ['#nav [data-tab="plan"]', 'Plan', 'Your week like a planner: practices, class, games and everything due.'],
  ['#nav [data-tab="body"]', 'Body', 'Sleep, recovery, training, meds, anything that hurts, and your journal.'],
  ['#nav [data-tab="trends"]', 'Trends', "Your week and month, what helps you recover, and what might bother your stomach. Tap a number to see how it's figured."],
  ['.me-btn', 'Settings', 'Goals, meds, wake-up times, reminders and linked calendars. You can replay this tour here too.'],
  ['.search-btn', 'Search', 'Find anything in Pulse: a food, a log, a game, a to-do or a setting. Tap a result and it takes you right there.'],
  ['.cz-entry', 'Customize', 'Pick a style, a color theme or your own colors, dark or light, bigger text, and the order of your buttons and tabs.', 'me'],
];
// A step is [selector, title, text] or [selector, title, text, tab] to show it on another tab.
// The card is built once and glides from spot to spot; only its words change between steps.
function startTour(list = TOUR, onEnd) {
  if (document.querySelector('.tour')) return;
  ui.date = dateStr(); ui.foodView = 'log'; ui.planWeek = 0;
  if (ui.tab !== 'today') go('today'); else render();
  const steps = list.filter(([sel, , , tab]) => tab || document.querySelector(sel));
  if (!steps.length) return;
  let i = 0, first = true, busy = false, closing = false;
  const calm = calmMotion();
  const el = document.createElement('div');
  el.className = 'tour';
  el.innerHTML = `<div class="tour-hole"></div><div class="tour-tip" role="dialog" aria-live="polite"><div class="tour-bar"><i></i></div><div class="tour-body"></div></div>`;
  document.body.appendChild(el);
  const hole = el.querySelector('.tour-hole'), tip = el.querySelector('.tour-tip'), body = el.querySelector('.tour-body'), bar = el.querySelector('.tour-bar i');
  const timers = [];
  const later = (f, ms) => timers.push(setTimeout(f, ms));
  const end = () => {
    if (closing) return;
    closing = true; timers.forEach(clearTimeout);
    removeEventListener('resize', place); removeEventListener('scroll', place); removeEventListener('keydown', key);
    el.classList.add('out');
    setTimeout(() => {
      el.remove();
      // The tour scrolled spots into view; she starts back at the top of every screen.
      for (const k in scrollMem) delete scrollMem[k];
      if (ui.tab !== 'today') go('today'); else window.scrollTo(0, 0);
      if (onEnd) return onEnd();
      if (DEMO) { try { localStorage.setItem('pulseTourDemo', '1'); } catch {} } else saveProfile({ toured: true, seenVersion: APP_VERSION });
    }, calm ? 0 : 240);
  };
  // Moves the spotlight and the card; never rebuilds them, so nothing pops in twice.
  function place() {
    const t = document.querySelector(steps[i][0]);
    if (!t || closing) return;
    const r = t.getBoundingClientRect(), pad = 8;
    const rad = Math.min(28, (parseFloat(getComputedStyle(t).borderTopLeftRadius) || 12) + pad);
    Object.assign(hole.style, { top: r.top - pad + 'px', left: r.left - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px', borderRadius: rad + 'px' });
    const h = tip.offsetHeight, below = r.top + r.height / 2 < innerHeight / 2;
    let top = below ? r.bottom + pad + 12 : r.top - pad - 12 - h;
    top = Math.max(12, Math.min(top, innerHeight - h - 12));
    tip.style.transform = `translateY(${Math.round(top)}px)`;
  }
  function fill() {
    const [, title, text] = steps[i], last = i === steps.length - 1;
    body.innerHTML = `<div class="tour-top"><span class="tour-n">${i + 1} of ${steps.length}</span>${last ? '' : '<button class="tour-skip" data-t="skip">Skip</button>'}</div>
      <b class="tour-t">${title}</b><p>${text}</p>
      <div class="tour-btns">${i ? '<button class="btn ghost" data-t="back">Back</button>' : ''}<button class="btn primary" data-t="next">${last ? 'Done' : 'Next'}</button></div>`;
    bar.style.width = ((i + 1) / steps.length * 100) + '%';
  }
  function show(dir = 1) {
    const tab = steps[i][3] || 'today';
    // A screen she left scrolled down would jump back there after the card is placed.
    if (ui.tab !== tab) { delete scrollMem[tab]; go(tab); window.scrollTo(0, 0); }
    const t = document.querySelector(steps[i][0]);
    // Skip a step whose spot isn't on screen today (no game, nothing due…).
    if (!t) { const n = i + dir; if (n >= 0 && n < steps.length) { i = n; return show(dir); } return end(); }
    if (!t.closest('#nav, #fab')) { t.style.scrollMarginTop = '90px'; t.scrollIntoView({ block: t.offsetHeight > innerHeight * 0.3 ? 'start' : 'center' }); }
    if (first) {
      first = false; fill(); place();
      void el.offsetWidth; el.classList.add('in');
      later(() => el.classList.add('ready'), 40);
    } else {
      busy = true; body.classList.add('swap');
      later(() => { fill(); place(); body.classList.remove('swap'); busy = false; }, calm ? 0 : 150);
    }
    // A new tab slides its cards in; follow the spot once it settles.
    later(place, 420);
  }
  const step = d => { if (busy || closing) return; i += d; buzz(); show(d); };
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-t]');
    if (!b) return;
    if (b.dataset.t === 'skip' || (b.dataset.t === 'next' && i === steps.length - 1)) return end();
    step(b.dataset.t === 'back' ? -1 : 1);
  });
  function key(e) {
    if (e.key === 'Escape') end();
    else if (e.key === 'ArrowRight') i === steps.length - 1 ? end() : step(1);
    else if (e.key === 'ArrowLeft' && i) step(-1);
  }
  addEventListener('resize', place); addEventListener('scroll', place, { passive: true }); addEventListener('keydown', key);
  show();
}
// Someone who quit the old tour partway still gets the new welcome, not the old tour again.
const tourDue = () => updateDue() ? false : DEMO ? !localStorage.getItem('pulseTourDemo') : !NEW && !profile()?.toured;

// ---------- update tours ----------
// Each release that changes how the app works gets an entry here. The first time
// she opens the new version she gets a short "what's new" card, then a walk-through.
const UPDATES = {
  // 1.6 has its own welcome and a tour she does herself (tour.js).
  '1.6': { play: true },
  '1.5': {
    title: 'Pulse got an update',
    lines: ['📱 New layout: a shorter Today, plus Food, Plan and Body tabs', '📅 A week planner for assignments, plus linking your Teamworks or school calendar', '⚡ Caffeine, water in any amount, injuries, Brick time and journal photos', '⚙️ Settings moved to the gear in the top corner'],
    steps: [
      ['.quick', 'Log anything', 'Every kind of log is one tap here. Each button takes you to the right tab.'],
      ['.nextup, .nextup-empty', 'Up next', "What's left on today's schedule and what's due soon."],
      ['.me-btn', 'Settings', 'Your goals, meds, reminders and linked calendars are behind this gear now.'],
      ['#nav [data-tab="food"]', 'Food tab', 'Meals, water, caffeine and meal prep for the day. My foods and Recipes are at the top.', 'food'],
      ['.caf-card', 'Caffeine', 'Log drinks with their mg. Caffeine close to bedtime shows on your sleep card.', 'food'],
      ['#nav [data-tab="plan"]', 'Plan tab', 'Your whole week like a planner: class, practice, games and everything due.', 'plan'],
      ['.pday.today', 'Tap a day', "See everything on it and what's due. Go to day takes you there.", 'plan'],
      ['.cal-link-btn', 'Link your calendars', 'Paste your Teamworks, Google, iPhone or Canvas calendar link once and everything shows up here. Step-by-step help for each one is inside.', 'plan'],
      ['#nav [data-tab="body"]', 'Body tab', 'Sleep, training, recovery, meds, anything that hurts, Brick and your journal.', 'body'],
      ['.brick-card', 'Brick time', 'Add how long your phone was bricked, all at once at night or a bit at a time. Trends shows your totals.', 'body'],
      ['.inj-card', 'Injuries', 'Log where it hurts and how bad. Trends shows what seems to flare it up.', 'body'],
      ['.journal-card', 'Journal photos', 'Add photos to your journal. Ask Pulse can see what is in them.', 'body'],
    ],
  },
};
const seenVersion = () => DEMO ? (() => { try { return localStorage.getItem('pulseSeenVer-' + DEMO_KEY); } catch { return null; } })() : profile()?.seenVersion;
const markSeen = () => { if (DEMO) { try { localStorage.setItem('pulseSeenVer-' + DEMO_KEY, APP_VERSION); } catch {} } else saveProfile({ seenVersion: APP_VERSION }); };
const updateDue = () => !NEW && UPDATES[APP_VERSION] && seenVersion() !== APP_VERSION;
function showUpdate(force = false) {
  const u = UPDATES[APP_VERSION];
  if (!u || (!force && !updateDue())) return;
  if (u.play) { if (NEWLOOK) welcomeBack(); return; }
  const s = openSheet({
    title: '',
    body: `<div class="nudge"><div class="nudge-e">✨</div><h3>${u.title}</h3><p class="muted">Here's what's new. Take a quick look around?</p></div>
      <div class="upd-list">${u.lines.map(l => `<div class="upd-line">${esc(l)}</div>`).join('')}</div>`,
    footer: `<div class="nudge-btns"><button class="btn primary full" data-x="go">Show me around</button><button class="btn ghost full" data-x="later">Later</button></div>`,
  });
  markSeen();
  s.on('click', '[data-x="go"]', () => { s.close(); setTimeout(() => startTour(u.steps, () => toast("That's everything new")), 250); });
  s.on('click', '[data-x="later"]', () => { s.close(); toast('Find it any time', "Settings → What's new", 'tip'); });
}

// The welcome after a big update, then the things that are new, one small thing to do at a time.
const metNew = () => { markSeen(); if (DEMO) { try { localStorage.setItem('pulseTourDemo', '1'); } catch {} } else saveProfile({ toured: true }); };
function welcomeBack() {
  if (document.querySelector('.hi, .try, .tour') || sheets.length) return;
  if (FLIP) flipClose(true);
  const calm = calmMotion(), name = esc(firstName());
  ui.date = dateStr(); ui.foodView = 'log'; ui.planWeek = 0;
  if (ui.tab !== 'today') go('today'); else render();
  window.scrollTo(0, 0);
  // Seen once she picks: closing the app on the welcome shows it again next time.
  hello({ name, calm, buzz, fab: () => $('#fab'),
    go: () => { metNew(); tryItOut(name, calm); },
    later: () => { metNew(); toast('Find it any time', "Settings → What's new", 'tip'); } });
}
function tryItOut(name, calm) {
  const flipped = sel => FLIP?.sel === sel && !FLIP.closing, unflip = () => flipClose();
  const home = async () => { if (ui.tab !== 'today') { go('today', -1); await new Promise(r => setTimeout(r, calm ? 0 : 420)); } window.scrollTo(0, 0); };
  // Brings a card into view before it lights up.
  const show = sel => async () => { await home(); const t = $(sel); if (t) { t.style.scrollMarginTop = '90px'; t.scrollIntoView({ block: 'start' }); await new Promise(r => setTimeout(r, 60)); } };
  const czOpen = () => sheets.find(x => x.$('.cz-sheet'));
  let page0 = 0, freshed = false, look0 = '', kept = false;
  handsOn({ calm, buzz,
    open: () => { const r = (FLIP && !FLIP.closing ? FLIP.card : $('.log-menu.on .lm-panel'))?.getBoundingClientRect(); return r ? { l: r.left, r: r.right, t: r.top, b: r.bottom } : null; },
    floor: () => czOpen() ? 4 : innerHeight - $('#nav').getBoundingClientRect().top,
  }, [
    { on: '.hero', enter: home, allow: '.hero', hint: 'tap', t: 'Tap this card', s: 'Cards flip over now.', when: () => flipped('.hero'), act: () => acts.heroFlip(), leave: unflip, stay: 3200, win: ['Swish', 'Your goals are on the back.'] },
    { on: '.rings', at: '.rings .gr-ring', enter: show('.rings'), allow: '.rings', hint: 'tap', t: 'Now tap a ring', s: 'They flip too.', when: () => flipped('.card.rings') && ((page0 = FLIP.opts.pages.get()), true), act: () => $('.rings .gr')?.click(), leave: unflip,
      then: { allow: '.flip-back', hint: 'left', t: 'Swipe it', s: 'Every ring has a page.', when: () => !flipped('.card.rings') || FLIP.opts.pages.get() !== page0, act: () => flipPage(1), stay: 3200, win: ['Smooth', 'Check off meds here too.'] } },
    { on: '#fab', enter: home, allow: '#fab', hint: 'tap', t: 'Tap the basketball', s: 'Log anything from here.', when: () => !!$('.log-menu.on'), act: () => openLogMenu(), leave: () => closeLogMenu(), stay: 3000, win: ['Buckets', 'Food, water, sleep, all of it.'] },
    { float: true, enter: home, allow: '#main', hint: 'left', t: 'Swipe left', s: 'Slide between your tabs.', when: () => ui.tab !== 'today' && !TS.anims.length, act: () => go(navOrder()[navOrder().indexOf('today') + 1] || 'food', 1), win: ['Easy', 'Works on every tab.'] },
    { float: true, enter: () => { window.scrollTo(0, 0); freshed = false; }, allow: '#main', hint: 'down', t: 'Pull down, let go', s: 'That refreshes everything.', when: () => { if ($('.ptr.go')) freshed = true; return freshed && !$('.ptr.go:not(.done)'); }, act: () => ptrRun?.(), win: ['Fresh', 'Scores, schedule, calendars.'] },
    { on: ['.search-btn', '.ask-pill'], enter: home, t: 'Search and Ask Pulse', s: 'Find anything, or just ask. They\'re up here on every tab.', btn: 'Got it' },
    // Picking a look happens in the real Customize, so she knows her way back to it.
    { on: '.me-btn[data-act="tab"]', enter: home, allow: '.me-btn[data-act="tab"]', hint: 'tap', t: 'Now tap the gear', s: 'Let\'s pick your look.', when: () => ui.tab === 'me', act: () => go('me'), leave: () => czOpen()?.close(),
      then: { on: '.cz-entry', allow: '.cz-entry', hint: 'tap', t: 'Tap Customize', s: 'Looks, colors and layout live here.', when: () => !!czOpen(), act: () => openCustomize(),
        enter: async () => { const t = $('.cz-entry'); if (t) { t.style.scrollMarginTop = '90px'; t.scrollIntoView({ block: 'center' }); } await new Promise(r => setTimeout(r, calm ? 0 : 380)); },
        then: { on: '.cz-styles', at: '.cz-style:not(.on)', allow: '.cz-styles', hint: 'tap', t: 'Pick your look', s: 'Tap one to try it on.', btn: 'Keep mine', when: () => kept || !czOpen() || styleOf(custom()) !== look0, act: () => { kept = true; },
          enter: async () => { kept = false; look0 = styleOf(custom()); await new Promise(r => setTimeout(r, calm ? 60 : 380)); czOpen()?.$('.cz-styles').scrollIntoView({ block: 'center' }); await new Promise(r => setTimeout(r, 60)); },
          then: { on: '.cz-entry', float: () => !!czOpen(), allow: '.cz-sheet', hint: 'none', t: 'Try them all', s: 'Colors, dark mode and layout are in here too.', btn: 'Done', when: () => !czOpen(), act: () => czOpen()?.close(), stay: 3200, win: ['Looks good', 'Come back here any time to change it.'] } } } },
  ], all => {
    for (const k in scrollMem) delete scrollMem[k];
    if (ui.tab !== 'today') go('today'); else window.scrollTo(0, 0);
    if (!all) return toast('Find it any time', "Settings → What's new", 'tip');
    finish({ name, calm, buzz, confetti: () => confetti(true) }, [
      ['ball', 'Game days', "Tap What's next for your timeline"], ['play', 'Your week', 'A new story every Sunday'],
      ['grip', 'Your layout', 'Move things around in Customize'], ['plus', 'Add your own', 'Every list has an Other option'],
      ['chart', 'Trends', 'Tap a number to see why'], ['todo', 'Reminders', 'Due dates, water and refueling'],
    ].map(([ic, t, s]) => [icon(ic), t, s]));
  });
}

// ---------- journal ----------
function journalCard(day) {
  return `<section class="card tap journal-card" data-act="journal">
    <div class="card-head"><h3>${lab('📓', 'journal')}Journal <span class="lock">🔒</span></h3><button type="button" class="link">${day.notes ? 'Edit' : 'Write'}</button></div>
    ${day.notes ? `<p class="journal-txt">${esc(day.notes)}</p>` : day.photos?.length ? '' : `<p class="muted small">Practice, mood, anything. Just for you.</p>`}
    ${day.photos?.length ? `<div class="j-photos">${day.photos.slice(0, 4).map(p => `<img src="${p.img}" alt="">`).join('')}</div>` : ''}
    <button class="talk-btn" data-act="journalTalk">🎙️ Talk instead of typing</button>
  </section>`;
}
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
function openJournal(date = ui.date, talk = false) {
  const d = { ...(db.get('days', date) || { id: date, date }) };
  const s = openSheet({
    title: `Journal · ${fmtDay(date)}`, full: true, lock: true,
    body: `<button class="talk-big" data-x="talk"><span class="talk-dot"></span><span id="tl">🎙️ Tap and talk</span></button>
      <textarea id="jt" class="journal-in" rows="10" placeholder="How did today go?">${esc(d.notes || '')}</textarea>
      <div class="j-photos edit" id="jp"></div>
      <label class="btn soft full">📷 Add a photo<input type="file" accept="image/*" hidden id="jpi"></label>
      <p class="muted tiny center">Ask Pulse can see what's in your photos.</p>
      <p class="muted tiny center">🔒 Just for you. Stays on this phone.</p>`,
    footer: `<button class="btn ghost" data-x="close">Cancel</button><button class="btn primary grow" data-x="save">Save</button>`,
  });
  const ta = s.$('#jt'), btn = s.$('[data-x="talk"]');
  let rec = null, base = '';
  const stop = () => { if (rec) { const r = rec; rec = null; r.stop(); } btn.classList.remove('on'); s.$('#tl').textContent = '🎙️ Tap and talk'; };
  function start() {
    // No speech support (some home-screen apps): the keyboard mic does the same thing.
    if (!Speech) { ta.focus(); return toast('Use your keyboard mic', 'Tap it and talk', 'mic'); }
    base = ta.value.trim();
    rec = new Speech();
    Object.assign(rec, { continuous: true, interimResults: true, lang: navigator.language || 'en-US' });
    rec.onresult = e => {
      let said = '';
      for (const r of e.results) said += r[0].transcript;
      said = said.trim();
      ta.value = (base ? base + (base.endsWith('.') ? ' ' : '. ') : '') + (said ? said[0].toUpperCase() + said.slice(1) : '');
      ta.scrollTop = ta.scrollHeight;
    };
    rec.onerror = e => { if (e.error === 'not-allowed') toast('Microphone is off for Pulse', 'Allow it, or use the mic on your keyboard', 'mic'); };
    rec.onend = () => { if (rec) stop(); };
    try { rec.start(); btn.classList.add('on'); s.$('#tl').textContent = 'Listening… tap to stop'; } catch { stop(); ta.focus(); }
  }
  s.on('click', '[data-x="talk"]', () => rec ? stop() : start());
  s.on('click', '[data-x="save"]', () => { stop(); db.put('days', { ...(db.get('days', date) || d), notes: ta.value.trim() }); s.close(); toast('Journal saved', '', 'journal'); });
  s.on('click', '[data-x="close"]', stop);
  const drawPh = () => { s.$('#jp').innerHTML = (db.get('days', date)?.photos || []).map(p => `<div class="jp"><img src="${p.img}" alt=""><button data-x="rmph" data-id="${p.id}" aria-label="Remove">✕</button></div>`).join(''); };
  s.on('change', '#jpi', async el => { const f = el.files?.[0]; if (!f) return; toast('Adding photo…', '', 'camera'); try { const p = addJournalPhoto(date, f); setTimeout(drawPh, 300); await p; drawPh(); } catch (e) { toast(e.message, '', 'oops'); } el.value = ''; });
  s.on('click', '[data-x="rmph"]', el => { const cur = { ...(db.get('days', date) || d) }; const was = cur.photos || []; cur.photos = was.filter(p => p.id !== el.dataset.id); db.put('days', cur); drawPh();
    toast('Photo removed', '', 'journal', () => { const now = { ...(db.get('days', date) || d) }, pic = was.find(p => p.id === el.dataset.id); now.photos = [...(now.photos || []), pic].sort((a, b) => was.indexOf(was.find(x => x.id === a.id)) - was.indexOf(was.find(x => x.id === b.id))); db.put('days', now); if (sheets.includes(s)) drawPh(); buzz(); }); });
  drawPh();
  if (talk) start(); else s.focus('#jt');
}

// ---------- meal prep ----------
const activePreps = () => db.list('preps').filter(p => p.left > 0.05).sort((a, b) => a.madeOn.localeCompare(b.madeOn));
const prepAge = p => Math.round((parseDate(dateStr()) - parseDate(p.madeOn)) / 864e5);
const prepMacros = p => scale(p.per, p.gramsEach);
function prepRows(list, act = 'eatPrep') {
  return list.map(p => {
    const age = prepAge(p), m = prepMacros(p);
    return `<div class="prep">
      <button class="prep-main" data-act="editPrep" data-id="${p.id}">${thumb(p.photo, foodEmoji(p.name, '🥡'))}
        <div class="row-main"><div class="row-name">${esc(p.name)}</div>
        <div class="row-sub">${fmt(m.cal)} cal · ${macroLine(m)}</div>
        <div class="prep-meta"><b>${fmt(p.left)} of ${p.containers} left</b> · ${age === 0 ? 'made today' : age === 1 ? 'made yesterday' : `made ${age} days ago`}${age >= 4 ? ` <span class="warn-t">· eat soon</span>` : ''}</div></div></button>
      <button class="prep-eat" data-act="${act}" data-id="${p.id}">Eat one</button></div>`;
  }).join('');
}
function prepCard() {
  const list = activePreps();
  if (!list.length) return '';
  const left = list.reduce((s, p) => s + p.left, 0);
  return `<section class="card prep-card">
    <div class="card-head"><h3>${lab('🥡', 'box')}Meal prep</h3><span class="muted small">${fmt(left)} container${left === 1 ? '' : 's'} ready</span></div>
    ${prepRows(list)}
  </section>`;
}
function adjustPrep(id, containers) {
  const p = db.get('preps', id);
  if (!p) return;
  db.put('preps', { ...p, left: Math.max(0, Math.round((p.left + containers) * 100) / 100) });
}
// Logs as the recipe (so stomach patterns still see it) but with the batch's own macros.
function prepItem(p) {
  const r = db.get('recipes', p.recipeId);
  return { ...(r ? itemFor('recipe', r) : { kind: 'recipe', id: p.recipeId, name: p.name, brand: 'Recipe', photo: p.photo }),
    per: p.per, servingG: p.gramsEach, servingLabel: 'container' };
}
function eatPrep(id) {
  const p = db.get('preps', id);
  if (p) openAmount({ item: prepItem(p), prep: p, meal: defaultMeal(), date: ui.date });
}

function openPrep({ recipe = null, prep = null }) {
  const r = recipe || db.get('recipes', prep?.recipeId);
  const info = r ? recipeInfo(r, getFood) : null;
  const p = prep ? { ...prep } : { id: uid(), recipeId: r.id, name: r.name, photo: r.photo || '', madeOn: dateStr(),
    containers: info.servings || 5, totalG: Math.round(info.weight) || '' };
  const s = openSheet({
    title: prep ? 'Meal prep batch' : 'Meal prep', full: true, lock: true,
    body: `<div class="amt-food">${thumb(p.photo, foodEmoji(p.name, '🥡'))}<div><div class="amt-name">${esc(p.name)}</div><div class="muted small">${prep ? `Made ${fmtDay(p.madeOn)}` : 'Split a batch into containers'}</div></div></div>
      <div class="grid2 mt">
        <div class="field"><label>Containers</label><input id="pc" inputmode="numeric" value="${p.containers}"></div>
        <div class="field"><label>Total weight</label><div class="unit-in"><input id="pt" inputmode="decimal" value="${fmtIn(p.totalG)}" placeholder="whole batch"><span>g</span></div></div>
        <div class="field"><label>Made on</label><input type="date" id="pd" value="${p.madeOn}"></div>
        ${prep ? `<div class="field"><label>Containers left</label><input id="pl" inputmode="decimal" value="${fmtIn(p.left)}"></div>` : ''}
      </div>
      <p class="muted tiny">Weigh the whole batch after cooking (minus the pot or containers). Pulse splits it evenly, so each container is one tap to log.</p>
      <div class="totals" id="ptot"></div>
      ${prep ? `<button class="btn ghost danger-t full" data-x="del">Remove batch</button>` : ''}`,
    footer: `<button class="btn ghost" data-x="close">Cancel</button><button class="btn primary grow" data-x="save">${prep ? 'Save' : 'Add to fridge'}</button>`,
  });
  const read = () => ({ n: Math.max(1, Math.round(num(s.$('#pc').value))), g: num(s.$('#pt').value) });
  function tot() {
    const { n, g } = read();
    const per = info && g ? scale(info.total, 1 / g) : p.per;
    s.$('#ptot').innerHTML = per && g ? `<div class="tot-row"><span>Each container</span><b>${fmt(scale(per, g / n).cal)} cal</b><span>${fmt(g / n)} g · ${macroLine(scale(per, g / n))}</span></div>`
      : `<p class="muted small">Add the total weight to see each container's macros.</p>`;
  }
  s.on('input', '#pc, #pt', tot);
  s.on('click', '[data-x="del"]', () => { closeAllSheets(); dropIt('preps', p.id, 'Batch removed', 'food'); });
  s.on('click', '[data-x="save"]', () => {
    const { n, g } = read();
    if (!(g > 0)) return toast('How much did it make?', 'Add the total weight in grams', 'need');
    const per = info ? scale(info.total, 1 / g) : scale(p.per, p.totalG / g);
    Object.assign(p, { containers: n, totalG: g, gramsEach: g / n, per, madeOn: okDay(s.$('#pd').value) || p.madeOn,
      left: prep ? Math.max(0, num(s.$('#pl').value)) : n });
    db.put('preps', p);
    s.close();
    toast(prep ? 'Meal prep saved' : 'Meal prep added', prep ? '' : `${plural(n, 'container')} in the fridge`, 'box');
  });
  tot();
}

function mealCard(m, ents, date) {
  const tot = sumMacros(ents.map(e => e.macros));
  const yest = !ents.length && db.list('entries').some(e => e.date === addDays(date, -1) && e.meal === m.id);
  return `<section class="card meal">
    <div class="meal-head"><div class="meal-title"><span class="meal-ico${NEWLOOK ? ` mi k-${MEAL_IC[m.id][1]}` : ''}">${NEWLOOK ? icon(MEAL_IC[m.id][0]) : m.icon}</span>${m.name}</div>${ents.length ? `<div class="meal-cal">${fmt(tot.cal)} cal</div>` : ''}</div>
    ${ents.map(e => `<button class="entry" data-act="editEntry" data-id="${e.id}">
        <div class="e-main"><div class="e-name"><span>${esc(e.name)}</span>${e.kind === 'food' || e.kind === 'recipe' ? gfBadge(e.kind, db.get(e.kind === 'food' ? 'foods' : 'recipes', e.refId)) : ''}</div>
        <div class="e-sub">${e.pcs ? `${fmt(e.pcs)} ${esc(pieceName(e.pcs, e.pcsWord || 'pieces'))} · ` : e.grams ? fmt(e.grams) + ' g · ' : ''}${macroLine(e.macros)}</div></div>
        <div class="e-cal">${fmt(e.macros.cal)}</div></button>`).join('')}
    <div class="meal-actions">
      <button class="add-btn" data-act="add" data-meal="${m.id}">＋ Add food</button>
      ${yest ? `<button class="ghost-btn" data-act="copyMeal" data-meal="${m.id}">↺ Same as yesterday</button>` : ''}
    </div></section>`;
}

// Evening heads-up when she's well under her calories on a day she trained or played.
// Only for today, only once something is logged (an empty day just means nothing logged).
function fuelCard(d, day, t, g, ents) {
  if (d !== dateStr() || !ents.length || !g.cal) return '';
  const h = +timeStr().slice(0, 2), hard = actsOf(day).some(a => a !== 'rest') || gameOn(d);
  const low = hard ? h >= 17 && t.cal < g.cal * 0.6 : h >= 20 && t.cal < g.cal * 0.5;
  if (!low) return '';
  return `<section class="card fuel-card"><div class="fuel-t">${lab('⚡', 'bolt')}Low on fuel today</div>
    <p class="small">${fmt(t.cal)} of ${fmt(g.cal)} cal${hard ? ` on a ${gameOn(d) ? 'game' : 'training'} day` : ''}. ${rotateDaily('fuel', ['A real meal or snack tonight helps you recover and sleep.', 'Something with carbs and protein tonight will help tomorrow feel better.', 'Your legs will thank you for a solid dinner tonight.', 'Still time to catch up. A good meal tonight helps recovery.', 'A snack before bed counts too.'])}</p>
    <button class="btn soft full" data-act="add">＋ Log food</button></section>`;
}

function waterCard(day, g) {
  const w = day.water || 0, pct = Math.min(100, w / (g.water || 1) * 100);
  return `<section class="card water">
    <div class="card-head"><h3>${lab('💧', 'water')}Water</h3><button class="link muted" data-act="waterAmt"><b class="tx">${fmt(w)}</b> / ${fmt(g.water)} oz</button></div>
    <div class="w-track"><i style="width:${pct}%"></i></div>
    <div class="w-btns"><button data-act="water" data-oz="-8" aria-label="Remove 8 oz">−8</button>
      <button data-act="water" data-oz="8">+8</button><button data-act="water" data-oz="16">+16</button><button data-act="water" data-oz="32">+32</button>
      <button data-act="waterAmt" aria-label="Type an amount"><svg class="w-ic" viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg></button></div>
  </section>`;
}
// Type any amount: add it, take it away, or set the day's total.
function openWater() {
  const cur = db.get('days', ui.date)?.water || 0;
  let unit = 'oz';
  const s = openSheet({
    title: '💧 Water',
    body: `<p class="muted small center">So far: <b>${fmt(cur)} oz</b></p>
      <div class="amt-input"><input id="wa" type="text" inputmode="decimal" placeholder="0" autocomplete="off" aria-label="Amount">
        <div class="seg unit"><button data-x="u" data-u="oz" class="on">oz</button><button data-x="u" data-u="ml">ml</button></div></div>`,
    footer: `<button class="btn ghost" data-x="sub">− Take away</button><button class="btn soft" data-x="set">Set total</button><button class="btn primary grow" data-x="add">＋ Add</button>`,
  });
  const oz = () => { const v = num(s.$('#wa').value); return unit === 'ml' ? v / 29.574 : v; };
  s.on('click', '[data-x="u"]', el => { unit = el.dataset.u; s.$$('[data-x="u"]').forEach(b => b.classList.toggle('on', b === el)); s.$('#wa').focus(); });
  const go = mode => {
    const v = Math.round(oz() * 10) / 10;
    if (!(v > 0) && mode !== 'set') { s.$('#wa').focus(); return toast('How much water?', 'Type an amount first', 'need'); }
    const d = { ...(db.get('days', ui.date) || { id: ui.date, date: ui.date }) };
    d.water = Math.max(0, mode === 'set' ? v : (d.water || 0) + (mode === 'sub' ? -v : v));
    db.put('days', d);
    s.close();
    const when = ui.date === dateStr() ? 'today' : ui.date === addDays(dateStr(), -1) ? 'yesterday' : 'that day';
    toast(rotate('water-t', ['Water logged', 'Water added', 'Got it']), `${fmt(d.water)} oz ${when}`, 'water');
  };
  s.on('click', '[data-x="add"]', () => go('add'));
  s.on('click', '[data-x="sub"]', () => go('sub'));
  s.on('click', '[data-x="set"]', () => go('set'));
  s.focus('#wa');
}

function bodyCard(d) {
  const items = [
    ['🫀', 'Resting HR', d.rhr != null ? d.rhr + ' bpm' : null],
    ['💚', 'Recovery', d.recovery != null ? d.recovery + '%' : null],
    ['⚡', 'Strain', d.strain != null ? d.strain : null],
    ['💓', 'HRV', d.hrv != null ? d.hrv + ' ms' : null],
    ['👟', 'Steps', d.steps != null ? fmt(d.steps) : null],
    ['⚖️', 'Weight', d.weight != null && profile()?.showWeight ? d.weight + ' lb' : null],
    ['🔋', 'Energy', d.energy ? d.energy + '/5' : null],
  ].filter(i => i[2] != null);
  const burn = d.burned ?? (d.active != null && d.resting != null ? d.active + d.resting : null);
  return `<section class="card body-card">
    <div class="card-head"><h3>${lab('⌚', 'watch')}Recovery</h3>${items.length || burn != null ? '<button class="link" data-act="body">Edit</button>' : ''}</div>
    <button class="burn" data-act="body">
      <div class="burn-total"><b>${burn != null ? fmt(burn) : '–'}</b><span>🔥 cal burned</span></div>
      <div class="burn-split"><div><b>${d.active != null ? fmt(d.active) : '–'}</b><span>active</span></div><div><b>${d.resting != null ? fmt(d.resting) : '–'}</b><span>resting</span></div></div>
    </button>
    ${items.length ? `<div class="stat-grid tap" data-act="body">${items.map(i => `<div class="stat"><span class="stat-ico">${i[0]}</span><div><div class="stat-v">${esc(i[2])}</div><div class="stat-l">${i[1]}</div></div></div>`).join('')}</div>` : ''}
    <div class="btn-row mt"><button class="btn primary grow" data-act="body">✏️ Type it in</button><button class="btn soft grow" data-act="healthSync">⌚ Apple Health</button></div>
  </section>`;
}

function gutCard(date) {
  const eps = db.list('stomach').filter(e => e.date === date).sort((a, b) => a.time.localeCompare(b.time));
  return `<section class="card gut">
    <div class="card-head"><h3>Digestion</h3>${eps.length ? `<span class="muted small">${eps.length} logged</span>` : ''}</div>
    ${eps.map(e => { const s = SEVERITY[e.severity - 1] || SEVERITY[2]; return `<button class="entry" data-act="editGut" data-id="${e.id}">
      <div class="e-main"><div class="e-name">${s.e} ${s.t} · ${fmtTime(e.time)}</div><div class="e-sub">${esc(((e.symptoms || []).join(', ') || 'No symptoms picked') + (e.where ? ' · ' + e.where : ''))}</div></div><div class="chev">›</div></button>`; }).join('')}
    <button class="gut-btn" data-act="gut">Log stomach symptoms</button>
  </section>`;
}

function feelCard(date) {
  const logs = db.list('feel').filter(e => e.date === date).sort((a, b) => a.time.localeCompare(b.time));
  return `<section class="card feel">
    <div class="card-head"><h3>How you feel</h3>${logs.length ? `<span class="muted small">${logs.length} logged</span>` : ''}</div>
    ${logs.map(e => { const l = OFF_LEVELS[e.level - 1] || OFF_LEVELS[1]; return `<button class="entry" data-act="editFeel" data-id="${e.id}">
      <div class="e-main"><div class="e-name">${l.e} ${l.t} · ${fmtTime(e.time)}</div><div class="e-sub">${esc((e.feelings || []).join(', ') || 'Just off')}</div></div><div class="chev">›</div></button>`; }).join('')}
    <button class="feel-btn" data-act="feel">Feeling off? Log it</button>
  </section>`;
}

// ===== FOODS =====
function foodSub(f) {
  return `${f.brand ? esc(f.brand) + ' · ' : ''}${fmt(num(f.cal))} cal / ${fmt(num(f.servingG))} g${f.servingLabel ? ' (' + esc(f.servingLabel) + ')' : ''}`;
}
function sortedFoods(q = '') {
  q = q.trim().toLowerCase();
  return db.list('foods').filter(f => !q || (f.name + ' ' + (f.brand || '')).toLowerCase().includes(q))
    .sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || a.name.localeCompare(b.name));
}
function foodListHTML() {
  const list = sortedFoods(ui.foodQ);
  if (!db.list('foods').length) return `<div class="empty"><div class="empty-ico">🏷️</div><b>Save the foods you buy</b>
    <p>Photograph the nutrition label or scan the barcode once. After that, enter the grams you weighed and the macros are calculated for you.</p>
    <button class="btn primary" data-act="newFood">＋ Add your first food</button></div>`;
  if (!list.length) return `<p class="muted center">No foods match “${esc(ui.foodQ)}”.</p>`;
  return list.map(f => `<button class="row" data-act="food" data-id="${f.id}">${thumb(f.photo, foodEmoji(f.name, '🥣'))}
    <div class="row-main"><div class="row-name"><span class="rn">${esc(f.name)}</span>${f.fav ? ' <span class="star">★</span>' : ''}${gfBadge('food', f)}</div><div class="row-sub">${foodSub(f)}</div></div><span class="chev">›</span></button>`).join('');
}
function screenFoods() {
  return `${header('My Foods', `${db.list('foods').length} saved`)}
  <div class="pad">
    <div class="action-grid">
      <button class="action" data-act="newFood"><span>📷</span>Snap label</button>
      <button class="action" data-act="scan"><span>▦</span>Scan barcode</button>
      <button class="action" data-act="online"><span>🔎</span>Search online</button>
    </div>
    <div class="search"><input type="search" placeholder="Search my foods" value="${esc(ui.foodQ)}" data-input="foodQ" autocomplete="off"></div>
    <div class="list" id="foodList">${foodListHTML()}</div>
  </div>`;
}

// ===== RECIPES =====
function recipeListHTML() {
  const q = ui.recipeQ.trim().toLowerCase();
  const all = db.list('recipes');
  if (!all.length) return `<div class="empty"><div class="empty-ico">🍲</div><b>No recipes yet</b>
    <p>Build a recipe from your saved foods, weigh the finished dish, and log any amount of it in grams — macros calculated automatically.</p>
    <button class="btn primary" data-act="newRecipe">＋ New recipe</button></div>`;
  const list = all.filter(r => !q || r.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  return list.map(r => {
    const info = recipeInfo(r, getFood);
    const per = info.servings ? scale(info.total, 1 / info.servings) : scale(info.per, 100);
    return `<button class="row" data-act="recipe" data-id="${r.id}">${thumb(r.photo, foodEmoji(r.name, '🍲'))}
      <div class="row-main"><div class="row-name"><span class="rn">${esc(r.name)}</span>${gfBadge(r.ingredients ? 'recipe' : 'food', r)}</div>
      <div class="row-sub">${fmt(per.cal)} cal ${info.servings ? '/ serving' : '/ 100 g'} · ${macroLine(per)}</div></div><span class="chev">›</span></button>`;
  }).join('') || `<p class="muted center">No recipes match.</p>`;
}
function screenRecipes() {
  return `${header('Recipes', `${db.list('recipes').length} saved`, `<button class="top-btn" data-act="newRecipe">＋ New</button>`)}
  <div class="pad">
    ${activePreps().length ? `<section class="card prep-card"><div class="card-head"><h3>${lab('🥡', 'box')}In the fridge</h3></div>${prepRows(activePreps())}</section>`
      : db.list('recipes').length ? `<div class="prep-hint">🥡 <div><b>Meal prepping?</b> Open a recipe and tap <b>I meal-prepped this</b>. Pulse splits the batch into containers so each one is a single tap to log.</div></div>` : ''}
    ${db.list('recipes').length ? `<div class="search"><input type="search" placeholder="Search recipes" value="${esc(ui.recipeQ)}" data-input="recipeQ"></div>` : ''}
    <div class="list" id="recipeList">${recipeListHTML()}</div>
    ${ideasCard()}
  </div>`;
}

// Meal prep ideas: AI picks dish names from what she already makes, and each
// one links to real recipes online. Pulse never writes the recipe itself.
function ideasCard() {
  const st = ui.ideas;
  return `<section class="card ideas-card"><div class="card-head"><h3>${lab('💡', 'bulb')}Meal prep inspo</h3>${st?.list ? `<button class="link" data-act="getIdeas">New ideas</button>` : ''}</div>
    ${!st ? `<p class="muted small">Ideas picked from what you already make and eat, with real recipes to find online.</p><button class="btn soft full" data-act="getIdeas">✨ Give me ideas</button>`
      : st.loading ? skel('ideas', 'Thinking about what you\'d like')
      : st.error ? `<p class="muted small">${st.error}</p><button class="btn soft full" data-act="getIdeas">Try again</button>`
      : st.list.map(x => `<a class="idea" href="https://www.google.com/search?q=${encodeURIComponent(`${x.name} gluten free meal prep recipe`)}" target="_blank" rel="noopener">
          <div class="grow"><b>${esc(x.name)}</b><div class="muted tiny">${esc(x.why)}</div></div><span class="idea-go">Find recipe ↗</span></a>`).join('')
        + `<p class="muted tiny">Opens recipes online. Double-check every ingredient is gluten-free (sauces, broth, seasoning mixes).</p>`}
  </section>`;
}
async function getIdeas() {
  const names = new Map();
  const bump = (n, w) => n && names.set(n, (names.get(n) || 0) + w);
  db.list('recipes').forEach(r => bump(r.name, 3));
  db.list('preps').forEach(p => bump(p.name, 4));
  db.list('entries').filter(e => e.date >= addDays(dateStr(), -30) && e.kind !== 'quick').forEach(e => bump(e.name, 1));
  const likes = [...names.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([n]) => n).join(', ');
  ui.ideas = { loading: true }; queueRender();
  try {
    const r = await fetch(CONFIG_PUSH() + '/ideas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ likes }) });
    const j = await r.json();
    ui.ideas = r.ok && j.ideas?.length ? { list: j.ideas } : { error: 'Pulse is busy right now. Try again in a minute.' };
  } catch { ui.ideas = { error: "Can't reach Pulse. Check your connection." }; }
  queueRender();
}

// ===== TRENDS =====
function streak() {
  const days = new Set(db.list('entries').map(e => e.date));
  let d = dateStr(), n = 0;
  if (!days.has(d)) d = addDays(d, -1);
  while (days.has(d)) { n++; d = addDays(d, -1); }
  return n;
}

function screenTrends() {
  const n = ui.range, today = dateStr();
  const dates = Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));
  const by = {};
  for (const e of db.list('entries')) (by[e.date] ||= []).push(e.macros);
  const totals = dates.map(d => by[d] ? sumMacros(by[d]) : null);
  const logged = totals.filter(Boolean);
  const avg = k => logged.length ? logged.reduce((s, t) => s + t[k], 0) / logged.length : 0;
  const g = goals();
  const days = dates.map(d => db.get('days', d) || {});
  const labels = dates.map(d => { const x = parseDate(d); return `${x.getMonth() + 1}/${x.getDate()}`; });
  const v = k => totals.map(t => t ? t[k] : 0);
  const dv = k => days.map(d => d[k] ?? null);

  const avgP = avg('p'), avgC = avg('c'), avgF = avg('f');
  const kc = avgP * 4 + avgC * 4 + avgF * 9 || 1;
  const both = dates.map((d, i) => totals[i] && days[i].burned ? [totals[i].cal, days[i].burned] : null).filter(Boolean);
  const avgIn = both.length ? both.reduce((s, b) => s + b[0], 0) / both.length : 0;
  const avgOut = both.length ? both.reduce((s, b) => s + b[1], 0) / both.length : 0;
  const sleepVals = days.map(d => d.sleepMin != null ? d.sleepMin / 60 : 0);
  const sleepLogged = sleepVals.filter(Boolean);
  const recov = dv('recovery').filter(x => x != null);

  // top foods in range
  const counts = new Map();
  db.list('entries').forEach(e => { if (e.date >= dates[0] && e.kind !== 'quick') { const c = counts.get(e.name) || { n: 0, cal: 0 }; c.n++; c.cal += e.macros.cal; counts.set(e.name, c); } });
  const top = [...counts.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 5);

  return `${header('Trends', streak() ? `🔥 ${streak()}-day logging streak` : '', `<button class="top-btn" data-act="calendar">${icon('calendar')} Calendar</button>`)}
  <div class="pad">
    ${askBar()}
    ${DEMO || parseDate(dateStr()).getDay() === 0 ? `<button class="wrapped-btn" data-act="wrapped"><span>▶</span><span class="grow"><b>Your last 7 days, Wrapped</b><small>Tap through your week</small></span></button>` : ''}
    <div class="seg range">${[7, 30, 90].map(r => `<button class="${ui.range === r ? 'on' : ''}" data-act="range" data-r="${r}">${r === 7 ? 'Week' : r === 30 ? 'Month' : '3 months'}</button>`).join('')}</div>

    <section class="card" id="trCal">
      <div class="card-head"><h3>Calories</h3><span class="muted small">${logged.length}/${n} days logged</span></div>
      <div class="big-stats"><div data-act="statFlip" data-k="avg" role="button"><b>${fmt(avg('cal'))}</b><span>avg / day</span></div><div data-act="statFlip" data-k="goal" role="button"><b>${fmt(g.cal)}</b><span>goal</span></div><div data-act="statFlip" data-k="target" role="button"><b>${logged.filter(t => Math.abs(t.cal - g.cal) <= g.cal * 0.1).length}</b><span>days on target</span></div></div>
      ${barChart({ values: v('cal'), labels, dates, goal: g.cal, colorFn: x => x > g.cal * 1.1 ? 'var(--warn)' : 'var(--purple-3)' })}
      <p class="muted tiny center">Tap a bar to open that day. Dashed line = goal.</p>
    </section>

    <section class="card">
      <div class="card-head"><h3>Protein</h3><span class="muted small">avg ${fmt(avgP)} g · goal ${fmt(g.p)} g</span></div>
      ${barChart({ values: v('p'), labels, dates, goal: g.p, color: 'var(--p)' })}
    </section>

    <section class="card">
      <h3>Average macro split</h3>
      ${logged.length ? `<div class="split"><i class="bg-p" style="flex:${avgP * 4}"></i><i class="bg-c" style="flex:${avgC * 4}"></i><i class="bg-f" style="flex:${avgF * 9}"></i></div>
      <div class="split-legend">
        <div><span class="dot bg-p"></span>Protein <b>${fmt(avgP)} g</b> <small>${Math.round(avgP * 400 / kc)}%</small></div>
        <div><span class="dot bg-c"></span>Carbs <b>${fmt(avgC)} g</b> <small>${Math.round(avgC * 400 / kc)}%</small></div>
        <div><span class="dot bg-f"></span>Fat <b>${fmt(avgF)} g</b> <small>${Math.round(avgF * 900 / kc)}%</small></div>
      </div>` : `<div class="chart-empty">Nothing logged in this range yet</div>`}
    </section>

    <section class="card" id="trBurn">
      <div class="card-head"><h3>Intake vs. burned</h3></div>
      ${both.length ? `<div class="big-stats"><div data-act="statFlip" data-k="in" role="button"><b>${fmt(avgIn)}</b><span>avg eaten</span></div><div data-act="statFlip" data-k="out" role="button"><b>${fmt(avgOut)}</b><span>avg burned</span></div><div data-act="statFlip" data-k="net" role="button"><b class="${avgIn - avgOut < -300 ? 'warn-t' : ''}">${avgIn - avgOut > 0 ? '+' : ''}${fmt(avgIn - avgOut)}</b><span>difference</span></div></div>
      ${lineChart({ series: [{ values: totals.map((t, i) => t && days[i].burned ? t.cal : null), color: 'var(--purple-3)' }, { values: days.map((d, i) => totals[i] && d.burned ? d.burned : null), color: 'var(--warn)' }], labels })}
      <div class="legend"><span><i class="dot" style="background:var(--purple-3)"></i>Eaten</span><span><i class="dot" style="background:var(--warn)"></i>Burned</span></div>
      ${avgIn - avgOut < -300 ? `<p class="tip">You're averaging ${fmt(avgOut - avgIn)} cal under what you burn. Under-eating can affect recovery and performance.</p>` : ''}`
      : `<p class="muted small">Log calories burned (from your wearable) on days you log food to compare them here.</p>`}
    </section>

    <section class="card">
      <div class="card-head"><h3>Sleep</h3><span class="muted small">${sleepLogged.length ? 'avg ' + fmtSleep(sleepLogged.reduce((a, b) => a + b, 0) / sleepLogged.length * 60) : ''}</span></div>
      ${barChart({ values: sleepVals, labels, dates, goal: sleepGoal() / 60, color: 'var(--lav)', fmtY: x => x + 'h' })}
    </section>

    <section class="card">
      <div class="card-head"><h3>${lab('🌙', 'sleep')}Sleep schedule</h3><span class="muted small">${(() => { const b = days.filter(d => d.bed); return b.length ? `${b.filter(nearPlan).length}/${b.length} near plan` : ''; })()}</span></div>
      ${sleepChart({ nights: days.map(d => d.bed && d.wake ? { bed: toMin(d.bed), wake: toMin(d.wake) < toMin(d.bed) ? toMin(d.wake) + 1440 : toMin(d.wake), goal: toMin(bedGoal(addDays(d.id, -1))) } : null), labels, goal: toMin(bedGoal(addDays(dateStr(), -1))), fmtT: v => fmtTime(fromMin(v)).replace(':00', '') })}
      <p class="muted tiny center">Each bar runs from bedtime (top) to wake-up. The green band is within 30 min of your bedtime goal.</p>
    </section>

    <section class="card">
      <div class="card-head"><h3>Recovery</h3><span class="muted small">${recov.length ? 'avg ' + Math.round(recov.reduce((a, b) => a + b, 0) / recov.length) + '%' : ''}</span></div>
      ${barChart({ values: dv('recovery').map(x => x || 0), labels, dates, top: 100, colorFn: x => x >= 67 ? 'var(--good)' : x >= 34 ? 'var(--mid)' : 'var(--bad)', fmtY: x => x + '%' })}
    </section>

    <section class="card">
      <div class="card-head"><h3>Strain</h3></div>
      ${barChart({ values: dv('strain').map(x => x || 0), labels, dates, color: 'var(--c)', fmtY: x => Math.round(x * 10) / 10 })}
    </section>


    ${top.length ? `<section class="card"><h3>Most-logged foods</h3>${top.map(([name, c]) => `<div class="kv-row"><span>${esc(name)}</span><span class="muted">${c.n}×</span></div>`).join('')}</section>` : ''}

    ${recoveryCard()}
    ${injuryTrends()}
    ${brickTrends(dates)}
    ${feelTrends(dates)}
    ${gutTrends(dates)}
    ${cycleTrends()}
    <button class="btn soft full" data-act="shareImg">📸 Save summary to Photos</button>
  </div>`;
}

// Weight with a 7-day average line, since single weigh-ins swing with water and salt.
const weighIns = () => db.list('days').filter(d => d.weight != null).sort((a, b) => a.id.localeCompare(b.id));
function weekAvg(all, date) {
  const w = all.filter(x => x.id <= date && x.id > addDays(date, -7)).map(x => x.weight);
  return w.length ? w.reduce((a, b) => a + b, 0) / w.length : null;
}
function weightCard(dates, labels) {
  const all = weighIns(), inRange = all.filter(d => d.id >= dates[0]);
  const head = `<div class="card-head"><h3>${lab('⚖️', 'scale')}Body weight</h3><button class="pill-btn sm" data-act="logWeight">＋ Log weight</button></div>`;
  if (!all.length) return `<section class="card">${head}<p class="muted small">Weigh in a few mornings a week. Pulse shows a 7-day average, so daily swings don't matter.</p></section>`;
  const last = all[all.length - 1];
  const raw = dates.map(d => db.get('days', d)?.weight ?? null);
  const avg = dates.map(d => all.some(x => x.id <= d && x.id > addDays(d, -7)) ? weekAvg(all, d) : null);
  const change = inRange.length >= 2 ? weekAvg(all, last.id) - weekAvg(all, inRange[0].id) : null;
  const r1 = x => Math.round(x * 10) / 10;
  return `<section class="card">${head}
    <div class="big-stats"><div><b>${r1(last.weight)}</b><span>latest · ${fmtDay(last.id)}</span></div><div><b>${r1(weekAvg(all, last.id))}</b><span>7-day avg</span></div>
      <div><b>${change == null ? '–' : (change > 0 ? '+' : '') + r1(change)}</b><span>change this range</span></div></div>
    ${inRange.length >= 2 ? lineChart({ series: [{ values: raw, color: 'var(--lav-2)' }, { values: avg, color: 'var(--purple-3)' }], labels, fmtY: x => Math.round(x) })
      + `<div class="legend"><span><i class="dot" style="background:var(--lav-2)"></i>Weigh-ins</span><span><i class="dot" style="background:var(--purple-3)"></i>7-day average</span></div>` : ''}
    <p class="muted tiny">Daily swings are normal. Watch the average line.</p>
  </section>`;
}
function openWeight(date = dateStr()) {
  const last = weighIns().pop();
  const s = openSheet({
    title: 'Log weight',
    body: `<div class="amt-input"><input id="wv" type="text" inputmode="decimal" value="${db.get('days', date)?.weight ?? ''}" placeholder="${last ? last.weight : 'lb'}" aria-label="Weight in pounds"><span class="muted">lb</span></div>
      <div class="field"><label>Date</label><input type="date" id="wd" value="${date}"></div>
      ${last ? `<p class="muted small center">Last: ${last.weight} lb · ${fmtDay(last.id)}</p>` : ''}`,
    footer: `<button class="btn ghost" data-x="close">Cancel</button><button class="btn primary grow" data-x="save">Save</button>`,
  });
  s.on('click', '[data-x="save"]', () => {
    const w = optNum(s.$('#wv').value), d = okDay(s.$('#wd').value) || date;
    if (!(w > 0)) return toast('What do you weigh?', 'Type a number first', 'need');
    db.put('days', { ...(db.get('days', d) || { id: d, date: d }), weight: w });
    s.close(); toast('Weight saved', '', 'scale');
  });
  s.focus('#wv');
}

function gutTrends(dates) {
  const all = db.list('stomach');
  const inRange = all.filter(e => e.date >= dates[0]);
  const a = analyzeGut(db.list('entries'), all, entryTags, { windowH: ui.gutWindow });
  const pct = x => Math.round(x * 100) + '%';
  const sym = new Map();
  inRange.forEach(e => (e.symptoms || []).forEach(s => sym.set(s, (sym.get(s) || 0) + 1)));
  return `<section class="card gut-trends">
    <div class="card-head"><h3>${lab('🔍', 'search')}Digestion patterns</h3></div>
    <div class="big-stats"><div><b>${inRange.length}</b><span>episodes</span></div><div><b>${inRange.length ? (inRange.reduce((s, e) => s + e.severity, 0) / inRange.length).toFixed(1) : '–'}</b><span>avg severity /5</span></div><div><b>${new Set(inRange.map(e => e.date)).size}</b><span>days affected</span></div></div>
    ${sym.size ? `<p class="small">Most common: ${[...sym.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(s => `<b>${esc(s[0])}</b> (${s[1]})`).join(', ')}</p>` : ''}
    ${gutTiming(all)}
    ${periodShare(all, 'stomach logs') ? `<div class="facts">${periodShare(all, 'stomach logs')}</div>` : ''}
    ${a.episodes < 3 ? `<p class="muted small">After 3 stomach logs, this points out possible trigger foods.</p>` : `
      <div class="win"><span class="grow">How far back to look</span>
        ${[4, 12, 24].map(w => `<button class="chip sm ${ui.gutWindow === w ? 'on' : ''}" data-act="gutWin" data-w="${w}">${w}h</button>`).join('')}</div>
      <p class="muted small">Normally, ${pct(a.base)} of what you eat is followed by stomach trouble within ${ui.gutWindow}h.</p>
      ${a.foods.length ? `<h4>Possible triggers</h4>${a.foods.map(f => `<div class="suspect"><div><b>${esc(f.name)}</b><div class="muted tiny">Eaten ${f.eaten}× · trouble after ${f.hit} of them</div></div><span class="badge">${pct(f.rate)}</span></div>`).join('')}`
        : `<p class="small">No clear trigger foods yet. Keep logging 👍</p>`}
      ${a.tags.length ? `<h4>Possible trigger types</h4><div class="chips">${a.tags.map(t => `<span class="chip sm warnchip">${esc(t.name)} · ${pct(t.rate)}</span>`).join('')}</div>` : ''}
      ${a.safe.length ? `<h4>Seem safe for you</h4><div class="chips">${a.safe.map(s => `<span class="chip sm safechip">${esc(s.name)}</span>`).join('')}</div>` : ''}
      ${gutDays()}
      <p class="muted tiny">These are patterns, not a diagnosis. Food types are guessed from names unless you tag the food yourself. Talk to a dietitian or doctor about anything persistent.</p>`}
    <div class="btn-row"><button class="btn soft grow" data-act="gutHistory">All logs</button><button class="btn soft grow" data-act="report">Share report</button></div>
  </section>`;
}

// When episodes happen: time of day, how long after eating, what else was going on.
function gutTiming(all) {
  if (all.length < 3) return '';
  const parts = [['Morning', 5, 12], ['Afternoon', 12, 17], ['Evening', 17, 22], ['Night', 22, 29]];
  const part = h => parts.find(p => (h < 5 ? h + 24 : h) >= p[1] && (h < 5 ? h + 24 : h) < p[2])[0];
  const pc = new Map();
  all.forEach(e => { const k = part(+e.time.slice(0, 2)); pc.set(k, (pc.get(k) || 0) + 1); });
  const [topPart, topN] = [...pc.entries()].sort((x, y) => y[1] - x[1])[0];
  const ents = db.list('entries').map(x => toTs(x.date, x.time)).sort((a, b) => b - a);
  const gaps = all.map(e => { const t = toTs(e.date, e.time), last = ents.find(x => x <= t); return last && t - last <= 12 * 3600e3 ? (t - last) / 3600e3 : null; }).filter(x => x != null);
  const ctx = new Map();
  all.forEach(e => (e.context || []).forEach(c => ctx.set(c, (ctx.get(c) || 0) + 1)));
  const topCtx = [...ctx.entries()].filter(c => c[1] >= 2).sort((x, y) => y[1] - x[1]).slice(0, 4);
  return `<div class="facts">
    <div class="fact"><span>🕒</span><div>Most often in the <b>${topPart.toLowerCase()}</b> <span class="muted">(${topN} of ${all.length})</span></div></div>
    ${gaps.length >= 3 ? `<div class="fact"><span>⏱️</span><div>Usually starts about <b>${hrsMin(median(gaps))}</b> after eating</div></div>` : ''}
    ${topCtx.length ? `<div class="fact"><span>📝</span><div>Often logged with ${topCtx.map(c => `<b>${esc(c[0].toLowerCase())}</b> (${c[1]})`).join(', ')}</div></div>` : ''}
  </div>`;
}

function gutDays() {
  const bad = new Set(db.list('stomach').map(e => e.date));
  const m = DAY_METRICS;
  const diffs = compareDays(dayRows(), r => bad.has(r.date), [m.f, m.fiber, m.cal, m.water, m.sleep, m.lastMeal, m.recovery]).slice(0, 4);
  return diffs.length ? `<h4>On days with stomach trouble</h4>${diffRows(diffs)}` : '';
}

function feelTrends(dates) {
  const all = db.list('feel');
  const inRange = all.filter(e => e.date >= dates[0]);
  if (!all.length) return `<section class="card"><div class="card-head"><h3>${lab('😵‍💫', 'feel')}Feeling off</h3></div>
    <p class="muted small">Feeling off? Log it in Body. After a few, this shows what's different on those days.</p></section>`;
  const fc = new Map();
  inRange.forEach(e => (e.feelings || []).forEach(f => fc.set(f, (fc.get(f) || 0) + 1)));
  const offDates = new Set(all.map(e => e.date));
  const m = DAY_METRICS;
  const diffs = compareDays(dayRows(), r => offDates.has(r.date), [m.sleep, m.recovery, m.cal, m.c, m.p, m.water, m.strainPrev]).slice(0, 5);
  const foods = analyzeGut(db.list('entries'), all, entryTags, { windowH: 6 });
  // Skip staples eaten most days; they'd show up before almost anything.
  const loggedDays = new Set(db.list('entries').map(e => e.date)).size;
  const daysWith = key => new Set(db.list('entries').filter(e => e.kind + ':' + e.refId === key).map(e => e.date)).size;
  foods.foods = foods.foods.filter(f => f.lift >= 1.5 && daysWith(f.key) < loggedDays * 0.6);
  return `<section class="card gut-trends">
    <div class="card-head"><h3>${lab('😵‍💫', 'feel')}Feeling off</h3></div>
    <div class="big-stats"><div><b>${inRange.length}</b><span>check-ins this range</span></div><div><b>${new Set(inRange.map(e => e.date)).size}</b><span>days affected</span></div></div>
    ${fc.size ? `<div class="chips">${[...fc.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5).map(f => `<span class="chip sm">${NEWLOOK ? "" : feelEmoji(f[0]) + " "}${esc(f[0])} · ${f[1]}</span>`).join('')}</div>` : ''}
    ${periodShare(all, 'check-ins') ? `<div class="facts">${periodShare(all, 'check-ins')}</div>` : ''}
    ${offDates.size < 3 ? `<p class="muted small mt">Log at least 3 off days (and keep logging food and sleep) to see what's different about them.</p>`
      : diffs.length ? `<h4>What's different on off days</h4>${diffRows(diffs)}`
      : `<p class="small mt">No clear difference in sleep, food or recovery on off days yet.</p>`}
    ${foods.episodes >= 3 && foods.foods.length ? `<h4>Often eaten in the 6h before</h4><div class="chips">${foods.foods.slice(0, 4).map(f => `<span class="chip sm warnchip">${esc(f.name)}</span>`).join('')}</div>` : ''}
    <p class="muted tiny">Patterns, not a diagnosis. If it's frequent or severe, bring this to your athletic trainer or doctor.</p>
    <button class="btn soft full" data-act="feelHistory">All check-ins</button>
  </section>`;
}

// ===== ME =====
const switchRow = (k, label, sub, def = false) => `<button class="switch-row" data-act="toggle" data-k="${k}"${def ? ' data-def="1"' : ''}><span class="grow">${label}<div class="muted tiny">${sub}</div></span><span class="switch ${profile()?.[k] ?? def ? 'on' : ''}"><i></i></span></button>`;
function screenMe() {
  const p = profile() || {}, g = goals();
  const cloud = sync.enabled && sync.currentUser();
  const gi = (k, label, unit) => `<div class="field"><label>${label}</label><div class="unit-in"><input inputmode="decimal" value="${g[k]}" data-change="goal" data-k="${k}"><span>${unit}</span></div></div>`;
  const statusTxt = { idle: 'Ready', syncing: 'Syncing…', ok: 'All backed up ✓', error: 'Sync problem — will retry', offline: 'Offline — will sync later' }[sync.status];
  return `${header('Settings', 'Goals, meds, reminders and more')}
  <div class="pad">
    <section class="card profile">
      <div class="avatar">${esc(firstName()[0]?.toUpperCase() || '?')}</div>
      <div class="grow"><input class="name-in" value="${esc(p.name || '')}" placeholder="Your name" data-change="name" aria-label="Your name">
      <div class="muted small">${cloud ? esc(cloud.email) : '🔒 Private. Stays on this phone.'}</div></div>
    </section>
    ${NEWLOOK ? `<button class="card cz-entry" data-act="customize"><span class="cz-entry-ic">${icon('palette')}</span><span class="grow"><b>Customize</b><span class="muted small">${custom().accent || custom().darkTone || custom().cats || custom().pal ? 'Your theme, colors and layout' : 'Theme, colors and home screen layout'}</span></span>
      <span class="cz-entry-dots"><i style="background:var(--purple-3)"></i><i style="background:var(--k-water)"></i><i style="background:var(--k-food)"></i></span><span class="chev">›</span></button>` : ''}
    <section class="card set-list">
      ${[['calLinks', 'calendar', `Linked calendars${calLinks().length ? ` (${calLinks().length})` : ''}`], ['games', 'ball', 'Games schedule'], ['updateTour', 'spark', "What's new"], ['tour', 'target', 'Show me around'], ...(DEMO ? [['winPreview', 'trophy', 'Preview the win screen']] : [])]
        .map(([act, ic, label]) => `<button class="set-row" data-act="${act}">${NEWLOOK ? icon(ic) : ''}<span class="grow">${label}</span><span class="chev">›</span></button>`).join('')}
    </section>

    <section class="card">
      <h3>Your setup</h3>
      ${OWNER?.glutenFree ? '' : switchRow('glutenFree', '🌾 I eat gluten-free', 'Flags foods and recipes that contain or may contain gluten.')}
      ${switchRow('showWeight', '⚖️ Show body weight', 'Off by default. Adds a weight card to Body.')}
      ${switchRow('showPeriod', '🌸 Period tracking', 'A small row in Body. It never shows up on summary images.', true)}
      <div class="kv-row goal-row"><span>🌙 Sleep goal<div class="muted tiny">Bedtime each night works back from this</div></span><select class="time-in" data-change="sleepGoal" aria-label="Sleep goal">${[420, 450, 480, 510, 540, 570, 600].map(m => `<option value="${m}" ${m === sleepGoal() ? 'selected' : ''}>${fmtSleep(m)}</option>`).join('')}</select></div>
      <button class="btn soft full mt" data-act="wakeTimes">⏰ Usual wake-up times</button>
      <button class="btn soft full mt" data-act="editMeds">💊 Edit meds & vitamins</button>
    </section>

    ${notifyCard()}

    <section class="card">
      <h3>Daily goals</h3>
      <div class="grid2">${gi('cal', 'Calories', 'cal')}${gi('p', 'Protein', 'g')}${gi('water', 'Water', 'oz')}${OPTIONAL_MACROS.filter(([k]) => tracks(k)).map(([k, l]) => gi(k, l, 'g')).join('')}</div>
      <div class="chip-row">${OPTIONAL_MACROS.map(([k, l]) => `<button class="chip ${tracks(k) ? 'on' : ''}" data-act="trackTog" data-k="${k}">${NEWLOOK ? icon(tracks(k) ? 'check' : 'plus') : tracks(k) ? '✓ ' : '＋ '}${l}</button>`).join('')}</div>
      <p class="muted tiny">${p.goalsGuess ? "These are Pulse's starting point. Swap in your dietitian's numbers when you have them." :'Use targets from your dietitian or coach. Changes save automatically.'}</p>
      ${tracks('c') || tracks('f') ? `<button class="btn soft full" data-act="calcMacros">Work out fat & carbs for me</button>` : ''}
    </section>

    <section class="card">
      <h3>Appearance</h3>
      <div class="seg">${['system', 'light', 'dark'].map(t => `<button class="${(p.theme || 'system') === t ? 'on' : ''}" data-act="theme" data-t="${t}">${{ system: 'Match phone', light: 'Light', dark: 'Dark' }[t]}</button>`).join('')}</div>

    </section>

    <section class="card">
      <h3>Account & backup</h3>
      ${cloud ? `<div class="kv-row"><span>Cloud sync</span><span class="muted">${statusTxt}</span></div>
        <div class="btn-row"><button class="btn soft grow" data-act="syncNow">Sync now</button><button class="btn ghost grow" data-act="signOut">Sign out</button></div>`
      : `<p class="small muted">Your data lives on this phone. Download a backup now and then so you never lose it.</p>`}
      <div class="btn-col">
        <button class="btn soft" data-act="backup">${NEWLOOK ? icon('download') : '⬇︎'} Download backup</button>
        <label class="btn soft">${NEWLOOK ? icon('upload') : '⬆︎'} Restore from backup<input type="file" accept=".json,application/json" hidden data-change="restore"></label>
        <button class="btn soft" data-act="shareImg">📸 Save summary to Photos</button>
      </div>
      <p class="muted tiny">${plural(db.list('foods').length, 'food')} · ${plural(db.list('recipes').length, 'recipe')} · ${plural(new Set(db.list('entries').map(e => e.date)).size, 'day')} logged</p>
    </section>
    ${DEV ? `<section class="card dev-card"><h3>${lab('🛠️', 'tool')}Developer mode</h3><p class="muted small">Test version with sample data. Carly's app doesn't change until you say push. Tap any change to see it.</p><p class="muted tiny">${screenCheck()}</p>
      <div class="whatsnew">${WHATS_NEW.map(([k, t, d], i) => `<button class="wn" data-act="devShow" data-k="${k}"><span class="wn-n">${i + 1}</span><span class="grow"><b>${t}</b><span class="muted tiny">${d}</span></span><span class="chev">›</span></button>`).join('')}</div>
      <button class="btn soft full mt" data-act="devLeave">Leave developer mode</button></section>` : ''}
    <button class="ver" data-act="verTap">Pulse ${APP_VERSION}${DEV ? ' · dev' : ''}</button>


  </div>`;
}

// ---------- global events ----------
const acts = {
  tab: (d, el) => {
    if (ui.navHeld) { ui.navHeld = false; return; }
    if (el?.closest('#nav')) { const ic = el.querySelector('svg'); ic?.classList.remove('tap'); void ic?.getBoundingClientRect(); ic?.classList.add('tap'); buzz(); }
    if (d.tab === ui.tab) return window.scrollTo({ top: 0, behavior: smoothScroll() });
    const from = TAB_ORDER.indexOf(ui.tab), to = TAB_ORDER.indexOf(d.tab);
    go(d.tab, from >= 0 && to >= 0 ? Math.sign(to - from) : 0);
  },
  fabMenu: () => openLogMenu(),
  day: d => { ui.date = addDays(ui.date, +d.n); render(); growIn(main); },
  today: () => { ui.date = dateStr(); render(); growIn(main); },
  add: d => openPicker({ meal: d.meal || defaultMeal(), date: ui.date }),
  editEntry: d => editEntry(d.id),
  copyMeal: d => copyMeal(d.meal),
  water: d => addWater(+d.oz),
  waterAmt: () => openWater(),
  schedule: () => go('plan'),
  planWeek: d => { ui.planWeek = +d.n ? (ui.planWeek || 0) + +d.n : 0; render(); growIn(main); },
  planDay: d => openDay(d.d),
  foodView: d => { rememberScroll(); ui.foodView = d.v; render(); restoreScroll(); growIn(main); },
  cafLog: () => openCaf(),
  qgo: d => { if (ui.quickHeld) { ui.quickHeld = false; return; } quickGo(d.k); },
  customize: () => openCustomize(),
  updateTour: () => showUpdate(true),
  ppHide: d => { try { localStorage.setItem('pulsePPHidden', JSON.stringify([...ppHidden(), d.k])); } catch {} render(); },
  eventEdit: d => openEvent(d.id || null),
  todoEdit: d => openTodo(d.id || null),
  todoDone: (d, el) => toggleTodo(d.id, el),
  games: () => openGames(),
  calLinks: () => openCalLinks(),
  brickStart: () => { if (!brickNow()) { db.put('brick', { id: uid(), start: Date.now(), end: null }); buzz(); toast('Bricked', 'Timer started', 'brick'); } },
  brickStop: () => { const b = brickNow(); if (b) { db.put('brick', { ...b, end: Date.now() }); toast('Unbricked', `${dur(brickMin(b))} bricked`, 'brick'); } },
  brickLog: () => openBrickLog(),
  injuryLog: d => openInjury(d.id || null),
  nudge: d => showNudge(d.k),
  devShow: d => devShow(d.k),
  body: () => openBody(ui.date),
  gut: () => openGut({ date: ui.date }),
  editGut: d => openGut({ ep: db.get('stomach', d.id) }),
  gutHistory: () => openGutHistory(),
  feel: () => openFeel({ date: ui.date }),
  editFeel: d => openFeel({ log: db.get('feel', d.id) }),
  feelHistory: () => openFeelHistory(),
  report: () => exportReport(),
  calendar: () => openCalendar(),
  newFood: () => openFoodForm({ onSaved: f => openFoodDetail(f.id) }),
  food: d => openFoodDetail(d.id),
  scan: () => scanFlow({ onFood: f => openFoodDetail(f.id) }),
  online: () => openOnline({ onSaved: f => openFoodDetail(f.id) }),
  newRecipe: () => openRecipeForm({}),
  recipe: d => openRecipeDetail(d.id),
  range: d => { ui.range = +d.r; render(); growIn(main); },
  gotoDay: d => { ui.date = d.d; go('today'); },
  gutWin: d => { ui.gutWindow = +d.w; render(); growPart($('#main [data-act="gutWin"]')?.closest('.card')); },
  theme: d => { saveProfile({ theme: d.t }); applyTheme(); },
  calcMacros: () => {
    const g = goals(), fat = Math.round(g.cal * 0.27 / 9);
    saveProfile({ goals: { ...g, f: fat, c: Math.max(0, Math.round((g.cal - g.p * 4 - fat * 9) / 4)) } });
    toast('Fat and carbs filled in', 'Fat is about 27% of calories, carbs are the rest');
  },
  syncNow: () => sync.syncNow(),
  signOut: async () => { if (await confirmSheet('Sign out of Pulse on this phone?', 'Sign out', false)) { await sync.signOut(); location.reload(); } },
  backup: () => exportBackup(),
  shareImg: () => openShareImage(),
  activity: d => toggleActivity(d.k),
  addTraining: () => addTraining(),
  packTick: d => { const k = 'pack-' + d.d, got = new Set(profile()?.[k] || []); got.has(d.v) ? got.delete(d.v) : got.add(d.v); buzz(); saveProfile({ [k]: [...got] }); },
  sleepPlan: d => openSleepPlan(d.d),
  wakeTimes: () => openWakeTimes(),
  gfSet: d => { saveProfile({ glutenFree: d.v === '1' }); if (d.v === '1') toast('Gluten warnings on'); },
  med: d => toggleMed(d.id),
  editMeds: () => openMeds(),
  journalTalk: () => openJournal(ui.date, true),
  journal: () => openJournal(),
  healthSync: () => healthSync(),
  healthPaste: () => healthPaste(),
  healthGuide: () => openHealthGuide(),
  toggle: d => saveProfile({ [d.k]: !(profile()?.[d.k] ?? d.def === '1') }),
  toggleAll: () => { const on = !allNotifsOn(); saveProfile(Object.fromEntries(shownNotifs().map(n => [n[0], on]))); toast(on ? 'All reminders on' : 'All reminders off', '', 'bell'); },
  trackTog: d => saveProfile({ track: { ...(profile()?.track || {}), [d.k]: !tracks(d.k) } }),
  period: d => setPeriod(d.f),
  periodFeel: d => togglePeriodFeel(d.k),
  // Seven taps on the version number, then the code, switches this phone to the test build.
  verTap: () => {
    if (DEV) return;
    ui.verTaps = (ui.verTaps || 0) + 1;
    clearTimeout(ui.verT); ui.verT = setTimeout(() => { ui.verTaps = 0; }, 3000);
    if (ui.verTaps < 7) return;
    ui.verTaps = 0;
    if (prompt('Developer code') !== 'pulsedev') return;
    try { localStorage.setItem('pulseDev', '1'); } catch {}
    location.replace('dev/');
  },
  lookSwap: () => { try { localStorage.setItem('pulseLook', NEWLOOK ? 'old' : 'new'); sessionStorage.setItem('pulseQuiet', '1'); } catch {} location.reload(); },
  devLeave: () => { try { localStorage.removeItem('pulseDev'); } catch {} location.replace('../'); },
  winPreview: () => winScreen(GAMES.find(g => g.result?.startsWith('W')) || { ...GAMES[0], result: 'W 72-65' }, true),
  winDone: d => { try { localStorage.setItem('pulseWinSeen', JSON.stringify([...winSeen(), d.d])); } catch {} queueRender(); },
  notifyOn: () => turnOnNotify(),
  eatPrep: d => eatPrep(d.id),
  editPrep: d => openPrep({ prep: db.get('preps', d.id) }),
  logWeight: () => openWeight(),
  ask: d => openAsk(d.q || ''),
  tour: () => startTour(),
  search: () => openSearch(),
  weekDone: d => saveProfile({ ['weekSeen-' + d.d]: true }),
  getIdeas: () => getIdeas(),
  heroFlip: () => flipOpen('.hero', goalsBack, { label: 'Your goals', cls: 'goals-back' }),
  ringFlip: d => {
    const list = ringsFor(ui.date || dateStr()), keys = list.map(r => r.k);
    let i = Math.max(0, keys.indexOf(d.k));
    let seen = 0; try { seen = +localStorage.getItem('pulseRingSwipe') || 0; localStorage.setItem('pulseRingSwipe', seen + 1); } catch {}
    flipOpen('.card.rings', () => ringBack(keys[i]), { label: 'Today\'s details', live: true, pick: d.k, pages: { n: keys.length, get: () => i, set: j => { i = j; }, labels: list.map(r => r.l), hint: seen < 3 } });
    // The first few times, the back slides a little to show it moves sideways.
    if (seen < 3 && !calmMotion()) setTimeout(() => { const s = FLIP?.backEl; s?.animate([{ transform: 'none' }, { transform: 'translateX(-22px)' }, { transform: 'translateX(6px)' }, { transform: 'none' }], { duration: 900, easing: 'cubic-bezier(.4,0,.2,1)' }); }, 900);
  },
  statFlip: (d, el) => { const sec = el.closest('section[id]'); if (sec) flipOpen('#' + sec.id, () => statBack(d.k), { label: 'How this number works', live: true }); },
  gtTick: d => {
    if (d.auto) return toast('Already checked', 'It comes from what you logged');
    const k = 'gt-' + d.d, got = new Set(profile()?.[k] || []);
    if (got.has(d.k)) got.delete(d.k); else { got.add(d.k); buzz(); }
    saveProfile({ [k]: [...got] }); queueRender();
  },
  // Dev only: show the next reminder right now, to see how it looks on the lock screen.
  testNote: async () => {
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (!reg || notify.permission() !== 'granted') return toast('Turn on notifications first', '', 'need');
      const now = timeStr(), list = notifyItems().filter(i => !i.date || i.date === dateStr());
      const i = list.find(x => x.at >= now) || list[0] || { title: 'Pulse', body: 'Test notification' };
      await reg.showNotification(i.title, { body: i.body, tag: 'test', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { at: Date.now(), until: Date.now() + 600e3 } });
      toast('Sent', 'Check your notifications', 'bell');
    } catch (e) { toast(e.message || "Couldn't send it", '', 'oops'); }
  },
  // What's next: the game card floats up and turns over to today's timeline.
  gameTip: () => {
    const d = ui.date || dateStr();
    if (!gameOn(d)) return;
    flipOpen('.game-banner.gd', () => { const g = gameOn(d); return g ? `<div class="flip-head"><h3>${icon('ball')}What's next</h3><button class="link" data-flip="close">Done</button></div><p class="fb-note">${vsAt(g)} ${esc(g.opp)} · ${gameTime(g)}</p>${gameNudge(d, g)}` : ''; }, { label: "What's next", live: true, cls: 'game-back' });
  },
  wrapped: d => openWrapped(d.from || addDays(dateStr(), -7), d.to || addDays(dateStr(), -1)),
  jump: d => {
    go(['meal', 'water'].includes(d.to) ? 'food' : 'body');
    requestAnimationFrame(() => { const el = $('.card.' + d.to); if (el) { if (d.to === 'meal') window.scrollTo({ top: 0, behavior: smoothScroll() }); else el.scrollIntoView({ behavior: smoothScroll(), block: 'center' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); } });
  },
};
const inputs = {
  foodQ: el => { ui.foodQ = el.value; $('#foodList').innerHTML = foodListHTML(); },
  recipeQ: el => { ui.recipeQ = el.value; $('#recipeList').innerHTML = recipeListHTML(); },
};
const changes = {
  pickDate: el => { if (el.value) { ui.date = el.value; render(); growIn(main); } },
  goal: el => { const g = goals(); g[el.dataset.k] = num(el.value); saveProfile({ goals: g, goalsGuess: false }); },
  name: el => saveProfile({ name: el.value.trim() }),
  sleepGoal: el => saveProfile({ sleepGoal: +el.value }),
  cafMax: el => { const v = Math.round(num(el.value)); if (v > 0) saveProfile({ cafMax: v }); },
  medsAm: el => saveProfile({ medsAm: el.value }),
  medsPm: el => saveProfile({ medsPm: el.value }),
  restore: el => restoreBackup(el.files[0]),
};
const outsideSheet = el => !el.closest('.sheet-wrap');
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el && outsideSheet(el) && acts[el.dataset.act]) acts[el.dataset.act](el.dataset, el, e);
});
// Labels that act as buttons (Snap meal) open with Enter or Space too.
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('label[role="button"]')) { e.preventDefault(); e.target.click(); }
});
document.addEventListener('input', e => {
  const el = e.target.closest('[data-input]');
  if (el && outsideSheet(el)) inputs[el.dataset.input]?.(el, e);
});
document.addEventListener('change', e => {
  const el = e.target.closest('[data-change]');
  if (el && outsideSheet(el)) changes[el.dataset.change]?.(el, e);
});

// Swipe left/right to move between tabs. The page follows her finger with the next one right
// beside it; letting go past a third of the way (or with a flick) lands on it, otherwise it slides
// back. Days change with the date arrows.
let touch = null;
const scrollsSide = el => { for (; el && el !== main; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true; return false; };
main.addEventListener('touchstart', e => {
  if (touch?.on) { const x = touch.x; touch = null; return tabBack(x); }
  touch = null;
  // Not from rows that scroll sideways, inputs or charts.
  if (TAB_ORDER.indexOf(ui.tab) < 0 || e.touches.length !== 1 || !NEWLOOK || e.target.closest('.wk, .chips, input, textarea, select, .chart, svg.chart, .seg') || scrollsSide(e.target)) return;
  touch = { x0: e.touches[0].clientX, y0: e.touches[0].clientY, x: 0, on: false, pts: [] };
}, { passive: true });
main.addEventListener('touchmove', e => {
  if (!touch) return;
  const t = e.touches[0], dx = t.clientX - touch.x0, dy = t.clientY - touch.y0;
  if (!touch.on) {
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
    if (Math.abs(dx) < Math.abs(dy) * 1.2 || calmMotion() || document.querySelector('.ptr.pulling, .ptr.go')) { touch = calmMotion() && Math.abs(dx) > Math.abs(dy) ? touch : null; return; }
    tabSettle();
    touch.on = true; touch.x0 = t.clientX;
  }
  touch.pts.push([e.timeStamp, t.clientX]);
  if (touch.pts.length > 6) touch.pts.shift();
  touch.x = tabDrag(t.clientX - touch.x0);
}, { passive: true });
const touchDone = e => {
  const T = touch;
  touch = null;
  appEl.classList.remove('tabbing-drag');
  if (!T) return;
  // Less motion: no dragging, a clear swipe just switches.
  if (!T.on) {
    const c = e.changedTouches[0], dx = c.clientX - T.x0, o = navOrder(), t = o[o.indexOf(ui.tab) + (dx < 0 ? 1 : -1)];
    if (e.type === 'touchend' && calmMotion() && t && Math.abs(dx) > 70 && Math.abs(c.clientY - T.y0) < Math.abs(dx) * .5) go(t);
    return;
  }
  // How fast she was going just before letting go, not over the whole drag.
  const [t1, p1] = T.pts[T.pts.length - 1] || [0, 0], [t0, p0] = T.pts.find((x, i) => t1 - x[0] <= 80 || i === T.pts.length - 2) || [0, 0], still = e.timeStamp - t1 > 130;
  const v = still || t1 === t0 ? 0 : (p1 - p0) / (t1 - t0), pk = TS.peek, dir = T.x < 0 ? 1 : -1;
  const past = Math.abs(T.x) > innerWidth * .33 && v * dir < .25, flick = Math.abs(T.x) > 24 && -v * dir > .18;
  if (e.type === 'touchend' && pk && T.x && (past || flick)) { buzz(); go(pk.tab, dir, T.x); }
  else tabBack(T.x);
};
main.addEventListener('touchend', touchDone, { passive: true });
main.addEventListener('touchcancel', touchDone, { passive: true });

// Press and hold a tab for its shortcuts.
const TAB_SHORTCUTS = {
  today: [['water', 'water', 'Water'], ['caf', 'bolt', 'Caffeine'], ['brick', 'brick', 'Brick']],
  food: [['food', 'food', 'Food'], ['water', 'water', 'Water'], ['caf', 'bolt', 'Caffeine']],
  plan: [['todo', 'todo', 'To-do'], ['event', 'calendar', 'Event'], ['month', 'calendar', 'Month']],
  body: [['sleep', 'sleep', 'Sleep'], ['hurt', 'hurt', 'Hurt'], ['journal', 'journal', 'Journal']],
  trends: [['calendar', 'calendar', 'Calendar'], ['ask', 'askp', 'Ask Pulse']],
};
function runShortcut(k) {
  if (k === 'event') return (go('plan'), openEvent(null, dateStr()));
  if (k === 'month' || k === 'calendar') return openCalendar();
  if (k === 'ask') return openAsk('');
  quickGo(k);
}
function showTabMenu(btn) {
  const list = TAB_SHORTCUTS[btn.dataset.tab];
  if (!list) return;
  closeTabMenu();
  const r = btn.getBoundingClientRect(), el = document.createElement('div');
  el.className = 'tab-menu';
  el.innerHTML = list.map(([k, ic, label]) => `<button data-k="${k}">${ic === 'brick' ? brickIc() : icon(ic)}<span>${label}</span></button>`).join('');
  document.body.appendChild(el);
  const w = el.offsetWidth;
  el.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2)) + 'px';
  el.style.bottom = (innerHeight - r.top + 12) + 'px';
  requestAnimationFrame(() => el.classList.add('on'));
  el.addEventListener('click', e => { const b = e.target.closest('[data-k]'); closeTabMenu(); if (b) runShortcut(b.dataset.k); });
  setTimeout(() => addEventListener('pointerdown', closeTabMenuOutside, { once: true }), 0);
}
const closeTabMenuOutside = e => { if (!e.target.closest('.tab-menu')) closeTabMenu(); };
function closeTabMenu() { document.querySelector('.tab-menu')?.remove(); }
{
  let holdT = null;
  const nav = $('#nav');
  nav.addEventListener('pointerdown', e => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    holdT = setTimeout(() => { holdT = null; ui.navHeld = true; buzz(); showTabMenu(b); }, 450);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => nav.addEventListener(t, () => { clearTimeout(holdT); holdT = null; }));
  nav.addEventListener('contextmenu', e => e.preventDefault());
}

// The + grows up into the log menu.
function openLogMenu() {
  if (document.querySelector('.log-menu')) return closeLogMenu();
  const el = document.createElement('div');
  el.className = 'log-menu';
  el.innerHTML = `<div class="lm-back"></div><div class="lm-panel" role="menu">
    <div class="lm-grid">${quickList().map(([k, ic, label, e]) => `<button data-k="${k}" role="menuitem">${ic === 'brick' ? brickIc() : NEWLOOK ? icon(ic) : `<span class="lm-e">${e}</span>`}<span>${label}</span></button>`).join('')}</div></div>`;
  document.body.appendChild(el);
  $('#fab').classList.add('open');
  requestAnimationFrame(() => el.classList.add('on'));
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-k]');
    closeLogMenu();
    if (b) setTimeout(() => quickGo(b.dataset.k), 120);
  });
}
function closeLogMenu() {
  const el = document.querySelector('.log-menu');
  if (!el) return;
  $('#fab').classList.remove('open');
  el.classList.remove('on');
  setTimeout(() => el.remove(), 220);
}

function saveProfile(patch) {
  const p = { ...(profile() || { id: 'profile' }), ...patch, id: 'profile' };
  db.put('settings', p);
}
// Fills in her name, number and gluten-free setting without asking.
function applyOwner() {
  const p = profile();
  if (!OWNER || !p) return;
  const patch = {};
  if (!p.name) patch.name = OWNER.name;
  if (!p.number) patch.number = OWNER.number;
  if (OWNER.glutenFree && !p.glutenFree) patch.glutenFree = true;
  if (Object.keys(patch).length) saveProfile(patch);
}
// ---------- customization ----------
// Curated swatches (hue, saturation). Each one is shaded for light and dark so
// text and icons stay readable whichever she picks.
const SW = {
  purple: ['Portland purple', 250, 75], indigo: ['Indigo', 232, 68], blue: ['Blue', 212, 78], sky: ['Sky', 198, 82],
  teal: ['Teal', 176, 62], mint: ['Mint', 152, 52], green: ['Green', 135, 48], lime: ['Lime', 84, 55],
  yellow: ['Yellow', 48, 88], amber: ['Amber', 36, 88], orange: ['Orange', 24, 88], coral: ['Coral', 10, 82],
  red: ['Red', 356, 70], pink: ['Pink', 330, 72], rose: ['Rose', 345, 60], slate: ['Slate', 230, 14],
};
const ACCENTS = ['purple', 'indigo', 'blue', 'teal', 'green', 'pink', 'rose', 'red', 'coral', 'slate'];
const THEMES = {
  pulse: ['Pulse', 'purple', 'black', 'lavender'], midnight: ['Midnight', 'indigo', 'navy', 'ice'], ocean: ['Ocean', 'teal', 'charcoal', 'cool'],
  rose: ['Rose', 'pink', 'plum', 'blush'], forest: ['Forest', 'green', 'cocoa', 'paper'], sunset: ['Sunset', 'amber', 'cocoa', 'paper'],
  jersey: ['Jersey', 'purple', 'portland', 'white'],
};
const DARK_TONES = { black: ['True black', '#0e0d12', '#17161d', '#211f2a', '#2c2938'], charcoal: ['Charcoal', '#141416', '#1d1d21', '#27272c', '#323238'],
  navy: ['Navy', '#0b1020', '#131a2e', '#1c2440', '#26304f'], plum: ['Plum', '#140c1c', '#1e1429', '#2a1d38', '#362648'], cocoa: ['Cocoa', '#15110e', '#1f1915', '#2a221c', '#352b24'],
  portland: ['Portland purple', '#24125c', '#32197a', '#3f2390', '#4c2ea3', { '--muted': '#d4cbf5', '--accent-ink': '#cbbfff', '--lav': '#cbbfff' }] };
const LIGHT_TINTS = { lavender: ['Lavender', '#f3f1f8', '#fcfbfe', '#ebe7f5', '#ddd7ee'], paper: ['Warm paper', '#f6f3ee', '#fdfbf8', '#ede8df', '#e0d9cc'],
  cool: ['Cool gray', '#f1f3f6', '#fcfdfe', '#e6eaf0', '#d7dde6'], white: ['White', '#ffffff', '#ffffff', '#efeafc', '#ddd3f7'],
  ice: ['Ice blue', '#eef3fa', '#fbfdff', '#e1e9f5', '#d0dcef'], blush: ['Blush', '#f8f0f3', '#fffbfc', '#f0e2e8', '#e5d0d9'] };
// One pick sets both modes, so every dark background has a light match.
const BG_PAIRS = [['black', 'lavender'], ['charcoal', 'cool'], ['navy', 'ice'], ['plum', 'blush'], ['cocoa', 'paper'], ['portland', 'white']];
const CATS = [['food', 'Food', '--k-food'], ['water', 'Water', '--k-water'], ['caf', 'Caffeine', '--k-caf'], ['sleep', 'Sleep', '--k-sleep'], ['meds', 'Meds', '--k-meds'],
  ['train', 'Training', '--k-train'], ['game', 'Games', '--k-game'], ['brick', 'Brick', '--k-brick'], ['hurt', 'Hurt', '--k-hurt'], ['gut', 'Stomach', '--k-gut'],
  ['feel', 'Feeling off', '--k-feel'], ['journal', 'Journal', '--k-journal'], ['todo', 'To-dos', '--k-todo'], ['heart', 'Recovery', '--k-heart'], ['cycle', 'Cycle', '--k-cycle'],
  ['protein', 'Protein', '--p'], ['carbs', 'Carbs', '--c'], ['fat', 'Fat', '--f']];
const EV_KINDS = [['train', 'Practice and lifts'], ['class', 'Class'], ['game', 'Games'], ['film', 'Film'], ['travel', 'Travel'], ['care', 'Treatment'], ['other', 'Other']];
const CLASS_DEFAULTS = ['blue', 'teal', 'pink', 'amber', 'green', 'coral', 'indigo', 'mint', 'rose', 'sky'];
// Styles dress the whole app. Courtside is the default and takes her theme colors;
// Arena and Jersey each keep their own colors (see PAL). 'plain' is the look without court touches.
const STYLES = [['court', 'Courtside', 'Court lines and a basketball + button, in your theme colors'], ['arena', 'Arena', 'Scoreboard numbers and square corners'], ['jersey', 'Jersey', 'Jersey stripes and block letters'], ['plain', 'Plain', 'No court touches']];
const styleOf = c => STYLES.some(x => x[0] === c.style) ? c.style : 'court';
const ownColors = st => st === 'arena' || st === 'jersey';
// Arena and Jersey colors, saved per style in custom.pal so switching styles never loses a pick.
//   main    Arena: buttons and tabs. Jersey: the jersey itself.
//   second  Arena: the scoreboard numbers. Jersey: the stripe, the + button, titles in the dark.
//   bg      Arena only: '' is its own, else a "dark|light" pair or her own color.
// The defaults set nothing, so they look exactly like the style in look.css.
const PAL = {
  arena: { main: 'blue', second: 'amber',
    mains: ['blue', 'purple', 'teal', 'green', 'orange', 'red', 'pink', 'slate'], seconds: ['amber', 'white', 'sky', 'mint', 'lime', 'coral', 'pink', 'purple'],
    dark: { '--bg': '#000000', '--card': '#101114', '--purple-3': '#2a62f0', '--score': '#ffc233' }, light: { '--bg': '#e6e9ef', '--card': '#ffffff', '--purple-3': '#1f5ae0', '--score': '#0a0e18' },
    sets: { score: ['Scoreboard', 'blue', 'amber', ''], pilots: ['Pilots', 'purple', 'white', ''], buzzer: ['Buzzer', 'red', 'coral', ''], ice: ['Ice', 'teal', 'sky', 'navy|ice'],
      tipoff: ['Tip-off', 'orange', 'amber', 'cocoa|paper'], fast: ['Fast break', 'green', 'lime', 'charcoal|cool'], over: ['Overtime', 'pink', 'pink', 'plum|blush'] } },
  jersey: { main: 'purple', second: 'white',
    mains: ['purple', 'indigo', 'blue', 'teal', 'green', 'orange', 'red', 'pink', 'slate'], seconds: ['white', 'amber', 'orange', 'coral', 'pink', 'purple', 'sky', 'mint', 'lime'],
    dark: { '--bg': '#24125c', '--card': '#32197a', '--purple-3': '#6a4bf0', '--jersey': '#4b2bb5' }, light: { '--bg': '#ffffff', '--card': '#ffffff', '--purple-3': '#4b2bb5', '--jersey': '#4b2bb5' },
    sets: { home: ['Portland', 'purple', 'white', ''], royal: ['Royal', 'blue', 'amber', ''], forest: ['Forest', 'green', 'white', ''], crimson: ['Crimson', 'red', 'white', ''],
      teal: ['Teal', 'teal', 'orange', ''], pink: ['Pink', 'pink', 'white', ''], black: ['Blackout', 'slate', 'purple', ''] } },
};
const palOf = (st, c = custom()) => ({ main: PAL[st].main, second: PAL[st].second, bg: '', ...(c.pal?.[st] || {}) });
const setPal = patch => { const c = custom(), st = styleOf(c); setCustom({ pal: { ...(c.pal || {}), [st]: { ...(c.pal?.[st] || {}), ...patch } } }); };
const TODAY_CARDS = [['rings', 'Goal rings'], ['fuel', 'Low-fuel note'], ['win', 'Win card'], ['game', 'Next game'], ['nextup', 'Up next'], ['quick', 'Quick log buttons'], ['week', 'Weekly recap']];
const custom = () => profile()?.custom || {};
const setCustom = patch => { saveProfile({ custom: { ...custom(), ...patch } }); applyTheme(); };
const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
const hsl = (h, s2, l) => `hsl(${h} ${s2}% ${l}%)`;
// A category color for this mode: bright on dark, deeper on light.
const swCat = (k, dark = isDark()) => { const x = SW[k]; return x ? hsl(x[1], x[2], dark ? 68 : 38) : null; };
// Accent: a fill that white text reads on, and an "ink" for purple text and rings.
function lumOf(h, s2, l) { const a = s2 / 100 * Math.min(l / 100, 1 - l / 100), f = n => { const k = (n + h / 30) % 12, c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return c <= .03928 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4); }; return .2126 * f(0) + .7152 * f(8) + .0722 * f(4); }
const isHex = v => /^#[0-9a-f]{6}$/i.test(v || '');
// Hue and saturation of a picked color, so it can be shaded like the presets.
function hexHS(hex) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
  if (!d) return [250, 0];
  const s2 = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round(h * 60), Math.round(s2 * 100)];
}
// Her own background: the hue she picked, kept dark (or light) enough for text to read.
function ownTone(hex, dark) {
  const [h, s0] = hexHS(hex), s2 = Math.min(s0, dark ? 45 : 50);
  return dark ? ['Yours', hsl(h, s2, 6), hsl(h, s2, 10), hsl(h, s2, 14), hsl(h, s2, 19)] : ['Yours', hsl(h, s2, 96), hsl(h, s2, 99), hsl(h, s2, 91), hsl(h, s2, 85)];
}
function accentSet(k, dark) {
  if (k === 'purple') return dark ? { fill: '#6e58e8', fill2: '#5a45d6', ink: '#a596f8', lav: '#a596f8' } : { fill: '#5b45d6', fill2: '#4a36c0', ink: '#5340c9', lav: '#7464d8' };
  const [h, s2] = isHex(k) ? hexHS(k) : SW[k].slice(1);
  let l = 58; while (l > 20 && 1.05 / (lumOf(h, s2, l) + .05) < 4.6) l -= 2;
  return { fill: hsl(h, s2, l), fill2: hsl(h, s2, l - 8), ink: hsl(h, s2, dark ? 74 : 38), lav: hsl(h, s2, dark ? 72 : 52) };
}
// A shade of a color no brighter (or no darker) than a luminance, so text on it always reads.
const shadeMax = (h, s2, l, max) => { while (l > 4 && lumOf(h, s2, l) > max) l--; return hsl(h, s2, l); };
const shadeMin = (h, s2, l, min) => { while (l < 98 && lumOf(h, s2, l) < min) l++; return hsl(h, s2, l); };
const hueOf = k => k === 'white' ? [0, 0] : isHex(k) ? hexHS(k) : SW[k] ? SW[k].slice(1) : SW.purple.slice(1);
const palTone = (bg, dark) => { if (isHex(bg)) return ownTone(bg, dark); const [d, l] = String(bg || '').split('|'); return dark ? DARK_TONES[d] : LIGHT_TINTS[l]; };
// The scoreboard numbers: lit up on dark, deep enough to read on light.
const scoreOf = (k, dark) => k === 'amber' ? PAL.arena[dark ? 'dark' : 'light']['--score'] : k === 'white' ? (dark ? '#f4f5f7' : '#4f5869') : dark ? shadeMin(...hueOf(k), 62, .3) : shadeMax(...hueOf(k), 40, .13);
const mainOf = (st, k, dark) => { if (k === PAL[st].main) return PAL[st][dark ? 'dark' : 'light'][st === 'jersey' ? '--jersey' : '--purple-3']; return st === 'jersey' ? shadeMax(...hueOf(k), hueOf(k)[1] < 20 ? 20 : 44, .1) : accentSet(k, dark).fill; };
const trimOf = k => k === 'white' ? '#ffffff' : shadeMin(...hueOf(k), 62, .42);
const secondOf = (st, k, dark) => st === 'jersey' ? trimOf(k) : scoreOf(k, dark);
// What a set of picks changes, as CSS variables.
function palVars(st, p, dark) {
  const v = {}, D = PAL[st];
  if (st === 'arena') {
    const t = p.bg && palTone(p.bg, dark);
    if (t) { ['--bg', '--card', '--lav-3', '--lav-2'].forEach((k, i) => { v[k] = t[i + 1]; }); if (t[5]?.['--muted']) v['--muted'] = t[5]['--muted']; }
    if (p.main !== D.main) { const a = accentSet(p.main, dark); Object.assign(v, { '--purple-3': a.fill, '--purple-2': a.fill2, '--accent-ink': dark ? a.ink : shadeMax(...hueOf(p.main), 38, .1), '--lav': a.lav }); }
    if (p.second !== D.second) v['--score'] = scoreOf(p.second, dark);
    return v;
  }
  if (p.main !== D.main) {
    const [h, s2] = hueOf(p.main), k = s2 < 20 ? .5 : 1, j = mainOf(st, p.main, dark), deep = shadeMax(h, s2, 34 * k, .06);
    Object.assign(v, { '--jersey': j, '--jersey-deep': deep }, dark
      ? { '--bg': shadeMax(h, s2, 22 * k, .016), '--card': shadeMax(h, s2, 29 * k, .028), '--lav-3': shadeMax(h, s2, 35 * k, .045), '--lav-2': shadeMax(h, s2, 42 * k, .07), '--muted': hsl(h, Math.min(s2, 60), 88),
        '--purple-3': accentSet(p.main, true).fill, '--purple-2': accentSet(p.main, true).fill2, '--lav': hsl(h, s2, 86) }
      : { '--lav-3': hsl(h, s2, 95), '--lav-2': hsl(h, s2, 90), '--line': `hsl(${h} ${s2}% 30% / .18)`, '--text': hsl(h, Math.min(s2, 60), 15), '--muted': shadeMax(h, Math.min(s2, 28), 42, .12),
        '--purple-3': j, '--purple-2': deep, '--accent-ink': j, '--lav': hsl(h, s2, 58) });
  }
  if (p.second !== D.second) { v['--trim'] = trimOf(p.second); if (dark) v['--accent-ink'] = v['--lav'] = shadeMin(...hueOf(p.second), 70, .5); }
  return v;
}
const styleSw = k => ownColors(k) ? ` style="--sm:${mainOf(k, palOf(k).main, true)}${palOf(k).second === 'white' && k === 'jersey' ? '' : `;--s2:${secondOf(k, palOf(k).second, true)}`}"` : '';
const VARS = ['--text', '--line', '--score', '--jersey', '--jersey-deep', '--trim', '--muted', '--purple-3', '--purple-2', '--accent-ink', '--lav', '--bg', '--card', '--lav-3', '--lav-2', '--r-card', '--zoom', ...CATS.map(c => c[2]), ...EV_KINDS.map(([k]) => '--e-' + k)];
function fitShort(z = parseFloat(document.documentElement.style.getPropertyValue('--zoom')) || 1) {
  if (kbField()) return; // the keyboard isn't a shorter phone
  const h = Math.min(innerHeight, window.visualViewport?.height || innerHeight, document.documentElement.clientHeight || innerHeight);
  document.documentElement.classList.toggle('short', h / z < 800);
}
addEventListener('pageshow', () => fitShort());
document.addEventListener('visibilitychange', () => { if (!document.hidden) fitShort(); });
function applyCustom() {
  // A style preview shows the style's own colors, not her saved ones.
  const st = document.documentElement.style, c = PV_STYLE !== null ? {} : custom(), dark = isDark();
  VARS.forEach(v => st.removeProperty(v));
  const style = NEWLOOK ? (PV_STYLE !== null ? PV_STYLE || 'plain' : styleOf(c)) : '';
  if (style && style !== 'plain') document.documentElement.dataset.style = style; else delete document.documentElement.dataset.style;
  if (!NEWLOOK) return;
  const own = ownColors(style);
  if (!own && c.accent && c.accent !== 'purple' && (SW[c.accent] || isHex(c.accent))) { const a = accentSet(c.accent, dark); st.setProperty('--purple-3', a.fill); st.setProperty('--purple-2', a.fill2); st.setProperty('--accent-ink', a.ink); st.setProperty('--lav', a.lav); }
  const tone = dark ? (c.darkTone === 'own' && isHex(c.darkBg) ? ownTone(c.darkBg, true) : DARK_TONES[c.darkTone]) : (c.lightTint === 'own' && isHex(c.lightBg) ? ownTone(c.lightBg, false) : LIGHT_TINTS[c.lightTint]);
  if (tone && !own) { ['--bg', '--card', '--lav-3', '--lav-2'].forEach((v, i) => st.setProperty(v, tone[i + 1])); Object.entries(tone[5] || {}).forEach(([v, x]) => st.setProperty(v, x)); }
  if (own) Object.entries(palVars(style, palOf(style, c), dark)).forEach(([v, x]) => st.setProperty(v, x));
  CATS.forEach(([k, , v]) => { const col = c.cats?.[k] && swCat(c.cats[k], dark); if (col) st.setProperty(v, col); });
  EV_KINDS.forEach(([k]) => { const col = c.evColors?.[k] && swCat(c.evColors[k], dark); if (col) st.setProperty('--e-' + k, col); });
  if (c.radius) st.setProperty('--r-card', { sharp: '3px', soft: '16px', round: '22px' }[c.radius] || '16px');
  const z = Math.min(+({ s: .93, m: 1, l: 1.08, xl: 1.16 }[c.textSize] || 1), Math.max(1, innerWidth / 320));
  if (c.textSize) st.setProperty('--zoom', String(z));
  document.documentElement.classList.toggle('narrow', innerWidth / z < 360);
  fitShort(z);
  // Tabs in her order.
  const nav = $('#nav'), order = navOrder();
  order.forEach(t => { const b = nav?.querySelector(`[data-tab="${t}"]`); if (b) nav.appendChild(b); });
  navAt = null;
  if (appEl.classList.contains('ready')) tabLight(ui.tab);
}
// Upright only: Android can lock it. iPhones can't, so #upright covers the app while it's sideways
// and everything is put back where she had it when she turns the phone up again.
try { screen.orientation?.lock?.('portrait')?.catch?.(() => {}); } catch {}
{
  const SIDEWAYS = matchMedia('(pointer: coarse) and (min-aspect-ratio: 13/9) and (max-height: 500px)'), pos = new Map(); // the same test as #upright in styles.css
  let held = null, noteT = 0;
  const moved = new Set();
  // Noted once a scroll settles: turning the phone nudges the scroll too, and that one doesn't count.
  const note = () => { if (!SIDEWAYS.matches && !held) moved.forEach(el => pos.set(el, el.scrollTop)); moved.clear(); };
  document.addEventListener('scroll', e => { moved.add(e.target === document ? document.scrollingElement : e.target); clearTimeout(noteT); noteT = setTimeout(note, 180); }, { capture: true, passive: true });
  SIDEWAYS.addEventListener('change', e => {
    if (e.matches) { held ||= new Map(pos); document.activeElement?.blur?.(); return; }
    const back = () => held?.forEach((y, el) => { if (el.isConnected && Math.abs(el.scrollTop - y) > 1) el.scrollTop = y; });
    setTimeout(back, 60); setTimeout(() => { back(); held = null; for (const el of pos.keys()) if (!el.isConnected) pos.delete(el); }, 420);
  });
}
// A rotated or resized phone gets the text size it has room for.
let zoomW = innerWidth;
addEventListener('resize', () => { if (innerWidth !== zoomW) { zoomW = innerWidth; applyCustom(); } });
const navOrder = () => { const o = custom().tabOrder; return o?.length === 5 ? o : ['today', 'food', 'plan', 'body', 'trends']; };
// Classes keep one color everywhere: a default picked from the name, changeable.
const classKey = x => { const m = String(x || '').match(/([A-Za-z]{2,4})\s?(\d{3})/); return m ? `${m[1].toUpperCase()} ${m[2]}` : String(x || '').trim(); };
function classSwatch(x) {
  const k = classKey(x);
  if (!k) return null;
  if (custom().classColors?.[k]) return custom().classColors[k];
  let h = 0; for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CLASS_DEFAULTS[h % CLASS_DEFAULTS.length];
}
const knownClasses = () => [...new Set([...db.list('todos').map(t => classKey(t.cls)), ...db.list('events').map(e => /\d{3}/.test(classKey(e.title)) ? classKey(e.title) : '')].filter(Boolean))].sort();
function evSwatch(e) {
  if (e.color) return e.color;
  const [k] = evKind(e);
  if (k === 'class' && /\d{3}/.test(classKey(e.title))) return classSwatch(e.title);
  return null;
}
function applyTheme() {
  const t = PV_MODE || profile()?.theme || 'system';
  if (t === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  // The phone's status bar matches the page.
  applyCustom();
  if (NEWLOOK) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.body).backgroundColor);
  document.documentElement.style.background = '';
  try {
    localStorage.setItem('pulseBg', getComputedStyle(document.body).backgroundColor);
    const h = document.documentElement, v = {};
    if (PV_STYLE === null && !PV_MODE) { VARS.forEach(k => { const x = h.style.getPropertyValue(k); if (x) v[k] = x; }); localStorage.setItem('pulseRoot', JSON.stringify({ t: h.dataset.theme, s: h.dataset.style, v })); }
  } catch {}
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { applyTheme(); queueRender(); });

// ---------- day actions ----------
function addWater(oz) {
  const d = { ...(db.get('days', ui.date) || { id: ui.date, date: ui.date }) };
  d.water = Math.max(0, (d.water || 0) + oz);
  db.put('days', d);
}
function copyMeal(meal) {
  const src = dayEntries(addDays(ui.date, -1)).filter(e => e.meal === meal);
  db.putMany('entries', src.map(e => ({ ...e, id: uid(), date: ui.date, time: defaultTime(ui.date, meal) })));
  toast(`${plural(src.length, 'item')} added`, 'Same as yesterday', 'food');
}
function editEntry(id) {
  const e = db.get('entries', id);
  if (!e) return;
  if (e.kind === 'quick') return openQuick({ entry: e });
  const obj = db.get(e.kind === 'food' ? 'foods' : 'recipes', e.refId);
  const item = obj ? itemFor(e.kind, obj) : { kind: e.kind, id: e.refId, name: e.name, brand: e.brand, per: e.per, servingG: 0 };
  if (e.prepId) Object.assign(item, { per: e.per, servingG: db.get('preps', e.prepId)?.gramsEach || 0, servingLabel: 'container' });
  openAmount({ item, entry: e, meal: e.meal, date: e.date });
}

// ---------- food picker (log & ingredient modes) ----------
function recentItems() {
  const seen = new Set(), out = [];
  const ents = db.list('entries').sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  for (const e of ents) {
    if (e.kind === 'quick') continue;
    const key = e.kind + ':' + e.refId;
    if (seen.has(key)) continue;
    seen.add(key);
    const obj = db.get(e.kind === 'food' ? 'foods' : 'recipes', e.refId);
    if (obj) out.push({ kind: e.kind, obj, last: e });
    if (out.length >= 40) break;
  }
  return out;
}

function openPicker({ meal, date, mode = 'log', onPick }) {
  let tab = mode === 'log' && recentItems().length ? 'recent' : 'foods', q = '', added = 0, addedCal = 0;
  const s = openSheet({
    title: mode === 'log' ? `Add to ${mealById(meal).name}` : 'Add ingredient', full: true,
    body: `<div class="search sticky"><input id="pq" type="search" placeholder="Search my foods${mode === 'log' ? ' & recipes' : ''}" autocomplete="off"></div>
      <div class="tool-row">
        <button class="tool" data-x="new"><span>📷</span>New food</button>
        <button class="tool" data-x="scan"><span>▦</span>Scan</button>
        <button class="tool" data-x="online"><span>🔎</span>Online</button>
        ${mode === 'log' ? `<label class="tool" role="button" tabindex="0" aria-label="Snap meal"><span>🍽️</span>Snap meal<input type="file" accept="image/*" capture="environment" hidden data-x="snapIn"></label><button class="tool" data-x="quick"><span>⚡</span>Quick add</button>` : ''}
      </div>
      <div class="seg" id="ptabs"></div>
      <div class="list" id="plist"></div>`,
    footer: mode === 'log' ? `<div class="added grow" id="addedTxt">Tap a food, type the grams, done.</div><button class="btn primary" data-x="close">Done</button>` : '',
  });
  const tabs = mode === 'log' ? [['recent', 'Recent'], ['foods', 'My Foods'], ['recipes', 'Recipes']] : [['foods', 'My Foods']];
  function draw() {
    s.$('#ptabs').innerHTML = q || tabs.length < 2 ? '' : tabs.map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-x="tab" data-t="${k}">${l}</button>`).join('');
    s.$('#ptabs').hidden = !!q || tabs.length < 2;
    let rows = [];
    if (q) {
      rows = sortedFoods(q).map(f => ['food', f, foodSub(f)]);
      if (mode === 'log') rows.push(...db.list('recipes').filter(r => r.name.toLowerCase().includes(q.toLowerCase())).map(r => ['recipe', r, 'Recipe']));
    } else if (tab === 'recent') {
      rows = recentItems().map(r => ['' + r.kind, r.obj, `Last: ${fmt(r.last.grams)} g · ${fmt(r.last.macros.cal)} cal`]);
    } else if (tab === 'foods') {
      rows = sortedFoods().map(f => ['food', f, foodSub(f)]);
    } else {
      rows = db.list('recipes').sort((a, b) => a.name.localeCompare(b.name)).map(r => ['recipe', r, 'Recipe']);
    }
    const preps = mode === 'log' && !q && tab === 'recent' ? activePreps() : [];
    s.$('#plist').innerHTML = (preps.length ? `<h4 class="sec">${lab('🥡', 'box')}From your meal prep</h4>${preps.map(p => `<button class="row" data-x="prep" data-id="${p.id}">
        ${thumb(p.photo, foodEmoji(p.name, '🥡'))}<div class="row-main"><div class="row-name">${esc(p.name)}</div><div class="row-sub">1 container · ${fmt(prepMacros(p).cal)} cal · ${fmt(p.left)} left</div></div><span class="row-plus">＋</span></button>`).join('')}<h4 class="sec">Recent</h4>` : '')
      + (rows.length ? rows.map(([k, o, sub]) => `<button class="row" data-x="pick" data-k="${k}" data-id="${o.id}">
        ${thumb(o.photo, foodEmoji(o.name, k === 'recipe' ? '🍲' : '🥣'))}<div class="row-main"><div class="row-name"><span class="rn">${esc(o.name)}</span>${o.fav ? ' <span class="star">★</span>' : ''}${gfBadge(k, o)}</div><div class="row-sub">${sub}</div></div><span class="row-plus">＋</span></button>`).join('')
      : `<div class="empty small"><p>${q ? `Nothing saved called “${esc(q)}”.` : tab === 'recipes' ? 'No recipes yet.' : 'No saved foods yet.'}</p>
         <button class="btn primary" data-x="new">📷 Add it from the label</button>${q ? `<button class="btn soft" data-x="online">🔎 Search online for “${esc(q)}”</button>` : ''}</div>`);
  }
  // The amount sheet can switch meals: the title and the next food follow it.
  const setMeal = m => { if (!m || m === meal) return; meal = m; s.$('.sheet-head h2').textContent = `Add to ${mealById(meal).name}`; };
  const picked = (kind, obj) => {
    if (mode === 'ingredient') { onPick(obj); s.close(); return; }
    openAmount({ item: itemFor(kind, obj), meal, date, onAdded: e => {
      added++; addedCal += e.macros.cal; setMeal(e.meal);
      s.$('#addedTxt').innerHTML = `<b>✓ ${added} added</b> · ${fmt(addedCal)} cal`;
      s.$('#pq').value = ''; q = ''; draw();
    } });
  };
  s.on('input', '#pq', el => { q = el.value.trim(); draw(); });
  s.on('click', '[data-x="tab"]', el => { tab = el.dataset.t; draw(); growPart(s.$('#plist')); });
  s.on('click', '[data-x="prep"]', el => {
    const p = db.get('preps', el.dataset.id);
    openAmount({ item: prepItem(p), prep: p, meal, date, onAdded: e => {
      added++; addedCal += e.macros.cal; setMeal(e.meal);
      s.$('#addedTxt').innerHTML = `<b>✓ ${added} added</b> · ${fmt(addedCal)} cal`;
      draw();
    } });
  });
  s.on('click', '[data-x="pick"]', el => picked(el.dataset.k, db.get(el.dataset.k === 'food' ? 'foods' : 'recipes', el.dataset.id)));
  s.on('click', '[data-x="new"]', () => openFoodForm({ prefill: q ? { name: q } : {}, onSaved: f => picked('food', f) }));
  s.on('click', '[data-x="scan"]', () => scanFlow({ onFood: f => picked('food', f) }));
  s.on('click', '[data-x="online"]', () => openOnline({ q, onSaved: f => picked('food', f) }));
  s.on('click', '[data-x="quick"]', () => openQuick({ meal, date }));
  s.on('change', '[data-x="snapIn"]', el => { const f = el.files[0]; el.value = ''; if (f) snapMeal(f, { meal, date, onAdded: cal => { added++; addedCal += cal; s.$('#addedTxt').innerHTML = `<b>✓ ${added} added</b> · ${fmt(addedCal)} cal`; } }); });
  draw();
}

// ---------- amount sheet ----------
function openAmount({ item, entry = null, prep = null, meal, date, onAdded }) {
  let unit = 'g', curMeal = meal;
  if (!prep && entry?.prepId) prep = db.get('preps', entry.prepId);
  const food = item.kind === 'food' && !prep ? getFood(item.id) : null;
  let pi = pieceInfo(food);
  const last = food ? lastEntry('food', item.id) : null;
  // Counted foods open in pieces if that's how she logged them last time.
  if (pi && (entry ? entry.pcs : last?.pcs)) unit = 'pc';
  const per = u => u === 'g' ? 1 : u === 's' ? item.servingG : item.servingG / pi.n;
  // She weighs almost everything, so a new food opens empty, ready for the scale's number.
  const startG = entry ? entry.grams : prep ? prep.gramsEach : '';
  const quick = [];
  const lg = prep ? null : lastGrams(item.kind, item.id);
  if (prep) quick.push([prep.gramsEach, `1 container · ${fmt(prep.gramsEach)} g`], [prep.gramsEach / 2, '½ container']);
  if (lg) quick.push([lg, last?.pcs && pi ? `Last time · ${fmt(last.pcs)} ${esc(pieceName(last.pcs, pi.word))}` : `Last time · ${fmt(lg)} g`]);
  if (item.servingG && !prep) {
    const sl = item.kind === 'food' && item.servingLabel ? item.servingLabel : 'serving';
    quick.push([item.servingG, `${/^\d/.test(sl) ? '' : '1 '}${esc(sl)} · ${fmt(item.servingG)} g`]);
  }
  quick.push([100, '100 g']);
  const sus = entry ? null : gutSuspects().get(item.kind + ':' + item.id);
  const s = openSheet({
    title: entry ? 'Edit entry' : prep ? 'How much?' : 'How many grams?',
    body: `<div class="amt-food">${thumb(item.photo, foodEmoji(item.name, item.kind === 'recipe' ? '🍲' : '🥣'))}<div><div class="amt-name">${esc(item.name)}${prep ? '' : gfBadge(item.kind, item.kind === 'food' ? getFood(item.id) : db.get('recipes', item.id))}</div><div class="muted small">${esc(item.brand || '')}</div></div></div>
      ${gfWarning(item.kind, item.kind === 'food' ? getFood(item.id) : db.get('recipes', item.id))}
      ${sus ? `<p class="tip">⚠️ Heads up: stomach trouble followed this ${sus.hit} of the ${sus.eaten} times you had it.</p>` : ''}
      <div class="amt-input"><input id="amt" type="text" inputmode="decimal" value="${startG === '' ? '' : fmtIn(unit === 'pc' ? entry.pcs : startG)}" placeholder="${unit === 'pc' ? 'How many' : 'Grams'}" autocomplete="off" aria-label="Amount">
        <div class="seg unit"><button data-x="unit" data-u="g" class="${unit === 'g' ? 'on' : ''}">grams</button>${food && item.servingG ? `<button data-x="unit" data-u="pc" class="${unit === 'pc' ? 'on' : ''}">${pi ? esc(pi.word) : 'pieces'}</button>` : ''}${item.servingG ? `<button data-x="unit" data-u="s">${prep ? 'containers' : 'servings'}</button>` : ''}</div></div>
      <div class="pc-ask" id="pcAsk" hidden><label for="pcN">How many pieces in one serving (${fmt(item.servingG)} g)? It's on the label.</label>
        <div class="pc-row"><input id="pcN" inputmode="decimal" placeholder="e.g. 13"><button class="btn primary" data-x="pcSave">OK</button></div></div>
      <div class="chips">${quick.map(([g, l]) => `<button class="chip sm" data-x="q" data-g="${g}">${l}</button>`).join('')}</div>
      <div class="amt-prev" id="prev"></div>
      <div class="field"><label>Meal</label><div class="chips">${MEALS.map(m => `<button class="chip ${m.id === meal ? 'on' : ''}" data-x="meal" data-m="${m.id}">${m.icon} ${m.name}</button>`).join('')}</div></div>
      <div class="field"><label>Time eaten</label><input id="etime" type="time" value="${entry?.time || defaultTime(date, meal)}"></div>`,
    footer: `${entry ? `<button class="btn ghost danger-t" data-x="del">Delete</button>` : ''}<button class="btn primary grow" data-x="save" id="saveBtn"></button>`,
  });
  const inp = s.$('#amt');
  const grams = () => Math.max(0, num(inp.value)) * per(unit);
  function update() {
    const g = grams(), m = scale(item.per, g);
    s.$('#prev').innerHTML = !g && unit === 'g' ? `<div class="prev-cal">Type what the scale says</div>` : `<div class="prev-cal"><b>${fmt(m.cal)}</b> cal</div>
      <div class="prev-m"><div><b class="mp">${fmt(m.p)}g</b><span>protein</span></div><div><b class="mc">${fmt(m.c)}g</b><span>carbs</span></div><div><b class="mf">${fmt(m.f)}g</b><span>fat</span></div><div><b>${fmt(m.fiber)}g</b><span>fiber</span></div></div>
      ${unit !== 'g' ? `<div class="muted tiny center">= ${fmt(g)} g</div>` : ''}`;
    s.$('#saveBtn').textContent = entry ? 'Save' : `Add to ${mealById(curMeal).name}`;
  }
  s.on('input', '#amt', update);
  const setUnit = u => {
    const g = grams();
    unit = u;
    inp.placeholder = u === 'pc' ? 'How many' : 'Grams';
    s.$$('[data-x="unit"]').forEach(b => b.classList.toggle('on', b.dataset.u === u));
    if (g) inp.value = fmtIn(g / per(unit));
    update(); inp.focus();
  };
  let askedAt = null;
  s.on('click', '[data-x="unit"]', el => {
    // First time counting this food: ask once how many pieces make a serving.
    if (el.dataset.u === 'pc' && !pi) { askedAt = inp.value; s.$('#pcAsk').hidden = false; return s.$('#pcN').focus(); }
    setUnit(el.dataset.u);
  });
  s.on('click', '[data-x="pcSave"]', () => {
    const n = num(s.$('#pcN').value);
    if (!(n > 0)) return toast('How many pieces?', 'Type a number first', 'need');
    db.put('foods', { ...getFood(item.id), pieces: n });
    pi = { n, word: 'pieces' };
    s.$('#pcAsk').hidden = true;
    const typed = askedAt != null && inp.value.trim() !== askedAt.trim() ? inp.value : null;
    askedAt = null;
    setUnit('pc');
    if (typed) { inp.value = typed; update(); }
  });
  s.on('click', '[data-x="q"]', el => { inp.value = fmtIn(num(el.dataset.g) / per(unit)); update(); });
  s.on('click', '[data-x="meal"]', el => { curMeal = el.dataset.m; s.$$('[data-x="meal"]').forEach(b => b.classList.toggle('on', b === el)); update(); });
  // Eating from a meal-prep batch takes containers out of the fridge (and puts them back if removed).
  const usedOf = g => prep && prep.gramsEach ? g / prep.gramsEach : 0;
  s.on('click', '[data-x="del"]', () => {
    const used = entry.prepId ? usedOf(entry.grams) : 0;
    s.close(); dropIt('entries', entry.id, 'Removed from your log', 'food', () => { if (used) adjustPrep(entry.prepId, -used); });
    if (used) adjustPrep(entry.prepId, used);
  });
  s.on('click', '[data-x="save"]', () => {
    const g = grams();
    if (!(g > 0)) { inp.focus(); return toast('How many grams?', 'Type a number first', 'need'); }
    const e = entry ? { ...entry } : { id: uid(), date, kind: item.kind, refId: item.id };
    Object.assign(e, { name: item.name, brand: item.kind === 'food' ? item.brand : '', grams: g, per: item.per,
      macros: scale(item.per, g), meal: curMeal, time: s.$('#etime').value || timeStr() });
    if (unit === 'pc') Object.assign(e, { pcs: num(inp.value), pcsWord: pi.word }); else { delete e.pcs; delete e.pcsWord; }
    if (prep) { e.prepId = prep.id; adjustPrep(prep.id, -(usedOf(g) - (entry ? usedOf(entry.grams) : 0))); }
    db.put('entries', e);
    s.close();
    const left = prep ? db.get('preps', prep.id)?.left : null;
    toast(entry ? 'Changes saved' : 'Food added', `${fmt(e.macros.cal)} cal${!entry && left != null ? ` · ${fmt(left)} left` : ''}`, 'food');
    onAdded?.(e);
  });
  update();
  s.focus('#amt');
  inp.select();
}

function openQuick({ entry = null, meal = defaultMeal(), date = ui.date }) {
  const m = entry?.macros || {};
  let curMeal = entry?.meal || meal;
  const s = openSheet({
    title: entry ? 'Edit quick add' : 'Quick add',
    body: `<p class="muted small">For when you already know the numbers, like eating out.</p>
      <div class="field"><label>What was it?</label><input id="qn" value="${esc(entry?.name || '')}" placeholder="e.g. Team dinner"></div>
      <div class="grid2">
        <div class="field"><label>Calories</label><input id="qcal" inputmode="decimal" value="${fmtIn(m.cal)}"></div>
        <div class="field"><label>Protein (g)</label><input id="qp" inputmode="decimal" value="${fmtIn(m.p)}"></div>
        <div class="field"><label>Carbs (g)</label><input id="qc" inputmode="decimal" value="${fmtIn(m.c)}"></div>
        <div class="field"><label>Fat (g)</label><input id="qf" inputmode="decimal" value="${fmtIn(m.f)}"></div>
        <div class="field"><label>Caffeine (mg)</label><input id="qcaf" inputmode="decimal" value="${fmtIn(m.caf)}" placeholder="optional"></div>
      </div>
      <div class="field"><label>Meal</label><div class="chips">${MEALS.map(x => `<button class="chip ${x.id === curMeal ? 'on' : ''}" data-x="meal" data-m="${x.id}">${x.icon} ${x.name}</button>`).join('')}</div></div>`,
    footer: `${entry ? `<button class="btn ghost danger-t" data-x="del">Delete</button>` : ''}<button class="btn primary grow" data-x="save">${entry ? 'Save' : 'Add'}</button>`,
  });
  s.on('click', '[data-x="meal"]', el => { curMeal = el.dataset.m; s.$$('[data-x="meal"]').forEach(b => b.classList.toggle('on', b === el)); });
  s.on('click', '[data-x="del"]', () => { s.close(); dropIt('entries', entry.id, 'Removed from your log', 'food'); });
  s.on('click', '[data-x="save"]', () => {
    let p = num(s.$('#qp').value), c = num(s.$('#qc').value), f = num(s.$('#qf').value), cal = num(s.$('#qcal').value);
    const caf = num(s.$('#qcaf').value);
    if (!cal) cal = p * 4 + c * 4 + f * 9;
    if (!cal && !caf) return toast('How many calories?', 'Add at least that', 'need');
    const e = entry ? { ...entry } : { id: uid(), date, kind: 'quick', time: defaultTime(date, curMeal) };
    Object.assign(e, { name: s.$('#qn').value.trim() || 'Quick add', grams: null, meal: curMeal, macros: { cal, p, c, f, fiber: 0, sugar: 0, sodium: 0, caf } });
    db.put('entries', e);
    s.close();
    toast(entry ? 'Changes saved' : 'Food added', `${fmt(cal)} cal`, 'food');
  });
}

// ---------- meal photo ----------
// AI looks at a photo and guesses each food and portion. It's a rough guess
// (portions are hard to judge from a picture), so she reviews every number first.
const GLUTEN_TXT = { likely: '⚠️ Usually has gluten', check: '❓ Check for gluten', safe: '' };
async function snapMeal(file, { meal, date, onAdded }) {
  let photo;
  try { photo = await fileToDataURL(file, 768, 0.7); } catch (e) { return toast(e.message, '', 'oops'); }
  let items = [], conf = 'low', note = '', curMeal = meal;
  const s = openSheet({
    title: '🍽️ Snap meal', full: true,
    body: `<img class="snap-img" src="${photo}" alt="">
      <div class="snap-warn"><b>📏 Rough estimate</b> AI guesses portions from a photo and can be off by a lot, sometimes 30% or more. Fix any amount that looks wrong before adding.</div>
      <div id="snapOut">${skel('plate', 'Looking at your plate')}</div>`,
    footer: `<button class="btn ghost" data-x="close">Cancel</button><button class="btn primary grow" data-x="add" disabled>Add</button>`,
  });
  const total = () => items.reduce((a, x) => a + (x.on ? x.cal : 0), 0);
  const draw = () => {
    if (!items.length) return;
    s.$('#snapOut').innerHTML = `${conf === 'low' || note ? `<p class="muted small">${conf === 'low' ? 'Hard to tell from this photo. ' : ''}${esc(note)}</p>` : ''}
      ${items.map((x, i) => `<div class="snap-item ${x.on ? '' : 'off'}">
        <div class="snap-top"><button class="snap-tick" data-x="tick" data-i="${i}" aria-label="Include">${x.on ? '✓' : ''}</button>
          <input class="snap-name" data-i="${i}" data-f="name" value="${esc(x.name)}"><span class="muted tiny">${esc(x.portion)}</span></div>
        ${gfOn() && GLUTEN_TXT[x.gluten] ? `<div class="snap-gf ${x.gluten}">${GLUTEN_TXT[x.gluten]}</div>` : ''}
        <div class="snap-macros">${[['cal', 'cal'], ['p', 'protein'], ['c', 'carbs'], ['f', 'fat']].map(([k, l]) => `<label><input inputmode="decimal" data-i="${i}" data-f="${k}" value="${x[k]}"><span>${l}</span></label>`).join('')}</div>
        <div class="snap-size">${[[0.5, '½×'], [0.75, '¾×'], [1.25, '1¼×'], [1.5, '1½×']].map(([m, l]) => `<button class="chip sm" data-x="scale" data-i="${i}" data-m="${m}">${l}</button>`).join('')}<span class="muted tiny">portion</span></div>
      </div>`).join('')}
      <div class="field"><label>Meal</label><div class="chips">${MEALS.map(x => `<button class="chip ${x.id === curMeal ? 'on' : ''}" data-x="meal" data-m="${x.id}">${x.icon} ${x.name}</button>`).join('')}</div></div>`;
    const b = s.$('[data-x="add"]'); b.disabled = !total(); b.textContent = `Add · ~${fmt(total())} cal`;
  };
  const fail = msg => { s.$('#snapOut').innerHTML = `<p class="muted center">${msg}</p><button class="btn soft full" data-x="quickInstead">⚡ Type it in instead</button>`; };
  s.on('click', '[data-x="quickInstead"]', () => { s.close(); openQuick({ meal: curMeal, date }); });
  s.on('click', '[data-x="tick"]', el => { const x = items[el.dataset.i]; x.on = !x.on; draw(); });
  s.on('click', '[data-x="meal"]', el => { curMeal = el.dataset.m; draw(); });
  s.on('click', '[data-x="scale"]', el => { const x = items[el.dataset.i], m = +el.dataset.m; ['cal', 'p', 'c', 'f', 'fiber'].forEach(k => { x[k] = Math.round(x[k] * m); }); x.portion = `${el.textContent} of ${x.portion || 'the guess'}`; draw(); });
  s.on('input', '[data-f]', el => { const x = items[el.dataset.i], f = el.dataset.f; x[f] = f === 'name' ? el.value : num(el.value);
    const b = s.$('[data-x="add"]'); b.disabled = !total(); b.textContent = `Add · ~${fmt(total())} cal`; });
  s.on('click', '[data-x="add"]', () => {
    const on = items.filter(x => x.on && x.cal);
    on.forEach(x => db.put('entries', { id: uid(), date, kind: 'quick', est: true, time: defaultTime(date, curMeal), name: x.name.trim() || 'Food', grams: null, meal: curMeal,
      macros: { cal: x.cal, p: x.p, c: x.c, f: x.f, fiber: x.fiber || 0, sugar: 0, sodium: 0 } }));
    s.close(); toast(`${plural(on.length, 'item')} added`, `About ${fmt(total())} cal`, 'food'); onAdded?.(total());
  });
  try {
    const r = await fetch(CONFIG_PUSH() + '/photo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: photo }) });
    const j = await r.json();
    if (!s.$('#snapOut')) return;
    if (!r.ok || !j.items?.length) return fail(j.error === 'unclear' ? "Couldn't tell what's on the plate. Try a closer, brighter photo from above." : 'Pulse is busy right now. Try again in a minute.');
    items = j.items.map(x => ({ ...x, on: true })); conf = j.confidence; note = j.note; draw();
  } catch { if (s.$('#snapOut')) fail("Can't reach Pulse. Check your connection."); }
}

// ---------- food form ----------
function openFoodForm({ food = null, prefill = {}, onSaved } = {}) {
  const f = food ? { ...food } : { id: uid(), name: '', brand: '', servingG: '', servingLabel: '', cal: '', p: '', c: '', f: '', fiber: '', sugar: '', sodium: '', tags: [], fav: false, photo: '', barcode: '', ...prefill };
  let photoFile = null, tags = new Set(f.tags || []);
  const fld = (k, label, unit = '', ph = '') => `<div class="field"><label for="ff-${k}">${label}</label><div class="unit-in"><input id="ff-${k}" data-k="${k}" inputmode="decimal" value="${esc(f[k] ?? '')}" placeholder="${ph}"><span>${unit}</span></div></div>`;
  const s = openSheet({
    title: food ? 'Edit food' : 'New food', full: true, lock: true,
    body: `
      <label class="photo-box ${f.photo ? 'has' : ''}" id="pbox">${f.photo ? `<img src="${f.photo}" alt="Label photo">` : `<span class="pb-ico">📷</span><b>Snap the nutrition label</b><span class="muted small">Saved with the food so you never retake it</span>`}
        <input type="file" accept="image/*" hidden id="photoIn"></label>
      <button class="btn soft full" id="ocrBtn" data-x="ocr" ${photoFile || f.photo ? '' : 'hidden'}>✨ Fill in the numbers from the photo</button>
      <div class="muted small center" id="ocrMsg"></div>
      <div class="field"><label for="ff-name">Name *</label><input id="ff-name" data-t="name" value="${esc(f.name)}" placeholder="e.g. Fage 0% Greek Yogurt" autocomplete="off"></div>
      <div class="field"><label for="ff-brand">Brand</label><input id="ff-brand" data-t="brand" value="${esc(f.brand || '')}" placeholder="optional" autocomplete="off"></div>
      <h4 class="sec">Nutrition facts <span class="muted">from the label</span></h4>
      <div class="grid2">
        ${fld('servingG', 'Serving size *', 'g', '28')}
        <div class="field"><label for="ff-sl">Serving name</label><input id="ff-sl" data-t="servingLabel" value="${esc(f.servingLabel || '')}" placeholder="1 cup, 2 tbsp"></div>
        ${fld('cal', 'Calories *', 'cal')}${fld('p', 'Protein', 'g')}${fld('c', 'Total carbs', 'g')}${fld('f', 'Total fat', 'g')}
        ${fld('fiber', 'Fiber', 'g')}${fld('sugar', 'Total sugars', 'g')}${fld('sodium', 'Sodium', 'mg')}${fld('caf', 'Caffeine', 'mg', '0')}
      </div>
      <div class="calc-hint" id="hint"></div>
      <div class="field"><label for="ff-pieces">Pieces per serving <span class="muted">— optional, for things you count</span></label><div class="unit-in"><input id="ff-pieces" data-k="pieces" inputmode="decimal" value="${esc(f.pieces ?? '')}" placeholder="${pieceInfo(f) ? fmt(pieceInfo(f).n) + ' (from the serving name)' : 'e.g. 13'}"><span>pcs</span></div></div>
      ${gfOn() ? `<h4 class="sec">${lab('🌾', 'wheat')}Gluten <span class="muted">— check the allergen line on the label</span></h4>${gfPicker(f.gf)}` : ''}
      <h4 class="sec">Tags <span class="muted">— helps find stomach triggers</span></h4>
      <div class="chips">${optsFor('tags', TAGS, [...tags]).map(t => `<button class="chip sm ${tags.has(t) ? 'on' : ''}" data-x="tag" data-t="${esc(t)}">${esc(t)}</button>`).join('')}${otherChip('tags')}</div>
      <label class="check"><input type="checkbox" id="ff-fav" ${f.fav ? 'checked' : ''}> ★ Favorite (shows at the top)</label>
      ${food ? `<button class="btn ghost danger-t full" data-x="del">Delete this food</button>` : ''}`,
    footer: `<button class="btn ghost" data-x="close">Cancel</button><button class="btn primary grow" data-x="save">Save food</button>`,
  });
  const val = k => s.$(`[data-k="${k}"]`).value;
  function hint() {
    const g = num(val('servingG')), cal = num(val('cal'));
    const est = num(val('p')) * 4 + num(val('c')) * 4 + num(val('f')) * 9;
    let h = '';
    if (g && cal) h = `That's <b>${fmt(cal / g * 100)} cal per 100 g</b>.`;
    if (cal && est && Math.abs(est - cal) > Math.max(25, cal * 0.25)) h += ` <span class="warn-t">Heads up: macros add up to ~${fmt(est)} cal — double-check the numbers.</span>`;
    s.$('#hint').innerHTML = h;
  }
  s.on('input', '[data-k]', hint);
  s.on('change', '#photoIn', async el => {
    const file = el.files[0];
    if (!file) return;
    photoFile = file;
    try {
      f.photo = await fileToDataURL(file, 900, 0.7);
      s.$('#pbox').classList.add('has');
      s.$('#pbox').innerHTML = `<img src="${f.photo}" alt="Label photo"><input type="file" accept="image/*" hidden id="photoIn">`;
      s.$('#ocrBtn').hidden = false;
      runOCR();
    } catch (e) { toast(e.message, '', 'oops'); }
  });
  async function runOCR() {
    const msg = s.$('#ocrMsg'), btn = s.$('#ocrBtn');
    let src = photoFile;
    if (!src && f.photo) src = await (await fetch(f.photo)).blob();
    if (!src) return;
    btn.disabled = true;
    try {
      const r = await readLabel(src, t => { msg.textContent = t; });
      const found = Object.entries(r).filter(([, v]) => v != null);
      found.forEach(([k, v]) => { const i = s.$(`[data-k="${k}"]`); if (i) { i.value = v; i.classList.add('filled'); } });
      msg.innerHTML = found.length ? `Filled ${found.length} numbers — <b>please double-check them</b> against the label.` : `Couldn't read the label clearly. Try a straight-on, well-lit photo — or just type the numbers.`;
      hint();
    } catch (e) {
      msg.textContent = 'Label reader needs internet the first time. You can type the numbers instead.';
    } finally { btn.disabled = false; }
  }
  s.on('click', '[data-x="ocr"]', runOCR);
  let gfSel = f.gf || '';
  s.on('click', '[data-x="gf"]', el => { gfSel = el.dataset.v; s.$$('[data-x="gf"]').forEach(b => b.className = b === el ? 'on ' + GF[gfSel].cls : ''); });
  // New foods get tags guessed from the name until she taps a tag herself.
  let tagsTouched = !!food;
  function autoTags() {
    if (tagsTouched) return;
    tags = new Set(guessTags(s.$('#ff-name').value + ' ' + s.$('#ff-brand').value));
    s.$$('[data-x="tag"]').forEach(b => b.classList.toggle('on', tags.has(b.dataset.t)));
  }
  s.on('input', '#ff-name, #ff-brand', autoTags);
  autoTags();
  s.on('click', '[data-x="tag"]', el => { tagsTouched = true; const t = el.dataset.t; tags.has(t) ? tags.delete(t) : tags.add(t); el.classList.toggle('on'); });
  s.on('click', '[data-x="del"]', async () => {
    if (!(await confirmSheet(`Delete “${esc(f.name)}”? Past log entries stay.`))) return;
    closeAllSheets(); dropIt('foods', f.id, 'Food deleted', 'food');
  });
  s.on('click', '[data-x="save"]', () => {
    s.$$('[data-t]').forEach(i => { f[i.dataset.t] = i.value.trim(); });
    s.$$('[data-k]').forEach(i => { f[i.dataset.k] = optNum(i.value) ?? ''; });
    if (num(f.caf) > 0) tags.add('Caffeine');
    f.tags = [...tags];
    f.gf = gfSel;
    f.fav = s.$('#ff-fav').checked;
    if (!f.name) return toast('It needs a name', '', 'need');
    if (!(num(f.servingG) > 0)) return toast('How big is a serving?', 'Add it in grams', 'need');
    if (f.cal === '') return toast('How many calories?', 'Add them from the label', 'need');
    db.put('foods', f);
    // If she fixed a typo on the label, update today's entries for this food.
    const per = perGram(f);
    const todays = db.list('entries').filter(e => e.kind === 'food' && e.refId === f.id && e.date === dateStr());
    if (food && todays.length) db.putMany('entries', todays.map(e => ({ ...e, name: f.name, brand: f.brand, per, macros: scale(per, e.grams) })));
    s.close();
    toast('Food saved', food ? '' : "It's in My foods now", 'food');
    onSaved?.(f);
  });
  hint();
}

function openFoodDetail(id) {
  const f = getFood(id);
  if (!f) return;
  const per = perGram(f), serv = scale(per, num(f.servingG)), h = scale(per, 100);
  const row = (l, k, u) => `<tr><td>${l}</td><td>${fmt(serv[k])}${u}</td><td>${fmt(h[k])}${u}</td></tr>`;
  const s = openSheet({
    title: '', full: true,
    body: `${f.photo ? `<img class="detail-img" src="${f.photo}" alt="Nutrition label">` : ''}
      <h2 class="detail-name">${esc(f.name)}</h2>
      <div class="muted center">${esc(f.brand || '')}</div>
      ${(f.tags || []).length ? `<div class="chips center-chips">${f.tags.map(t => `<span class="chip sm">${esc(t)}</span>`).join('')}</div>` : ''}
      ${gfOn() ? gfPicker(f.gf) : ''}
      <div class="card calc">
        <label for="cg">How much did you weigh?</label>
        <div class="unit-in big"><input id="cg" inputmode="decimal" placeholder="0"><span>g</span></div>
        <div id="cres" class="muted center small">Type grams to see the exact macros</div>
      </div>
      <table class="nut"><thead><tr><th></th><th>Per serving<br><small>${fmt(num(f.servingG))} g${f.servingLabel ? ' · ' + esc(f.servingLabel) : ''}</small></th><th>Per 100 g</th></tr></thead>
      <tbody>${row('Calories', 'cal', '')}${row('Protein', 'p', ' g')}${row('Carbs', 'c', ' g')}${row('Fat', 'f', ' g')}${row('Fiber', 'fiber', ' g')}${row('Sugar', 'sugar', ' g')}${row('Sodium', 'sodium', ' mg')}</tbody></table>
      ${f.barcode ? `<p class="muted tiny center">Barcode ${esc(f.barcode)}</p>` : ''}`,
    footer: `<button class="btn ghost" data-x="edit">Edit</button><button class="btn primary grow" data-x="log">Log it</button>`,
  });
  s.$('.sheet-head-r').innerHTML = `<button class="icon-btn star-btn ${f.fav ? 'on' : ''}" data-x="fav" aria-label="Favorite">★</button>`;
  s.on('input', '#cg', el => {
    const g = num(el.value), m = scale(per, g);
    s.$('#cres').innerHTML = g ? `<div class="prev-cal"><b>${fmt(m.cal)}</b> cal</div><div>${macroLine(m)} · ${fmt(m.fiber)}g fiber</div>` : 'Type grams to see the exact macros';
  });
  s.on('click', '[data-x="fav"]', el => { db.put('foods', { ...getFood(id), fav: !el.classList.contains('on') }); el.classList.toggle('on'); });
  s.on('click', '[data-x="gf"]', el => {
    const v = el.dataset.v;
    db.put('foods', { ...getFood(id), gf: v });
    s.$$('[data-x="gf"]').forEach(b => b.className = b === el ? 'on ' + GF[v].cls : '');
    toast(GF[v].t, '', { yes: 'ok', maybe: 'need', no: 'oops' }[v] || 'tip');
  });
  s.on('click', '[data-x="edit"]', () => { s.close(); openFoodForm({ food: getFood(id), onSaved: x => openFoodDetail(x.id) }); });
  s.on('click', '[data-x="log"]', () => {
    const g = num(s.$('#cg').value);
    const e0 = itemFor('food', getFood(id));
    s.close();
    const meal = defaultMeal();
    openAmount({ item: e0, meal, date: ui.date, onAdded: () => go('today') });
    if (g) { const a = $('#amt'); a.value = g; a.dispatchEvent(new Event('input', { bubbles: true })); }
  });
}

// ---------- barcode & online ----------
function scanFlow({ onFood }) {
  let stop = null;
  const s = openSheet({
    title: 'Scan barcode',
    body: `<div id="scanMain"><div class="reader" id="readBox"><span class="reader-wait">${icon('barcode')}</span><div id="reader"></div><div class="reader-frame"><i></i><i></i><i></i><i></i></div></div><p class="muted small center" id="scanMsg">Starting camera…</p>
      <div class="field"><label for="bc" id="bcl">Or type the barcode number</label><div class="inline"><input id="bc" inputmode="numeric" placeholder="e.g. 0894700010045"><button class="btn primary" data-x="go">Look up</button></div></div></div><div id="scanMiss" class="scan-miss" hidden></div>`,
  });
  s.onClose = () => stop?.();
  async function handle(code) {
    code = code.trim();
    if (!code) return;
    const mine = db.list('foods').find(f => f.barcode === code);
    if (mine) { s.close(); toast('You already have this one', 'From My foods', 'food'); return onFood(mine); }
    stop?.(); stop = null;
    s.$('#bc').blur();
    s.$('#readBox').classList.remove('on'); s.$('#readBox').classList.add('busy');
    s.$('#scanMsg').textContent = 'Looking it up…';
    let found;
    try { found = await offBarcode(code); } catch { return miss(code, true); }
    if (!sheets.includes(s)) return;
    if (!found) return miss(code);
    s.close(); toast('Found it', 'Check the numbers, then save', 'food'); openFoodForm({ prefill: found, onSaved: onFood });
  }
  // No match (or no signal): the answer stays up with what she can do next.
  function miss(code, offline) {
    if (!sheets.includes(s)) return;
    const again = `<button class="btn ${offline ? 'primary' : 'ghost'} full" data-x="again">${offline ? 'Try again' : 'Scan again'}</button>`, type = `<button class="btn soft full" data-x="type">Type it in myself</button>`;
    s.$('#scanMain').hidden = true;
    const m = s.$('#scanMiss'); m.hidden = false; m.dataset.code = code;
    m.innerHTML = `<span class="miss-ic">${icon(offline ? 'alert' : 'barcode')}</span><h3>${offline ? "Couldn't look it up" : 'Not in the database'}</h3>
      <p class="muted">${offline ? 'Check your internet, then try again.' : 'Nobody has added this one yet. Snap the nutrition label and Pulse fills in the numbers.'}</p><p class="muted tiny">Barcode ${esc(code)}</p>
      <div class="btn-col">${offline ? again + type : `<button class="btn primary full" data-x="snap">Snap the label</button>${type}${again}`}</div>`;
  }
  const form = () => { const barcode = s.$('#scanMiss').dataset.code; s.close(); openFoodForm({ prefill: { barcode }, onSaved: onFood }); };
  s.on('click', '[data-x="snap"]', () => { form(); $$('.sheet-wrap #photoIn').pop()?.click(); });
  s.on('click', '[data-x="type"]', form);
  s.on('click', '[data-x="again"]', () => { s.close(); scanFlow({ onFood }); });
  s.on('click', '[data-x="go"]', () => handle(s.$('#bc').value));
  startScanner('reader', handle)
    .then(fn => { stop = fn; s.$('#readBox').classList.add('on'); s.$('#scanMsg').textContent = 'Point the camera at the barcode'; if (!sheets.includes(s)) fn(); })
    .catch(() => { s.$('#readBox').hidden = true; s.$('#scanMsg').textContent = "The camera isn't available right now, but you can type the number under the bars."; s.$('#bcl').textContent = 'Barcode number'; });
}

function openOnline({ q = '', onSaved }) {
  const s = openSheet({
    title: 'Search online', full: true,
    body: `<form class="inline" id="osf"><input id="oq" type="search" placeholder="Chobani vanilla" value="${esc(q)}" autocomplete="off"><button class="btn primary">Search</button></form>
      <p class="muted tiny">From Open Food Facts (free food database). Always check against your package — then it's saved to My Foods.</p>
      <div class="list" id="ores"></div>`,
  });
  let results = [];
  async function run() {
    const term = s.$('#oq').value.trim();
    if (!term) return;
    s.$('#ores').classList.remove('sk-in'); s.$('#ores').innerHTML = skel('rows', 'Searching');
    try {
      results = await offSearch(term);
      if (!s.$('#ores')) return;
      s.$('#ores').classList.add('sk-in');
      s.$('#ores').innerHTML = results.length ? results.map((r, i) => `<button class="row" data-x="r" data-i="${i}">${thumb('', foodEmoji(r.name, '🥣'))}
        <div class="row-main"><div class="row-name"><span class="rn">${esc(r.name)}</span>${gfBadge(r.ingredients ? 'recipe' : 'food', r)}</div><div class="row-sub">${esc(r.brand)}${r.brand ? ' · ' : ''}${fmt(num(r.cal))} cal / ${fmt(num(r.servingG))} g</div></div><span class="row-plus">＋</span></button>`).join('')
        : `<p class="muted center">No results. Try fewer words, or snap the label instead.</p>`;
    } catch (e) {
      s.$('#ores').innerHTML = `<p class="muted center">${esc(e.message || 'Search failed — check your connection.')}</p>`;
    }
  }
  s.on('submit', '#osf', (el, e) => { e.preventDefault(); s.$('#oq').blur(); run(); });
  s.on('click', '[data-x="r"]', el => { const r = results[+el.dataset.i]; s.close(); openFoodForm({ prefill: r, onSaved }); });
  if (q) run(); else s.focus('#oq');
}

// ---------- recipes ----------
function openRecipeForm({ recipe = null }) {
  const r = recipe ? JSON.parse(JSON.stringify(recipe)) : { id: uid(), name: '', ingredients: [], cookedG: '', servings: '', steps: '', notes: '', photo: '' };
  const s = openSheet({
    title: recipe ? 'Edit recipe' : 'New recipe', full: true, lock: true,
    body: `<label class="photo-box small ${r.photo ? 'has' : ''}" id="rpb">${r.photo ? `<img src="${r.photo}" alt="">` : `<span class="pb-ico">📸</span><span class="muted small">Add a photo (optional)</span>`}<input type="file" accept="image/*" hidden id="rph"></label>
      <div class="field"><label>Recipe name *</label><input id="rn" value="${esc(r.name)}" placeholder="e.g. Overnight oats" autocomplete="off"></div>
      <h4 class="sec">Ingredients</h4>
      <div id="ings"></div>
      <button class="btn soft full" data-x="addIng">＋ Add ingredient</button>
      <div class="grid2 mt">
        <div class="field"><label>Finished weight</label><div class="unit-in"><input id="rcg" inputmode="decimal" value="${esc(r.cookedG)}" placeholder="optional"><span>g</span></div></div>
        <div class="field"><label>Servings</label><input id="rsv" inputmode="decimal" value="${esc(r.servings)}" placeholder="optional"></div>
      </div>
      <p class="muted tiny">Tip: weigh the finished dish (minus the pot) so you can log any amount by grams. Cooking changes weight, so this keeps it accurate.</p>
      <div class="totals" id="rtot"></div>
      <div class="field"><label>Instructions</label><textarea id="rst" rows="5" placeholder="Steps…">${esc(r.steps)}</textarea></div>
      <div class="field"><label>Notes</label><textarea id="rno" rows="2" placeholder="How it went, swaps, etc.">${esc(r.notes)}</textarea></div>
      ${recipe ? `<button class="btn ghost danger-t full" data-x="del">Delete recipe</button>` : ''}`,
    footer: `<button class="btn ghost" data-x="close">Cancel</button><button class="btn primary grow" data-x="save">Save recipe</button>`,
  });
  function readFields() {
    r.name = s.$('#rn').value.trim(); r.cookedG = optNum(s.$('#rcg').value) ?? ''; r.servings = optNum(s.$('#rsv').value) ?? '';
    r.steps = s.$('#rst').value; r.notes = s.$('#rno').value;
  }
  function drawIngs() {
    s.$('#ings').innerHTML = r.ingredients.length ? r.ingredients.map((i, n) => `<div class="ing">
        <div class="ing-name">${esc(getFood(i.foodId)?.name || i.name)}</div>
        <div class="unit-in sm"><input data-x="ig" data-n="${n}" inputmode="decimal" value="${fmtIn(i.grams)}" placeholder="0"><span>g</span></div>
        <button class="icon-btn" data-x="rm" data-n="${n}" aria-label="Remove">✕</button></div>`).join('')
      : `<p class="muted small">Add ingredients from My Foods. Don't have one saved yet? You can add it from the label right there.</p>`;
    totals();
  }
  function totals() {
    readFields();
    const info = recipeInfo(r, getFood);
    s.$('#rtot').innerHTML = r.ingredients.length ? `<div class="tot-row"><span>Whole recipe</span><b>${fmt(info.total.cal)} cal</b><span>${macroLine(info.total)}</span></div>
      ${info.servings ? `<div class="tot-row"><span>Per serving</span><b>${fmt(info.total.cal / info.servings)} cal</b><span>${macroLine(scale(info.total, 1 / info.servings))}</span></div>` : ''}
      <div class="tot-row"><span>Per 100 g</span><b>${fmt(info.per.cal * 100)} cal</b><span>${macroLine(scale(info.per, 100))}</span></div>
      <div class="muted tiny">Raw ingredients weigh ${fmt(info.rawG)} g${r.cookedG ? ` · finished ${fmt(num(r.cookedG))} g` : ''}</div>` : '';
  }
  s.on('input', '[data-x="ig"]', el => { r.ingredients[+el.dataset.n].grams = num(el.value); totals(); });
  s.on('input', '#rcg, #rsv', totals);
  s.on('click', '[data-x="rm"]', el => { r.ingredients.splice(+el.dataset.n, 1); drawIngs(); });
  s.on('click', '[data-x="addIng"]', () => openPicker({ mode: 'ingredient', onPick: f => {
    r.ingredients.push({ foodId: f.id, name: f.name, grams: '', per: perGram(f) });
    drawIngs();
    setTimeout(() => s.$(`[data-n="${r.ingredients.length - 1}"][data-x="ig"]`)?.focus(), 320);
  } }));
  s.on('change', '#rph', async el => {
    if (!el.files[0]) return;
    r.photo = await fileToDataURL(el.files[0], 900, 0.72);
    s.$('#rpb').classList.add('has');
    s.$('#rpb').innerHTML = `<img src="${r.photo}" alt=""><input type="file" accept="image/*" hidden id="rph">`;
  });
  s.on('click', '[data-x="del"]', async () => {
    if (!(await confirmSheet(`Delete “${esc(r.name)}”?`))) return;
    closeAllSheets(); dropIt('recipes', r.id, 'Recipe deleted', 'food');
  });
  s.on('click', '[data-x="save"]', () => {
    readFields();
    if (!r.name) return toast('It needs a name', '', 'need');
    r.ingredients = r.ingredients.filter(i => num(i.grams) > 0).map(i => ({ ...i, name: getFood(i.foodId)?.name || i.name, per: getFood(i.foodId) ? perGram(getFood(i.foodId)) : i.per }));
    db.put('recipes', r);
    s.close();
    toast('Recipe saved', '', 'food');
    openRecipeDetail(r.id);
  });
  drawIngs();
}

function openRecipeDetail(id) {
  const r = db.get('recipes', id);
  if (!r) return;
  const info = recipeInfo(r, getFood);
  const s = openSheet({
    title: '', full: true,
    body: `${r.photo ? `<img class="detail-img" src="${r.photo}" alt="">` : ''}
      <h2 class="detail-name">${esc(r.name)}</h2>
      ${gfOn() ? `<div class="center">${gfBadge('recipe', r) || '<span class="gf gf-unk">Gluten not checked</span>'}</div>` : ''}
      <div class="totals">
        ${info.servings ? `<div class="tot-row"><span>Per serving</span><b>${fmt(info.total.cal / info.servings)} cal</b><span>${macroLine(scale(info.total, 1 / info.servings))}</span></div>` : ''}
        <div class="tot-row"><span>Per 100 g</span><b>${fmt(info.per.cal * 100)} cal</b><span>${macroLine(scale(info.per, 100))}</span></div>
        <div class="tot-row"><span>Whole recipe</span><b>${fmt(info.total.cal)} cal</b><span>${macroLine(info.total)}</span></div>
      </div>
      <h4 class="sec">Ingredients</h4>
      ${info.ings.map(i => `<div class="kv-row"><span>${esc(i.name)}</span><span class="muted">${fmt(num(i.grams))} g · ${fmt(i.macros.cal)} cal</span></div>`).join('')}
      ${r.steps ? `<h4 class="sec">Instructions</h4><p class="pre">${esc(r.steps)}</p>` : ''}
      ${r.notes ? `<h4 class="sec">Notes</h4><p class="pre">${esc(r.notes)}</p>` : ''}
      <button class="btn soft full mt" data-x="prep">🥡 I meal-prepped this</button>
      <button class="btn ghost full" data-x="dup">Duplicate (make a variation)</button>`,
    footer: `<button class="btn ghost" data-x="edit">Edit</button><button class="btn primary grow" data-x="log">Log it</button>`,
  });
  s.on('click', '[data-x="edit"]', () => { s.close(); openRecipeForm({ recipe: db.get('recipes', id) }); });
  s.on('click', '[data-x="prep"]', () => {
    if (!info.ings.length) return toast('No ingredients yet', 'Add some to the recipe first', 'need');
    s.close(); openPrep({ recipe: db.get('recipes', id) });
  });
  s.on('click', '[data-x="dup"]', () => { const c = { ...JSON.parse(JSON.stringify(r)), id: uid(), name: r.name + ' (copy)' }; db.put('recipes', c); s.close(); openRecipeForm({ recipe: c }); });
  s.on('click', '[data-x="log"]', () => { s.close(); openAmount({ item: itemFor('recipe', db.get('recipes', id)), meal: defaultMeal(), date: ui.date, onAdded: () => go('today') }); });
}

// ---------- body & sleep ----------
function openBody(date) {
  const d = { ...(db.get('days', date) || { id: date, date }) };
  let energy = d.energy || 0;
  const fld = (k, label, unit, ph = '') => `<div class="field"><label>${label}</label><div class="unit-in"><input data-k="${k}" inputmode="decimal" value="${d[k] ?? ''}" placeholder="${ph}"><span>${unit}</span></div></div>`;
  const s = openSheet({
    title: `Recovery · ${fmtDay(date)}`, full: true, lock: true,
    body: `<h4 class="sec">${lab('🌙', 'sleep')}Sleep (last night)</h4>
      <div class="grid2">
        <div class="field"><label>Went to bed</label><input type="time" id="sb" value="${d.bed || ''}"></div>
        <div class="field"><label>Woke up</label><input type="time" id="sw" value="${d.wake || ''}"></div>
        <div class="field"><label>Hours</label><div class="unit-in"><input id="sh" inputmode="numeric" value="${d.sleepMin != null ? Math.floor(d.sleepMin / 60) : ''}" placeholder="7"><span>h</span></div></div>
        <div class="field"><label>Minutes</label><div class="unit-in"><input id="sm" inputmode="numeric" value="${d.sleepMin != null ? Math.round(d.sleepMin % 60) : ''}" placeholder="45"><span>m</span></div></div>
        ${fld('sleepPerf', 'Sleep performance', '%')}
      </div>
      <p class="muted tiny">Leave hours blank and Pulse works them out from bed and wake time. If your Whoop shows actual time asleep, type that in instead.</p>
      <h4 class="sec">${lab('🔥', 'flame')}Calories burned</h4>
      <div class="cal3">${fld('active', 'Active', 'cal')}${fld('resting', 'Resting', 'cal')}${fld('burned', 'Total', 'cal')}</div>
      <p class="muted tiny" id="calHint">Fill in any two and Pulse does the math.</p>
      <h4 class="sec">${lab('⌚', 'watch')}Whoop / Apple Watch</h4>
      <div class="grid2">${fld('recovery', 'Recovery', '%')}${fld('strain', 'Strain', '/21')}${fld('rhr', 'Resting HR', 'bpm')}${fld('hrv', 'HRV', 'ms')}${fld('steps', 'Steps', '')}</div>
      <h4 class="sec">${lab('🔋', 'battery')}How do you feel?</h4>
      <div class="chips energy keep-emo">${[1, 2, 3, 4, 5].map(v => `<button class="chip ${energy === v ? 'on' : ''}" data-x="en" data-v="${v}">${['😴', '😕', '🙂', '😃', '🔥'][v - 1]} ${v}</button>`).join('')}</div>`,
    footer: `<button class="btn ghost" data-x="close">Cancel</button><button class="btn primary grow" data-x="save">Save</button>`,
  });
  s.on('click', '[data-x="en"]', el => { const v = +el.dataset.v; energy = energy === v ? 0 : v; s.$$('[data-x="en"]').forEach(b => b.classList.toggle('on', +b.dataset.v === energy)); });
  // Hours that came from bed and wake time follow them when either changes.
  // Hours she typed herself (a Whoop number) stay as typed.
  const span = (b, w) => b && w ? (toMin(w) - toMin(b) + 1440) % 1440 : null;
  let hoursFromTimes = d.sleepMin == null || d.sleepMin === span(d.bed, d.wake);
  s.on('input', '#sh, #sm', () => { hoursFromTimes = !s.$('#sh').value.trim() && !s.$('#sm').value.trim(); });
  s.on('input', '#sb, #sw', () => {
    if (!hoursFromTimes) return;
    const v = span(s.$('#sb').value, s.$('#sw').value);
    s.$('#sh').value = v == null ? '' : Math.floor(v / 60);
    s.$('#sm').value = v == null ? '' : v % 60;
  });
  // Active + resting = total: whichever two she types, the third fills itself.
  const cal = k => s.$(`[data-k="${k}"]`), CAL = ['active', 'resting', 'burned'];
  CAL.forEach(k => { if (d[k] != null) cal(k).dataset.typed = '1'; });
  if (CAL.every(k => d[k] != null) && d.active + d.resting === d.burned) cal('burned').dataset.typed = '';
  s.$$('.cal3 input').forEach(i => i.addEventListener('input', () => {
    i.dataset.typed = i.value.trim() ? '1' : '';
    i.classList.remove('auto');
    const typed = CAL.filter(k => cal(k).dataset.typed), left = CAL.find(k => !typed.includes(k));
    if (typed.length !== 2) { s.$$('.cal3 input.auto').forEach(x => { x.value = ''; x.classList.remove('auto'); }); return; }
    const [a, r, t] = CAL.map(k => optNum(cal(k).value));
    const v = left === 'burned' ? a + r : left === 'active' ? t - r : t - a;
    cal(left).value = v > 0 ? Math.round(v) : '';
    cal(left).classList.toggle('auto', v > 0);
  }));
  s.on('click', '[data-x="save"]', () => {
    s.$$('[data-k]').forEach(i => { d[i.dataset.k] = optNum(i.value); });
    const h = optNum(s.$('#sh').value), m = optNum(s.$('#sm').value);
    d.bed = s.$('#sb').value || null; d.wake = s.$('#sw').value || null;
    d.sleepMin = h == null && m == null ? (d.bed && d.wake ? (toMin(d.wake) - toMin(d.bed) + 1440) % 1440 : null) : (h || 0) * 60 + (m || 0);
    d.energy = energy || null;
    db.put('days', d);
    s.close();
    toast('Sleep saved', d.sleepMin ? fmtSleep(d.sleepMin) : '', 'sleep');
  });
}

// ---------- stomach ----------
function openGut({ ep = null, date = ui.date } = {}) {
  const e = ep ? { ...ep } : { id: uid(), date, time: date === dateStr() ? timeStr() : '12:00', severity: 3, symptoms: [], context: [], notes: '' };
  const sym = new Set(e.symptoms || []), ctx = new Set(e.context || []);
  const one = (k, list, id) => `<div class="chips">${optsFor(k, list, e[k]).map(x => `<button class="chip sm ${e[k] === x ? 'on' : ''}" data-x="${id}" data-v="${esc(x)}">${esc(x)}</button>`).join('')}${otherChip(k)}</div>`;
  const s = openSheet({
    title: ep ? 'Edit stomach log' : 'Stomach log', full: true, lock: true,
    body: `<h4 class="sec">How bad?</h4>
      <div class="sev">${SEVERITY.map(x => `<button class="${e.severity === x.v ? 'on' : ''}" data-x="sev" data-v="${x.v}"><span>${x.e}</span>${x.t}</button>`).join('')}</div>
      <h4 class="sec">Symptoms</h4>
      <div class="chips">${optsFor('sym', SYMPTOMS, e.symptoms).map(x => `<button class="chip sm ${sym.has(x) ? 'on' : ''}" data-x="sym" data-v="${esc(x)}">${esc(x)}</button>`).join('')}${otherChip('sym')}</div>
      <h4 class="sec">Where <span class="muted">(optional)</span></h4>${one('where', WHERE, 'where')}
      <h4 class="sec">How long <span class="muted">(optional)</span></h4>${one('duration', DURATION, 'dur')}
      <div class="grid2 mt"><div class="field"><label>Date</label><input type="date" id="gd" value="${e.date}"></div><div class="field"><label>Started at</label><input type="time" id="gt" value="${e.time}"></div></div>
      <h4 class="sec">Anything else going on? <span class="muted">(optional)</span></h4>
      <div class="chips">${optsFor('ctx', CONTEXT, e.context).map(x => `<button class="chip sm ${ctx.has(x) ? 'on' : ''}" data-x="ctx" data-v="${esc(x)}">${esc(x)}</button>`).join('')}${otherChip('ctx')}</div>
      <div class="field mt"><label>Notes</label><textarea id="gn" rows="3" placeholder="Possible cause, other notes">${esc(e.notes || '')}</textarea></div>
      <div id="recent"></div>
      ${ep ? `<button class="btn ghost danger-t full" data-x="del">Delete</button>` : ''}`,
    footer: `<button class="btn ghost" data-x="close">Cancel</button><button class="btn primary grow" data-x="save">Save</button>`,
  });
  function recent() {
    const t = toTs(okDay(s.$('#gd').value) || e.date, s.$('#gt').value || e.time);
    const list = db.list('entries').map(x => ({ x, ts: toTs(x.date, x.time) })).filter(o => o.ts <= t && t - o.ts <= 12 * 3600e3).sort((a, b) => b.ts - a.ts);
    const sus = gutSuspects();
    const flagged = list.filter(o => sus.has(o.x.kind + ':' + o.x.refId));
    s.$('#recent').innerHTML = list.length ? `<h4 class="sec">You ate in the 12 hours before</h4>
      ${flagged.length ? `<p class="tip">⚠️ ${flagged.map(o => `<b>${esc(o.x.name)}</b>`).join(', ')} ${flagged.length === 1 ? 'has' : 'have'} come before stomach trouble before.</p>` : ''}
      ${list.map(o => `<div class="kv-row"><span>${sus.has(o.x.kind + ':' + o.x.refId) ? '⚠️ ' : ''}${esc(o.x.name)}${o.x.grams ? ` <span class="muted tiny">${fmt(o.x.grams)} g</span>` : ''}</span><span class="muted nw">${fmtTime(o.x.time)}${o.x.date !== (okDay(s.$('#gd').value) || e.date) ? ' (prev day)' : ''}</span></div>`).join('')}`
      : `<p class="muted small mt">No food logged in the 12 hours before this. Logging meals is what lets Pulse find triggers.</p>`;
  }
  const pickOne = (id, k) => s.on('click', `[data-x="${id}"]`, el => {
    e[k] = e[k] === el.dataset.v ? '' : el.dataset.v;
    s.$$(`[data-x="${id}"]`).forEach(b => b.classList.toggle('on', b.dataset.v === e[k]));
  });
  pickOne('where', 'where');
  pickOne('dur', 'duration');
  s.on('click', '[data-x="sev"]', el => { e.severity = +el.dataset.v; s.$$('[data-x="sev"]').forEach(b => b.classList.toggle('on', b === el)); });
  s.on('click', '[data-x="sym"]', el => { const v = el.dataset.v; sym.has(v) ? sym.delete(v) : sym.add(v); el.classList.toggle('on'); });
  s.on('click', '[data-x="ctx"]', el => { const v = el.dataset.v; ctx.has(v) ? ctx.delete(v) : ctx.add(v); el.classList.toggle('on'); });
  s.on('change', '#gd, #gt', recent);
  s.on('click', '[data-x="del"]', () => { closeAllSheets(); dropIt('stomach', e.id, 'Stomach log deleted', 'gut'); });
  s.on('click', '[data-x="save"]', () => {
    Object.assign(e, { date: okDay(s.$('#gd').value) || e.date, time: s.$('#gt').value || e.time, symptoms: [...sym], context: [...ctx], notes: s.$('#gn').value.trim() });
    db.put('stomach', e);
    s.close();
    toast(ep ? 'Changes saved' : 'Stomach log saved', '', 'gut');
  });
  recent();
}

function openGutHistory() {
  const all = db.list('stomach').sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  const s = openSheet({
    title: 'Stomach logs', full: true,
    body: all.length ? all.map(e => { const sv = SEVERITY[e.severity - 1] || SEVERITY[2]; return `<button class="row" data-x="ep" data-id="${e.id}"><span class="thumb ph">${sv.e}</span>
      <div class="row-main"><div class="row-name">${fmtDay(e.date)} · ${fmtTime(e.time)}</div><div class="row-sub">${sv.t}${(e.symptoms || []).length ? ' · ' + esc(e.symptoms.join(', ')) : ''}${e.notes ? ' · ' + esc(e.notes) : ''}</div></div><span class="chev">›</span></button>`; }).join('')
      : `<p class="muted center">No stomach logs yet.</p>`,
  });
  s.on('click', '[data-x="ep"]', el => { s.close(); openGut({ ep: db.get('stomach', el.dataset.id) }); });
}

// ---------- feeling off ----------
// Looks at what was logged up to a moment and lists things that commonly make
// people feel off, compared with her own usual numbers.
function offSignals(date, time) {
  const ts = toTs(date, time), out = [], H = 3600e3;
  const ents = db.list('entries').map(x => ({ x, ts: toTs(x.date, x.time) })).filter(o => o.ts <= ts).sort((a, b) => b.ts - a.ts);
  const hr = +time.slice(0, 2) + +time.slice(3, 5) / 60;
  const day = db.get('days', date) || {}, prev = db.get('days', addDays(date, -1)) || {};
  const past = Array.from({ length: 30 }, (_, i) => addDays(date, -i - 1));

  // Food so far vs. what she usually has eaten by this time of day.
  const soFar = sumMacros(ents.filter(o => o.x.date === date).map(o => o.x.macros));
  const usual = past.map(d => db.list('entries').filter(e => e.date === d)).filter(l => l.length)
    .map(l => sumMacros(l.filter(e => (e.time || '') <= time).map(e => e.macros)));
  const avgBy = k => usual.length ? usual.reduce((s, t) => s + t[k], 0) / usual.length : 0;
  const gap = ents.length ? (ts - ents[0].ts) / H : null;
  if (gap != null && gap >= 4 && gap < 30) out.push({ e: '⏰', t: `Last ate <b>${hrsMin(gap)} ago</b>`, d: 'Long gaps without food can cause dizziness, shakiness and fog, especially around training.' });
  else if (!soFar.cal && hr >= 10 && usual.length) out.push({ e: '🍽️', t: '<b>Nothing logged yet today</b>', d: 'If you haven\'t eaten, low fuel is a common cause.' });
  if (usual.length >= 3 && avgBy('cal') > 300 && soFar.cal && soFar.cal < avgBy('cal') * 0.65)
    out.push({ e: '🔥', t: `<b>${fmt(soFar.cal)} cal</b> so far, usually ~${fmt(avgBy('cal'))} by now`, d: 'Eating less than usual is a common reason for feeling drained.' });
  else if (usual.length >= 3 && avgBy('c') > 50 && soFar.cal && soFar.c < avgBy('c') * 0.6)
    out.push({ e: '🍞', t: `<b>${fmt(soFar.c)} g carbs</b> so far, usually ~${fmt(avgBy('c'))} g by now`, d: 'Carbs are the main fuel for practice. Low carbs often feel like heavy legs or fog.' });

  // Water, only if she tracks it.
  const tracksWater = past.slice(0, 14).some(d => db.get('days', d)?.water);
  if (tracksWater && hr >= 11) {
    const expect = goals().water * Math.min(1, Math.max(0, (hr - 7) / 15));
    if ((day.water || 0) < expect * 0.5) out.push({ e: '💧', t: `Only <b>${fmt(day.water || 0)} oz</b> water so far`, d: 'Even mild dehydration can bring on headaches, dizziness and fatigue.' });
  }

  // Sleep and recovery against her own average.
  const pastDays = past.map(d => db.get('days', d)).filter(Boolean);
  const avgOf = k => { const v = pastDays.map(d => d[k]).filter(x => x != null); return v.length >= 3 ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const sAvg = avgOf('sleepMin');
  if (day.sleepMin != null && (day.sleepMin < 390 || (sAvg && day.sleepMin < sAvg - 60)))
    out.push({ e: '😴', t: `Slept <b>${fmtSleep(day.sleepMin)}</b>${sAvg ? ` (usual ${fmtSleep(sAvg)})` : ''}`, d: 'Short sleep is one of the most common reasons for feeling off.' });
  const rAvg = avgOf('recovery');
  if (day.recovery != null && (day.recovery < 34 || (rAvg && day.recovery < rAvg - 15)))
    out.push({ e: '💚', t: `Recovery <b>${day.recovery}%</b>${rAvg ? ` (usual ${Math.round(rAvg)}%)` : ''}`, d: 'Your body is still catching up. That can come from training load, sleep, stress or getting sick.' });
  const stAvg = avgOf('strain');
  if (prev.strain != null && (prev.strain >= 16 || (stAvg && prev.strain > stAvg + 3)))
    out.push({ e: '⚡', t: `Big day yesterday: strain <b>${prev.strain}</b>`, d: 'Hard sessions can leave you flat the next day, especially if you didn\'t refuel.' });
  const yEnts = db.list('entries').filter(e => e.date === addDays(date, -1));
  if (prev.burned && yEnts.length) {
    const yc = sumMacros(yEnts.map(e => e.macros)).cal;
    if (yc < prev.burned - 500) out.push({ e: '📉', t: `Yesterday: ate <b>${fmt(yc)}</b>, burned <b>${fmt(prev.burned)}</b>`, d: 'A big gap between eating and burning can show up the next day as low energy.' });
  }
  const gut = db.list('stomach').find(g => { const t = toTs(g.date, g.time); return t <= ts && ts - t <= 12 * H; });
  if (gut) out.push({ e: '🫄', t: 'Had stomach trouble in the last 12 hours', d: 'Gut issues can leave you drained, especially if you ate less because of it.' });
  return out;
}

function openFeel({ log = null, date = ui.date } = {}) {
  const e = log ? { ...log } : { id: uid(), date, time: date === dateStr() ? timeStr() : '12:00', level: 2, feelings: [], context: [], notes: '' };
  const fl = new Set(e.feelings || []), ctx = new Set(e.context || []);
  const s = openSheet({
    title: log ? 'Edit check-in' : 'Feeling off', full: true, lock: true,
    body: `<h4 class="sec">How off?</h4>
      <div class="sev">${OFF_LEVELS.map(x => `<button class="${e.level === x.v ? 'on' : ''}" data-x="lvl" data-v="${x.v}"><span>${x.e}</span>${x.t}</button>`).join('')}</div>
      <h4 class="sec">What does it feel like? <span class="muted">(pick any)</span></h4>
      <div class="chips keep-emo">${optsFor('feel', FEELINGS.map(f => f[1]), e.feelings).map(x => `<button class="chip sm ${fl.has(x) ? 'on' : ''}" data-x="fl" data-v="${esc(x)}">${feelEmoji(x) ? feelEmoji(x) + ' ' : ''}${esc(x)}</button>`).join('')}${otherChip('feel')}</div>
      <div class="grid2 mt"><div class="field"><label>Date</label><input type="date" id="fd" value="${e.date}"></div><div class="field"><label>Time</label><input type="time" id="ft" value="${e.time}"></div></div>
      <div id="why"></div>
      <h4 class="sec">Anything else going on? <span class="muted">(optional)</span></h4>
      <div class="chips">${optsFor('ctx', CONTEXT, e.context).map(x => `<button class="chip sm ${ctx.has(x) ? 'on' : ''}" data-x="ctx" data-v="${esc(x)}">${esc(x)}</button>`).join('')}${otherChip('ctx')}</div>
      <div class="field mt"><label>Notes</label><textarea id="fn" rows="3" placeholder="What were you doing? How long has it lasted?">${esc(e.notes || '')}</textarea></div>
      ${log ? `<button class="btn ghost danger-t full" data-x="del">Delete</button>` : ''}`,
    footer: `<button class="btn ghost" data-x="close">Cancel</button><button class="btn primary grow" data-x="save">Save</button>`,
  });
  function why() {
    const sig = offSignals(okDay(s.$('#fd').value) || e.date, s.$('#ft').value || e.time);
    s.$('#why').innerHTML = `<div class="why-box"><h4>${lab('🔎', 'search')}What might be behind it</h4>
      ${sig.length ? sig.map(x => `<div class="why"><span class="why-ico">${x.e}</span><div><div>${x.t}</div><div class="muted tiny">${x.d}</div></div></div>`).join('')
        : `<p class="small muted">Nothing stands out in what's logged. Logging food, sleep and recovery gives this more to go on, and after a few check-ins Trends compares your off days with normal ones.</p>`}
      <p class="muted tiny">If it's severe, sudden, or keeps happening, tell your athletic trainer or a doctor.</p></div>`;
  }
  s.on('click', '[data-x="lvl"]', el => { e.level = +el.dataset.v; s.$$('[data-x="lvl"]').forEach(b => b.classList.toggle('on', b === el)); });
  s.on('click', '[data-x="fl"]', el => { const v = el.dataset.v; fl.has(v) ? fl.delete(v) : fl.add(v); el.classList.toggle('on'); });
  s.on('click', '[data-x="ctx"]', el => { const v = el.dataset.v; ctx.has(v) ? ctx.delete(v) : ctx.add(v); el.classList.toggle('on'); });
  s.on('change', '#fd, #ft', why);
  s.on('click', '[data-x="del"]', () => { closeAllSheets(); dropIt('feel', e.id, 'Check-in deleted', 'feel'); });
  s.on('click', '[data-x="save"]', () => {
    Object.assign(e, { date: okDay(s.$('#fd').value) || e.date, time: s.$('#ft').value || e.time, feelings: [...fl], context: [...ctx], notes: s.$('#fn').value.trim() });
    db.put('feel', e);
    s.close();
    toast(log ? 'Changes saved' : 'Feeling off logged', '', 'feel');
  });
  why();
}

function openFeelHistory() {
  const all = db.list('feel').sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  const s = openSheet({
    title: 'Feeling-off log', full: true,
    body: all.length ? all.map(e => { const l = OFF_LEVELS[e.level - 1] || OFF_LEVELS[1]; return `<button class="row" data-x="ep" data-id="${e.id}"><span class="thumb ph">${l.e}</span>
      <div class="row-main"><div class="row-name">${fmtDay(e.date)} · ${fmtTime(e.time)}</div><div class="row-sub">${l.t}${(e.feelings || []).length ? ' · ' + esc(e.feelings.join(', ')) : ''}${e.notes ? ' · ' + esc(e.notes) : ''}</div></div><span class="chev">›</span></button>`; }).join('')
      : `<p class="muted center">Nothing logged yet.</p>`,
  });
  s.on('click', '[data-x="ep"]', el => { s.close(); openFeel({ log: db.get('feel', el.dataset.id) }); });
}

// ---------- calendar ----------
function openCalendar() {
  let month = ui.date.slice(0, 7);
  const s = openSheet({
    title: 'Calendar', full: true,
    body: `<div class="cal-nav"><button class="icon-btn" data-x="prev" aria-label="Previous month">‹</button><b id="calTitle"></b><button class="icon-btn" data-x="next" aria-label="Next month">›</button></div>
      <div class="cal-grid cal-wd">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(d => `<span>${d}</span>`).join('')}</div>
      <div class="cal-grid" id="calGrid"></div>
      <div class="cal-legend"><span><i class="lg on"></i>On target</span><span><i class="lg under"></i>Under</span><span><i class="lg over"></i>Over</span><span><i class="mk gut"></i>Stomach</span><span><i class="mk feel"></i>Felt off</span><span><i class="mk sleep"></i>Recovery logged</span>${periodOn() ? '<span><i class="mk period"></i>Period</span>' : ''}<span><i class="mk due"></i>Something due</span><span>🏀 Practice</span><span>🎯 Shoot-around</span><span>🏋️ Weights</span><span>💪 Workout</span><span><i class="lg game"></i>Game</span></div>
      <div id="calSum"></div>
      <div id="calGames"></div>`,
  });
  function draw() {
    const first = parseDate(month + '-01'), y = first.getFullYear(), m = first.getMonth();
    const nDays = new Date(y, m + 1, 0).getDate(), today = dateStr(), g = goals();
    s.$('#calTitle').textContent = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const by = {};
    db.list('entries').forEach(e => { if (e.date.startsWith(month)) (by[e.date] ||= []).push(e.macros); });
    const eps = {};
    db.list('stomach').forEach(e => { if (e.date.startsWith(month)) eps[e.date] = (eps[e.date] || 0) + 1; });
    const offs = new Set(db.list('feel').map(e => e.date));
    let cells = '<span></span>'.repeat(first.getDay());
    const logged = [];
    for (let d = 1; d <= nDays; d++) {
      const ds = `${month}-${String(d).padStart(2, '0')}`;
      const t = by[ds] ? sumMacros(by[ds]) : null;
      const day = db.get('days', ds);
      if (t) logged.push(t);
      const r = t ? t.cal / (g.cal || 1) : 0;
      const cls = !t ? '' : r < 0.9 ? 'under' : r > 1.1 ? 'over' : 'on';
      const gm = gameOn(ds), acts = actsOf(day);
      cells += `<button class="cal-day ${cls} ${ds === today ? 'today' : ''} ${ds === ui.date ? 'sel' : ''} ${ds > today ? 'future' : ''} ${gm ? 'game' : ''}" data-x="day" data-d="${ds}">
        <span class="cal-n">${d}</span>${gm ? `<img class="cal-logo" src="${teamLogo(gm)}" alt="${esc(gm.opp)}">` : ''}<span class="cal-c">${t ? (t.cal >= 1000 ? (t.cal / 1000).toFixed(1) + 'k' : Math.round(t.cal)) : gm ? '' : acts.includes('practice') ? '🏀' : acts.includes('weights') ? '🏋️' : acts.includes('workout') ? '💪' : acts.includes('shoot') ? '🎯' : ''}</span>
        <span class="cal-mk">${eps[ds] ? '<i class="mk gut"></i>' : ''}${offs.has(ds) ? '<i class="mk feel"></i>' : ''}${day && (day.sleepMin != null || day.recovery != null) ? '<i class="mk sleep"></i>' : ''}${day?.period && periodOn() ? '<i class="mk period"></i>' : ''}${todosDue(ds).some(x => !x.done) ? '<i class="mk due"></i>' : ''}</span></button>`;
    }
    s.$('#calGrid').innerHTML = cells;
    const avg = k => logged.length ? logged.reduce((a, t) => a + t[k], 0) / logged.length : 0;
    const nEp = Object.values(eps).reduce((a, b) => a + b, 0);
    s.$('#calSum').innerHTML = `<div class="card"><div class="big-stats">
      <div><b>${logged.length}</b><span>days logged</span></div><div><b>${logged.length ? fmt(avg('cal')) : '–'}</b><span>avg cal</span></div>
      <div><b>${logged.length ? fmt(avg('p')) + 'g' : '–'}</b><span>avg protein</span></div><div><b>${nEp}</b><span>symptoms</span></div></div></div>`;
    const gms = GAMES.filter(g => g.date.startsWith(month));
    s.$('#calGames').innerHTML = gms.length ? `<h4 class="sec">${lab('🏀', 'ball')}Games this month</h4>${gms.map(g => `<button class="row" data-x="day" data-d="${g.date}">
      <img class="team-logo sm" src="${teamLogo(g)}" alt=""><div class="row-main"><div class="row-name">${vsAt(g)} ${esc(g.opp)}</div>
      <div class="row-sub">${parseDate(g.date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} · ${g.result ? esc(g.result) : g.postponed ? 'Postponed' : gameTime(g)}${g.home ? ' · Home' : ' · ' + esc(g.where)}</div></div><span class="chev">›</span></button>`).join('')}` : '';
  }
  const shift = n => { const d = parseDate(month + '-01'); d.setMonth(d.getMonth() + n); month = dateStr(d).slice(0, 7); draw(); ['#calGrid', '#calSum', '#calGames'].forEach(x => growPart(s.$(x))); };
  s.on('click', '[data-x="prev"]', () => shift(-1));
  s.on('click', '[data-x="next"]', () => shift(1));
  s.on('click', '[data-x="day"]', el => openDay(el.dataset.d));
  draw();
}

// ---------- backup / export ----------
async function shareFile(name, text, type) {
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function exportBackup() {
  shareFile(`pulse-backup-${dateStr()}.json`, JSON.stringify({ app: 'pulse', version: 1, exportedAt: new Date().toISOString(), records: db.allRecords() }), 'application/json');
}
async function restoreBackup(file) {
  if (!file) return;
  try {
    const j = JSON.parse(await file.text());
    if (j.app !== 'pulse' || !Array.isArray(j.records)) throw new Error();
    // Things deleted since the backup come back too; newer edits stay as they are.
    const back = j.records.map(r => db.KINDS.includes(r.kind) && !r.deleted && !db.get(r.kind, r.id) ? { ...r, updatedAt: Date.now() } : r);
    const n = await db.applyRemote(back, { markDirty: true });
    sync.schedule(200);
    toast('Backup restored', `${fmt(n)} items`);
  } catch { toast("That isn't a Pulse backup", 'Pick the file you downloaded from Pulse', 'oops'); }
}

// ---------- summary image ----------
// The page's own colors right now, so the saved picture matches the app.
function imageTheme() {
  const cs = getComputedStyle(document.documentElement), v = k => cs.getPropertyValue(k).trim();
  const dark = getComputedStyle(document.body).colorScheme === 'dark' || matchMedia('(prefers-color-scheme: dark)').matches && !document.documentElement.dataset.theme || document.documentElement.dataset.theme === 'dark';
  return { dark, bg: v('--bg'), card: v('--card'), raised: v('--lav-3'), ink: v('--text'), muted: v('--muted'), line: v('--line'), accent: v('--purple-3'), accentInk: v('--accent-ink') || v('--purple-3'),
    p: v('--p'), c: v('--c'), f: v('--f'), warn: v('--warn'), good: v('--good'),
    k: { flame: v('--k-flame'), food: v('--k-food'), calendar: v('--k-todo'), sleep: v('--k-sleep'), bed: v('--k-sleep'), scale: v('--text-2') || v('--muted'), gut: v('--k-gut'), feel: v('--k-feel') } };
}
// An icon from the set as plain path strings, for drawing on a canvas.
function icPaths(name) {
  const out = [], src = IC[name] || '';
  src.replace(/<path d="([^"]+)"/g, (m, d) => { out.push(d); return m; });
  src.replace(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/g, (m, x, y, r) => { out.push(`M${+x - +r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`); return m; });
  src.replace(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"(?: rx="([\d.]+)")?/g, (m, x, y, w, h, r = 0) => {
    [x, y, w, h, r] = [x, y, w, h, r].map(Number);
    out.push(`M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`); return m; });
  return out;
}
function summaryData(range) {
  const n = range === 'week' ? 7 : 30, today = dateStr(), g = goals();
  const dates = Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));
  const by = {};
  db.list('entries').forEach(e => { if (e.date >= dates[0]) (by[e.date] ||= []).push(e.macros); });
  const totals = dates.map(d => by[d] ? sumMacros(by[d]) : null), logged = totals.filter(Boolean);
  const avg = k => logged.length ? logged.reduce((s, t) => s + t[k], 0) / logged.length : 0;
  const days = dates.map(d => db.get('days', d) || {});
  const avgOf = k => { const v = days.map(d => d[k]).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const allW = weighIns(), w = allW.filter(d => d.id >= dates[0]);
  const r1 = x => Math.round(x * 10) / 10;
  const dw = w.length >= 2 ? weekAvg(allW, w[w.length - 1].id) - weekAvg(allW, w[0].id) : 0;
  const weight = w.length >= 2 ? `${r1(w[w.length - 1].weight)} (${dw >= 0 ? '+' : ''}${r1(dw)})` : w.length ? String(r1(w[0].weight)) : '';
  const fmtD = d => parseDate(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const name = (profile()?.name || '').trim().split(/\s+/)[0];
  return {
    kicker: 'Pulse',
    title: name ? `${name}'s ${range === 'week' ? 'week' : 'month'}` : range === 'week' ? 'My week' : 'My month',
    rangeLabel: `${fmtD(dates[0])} – ${fmtD(today)}`,
    badge: streak() >= 3 ? `${streak()}-day logging streak` : '',
    theme: imageTheme(), icons: Object.fromEntries(['flame', 'food', 'calendar', 'sleep', 'scale', 'gut', 'feel', 'bed'].map(k => [k, icPaths(k)])),
    days: dates.map((d, i) => ({ label: n === 7 ? parseDate(d).toLocaleDateString('en-US', { weekday: 'short' }) : `${parseDate(d).getMonth() + 1}/${parseDate(d).getDate()}`, cal: totals[i]?.cal || 0 })),
    n, logged: logged.length, goalCal: g.cal, goalP: g.p,
    onTarget: logged.filter(t => Math.abs(t.cal - g.cal) <= g.cal * 0.1).length,
    avgCal: logged.length ? avg('cal') : null, avgP: avg('p'), avgC: avg('c'), avgF: avg('f'),
    avgSleep: avgOf('sleepMin'), avgRecovery: avgOf('recovery'), weight: profile()?.showWeight ? weight : null,
    sleepNear: days.filter(d => d.bed && nearPlan(d)).length,
    games: GAMES.filter(x => x.date >= dates[0] && x.date <= today).length,
    gutDays: new Set(db.list('stomach').filter(e => e.date >= dates[0]).map(e => e.date)).size,
    offDays: new Set(db.list('feel').filter(e => e.date >= dates[0]).map(e => e.date)).size,
  };
}
function openShareImage() {
  let range = 'week', blob = null;
  const s = openSheet({
    title: 'Save a summary', full: true,
    body: `<div class="seg">${[['week', 'This week'], ['month', 'Last 30 days']].map(([k, l]) => `<button class="${k === range ? 'on' : ''}" data-x="rng" data-r="${k}">${l}</button>`).join('')}</div>
      <div class="img-prev" id="ip"><div class="muted small center">Making your image…</div></div>
      <p class="muted tiny center">Tap Save, then choose <b>Save Image</b> to put it in your camera roll.</p>`,
    footer: `<button class="btn ghost" data-x="close">Close</button><button class="btn primary grow" data-x="save" disabled>Save to Photos</button>`,
  });
  async function make() {
    s.$('[data-x="save"]').disabled = true;
    blob = await drawSummary(summaryData(range));
    const url = URL.createObjectURL(blob);
    s.$('#ip').innerHTML = `<img src="${url}" alt="Summary image">`; growPart(s.$('#ip'));
    s.$('[data-x="save"]').disabled = false;
  }
  s.on('click', '[data-x="rng"]', el => { range = el.dataset.r; s.$$('[data-x="rng"]').forEach(b => b.classList.toggle('on', b === el)); make(); });
  s.on('click', '[data-x="save"]', () => shareFile(`pulse-${range}-${dateStr()}.png`, blob, 'image/png'));
  make();
}

// Plain-text summary of the last 60 days of stomach and feeling-off logs,
// meant for an athletic trainer, dietitian or doctor.
function exportReport() {
  const since = addDays(dateStr(), -59);
  const st = db.list('stomach').filter(e => e.date >= since).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const fe = db.list('feel').filter(e => e.date >= since).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const a = analyzeGut(db.list('entries'), db.list('stomach'), entryTags, { windowH: 12 });
  const name = profile()?.name ? ` for ${profile().name}` : '';
  const L = [`Pulse symptom report${name}`, `${fmtDay(since)} – ${fmtDay(dateStr())}`, ''];
  L.push(`STOMACH: ${st.length} episodes on ${new Set(st.map(e => e.date)).size} days`);
  if (a.episodes >= 3 && a.foods.length) L.push('Foods most often eaten in the 12h before (vs. usual rate ' + Math.round(a.base * 100) + '%):',
    ...a.foods.map(f => `  - ${f.name}: trouble after ${f.hit} of ${f.eaten} times (${Math.round(f.rate * 100)}%)`));
  if (a.episodes >= 3 && a.tags.length) L.push('Food types: ' + a.tags.map(t => `${t.name} ${Math.round(t.rate * 100)}%`).join(', '));
  L.push('', ...st.map(e => {
    const sv = SEVERITY[e.severity - 1] || SEVERITY[2];
    const before = db.list('entries').filter(x => { const t = toTs(e.date, e.time) - toTs(x.date, x.time); return t >= 0 && t <= 12 * 3600e3; }).map(x => x.name);
    return `${e.date} ${e.time}  ${sv.t} (${e.severity}/5)${(e.symptoms || []).length ? ' · ' + e.symptoms.join(', ') : ''}${e.where ? ' · ' + e.where : ''}${e.duration ? ' · ' + e.duration : ''}`
      + `${(e.context || []).length ? '\n    Context: ' + e.context.join(', ') : ''}${before.length ? '\n    Ate in 12h before: ' + before.join(', ') : ''}${e.notes ? '\n    Notes: ' + e.notes : ''}`;
  }));
  L.push('', `FEELING OFF: ${fe.length} check-ins on ${new Set(fe.map(e => e.date)).size} days`, ...fe.map(e => {
    const l = OFF_LEVELS[e.level - 1] || OFF_LEVELS[1];
    return `${e.date} ${e.time}  ${l.t} (${e.level}/5)${(e.feelings || []).length ? ' · ' + e.feelings.join(', ') : ''}${(e.context || []).length ? '\n    Context: ' + e.context.join(', ') : ''}${e.notes ? '\n    Notes: ' + e.notes : ''}`;
  }));
  L.push('', 'Patterns are from self-logged data and are not a diagnosis.');
  shareFile(`pulse-report-${dateStr()}.txt`, L.join('\n'), 'text/plain');
}
// ---------- onboarding & auth ----------
function fullscreen(html) {
  bootDone();
  appEl.classList.remove('ready');
  main.innerHTML = html;
  ui.renderHtml = null; // the next real render must redraw
  $('#fab').hidden = true;
}

// First-time setup: one small screen per thing the app needs, saved as she
// goes, so quitting halfway picks up where she left off.
const needsSetup = () => !profile() || profile().setupDone === false;
function showWelcome() {
  const p0 = profile() || {};
  let saveGoalsStrict = false;
  let i = p0.setupStep || 0, perDay = new Set([1, 2, 3, 4, 5].map(d => p0.wakeByDay?.[d])).size > 1;
  // Wake times as shown on the sleep step: one per day, or weekdays + weekends.
  const readWake = () => {
    const w = { ...(profile()?.wakeByDay || {}) };
    if ($('[data-wd]')) $$('[data-wd]').forEach(x => { if (x.value) w[x.dataset.wd] = x.value; });
    else { const wd = $('#obWd')?.value || '06:00', we = $('#obWe')?.value || '07:00'; [1, 2, 3, 4, 5].forEach(d => { w[d] = wd; }); w[0] = w[6] = we; }
    return w;
  };
  const tog = (k, on, label, sub) => `<button type="button" class="ob-tog ${on ? 'on' : ''}" data-tog="${k}"><span class="grow"><b>${label}</b><small>${sub}</small></span><span class="sw"><i></i></span></button>`;
  const opt = (k, v, cur, e, label, sub) => `<button type="button" class="ob-opt ${cur === v ? 'on' : ''}" data-opt="${k}" data-v="${v}"><span class="ob-opt-e">${e}</span><span class="grow"><b>${label}</b><small>${sub}</small></span><span class="ob-radio"></span></button>`;
  const STEPS = [
    { k: 'hi', e: '👋', t: OWNER ? `Hi ${esc(OWNER.name)}!` : 'Welcome to Pulse',
      b: () => `<p class="ob-lead">Let's get Pulse set up for you. About 2 minutes.</p>
        <div class="ob-list"><span>🍽️ Food & macros</span><span>😴 Sleep & bedtime</span><span>💊 Meds</span><span>⌚ Calories burned</span><span>🔔 Reminders</span></div>
        ${OWNER ? '' : `<div class="field mt"><label>Your first name</label><input id="obName" autocomplete="given-name" value="${esc(p0.name || '')}"></div>
          ${tog('glutenFree', p0.glutenFree, '🌾 I eat gluten-free', 'Flags foods that have or may have gluten')}`}`,
      go: 'Let\'s go',
      save: () => { const n = $('#obName')?.value.trim(); if (!OWNER && !n) return toast('Type your name first', '', 'need'), false;
        saveProfile({ setupDone: false, name: OWNER?.name || n, number: OWNER?.number || '', glutenFree: OWNER?.glutenFree || !!profile()?.glutenFree, goals: profile()?.goals || { ...DEFAULT_GOALS } }); } },
    { k: 'goals', e: '🎯', t: 'Daily goals',
      b: () => { const p = profile() || {}, src = p.goalsFrom || 'guess', tr = k => p.track?.[k] ?? false;
        // Her own numbers start blank so she types what her dietitian gave her.
        const g = p.goalsGuess === false ? goals() : {}, d = DEFAULT_GOALS;
        const f = (k, l, u) => `<div class="field"><label>${l}</label><div class="unit-in"><input data-g="${k}" inputmode="decimal" value="${g[k] ?? ''}" placeholder="Type it"><span>${u}</span></div></div>`;
        const chips = `<div class="chip-row">${OPTIONAL_MACROS.map(([k, l]) => `<button type="button" class="chip sm ${tr(k) ? 'on' : ''}" data-o="track" data-k="${k}">${tr(k) ? '✓ ' : '＋ '}${l}</button>`).join('')}</div>`;
        return `<p class="ob-sub">Did your dietitian give you numbers?</p>
          ${opt('goalsFrom', 'guess', src, '🤷‍♀️', 'Not yet / not sure', 'Pulse picks a starting point for you')}
          ${opt('goalsFrom', 'mine', src, '📋', 'Yes, I have my numbers', "I'll type them in")}
          ${src === 'guess' ? `<div class="ob-plan">
              <div><b>${fmt(d.cal)}</b><span>calories</span></div><div><b>${d.p}g</b><span>protein</span></div><div><b>${d.water} oz</b><span>water</span></div></div>
            <p class="muted tiny">A typical starting point for a college basketball player. Every body is different, so swap in your dietitian's numbers anytime in <b>Settings</b>.</p>
            <label class="ob-lbl">Also track <span class="muted">(optional)</span></label>${chips}`
          : `<div class="grid2 mt">${f('cal', 'Calories', 'cal')}${f('p', 'Protein', 'g')}${f('water', 'Water', 'oz')}${OPTIONAL_MACROS.filter(([k]) => tr(k)).map(([k, l]) => f(k, l, 'g')).join('')}</div>
            <label class="ob-lbl">Did they give you any of these too? <span class="muted">(optional)</span></label>${chips}`}`; },
      save: () => {
        const track = { c: false, f: false, fiber: false, ...(profile()?.track || {}) };
        if ((profile()?.goalsFrom || 'guess') === 'guess') return saveProfile({ goals: { ...DEFAULT_GOALS }, track, goalsGuess: true });
        // Partial save while toggling chips; the Next button checks the basics.
        const g = { ...DEFAULT_GOALS }; let miss = false;
        $$('[data-g]').forEach(x => { if (x.value.trim()) g[x.dataset.g] = num(x.value); else if (x.dataset.g === 'cal' || x.dataset.g === 'p') miss = true; });
        saveProfile({ goals: g, track, goalsGuess: false });
        if (miss && saveGoalsStrict) return toast('Two numbers to go', 'Add your calories and protein', 'need'), false;
      } },
    { k: 'sleep', e: '😴', t: 'Sleep',
      b: () => `<p class="ob-sub">Pulse plans your bedtime every night from these. Game nights move it automatically.</p>
        <div class="field"><label>How much sleep do you want?</label><select id="obSleep">${[420, 450, 480, 510, 540, 570, 600].map(m => `<option value="${m}" ${m === sleepGoal() ? 'selected' : ''}>${fmtSleep(m)}</option>`).join('')}</select></div>
        ${perDay ? `<label class="ob-lbl">I usually wake up</label>${[1, 2, 3, 4, 5, 6, 0].map(d => `<div class="kv-row"><span>${WEEKDAYS[d]}</span><input type="time" class="time-in" data-wd="${d}" value="${wakeUsual(d)}"></div>`).join('')}`
          : `<div class="grid2"><div class="field"><label>Weekdays I wake up</label><input type="time" id="obWd" value="${wakeUsual(1)}"></div>
          <div class="field"><label>Weekends I wake up</label><input type="time" id="obWe" value="${wakeUsual(6)}"></div></div>`}
        <button type="button" class="link-btn" data-o="perDay">${perDay ? 'Same time every weekday' : 'Different each day? Set each one'}</button>
        <p class="muted tiny">Something comes up? Change any single night from the Sleep card.</p>`,
      save: () => { saveProfile({ sleepGoal: +$('#obSleep').value, wakeByDay: readWake() }); } },
    { k: 'meds', e: '💊', t: 'Meds & vitamins',
      b: () => { const m = medList(); return `<p class="ob-sub">Check them off each day. Pulse only reminds you if you forget.</p>
        ${m.length ? `<div class="ob-meds">${m.map(x => `<span>${medWhen(x) === 'Night' ? '🌙' : medWhen(x) === 'Morning' ? '☀️' : '🕒'} ${esc(x.name)}${medFood(x) ? ' 🍽️' : ''}</span>`).join('')}</div>` : ''}
        <button type="button" class="btn soft full big" data-o="meds">${m.length ? '✏️ Edit my list' : '＋ Add what I take'}</button>`; },
      go: () => medList().length ? 'Next' : 'Skip for now' },
    { k: 'burn', e: '⌚', t: 'Calories burned',
      b: () => { const cur = profile()?.burnFrom || 'type';
        return `<p class="ob-sub">Active + resting calories, heart rate and recovery from your Whoop or Apple Watch.</p>
        ${opt('burnFrom', 'type', cur, '✏️', 'I\'ll type it in', 'Quick and easy. Takes 10 seconds a day.')}
        ${opt('burnFrom', 'health', cur, '🍎', 'Auto-fill from Apple Health', 'One-time 2-minute setup, right after this')}
        <p class="muted tiny">You can switch anytime from the Recovery card.</p>`; } },
    { k: 'extras', e: '✨', t: 'Extras',
      b: () => { const p = profile() || {};
        return `<p class="ob-sub">Turn on what you want. Both stay private.</p>
        ${tog('showPeriod', p.showPeriod ?? true, '🌸 Period tracking', 'A small row in Body')}
        ${tog('showWeight', !!p.showWeight, '⚖️ Body weight', 'A weight card with a 7-day average')}`; } },
    { k: 'notify', e: '🔔', t: 'Reminders',
      b: () => `<p class="ob-sub">Just a few, at the right moments. Never spammy.</p>
        ${ui.notifyOn ? `<p class="ob-ok">✅ Reminders are on</p>`
          : !notify.installed() && !NEW ? `<div class="ob-install"><b>First, add Pulse to your Home Screen:</b><ol><li>Tap <b>Share</b> <span class="muted">(square with arrow)</span></li><li>Tap <b>Add to Home Screen</b></li><li>Open Pulse from your Home Screen</li></ol></div>`
          : `<button type="button" class="btn primary full big" data-o="notify">🔔 Turn on reminders</button>`}`,
      go: () => ui.notifyOn ? 'Next' : 'Maybe later' },
    { k: 'done', e: '🎉', t: 'You\'re all set!',
      b: () => { const p = profile() || {}, g = goals(), m = medList();
        return `<div class="ob-sum">
          <span>🎯 ${fmt(g.cal)} cal · ${fmt(g.p)}g protein · ${fmt(g.water)} oz water</span>
          <span>😴 ${fmtSleep(sleepGoal())} of sleep, bed by ${fmtTime(bedGoal())} tonight</span>
          <span>💊 ${m.length ? plural(m.length, 'med') : 'No meds yet'}</span>
          <span>⌚ ${p.burnFrom === 'health' ? 'Apple Health (setting up next)' : 'Typing it in'}</span>
          <span>🔔 ${ui.notifyOn ? 'Reminders on' : 'Reminders off for now'}</span></div>
          <p class="ob-sub mt">Tap <b>＋</b> to log food, and <b>✨ Ask</b> anytime to ask about you.</p>`; },
      go: 'Start using Pulse' },
  ];
  const draw = () => {
    const st = STEPS[i], go = typeof st.go === 'function' ? st.go() : st.go || 'Next';
    fullscreen(`<div class="ob">
      <div class="ob-top">${i > 0 ? `<button class="ob-back" data-o="back" aria-label="Back">‹</button>` : '<span></span>'}<div class="ob-bar"><i style="width:${(i + 1) / STEPS.length * 100}%"></i></div><span class="ob-n">${i + 1}/${STEPS.length}</span></div>
      <div class="ob-body"><div class="ob-e">${st.e}</div><h1>${st.t}</h1>${st.b()}</div>
      <div class="ob-foot"><button class="btn primary big full" data-o="next">${go}</button></div></div>`);
    window.scrollTo(0, 0);
  };
  main.onclick = async e => {
    const t = e.target.closest('[data-o],[data-tog],[data-opt]');
    if (!t || !main.querySelector('.ob')) return;
    if (t.dataset.tog) { const k = t.dataset.tog, on = !t.classList.contains('on'); t.classList.toggle('on', on); return saveProfile({ [k]: on }); }
    if (t.dataset.opt) { $$(`[data-opt="${t.dataset.opt}"]`).forEach(b => b.classList.toggle('on', b === t));
      if (t.dataset.opt !== 'goalsFrom') return saveProfile({ [t.dataset.opt]: t.dataset.v });
      STEPS[i].save(); saveProfile({ goalsFrom: t.dataset.v }); draw();
      if (t.dataset.v === 'mine') $('[data-g="cal"]')?.focus(); return; }
    const o = t.dataset.o;
    if (o === 'back') { i--; saveProfile({ setupStep: i }); return draw(); }
    if (o === 'meds') { const s = openMeds(); const was = s?.onClose; if (s) s.onClose = () => { was?.(); draw(); }; return; }
    if (o === 'notify') { await turnOnNotify(); return draw(); }
    if (o === 'perDay') { saveProfile({ wakeByDay: readWake() }); perDay = !perDay; return draw(); }
    if (o === 'track') { STEPS[i].save(); const tr = profile()?.track || {}; saveProfile({ track: { ...tr, [t.dataset.k]: !(tr[t.dataset.k] ?? false) } }); return draw(); }
    if (o !== 'next') return;
    saveGoalsStrict = true; const ok = STEPS[i].save?.(); saveGoalsStrict = false;
    if (ok === false) return;
    if (i < STEPS.length - 1) { i++; saveProfile({ setupStep: i }); return draw(); }
    main.onclick = null;
    saveProfile({ setupDone: true, setupStep: 0 });
    startApp({ first: true });
    celebrate("Let's go! 🏀", true);
    if (profile()?.burnFrom === 'health') setTimeout(openHealthGuide, 2600);
  };
  draw();
}

function showAuth(mode = 'in', msg = '') {
  fullscreen(`<div class="welcome">
    <img src="icons/icon-192.png" class="logo" alt="">
    <h1>Pulse</h1>
    <p class="muted">Nutrition, recovery and digestion in one place.</p>
    <form id="af" class="card">
      <div class="seg">${[['in', 'Sign in'], ['up', 'Create account']].map(([k, l]) => `<button type="button" class="${mode === k ? 'on' : ''}" data-m="${k}">${l}</button>`).join('')}</div>
      <div class="field mt"><label>Email</label><input name="email" type="email" autocomplete="email" required></div>
      <div class="field"><label>Password</label><input name="password" type="password" autocomplete="${mode === 'up' ? 'new-password' : 'current-password'}" minlength="6" required placeholder="6+ characters"></div>
      <button class="btn primary big full" id="ab">${mode === 'up' ? 'Create account' : 'Sign in'}</button>
      ${mode === 'in' ? `<button type="button" class="link-btn" id="forgot">Forgot password?</button>` : ''}
      <div class="auth-msg" id="am">${msg}</div>
    </form>
  </div>`);
  $$('#af [data-m]').forEach(b => b.onclick = () => showAuth(b.dataset.m));
  const am = $('#am');
  $('#forgot')?.addEventListener('click', async () => {
    const email = $('#af [name=email]').value.trim();
    if (!email) { am.textContent = 'Type your email above first.'; return; }
    try { await sync.resetPassword(email); am.textContent = 'Check your email for a reset link.'; } catch (e) { am.textContent = e.message; }
  });
  $('#af').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target), email = fd.get('email').trim(), pw = fd.get('password');
    const btn = $('#ab'); btn.disabled = true; am.textContent = '';
    try {
      if (mode === 'up') {
        const r = await sync.signUp(email, pw);
        if (r.needsConfirm) { showAuth('in', '📬 Check your email to confirm your account, then sign in here.'); return; }
        await afterLogin(r.user);
      } else {
        await afterLogin(await sync.signIn(email, pw));
      }
    } catch (err) {
      am.textContent = /invalid login/i.test(err.message) ? 'Wrong email or password.' : err.message;
      btn.disabled = false;
    }
  };
}

function askNewPassword() {
  const s = openSheet({
    title: 'Set a new password', lock: true,
    body: `<div class="field"><label>New password</label><input id="np" type="password" autocomplete="new-password" minlength="6"></div>`,
    footer: `<button class="btn primary grow" data-x="go">Save password</button>`,
  });
  s.on('click', '[data-x="go"]', async () => {
    try { await sync.setPassword(s.$('#np').value); s.close(); toast('Password updated'); } catch (e) { toast(e.message, '', 'oops'); }
  });
}

async function afterLogin(user) {
  fullscreen(`<div class="welcome"><div class="card">${skel('rows', 'Loading your data')}</div></div>`);
  await db.init(user.id);
  await sync.syncNow();
  applyOwner();
  if (needsSetup()) showWelcome(); else startApp();
}

// Tapping the Sunday "Your week" notification lands here and plays Wrapped.
function openFromNote(what) { if (what === 'wrapped') setTimeout(() => acts.wrapped({}), 700); }
navigator.serviceWorker?.addEventListener('message', e => openFromNote(e.data?.open));
function startApp({ first = false } = {}) {
  applySchedule();
  applyTheme();
  appEl.classList.add('ready');
  fitGap();
  // A refresh comes back to the same tab, scrolled to the top.
  try { const t = sessionStorage.getItem('pulseTab'); if (!first && PV_STYLE === null && t && screens[t]) ui.tab = t; } catch {}
  render();
  window.scrollTo(0, 0);
  bootDone();
  let quiet = false;
  try { quiet = !!sessionStorage.getItem('pulseQuiet'); sessionStorage.removeItem('pulseQuiet'); } catch {}
  if (!quiet || first) splash(first);
  if (!quiet) gameCheer(first ? 2900 : 2200);
  // A big update says hi as soon as the splash is gone, before she starts tapping around.
  if (NEWLOOK && !first && updateDue()) {
    const hi = () => { if (document.querySelector('.splash:not(.out), .wrapped, .winscreen') || sheets.length) return setTimeout(hi, 200); let t = false; try { t = tourDue(); } catch {} if (!t) showUpdate(); };
    setTimeout(hi, 300);
  }
  if (DEMO && !RIGGED) document.body.insertAdjacentHTML('beforeend', `<div class="demo-tag${DEV ? ' dev' : ''}">${DEV ? 'DEV · sample data' : 'Sample data'}</div>`);
  // Temporary, while comparing designs: flip between the old and new look.
  if (DEV && !RIGGED) document.body.insertAdjacentHTML('beforeend', `<button class="look-swap" data-act="lookSwap">${NEWLOOK ? 'New look' : 'Old look'} · switch</button>`);
  navigator.storage?.persist?.();
  notify.clearStale(handledNotes());
  if (DEMO && new URLSearchParams(location.search).has('win')) setTimeout(() => acts.winPreview(), 2200);
  if (new URLSearchParams(location.search).get('open') === 'wrapped') { openFromNote('wrapped'); history.replaceState(null, '', location.pathname); }
  notify.isOn().then(on => {
    ui.notifyOn = on;
    if (ui.tab === 'me') queueRender();
    let due = false;
    try { due = tourDue(); } catch {}
    // Opened from the Sunday notification? Let her watch the story first.
    const news = () => document.querySelector('.wrapped, .winscreen') ? setTimeout(news, 1000) : updateDue() ? showUpdate() : maybeNudge();
    if (!quiet && !first && !due && !(NEWLOOK && updateDue())) setTimeout(news, 2600);
  });
  refreshResults();
  syncCals();
  pullBrick();
  scheduleNotify();
  setTimeout(() => { if (ui.tab !== 'trends') screens.trends(); }, 3000);
}

// ---------- games list (editable) ----------
const ppHidden = () => { try { return JSON.parse(localStorage.getItem('pulsePPHidden') || '[]'); } catch { return []; } };
function openGames() {
  const t = dateStr();
  const s = openSheet({
    title: '🏀 Games', full: true,
    body: `<p class="muted small">Updates on its own when the Pilots move or postpone a game. Tap one to change it yourself.</p><div id="gl"></div>`,
  });
  const draw = () => {
    s.$('#gl').innerHTML = GAMES.map(g => `<button class="row ${g.date < t ? 'past' : ''}" data-x="g" data-k="${esc(g.key)}"><img class="team-logo sm" src="${teamLogo(g)}" alt="">
      <div class="row-main"><div class="row-name">${vsAt(g)} ${esc(g.opp)}${g.edited ? ' <span class="muted tiny">· edited</span>' : ''}</div>
      <div class="row-sub">${parseDate(g.date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} · ${g.result ? esc(g.result) : g.postponed ? '<b class="warn-t">Postponed</b>' : gameTime(g)}</div></div><span class="chev">›</span></button>`).join('');
  };
  s.on('click', '[data-x="g"]', el => openGameEdit(el.dataset.k, draw));
  draw();
}
function openGameEdit(key, done) {
  const g = GAMES.find(x => x.key === key);
  if (!g) return;
  const s = openSheet({
    title: `${vsAt(g)} ${g.opp}`,
    body: `<div class="grid2"><div class="field"><label>Date</label><input type="date" id="gd" value="${g.date}"></div>
      <div class="field"><label>Tip-off (your time)</label><input type="time" id="gt" value="${g.time || ''}"></div></div>
      <div class="field"><label>Venue</label><input id="gv" value="${esc(g.venue || '')}" placeholder="${esc(g.where || '')}"></div>
      <label class="check"><input type="checkbox" id="gp" ${g.postponed ? 'checked' : ''}> Postponed (no new date yet)</label>
      ${g.edited ? `<button class="btn ghost full" data-x="reset">Undo my changes</button>` : ''}`,
    footer: `<button class="btn primary grow" data-x="save">Save</button>`,
  });
  const put = e => { const all = { ...(profile()?.gameEdits || {}) }; if (e) all[key] = e; else delete all[key]; saveProfile({ gameEdits: all }); applySchedule(); scheduleNotify(); s.close(); done?.(); };
  s.on('click', '[data-x="reset"]', () => put(null));
  s.on('click', '[data-x="save"]', () => put({ date: okDay(s.$('#gd').value) || g.date, time: s.$('#gt').value || null, venue: s.$('#gv').value.trim(), postponed: s.$('#gp').checked }));
}

// ---------- schedule: linked calendars + her own events + to-dos ----------
const p2 = n => String(n).padStart(2, '0');
// A typed date only counts when the year is real (a keyboard can type 12345).
const okDay = v => /^20\d\d-/.test(v) ? v : '';
// Wall-clock time in a named zone -> a real Date (same trick as ptToLocal).
function zonedDate(y, mo, d, h, mi, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(guess)).map(x => [x.type, +x.value]));
    return new Date(guess - (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - guess));
  } catch { return new Date(y, mo - 1, d, h, mi); }
}
function icsWhen(f) {
  const m = f?.v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{0,2}(Z)?)?/);
  if (!m) return null;
  if (!m[4]) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: null };
  const tz = (f.p.match(/TZID=([^;:]+)/) || [])[1];
  const d = m[6] ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5])) : tz ? zonedDate(+m[1], +m[2], +m[3], +m[4], +m[5], tz) : new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]);
  return { date: dateStr(d), time: `${p2(d.getHours())}:${p2(d.getMinutes())}` };
}
const icsText = v => String(v || '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
// Reads an .ics file into events between two dates, repeating ones included.
function parseICS(text, from, to) {
  const out = [];
  let ev = null;
  for (const l of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (l === 'BEGIN:VEVENT') ev = { ex: new Set() };
    else if (l === 'END:VEVENT') { if (ev) out.push(...icsExpand(ev, from, to)); ev = null; }
    else if (ev) {
      const i = l.indexOf(':');
      if (i < 0) continue;
      const [name, ...ps] = l.slice(0, i).split(';'), f = { v: l.slice(i + 1), p: ps.join(';') };
      if (name === 'EXDATE') f.v.split(',').forEach(v => { const w = icsWhen({ v, p: f.p }); if (w) ev.ex.add(w.date); });
      else ev[name] = f;
    }
  }
  return out;
}
function icsExpand(ev, from, to) {
  const st = icsWhen(ev.DTSTART);
  if (!st || ev.STATUS?.v === 'CANCELLED') return [];
  const en = icsWhen(ev.DTEND);
  const base = { uid: ev.UID?.v || uid(), title: icsText(ev.SUMMARY?.v) || 'Event', where: icsText(ev.LOCATION?.v), start: st.time, end: en && en.date === st.date ? en.time : null };
  const one = d => ({ ...base, id: base.uid + '@' + d, date: d });
  const rr = ev.RRULE?.v;
  if (!rr) return st.date >= from && st.date <= to ? [one(st.date)] : [];
  const r = Object.fromEntries(rr.split(';').map(x => x.split('=')));
  const iv = +(r.INTERVAL || 1), until = r.UNTIL ? icsWhen({ v: r.UNTIL, p: '' })?.date || '9999' : '9999', count = +(r.COUNT || 0);
  const by = r.BYDAY ? r.BYDAY.split(',').map(x => ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].indexOf(x.slice(-2))) : null;
  const out = [], s0 = parseDate(st.date);
  let n = 0;
  for (let d = st.date < addDays(from, -800) ? addDays(from, -800) : st.date; d <= to && d <= until; d = addDays(d, 1)) {
    const diff = Math.round((parseDate(d) - s0) / 864e5), dow = parseDate(d).getDay();
    const hit = r.FREQ === 'DAILY' ? diff % iv === 0
      : r.FREQ === 'WEEKLY' ? (by ? by.includes(dow) : dow === s0.getDay()) && Math.floor((diff + s0.getDay()) / 7) % iv === 0
      : r.FREQ === 'MONTHLY' ? d.slice(8) === st.date.slice(8) : d === st.date;
    if (!hit) continue;
    if (count && ++n > count) break;
    if (d >= from && !ev.ex.has(d)) out.push(one(d));
  }
  return out;
}
const calLinks = () => profile()?.calLinks || [];
const calCache = id => { try { return JSON.parse(localStorage.getItem('pulseCal-' + id) || 'null'); } catch { return null; } };
async function syncCal(link, force = false) {
  const c = calCache(link.id);
  if (!force && c && Date.now() - c.at < 3600e3) return c;
  const r = await fetch(CONFIG_PUSH() + '/ics?url=' + encodeURIComponent(link.url));
  if (!r.ok) throw new Error(r.status === 422 ? "That link isn't a calendar" : "Couldn't reach that calendar");
  const t = dateStr(), events = parseICS(await r.text(), addDays(t, -30), addDays(t, 120)).map(e => ({ ...e, src: link.id }));
  const out = { at: Date.now(), events };
  try { localStorage.setItem('pulseCal-' + link.id, JSON.stringify(out)); } catch {}
  return out;
}
async function syncCals(force = false) {
  const before = JSON.stringify(calLinks().map(l => calCache(l.id)?.at));
  await Promise.allSettled(calLinks().map(l => syncCal(l, force)));
  if (JSON.stringify(calLinks().map(l => calCache(l.id)?.at)) !== before) queueRender();
}
// Everything on a day: linked events (minus ones she edited or hid) plus her own.
function eventsOn(date) {
  const own = db.list('events'), gone = new Set(own.map(e => e.replaces).filter(Boolean));
  const linked = calLinks().flatMap(l => (calCache(l.id)?.events || []).filter(e => e.date === date && !gone.has(e.id)).map(e => ({ ...e, cal: l.name })));
  const g = gameOn(date), game = g && !g.result ? [{ id: 'game', date, start: g.time, title: `${NEWLOOK ? '' : '🏀 '}${vsAt(g)} ${g.opp}`, where: g.venue || g.where, game: true }] : [];
  return [...game, ...linked, ...own.filter(e => e.date === date && !e.deleted)].sort((a, b) => (a.start || '00:00').localeCompare(b.start || '00:00'));
}
const todosDue = date => db.list('todos').filter(t => t.due === date).sort((a, b) => (a.done - b.done) || (a.time || '99').localeCompare(b.time || '99'));
const todosSoon = () => db.list('todos').filter(t => !t.done && t.due && t.due <= addDays(dateStr(), 3)).sort((a, b) => a.due.localeCompare(b.due) || (a.time || '99').localeCompare(b.time || '99'));
const evTime = e => e.start ? fmtTime(e.start) + (e.end ? `<small>to ${fmtTime(e.end)}</small>` : '') : 'All day';
const dueTxt = t => { const d = Math.round((parseDate(t.due) - parseDate(dateStr())) / 864e5); return (d < 0 && !t.done ? 'Overdue' : d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : parseDate(t.due).toLocaleDateString('en-US', { weekday: 'short' })) + (t.time ? ' ' + fmtTime(t.time) : ''); };
function todoRow(t) {
  const sw = NEWLOOK && (t.color || (t.cls && classSwatch(t.cls))), col = sw && swCat(sw);
  return `<div class="todo ${t.done ? 'done' : ''}"${col ? ` style="--tc:${col}"` : ''}><button class="todo-box${col ? ' tinted' : ''}" data-act="todoDone" data-id="${t.id}" aria-label="Done">${t.done ? '✓' : ''}</button>
    <button class="todo-main" data-act="todoEdit" data-id="${t.id}"><b>${esc(t.title)}</b><span class="muted tiny">${[t.cls, t.due ? dueTxt(t) : ''].filter(Boolean).map(esc).join(' · ')}</span></button></div>`;
}
function findEvent(id) {
  return db.get('events', id) || calLinks().flatMap(l => (calCache(l.id)?.events || []).map(e => ({ ...e, cal: l.name }))).find(e => e.id === id) || null;
}
// Her own events edit in place. A linked event can't change at the source, so
// editing it saves her version here and hides the original.
function openEvent(id, date = dateStr()) {
  const e = id ? findEvent(id) : null, linked = e && !db.get('events', e.id);
  const s = openSheet({
    title: e ? 'Edit event' : 'New event',
    body: `${linked ? `<p class="muted small">From ${esc(e.cal || 'a linked calendar')}. Changes here only change Pulse.</p>` : ''}
      <div class="field"><label>What</label><input id="et" value="${esc(e?.title || '')}" placeholder="Practice, class, travel…" autocomplete="off"></div>
      <div class="field"><label>Date</label><input type="date" id="ed" value="${e?.date || date}"></div>
      <div class="grid2"><div class="field"><label>Starts</label><input type="time" id="es" value="${e?.start || ''}"></div>
      <div class="field"><label>Ends</label><input type="time" id="ee" value="${e?.end || ''}"></div></div>
      <p class="tip" id="esHint" hidden>No start time, so this shows as all day. Add a time, or tap Save again to keep it all day.</p>
      <div class="field"><label>Where</label><input id="ew" value="${esc(e?.where || '')}" placeholder="optional"></div>
      <div class="chips">${['Practice', 'Lift', 'Class', 'Film', 'Travel', 'Treatment', 'Meeting'].map(x => `<button class="chip sm" data-x="q" data-t="${x}">${x}</button>`).join('')}</div>
      ${NEWLOOK ? `<div class="field"><label>Color</label>${swatchRow(e?.color || '', true)}</div>` : ''}`,
    footer: `${e ? `<button class="btn ghost danger-t" data-x="del">Delete</button>` : ''}<button class="btn primary grow" data-x="save">Save</button>`,
  });
  let color = e?.color || '';
  s.on('click', '[data-sw]', el => { color = el.dataset.sw; s.$$('[data-sw]').forEach(b => b.classList.toggle('on', b === el)); });
  // Quick titles fill the name, but never replace one she typed herself.
  s.on('click', '[data-x="q"]', el => {
    const cur = s.$('#et').value.trim(), quick = [...document.querySelectorAll('.sheet-wrap.open [data-x="q"]')].map(b => b.dataset.t);
    if (!cur || quick.includes(cur)) s.$('#et').value = el.dataset.t;
    else toast('It already has a name', 'Clear it to use a quick title', 'tip');
  });
  s.on('click', '[data-x="del"]', () => {
    s.close();
    if (!linked) return dropIt('events', e.id, 'Event deleted', 'calendar');
    const gone = db.put('events', { id: uid(), replaces: e.id, deleted: true, date: e.date });
    toast('Event deleted', '', 'calendar', () => { db.remove('events', gone.id); buzz(); });
  });
  let askedTime = !!(e && !e.start);
  s.on('input', '#es', () => { s.$('#esHint').hidden = true; });
  s.on('click', '[data-x="save"]', () => {
    const title = s.$('#et').value.trim();
    if (!title) return toast('It needs a name', '', 'need');
    if (!s.$('#es').value && !askedTime) { askedTime = true; s.$('#esHint').hidden = false; return s.$('#es').focus(); }
    const rec = { id: linked || !e ? uid() : e.id, title, date: okDay(s.$('#ed').value) || date, start: s.$('#es').value || null, end: s.$('#ee').value || null, where: s.$('#ew').value.trim(), color: color || null };
    if (linked) rec.replaces = e.id;
    db.put('events', rec);
    s.close(); toast('Event saved', '', 'calendar');
  });
  if (!e) s.focus('#et');
}
function openTodo(id, date) {
  const t = id ? db.get('todos', id) : null;
  const classes = [...new Set(db.list('todos').map(x => x.cls).filter(Boolean))].slice(0, 6);
  const s = openSheet({
    title: t ? 'Edit to-do' : 'New to-do',
    body: `<div class="field"><label>What's due</label><input id="tt" value="${esc(t?.title || '')}" placeholder="Bio lab report" autocomplete="off"></div>
      <div class="grid2"><div class="field"><label>Due</label><input type="date" id="tdd" value="${t?.due || date || addDays(dateStr(), 1)}"></div>
      <div class="field"><label>Time</label><input type="time" id="ttm" value="${t?.time || ''}"></div></div>
      <div class="field"><label>Class</label><input id="tc" value="${esc(t?.cls || '')}" placeholder="optional" autocomplete="off"></div>
      ${classes.length ? `<div class="chips">${classes.map(c => `<button class="chip sm" data-x="c" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
      ${NEWLOOK ? `<div class="field"><label>Color <span class="muted">(Auto uses the class color)</span></label>${swatchRow(t?.color || '', true)}</div>` : ''}`,
    footer: `${t ? `<button class="btn ghost danger-t" data-x="del">Delete</button>` : ''}<button class="btn primary grow" data-x="save">Save</button>`,
  });
  let color = t?.color || '';
  s.on('click', '[data-sw]', el => { color = el.dataset.sw; s.$$('[data-sw]').forEach(b => b.classList.toggle('on', b === el)); });
  s.on('click', '[data-x="c"]', el => { s.$('#tc').value = el.dataset.c; });
  s.on('click', '[data-x="del"]', () => { s.close(); dropIt('todos', t.id, 'To-do deleted', 'todo'); });
  s.on('click', '[data-x="save"]', () => {
    const title = s.$('#tt').value.trim();
    if (!title) return toast("What's due?", 'Type it first', 'need');
    db.put('todos', { ...(t || { id: uid(), done: false }), title, due: okDay(s.$('#tdd').value) || null, time: s.$('#ttm').value || null, cls: s.$('#tc').value.trim(), color: color || null });
    s.close(); toast('To-do saved', '', 'todo');
  });
  if (!t) s.focus('#tt');
}
function toggleTodo(id, el) {
  const t = db.get('todos', id);
  if (!t) return;
  if (!t.done && el) { sparkle(el); el.classList.add('pop'); }
  // A beat for the check to land before the list redraws.
  setTimeout(() => {
    db.put('todos', { ...t, done: !t.done, doneAt: t.done ? null : Date.now() });
    if (t.done || !t.due) return;
    const left = todosDue(t.due).filter(x => !x.done).length;
    const ws = weekStartOf(t.due), wkLeft = Array.from({ length: 7 }, (_, i) => addDays(ws, i)).flatMap(d => todosDue(d)).filter(x => !x.done).length;
    if (!wkLeft) celebrate(rotate('wk-clear', ['Whole week cleared 🎉', 'Nothing left this week 🎉', 'Week done. Every to-do ✓', 'That\'s the whole list 🎉']), true);
    else if (!left) celebrate(rotate('day-clear', ['Day cleared ✓', 'All done for that day', 'Nothing left that day ✓', 'Checked off the whole day']));
    else toast(rotate('todo-t', ['Done', 'Checked off', 'One less thing', 'Nice, done', 'Off the list']), '', 'todo');
  }, t.done ? 0 : 260);
  if (!t.done) buzz();
}
// A small burst from a button: the quick "done" feeling, without full confetti.
function sparkle(el) {
  const r = el.getBoundingClientRect(), cols = ['#7b5cd6', '#b9a4f5', '#ffd166', '#06d6a0', '#ef476f'];
  for (let i = 0; i < 12; i++) {
    const p = document.createElement('i'), a = (i / 12) * Math.PI * 2, dist = 26 + Math.random() * 18;
    p.className = 'spark';
    p.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;background:${cols[i % cols.length]};--dx:${Math.cos(a) * dist}px;--dy:${Math.sin(a) * dist}px`;
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 650);
  }
}
// Where each app keeps its calendar link, in plain steps.
const CAL_HOW = {
  Teamworks: ['Open <b>Teamworks</b> and go to your <b>Calendar</b>.', 'Look for <b>Sync</b>, <b>Subscribe</b> or <b>Export calendar</b> (often under ⋯ or the settings gear).', 'Tap <b>Copy link</b>. If it asks which app, pick copy instead of Apple Calendar.', "Can't find it? Ask your ops person or coach for the team's calendar subscribe link."],
  'Google Calendar': ['On a <b>computer</b>, open calendar.google.com.', 'Click the ⋮ next to your calendar on the left → <b>Settings and sharing</b>.', 'Scroll to <b>Secret address in iCal format</b> and copy it.', 'Text or email it to yourself, then copy it on your phone.'],
  'iPhone Calendar': ['Open the <b>Calendar</b> app and tap <b>Calendars</b> at the bottom.', 'Tap ⓘ next to the calendar you want (it has to be an iCloud one).', 'Turn on <b>Public Calendar</b>, tap <b>Share Link…</b> → <b>Copy</b>.'],
  'Canvas / school': ['Open Canvas (or your school site) in Safari and go to <b>Calendar</b>.', 'Tap <b>Calendar Feed</b> (bottom right on Canvas).', 'Copy the link it shows. Assignments show up with their due dates.'],
};
function openCalLinks() {
  const s = openSheet({
    title: '🔗 Linked calendars', full: true,
    body: `<p class="small">Your calendar apps can give you a private <b>link</b> to your calendar. Paste it here once and your practices, classes and due dates show up in Plan and stay up to date on their own.</p>
      <div id="ll"></div>
      <div class="due-head">1. Pick where your calendar is</div>
      <div class="chips">${Object.keys(CAL_HOW).map(k => `<button class="chip" data-x="app" data-k="${k}">${k}</button>`).join('')}</div>
      <div id="how"></div>
      <div id="paste" hidden>
        <div class="due-head">3. Paste it here</div>
        <div class="field"><input id="lu" placeholder="Paste the link" autocomplete="off" inputmode="url"></div>
        <button class="btn primary full" data-x="add">Link calendar</button>
      </div>
      <p class="muted tiny mt">Can't find a link? No problem. Add events yourself with ＋ Event in Plan.</p>`,
  });
  let app = '';
  s.on('click', '[data-x="app"]', el => {
    app = el.dataset.k;
    s.$$('[data-x="app"]').forEach(b => b.classList.toggle('on', b === el));
    s.$('#how').innerHTML = `<div class="due-head">2. Get the link</div><ol class="cal-steps">${CAL_HOW[app].map(x => `<li>${x}</li>`).join('')}</ol>`;
    s.$('#paste').hidden = false;
  });
  const draw = () => {
    s.$('#ll').innerHTML = calLinks().map(l => { const c = calCache(l.id); return `<div class="kv-row"><span><b>${esc(l.name)}</b><div class="muted tiny">${c ? `${c.events.length} events · updated ${new Date(c.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : 'Not loaded yet'}</div></span>
      <span><button class="link" data-x="sync" data-id="${l.id}">Refresh</button> <button class="link danger-t" data-x="rm" data-id="${l.id}">Remove</button></span></div>`; }).join('');
  };
  s.on('click', '[data-x="add"]', async () => {
    const url = s.$('#lu').value.trim(), name = app || 'Calendar';
    if (!/^(https?|webcals?):\/\//i.test(url)) return toast('Paste the full link', '', 'need');
    const link = { id: uid(), name, url };
    const b = s.$('[data-x="add"]'); b.disabled = true; b.textContent = 'Checking…';
    try { const c = await syncCal(link, true); saveProfile({ calLinks: [...calLinks(), link] }); s.$('#lu').value = ''; toast(`${name} linked`, plural(c.events.length, 'event'), 'calendar'); buzz(); queueRender(); }
    catch (e) { toast(e.message, '', 'oops'); }
    b.disabled = false; b.textContent = 'Link calendar'; draw();
  });
  s.on('click', '[data-x="sync"]', async el => { const l = calLinks().find(x => x.id === el.dataset.id); try { await syncCal(l, true); toast('Calendar updated', '', 'calendar'); } catch (e) { toast(e.message, '', 'oops'); } draw(); queueRender(); });
  s.on('click', '[data-x="rm"]', el => {
    const was = calLinks(), key = 'pulseCal-' + el.dataset.id; let kept = null;
    saveProfile({ calLinks: was.filter(x => x.id !== el.dataset.id) });
    try { kept = localStorage.getItem(key); localStorage.removeItem(key); } catch {}
    draw(); queueRender();
    toast('Calendar removed', '', 'calendar', () => { try { if (kept) localStorage.setItem(key, kept); } catch {} saveProfile({ calLinks: was }); if (sheets.includes(s)) draw(); queueRender(); buzz(); });
  });
  draw();
}

// ---------- Brick (phone blocked) ----------
const brickNow = () => db.list('brick').find(b => !b.end);
const dur = m => m < 60 ? `${Math.round(m)}m` : fmtSleep(m);
const brickMin = (b, from = 0, to = Infinity) => Math.max(0, Math.min(b.end || Date.now(), to) - Math.max(b.start, from)) / 60e3;
const dayBounds = d => [new Date(d + 'T00:00').getTime(), new Date(addDays(d, 1) + 'T00:00').getTime()];
// Added amounts (mins) count fully on their day; older timer blocks count by clock time.
const brickOn = d => { const [a, z] = dayBounds(d); return db.list('brick').reduce((s, b) => s + (b.mins != null ? (b.date === d ? b.mins : 0) : brickMin(b, a, z)), 0); };
function brickRow(d) {
  const on = d === dateStr() ? brickNow() : null, total = brickOn(d), n = brickList(d).length;
  return `<section class="card brick-card"><div class="brick-row">
    <span class="brick-ico">${brickIc()}</span>
    <div class="grow"><b>Phone brick</b><div class="muted small">${total >= 1 ? `<b class="tx">${dur(total)}</b> ${d === dateStr() ? 'today' : 'that day'}${n > 1 ? ` · ${n} times` : ''}` : 'Nothing logged yet'}${on ? ' · timer running' : ''}</div></div>
    ${on ? `<button class="btn soft" data-act="brickStop">Stop timer</button>` : ''}<button class="btn primary" data-act="brickLog">＋ Add time</button>
  </div></section>`;
}
// Times logged on a day (an old running timer counts too).
const brickList = d => { const [a, z] = dayBounds(d); return db.list('brick').filter(b => b.mins != null ? b.date === d : brickMin(b, a, z) >= 1).sort((x, y) => x.start - y.start); };
// She adds how long her phone was bricked: once at night for the whole day, or a
// few times as she goes. Each add stacks onto the day's total.
function openBrickLog(date = ui.date) {
  let h = 0, m = 0;
  const s = openSheet({
    title: 'Add Brick time',
    body: `<p class="muted small center">How long was your phone bricked${date === dateStr() ? ' today' : ` on ${fmtDay(date)}`}? Add it all at once or a bit at a time.</p>
      <div class="chips center">${[30, 60, 90, 120, 180, 240, 360].map(x => `<button class="chip" data-x="m" data-m="${x}">${dur(x)}</button>`).join('')}</div>
      <div class="grid2 mt"><div class="field"><label>Hours</label><input id="bh" inputmode="numeric" placeholder="0"></div><div class="field"><label>Minutes</label><input id="bm" inputmode="numeric" placeholder="0"></div></div>
      <div id="bl"></div>`,
    footer: `<button class="btn primary grow" data-x="save">Add</button>`,
  });
  const draw = () => {
    const list = brickList(date), total = brickOn(date);
    s.$('#bl').innerHTML = list.length ? `<div class="due-head">${date === dateStr() ? 'Today' : fmtDay(date)} · ${dur(total)}</div>${list.map(b => `<div class="kv-row"><span>${dur(b.mins ?? brickMin(b, ...dayBounds(date)))}${b.end ? '' : ' (timer)'}</span><button class="link danger-t" data-x="rm" data-id="${b.id}">Remove</button></div>`).join('')}` : '';
  };
  s.on('click', '[data-x="m"]', el => { const x = +el.dataset.m; s.$('#bh').value = Math.floor(x / 60) || ''; s.$('#bm').value = x % 60 || ''; });
  s.on('click', '[data-x="rm"]', el => { dropIt('brick', el.dataset.id, 'Brick time removed', 'brick', () => { if (sheets.includes(s)) draw(); }); draw(); });
  s.on('click', '[data-x="save"]', () => {
    const mins = num(s.$('#bh').value) * 60 + num(s.$('#bm').value);
    if (!(mins > 0)) return toast('How long?', 'Pick a time first', 'need');
    // Stored as a block ending now (today) or in the evening (another day).
    const end = date === dateStr() ? Date.now() : new Date(date + 'T21:00').getTime();
    db.put('brick', { id: uid(), start: end - mins * 60e3, end, date, mins });
    buzz(); toast(`${dur(mins)} added`, `${dur(brickOn(date))} total`, 'brick');
    s.close();
  });
  draw();
}
// Optional: an iPhone Shortcut posts start/stop to the push server, and the
// app collects them when it opens.
function openBrickSetup() {
  if (!profile()?.brickKey) saveProfile({ brickKey: Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(36).padStart(2, '0')).join('').slice(0, 24) });
  const key = profile().brickKey, base = CONFIG_PUSH() + '/brick?key=' + key + '&action=';
  const s = openSheet({
    title: 'Brick on its own', full: true,
    body: `<p class="small">Brick doesn't share its data, but an iPhone Shortcut can tell Pulse when you brick and unbrick. Optional, and you can still log by hand.</p>
      <ol class="hs small"><li>Open <b>Shortcuts</b> → <b>＋</b> → add <b>Get Contents of URL</b>.</li>
        <li>Paste the <b>Start</b> link below, tap ▸ next to it, and set Method to <b>POST</b>. Name it "Brick start".</li>
        <li>Make a second one with the <b>Stop</b> link, named "Brick stop".</li>
        <li>Run them from Automation (for example when a Focus turns on and off, or when you open Brick), or from your Home Screen.</li></ol>
      <div class="field"><label>Start link</label><div class="copy-row"><input readonly value="${esc(base)}start"><button class="btn soft" data-x="copy" data-v="${esc(base)}start">Copy</button></div></div>
      <div class="field"><label>Stop link</label><div class="copy-row"><input readonly value="${esc(base)}stop"><button class="btn soft" data-x="copy" data-v="${esc(base)}stop">Copy</button></div></div>
      <p class="muted tiny">These links only work for your phone. Pulse picks up the times next time you open it.</p>`,
  });
  s.on('click', '[data-x="copy"]', async el => { try { await navigator.clipboard.writeText(el.dataset.v); toast('Copied'); } catch { toast("Couldn't copy it", 'Press and hold the link instead', 'oops'); } });
}
async function pullBrick() {
  const key = profile()?.brickKey;
  if (!key || DEMO) return;
  try {
    const list = await (await fetch(CONFIG_PUSH() + '/brick?key=' + key)).json();
    if (!Array.isArray(list)) return;
    const seen = new Set(db.list('brick').map(b => b.extStart).filter(Boolean));
    let open = brickNow();
    for (const e of list.sort((a, b) => a.at - b.at)) {
      if (e.action === 'start' && !seen.has(e.at) && !open) { open = { id: uid(), start: e.at, end: null, extStart: e.at }; db.put('brick', open); seen.add(e.at); }
      else if (e.action === 'stop' && open && e.at > open.start) { db.put('brick', { ...open, end: e.at }); open = null; }
    }
  } catch {}
}
function brickTrends(dates) {
  const mins = dates.map(brickOn), on = mins.filter(m => m >= 1);
  if (!on.length && !db.list('brick').length) return '';
  // Next-night sleep after days she bricked 2h+ vs days she didn't.
  const sl = dates.map(d => ({ m: brickOn(d), s: db.get('days', addDays(d, 1))?.sleepMin })).filter(x => x.s != null);
  const avgOf = l => l.length ? l.reduce((a, x) => a + x.s, 0) / l.length : null;
  const yes = avgOf(sl.filter(x => x.m >= 120)), no = avgOf(sl.filter(x => x.m < 120));
  return `<section class="card"><div class="card-head"><h3>${brickIc()}${NEWLOOK ? '' : ' '}Phone brick</h3><span class="muted small">${dur(mins.reduce((a, b) => a + b, 0))} total</span></div>
    ${barChart({ values: mins.map(m => Math.round(m / 6) / 10), labels: dates.map(d => { const x = parseDate(d); return `${x.getMonth() + 1}/${x.getDate()}`; }), dates, color: 'var(--c)', fmtY: x => x + 'h' })}
    <div class="big-stats"><div><b>${on.length}</b><span>days bricked</span></div><div><b>${on.length ? dur(on.reduce((a, b) => a + b, 0) / on.length) : '–'}</b><span>avg on those days</span></div><div><b>${dur(Math.max(0, ...db.list('brick').map(b => b.mins ?? brickMin(b))))}</b><span>longest</span></div></div>
    ${yes != null && no != null && sl.filter(x => x.m >= 120).length >= 3 && sl.filter(x => x.m < 120).length >= 3 ? `<p class="small">After days with 2h+ bricked you slept <b>${dur(yes)}</b>, vs <b>${dur(no)}</b> other nights.</p>` : ''}
  </section>`;
}

// ---------- injuries & symptoms ----------
const SPOTS = ['Knee', 'Ankle', 'Foot', 'Shin', 'Hamstring', 'Quad', 'Calf', 'Hip', 'Back', 'Shoulder', 'Wrist / hand', 'Neck', 'Head'];
const HURT = ['Pain', 'Soreness', 'Swelling', 'Stiffness', 'Cramp', 'Headache'];
const painOf = d => db.list('injuries').filter(x => x.date === d);
const spotName = x => (x.side ? x.side + ' ' : '') + x.spot.toLowerCase();
function injuryRow(d) {
  const recent = db.list('injuries').filter(x => x.date >= addDays(d, -6) && x.date <= d);
  const bySpot = {};
  recent.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).forEach(x => { bySpot[spotName(x)] = x; });
  const list = Object.values(bySpot).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)).slice(0, 3);
  return `<section class="card inj-card"><div class="card-head"><h3>${lab('🩹', 'hurt')}Body</h3><button class="link" data-act="injuryLog">＋ Log</button></div>
    ${list.length ? list.map(x => `<button class="inj" data-act="injuryLog" data-id="${x.id}"><span class="grow">${esc(spotName(x))[0].toUpperCase() + esc(spotName(x)).slice(1)} · ${esc(x.kind.toLowerCase())}<div class="muted tiny">${x.date === d ? 'today' : fmtDay(x.date)}${x.notes ? ' · ' + esc(x.notes) : ''}</div></span><span class="pain p${Math.min(3, Math.ceil(x.pain / 3.4))}">${x.pain}</span></button>`).join('')
      : `<p class="muted small">Sore, hurt or off? Log where and how bad, and Pulse looks for what sets it off.</p>`}
  </section>`;
}
function openInjury(id) {
  const x = id ? db.get('injuries', id) : null;
  let spot = x?.spot || '', side = x?.side || '', kind = x?.kind || 'Pain', pain = x?.pain || 5;
  const s = openSheet({
    title: x ? 'Edit' : '🩹 What hurts?',
    body: `<div class="field"><label>Where</label><div class="chips" id="sp">${optsFor('spot', SPOTS).map(p => `<button class="chip sm ${p === spot ? 'on' : ''}" data-x="spot" data-v="${esc(p)}">${esc(p)}</button>`).join('')}</div>
        <input id="so" class="mt" placeholder="Somewhere else…" value="${SPOTS.includes(spot) ? '' : esc(spot)}" autocomplete="off"></div>
      <div class="field"><label>Side</label><div class="seg">${['Left', 'Right', 'Both', ''].map(v => `<button data-x="side" data-v="${v}" class="${v === side ? 'on' : ''}">${v || 'n/a'}</button>`).join('')}</div></div>
      <div class="field"><label>What kind</label><div class="chips">${optsFor('hurt', HURT, kind).map(h => `<button class="chip sm ${h === kind ? 'on' : ''}" data-x="kind" data-v="${esc(h)}">${esc(h)}</button>`).join('')}${otherChip('hurt')}</div></div>
      <div class="field"><label>How bad: <b id="pv">${pain}</b>/10</label><input type="range" min="1" max="10" id="pr" value="${pain}" class="pain-range"></div>
      <div class="field"><label>Notes</label><input id="pn" value="${esc(x?.notes || '')}" placeholder="Sharp after practice…"></div>
      <div class="field"><label>When</label><div class="grid2"><input type="date" id="pd" value="${x?.date || ui.date}"><input type="time" id="pt" value="${x?.time || timeStr()}"></div></div>`,
    footer: `${x ? `<button class="btn ghost danger-t" data-x="del">Delete</button>` : ''}<button class="btn primary grow" data-x="save">Save</button>`,
  });
  const pick = (sel, v) => s.$$(`[data-x="${sel}"]`).forEach(b => b.classList.toggle('on', b.dataset.v === v));
  s.on('click', '[data-x="spot"]', el => { spot = el.dataset.v; s.$('#so').value = ''; pick('spot', spot); if (spot === 'Head' && kind === 'Pain') { kind = 'Headache'; pick('kind', kind); } });
  s.on('input', '#so', el => { spot = el.value.trim(); pick('spot', ''); });
  s.on('click', '[data-x="side"]', el => { side = el.dataset.v; pick('side', side); });
  s.on('click', '[data-x="kind"]', el => { kind = el.dataset.v; pick('kind', kind); });
  const painFill = el => el.style.setProperty('--p', ((el.value - 1) / 9 * 100) + '%');
  painFill(s.$('#pr'));
  s.on('input', '#pr', el => { pain = +el.value; s.$('#pv').textContent = pain; painFill(el); });
  s.on('click', '[data-x="del"]', () => { s.close(); dropIt('injuries', x.id, 'Injury log deleted', 'hurt'); });
  s.on('click', '[data-x="save"]', () => {
    if (!spot) return toast('Where does it hurt?', 'Pick a spot first', 'need');
    if (!SPOTS.some(p => p.toLowerCase() === spot.toLowerCase())) saveOpt('spot', spot[0].toUpperCase() + spot.slice(1));
    db.put('injuries', { ...(x || { id: uid() }), spot: spot[0].toUpperCase() + spot.slice(1), side, kind, pain, notes: s.$('#pn').value.trim(), date: okDay(s.$('#pd').value) || ui.date, time: s.$('#pt').value || timeStr() });
    s.close(); toast(x ? 'Changes saved' : 'Logged', spot[0].toUpperCase() + spot.slice(1), 'hurt');
  });
}
// For each spot: what was going on around flare-ups (pain 5+) compared with
// the other days she logged that spot. Only shown when it's clearly different.
function injuryPatterns() {
  const all = db.list('injuries'), g = goals(), out = [];
  const spots = {};
  all.forEach(x => { (spots[spotName(x)] = spots[spotName(x)] || []).push(x); });
  for (const [name, logs] of Object.entries(spots)) {
    if (logs.length < 4) continue;
    const day = d => db.get('days', d) || {};
    const trained = d => actsOf(day(d)).some(a => a !== 'rest');
    const checks = {
      'after 2+ training days in a row': x => trained(x.date) && trained(addDays(x.date, -1)),
      'the day after weights': x => actsOf(day(addDays(x.date, -1))).includes('weights'),
      'on or right after a game': x => !!(gameOn(x.date) || gameOn(addDays(x.date, -1))),
      'after a short night': x => day(x.date).sleepMin != null && day(x.date).sleepMin < sleepGoal() - 30,
      'when recovery was low': x => day(x.date).recovery != null && day(x.date).recovery < 50,
      'on period days': x => !!day(x.date).period,
      'on low-fuel days': x => { const t = sumMacros(dayEntries(addDays(x.date, -1)).map(e => e.macros)); return t.cal > 0 && t.cal < g.cal * 0.75; },
    };
    const flare = logs.filter(x => x.pain >= 5), calm = logs.filter(x => x.pain < 5);
    if (flare.length < 2 || calm.length < 2) continue;
    const found = [];
    for (const [label, fn] of Object.entries(checks)) {
      const a = flare.filter(fn).length / flare.length, b = calm.filter(fn).length / calm.length;
      if (a - b >= 0.3 && flare.filter(fn).length >= 2) found.push({ label, a: Math.round(a * 100), b: Math.round(b * 100) });
    }
    const last = logs.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(-6).map(x => x.pain);
    out.push({ name, n: logs.length, avg: logs.reduce((s, x) => s + x.pain, 0) / logs.length, last, found: found.sort((x, y) => (y.a - y.b) - (x.a - x.b)).slice(0, 3) });
  }
  return out;
}
function injuryTrends() {
  const p = injuryPatterns();
  if (!db.list('injuries').length) return '';
  return `<section class="card gut-trends"><div class="card-head"><h3>${lab('🩹', 'hurt')}What flares it up</h3></div>
    ${p.length ? p.map(x => `<div class="inj-sum"><b>${esc(x.name[0].toUpperCase() + x.name.slice(1))}</b> <span class="muted small">${x.n} logs · avg ${fmt(x.avg)}/10 · recent ${x.last.join(' → ')}</span>
      ${x.found.length ? x.found.map(f => `<div class="fact"><span>⚠️</span><div>Worse <b>${f.label}</b> (${f.a}% of bad days vs ${f.b}% of better ones)</div></div>`).join('') : '<p class="muted small">No clear pattern yet.</p>'}</div>`).join('')
      : `<p class="muted small">Log the same spot a few times (good and bad days) and patterns show up here.</p>`}
  </section>`;
}

// ---------- journal photos ----------
async function addJournalPhoto(date, file) {
  const img = await fileToDataURL(file, 1000, 0.7);
  const d = { ...(db.get('days', date) || { id: date, date }) };
  const ph = { id: uid(), img, desc: '' };
  d.photos = [...(d.photos || []), ph];
  db.put('days', d);
  // A short description so Ask Pulse knows what's in it.
  try {
    const r = await fetch(CONFIG_PUSH() + '/describe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: img }) });
    const j = await r.json();
    if (j.text) { const cur = { ...(db.get('days', date) || d) }; cur.photos = (cur.photos || []).map(p => p.id === ph.id ? { ...p, desc: j.text } : p); db.put('days', cur); }
  } catch {}
}

// ---------- developer mode: what's new, one tap each ----------
const WHATS_NEW = [
  ['update', "What's new (1.6)", 'The card and tour she gets on her first open of the new look'],
  ['search', 'Search', 'Magnifying glass next to the gear: spots in the app, logs, plans, foods and days'],
  ['ptr', 'Pull to refresh', 'Ring and heartbeat in her colors; refreshes in place, reloads only for a new version'],
  ['firstOpen', 'Her first open, start to finish', 'Reloads: the intro, then the what\'s new card'],
  ['nNotify', 'Notifications pop-up', 'Every 3rd open while they are off'],
  ['nHealth', 'Apple Health suggestion', 'Every 2 weeks if not set up, one at a time'],
  ['nCal', 'Calendar suggestion', 'Every 2 weeks if no calendar is linked'],
  ['allOn', 'All reminders on/off', 'One tick for every reminder'],
  ['water', 'Water: any amount', 'Type oz or ml, add, take away or set the total'],
  ['caf', 'Caffeine', 'mg box on foods and quick add, daily total, late heads-up'],
  ['cafLog', 'Caffeine log', 'One-tap re-log, plus a list in Food'],
  ['checks', 'Check-offs', 'To-dos burst when checked; rings and calories get a ✓'],
  ['quick', 'Quick log buttons', 'Every log on Today; each jumps to its tab'],
  ['layout', 'New layout', 'Short Today; Food, Plan, Body tabs; Me is her initial'],
  ['sched', 'Plan: week planner', 'Whole week like a planner; tap a day for details'],
  ['month', 'Month calendar', "Tap a day: what's due, then Go to day"],
  ['links', 'Linked calendars', 'Paste a Teamworks, Google, iCloud or Canvas link'],
  ['todo', 'To-dos', 'Due date, time and class; "Due soon" on Today'],
  ['journal', 'Journal photos', 'Add photos; Ask Pulse can read them'],
  ['brick', 'Phone brick', 'Add time for the day, as often as she wants'],
  ['injury', 'Injuries & symptoms', 'Where, what kind, pain 1-10'],
  ['injTrend', 'What flares it up', 'Patterns in Trends'],
  ['games', 'Games: postponed & editable', 'Updates from the Pilots feed; tap to edit'],
];
function devShow(k) {
  const scrollTo2 = (tab, sel) => { go(tab); setTimeout(() => { const el = document.querySelector(sel); if (el) { window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 90, behavior: smoothScroll() }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1600); } }, 250); };
  ({
    nNotify: () => showNudge('notify'), nHealth: () => showNudge('health'), nCal: () => showNudge('cal'),
    allOn: () => scrollTo2('me', '.all-row'),
    search: () => openSearch(),
    ptr: () => { go('today'); setTimeout(() => ptrRun?.(), 300); },
    water: () => { ui.date = dateStr(); ui.foodView = 'log'; scrollTo2('food', '.card.water'); setTimeout(openWater, 700); },
    layout: () => { ui.date = dateStr(); go('today'); },
    update: () => showUpdate(true),
    firstOpen: () => { location.href = location.pathname + '?whatsnew'; },
    quick: () => scrollTo2('today', '.quick'),
    month: () => openCalendar(),
    cafLog: () => { ui.date = dateStr(); ui.foodView = 'log'; scrollTo2('food', '.caf-card'); setTimeout(openCaf, 700); },
    checks: () => { ui.planWeek = 0; scrollTo2('plan', '.pday.today'); },
    caf: () => openFoodForm({ prefill: { name: 'Celsius', servingG: 355, cal: 10, caf: 200, servingLabel: '1 can' } }),
    sched: () => { ui.planWeek = 0; go('plan'); }, links: () => openCalLinks(), todo: () => openTodo(null, addDays(dateStr(), 1)),
    journal: () => { ui.date = dateStr(); scrollTo2('body', '.journal-card'); setTimeout(() => openJournal(dateStr()), 700); },
    brick: () => { ui.date = dateStr(); scrollTo2('body', '.brick-card'); },
    injury: () => openInjury(null),
    injTrend: () => scrollTo2('trends', '.inj-sum'),
    games: () => openGames(),
  })[k]?.();
}

// ---------- Customize ----------
// Ten colors per picker, chosen to work in both modes.
const PICK = ['purple', 'indigo', 'blue', 'sky', 'teal', 'green', 'yellow', 'orange', 'pink', 'slate'];
const ACCENT_PICK = ['purple', 'indigo', 'blue', 'teal', 'green', 'amber', 'pink', 'slate'];
function swatchRow(cur, withAuto = false, list = PICK) {
  return `<div class="swatches">${withAuto ? `<button class="sw auto ${!cur ? 'on' : ''}" data-sw="" aria-label="Default color">${icon('refresh')}</button>` : ''}${list.map(k => `<button class="sw ${cur === k ? 'on' : ''}" data-sw="${k}" style="--sw:${swCat(k)}" aria-label="${SW[k][0]}"></button>`).join('')}</div>`;
}
// A swatch that opens the phone's color picker. Picked colors are shaded for readability.
const ownSwatch = (what, hex, fill) => `<label class="sw own ${hex ? 'on' : ''}" style="${fill ? `--sw:${fill}` : ''}" role="button" aria-label="Pick your own color">${hex ? '' : icon('plus')}<input type="color" aria-label="Pick your own color" data-own="${what}" value="${hex || '#7a5cff'}"></label>`;
// Which preset the current colors match; anything else is "Custom".
function themeNow() {
  const c = custom();
  if (c.themeCustom || Object.values(c.cats || {}).some(Boolean) || Object.values(c.evColors || {}).some(Boolean)) return 'custom';
  return Object.keys(THEMES).find(k => { const [, acc, dt, lt] = THEMES[k]; return (c.accent || 'purple') === acc && (c.darkTone || 'black') === dt && (c.lightTint || 'lavender') === lt; }) || 'custom';
}
// Customize's color choices for Arena and Jersey, laid out like Courtside's.
function palPart(st, c, dark) {
  const D = PAL[st], p = palOf(st, c), jersey = st === 'jersey', now = p.custom ? 'custom' : Object.keys(D.sets).find(k => { const [, m, s2, bg] = D.sets[k]; return m === p.main && s2 === p.second && bg === p.bg; }) || 'custom';
  const look = q => { const v = { ...D[dark ? 'dark' : 'light'], ...palVars(st, q, dark) }; return `--t-bg:${v['--bg']};--t-card:${v['--card']};--t-acc:${jersey ? v['--jersey'] : v['--purple-3']};--t-2:${secondOf(st, q.second, dark)}`; };
  const tile = (k, name, q, x) => `<button class="cz-theme two ${jersey ? 'kit' : ''} ${x === 'custom' ? 'custom' : ''} ${now === k ? 'on' : ''}" data-x="${x}" data-k="${k}" style="${look(q)}"><span class="tp"><i></i><b></b><b></b></span><span>${name}</span></button>`;
  const row = (what, list, cur, col) => `<div class="swatches">${list.map(k => `<button class="sw ${cur === k ? 'on' : ''}" data-x="${what}" data-k="${k}" style="--sw:${col(k)}" aria-label="${k === 'white' ? (jersey || dark ? 'White' : 'Gray') : SW[k][0]}"></button>`).join('')}${ownSwatch(what, isHex(cur) ? cur : '', isHex(cur) ? col(cur) : '')}</div>`;
  const tone = (k, d, l) => `<button class="cz-tone ${p.bg === k ? 'on' : ''}" data-x="palbg" data-k="${k}" style="--t-bg:${d[1]};--t-card:${d[2]};--t-bg2:${l[1]};--t-card2:${l[2]}"><span></span>${dark ? d[0] : l[0]}</button>`;
  const b = D.dark, w = D.light, od = isHex(p.bg) && ownTone(p.bg, true), ol = od && ownTone(p.bg, false);
  return `<h4 class="sec">Colors</h4>
    <div class="cz-themes">${Object.entries(D.sets).map(([k, [name, main, second, bg]]) => tile(k, name, { main, second, bg }, 'set')).join('')}${tile('custom', 'Custom', p, 'custom')}</div>
    <h4 class="sec" id="czAccent">${jersey ? 'Jersey color' : 'Accent'}</h4>${row('main', D.mains, p.main, k => mainOf(st, k, dark))}
    <h4 class="sec">${jersey ? 'Accent' : 'Numbers'}</h4>${row('second', D.seconds, p.second, k => secondOf(st, k, dark))}
    ${jersey ? '' : `<h4 class="sec">Background</h4><p class="muted tiny">Each one has a dark and a light version.</p>
    <div class="cz-tones">${tone('', ['Scoreboard black', b['--bg'], b['--card']], ['Steel', w['--bg'], w['--card']])}${BG_PAIRS.slice(1).map(([d, l]) => tone(`${d}|${l}`, DARK_TONES[d], LIGHT_TINTS[l])).join('')}<label class="cz-tone own ${od ? 'on' : ''}"${od ? ` style="--t-bg:${od[1]};--t-card:${od[2]};--t-bg2:${ol[1]};--t-card2:${ol[2]}"` : ''} role="button"><span>${od ? '' : icon('plus')}</span>Your own<input type="color" aria-label="Your own background color" data-own="palbg" value="${od ? p.bg : '#2a62f0'}"></label></div>`}
    <p class="muted tiny">Your own colors are shaded so text stays easy to read.</p>`;
}
// A small, real Today: her accent, her colors, her first four buttons, her tabs.
function czPreview() {
  const C = 2 * Math.PI * 30, quick = quickList().slice(0, 4);
  const ev = [{ title: 'BIO 205', start: '10:20' }, { title: 'Practice', start: '14:30' }];
  return `<div class="cz-preview" aria-hidden="true"><div class="pv-screen">
    <div class="pv-title">Today</div>
    <div class="pv-card pv-hero"><svg viewBox="0 0 72 72"><circle cx="36" cy="36" r="30" class="ring-bg"/><circle cx="36" cy="36" r="30" class="ring-fg" stroke-dasharray="${C}" stroke-dashoffset="${C * 0.42}" transform="rotate(-90 36 36)"/></svg>
      <div><b>1,506</b><span>of 2,600 cal</span><div class="pv-bars"><i style="width:60%;background:var(--p)"></i><i style="width:45%;background:var(--c)"></i><i style="width:38%;background:var(--f)"></i></div></div></div>
    <div class="pv-quick">${quick.map(([k, ic, label]) => `<div class="pv-q"><span>${ic === 'brick' ? brickIc() : icon(ic)}</span>${label}</div>`).join('')}</div>
    <div class="pv-card pv-evs">${ev.map(e => `<div class="pv-ev">${evIc(e)}<span>${esc(e.title)}</span><small>${fmtTime(e.start)}</small></div>`).join('')}</div>
    <div class="pv-nav">${navOrder().map((t, i) => `<span class="${i === 0 ? 'on' : ''}">${({ today: 'Today', food: 'Food', plan: 'Plan', body: 'Body', trends: 'Trends' })[t]}</span>`).join('')}</div>
  </div></div>`;
}
function openCustomize(start = '') {
  let page = start === 'quick' || start === 'layout' ? 'layout' : start === 'colors' ? 'colors' : 'theme', pick = '', mode = '';
  const s = openSheet({ title: 'Customize', full: true,
    body: `<div class="cz-top"><div id="czv"></div><div class="cz-modes">${[['system', 'phone', 'Match phone'], ['light', 'sun', 'Light'], ['dark', 'sleep', 'Dark']].map(([m, ic, l]) => `<button data-x="mode" data-m="${m}">${icon(ic)} ${l}</button>`).join('')}</div>
      <div class="seg cz-tabs">${[['theme', 'Theme'], ['colors', 'Icons'], ['layout', 'Layout']].map(([k, l]) => `<button data-x="page" data-k="${k}">${l}</button>`).join('')}</div></div><div id="cz"></div>`,
  });
  // Preview the other mode while she's in here; her real setting comes back on close.
  const showMode = m => { mode = m; if (m) document.documentElement.dataset.theme = m; applyCustom(); };
  s.onClose = () => { applyTheme(); queueRender(); };
  s.$('.sheet').classList.add('cz-sheet');
  s.$('.sheet-head-r').innerHTML = '<button class="link cz-done" data-x="close">Done</button>';
  fitShort();
  requestAnimationFrame(() => { const top = s.$('.cz-top'), b = s.$('.sheet-body');
    if (top && b && top.offsetHeight > b.clientHeight * .5) document.documentElement.classList.add('short'); });
  const tile = (key, inner, label) => `<button class="cz-tile ${pick === key ? 'on' : ''}" data-x="pick" data-k="${key}"><span class="cz-ic">${inner}</span><span>${label}</span></button>`;
  const EV_SAMPLE = { train: { title: 'Practice' }, class: { title: 'Class' }, game: { game: true }, film: { title: 'Film' }, travel: { title: 'Travel' }, care: { title: 'Treatment' }, other: { title: 'Other' } };
  const CAT_IC = { food: 'food', water: 'water', caf: 'bolt', sleep: 'sleep', meds: 'meds', train: 'train', brick: 'brick', hurt: 'hurt', gut: 'gut', feel: 'feel', journal: 'journal', todo: 'todo' };
  const LOGS = Object.keys(CAT_IC), LAB = Object.fromEntries(CATS.map(([k, l]) => [k, l]));
  const draw = () => {
    const c = custom(), dark = isDark(), now = themeNow();
    s.$('.sheet').dataset.pg = page;
    s.$('#czv').innerHTML = czPreview();
    s.$$('[data-x="mode"]').forEach(b => b.classList.toggle('on', b.dataset.m === (profile()?.theme || 'system')));
    s.$$('[data-x="page"]').forEach(b => b.classList.toggle('on', b.dataset.k === page));
    let html = '';
    const st = styleOf(c), own = ownColors(st);
    if (page === 'theme') html = `
      <div class="cz-lead"><b>Change the look</b><span>Pick a style, then its colors or your own, the background, how big the text is and how round the corners are. Light or dark is right above.</span></div>
      <h4 class="sec">Style</h4>
      <div class="cz-styles">${STYLES.map(([k, name, sub]) => `<button class="cz-style ${st === k ? 'on' : ''}" data-x="style" data-k="${k}"><span class="cz-st-sw st-${k}"${styleSw(k)}></span><span class="grow"><b>${name}</b><span class="muted tiny">${sub}</span></span></button>`).join('')}</div>
      ${own ? palPart(st, c, dark) : `<h4 class="sec">Colors</h4>
      <div class="cz-themes">${Object.entries(THEMES).map(([k, [name, acc, dt, lt]]) => {
        const tone = dark ? DARK_TONES[dt] : LIGHT_TINTS[lt], a = accentSet(acc, dark);
        return `<button class="cz-theme ${now === k ? 'on' : ''}" data-x="theme" data-k="${k}" style="--t-bg:${tone[1]};--t-card:${tone[2]};--t-acc:${a.fill}"><span class="tp"><i></i><i></i><b></b></span><span>${name}</span></button>`;
      }).join('')}<button class="cz-theme custom ${now === 'custom' ? 'on' : ''}" data-x="custom" style="--t-bg:var(--bg);--t-card:var(--card);--t-acc:var(--purple-3)"><span class="tp"><i></i><i></i><b></b></span><span>Custom</span></button></div>
      <h4 class="sec" id="czAccent">Accent</h4><div class="swatches">${ACCENT_PICK.map(k => `<button class="sw ${(c.accent || 'purple') === k ? 'on' : ''}" data-sw="${k}" style="--sw:${accentSet(k, dark).fill}" aria-label="${SW[k][0]}"></button>`).join('')}${ownSwatch('accent', isHex(c.accent) ? c.accent : '', isHex(c.accent) ? accentSet(c.accent, dark).fill : '')}</div>
      <h4 class="sec">Background</h4><p class="muted tiny">Each one has a dark and a light version.</p>
      <div class="cz-tones">${BG_PAIRS.map(([d, l]) => { const dt = DARK_TONES[d], lt = LIGHT_TINTS[l];
        return `<button class="cz-tone ${(c.darkTone || 'black') === d && (c.lightTint || 'lavender') === l ? 'on' : ''}" data-x="tone" data-k="${d}|${l}" style="--t-bg:${dt[1]};--t-card:${dt[2]};--t-bg2:${lt[1]};--t-card2:${lt[2]}"><span></span>${dark ? dt[0] : lt[0]}</button>`; }).join('')}${(() => { const hex = c.darkBg || c.lightBg, on = c.darkTone === 'own' && isHex(hex), d = isHex(hex) ? ownTone(hex, true) : null, l = isHex(hex) ? ownTone(hex, false) : null;
        return `<label class="cz-tone own ${on ? 'on' : ''}"${d ? ` style="--t-bg:${d[1]};--t-card:${d[2]};--t-bg2:${l[1]};--t-card2:${l[2]}"` : ''} role="button"><span>${d ? '' : icon('plus')}</span>Your own<input type="color" aria-label="Your own background color" data-own="bg" value="${isHex(hex) ? hex : '#6e58e8'}"></label>`; })()}</div>
      <p class="muted tiny">Your own colors are shaded so text stays easy to read.</p>`}
      <h4 class="sec">Text size</h4>
      <div class="seg">${[['m', 'Default'], ['l', 'Large'], ['xl', 'Larger']].map(([k, l]) => `<button class="${(c.textSize || 'm') === k ? 'on' : ''}" data-x="size" data-k="${k}">${l}</button>`).join('')}</div>
      <h4 class="sec">Corners</h4>
      <div class="seg">${[['soft', 'Soft'], ['round', 'Round'], ['sharp', 'Sharp']].map(([k, l]) => `<button class="${(c.radius || 'soft') === k ? 'on' : ''}" data-x="radius" data-k="${k}">${l}</button>`).join('')}</div>`;
    if (page === 'colors') {
      const curOf = key => key.startsWith('ev-') ? c.evColors?.[key.slice(3)] : key.startsWith('cl-') ? c.classColors?.[key.slice(3)] : c.cats?.[key];
      const picker = pick ? `<div class="cz-picker"><b>${pick.startsWith('cl-') ? esc(pick.slice(3)) : pick.startsWith('ev-') ? EV_KINDS.find(e => e[0] === pick.slice(3))[1] : LAB[pick]}</b>${swatchRow(curOf(pick) || '', !pick.startsWith('cl-'))}</div>` : '';
      // The picker goes in the grid right after the row of the tapped tile (4 per row).
      const gridOf = (keys, tiles) => {
        const i = keys.indexOf(pick), out = [...tiles];
        if (i >= 0) out.splice(Math.min(keys.length, Math.ceil((i + 1) / 4) * 4), 0, picker);
        return `<div class="cz-grid">${out.join('')}</div>`;
      };
      html = `<div class="cz-lead"><b>Color your icons</b><span>Give each kind of log, calendar event and class its own color. Tap one, then pick its color.</span></div>
        <h4 class="sec">Logs</h4>
        ${gridOf(LOGS, LOGS.map(k => tile(k, CAT_IC[k] === 'brick' ? brickIc() : icon(CAT_IC[k]), LAB[k])))}
        <h4 class="sec">Calendar</h4>
        ${gridOf(EV_KINDS.map(e => 'ev-' + e[0]), EV_KINDS.map(([k, l]) => tile('ev-' + k, evIc(EV_SAMPLE[k]), l.replace(' and lifts', ''))))}
        ${knownClasses().length ? `<h4 class="sec">Classes</h4>${gridOf(knownClasses().map(k => 'cl-' + k), knownClasses().map(k => tile('cl-' + k, `<span class="ev-ic" style="color:${swCat(classSwatch(k))}">${icon('journal')}</span>`, esc(k))))}` : ''}
        <p class="muted tiny">Any single event or to-do can have its own color too: open it and pick one.</p>`;
    }
    if (page === 'layout') {
      const all = QUICK.map(q => q[0]), order = orderOf(all, c.quickOrder), hid = c.quickHidden || [];
      const cards = orderOf(TODAY_CARDS.map(x => x[0]), c.todayOrder), cHid = c.todayHidden || [];
      const CARD_IC = { rings: 'target', fuel: 'bolt', win: 'trophy', game: 'ball', nextup: 'calendar', quick: 'plus', week: 'chart' };
      html = `<div class="cz-lead"><b>Rearrange your app</b><span>Put your home buttons, Today cards and tabs in the order you want. Hold one and drag it to move it, or tap it to hide or show it.</span></div>
        <h4 class="sec">Home buttons</h4><p class="muted tiny">Hold and drag to move. Tap to hide or show.</p>
        <div class="quick cz-edit" id="qg">${order.map(k => { const [, ic, label] = QUICK.find(q => q[0] === k); return `<button class="cz-q ${hid.includes(k) ? 'off' : ''}" data-q="${k}"><span>${ic === 'brick' ? brickIc() : icon(ic)}</span>${label}${hid.includes(k) ? `<i class="cz-hid">${icon('eyeoff')}</i>` : ''}</button>`; }).join('')}</div>
        <h4 class="sec">Today cards</h4><p class="muted tiny">Hold and drag to move. Tap to hide or show.</p>
        <div class="cz-card cz-pinned" aria-label="Calories, always first">${icon('food')}<span class="grow">Calories</span><span class="muted tiny">Always first</span></div>
        <div class="cz-cards" id="cg">${cards.map(k => `<button class="cz-card ${cHid.includes(k) ? 'off' : ''}" data-q="${k}">${icon(CARD_IC[k])}<span class="grow">${TODAY_CARDS.find(x => x[0] === k)[1]}</span>${icon('grip')}</button>`).join('')}</div>
        <h4 class="sec">Tabs</h4><p class="muted tiny">Hold and drag to reorder.</p>
        <div class="cz-tabsbar" id="tg">${navOrder().map(t => `<button data-q="${t}">${$(`#nav [data-tab="${t}"] svg`)?.outerHTML || ''}<span>${({ today: 'Today', food: 'Food', plan: 'Plan', body: 'Body', trends: 'Trends' })[t]}</span></button>`).join('')}</div>`;
    }
    s.$('#cz').innerHTML = html + `<button class="btn ghost full cz-reset" data-x="reset">${icon('refresh')} Reset to default</button>${DEV ? `<p class="muted tiny cz-dev">${screenCheck()}</p>` : ''}`;
    if (page === 'layout') {
      dragOrder(s.$('#qg'), keys => setCustom({ quickOrder: keys }), k => { const h = new Set(custom().quickHidden || []); h.has(k) ? h.delete(k) : h.add(k); setCustom({ quickHidden: [...h] }); });
      dragOrder(s.$('#cg'), keys => setCustom({ todayOrder: keys }), k => { const h = new Set(custom().todayHidden || []); h.has(k) ? h.delete(k) : h.add(k); setCustom({ todayHidden: [...h] }); });
      dragOrder(s.$('#tg'), keys => setCustom({ tabOrder: keys }), null);
    }
  };
  // Keeps the tapped control where her finger was: bigger text grows everything above it.
  const redraw = el => {
    const b = s.$('.sheet-body'), y = b.scrollTop, sel = el?.dataset.x && el.dataset.k ? `[data-x="${el.dataset.x}"][data-k="${el.dataset.k}"]` : el?.dataset.sw != null ? `[data-sw="${el.dataset.sw}"]` : '', top = sel && el.getBoundingClientRect().top;
    // Only put the scroll back if it really moved: re-setting the same spot rounds it
    // (bigger text zooms the list) and creeps it up a pixel on every tap.
    if (mode) showMode(mode); draw(); if (Math.abs(b.scrollTop - y) >= 2) b.scrollTop = y;
    const z = parseFloat(getComputedStyle(b).zoom) || 1;
    const pin = () => { const n = sel && s.$(sel); for (let k = 0; n && k < 4; k++) { const d = n.getBoundingClientRect().top - top; if (Math.abs(d) < 2) break; b.scrollTop += d / z; } };
    pin(); setTimeout(pin, 60); queueRender();
  };
  ui.czRedraw = redraw;
  s.on('click', '[data-x="page"]', el => { page = el.dataset.k; pick = ''; draw(); growPart(s.$('#cz')); });
  s.on('click', '[data-x="mode"]', el => { saveProfile({ theme: el.dataset.m }); applyTheme(); buzz(); redraw(el); });
  // Custom starts from whatever is on screen now, then jumps to the pickers.
  s.on('click', '[data-x="custom"]', el => {
    ownColors(styleOf(custom())) ? setPal({ custom: true }) : setCustom({ themeCustom: true }); buzz(); redraw(el);
    const h = s.$('#czAccent'), b = s.$('.sheet-body');
    // After redraw has pinned the tile in place, glide down to the pickers.
    if (h && b) setTimeout(() => b.scrollTo({ top: b.scrollTop + s.$('#czAccent').getBoundingClientRect().top - b.getBoundingClientRect().top - 8, behavior: smoothScroll() }), 90);
  });
  s.on('click', '[data-x="pick"]', el => {
    pick = pick === el.dataset.k ? '' : el.dataset.k; draw();
    const p = pick && s.$('.cz-picker');
    if (p) { p.style.scrollMarginTop = '8px'; p.style.scrollMarginBottom = '12px'; p.scrollIntoView({ block: 'nearest' }); }
  });
  s.on('click', '[data-x="theme"]', el => { const [, acc, dt, lt] = THEMES[el.dataset.k]; setCustom({ accent: acc, darkTone: dt, lightTint: lt, cats: {}, evColors: {}, themeCustom: false }); buzz(); redraw(el); });
  s.on('click', '[data-x="style"]', el => { setCustom({ style: el.dataset.k }); buzz(); redraw(el); });
  s.on('click', '[data-x="set"]', el => { const [, main, second, bg] = PAL[styleOf(custom())].sets[el.dataset.k]; setPal({ main, second, bg, custom: false }); buzz(); redraw(el); });
  s.on('click', '[data-x="main"], [data-x="second"], [data-x="palbg"]', el => { setPal({ [el.dataset.x === 'palbg' ? 'bg' : el.dataset.x]: el.dataset.k }); buzz(); redraw(el); });
  s.on('click', '[data-x="tone"]', el => { const [d, l] = el.dataset.k.split('|'); setCustom({ darkTone: d, lightTint: l }); buzz(); redraw(el); });
  s.on('click', '[data-x="radius"]', el => { setCustom({ radius: el.dataset.k }); redraw(el); });
  s.on('click', '[data-x="size"]', el => { setCustom({ textSize: el.dataset.k }); redraw(el); });
  s.on('click', '[data-sw]', el => {
    const k = el.dataset.sw || undefined, c = custom();
    if (page === 'theme') setCustom({ accent: k || 'purple' });
    else if (pick.startsWith('ev-')) setCustom({ evColors: { ...(c.evColors || {}), [pick.slice(3)]: k } });
    else if (pick.startsWith('cl-')) setCustom({ classColors: { ...(c.classColors || {}), [pick.slice(3)]: k } });
    else if (pick) setCustom({ cats: { ...(c.cats || {}), [pick]: k } });
    buzz(); redraw(el);
  });
  const ownPick = (el, done) => {
    const v = el.value.toLowerCase();
    if (!isHex(v)) return;
    const w = el.dataset.own;
    if (w === 'main' || w === 'second' || w === 'palbg') setPal({ [w === 'palbg' ? 'bg' : w]: v });
    else if (w === 'accent') setCustom({ accent: v });
    else setCustom({ darkTone: 'own', darkBg: v, lightTint: 'own', lightBg: v });
    if (done) { buzz(); redraw(); } else { s.$('#czv').innerHTML = czPreview(); queueRender(); }
  };
  s.$('#cz').addEventListener('input', e => { if (e.target.dataset?.own) ownPick(e.target, false); });
  s.$('#cz').addEventListener('change', e => { if (e.target.dataset?.own) ownPick(e.target, true); });
  s.on('click', '[data-x="reset"]', async () => {
    if (!(await confirmSheet('Reset theme, colors and layout to the original Pulse look?', 'Reset', false))) return;
    saveProfile({ custom: {} }); redraw(); toast('Back to the original look');
  });
  draw();
}
// Rearrange like the iPhone home screen: hold a tile until it lifts, then drag.
// A quick tap calls onTap; a swipe that starts on a tile still scrolls the sheet.
function dragOrder(box, onOrder, onTap) {
  if (!box) return;
  // Once a tile is lifted, the sheet must not scroll under the finger.
  box.addEventListener('touchmove', ev => { if (box.classList.contains('lifting')) ev.preventDefault(); }, { passive: false });
  box.addEventListener('contextmenu', ev => ev.preventDefault());
  box.addEventListener('pointerdown', e => {
    const item = e.target.closest('[data-q]');
    if (!item || item.parentElement !== box || e.button > 0) return;
    const x0 = e.clientX, y0 = e.clientY, start = item.getBoundingClientRect();
    let state = 'press', lastX = x0, lastY = y0;
    const lift = () => { if (state !== 'press') return; state = 'drag'; box.classList.add('lifting'); item.classList.add('dragging'); buzz(); follow(); };
    // A mouse can drag straight away; a finger holds first so swipes still scroll.
    const holdT = e.pointerType === 'mouse' ? null : setTimeout(lift, 260);
    const follow = () => {
      item.style.visibility = 'hidden';
      const under = document.elementFromPoint(lastX, lastY)?.closest('[data-q]');
      item.style.visibility = '';
      if (under && under !== item && under.parentElement === box) {
        const items = [...box.children], from = items.indexOf(item), to = items.indexOf(under);
        box.insertBefore(item, from < to ? under.nextSibling : under);
      }
      item.style.transform = '';
      const r = item.getBoundingClientRect();
      item.style.transform = `translate(${start.left + lastX - x0 - r.left}px, ${start.top + lastY - y0 - r.top}px) scale(1.06)`;
    };
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      lastX = ev.clientX; lastY = ev.clientY;
      const far = Math.hypot(lastX - x0, lastY - y0) > 8;
      if (state === 'press' && far) { if (holdT === null) lift(); else return end(ev, true); }
      if (state === 'drag') { ev.preventDefault(); follow(); }
    };
    const end = (ev, scrolled) => {
      if (ev.pointerId !== e.pointerId) return;
      clearTimeout(holdT);
      removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
      box.classList.remove('lifting'); item.classList.remove('dragging'); item.style.transform = '';
      if (scrolled === true) return;
      if (state === 'drag') onOrder([...box.children].map(x => x.dataset.q));
      else if (ev.type === 'pointerup' && onTap) onTap(item.dataset.q);
      else return;
      ui.czRedraw?.();
    };
    addEventListener('pointermove', move, { passive: false }); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  });
}
// Press and hold the quick buttons on Today to edit them right there.
main.addEventListener('pointerdown', e => {
  const b = NEWLOOK && e.target.closest('.quick button');
  if (!b) return;
  const t = setTimeout(() => { ui.quickHeld = true; buzz(); openCustomize('layout'); }, 550);
  const stop = () => { clearTimeout(t); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop); removeEventListener('pointermove', move); };
  const x0 = e.clientX, y0 = e.clientY, move = ev => { if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) > 10) stop(); };
  addEventListener('pointerup', stop); addEventListener('pointercancel', stop); addEventListener('pointermove', move);
});

// ---------- set-up nudges ----------
const NUDGES = {
  notify: { e: '🔔', t: 'Turn on notifications', b: "Pulse works best with them on: bedtime, meds, game days and wins. Never more than a few a day, and nothing after bedtime.", go: 'Turn on', act: () => turnOnNotify() },
  health: { e: '⌚', t: 'Try connecting Apple Health', b: 'Sleep, recovery and calories burned fill in from your Whoop on their own. Takes about 2 minutes to set up.', go: 'Set it up', act: () => healthSync() },
  cal: { e: '📅', t: 'Try linking your schedule', b: 'Paste your Teamworks or Google calendar link once and practices, lifts and travel show up here. Takes a minute.', go: 'Link it', act: () => openCalLinks() },
  brick: { e: BRICK, t: 'Log Brick time on its own', b: 'An iPhone Shortcut can log every time you brick and unbrick, so you never have to tap. Optional.', go: 'Show me', act: () => openBrickSetup() },
};
const nudgeState = () => { try { return JSON.parse(localStorage.getItem('pulseNudge-' + (DEMO ? DEMO_KEY : 'me')) || '{}'); } catch { return {}; } };
const saveNudge = st => { try { localStorage.setItem('pulseNudge-' + (DEMO ? DEMO_KEY : 'me'), JSON.stringify(st)); } catch {} };
function nudgeNeeded(k) {
  if (k === 'notify') return !ui.notifyOn && notify.supported();
  if (k === 'health') return !profile()?.healthReady;
  if (k === 'cal') return !(profile()?.calLinks || []).length;
  if (k === 'brick') return !profile()?.brickKey && db.list('brick').length >= 2;
  return false;
}
function maybeNudge() {
  if (PV_STYLE !== null) return;
  if (sheets.length || document.querySelector('.tour, .try, .hi, .wrapped, .winscreen, .splash')) return;
  const st = nudgeState();
  st.opens = (st.opens || 0) + 1;
  let pick = null;
  if (nudgeNeeded('notify') && st.opens % 3 === 0) pick = 'notify';
  else if (Date.now() - (st.lastSetup || 0) > 14 * 864e5) {
    pick = ['health', 'cal'].filter(k => nudgeNeeded(k) && !st['never_' + k]).sort((a, b) => (st['at_' + a] || 0) - (st['at_' + b] || 0))[0] || null;
    if (pick) st.lastSetup = Date.now();
  }
  if (pick) st['at_' + pick] = Date.now();
  saveNudge(st);
  if (pick) showNudge(pick);
}
function showNudge(k) {
  const n = NUDGES[k];
  const s = openSheet({
    title: '',
    body: `<div class="nudge"><div class="nudge-e">${n.e}</div><h3>${n.t}</h3><p class="muted">${n.b}</p></div>`,
    footer: `<div class="nudge-btns"><button class="btn primary full" data-x="go">${n.go}</button>
      <button class="btn ghost full" data-x="later">Not now</button>${k === 'notify' ? '' : `<button class="link muted small" data-x="never">Don't show again</button>`}</div>`,
  });
  s.on('click', '[data-x="go"]', () => { s.close(); n.act(); });
  s.on('click', '[data-x="later"]', () => s.close());
  s.on('click', '[data-x="never"]', () => { const st = nudgeState(); st['never_' + k] = true; saveNudge(st); s.close(); });
}

// A short personal hello each time the app opens.
// A different welcome-back line each launch: usually something real from her logs,
// sometimes a plain line for the time of day. Never the same one twice in a row.
function welcomeLine({ n, preps, todayCal }) {
  const t = dateStr(), y = addDays(t, -1), day = db.get('days', t) || {}, yd = db.get('days', y) || {}, g = goals(), h = new Date().getHours(), dow = parseDate(t).getDay();
  const yEnts = dayEntries(y), yEat = sumMacros(yEnts.map(e => e.macros)), ng = nextGame(addDays(t, 1));
  const ngDays = ng ? Math.round((parseDate(ng.date) - parseDate(t)) / 864e5) : 99;
  const wk = Array.from({ length: 7 }, (_, i) => addDays(t, -i - 1));
  const wkTot = wk.map(d => { const e = dayEntries(d); return e.length ? sumMacros(e.map(x => x.macros)) : null; }).filter(Boolean);
  const pDays = wkTot.filter(x => x.p >= g.p * 0.95).length;
  const sleeps = wk.map(d => db.get('days', d)?.sleepMin).filter(x => x != null);
  const evs = eventsOn(t).filter(e => !e.game && e.start && e.start >= timeStr());
  const due = todosDue(t).filter(x => !x.done).length, rec = GAMES.filter(x => x.result);
  const wins = rec.filter(x => x.result.startsWith('W')).length;
  const cnt = new Map(); wk.forEach(d => dayEntries(d).forEach(e => { if (e.kind !== 'quick') cnt.set(e.name, (cnt.get(e.name) || 0) + 1); }));
  const fav = [...cnt.entries()].sort((a2, b2) => b2[1] - a2[1])[0];
  const bm = brickOn(y), journ = wk.filter(d => db.get('days', d)?.notes).length, train = wk.reduce((x, d) => x + actsOf(db.get('days', d)).filter(a2 => a2 !== 'rest').length, 0);
  const tonight = h >= 12 ? bedPlan(t) : null;
  const real = [
    n >= 2 && `🔥 ${n} days logged in a row`,
    n >= 7 && n % 7 === 0 && `🔥 ${n / 7} straight weeks of logging`,
    preps >= 1 && `🥡 ${fmt(preps)} meal-prep container${preps === 1 ? '' : 's'} ready`,
    todayCal && `${fmt(todayCal)} cal logged so far today`,
    day.sleepMin && `😴 Last night: ${fmtSleep(day.sleepMin)}`,
    day.sleepMin && sleeps.length >= 3 && day.sleepMin > Math.max(...sleeps) && '😴 Best sleep in a week last night',
    day.recovery != null && `💚 ${fmt(day.recovery)}% recovery today`,
    day.recovery >= 80 && '💚 Recovery is in the green today',
    ngDays <= 6 && `🏀 Next game: ${ngDays === 1 ? 'tomorrow' : parseDate(ng.date).toLocaleDateString('en-US', { weekday: 'long' })} ${vsAt(ng)} ${esc(ng.opp)}`,
    ngDays >= 2 && ngDays <= 6 && `🏀 ${ngDays} days until ${esc(ng.opp)}`,
    yEnts.length && yEat.p >= g.p && '✓ Hit your protein goal yesterday',
    yEnts.length && yEat.cal >= g.cal * 0.9 && '✓ Fueled well yesterday',
    (yd.water || 0) >= g.water && '💧 Hit your water goal yesterday',
    pDays >= 4 && `Protein goal ${pDays} of the last 7 days`,
    sleeps.length >= 4 && `😴 ${fmtSleep(sleeps.reduce((x, v) => x + v, 0) / sleeps.length)} a night this past week`,
    evs[0] && `First up: ${esc(evs[0].title)} at ${fmtTime(evs[0].start)}`,
    due && `${due} thing${due === 1 ? '' : 's'} due today`,
    rec.length >= 2 && wins && `🏀 Pilots are ${wins}-${rec.length - wins} so far`,
    fav && fav[1] >= 3 && `Most logged this week: ${esc(fav[0])}`,
    bm >= 60 && `Phone bricked ${dur(bm)} yesterday`,
    journ >= 3 && `📓 Journaled ${journ} days this week`,
    train >= 4 && `💪 ${train} sessions in the last 7 days`,
    tonight && `🌙 Bed by ${fmtTime(tonight.bed)} tonight`,
    (day.water || 0) > 0 && `💧 ${fmt(day.water)} oz so far today`,
  ];
  const plain = h < 5 ? ['Late one. Sleep soon', 'Up late?', 'Get some rest soon', 'Night owl mode', 'Bed is calling']
    : h < 12 ? ['Have a good day', 'Water first', 'Morning', 'Good morning', 'Breakfast counts', 'New day', 'Hope you slept well', 'Start with something good', 'Let\'s have a day', 'Rise and fuel']
    : h < 17 ? ['Hope the day is going well', "Don't skip lunch", 'Afternoon check-in', 'Halfway through the day', 'Snack break?', 'Refill that water', 'Keep it going', 'Good to see you']
    : ['Hope today went well', 'Wind down when you can', 'Evening check-in', 'Almost done for today', 'Dinner counts', 'Proud of today?', 'Easy night ahead', 'Rest up'];
  const special = [dow === 1 && 'New week', dow === 5 && 'Made it to Friday', dow === 0 && 'Meal prep day?', dow === 6 && 'Weekend', dow === 0 && 'Sunday reset'];
  const facts = real.filter(Boolean), extra = special.filter(Boolean);
  // Mostly something real from her logs, sometimes a plain line, never one she just saw.
  return facts.length && Math.random() < 0.7 ? rotate('hello-real', facts) : rotate('hello-plain', [...plain, ...extra]);
}
function splash(first) {
  const name = (profile()?.name || '').trim().split(/\s+/)[0];
  const t = dateStr(), n = streak(), preps = activePreps().reduce((s, p) => s + p.left, 0);
  const todayCal = sumMacros(dayEntries(t).map(e => e.macros)).cal;
  const now = timeStr(), num = profile()?.number, gm = gameOn(t)?.result ? null : gameOn(t);
  const note = first ? 'Tap ＋ to log your first meal'
    : now === '11:11' ? '🌠 11:11'
    : recentWin(t) ? `🏆 Congrats on the win ${vsAt(recentWin(t))} ${esc(recentWin(t).opp)}!`
    : gm ? `🏀 Game day ${vsAt(gm)} ${esc(gm.opp)} · ${gameTime(gm)}`
    : welcomeLine({ n, preps, todayCal });
  const el = document.createElement('div');
  el.className = 'splash court';
  // Her greeting and the note are the focus; the court draws in at real proportions (6 units a foot on a 50 ft wide court) and her number sits faint behind them.
  el.innerHTML = `<div class="cs-stage" aria-hidden="true">
    <svg class="cs-court" viewBox="0 0 300 620" preserveAspectRatio="xMidYMid slice"><circle cx="150" cy="190" r="36"/><line class="l2" x1="-200" y1="190" x2="500" y2="190"/><path class="l3" d="M114 600 V461 H186 V600 M114 461 A36 36 0 0 1 186 461"/><path class="l4" d="M-20 575 H320 M20 575 V515 A133 133 0 0 1 280 515 V575"/></svg>
    <svg class="cs-pulse" viewBox="0 0 300 620" preserveAspectRatio="xMidYMid slice"><circle class="cp-ring" cx="150" cy="190" r="36"/><path class="cp-beat" d="M-10 190 H112 l7 -22 l9 54 l9 -74 l9 46 l4 -4 H310"/></svg></div>
    <div class="cs-mid">${num ? `<div class="cs-num" aria-hidden="true">${esc(num)}</div>` : ''}
    <h1 class="cs-rise" style="animation-delay:.6s">${first ? 'Welcome' : 'Welcome back'}${name ? `, ${esc(name)}` : ''}</h1>
    <p class="cs-rise" style="animation-delay:.68s">${greeting()} · ${parseDate(t).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
    <div class="cs-note cs-rise" style="animation-delay:.76s">${note}</div></div>`;
  document.body.appendChild(el);
  const done = () => { if (el.classList.contains('out')) return; el.classList.add('out'); setTimeout(() => el.remove(), 450); growIn(main); };
  el.addEventListener('click', done);
  // Same length as before: 1.7 s (2.4 s the very first time); a tap skips straight into the app.
  const ms = first ? 2400 : 1700;
  setTimeout(done, ms);
  let due = false;
  try { due = first || tourDue(); } catch {}
  if (due) { markSeen(); const go = () => document.querySelector('.wrapped, .winscreen') ? setTimeout(go, 1000) : startTour(); setTimeout(go, ms + 500); }
}

// ---------- pull to refresh ----------
// Pull down from the top of any screen. The page follows her finger with a little give, a ring
// fills in her theme color and the Pulse heartbeat draws in. Past the line it clicks, and letting
// go refreshes in place (scores, the schedule, calendars, Brick, sync) while the heartbeat beats,
// then a check, and the page settles back. Only a new version of the app reloads the page.
let ptrRun = null;
(() => {
  const LINE = 68, MAX = 118;
  let y0 = null, x0 = 0, dy = 0, busy = false, armed = false, decided = false;
  const ptr = document.createElement('div');
  ptr.className = 'ptr';
  ptr.setAttribute('aria-hidden', 'true');
  ptr.innerHTML = `<svg viewBox="0 0 40 40"><g transform="rotate(-90 20 20)"><circle class="ptr-track" cx="20" cy="20" r="16"/><circle class="ptr-ring" cx="20" cy="20" r="16" pathLength="100"/></g>
    <path class="ptr-beat" pathLength="100" d="M9 20.5h5.2l2.3-5.5 3.7 11 2.8-8 1.7 2.5H31"/><path class="ptr-check" pathLength="100" d="M13.6 20.6l4.3 4.3 8.6-8.9"/></svg>`;
  document.body.appendChild(ptr);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const blocked = () => busy || sheets.length || FLIP || document.querySelector('.tour, .hi, .wrapped, .winscreen, .splash, .ob, .tab-menu, .log-menu');
  const give = d => MAX * (1 - Math.exp(-d / (MAX * 1.25)));
  const place = (y, p, content = true) => {
    const k = Math.min(1, p), st = ptr.style;
    st.setProperty('--y', y.toFixed(1) + 'px'); st.setProperty('--s', (.55 + .45 * k).toFixed(3)); st.setProperty('--o', Math.min(1, k * 2).toFixed(3));
    st.setProperty('--off', (100 - 100 * k).toFixed(1)); st.setProperty('--bo', (.35 + .65 * k).toFixed(3));
    if (content && !calmMotion()) main.style.transform = y > .5 ? `translate3d(0, ${(y * .42).toFixed(1)}px, 0)` : '';
  };
  const settle = () => {
    ptr.classList.remove('pulling');
    main.style.transition = 'transform .5s cubic-bezier(.2,.9,.25,1)';
    place(0, 0);
    setTimeout(() => { main.style.transition = ''; if (!busy) ptr.classList.remove('ready', 'go', 'done'); }, 520);
  };
  // A newer copy of the app is on the server: the page itself has to reload to get it.
  const newer = async () => {
    try {
      const cur = document.querySelector('script[type=module]')?.src.match(/[?&]v=(\d+)/)?.[1];
      if (!cur) return true;
      const html = await (await fetch(location.pathname + '?fresh=' + Date.now(), { cache: 'no-store' })).text();
      const v = html.match(/js\/app\.js\?v=(\d+)/)?.[1];
      return !!v && v !== cur;
    } catch { return false; }
  };
  // The new version is downloaded whole first, so the reload opens it.
  const getNew = () => new Promise(res => {
    const c = navigator.serviceWorker?.controller, ch = new MessageChannel();
    if (!c) return res(true);
    ch.port1.onmessage = e => res(e.data !== 'no');
    setTimeout(() => res(false), 12000);
    c.postMessage('update', [ch.port2]);
  });
  async function refresh() {
    if (busy) return;
    busy = true;
    ptr.classList.remove('pulling', 'done');
    ptr.classList.add('ready', 'go');
    main.style.transition = 'transform .35s cubic-bezier(.2,.9,.25,1)';
    place(LINE * .82, 1);
    buzz();
    const t0 = Date.now(), update = newer();
    // Whatever is back within a second shows now; anything slower redraws the screen when it lands.
    const jobs = Promise.all([refreshResults(), refreshSchedule(), syncCals(true), pullBrick(), sync.enabled && sync.currentUser() ? sync.syncNow() : null].map(p => Promise.resolve(p).catch(() => {})));
    jobs.then(() => queueRender());
    await Promise.race([jobs, wait(1000)]);
    const reload = await Promise.race([update, wait(250).then(() => false)]) && await getNew();
    await wait(Math.max(0, 600 - (Date.now() - t0))); // one beat, even when it's quick
    ptr.classList.add('done');
    if (reload) {
      try { sessionStorage.setItem('pulseQuiet', '1'); sessionStorage.setItem('pulsePtr', '1'); } catch {}
      await wait(380);
      return location.reload();
    }
    render();
    await wait(320);
    busy = false;
    settle();
    setTimeout(() => growIn(main), 120);
  }
  ptrRun = () => { window.scrollTo({ top: 0 }); refresh(); };
  addEventListener('touchstart', e => {
    if (busy || e.touches.length > 1) { y0 = null; return; }
    y0 = scrollY <= 0 && !blocked() ? e.touches[0].clientY : null;
    x0 = e.touches[0].clientX; dy = 0; armed = false; decided = false;
  }, { passive: true });
  addEventListener('touchmove', e => {
    if (y0 == null) return;
    const t = e.touches[0], d = t.clientY - y0, dx = Math.abs(t.clientX - x0);
    // A sideways swipe is a tab change, not a pull.
    if (!decided && (dx > 10 || Math.abs(d) > 10)) { decided = true; if (dx > Math.abs(d) || d < 0) { y0 = null; return; } }
    if (scrollY > 0) { y0 = null; settle(); return; }
    dy = Math.max(0, d);
    if (!decided) return;
    ptr.classList.add('pulling');
    main.style.transition = '';
    const y = give(dy);
    place(y, y / LINE);
    if (!armed && y >= LINE) { armed = true; ptr.classList.add('ready'); buzz(); }
    else if (armed && y < LINE - 8) { armed = false; ptr.classList.remove('ready'); }
  }, { passive: true });
  const end = () => {
    if (y0 == null) return;
    y0 = null;
    if (armed) refresh(); else if (dy > 0) settle();
  };
  addEventListener('touchend', end);
  addEventListener('touchcancel', () => { if (y0 != null) { y0 = null; settle(); } });
  // Coming back from a reload for a new version: the check is already there, then it tucks away.
  try {
    if (sessionStorage.getItem('pulsePtr')) {
      sessionStorage.removeItem('pulsePtr');
      ptr.classList.add('pulling', 'ready', 'go', 'done');
      place(LINE * .82, 1, false);
      setTimeout(() => { ptr.classList.remove('pulling'); place(0, 0, false); setTimeout(() => ptr.classList.remove('ready', 'go', 'done'), 520); }, 650);
    }
  } catch {}
})();

// ---------- boot ----------
db.onChange(kind => {
  if (kind === 'settings') applyTheme();
  // Don't yank focus away while she's tabbing through the goal fields.
  if (kind === 'settings' && ui.tab === 'me' && main.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return sync.schedule();
  queueRender();
  sync.schedule();
  if (kind !== 'entries') scheduleNotify();
});
sync.onStatus(() => { if (ui.tab === 'me') queueRender(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && appEl.classList.contains('ready')) { syncCals(); pullBrick(); }
  if (document.visibilityState !== 'visible') return;
  const t = dateStr();
  if (t !== lastToday) { if (ui.date === lastToday) ui.date = t; lastToday = t; queueRender(); }
  offerPaste();
  notify.clearStale(handledNotes());
  scheduleNotify();
  wishCheck();
  refreshResults();
  sync.schedule(100);
});
window.addEventListener('online', () => sync.schedule(100));

async function boot() {
  // Right after an update the phone can briefly mix new and old files. If the
  // storage file is the old one, fetch fresh copies once and start again.
  if (!db.KINDS.includes('brick')) {
    try {
      if (!sessionStorage.getItem('pulseFix')) {
        sessionStorage.setItem('pulseFix', '1');
        await Promise.all(['js/db.js', 'js/util.js', 'js/games.js', 'js/lookup.js', 'js/demo.js', 'styles.css', 'index.html'].map(f => fetch(f, { cache: 'reload' }).catch(() => {})));
        return location.reload();
      }
    } catch {}
  }
  // Keeps a copy of the app on the phone, so it opens right away and works offline.
  if ('serviceWorker' in navigator) navigator.serviceWorker.register(DEV ? 'sw-dev.js' : 'sw.js').catch(() => {});
  try {
    if (DEMO) {
      // Fresh sample data each day so "today" always looks lived-in.
      const day = localStorage.getItem('pulseDemoDay-' + DEMO_KEY);
      if (day !== dateStr()) await new Promise(r => { const q = indexedDB.deleteDatabase('pulse-' + DEMO_KEY); q.onsuccess = q.onerror = q.onblocked = r; });
      await db.init(DEMO_KEY);
      if (!profile()) { await (await import('./demo.js')).seedDemo(); localStorage.setItem('pulseDemoDay-' + DEMO_KEY, dateStr()); }
    } else if (NEW) {
      await new Promise(r => { const q = indexedDB.deleteDatabase('pulse-new'); q.onsuccess = q.onerror = q.onblocked = r; });
      await db.init('new');
      document.body.classList.add('is-new');
      document.body.insertAdjacentHTML('beforeend', '<button class="demo-tag new" onclick="location.reload()">First-time test ↻</button>');
    } else if (sync.enabled) {
      const user = await sync.getUser(askNewPassword);
      if (!user) return showAuth();
      await db.init(user.id);
      sync.schedule(50);
    } else {
      await db.init('local');
    }
    applyTheme();
    applyOwner();
    if (needsSetup()) showWelcome(); else startApp();
  } catch (e) {
    console.error(e);
    fullscreen(`<div class="welcome"><h1>Hmm…</h1><p class="muted">Pulse couldn't start: ${esc(e.message)}</p><button class="btn primary" onclick="location.reload()">Try again</button></div>`);
  }
}
boot();
