// Pulse opens from the copy on the phone, so it's quick on bad wifi and works with none.
// Each time it opens, it checks for a newer version in the background. A new one is downloaded
// whole into its own box and only used the next time Pulse opens, so old and new never mix.
const APP = 'pulse-app-', META = 'pulse-meta';
const FILES = ['index.html', 'styles.css', 'look.css', 'fonts/geist.woff2', 'config.js', 'manifest.webmanifest', 'manifest-demo.webmanifest',
  'js/app.js', 'js/db.js', 'js/util.js', 'js/charts.js', 'js/patterns.js', 'js/lookup.js', 'js/sync.js', 'js/share-image.js', 'js/games.js', 'js/health.js', 'js/notify.js', 'js/demo.js', 'js/story.js', 'js/scenes.js', 'js/tour.js',
  'icons/icon-192.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];
const CDN = ['cdn.jsdelivr.net', 'unpkg.com'], LIBS = 'pulse-libs';
const BASE = new URL('./', self.location).href;

const read = async k => { const r = await (await caches.open(META)).match(BASE + '~' + k); return r ? r.text() : null; };
const write = async (k, v) => { const c = await caches.open(META); return v ? c.put(BASE + '~' + k, new Response(v)) : c.delete(BASE + '~' + k); };
// A box counts only if every file is in it.
const whole = async name => {
  if (!name || !(await caches.has(name))) return false;
  const have = new Set((await (await caches.open(name)).keys()).map(r => r.url));
  return FILES.every(f => have.has(BASE + f));
};
let busy = null;
function download() {
  return busy ||= (async () => {
    try {
      const stamp = Date.now(), get = async f => {
        const r = await fetch(`${BASE}${f}?v=${stamp}`, { cache: 'no-store' });
        if (!r.ok) throw new Error(f + ' ' + r.status);
        return r;
      };
      const html = await (await get('index.html')).text(), next = await read('next'), last = next || await read('current');
      if (await whole(last) && await (await (await caches.open(last)).match(BASE + 'index.html')).text() === html) return next ? 'new' : 'same';
      const name = APP + stamp, box = await caches.open(name);
      try {
        // Marked no-cache, so the browser's own short-term memory can't slip an old file in with the new ones.
        await Promise.all(FILES.slice(1).map(async f => { const r = await get(f); return box.put(BASE + f, new Response(await r.blob(), { headers: { 'Content-Type': r.headers.get('Content-Type') || '', 'Cache-Control': 'no-cache' } })); }));
        // Something newer went up while this was downloading: leave it for the next try.
        if (await (await get('index.html')).text() !== html) throw new Error('changed');
        await box.put(BASE + 'index.html', new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' } }));
      } catch (err) { await caches.delete(name); throw err; }
      await write('next', name);
      if (next) await caches.delete(next);
      return 'new';
    } finally { busy = null; }
  })();
}
// Pulse is opening: switch to the newest whole copy first.
async function openApp(req) {
  try {
    const next = await read('next'), old = await read('current');
    if (next && await whole(next)) {
      await write('current', next); await write('next');
      if (old && old !== next) await caches.delete(old);
    }
  } catch {}
  return await saved('index.html') || fetch(req);
}
async function saved(f) {
  const name = await read('current');
  return name && await caches.has(name) ? (await caches.open(name)).match(BASE + f) : undefined;
}

self.addEventListener('install', e => e.waitUntil(download().then(() => self.skipWaiting())));
// The old kind of copy (1.5 and before) is cleared out.
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => /^pulse-v\d+$/.test(k)).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  // Pull to refresh asks the server itself (?fresh=time).
  if (req.method !== 'GET' || url.searchParams.has('fresh')) return;
  if (url.href.startsWith(BASE)) {
    const f = decodeURIComponent(url.href.slice(BASE.length).split(/[?#]/)[0]) || 'index.html';
    if (req.mode === 'navigate') {
      if (f !== 'index.html') return;
      e.respondWith(openApp(req));
      e.waitUntil(download().catch(() => {}));
    } else if (FILES.includes(f)) e.respondWith(saved(f).catch(() => null).then(r => r || fetch(req)));
  } else if (CDN.includes(url.hostname)) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(LIBS).then(c => c.put(req, copy)); }
      return res;
    })));
  }
});
// Pull to refresh found a newer version: get it now and say when it's ready.
self.addEventListener('message', e => { if (e.data === 'update') e.waitUntil(download().catch(() => 'no').then(r => e.ports[0]?.postMessage(r))); });

// ---------- notifications ----------
// Pushes arrive empty; what to show comes from the schedule the app saved.
const pad2 = n => String(n).padStart(2, '0');
async function dueNow() {
  try {
    const r = await (await caches.open('pulse-notify')).match('notify.json');
    const { items = [] } = r ? await r.json() : {};
    const d = new Date(), today = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    const mins = d.getHours() * 60 + d.getMinutes();
    let due = [], bestGap = Infinity;
    for (const i of items) {
      if (i.date ? i.date !== today : (i.skip || []).includes(today)) continue;
      const [h, m] = i.at.split(':').map(Number), gap = mins - (h * 60 + m);
      if (gap < 0 || gap > (i.close ? 1 : 20)) continue;
      if (gap < bestGap) { due = [i]; bestGap = gap; } else if (gap === bestGap) due.push(i);
    }
    return due;
  } catch { return []; }
}
const wait = ms => new Promise(r => setTimeout(r, ms));
// A win the server just found: fetch the score and cheer once.
async function newWin() {
  try {
    const c = await caches.open('pulse-notify');
    const cfg = await (await c.match('notify.json'))?.json() || {};
    if (!cfg.pushUrl || cfg.wins === false) return null;
    const res = await (await fetch(cfg.pushUrl.replace(/\/$/, '') + '/results')).json();
    const seen = await (await c.match('win-seen.json'))?.json() || [];
    const hit = Object.entries(res).filter(([d, g]) => g.r === 'W' && !seen.includes(d) && Date.now() - new Date(g.start) < 12 * 3600e3).pop();
    if (!hit) return null;
    await c.put('win-seen.json', new Response(JSON.stringify([...seen, hit[0]])));
    const g = hit[1];
    return { id: 'win', keep: 1440, title: '🏆 Pilots win!', body: `Congrats on the W ${g.at} ${g.opp}, ${g.us}-${g.them} 🎉` };
  } catch { return null; }
}

self.addEventListener('push', e => {
  e.waitUntil((async () => {
    const reg = self.registration;
    // Clear anything that has outlived its time (11:11 after its minute, last night's bedtime...).
    (await reg.getNotifications()).forEach(n => { if (n.tag === 'wish' || Date.now() > (n.data?.until ?? Infinity)) n.close(); });
    const due = await dueNow(), win = await newWin();
    if (win) due.push(win);
    if (!due.length) due.push({ id: 'pulse', keep: 30, title: 'Pulse', body: 'Tap to open' });
    for (const i of due) await reg.showNotification(i.title, { body: i.body, tag: i.close ? 'wish' : i.id, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { at: Date.now(), open: i.open, until: Date.now() + (i.keep || 720) * 60e3 } });
    // The 11:11 one only stays for its minute.
    const wish = due.find(i => i.close);
    if (wish) { await wait(wish.close * 1000); (await reg.getNotifications({ tag: 'wish' })).forEach(n => n.close()); }
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const open = e.notification.data?.open;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    if (!list.length) return self.clients.openWindow(open ? './?open=' + open : './');
    if (open) list[0].postMessage({ open });
    return list[0].focus();
  }));
});
