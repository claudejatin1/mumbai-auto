// Buildings and water for the Mumbai map, streamed around the player. Works beside MumbaiRoads and uses the same coordinates.
import * as THREE from 'three';
import { Geo } from './mumbai-scenery.js';
import { NIGHT } from './mumbai-daylight.js';

const CELL = 500;

export class MumbaiCity {
  /** @param {import('./mumbai-roads.js').MumbaiRoads} roads  @param {{radius?:number, waterRadius?:number}} opts how far buildings and water are drawn, metres */
  constructor(roads, opts = {}) {
    this.base = roads.base; this.m = roads.manifest; this.radius = opts.radius ?? 1300; this.waterRadius = opts.waterRadius ?? 3500; this.detailRadius = opts.detailRadius ?? 380; this.roads = roads;
    this.group = new THREE.Group(); this.tiles = new Map(); this.cells = new Map(); this.water = new Map(); this.packs = new Map(); this.busy = true;
    this.haveB = new Set(this.m.buildings.tiles.map(t => t[0] + '_' + t[1])); this.haveW = new Set(this.m.water.tiles.map(t => t.join('_')));
    this._materials(roads.groundMaterialProps);
  }
  /** Call every frame (or a few times a second) with the player position. seconds drives the waves. */
  update(x, z, seconds = 0) {
    this.waterMat.uniforms.t.value = seconds;
    const far = (k, T) => { const [i, j] = k.split('_').map(Number); return Math.hypot(Math.max(i * T - x, 0, x - (i + 1) * T), Math.max(j * T - z, 0, z - (j + 1) * T)); };
    const near = (T, R, have) => { const o = []; for (let i = Math.floor((x - R) / T); i <= Math.floor((x + R) / T); i++) for (let j = Math.floor((z - R) / T); j <= Math.floor((z + R) / T); j++) if (have.has(i + '_' + j) && far(i + '_' + j, T) <= R) o.push(i + '_' + j); return o; };
    const BT = this.m.buildings.tileSize, WT = this.m.tileSize, wb = near(BT, this.radius, this.haveB), ww = near(WT, this.waterRadius, this.haveW);
    for (const k of wb) if (!this.tiles.has(k)) this._loadBuildings(k);
    for (const k of ww) if (!this.water.has(k)) this._loadWater(k);
    for (const [k, t] of this.tiles) if (t.ready && far(k, BT) > this.radius + 500) { for (const c of t.cells) { this._drop(c); this.cells.delete(c.id); } this.tiles.delete(k); }
    for (const [k, w] of this.water) if (w.ready && far(k, WT) > this.waterRadius + 800) { for (const o of w.obj) { this.group.remove(o); o.geometry.dispose(); } this.water.delete(k); }
    let best = null, bd = this.radius;
    for (const c of this.cells.values()) { const d = far(c.key, CELL); if (d > this.radius + 250) this._drop(c); else if (!c.mesh && d < bd) { bd = d; best = c; } }
    if (best) this._build(best);                                            // one cell per call keeps frames smooth
    const more = !best && this._details(x, z, far);
    return this.busy = !!best || more || wb.some(k => !this.tiles.get(k)?.ready) || ww.some(k => !this.water.get(k)?.ready);
  }

