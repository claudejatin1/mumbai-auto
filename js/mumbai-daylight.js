// The time of day: a clock that runs while you play, the sky, sun and moon, and when street lamps, headlights and windows are lit.
// The sun's path, the colours and who keeps the lights on late are invented; sunrise and sunset are about right for Mumbai.
import * as THREE from 'three';

/** Real seconds per game minute. 2 makes a whole day last 48 minutes. */
const MINUTE = 2;
const SUNRISE = 6.5, SUNSET = 18.5;
/** The parts of the day: name, first hour, and the hour the Time button moves the clock to. */
const PARTS = [['Morning', 5.5, 6.8], ['Day', 10, 12], ['Evening', 16.5, 18.05], ['Night', 19.3, 21]];
//   hour, top of the sky, horizon and haze, sky light, light from below, its strength, sun or moon, its strength
const LOOK = [
  [0, 0x070b1b, 0x25212d, 0x8494c8, 0x8a6240, .82, 0x9db4ea, .5], [5, 0x070b1b, 0x25212d, 0x8494c8, 0x8a6240, .82, 0x9db4ea, .5],
  [5.9, 0x25355c, 0x80606a, 0x98a0c0, 0x75604c, 1.05, 0x9db4ea, 0], [6.5, 0x5576a3, 0xeba77f, 0xffdcc4, 0x7a6a52, 1.45, 0xffa866, .5], [7.2, 0x6b97c4, 0xf0c49a, 0xffe8d0, 0x85755a, 1.75, 0xffc485, 1.8],
  [9, 0x5f9cd2, 0xdfd9c8, 0xfaf3e8, 0x8f8063, 2.1, 0xffeccb, 2.3], [12, 0x4a8fd0, 0xcadbe3, 0xf2f6ff, 0x95876b, 2.3, 0xfff6e6, 2.5], [15, 0x5796cd, 0xd6d9d2, 0xf8f4ea, 0x92836a, 2.2, 0xfff0d2, 2.4],
  [16.8, 0x7f9fbb, 0xe9c79c, 0xffeed2, 0x8a7a5a, 2.1, 0xffd9a0, 2.2], [17.9, 0x5f6f9c, 0xf2a468, 0xffd6b0, 0x7d6450, 1.65, 0xffa05a, 1.9], [18.5, 0x3a4274, 0xc8705c, 0xc8a8b8, 0x74543f, 1.2, 0xff8a4a, .4],
  [18.9, 0x20284f, 0x704a5a, 0x98a0c8, 0x7c5a40, .95, 0x9db4ea, 0], [19.7, 0x0a0f24, 0x2c2632, 0x8494c8, 0x8a6240, .82, 0x9db4ea, .45], [24, 0x070b1b, 0x25212d, 0x8494c8, 0x8a6240, .82, 0x9db4ea, .5],
].map(r => r.map((v, i) => [1, 2, 3, 4, 6].includes(i) ? new THREE.Color(v) : v));
/** Share of windows with the light on, by hour. Lower values late at night, when most people sleep. */
const WINDOWS = [[0, .22], [1.5, .1], [4.5, .1], [5.8, .26], [6.7, 0], [17.9, 0], [19.2, .5], [22, .52], [24, .22]];
/** Shops with the light on, by hour. */
const SHOPS = [[0, .2], [1.5, .06], [5, .06], [6.3, .3], [7, 0], [17.7, 0], [18.7, .92], [21.8, .9], [24, .2]];
/** Street lamps and headlights: they come on, and go off, one after another. */
const LAMPS = [[0, 1], [6.1, 1], [6.35, 0], [18.3, 0], [18.6, 1], [24, 1]], HEADS = [[0, 1], [6.2, 1], [6.8, 0], [17.9, 0], [18.6, 1], [24, 1]];
const at = (T, h) => { let i = 1; while (i < T.length - 1 && T[i][0] < h) i++; const [a, x] = T[i - 1], [b, y] = T[i]; return x + (y - x) * Math.min(1, Math.max(0, (h - a) / (b - a))); };

/** Shared by the shaders of everything that shines at night. 0 to 1: lamps, heads, windows, shops, dark. far: how far you can see, px: picture height in pixels. */
export const NIGHT = { lamps: { value: 0 }, heads: { value: 0 }, windows: { value: 0 }, shops: { value: 0 }, dark: { value: 0 }, far: { value: 1500 }, px: { value: 800 } };

