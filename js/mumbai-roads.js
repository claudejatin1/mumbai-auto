// Mumbai road network for Three.js: streaming tiles, road meshes, lanes, nearest-road lookup, routing.
// Units are metres. x = east, y = up, z = south. Traffic drives on the left.
import * as THREE from 'three';

export const FLAG = { oneway: 1, bridge: 2, tunnel: 4, link: 8, roundabout: 16, private: 32, toll: 64, unpaved: 128,
  lanesTagged: 256, speedTagged: 512, lit: 1024, main: 2048, widthTagged: 4096 };
const CELL = 1000, HASH = 50, LIFT = 0.12;
const D2R = Math.PI / 180;

// Local transverse Mercator (WGS84), the same projection the data was built with.
function tmerc(lon0, lat0) {
  const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f), ep = e2 / (1 - e2);
  const M = p => a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * p - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * p)
    + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * p) - (35 * e2 ** 3 / 3072) * Math.sin(6 * p));
  const M0 = M(lat0 * D2R);
  return (lon, lat) => {
    const p = lat * D2R, s = Math.sin(p), c = Math.cos(p), t = Math.tan(p) ** 2, N = a / Math.sqrt(1 - e2 * s * s), C = ep * c * c, A = (lon - lon0) * D2R * c;
    const x = N * (A + (1 - t + C) * A ** 3 / 6 + (5 - 18 * t + t * t + 72 * C - 58 * ep) * A ** 5 / 120);
    const y = M(p) - M0 + N * Math.tan(p) * (A * A / 2 + (5 - t + 9 * C + 4 * C * C) * A ** 4 / 24);
    return { x, z: -y };
  };
}

export class MumbaiRoads {
  /** @param {string} base folder that holds manifest.json  @param {{radius?:number}} opts radius: how far roads are drawn, metres */
  static async load(base = 'data/', opts = {}) {
    const r = new MumbaiRoads(); r.base = base.replace(/\/?$/, '/'); r.radius = opts.radius ?? 1800;
    r.manifest = await r._json('manifest.json');
    r.toGame = tmerc(r.manifest.origin.lon, r.manifest.origin.lat);
    r.tileSet = new Set(r.manifest.tiles.map(t => t[0] + '_' + t[1]));
    return r;
  }
  constructor() {
    this.group = new THREE.Group(); this.tiles = new Map(); this.edges = new Map(); this.hash = new Map(); this.cells = new Map(); this.built = new Map();
    this.nodeUse = new Map(); this.points = []; this.tick = 0; this._materials();
  }
  async _json(p) { const q = await fetch(this.base + p); if (!q.ok) throw new Error(p + ': ' + q.status); return q.json(); }

  async _tile(k) {                                                          // single tiles, or packs of n x n tiles when the manifest says so
    const n = this.manifest.packSize; if (!n) return this._json('tiles/' + k + '.json');
    const p = k.split('_').map(v => Math.floor(v / n)).join('_'); this.packs ??= new Map();
    if (!this.packs.has(p)) { this.packs.set(p, this._json('packs/' + p + '.json')); if (this.packs.size > 4) this.packs.delete(this.packs.keys().next().value); }
    try { return (await this.packs.get(p))[k]; } catch (e) { this.packs.delete(p); throw e; }
  }

