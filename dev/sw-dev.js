// Dev build only (never copied to the live app). Shows reminders from the
// dev schedule; no offline cache, so every edit shows up right away.
const NOTE = 'pulse-notify-dev';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// ---------- notifications ----------
// Pushes arrive empty; what to show comes from the schedule the app saved.
const pad2 = n => String(n).padStart(2, '0');
async function dueNow() {
  try {
    const r = await (await caches.open(NOTE)).match('notify.json');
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
    const c = await caches.open(NOTE);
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