const shine = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: NIGHT };
/** Points that glow: attributes position, tint (colour) and seed (0 to 1, the order in which they switch on). size in metres; on: the entry of NIGHT that switches them. */
export const glowPoints = (size, on = 'lamps') => new THREE.ShaderMaterial({ ...shine,
  vertexShader: `attribute vec3 tint; attribute float seed; uniform float ${on},far,px; varying vec3 vT;
    void main(){ vec4 p=modelViewMatrix*vec4(position,1.); float d=length(p.xyz); p.xyz*=1.-min(.5,.7/d); gl_Position=projectionMatrix*p; gl_PointSize=clamp(${size.toFixed(1)}*px*projectionMatrix[1][1]*.5/d,px*.006,px*.22);
      vT=tint*step(seed*.98+.01,${on})*(1.-smoothstep(far*.45,far*1.05,d))*mix(1.,.7,smoothstep(100.,600.,d)); if(vT.r+vT.g<.01) gl_Position=vec4(2.,2.,2.,1.); }`,
  fragmentShader: 'varying vec3 vT; void main(){ float r=length(gl_PointCoord-.5)*2.; float a=max(0.,1.-r); gl_FragColor=vec4(vT*(a*a*a*.55+smoothstep(.3,.08,r)),1.); }' });
/** Light on the ground: a flat shape with uv from -1 to 1. beam: a headlight, with uv.y from 0 at the vehicle to 1; without it, a round pool. */
export const groundLight = (color, beam = false) => new THREE.ShaderMaterial({ ...shine, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: THREE.DoubleSide,
  vertexShader: `${beam ? '' : 'attribute float seed;'} uniform float lamps,heads,far; varying vec2 vU; varying float vK;
    void main(){ vec4 p=modelViewMatrix*${beam ? 'instanceMatrix*' : ''}vec4(position,1.); vU=uv; vK=${beam ? 'heads' : 'step(seed*.98+.01,lamps)'}*(1.-smoothstep(far*.25,far*.85,length(p.xyz))); gl_Position=vK<.01?vec4(2.,2.,2.,1.):projectionMatrix*p; }`,
  fragmentShader: `varying vec2 vU; varying float vK; void main(){ ${beam ? 'float w=.25+.75*vU.y,x=vU.x/w,a=max(0.,1.-x*x)*smoothstep(0.,.12,vU.y)*(1.-vU.y)*(1.-vU.y)*1.4;' : 'float a=max(0.,1.-dot(vU,vU)); a*=a;'} gl_FragColor=vec4(vec3(${color.join()})*a*vK,1.); }` });
/** A headlight beam lying on the road, from the origin towards -z. */
export const beamShape = () => { const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -.5), u = g.attributes.uv; for (let i = 0; i < 4; i++) u.setX(i, u.getX(i) * 2 - 1); return g; };

const CSS = `
#clock{position:fixed;right:12px;top:126px;width:128px;display:flex;justify-content:center;pointer-events:none}
#clock span{background:var(--k);border-radius:8px;padding:1px 8px;font-size:15px;line-height:20px;font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums}
#tod{padding:0 4px;white-space:nowrap}
@media(min-height:461px) and (max-height:530px){body:not(.touch) #acts{gap:5px}body:not(.touch) #acts button{min-height:38px}}
.touch #clock{right:calc(12px + var(--sr));top:calc(var(--mini) - 4px + var(--st));width:var(--mini)}.touch #clock span{font-size:13px;line-height:18px;padding:0 6px}
@media(max-height:345px){body.touch #more{width:216px;grid-template-columns:1fr 1fr}body.touch #more #tod{font-size:15px;padding:0}}
`;

