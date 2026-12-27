// Ground cover, trees, footpaths, street lamps, stalls, railways and pylons for the Mumbai map, streamed around the player.
// Tree cover, railways, walls, bus stops and pylons are where the map data puts them; lamps, stalls and exact tree spots are invented.
import * as THREE from 'three';
import { FLAG } from './mumbai-roads.js';
import { NIGHT, glowPoints, groundLight } from './mumbai-daylight.js';

const CELL = 250, G = 2.5, GN = CELL / G;
const rnd = (a, b, c = 0) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const L = { tree: 1, shrub: 2, grass: 3, crop: 4, built: 5, bare: 6, water: 7, marsh: 8, mangrove: 9, park: 10, pitch: 11, yard: 12 };
const COLOR = ['a08a5c', '566331', '7b7843', '8a874a', 'a09058', '8b8377', 'b0986a', '8a8258', '69703f', '4b5930', '6d7f3f', 'a8874f', '91877a'];
//            broad, palm, bush : chance per 10 m square
const GROW = { 1: [.8, .1, .25], 2: [.12, .03, .5], 3: [.07, .03, .12], 4: [.03, .02, .05], 5: [.17, .07, .09], 6: [.02, 0, .06], 8: [0, 0, .4], 9: [0, 0, 1], 10: [.38, .08, .15], 11: [0, 0, 0], 12: [.05, .02, .08] };

export class MumbaiScenery {
  /** @param opts near: how far lamps, stalls and full trees are drawn; far: how far simple trees and footpaths are drawn (metres) */
  constructor(roads, city, opts = {}) {
    this.roads = roads; this.city = city; this.m = roads.manifest; this.near = opts.near ?? 420; this.far = opts.far ?? 1000; this.group = new THREE.Group();
    this.tiles = new Map(); this.cells = new Map(); this.busy = true; this.haveO = new Set(this.m.scenery.objects.map(t => t.join('_'))); this._assets();
  }
  /** Call every frame (or a few times a second) with the player position. ms is the time it may spend building. */
  update(x, z, ms = 4) {
    this.poolMat.visible = this.glowMat.visible = NIGHT.lamps.value > 0;
    const T = this.m.tileSize, t0 = performance.now(), far = (i, j, s) => Math.hypot(Math.max(i * s - x, 0, x - (i + 1) * s), Math.max(j * s - z, 0, z - (j + 1) * s)); let wait = false;
    const RT = this.far + 700;
    for (let i = Math.floor((x - RT) / T); i <= Math.floor((x + RT) / T); i++) for (let j = Math.floor((z - RT) / T); j <= Math.floor((z + RT) / T); j++) {
      const k = i + '_' + j; if (!this.roads.tileSet.has(k) || far(i, j, T) > RT) continue; if (!this.tiles.has(k)) this._tile(k, i, j); if (!this.tiles.get(k)?.ready) wait = true;
    }
    for (const [k, t] of this.tiles) if (t.ready && far(t.i, t.j, T) > RT + 600) { this._clear(t.obj); t.tex.dispose(); this.tiles.delete(k); }
    for (const [k, c] of this.cells) if (far(c.i, c.j, CELL) > this.far + 200) { this._clear(c.base); this._clear(c.detail); this.cells.delete(k); } else if (c.detail && far(c.i, c.j, CELL) > this.near + 120) { this._clear(c.detail); c.detail = null; c.items = null; c.gen = null; c.base.forEach(o => { o.visible = true; }); }
    do {
      let best = null, bd = Infinity, want = 0;
      for (let i = Math.floor((x - this.far) / CELL); i <= Math.floor((x + this.far) / CELL); i++) for (let j = Math.floor((z - this.far) / CELL); j <= Math.floor((z + this.far) / CELL); j++) {
        const d = far(i, j, CELL); if (d > this.far) continue; const c = this.cells.get(i + '_' + j), w = !c ? 1 : d < this.near && !c.detail ? 2 : 0; if (!w || d - (w === 2 ? 300 : 0) >= bd) continue;
        if (!this._ready(i, j)) { wait = wait || !!this.roads.busy || !!this.city.busy; continue; } bd = d - (w === 2 ? 300 : 0); best = [i, j, c]; want = w;
      }
      if (!best) { this.busy = wait; return wait; }
      const c = best[2] || this._base(best[0], best[1]); if (want === 2) this._detail(c);
    } while (performance.now() - t0 < ms);
    return this.busy = true;
  }
  _ready(i, j) {                                                            // roads, buildings and land around the cell must be in memory first
    const x = (i + .5) * CELL, z = (j + .5) * CELL, T = this.m.tileSize, B = this.m.buildings.tileSize, k = Math.floor(x / T) + '_' + Math.floor(z / T), b = Math.floor(x / B) + '_' + Math.floor(z / B);
    return this.tiles.get(k)?.ready && this.roads.tiles.get(k)?.ready && (!this.city.haveB.has(b) || this.city.tiles.get(b)?.ready);
  }
  _clear(list) { for (const o of list || []) { this.group.remove(o); if (o.isInstancedMesh) o.dispose(); else if (!o.userData.shared) o.geometry.dispose(); } }
  _add(o, list, x, z, order = 0) { o.position.set(x, 0, z); o.renderOrder = order; this.group.add(o); list.push(o); return o; }
  /** Land class name at a point, such as 'tree', 'built' or 'park'. */
  landAt(x, z) { return this.m.scenery.land[this._land(x, z)]; }
  _land(x, z) { const T = this.m.tileSize, i = Math.floor(x / T), j = Math.floor(z / T), t = this.tiles.get(i + '_' + j); return t?.land ? t.land[Math.floor((z - j * T) / 10) * 400 + Math.floor((x - i * T) / 10)] : 0; }

