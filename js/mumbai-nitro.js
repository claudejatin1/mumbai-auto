// Nitro boost: the tank, the button with its gauge, the flames at the exhaust and the speed streaks on the screen.
import * as THREE from 'three';

const BURN = 4, FILL = 14, LEAST = .25;                                          // seconds a full tank lasts, seconds to refill it, share of the tank needed to start

const CSS = `
#nitro{position:fixed;left:calc(50% + 100px);bottom:26px;width:84px;height:72px;padding:0;border-radius:12px;overflow:hidden;line-height:1.1;box-shadow:0 0 0 2px #fff8e255;touch-action:none}
#nitro[hidden],#rush[hidden]{display:none}
#nitro i{position:absolute;inset:0;background:#0b6f9c;transform-origin:bottom;transform:scaleY(var(--fill,1))}
#nitro span{position:relative;display:block;font-size:17px}#nitro small{display:block;font-size:13px;font-weight:500}
#nitro.low{color:#fff8e2a0}#nitro.on{box-shadow:0 0 0 3px #7fdcff}#nitro.on i{background:#c8430f}
.touch #nitro{left:auto;right:calc(14px + var(--sr));bottom:calc(36px + var(--pad) + var(--sb));width:var(--pad);height:var(--pad);border-radius:16px;opacity:.9}.touch #nitro small{display:none}
.touch #nitro:not([hidden])~#spd{right:calc(24px + var(--pad) + var(--sr))}
#rush{position:fixed;inset:0;pointer-events:none;opacity:0;background:repeating-conic-gradient(from 0deg at 50% 46%,#fff0 0 2.6deg,#fff9 3deg,#fff0 3.5deg 7deg);-webkit-mask:radial-gradient(ellipse at 50% 46%,#0000 48%,#000 100%);mask:radial-gradient(ellipse at 50% 46%,#0000 48%,#000 100%)}
@media(prefers-reduced-motion:reduce){#rush{display:none}}
@media(max-height:460px){
body:not(.touch).asking #nitro{left:calc(50% + 156px)}
.touch #nitro{right:calc(30px + 2 * var(--pad) + var(--sr));bottom:calc(26px + var(--sb))}
.touch #nitro:not([hidden])~#spd{right:auto}
}
@media(max-height:460px) and (max-width:640px){.touch #nitro:not([hidden])~#spd,.touch.asking #nitro:not([hidden])~#spd{left:calc(50% - 42px)}}
`;

/**
 * One press burns until the tank is empty. Braking, hitting something or a second press stops it and keeps what is left.
 * The vehicle needs spec.nitro {top, pull}; without it the button is hidden.
 */
export class Nitro {
  /** onFire: called when the player starts a boost. */
  constructor(onFire) {
    this.onFire = onFire; this.spec = null; this.tank = 1; this.on = false;
    /** How strongly the effects show, 0 to 1. It follows `on` smoothly. */
    this.power = 0;
    const css = document.createElement('style'); css.textContent = CSS; document.head.append(css);
    const b = this.button = document.createElement('button'), fill = document.createElement('i'), text = document.createElement('span'), key = document.createElement('small'); b.id = 'nitro'; b.hidden = true; text.textContent = 'Nitro'; key.textContent = 'Shift or E'; text.append(key); b.append(fill, text);
    b.setAttribute('aria-label', 'Nitro boost');
    const rush = this.rush = document.createElement('div'); rush.id = 'rush'; rush.hidden = true; document.getElementById('spd').before(rush, b);
    let pressed = false;                                                            // fire as the finger lands; the click that follows is only for keyboards
    b.addEventListener('pointerdown', () => { pressed = true; this.toggle(); });
    b.addEventListener('click', () => { if (!pressed) this.toggle(); else b.blur(); pressed = false; });
    b.addEventListener('contextmenu', e => e.preventDefault());
  }
  /** Call when the player changes vehicle. */
  fit(spec) { this.spec = spec.nitro || null; this.stop(); this.power = 0; this.tank = 1; this.button.hidden = !this.spec; this._show(); }
  get ready() { return !!this.spec && this.tank >= LEAST; }
  toggle() { if (this.on) this.stop(); else if (this.ready) { this.on = true; this.onFire?.(); } }
  stop() { this.on = false; }
  /** Every frame, before the vehicle moves. */
  update(dt) {
    if (!this.spec) return;
    this.tank = Math.min(1, Math.max(0, this.tank + (this.on ? -dt / BURN : dt / FILL))); if (!this.tank) this.stop();
    this.power += ((this.on ? 1 : 0) - this.power) * Math.min(1, dt * (this.on ? 7 : 4)); if (!this.on && this.power < .01) this.power = 0; this._show();
  }
  _show() {
    const b = this.button, r = this.rush; b.style.setProperty('--fill', this.tank.toFixed(3)); b.classList.toggle('on', this.on); b.classList.toggle('low', !this.on && !this.ready);
    r.hidden = !this.power; if (this.power) { r.style.opacity = this.power * .55; r.style.transform = `rotate(${(Math.random() * 7).toFixed(1)}deg) scale(1.15)`; }
  }
}

/** Two exhaust flames. at: their places, [x, y, z] in metres from the middle of the vehicle. */
export function exhaustFlames(at) {
  const group = new THREE.Group(), cones = []; group.visible = false;
  const cone = (r, l, color, opacity) => new THREE.Mesh(new THREE.ConeGeometry(r, l, 12, 1, true).translate(0, l / 2, 0).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  const pipe = new THREE.MeshLambertMaterial({ color: 0x8d9094, side: THREE.DoubleSide }), pipes = new THREE.Group();
  for (const p of at) {
    const o = new THREE.Mesh(new THREE.CylinderGeometry(.07, .06, .2, 12, 1, true).rotateX(Math.PI / 2), pipe); o.position.set(p[0], p[1], p[2] - .06); pipes.add(o);
    for (const c of [cone(.11, 1.25, 0xff5a0a, .8), cone(.075, .7, 0x3fa8ff, .95)]) { c.position.set(...p); cones.push(c); group.add(c); }
  }
  return { group, pipes, set(power) { group.visible = power > .02; if (group.visible) for (const c of cones) { const w = .7 + .3 * power; c.scale.set(w, w, power * (.75 + Math.random() * .5)); } } };
}
