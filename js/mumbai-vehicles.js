// The vehicles the player can drive: how they look, how they handle and which work they can do.
import * as THREE from 'three';
import { seated } from './mumbai-figures.js';
import { Cockpit, RiderView } from './mumbai-cockpit.js';
import { exhaustFlames } from './mumbai-nitro.js';

/**
 * work: services from mumbai-rides.js. top, dirt: top speed on and off the road, m/s. pull: acceleration, m/s2. turn: steering. lean: how far it leans into a corner.
 * wall, bump: radius for hitting buildings and vehicles, metres. size: what the traffic sees. step: where a passenger gets on, metres to the left of the middle.
 * nitro: top speed on the road and acceleration during a boost; leave it out for a vehicle without nitro.
 */
export const PLAYER_VEHICLES = {
  auto: { name: 'Auto rickshaw', short: 'Auto', note: 'Carries passengers at the meter fare', work: ['auto'], top: 22, dirt: 7, pull: 5.2, turn: 1.9, lean: .006, tip: .3, wall: .85, bump: .7, size: { l: 2.7, w: 1.35, h: 1.9 }, step: 1.15, nitro: { top: 36, pull: 13 } },
  scooty: { name: 'Scooty', short: 'Scooty', note: 'Light and easy to turn', work: ['bike', 'food'], top: 23, dirt: 8, pull: 5.6, turn: 2.25, lean: .03, tip: .42, wall: .5, bump: .42, size: { l: 1.8, w: .7, h: 1.7 }, step: .8 },
  bike: { name: 'Motorbike', short: 'Motorbike', note: 'The fastest of the three', work: ['bike', 'food'], top: 29, dirt: 9, pull: 7.4, turn: 2, lean: .034, tip: .55, wall: .5, bump: .42, size: { l: 2, w: .75, h: 1.7 }, step: .8 },
};

const mat = (c, o) => new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide, ...o });
const adder = to => (g, m, x = 0, y = 0, z = 0, p = to) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); p.add(o); return o; };
/** A side view drawn as [z, y] points, pushed out to a width with rounded edges. */
const slab = (pts, w, round = .03) => { const s = new THREE.Shape(); pts.forEach((p, i) => i ? s.lineTo(...p) : s.moveTo(...p)); return new THREE.ExtrudeGeometry(s, { depth: w - 2 * round, bevelEnabled: true, bevelSize: round, bevelThickness: round, bevelSegments: 2 }).translate(0, 0, -w / 2 + round).rotateY(-Math.PI / 2); };
const rod = (a, b, r) => { const p = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(p); return new THREE.CylinderGeometry(r, r, d.length(), 8).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())).translate(p.x + d.x / 2, p.y + d.y / 2, p.z + d.z / 2); };
const shadow = (w, l) => { const o = new THREE.Mesh(new THREE.CircleGeometry(1.5, 20).rotateX(-Math.PI / 2).scale(w, 1, l), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: .3, depthWrite: false })); o.position.y = .04; return o; };

