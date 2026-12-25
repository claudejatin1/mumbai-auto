// The sound of the game: the player's engine and horn, the traffic around them and its horns.
// Every sound is computed here when the game starts. There are no recordings, so there is nothing to download or license.

const RATE = 24000, TAU = 2 * Math.PI, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const PHONE = matchMedia('(pointer:coarse)').matches, VOICES = PHONE ? 6 : 10;      // how many vehicles near the player are heard one by one

// An engine is a row of explosions, each one ringing in the exhaust and body. idle, max: explosions per second.
// ring: [Hz, seconds until it fades, strength]. Small speakers play almost nothing below 200 Hz, so every engine also rings higher up. hiss: noise in each explosion, [strength, seconds]. rough: how uneven it runs.
const ENGINES = {
  auto: { idle: 12, max: 46, ring: [[95, .03, 1], [210, .022, .9], [430, .014, .9], [880, .008, .65], [1700, .004, .35]], hiss: [.5, .008], rough: .16, gears: [.2, .42, .7, 1] },
  scooter: { idle: 15, max: 62, ring: [[120, .02, .8], [260, .015, .8], [560, .009, .5], [1150, .005, .2]], hiss: [.3, .006], rough: .1 },
  bike: { idle: 12, max: 74, ring: [[85, .03, 1], [175, .025, 1], [360, .015, .65], [740, .008, .35], [1500, .004, .14]], hiss: [.3, .006], rough: .12, gears: [.17, .34, .54, .76, 1] },
  car: { idle: 26, max: 105, ring: [[90, .02, 1], [190, .014, .6], [400, .008, .25], [820, .004, .1]], hiss: [.16, .01], rough: .05, gears: [.2, .42, .7, 1] },
  diesel: { idle: 20, max: 72, ring: [[70, .035, 1], [150, .025, .9], [320, .012, .5], [1300, .003, .4], [2300, .002, .25]], hiss: [.45, .012], rough: .13, gears: [.15, .3, .5, .74, 1] },
};
// Horns, as notes in Hz sounding together. bright: how strong the high overtones are. Even numbers only, so that the loops close.
const HORNS = {
  auto: { notes: [454, 460], bright: .8 }, scooter: { notes: [520], bright: .7 }, bike: { notes: [404, 410], bright: .75 },
  car: { notes: [406, 508], bright: .6 }, taxi: { notes: [362, 456], bright: .65 }, air: { notes: [184, 232, 276], bright: .72 },
};
// type of vehicle in mumbai-traffic.js or mumbai-vehicles.js: [engine, horn, loudness]
const SOUNDS = { bike: ['bike', 'bike', .8], scooter: ['scooter', 'scooter', .6], scooty: ['scooter', 'scooter', .6], auto: ['auto', 'auto', 1], taxi: ['car', 'taxi', .6], hatch: ['car', 'car', .5], sedan: ['car', 'car', .5], suv: ['car', 'car', .6], tempo: ['diesel', 'car', .8], truck: ['diesel', 'air', 1.4], bus: ['diesel', 'air', 1.4], double: ['diesel', 'air', 1.4] };
const TOP = { bike: 16, scooter: 13, auto: 12, taxi: 15, hatch: 17, sedan: 19, suv: 18, tempo: 13, truck: 12, bus: 13, double: 12 };   // m/s in traffic
// How drivers press the horn: [seconds on, seconds off, pitch] for each press
const PRESSES = [[[.16, 0, 1]], [[.12, .09, 1], [.14, 0, 1]], [[.12, .09, 1], [.12, .09, 1], [.3, 0, 1]], [[.6, 0, 1]]], TUNE = [1, 1.26, 1.5, 1.26, 1, 1.26, 1.5].map(p => [.13, .02, p]);   // the tune is for trucks

