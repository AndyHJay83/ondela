/* Ondela sound engine.
   Low speeds: spectral stretch (drone). Upper speeds: tape-style, pitch rises with speed.
   Both read the same position in the same recording, so it is one continuous journey. */
const TAU = Math.PI * 2, N = 32768, HALF = N / 2, H = 4096, HOP = 8192;
const FLOOR = 0.5;                       // lowest pitch (an octave down)
const KNEE = 0.55, SLOW = 1 / 40;        // slider point where tape mode takes over; slowest speed
const speedAt = v => v < KNEE ? SLOW * Math.pow(FLOOR / SLOW, v / KNEE) : FLOOR * Math.pow(1 / FLOOR, (v - KNEE) / (1 - KNEE));
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

const hann = new Float32Array(N), cosT = new Float32Array(HALF), sinT = new Float32Array(HALF), rev = new Uint32Array(N);
for (let i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos(TAU * i / N);
for (let i = 0; i < HALF; i++) { cosT[i] = Math.cos(TAU * i / N); sinT[i] = Math.sin(TAU * i / N); }
for (let i = 1; i < N; i++) rev[i] = (rev[i >> 1] >> 1) | (i & 1 ? HALF : 0);
function fft(re, im) {
  for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= N; size <<= 1) {
    const h = size >> 1, step = N / size;
    for (let i = 0; i < N; i += size) for (let j = 0, k = 0; j < h; j++, k += step) {
      const a = i + j, b = a + h, c = cosT[k], s = -sinT[k];
      const x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
}

/* At low speeds every recording is eased towards one shared tone, so all drones have the same colour. */
const BANDS = 9, LOW = 44, WANT = [.25, .7, 1, .85, .45, .14, .03, .006, .001];
const slot = new Uint8Array(HALF), part = new Float32Array(HALF);
for (let k = 1; k < HALF; k++) { const o = clamp(Math.log2(k * 44100 / N / LOW), 0, BANDS - 1.001); slot[k] = o; part[k] = o - (o | 0); }

/* A track is {L,R,len,pos,gain}. Reading wraps round, so everything loops. */
function makeTrack(L, R, start = 0) {
  let e = 0, n = 0, peak = 0;
  for (let i = 0; i < L.length; i += 7) { e += L[i] * L[i] + R[i] * R[i]; n += 2; peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); }
  const rms = Math.sqrt(e / n) || 1;
  // begin where the music is properly under way, never in a silent or faded opening
  const W = 22050, at = i => { let q = 0, c = 0; for (let j = i; j < i + W && j < L.length; j += 9) { q += L[j] * L[j] + R[j] * R[j]; c += 2; } return Math.sqrt(q / (c || 1)); };
  for (let i = start | 0; i + 3 * W < L.length; i += W / 2) if (Math.min(at(i), at(i + W)) > rms * .6) { start = i + W / 2; break; }
  return { L, R, len: L.length, pos: start, gain: Math.min(0.17 / rms, 1.1 / (peak || 1)) };
}

class Engine {
  constructor() {
    this.v = 0; this.target = 0; this.layers = []; this.fadeSec = 1.6;
    this.onmove = null; this.running = false; this.tick = 0;
    this.olaL = new Float32Array(N); this.olaR = new Float32Array(N);
    this.mL = new Float32Array(HALF); this.mR = new Float32Array(HALF); this.re = new Float32Array(N); this.im = new Float32Array(N);
  }
  open() {
    if (this.ctx) return this.ctx;
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
    const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 44100 });
    this.bus = c.createGain(); this.bus.gain.value = 0;
    const lim = c.createDynamicsCompressor();
    lim.threshold.value = -8; lim.ratio.value = 8; lim.attack.value = .004; lim.release.value = .2;
    this.scope = c.createAnalyser(); this.scope.fftSize = 1024;
    lim.connect(this.bus); this.bus.connect(this.scope); this.scope.connect(c.destination);
    this.input = lim; return c;
  }
  /* Layers share the loudness between them: the newest one grows, the rest make room.
     A blend can be interrupted, hurried or reversed at any point without a jump. */
  play(track, sec = 1.6) {
    this.fadeSec = sec;
    const l = this.layers.find(l => l.t === track) || { t: track, p: 0 };
    this.layers = [...this.layers.filter(x => x !== l), l];
    if (!this.running) { this.layers = [l]; l.p = 1; }
  }
  hurry(sec) { this.fadeSec = Math.min(this.fadeSec, sec); }
  start() {
    const c = this.open(); c.resume();
    clearTimeout(this.halt);
    if (!this.running) {
      this.running = true; this.olaL.fill(0); this.olaR.fill(0); this.tick = 0;
      this.frame = Math.ceil((c.currentTime + .08) * c.sampleRate);
      this.loop = setInterval(() => this.pump(), 40); this.pump();
    }
    this.ramp(1, 2.2);
  }
  stop(sec = 1.8) {
    this.ramp(0, sec);
    clearTimeout(this.halt);
    this.halt = setTimeout(() => { this.running = false; clearInterval(this.loop); this.layers = this.layers.slice(-1); if (this.layers[0]) this.layers[0].p = 1; }, sec * 1000 + 100);
  }
  ramp(to, sec) {
    const g = this.bus.gain, t = this.ctx.currentTime, from = g.value;
    g.cancelScheduledValues(t); g.setValueAtTime(from, t); g.linearRampToValueAtTime(to, t + sec);
  }
  pump() {
    const c = this.ctx, sr = c.sampleRate, ahead = document.hidden ? 3 : .3;
    if (this.frame < c.currentTime * sr) this.frame = Math.ceil((c.currentTime + .05) * sr);
    while (this.frame < (c.currentTime + ahead) * sr) {
      const b = c.createBuffer(2, H, sr);
      this.chunk(b.getChannelData(0), b.getChannelData(1), sr);
      const s = c.createBufferSource(); s.buffer = b; s.connect(this.input); s.start(this.frame / sr);
      this.frame += H;
    }
  }
  chunk(outL, outR, sr) {
    const dt = H / sr, v0 = this.v;
    // glide: a flick of the slider still takes about four seconds end to end
    const want = this.target - v0, max = dt / 4;
    const v1 = this.v = clamp(v0 + clamp(want * .35, -max, max));
    if (Math.abs(this.target - this.v) < .0005) this.v = this.target;
    const top = this.layers[this.layers.length - 1], p1 = Math.min(1, top.p + dt / this.fadeSec);
    const room = top.p < 1 ? (1 - p1) / (1 - top.p) : 0;
    for (const l of this.layers) { l.a0 = Math.sqrt(l.p); l.p = l === top ? p1 : l.p * room; l.a1 = Math.sqrt(l.p); }
    const s0 = speedAt(v0), s1 = speedAt(v1);
    const m0 = clamp((v0 - .5) / .12), m1 = clamp((v1 - .5) / .12);   // drone to tape
    if (this.tick++ % (HOP / H) === 0 && (m0 < 1 || m1 < 1)) {
      const pitch = Math.max(FLOOR, s1);
      for (const l of this.layers) if (l.a1 > 0) this.grain(l.t, pitch, l.a1, clamp(1 - v1 / .46));
    }
    const dL = this.olaL, dR = this.olaR;
    for (let i = 0; i < H; i++) {
      const g = Math.cos((m0 + (m1 - m0) * i / H) * Math.PI / 2);
      outL[i] = dL[i] * g; outR[i] = dR[i] * g;
    }
    dL.copyWithin(0, H); dL.fill(0, N - H); dR.copyWithin(0, H); dR.fill(0, N - H);
    for (const l of this.layers) this.tape(l.t, outL, outR, s0, s1, m0, m1, l.a0, l.a1);
    if (p1 >= 1) this.layers = [top];
  }
  tape(t, outL, outR, s0, s1, m0, m1, a0, a1) {
    const { L, R, len } = t; let p = t.pos;
    const silent = m0 === 0 && m1 === 0;
    if (silent) { t.pos = (p + (s0 + s1) / 2 * H) % len; return; }
    for (let i = 0; i < H; i++) {
      const x = i / H, a = p | 0, fr = p - a, b = a + 1 < len ? a + 1 : 0;
      const g = t.gain * Math.sin((m0 + (m1 - m0) * x) * Math.PI / 2) * (a0 + (a1 - a0) * x);
      outL[i] += (L[a] + (L[b] - L[a]) * fr) * g; outR[i] += (R[a] + (R[b] - R[a]) * fr) * g;
      p += s0 + (s1 - s0) * x; if (p >= len) p -= len;
    }
    t.pos = p;
  }
  grain(t, pitch, g, tone) {                   // one window of the drone: keep the spectrum, scatter the phase
    const { L, R, len } = t, re = this.re, im = this.im;
    let p = t.pos - HALF * pitch; p = ((p % len) + len) % len;
    for (let i = 0; i < N; i++) {
      const a = p | 0, fr = p - a, b = a + 1 < len ? a + 1 : 0, w = hann[i];
      re[i] = (L[a] + (L[b] - L[a]) * fr) * w; im[i] = (R[a] + (R[b] - R[a]) * fr) * w;
      p += pitch; if (p >= len) p -= len;
    }
    fft(re, im);
    const { mL, mR } = this, band = new Float32Array(BANDS), fit = new Float32Array(BANDS + 1);
    re[0] = im[0] = re[HALF] = im[HALF] = 0;
    let before = 0, e = 0;
    for (let k = 1; k < HALF; k++) {
      const j = N - k, a = re[k], b = im[k], c = re[j], d = im[j];
      const l = mL[k] = Math.hypot(a + c, b - d) / 2, r = mR[k] = Math.hypot(b + d, c - a) / 2, q = l * l + r * r;
      band[slot[k]] += q; before += q;
    }
    for (let b = 0; b < BANDS; b++) fit[b] = Math.pow(clamp(Math.sqrt(WANT[b] / 3.4 * before / (band[b] || 1e-12)), .04, 5), tone * .85);
    fit[BANDS] = fit[BANDS - 1];
    for (let k = 1; k < HALF; k++) {
      const j = N - k, s = slot[k], lo = part[k] < .5 ? Math.max(0, s - 1) : s, x = part[k] < .5 ? part[k] + .5 : part[k] - .5;
      const w = fit[lo] + (fit[lo + 1] - fit[lo]) * x, ml = mL[k] * w, mr = mR[k] * w;
      const q = Math.random() * TAU, r = q + (Math.random() - .5) * 2.4;   // related phases: wide but not hollow in mono
      const lr = ml * Math.cos(q), li = ml * Math.sin(q), rr = mr * Math.cos(r), ri = mr * Math.sin(r);
      e += ml * ml + mr * mr;
      re[k] = lr - ri; im[k] = li + rr; re[j] = lr + ri; im[j] = rr - li;
    }
    // inverse through a forward transform: swap in, swap out
    fft(im, re);
    const rms = Math.sqrt(e) || 1e-9;    // time-domain rms per channel of the scattered window
    const natural = rms / N * t.gain;
    const lift = Math.min(30, Math.pow(.09 / Math.max(natural, 1e-6), .75 + .2 * tone));  // even out quiet moments
    const k = g * lift * t.gain / N * 1.15;
    const dL = this.olaL, dR = this.olaR;
    for (let i = 0; i < N; i++) { const w = hann[i] * k; dL[i] += re[i] * w; dR[i] += im[i] * w; }
  }
}