  // ---------------------------------------------------------------- 4 km tiles: ground, railways, walls, pylons
  async _tile(k, i, j) {
    const t = { i, j, ready: false, obj: [] }; this.tiles.set(k, t); let o = {};
    try { t.land = new Uint8Array(await this.city._get('land', k, 'bin')); if (this.haveO.has(k)) o = await this.city._get('objects', k, 'json'); } catch (e) { setTimeout(() => this.tiles.delete(k), 3000); this.lastError = e; return; }
    const T = this.m.tileSize, X = i * T, Z = j * T, px = new Uint8Array(400 * 400 * 4);
    for (let q = 0; q < 160000; q++) { const c = t.land[q]; px.set(this.rgb[c], q * 4); px[q * 4 + 3] = c === L.built || c === L.yard ? 255 : c === L.pitch || c === L.bare ? 90 : 0; }
    t.tex = new THREE.DataTexture(px, 400, 400); t.tex.colorSpace = THREE.SRGBColorSpace; t.tex.magFilter = t.tex.minFilter = THREE.LinearFilter; t.tex.needsUpdate = true;
    const g = new THREE.PlaneGeometry(T, T).rotateX(-Math.PI / 2).translate(T / 2, 0, T / 2), uv = g.attributes.uv; for (let q = 0; q < uv.count; q++) uv.setY(q, 1 - uv.getY(q));
    const m = this.groundMat.clone(); m.onBeforeCompile = this.groundMat.onBeforeCompile; m.customProgramCacheKey = this.groundMat.customProgramCacheKey; m.map = t.tex; this._add(new THREE.Mesh(g, m), t.obj, X, Z, -19.5);
    const dec = (a, n) => { const r = []; let s = new Array(n).fill(0); for (let q = 0; q < a.length; q += n) { s = s.map((v, d) => v + a[q + d]); r.push(s.map(v => v / 10)); } return r; };
    t.rails = (o.rails || []).map(r => [r[0], dec(r[1], 3)]); t.bus = o.bus || []; t.trees = o.trees || []; t.platforms = (o.platforms || []).map(w => dec(w, 2));
    if (t.rails.length) this._rails(t, X, Z);
    const solid = new Geo();
    for (const w of o.walls || []) { const p = dec(w, 2); for (let q = 1; q < p.length; q++) solid.wall(p[q - 1], p[q], 0, 2, .2, rnd(p[0][0], p[0][1]) < .5 ? 0xb8ac93 : 0xa79f94); }
    for (const p of t.platforms) solid.prism(p, 0, 1, 0x9d968a);
    if (solid.n) this._add(new THREE.Mesh(solid.build(), this.solidMat), t.obj, X, Z);
    if (o.pylons) { const I = new THREE.InstancedMesh(this.geo.pylon, this.solidMat, o.pylons.length), M = new THREE.Matrix4(); o.pylons.forEach((p, q) => I.setMatrixAt(q, M.makeRotationY(p[2] / 100).setPosition(p[0] / 10, 0, p[1] / 10))); this._add(I, t.obj, X, Z); }
    if (o.wires) { const v = []; for (const w of o.wires) { const p = dec(w, 2); for (let q = 1; q < p.length; q++) { const a = p[q - 1], b = p[q], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / l, nz = -(b[0] - a[0]) / l; for (const [s, h] of [[-4, 21], [4, 21], [-3, 26], [3, 26]]) for (let e = 0; e < 6; e++) for (const f of [e / 6, (e + 1) / 6]) v.push(a[0] + (b[0] - a[0]) * f + nx * s, h - 4 * f * (1 - f) * Math.min(6, l * .03), a[1] + (b[1] - a[1]) * f + nz * s); } } this._add(lines(v, this.wireMat), t.obj, X, Z); }
    t.ready = true;
  }
  _rails(t, X, Z) {
    const g = new Geo(true), s = new Geo(), wire = [], mast = [];
    for (const [kind, p] of t.rails) {
      const W = kind ? 2.4 : 1.9; let along = 0, next = 20;
      const nr = p.map((_, q) => { const a = p[Math.max(0, q - 1)], b = p[Math.min(p.length - 1, q + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; });
      for (let q = 1; q < p.length; q++) {
        const a = p[q - 1], b = p[q], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!l) continue; const A = nr[q - 1], B = nr[q], up = Math.max(a[2], b[2]) > .3, v = [];
        for (const [c, n, u] of [[a, A, along], [b, B, along + l]]) for (const e of [1, -1]) { v.push([c[0] + n[0] * W * e, c[2], c[1] + n[1] * W * e]); g.vert(v.at(-1)[0], c[2] + .055, v.at(-1)[2], 0xffffff, e * W, u, kind); }
        g.quad();
        if (up) {                                                           // viaduct: deck, side walls, piers
          const H = kind ? 1.1 : .5; for (const [i, j] of [[0, 2], [1, 3]]) { s.face([v[i][0], Math.max(0, v[i][1] - 1.5), v[i][2]], [v[j][0], Math.max(0, v[j][1] - 1.5), v[j][2]], [v[i][0], v[i][1] + H, v[i][2]], [v[j][0], v[j][1] + H, v[j][2]], 0xb5b0a6); }
          s.face(...[0, 1, 2, 3].map(i => [v[i][0], Math.max(0, v[i][1] - 1.5), v[i][2]]), 0x8d887f);
        }
        for (; next < along + l; next += up ? 28 : 45) {
          const f = (next - along) / l, x = a[0] + (b[0] - a[0]) * f, z = a[1] + (b[1] - a[1]) * f, y = a[2] + (b[2] - a[2]) * f, dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l;
          if (y > 3.5) { const r = this.roads.nearest(X + x, Z + z, 0, { range: 12, filter: e => !(e.flags & FLAG.bridge) }); if (!r || r.dist > r.edge.width / 2 + .9) s.box(x, z, dx, dz, 1.7, 1.7, 0, y - 1.4, 0xa8a39a); }
          if (!kind) mast.push([x + nr[q][0] * 2.6, y, z + nr[q][1] * 2.6, Math.atan2(-nr[q][0], -nr[q][1])]);
        }
        if (!kind) wire.push(a[0], a[2] + 5.4, a[1], b[0], b[2] + 5.4, b[1]); along += l;
      }
    }
    this._add(new THREE.Mesh(g.build(), this.railMat), t.obj, X, Z); if (s.n) this._add(new THREE.Mesh(s.build(), this.solidMat), t.obj, X, Z);
    if (wire.length) this._add(lines(wire, this.wireMat), t.obj, X, Z);
    if (mast.length) { const I = new THREE.InstancedMesh(this.geo.mast, this.solidMat, mast.length), M = new THREE.Matrix4(); mast.forEach((p, q) => I.setMatrixAt(q, M.makeRotationY(p[3]).setPosition(p[0], p[1], p[2]))); this._add(I, t.obj, X, Z); }
  }

  // ---------------------------------------------------------------- 250 m cells: what is free, trees, footpaths
  _grid(i, j) {                                                             // 1 road, 2 footpath strip, 4 building, 8 railway
    const g = new Uint8Array(GN * GN), X = i * CELL, Z = j * CELL, seen = new Set(), es = [];
    const band = (x1, z1, x2, z2, r1, b1, r2, b2) => {
      const R = r2 || r1, dx = x2 - x1, dz = z2 - z1, q = dx * dx + dz * dz || 1;
      for (let c = Math.max(0, Math.floor((Math.min(x1, x2) - R) / G)); c <= Math.min(GN - 1, Math.floor((Math.max(x1, x2) + R) / G)); c++) for (let r = Math.max(0, Math.floor((Math.min(z1, z2) - R) / G)); r <= Math.min(GN - 1, Math.floor((Math.max(z1, z2) + R) / G)); r++) {
        const x = (c + .5) * G, z = (r + .5) * G, t = Math.min(1, Math.max(0, ((x - x1) * dx + (z - z1) * dz) / q)), d = Math.hypot(x - x1 - dx * t, z - z1 - dz * t); if (d < r1) g[r * GN + c] |= b1; else if (d < R) g[r * GN + c] |= b2;
      }
    };
    for (let a = Math.floor(X / 50) - 1; a <= (X + CELL) / 50; a++) for (let b = Math.floor(Z / 50) - 1; b <= (Z + CELL) / 50; b++) for (const id of this.roads.hash.get(a + '_' + b) || []) {
      if (seen.has(id)) continue; seen.add(id); const e = this.roads.edges.get(id); es.push(e); const w = e.width / 2;
      for (let q = 1; q < e.x.length; q++) if (e.y[q] > -4) band(e.x[q - 1] - X, e.z[q - 1] - Z, e.x[q] - X, e.z[q] - Z, w + 1, 1, w + 2.6, 2);
    }
    for (const c of this.city.cells.values()) {
      const [ci, cj] = c.key.split('_').map(Number); if (Math.abs(ci * 500 + 250 - X - 125) > 460 || Math.abs(cj * 500 + 250 - Z - 125) > 460) continue;
      for (const b of c.list) { const p = b.p, n = p.length; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let q = 0; q < n; q += 2) { x0 = Math.min(x0, p[q]); x1 = Math.max(x1, p[q]); z0 = Math.min(z0, p[q + 1]); z1 = Math.max(z1, p[q + 1]); } if (x1 < X || x0 > X + CELL || z1 < Z || z0 > Z + CELL) continue;
        for (let r = Math.max(0, Math.floor((z0 - Z) / G)); r <= Math.min(GN - 1, Math.floor((z1 - Z) / G)); r++) { const z = Z + (r + .5) * G, xs = []; for (let q = 0, e = n - 2; q < n; e = q, q += 2) if ((p[q + 1] > z) !== (p[e + 1] > z)) xs.push(p[q] + (z - p[q + 1]) / (p[e + 1] - p[q + 1]) * (p[e] - p[q])); xs.sort((a, b) => a - b);
          for (let q = 0; q + 1 < xs.length; q += 2) for (let c2 = Math.max(0, Math.floor((xs[q] - X) / G)); c2 <= Math.min(GN - 1, Math.floor((xs[q + 1] - X) / G)); c2++) g[r * GN + c2] |= 4; } }
    }
    const T = this.m.tileSize, t = this.tiles.get(Math.floor((X + 1) / T) + '_' + Math.floor((Z + 1) / T)); for (const [, p] of t.rails) for (let q = 1; q < p.length; q++) band(p[q - 1][0] + t.i * T - X, p[q - 1][1] + t.j * T - Z, p[q][0] + t.i * T - X, p[q][1] + t.j * T - Z, 3.4, 8);
    return { g, es, t };
  }
  _base(i, j) {
    const X = i * CELL, Z = j * CELL, { g, es, t } = this._grid(i, j), c = { i, j, g, es, base: [], detail: null, plants: [[], [], []] }, T = this.m.tileSize; this.cells.set(i + '_' + j, c);
    const free = (x, z, bits = 15) => x >= 0 && z >= 0 && x < CELL && z < CELL && !(g[Math.floor(z / G) * GN + Math.floor(x / G)] & bits);
    const put = (kind, x, z, s, h) => c.plants[kind].push([x, z, s, h]);
    for (let a = 0; a < 25; a++) for (let b = 0; b < 25; b++) {
      const gx = i * 25 + a, gz = j * 25 + b, k = this._land(X + a * 10 + 5, Z + b * 10 + 5), p = GROW[k]; if (!p) continue;
      for (let kind = 0; kind < 3; kind++) for (let n = 0; n < (k === L.tree || k === L.mangrove ? 2 : 1); n++) {
        if (rnd(gx, gz, kind * 7 + n * 3) > p[kind]) continue; const x = a * 10 + 10 * rnd(gx, gz, 11 + kind + n * 5), z = b * 10 + 10 * rnd(gx, gz, 23 + kind + n * 5); if (free(x, z)) put(kind, x, z, (k === L.mangrove ? 1.9 : 1) * (.7 + .65 * rnd(gx, gz, 31 + kind + n)), rnd(gx, gz, 41 + n));
      }
    }
    for (const [x, z] of t.trees) { const a = x / 10 + t.i * T - X, b = z / 10 + t.j * T - Z; if (free(a, b, 5)) put(0, a, b, 1, rnd(x, z)); }
    const fp = new Geo(true);                                              // footpaths beside town roads
    for (const e of es) {
      const m = e.x.length >> 1; if (Math.floor(e.x[m] / CELL) !== i || Math.floor(e.z[m] / CELL) !== j || !this.hasPath(e)) continue;
      const w = e.width / 2, W = w + 1.8; let last = null;
      for (let q = 0; q < e.x.length; q++) {
        const a = Math.max(0, q - 1), b = Math.min(e.x.length - 1, q + 1), l = Math.hypot(e.x[b] - e.x[a], e.z[b] - e.z[a]) || 1, nx = (e.z[b] - e.z[a]) / l, nz = -(e.x[b] - e.x[a]) / l, pt = [e.x[q] - X, e.z[q] - Z, nx, nz, e.s[q]];
        if (last) { for (const o of [last, pt]) for (const s of [1, -1]) fp.vert(o[0] + o[2] * W * s, .05, o[1] + o[3] * W * s, 0xffffff, W * s, o[4], w); fp.quad(); } last = pt;
      }
    }
    if (fp.n) this._add(new THREE.Mesh(fp.build(), this.pathMat), c.base, X, Z, -5);
    this._lamps(c, X, Z);
    this._plants(c, c.base, [this.geo.farBroad, this.geo.farPalm, this.geo.farBush]); return c;
  }
  /** True where a road has a footpath: ground-level town roads. The strip is 1.8 m wide, outside edge.width. */
  hasPath(e) { const m = e.x.length >> 1, k = this._land(e.x[m], e.z[m]); return e.cls >= 1 && e.cls <= 6 && !(e.flags & (FLAG.link | FLAG.bridge | FLAG.tunnel | FLAG.unpaved)) && !e.raised && (k === L.built || k === L.yard || (e.cls < 6 && k === L.tree && e.width > 6)); }
  _plants(c, list, geos) {
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
    c.plants.forEach((p, kind) => {
      if (!p.length) return; const I = new THREE.InstancedMesh(geos[kind], this.plantMat, p.length);
      p.forEach(([x, z, k, h], n) => { q.setFromAxisAngle(up, h * 6.28); I.setMatrixAt(n, M.compose(v.set(x, 0, z), q, s.set(k, k * (.85 + h * .35), k))); I.setColorAt(n, col.setHSL(.22 + h * .09, .42 + .16 * (1 - h), kind === 1 ? .27 : .15 + .09 * ((h * 7) % 1))); });
      I.userData.plant = true; this._add(I, list, c.i * CELL, c.j * CELL);
    });
  }