const level = (d, rms) => { let q = 0; for (const v of d) q += v * v; const k = rms / Math.sqrt(q / d.length || 1); for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * k); return d; };
/** A loop of an engine firing f times a second. */
function engineLoop(E, f) {
  const n = Math.max(12, Math.round(f * .9)), N = Math.round(n / f * RATE), d = new Float32Array(N);
  for (let i = 0; i < n; i++) {
    const at = Math.round((i + (Math.random() - .5) * E.rough * .5) / n * N), hit = 1 + (Math.random() - .5) * 2 * E.rough;
    const add = (len, g) => { const L = Math.min(N, Math.round(len * RATE)); for (let k = 0; k < L; k++) d[(at + k + N) % N] += g(k / RATE) * Math.min(1, k / 8); };   // wraps round the end, so the loop has no seam
    for (const [hz, fade, amp] of E.ring) { const w = TAU * hz * (1 + (Math.random() - .5) * .03); add(fade * 6, t => amp * hit * Math.sin(w * t) * Math.exp(-t / fade)); }
    let low = 0; add(E.hiss[1] * 6, t => (low += (Math.random() * 2 - 1 - low) * .45) * E.hiss[0] * hit * Math.exp(-t / E.hiss[1]));
  }
  return level(d, .2);
}
function hornLoop({ notes, bright }) {
  const N = RATE / 2, d = new Float32Array(N);
  for (const f of notes) for (let h = 1; h * f < 7000; h++) { const hz = h * f, a = bright ** (h - 1) * (1 + 1.6 * Math.exp(-(((hz - 2300) / 900) ** 2))), p = h * h * .7; for (let i = 0; i < N; i++) d[i] += a * Math.sin(TAU * hz * i / RATE + p); }   // the metal plate of a horn rings loudest around 2 to 3 kHz
  return level(d, .25);
}
/** Noise with the highs taken off, ends blended so that it loops. smooth: 0 to 1, higher is duller. */
function noiseLoop(seconds, smooth) {
  const N = Math.round(seconds * RATE), X = RATE / 4 | 0, r = new Float32Array(N + X), d = new Float32Array(N); let a = 0, b = 0;
  for (let i = 0; i < r.length; i++) { a += (Math.random() * 2 - 1 - a) * (1 - smooth); b += (a - b) * (1 - smooth); r[i] = b; }
  for (let i = 0; i < N; i++) { const k = i < X ? i / X : 1; d[i] = r[i] * Math.sqrt(k) + (i < X ? r[N + i] * Math.sqrt(1 - k) : 0); }
  return level(d, .2);
}
function thud() { const N = RATE * .35 | 0, d = new Float32Array(N); let low = 0; for (let i = 0; i < N; i++) { const t = i / RATE; low += (Math.random() * 2 - 1 - low) * .3; d[i] = Math.sin(TAU * 95 * t * (1 - t)) * Math.exp(-t / .07) + low * 1.3 * Math.exp(-t / .035) + .25 * Math.sin(TAU * 610 * t) * Math.exp(-t / .05); } return level(d, .16); }

/** Follows the gears of an engine: turns the speed (as a share of top speed) into engine speed, about 0 to 1. */
class Gearbox {
  constructor(engine) { this.E = ENGINES[engine]; this.g = 0; this.turn = 0; }
  update(dt, share, gas) {
    const G = this.E.gears; let to;
    if (G) { while (this.g < G.length - 1 && share > G[this.g]) this.g++; while (this.g && share < G[this.g - 1] * .86) this.g--; to = share / G[this.g]; } else to = gas > 0 ? .5 + .5 * share : .75 * share;   // scooters have no gears: the engine jumps up first and the speed follows
    this.turn += (Math.min(1.3, to) - this.turn) * Math.min(1, dt * 8); return Math.max(this.E.idle, this.E.max * this.turn);
  }
}

