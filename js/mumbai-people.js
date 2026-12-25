// Low-poly people: figures that stand and walk, and figures that sit on a two-wheeler.
import * as THREE from 'three';

export function dispose(o) { o.traverse(m => { m.geometry?.dispose(); m.material?.dispose(); }); }
/** A person facing -z with the feet at y = 0. seed 0..1 picks the clothes. */
export function figure(seed) {
  const r = n => (seed * 7919 * (n + 1)) % 1, at = (a, n) => a[r(n) * a.length | 0], M = c => new THREE.MeshLambertMaterial({ color: c }), obj = new THREE.Group(), sari = r(0) < .4;
  const skin = M(at([0x8a5a3c, 0x6b432c, 0xa87450, 0x5a3826], 1)), top = M(at([0xc2185b, 0x1f6fb2, 0x2f8f5b, 0xe8e4da, 0x7a3fa0, 0xd9651b, 0x15757a, 0xb3201f], 2)), low = M(at([0x23262e, 0x3b3f52, 0x6b6250, 0xd8d2c0], 3)), hair = M(0x17120f);
  const add = (g, m, x, y, z = 0, to = obj) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); to.add(o); return o; }, limb = (x, y, L, a, b, m, m2) => { const j = new THREE.Group(); j.position.set(x, y, 0); add(new THREE.CylinderGeometry(a, b, L, 7), m, 0, -L / 2, 0, j); add(new THREE.SphereGeometry(b * 1.15, 7, 5), m2, 0, -L, -.02, j); obj.add(j); return j; };
  const legs = [limb(-.1, .84, .8, .085, .06, sari ? top : low, hair), limb(.1, .84, .8, .085, .06, sari ? top : low, hair)]; let skirt = null;
  if (sari) { skirt = add(new THREE.CylinderGeometry(.17, .27, .82, 12).translate(0, -.41, 0), top, 0, .92); add(new THREE.BoxGeometry(.13, .74, .3).rotateZ(.42), M(at([0xf2c230, 0xf5efe0, 0xe07a9a], 4)), .02, 1.16); }
  add(new THREE.CylinderGeometry(.2, .165, .56, 10).scale(1, 1, .62), top, 0, 1.13); add(new THREE.CylinderGeometry(.055, .06, .1, 8), skin, 0, 1.44); add(new THREE.SphereGeometry(.115, 14, 10).scale(.92, 1.15, 1), skin, 0, 1.57);
  add(new THREE.SphereGeometry(.125, 14, 8, 0, 7, 0, 1.75).scale(.95, 1.1, 1).rotateX(.35), hair, 0, 1.59, .015); if (sari) add(new THREE.SphereGeometry(.065, 8, 6), hair, 0, 1.55, .13);
  const arms = [limb(-.24, 1.37, .56, .05, .038, top, skin), limb(.24, 1.37, .56, .05, .038, top, skin)]; return { obj, legs, arms, skirt, x: 0, y: 0, z: 0, goal: null };
}
/** Put a paper food bag into the left hand of a standing figure. */
export function giveBag(f) {
  const M = c => new THREE.MeshLambertMaterial({ color: c }), b = f.bag = new THREE.Group(); b.position.set(0, -.62, -.02);
  const a = new THREE.Mesh(new THREE.BoxGeometry(.24, .28, .16), M(0xc79a5b)), t = new THREE.Mesh(new THREE.BoxGeometry(.25, .07, .17), M(0xff5a36)); a.position.y = -.16; t.position.y = -.1; b.add(a, t); f.arms[0].add(b); return f;
}
/** Where a joint bends when bones of length a and b join p to q. It bends towards pole. */
function bend(p, q, a, b, pole) {
  const d = q.clone().sub(p), L = Math.min(d.length(), (a + b) * .999); d.normalize(); const x = (a * a - b * b + L * L) / (2 * L), h = Math.sqrt(Math.max(0, a * a - x * x)), n = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return p.clone().addScaledVector(d, x).addScaledVector(n, h);
}
/**
 * A person sitting on a two-wheeler, facing -z.
 * pose: {hip: [y, z], foot: [x, y, z], hand: [x, y, z], lean: metres the shoulders are ahead of the hips}. foot and hand are for the right side and are mirrored.
 * look: {seed: 0..1, helmet: colour, top, low: clothes colours}
 */