  // ---------------------------------------------------------------- loading
  async _get(folder, k, kind) {
    const n = (this.m[folder] || this.m.scenery).packSize, url = n ? this.base + folder + '/' + k.split('_').map(v => Math.floor(v / n)).join('_') + '.json' : this.base + folder + '/' + k + (kind === 'bin' ? '.bin.gz' : '.json');
    const pull = async () => { const r = await fetch(url); if (!r.ok) throw new Error(url + ': ' + r.status); return n || kind !== 'bin' ? r.json() : r.arrayBuffer(); };
    let d;
    if (n) {                                                               // several tiles bundled in one file
      if (!this.packs.has(url)) { this.packs.set(url, pull()); if (this.packs.size > 8) this.packs.delete(this.packs.keys().next().value); }
      try { d = (await this.packs.get(url))[k]; } catch (e) { this.packs.delete(url); throw e; }
      if (kind === 'bin') d = Uint8Array.from(atob(d), c => c.charCodeAt(0)).buffer;
    } else d = await pull();
    if (kind !== 'bin') return d;
    const b = new Uint8Array(d);                                           // some servers unzip on the way, so look before unzipping
    return b[0] === 31 && b[1] === 139 ? new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : d;
  }
  /** The buildings of one tile: outline p (x, z pairs in metres), height h, base, type, area and name. */
  async readBuildings(k) {
    const b = await this._get('buildings', k, 'bin'), out = [];
    const [N, V, L] = new Uint32Array(b, 0, 3), T = this.m.buildings.tileSize, [ti, tj] = k.split('_').map(Number); let o = 12;
    const take = (C, n) => { const a = new C(b.slice(o, o + n * C.BYTES_PER_ELEMENT)); o += n * C.BYTES_PER_ELEMENT; return a; };
    const cnt = take(Uint8Array, N), type = take(Uint8Array, N), h = take(Uint16Array, N), base = take(Uint8Array, N), a0 = take(Uint16Array, N * 2), d = take(Int16Array, (V - N) * 2);
    const names = new Map(JSON.parse(new TextDecoder().decode(new Uint8Array(b, o, L))));
    for (let i = 0, q = 0; i < N; i++) {
      const p = new Float32Array(cnt[i] * 2); let x = a0[2 * i], z = a0[2 * i + 1]; p[0] = ti * T + x / 10; p[1] = tj * T + z / 10; let ar = 0;
      for (let c = 1; c < cnt[i]; c++, q++) { x += d[2 * q]; z += d[2 * q + 1]; p[2 * c] = ti * T + x / 10; p[2 * c + 1] = tj * T + z / 10; }
      for (let c = 0, e = cnt[i] - 1; c < cnt[i]; e = c++) ar += (p[2 * e] - p[0]) * (p[2 * c + 1] - p[1]) - (p[2 * c] - p[0]) * (p[2 * e + 1] - p[1]);
      out.push({ p, h: h[i] / 10, base: base[i], type: type[i], area: Math.abs(ar) / 2, name: names.get(i) });
    }
    return out;
  }
  async _loadBuildings(k) {
    const t = { ready: false, cells: [] }, by = new Map(); this.tiles.set(k, t); let all; try { all = await this.readBuildings(k); } catch (e) { setTimeout(() => this.tiles.delete(k), 3000); this.lastError = e; return; }
    for (const b of all) { const key = Math.floor(b.p[0] / CELL) + '_' + Math.floor(b.p[1] / CELL); let l = by.get(key); if (!l) by.set(key, l = []); l.push(b); }
    for (const [key, list] of by) {                                         // tiles can share a border cell, so the key also names the tile
      const c = { key, id: key + '@' + k, list, mesh: null }; t.cells.push(c); this.cells.set(c.id, c);
    }
    t.ready = true;
  }
  async _loadWater(k) {
    const w = { ready: false, obj: [] }; this.water.set(k, w); let j; try { j = await this._get('water', k, 'json'); } catch (e) { setTimeout(() => this.water.delete(k), 3000); this.lastError = e; return; }
    const S = this.m.tileSize, [ti, tj] = k.split('_').map(Number);
    j.forEach((polys, kind) => {
      if (!polys.length) return; const pos = [], idx = [];
      for (const p of polys) {
        const r = p.map(a => { const v = []; for (let i = 0; i < a.length; i += 2) v.push(new THREE.Vector2(a[i] / 10, a[i + 1] / 10)); return v; }), o = pos.length / 3;
        for (const f of THREE.ShapeUtils.triangulateShape(r[0], r.slice(1))) idx.push(o + f[0], o + f[1], o + f[2]);
        for (const q of r) for (const v of q) pos.push(v.x, 0, v.y);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx);
      const m = new THREE.Mesh(g, [this.waterMat, this.wetMat, this.sandMat][kind]); m.position.set(ti * S, 0, tj * S); m.renderOrder = [-17, -18, -19][kind]; this.group.add(m); w.obj.push(m);
    });
    w.ready = true;
  }

