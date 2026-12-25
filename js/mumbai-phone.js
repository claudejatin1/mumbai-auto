// The driver's phone: ride requests, directions, goals and earnings. It shows what MumbaiRides is doing and sends taps back to it.
import { GOALS, SERVICES } from './mumbai-rides.js';
import { YouTubeApp } from './mumbai-youtube.js';

const CSS = `
#phone{position:fixed;left:12px;top:var(--t,104px);width:min(300px,calc(100vw - 164px));z-index:1;background:#15140f;border-radius:22px;padding:7px;color:#15140f;font-size:15px;line-height:1.25;box-shadow:0 6px 24px #0006;display:flex;flex-direction:column;max-height:calc(100dvh - var(--t,104px) - 215px)}
#phone .scr{background:#fff8e2;border-radius:16px;overflow:hidden auto;display:flex;flex-direction:column;touch-action:pan-y;scrollbar-width:thin}
#phone header{display:flex;align-items:center;gap:8px;background:#ffc814;min-height:44px;padding:0 4px 0 12px;position:sticky;top:0;z-index:1;flex:none}
#phone header b{font-weight:800;font-size:17px;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#phone button{min-height:44px;border-radius:12px;padding:0 12px;background:#15140f;color:#fff8e2}
#phone header button{background:none;color:inherit;padding:0 10px;min-width:44px}
#phone button:focus-visible{outline-color:#15140f;box-shadow:0 0 0 5px #fff}
#phone .in{padding:10px 12px 12px;display:grid;gap:8px}
#phone p{margin:0;overflow-wrap:anywhere}#phone small{font-size:14px;color:#5d5742;font-weight:500}
#phone .row{display:flex;gap:8px;align-items:baseline;justify-content:space-between}#phone .row>:first-child{flex:1}
#phone h2{margin:0;font-size:19px;line-height:1.15;font-weight:800;overflow-wrap:anywhere}
#phone .big{font-size:30px;font-weight:800;line-height:1}
#phone .tag{background:#ff5a36;color:#15140f;font-weight:700;font-size:14px;border-radius:7px;padding:2px 8px;justify-self:start}
#phone .stop{display:grid;grid-template-columns:14px 1fr;gap:0 8px;align-items:start}#phone .stop i{width:12px;height:12px;margin-top:4px;border:3px solid #15140f;background:#ffc814;border-radius:50%}#phone .stop.end i{background:#ff5a36;border-radius:3px}
#phone .stop b{display:block;line-height:1.2;overflow-wrap:anywhere}
#phone .stops{display:grid;gap:8px}#phone .bar{height:6px;border-radius:3px;background:#e6dab3;overflow:hidden}#phone .bar i{display:block;height:100%;background:#15140f;width:100%}
#phone .two{display:grid;grid-template-columns:auto 1fr;gap:8px;position:sticky;bottom:0;background:#fff8e2;padding-top:4px}#phone .yes{background:#ffc814!important;color:#15140f!important;font-weight:800;font-size:17px;border:3px solid #15140f}#phone .no{background:#e6dab3!important;color:#15140f!important}
#phone .nav{display:grid;grid-template-columns:40px 1fr;gap:10px;align-items:center;background:#15140f;color:#fff8e2;padding:9px 12px}#phone .nav svg{width:40px;height:40px;fill:none;stroke:#ffc814;stroke-width:4;stroke-linecap:round;stroke-linejoin:round}#phone .nav b{display:block;font-size:18px;line-height:1.1}#phone .nav small{color:#e6dab3}
#phone .late{color:#b3200a;font-weight:700}
#phone nav{display:grid;grid-template-columns:repeat(4,auto);gap:4px;padding:6px;background:#efe3bb}#phone nav button{background:none;color:#15140f;padding:0 4px;font-size:15px}#phone nav button[aria-pressed=true]{background:#15140f;color:#fff8e2}
#phone .goal{display:grid;gap:3px;padding:8px 0;border-top:1px solid #e0d3a6}#phone .goal:first-child{border:0;padding-top:0}#phone .goal.ok{color:#5d5742}
#phone .svc{font-weight:700;font-size:14px;border:2px solid #15140f;border-radius:7px;padding:0 7px}#phone .tags{display:flex;gap:6px;flex-wrap:wrap;align-items:center}#phone .pick{display:grid;gap:2px;text-align:left;padding:8px 12px;background:#e6dab3;color:#15140f;border:3px solid transparent}#phone .pick[aria-pressed=true]{background:#ffc814;border-color:#15140f}#phone .pick b{font-size:17px}#phone button:disabled{opacity:.55;cursor:default}#phone .duty{display:flex;justify-content:space-between;align-items:center;background:#e6dab3;color:#15140f}
#phone .quit{display:grid;gap:6px;position:sticky;bottom:0;background:#fff8e2;padding:4px 0 6px;margin-bottom:-6px}#phone .pair{display:grid;grid-template-columns:auto 1fr;gap:8px}#phone .stopit{background:#b3200a;color:#fff}
#phone .key{display:none}
#phone:not(.full) nav{display:none}
@media(hover:hover) and (pointer:fine){#phone{max-height:calc(100dvh - var(--t,104px) - 30px)}#phone .key{display:inline;font-weight:500;font-size:14px;opacity:.7}}
@media(max-width:560px){#phone.full{width:calc(100vw - 24px);top:12px;max-height:calc(100dvh - 225px)}#phone .in{padding:9px 10px 10px}}
@media(max-height:460px){#phone:not(.full) .area{display:none}#phone:not(.full) .in{gap:3px;padding-top:6px}.asking #sign{display:none}.asking #spd{left:calc(50% + 56px)}#phone.ask{width:min(340px,calc(100vw - 310px));max-height:calc(100dvh - 134px)}#phone.ask header{display:none}#phone.ask .stops{grid-template-columns:1fr 1fr}#phone.ask .in{gap:5px;padding:8px 10px}#phone.ask .big{font-size:24px}#phone{width:min(280px,calc(50vw - 90px));max-height:calc(100dvh - var(--t,84px) - 122px)}#phone.full{top:12px;max-height:calc(100dvh - 134px)}}
`;
const el = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; for (const x of k.flat()) if (x !== null && x !== undefined && x !== false) e.append(x); return e; };
const rs = n => '₹' + Math.round(n).toLocaleString('en-IN'), far = m => m < 950 ? Math.max(0, Math.round(m / 10) * 10) + ' m' : (m / 1000).toFixed(1) + ' km', time = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const ARROW = { ahead: 'M20 35V7M10 17 20 7l10 10', left: 'M28 35V20a5 5 0 0 0-5-5H8M16 6 7 15l9 9', right: 'M12 35V20a5 5 0 0 1 5-5h15M24 6l9 9-9 9', back: 'M28 35V15a8 8 0 0 0-16 0v16M4 23l8 9 8-9', stop: 'M20 36s12-11 12-20a12 12 0 1 0-24 0c0 9 12 20 12 20zM20 16h.01' };
const stars = n => (Math.round(n * 10) / 10).toFixed(1) + ' ★';