export function seated(pose, look = {}) {
  const seed = look.seed ?? .5, r = n => (seed * 7919 * (n + 1)) % 1, at = (a, n) => a[r(n) * a.length | 0], M = c => new THREE.MeshLambertMaterial({ color: c }), V = (x, y, z) => new THREE.Vector3(x, y, z), obj = new THREE.Group();
  const skin = M(at([0x8a5a3c, 0x6b432c, 0xa87450, 0x5a3826], 1)), top = M(look.top ?? at([0xc2185b, 0x1f6fb2, 0x2f8f5b, 0xe8e4da, 0x7a3fa0, 0xd9651b, 0x15757a, 0xb3201f], 2)), low = M(look.low ?? at([0x23262e, 0x3b3f52, 0x6b6250, 0xd8d2c0], 3)), shoe = M(0x17120f);
  const add = (g, m, p) => { const o = new THREE.Mesh(g, m); o.position.copy(p); obj.add(o); return o; }, up = V(0, 1, 0);
  const bone = (p, q, a, b, m, flat = 1) => { const d = q.clone().sub(p), o = add(new THREE.CylinderGeometry(b, a, d.length(), 9).scale(1, 1, flat), m, p.clone().add(q).multiplyScalar(.5)); o.quaternion.setFromUnitVectors(up, d.normalize()); return o; };
  const [hy, hz] = pose.hip, hip = V(0, hy, hz), neck = V(0, hy + .54, hz - (pose.lean || 0)), head = V(0, hy + .73, hz - (pose.lean || 0) - .03);
  bone(hip, neck, .165, .2, top, .68); add(new THREE.SphereGeometry(.17, 12, 8).scale(1, .7, .85), low, hip); bone(neck, head, .055, .055, skin); add(new THREE.SphereGeometry(.115, 14, 10).scale(.92, 1.15, 1), skin, head);
  for (const s of [-1, 1]) {
    const foot = V(s * pose.foot[0], pose.foot[1], pose.foot[2]), h = V(s * .09, hy, hz), knee = bend(h, foot, .43, .43, V(s * .35, .5, -1)); bone(h, knee, .09, .07, low); add(new THREE.SphereGeometry(.072, 8, 6), low, knee); bone(knee, foot, .068, .05, low); add(new THREE.BoxGeometry(.09, .08, .24), shoe, foot.clone().add(V(0, -.02, -.06)));
    const hand = V(s * pose.hand[0], pose.hand[1], pose.hand[2]), sh = V(s * .22, hy + .47, hz - (pose.lean || 0) * .9), el = bend(sh, hand, .3, .29, V(s * .6, -1, .3)); add(new THREE.SphereGeometry(.068, 8, 6), top, sh); bone(sh, el, .06, .048, top); add(new THREE.SphereGeometry(.048, 8, 6), skin, el); bone(el, hand, .044, .034, skin); add(new THREE.SphereGeometry(.045, 8, 6), skin, hand);
  }
  if (look.helmet !== undefined) { add(new THREE.SphereGeometry(.155, 18, 12, 0, 7, 0, 1.95).scale(.95, 1.02, 1.08).rotateX(.22), M(look.helmet), head.clone().add(V(0, .03, .01))); add(new THREE.SphereGeometry(.158, 14, 6, Math.PI, Math.PI, 1.2, .55).scale(.95, 1.02, 1.08), new THREE.MeshLambertMaterial({ color: 0x20282d, side: THREE.DoubleSide }), head.clone().add(V(0, .02, .005))); }
  else add(new THREE.SphereGeometry(.125, 14, 8, 0, 7, 0, 1.75).scale(.95, 1.1, 1).rotateX(.35), shoe, head.clone().add(V(0, .02, .015)));
  return { obj, legs: [], arms: [], skirt: null };
}
