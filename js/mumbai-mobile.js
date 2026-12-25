// Playing on phones and tablets: touch controls, the small screen layout, full screen, and keeping a slow phone smooth.
const TOUCH = !matchMedia('(hover:hover) and (pointer:fine)').matches;

const CSS = `
:root{--sl:env(safe-area-inset-left,0px);--sr:env(safe-area-inset-right,0px);--st:env(safe-area-inset-top,0px);--sb:env(safe-area-inset-bottom,0px);--pad:72px;--mini:104px}
body:not(.touch) .pad{display:none}
#more{display:contents}
#tell{position:fixed;inset:0;z-index:4;display:grid;place-items:center;padding:20px;background:#15140fb0}
#tell div{background:var(--w);color:var(--k);border-radius:16px;padding:18px 20px;max-width:360px;display:grid;gap:12px}
#tell h2,#tell p{margin:0}#tell h2{font-size:22px;line-height:1.15}#tell button{color:var(--w)}
body.touch{-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;-webkit-text-size-adjust:100%;text-size-adjust:100%}
.touch #sign{left:calc(12px + var(--sl));top:calc(12px + var(--st));max-width:calc(100vw - var(--mini) - 32px - var(--sl) - var(--sr));padding:7px 12px 8px;border-bottom-width:4px}
.touch h1{font-size:18px}.touch #load h1{font-size:44px}
.touch #mini{right:calc(12px + var(--sr));top:calc(12px + var(--st));width:var(--mini);height:var(--mini)}
.touch #acts{right:calc(12px + var(--sr));top:calc(20px + var(--mini) + var(--st));width:104px;gap:6px}
.touch #acts button{padding:0 6px}.touch #more button{box-shadow:0 0 0 2px #fff8e2}
.touch #acts .duo{display:grid;grid-template-columns:1fr 1fr;gap:6px}.touch #dots svg{stroke-width:6}.touch #acts .duo button{padding:0;display:grid;place-items:center}
.touch #more{display:none;position:absolute;right:calc(100% + 8px);bottom:0;width:150px;gap:6px;z-index:2}.touch #more.on{display:grid}.touch #acts:has(#more.on){z-index:2}
#acts svg,.pad svg{width:26px;height:26px;fill:none;stroke:currentColor;stroke-width:3.2;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
.touch .pad{bottom:calc(26px + var(--sb));gap:8px;touch-action:none}.touch .pad button{width:var(--pad);height:var(--pad);border-radius:16px;display:grid;place-items:center;opacity:.82;pointer-events:none}
.touch .pad svg{width:36px;height:36px}.touch .pad button.on{background:var(--y);color:var(--k);opacity:1}
.touch #pl{left:calc(14px + var(--sl))}.touch #pr{right:calc(14px + var(--sr))}
.touch #spd,.touch.asking #spd{left:auto;right:calc(14px + var(--sr));bottom:calc(36px + var(--pad) + var(--sb));transform:none;min-width:0;padding:5px 12px 4px;display:flex;gap:6px;align-items:baseline}
.touch #spd b{font-size:28px;line-height:1}
.touch #osm{font-size:11px;bottom:calc(3px + var(--sb))}
.touch #phone{left:calc(12px + var(--sl));width:min(300px,calc(100vw - var(--mini) - 32px - var(--sl) - var(--sr)));max-height:calc(100dvh - var(--t,104px) - var(--pad) - 90px - var(--sb))}
.touch #bar{left:calc(12px + var(--sl));right:calc(12px + var(--sr));top:calc(12px + var(--st))}
.touch #list{left:calc(12px + var(--sl));top:calc(64px + var(--st));max-height:calc(var(--see,100dvh) - 76px - var(--st))}
.touch #hint{left:calc(12px + var(--sl));right:calc(12px + var(--sr));width:fit-content;bottom:calc(28px + var(--sb))}
@media(max-width:560px) and (min-height:461px){.touch #phone.full{width:calc(100vw - 24px);top:calc(12px + var(--st));max-height:calc(100dvh - var(--pad) - 96px - var(--st) - var(--sb))}}
@media(max-height:460px){
.touch{--pad:70px;--mini:clamp(64px,calc(100dvh - 268px),104px)}
.touch #phone,.touch #phone.full{top:calc(12px + var(--st));width:280px;max-height:calc(100dvh - var(--pad) - 46px - var(--st) - var(--sb))}
.touch #phone.ask{width:340px}
.touch #phone.full{width:340px;max-height:calc(100dvh - 24px - var(--st) - var(--sb))}
.touch:has(#phone.full) #sign{display:none}
.touch #sign{left:calc(300px + var(--sl));max-width:calc(100vw - 424px - var(--sl) - var(--sr));top:calc(12px + var(--st))}
.touch #spd,.touch.asking #spd{left:50%;right:auto;bottom:calc(26px + var(--sb));transform:translateX(-50%)}
}
@media(max-height:345px){
.touch #acts{top:calc(12px + var(--st));right:calc(20px + var(--mini) + var(--sr));width:206px;grid-template-columns:1fr 1fr}
.touch #more{right:0;top:calc(100% + 6px);bottom:auto}
.touch #sign{display:none}
}
`;
const svg = d => `<svg viewBox="0 0 40 40" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = { left: 'M25 8 13 20l12 12', right: 'M15 8l12 12-12 12', full: 'M7 15V7h8M25 7h8v8M33 25v8h-8M15 33H7v-8', small: 'M15 7v8H7M33 15h-8V7M25 33v-8h8M7 25h8v8', more: 'M9 20h.01M20 20h.01M31 20h.01' };
const root = document.documentElement;
const inFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement), installed = () => navigator.standalone === true || matchMedia('(display-mode:standalone)').matches || (!inFull() && matchMedia('(display-mode:fullscreen)').matches);

export class MobilePlay {
  /** keys: the object the game reads its left, right, up and down from. onDrive: called when a driving button is pressed. */
  constructor(keys, onDrive) {
    this.touch = TOUCH; this.fingers = new Map(); this.keys = keys; this.onDrive = onDrive; this.tips = null;
    const css = document.createElement('style'); css.textContent = CSS; document.head.append(css); document.body.classList.toggle('touch', TOUCH);
    this._buttons(); this._pads(); if (!TOUCH) return;
    this._taps(); this._awake();
    const see = () => root.style.setProperty('--see', visualViewport.height + 'px'); if (window.visualViewport) { visualViewport.addEventListener('resize', see); see(); }   // room left above the on-screen keyboard
  }

  /** The full screen button. On touch screens the less used buttons move behind a "more" button. */
  _buttons() {
    const acts = document.getElementById('acts'), full = this.full = document.createElement('button'); full.id = 'full'; full.onclick = () => this.toggleFull();
    if (TOUCH) {
      const more = document.createElement('div'), dots = document.createElement('button'), duo = document.createElement('div'); more.id = 'more'; duo.className = 'duo'; dots.id = 'dots'; dots.innerHTML = svg(ICON.more); dots.setAttribute('aria-label', 'More buttons');
      const show = on => { more.classList.toggle('on', on); dots.setAttribute('aria-expanded', on); }; show(false); dots.onclick = () => show(!more.classList.contains('on'));
      addEventListener('pointerdown', e => { if (!acts.contains(e.target)) show(false); });
      more.addEventListener('click', e => { if (e.target.closest('#ride')) show(false); });      // it opens the phone, which this menu would cover
      more.append(...[...acts.children].filter(b => b.id !== 'auto' && b.id !== 'cam')); duo.append(full, dots); acts.append(duo, more);
    } else acts.append(full);
    const label = () => { const on = inFull(), t = on ? 'Exit full screen' : 'Full screen'; if (TOUCH) { full.innerHTML = svg(on ? ICON.small : ICON.full); full.setAttribute('aria-label', t); } else full.textContent = t; full.hidden = installed(); full.style.display = full.hidden ? 'none' : ''; };
    for (const e of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(e, label); label();
  }
  async toggleFull() {
    if (inFull()) return void (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    const go = root.requestFullscreen || root.webkitRequestFullscreen;
    if (!go) return this.tell('Play in full screen', /iPhone|iPod/.test(navigator.userAgent) ? 'This browser has no full screen button for games. Instead, tap Share, then Add to Home Screen. Start the game from the new icon and it fills the whole screen.' : 'This browser cannot show the game in full screen. Try Chrome, or add the game to your home screen from the browser menu.');
    try { await go.call(root, { navigationUI: 'hide' }); } catch { this.tell('Full screen is blocked here', 'Open the game in its own browser tab and try again.'); }
  }
  tell(title, text) {
    this.tips?.remove(); const box = this.tips = document.createElement('section'), card = document.createElement('div'), h = document.createElement('h2'), p = document.createElement('p'), ok = document.createElement('button'); box.id = 'tell'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', title);
    h.textContent = title; p.textContent = text; ok.textContent = 'OK'; ok.onclick = () => box.remove(); card.append(h, p, ok); box.append(card); document.body.append(box); ok.focus();
  }

  /** Driving buttons. A thumb can slide from one to the other, and a near miss still counts. */
  _pads() {
    const F = this.fingers, keys = this.keys, all = [...document.querySelectorAll('.pad button')];
    for (const b of all) { const k = b.dataset.k; if (ICON[k]) { b.setAttribute('aria-label', b.textContent); b.innerHTML = svg(ICON[k]); } }
    const sync = () => { const on = new Set(F.values()); for (const b of all) { b.classList.toggle('on', on.has(b)); keys[b.dataset.k] = on.has(b) ? 1 : 0; } };
    for (const pad of document.querySelectorAll('.pad')) {
      const own = [...pad.children], pick = e => own.reduce((a, b) => { const d = q => { const r = q.getBoundingClientRect(); return Math.abs(e.clientX - (r.left + r.right) / 2); }; return d(b) < d(a) ? b : a; });
      pad.addEventListener('pointerdown', e => { e.preventDefault(); pad.setPointerCapture(e.pointerId); F.set(e.pointerId, pick(e)); sync(); this.onDrive?.(); });
      pad.addEventListener('pointermove', e => { if (!F.has(e.pointerId)) return; const b = pick(e); if (b !== F.get(e.pointerId)) { F.set(e.pointerId, b); sync(); } });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(t, e => { if (F.delete(e.pointerId)) sync(); });
      pad.addEventListener('contextmenu', e => e.preventDefault());
    }
    const drop = () => { if (F.size) { F.clear(); sync(); } }; addEventListener('blur', drop); document.addEventListener('visibilitychange', () => { if (document.hidden) drop(); });
  }

  /** Browsers may send no click for a second finger, so accepting a ride while holding Go would do nothing. Send that click here. */
  _taps() {
    const down = new Map(); let sent = null, at = 0;
    const hit = e => document.elementFromPoint(e.clientX, e.clientY)?.closest?.('button');
    addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') return; down.set(e.pointerId, { b: hit(e), x: e.clientX, y: e.clientY, multi: down.size > 0 }); if (down.size > 1) for (const d of down.values()) d.multi = true; }, true);
    addEventListener('pointercancel', e => down.delete(e.pointerId), true);
    addEventListener('pointerup', e => { const d = down.get(e.pointerId); down.delete(e.pointerId); if (!d?.multi || !d.b || !d.b.isConnected || hit(e) !== d.b || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 20) return; sent = [e.clientX, e.clientY]; at = performance.now(); d.b.click(); }, true);
    addEventListener('click', e => { if (e.isTrusted && sent && performance.now() - at < 500 && Math.hypot(e.clientX - sent[0], e.clientY - sent[1]) < 25) { e.preventDefault(); e.stopPropagation(); } }, true);
  }

  /** Keeps the screen on, because the autopilot can drive for minutes without a touch. */
  _awake() {
    let lock = null; const ask = async () => { if (lock || document.hidden || !navigator.wakeLock) return; try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch { lock = null; } };
    addEventListener('pointerup', ask); document.addEventListener('visibilitychange', ask);
  }
}

/** Watches the frame rate and asks for a lighter picture when it stays below about 28 frames a second. */
export class SmoothFrames {
  /** apply(level) is called with 1, 2, ... up to max. Phones in battery saver run at 30 frames a second, which is left alone. */
  constructor(max, apply) { this.max = max; this.apply = apply; this.level = 0; this.times = []; }
  skip() { this.times.length = 0; }
  /** Call every frame with the milliseconds since the last one. */
  add(ms) {
    if (this.level >= this.max || ms > 1000) return; const T = this.times; T.push(ms); if (T.length < 90) return;
    const mid = T.sort((a, b) => a - b)[45]; T.length = 0; if (mid > 36) this.apply(++this.level);
  }
}
