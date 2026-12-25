// First person view: the driver's head, which can look around, the inside of the auto rickshaw, and the arms and dial seen from a two-wheeler.
import * as THREE from 'three';

const YAW = 1.4, UP = .5, DOWN = .6, REST = -.05;                               // how far the head turns, in radians, and where it rests in the auto

/** The driver's eyes and head. rest: how far up the head looks when left alone. level: share of the vehicle's lean that the head takes out, 0 to 1. */
class Head {
  constructor(x, y, z, rest = REST, level = 0) {
    this.group = new THREE.Group(); this.group.visible = false;
    /** Where the driver's eyes are, in metres from the middle of the vehicle on the road. */
    this.eye = new THREE.Vector3(x, y, z); this.rest = rest; this.level = level;
    this.yaw = 0; this.pitch = this.rest; this.held = false; this.idle = 0; this._q = new THREE.Quaternion(); this._e = new THREE.Euler(0, 0, 0, 'YXZ');
  }
  /** Turn the head, in radians: + is left and up. */
  look(yaw, pitch) { this.yaw = THREE.MathUtils.clamp(this.yaw + yaw, -YAW, YAW); this.pitch = THREE.MathUtils.clamp(this.pitch + pitch, -DOWN, UP); this.idle = 0; }
  /** Look straight ahead again. */
  reset() { this.yaw = 0; this.pitch = this.rest; this.held = false; }
  /** Call every frame. While driving, the head turns back to the road once it is let go. */
  update(dt, steer, v) { this.idle += dt; if (!this.held && this.idle > .8 && Math.abs(v) > 1) { const k = Math.min(1, dt * 4); this.yaw -= this.yaw * k; this.pitch += (this.rest - this.pitch) * k; } }
  /** Put the camera at the driver's eyes. vehicle: the object that holds this.group. */
  place(camera, vehicle) {
    vehicle.updateMatrixWorld(); camera.position.copy(this.eye).applyMatrix4(vehicle.matrixWorld);
    camera.quaternion.copy(vehicle.quaternion).multiply(this._q.setFromEuler(this._e.set(this.pitch, this.yaw, -vehicle.rotation.z * this.level * Math.cos(this.yaw))));
  }
}

/** A round speedometer that shows up to max km/h. Returns {clock, set(speed in m/s)}. */
function speedometer(max, step) {
  const dial = document.createElement('canvas'); dial.width = dial.height = 128; const g = dial.getContext('2d'); g.fillStyle = '#f4efdc'; g.fillRect(0, 0, 128, 128); g.translate(64, 64); g.fillStyle = g.strokeStyle = '#15140f'; g.font = '700 17px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let v = 0; v <= max; v += step / 2) { const a = -2.2 + v / max * 4.4, x = Math.sin(a), y = -Math.cos(a); g.lineWidth = v % step ? 2 : 5; g.beginPath(); g.moveTo(x * 60, y * 60); g.lineTo(x * 51, y * 51); g.stroke(); if (v % step === 0) g.fillText(v, x * 38, y * 38); }
  const tex = new THREE.CanvasTexture(dial); tex.colorSpace = THREE.SRGBColorSpace; const clock = new THREE.Group();
  const back = new THREE.Mesh(new THREE.CylinderGeometry(.075, .075, .05, 24).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x1d1b16 })), needle = new THREE.Mesh(new THREE.BoxGeometry(.005, .05, .002).translate(0, .02, 0), new THREE.MeshBasicMaterial({ color: 0xd3321c }));
  back.position.z = -.027; needle.position.z = .003; clock.add(back, new THREE.Mesh(new THREE.CircleGeometry(.066, 24), new THREE.MeshBasicMaterial({ map: tex })), needle);
  return { clock, set: v => { needle.rotation.z = 2.2 - Math.min(max, Math.abs(v) * 3.6) / max * 4.4; } };
}