function autoRickshaw() {
  const group = new THREE.Group(), wheels = [], seat = new THREE.Group(), cockpit = new Cockpit();
  const Y = mat(0xffc814), K = mat(0x1a1914), G = mat(0xbfd4d2, { transparent: true, opacity: .45 });
  const side = new THREE.Shape(); [[-1.3, .35], [1.0, .35], [1.35, .75], [1.2, 1.05], [-1.3, 1.05]].forEach((p, i) => i ? side.lineTo(...p) : side.moveTo(...p));
  const add = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); group.add(o); return o; };
  add(new THREE.ExtrudeGeometry(side, { depth: 1.3, bevelEnabled: true, bevelSize: .05, bevelThickness: .05, bevelSegments: 2 }).translate(0, 0, -.65).rotateY(-Math.PI / 2), K);
  add(new THREE.BoxGeometry(1.42, .16, 2.0), Y, 0, .98, .3);
  const roof = new THREE.Shape(); roof.moveTo(-1.35, 1.65); roof.quadraticCurveTo(-1.3, 1.98, -.9, 2.0); roof.lineTo(.5, 2.0); roof.quadraticCurveTo(.85, 1.97, .95, 1.75); roof.lineTo(-1.35, 1.65);
  add(new THREE.ExtrudeGeometry(roof, { depth: 1.36, bevelEnabled: false }).translate(0, 0, -.68).rotateY(-Math.PI / 2), Y);
  add(new THREE.BoxGeometry(1.36, .65, .06), Y, 0, 1.35, 1.3); add(new THREE.BoxGeometry(.7, .28, .02), G, 0, 1.45, 1.34);
  const ws = add(new THREE.BoxGeometry(1.25, .75, .03), G, 0, 1.4, -1.03); ws.rotation.x = -.18;
  for (const x of [-.65, .65]) for (const z of [-.95, .35]) add(new THREE.BoxGeometry(.05, .8, .05), K, x, 1.4, z);
  add(new THREE.SphereGeometry(.12), mat(0xfff3c4, { emissive: 0xffe9a0 }), 0, .85, -1.38);
  for (const x of [-.5, .5]) add(new THREE.BoxGeometry(.16, .12, .03), mat(0xc22a1a, { emissive: 0x801005 }), x, .8, 1.37);
  for (const [x, z] of [[0, -1.05], [-.58, .85], [.58, .85]]) { const w = add(new THREE.CylinderGeometry(.26, .26, .14, 14).rotateZ(Math.PI / 2), mat(0x0c0c0b), x, .26, z); wheels.push({ o: w, r: .26 }); }
  const flames = exhaustFlames([[-.34, .46, 1.46], [.34, .46, 1.46]]); group.add(flames.pipes, flames.group);
  const outside = [...group.children].filter(o => o !== flames.group); group.add(seat); outside.push(seat); group.add(shadow(.62, 1.05), cockpit.group);
  return { group, wheels, seat, outside, cockpit, flames };
}

