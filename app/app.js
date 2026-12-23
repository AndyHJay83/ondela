{
const $ = id => document.getElementById(id), root = document.documentElement;
const sounds = [
  { id: 'tide',  name: 'Tide',  bg: '#dff0ee', ring: '#a9d5d3', mid: '#c6b9e4', ink: '#2d5054' },
  { id: 'petal', name: 'Petal', bg: '#fbe6e6', ring: '#f2bcc4', mid: '#fbd9b4', ink: '#6b3f4c' },
  { id: 'moss',  name: 'Moss',  bg: '#e8f0dc', ring: '#bdd6a6', mid: '#f3e3a4', ink: '#41553a' },
  { id: 'dusk',  name: 'Dusk',  bg: '#e8e4f6', ring: '#beb4e6', mid: '#f4c3d3', ink: '#474070' }];
const times = [['Open', 0], ['5 min', 5], ['10 min', 10], ['20 min', 20]];
const eng = new Engine(), made = {};
let sound = sounds[0], playing = false, began = 0, limit = 0, elapsed = 0;
const BLEND = 12, FINISH = .6;                // seconds: unhurried blend, and to finish once the slider moves
let queued = null, inUse = false, moved = false;          // a queued track, and whether it is in use

/* ---------- playing ---------- */
const RATE = 44100, size0 = { tide: 920348, petal: 1176000, moss: 1008000, dusk: 846720 };
const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
const decode = data => new Promise((ok, no) => { const p = new Off(2, 1, RATE).decodeAudioData(data, ok, no); p?.catch?.(() => {}); });
async function fetchSound(s) {
  const r = await fetch(`../app/sounds/${s.id}.mp3`); if (!r.ok) throw new Error(s.id);
  const b = await decode(await r.arrayBuffer()), n = size0[s.id];
  const cut = b.length - n > 1100 ? 1105 : 0;       // some browsers keep the silence MP3 adds at the front
  const part = c => b.getChannelData(c).slice(cut, cut + n);
  return makeTrack(part(0), part(1), Math.round(RATE * .4));
}
const drone = s => made[s.id] ||= fetchSound(s).catch(e => { made[s.id] = null; throw e; });
sounds.reduce((p, s) => p.then(() => drone(s)).catch(() => {}), Promise.resolve());

/* A silent looping clip, started by the tap, lets iPhones play sound with the mute switch on. */
const hush = (() => {
  const n = 4410, b = new DataView(new ArrayBuffer(44 + n)), w = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt()));
  w(0, 'RIFF'); b.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, 44100, true); b.setUint32(28, 44100, true); b.setUint16(32, 1, true); b.setUint16(34, 8, true); w(36, 'data'); b.setUint32(40, n, true);
  for (let i = 0; i < n; i++) b.setUint8(44 + i, 128);
  const a = new Audio(URL.createObjectURL(new Blob([b], { type: 'audio/wav' }))); a.loop = true; a.setAttribute('playsinline', ''); return a;
})();
async function begin() {
  playing = true; began = Date.now() - elapsed; $('go').textContent = 'Pause';
  eng.open().resume(); hush.play().catch(() => {});
  try {
    const t = inUse && queued ? queued : await drone(sound);
    if (!playing) return;
    eng.play(inUse && queued ? queued : t, 1.6);
    eng.start(); wake(); blend();
  } catch (e) { playing = false; elapsed = 0; $('go').textContent = 'Begin'; $('now').textContent = 'Sound did not load. Tap Begin to try again.'; }
}
addEventListener('pointerdown', () => { if (playing && eng.ctx?.state !== 'running') { eng.ctx.resume(); hush.play().catch(() => {}); } }, true);
async function toDrone(sec) {
  if (!playing) return;
  const s = sound, t = await drone(s).catch(() => null); if (!t) return;
  if (playing && s === sound && !inUse) { eng.play(t, sec); if (queued) setTimeout(blend, sec * 1000); }
}
function pause(sec) {
  if (eng.running) eng.stop(sec);
  hush.pause(); playing = false; elapsed = Date.now() - began; $('go').textContent = 'Begin';
  lock?.release?.().catch(() => {}); lock = null;
}
$('go').onclick = () => playing ? pause() : begin();
let lock = null;
async function wake() { try { lock = await navigator.wakeLock?.request('screen'); } catch (e) {} }
document.addEventListener('visibilitychange', () => { if (!playing || !eng.running) return; eng.pump(); if (!document.hidden) { eng.ctx.resume(); wake(); } });

