// Close-up detail for the full map: every street, buildings, water, parks, railways and names, drawn as the player zooms in.
// The map tiles are the same files the 3D world uses. They are fetched for the part of the map in view and painted once into square pictures, so dragging stays smooth.
import { FLAG } from './mumbai-roads.js';

const PIC = 512;                                                             // pixels along one picture
const FROM = .08, HOUSES = .28;                                              // CSS pixels per metre from which streets and buildings are shown
const BACK = '#2f2c22', EDGE = '#1d1c17', WATER = '#2f5a5c';
const LAND = { tree: '#2f3a25', shrub: '#31341f', grass: '#353722', crop: '#353520', marsh: '#2b3f35', mangrove: '#27402f', park: '#35502c', pitch: '#4a4f2a', yard: '#38342b', bare: '#38332a' };
//            colour, thinnest line in CSS pixels, names from this zoom on
const ROAD = [['#fff6d8', 2.6, .1], ['#ffc814', 2.2, .1], ['#cbb98a', 1.4, .16], ['#a0977a', 1, .2], ['#8d8569', .9, .3], ['#7b7560', .7, .5], ['#736d59', .6, .55], ['#736d59', .6, .6], ['#615c4b', .45, 1], ['#615c4b', .45, 1]];
const PLACE = { village: .05, neighbourhood: .08, quarter: .08, suburb: .022 };
//             dot colour, shown from this zoom on
const SPOT = { airport: ['#9fd0ff', .08], station: ['#ff8a6b', .12], metro: ['#c9a2ff', .16], sight: ['#ffc814', .2], beach: ['#ffe1a0', .2], mall: ['#7fd6e8', .4], bus: ['#8fc1ff', .4], temple: ['#ffb35c', .5], college: ['#d8c6a0', .6], market: ['#7fd6e8', .6], park: ['#8fd07a', .4], cinema: ['#7fd6e8', .8], hospital: ['#ff9c9c', .8], hotel: ['#d8c6a0', 1], food: ['#ffcf8a', 1.6] };
const ORDER = Object.keys(SPOT);

/** The width of a main road on the map, in CSS pixels, at k pixels per metre. */
export const mainWidth = (cls, k) => ROAD[cls][1] * Math.min(2, .7 + k * 6);
export const mainColor = cls => ROAD[cls][0];

export class MapDetail {
  /** @param {{places:any[], spots:{name:string,kind:string,x:number,z:number}[], food?:() => Promise<any[]>, redraw:() => void}} opts places: areas from places.json; food is asked for once, close up; redraw is called when more detail is ready */
  constructor(roads, city, { places, spots, food, redraw }) {
    this.roads = roads; this.city = city; this.redraw = redraw; this.places = places; this.food = food; this.spots = spots.filter(s => SPOT[s.kind]).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    this.m = roads.manifest; this.haveO = new Set(this.m.scenery.objects.map(t => t.join('_')));
    this.data = new Map(); this.pics = new Map(); this.spare = []; this.loading = 0; this.tick = 0; this.want = []; this.widths = new Map();
  }