export class Cockpit extends Head {
  constructor() {
    super(0, 1.42, -.1); this.turn = 0; this.swing = 0;
    const mat = (c, o) => new THREE.MeshLambertMaterial({ color: c, ...o }), Y = mat(0xe0ab0c), K = mat(0x1d1b16), F = mat(0x35322a), C = mat(0x77736a), SKIN = mat(0x8a5a3a), KHAKI = mat(0xa88f58), ROOF = mat(0x4a4436, { emissive: 0x14120d });
    const add = (g, m, x = 0, y = 0, z = 0, to = this.group) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); to.add(o); return o; }, box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    const rod = (a, b, r, m, to = this.group) => { const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), o = add(new THREE.CylinderGeometry(r, r, p.distanceTo(q), 10), m, 0, 0, 0, to); o.position.copy(p).lerp(q, .5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.sub(p).normalize()); return o; };
    // body: floor, front panel with a yellow cowl, low sides, roof on six posts
    add(box(1.36, .05, 2.3), F, 0, .36, .1); add(box(1.3, .6, .06), K, 0, .66, -1.04); add(box(1.3, .05, .2), Y, 0, .985, -.99); add(box(1.24, .03, .16), K, 0, 1.015, -.98);
    for (const x of [-.65, .65]) {
      add(box(.05, .62, .5), Y, x, .68, -.84); add(box(.055, .03, .5), K, x, 1.0, -.84); add(box(.05, .3, 1.1), Y, x, .53, .75);
      rod([x, 1.0, -1.03], [x * .97, 1.78, -.93], .022, K); rod([x, .36, .35], [x, 1.78, .35], .02, K); rod([x, .36, 1.25], [x, 1.78, 1.2], .02, K); add(box(.06, .07, 2.2), Y, x, 1.77, .15);
    }
    add(box(1.36, .03, 2.25), ROOF, 0, 1.81, .15); add(box(1.32, .07, .05), Y, 0, 1.775, -.94); for (const z of [-.4, .2, .8]) add(box(1.3, .025, .03), K, 0, 1.785, z);
    rod([-.05, 1.03, -1.0], [-.3, 1.24, -.99], .006, K);                           // wiper
    // marigolds along the top of the windscreen
    const fl = this.flowers = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.021, 0), mat(0xffffff), 31), m = new THREE.Matrix4(), c = new THREE.Color();
    for (let i = 0; i < 31; i++) { const t = i / 30 * 3, d = 4 * (t % 1) * (1 - t % 1); fl.setMatrixAt(i, m.makeTranslation(-.6 + i * .04, -.012 - d * .055, 0)); fl.setColorAt(i, c.set(i % 5 === 2 ? 0xffd21c : 0xff8410)); }
    fl.position.set(0, 1.745, -.9); this.group.add(fl);
    // handlebar with the driver's hands on the grips; it turns around the steering column
    const bar = this.bar = new THREE.Group(); bar.position.set(0, 1.0, -.76); this.group.add(bar);
    rod([0, -.55, -.12], [0, 0, 0], .03, K, bar); add(box(.24, .1, .13), K, 0, 0, -.01, bar); rod([-.4, .02, .06], [-.1, .01, 0], .014, C, bar); rod([.4, .02, .06], [.1, .01, 0], .014, C, bar);
    for (const s of [-1, 1]) {
      rod([s * .42, .02, .065], [s * .29, .02, .04], .021, K, bar); rod([s * .4, .035, 0], [s * .24, .02, -.03], .006, C, bar);
      const h = add(new THREE.SphereGeometry(.045, 12, 8), SKIN, s * .35, .035, .055, bar); h.scale.set(1.15, .8, 1); rod([s * .35, .03, .08], [s * .39, -.06, .26], .03, SKIN, bar); rod([s * .385, -.05, .24], [s * .42, -.2, .5], .055, KHAKI, bar);
    }
    // round speedometer on the dashboard, right of the speed that the page shows in the middle
    this.dial = speedometer(140, 40); this.dial.clock.position.set(.25, 1.07, -.9); this.dial.clock.rotation.set(-.35, -.25, 0); this.group.add(this.dial.clock);
  }
  /** Call every frame. steer: -1 right to 1 left, v: speed in m/s. */
  update(dt, steer, v) {
    super.update(dt, steer, v); this.turn += (steer * .42 - this.turn) * Math.min(1, dt * 8); this.bar.rotation.y = this.turn; this.dial.set(v);
    this.swing += (steer * Math.min(1, Math.abs(v) / 8) * .25 - this.swing) * Math.min(1, dt * 4); this.flowers.rotation.z = this.swing * .06; this.flowers.rotation.x = Math.sin(performance.now() / 260) * Math.min(1, Math.abs(v) / 10) * .12;
  }
}

/** What the rider of a two-wheeler sees besides the vehicle itself: arms on the handlebar and a speedometer. Add group to the part that steers. */
export class RiderView extends Head {
  /** eye, grip (right hand) and dial: [x, y, z] from the middle of the vehicle. at: where the steering part sits. sleeve: colour. */
  constructor({ eye, grip, dial, at, sleeve }) {
    super(...eye, -.21, .55); const M = c => new THREE.MeshLambertMaterial({ color: c }), SKIN = M(0x8a5a3c), S = M(sleeve), up = new THREE.Vector3(0, 1, 0);
    const rod = (a, b, r, q, m) => { const d = b.clone().sub(a), o = new THREE.Mesh(new THREE.CylinderGeometry(q, r, d.length(), 12), m); o.position.copy(a).addScaledVector(d, .5); o.quaternion.setFromUnitVectors(up, d.normalize()); this.group.add(o); };
    this.group.position.set(-at[0], -at[1], -at[2]);
    for (const s of [-1, 1]) {
      const h = new THREE.Vector3(s * grip[0], grip[1], grip[2]), wrist = h.clone().add(new THREE.Vector3(s * .02, .02, .09)), elbow = new THREE.Vector3(s * (grip[0] + .08), eye[1] - .34, eye[2] - .04), arm = wrist.clone().lerp(elbow, .55);
      const f = new THREE.Mesh(new THREE.SphereGeometry(.047, 12, 8).scale(1.2, .85, 1), SKIN); f.position.copy(h); this.group.add(f); rod(h, wrist, .036, .03, SKIN); rod(wrist, arm, .03, .04, SKIN); rod(arm, elbow, .055, .065, S);
    }
    this.dial = speedometer(120, 40); this.dial.clock.position.set(...dial); this.dial.clock.rotation.x = -.95; this.group.add(this.dial.clock);
  }
  update(dt, steer, v) { super.update(dt, steer, v); this.dial.set(v); }
}