  // ---------------------------------------------------------------- streaming
  /** Call every frame (or a few times a second) with the player position. */
  update(x, z) {
    this.pit.position.set(x, 0, z);
    const T = this.manifest.tileSize, R = this.radius + 300, want = new Set();
    for (let i = Math.floor((x - R) / T); i <= Math.floor((x + R) / T); i++)
      for (let j = Math.floor((z - R) / T); j <= Math.floor((z + R) / T); j++) { const k = i + '_' + j; if (this.tileSet.has(k) && Math.hypot(Math.max(i * T - x, 0, x - (i + 1) * T), Math.max(j * T - z, 0, z - (j + 1) * T)) <= R) want.add(k); }
    for (const k of want) if (!this.tiles.has(k)) this._loadTile(k);
    for (const [k, t] of this.tiles) if (!want.has(k) && t.ready) {        // keep a tile until it is clearly behind us
      const [i, j] = k.split('_').map(Number), dx = Math.max(i * T - x, 0, x - (i + 1) * T), dz = Math.max(j * T - z, 0, z - (j + 1) * T);
      if (Math.hypot(dx, dz) > R + 700) this._dropTile(k);
    }
    let best = null, bd = Infinity;
    for (const [k, c] of this.cells) {
      const d = Math.hypot(Math.max(c.i * CELL - x, 0, x - (c.i + 1) * CELL), Math.max(c.j * CELL - z, 0, z - (c.j + 1) * CELL));
      const has = this.built.get(k);
      if (d > this.radius + 200) { if (has) this._dropCell(k); } else if ((!has || has.stamp !== c.stamp) && d < bd) { bd = d; best = k; }
    }
    if (best) this._buildCell(best);                                        // one cell per call keeps frames smooth
    return this.busy = !!best || [...want].some(k => !this.tiles.get(k)?.ready);
  }
  async _loadTile(k) {
    const t = { ready: false, ids: [], pts: [] }; this.tiles.set(k, t);
    let j; try { j = await this._tile(k); } catch (e) { setTimeout(() => this.tiles.delete(k), 3000); this.lastError = e; return; }   // try again in 3 s; offline, every frame would ask for it
    const [ti, tj] = k.split('_').map(Number), S = this.manifest.tileSize;
    for (const r of j.edges) {
      const id = r[0]; t.ids.push(id); let e = this.edges.get(id);
      if (e) { e.refs++; continue; }
      const g = r[13], n = g.length / 2, x = new Float64Array(n), z = new Float64Array(n), y = new Float32Array(n), s = new Float32Array(n);
      let a = 0, b = 0, h = 0;
      for (let i = 0; i < n; i++) {
        a += g[2 * i]; b += g[2 * i + 1]; x[i] = ti * S + a / 100; z[i] = tj * S + b / 100;
        if (r[14]) { h += r[14][i]; y[i] = h / 100; }
        if (i) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
      }
      e = { id, a: r[1], b: r[2], cls: r[3], flags: r[4], lanesF: r[5], lanesB: r[6], width: r[7] / 10, speed: r[8], layer: r[9], name: j.names[r[10]], ref: j.names[r[11]], osm: r[12], x, y, z, s, length: s[n - 1], raised: !!r[14], refs: 1 };
      this.edges.set(id, e); this._index(e, 1);
    }
    t.pts = j.points.map(p => ({ kind: this.manifest.pointKinds[p[0]], x: p[1] / 10, y: p[2] / 10, z: p[3] / 10, edge: p[4] }));
    t.ready = true;
  }
  _dropTile(k) {
    for (const id of this.tiles.get(k).ids) { const e = this.edges.get(id); if (--e.refs === 0) { this._index(e, -1); this.edges.delete(id); } }
    this.tiles.delete(k);
  }
  _index(e, add) {
    const m = e.x.length >> 1, i = Math.floor(e.x[m] / CELL), j = Math.floor(e.z[m] / CELL), k = i + '_' + j;
    let c = this.cells.get(k); if (!c) this.cells.set(k, c = { i, j, ids: new Set(), stamp: 0 });
    add > 0 ? c.ids.add(e.id) : c.ids.delete(e.id); c.stamp = ++this.tick;
    if (!c.ids.size) { this.cells.delete(k); this._dropCell(k); }
    for (const n of [e.a, e.b]) { let u = this.nodeUse.get(n); if (!u) this.nodeUse.set(n, u = new Set()); add > 0 ? u.add(e.id) : u.delete(e.id); if (!u.size) this.nodeUse.delete(n); }
    const seen = new Set();
    for (let q = 1; q < e.x.length; q++) {
      const L = e.s[q] - e.s[q - 1], st = Math.max(1, Math.ceil(L / (HASH / 2)));
      for (let h = 0; h <= st; h++) seen.add(Math.floor((e.x[q - 1] + (e.x[q] - e.x[q - 1]) * h / st) / HASH) + '_' + Math.floor((e.z[q - 1] + (e.z[q] - e.z[q - 1]) * h / st) / HASH));
    }
    for (const h of seen) { let u = this.hash.get(h); if (!u) this.hash.set(h, u = new Set()); add > 0 ? u.add(e.id) : u.delete(e.id); if (!u.size) this.hash.delete(h); }
  }