const CSS = `
#horn{position:fixed;left:calc(50% + 192px);bottom:26px;width:84px;height:72px;padding:0;border-radius:12px;line-height:1.1;font-size:17px;box-shadow:0 0 0 2px #fff8e255;touch-action:none;-webkit-touch-callout:none}
#horn small{display:block;font-size:13px;font-weight:500}#nitro[hidden]~#horn{left:calc(50% + 100px)}
#horn.on{background:var(--y);color:var(--k)}
.touch #horn,.touch #nitro[hidden]~#horn{left:auto;right:calc(14px + var(--sr));bottom:calc(44px + 2 * var(--pad) + var(--sb));width:var(--pad);height:56px;border-radius:16px;opacity:.9}
.touch #nitro[hidden]~#horn{bottom:calc(36px + var(--pad) + var(--sb));height:var(--pad)}.touch #horn small{display:none}
.touch #horn~#spd,.touch.asking #horn~#spd{right:calc(24px + var(--pad) + var(--sr))}
@media(max-height:460px){
body:not(.touch).asking #horn{left:calc(50% + 248px)}body:not(.touch).asking #nitro[hidden]~#horn{left:calc(50% + 156px)}
.touch #horn,.touch #nitro[hidden]~#horn{right:auto;left:calc(30px + 2 * var(--pad) + var(--sl));bottom:calc(26px + var(--sb));height:var(--pad)}
.touch #horn~#spd,.touch.asking #horn~#spd{right:auto}
}
@media(max-height:460px) and (max-width:640px){.touch #nitro:not([hidden])~#horn~#spd,.touch.asking #nitro:not([hidden])~#horn~#spd{left:50%}.touch #horn~#spd #lim{display:none}}
`;