/* ---------- dock ---------- */
$('sounds').innerHTML = sounds.map(s => `<button data-s="${s.id}" style="--a:${s.ring};--b:${s.mid}"><b></b>${s.name}</button>`).join('');
$('times').innerHTML = times.map(([n, m]) => `<button data-m="${m}">${n}</button>`).join('');
function paint() {
  for (const k of ['bg', 'ring', 'mid', 'ink']) root.style.setProperty('--' + k, sound[k]);
  document.querySelector('meta[name=theme-color]').content = sound.bg;
  for (const b of $('sounds').children) b.setAttribute('aria-pressed', b.dataset.s === sound.id);
  for (const b of $('times').children) b.setAttribute('aria-pressed', +b.dataset.m === limit);
}
$('sounds').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  sound = sounds.find(s => s.id === b.dataset.s); paint();
  if (moved) { queued = null; moved = false; mark(); }     // a new sound starts clean
  inUse = false;
  toDrone(2.4);
};
$('times').onclick = e => { const b = e.target.closest('button'); if (b) { limit = +b.dataset.m; elapsed = 0; began = Date.now(); paint(); } };
document.querySelector('nav').onclick = e => {
  const t = e.target.dataset.tab; if (!t) return;
  document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
  document.querySelectorAll('[data-pane]').forEach(p => p.hidden = p.dataset.pane !== t);
};
function readout() {
  const v = $('rate').value / 1000, x = 1 / speedAt(v);
  $('rate').style.setProperty('--p', v * 100 + '%');
  $('read').textContent = x < 1.02 ? '' : (x < 10 ? x.toFixed(1) : Math.round(x)) + '× slower';
}
$('rate').oninput = () => {
  eng.target = $('rate').value / 1000; readout();
  if (eng.target > .004) advance();
};
function blend() {                                   // slip into the queued track while everything is still slow
  if (!queued || inUse || !playing || !eng.running) return;
  inUse = true; eng.play(queued, BLEND);
  if (eng.target > .004) advance();
}
function advance() {                                 // the slider is moving: finish any blend quickly
  if (!queued) return;
  moved = true;
  if (!inUse) { inUse = true; if (playing) eng.play(queued, FINISH); }
  eng.hurry(FINISH);
}

/* ---------- notes ---------- */
const mark = () => $('mark').classList.toggle('on', !!queued);
const say = t => $('msg').textContent = t;
function openNotes() { $('notes').hidden = false; say(queued?.label || (Link.up() ? `Connected ${Link.up()} of 4` : 'Not connected')); $('q').focus(); }
function closeNotes() { $('q').blur(); $('notes').hidden = true; $('q').value = ''; $('hits').textContent = ''; say(''); scrollTo(0, 0); }
let swipe = null, hold = 0;
addEventListener('touchstart', e => { if (e.touches.length === 3) swipe = [...e.touches].reduce((a, t) => a + t.clientY, 0) / 3; }, { passive: true });
addEventListener('touchmove', e => {
  if (swipe === null || e.touches.length !== 3) return;
  if ([...e.touches].reduce((a, t) => a + t.clientY, 0) / 3 - swipe > 70) { swipe = null; openNotes(); }
}, { passive: true });
addEventListener('touchend', () => swipe = null);
$('mark').onpointerdown = () => hold = setTimeout(openNotes, 900);
for (const x of ['pointerup', 'pointerleave', 'pointercancel']) $('mark').addEventListener(x, () => clearTimeout(hold));
$('mark').oncontextmenu = e => e.preventDefault();
$('done').onclick = closeNotes;
$('clear').onclick = () => { job++; const was = inUse; queued = null; inUse = moved = false; mark(); if (was) toDrone(2); say('Cleared'); };