export class RidePhone {
  /**
   * @param {import('./mumbai-rides.js').MumbaiRides} rides  @param {import('./mumbai-guide.js').RouteGuide} guide
   * @param {{vehicles?:object, use?:(id:string)=>boolean}} opts vehicles: PLAYER_VEHICLES, use: called with the id the player picks
   */
  constructor(rides, guide, opts = {}) {
    this.vehicles = opts.vehicles || {}; this.use = opts.use || (() => false); this.rides = rides; this.guide = guide; this.tab = 'ride'; this.full = false; this.live = {}; document.head.append(el('style', '', CSS));
    this.root = el('section'); this.root.id = 'phone'; this.root.setAttribute('aria-label', 'Driver phone'); this.scr = el('div', 'scr'); this.root.append(this.scr); document.body.append(this.root);
    this.youtube = new YouTubeApp(this.root, () => this.show(false));
    try { this.mute = localStorage.getItem('mumbai-mute') === '1'; } catch { this.mute = false; }
    rides.on(ev => { if (ev !== 'bump' && ev !== 'goal') this.sure = false; if (ev === 'offer') { this.show(false); this.ring([660, 880, 660, 880], .13); } if (ev === 'ride') this.ring([520, 780], .1); if (ev === 'paid') { this.show(false); this.ring([780, 1040, 1310], .09); } if (ev === 'cancel') this.ring([330, 250], .16); if (ev === 'bump') this.ring([170], .1); this.draw(); });
    const wake = () => { try { this.audio ??= new AudioContext(); this.audio.resume(); } catch { /* no sound */ } }; addEventListener('pointerdown', wake); addEventListener('keydown', wake);
    addEventListener('keydown', e => {
      if (e.repeat || e.target.tagName === 'INPUT' || e.ctrlKey || e.metaKey || e.altKey || document.body.classList.contains('mapped')) return;
      if (e.code === 'KeyP') this.show(!this.full); else if (rides.phase === 'offer' && !this.full && e.code === 'KeyY') rides.accept(); else if (rides.phase === 'offer' && !this.full && e.code === 'KeyN') rides.decline(); else if (rides.phase === 'done' && e.code === 'KeyY') rides.dismiss();
      else if (rides.active && !this.full) { if (e.code === 'KeyX') this.ask(!this.sure); else if (this.sure && e.code === 'KeyN') this.ask(false); else if (this.sure && e.code === 'KeyY') rides.cancel(); }
    });
    this.draw();
  }
  show(full, tab = 'ride') { this.full = full; this.tab = tab; this.sure = false; this.root.classList.toggle('full', full); this.draw(); }
  /** Ask whether to give up the current job, or take the question back. */
  ask(on) { this.sure = on && this.rides.active; this.draw(); }
  ring(notes, gap) {
    const a = this.audio; if (this.mute || !a || a.state !== 'running') return;
    notes.forEach((f, i) => { const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + i * gap; o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.16, t + .015); g.gain.exponentialRampToValueAtTime(.0001, t + gap * 1.7); o.connect(g).connect(a.destination); o.start(t); o.stop(t + gap * 1.8); });
  }
  _button(text, f, cls = '', key = '') { const b = el('button', cls, text, key && el('span', 'key', ' (' + key + ')')); b.onclick = () => { b.blur(); f(); }; return b; }

  /** Rebuild the screen. Runs when something happened, not every frame. */
  draw() {
    const tube = this.full && this.tab === 'youtube'; if (tube && this.scr.contains(this.youtube.screen)) return;   // nothing on it changes with the ride, and a redraw would interrupt typing
    const R = this.rides, S = R.stats, L = this.live = {}, top = this.scr.scrollTop;
    const ask = !this.full && (R.phase === 'offer' || R.phase === 'done'); this.root.classList.toggle('ask', ask); document.body.classList.toggle('asking', ask);
    const head = el('header', '', el('b', '', tube ? 'YouTube' : this.full ? 'Meter Down' : R.phase === 'done' ? (R.bill.service === 'food' ? 'Order delivered' : 'Ride finished') : R.phase === 'offer' ? 'New request' : rs(S.money)), this.youtube.icon(() => this.open('youtube'), tube), this._button(this.full ? 'Close' : 'Phone', () => this.show(!this.full))); head.lastChild.setAttribute('aria-expanded', this.full);
    const parts = [head]; let body;
    if (tube) { this.scr.replaceChildren(head, this.youtube.screen); this.scr.scrollTop = 0; return; }
    if (this.full) { const n = el('nav'); for (const [id, t] of [['ride', 'Jobs'], ['garage', 'Vehicle'], ['goals', 'Missions'], ['money', 'Earnings']]) { const b = this._button(t, () => { this.tab = id; this.sure = false; this.draw(); this.scr.scrollTop = 0; }); b.setAttribute('aria-pressed', this.tab === id); n.append(b); } parts.push(n); }
    body = this.full && this.tab === 'goals' ? this._goals(S) : this.full && this.tab === 'garage' ? this._garage(R, S) : this.full && this.tab === 'money' ? this._money(R, S) : this._ride(R, S);
    this.scr.replaceChildren(...parts, ...body); this.scr.scrollTop = top; this.tick();
  }
  _stop(p, extra, end) { return el('div', 'stop' + (end ? ' end' : ''), el('i'), el('div', '', el('b', '', p.name), el('small', '', [p.area !== p.name && p.area, extra].filter(Boolean).join(', ')))); }
  _garage(R, S) {
    const now = R.vehicle?.id, busy = R.active, work = R.vehicle?.spec.work || [];
    return [el('div', 'in', busy && el('p', '', 'Finish or cancel this job to change your vehicle.'), Object.entries(this.vehicles).map(([id, v]) => { const b = el('button', 'pick', el('b', '', v.name), el('small', '', v.note + '. ' + Math.round(v.top * 3.6) + ' km/h')); b.type = 'button'; b.setAttribute('aria-pressed', id === now); b.disabled = busy && id !== now; b.onclick = () => { if (id !== now) this.use(id); this.draw(); }; return b; }),
      work.length > 1 && el('b', '', 'Requests you take'), work.length > 1 && work.map(k => { const on = R.services.includes(k), b = el('button', 'duty', SERVICES[k].name, el('b', '', on ? 'On' : 'Off')); b.type = 'button'; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', on); b.onclick = () => R.setDuty(k, !on); return b; }))];
  }
  _ride(R, S) {
    const r = R.ride, L = this.live, more = this.full, food = r?.service === 'food';
    if (R.phase === 'offer') {
      L.bar = el('i'); return [el('div', 'in', el('div', 'tags', r.service !== 'auto' && el('span', 'svc', SERVICES[r.service].name), r.tag && el('span', 'tag', r.tag + ', +' + rs(r.bonus))), el('div', 'row', el('h2', '', food ? r.item : r.who.name), el('small', '', food ? 'for ' + r.who.name : r.who.stars + ' ★')), el('div', 'stops', this._stop(r.from, far(r.away) + ' away'), this._stop(r.to, far(r.metres) + (food ? ' trip' : ' ride'), true)),
        el('div', 'row', el('span', 'big', rs(r.fare)), el('small', '', r.limit ? 'in ' + time(r.limit) : 'plus tip')), el('div', 'bar', L.bar), el('div', 'two', this._button('No', () => R.decline(), 'no', 'N'), this._button('Accept', () => R.accept(), 'yes', 'Y')))];
    }
    if (R.active) {
      const to = R.phase === 'drop' ? r.to : r.from; L.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); L.svg.setAttribute('viewBox', '0 0 40 40'); L.svg.setAttribute('aria-hidden', 'true'); L.path = L.svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path')); L.what = el('b'); L.where = el('small'); L.clock = el('small');
      const inn = el('div', 'in', el('div', '', el('small', '', food ? (R.phase === 'drop' ? 'Deliver to ' + r.who.name : 'Collect: ' + r.item) : (R.phase === 'drop' ? 'Drop ' : 'Pick up ') + r.who.name), el('h2', '', to.name), to.area !== to.name && el('small', 'area', to.area)), L.clock);
      if (more) { inn.append(el('p', '', '“' + r.say + '”'), this._stop(r.from, 'pickup'), this._stop(r.to, far(r.metres) + (food ? ' trip, ' : ' ride, ') + rs(r.fare) + (r.bonus ? ' + ' + rs(r.bonus) + ' bonus' : ''), true)); }
      const what = food ? 'order' : 'ride', key = k => more ? '' : k;             // always in reach, with one question so a stray tap does not end the job
      inn.append(this.sure ? el('div', 'quit', el('small', '', 'Cancel this ' + what + '? It counts as 2 stars.'), el('div', 'pair', this._button('Keep', () => this.ask(false), 'no', key('N')), this._button('Yes, cancel', () => R.cancel(), 'stopit', key('Y')))) : el('div', 'quit', this._button('Cancel ' + what, () => this.ask(true), 'no', key('X'))));
      return [el('div', 'nav', L.svg, el('div', '', L.what, L.where)), inn];
    }
    if (R.phase === 'done') {
      const b = R.bill, line = (t, n) => el('div', 'row', el('span', '', t), el('b', '', rs(n)));
      return [el('div', 'in', el('div', 'row', el('span', 'big', rs(b.total)), el('b', '', stars(b.stars))), line(SERVICES[b.service].bill, b.fare), b.tip > 0 && line('Tip', b.tip), b.bonus > 0 && line(b.tag, b.bonus), b.goals.map(g => line('Mission: ' + g.name, g.reward)),
        (b.bumps > 0 || b.late || b.missed) && el('small', '', [b.bumps && b.bumps + (b.bumps > 1 ? ' bumps' : ' bump'), b.late && 'arrived late', b.missed && 'bonus missed'].filter(Boolean).join(', ')), this._button('Next job', () => R.dismiss(), 'yes', 'Y'))];
    }
    const only = R.services.length === 1 && R.services[0], g = GOALS.find(q => !S.goals.includes(q.id) && (only === 'auto' ? !q.two : only !== 'food' || q.two)), on = R.phase !== 'off'; L.note = el('p'); const inn = el('div', 'in', el('h2', '', on ? (only === 'food' ? 'Finding food orders' : only ? 'Finding riders' : 'Finding jobs') : 'You are offline'), L.note);
    if (g) inn.append(el('small', '', 'Next mission: ' + g.name + ' (' + Math.min(g.need, Math.floor(g.at(S))) + '/' + g.need + ')')); if (more || !on) inn.append(this._button(on ? 'Go offline' : 'Go online', () => R.setOnline(!on), on ? 'no' : 'yes')); return [inn];
  }
  _goals(S) {
    return [el('div', 'in', GOALS.map(g => { const n = Math.min(g.need, Math.floor(g.at(S))), ok = S.goals.includes(g.id), i = el('i'); i.style.width = (ok ? 100 : n / g.need * 100) + '%'; return el('div', 'goal' + (ok ? ' ok' : ''), el('div', 'row', el('b', '', g.name), el('b', '', ok ? 'Done' : rs(g.reward))), el('small', '', g.note + (ok || g.need === 1 ? '' : ', ' + n + ' of ' + g.need)), !ok && el('div', 'bar', i)); }))];
  }
  _money(R, S) {
    return [el('div', 'in', el('div', 'row', el('span', 'big', rs(S.money)), el('b', '', stars(R.rating))), el('small', '', S.rides + (S.rides === 1 ? ' ride' : ' rides') + ' and ' + S.orders + (S.orders === 1 ? ' delivery' : ' deliveries') + ' finished'), S.log.length ? S.log.map(l => el('div', 'goal', el('div', 'row', el('b', '', l.to), el('b', '', rs(l.got))), el('small', '', (l.service === 'food' ? 'Food for ' : '') + l.who + ' from ' + l.from + ', ' + l.km + ' km, ' + stars(l.stars)))) : el('p', '', 'Your finished jobs show up here.'),
      this._button(this.mute ? 'Turn sound on' : 'Turn sound off', () => { this.mute = !this.mute; try { localStorage.setItem('mumbai-mute', this.mute ? '1' : '0'); } catch { /* not saved */ } this.draw(); }, 'no'))];
  }
  /** Open the phone at a tab: ride, garage, goals, money or youtube. Closes it if that tab is showing. */
  open(tab) { const same = this.full && this.tab === tab; this.show(!same); if (!same) { this.tab = tab; this.draw(); this.scr.scrollTop = 0; } }
  /** Refresh distances and clocks. A few times a second is enough. */
  tick() {
    const y = Math.max(12, document.getElementById('sign')?.getBoundingClientRect().bottom + 8 || 104); if (Math.abs(y - (this.y || 0)) > 1) this.root.style.setProperty('--t', (this.y = y) + 'px');
    const R = this.rides, r = R.ride, L = this.live, G = this.guide, put = (e, t) => { if (e && e.textContent !== t) e.textContent = t; };
    if (L.bar && r) L.bar.style.width = Math.max(0, r.answer / 25 * 100) + '%';
    if (L.note) put(L.note, R.trouble || R.notice || (R.phase === 'off' ? 'Go online to get requests.' : 'Stay near busy streets.'));
    if (L.what && r) {
      const t = G.turn, near = R.placed && G.route && G.left < 60 || R.close, d = G.route ? far(G.left) : ''; let k = 'ahead', a, b;
      if (R.phase === 'board') { k = 'stop'; a = 'Wait here'; b = r.service === 'food' ? 'The food is coming out' : r.who.name + (r.service === 'bike' ? ' is getting on' : ' is getting in'); } else if (near) { k = 'stop'; a = R.close ? 'Stop here' : 'Slow down'; b = 'Stop at the ring'; } else if (!G.route) { a = 'Finding the way'; b = R.trouble || 'One moment'; }
      else if (t && t.in < 400) { k = t.side; a = (t.in < 25 ? 'Now ' : far(t.in) + ': ') + { left: 'turn left', right: 'turn right', back: 'make a U-turn' }[k]; if (t.in < 25) a = a.replace('Now make', 'Make').replace('Now turn', 'Turn'); b = (t.road ? t.road + ', ' : '') + d + ' left'; } else { a = 'Go straight'; b = d + ' left'; }
      if (this.kind !== k || !L.path.hasAttribute('d')) L.path.setAttribute('d', ARROW[this.kind = k]); put(L.what, a); put(L.where, b);
      const c = R.clock; L.clock.hidden = c === null || R.phase === 'board'; if (c !== null) { put(L.clock, R.phase === 'pickup' ? (r.service === 'food' ? 'Collect within ' + time(c) : 'Waits ' + time(c) + ' more') : c > 0 ? r.tag + ': ' + time(c) + ' left' : r.tag + ': too late for the bonus'); L.clock.className = c < 30 ? 'late' : ''; }
    }
  }
}
