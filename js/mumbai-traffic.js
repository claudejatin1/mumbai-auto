// Mumbai traffic for Three.js: vehicles that drive the MumbaiRoads network around the player.
// They keep left, follow each other, filter through gaps, stop at signals, give way and avoid the player.
import * as THREE from 'three';
import { FLAG } from './mumbai-roads.js';
import { NIGHT, glowPoints, groundLight, beamShape } from './mumbai-daylight.js';

const HASH = 25, SEE = 45, CYCLE = 52;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, rnd = (a, b) => a + Math.random() * (b - a), pick = a => a[Math.random() * a.length | 0];
// share of traffic per road class: motorway, trunk, primary, secondary, tertiary, unclassified, residential, living street, service, track
const BUSY = [1, 1, 1, .9, .65, .35, .22, .1, 0, 0];
const PAINT = [0xf2f2ee, 0xf2f2ee, 0xe8e8e4, 0xb9bcbe, 0x8d9194, 0x34373b, 0x7c1518, 0xb3201f, 0x1f3f74, 0x5b4632];
const BIKES = [0x15161a, 0x15161a, 0xa01818, 0x1d3f8a, 0x4a4d52, 0xc9c9c6], TRUCKS = [0xd9651b, 0xc8361f, 0xe0a21c, 0x23669a, 0x2f7a4d];
// l, w, h: size in metres. v: top speed m/s. a: acceleration. cls: narrowest road class used. mix: share [island city, suburbs]
const TYPES = {
  bike: { l: 2, w: .75, h: 1.65, v: 16, a: 2.8, cls: 9, mix: [22, 24], colors: BIKES },
  scooter: { l: 1.8, w: .7, h: 1.65, v: 13, a: 2.2, cls: 9, mix: [12, 13], colors: PAINT },
  auto: { l: 2.7, w: 1.35, h: 1.85, v: 12, a: 1.7, cls: 9, mix: [0, 27] },            // autos are not allowed in the island city
  taxi: { l: 3.7, w: 1.55, h: 1.6, v: 15, a: 2, cls: 9, mix: [24, 4] },
  hatch: { l: 3.7, w: 1.6, h: 1.5, v: 17, a: 2.2, cls: 9, mix: [13, 10], colors: PAINT },
  sedan: { l: 4.3, w: 1.7, h: 1.48, v: 19, a: 2.4, cls: 7, mix: [10, 6], colors: PAINT },
  suv: { l: 4.4, w: 1.8, h: 1.75, v: 18, a: 2.2, cls: 7, mix: [8, 6], colors: PAINT },
  tempo: { l: 3.9, w: 1.55, h: 1.9, v: 13, a: 1.5, cls: 6, mix: [4, 5], colors: PAINT },
  truck: { l: 7.4, w: 2.35, h: 2.9, v: 12, a: 1, cls: 4, mix: [2, 4], colors: TRUCKS },
  bus: { l: 10.5, w: 2.5, h: 3.1, v: 13, a: 1.1, cls: 4, mix: [5, 4] },
  double: { l: 9.8, w: 2.5, h: 4.4, v: 12, a: 1, cls: 3, mix: [2, .7] },
};
const NAMES = Object.keys(TYPES);

export class MumbaiTraffic {
  /** @param {import('./mumbai-roads.js').MumbaiRoads} roads  @param {{count?:number, radius?:number}} opts count: most vehicles at once, radius: how far away they exist, metres */
  constructor(roads, opts = {}) {
    this.roads = roads; this.max = opts.max ?? 900; this.count = opts.count ?? 600; this.radius = opts.radius ?? 550;
    this.group = new THREE.Group(); this.group.name = 'traffic'; this.cars = []; this.grid = new Map(); this.signals = new Map(); this.stops = new Map();
    this.time = 0; this.scan = 0; this.fresh = true; this.me = { player: true, l: 2.7, w: 1.35, h: 1.9, v: 0, x: 0, y: 0, z: 0, fx: 0, fz: -1, still: 0, bold: 0, polite: false }; this.table = { edges: [], sum: [], room: 0 };
    this.island = roads.toGame(72.90, 19.042); this._near = []; this._materials(); this._meshes();
  }
  /** Change how many vehicles are on the road. 0 clears it. */
  setCount(n) { this.count = Math.min(n, this.max); if (this.cars.length > this.count) { for (const c of this.cars.slice(this.count)) c.dying = true; } }
  /** Size of the player's vehicle in metres: {l, w, h}. */
  setPlayer(size) { Object.assign(this.me, size); }
  /** Call after teleporting: traffic is laid out again around the new place. */
  reset() { this.cars.length = 0; this.signals.clear(); this.stops.clear(); this.scan = 0; this.fresh = true; }

  /** Call every frame. player: {x, y, z, h, v} with heading h as in the demo (0 = north), auto: true when it drives itself. camera decides where new vehicles may appear. */
  update(dt, player, camera = null) {
    const me = this.me; me.x = player.x; me.y = player.y; me.z = player.z; me.v = Math.abs(player.v); const back = player.v < 0 ? -1 : 1; me.fx = -Math.sin(player.h) * back; me.fz = -Math.cos(player.h) * back;
    me.polite = !!player.auto; me.bold -= dt; me.still = me.v < .4 && !me.red ? me.still + dt : 0; if (me.polite && me.still > 3 && me.bold <= -3) me.bold = 3;   // a self-driving player loses patience like everyone else
    if (Math.hypot(me.x - (me.ax ?? 1e9), me.z - (me.az ?? 1e9)) > 3 || (me.red && me.polite)) { me.ax = me.x; me.az = me.z; me.stuck = 0; } else if ((me.stuck += dt) > 35) {   // longer than any red light: a knot that will not undo itself, so take out whoever blocks the player
      me.stuck -= 1.5; let hit = null, near = 14; for (const c of this._around(me.x, me.z)) { if (c.player || c.dying || c.v > .5 || Math.abs(c.y - me.y) > 2) continue; const q = this._box(me, c); if (q.f > 0 && Math.abs(q.side) < q.half + .3 && q.gap < near) { near = q.gap; hit = c; } } if (hit) hit.dying = true;
    }
    this.time += dt; if ((this.scan -= dt) <= 0) { this.scan = 1; this._scan(); }
    this._spawn(camera);
    this.grid.clear(); this._put(me); for (const c of this.cars) this._put(c);
    for (const c of this.cars) this._think(c, dt);
    for (const c of this.cars) this._move(c, dt);
    for (let i = this.cars.length; i--;) if (this.cars[i].gone) { this.cars[i] = this.cars[this.cars.length - 1]; this.cars.pop(); }
    this._draw(camera);
  }