let kind = 'song', wait = 0, seq = 0, job = 0;
$('kind').onclick = e => { if (!e.target.dataset.k) return; kind = e.target.dataset.k; for (const b of $('kind').children) b.setAttribute('aria-pressed', b === e.target); find(); };
$('q').oninput = () => { clearTimeout(wait); wait = setTimeout(find, 450); };
$('q').onkeydown = e => { if (e.key === 'Enter') { clearTimeout(wait); find(); } };
const other = /karaoke|tribute|made famous|in the style of|originally performed|cover version|ringtone/i;
const ask = (term, limit) => apple('search', { term, media: 'music', entity: 'song', limit });
function apple(kind, params) {                          // a script tag works in every phone browser, unlike fetch here
  return new Promise((ok, no) => {
    const cb = 'cb' + Math.random().toString(36).slice(2), s = document.createElement('script');
    const end = f => x => { clearTimeout(late); delete window[cb]; s.remove(); f(x); }, late = setTimeout(() => s.onerror(), 9000);
    window[cb] = end(d => ok(d.results || [])); s.onerror = end(no);
    s.src = `https://itunes.apple.com/${kind}?` + new URLSearchParams({ ...params, country: 'GB', callback: cb });
    document.head.append(s);
  });
}
async function search(term, film) {
  const lists = await Promise.all((film ? [term + ' theme', term + ' soundtrack'] : [term]).map(t => ask(t, 20)));
  const mixed = [], seen = new Set();
  for (let i = 0; i < 20; i++) for (const l of lists) {
    const x = l[i], k = x && (x.trackName + x.artistName).toLowerCase();
    if (x?.previewUrl && !seen.has(k)) { seen.add(k); mixed.push({ title: x.trackName, artist: x.artistName, album: x.collectionName || '', preview: x.previewUrl }); }
  }
  const bad = x => other.test(x.title + x.artist + x.album) ? 1 : 0;
  return mixed.sort((a, b) => bad(a) - bad(b)).slice(0, 10);
}
async function find() {
  const term = $('q').value.trim(), me = ++seq; if (term.length < 2) { $('hits').textContent = ''; return; }
  say('Searching');
  try {
    const list = await search(term, kind === 'film'); if (me !== seq) return;
    $('hits').replaceChildren(...list.map(h => {
      const b = document.createElement('button'), s = document.createElement('span');
      b.append(h.title, s); s.textContent = h.artist + (h.album && kind === 'film' ? ', ' + h.album : '');
      b.onclick = () => take(h);
      return b;
    }));
    say(list.length ? '' : 'Nothing found. Try fewer words.');
  } catch (e) { if (me === seq) { $('hits').textContent = ''; say('Search is unavailable here. Check the connection, or use a file.'); } }
}
const take = h => load(() => fetch(h.preview).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }), 1.5, h.title + ', ' + h.artist);
/* A song sent from the list page. The newest wins, until the slider has been moved. */
const plain = x => x.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
let latest = 0;
Link.listen(async m => {
  if (moved || typeof m.t !== 'string' || typeof m.a !== 'string') return;
  const me = ++latest, t = plain(m.t), a = plain(m.a);
  for (let go = 0; go < 4 && me === latest; go++) {
    try {
      if (Number.isInteger(m.i) && go < 2) {         // the exact recording
        const [x] = await apple('lookup', { id: m.i }); if (me !== latest || moved) return;
        if (x?.previewUrl && await take({ title: m.t, artist: m.a, preview: x.previewUrl })) return;
      }
      const hits = await search(typeof m.q === 'string' ? m.q : m.t + ' ' + m.a, false); if (me !== latest || moved) return;
      const score = h => { const x = plain(h.title), y = plain(h.artist); return (y.includes(a) || a.includes(y) ? 4 : 0) + (x === t ? 3 : x.startsWith(t) ? 2 : 0) - (/live|remix|acoustic|sped|slowed|demo/i.test(h.title + h.album) ? 2 : 0); };
      const best = hits.sort((p, q) => score(q) - score(p))[0];
      if (best && (score(best) >= 4 || m.q) && await take(best)) return;
    } catch (e) {}
    await new Promise(ok => setTimeout(ok, 1500));
  }
});
$('file').onchange = e => { const f = e.target.files[0]; if (f) load(() => f.arrayBuffer(), 0); e.target.value = ''; };
async function load(get, from, label = '') {
  const me = ++job; say('Loading');
  try {
    const b = await decode(await get());
    if (me !== job) return;
    const L = b.getChannelData(0), t = makeTrack(L, b.numberOfChannels > 1 ? b.getChannelData(1) : L, from * RATE);
    t.label = label; queued = t; inUse = moved = false; mark(); closeNotes(); blend(); return true;
  } catch (e) { if (me === job) say('That one would not load. Pick another.'); }
}