export class DayCycle {
  /**
   * @param {{scene:THREE.Scene, hemi:THREE.HemisphereLight, sun:THREE.DirectionalLight, city:object, roads:object, acts:HTMLElement, spot?:boolean}} o
   * acts: the element that holds the game's buttons. spot: light up walls and vehicles ahead of the player as well as the road; costs some speed.
   */
  constructor({ scene, hemi, sun, city, roads, acts, spot = true }) {
    this.scene = scene; this.hemi = hemi; this.sun = sun; this.water = city.waterMat.uniforms; this.hour = 17; this.live = false; this.move = null; this.kept = 0;
    try { const o = JSON.parse(localStorage.getItem('mumbai-time')); if (o && o.hour >= 0 && o.hour < 24) { this.hour = o.hour; this.live = !!o.live; } } catch { /* nothing saved */ }
    this.flat = [city.wetMat, city.sandMat, ...roads.pit.material].map(m => [m.color, m.color.clone()]);       // these take no light, so they are dimmed by hand
    this.zenith = new THREE.Color(); this.haze = scene.fog.color; this._c = new THREE.Color(); this._sky();
    this.group = new THREE.Group(); scene.add(this.group); this.beam = new THREE.InstancedMesh(beamShape(), groundLight([.62, .56, .42], true), 1); this.beam.setMatrixAt(0, new THREE.Matrix4().makeScale(8, 1, 22)); this.beam.frustumCulled = false; this.beam.renderOrder = -1; this.group.add(this.beam);
    if (spot) { const s = this.spot = new THREE.SpotLight(0xffecc4, 0, 55, .5, .8, 1.2); s.position.set(0, 2.4, -2.2); s.target.position.set(0, .4, -16); this.group.add(s, s.target); }
    const css = document.createElement('style'); css.textContent = CSS; document.head.append(css);
    const c = document.createElement('div'), b = this.button = document.createElement('button'); c.id = 'clock'; this.face = document.createElement('span'); c.append(this.face); acts.before(c);
    b.id = 'tod'; b.type = 'button'; b.onclick = () => this.next(); acts.append(b);
    addEventListener('keydown', e => { if (e.code === 'KeyT' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && e.target.tagName !== 'INPUT' && !document.body.classList.contains('mapped')) this.next(); });
    this._apply(); this._label();
  }
  /** The real time in Mumbai, in hours. */
  static now() { return (Date.now() / 3.6e6 + 5.5) % 24; }
  get part() { return PARTS.findLast(p => this.hour >= p[1])?.[0] ?? 'Night'; }
  /** What the Time button does: morning, day, evening, night, then the real time in Mumbai. */
  next() {
    const i = PARTS.findIndex(p => p[0] === (this.move?.part ?? this.part)), live = this.move ? this.move.live : this.live;
    if (!live && i === PARTS.length - 1) this.set(DayCycle.now(), true); else this.set(PARTS[live ? 0 : i + 1][2]);
  }
  /** Move the clock forward to an hour, 0 to 24, in a short time lapse. live: follow the real time in Mumbai from there. */
  set(hour, live = false) { const span = (hour - this.hour + 24) % 24; this.live = false; this.move = { left: span, speed: span / 2.2, live, part: PARTS.findLast(p => hour >= p[1])?.[0] ?? 'Night' }; this._label(); }
  /** Every frame. player: {x, y, z}, rig: the object that carries the player's vehicle, height: of the picture, in pixels. */
  update(dt, camera, rig, height) {
    const m = this.move;
    if (m) { const d = Math.min(m.left, Math.max(m.speed * dt, .002)); this.hour = (this.hour + d) % 24; if ((m.left -= d) <= 1e-6) { this.move = null; this.live = m.live; this._save(); } } else if (this.live) this.hour = DayCycle.now(); else this.hour = (this.hour + dt / MINUTE / 60) % 24;
    if ((this.kept += dt) > 10 && !this.move) this._save();
    this.dome.position.copy(camera.position); this.group.position.copy(rig.position); this.group.rotation.set(rig.rotation.x, rig.rotation.y, 0, 'YXZ'); this.beam.position.set(0, .1, -1); NIGHT.px.value = height; NIGHT.far.value = this.scene.fog.far;
    this._apply(); this._label();
  }
  _save() { this.kept = 0; try { localStorage.setItem('mumbai-time', JSON.stringify({ hour: +this.hour.toFixed(3), live: this.live })); } catch { /* not saved */ } }
  _label() {
    const m = Math.floor(this.hour * 60 + 1e-6) % 1440, h = Math.floor(m / 60), live = this.live || !!this.move?.live, t = `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`, name = 'Time: ' + (live ? 'Live' : this.move?.part ?? this.part);
    if (this.face.textContent !== t) this.face.textContent = t; if (this.button.textContent !== name) { this.button.textContent = name; this.button.title = live ? 'The real time in Mumbai' : 'Change the time of day'; }
  }
  _apply() {
    const h = this.hour; let i = 1; while (LOOK[i][0] < h) i++; const A = LOOK[i - 1], B = LOOK[i], k = (h - A[0]) / (B[0] - A[0] || 1), mix = (to, n) => to.copy(A[n]).lerp(B[n], k), num = n => A[n] + (B[n] - A[n]) * k;
    mix(this.zenith, 1); mix(this.haze, 2); mix(this.hemi.color, 3); mix(this.hemi.groundColor, 4); this.hemi.intensity = num(5); mix(this.sun.color, 6); this.sun.intensity = num(7);
    const a = (h - SUNRISE) / (SUNSET - SUNRISE) * Math.PI, S = this.dome.material.uniforms, day = h > 5.9 && h < 18.9, dir = S.sunDir.value.set(Math.cos(a), Math.sin(a), .35).normalize(), moon = S.moonDir.value.set(-Math.cos(a) * .8, Math.max(.05, -Math.sin(a)) * .75, .5).normalize();   // x is east, z is south
    this.sun.position.copy(day ? dir : moon); if (day) this.sun.position.y = Math.max(.12, this.sun.position.y);
    const dark = NIGHT.dark.value = Math.min(1, Math.max(0, h < 12 ? (6.5 - h) / 1 : (h - 18.2) / 1.2)); S.dark.value = dark; NIGHT.lamps.value = at(LAMPS, h); NIGHT.heads.value = at(HEADS, h); NIGHT.windows.value = at(WINDOWS, h); NIGHT.shops.value = at(SHOPS, h);
    this.water.sky.value.copy(this.haze).lerp(this.zenith, .25); this.water.sun.value.copy(this.sun.position); this.water.glint.value.copy(this.sun.color).multiplyScalar(this.sun.intensity * .36);
    const c = this._c.copy(this.hemi.color).lerp(this.hemi.groundColor, .3).multiplyScalar(this.hemi.intensity / 2.1); c.r += this.sun.color.r * this.sun.intensity * .1; c.g += this.sun.color.g * this.sun.intensity * .1; c.b += this.sun.color.b * this.sun.intensity * .1;
    this.water.deep.value.set(0x24544f).multiply(c); for (const [to, from] of this.flat) to.copy(from).multiply(c);
    this.beam.visible = NIGHT.heads.value > .5; if (this.spot) this.spot.intensity = NIGHT.heads.value * 60;
  }
  _sky() {
    this.scene.background = null;
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthTest: false, depthWrite: false, uniforms: { zenith: { value: this.zenith }, haze: { value: this.haze }, sunCol: { value: this.sun.color }, sunDir: { value: new THREE.Vector3() }, moonDir: { value: new THREE.Vector3() }, dark: { value: 0 } },
      vertexShader: 'varying highp vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying highp vec3 vD; uniform vec3 zenith,haze,sunCol,sunDir,moonDir; uniform float dark;
        float hs(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);} float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x),f.y);}
        void main(){ vec3 d=normalize(vD); float up=max(d.y,0.); vec3 col=mix(haze,zenith,smoothstep(.02,.62,sqrt(up)*.8)); float day=1.-dark, s=max(dot(d,sunDir),0.);
          col+=sunCol*(pow(s,7.)*.16+pow(s,60.)*.28)*day; col=mix(col,vec3(1.,.93,.78),smoothstep(.9993,.9996,s)*day);
          if(d.y>.03){ vec2 p=d.xz/(d.y+.18); float c=ns(p*vec2(1.6,3.2)+7.)*.6+ns(p*vec2(4.,8.))*.28+ns(p*17.)*.12; col=mix(col,mix(col*1.12+sunCol*.13*day,col*1.5,dark),smoothstep(.48,.85,c)*smoothstep(.03,.2,d.y)*.8);
            if(dark>.2){ vec3 q=d*70.; vec3 i=floor(q), f=fract(q)-.5; float r=hs(i.xy+i.z*17.3); col+=vec3(.8,.86,1.)*step(.975,r)*smoothstep(.2,.0,length(f))*fract(r*417.)*smoothstep(.06,.4,d.y)*smoothstep(.3,1.,dark);
              float m=dot(d,moonDir); col+=vec3(.5,.58,.8)*pow(max(m,0.),180.)*.22*dark; col=mix(col,vec3(.93,.92,.85)*(.82+.25*ns(d.xy*160.)),smoothstep(.99935,.9995,m)*dark); } }
          gl_FragColor=vec4(col,1.);
          #include <colorspace_fragment>
        }` });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 24, 16), m); this.dome.renderOrder = -100; this.dome.frustumCulled = false; this.scene.add(this.dome);
  }
}