export class GameSound {
  /** Adds the horn button, the H key and the sound button. acts: the element that holds the game's buttons. */
  constructor(acts) {
    this.ctx = null; this.cars = new Map(); this.horns = 0; this.next = 0; this.tick = 0; this.box = null; this.id = ''; this.hurt = 0; this.busy = 0;
    /** Set to true while something else, such as a video, should be easy to hear. */
    this.quiet = false;
    try { this.mute = localStorage.getItem('mumbai-mute') === '1'; } catch { this.mute = false; }
    this.loops = {}; for (const [k, E] of Object.entries(ENGINES)) this.loops[k] = [E.idle * 1.3, E.max * .7].map(f => ({ f, data: engineLoop(E, f) }));
    this.data = { road: noiseLoop(3, .72), city: noiseLoop(5, .9), thud: thud() }; for (const k in HORNS) this.data['horn-' + k] = hornLoop(HORNS[k]);
    this._controls(acts);
    const wake = () => this._wake(); for (const t of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(t, wake, true);   // browsers allow sound only after a tap or a key, and differ in which one counts
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.horn(false); this.ctx?.suspend(); } else if (this.ctx) this._wake(); });
  }
  _controls(acts) {
    const css = document.createElement('style'); css.textContent = CSS; document.head.append(css);
    const b = this.button = document.createElement('button'), key = document.createElement('small'); b.id = 'horn'; b.type = 'button'; key.textContent = 'H'; b.append('Horn', key); b.setAttribute('aria-label', 'Horn'); document.getElementById('spd').before(b);
    let finger = null, last = -1e9; const off = e => { if (e.pointerId === finger) { finger = null; last = performance.now(); this.horn(false); b.blur(); } };
    b.addEventListener('pointerdown', e => { if (finger !== null || e.button) return; finger = e.pointerId; b.setPointerCapture(finger); this.horn(true); }); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, off);
    b.addEventListener('click', () => { if (finger === null && performance.now() - last > 700) { this.horn(true); this.horn(false); } });   // Enter or Space on the button, or a screen reader
    b.addEventListener('contextmenu', e => e.preventDefault());
    addEventListener('keydown', e => { if (e.code === 'KeyH' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && e.target.tagName !== 'INPUT' && !document.body.classList.contains('mapped')) this.horn(true); });
    addEventListener('keyup', e => { if (e.code === 'KeyH') this.horn(false); }); addEventListener('blur', () => { finger = null; this.horn(false); });
    const s = this.toggle = document.createElement('button'); s.id = 'snd'; s.type = 'button'; s.onclick = () => this.setMute(!this.mute); acts.append(s); this._label();
  }
  _label() { this.toggle.textContent = 'Sound: ' + (this.mute ? 'Off' : 'On'); }
  /** Turns all game sound off or on, and remembers it. */
  setMute(on) { this.mute = on; try { localStorage.setItem('mumbai-mute', on ? '1' : '0'); } catch { /* not saved */ } this._label(); this.onMute?.(); if (on) { this.horn(false); this.ctx?.suspend(); } else this._wake(); }

  _wake() {
    if (this.mute || document.hidden) return;
    try { if (!this.ctx) this._build(new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' })); if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); } catch (e) { console.warn('No sound', e); this.mute = true; this._label(); }
  }
  _build(ctx) {
    this.ctx = ctx; const buf = d => { const b = ctx.createBuffer(1, d.length, RATE); b.copyToChannel(d, 0); return b; };
    for (const k in this.loops) for (const l of this.loops[k]) l.buffer = buf(l.data); this.buf = {}; for (const k in this.data) this.buf[k] = buf(this.data[k]);
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -14; limit.ratio.value = 8; limit.attack.value = .004; limit.release.value = .2; limit.connect(ctx.destination); this.out = limit;
    /** For the phone's tones: they stay on while the map is open or a video plays. */
    this.tones = this._gain(1, limit); this.world = this._gain(0, limit); this.traffic = this._gain(1, this.world);
    const cut = ctx.createBiquadFilter(), lift = ctx.createBiquadFilter(); cut.type = 'highpass'; cut.frequency.value = 95; lift.type = 'highshelf'; lift.frequency.value = 320; lift.gain.value = 9; cut.connect(lift); lift.connect(this.world); this.motors = cut; this.engine = this._gain(0, cut);   // less boom and more rattle, so that engines are heard on phone speakers too
    const far = ctx.createBiquadFilter(); far.type = 'lowpass'; far.frequency.value = 1100; far.connect(this.traffic); this.far = far;
    const noise = (name, hz) => { const f = ctx.createBiquadFilter(), g = this._gain(0, this.world), s = this._loop(this.buf[name], f); f.type = 'lowpass'; f.frequency.value = hz; f.connect(g); return { f, g, s }; };
    this.road = noise('road', 900); this.city = noise('city', 1400); this.jet = noise('road', 5000);
  }
  _gain(v, to) { const g = this.ctx.createGain(); g.gain.value = v; g.connect(to); return g; }
  _loop(buffer, to) { const s = this.ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.connect(to); s.start(0, Math.random() * buffer.duration); return s; }
  _pan(to) { if (!this.ctx.createStereoPanner) { const n = this._gain(1, to); return { node: n, set() {} }; } const p = this.ctx.createStereoPanner(); p.connect(to); return { node: p, set: (v, t) => p.pan.setTargetAtTime(v, t, .08) }; }

  /** Hold the player's horn down or let it go. */
  horn(on) {
    this.button.classList.toggle('on', on); const h = this.held;
    if (on) { if (h || this.mute || !this.ctx) return; const g = this._gain(0, this.tones), t = this.ctx.currentTime, s = this._loop(this.buf['horn-' + (SOUNDS[this.id] || SOUNDS.auto)[1]], g); g.gain.setTargetAtTime(.5, t, .008); s.playbackRate.setValueAtTime(.94, t); s.playbackRate.linearRampToValueAtTime(1, t + .05); this.held = { g, s, t }; }
    else if (h) { const t = Math.max(this.ctx.currentTime, h.t + .13); h.g.gain.setTargetAtTime(0, t, .018); h.s.stop(t + .15); h.s.onended = () => h.g.disconnect(); this.held = null; }   // even a quick tap is heard
  }
  /** Someone in traffic uses the horn. p: from _hear(). */
  _honk(car, p) {
    const [, horn, loud] = SOUNDS[car.type], c = this.ctx, pan = this._pan(p.d > 45 ? this.far : this.traffic), g = this._gain(0, pan.node), s = this._loop(this.buf['horn-' + horn], g), press = horn === 'air' && Math.random() < .3 ? TUNE : PRESSES[Math.random() * PRESSES.length | 0];
    const own = .93 + car.seed * .14, vol = .34 * Math.sqrt(loud) / (1 + (p.d / 24) ** 1.15); let t = c.currentTime + .02; pan.set(p.side, 0);
    for (const [on, off, pitch] of press) { s.playbackRate.setValueAtTime(own * pitch, t); g.gain.setTargetAtTime(vol, t, .01); g.gain.setTargetAtTime(0, t + on, .015); t += on + off + (off ? 0 : .1); }
    this.horns++; s.stop(t + .1); s.onended = () => { this.horns--; pan.node.disconnect(); };
  }
  _hear(o, L) { const x = o.x - L.x, y = o.y - L.y, z = o.z - L.z, d = Math.hypot(x, y, z); return { d, side: clamp((x * L.rx + z * L.rz) / (d + 4), -1, 1) * .85, dx: x / (d || 1), dz: z / (d || 1) }; }

  /**
   * Call every frame. me: {x, y, z, h, v, gas, hit, boost}, gas -1 to 1, boost 0 to 1. car: from createVehicle(). cars: MumbaiTraffic.cars. camera: where the player looks from.
   */
  update(dt, me, car, cars, camera) {
    const c = this.ctx; if (!c || this.mute || c.state !== 'running') return; const t = c.currentTime, speed = Math.abs(me.v), E = SOUNDS[car.id] ? car.id : 'auto';
    if (this.id !== E) this._mount(E);
    const share = speed / car.spec.top, fire = this.box.update(dt, share, me.gas), k = clamp((fire / this.box.E.max - .3) / .45, 0, 1), load = me.gas > 0 ? 1 : .62; this.wait = (this.wait ?? 0) - dt; this.hurt -= dt;
    if (me.hit && this.hurt <= 0) { this.hurt = .6; const s = c.createBufferSource(), g = this._gain(Math.min(.8, .3 + speed / 35), this.world); s.buffer = this.buf.thud; s.connect(g); s.start(); s.onended = () => g.disconnect(); }
    if (this.wait > 0) return; this.wait = .05;                                      // twenty times a second is smooth enough, the sound glides in between
    const set = (p, v, s = .06) => p.setTargetAtTime(v, t, s), M = camera.matrixWorld.elements, away = Math.hypot(camera.position.x - me.x, camera.position.y - me.y, camera.position.z - me.z);
    set(this.world.gain, this.quiet ? .3 : 1, .25);
    for (const [i, l] of this.motor.entries()) { set(l.s.playbackRate, fire / l.f, .03); set(l.g.gain, Math.sqrt(i ? k : 1 - k)); }
    set(this.engine.gain, .55 * SOUNDS[E][2] * load * (.35 + .65 * Math.min(1, fire / this.box.E.max)) / (1 + away / 28));
    set(this.road.g.gain, .3 * Math.min(1.3, (speed / 26) ** 1.4)); set(this.road.f.frequency, 500 + speed * 55); set(this.jet.g.gain, .55 * me.boost); set(this.jet.s.playbackRate, .8 + .7 * me.boost);

    // the traffic, heard from halfway between the camera and the player
    const L = { x: (me.x + camera.position.x) / 2, y: (me.y + camera.position.y) / 2, z: (me.z + camera.position.z) / 2, rx: M[0], rz: M[2] }, vx = -Math.sin(me.h) * me.v, vz = -Math.cos(me.h) * me.v;
    if (--this.tick <= 0) { this.tick = 4; this._choose(cars, L, me); }
    for (const [o, v] of this.cars) {
      const p = this._hear(o, L), [, , loud] = SOUNDS[o.type], f = v.box.update(.05, o.v / TOP[o.type], o.acc > 0 ? 1 : 0), near = (vx - o.fx * o.v) * p.dx + (vz - o.fz * o.v) * p.dz;   // near: how fast the two come together, for the change in pitch
      set(v.s.playbackRate, f / v.f * (.96 + o.seed * .1) * clamp(1 + near / 340, .85, 1.15), .05); v.p.set(p.side, t); set(v.g.gain, v.on ? .5 * loud * (o.acc > .2 ? 1 : .7) * o.fade / (1 + (p.d / 9) ** 1.7) : 0, .12);
    }
  }
  /** Call instead of update() while the game stands still, such as on the full map. */
  rest() { if (this.ctx && !this.resting) { this.resting = true; this.horn(false); this.world.gain.setTargetAtTime(0, this.ctx.currentTime, .08); setTimeout(() => { this.resting = false; }, 500); } }

  _mount(id) {                                                               // the engine of the vehicle the player drives: a slow loop and a fast one, blended
    this.horn(false); for (const l of this.motor || []) { l.s.stop(); l.g.disconnect(); } this.id = id; const e = SOUNDS[id][0]; this.box = new Gearbox(e);
    this.motor = this.loops[e].map(l => { const g = this._gain(0, this.engine); return { g, f: l.f, s: this._loop(l.buffer, g) }; });
  }
  _choose(cars, L, me) {                                                     // five times a second: who is heard, how busy it is, and who honks
    const c = this.ctx, t = c.currentTime, near = [], angry = []; let hum = 0, sum = 0;
    for (const o of cars) {
      const p = this._hear(o, L); if (p.d > 170) continue; hum += (.35 + Math.min(1, o.v / 8)) * SOUNDS[o.type][2] / (1 + (p.d / 40) ** 2); if (o.dying) continue; if (p.d < 60) near.push([p.d / SOUNDS[o.type][2] * (this.cars.get(o)?.on ? .75 : 1), o]);   // those already heard stay a little longer
      const dx = me.x - o.x, dz = me.z - o.z, ahead = dx * o.fx + dz * o.fz, blocked = Math.abs(me.v) < 1 && ahead > 0 && ahead < 9 && Math.abs(dx * o.fz - dz * o.fx) < 1.6 && o.v < 1;
      const w = blocked ? .22 : o.still > 1.5 ? .035 : o.acc < -2.5 && o.v > 2 ? .06 : .005; sum += w; angry.push([sum, o, p]);   // the player is in the way, a jam, braking hard, or just because
    }
    near.sort((a, b) => a[0] - b[0]); const want = new Set(near.slice(0, VOICES).map(n => n[1]));
    for (const [o, v] of this.cars) { v.on = want.has(o) && !v.end; if (!v.on) { v.end ??= t + .6; if (t > v.end) { v.s.stop(); v.p.node.disconnect(); this.cars.delete(o); } } }
    for (const o of want) if (!this.cars.has(o) && this.cars.size < VOICES + 4) { const e = SOUNDS[o.type][0], l = this.loops[e][o.v > TOP[o.type] * .3 ? 1 : 0], p = this._pan(this.motors), g = this._gain(0, p.node), box = new Gearbox(e); box.update(1, o.v / TOP[o.type], 0); p.set(this._hear(o, L).side, 0); this.cars.set(o, { on: true, g, p, f: l.f, s: this._loop(l.buffer, g), box }); }
    this.busy = hum; this.city.g.gain.setTargetAtTime(.26 * hum / (hum + 14), t, .5);
    if (t > this.next && this.horns < 4 && angry.length && Math.random() < Math.min(1.5, sum) * .2) { const r = Math.random() * sum, h = angry.find(a => a[0] >= r); this._honk(h[1], h[2]); this.next = t + .15 + Math.random() * .4; }
  }
}
