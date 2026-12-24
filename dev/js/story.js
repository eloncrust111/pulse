// "Watch your week": a tap-through story that's put together fresh every week.
// playStory(D, o) picks the slides from her data (D), gives each one words, colors and a scene
// from scenes.js, and plays them. The week's number decides which versions show up, so two weeks
// in a row never get the same intro, colors, drawings or transition.
import { SCENES, clamp, warm, clearSprites } from './scenes.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
const fmt = v => Math.round(v).toLocaleString('en-US');
const hm = m => { m = Math.round(m); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
const s1 = (n, w, p) => `${n} ${n === 1 ? w : p || w + 's'}`;
const hash = s => [...s].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
const seeded = a => () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// Three sets of colors per slide: [background, bright, second].
const TONES = {
  intro: [['#5a45d6', '#ffd15c', '#8f7df5'], ['#a83417', '#ffd98a', '#dc6238'], ['#12468f', '#8fe6ff', '#3a78cf']],
  sleep: [['#2b2f7a', '#ffe08a', '#6a73dd'], ['#1b2a5c', '#ffd0a8', '#4c69c0'], ['#3b1f66', '#ffe08a', '#7f55c4']],
  bed: [['#3b1f66', '#ffc46b', '#7f55c4'], ['#23315f', '#9fe8ff', '#4c69c0'], ['#2b2f7a', '#ffb3c7', '#6a73dd']],
  protein: [['#6d2852', '#ffb86b', '#b8518c'], ['#4a2a7a', '#ffd15c', '#8a63d6'], ['#7a1f33', '#ffc98a', '#c04c66']],
  food: [['#3f5a1f', '#ffd15c', '#7ba23f'], ['#7a2d1a', '#ffd08a', '#c0603a'], ['#6b4208', '#ffe08a', '#b0761c']],
  fresh: [['#145c52', '#ffd15c', '#2a9583'], ['#5b2b73', '#ffc2e2', '#9654b8'], ['#3f5a1f', '#fff0a3', '#7ba23f']],
  water: [['#0e5a6e', '#8cecff', '#2490ab'], ['#0b4a8a', '#a4e8ff', '#2b78c4'], ['#145c52', '#a6f7e0', '#2a9583']],
  game: [['#9c4214', '#ffd15c', '#cf6a2c'], ['#2c2f6b', '#ffb454', '#565cc0'], ['#4a1f6e', '#ffc65c', '#8048b0']],
  train: [['#8c2a2a', '#ffd08a', '#c25048'], ['#1f4a5c', '#ffc46b', '#3c7f99'], ['#4d2a80', '#ffd15c', '#8459c6']],
  rec: [['#1d6247', '#9dffc4', '#2f9169'], ['#12506b', '#8dffd9', '#2684a8'], ['#4a5512', '#eaff8a', '#7f9026']],
  todos: [['#383d52', '#ffd15c', '#646c8f'], ['#25476b', '#ffcf9a', '#4478a8'], ['#5a3422', '#ffe08a', '#94603f']],
  brick: [['#3a2420', '#ffb08a', '#b4543a'], ['#2a2930', '#c9b8ff', '#74708a'], ['#4a2418', '#ffd08a', '#c0603a']],
  logged: [['#5a45d6', '#ffb454', '#f0633c'], ['#4d1c1c', '#ffc65c', '#e4532c'], ['#2a1f55', '#ffa05c', '#d64a6a']],
  journal: [['#6b4a12', '#ffd98a', '#a87a2a'], ['#25476b', '#ffc2a8', '#4478a8'], ['#5b2b4c', '#ffd15c', '#9a5284']],
  caf: [['#4a4a0c', '#fff04d', '#8a8a1c'], ['#17313f', '#6df2ff', '#2f6680'], ['#4a1a5c', '#ffe14d', '#8638a4']],
  better: [['#1d6247', '#c4ffb0', '#2f9169'], ['#23465c', '#a8f0ff', '#3d7895'], ['#4b3a7a', '#c9ffd9', '#7d68ba']],
  versus: [['#1f1d2b', '#ffb454', '#625c84'], ['#5b1f3c', '#ffd15c', '#9c4a72'], ['#123f3a', '#ffe08a', '#33776e']],
  best: [['#17131f', '#ffd15c', '#4d3f70'], ['#3a1246', '#ffc2f0', '#7a3390'], ['#0f2f4a', '#ffe08a', '#2c6590']],
  sums: [['#7a4a0c', '#ffe9a8', '#b87a28'], ['#0f5a4a', '#ffd98a', '#2a9079'], ['#6a2060', '#ffd15c', '#a84a9a']],
  bits: [['#2f2a63', '#ffd15c', '#7466e0'], ['#0f4a55', '#ffc98a', '#22889a'], ['#5a2340', '#ffe08a', '#b04c80']],
  final: [['#17161d', '#b3a6ff', '#4a3fa0'], ['#1c1410', '#ffc46b', '#8a4a24'], ['#0d1c22', '#7ff0dc', '#1d6a70']],
};

// ---------- picking the week's slides ----------
export function buildSlides(D, n) {
  const { w, lw, days, goals } = D, rnd = seeded(n * 7919 + 17);
  const vary = (list, salt = 0) => { const l = list.filter(Boolean); return l[(n + salt) % l.length]; };
  const vs = (now, was, f = fmt, unit = '') => { if (now == null || was == null) return ''; const d = now - was; return Math.abs(d) < .5 ? 'Same as last week' : `${f(Math.abs(d))}${unit} ${d > 0 ? 'more' : 'less'} than last week`; };
  const nights = days.map(d => ({ ...d, l: d.nl, l2: d.nl2 }));
  const pool = [], bits = [];
  const add = (id, score, x) => pool.push({ id, score, ...x });
  const top = (k, src = days) => src.reduce((b, d, i) => d[k] != null && (b < 0 || d[k] > src[b][k]) ? i : b, -1);

  if (w.sleepN >= 2) {
    const b = top('sleep'), tot = days.reduce((a, d) => a + (d.sleep || 0), 0), hit = days.filter(d => d.sleep >= goals.sleep - 10).length;
    add('sleep', 90, { k: vary(['How you slept', 'Lights out', 'Your nights', 'Rest']), big: hm(w.sleep), roll: true, sub: 'average a night',
      foot: vary([`Best night: <b>${hm(days[b].sleep)}</b> on ${days[b].night}`, `<b>${hm(tot)}</b> of sleep in total`, hit ? `Sleep goal hit <b>${s1(hit, 'night')}</b>` : `Best night: <b>${hm(days[b].sleep)}</b> on ${days[b].night}`], 1) + (lw.sleepN >= 2 ? `<br>${vs(w.sleep, lw.sleep, v => `${Math.round(v)} min`)}` : ''),
      scene: vary(['skyline', 'sheep', 'moons']), days: nights, d: { goal: goals.sleep, best: b }, bub: [hm(w.sleep).replace(/ 0?/, ' '), 'sleep a night'] });
  }
  if (w.foodDays >= 2) {
    const g = days.reduce((a, d) => a + (d.p || 0), 0), pct = w.protein / w.foodDays;
    add('protein', 70 + (pct >= .8 ? 8 : 0), { k: vary(['Protein', 'Heavy lifting', 'Protein check']), big: vary([`${w.protein}/${w.foodDays}`, `${fmt(g)}g`]), roll: true, sub: vary(['days you hit your protein goal', 'of protein this week']),
      foot: [vary([`<b>${fmt(g)} g</b> this week`, `Goal hit <b>${w.protein} of ${w.foodDays}</b> days`]), lw.foodDays >= 2 ? (w.protein === lw.protein ? 'Same number of goal days as last week' : `${s1(Math.abs(w.protein - lw.protein), 'goal day')} ${w.protein > lw.protein ? 'more' : 'fewer'} than last week`) : ''].filter(Boolean).join('<br>'),
      scene: w.protein >= 3 ? vary(['barbell', 'blocks'], 1) : 'blocks', d: { hits: Math.min(7, w.protein), goal: goals.p }, bub: [`${w.protein}/${w.foodDays}`, 'protein days'] });
  }
  if (D.eaten.length >= 5 && D.foods.length) {
    const f = D.foods[0], three = D.foods.length >= 3, sc = vary([three && 'podium', 'pile', three && 'orbit']);
    add('food', 65, sc === 'pile'
      ? { k: vary(['Everything you ate', 'The whole week on one plate']), big: String(D.eaten.length), roll: true, sub: 'things on the menu', foot: `Most of all: <b>${esc(f.name)}</b>, ${f.n}×`, scene: sc, d: { items: D.eaten } }
      : { k: vary(['On repeat', 'Your go-to', 'Can\'t stop, won\'t stop']), big: esc(f.name), long: true, sub: `<b>${f.n}×</b> this week`, foot: three ? `Then ${esc(D.foods[1].name)} and ${esc(D.foods[2].name)}` : '', scene: sc, d: { top: D.foods } });
  }
  if (D.newFoods.length) { const f = D.newFoods[0], m = D.newFoods.length - 1; add('fresh', 44, { k: vary(['First time trying', 'New on your plate', 'Something new']), big: esc(f.name), long: true, sub: m ? `plus ${m} other new food${m === 1 ? '' : 's'}` : 'never logged before this week', scene: 'cloche', d: { item: f }, bub: [String(m + 1), m ? 'new foods' : 'new food'] }); }
  if (w.waterOz >= 100) add('water', 45 + (w.water >= 5 ? 14 : 0), { k: vary(['Water', 'Hydration', 'Bottoms up']), big: fmt(w.waterOz), roll: true, sub: 'ounces this week', foot: [`Goal hit <b>${w.water} of 7</b> days`, w.waterOz >= 192 ? `That's about ${fmt(w.waterOz / 128)} gallons` : ''].filter(Boolean).join('<br>'), scene: vary(['fill', 'glasses']), d: { goal: goals.water, pct: clamp(w.waterOz / (goals.water * 7)) }, bub: [fmt(w.waterOz), 'oz of water'] });
  if (D.game) {
    const g = D.game, sc = vary(['shot', 'board'], 1), wh = `${g.home ? 'vs' : 'at'} ${esc(g.opp)}`, place = [g.day, g.venue].filter(Boolean).map(esc).join(' · ') + (D.gamesN > 1 ? `<br>${D.gamesN} games this week` : '');
    add('game', 200, sc === 'board' ? { k: wh, big: g.win ? vary(['Dub', 'Pilots win', 'That\'s a W']) : 'Tough one', sub: g.win ? `by ${g.us - g.them}` : 'On to the next', foot: place, scene: sc, d: { ...g } }
      : { k: g.win ? `Pilots win ${wh}` : wh, big: `${g.us}–${g.them}`, roll: true, sub: g.win ? `Won by ${g.us - g.them}` : 'On to the next one', foot: place, scene: sc, d: { ...g } });
  }
  if (D.acts.length >= 2) {
    const by = {}; D.acts.forEach(a => { by[a.label] = (by[a.label] || 0) + 1; });
    add('train', 55 + Math.min(12, w.train), { k: vary(['The grind', 'Work put in', 'On the court']), big: String(w.train), roll: true, sub: 'training sessions', foot: Object.entries(by).sort((a, b) => b[1] - a[1]).map(([l, c]) => `<b>${c}</b> ${esc(l.toLowerCase())}${c > 1 && !/s$/.test(l) ? 's' : ''}`).join(' · ') + (lw.train ? `<br>${vs(w.train, lw.train)}` : ''), scene: vary(['chart', 'bounce']), d: { list: D.acts.map(a => a.day) }, bub: [String(w.train), 'sessions'] });
  } else if (D.acts.length) bits.push(['1', D.acts[0].label.toLowerCase()]);
  { const b = top('rec'); if (b >= 0 && w.rec != null) { const sc = vary(['heart', 'battery']); add('rec', 50 + (days[b].rec >= 85 ? 10 : 0), { k: vary(['Recovery', 'Fully charged', 'Peak recovery']), big: days[b].full, sub: 'was your best morning', foot: `<b>${Math.round(w.rec)}%</b> average${lw.rec != null ? `<br>${vs(w.rec, lw.rec, fmt, ' points')}` : ''}`, scene: sc, d: { pct: Math.round(days[b].rec), best: b }, bub: [Math.round(days[b].rec) + '%', 'best recovery'] }); } }
  if (D.todos.length >= 2) {
    const c = D.todos.length, sc = vary(['toss', 'stickies']), cls = {}; D.todos.forEach(x => { if (x.cls) cls[x.cls] = (cls[x.cls] || 0) + 1; }); const tc = Object.entries(cls).sort((a, b) => b[1] - a[1])[0];
    add('todos', 62 + Math.min(14, c * 2), { k: vary(['Off the list', 'Got it done', 'Handled']), big: String(c), roll: true, sub: 'to-dos done', foot: (sc === 'toss' ? D.todos.slice(0, 3).map(x => `<s>${esc(x.title)}</s>`).join('<br>') + (c > 3 ? `<br>and ${c - 3} more` : '') : tc && tc[1] > 1 ? `<b>${tc[1]}</b> of them for ${esc(tc[0])}` : ''), scene: sc, d: { count: c, titles: D.todos.map(x => x.title), n }, bub: [String(c), 'to-dos done'] });
  } else if (D.todos.length) bits.push(['1', 'to-do done']);
  if (w.brick >= 60) add('brick', 47 + (w.brick >= 600 ? 14 : 0), { k: vary(['Phone? What phone?', 'Bricked', 'Off the grid']), big: hm(w.brick), roll: true, sub: 'with your phone bricked', foot: lw.brick ? vs(w.brick / 60, lw.brick / 60, v => v.toFixed(1), ' hours') : '', scene: 'wall', bub: [hm(w.brick).replace(/ 0?/, ' '), 'phone-free'] });
  if (w.logged >= 5) add('logged', 38 + (w.logged === 7 ? 18 : 0), { k: vary(['Showed up', 'Consistency', 'On fire']), big: `${w.logged}/7`, roll: true, sub: 'days logged', foot: D.streak >= 7 ? `<b>${D.streak}</b> days in a row and counting` : '', scene: 'tiles', d: { count: w.logged }, bub: [`${w.logged}/7`, 'days logged'] });
  if (w.bedN >= 4) add('bed', 38 + (w.nearBed >= w.bedN - 1 ? 14 : 0), { k: vary(['Bedtime', 'On schedule', 'Lights out']), big: `${w.nearBed}/${w.bedN}`, roll: true, sub: 'nights close to your planned bedtime', scene: 'clock', days: nights, d: { plan: D.bedPlan }, bub: [`${w.nearBed}/${w.bedN}`, 'bedtimes hit'] });
  if (w.journal >= 2) add('journal', 36, { k: vary(['Dear diary', 'You wrote it down', 'Journal']), big: String(w.journal), roll: true, sub: 'days in your journal', foot: D.words >= 20 ? `About <b>${fmt(D.words)}</b> words` : '', scene: 'pen', d: { count: w.journal }, bub: [String(w.journal), 'journal days'] });
  else if (w.journal) bits.push(['1', 'journal entry']);
  if (w.caf > 0) add('caf', 25, { k: vary(['Caffeine', 'Powered by', 'The buzz']), big: `${fmt(w.caf)}mg`, roll: true, sub: 'of caffeine this week', foot: lw.caf ? vs(w.caf, lw.caf, fmt, ' mg') : '', scene: 'bolt', bub: [fmt(w.caf), 'mg caffeine'] });
  if (w.pain != null && lw.pain != null && lw.pain - w.pain >= 1) add('better', 66, { k: vary(['On the mend', 'Feeling better']), big: w.pain.toFixed(1), roll: true, sub: `average pain, down from ${lw.pain.toFixed(1)}`, scene: 'calm', d: { now: w.pain.toFixed(1), was: lw.pain.toFixed(1) } });

  // Her best all-around day.
  const pts = days.map(d => (d.sleep >= goals.sleep - 10 ? 1 : 0) + (d.p >= goals.p * .95 ? 1 : 0) + (d.water >= goals.water ? 1 : 0) + (d.rec >= 67 ? 1 : 0) + (d.rec || 0) / 200 + (d.acts ? .4 : 0) + (d.won ? 1 : 0));
  const bi = pts.indexOf(Math.max(...pts)), bd = days[bi];
  if (pts[bi] >= 2) add('best', 72, { k: vary(['Player of the week', 'Your best day', 'Star of the week']), big: bd.full, foot: [bd.won && `Beat ${esc(D.game?.opp || '')}`, bd.sleep && `<b>${hm(bd.sleep)}</b> sleep`, bd.p && `<b>${fmt(bd.p)} g</b> protein`, bd.rec && `<b>${Math.round(bd.rec)}%</b> recovery`, bd.water >= goals.water && 'Water goal hit'].filter(Boolean).slice(0, 4).map(x => `<span class="st-pill">${x}</span>`).join(''), scene: 'spotlight', d: { best: bi } });

  // This week against last week.
  if (lw.foodDays >= 3 || lw.sleepN >= 3) {
    const r = (l, a, b, f = fmt) => a == null || b == null || (!a && !b) ? null : { l, a, b, at: f(a), bt: f(b) }, h = m => (m / 60).toFixed(1) + 'h';
    const rows = [w.sleepN >= 2 && lw.sleepN >= 2 && r('Sleep a night', +(lw.sleep / 60).toFixed(1) * 60, +(w.sleep / 60).toFixed(1) * 60, h), r('Protein days', lw.protein, w.protein), r('Water days', lw.water, w.water), r('Recovery', lw.rec && Math.round(lw.rec), w.rec && Math.round(w.rec), v => v + '%'), r('Sessions', lw.train, w.train), r('Days logged', lw.logged, w.logged)].filter(Boolean);
    const a = rows.filter(x => x.b > x.a).length, b = rows.filter(x => x.b < x.a).length;
    if (rows.length >= 3) add('versus', 58, { k: vary(['This week vs last week', 'Head to head', 'You vs last week\'s you']), big: `${a}–${b}`, roll: true, sub: a > b ? vary(['This week took it', 'New high score']) : a === b ? 'Dead even' : 'Last week took it. Rematch starts now', scene: 'versus', d: { rows, won: a > b } });
  }
  // One of her totals, turned into something you can picture.
  {
    const g = days.reduce((a, d) => a + (d.p || 0), 0), sl = days.reduce((a, d) => a + (d.sleep || 0), 0), act = days.reduce((a, d) => a + (d.active || 0), 0);
    const o = [g > 200 && [Math.round(g / 6.3), '🥚', 'eggs', `That's how many it takes to match your <b>${fmt(g)} g</b> of protein`], sl > 1200 && [Math.round(sl / 40), '🏀', 'full games', `Played back to back, that's your <b>${hm(sl)}</b> of sleep`], act > 1500 && [Math.round(act / 100), '👟', 'miles', `About how far you'd have to jog to burn your <b>${fmt(act)}</b> active calories`], w.waterOz > 200 && [Math.round(w.waterOz / 16.9), '💧', 'water bottles', `That's your <b>${fmt(w.waterOz)} oz</b>, one bottle at a time`], sl > 1200 && [Math.round(sl / 120), '🎬', 'movies', `You could have watched them all in the <b>${hm(sl)}</b> you slept`]].filter(Boolean);
    if (o.length) { const [c, e, l, f] = vary(o, 2); add('sums', 48, { k: vary(['In other words', 'Do the math', 'Picture this']), big: String(c), roll: true, sub: l, foot: f, scene: 'pile', d: { items: Array(Math.min(64, c)).fill({ e }) } }); }
  }

  // The strongest few, with a weekly nudge so the lineup changes.
  pool.forEach(x => { x.rank = x.score + ((n * 7 + hash(x.id)) % 5) * 7; });
  pool.sort((a, b) => b.rank - a.rank);
  // Six on merit, plus one that takes turns, so everything gets its week.
  const pick = pool.slice(0, 6), rest = pool.slice(6).sort((a, b) => a.id < b.id ? -1 : 1);
  if (rest.length) pick.push(rest.splice(n % rest.length, 1)[0]);
  const left = rest.filter(x => x.bub).map(x => x.bub);
  if (D.steps >= 5000) bits.push([(D.steps / 1000).toFixed(D.steps < 1e5 ? 1 : 0) + 'k', 'steps']);
  const small = [...bits, ...left].slice(0, 5);
  const mid = pick.filter(x => !['game', 'versus'].includes(x.id));
  for (let i = mid.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [mid[i], mid[j]] = [mid[j], mid[i]]; }
  if (small.length >= 2) mid.splice(Math.ceil(mid.length / 2) + n % 2, 0, { id: 'bits', k: vary(['And another thing', 'Also this week', 'The little things']), big: vary(['Small stuff counts', 'Little wins', 'Bonus round']), long: true, scene: 'bubbles', d: { items: small } });
  const put = (id, at) => { const x = pick.find(y => y.id === id); if (x) mid.splice(clamp(at, 0, mid.length), 0, x); };
  put('game', vary([mid.length - 1, 1, Math.floor(mid.length / 2)])); put('versus', mid.length);

  // What kind of week it was.
  const up = w.sleep != null && lw.sleep != null ? w.sleep - lw.sleep : 0;
  const names = [D.game?.win && w.sleep >= goals.sleep - 15 && 'Rested and Ruthless', D.game?.win && 'Dub Week', w.protein >= 6 && 'Protein Machine', up >= 25 && 'The Sleep Comeback', w.water >= 6 && 'Fully Hydrated', w.train >= 8 && 'The Grinder', D.todos.length >= 8 && 'List Destroyer', w.rec >= 72 && 'Fresh Legs', w.brick >= 600 && 'Off the Grid', w.sleep >= goals.sleep - 5 && 'Sleep Royalty', w.logged === 7 && 'Perfect Attendance'].filter(Boolean).slice(0, 4);
  const title = names.length ? vary(names) : vary(['Building Week', 'Steady Work', 'Laying Bricks']);
  const stats = [D.game && [`${D.game.us}–${D.game.them}`, D.game.win ? 'win' : 'final'], w.sleep != null && [hm(w.sleep), 'sleep'], w.foodDays && [`${w.protein}/${w.foodDays}`, 'protein days'], w.train && [String(w.train), 'sessions'], w.rec != null && [Math.round(w.rec) + '%', 'recovery'], D.todos.length > 1 && [String(D.todos.length), 'to-dos'], w.water && [`${w.water}/7`, 'water days'], [`${w.logged}/7`, 'days logged']].filter(Boolean).slice(0, 6);
  while (stats.length % 3 && stats.length > 3) stats.pop();
  const intro = { id: 'intro', k: D.span, big: vary([`Your week,<br>${esc(D.name)}`, `${esc(D.name)}'s<br>week`, `Run it back,<br>${esc(D.name)}`, `Seven days,<br>${esc(D.name)}`]), sub: vary(['Tap to go on. Hold to pause.', 'Here\'s how it went']), scene: vary(['tipoff', 'jersey', 'pulse']), d: { number: D.number } };
  const final = { id: 'final', last: true, k: '', big: '', scene: 'finale', card: { title, stats, skin: vary(['foil', 'ticket', 'banner']) } };
  return [intro, ...mid, final].map(x => ({ d: {}, ...x, col: TONES[x.id][(n + hash(x.id)) % 3] }));
}

// ---------- playing it ----------
export function playStory(D, o) {
  let n = D.week + (o.look || 0), slides = buildSlides(D, n), i = 0;
  const el = document.createElement('div');
  el.className = 'wrapped story';
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Your week');
  el.innerHTML = '<canvas aria-hidden="true"></canvas><div class="st-bars"></div><button class="st-x" aria-label="Close">✕</button>';
  document.body.appendChild(el);
  const cv = el.querySelector('canvas'), c = cv.getContext('2d', { alpha: false }), snap = document.createElement('canvas'), sc = snap.getContext('2d', { alpha: false }), bars = el.querySelector('.st-bars');
  let W = 0, H = 0, q = Math.min(2, devicePixelRatio || 1), raf = 0, last = 0, t = 0, pt = 0, draw = null, S = null, paused = false, wipe = null, bits = [], quake = 0, bar = null, txt = null, slow = 0, frames = 0, gone = false;
  warm([...D.foods, ...D.newFoods].map(f => f.photo).concat(D.game ? [D.game.logo, D.game.oppLogo] : []).filter(Boolean));

  const size = () => { W = el.clientWidth; H = el.clientHeight; cv.width = snap.width = Math.round(W * q); cv.height = snap.height = Math.round(H * q); };
  const close = () => { if (gone) return; gone = true; cancelAnimationFrame(raf); bar?.cancel(); removeEventListener('keydown', key); removeEventListener('resize', resize); side.removeEventListener('change', turned); clearSprites(); const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' }); setTimeout(() => el.remove(), 190); a.onfinish = () => el.remove(); o.onClose?.(); };

  // Confetti and sparks share the same canvas as the scene.
  const bit = (x, y, vx, vy, r, col, life, rect) => { if (bits.length < 230) bits.push({ x, y, vx, vy, r, col, life, t: 0, rect, a: Math.random() * 6, va: (Math.random() - .5) * 14 }); };
  const fx = {
    burst(x, y, m = 30) { if (o.calm) return; o.buzz?.(); const cl = [S.a, '#fff', S.b, '#ffd15c', '#7ee0ff']; for (let j = 0; j < m; j++) { const a = Math.random() * 6.283, v = 140 + Math.random() * 430; bit(x, y, Math.cos(a) * v, Math.sin(a) * v - 190, 4 + Math.random() * 5, cl[j % 5], 1.5 + Math.random(), true); } },
    spark(x, y, m = 8, col = '#fff') { if (o.calm) return; for (let j = 0; j < m; j++) { const a = Math.random() * 6.283, v = 50 + Math.random() * 190; bit(x, y, Math.cos(a) * v, Math.sin(a) * v - 60, 2 + Math.random() * 2.4, col, .35 + Math.random() * .35); } },
    rain() { if (o.calm) return; const cl = [S.a, '#fff', S.b, '#ffd15c', '#ff8fb8']; for (let j = 0; j < 80; j++) bit(Math.random() * W, -20 - Math.random() * H * .5, (Math.random() - .5) * 60, 90 + Math.random() * 120, 4 + Math.random() * 5, cl[j % 5], 4.5, true); },
    shake(p) { if (!o.calm) quake = Math.max(quake, p); },
  };
  const drawBits = dt => {
    let k = 0;
    for (const b of bits) {
      b.t += dt; if (b.t > b.life || b.y > H + 40) continue; bits[k++] = b;
      b.vy += (b.life > 4 ? 60 : 620) * dt; b.vx *= 1 - 1.3 * dt; b.vy *= 1 - .7 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.va * dt;
      c.globalAlpha = Math.min(1, (b.life - b.t) * 3); c.fillStyle = b.col;
      if (b.rect) { c.save(); c.translate(b.x, b.y); c.rotate(b.a); c.fillRect(-b.r, -b.r * .5 * Math.cos(b.a * 1.7), b.r * 2, b.r * Math.cos(b.a * 1.7)); c.restore(); } else c.fillRect(b.x - b.r / 2, b.y - b.r / 2, b.r, b.r);
    }
    bits.length = k; c.globalAlpha = 1;
  };

  // How the next slide covers the last one. It changes week to week and slide to slide.
  const SHAPES = [
    (k, w) => { c.arc(w.x, w.y, k * Math.hypot(Math.max(w.x, W - w.x), Math.max(w.y, H - w.y)) * 1.02, 0, 6.2832); },
    (k, w) => { for (let j = 0; j < 6; j++) { const u = clamp(k * 1.7 - (w.dir > 0 ? j : 5 - j) * .14), h = H * (1 - Math.pow(1 - u, 3)); c.rect(j * W / 6 - .5, j % 2 ? 0 : H - h, W / 6 + 1, h); } },
    (k, w) => { const s = W * .6, x = (W + s) * k; if (w.dir > 0) { c.moveTo(W + s - x, 0); c.lineTo(W * 2 + s, 0); c.lineTo(W * 2 + s, H); c.lineTo(W - x, H); } else { c.moveTo(-s + x, 0); c.lineTo(-W * 2, 0); c.lineTo(-W * 2, H); c.lineTo(x, H); } },
    k => { const h = H / 2 * k; c.rect(0, H / 2 - h, W, h * 2); },
  ];
  const paint = dt => {
    const scene = () => {
      c.fillStyle = S.bg; c.fillRect(0, 0, W, H); c.save();
      if (quake > .3) { c.translate((Math.random() - .5) * quake * 2, (Math.random() - .5) * quake * 2); quake *= Math.pow(.0008, dt); } else quake = 0;
      c.save(); draw(t, dt); c.restore(); c.restore(); drawBits(dt);
    };
    c.setTransform(q, 0, 0, q, 0, 0); c.globalAlpha = 1;
    if (wipe) {
      wipe.t += dt; const k = clamp(wipe.t / .42), e = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      if (k >= 1) { wipe = null; scene(); } else { c.drawImage(snap, 0, 0, W, H); c.save(); c.beginPath(); SHAPES[wipe.kind](e, wipe); c.clip(); scene(); c.restore(); }
    } else scene();
    pt = t;
  };
  const loop = now => {
    if (gone) return; raf = requestAnimationFrame(loop);
    const raw = now - last; last = now; if (paused) return;
    const dt = Math.min(raw / 1000, .05); t += dt; paint(dt);
    // A phone that can't keep up gets a slightly softer picture instead of a choppy one.
    if (raw < 250) { frames++; slow += raw > 21 ? 1 : 0; } if (frames >= 70) { if (slow > 45 && q > 1.1) { sc.setTransform(1, 0, 0, 1, 0, 0); q = q > 1.5 ? 1.5 : 1; cv.width = Math.round(W * q); cv.height = Math.round(H * q); wipe = null; } frames = slow = 0; }
  };

  // Big words: digits roll like an odometer, letters fly in one by one.
  const bigHTML = x => x.big.split('<br>').map(line => `<span class="st-ln">${line.replace(/&[a-z]+;/g, m => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"' }[m] || m)).split(' ').map(w => `<span class="st-w">${[...w].map(ch => x.roll && /\d/.test(ch) ? `<span class="st-od"><span class="st-strip" data-n="${ch}">${'01234567890123456789'.slice(0, 11 + +ch).split('').map(z => `<i>${z}</i>`).join('')}</span></span>` : `<span class="st-ch">${esc(ch)}</span>`).join('')}</span>`).join(' ')}</span>`).join('');
  const INS = [
    [{ transform: 'translateY(105%) rotate(9deg)', opacity: 0 }, { transform: 'none', opacity: 1 }],
    [{ transform: 'translateY(-90%) scale(1.25)', opacity: 0 }, { transform: 'none', opacity: 1 }],
    [{ transform: 'perspective(500px) rotateX(-95deg) translateY(30%)', opacity: 0 }, { transform: 'perspective(500px)', opacity: 1 }],
    [{ transform: 'scale(2.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }],
  ];
  const SPRING = 'cubic-bezier(.2,1.35,.35,1)', EASE = 'cubic-bezier(.16,1,.3,1)';
  const words = (x, wait) => {
    const old = txt; if (old) { old.getAnimations({ subtree: true }).forEach(a => a.pause()); old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: o.calm ? 1 : 130, fill: 'forwards' }); setTimeout(() => old.remove(), 140); }
    txt = document.createElement('div'); txt.className = 'st-txt' + (x.card ? ' has-card' : '');
    if (x.card) {
      const k = x.card; txt.innerHTML = `<div class="st-card ${k.skin}"><div class="st-shine"></div><div class="sc-top"><span>${esc(D.span)}</span><span>#${esc(D.number)}</span></div><div class="sc-t">${esc(k.title)}</div><div class="sc-n">${esc(D.name)}</div><div class="sc-g">${k.stats.map(([v, l]) => `<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}</div></div>
        <div class="st-tip"><b>Next week</b> · ${esc(D.tip)}</div><div class="st-end">Screenshot to share · tap to close</div>${o.dev ? '<button class="st-dev" data-next>Dev: see next week\'s look</button>' : ''}`;
    } else txt.innerHTML = `<div class="st-k">${x.k}</div><div class="st-big${x.long ? ' long' : ''}" role="text" aria-label="${x.big.replace(/<br>/g, ' ')}">${bigHTML(x)}</div>${x.sub ? `<div class="st-sub">${x.sub}</div>` : ''}${x.foot ? `<div class="st-foot">${x.foot}</div>` : ''}`;
    el.insertBefore(txt, el.querySelector('.st-x'));
    const big = txt.querySelector('.st-big');
    if (big) { // As large as fits: one line for numbers, up to three for a long food name.
      const room = big.clientWidth, wide = Math.max(...[...big.querySelectorAll(x.long ? '.st-w' : '.st-ln')].map(e => e.offsetWidth)); let fs = parseFloat(getComputedStyle(big).fontSize);
      if (wide > room) big.style.fontSize = (fs = Math.floor(fs * room / wide)) + 'px';
      for (let j = 0; j < 6 && x.long && big.offsetHeight > fs * 3.3; j++) big.style.fontSize = (fs *= .86) + 'px';
    }
    const foot = txt.lastElementChild, end = foot.offsetTop + foot.offsetHeight;
    if (o.calm) { txt.querySelectorAll('.st-strip').forEach(s => { s.style.transform = `translateY(-${10 + +s.dataset.n}em)`; }); return end; }
    const inn = (e, kf, d, dl, ease = EASE) => e?.animate(kf, { duration: d, delay: wait + dl, easing: ease, fill: 'both' });
    if (x.card) {
      const cd = txt.querySelector('.st-card');
      inn(cd, [{ transform: 'perspective(900px) translateY(70vh) rotateY(-220deg) rotateZ(-8deg)', opacity: 0 }, { opacity: 1, offset: .2 }, { transform: 'perspective(900px) rotateY(0) rotateZ(0)', opacity: 1 }], 1050, 60);
      cd.animate([{ transform: 'perspective(900px) rotateY(-9deg) rotateX(4deg)' }, { transform: 'perspective(900px) rotateY(9deg) rotateX(-4deg)' }], { duration: 2600, delay: wait + 1500, direction: 'alternate', iterations: Infinity, easing: 'ease-in-out', composite: 'add' });
      txt.querySelectorAll('.sc-g > div').forEach((e, j) => inn(e, [{ transform: 'scale(.5)', opacity: 0 }, { transform: 'none', opacity: 1 }], 380, 900 + j * 80, SPRING));
      [...txt.children].slice(1).forEach((e, j) => inn(e, [{ transform: 'translateY(20px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 420, 1250 + j * 140));
      return end;
    }
    const kf = INS[(n + i) % 4], chs = [...big.querySelectorAll('.st-ch, .st-od')], step = Math.min(38, 420 / chs.length);
    inn(txt.querySelector('.st-k'), [{ transform: 'translateX(-24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 420, 0);
    chs.forEach((e, j) => inn(e, kf, 520, 70 + j * step, SPRING));
    big.querySelectorAll('.st-strip').forEach((s, j) => inn(s, [{ transform: 'translateY(0)' }, { transform: `translateY(-${10 + +s.dataset.n}em)` }], 1050 + j * 170, 120, 'cubic-bezier(.12,.8,.2,1)'));
    inn(txt.querySelector('.st-sub'), [{ transform: 'translateY(18px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 460, 330);
    const fe = txt.querySelector('.st-foot'); if (fe) { const p = [...fe.querySelectorAll('.st-pill')]; p.length ? p.forEach((e, j) => inn(e, [{ transform: 'scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], 420, 2100 + j * 110, SPRING)) : inn(fe, [{ transform: 'translateY(18px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 460, 460); }
    return end;
  };

  const show = (dir = 1, x0 = W / 2, y0 = H * .6) => {
    const x = slides[i], first = !S; frames = slow = 0;
    if (!first && !o.calm) { sc.setTransform(1, 0, 0, 1, 0, 0); if (snap.width !== cv.width) { snap.width = cv.width; snap.height = cv.height; } sc.drawImage(cv, 0, 0); wipe = { t: 0, kind: (n + i) % SHAPES.length, x: x0, y: y0, dir }; }
    el.style.background = x.col[0]; el.dataset.slide = x.id; el.dataset.scene = x.scene;
    const end = words(x, first ? 120 : 210), pad = parseFloat(getComputedStyle(el).paddingBottom) || 0;
    bits = []; quake = 0; t = pt = 0;
    const bot = H - Math.max(18, pad + 6), top = Math.min(end + 22, bot - 190);
    S = { c, W, H, top, bot, h: bot - top, bg: x.col[0], a: x.col[1], b: x.col[2], days: x.days || D.days, d: x.d, rnd: seeded(n * 131 + i * 17 + 5), at: (now, when, fn) => { if (!o.calm && when > pt && when <= now) fn(); }, ...fx };
    draw = SCENES[x.scene](S);
    bars.innerHTML = slides.map((_, j) => `<i class="${j < i ? 'done' : ''}"><b></b></i>`).join('');
    bar?.cancel(); bar = null;
    if (!x.last) { bar = bars.children[i].firstChild.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: x.id === 'intro' ? 5200 : 7000, fill: 'forwards' }); const mine = bar; bar.onfinish = () => { if (mine === bar && !gone) step(1); }; } else bars.children[i].classList.add('done');
    // Less motion: no loop, just the finished picture.
    if (o.calm) { cancelAnimationFrame(raf); wipe = null; for (let j = 0; j < 130; j++) { t += .034; if (j < 129 && x.scene !== 'pile' && x.scene !== 'bubbles') continue; paint(.034); } }
  };
  const step = (d, x, y) => { if (i + d >= slides.length) return close(); i = Math.max(0, i + d); show(d, x, y); };
  const pause = p => { if (paused === p) return; paused = p; el.classList.toggle('held', p); [bar, ...(txt?.getAnimations({ subtree: true }) || [])].forEach(a => { if (!a || a.playState === 'finished') return; p ? a.pause() : a.play(); }); };

  // Tap to move, hold to pause, swipe down to close.
  let dn = null, hold = 0;
  el.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; dn = { x: e.clientX, y: e.clientY, t: performance.now() }; clearTimeout(hold); hold = setTimeout(() => pause(true), 220); });
  el.addEventListener('pointerup', e => {
    if (!dn) return; clearTimeout(hold); const d = dn, held = paused, dy = e.clientY - d.y, dx = e.clientX - d.x; dn = null; pause(false);
    if (dy > 90 && dy > Math.abs(dx) * 1.4) return close();
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { if (dx > 0 || i < slides.length - 1) { o.buzz?.(); step(dx < 0 ? 1 : -1, e.clientX, e.clientY); } return; }
    if (held || performance.now() - d.t > 420) return;
    o.buzz?.(); step(e.clientX < W / 3 ? -1 : 1, e.clientX, e.clientY);
  });
  el.addEventListener('pointercancel', () => { clearTimeout(hold); dn = null; pause(false); });
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
  el.addEventListener('click', e => { e.stopPropagation(); if (e.target.closest('.st-x')) return close(); if (e.target.closest('[data-next]')) { n++; slides = buildSlides(D, n); i = 0; show(1, e.clientX, e.clientY); } });
  const key = e => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); step(1); } else if (e.key === 'ArrowLeft') step(-1); };
  const resize = () => { if (el.clientWidth === W && Math.abs(el.clientHeight - H) < 2) return; size(); clearSprites(); S = null; show(); };
  // Sideways, #upright covers the story, so it waits.
  const side = matchMedia('(pointer: coarse) and (min-aspect-ratio: 13/9) and (max-height: 500px)'), turned = e => pause(e.matches);
  side.addEventListener('change', turned);
  addEventListener('keydown', key); addEventListener('resize', resize);

  const go = () => { if (gone) return; size(); show(); last = performance.now(); if (!o.calm) raf = requestAnimationFrame(loop); };
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
  // The scenes write with the app's own font, so make sure it's in.
  Promise.race([document.fonts?.load('600 20px Geist') || Promise.resolve(), new Promise(r => setTimeout(r, 400))]).then(go, go);
  return { el, close, D, get slides() { return slides; }, goto: (j, m) => { if (m != null) { n = m; slides = buildSlides(D, n); } i = clamp(j, 0, slides.length - 1); show(); } };
}
