// People for the Mumbai map: walkers on the footpaths, and small scenes at bus stops, stalls, station platforms, parks, beaches and cricket grounds.
// Works beside MumbaiRoads, MumbaiCity and MumbaiScenery. Where people stand and how many there are is invented.
import * as THREE from 'three';

const CELL = 250, GRID = 2.5, HASH = 4, STEP = 2, NEAR = 45;
/** Share of footpath walkers by road class: motorway, trunk, primary, secondary, tertiary, unclassified, residential. */
const CROWD = [0, .5, .9, 1, 1, .8, .6];
const LANES = [1.35, 1.05, .75, .45];                                        // places on the footpath, metres from the road edge, that a wall may leave free
const SHIRTS = [0xe8e4da, 0xe8e4da, 0x9fb8cf, 0x2b4a7a, 0x7a1f28, 0x2f6b4d, 0xc98a2b, 0x33363d, 0xb8483a, 0x86909a, 0xd9c9a3, 0x5c7fa3], LOWS = [0x23262e, 0x23262e, 0x2f3b55, 0x3b3f52, 0x6b6250, 0x8a7a5c, 0x4a4038];
const SARIS = [0xc2185b, 0x1f6fb2, 0x2f8f5b, 0x7a3fa0, 0xd9651b, 0x15757a, 0xb3201f, 0xd9a321, 0xe07a9a], SCARVES = [0xf2c230, 0xf5efe0, 0xe07a9a, 0x8fd0c0, 0xf08a4b, 0x3a2a5a];
const TYPES = ['man', 'kurta', 'sari'];
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, rand = (a, b) => a + Math.random() * (b - a), pick = (a, r = Math.random()) => a[r * a.length | 0], turn = a => Math.atan2(Math.sin(a), Math.cos(a));
const seeded = (a, b, c = 0) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const facing = (dx, dz) => Math.atan2(-dx, -dz);                              // heading as in the rest of the game: 0 looks along -z

export class MumbaiPeople {
  /** @param opts count: most people at once, radius: how far away they exist, metres */
  constructor(roads, city, scenery, opts = {}) {
    this.roads = roads; this.city = city; this.scenery = scenery; this.max = opts.max ?? 400; this.count = Math.min(opts.count ?? 260, this.max); this.radius = opts.radius ?? 230;
    this.group = new THREE.Group(); this.group.name = 'people'; this.walkers = []; this.placed = []; this.scenes = new Map(); this.ways = new Map(); this.list = []; this.grid = new Map(); this.table = { ways: [], sum: [], room: 0 }; this.time = 0; this.scan = 0; this.fresh = true; this.me = { x: 0, y: 0, z: 0, fx: 0, fz: -1, v: 0 };
    this._meshes();
  }
  /** Change how many people there are at most. 0 clears the streets. */
  setCount(n) { this.count = Math.min(n, this.max); this.scan = 0; if (this.walkers.length > n) this.walkers.length = n; }
  /** Call after teleporting. */
  reset() { this.walkers.length = this.placed.length = 0; this.ways.clear(); this.scenes.clear(); this.scan = 0; this.fresh = true; }
  /** Call every frame. player: {x, y, z, h, v}, as for the traffic. */
  update(dt, player, camera = null) {
    const m = this.me, back = player.v < 0 ? -1 : 1; m.x = player.x; m.y = player.y; m.z = player.z; m.v = Math.abs(player.v); m.fx = -Math.sin(player.h) * back; m.fz = -Math.cos(player.h) * back; this.time += dt;
    if ((this.scan -= dt) <= 0) { this.scan = .5; this._scan(); }
    this._spawn(camera);
    this.list = this.placed.concat(this.walkers); this.grid.clear(); for (const p of this.list) { const k = Math.floor(p.x / HASH) + '_' + Math.floor(p.z / HASH), g = this.grid.get(k); if (g) g.push(p); else this.grid.set(k, [p]); }
    for (const s of this.scenes.values()) if (s.game && s.near) this._play(s.game);
    for (const p of this.walkers) this._walk(p, dt);
    for (const p of this.list) this._move(p, dt);
    this.walkers = this.walkers.filter(p => !p.gone); this._draw(camera);
  }