/* ---------- water ---------- */
const cv = $('water'), g = cv.getContext('2d'), still = matchMedia('(prefers-reduced-motion:reduce)').matches;
const mix = { ring: [169, 213, 211], mid: [198, 185, 228] }, hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
let W, Ht, cx, cy, r0, ph = 0, level = 0, amp = 0, last = 0, wave = new Float32Array(1024);
function size() {
  const d = Math.min(devicePixelRatio || 1, 2), b = $('go').getBoundingClientRect();
  W = innerWidth; Ht = innerHeight; cv.width = W * d; cv.height = Ht * d; g.setTransform(d, 0, 0, d, 0, 0);
  cx = b.left + b.width / 2; cy = b.top + b.height / 2; r0 = b.width / 2;
}
addEventListener('resize', size);
function draw(t) {
  requestAnimationFrame(draw);
  const dt = Math.min(.05, (t - last) / 1000 || 0); last = t;
  const sp = playing ? speedAt(eng.v) : 0;
  amp += ((playing ? 1 : .28) - amp) * dt * 1.2;
  if (!still) ph += dt * (.22 + sp * 2.4);
  if (playing && eng.scope) { eng.scope.getFloatTimeDomainData(wave); let e = 0; for (let i = 0; i < 1024; i++) e += wave[i] * wave[i]; level += (Math.min(1, Math.sqrt(e / 1024) * 5) - level) * Math.min(1, dt * (3 + sp * 14)); } else level *= 1 - dt;
  for (const k in mix) { const to = hex(sound[k]); for (let i = 0; i < 3; i++) mix[k][i] += (to[i] - mix[k][i]) * dt * 1.4; }
  g.clearRect(0, 0, W, Ht);
  const breath = Math.sin(t / 1000 * TAU / 11) * .05 * (still ? 0 : 1);
  for (let n = 9; n >= 1; n--) {
    const f = n / 9, R = r0 * (1 + n * .235 * (.72 + .28 * amp) + breath * n * .5 + level * sp * .16 * n * .5);
    const wob = R * (.012 + .05 * f * amp * (.6 + level * .8)), c = n % 2 ? mix.ring : mix.mid;
    g.beginPath();
    for (let i = 0; i <= 96; i++) {
      const a = i / 96 * TAU, q = R + wob * (Math.sin(a * 3 + ph + n * .55) + .6 * Math.sin(a * 5 - ph * 1.3 + n * .9) + sp * level * .9 * Math.sin(a * 11 + ph * 3 - n));
      const x = cx + Math.cos(a) * q, y = cy + Math.sin(a) * q; i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.closePath();
    g.fillStyle = `rgba(${c.map(Math.round)},${(.34 - .2 * f).toFixed(3)})`; g.fill();
    g.strokeStyle = `rgba(255,255,255,${(.85 - .6 * f).toFixed(3)})`; g.lineWidth = 1.4; g.stroke();
  }
}
setInterval(() => {
  const ms = playing ? Date.now() - began : elapsed; let s = Math.floor(ms / 1000);
  if (playing && limit) { s = limit * 60 - s; if (s <= 0) { pause(8); elapsed = 0; s = 0; } }
  if (!playing && !ms) return;
  const text = playing || ms ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '';
  if ($('now').textContent !== text) $('now').textContent = text;
}, 250);
paint(); readout(); size(); requestAnimationFrame(draw); document.fonts?.ready.then(size);
}