  // ---------------------------------------------------------------- queries for the game
  /** Pushes a circle of radius r out of vehicles. Returns {x, z, car} or null. brake: vehicles that were hit also slow down. */
  collide(x, z, r = .8, y = 0, brake = true) {
    let hit = null;
    for (const c of this._around(x, z)) {
      if (c.player || Math.abs(c.y - y) > 2) continue; const dx = x - c.x, dz = z - c.z, f = dx * c.fx + dz * c.fz, s = dx * c.fz - dz * c.fx, hl = c.l / 2 + r, hw = c.w / 2 + r; if (Math.abs(f) >= hl || Math.abs(s) >= hw) continue;
      const pf = hl - Math.abs(f), ps = hw - Math.abs(s); if (pf < ps) { const k = pf * (f < 0 ? -1 : 1); x += c.fx * k; z += c.fz * k; } else { const k = ps * (s < 0 ? -1 : 1); x += c.fz * k; z -= c.fx * k; }
      if (brake) c.v = Math.min(c.v, 1); hit = c;
    }
    return hit && { x, z, car: hit };
  }
  /** Speed (m/s) at which the player can still stop for the vehicle or red light ahead. near is the result of roads.nearest(). */
  safeSpeed(near = null) {
    const m = this.me; let gap = Infinity, v = 0;
    for (const c of this._around(m.x, m.z, 2)) { if (c.player || Math.abs(c.y - m.y) > 2) continue; const q = this._box(m, c); if (q.f > 0 && !(m.polite && this._first(m, c, q)) && !(m.bold > 0 && (q.k < .7 || (q.gap < .3 && q.k < .93))) && q.gap < gap && Math.abs(q.side) < q.half) { gap = q.gap; v = Math.max(0, q.v); } }
    m.red = false; let top = gap < .3 ? v * .6 : gap < 40 ? v + Math.sqrt(6 * Math.max(0, gap - 1.2)) : Infinity;
    if (near) { const d = near.dirX * m.fx + near.dirZ * m.fz > 0 ? 1 : -1, k = near.edge.id * 2 + (d < 0 ? 1 : 0), st = this.stops.get(k); if (st && this.light(st.sig) !== 'green') { const D = st.at - (d > 0 ? near.s : near.edge.length - near.s); if (D > -1 && !(D < 3 && m.v > 6)) m.red = D < 40, top = Math.min(top, Math.sqrt(6 * Math.max(0, D - 1.5))); } }
    return top;
  }
  /** 'green', 'amber' or 'red' for a signal from this.signals. */
  light(s) { const half = CYCLE / 2; let t = (this.time + s.offset + (s.axis ? half : 0)) % CYCLE; if (t < 0) t += CYCLE; return t < half - 5 ? 'green' : t < half - 2 ? 'amber' : 'red'; }

  // ---------------------------------------------------------------- where vehicles can be
  _scan() {                                                                 // once a second: usable roads and signals near the player
    const { x, z } = this.me, R = this.radius, edges = [], sum = []; let t = 0, room = 0;
    for (const e of this.roads.edges.values()) {
      const m = e.x.length >> 1, d = Math.hypot(e.x[m] - x, e.z[m] - z); if (d - e.length / 2 > R || !this._usable(e) || !BUSY[e.cls]) continue;
      const w = Math.min(e.length, 2 * R) * Math.max(1, e.lanesF + e.lanesB) * BUSY[e.cls]; room += w; t += w / (.15 + Math.min(1, d / R)); edges.push(e); sum.push(t);
    }
    this.table = { edges, sum, room: room / 11 };
    for (const [k, s] of this.signals) if (this.roads.edges.get(s.edge.id) !== s.edge || Math.hypot(s.x - x, s.z - z) > R + 250) this.signals.delete(k);   // also when its road was unloaded, as happens while jumping to another place
    for (const p of this.roads.pointsNear(x, z, R + 100)) {
      if (p.kind !== 'traffic_signals') continue; const k = p.x + '_' + p.z, e = this.roads.edges.get(p.edge); if (this.signals.has(k) || !e) continue;
      const n = this.roads.nearest(p.x, p.z, p.y, { range: 6, filter: q => q === e }); if (!n) continue;
      let lead = null; for (const s of this.signals.values()) if (Math.hypot(s.x - p.x, s.z - p.z) < 70 && Math.abs(s.y - p.y) < 3) { lead = s.lead; break; }
      const s = { x: p.x, y: p.y, z: p.z, edge: e, s: n.s, dirX: n.dirX, dirZ: n.dirZ }; s.lead = lead || s; s.offset = -(s.lead.x + s.lead.z) * .06; s.axis = this._axis(s.lead, n.dirX, n.dirZ); this.signals.set(k, s);
    }
    this.stops.clear();
    const stop = (e, dir, at, sig) => { const k = e.id * 2 + (dir < 0 ? 1 : 0), o = this.stops.get(k); at = Math.min(at, e.length - this._trim(e, dir > 0 ? e.b : e.a)); if (!o || o.at > at) this.stops.set(k, { at, sig }); };
    for (const s of this.signals.values()) {
      const e = s.edge, L = e.length, node = s.s < 2 ? e.a : s.s > L - 2 ? e.b : null;
      if (node !== null) { for (const q of this.roads.edgesAt(node)) { const dir = q.b === node ? 1 : -1, u = this.roads.pointAt(q, dir > 0 ? q.length : 0); stop(q, dir, q.length, { ...s, axis: this._axis(s.lead, u.dirX, u.dirZ) }); } continue; }
      const f = L - s.s < 40, b = s.s < 40; if (f || !b) stop(e, 1, s.s, s); if ((b || !f) && !(e.flags & FLAG.oneway)) stop(e, -1, L - s.s, s);
    }
    const inside = [];                                                      // big junctions have signals on their inner links too: whoever got in may clear out
    for (const [k, st] of this.stops) { const e = this.roads.edges.get(k >> 1), from = k & 1 ? e.b : e.a; if (e.length < 45 && this.roads.edgesAt(from).some(q => q !== e && this.stops.get(q.id * 2 + (q.b === from ? 0 : 1))?.sig.lead === st.sig.lead)) inside.push(k); }
    for (const k of inside) this.stops.delete(k);
  }
  _axis(lead, dx, dz) { return Math.abs(lead.dirX * dx + lead.dirZ * dz) < .707 ? 1 : 0; }
  _usable(e) { return e.flags & FLAG.main && !(e.flags & (FLAG.private | FLAG.unpaved)) && e.cls < 9 && e.length > 1; }
  _trim(e, node) {                                                          // vehicles leave the road this far before a junction and curve into the next one
    const es = this.roads.edgesAt(node); if (es.length < 3) return Math.min(3, e.length * .3);
    let w = 0; for (const q of es) if (q !== e) w = Math.max(w, q.width / 2); return Math.min(w + 2, e.length * .45);
  }
  _span(e, dir, W) {                                                        // sideways room for a vehicle of width W, measured to the left of its direction
    const hw = e.width / 2; if (!(e.flags & FLAG.oneway) && !e.lanesB) { const o = Math.min(e.width / 4, 1.2); return [o, Math.max(o, hw - W / 2 - .2)]; }
    const n = dir > 0 ? e.lanesF : e.lanesB, lo = hw - n * e.width / (e.lanesF + e.lanesB) + W / 2 + .15, hi = hw - W / 2 - .3; return lo < hi ? [lo, hi] : [(lo + hi) / 2, (lo + hi) / 2];
  }
  _at(e, dir, s, o) { const p = this.roads.pointAt(e, dir > 0 ? s : e.length - s, dir * o); if (dir < 0) { p.dirX *= -1; p.dirZ *= -1; } return p; }