  // ---------------------------------------------------------------- the picture under the names
  /** Which pictures cover the view. v = {x, z, k}, w and h in device pixels, d = device pixels per CSS pixel. */
  _view(v, w, h, d) {
    if (v.k < FROM) return null;
    const s = v.k * d, n = Math.ceil(Math.log2(s) * 2 - .01), scale = 2 ** (n / 2), T = PIC / scale, x0 = v.x - w / 2 / s, z0 = v.z - h / 2 / s, list = [];
    for (let i = Math.floor(x0 / T); i * T < x0 + w / s; i++) for (let j = Math.floor(z0 / T); j * T < z0 + h / s; j++) if (this._any(i * T, j * T, T)) list.push({ id: n + '/' + d + '/' + i + '/' + j, n, d, i, j, T, scale, far: Math.hypot((i + .5) * T - v.x, (j + .5) * T - v.z) });
    return list.sort((a, b) => a.far - b.far);
  }
  _any(x, z, T) { const S = this.m.tileSize; for (let i = Math.floor(x / S); i * S < x + T; i++) for (let j = Math.floor(z / S); j * S < z + T; j++) if (this._has(i + '_' + j)) return true; return false; }
  _has(k) { return this.roads.tileSet.has(k) || this.city.haveW.has(k); }
  /** Draws what is ready. rough() draws the plain map and is only called where some detail is still missing. */
  draw(c, v, w, h, d, rough) {
    const list = this.want = this._view(v, w, h, d) || []; this.tick++; let all = list.length > 0;
    for (const p of list) { const q = this.pics.get(p.id); if (q) q.used = this.tick; else all = false; }
    const S = this.m.tileSize, x0 = v.x - w / 2 / v.k / d, z0 = v.z - h / 2 / v.k / d;
    if (all) for (let i = Math.floor(x0 / S); i * S < x0 + w / v.k / d; i++) for (let j = Math.floor(z0 / S); j * S < z0 + h / v.k / d; j++) if (!this._has(i + '_' + j)) all = false;
    if (!all) rough();
    const s = v.k * d, X = x => Math.round((x - v.x) * s + w / 2), Z = z => Math.round((z - v.z) * s + h / 2);
    const put = q => { const { i, j, T } = q.p, a = X(i * T), b = Z(j * T), e = X((i + 1) * T), f = Z((j + 1) * T); if (e > 0 && f > 0 && a < w && b < h) { c.drawImage(q.canvas, a, b, e - a, f - b); q.used = this.tick; } };
    c.setTransform(1, 0, 0, 1, 0, 0); c.imageSmoothingEnabled = true;
    if (!all && list.length) { const n = list[0].n; for (const q of [...this.pics.values()].filter(q => q.p.n !== n && Math.abs(q.p.n - n) < 5).sort((a, b) => a.p.n - b.p.n)) put(q); }   // the last zoom level, until this one is painted
    for (const p of list) { const q = this.pics.get(p.id); if (q) put(q); }
    if (list.length) this._work();
  }
  /** Frees the pictures when the map is closed. The map files stay for the next time. */
  rest() { for (const q of this.pics.values()) q.canvas.width = q.canvas.height = 0; for (const c of this.spare) c.width = c.height = 0; this.pics.clear(); this.spare = []; this.want = []; }