function twoWheeler(id) {
  const group = new THREE.Group(), body = new THREE.Group(), front = new THREE.Group(), wheels = [], sc = id === 'scooty'; group.add(shadow(.3, .72), body); body.add(front);
  const add = adder(body), K = mat(0x17171a), DARK = mat(0x2b2c30), CHROME = mat(0xb9bdc2), RED = mat(0xc22a1a, { emissive: 0x801005 }), LAMP = mat(0xfff3c4, { emissive: 0xffe9a0 }), AMBER = mat(0xe08a1c), P = mat(sc ? 0x1f8a8c : 0xb3201f), SEAT = mat(0x211d1b);
  const R = sc ? .24 : .31, zf = sc ? -.64 : -.7, zb = sc ? .6 : .66, H = sc ? [0, 1.0, -.44] : [0, 1.02, -.36];           // H: middle of the handlebar, on the steering axis
  front.position.set(...H); const f = (g, m, x = 0, y = 0, z = 0) => add(g, m, x - H[0], y - H[1], z - H[2], front);
  const wheel = (z, to, o) => { const w = new THREE.Group(), a = adder(w); a(new THREE.TorusGeometry(R - .05, .05, 8, 22).rotateY(Math.PI / 2), K); if (sc) a(new THREE.CylinderGeometry(R - .08, R - .08, .07, 14).rotateZ(Math.PI / 2), CHROME); else { a(new THREE.CylinderGeometry(.05, .05, .12, 10).rotateZ(Math.PI / 2), CHROME); for (let i = 0; i < 5; i++) a(new THREE.BoxGeometry(.03, 2 * R - .1, .035).rotateX(i * Math.PI / 5), CHROME); } w.position.set(0, R - o[1], z - o[2]); to.add(w); wheels.push({ o: w, r: R }); };
  wheel(zf, front, H); wheel(zb, body, [0, 0, 0]);
  // steering side: forks, mudguard, handlebar, mirrors, headlamp
  for (const s of [-1, 1]) { f(rod([s * .075, R, zf], [s * .07, H[1] - .08, H[2] - .02], sc ? .022 : .028), CHROME); f(rod([s * .06, H[1], H[2]], [s * .34, H[1] + .03, H[2] + .08], .016), DARK); f(rod([s * .24, H[1] + .02, H[2] + .055], [s * .36, H[1] + .033, H[2] + .085], .025), K); f(rod([s * .2, H[1] + .02, H[2] + .04], [s * .27, H[1] + .2, H[2] - .02], .008), DARK); f(new THREE.SphereGeometry(.065, 12, 8).scale(1.15, .8, .25), DARK, s * .28, H[1] + .23, H[2] - .02); f(new THREE.SphereGeometry(.035, 8, 6), AMBER, s * (sc ? .13 : .17), H[1] - .06, H[2] - .15); }
  f(new THREE.TorusGeometry(R + .035, .06, 6, 14, 2.1).scale(1, 1, .8).rotateZ(.5).rotateY(Math.PI / 2), P, 0, R, zf);
  if (sc) { f(slab([[-.6, .9], [-.62, 1.0], [-.5, 1.1], [-.36, 1.07], [-.34, .96]], .3), P); f(new THREE.SphereGeometry(.09, 14, 10).scale(1.25, .85, .5), LAMP, 0, .99, -.63); f(new THREE.BoxGeometry(.2, .015, .1).rotateX(.5), DARK, 0, 1.1, -.4); }
  else { f(new THREE.CylinderGeometry(.115, .09, .14, 16).rotateX(-Math.PI / 2), DARK, 0, .93, -.55); f(new THREE.SphereGeometry(.1, 16, 10).scale(1, 1, .35), LAMP, 0, .93, -.62); for (const s of [-1, 1]) f(new THREE.CylinderGeometry(.05, .05, .05, 14).rotateX(.7), K, s * .06, 1.07, -.45); }
  if (sc) {
    add(slab([[-.56, .36], [-.5, .34], [-.36, .92], [-.44, .97]], .42), P); add(slab([[-.5, .25], [-.42, .33], [.14, .33], [.16, .22]], .34), DARK);        // apron and footboard
    add(slab([[.1, .3], [.12, .7], [.3, .74], [.86, .78], [.94, .66], [.8, .46], [.45, .34]], .34, .06), P); add(slab([[.08, .74], [.1, .83], [.42, .83], [.55, .87], [.86, .87], [.88, .78]], .32, .04), SEAT);
    add(slab([[.4, .2], [.4, .36], [.72, .34], [.72, .2]], .24), DARK); add(rod([.16, .27, .35], [.17, .34, .86], .045), CHROME); add(new THREE.BoxGeometry(.2, .07, .03), RED, 0, .7, .96); add(new THREE.BoxGeometry(.24, .15, .015), mat(0xf3f3ee), 0, .52, .93);
  } else {
    add(rod([0, .86, -.4], [0, .45, -.22], .035), DARK); add(rod([0, .84, -.36], [0, .72, .3], .035), DARK); add(slab([[-.24, .3], [-.27, .6], [-.02, .66], [.14, .56], [.16, .3]], .24), DARK); for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(.3, .018, .24), CHROME, 0, .47 + i * .045, -.12);   // frame and engine
    add(slab([[-.4, .82], [-.34, .98], [-.16, 1.02], [.06, .9], [.1, .78], [-.3, .76]], .3, .08), P); add(slab([[.02, .8], [.06, .88], [.4, .84], [.6, .9], [.88, .92], [.9, .83], [.5, .77]], .27, .035), SEAT); add(slab([[.12, .56], [.1, .75], [.86, .84], [.98, .82], [.5, .6]], .22, .03), P);
    add(rod([.13, .3, -.2], [.15, .27, .3], .025), CHROME); add(rod([.16, .27, .28], [.18, .4, .9], .048), CHROME); for (const s of [-1, 1]) { add(rod([s * .1, R, zb], [s * .09, .35, .12], .022), DARK); add(rod([s * .13, .36, .62], [s * .13, .78, .5], .026), CHROME); }
    add(new THREE.TorusGeometry(R + .035, .055, 6, 12, 1.5).rotateZ(.2).rotateY(Math.PI / 2), DARK, 0, R, zb); add(new THREE.BoxGeometry(.17, .08, .04), RED, 0, .82, 1.0); add(new THREE.BoxGeometry(.22, .14, .015), mat(0xf3f3ee), 0, .6, 1.02); for (const s of [-1, 1]) add(rod([s * .13, .92, .62], [s * .12, .97, .98], .014), CHROME);
  }
  for (const s of [-1, 1]) add(new THREE.SphereGeometry(.03, 8, 6), AMBER, s * .13, sc ? .68 : .76, .95);
  const hipY = sc ? .9 : .94, rider = seated({ hip: [hipY, .24], foot: sc ? [.12, .4, -.24] : [.2, .36, .1], hand: [.31, H[1] + .06, H[2] + .08], lean: sc ? .08 : .15 }, { seed: .31, helmet: 0x1a1b1f, top: 0xe9b21a, low: 0x2c3a55 }).obj; body.add(rider);
  // the food box on the back seat
  const box = new THREE.Group(), b = adder(box); { b(new THREE.BoxGeometry(.46, .44, .42), mat(0xff5a36)); b(new THREE.BoxGeometry(.48, .05, .44), mat(0x15140f), 0, .2); const c = document.createElement('canvas'); c.width = 128; c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#ff5a36'; x.fillRect(0, 0, 128, 64); x.fillStyle = '#fff8e2'; x.font = '800 44px Mukta,sans-serif'; x.textAlign = 'center'; x.fillText('FOOD', 64, 48); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; b(new THREE.PlaneGeometry(.38, .19), new THREE.MeshLambertMaterial({ map: t }), 0, -.02, .212); }
  box.position.set(0, sc ? 1.1 : 1.15, .72); box.visible = false; body.add(box);
  const seat = new THREE.Group(); body.add(seat);
  const cockpit = new RiderView({ eye: [0, 1.46, .2], grip: [.31, H[1] + .05, H[2] + .08], dial: sc ? [0, 1.17, -.44] : [0, 1.17, -.42], at: H, sleeve: 0xe9b21a }); front.add(cockpit.group);
  return { group, wheels, front, box, seat, outside: [rider], cockpit, pillion: { hip: [hipY + .05, .66], foot: [.2, .36, .5], hand: [.14, hipY + .22, .34], lean: .05 } };
}

/**
 * Builds one of PLAYER_VEHICLES. group is the whole vehicle, seat is where a passenger goes, outside are the parts hidden in the driver's view, cockpit is the driver's view.
 * pillion: how a passenger sits on a two-wheeler, for seated().
 */
export function createVehicle(id) {
  const v = id === 'auto' ? autoRickshaw() : twoWheeler(id); let turn = 0;
  return {
    id, spec: PLAYER_VEHICLES[id], ...v,
    /** Every frame. steer: -1 right to 1 left, speed in m/s. */
    update(dt, steer, speed) { for (const w of v.wheels) w.o.rotation.x -= speed * dt / w.r; if (v.front) { turn += (steer * .5 / (1 + Math.abs(speed) * .25) - turn) * Math.min(1, dt * 8); v.front.rotation.y = turn; } },
    /** Exhaust flames of the nitro boost, 0 to 1. */
    boost(power) { v.flames?.set(power); },
    /** Show or hide the food box. */
    carry(on) { if (v.box) v.box.visible = on; },
  };
}