  _spawn(camera) {
    const T = this.table, want = Math.min(this.count, T.room | 0), { x, z } = this.me; if (!T.edges.length) return;
    const tries = this.fresh ? want * 4 : 6; if (this.fresh) { this.grid.clear(); this._put(this.me); } const near = this.fresh ? 9 : 260;
    const look = camera && camera.getWorldDirection(this._dir ??= new THREE.Vector3());
    for (let q = 0; q < tries && this.cars.length < want; q++) {
      const r = Math.random() * T.sum[T.sum.length - 1]; let lo = 0, hi = T.sum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (T.sum[m] < r) lo = m + 1; else hi = m; }
      const e = T.edges[lo], dir = e.flags & FLAG.oneway || Math.random() < .5 ? 1 : -1, name = this._type(e, x, z), t = TYPES[name], s0 = this._trim(e, dir > 0 ? e.a : e.b), s1 = e.length - this._trim(e, dir > 0 ? e.b : e.a); if (s1 - s0 < 2) continue;
      const s = rnd(s0, s1), [a, b] = this._span(e, dir, t.w), o = this._lane(e, dir, t, a, b), p = this._at(e, dir, s, o), d = Math.hypot(p.x - x, p.z - z);
      const hidden = look && (p.x - x) * look.x + (p.z - z) * look.z < -10; if (d > this.radius || d < (hidden ? 45 : near)) continue;
      const c = { type: name, l: t.l, w: t.w, h: t.h, e, dir, s, o, to: o, link: null, next: null, seed: Math.random(), color: t.colors ? pick(t.colors) : 0xffffff, eager: rnd(.8, 1.12), a: t.a, wait: 0, still: 0, mind: rnd(0, 1), bold: 0, brake: 0, roll: 0, fade: this.fresh ? 1 : 0, see: 1, acc: 0 };
      c.v = Math.min(t.v, e.speed / 3.6) * rnd(.4, .8); c.px = p.x; c.py = p.y; c.pz = p.z; c.fx = p.dirX; c.fz = p.dirZ; c.fy = 0; c.rx = p.x - p.dirX * t.l * .6; c.ry = p.y; c.rz = p.z - p.dirZ * t.l * .6; this._centre(c);
      if (this._around(c.x, c.z).some(j => Math.abs(j.y - c.y) < 3 && this._touch(c, j, 1.5))) continue;
      this._put(c); this.cars.push(c); this._choose(c);
    }
    if (this.cars.length || !this.roads.busy) this.fresh = false;
  }
  _lane(e, dir, t, a, b) { const n = Math.max(1, dir > 0 ? e.lanesF : e.lanesB); return t.l > 6 ? b - Math.random() * .4 : clamp(a + (b - a) * ((Math.random() * n | 0) / Math.max(1, n - 1) || 0) + rnd(-.4, .4), a, b); }
  _type(e, x, z) {
    const city = e.x[0] < this.island.x && e.z[0] > this.island.z ? 0 : 1; const ok = n => e.cls <= TYPES[n].cls && (TYPES[n].w < 2 || e.width > 7 || e.flags & FLAG.oneway); let sum = 0; for (const n of NAMES) if (ok(n)) sum += TYPES[n].mix[city];
    let r = Math.random() * sum; for (const n of NAMES) if (ok(n) && (r -= TYPES[n].mix[city]) <= 0) return n; return 'hatch';
  }
  _choose(c) {                                                              // pick the next road at the end of this one
    const n = c.dir > 0 ? c.e.b : c.e.a, end = this._at(c.e, c.dir, c.e.length, 0), t = TYPES[c.type]; let sum = 0; const opt = [];
    for (const e of this.roads.edgesAt(n)) for (const dir of e.a === n && e.b === n ? [] : [e.a === n ? 1 : -1]) {
      if (e === c.e || (dir < 0 && e.flags & FLAG.oneway) || !this._usable(e)) continue; const p = this._at(e, dir, 0, 0), k = p.dirX * end.dirX + p.dirZ * end.dirZ, left = p.dirX * end.dirZ - p.dirZ * end.dirX; if (k < -.85) continue;
      const w = (k > .8 ? 5 : k > .3 ? 2 : 1) * (BUSY[e.cls] + .03) * (e.cls <= t.cls ? 1 : .02); sum += w; opt.push({ e, dir, k, left, w });
    }
    let r = Math.random() * sum, got = null; for (const q of opt) if ((r -= q.w) <= 0) { got = q; break; } got ??= opt[0];
    if (!got && !(c.e.flags & FLAG.oneway)) got = { e: c.e, dir: -c.dir, k: -1, left: -.1 };     // dead end: turn round
    c.next = got || null; c.node = n; c.deg = this.roads.edgesAt(n).length; c.end = c.e.length - this._trim(c.e, n); if (!got) return;
    const [a, b] = this._span(c.e, c.dir, c.w), [a2, b2] = this._span(got.e, got.dir, c.w), f = b > a ? clamp((c.to - a) / (b - a), 0, 1) : Math.random(); got.o = a2 + (b2 - a2) * f; got.s = this._trim(got.e, got.dir > 0 ? got.e.a : got.e.b); got.turn = got.k > .8 ? 0 : got.left > 0 ? 1 : -1;
    got.v = got.k > .97 ? 99 : clamp(4 + 9 * Math.max(0, got.k), 3.2, 12);
  }
  _link(c) {                                                                // curve from the end of one road to the start of the next
    const n = c.next, A = this._at(c.e, c.dir, c.end, c.o), B = this._at(n.e, n.dir, n.s, n.o), d = Math.hypot(B.x - A.x, B.z - A.z), h = d * (.39 + .27 * Math.max(0, -n.k)), p = [], N = 10; let L = 0;
    for (let i = 0; i <= N; i++) { const t = i / N, u = 1 - t, a = u * u * u, b = 3 * u * u * t, g = 3 * u * t * t, k = t * t * t; const q = [a * A.x + b * (A.x + A.dirX * h) + g * (B.x - B.dirX * h) + k * B.x, A.y + (B.y - A.y) * t, a * A.z + b * (A.z + A.dirZ * h) + g * (B.z - B.dirZ * h) + k * B.z, 0]; if (i) { const o = p[i - 1]; L += Math.hypot(q[0] - o[0], q[2] - o[2]); } q[3] = L; p.push(q); }
    return { p, len: L, u: 0, key: c.e.id * 2 + (c.dir < 0 ? 1 : 0) };
  }

  // ---------------------------------------------------------------- driving
  _put(c) { const k = Math.floor(c.x / HASH) * 65536 + Math.floor(c.z / HASH), l = this.grid.get(k); if (l) l.push(c); else this.grid.set(k, [c]); }
  _around(x, z, r = 1) { const o = [], i = Math.floor(x / HASH), j = Math.floor(z / HASH); for (let a = i - r; a <= i + r; a++) for (let b = j - r; b <= j + r; b++) { const l = this.grid.get(a * 65536 + b); if (l) for (const c of l) o.push(c); } return o; }
  _touch(a, b, m = 0) { const q = this._box(a, b); return q && Math.abs(q.side) < q.half + m * .2 && q.gap < m && q.gap > -(a.l + q.len + m); }
  _box(a, b) {                                                              // b seen from a: gap ahead of the bumper, sideways offset, speed along a's heading
    const dx = b.x - a.x, dz = b.z - a.z, f = dx * a.fx + dz * a.fz, k = a.fx * b.fx + a.fz * b.fz, s = Math.abs(a.fx * b.fz - a.fz * b.fx), hl = (Math.abs(k) * b.l + s * b.w) / 2, hw = (s * b.l + Math.abs(k) * b.w) / 2;
    return { f, gap: f - hl - a.l / 2, side: dx * a.fz - dz * a.fx, half: hw + a.w / 2 + .15, len: 2 * hl, v: b.v * k, k };
  }
  _first(a, b, q) {                                                         // both see the other in front (merging, crossing): the one further along goes first
    if (b.player && !b.polite || q.gap > 2) return false; const back = (a.x - b.x) * b.fx + (a.z - b.z) * b.fz; return back > 0 && (q.f < back || (q.f === back && a.seed > b.seed));
  }
  _sense(c) {                                                               // everything that matters ahead of and beside c
    const out = this._near; out.length = 0; const key = c.e.id * 2 + (c.dir < 0 ? 1 : 0), nk = c.next ? c.next.e.id * 2 + (c.next.dir < 0 ? 1 : 0) : -1, L = c.link, pos = L ? L.u : c.s, left = L ? L.len - L.u : c.end - c.s, reach = 7 + c.v * 1.3;
    for (const j of this._around(c.x, c.z, c.v > 9 ? 2 : 1)) {
      if (j === c || Math.abs(j.y - c.y) > 2.5) continue; let D = null, side = 0;
      if (!j.player) {
        const jk = j.e.id * 2 + (j.dir < 0 ? 1 : 0);
        if (jk === key && !j.link === !L) { if (!L || (j.next && j.next.e === c.next.e)) { D = (L ? j.link.u : j.s) - pos; side = L ? NaN : j.o - c.o; } }
        else if (!L && jk === key && j.link && j.next && c.next && j.next.e === c.next.e) { D = left + j.link.u; side = j.o - c.o; }
        else if (jk === nk && !j.link) { D = left + (L ? 0 : c.end > 0 ? 4 : 0) + j.s - c.next.s; side = j.o - (c.next.o ?? 0); if (D < 15) D = null; }
      }
      const b = this._box(c, j);
      if (D !== null && Math.abs(D) < SEE) { if (side !== side) side = b.side; out.push({ f: D - .35 * (j.l - c.l), gap: D - .85 * j.l - .15 * c.l, side, half: (c.w + j.w) / 2 + .15, len: j.l, v: j.v, j, path: true }); continue; }
      if (b.k < -.5 && !j.player || b.gap > reach || b.gap < -(c.l + b.len + 4)) continue;
      out.push({ f: b.f, gap: b.gap, side: b.side, half: b.half, len: b.len, v: Math.max(0, b.v), j, path: false, cross: b.k < .7 || (b.gap < .3 && b.k < .93), first: this._first(c, j, b) });
    }
    return out;
  }
  _think(c, dt) {
    const t = TYPES[c.type], e = c.link ? c.next.e : c.e, near = this._sense(c); let v0 = Math.min(t.v, Math.max(6, e.speed / 3.6 * 1.05)) * c.eager, gap = Infinity, lv = 0, a;
    if (c.link) v0 = Math.min(v0, c.next.v); else if (c.next) v0 = Math.min(v0, Math.sqrt(c.next.v ** 2 + 4 * Math.max(0, c.end - c.s)));
    let lead = null;
    for (const n of near) {
      if (Math.abs(n.side) >= n.half || n.f <= 0 || n.first) continue;                               // whoever is behind gives way
      if (c.bold > 0 && !n.path && n.cross && (n.j.bold <= 0 || n.j.player) && (!n.j.player || n.j.polite)) continue;
      if (n.gap < gap) { gap = n.gap; lv = n.v; lead = n.j; }
    }
    // red lights and giving way
    let hold = Infinity, red = false; const key = c.e.id * 2 + (c.dir < 0 ? 1 : 0), nk = c.next ? c.next.e.id * 2 + (c.next.dir < 0 ? 1 : 0) : -1, front = c.l * .15;
    for (const [k, off] of c.link ? [[nk, c.link.len - c.link.u - (c.next?.s ?? 0)]] : [[key, -c.s], [nk, c.end - c.s + 5]]) {
      const st = this.stops.get(k); if (!st) continue; const D = st.at + off - front, l = this.light(st.sig); if (l === 'green' || D < -.8 || D > 60 || (l === 'amber' && c.v * c.v / 8 > D)) continue; if (D < hold) { hold = D; red = true; }
    }
    if (!c.link && c.deg > 2 && !this.stops.has(key) && c.bold <= 0 && c.next) {
      const D = c.end - c.s - front; if (D < 22 && D > -1.5) for (const { j } of near) {
        if (j.player || j.node !== c.node || j.e === c.e || Math.abs(j.fx * c.fx + j.fz * c.fz) > .75) continue; const Dj = j.link ? 0 : j.end - j.s; if (Dj > 18 || j.v < .4 && !j.link) continue;
        if (j.link || j.e.cls < c.e.cls || (j.e.cls === c.e.cls && Dj < D)) { hold = Math.min(hold, Math.max(0, D)); break; }
      }
    }
    if (hold < gap) { gap = hold; lv = 0; lead = null; } else red = false;
    const s0 = lead?.player ? 1.6 : hold === gap ? .4 : 1.1, want = s0 + Math.max(0, c.v * .75 + c.v * (c.v - lv) / (2 * Math.sqrt(c.a * 3)));
    a = c.a * (1 - (c.v / v0) ** 4 - (gap === Infinity ? 0 : (want / Math.max(.15, gap)) ** 2)); if (gap < .3) a = -9; c.acc = clamp(a, -9, c.a);
    // patience: nobody waits politely for long
    if (c.v < .3 && !red) c.still += dt; else if (c.v > 1.5 || red) c.still = 0; c.bold -= dt; if (c.still > 3 + c.seed * 4 && c.bold <= -3) c.bold = 2.5;
    // look for a better gap to the side
    if ((c.mind -= dt) <= 0 && !c.link) {
      c.mind = rnd(.5, 1.1); const [lo, hi] = this._span(c.e, c.dir, c.w), room = c.end - c.s; if (hi - lo > .3 && room > 3) {
        const free = o => { let g = 45; for (const n of near) { const d = Math.abs(c.o + n.side - o); if (d >= n.half + .1) continue; if (n.gap > .3) g = Math.min(g, n.gap + n.v * 1.2); else if (n.gap > -(c.l + n.len + 1.5) && Math.abs(n.side) > n.half - .2) return -1; } return g; };
        const now = free(c.o), tight = c.v < v0 * .75, st = c.w < 1.5 ? .9 : 1.9; let best = now + (c.l > 6 ? 14 : c.w < 1 ? 1.5 : 5), to = null;
        if (tight && now < 25) for (const o of [c.o - st, c.o + st, c.o - 2 * st, c.o + 2 * st]) if (o > lo - .3 && o < hi + .3) { const g = free(clamp(o, lo, hi)) - (Math.abs(o - c.o) > st * 1.5 ? 2 : 0); if (g > best) { best = g; to = clamp(o, lo, hi); } }
        if (to === null && c.next?.turn && room < 60 && room > 8) { const o = clamp(c.o + c.next.turn * 1.5, lo, hi); if (free(o) > Math.min(6, now)) to = o; }
        if (to === null && Math.random() < .12 && free(clamp(c.o + .25, lo, hi)) > 0) to = clamp(c.o + rnd(-.25, .25), lo, hi);
        if (to !== null) { c.to = to; const n = c.next; if (n) { const [a2, b2] = this._span(n.e, n.dir, c.w); n.o = a2 + (b2 - a2) * clamp((to - lo) / (hi - lo), 0, 1); } }
      }
    }
  }
  _move(c, dt) {
    if (c.dying) { c.fade -= dt * 2; if (c.fade <= 0) c.gone = true; } else c.fade = Math.min(1, c.fade + dt * 1.6);
    c.v = Math.max(0, c.v + c.acc * dt); const step = c.v * dt; c.brake += ((c.acc < -.7 || c.v < .2 ? 1 : 0) - c.brake) * Math.min(1, dt * 10);
    const lat = clamp(c.to - c.o, -1, 1) * Math.min(1.3, c.v * .28) * dt; if (Math.abs(lat) > Math.abs(c.to - c.o)) c.o = c.to; else c.o += lat;
    let left = step;
    for (let q = 0; q < 6 && left > 0; q++) {
      if (c.link) { const r = c.link.len - c.link.u; if (left < r) { c.link.u += left; left = 0; } else { left -= r; const n = c.next; c.e = n.e; c.dir = n.dir; c.s = n.s; c.o = c.to = n.o; c.link = null; this._choose(c); } }
      else { const r = c.end - c.s; if (left < r) { c.s += left; left = 0; } else if (!c.next) { c.v = 0; c.dying = true; left = 0; } else { left -= Math.max(0, r); c.link = this._link(c); } }
    }
    let x, y, z;
    if (c.link) { const p = c.link.p; let i = 1; while (i < p.length - 1 && p[i][3] < c.link.u) i++; const a = p[i - 1], b = p[i], k = (c.link.u - a[3]) / (b[3] - a[3] || 1); x = a[0] + (b[0] - a[0]) * k; y = a[1] + (b[1] - a[1]) * k; z = a[2] + (b[2] - a[2]) * k; }
    else { const p = this._at(c.e, c.dir, c.s, c.o); x = p.x; y = p.y; z = p.z; }
    // the back axle is towed by the front one, so long vehicles swing through corners properly
    const W = c.l * .6; let dx = x - c.rx, dy = y - c.ry, dz = z - c.rz; const d = Math.hypot(dx, dy, dz) || 1; dx /= d; dy /= d; dz /= d; const turn = (dx * c.fz - dz * c.fx);
    c.px = x; c.py = y; c.pz = z; c.rx = x - dx * W; c.ry = y - dy * W; c.rz = z - dz * W; const h = Math.hypot(dx, dz) || 1; c.fx = dx / h; c.fz = dz / h; c.fy = dy; this._centre(c);
    if (c.w < 1 && dt) c.roll += (clamp(turn / dt * c.v * .09, -.45, .45) - c.roll) * Math.min(1, dt * 5);
    const far = Math.hypot(c.x - this.me.x, c.z - this.me.z); if (far > this.radius + 70 || (c.still > 40 && far > 70)) c.dying = true;
  }
  _centre(c) { c.x = c.px - c.fx * c.l * .35; c.z = c.pz - c.fz * c.l * .35; c.y = c.py - c.fy * c.l * .35; }

  // ---------------------------------------------------------------- drawing
  _draw(camera) {
    const seen = {}, low = {}; for (const n of NAMES) seen[n] = low[n] = 0; let sh = 0; this.uniforms.time.value = this.time; const down = camera && camera.position.y < .5; this.uniforms.down.value = down ? 1 : 0; this.matU.stencilFunc = down ? THREE.AlwaysStencilFunc : THREE.EqualStencilFunc;
    const col = this._col ??= new THREE.Color();
    for (const c of this.cars) {
      const g = Math.hypot(c.fx, c.fz, c.fy), zx = -c.fx / g, zy = -c.fy / g, zz = -c.fz / g, h = Math.hypot(zx, zz), rx = zz / h, rz = -zx / h, ux = zy * rz, uy = zz * rx - zx * rz, uz = -zy * rx, k = Math.cos(c.roll), s = Math.sin(c.roll);
      const m = [rx * k + ux * s, uy * s, rz * k + uz * s, 0, ux * k - rx * s, uy * k, uz * k - rz * s, 0, zx, zy, zz, 0, c.x, c.y, c.z, 1];
      const near = c.next && (c.link || c.end - c.s < 35) ? c.next.turn : 0; col.set(c.color);
      const put = (M, i) => { M.instanceMatrix.array.set(m, i * 16); col.toArray(M.instanceColor.array, i * 3); const a = M.geometry.attributes.st.array; a[i * 4] = c.brake; a[i * 4 + 1] = near; a[i * 4 + 2] = c.seed; a[i * 4 + 3] = c.fade * c.see; };
      c.see += ((camera && this._blocks(c, camera.position) ? .16 : 1) - c.see) * .15;
      put(this.mesh[c.type], seen[c.type]++); if (c.y < -.05) put(this.meshU[c.type], low[c.type]++);
      if (c.y > -.05) { const a = this.shade.instanceMatrix.array, o = sh++ * 16, w = c.w * 1.35 * c.fade, l = c.l * 1.2 * c.fade; a.set([rx * w, 0, rz * w, 0, ux, uy, uz, 0, zx * l, zy * l, zz * l, 0, c.x, c.y + .035, c.z, 1], o); }
    }
    for (const n of NAMES) for (const [M, i] of [[this.mesh[n], seen[n]], [this.meshU[n], low[n]]]) { M.count = i; M.visible = i > 0; if (i) for (const a of [M.instanceMatrix, M.instanceColor, M.geometry.attributes.st]) { a.clearUpdateRanges(); a.addUpdateRange(0, i * a.itemSize); a.needsUpdate = true; } }
    this.shade.count = sh; this.shade.instanceMatrix.needsUpdate = true;
    const lamps = this._shine(camera);
    let i = 0; const lens = this.lens, M = this._m ??= new THREE.Matrix4(); // lit signal lamps, sitting in the signal boxes the game draws
    for (const s of this.signals.values()) { if (i >= 200) break; const l = this.light(s), o = s.edge.width / 2 + .8; lens.setMatrixAt(i, M.makeTranslation(s.x + s.dirZ * o, s.y + (l === 'red' ? 5.35 : l === 'amber' ? 5 : 4.65), s.z - s.dirX * o)); lens.setColorAt(i++, col.set(l === 'red' ? 0xff2a1a : l === 'amber' ? 0xffb000 : 0x22ff6a)); lamps?.(M.elements[12], M.elements[13], M.elements[14], col.r * .8, col.g * .8, col.b * .8, 0); }
    this._shone();
    lens.count = i; if (i) { lens.instanceMatrix.needsUpdate = true; lens.instanceColor.needsUpdate = true; }
  }
  /** Headlight beams and the glow of head and tail lamps, after dark. Returns the function that adds a glowing point, or null by day. */
  _shine(camera) {
    this.lit = this.beams = 0; if (!camera || NIGHT.heads.value <= 0) return null; const G = this.glow.geometry.attributes, P = G.position.array, T = G.tint.array, Q = G.seed.array, B = this.beam.instanceMatrix.array, e = camera.position, far = this.radius * .7, on = NIGHT.heads.value;
    const add = (x, y, z, r, g, b, seed) => { const i = this.lit++; P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; T[i * 3] = r; T[i * 3 + 1] = g; T[i * 3 + 2] = b; Q[i] = seed; };
    for (const c of this.cars) {
      const k = c.fade * c.see; if (c.y < -.05 || k < .1 || c.seed * .98 + .01 > on) continue; const h = Math.hypot(c.fx, c.fy, c.fz), fx = c.fx / h, fy = c.fy / h, fz = c.fz / h, ahead = (e.x - c.x) * fx + (e.z - c.z) * fz, d = Math.hypot(e.x - c.x, e.z - c.z), front = ahead > c.l / 2, back = ahead < -c.l / 2, o = c.l / 2 + .06, sx = -fz, sz = fx, big = c.w > 1.2;
      if (front || back) {                                                  // one half is seen at a time; lamps shine mostly straight ahead
        const f = front ? 1 : -1, w = k * Math.min(1, .25 + Math.abs(ahead) / d), x = c.x + fx * o * f, z = c.z + fz * o * f, y = c.y + fy * o * f + (c.h > 2.2 ? .95 : .78), t = front ? [w, w * .9, w * .68] : [(.4 + .5 * Math.min(1, c.brake)) * w, .05 * w, .03 * w];
        for (const s of big && !(front && c.type === 'auto') ? [-.38, .38] : [0]) add(x + sx * c.w * s, y, z + sz * c.w * s, ...t, 0);
      }
      if (d < far) { const a = this.beams++ * 16, W = (big ? 5.5 : 3.6) * k, l = big ? 15 : 11; B.set([sx * W, 0, sz * W, 0, 0, 1, 0, 0, -fx * l, -fy * l, -fz * l, 0, c.x + fx * o, c.y + fy * o + .08, c.z + fz * o, 1], a); }
    }
    return add;
  }
  _shone() {
    const g = this.glow.geometry; g.setDrawRange(0, this.lit); this.glow.visible = this.lit > 0; this.beam.count = this.beams; this.beam.visible = this.beams > 0;
    if (this.lit) for (const a of Object.values(g.attributes)) { a.clearUpdateRanges(); a.addUpdateRange(0, this.lit * a.itemSize); a.needsUpdate = true; } if (this.beams) { const a = this.beam.instanceMatrix; a.clearUpdateRanges(); a.addUpdateRange(0, this.beams * 16); a.needsUpdate = true; }
  }
  _blocks(c, p) {                                                           // does c stand between the camera and the player? then it is drawn see-through
    const m = this.me; if (Math.abs(p.x - m.x) + Math.abs(p.z - m.z) < 2) return false;   // the driver's own eyes
    if (Math.abs(c.x - m.x) + Math.abs(c.z - m.z) > 45) return false;
    for (let i = 0; i <= 8; i++) { const t = i / 8, x = p.x + (m.x - p.x) * t - c.x, z = p.z + (m.z - p.z) * t - c.z, y = p.y + (m.y + 1.2 - p.y) * t - c.y; if (y > -.3 && y < c.h + .5 && Math.abs(x * c.fx + z * c.fz) < c.l / 2 + .7 && Math.abs(x * c.fz - z * c.fx) < c.w / 2 + .3) return true; }
    return false;
  }
  _materials() {
    this.uniforms = { time: { value: 0 }, down: { value: 0 }, signs: { value: signs() }, heads: NIGHT.heads };
    const make = under => {
      const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, ...(under ? { stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilRef: 1 } : {}) });
      m.onBeforeCompile = s => {
        Object.assign(s.uniforms, this.uniforms);
        s.vertexShader = `attribute vec4 vc; attribute vec2 duv; attribute vec4 st; uniform float time,heads; varying vec3 vC; varying vec3 vG; varying vec2 vD; varying float vF; varying highp float vY;\n` + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          { float k=floor(vc.a+.5); vC=vc.rgb; vG=vec3(0.); vD=duv; vF=st.w; vY=(modelMatrix*instanceMatrix*vec4(position,1.)).y;
            if(k==1.) vC*=instanceColor; if(k==2.) vC=.12+.6*fract(st.z*vec3(7.13,23.7,51.9));
            float bl=step(.5,fract(time*1.4+st.z)); float on=step(st.z*.98+.01,heads); if(k==3.) vG=vec3(.55,.5,.38)*(1.+on); if(k==4.) vG=vec3(1.,.05,.02)*max(st.x*.9,on*.45); if(k==5.) vG=vec3(1.,.45,.0)*bl*step(.5,st.y); if(k==6.) vG=vec3(1.,.45,.0)*bl*step(.5,-st.y); }`);
        s.fragmentShader = 'uniform sampler2D signs; uniform float down; varying vec3 vC; varying vec3 vG; varying vec2 vD; varying float vF; varying highp float vY;\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
          ${under ? '' : 'if(vY<-.04&&down<.5) discard;'} if(vF<.99&&fract(52.98*fract(dot(floor(gl_FragCoord.xy),vec2(.0671,.00584))))>vF) discard;
          diffuseColor.rgb=vC; if(vD.x>=0.) diffuseColor.rgb=texture2D(signs,vD).rgb;`).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vG;');
      };
      m.customProgramCacheKey = () => 'mumbai-traffic' + (under ? 'U' : ''); return m;
    };
    this.mat = make(false); this.matU = make(true);
  }
  _meshes() {
    this.mesh = {}; this.meshU = {}; const N = this.max;
    for (const n of NAMES) for (const [set, mat] of [[this.mesh, this.mat], [this.meshU, this.matU]]) {
      const g = set === this.mesh ? MODELS[n]() : new THREE.BufferGeometry().copy(this.mesh[n].geometry); g.setAttribute('st', new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage));
      const m = new THREE.InstancedMesh(g, mat, N); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.count = 0; m.name = 'traffic ' + n; set[n] = m; this.group.add(m);
    }
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 8, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,.6)'); gr.addColorStop(.6, 'rgba(0,0,0,.42)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    this.shade = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), N); this.shade.frustumCulled = false; this.shade.count = 0;
    this.lens = new THREE.InstancedMesh(new THREE.BoxGeometry(.5, .28, .5), new THREE.MeshBasicMaterial({ toneMapped: false }), 200); this.lens.frustumCulled = false; this.lens.count = 0; this.lens.setColorAt(0, new THREE.Color(1, 1, 1)); this.group.add(this.shade, this.lens);
    const K = N * 2 + 200, P = new THREE.BufferGeometry(); for (const [n, s] of [['position', 3], ['tint', 3], ['seed', 1]]) P.setAttribute(n, new THREE.BufferAttribute(new Float32Array(K * s), s).setUsage(THREE.DynamicDrawUsage));
    this.glow = new THREE.Points(P, glowPoints(1.5, 'heads')); this.beam = new THREE.InstancedMesh(beamShape(), groundLight([.4, .36, .27], true), N); this.beam.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.glow.renderOrder = 1; this.beam.renderOrder = -1;
    for (const o of [this.glow, this.beam]) { o.frustumCulled = o.visible = false; this.group.add(o); }
  }
}