  // ---------------------------------------------------------------- where people can be
  _scan() {
    const { x, z } = this.me, R = this.radius, S = this.scenery, near = new Set(); let budget = this.fresh ? 1e9 : 6; this.table = { ways: [], sum: [], room: 0 };
    for (let i = Math.floor((x - R) / CELL); i <= Math.floor((x + R) / CELL); i++) for (let j = Math.floor((z - R) / CELL); j <= Math.floor((z + R) / CELL); j++) {
      const k = i + '_' + j, c = S.cells.get(k); if (!c) continue; near.add(k);
      if (c.items && this.scenes.get(k)?.items !== c.items && budget > 0) { this.scenes.set(k, this._scene(c)); budget -= 3; }
      for (const e of c.es) {
        if (this.roads.edges.get(e.id) !== e || e.length < 8 || this.ways.has(e.id) && !this.ways.get(e.id)) continue; const q = e.x.length >> 1; if (Math.hypot(e.x[q] - x, e.z[q] - z) > R + e.length / 2) continue;
        if (!this.ways.has(e.id)) { if (budget <= 0) continue; budget--; this.ways.set(e.id, S.hasPath(e) ? this._way(e) : null); }
        const w = this.ways.get(e.id); if (w && !w.listed) { w.listed = true; for (const side of w.sides) for (const r of side.runs) { const l = (r[1] - r[0]) * CROWD[e.cls]; if (l <= 0) continue; this.table.room += l / 16; this.table.ways.push([side, r]); this.table.sum.push((this.table.sum.at(-1) || 0) + l); } }
      }
    }
    for (const w of this.ways.values()) if (w) w.listed = false;
    for (const [k, s] of this.scenes) { s.near = near.has(k); if (!s.near && Math.hypot(s.x - x, s.z - z) > R + 400) this.scenes.delete(k); }
    if (this.ways.size > 1500) for (const [id, w] of this.ways) if (!w || Math.hypot(w.e.x[0] - x, w.e.z[0] - z) > R + 600) this.ways.delete(id);
    const all = []; for (const s of this.scenes.values()) if (s.near) for (const p of s.people) { p.far = Math.hypot(p.hx - x, p.hz - z); if (p.far < R) all.push(p); }
    this.placed = all.sort((a, b) => a.far - b.far).slice(0, this.count * .5 | 0);
  }
  /** Both footpaths of a road: the stretches that are free of walls and of other roads. */
  _way(e) {
    const w = { e, sides: [] }, n = Math.max(2, Math.ceil(e.length / STEP) + 1), hw = e.width / 2, B = 6 + hw; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < e.x.length; i++) { x0 = Math.min(x0, e.x[i]); x1 = Math.max(x1, e.x[i]); z0 = Math.min(z0, e.z[i]); z1 = Math.max(z1, e.z[i]); }
    x0 -= B; x1 += B; z0 -= B; z1 += B; const walls = this._walls(x0, x1, z0, z1), roads = this._roads(x0, x1, z0, z1, e);
    for (const side of [1, -1]) {
      const s = { w, e, side, step: e.length / (n - 1), room: new Float32Array(n), runs: [] }; let from = -1;
      for (let i = 0; i <= n; i++) {
        let room = 0; if (i < n) { const p = this.roads.pointAt(e, i * s.step, side * (hw + .9)); if (!onRoad(roads, p.x, p.z, .35)) for (const o of LANES) { const q = this.roads.pointAt(e, i * s.step, side * (hw + o)); if (!inWall(walls, q.x, q.z, .3)) { room = o; break; } } s.room[i] = room; }
        if (room && from < 0) from = i; else if (!room && from >= 0) { if ((i - 1 - from) * s.step >= 4) s.runs.push([from * s.step, (i - 1) * s.step]); from = -1; }
      }
      w.sides.push(s);
    }
    return w;
  }
  _walls(x0, x1, z0, z1) {
    const out = []; for (const c of this.city.cells.values()) {
      const [i, j] = c.key.split('_').map(Number); if (i * 500 > x1 + 300 || i * 500 + 500 < x0 - 300 || j * 500 > z1 + 300 || j * 500 + 500 < z0 - 300) continue;
      for (const b of c.list) { const p = b.p, r = 40 + 2 * Math.sqrt(b.area); if (p[0] < x0 - r || p[0] > x1 + r || p[1] < z0 - r || p[1] > z1 + r || b.base > 2 || b.type === 7) continue; let a = 1e9, d = -1e9, f = 1e9, g = -1e9; for (let q = 0; q < p.length; q += 2) { a = Math.min(a, p[q]); d = Math.max(d, p[q]); f = Math.min(f, p[q + 1]); g = Math.max(g, p[q + 1]); } if (d > x0 && a < x1 && g > z0 && f < z1) out.push({ p, a, d, f, g }); }
    }
    return out;
  }
  _roads(x0, x1, z0, z1, not = null) {                                        // streets with traffic at ground level. Lanes and driveways may be walked across
    const seen = new Set(), out = []; for (let i = Math.floor(x0 / 50); i <= Math.floor(x1 / 50); i++) for (let j = Math.floor(z0 / 50); j <= Math.floor(z1 / 50); j++) for (const id of this.roads.hash.get(i + '_' + j) || []) { if (seen.has(id)) continue; seen.add(id); const e = this.roads.edges.get(id); if (e !== not && e.cls < 7) out.push(e); } return out;
  }
  /** Round the corner: the next footpath on the same block, so nobody has to cross a street. */
  _corner(p) {
    const { e, side } = p.way, end = p.dir > 0, node = end ? e.b : e.a, left = side * p.dir, out = (q, at) => { const i = at ? 0 : q.x.length - 1, j = at ? 1 : i - 1; return Math.atan2(q.z[j] - q.z[i], q.x[j] - q.x[i]); };   // left: 1 when the road is on the walker's right
    const a0 = out(e, !end); let best = null, bd = Infinity;
    for (const q of this.roads.edgesAt(node)) { if (q === e || q.cls >= 7 || q.a === q.b) continue; let d = (out(q, q.a === node) - a0) * left; d = ((d % 6.2832) + 6.2832) % 6.2832; if (d < bd) { bd = d; best = q; } }
    const w = best && this.ways.get(best.id); if (!w) return null; const dir = best.a === node ? 1 : -1, s = w.sides[left * dir > 0 ? 0 : 1], r = dir > 0 ? s.runs[0] : s.runs.at(-1); if (!r) return null;
    const at = dir > 0 ? r[0] : r[1], t = this.roads.pointAt(best, at, s.side * (best.width / 2 + .9)), l = Math.hypot(t.x - p.x, t.z - p.z); if (l > 16) return null;
    const x0 = Math.min(t.x, p.x) - 1, x1 = Math.max(t.x, p.x) + 1, z0 = Math.min(t.z, p.z) - 1, z1 = Math.max(t.z, p.z) + 1, rs = this._roads(x0, x1, z0, z1), ws = this._walls(x0, x1, z0, z1);
    for (let i = 1; i < l; i++) { const x = p.x + (t.x - p.x) * i / l, z = p.z + (t.z - p.z) * i / l; if (onRoad(rs, x, z, .1) || inWall(ws, x, z, .15)) return null; }
    return { way: s, run: r, dir, s: at };
  }

  // ---------------------------------------------------------------- walkers
  _spawn(camera) {
    const T = this.table, want = Math.min(this.count - this.placed.length, Math.ceil(T.room)), { x, z } = this.me; if (!T.ways.length) return; const look = camera && camera.getWorldDirection(this._dir ??= new THREE.Vector3());
    for (let q = this.fresh ? want * 3 : 3; q-- && this.walkers.length < want;) {
      const v = Math.random() * T.sum.at(-1); let i = 0; while (T.sum[i] < v) i++; const [way, run] = T.ways[i], s = rand(...run), dir = Math.random() < .5 ? 1 : -1, t = this.roads.pointAt(way.e, s, way.side * (way.e.width / 2 + .9)), d = Math.hypot(t.x - x, t.z - z);
      const hidden = look && (t.x - x) * look.x + (t.z - z) * look.z < -10; if (d > this.radius || d < (this.fresh ? 3 : hidden ? 30 : this.radius * .6)) continue;
      const p = person(Math.random()); Object.assign(p, { way, run, dir, s, x: t.x, y: .05, z: t.z, lane: rand(.75, 1), pace: rand(1, 1.55), h: facing(t.dirX * dir, t.dirZ * dir), pause: 0, next: rand(5, 60), look: Math.random(), slow: 1 }); p.o = p.lane; this.walkers.push(p);
    }
    if (this.walkers.length || !this.scenery.busy) this.fresh = false;
  }
  _walk(p, dt) {
    if (this.roads.edges.get(p.way.e.id) !== p.way.e || Math.hypot(p.x - this.me.x, p.z - this.me.z) > this.radius + 5) { p.gone = true; return; }
    if ((p.look -= dt) <= 0) {                                               // is somebody in the way? then one of the two moves over
      p.look = .25; let o = p.lane; p.slow = 1; const fx = -Math.sin(p.h), fz = -Math.cos(p.h), i = Math.floor(p.x / HASH), j = Math.floor(p.z / HASH);
      for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const q of this.grid.get(a + '_' + b) || []) {
        if (q === p) continue; const dx = q.x - p.x, dz = q.z - p.z, f = dx * fx + dz * fz, s = Math.abs(dx * fz - dz * fx); if (f < 0 || f > 2.4 || s > .55) continue; const same = q.way && !(q.pause > 0) && -Math.sin(q.h) * fx - Math.cos(q.h) * fz > 0;
        if (same) { if (f < 1.3) p.slow = Math.min(p.slow, clamp(q.pace / p.pace, .3, 1) * .95); } else if (!q.way || q.pause > 0 || p.dir < 0) o = .35;
      }
      p.want = o;
    }
    p.o += clamp((p.want ?? p.lane) - p.o, -.9 * dt, .9 * dt); const near = Math.hypot(p.gx - p.x, p.gz - p.z) < .7 || p.gx === undefined;
    if (p.pause > 0) p.pause -= dt;
    else if (near && !p.scared) {
      if ((p.next -= dt) <= 0) { p.next = rand(25, 90); p.pause = rand(3, 9); p.act = Math.random() < .6 ? 'phone' : 'stand'; p.o = Math.max(p.o, .9); p.turn = p.h + (p.act === 'phone' ? 0 : -1.5 * p.way.side * p.dir); }
      p.s += p.dir * p.pace * p.slow * dt; const [a, b] = p.run;
      if (p.dir > 0 ? p.s >= b : p.s <= a) {
        const n = (p.dir > 0 ? p.way.e.length - b : a) < 14 ? this._corner(p) : null; if (n) Object.assign(p, n); else { p.s = clamp(p.s, a, b); p.dir *= -1; }
      }
    }
    const e = p.way.e, o = Math.min(p.o, p.way.room[Math.round(p.s / p.way.step)] || .45), t = this.roads.pointAt(e, p.s, p.way.side * (e.width / 2 + o)); p.gx = t.x; p.gz = t.z; p.speed = p.pause > 0 ? 1 : p.pace * p.slow * 1.25;
  }
  _move(p, dt) {
    const m = this.me, rx = p.x - m.x, rz = p.z - m.z, was = p.x, wz = p.z; p.age = (p.age || 0) + dt; p.scared = Math.max(0, (p.scared || 0) - dt);
    if (!p.way) { p.gx = p.hx; p.gz = p.hz; if (p.roam) this._roam(p, dt); }
    let run = 0; if (Math.abs(m.y - p.y) < 2 && Math.abs(rx) + Math.abs(rz) < 40) {
      const f = rx * m.fx + rz * m.fz, s = rx * m.fz - rz * m.fx;             // s > 0: the player's left
      if (m.v > 1 && f > -1.5 && f < 3 + m.v * .9 && Math.abs(s) < 1.7) { const k = (s < 0 ? -1 : 1) * 4.5 * dt; p.x += m.fz * k; p.z -= m.fx * k; p.scared = 1.2; run = 1; }
      if (Math.abs(f) < 1.75 && Math.abs(s) < 1.05) { p.scared = 1.2; const to = (s < 0 ? -1 : 1) * 1.06, put = k => { p.x = m.x + m.fx * f + m.fz * k; p.z = m.z + m.fz * f - m.fx * k; }; put(to); if (this.city.collide(p.x, p.z, .2, 0)) put(-to); }   // never under the wheels
      if (run) { const w = this.city.collide(p.x, p.z, .25, 0); if (w) { p.x = w.x; p.z = w.z; } }
    }
    const dx = p.gx - p.x, dz = p.gz - p.z, d = Math.hypot(dx, dz); if (!p.scared && d > .02) { const k = Math.min(d, (p.speed || 1.3) * dt); p.x += dx / d * k; p.z += dz / d * k; }
    const mx = p.x - was, mz = p.z - wz, l = Math.hypot(mx, mz), v = Math.min(6, l / (dt || 1)); p.v = (p.v || 0) + (v - (p.v || 0)) * Math.min(1, dt * 8); p.phase = (p.phase || 0) + l * 4.4 / p.size;
    const h = l > .004 && v > .25 ? facing(mx, mz) : p.pause > 0 ? p.turn : p.way ? p.h : p.hh; p.h += turn(h - p.h) * Math.min(1, dt * (run ? 12 : 6));
  }
  _roam(p, dt) {                                                             // strolls between open spots of the park or beach
    if (Math.hypot(p.hx - p.x, p.hz - p.z) > .1 || (p.rest -= dt) > 0) return; p.rest = Math.random() < .5 ? rand(3, 12) : .1; const a = rand(0, 6.28), r = rand(5, 16), x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
    if (Math.hypot(x - p.roam[0], z - p.roam[1]) > 25) return; for (let i = 1; i <= r; i++) if (!this._open(p.x + (x - p.x) * i / r, p.z + (z - p.z) * i / r, p.on)) return; p.hx = x; p.hz = z; p.hh = facing(x - p.x, z - p.z);
  }

  // ---------------------------------------------------------------- scenes, laid out once for every 250 m cell
  /** Open ground: right kind of land, and no road, footpath, building or railway. */
  _open(x, z, land) { const i = Math.floor(x / CELL), j = Math.floor(z / CELL), c = this.scenery.cells.get(i + '_' + j); return !!c && !c.g[Math.floor((z - j * CELL) / GRID) * (CELL / GRID) + Math.floor((x - i * CELL) / GRID)] && land.includes(this.scenery.landAt(x, z)); }
  _scene(c) {
    const X = c.i * CELL, Z = c.j * CELL, out = { items: c.items, people: [], x: X + CELL / 2, z: Z + CELL / 2 }; let n = 0; const r = k => seeded(c.i * 977 + n, c.j, k), bushes = [...c.plants[0], ...c.plants[2]], clear = (x, z) => !bushes.some(b => Math.abs(b[0] + X - x) < 1.6 && Math.abs(b[1] + Z - z) < 1.6);
    const add = (x, z, h, o = {}) => { n++; const p = Object.assign(person(r(1), o.kind), { x, z, y: .03, h, hx: x, hz: z, hh: h, rest: 5 * r(2), act: r(3) < .3 ? 'phone' : 'stand' }, o); if (o.child) p.size *= .72; if (o.bare) while (p.seed * 13.7 % 1 < .36) p.seed = (p.seed + .031) % 1; out.people.push(p); return p; };
    const local = (q, a, b) => { const s = Math.sin(q[3]), k = Math.cos(q[3]); return [X + q[0] + k * a + s * b, Z + q[2] - s * a + k * b]; };                  // a along the road, b towards it
    const walls = this._walls(X, X + CELL, Z, Z + CELL), free = (x, z) => !inWall(walls, x, z, .25);
    for (const q of c.items.shelter) { const m = 2 + Math.floor(r(4) * 4); for (let i = 0; i < m; i++) { const [x, z] = local(q, -1.6 + 3.2 * (i + .2 + .6 * r(5)) / m, .05 + .45 * r(6)); if (free(x, z)) add(x, z, q[3] + Math.PI + (r(7) - .5) * 1.6, { y: .05 }); } }
    for (const k of ['stall', 'kiosk', 'cart']) for (const q of c.items[k]) {
      n++; if (r(8) > .6) continue; const m = r(9) < .35 ? 2 : 1; for (let i = 0; i < m; i++) { const [x, z] = local(q, (i - (m - 1) / 2) * .8 + (r(10) - .5) * .3, k === 'kiosk' ? .98 : .85); if (free(x, z)) add(x, z, q[3] + (r(11) - .5) * .7, { y: .05, act: r(12) < .4 ? 'reach' : 'stand' }); }
      if (k !== 'kiosk') { const [x, z] = local(q, .2, -.8); if (free(x, z)) add(x, z, q[3] + Math.PI, { y: .05, act: 'reach', kind: r(13) < .75 ? 'man' : 'sari' }); }
    }
    const T = this.scenery.m.tileSize, ti = Math.floor((X + 1) / T), tj = Math.floor((Z + 1) / T);
    for (const f of this.scenery.tiles.get(ti + '_' + tj)?.platforms || []) {          // station platforms: 1 m high, everyone faces the nearer edge
      let a = 1e9, b = -1e9, d = 1e9, e = -1e9, area = 0; f.forEach((p, i) => { const q = f[(i + 1) % f.length]; area += p[0] * q[1] - q[0] * p[1]; a = Math.min(a, p[0]); b = Math.max(b, p[0]); d = Math.min(d, p[1]); e = Math.max(e, p[1]); }); const poly = f.flatMap(p => [p[0] + ti * T, p[1] + tj * T]), box = [{ p: poly, a: a + ti * T, d: b + ti * T, f: d + tj * T, g: e + tj * T }], m = Math.min(400, (b - a) * (e - d) / 14 * Math.min(1, 14 / (Math.abs(area) / 90 + 1)));
      let got = 0; for (let i = 0; i < m && got < 16; i++) { n++; const x = ti * T + a + (b - a) * r(14), z = tj * T + d + (e - d) * r(15); if (x < X || z < Z || x >= X + CELL || z >= Z + CELL || !inWall(box, x, z, 0)) continue; const w = edgeOf(poly, x, z); if (w.d < .7) continue; got++; add(x, z, facing(w.x - x, w.z - z) + (r(16) - .5), { y: 1 }); }
    }
    const game = this._cricket(c, X, Z, r, add, clear); if (game) out.game = game;
    for (let i = 0, made = 0; i < 60 && made < 9; i++) {                        // parks, grounds and beaches
      n++; const x = X + CELL * r(17), z = Z + CELL * r(18), land = this.scenery.landAt(x, z); if (game && Math.hypot(x - game.x, z - game.z) < 34) continue;
      const beach = land === 'bare' && [[70, 0], [-70, 0], [0, 70], [0, -70]].some(([a, b]) => this.scenery.landAt(x + a, z + b) === 'water'); if (land !== 'park' && land !== 'pitch' && !beach || (land === 'pitch' && r(19) < .5)) continue;
      const on = beach ? ['bare'] : ['park', 'pitch'], ok = (a, b) => this._open(a, b, on) && clear(a, b) && free(a, b); if (!ok(x, z)) continue; made++; if (r(20) < .45) { add(x, z, 6.28 * r(21), { roam: [x, z], on, speed: 1 + .4 * r(22) }); continue; }
      const m = 2 + Math.floor(r(23) * 3), t = 6.28 * r(24), kid = r(25) < .3; for (let k = 0; k < m; k++) { const u = t + k / m * 6.28, a = x + Math.cos(u) * .62, b = z + Math.sin(u) * .62; if (ok(a, b)) add(a, b, facing(-Math.cos(u), -Math.sin(u)), { act: k ? 'stand' : 'talk', child: kid && k === m - 1 }); }
    }
    return out;
  }
  _cricket(c, X, Z, r, add, clear) {                                           // one game of maidan cricket if there is room for it
    const on = ['pitch', 'park', 'bare']; for (let i = 0; i < 24; i++) {
      const x = X + 30 + 190 * seeded(c.i, c.j, 50 + i), z = Z + 30 + 190 * seeded(c.i, c.j, 90 + i), a = 6.28 * seeded(c.i, c.j, 130 + i); if (this.scenery.landAt(x, z) !== 'pitch') continue;
      let ok = true; for (let q = -20; q <= 20 && ok; q += 5) for (let w = -15; w <= 15 && ok; w += 5) ok = this._open(x + Math.cos(a) * q - Math.sin(a) * w, z + Math.sin(a) * q + Math.cos(a) * w, on); if (!ok) continue;
      const at = (f, s) => [x + Math.cos(a) * f - Math.sin(a) * s, z + Math.sin(a) * f + Math.cos(a) * s], dir = facing(Math.cos(a), Math.sin(a)), kid = seeded(c.i, c.j, 7) < .5, o = { kind: 'man', child: kid, act: 'ready', bare: true }, G = { x, z, a, at, start: 9 * seeded(c.i, c.j, 8), size: kid ? .72 : 1, field: [] };
      G.bat = add(...at(-7.6, .55), dir - 1.3, { ...o, act: 'bat' }); G.bowl = add(...at(18, -.6), dir + Math.PI, { ...o, act: 'stand', speed: 5 }); add(...at(-11.5, 0), dir, o);
      for (const [f, s] of [[-3, 11], [4, -12], [12, 10], [15, -9], [-12, -8]]) { const p = at(f + 3 * r(31), s + 2 * r(32)); if (clear(...p)) G.field.push(add(...p, facing(at(-7.6, 0)[0] - p[0], at(-7.6, 0)[1] - p[1]), o)); }
      return G;
    }
    return null;
  }
  _play(G) {                                                                   // run up, bowl, hit, and a fielder picks the ball up
    const t = (this.time + G.start) % 10, turnNo = Math.floor((this.time + G.start) / 10), b = G.bowl, hit = G.field[turnNo % (G.field.length || 1)]; let f = 18, h = 1.1, ball = null; const P = (p, q, k) => p.map((v, i) => v + (q[i] - v) * k);
    if (t < 2.2) f = 18 - t / 2.2 * 10.5; else if (t < 4) f = 7.5; else f = Math.min(18, 7.5 + (t - 4) * 1.6);
    [b.hx, b.hz] = G.at(f, -.6); b.speed = t < 2.4 ? 6 : 1.7; b.swing = t > 1.9 && t < 2.5 ? (t - 1.9) / .6 : 0; G.bat.swing = clamp((t - 2.85) / .25, 0, 1) * clamp((4 - t) / .6, 0, 1);
    if (t > 2.3 && t < 2.95) { const k = (t - 2.3) / .65; ball = P(G.at(7.5, -.4), G.at(-6.9, 0), k); h = k < .7 ? 1.9 - 1.85 * k / .7 : .05 + (k - .7) * 1.6; } else if (hit && t >= 2.95 && t < 5.5) { const k = Math.min(1, (t - 2.95) / 1.9); ball = P(G.at(-6.9, 0), [hit.hx, hit.hz], 1 - (1 - k) ** 1.6); h = .05 + Math.abs(Math.sin(k * 9)) * .7 * (1 - k); }
    G.ball = ball && [ball[0], h, ball[1]];
  }

  // ---------------------------------------------------------------- drawing
  _draw(camera) {
    const n = {}, col = this._col ??= new THREE.Color(), cam = camera?.position || this.me; for (const k in this.mesh) n[k] = 0; let sh = 0;
    for (const p of this.list) {
      const d = Math.hypot(p.x - cam.x, p.z - cam.z), R = this.radius, fade = Math.min(1, p.age * 1.5 + (p.way || p.far < 60 ? 0 : 1), (R - Math.hypot(p.x - this.me.x, p.z - this.me.z)) / 25, (Math.hypot(d, cam.y - p.y - 1) - .5) / 1.2); if (fade <= .02) continue;
      const name = p.kind + (d > NEAR ? 'Far' : ''), M = this.mesh[name], i = n[name]++, s = Math.sin(p.h) * p.size, c = Math.cos(p.h) * p.size, t = this.time + p.seed * 40, gait = clamp(p.v / 1.2, 0, 1), rush = clamp((p.v - 2) / 2, 0, 1), bob = Math.abs(Math.cos(p.phase)) * .035 * gait;
      M.instanceMatrix.array.set([c, 0, -s, 0, 0, p.size, 0, 0, s, 0, c, 0, p.x, p.y + bob, p.z, 1], i * 16); col.set(p.top).toArray(M.instanceColor.array, i * 3); col.set(p.low).toArray(M.geometry.attributes.low.array, i * 3);
      let l = 0, r = 0, el = .15 + .3 * gait + rush, er = el; const act = p.scared > .1 ? 'scared' : gait > .25 && !p.swing ? '' : p.act;
      if (act === 'phone') { r = .55; er = 1.75; } else if (act === 'talk') { r = .5 + .3 * Math.sin(t * 2.3); er = 1.2 + .5 * Math.sin(t * 3.1); l = .2; el = .9 + .3 * Math.sin(t * 1.7); } else if (act === 'reach') { r = .75 + .2 * Math.sin(t * 1.3); er = .7; l = .4 + .2 * Math.sin(t * .9); el = .7; } else if (act === 'ready') { l = r = .55; el = er = .6; } else if (act === 'scared') { l = r = 1.5; el = er = 1.2; } else if (act === 'bat') { l = r = .35 + 1.1 * (p.swing || 0); el = er = .35; } else if (!gait) el = er = .15 + .06 * Math.sin(t);
      if (p.swing && p.act !== 'bat') { r = -1.5 + 6 * p.swing; er = 0; }
      M.geometry.attributes.pose.array.set([p.phase, gait * (1 + .35 * rush), l, r], i * 4); M.geometry.attributes.more.array.set([fade, p.seed, el, er], i * 4);
      if (d < 130) { const w = .75 * p.size * fade; this.shade.instanceMatrix.array.set([w, 0, 0, 0, 0, 1, 0, 0, 0, 0, w, 0, p.x, p.y + .02, p.z, 1], sh++ * 16); }
    }
    for (const k in this.mesh) { const M = this.mesh[k], i = n[k]; M.count = i; M.visible = i > 0; if (i) for (const a of [M.instanceMatrix, M.instanceColor, M.geometry.attributes.low, M.geometry.attributes.pose, M.geometry.attributes.more]) { a.clearUpdateRanges(); a.addUpdateRange(0, i * a.itemSize); a.needsUpdate = true; } }
    this.shade.count = sh; this.shade.visible = sh > 0; this.shade.instanceMatrix.needsUpdate = true;
    let g = 0, b = 0; const m = this._m ??= new THREE.Matrix4(), q = this._q ??= new THREE.Matrix4();   // bats, wickets and balls
    for (const s of this.scenes.values()) {
      const G = s.game; if (!G || !s.near || g > 16) continue; for (const f of [-8.4, 8.4]) { const [x, z] = G.at(f, 0); this.stumps.setMatrixAt(g++, m.makeRotationY(-G.a).setPosition(x, .02, z)); }
      if (this.placed.includes(G.bat)) { const p = G.bat, w = p.swing || 0, t = .52 + 1.1 * w; m.makeRotationY(p.h).setPosition(p.x, p.y, p.z); m.multiply(q.makeRotationX(-.2 + 1.6 * w).setPosition(0, (1.36 - .55 * Math.cos(t)) * p.size, -.55 * Math.sin(t) * p.size)); this.bats.setMatrixAt(b, m); this.balls.setMatrixAt(b++, G.ball ? m.makeTranslation(...G.ball) : m.makeScale(0, 0, 0)); }
    }
    for (const [M, i] of [[this.stumps, g], [this.bats, b], [this.balls, b]]) { M.count = i; M.visible = i > 0; if (i) M.instanceMatrix.needsUpdate = true; }
  }
  _meshes() {
    const N = this.max, mat = new THREE.MeshLambertMaterial(), dyn = (n, k) => new THREE.InstancedBufferAttribute(new Float32Array(n * k), k).setUsage(THREE.DynamicDrawUsage);
    // part: 0 body, 1 2 thighs, 3 4 shins, 5 6 upper arms, 7 8 forearms, 9 skirt. Even numbers are the right side. Limbs swing about the hip, knee, shoulder and elbow.
    const move = `attribute vec4 paint; attribute float part; attribute vec3 low; attribute vec4 pose; attribute vec4 more; varying vec3 vP; varying float vFade;
      vec3 rx(vec3 v,float a){float c=cos(a),s=sin(a);return vec3(v.x,v.y*c-v.z*s,v.y*s+v.z*c);}
      vec3 limb(vec3 v,float on){ float k=part, r=mod(k,2.)<.5?1.:-1., w=sin(pose.x)*r; if(k<.5) return v; if(k>8.5) return v+on*vec3(0.,0.,sin(pose.x)*.09*pose.y*clamp((.95-v.y)*1.6,0.,1.));
        if(k<4.5){ vec3 h=vec3(0.,.86,0.)*on, n=vec3(0.,.46,0.)*on; if(k>2.5) v=rx(v-n,-(.08+.95*max(0.,cos(pose.x)*r))*pose.y)+n; return rx(v-h,w*.52*pose.y)+h; }
        vec3 s=vec3(0.,1.36,0.)*on, e=vec3(0.,1.08,0.)*on; if(k>6.5) v=rx(v-e,r>0.?more.w:more.z)+e; return rx(v-s,-w*.5*pose.y+(r>0.?pose.w:pose.z))+s; }\n`;
    mat.onBeforeCompile = s => {
      s.vertexShader = move + s.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n objectNormal=limb(objectNormal,0.);').replace('#include <begin_vertex>', `vec3 transformed=limb(position,1.); vFade=more.x; { float k=floor(paint.a+.5); vP=paint.rgb;
        if(k==1.) vP*=instanceColor; if(k==2.) vP*=low; if(k==3.) vP=mix(vec3(.10,.045,.022),vec3(.40,.21,.12),fract(more.y*7.3)); if(k==4.&&fract(more.y*13.7)>.35) transformed=vec3(0.,1.,0.); }`);
      s.fragmentShader = 'varying vec3 vP; varying float vFade;\n' + s.fragmentShader.replace('#include <color_fragment>', 'if(vFade<.99&&fract(52.98*fract(dot(floor(gl_FragCoord.xy),vec2(.0671,.00584))))>vFade) discard; diffuseColor.rgb=vP;');
    };
    mat.customProgramCacheKey = () => 'mumbai-people'; this.mesh = {};
    for (const k of TYPES) for (const far of [false, true]) { const g = body(k, far); g.setAttribute('low', dyn(N, 3)); g.setAttribute('pose', dyn(N, 4)); g.setAttribute('more', dyn(N, 4)); const m = new THREE.InstancedMesh(g, mat, N); m.instanceColor = dyn(N, 3); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.count = 0; m.name = 'people ' + k; this.mesh[k + (far ? 'Far' : '')] = m; this.group.add(m); }
    const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'), gr = x.createRadialGradient(16, 16, 2, 16, 16, 16); gr.addColorStop(0, 'rgba(0,0,0,.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
    const inst = (g, m, n) => { const o = new THREE.InstancedMesh(g, m, n); o.frustumCulled = false; o.count = 0; this.group.add(o); return o; }, wood = new THREE.MeshLambertMaterial({ color: 0xc9a36a });
    this.shade = inst(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), N);
    this.bats = inst(new THREE.BoxGeometry(.11, .74, .05).translate(0, -.32, 0), wood, 9); this.balls = inst(new THREE.IcosahedronGeometry(.06, 1), new THREE.MeshLambertMaterial({ color: 0xb3201f }), 9);
    const st = new THREE.BufferGeometry(), v = [], u = []; for (const o of [-.12, 0, .12]) { const g = new THREE.CylinderGeometry(.02, .02, .71, 5).translate(0, .355, o).toNonIndexed(); v.push(...g.attributes.position.array); u.push(...g.attributes.normal.array); } st.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); st.setAttribute('normal', new THREE.Float32BufferAttribute(u, 3)); this.stumps = inst(st, wood, 18);
  }
}
const inWall = (walls, x, z, r) => {
  for (const { p, a, d, f, g } of walls) {
    if (x < a - r || x > d + r || z < f - r || z > g + r) continue; let inside = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { if ((p[i + 1] > z) !== (p[j + 1] > z) && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) inside = !inside; if (r && away(p[j], p[j + 1], p[i], p[i + 1], x, z) < r) return true; }
    if (inside) return true;
  }
  return false;
};
const away = (x1, z1, x2, z2, x, z) => { const dx = x2 - x1, dz = z2 - z1, t = clamp(((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz || 1), 0, 1); return Math.hypot(x - x1 - dx * t, z - z1 - dz * t); };
const onRoad = (roads, x, z, r) => roads.some(e => { for (let i = 1; i < e.x.length; i++) if (Math.min(e.y[i], e.y[i - 1]) < 2.5 && Math.max(e.y[i], e.y[i - 1]) > -1 && away(e.x[i - 1], e.z[i - 1], e.x[i], e.z[i], x, z) < e.width / 2 + r) return true; return false; });
const edgeOf = (p, x, z) => { let b = { d: Infinity }; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const dx = p[i] - p[j], dz = p[i + 1] - p[j + 1], t = clamp(((x - p[j]) * dx + (z - p[j + 1]) * dz) / (dx * dx + dz * dz || 1), 0, 1), X = p[j] + dx * t, Z = p[j + 1] + dz * t, d = Math.hypot(x - X, z - Z); if (d < b.d) b = { d, x: X, z: Z }; } return b; };
function person(seed, kind) {
  const r = n => (seed * 7919 * (n + 1.37)) % 1; kind ??= r(0) < .56 ? 'man' : r(0) < .8 ? 'kurta' : 'sari';
  return { kind, seed, size: (kind === 'man' ? .97 : .91) + .1 * r(1), top: pick(kind === 'man' ? SHIRTS : SARIS, r(2)), low: pick(kind === 'man' ? LOWS : SCARVES, r(3)), v: 0, phase: 6 * r(4), age: 0 };
}
/** One person, 1.72 m tall, facing -z with the feet at y = 0. */
function body(kind, far) {
  const P = [], N = [], C = [], K = [], col = new THREE.Color(), TOP = 1, LOW = 2, SKIN = 3, BAG = 4, HAIR = 0x120d0b;
  const add = (g, part, paint, hex = 0xffffff, x = 0, y = 0, z = 0) => { g = g.index ? g.toNonIndexed() : g; const p = g.attributes.position, n = g.attributes.normal; col.set(hex); for (let i = 0; i < p.count; i++) { P.push(p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z); N.push(n.getX(i), n.getY(i), n.getZ(i)); C.push(col.r, col.g, col.b, paint); K.push(part); } };
  const n = far ? 4 : 8, tube = (a, b, l) => new THREE.CylinderGeometry(a, b, l, n), ball = r => new THREE.SphereGeometry(r, far ? 5 : 10, far ? 4 : 7), man = kind === 'man', sari = kind === 'sari', leg = sari ? TOP : LOW, arm = TOP;
  for (const s of [-1, 1]) {
    const q = s > 0 ? 1 : 0, x = s * .092, a = s * (man ? .235 : .205); if (!sari) add(tube(.088, .066, .42), 1 + q, leg, 0xffffff, x, .66); add(tube(.064, .048, .42), 3 + q, leg, 0xffffff, x, .27); add(new THREE.BoxGeometry(.085, .07, .23), 3 + q, 0, man ? 0x1b1613 : 0x5a3a24, x, .035, -.045);
    add(tube(man ? .056 : .046, .044, .3), 5 + q, arm, 0xffffff, a, 1.22); add(tube(.038, .03, .25), 7 + q, SKIN, 0xffffff, a, .96); if (!far) { add(ball(.042).scale(.8, 1.2, 1), 7 + q, SKIN, 0xffffff, a, .81); add(ball(.062), 5 + q, arm, 0xffffff, a, 1.36); }
  }
  if (man) { add(tube(.205, .165, .56).scale(1, 1, .6), 0, TOP, 0xffffff, 0, 1.13); add(tube(.166, .155, .12).scale(1, 1, .7), 0, LOW, 0xffffff, 0, .86); add(new THREE.BoxGeometry(.27, .4, .15), 0, BAG, 0x2b2f3a, 0, 1.18, .19); }
  else {
    add(tube(.175, .135, .46).scale(1, 1, .62), 0, TOP, 0xffffff, 0, 1.18); add(tube(.14, sari ? .25 : .235, sari ? .86 : .5).scale(1, 1, .82), 9, TOP, 0xffffff, 0, sari ? .54 : .75);
    if (sari) { add(new THREE.BoxGeometry(.13, .72, .25).rotateZ(.48), 0, LOW, 0xffffff, .01, 1.17); add(new THREE.BoxGeometry(.17, .75, .03), 0, LOW, 0xffffff, -.12, 1.04, .13); add(tube(.253, .256, .05).scale(1, 1, .82), 9, LOW, 0xffffff, 0, .14); } else { add(new THREE.TorusGeometry(.115, .026, far ? 3 : 5, far ? 6 : 10).rotateX(1.35).scale(1.1, 1, .9), 0, LOW, 0xffffff, 0, 1.4); add(new THREE.BoxGeometry(.09, .5, .025), 0, LOW, 0xffffff, .11, 1.14, .12); }
  }
  add(tube(.05, .055, .12), 0, SKIN, 0xffffff, 0, 1.44); add(ball(.108).scale(.9, 1.18, 1), 0, SKIN, 0xffffff, 0, 1.585); add(new THREE.SphereGeometry(.118, far ? 5 : 10, far ? 3 : 6, 0, 6.2832, 0, 1.7).scale(.95, 1.12, 1.04).rotateX(.42), 0, 0, HAIR, 0, 1.6, .012);
  if (sari) add(ball(.06), 0, 0, HAIR, 0, 1.55, .13); else if (!man) add(tube(.035, .015, .34), 0, 0, HAIR, 0, 1.42, .125); if (!far) add(new THREE.BoxGeometry(.022, .035, .03), 0, SKIN, 0xffffff, 0, 1.575, -.108);
  const g = new THREE.BufferGeometry(); for (const [k, a, s] of [['position', P, 3], ['normal', N, 3], ['paint', C, 4], ['part', K, 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, s)); return g;
}