  // ---------------------------------------------------------------- queries
  /** Pushes a circle of radius r out of buildings. Returns {x, z, building} or null when nothing is touched. */
  collide(x, z, r = 0.8, y = 0) {
    let hit = null; const i0 = Math.floor(x / CELL), j0 = Math.floor(z / CELL);
    for (const c of this.cells.values()) {
      const [i, j] = c.key.split('_').map(Number); if (Math.abs(i - i0) > 1 || Math.abs(j - j0) > 1) continue;
      for (const b of c.list) {
        const p = b.p, n = p.length / 2, reach = 40 + 2 * Math.sqrt(b.area) + r; if (Math.abs(p[0] - x) > reach || Math.abs(p[1] - z) > reach || y >= b.h || b.base > y + 2 || b.type === 7) continue;
        let inside = false, bd = Infinity, bx = 0, bz = 0;
        for (let a = 0, e = n - 1; a < n; e = a++) {
          const x1 = p[2 * e], z1 = p[2 * e + 1], x2 = p[2 * a], z2 = p[2 * a + 1]; if ((z1 > z) !== (z2 > z) && x < (x2 - x1) * (z - z1) / (z2 - z1) + x1) inside = !inside;
          const dx = x2 - x1, dz = z2 - z1, t = Math.min(1, Math.max(0, ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz || 1))), px = x1 + dx * t, pz = z1 + dz * t, d = Math.hypot(x - px, z - pz); if (d < bd) { bd = d; bx = px; bz = pz; }
        }
        if (!inside && bd >= r) continue; const s = (inside ? -1 : 1) / (bd || 1), k = r + 0.02; x = bx + (x - bx) * s * k; z = bz + (z - bz) * s * k; hit = b;
      }
    }
    return hit && { x, z, building: hit };
  }
  /** Named buildings in the loaded area. */
  *landmarks(x, z, r = 300) { for (const c of this.cells.values()) for (const b of c.list) if (b.name && Math.hypot(b.p[0] - x, b.p[1] - z) < r) yield b; }

  // ---------------------------------------------------------------- close-up detail: shop signs, awnings, balconies, roofs
  _undetail(c) { c.job = null; if (c.extra) { this.group.remove(c.extra); c.extra.geometry.dispose(); c.extra = null; } }
  _details(x, z, far) {
    let best = null, bd = this.detailRadius; for (const c of this.cells.values()) { const d = far(c.key, CELL); if (d > this.detailRadius + 150) { if (c.extra || c.job) this._undetail(c); } else if (c.mesh && !c.extra && d < bd) { bd = d; best = c; } }
    if (!best) return false; best.job ??= this._dress(best); const t = performance.now(); let r; do r = best.job.next(); while (!r.done && performance.now() - t < 3);
    if (r.done) { best.job = null; best.extra = new THREE.Mesh(r.value.build(), this.detailMat); const [i, j] = best.key.split('_').map(Number); best.extra.position.set(i * CELL, 0, j * CELL); this.group.add(best.extra); } return true;
  }
  *_dress(c) {
    const [ci, cj] = c.key.split('_').map(Number), X = ci * CELL, Z = cj * CELL, g = new Geo(), SIGN = [0xc62f2a, 0x1f5fa8, 0xe0b020, 0x23804a, 0xe8e2d2, 0xd8641f, 0x7b2d6b, 0x16324f], CLOTH = [0x2d62a8, 0x2f7d5a, 0xb8402c, 0xcfa030, 0x8b8578, 0x3b8fb5], WALL = [0xb9a988, 0xa99480, 0x98a3a5, 0xaaa79c, 0x9ba088, 0xab946a, 0x94756a];
    for (const b of c.list) {
      const p = b.p, n = p.length / 2, sd = Math.abs(p[0] * 73.1 + p[1] * 31.7) * 10 | 0, R = k => { let h = Math.imul(sd + k * 7919, 2654435761); h ^= h >>> 15; h = Math.imul(h, 1597334677); return ((h ^ h >>> 13) >>> 0) / 4294967296; }, small = b.area < 70 && b.h < 9; if (b.type === 7 || b.base > 2) continue;
      const shops = b.h > 4.2 && [0, 2, 3].includes(b.type), balcony = b.h > 8 && b.area > 70 && [0, 1, 2].includes(b.type) && R(1) < .72, wall = WALL[sd % 7], floors = Math.min(24, Math.floor(b.h / 3.1)); let cx = 0, cz = 0;
      for (let q = 0, e = n - 1; q < n; e = q++) {
        const x1 = p[2 * e] - X, z1 = p[2 * e + 1] - Z, x2 = p[2 * q] - X, z2 = p[2 * q + 1] - Z, l = Math.hypot(x2 - x1, z2 - z1); cx += x2 / n; cz += z2 / n; if (l < .4) continue; const dx = (x2 - x1) / l, dz = (z2 - z1) / l, ox = dz, oz = -dx;
        if (!small && b.area > 45) g.wall([x1 - ox * .1, z1 - oz * .1], [x2 - ox * .1, z2 - oz * .1], b.h, b.h + .85, .2, wall);   // parapet
        else if (l > 2) g.face([x1 + ox * .45, b.h - .12, z1 + oz * .45], [x2 + ox * .45, b.h - .12, z2 + oz * .45], [x1, b.h + .06, z1], [x2, b.h + .06, z2], [0x6b7780, 0x7a5540, 0x3f6d95][sd % 3]);   // eaves
        if (l < 3.2) continue;
        if (shops || small) {
          const mx = (x1 + x2) / 2 + ox, mz = (z1 + z2) / 2 + oz, near = this.roads.nearest(mx + X, mz + Z, 0, { range: 13 });
          if (near && near.edge.cls < 8 && (near.x - X - mx) * ox + (near.z - Z - mz) * oz > -1) {
            const k = Math.max(1, Math.floor(l / 3.3)), w = l / k, room = near.dist - near.edge.width / 2;
            for (let a = 0; a < k; a++) {
              const r = R(q * 31 + a), r2 = R(q * 37 + a + 5), x = x1 + dx * w * (a + .5), z = z1 + dz * w * (a + .5), top = small ? Math.min(2.5, b.h - .3) : 3.05;
              if (!small || r < .35) g.box(x + ox * .1, z + oz * .1, dx, dz, w * .93, .2, top - .62, top + (r2 < .25 && !small ? .35 : 0), SIGN[Math.floor(r * 977) % 8]);
              if (!small) { const t = SIGN[Math.floor(r * 977) % 8] === 0xe8e2d2 || SIGN[Math.floor(r * 977) % 8] === 0xe0b020 ? 0x8c1c1c : 0xf3eedd, bw = w * (.22 + .2 * r2), sx = x + ox * .22, sz = z + oz * .22; g.face([sx - dx * bw, top - .42, sz - dz * bw], [sx + dx * bw, top - .42, sz + dz * bw], [sx - dx * bw, top - .2, sz - dz * bw], [sx + dx * bw, top - .2, sz + dz * bw], t); }
              if (r2 > .45 && room > .3) { const d = Math.min(1.3, room), y = top - .62, A = [x - dx * w * .46, z - dz * w * .46], B = [x + dx * w * .46, z + dz * w * .46]; g.face([A[0], y, A[1]], [B[0], y, B[1]], [A[0] + ox * d, y - .38, A[1] + oz * d], [B[0] + ox * d, y - .38, B[1] + oz * d], CLOTH[Math.floor(r2 * 991) % 6]); }
            }
          }
        }
        if (balcony && l > 4.6) {
          const k = Math.floor(l / 5.4) || 1, w = l / k, solid = R(2) < .5, bw = Math.min(w * .62, 3.4);
          for (let a = 0; a < k; a++) { if (R(q * 41 + a) < .3) continue; const x = x1 + dx * w * (a + .5), z = z1 + dz * w * (a + .5); for (let f = 1; f < floors; f++) { const y = f * 3.1, r = R(q * 43 + a * 7 + f); g.box(x + ox * .45, z + oz * .45, dx, dz, bw, .9, y - .12, y + (solid || r < .3 ? .9 : .06), r < .3 ? CLOTH[Math.floor(r * 997) % 6] : wall); if (!solid && r >= .3) g.face([x - dx * bw / 2 + ox * .88, y + .8, z - dz * bw / 2 + oz * .88], [x + dx * bw / 2 + ox * .88, y + .8, z + dz * bw / 2 + oz * .88], [x - dx * bw / 2 + ox * .88, y + .95, z - dz * bw / 2 + oz * .88], [x + dx * bw / 2 + ox * .88, y + .95, z + dz * bw / 2 + oz * .88], 0x3a3834); } }
        }
        if (floors > 1 && !small) for (let f = 1; f < Math.min(floors, 9); f++) if (R(q * 47 + f) < .3) { const t = .8 + R(q * 53 + f) * (l - 1.6); g.box(x1 + dx * t + ox * .22, z1 + dz * t + oz * .22, dx, dz, .85, .42, f * 3.1 + .25, f * 3.1 + .85, 0xc4c2bb); }   // air conditioners
      }
      const inside = (x, z) => { let s = false; for (let a = 0, e = n - 1; a < n; e = a++) { const za = p[2 * a + 1] - Z, ze = p[2 * e + 1] - Z, xa = p[2 * a] - X, xe = p[2 * e] - X; if ((za > z) !== (ze > z) && x < (xe - xa) * (z - za) / (ze - za) + xa) s = !s; } return s; };
      if (b.area > 45 && b.h > 5.5) {
        const l = Math.hypot(p[2] - p[0], p[3] - p[1]) || 1, dx = (p[2] - p[0]) / l, dz = (p[3] - p[1]) / l, s = Math.sqrt(b.area) * .24, on = (a, e, r) => { const x = cx + dx * a - dz * e, z = cz + dz * a + dx * e; return inside(x + r, z) && inside(x - r, z) && inside(x, z + r) && inside(x, z - r) ? [x, z] : null; };
        if (b.area > 110) { const o = on(s * (R(5) - .5), s * (R(6) - .5), 1.8); if (o) { g.box(o[0], o[1], dx, dz, 3, 2.6, b.h, b.h + 2.5, wall); if (b.h > 14) g.box(o[0], o[1], dx, dz, 2.6, 2.2, b.h + 2.5, b.h + 4, 0x8d887f); } }
        for (let a = 0; a < 1 + Math.min(4, b.area / 120); a++) { const o = on(s * 2.4 * (R(7 + a) - .5), s * 2.4 * (R(17 + a) - .5), 1); if (!o) continue; const r = .55 + .3 * R(27 + a); for (let k = 0; k < 2; k++) g.box(o[0], o[1], Math.cos(k * .785), Math.sin(k * .785), r * 1.7, r * 1.7, b.h, b.h + 1.5 + r * .4 - k * .02, R(37 + a) < .75 ? 0x201f1e : 0xd8d5cb); }   // water tanks
      }
      yield;
    }
    return g;
  }

  // ---------------------------------------------------------------- meshes
  _drop(c) { this._undetail(c); if (!c.mesh) return; this.group.remove(c.mesh); c.mesh.geometry.dispose(); c.mesh = null; }
  _build(c) {
    const [i, j] = c.key.split('_').map(Number), ox = i * CELL, oz = j * CELL; let n = 0; for (const b of c.list) n += b.p.length + 2;
    const pos = new Float32Array(n * 3), along = new Float32Array(n), dat = new Uint8Array(n * 4), idx = []; let v = 0;
    for (const b of c.list) {
      const p = b.p, k = p.length / 2, y0 = b.type === 7 && !b.base ? Math.max(0, b.h - 0.6) : b.base, small = b.area < 70 && b.h < 9 ? 1 : 0, seed = (Math.abs(p[0] * 73.1 + p[1] * 31.7) * 10 | 0) % 251, s = v;
      for (let q = 0, u = 0; q <= k; q++) { const e = q % k; if (q) u += Math.hypot(p[2 * e] - p[2 * q - 2], p[2 * e + 1] - p[2 * q - 1]); for (const y of [y0, b.h]) { along[v] = u; pos.set([p[2 * e] - ox, y, p[2 * e + 1] - oz], v * 3); dat.set([b.type + small * 16, seed, Math.min(255, b.h - y0), y0], v * 4); v++; } }
      for (let q = 0; q < k; q++) { const a = s + 2 * q, e = a + 2; idx.push(a, a + 1, e, e, a + 1, e + 1); }
      if (k === 3) idx.push(s + 1, s + 5, s + 3); else if (k === 4 && convex(p)) idx.push(s + 1, s + 5, s + 3, s + 1, s + 7, s + 5);
      else { const r = []; for (let q = 0; q < k; q++) r.push(new THREE.Vector2(p[2 * q], p[2 * q + 1])); for (const f of THREE.ShapeUtils.triangulateShape(r, [])) idx.push(s + 1 + 2 * f[0], s + 1 + 2 * f[2], s + 1 + 2 * f[1]); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('bu', new THREE.BufferAttribute(along, 1)); g.setAttribute('bd', new THREE.BufferAttribute(dat, 4)); g.setIndex(v > 65535 ? new THREE.BufferAttribute(new Uint32Array(idx), 1) : new THREE.BufferAttribute(new Uint16Array(idx), 1));
    c.mesh = new THREE.Mesh(g, this.buildingMat); c.mesh.position.set(ox, 0, oz); c.mesh.name = 'buildings ' + c.id; this.group.add(c.mesh);
  }
  _materials(groundProps) {
    const noise = 'float hs(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);} float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x),f.y);}\n';
    this.detailMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    this.detailMat.onBeforeCompile = s => {                                  // shop signs are lit from the evening on
      s.uniforms.shops = NIGHT.shops; s.vertexShader = 'varying highp vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;');
      s.fragmentShader = 'uniform float shops; varying highp vec3 vW;\n' + noise + s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vColor.rgb*.75*step(2.4,vW.y)*step(vW.y,3.42)*step(hs(floor(vW.xz/7.)),shops);');
    }; this.detailMat.customProgramCacheKey = () => 'mumbai-detail';
    const B = this.buildingMat = new THREE.MeshLambertMaterial({ flatShading: true });
    B.onBeforeCompile = s => {
      for (const n of ['windows', 'shops', 'lamps']) s.uniforms[n] = NIGHT[n];
      s.vertexShader = 'attribute vec4 bd; attribute float bu; varying highp float vU; varying vec4 vD; varying highp vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvD=bd; vU=bu; vW=(modelMatrix*vec4(position,1.)).xyz;');
      s.fragmentShader = 'uniform float windows,shops,lamps; vec3 lit=vec3(0.); varying highp float vU; varying vec4 vD; varying highp vec3 vW;\n' + noise + s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=lit;').replace('#include <color_fragment>', `#include <color_fragment>
        { float ty=floor(vD.x+.5), small=step(15.5,ty); ty-=16.*small; float sd=floor(vD.y+.5)/251., H=vD.z, y=vW.y-vD.w; vec3 N=normalize(cross(dFdx(vW),dFdy(vW))); vec3 col; float r2=fract(sd*17.3), r3=fract(sd*41.7);
          if(abs(N.y)>.5){                                            // roofs: tin and blue tarpaulin on small huts, stained concrete elsewhere
            col = small>.5 ? (r2<.3?vec3(.10,.27,.47):r2<.6?vec3(.33,.20,.14):r2<.8?vec3(.40,.39,.37):vec3(.27,.28,.29)) : ty==4.?mix(vec3(.38,.42,.45),vec3(.30,.40,.42),r2):ty==1.&&r2<.45?vec3(.42,.19,.12):mix(vec3(.42,.40,.36),vec3(.30,.29,.27),r2);
            col*=.82+.3*ns(vW.xz*.35);
          } else {
            col = r2<.25?vec3(.66,.58,.44):r2<.42?vec3(.60,.47,.38):r2<.56?vec3(.46,.53,.55):r2<.7?vec3(.62,.60,.55):r2<.82?vec3(.52,.55,.44):r2<.92?vec3(.62,.50,.27):vec3(.50,.32,.27);
            if(ty==3.) col=mix(col,vec3(.36,.45,.50),.55); if(ty==4.) col=mix(col,vec3(.50,.52,.52),.7); if(ty==6.) col=mix(vec3(.80,.74,.62),vec3(.74,.46,.24),step(.6,r2));
            col*=.86+.22*r3; float u=vU;
            col*=mix(.74,1.,smoothstep(0.,2.5,y))*(.88+.2*ns(vec2(u*.5,y*.12)));
            float fh=3.1, w=small>.5?3.4:2.7; vec2 g=vec2(u/w,y/fh), f=fract(g), c=floor(g); vec2 aa=fwidth(g)+.001; float fade=1.-smoothstep(.25,.9,max(aa.x,aa.y));
            if(ty!=7. && y<H-.6){
              vec2 lo=vec2(.24,.32), hi=vec2(.76,.80); if(ty==3.){lo=vec2(.06,.22);hi=vec2(.94,.88);} if(ty==4.){lo=vec2(.3,.62);hi=vec2(.7,.86);}
              vec2 e=smoothstep(lo-aa,lo+aa,f)*(1.-smoothstep(hi-aa,hi+aa,f)); float win=e.x*e.y*step(.12,hs(c+sd*91.));
              vec3 gl=mix(vec3(.06,.08,.10),vec3(.30,.33,.33),hs(c*1.7+sd*13.)*.6);
              if(c.y<.5 && ty!=1. && ty!=6. && small<.5){ float sh=step(.08,f.x)*step(f.x,.92)*step(f.y,.78); gl=mix(vec3(.13,.12,.11),vec3(.30,.20,.12),hs(c+sd*7.)); win=sh; }
              col=mix(col,gl,win*fade+(1.-fade)*.22);
              if(windows+shops>0.){                                   // lights inside: each window has its own hour, homes glow warm, offices and some tube lights white
                bool shop=c.y<.5&&ty!=1.&&ty!=6.&&small<.5; float on=shop?shops:windows, h1=hs(c*3.1+sd*57.), h2=hs(c*5.3+sd*23.); vec3 lc=mix(vec3(1.,.66,.32),ty==3.?vec3(.80,.92,1.):vec3(.86,.95,.92),step(ty==3.?.2:.66,h2));
                lit=lc*mix(on*.13,win*step(h1+.001,on)*(shop?.62:.22+.42*fract(h2*7.))*(shop?1.:.75+.25*ns(vec2(u*3.,y*3.))),fade); }
              col=mix(col,col*1.18,(1.-smoothstep(.0,.05+aa.y,f.y))*fade*step(.5,c.y)*(1.-small));   // floor bands
            }
          }
          diffuseColor.rgb=col*1.25; if(abs(N.y)<.5) lit+=col*vec3(1.,.68,.38)*lamps*.3*exp(-max(y,0.)*.16); }`);
    };
    B.customProgramCacheKey = () => 'mumbai-building';
    const flat = (color, code) => { const m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, ...groundProps }); m.onBeforeCompile = s => {
      s.vertexShader = 'varying highp vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;');
      s.fragmentShader = 'varying highp vec3 vW;\n' + noise + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + code); }; m.customProgramCacheKey = () => code; return m; };
    this.wetMat = flat(0x7d8a4c, 'float q=ns(vW.xz*.22)*.6+ns(vW.xz*.05)*.6; diffuseColor.rgb*=.55+.7*q;'); this.sandMat = flat(0xcdb27c, 'diffuseColor.rgb*=.88+.2*ns(vW.xz*.3);');
    this.waterMat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, fog: true, ...groundProps,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { t: { value: 0 }, sky: { value: new THREE.Color(0xe9c79c) }, deep: { value: new THREE.Color(0x24544f) }, sun: { value: new THREE.Vector3(-.6, .8, .35).normalize() }, glint: { value: new THREE.Color(.8, .68, .48) } }]),
      vertexShader: '#include <fog_pars_vertex>\nvarying highp vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vec4 mvPosition=viewMatrix*w; gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}',
      fragmentShader: 'uniform float t; uniform vec3 sky,deep,sun,glint; varying highp vec3 vW;\n#include <fog_pars_fragment>\n' + noise + `
        float hh(vec2 p){ return ns(p*.16+vec2(t*.22,t*.13))*1.1+ns(p*.47-vec2(t*.33,-t*.21))*.45; }
        void main(){ vec3 V=normalize(cameraPosition-vW); float d=length(cameraPosition-vW), k=1./(1.+d*.012), e=.35; float a=hh(vW.xz), b=hh(vW.xz+vec2(e,0.)), c=hh(vW.xz+vec2(0.,e));
          vec3 N=normalize(vec3((a-b)/e*.55*k,1.,(a-c)/e*.55*k)); float fr=.05+.8*pow(1.-max(dot(N,V),0.),4.);
          vec3 col=mix(deep*(.8+.35*ns(vW.xz*.012)),sky,fr); col+=glint*pow(max(dot(reflect(-V,N),sun),0.),90.);
          gl_FragColor=vec4(col,1.);\n#include <colorspace_fragment>\n#include <fog_fragment>\n}` });
  }
}
function convex(p) { let s = 0; for (let i = 0; i < 4; i++) { const a = 2 * i, b = 2 * ((i + 1) % 4), c = 2 * ((i + 2) % 4), k = (p[b] - p[a]) * (p[c + 1] - p[b + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[b]); if (k * s < 0) return false; s = k || s; } return true; }