  // ---------------------------------------------------------------- queries
  /** Closest road to a point. Pass y so flyovers and the road below are told apart. */
  nearest(x, z, y = null, { range = 60, filter = null } = {}) {
    const c = Math.ceil(range / HASH), i0 = Math.floor(x / HASH), j0 = Math.floor(z / HASH), seen = new Set(); let best = null, bd = Infinity;
    for (let i = i0 - c; i <= i0 + c; i++) for (let j = j0 - c; j <= j0 + c; j++) for (const id of this.hash.get(i + '_' + j) || []) {
      if (seen.has(id)) continue; seen.add(id); const e = this.edges.get(id); if (filter && !filter(e)) continue;
      for (let q = 1; q < e.x.length; q++) {
        const dx = e.x[q] - e.x[q - 1], dz = e.z[q] - e.z[q - 1], L2 = dx * dx + dz * dz; if (!L2) continue;
        const t = Math.min(1, Math.max(0, ((x - e.x[q - 1]) * dx + (z - e.z[q - 1]) * dz) / L2)), px = e.x[q - 1] + dx * t, pz = e.z[q - 1] + dz * t, py = e.y[q - 1] + (e.y[q] - e.y[q - 1]) * t;
        const d = Math.hypot(x - px, z - pz); if (d > range) continue;
        const cost = Math.max(0, d - e.width / 2) + (y === null ? 0 : 6 * Math.max(0, Math.abs(y - py) - 1)) + d * 0.01;
        if (cost < bd) { const L = Math.sqrt(L2); bd = cost; best = { edge: e, x: px, y: py + LIFT, z: pz, s: e.s[q - 1] + L * t, dist: d, onRoad: d <= e.width / 2 + 0.3, dirX: dx / L, dirZ: dz / L, slope: (e.y[q] - e.y[q - 1]) / L, lateral: ((x - px) * dz - (z - pz) * dx) / L }; }
      }
    }
    return best;
  }
  /** Lateral offset (metres, + = left of the a->b direction) of a lane. dir 1 = a->b, -1 = b->a. Lane 0 is the kerb lane. */
  laneOffset(e, dir = 1, lane = 0) {
    const shared = !(e.flags & FLAG.oneway) && !e.lanesB;
    if (shared) return dir * Math.min(e.width / 4, 1.2);
    const w = e.width / (e.lanesF + e.lanesB), n = dir > 0 ? e.lanesF : e.lanesB;
    return dir * (e.width / 2 - w * (Math.min(lane, Math.max(0, n - 1)) + 0.5));
  }
  /** Position and heading at distance s along an edge, shifted sideways by off. */
  pointAt(e, s, off = 0) {
    s = Math.min(e.length, Math.max(0, s)); let lo = 1, hi = e.s.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (e.s[m] < s) lo = m + 1; else hi = m; }
    const L = e.s[lo] - e.s[lo - 1] || 1, t = (s - e.s[lo - 1]) / L, dx = (e.x[lo] - e.x[lo - 1]) / L, dz = (e.z[lo] - e.z[lo - 1]) / L;
    return { x: e.x[lo - 1] + dx * L * t + dz * off, y: e.y[lo - 1] + (e.y[lo] - e.y[lo - 1]) * t + LIFT, z: e.z[lo - 1] + dz * L * t - dx * off, dirX: dx, dirZ: dz };
  }
  /** Edge ids that can be entered from node n (both ends loaded only near the player). */
  edgesAt(n) { return [...(this.nodeUse.get(n) || [])].map(i => this.edges.get(i)); }
  /** Points such as traffic signals and toll booths in the loaded tiles. */
  *pointsNear(x, z, r = 300) { for (const t of this.tiles.values()) for (const p of t.pts) if (Math.hypot(p.x - x, p.z - z) < r) yield p; }

  // ---------------------------------------------------------------- routing over the whole region
  async loadGraph() {
    return this.graph ??= (async () => {
      const q = await fetch(this.base + this.manifest.graph.file); if (!q.ok) throw new Error('graph: ' + q.status);
      const buf = this.manifest.graph.file.endsWith('.json') ? Uint8Array.from(atob((await q.json())[0]), c => c.charCodeAt(0)).buffer : await q.arrayBuffer(), { nodes: N, edges: E, turns: T } = this.manifest.graph; let o = 0;
      const take = (C, n) => { const a = new C(buf.slice(o, o + n * C.BYTES_PER_ELEMENT)); o += n * C.BYTES_PER_ELEMENT; return a; };
      const g = { N, E, pos: take(Int32Array, N * 3), ab: take(Int32Array, E * 2), len: take(Float32Array, E), flags: take(Uint16Array, E), speed: take(Uint8Array, E), cls: take(Uint8Array, E), turns: take(Int32Array, T * 4) };
      g.start = new Uint32Array(N + 1); for (const n of g.ab) g.start[n + 1]++; for (let i = 0; i < N; i++) g.start[i + 1] += g.start[i];
      const at = g.start.slice(); g.adj = new Uint32Array(E * 2);           // directed edge = id*2 (a->b) or id*2+1 (b->a)
      for (let i = 0; i < E; i++) { g.adj[at[g.ab[2 * i]]++] = 2 * i; g.adj[at[g.ab[2 * i + 1]]++] = 2 * i + 1; }
      g.no = new Set(); g.only = new Map();
      for (let i = 0; i < T; i++) { const [f, v, t, k] = g.turns.subarray(4 * i, 4 * i + 4), key = f + '_' + v; if (k) { if (!g.only.has(key)) g.only.set(key, new Set()); g.only.get(key).add(t); } else g.no.add(key + '_' + t); }
      return this.graphNow = g;
    })().catch(e => { this.graph = null; throw e; });
  }
  /** Roads that can be reached by driving at most limit metres from {edge, s, dir}. Returns a Map of edge id to metres driven when entering it. Obeys the same rules as route(). */
  async reach(from, limit = 2000) {
    const g = await this.loadGraph(), out = new Map(), best = new Map(), ow = e => g.flags[e] & FLAG.oneway, L = g.len[from.edge], q = [];   // q: buckets of 25 m
    const put = (d, m) => { if (m <= limit && m < (best.get(d) ?? Infinity)) { best.set(d, m); (q[m / 25 | 0] ??= []).push(d); } };
    if (from.dir !== -1 || ow(from.edge)) put(2 * from.edge, L - from.s); if (from.dir !== 1 && !ow(from.edge)) put(2 * from.edge + 1, from.s);
    for (let b = 0; b < q.length; b++) for (let k = 0; k < (q[b]?.length ?? 0); k++) {
      const d = q[b][k], m = best.get(d), e = d >> 1, n = g.ab[2 * e + (d & 1 ? 0 : 1)], key = e + '_' + n, only = g.only.get(key); if ((m / 25 | 0) < b) continue;
      for (let i = g.start[n]; i < g.start[n + 1]; i++) {
        const t = g.adj[i], f = t >> 1; if ((t & 1 && ow(f)) || (f === e && g.start[n + 1] - g.start[n] > 1) || (only && !only.has(f)) || g.no.has(key + '_' + f) || g.flags[f] & FLAG.private) continue;
        if (m < (out.get(f) ?? Infinity)) out.set(f, m); put(t, m + g.len[f]);
      }
    }
    return out;
  }
  /** Fastest route between two spots given as {edge id, s along it}. from.dir (1 or -1) is the way the player faces, so a U-turn at the start is avoided. Obeys one-ways and turn restrictions. */
  async route(from, to, { avoidPrivate = true } = {}) {
    const g = await this.loadGraph(), S = 2 * g.E, cost = new Float32Array(S).fill(Infinity), prev = new Int32Array(S).fill(-1), done = new Uint8Array(S);
    const mid = g.ab[2 * to.edge], tx = g.pos[3 * mid] / 100, tz = g.pos[3 * mid + 2] / 100, VM = 100 / 3.6;
    const v = e => Math.max(8, g.speed[e] * 0.8) / 3.6, head = d => g.ab[(d >> 1) * 2 + (d & 1 ? 0 : 1)];
    const est = d => { const n = head(d); return Math.max(0, Math.hypot(g.pos[3 * n] / 100 - tx, g.pos[3 * n + 2] / 100 - tz) - g.len[to.edge]) / VM; };
    const hk = [], hv = [];
    const push = (k, x) => { let i = hk.length; hk.push(k); hv.push(x); while (i) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; } hk[i] = k; hv[i] = x; };
    const pop = () => { const r = hv[0], k = hk.pop(), x = hv.pop(), n = hk.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && hk[c + 1] < hk[c]) c++; if (hk[c] >= k) break; hk[i] = hk[c]; hv[i] = hv[c]; i = c; } hk[i] = k; hv[i] = x; } return r; };
    const ow = e => g.flags[e] & FLAG.oneway, L = g.len[from.edge];
    const direct = from.edge === to.edge && (to.s >= from.s || !ow(from.edge));
    if (direct) return { edges: [{ id: from.edge, dir: to.s >= from.s ? 1 : -1 }], nodes: [], length: Math.abs(to.s - from.s), time: Math.abs(to.s - from.s) / v(from.edge) };
    const st = (d, c) => { if (c < cost[d]) { cost[d] = c; push(c + est(d), d); } };
    st(2 * from.edge, (L - from.s) / v(from.edge) + (from.dir < 0 ? 20 : 0)); if (!ow(from.edge)) st(2 * from.edge + 1, from.s / v(from.edge) + (from.dir > 0 ? 20 : 0));
    let end = -1, best = Infinity;
    while (hk.length) {
      if (hk[0] >= best) break;
      const d = pop(); if (done[d]) continue; done[d] = 1; const e = d >> 1, n = head(d), key = e + '_' + n, only = g.only.get(key);
      for (let i = g.start[n]; i < g.start[n + 1]; i++) {
        const q = g.adj[i], f = q >> 1; if ((q & 1 && ow(f)) || (f === e && g.start[n + 1] - g.start[n] > 1) || (only && !only.has(f)) || g.no.has(key + '_' + f)) continue;
        if (f === to.edge) { const c = cost[d] + (q & 1 ? g.len[f] - to.s : to.s) / v(f); if (c < best) { best = c; end = q; this._end = d; } continue; }
        const c = cost[d] + g.len[f] / v(f) * (avoidPrivate && g.flags[f] & FLAG.private ? 8 : 1) * (g.cls[f] > 7 ? 1.5 : 1) + 1.5;
        if (c < cost[q]) { cost[q] = c; prev[q] = d; push(c + est(q), q); }
      }
    }
    if (end < 0) return null;
    const seq = [end]; for (let d = this._end; d >= 0; d = prev[d]) seq.push(d); seq.reverse();
    let length = 0; const nodes = [];
    seq.forEach((d, i) => { const l = g.len[d >> 1]; length += i === 0 ? (d & 1 ? from.s : l - from.s) : i === seq.length - 1 ? (d & 1 ? l - to.s : to.s) : l; if (i < seq.length - 1) { const n = head(d); nodes.push([g.pos[3 * n] / 100, g.pos[3 * n + 1] / 100, g.pos[3 * n + 2] / 100]); } });
    return { edges: seq.map(d => ({ id: d >> 1, dir: d & 1 ? -1 : 1 })), nodes, length, time: best };
  }

  // ---------------------------------------------------------------- meshes
  _materials() {
    this.uniforms = { uNight: { value: 0 } };
    const road = under => {
      const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
      if (under) Object.assign(m, { stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilRef: 1 });
      m.onBeforeCompile = s => {
        s.vertexShader = 'attribute vec4 ra; attribute vec4 rb; varying highp vec4 vA; varying vec4 vB; varying highp vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvA=ra;vB=rb;vW=(modelMatrix*vec4(position,1.)).xyz;');
        s.fragmentShader = `varying highp vec4 vA; varying vec4 vB; varying highp vec3 vW;
          float hsh(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
          float ln(float d,float w){float a=fwidth(d)+.001;return (1.-smoothstep(w-a*.5,w+a*.5,abs(d)))*clamp(w*3./a,0.,1.);}\n` + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
          { float u=vA.x,s=vA.y,L=vA.z,hw=vA.w; float lf=vB.x,lb=vB.y; int fl=int(vB.z+.5); float c=vB.w;
            bool ow=mod(float(fl),2.)>.5, disc=mod(floor(float(fl)/2.),2.)>.5, dirt=mod(floor(float(fl)/4.),2.)>.5, ja=mod(floor(float(fl)/8.),2.)>.5, jb=mod(floor(float(fl)/16.),2.)>.5;
            vec3 col=dirt?vec3(.34,.25,.16):mix(vec3(.085,.088,.095),vec3(.15,.147,.14),clamp(c/8.,0.,1.));
            col*=.9+.2*hsh(floor(vW.xz*2.));
            float edge=hw-abs(u), m=0.; vec3 paint=vec3(.75);
            bool free=!disc&&!dirt&&c<5.5&&(!ja||s>7.)&&(!jb||L-s>7.);
            if(free){
              float w=2.*hw/(lf+lb), fromL=hw-u;
              if(c<3.5) m=max(m,ln(edge-.35,.07));
              float k=floor(fromL/w+.5), d=fromL-k*w; float dash=step(fract(s/9.),.34);
              if(k>.5&&k<lf+lb-.5){
                if(!ow&&abs(k-lf)<.5){ if(lf+lb>3.5){float q=max(ln(d-.14,.06),ln(d+.14,.06)); if(q>m){m=q;paint=vec3(.85,.6,.12);}} else m=max(m,ln(d,.06)*dash);}
                else m=max(m,ln(d,.06)*dash);
              }
            }
            if(!disc&&!dirt&&c<4.5) col=mix(col,vec3(.24,.22,.19),smoothstep(.3,.0,edge)*.7);
            diffuseColor.rgb=mix(col,paint,m*.85);
          }`);
      };
      m.customProgramCacheKey = () => 'mumbai-road';
      return m;
    };
    const wall = under => new THREE.MeshLambertMaterial({ color: 0x9a958a, side: THREE.DoubleSide, ...(under ? { stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilRef: 1 } : {}) });
    this.mat = { road: road(false), roadU: road(true), wall: wall(false), wallU: wall(true),
      cut: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide, stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp }) };
    // earth seen through the cuts in the ground: a big shallow box that follows the player
    this.pit = new THREE.Mesh(new THREE.BoxGeometry(9000, 40, 9000).translate(0, -20, 0), [0, 1, 2, 3, 4, 5].map(i => new THREE.MeshBasicMaterial({ color: 0x6b5b3f, side: THREE.BackSide, depthWrite: false, fog: false, visible: i !== 2 })));
    this.pit.renderOrder = -40; this.pit.frustumCulled = false; this.group.add(this.pit);
    /** Use these settings on your ground material so underpasses are cut out of it. Needs WebGLRenderer({stencil:true}). */
    this.groundMaterialProps = { depthWrite: false, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc };
  }
  /** Call with true while the camera is below ground level, so tunnels are drawn. */
  setUnderground(on) { for (const m of [this.mat.roadU, this.mat.wallU]) m.stencilFunc = on ? THREE.AlwaysStencilFunc : THREE.EqualStencilFunc; }
  _dropCell(k) { const b = this.built.get(k); if (!b) return; this.group.remove(b.obj); b.obj.traverse(o => o.geometry?.dispose()); this.built.delete(k); }
  _buildCell(k) {
    const c = this.cells.get(k), ox = c.i * CELL, oz = c.j * CELL;
    const G = { road: buf(true), roadU: buf(true), wall: buf(), wallU: buf(), cut: buf() };
    for (const id of c.ids) this._ribbon(this.edges.get(id), G, ox, oz);
    const nodes = new Set(); for (const id of c.ids) { const e = this.edges.get(id); nodes.add(e.a); nodes.add(e.b); }
    for (const n of nodes) this._joint(n, G, ox, oz);
    this._dropCell(k);
    const obj = new THREE.Group(); obj.position.set(ox, 0, oz); obj.name = 'roads ' + k;
    const order = { cut: -30, roadU: -10, wallU: -10, road: 0, wall: 0 };
    for (const n in G) if (G[n].idx.length) { const m = new THREE.Mesh(G[n].geometry(), this.mat[n]); m.renderOrder = order[n]; m.receiveShadow = true; obj.add(m); }
    this.group.add(obj); this.built.set(k, { obj, stamp: c.stamp });
  }
  _joint(n, G, ox, oz) {                                                    // rounded patch that closes the gaps where roads meet
    const es = this.edgesAt(n); if (es.length < 2) return; let r = 0, top = null;
    for (const e of es) if (e.width / 2 > r) { r = e.width / 2; top = e; }
    const i = top.a === n ? 0 : top.x.length - 1, y = top.y[i]; if (es.length === 2 && Math.abs(y) > 0.3) return;
    const g = y < -0.1 ? G.roadU : G.road, x = top.x[i] - ox, z = top.z[i] - oz, h = y + LIFT - (Math.abs(y) > 0.3 ? 0.12 : 0.008) - top.cls * 0.004, b = g.n, N = 14, fl = 2 + (top.flags & FLAG.unpaved ? 4 : 0);
    g.v(x, h, z, 0, 1, 0, [0, 0, 1, r], [1, 0, fl, top.cls]);
    for (let q = 0; q < N; q++) { const a = q / N * 2 * Math.PI; g.v(x + Math.cos(a) * r, h, z - Math.sin(a) * r, 0, 1, 0, [0, 0, 1, r], [1, 0, fl, top.cls]); g.idx.push(b, b + 1 + q, b + 1 + (q + 1) % N); }
  }
  _ribbon(e, G, ox, oz) {
    const n = e.x.length, hw = e.width / 2, lift = LIFT - e.cls * 0.004, nx = new Float32Array(n), nz = new Float32Array(n);
    for (let i = 0; i < n; i++) {                                           // mitred left-hand normals
      const p = Math.max(0, i - 1), q = Math.min(n - 1, i + 1), d = (a, b) => { const x = e.x[b] - e.x[a], z = e.z[b] - e.z[a], l = Math.hypot(x, z) || 1; return [z / l, -x / l]; };
      const A = i ? d(p, i) : d(i, q), B = i < n - 1 ? d(i, q) : A; let x = A[0] + B[0], z = A[1] + B[1]; const l = Math.hypot(x, z) || 1; x /= l; z /= l;
      const k = 1 / Math.max(0.5, x * A[0] + z * A[1]); nx[i] = x * k; nz[i] = z * k;
    }
    const deg = m => this.nodeUse.get(m)?.size || 0;
    const fl = (e.flags & FLAG.oneway ? 1 : 0) + (e.flags & FLAG.unpaved ? 4 : 0) + (deg(e.a) > 2 ? 8 : 0) + (deg(e.b) > 2 ? 16 : 0), lb = !(e.flags & FLAG.oneway) && !e.lanesB ? 0 : e.lanesB, rb = [e.lanesF, lb, fl, e.cls];
    // walls stop short of junctions, so they never stand across a joining road
    const clear = m => deg(m) < 3 ? 0 : 1 + 1.6 * Math.max(...this.edgesAt(m).map(q => q.width / 2)), ca = e.raised ? clear(e.a) : 0, cb = e.raised ? clear(e.b) : 0;
    const trim = (a, c, i) => {
      const L = e.s[i] - e.s[i - 1] || 1, t0 = Math.max(0, (ca - e.s[i - 1]) / L), t1 = Math.min(1, (e.length - cb - e.s[i - 1]) / L); if (t0 >= t1) return null;
      const at = t => a.map((v, k) => v + (c[k] - v) * t); return [at(t0), at(t1)];
    };
    for (let i = 1; i < n; i++) {
      const under = Math.min(e.y[i - 1], e.y[i]) < -0.1, g = under ? G.roadU : G.road, w = under ? G.wallU : G.wall, b = g.n, P = [];
      for (const j of [i - 1, i]) for (const sd of [1, -1]) {
        const x = e.x[j] - ox + nx[j] * hw * sd, z = e.z[j] - oz + nz[j] * hw * sd; P.push([x, e.y[j], z]);
        g.v(x, e.y[j] + lift, z, 0, 1, 0, [hw * sd, e.s[j], e.length, hw], rb);
      }
      g.idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      if (!e.raised) continue;
      const hi = Math.max(e.y[i - 1], e.y[i]), sides = [[0, 2, 1], [1, 3, -1]];
      if (under) {
        if (Math.min(e.y[i - 1], e.y[i]) > -5.8) { const c = G.cut.n; for (const p of P) G.cut.v(p[0], 0.0, p[2], 0, 1, 0); G.cut.idx.push(c, c + 1, c + 2, c + 1, c + 3, c + 2); }
        for (const [a, c, s] of sides) { const q = trim(P[a], P[c], i); if (q) wallQ(w, q[0], q[1], p => p[1], () => 0.05, nx[i] * s, nz[i] * s); }
      } else if (hi > 0.25) {
        const br = e.flags & FLAG.bridge;
        for (const [a, c, s] of sides) {
          wallQ(w, P[a], P[c], p => br ? Math.max(0, p[1] - 1.1) : 0, p => p[1] + lift - 0.02, nx[i] * s, nz[i] * s);
          const q = br && hi > 1.2 && trim(P[a], P[c], i); if (q) wallQ(w, q[0], q[1], p => p[1] + lift - 0.02, p => p[1] + lift + 0.85, nx[i] * s, nz[i] * s);
        }
        if (br && hi > 1.5) { const c = w.n; for (const p of P) w.v(p[0], Math.max(0, p[1] - 1.1), p[2], 0, -1, 0); w.idx.push(c, c + 2, c + 1, c + 1, c + 2, c + 3); }
      }
    }
    if (e.flags & FLAG.bridge) for (let s = 15; s < e.length - 5; s += 30) {  // piers, skipped where they would stand on a road
      const p = this.pointAt(e, s); if (p.y < 3.5) continue;
      const below = this.nearest(p.x, p.z, null, { range: 14, filter: q => q !== e && Math.min(q.y[0], q.y[q.y.length - 1]) < p.y - 3 && !(q.flags & FLAG.bridge) });
      if (below && below.dist < below.edge.width / 2 + 1) continue;
      const r = Math.min(1.1, hw * 0.4), w = G.wall, b = w.n, t = p.y - 1;
      for (const [a, c] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) { const x = p.x - ox + (p.dirX * a + p.dirZ * c) * r, z = p.z - oz + (p.dirZ * a - p.dirX * c) * r; for (const h of [0, t]) w.v(x, h, z, (p.dirX * a + p.dirZ * c) * .7, 0, (p.dirZ * a - p.dirX * c) * .7); }
      for (let q = 0; q < 4; q++) { const a = b + 2 * q, c = b + 2 * ((q + 1) % 4); w.idx.push(a, a + 1, c, c, a + 1, c + 1); }
    }
  }
}
function wallQ(w, a, b, lo, hi, nx, nz) {
  const c = w.n; for (const p of [a, b]) { w.v(p[0], lo(p), p[2], nx, 0, nz); w.v(p[0], hi(p), p[2], nx, 0, nz); }
  w.idx.push(c, c + 1, c + 2, c + 2, c + 1, c + 3);
}
function buf(road) {
  const p = [], nr = [], a = [], b = [];
  return { idx: [], n: 0, v(x, y, z, i, j, k, ra, rb) { p.push(x, y, z); nr.push(i, j, k); if (road) { a.push(...ra); b.push(...rb); } this.n++; },
    geometry() { const g = new THREE.BufferGeometry(), F = (d, n) => new THREE.BufferAttribute(new Float32Array(d), n); g.setAttribute('position', F(p, 3)); g.setAttribute('normal', F(nr, 3)); if (road) { g.setAttribute('ra', F(a, 4)); g.setAttribute('rb', F(b, 4)); } g.setIndex(this.n > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.idx), 1) : new THREE.BufferAttribute(new Uint16Array(this.idx), 1)); return g; } };
}