// -------------------------------------------------------------------- vehicle models: x = right, y = up, front = -z, resting on y = 0
const PAINTED = 1, SHIRT = 2, HEAD = 3, TAIL = 4, LEFT = 5, RIGHT = 6, GLASS = 0x141c22, TYRE = 0x0b0b0b, DARK = 0x1a1a19, YEL = 0xf5b90f, WHITE = 0xffffff, SKIN = 0x6b432c;
const ROWS = { best: 0, horn: 1, route: 2, taxi: 3, goods: 4, stripe: 5 };
function signs() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 384; const x = c.getContext('2d'); x.textAlign = 'center'; x.textBaseline = 'middle';
  [['#b3121a', '#fff', 'BEST', 50], ['#1c5a34', '#ffd21f', 'HORN OK PLEASE', 42], ['#101010', '#ffb21a', '211  BANDRA STN', 44], ['#f5b90f', '#15140f', 'TAXI', 54], ['#e9e4d4', '#8a1d14', 'GOODS CARRIER', 40], ['#b3121a', '#f0c24a', 'MUMBAI', 40]].forEach(([b, f, t, s], i) => { x.fillStyle = b; x.fillRect(0, i * 64, 512, 64); x.fillStyle = f; x.font = `800 ${s}px Mukta,system-ui,sans-serif`; x.fillText(t, 256, i * 64 + 35, 490); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
class Kit {
  constructor() { this.p = []; this.n = []; this.c = []; this.u = []; }
  tri(a, b, c, out, hex, kind = 0, uv = null) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...n); if (l < 1e-9) return;
    const flip = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0 ? -1 : 1; n = n.map(q => q / l * flip); const k = new THREE.Color(hex), i = flip < 0 ? [0, 2, 1] : [0, 1, 2], P = [a, b, c];
    for (const q of i) { this.p.push(...P[q]); this.n.push(...n); this.c.push(k.r, k.g, k.b, kind); this.u.push(...(uv ? uv[q] : [-1, -1])); }
  }
  quad(a, b, c, d, out, hex, kind, uv) { this.tri(a, b, c, out, hex, kind, uv && [uv[0], uv[1], uv[2]]); this.tri(a, c, d, out, hex, kind, uv && [uv[0], uv[2], uv[3]]); return this; }
  geo(g, hex, kind = 0, x = 0, y = 0, z = 0) { g = g.index ? g.toNonIndexed() : g; const P = g.attributes.position, N = g.attributes.normal, k = new THREE.Color(hex); for (let i = 0; i < P.count; i++) { this.p.push(P.getX(i) + x, P.getY(i) + y, P.getZ(i) + z); this.n.push(N.getX(i), N.getY(i), N.getZ(i)); this.c.push(k.r, k.g, k.b, kind); this.u.push(-1, -1); } return this; }
  box(w, h, l, x, y, z, hex, kind) { return this.geo(new THREE.BoxGeometry(w, h, l), hex, kind, x, y, z); }
  pair(w, h, l, x, y, z, hex, kind) { return this.box(w, h, l, x, y, z, hex, kind).box(w, h, l, -x, y, z, hex, kind); }
  wheel(r, w, x, y, z) { this.geo(new THREE.CylinderGeometry(r, r, w, 12).rotateZ(Math.PI / 2), TYRE, 0, x, y, z); return this.geo(new THREE.CylinderGeometry(r * .5, r * .5, w + .03, 8).rotateZ(Math.PI / 2), 0x8d8f90, 0, x, y, z); }
  wheels(r, w, x, zs) { for (const z of zs) this.wheel(r, w, x, r, z).wheel(r, w, -x, r, z); return this; }
  /** Side outline [[z, y], ...] stretched across the vehicle. half(y) is the half width at height y. */
  prism(pts, half, hex, kind, x = 0) {
    const H = typeof half === 'function' ? half : () => half; let ar = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; ar += p[0] * q[1] - q[0] * p[1]; }); if (ar < 0) pts = [...pts].reverse();
    pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; this.quad([x - H(p[1]), p[1], p[0]], [x + H(p[1]), p[1], p[0]], [x + H(q[1]), q[1], q[0]], [x - H(q[1]), q[1], q[0]], [0, p[0] - q[0], q[1] - p[1]], hex, kind); });
    for (const f of THREE.ShapeUtils.triangulateShape(pts.map(p => new THREE.Vector2(...p)), [])) for (const s of [-1, 1]) this.tri(...f.map(i => [x + s * H(pts[i][1]), pts[i][1], pts[i][0]]), [s, 0, 0], hex, kind);
    return this;
  }
  /** Lettering on a side ('l', 'r'), the front ('f') or the back ('b'). */
  sign(row, face, w, h, x, y, z) {
    const v0 = 1 - (ROWS[row] + 1) / 6 + .004, v1 = 1 - ROWS[row] / 6 - .004, uv = [[0, v0], [1, v0], [1, v1], [0, v1]], a = w / 2, b = h / 2, d = { f: [-1, 0, 0, -1], b: [1, 0, 0, 1], l: [0, 1, -1, 0], r: [0, -1, 1, 0] }[face];
    return this.quad(...[[-a, -b], [a, -b], [a, b], [-a, b]].map(([s, t]) => [x + d[0] * s, y + t, z + d[1] * s]), [d[2], 0, d[3]], WHITE, 0, uv);
  }
  lamps(x, y, zf, zb, r = .16) { this.pair(r * 1.4, r, .05, x, y, zf, 0xf4efe0, HEAD).pair(r, r * 1.3, .05, x, y + .04, zb, 0x7a120c, TAIL); for (const z of [zf, zb]) this.box(.09, .09, .06, x + .1, y - .14, z, 0xb06010, RIGHT).box(.09, .09, .06, -x - .1, y - .14, z, 0xb06010, LEFT); return this; }
  rider(y, z, lean, shirt = SHIRT, helmet = DARK) {
    this.prism([[z - .1, y], [z + .16, y], [z + .14 - lean, y + .56], [z - .1 - lean, y + .56]], q => .17 + (q - y) * .1, WHITE, shirt); this.geo(new THREE.IcosahedronGeometry(.145, 1), helmet, 0, 0, y + .73, z - lean);
    return this.pair(.13, .13, .5, .15, y + .02, z - .24, 0x23262e).pair(.1, .42, .14, .17, y - .22, z - .42, 0x23262e).pair(.08, .08, .5, .25, y + .36, z - .3 - lean, SKIN);
  }
  build() { const g = new THREE.BufferGeometry(), F = (a, n) => new THREE.BufferAttribute(new Float32Array(a), n); g.setAttribute('position', F(this.p, 3)); g.setAttribute('normal', F(this.n, 3)); g.setAttribute('vc', F(this.c, 4)); g.setAttribute('duv', F(this.u, 2)); return g; }
}
function car({ l, w, belt, h, hood, screen, roofEnd, tail, boot = null, body = WHITE, bk = PAINTED, roof = body, rk = bk, r = .29 }) {
  const k = new Kit(), f = -l / 2, b = l / 2, hw = w / 2, side = y => y < belt ? hw : hw - (y - belt) * .22;
  k.prism([[f + .06, .24], [f, .42], [f + .04, belt - .24], [f + .2, belt - .16], [hood, belt], [tail, belt], ...(boot ? [[b - .05, belt - .04]] : []), [b, belt - .28], [b, .4], [b - .1, .24]], hw, body, bk);
  k.prism([[hood, belt - .01], [screen, h - .06], [roofEnd, h - .05], [tail, belt - .01]], side, GLASS);
  k.prism([[screen - .03, h - .08], [screen + .1, h], [roofEnd - .1, h], [roofEnd + .04, h - .08]], y => side(y) + .015, roof, rk);
  const mid = (screen + roofEnd) / 2 + .1; for (const s of [-1, 1]) { const x0 = s * (hw + .006), x1 = s * (side(h - .06) + .008); for (const z of [mid, roofEnd - .12]) k.quad([x0, belt, z - .05], [x0, belt, z + .06], [x1, h - .06, z + .05], [x1, h - .06, z - .04], [s, .2, 0], body, bk); }
  k.wheels(r, .19, hw - .08, [f + l * .19, b - l * .19]).lamps(hw - .24, belt - .3, f, b + .01).box(w * .5, .12, .04, 0, belt - .34, f + .01, DARK).box(w * .96, .14, .1, 0, .36, f, 0x2b2c2d).box(w * .96, .14, .1, 0, .36, b, 0x2b2c2d);
  return k.pair(.14, .1, .08, hw + .06, belt + .06, hood + .3, DARK).box(.42, .11, .03, 0, .4, f - .05, 0xf3f3ee).box(.42, .11, .03, 0, .5, b + .06, 0xf3f3ee);
}
function bike(scooter) {
  const k = new Kit(), z = scooter ? .62 : .7; k.wheel(scooter ? .22 : .3, .1, 0, scooter ? .22 : .3, -z).wheel(scooter ? .22 : .3, .11, 0, scooter ? .22 : .3, z);
  if (scooter) k.prism([[-.05, .28], [.1, .72], [.8, .74], [.85, .5], [.5, .3]], .16, WHITE, PAINTED).box(.34, .06, .5, 0, .3, -.2, DARK).prism([[-.42, .3], [-.36, .3], [-.5, .95], [-.6, .95]], .19, WHITE, PAINTED);
  else k.prism([[-.42, .6], [-.4, .82], [.02, .84], [.05, .62]], .14, WHITE, PAINTED).box(.2, .34, .5, 0, .45, 0, 0x3a3b3d).prism([[.4, .6], [.45, .74], [.95, .84], [.9, .66]], .1, WHITE, PAINTED).geo(new THREE.CylinderGeometry(.04, .05, .7, 6).rotateX(Math.PI / 2), 0x9a9c9e, 0, .16, .33, .5).prism([[-.72, .3], [-.66, .3], [-.48, .92], [-.54, .92]], .06, 0x6b6d70);
  return k.box(.2, .09, .75, 0, .8, .35, DARK).box(.62, .05, .05, 0, 1.0, -.5, DARK).box(.18, .16, .1, 0, .86, -.62, 0xf4efe0, HEAD).box(.16, .08, .05, 0, .72, .93, 0x7a120c, TAIL).box(.06, .06, .06, .16, .74, .9, 0xb06010, RIGHT).box(.06, .06, .06, -.16, .74, .9, 0xb06010, LEFT).rider(.84, .12, .06);
}
function bus(two) {
  const k = new Kit(), l = two ? 9.8 : 10.5, f = -l / 2, b = l / 2, h = two ? 4.35 : 3.05, R = 0xb3121a, hw = 1.24;
  k.prism([[f + .05, .35], [f, 1], [f + .12, h - .15], [f + .3, h], [b - .1, h], [b, h - .15], [b, .35]], hw, R).box(1.6, .16, l * .5, 0, h + .06, .4, 0xd8d8d4);
  for (const y of two ? [1.75, 3.45] : [2.0]) { for (let z = f + 1.15, i = 0; z < b - .8; z += 1.18, i++) if (y > 3 || i !== 0) k.pair(.02, .85, 1.02, hw + .008, y, z, GLASS); k.box(2.2, y > 3 ? .8 : 1.15, .03, 0, y, f + (y > 3 ? .02 : .0), GLASS).box(1.9, .7, .03, 0, y + .05, b + .01, GLASS); }
  for (const z of two ? [f + 1.1] : [f + 1.1, .9]) k.box(.03, 1.9, .95, -hw - .012, 1.4, z, 0x20282d);                           // doors open to the kerb, on the left
  k.pair(.015, .12, l - .3, hw + .006, two ? 2.6 : 1.42, 0, 0xf0c24a).sign('best', 'l', 2.2, .42, -hw - .02, two ? 2.88 : 1.05, 2).sign('best', 'r', 2.2, .42, hw + .02, two ? 2.88 : 1.05, 0).sign('route', 'f', 1.7, .3, 0, two ? 2.7 : 2.78, f - .02).sign('route', 'b', 1.3, .24, 0, h - .3, b + .03);
  return k.wheels(.48, .3, hw - .14, [f + 2.2, b - 2.6]).lamps(.92, .75, f - .02, b + .02, .22).box(2.4, .22, .1, 0, .45, f, DARK).box(2.4, .22, .1, 0, .45, b, DARK);
}
const MODELS = {
  bike: () => bike(false).build(), scooter: () => bike(true).build(),
  auto: () => {
    const k = new Kit(); k.prism([[-1.3, .4], [-1.32, .72], [-1.02, 1.02], [-.88, 1.02], [-.7, .42], [.1, .42], [.2, .98], [1.3, 1.0], [1.33, .35], [-1.0, .3]], y => .5 + Math.min(.16, Math.max(0, .16)), 0x17170f).prism([[-.98, 1.0], [-.7, 1.66], [-.66, 1.66], [-.92, 1.0]], .56, GLASS);
    k.prism([[-.86, 1.62], [-.6, 1.8], [1.0, 1.82], [1.28, 1.6], [1.33, .98], [1.24, .98], [1.18, 1.56]], .66, YEL).box(1.33, .1, 1.1, 0, .97, .78, YEL).pair(.05, .7, .05, .6, 1.32, -.78, DARK).pair(.05, .7, .05, .62, 1.32, .2, DARK).box(.66, .24, .02, 0, 1.35, 1.32, GLASS);
    k.box(1.1, .3, .12, 0, .8, 1.0, 0x4a2b1c).prism([[-.32, .72], [-.02, .72], [-.04, 1.22], [-.24, 1.22]], .19, 0xa58a5a).geo(new THREE.IcosahedronGeometry(.12, 1), SKIN, 0, 0, 1.38, -.16);   // seat and khaki-uniformed driver
    return k.wheel(.23, .11, 0, .23, -.98).wheel(.23, .12, .56, .23, .85).wheel(.23, .12, -.56, .23, .85).box(.2, .18, .08, 0, .82, -1.24, 0xf4efe0, HEAD).pair(.14, .12, .04, .48, .78, 1.34, 0x7a120c, TAIL).box(.08, .08, .05, .62, .78, 1.34, 0xb06010, RIGHT).box(.08, .08, .05, -.62, .78, 1.34, 0xb06010, LEFT).box(.36, .1, .03, 0, .6, 1.35, YEL).build();
  },
  taxi: () => car({ l: 3.7, w: 1.55, belt: .92, h: 1.46, hood: -.85, screen: -.35, roofEnd: 1.2, tail: 1.6, body: 0x131312, bk: 0, roof: YEL }).pair(.04, .05, 1.3, .5, 1.54, .45, 0x9a9c9e).box(1.04, .04, .04, 0, 1.56, 0, 0x9a9c9e).box(1.04, .04, .04, 0, 1.56, .9, 0x9a9c9e).box(.5, .17, .16, 0, 1.55, -.24, YEL).sign('taxi', 'f', .46, .14, 0, 1.55, -.33).sign('taxi', 'b', .46, .14, 0, 1.55, -.15).build(),
  hatch: () => car({ l: 3.7, w: 1.6, belt: .93, h: 1.5, hood: -.95, screen: -.4, roofEnd: 1.35, tail: 1.75 }).build(),
  sedan: () => car({ l: 4.3, w: 1.7, belt: .9, h: 1.45, hood: -.95, screen: -.3, roofEnd: .95, tail: 1.55, boot: true, r: .31 }).build(),
  suv: () => car({ l: 4.4, w: 1.8, belt: 1.08, h: 1.74, hood: -1.15, screen: -.65, roofEnd: 1.9, tail: 2.12, r: .37 }).pair(.05, .06, 2, .68, 1.78, .55, DARK).build(),
  tempo: () => new Kit().prism([[-1.95, .4], [-1.95, .95], [-1.5, 1.72], [-.62, 1.76], [-.62, .4]], .74, WHITE, PAINTED).quad([-.66, 1.02, -1.94], [.66, 1.02, -1.94], [.6, 1.62, -1.585], [-.6, 1.62, -1.585], [0, .5, -1], GLASS, 0).pair(.02, .48, .6, .75, 1.34, -1.05, GLASS)
    .box(1.5, .08, 2.5, 0, .72, .7, DARK).pair(.05, .5, 2.5, .74, 1, .7, WHITE, PAINTED).box(1.5, .5, .05, 0, 1, 1.94, WHITE, PAINTED).box(.6, .7, .8, -.3, 1.12, -.05, 0x8a6a3e).box(.75, .55, .9, .25, 1.05, .9, 0xb59a68).box(.6, .8, .6, -.38, 1.15, 1.1, 0x5c7a8c).sign('goods', 'b', 1.2, .24, 0, 1, 1.98).wheels(.27, .18, .64, [-1.25, 1.2]).lamps(.52, .68, -1.96, 1.97, .15).build(),
  truck: () => { const k = new Kit(); k.prism([[-3.65, .6], [-3.7, 1.5], [-3.55, 2.5], [-3.4, 2.65], [-2.1, 2.65], [-2.1, .6]], 1.1, WHITE, PAINTED).box(1.95, .75, .04, 0, 1.98, -3.66, GLASS).pair(.02, .7, .75, 1.11, 1.98, -2.9, GLASS).box(2.1, .4, 1.4, 0, 2.8, -2.75, 0xf0c24a).sign('goods', 'f', 1.7, .3, 0, 2.8, -3.47).box(1.5, .5, .05, 0, 1.15, -3.68, 0x2a2a2a).box(2.2, .2, .15, 0, .62, -3.68, YEL);
    k.box(.9, .25, 5.6, 0, .75, .8, DARK).box(2.3, .12, 5.5, 0, 1.0, .9, 0x59452f).pair(.07, 1.3, 5.5, 1.14, 1.65, .9, 0x7b4a26).box(2.3, 1.3, .07, 0, 1.65, -1.85, 0x7b4a26).box(2.3, 1.3, .07, 0, 1.65, 3.63, 0x7b4a26).pair(.02, .16, 5.5, 1.185, 1.95, .9, WHITE, PAINTED).pair(.02, .1, 5.5, 1.185, 1.4, .9, 0xf0c24a); for (let z = -1.5; z < 3.6; z += .95) k.pair(.06, 1.35, .08, 1.19, 1.68, z, 0x4a2c17);
    k.prism([[-1.8, 2.2], [-1.2, 2.72], [.8, 2.82], [3, 2.7], [3.6, 2.2]], 1.08, 0x3d5a78);                                       // tarpaulin over the load
    return k.sign('horn', 'b', 2.1, .42, 0, 1.6, 3.68).wheels(.5, .3, .98, [-2.75, 1.6, 2.7]).lamps(.85, .85, -3.72, 3.67, .22).build(); },
  bus: () => bus(false).build(), double: () => bus(true).build(),
};
export { TYPES as VEHICLES };