  // ---------------------------------------------------------------- loading and painting, a little at a time
  _needs(p) {
    const o = [], x = p.i * p.T, z = p.j * p.T, S = this.m.tileSize, B = this.m.buildings.tileSize, add = (kind, size, pad, has) => { for (let i = Math.floor((x - pad) / size); i * size < x + p.T + pad; i++) for (let j = Math.floor((z - pad) / size); j * size < z + p.T + pad; j++) if (has(i + '_' + j)) o.push(kind + i + '_' + j); };
    add('t', S, 0, k => this._has(k)); if (p.scale / p.d >= HOUSES) add('b', B, 60, k => this.city.haveB.has(k)); return o;
  }
  _work() {
    if (this.timer) return;
    this.timer = requestAnimationFrame(() => {
      this.timer = 0; const t0 = performance.now(); let done = 0, waiting = false;
      for (const p of this.want) {
        if (this.pics.has(p.id)) continue; const need = this._needs(p); let ready = true;
        for (const k of need) { const t = this.data.get(k); if (t) t.used = this.tick; if (!t?.ready) { ready = false; this._fetch(k); } }
        if (!ready) continue; if (done && performance.now() - t0 > 12) { waiting = true; break; }
        this._paint(p, need.map(k => this.data.get(k))); done++;
      }
      if (done) this.redraw(); if (waiting) this._work();
    });
  }
  async _fetch(k) {
    const old = this.data.get(k); if (this.loading >= 6 || old && !(old.failed < performance.now())) return;
    const t = { used: this.tick, ready: false, failed: Infinity }; this.data.set(k, t); this.loading++;
    try { Object.assign(t, k[0] === 'b' ? { houses: await this._houses(k.slice(1)) } : await this._ground(k.slice(1))); t.ready = true; } catch (e) { console.warn('Map detail', k, e); t.failed = performance.now() + 4000; setTimeout(() => this.want.length && this._work(), 4100); }   // try again a little later
    this.loading--;
    if (this.data.size > 70) for (const [q, o] of [...this.data].filter(e => e[1].ready && e[1].used < this.tick).sort((a, b) => a[1].used - b[1].used).slice(0, this.data.size - 70)) this.data.delete(q);
    if (this.want.length) { this._work(); if (t.ready) this.redraw(); }
  }
  async _houses(k) {
    const list = await this.city.readBuildings(k); for (const b of list) { let x = Infinity, z = Infinity, X = -Infinity, Z = -Infinity; for (let i = 0; i < b.p.length; i += 2) { x = Math.min(x, b.p[i]); X = Math.max(X, b.p[i]); z = Math.min(z, b.p[i + 1]); Z = Math.max(Z, b.p[i + 1]); } b.box = [x, z, X, Z]; }
    return list;
  }
  async _ground(k) {
    const [i, j] = k.split('_').map(Number), S = this.m.tileSize, X = i * S, Z = j * S, own = this.roads.tileSet.has(k);
    const [r, water, land, o] = await Promise.all([own ? this.roads._tile(k) : null, this.city.haveW.has(k) ? this.city._get('water', k, 'json') : [], own ? this.city._get('land', k, 'bin') : null, this.haveO.has(k) ? this.city._get('objects', k, 'json') : {}]);
    const line = (g, from, step, unit) => { const p = new Float32Array((g.length - from) / step * 2); let a = 0, b = 0; for (let q = from, n = 0; q < g.length; q += step) { a += g[q]; b += g[q + 1]; p[n++] = X + a / unit; p[n++] = Z + b / unit; } return p; };
    const box = p => { let x = Infinity, z = Infinity, x1 = -Infinity, z1 = -Infinity; for (let q = 0; q < p.length; q += 2) { x = Math.min(x, p[q]); x1 = Math.max(x1, p[q]); z = Math.min(z, p[q + 1]); z1 = Math.max(z1, p[q + 1]); } return [x, z, x1, z1]; };
    const edges = (r?.edges || []).map(e => { const p = line(e[13], 0, 2, 100); return { a: e[1], b: e[2], cls: e[3], flags: e[4], width: e[7] / 10, name: r.names[e[10]] || r.names[e[11]], p, box: box(p) }; }).sort((a, b) => b.cls - a.cls);
    const wet = (water || []).map(polys => { const path = new Path2D(); for (const poly of polys) for (const g of poly) { for (let q = 0; q < g.length; q += 2) q ? path.lineTo(X + g[q] / 10, Z + g[q + 1] / 10) : path.moveTo(X + g[q] / 10, Z + g[q + 1] / 10); path.closePath(); } return path; });
    let tint = null;
    if (land) {
      tint = document.createElement('canvas'); tint.width = tint.height = 400; const c = tint.getContext('2d'), im = c.createImageData(400, 400), a = new Uint8Array(land), rgb = this.m.scenery.land.map(n => LAND[n] || BACK).map(s => [1, 3, 5].map(q => parseInt(s.slice(q, q + 2), 16)));
      for (let q = 0; q < 160000; q++) { im.data.set(rgb[a[q]], q * 4); im.data[q * 4 + 3] = 255; } c.putImageData(im, 0, 0);
    }
    return { X, Z, edges, wet, tint, rails: (o.rails || []).map(g => line(g[1], 0, 3, 10)), platforms: (o.platforms || []).map(g => line(g, 0, 2, 10)), bus: (o.bus || []).map(b => [X + b[0] / 10, Z + b[1] / 10]), names: this._chains(edges) };
  }
  _paint(p, data) {
    const canvas = this.spare.pop() || document.createElement('canvas'); canvas.width = canvas.height = PIC; const c = canvas.getContext('2d'), { scale: s, d, T } = p, k = s / d, x = p.i * T, z = p.j * T, S = this.m.tileSize, px = d / s;
    const hit = b => b[0] < x + T + 30 && b[2] > x - 30 && b[1] < z + T + 30 && b[3] > z - 30, trace = q => { c.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) c.lineTo(q[i], q[i + 1]); };
    c.fillStyle = EDGE; c.fillRect(0, 0, PIC, PIC); c.setTransform(s, 0, 0, s, -x * s, -z * s); c.lineJoin = 'round'; c.imageSmoothingEnabled = true;
    const ground = data.filter(t => t.edges), houses = data.filter(t => t.houses).flatMap(t => t.houses.filter(b => hit(b.box)));
    this.edge ??= (() => { const b = new Path2D(); for (const g of this.m.boundary) { for (let i = 0; i < g.length; i += 2) i ? b.lineTo(g[i], g[i + 1]) : b.moveTo(g[i], g[i + 1]); b.closePath(); } return b; })();
    c.save(); c.fillStyle = c.strokeStyle = BACK; if (k < .3) { c.fill(this.edge); c.lineWidth = 200; c.stroke(this.edge); c.clip(this.edge); } else c.fillRect(x, z, T, T);   // the border line is rough, so it is left out close up
    for (const t of ground) if (t.tint) c.drawImage(t.tint, t.X, t.Z, S + 1 / s, S + 1 / s); c.restore();
    for (const [i, color] of [[2, '#5b5138'], [1, '#2b4436'], [0, WATER]]) { c.fillStyle = color; for (const t of ground) if (t.wet[i]) c.fill(t.wet[i], 'evenodd'); }
    if (houses.length) {
      for (const big of [0, 1]) { c.beginPath(); for (const b of houses) if ((b.h > 20 ? 1 : 0) === big) { trace(b.p); c.closePath(); } c.fillStyle = big ? '#5d5442' : '#494335'; c.fill(); if (k > .55) { c.strokeStyle = big ? '#857a61' : '#675f4c'; c.lineWidth = .7 * px; c.stroke(); } }
    }
    c.beginPath(); for (const t of ground) for (const q of t.platforms) trace(q); c.fillStyle = '#8a8272'; c.fill();
    c.beginPath(); for (const t of ground) for (const q of t.rails) trace(q); c.strokeStyle = '#a9685a'; c.lineWidth = Math.max(1.1 * px, 1.6); c.stroke();
    if (k > .7) { c.setLineDash([1.2, 3]); c.strokeStyle = '#c99a8d'; c.lineWidth = 2.8; c.stroke(); c.setLineDash([]); }
    const roads = ground.flatMap(t => t.edges.filter(e => hit(e.box))), width = cls => cls < 4 ? mainWidth(cls, k) * px : ROAD[cls][1] * Math.min(2, .7 + k * 3) * px;
    for (const [pick, alpha] of [[e => e.flags & FLAG.tunnel, .4], [e => !(e.flags & (FLAG.tunnel | FLAG.bridge)), 1], [e => e.flags & FLAG.bridge && !(e.flags & FLAG.tunnel), 1]]) {
      const by = new Map(); for (const e of roads) if (pick(e)) { const w = Math.max(width(e.cls), k > .25 ? Math.round(e.width) : 0), id = 100 * (9 - e.cls) + w; let g = by.get(id); if (!g) by.set(id, g = { id, w, cls: e.cls, path: new Path2D() }); const q = e.p; g.path.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) g.path.lineTo(q[i], q[i + 1]); }
      const all = [...by.values()].sort((a, b) => a.id - b.id); c.globalAlpha = alpha; c.lineCap = 'butt';
      if (k > .3 && alpha === 1) for (const g of all) { c.strokeStyle = EDGE; c.lineWidth = g.w + 1.8 * px; c.stroke(g.path); }
      c.lineCap = 'round'; for (const g of all) { c.strokeStyle = ROAD[g.cls][0]; c.lineWidth = g.w; c.stroke(g.path); }
    }
    c.globalAlpha = 1; c.lineCap = 'butt';
    if (k > 1) for (const t of ground) for (const [a, b] of t.bus) if (a > x - 9 && a < x + T + 9 && b > z - 9 && b < z + T + 9) { c.beginPath(); c.arc(a, b, 3.2 * px, 0, 7); c.fillStyle = '#8fc1ff'; c.fill(); c.lineWidth = px; c.strokeStyle = EDGE; c.stroke(); }
    this.pics.set(p.id, { p, canvas, used: this.tick });
    const keep = this.want.length + 24; if (this.pics.size > keep) for (const [id, q] of [...this.pics].filter(e => e[1].used < this.tick).sort((a, b) => a[1].used - b[1].used).slice(0, this.pics.size - keep)) { this.pics.delete(id); this.spare.push(q.canvas); }
  }

  // ---------------------------------------------------------------- names
  /** Joins the pieces of each named road into long lines, so that a name can run along them. */
  _chains(edges) {
    const by = new Map(), out = []; for (const e of edges) if (e.name && !(e.flags & FLAG.tunnel)) { const k = e.name + '|' + e.cls; by.has(k) ? by.get(k).push(e) : by.set(k, [e]); }
    for (const list of by.values()) {
      const at = new Map(), left = new Set(list); for (const e of list) for (const n of [e.a, e.b]) at.has(n) ? at.get(n).push(e) : at.set(n, [e]);
      for (const first of list) {
        if (!left.delete(first)) continue; const p = [...first.p];
        for (const end of [1, 0]) {                                          // grow from the far end, then from the near end
          let n = end ? first.b : first.a;
          for (;;) {
            const e = at.get(n).find(q => left.has(q)); if (!e) break; left.delete(e); const fwd = e.a === n, g = []; for (let i = 0; i < e.p.length; i += 2) g.push([e.p[i], e.p[i + 1]]); if (!fwd) g.reverse(); g.shift();
            if (end) for (const q of g) p.push(q[0], q[1]); else p.unshift(...g.reverse().flat()); n = fwd ? e.b : e.a;
          }
        }
        const s = [0]; for (let i = 2; i < p.length; i += 2) s.push(s[s.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1])); out.push({ name: first.name, cls: first.cls, p, s, len: s[s.length - 1] });
      }
    }
    return out.sort((a, b) => a.cls - b.cls || b.len - a.len);
  }
  _along(r, s) { let a = 0, b = r.s.length - 1; while (b - a > 1) { const m = a + b >> 1; if (r.s[m] <= s) a = m; else b = m; } const t = (s - r.s[a]) / (r.s[b] - r.s[a] || 1); return [r.p[2 * a] + (r.p[2 * b] - r.p[2 * a]) * t, r.p[2 * a + 1] + (r.p[2 * b + 1] - r.p[2 * a + 1]) * t]; }
  _spots(t, k) {                                                             // where road names go at this zoom: straight pieces, about every 420 pixels
    const level = Math.round(Math.log2(k) * 4), K = 2 ** (level / 4); if (t.level === level) return t.labels; const out = [];
    for (const r of t.names) {
      if (K < ROAD[r.cls][2]) continue; const w = this._width(r.name, 12) / K; if (r.len < w * 1.1) continue; const n = Math.max(1, Math.round(r.len * K / 420));
      for (let i = 0; i < n; i++) for (const off of [0, .2, -.2, .4, -.4]) {
        const m = r.len * (i + .5 + off) / n, a = m - w / 2, b = m + w / 2; if (a < 0 || b > r.len) continue; const A = this._along(r, a), B = this._along(r, b), M = this._along(r, m), l = Math.hypot(B[0] - A[0], B[1] - A[1]);
        if (l < w * .97 || Math.abs((B[0] - A[0]) * (M[1] - A[1]) - (B[1] - A[1]) * (M[0] - A[0])) / l > 5 / K) continue;
        let h = Math.atan2(B[1] - A[1], B[0] - A[0]); if (h > Math.PI / 2) h -= Math.PI; else if (h <= -Math.PI / 2) h += Math.PI; out.push([r.name, M[0], M[1], h, r.cls]); break;
      }
    }
    t.level = level; return t.labels = out;
  }
  _width(text, size) { let w = this.widths.get(text); if (w === undefined) { this.pen ??= document.createElement('canvas').getContext('2d'); this.pen.font = '600 12px Mukta,sans-serif'; this.widths.set(text, w = this.pen.measureText(text).width); } return w * size / 12; }
  /** Areas, stations and other places, road names and building names, without overlaps. */
  labels(c, v, w, h, d) {
    const k = v.k, s = k * d, W = w / d, H = h / d, G = 10, taken = new Set(), ox = Math.floor(v.x * k / G), oz = Math.floor(v.z * k / G), sx = x => (x - v.x) * k + W / 2, sz = z => (z - v.z) * k + H / 2;
    const free = (a, b, half, angle, tall) => {                              // claims the squares under a label, or returns false when one is taken
      const cs = Math.cos(angle), sn = Math.sin(angle), mine = [], n = Math.ceil(half * 2 / G) + 1; for (let i = 0; i < n; i++) for (const e of [-tall, 0, tall]) { const u = -half + 2 * half * i / (n - 1), q = Math.floor((a + u * cs - e * sn + v.x * k) / G) - ox, r = Math.floor((b + u * sn + e * cs + v.z * k) / G) - oz, id = q * 4096 + r; if (taken.has(id)) return false; mine.push(id); }
      for (const id of mine) taken.add(id); return true;
    };
    const near = new Map(), text = (name, a, b, size, weight, color, angle = 0, tall = 9, dx = 0) => {
      const half = this._width(name, size) * (weight > 600 ? 1.06 : 1) / 2 + 4; if (a < -half || b < -20 || a > W + half || b > H + 20) return false;
      const same = near.get(name); if (same?.some(q => Math.hypot(q[0] - a, q[1] - b) < 260)) return false; if (!free(a + (dx && half + dx), b, half, angle, tall)) return false; same ? same.push([a, b]) : near.set(name, [[a, b]]);
      c.setTransform(d, 0, 0, d, a * d, b * d); if (angle) c.rotate(angle); c.font = `${weight} ${size}px Mukta,sans-serif`; c.textAlign = dx ? 'left' : 'center'; c.lineWidth = 3.5; c.strokeStyle = EDGE; c.strokeText(name, dx, 0); c.fillStyle = color; c.fillText(name, dx, 0); return true;
    };
    c.save(); c.textBaseline = 'middle'; c.lineJoin = 'round';
    for (const [n, t, x, z] of this.places) if (!(k < (PLACE[t] || 0))) text(n, sx(x), sz(z), 14, 700, '#fff');
    if (k >= FROM) {
      if (k >= SPOT.food[1] && this.food) { const f = this.food; this.food = null; f().then(l => { this.spots.push(...l.map(p => ({ ...p, kind: 'food' }))); this.redraw(); }, () => setTimeout(() => { this.food = f; }, 5000)); }
      for (const p of this.spots) { const [color, from] = SPOT[p.kind]; if (k < from) continue; const a = sx(p.x), b = sz(p.z); if (a < 0 || b < 0 || a > W || b > H || !text(p.name, a, b, 12, 600, color, 0, 7, 8)) continue; c.beginPath(); c.arc(0, 0, 4, 0, 7); c.fillStyle = color; c.fill(); c.lineWidth = 1.5; c.stroke(); }
      const x0 = v.x - W / 2 / k, z0 = v.z - H / 2 / k, x1 = v.x + W / 2 / k, z1 = v.z + H / 2 / k, S = this.m.tileSize, B = this.m.buildings.tileSize, seen = (kind, size) => { const o = []; for (let i = Math.floor(x0 / size); i * size < x1; i++) for (let j = Math.floor(z0 / size); j * size < z1; j++) { const t = this.data.get(kind + i + '_' + j); if (t?.ready) { t.used = this.tick; o.push(t); } } return o; };
      const names = seen('t', S).flatMap(t => this._spots(t, k)).filter(q => q[1] > x0 && q[1] < x1 && q[2] > z0 && q[2] < z1).sort((a, b) => a[4] - b[4]); for (const [n, x, z, angle, cls] of names) text(n, sx(x), sz(z), 12, 600, cls < 4 ? '#fff6d8' : '#ddd3b4', angle, 6);
      if (k >= .9) for (const t of seen('b', B)) for (const b of t.named ??= t.houses.filter(q => q.name)) { const [x, z, X, Z] = b.box; if ((X - x) * k > 24) text(b.name, sx((x + X) / 2), sz((z + Z) / 2), 11, 600, '#c9bfa3', 0, 6); }
    }
    c.restore();
  }
}
