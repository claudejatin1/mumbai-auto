// Turn-by-turn guidance along a route from MumbaiRoads.route(): progress, distance left, next turn, arrows on the road.
import * as THREE from 'three';

const ARROWS = 16, GAP = 9;

export class RouteGuide {
  /** @param {import('./mumbai-roads.js').MumbaiRoads} roads */
  constructor(roads) {
    this.roads = roads; this.route = null; this.index = 0; this.left = 0; this.turn = null; this.lost = 0; this.wait = 0;
    const s = new THREE.Shape(); [[-.95, .1], [0, 1], [.95, .1], [.95, -.55], [0, .35], [-.95, -.55]].forEach((p, i) => i ? s.lineTo(...p) : s.moveTo(...p));
    this.group = this.mesh = new THREE.InstancedMesh(new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff5a36, transparent: true, opacity: .8, depthWrite: false }), ARROWS);
    this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = 2;
  }
  /** route: result of roads.route(), or null. goal: metres along its last road where it ends. */
  set(route, goal = 0) {
    this.route = route; this.goal = goal; this.index = 0; this.turn = null; this.lost = 0; this.wait = 0; this.mesh.count = 0; this.left = route ? route.length : 0;
  }
  /** Call every frame. player: {x, y, z, h, v}. Returns true once when the player has left the route and a new one is needed. */
  update(dt, player) {
    const r = this.route; if (!r) return false; if ((this.wait -= dt) > 0) return false; const step = .2 - this.wait; this.wait = .2;
    const E = r.edges, roads = this.roads, ids = new Map(); for (let i = Math.min(E.length, this.index + 8) - 1; i >= this.index; i--) ids.set(E[i].id, i);
    const n = roads.nearest(player.x, player.z, player.y, { range: 60, filter: e => ids.has(e.id) });
    if (!n || n.dist > n.edge.width / 2 + 22) { this.mesh.count = 0; if (roads.busy && !n) return false; return this._lost(step); }
    const i = this.index = ids.get(n.edge.id), last = E.length - 1, d = E[i].dir;
    const wrong = -(Math.sin(player.h) * n.dirX + Math.cos(player.h) * n.dirZ) * d < -.6 && player.v > 2.5;
    this.left = i === last ? Math.abs(this.goal - n.s) : (d > 0 ? n.edge.length - n.s : n.s) + this._tail(i + 1);
    this._look(n, i); this._arrows(n, i);
    if (wrong || (i === last && (n.s - this.goal) * d > 25)) return this._lost(step); this.lost = 0; return false;
  }
  _lost(step) { this.lost += step; if (this.lost < 3) return false; this.lost = -4; return true; }     // then give the new route a few seconds
  _tail(i) {                                                                 // metres from the start of road i of the route to the goal
    const r = this.route, g = this.roads.graphNow; if (!r.tail) { r.tail = new Float64Array(r.edges.length + 1); for (let k = r.edges.length - 1; k >= 0; k--) { const L = g ? g.len[r.edges[k].id] : 0; r.tail[k] = r.tail[k + 1] + (k === r.edges.length - 1 ? (r.edges[k].dir > 0 ? this.goal : L - this.goal) : L); } }
    return r.tail[i];
  }
  _look(n, i) {
    const E = this.route.edges, roads = this.roads; let d = E[i].dir > 0 ? n.edge.length - n.s : n.s; this.turn = null;
    for (let m = i; m < E.length - 1 && d < 700; m++) {
      const A = roads.edges.get(E[m].id), B = roads.edges.get(E[m + 1].id); if (!A || !B) return; const a = E[m].dir, b = E[m + 1].dir;
      if (roads.edgesAt(a > 0 ? A.b : A.a).length > 2) {
        const u = roads.pointAt(A, a > 0 ? A.length - 10 : 10), w = roads.pointAt(B, b > 0 ? 10 : B.length - 10), ux = u.dirX * a, uz = u.dirZ * a, wx = w.dirX * b, wz = w.dirZ * b;
        const k = Math.atan2(ux * wz - uz * wx, ux * wx + uz * wz);          // + is to the right, because z points south
        if (Math.abs(k) > .6) { this.turn = { side: Math.abs(k) > 2.6 ? 'back' : k > 0 ? 'right' : 'left', in: d, road: (B.name || B.ref || '').split(';')[0] }; return; }
      }
      d += B.length;
    }
  }
  _arrows(n, i) {
    const E = this.route.edges, roads = this.roads, o = this._o ??= new THREE.Object3D(), last = E.length - 1; let e = n.edge, d = E[i].dir, s = n.s, c = 0;
    s += d * (8 + GAP - (d > 0 ? s : e.length - s) % GAP);                    // fixed to the road, so they do not slide along with the player
    for (; c < ARROWS;) {
      const over = d > 0 ? s - e.length : -s;
      if (over > 0) { if (i === last) break; i++; e = roads.edges.get(E[i].id); if (!e) break; d = E[i].dir; s = d > 0 ? over : e.length - over; continue; }
      if (i === last && (s - this.goal) * d > 0) break;
      const p = roads.pointAt(e, s, roads.laneOffset(e, d, 0)); o.position.set(p.x, p.y + .07, p.z); o.rotation.y = Math.atan2(-p.dirX * d, -p.dirZ * d); o.updateMatrix(); this.mesh.setMatrixAt(c++, o.matrix); s += d * GAP;
    }
    this.mesh.count = c; this.mesh.instanceMatrix.needsUpdate = true;
  }
}