  /** Where the street lamps stand, and their light at night. The light is drawn as far as the footpaths, the lamps themselves only close up. */
  _lamps(c, X, Z) {
    c.lamps = []; c.cable = []; const at = (x, z) => x >= 0 && z >= 0 && x < CELL && z < CELL ? c.g[Math.floor(z / G) * GN + Math.floor(x / G)] : 255, glow = [], tint = [], seed = [], pool = [], uv = [], ps = [], idx = [];
    for (const e of c.es) {
      if (e.flags & FLAG.tunnel || e.cls > 5) continue; const hw = e.width / 2; if (!(e.cls < 2 || e.flags & FLAG.bridge || this.hasPath(e) || this._land(e.x[0], e.z[0]) === L.built)) continue;
      let prev = null;                                                      // cables hang between the lamps of ordinary streets
      for (let s = 14, n = 0; s < e.length - 6; s += 32, n++) {
        const side = e.flags & FLAG.oneway ? 1 : n % 2 ? -1 : 1, p = this.roads.pointAt(e, s, side * (hw + (e.y[0] > 1 ? .1 : .6))), x = p.x - X, z = p.z - Z, k = at(x, z); if (k & 4 || k === 255) { prev = null; continue; }
        const a = Math.atan2(-p.dirZ * side, p.dirX * side), r = rnd(e.id, n, 3), white = rnd(e.id, 5) < .4; c.lamps.push([x, p.y - .1, z, a]); if (prev && e.cls > 2 && side === prev[3]) c.cable.push(prev[0], prev[1], prev[2], x, p.y + 6.2, z); prev = [x, p.y + 6.2, z, side];
        if (p.y < -.5) continue; const ox = Math.sin(a), oz = Math.cos(a), hx = x + ox * 1.6, hz = z + oz * 1.6, b = seed.length, m = ps.length, q = this.roads.pointAt(e, Math.min(e.length, s + 8)), q0 = this.roads.pointAt(e, Math.max(0, s - 8)), rise = (q.y - q0.y) / 16; glow.push(hx, p.y + 7.6, hz); tint.push(...(white ? [.92, .95, 1] : [1, .74, .4])); seed.push(r);
        for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { pool.push(hx + p.dirX * 13 * i + ox * (9 * j + 1.5), p.y + .1 + rise * 13 * i, hz + p.dirZ * 13 * i + oz * (9 * j + 1.5)); uv.push(i, j); ps.push(r); } idx.push(m, m + 1, m + 2, m + 1, m + 3, m + 2);
      }
    }
    if (!seed.length) return; const geo = o => { const g = new THREE.BufferGeometry(); for (const n in o) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(o[n][0]), o[n][1])); return g; };
    const P = geo({ position: [pool, 3], uv: [uv, 2], seed: [ps, 1] }); P.setIndex(idx); this._add(new THREE.Mesh(P, this.poolMat), c.base, X, Z, -1); this._add(new THREE.Points(geo({ position: [glow, 3], tint: [tint, 3], seed: [seed, 1] }), this.glowMat), c.base, X, Z, 1);
  }

  // ---------------------------------------------------------------- close up: full trees, lamps, stalls, bus shelters
  _detail(c) {
    const X = c.i * CELL, Z = c.j * CELL, list = c.detail = [], items = { lamp: c.lamps, stall: [], kiosk: [], cart: [], shelter: [], junk: [] }; for (const o of c.base) if (o.userData.plant) o.visible = false;
    this._plants(c, list, [this.geo.broad, this.geo.palm, this.geo.bush]);
    const at = (x, z) => x >= 0 && z >= 0 && x < CELL && z < CELL ? c.g[Math.floor(z / G) * GN + Math.floor(x / G)] : 255;
    for (const e of c.es) {
      if (e.flags & FLAG.tunnel || e.cls > 7) continue; const hw = e.width / 2, path = this.hasPath(e);
      if (!path || e.cls < 2) continue;
      for (let s = 9, n = 0; s < e.length - 9; s += 6.5, n++) for (const side of [1, -1]) {
        const h = rnd(e.id, n, side + 5); if (h > (e.cls < 5 ? .3 : .2)) continue; const p = this.roads.pointAt(e, s, side * (hw + 1.75)), x = p.x - X, z = p.z - Z; if (at(x, z) & 13) continue;
        const k = rnd(e.id, n, side + 9); items[k < .5 ? 'stall' : k < .72 ? 'kiosk' : 'cart'].push([x, .05, z, Math.atan2(-p.dirZ * side, p.dirX * side), rnd(e.id, n, side + 13)]);
      }
    }
    for (let a = 0; a < 42; a++) for (let b = 0; b < 42; b++) {               // drums, crates and rubble on open built-up ground
      const gx = c.i * 42 + a, gz = c.j * 42 + b, r = rnd(gx, gz, 77); if (r > .16) continue; const x = a * 5.9 + 1 + 3 * rnd(gx, gz, 78), z = b * 5.9 + 1 + 3 * rnd(gx, gz, 79); if (at(x, z) || this._land(X + x, Z + z) !== L.built) continue;
      items[r < .012 ? 'cart' : r < .022 ? 'kiosk' : 'junk'].push([x, .02, z, rnd(gx, gz, 80) * 6.28, rnd(gx, gz, 81)]);
    }
    for (const [bx, bz] of this.tiles.get(Math.floor((X + 1) / this.m.tileSize) + '_' + Math.floor((Z + 1) / this.m.tileSize)).bus) {
      const T = this.m.tileSize, wx = bx / 10 + Math.floor((X + 1) / T) * T, wz = bz / 10 + Math.floor((Z + 1) / T) * T; if (wx < X || wz < Z || wx >= X + CELL || wz >= Z + CELL) continue;
      const r = this.roads.nearest(wx, wz, 0, { range: 25, filter: e => e.cls < 7 && !e.raised }); if (!r) continue; const side = r.lateral < 0 ? -1 : 1, p = this.roads.pointAt(r.edge, r.s, side * (r.edge.width / 2 + 1.3)); if (at(p.x - X, p.z - Z) & 4) continue; items.shelter.push([p.x - X, .05, p.z - Z, Math.atan2(-p.dirZ * side, p.dirX * side), rnd(bx, bz)]);
    }
    const M = new THREE.Matrix4(), col = new THREE.Color(), TARP = [0x2d62a8, 0x2f7d5a, 0xc9472f, 0xd9a321, 0x3b8fb5, 0xb9b3a5, 0x8a3c6a];
    for (const n in items) if (items[n].length) { const I = new THREE.InstancedMesh(this.geo[n], this.tintMat, items[n].length); items[n].forEach((p, q) => { I.setMatrixAt(q, M.makeRotationY(p[3]).setPosition(p[0], p[1], p[2])); I.setColorAt(q, col.set(n === 'lamp' ? 0x8f9294 : TARP[Math.floor(p[4] * 7)])); }); this._add(I, list, X, Z); }
    if (c.cable.length) this._add(lines(c.cable, this.wireMat), list, X, Z);
    c.items = items;                                                        // people gather at the stalls and shelters
  }

  // ---------------------------------------------------------------- shapes and materials
  _assets() {
    this.rgb = COLOR.map(c => [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16))); const W = 0xffffff, props = this.roads.groundMaterialProps;
    const noise = 'float hs(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);} float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x),f.y);}\n';
    const world = (mat, key, frag, extra = '') => { mat.onBeforeCompile = s => {
      s.vertexShader = extra + 'varying highp vec2 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vW=(modelMatrix*vec4(position,1.)).xz;' + (extra ? 'vR=rl;' : '')); s.fragmentShader = (extra ? 'varying highp vec3 vR;' : '') + 'varying highp vec2 vW;\n' + noise + s.fragmentShader.replace(extra ? '#include <color_fragment>' : '#include <map_fragment>', frag); }; mat.customProgramCacheKey = () => key; return mat; };
    this.groundMat = world(new THREE.MeshLambertMaterial({ map: new THREE.Texture(), ...props }), 'mumbai-ground', `
      { vec2 w=vW; vec4 c=texture2D(map,vMapUv+(vec2(ns(w*.21),ns(w*.21+40.))-.5)*.0035); float near=1.-smoothstep(60.,260.,length(vViewPosition)); vec3 g=c.rgb*(.74+.34*ns(w*.09)+.2*(ns(w*.9)-.5)*near+.16*(ns(w*4.)-.5)*near);
        vec2 f=abs(fract(w/2.4)-.5); float joint=smoothstep(.47,.5,max(f.x,f.y))*near; float patchy=ns(w*.05+9.); vec3 dirt=vec3(.33,.25,.16)*(.8+.4*ns(w*.5));
        g=mix(g,mix(g*(1.-.25*joint),dirt,smoothstep(.55,.72,patchy)*.7),c.a); float litter=step(.985,hs(floor(w*3.)))*c.a*near; g=mix(g,vec3(hs(floor(w*3.)+3.),hs(floor(w*3.)+7.),.45)*.6,litter*.7); diffuseColor.rgb*=g; }`);
    const rl = 'attribute vec3 rl; varying highp vec3 vR;';
    this.pathMat = world(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }), 'mumbai-path', `
      { float u=abs(vR.x), k=u-vR.z; vec2 b=vec2(vR.y/.6,u/.3); b.x+=.5*mod(floor(b.y),2.); vec2 f=abs(fract(b)-.5); float aa=clamp(1.-max(fwidth(b.x),fwidth(b.y))*1.2,0.,1.); vec3 pv=mix(vec3(.40,.30,.25),vec3(.38,.37,.35),step(.5,hs(floor(b)*.37+floor(vR.y/40.))))*(.85+.25*ns(vW*.7)); pv*=1.-.3*aa*step(.44,max(f.x,f.y));
        vec3 kb=mix(vec3(.72,.56,.10),vec3(.06),step(.5,fract(vR.y/2.4))); diffuseColor.rgb=mix(pv,kb,step(k,.22)); }`, rl);
    this.railMat = world(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }), 'mumbai-rail', `
      { float u=vR.x, aa=fwidth(u)+.001, d=min(abs(u-.84),abs(u+.84)); vec3 bed=mix(vec3(.25,.21,.17),vec3(.36,.33,.29),hs(floor(vW*7.)))*(.85+.2*ns(vW*.3)); if(vR.z>.5) bed=vec3(.42,.41,.39); float sl=step(fract(vR.y/.65),.38)*step(abs(u),1.35)*clamp(1.-fwidth(vR.y)*1.3,0.,1.); bed=mix(bed,vec3(.40,.38,.35),sl*.8); float r=(1.-smoothstep(.05,.05+aa,d))*clamp(.12/aa,0.,1.); diffuseColor.rgb=mix(bed,vec3(.42,.36,.31),r); }`, rl);
    this.solidMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }); this.tintMat = this.solidMat; this.plantMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }); this.wireMat = new THREE.LineBasicMaterial({ color: 0x2b2824, transparent: true, opacity: .55 });
    this.poolMat = groundLight([.5, .37, .2]); this.glowMat = glowPoints(2.6);
    const g = f => { const q = new Geo(); f(q); return q.build(); }, BARK = 0x9a7f63;
    const blob = (q, x, y, z, r, sy, d, c) => { const s = new THREE.IcosahedronGeometry(r, d).attributes.position; for (let i = 0; i < s.count; i += 3) { const v = [0, 1, 2].map(k => { const a = s.getX(i + k), b = s.getY(i + k), e = s.getZ(i + k), w = .82 + .36 * rnd(a * 90 + 50, b * 90 + 50, e * 90 + 50); return [x + a * w, y + b * sy * w, z + e * w]; }); q.tri(...v, shade(c, .8 + .3 * ((v[0][1] - y) / r + 1) / 2)); } };
    const frond = (q, y, n, len, c) => { for (let i = 0; i < n; i++) { const a = i / n * 6.283 + .3, cx = Math.cos(a), cz = Math.sin(a), w = .42, m = [cx * len * .5, y + .55, cz * len * .5], e = [cx * len, y - .9 - (i % 2) * .5, cz * len]; q.tri([0, y, 0], [m[0] - cz * w, m[1] - .15, m[2] + cx * w], m, c); q.tri([0, y, 0], m, [m[0] + cz * w, m[1] - .15, m[2] - cx * w], c); q.tri([m[0] - cz * w, m[1] - .15, m[2] + cx * w], e, m, shade(c, .85)); q.tri(m, e, [m[0] + cz * w, m[1] - .15, m[2] - cx * w], shade(c, .85)); } };
    this.geo = {
      broad: g(q => { q.box(0, 0, 1, 0, .42, .42, 0, 3.4, BARK); blob(q, 0, 5.1, 0, 2.7, .78, 1, W); blob(q, 1.7, 4.2, .8, 1.7, .8, 0, W); blob(q, -1.4, 4.4, -1.1, 1.8, .8, 0, W); }),
      palm: g(q => { q.box(0, 0, 1, 0, .3, .3, 0, 8.2, 0xb09a80); frond(q, 8.2, 9, 3.3, W); }),
      bush: g(q => { blob(q, 0, .8, 0, 1.3, .85, 0, W); blob(q, .9, .6, .5, .9, .8, 0, W); }),
      farBroad: g(q => { q.box(0, 0, 1, 0, .5, .5, 0, 3, BARK); blob(q, 0, 4.7, 0, 3, .85, 0, W); }), farPalm: g(q => { q.box(0, 0, 1, 0, .35, .35, 0, 8, 0xb09a80); frond(q, 8.2, 5, 3.2, W); }), farBush: g(q => blob(q, .2, .8, .1, 1.6, .75, 0, W)),
      // things below face +x along the road, with the road on their +z side
      lamp: g(q => { q.box(0, 0, 1, 0, .14, .14, 0, 8, W); q.box(0, .8, 1, 0, .1, 1.7, 7.9, 8.02, W); q.box(0, 1.6, 1, 0, .24, .6, 7.8, 7.93, 0xfff1c8); q.box(0, 0, 1, 0, .34, .34, 0, .7, 0x6a6a66); }),
      stall: g(q => { for (const x of [-1, 1]) for (const z of [-.6, .6]) q.box(x, z, 1, 0, .06, .06, 0, z > 0 ? 2.1 : 2.4, 0x6b5a45); q.box(0, 0, 1, 0, 2, .95, .1, .85, 0x8a6d4c); for (let i = 0; i < 6; i++) q.box(-.8 + i * .32, .1, 1, 0, .26, .6, .85, 1.02 + (i % 3) * .06, [0xd8842a, 0x5f8f35, 0xc23b2b, 0xe0c040, 0x8c5a35, 0xb04a70][i]); q.face([-1.3, 2.4, -.9], [1.3, 2.4, -.9], [-1.3, 2.05, 1.1], [1.3, 2.05, 1.1], W); }),
      kiosk: g(q => { q.box(0, 0, 1, 0, 1.7, 1.3, .15, 2.2, W); q.box(0, .67, 1, 0, 1.4, .06, 1, 1.95, 0x2a2420); q.box(0, .5, 1, 0, 2, 1.9, 2.2, 2.3, 0x9b9a94); q.box(0, .7, 1, 0, 1.7, .1, 2.3, 2.75, 0xe9e2cf); }),
      cart: g(q => { q.box(0, 0, 1, 0, 1.9, 1, .72, .82, 0x7c6245); for (const x of [-.6, .6]) for (const z of [-.52, .52]) q.box(x, z, 1, 0, .56, .05, .08, .64, 0x2d2a27); for (let i = 0; i < 8; i++) q.box(-.7 + (i % 4) * .45, i < 4 ? -.22 : .22, 1, 0, .38, .36, .82, .98 + (i % 3) * .05, [0xe2a52c, 0x6f9c3a, 0xcf5a2e, 0xd9cfa0][i % 4]); q.box(-.85, 0, 1, 0, .05, .05, .8, 2.1, 0x6b5a45); q.box(.85, 0, 1, 0, .05, .05, .8, 2.1, 0x6b5a45); q.box(0, 0, 1, 0, 2, 1.2, 2.1, 2.16, W); }),
      shelter: g(q => { for (const x of [-1.9, 1.9]) q.box(x, -.5, 1, 0, .1, .1, 0, 2.5, 0x8d9092); q.box(0, -.55, 1, 0, 3.9, .06, .5, 2.2, W); q.box(0, 0, 1, 0, 4.4, 1.6, 2.5, 2.62, 0xb23028); q.box(0, -.3, 1, 0, 3.2, .4, .45, .52, 0x9b9a94); }),
      junk: g(q => { q.box(-.5, 0, 1, 0, .58, .58, 0, .88, W); q.box(-.5, 0, .7, .7, .58, .58, 0, .87, W); q.box(.35, .2, .9, .4, .9, .6, 0, .5, 0x8a6d4c); q.box(.3, .1, .6, .8, .6, .5, .5, .95, 0x77603f); q.box(.2, -.8, .3, .95, 1.3, .8, 0, .28, 0x8f8778); }),
      mast: g(q => { q.box(0, 0, 1, 0, .22, .22, 0, 6.6, 0x8b8e8c); q.box(0, 1.2, 1, 0, .08, 2.6, 5.6, 5.7, 0x8b8e8c); }),
      pylon: g(q => { const c = 0x9ba0a0; for (const x of [-1, 1]) for (const z of [-1, 1]) q.strut([x * 2.6, 0, z * 2.6], [x * .6, 20, z * .6], .16, c), q.strut([x * .6, 20, z * .6], [0, 30, 0], .13, c); for (const y of [0, 6, 12]) { const r = 2.6 - y * .1, s = 2.6 - (y + 6) * .1; for (const [a, b] of [[[1, 1], [-1, 1]], [[1, -1], [-1, -1]], [[1, 1], [1, -1]], [[-1, 1], [-1, -1]]]) q.strut([a[0] * r, y, a[1] * r], [b[0] * s, y + 6, b[1] * s], .09, c); } for (const y of [21, 26]) q.strut([y === 21 ? -4.4 : -3.4, y, 0], [y === 21 ? 4.4 : 3.4, y, 0], .16, c); })
    };
  }
}
const shade = (c, k) => [16, 8, 0].reduce((a, s) => a | Math.min(255, Math.round((c >> s & 255) * k)) << s, 0);
const lines = (v, mat) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3)); return new THREE.LineSegments(g, mat); };
const tmp = new THREE.Color();
/** Small mesh writer: coloured boxes, faces and strips. */
export class Geo {
  constructor(strip) { this.p = []; this.c = []; this.r = strip ? [] : null; this.i = []; this.n = 0; this.up = strip; this.cache = new Map(); }
  vert(x, y, z, c, a, b, d) { this.p.push(x, y, z); let k = this.cache.get(c); if (!k) { tmp.set(c); this.cache.set(c, k = [tmp.r * 255, tmp.g * 255, tmp.b * 255]); } this.c.push(k[0], k[1], k[2]); if (this.r) this.r.push(a, b, d); return this.n++; }
  quad() { const b = this.n - 4; this.i.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  face(a, b, c, d, col) { for (const v of [a, b, c, d]) this.vert(v[0], v[1], v[2], col); this.quad(); }
  tri(a, b, c, col) { for (const v of [a, b, c]) this.i.push(this.vert(v[0], v[1], v[2], col)); }
  /** Box centred on x,z; w along (dx,dz), d across it, from height y0 to y1. */
  box(x, z, dx, dz, w, d, y0, y1, col) { const b = this.n, ax = dx * w / 2, az = dz * w / 2, bx = -dz * d / 2, bz = dx * d / 2; for (const y of [y0, y1]) { this.vert(x - ax - bx, y, z - az - bz, col); this.vert(x + ax - bx, y, z + az - bz, col); this.vert(x + ax + bx, y, z + az + bz, col); this.vert(x - ax + bx, y, z - az + bz, col); } for (let q = 0; q < 4; q++) { const a = b + q, e = b + (q + 1) % 4; this.i.push(a, a + 4, e, e, a + 4, e + 4); } this.i.push(b + 4, b + 6, b + 5, b + 4, b + 7, b + 6); if (y0 > .3) this.i.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  wall(a, b, y0, y1, d, col) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > .05) this.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (b[0] - a[0]) / l, (b[1] - a[1]) / l, l + d, d, y0, y1, col); }
  strut(a, b, w, col) { for (const [x, z] of [[w, 0], [0, w]]) this.face([a[0] - x, a[1] - (Math.abs(a[1] - b[1]) < .1 ? w : 0), a[2] - z], [b[0] - x, b[1] - (Math.abs(a[1] - b[1]) < .1 ? w : 0), b[2] - z], [a[0] + x, a[1], a[2] + z], [b[0] + x, b[1], b[2] + z], col); }
  prism(p, y0, y1, col) { for (let q = 0; q < p.length; q++) { const a = p[q], b = p[(q + 1) % p.length]; this.face([a[0], y0, a[1]], [b[0], y0, b[1]], [a[0], y1, a[1]], [b[0], y1, b[1]], col); } const r = p.map(v => new THREE.Vector2(v[0], v[1])), b = this.n; for (const v of p) this.vert(v[0], y1, v[1], col); for (const f of THREE.ShapeUtils.triangulateShape(r, [])) this.i.push(b + f[0], b + f[1], b + f[2]); }
  build() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3)); if (this.r) { g.setAttribute('rl', new THREE.BufferAttribute(new Float32Array(this.r), 3)); const n = new Float32Array(this.n * 3); for (let q = 1; q < n.length; q += 3) n[q] = 1; g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); } else g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(this.c), 3, true)); g.setIndex(this.i); return g; }
}
