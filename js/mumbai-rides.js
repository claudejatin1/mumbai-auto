// Jobs: passengers ask for a ride on the phone, the player picks them up at the kerb and drops them where they want to go. On a two-wheeler there is food to deliver too.
// This file holds the rules and the figures in the 3D world. The phone screen is mumbai-phone.js.
import * as THREE from 'three';
import { FLAG } from './mumbai-roads.js';
import { figure, seated, giveBag, dispose } from './mumbai-figures.js';

const rnd = (a, b) => a + Math.random() * (b - a), pick = a => a[Math.random() * a.length | 0], KEY = 'mumbai-rides-1';
/** Mumbai's metered auto fare since 1 September 2026: Rs 27 for the first 1.5 km, then Rs 18.22 per km. */
export const FARE = { min: 27, perKm: 18.22 };
const meter = (f, metres) => Math.max(f.min, Math.round(metres / 1000 * f.perKm));
export const fareFor = metres => meter(FARE, metres);
/** Maharashtra's bike taxi fare, set in September 2025: Rs 15 for the first 1.5 km, then Rs 10.27 per km. */
export const BIKE_FARE = { min: 15, perKm: 10.27 };
/** Pay for a food delivery. Invented, close to the Rs 38 an order that riders are reported to get on average. */
export const DELIVERY = { base: 22, perKm: 7 };
/** What the player can be asked to do. The vehicle decides which of these it offers. */
export const SERVICES = {
  auto: { name: 'Auto ride', bill: 'Meter fare', pay: fareFor },
  bike: { name: 'Bike taxi', bill: 'Bike taxi fare', pay: m => meter(BIKE_FARE, m) },
  food: { name: 'Food delivery', bill: 'Delivery pay', pay: m => Math.round(DELIVERY.base + m / 1000 * DELIVERY.perKm) },
};
const REACH = 14, OFFER = 25;                                                // metres to the kerb that count as arrived, seconds to answer a request
const NAMES = ['Aarti', 'Imran', 'Savita', 'Joseph', 'Farida', 'Rohan', 'Meena', 'Gurpreet', 'Kavita', 'Sanjay', 'Priya', 'Abdul', 'Neha', 'Sunita', 'Vikram', 'Zoya', 'Dilip', 'Maria', 'Ganesh', 'Shabana', 'Anil', 'Pooja', 'Yusuf', 'Lata', 'Nikhil', 'Rukhsana', 'Prakash', 'Tanvi', 'Mahesh', 'Snehal', 'Cyrus', 'Jyoti'];
const LINES = ['Meter se chalo, please.', 'I am standing near the gate.', 'Is the traffic very bad today?', 'I have one small bag.', 'Please take the shorter way.', 'I am in a blue kurta. Okay, maybe green.', 'Do you have change for 500?', 'Just had cutting chai, ready to go.'];
const BIKE_LINES = ['I have my own helmet cap. Give me the helmet.', 'First time on a bike taxi. Slowly, please.', 'The train was too full. Bike is better.', 'I will hold the grab rail, you drive.', 'Is the traffic very bad today?', 'I am standing near the gate.', 'Only this small bag with me.', 'Just had cutting chai, ready to go.'];
const DOOR = ['Please call when you reach the gate.', 'The lift is not working. I will come down.', 'Leave the watchman out of it, I am hungry.', 'I am waiting downstairs.', 'Guests are here already!', 'Lunch break ends soon.', 'Extra chutney is there, no?'];
// what is in the bag, by the kind of food place
const DISH = { pizza: ['2 pizzas', 'Pizza and garlic bread'], burger: ['Burger meal', '3 burgers and fries'], sweet: ['Kulfi, 4 sticks', 'Box of sweets'], bakery: ['Birthday cake', 'Puffs and pastries'], cafe: ['Coffee and sandwiches', 'Cold coffee, 2 cups'], chinese: ['Noodles and manchurian', 'Fried rice for 2'], seafood: ['Fish thali', 'Prawn curry and rice'], biryani: ['Biryani for 2', 'Kebabs and roti'], south: ['Masala dosa', 'Idli and filter coffee'], meal: ['Lunch parcel', 'Dinner for 2', 'Thali parcel', 'Snacks for the office'] };
// how likely each kind of place is as a destination
const WANT = { station: 5, metro: 3, mall: 2.5, hospital: 2, college: 2, market: 2, sight: 2.5, cinema: 1.5, bus: 1, park: 1.5, beach: 2, temple: 1.2, hotel: 1.2, airport: 3 };
// special jobs. on: kinds of destination it suits. limit: allowed time as a share of the normal ride time.
const JOBS = [
  { id: 'train', tag: 'Train to catch', on: ['station'], limit: 1.15, bonus: 40, say: 'My local leaves soon. Please hurry!' },
  { id: 'flight', tag: 'Flight to catch', on: ['airport'], limit: 1.15, bonus: 80, say: 'Check-in closes soon. Can we make it?' },
  { id: 'visit', tag: 'Visiting hours', on: ['hospital'], limit: 1.15, bonus: 50, say: 'Visiting hours are nearly over.' },
  { id: 'show', tag: 'Show starts soon', on: ['cinema'], limit: 1.2, bonus: 40, say: 'I cannot miss the first scene.' },
  { id: 'cake', tag: 'Careful, cake', on: null, careful: true, bonus: 50, say: 'I am carrying a birthday cake. No bumps!' },
];
const FOOD_JOBS = [
  { id: 'hot', tag: 'Keep it hot', limit: 1.1, bonus: 25, say: 'Please bring it while it is hot!' },
  { id: 'spill', tag: 'Do not spill', careful: true, bonus: 25, say: 'There is gravy in it. No bumps, please.' },
  { id: 'big', tag: 'Party order', limit: 1.3, bonus: 40, say: 'Ten hungry people are waiting here.' },
];
/** Goals shown in the phone. at(stats) counts up to need, then reward is paid once. two: needs a two-wheeler. */
export const GOALS = [
  { id: 'first', name: 'First ride', note: 'Finish your first ride', need: 1, reward: 50, at: s => s.rides },
  { id: 'food', name: 'First parcel', note: 'Deliver your first food order', need: 1, reward: 50, two: true, at: s => s.orders },
  { id: 'pillion', name: 'Hold tight', note: 'Finish your first bike taxi ride', need: 1, reward: 50, two: true, at: s => s.bikeRides },
  { id: 'hot', name: 'Still hot', note: 'Beat the clock on 3 food orders', need: 3, reward: 120, two: true, at: s => s.hot },
  { id: 'neat', name: 'Not a drop', note: 'Deliver 3 orders without hitting anything', need: 3, reward: 100, two: true, at: s => s.neat },
  { id: 'rush', name: 'Dinner rush', note: 'Deliver 10 food orders', need: 10, reward: 250, two: true, at: s => s.orders },
  { id: 'smooth', name: 'Smooth driver', note: 'Finish a ride without hitting anything', need: 1, reward: 60, at: s => s.smooth },
  { id: 'local', name: 'Local train link', note: 'Drop 2 passengers at railway stations', need: 2, reward: 80, at: s => s.stations },
  { id: 'five', name: 'Busy shift', note: 'Finish 5 rides', need: 5, reward: 150, at: s => s.rides },
  { id: 'time', name: 'Right on time', note: 'Beat the clock on 3 timed rides', need: 3, reward: 120, at: s => s.onTime },
  { id: 'long', name: 'Long haul', note: 'Finish one ride of 5 km or more', need: 1, reward: 100, at: s => s.long },
  { id: 'streak', name: 'Five star streak', note: 'Get 5 stars three times in a row', need: 3, reward: 150, at: s => s.bestStreak },
  { id: 'areas', name: 'Know the city', note: 'Drop passengers in 8 different areas', need: 8, reward: 200, at: s => s.areas.length },
  { id: 'money', name: 'First thousand', note: 'Earn ₹1,000 in fares', need: 1000, reward: 250, at: s => s.fares },
  { id: 'legend', name: 'Mumbai legend', note: 'Finish 25 rides', need: 25, reward: 500, at: s => s.rides },
];
const fresh = () => ({ orders: 0, hot: 0, neat: 0, bikeRides: 0, duty: { bike: true, food: true }, money: 0, fares: 0, rides: 0, smooth: 0, stations: 0, onTime: 0, long: 0, streak: 0, bestStreak: 0, areas: [], stars: [], goals: [], log: [], online: true });

const place = p => ({ name: p[0], kind: p[1], area: p[2], edge: p[3], s: p[4], x: p[5], z: p[6] });

export class MumbaiRides {
  /**
   * @param {import('./mumbai-roads.js').MumbaiRoads} roads
   * @param {{city?:object, areas?:Array, go?:(route:object|null, spot:object|null)=>void}} opts
   * city keeps waiting passengers out of buildings, areas is places.json, go is called with every new route to follow (null when there is none).
   */
  static async load(roads, opts = {}) {
    const q = await fetch(roads.base + 'ride-places.json'); if (!q.ok) throw new Error('ride-places.json ' + q.status);
    const r = new MumbaiRides(roads, opts); r.places = (await q.json()).map(place); return r;
  }
  constructor(roads, opts) {
    this.roads = roads; this.city = opts.city; this.areas = (opts.areas || []).filter(a => a[1] !== 'city' && a[1] !== 'island'); this.go = opts.go || (() => {}); this.listen = [];
    this.group = new THREE.Group(); this.seat = new THREE.Group(); this.vehicle = null;
    this.stats = fresh(); try { const o = JSON.parse(localStorage.getItem(KEY)); if (o && Array.isArray(o.goals)) this.stats = { ...fresh(), ...o }; } catch { /* no saved game */ }
    /** off, wait, offer, pickup, board, drop, done */
    this.phase = this.stats.online ? 'wait' : 'off'; this.ride = null; this.bill = null; this.next = 5; this.me = { x: 0, y: 0, z: 0, h: 0, v: 0 }; this.walkers = []; this.calm = 0; this.trouble = '';
    this._marker();
  }
  /** Food places are only loaded once a two-wheeler needs them. */
  /** Every restaurant, cafe and bakery, fetched once when first needed. */
  foodPlaces() { return this.kitchens ??= fetch(this.roads.base + 'food-places.json').then(q => { if (!q.ok) throw new Error('food-places.json ' + q.status); return q.json(); }).then(l => l.map(place)).catch(e => { this.kitchens = null; throw e; }); }
  /** vehicle: from createVehicle(). It decides what work there is. Not possible during a job. */
  setVehicle(vehicle) {
    if (this.active) return false; this.vehicle = vehicle; this.seat.position.set(...(vehicle.pillion ? [0, 0, 0] : [-.15, .5, .5])); this.ride = this.bill = null; this.next = 4; this._to(this.stats.online ? 'wait' : 'off'); return true;
  }
  /** The services the player takes requests for now. */
  get services() { const w = this.vehicle?.spec.work || ['auto'], on = w.filter(k => this.stats.duty[k] !== false); return on.length ? on : w; }
  /** Take or refuse one kind of work on a two-wheeler. One of them always stays on. */
  setDuty(kind, on) {
    const d = this.stats.duty = { ...this.stats.duty, [kind]: on }; if (!d.bike && !d.food) d[kind === 'food' ? 'bike' : 'food'] = true; this._save();
    if (this.phase === 'offer' && !this.services.includes(this.ride.service)) this.decline(); else this._say('phase');
  }
  /** f(event, this) runs on: offer, accept, board, ride, bump, paid, goal, cancel and phase (any other change). */
  on(f) { this.listen.push(f); }
  _say(ev) { for (const f of this.listen) f(ev, this); }
  _to(phase, ev = 'phase') { this.phase = phase; this._say(ev); }
  _save() { try { localStorage.setItem(KEY, JSON.stringify(this.stats)); } catch { /* storage is off: the game still works */ } }
  /** True from accepting a request until the passenger has paid. */
  get active() { return this.phase === 'pickup' || this.phase === 'board' || this.phase === 'drop'; }
  get rating() { const s = this.stats.stars; return s.length ? s.reduce((a, b) => a + b, 0) / s.length : 5; }
  /** Where to drive now, or null. */
  get target() { return this.phase === 'pickup' || this.phase === 'board' ? this.ride.from : this.phase === 'drop' ? this.ride.to : null; }
  /** Seconds left for the pickup or a timed ride, or null. */
  get clock() { const r = this.ride; return this.phase === 'pickup' ? r.patience - r.t : this.phase === 'drop' && r.limit ? r.limit - r.t : null; }

  // ---------------------------------------------------------------- what the player does
  setOnline(on) { this.stats.online = on; this._save(); if (this.active) return; this.ride = this.bill = null; this.next = 3; this._to(on ? 'wait' : 'off'); }
  accept() {
    if (this.phase !== 'offer') return; const r = this.ride; r.t = 0; r.patience = Math.round(r.reach.time * 3 + 100); this._aim(r.reach, r.from); this._to('pickup', 'accept'); r.reach = null;
  }
  decline() { if (this.phase !== 'offer') return; this.ride = null; this.next = rnd(4, 8); this._to('wait'); }
  /** The driver gives up on a ride. That counts as a 2 star rating. */
  cancel() { if (!this.active) return; this._stars(2); this.stats.streak = 0; this._save(); this._end(this.ride.service === 'food' ? 'You cancelled the order' : 'You cancelled the ride'); }
  /** Close the bill and look for the next passenger. */
  dismiss() { if (this.phase !== 'done') return; this.bill = null; this.next = rnd(3, 7); this._to(this.stats.online ? 'wait' : 'off'); }
  _end(why) { this.notice = why; this.noticeFor = 7; this.ride = null; this._clear(); this.go(null, null); this.next = rnd(6, 10); this._to(this.stats.online ? 'wait' : 'off', 'cancel'); }
  _stars(n) { this.stats.stars.push(n); if (this.stats.stars.length > 50) this.stats.stars.shift(); }
  _aim(route, spot) { spot.side = route.edges[route.edges.length - 1].dir; this.beam.visible = this.ring.visible = false; this.placed = false; this.routed = true; this.go(route, spot); }
  /** Work out the way to the current target again, for example after a wrong turn. */
  async reroute() {
    const spot = this.target; if (!spot || this.phase === 'board' || this.finding) return false; this.finding = true;
    try { const r = await this._route(this._here(), spot); if (r && this.target === spot) { this._aim(r, spot); return true; } return false; } finally { this.finding = false; }
  }

  // ---------------------------------------------------------------- finding passengers
  _here() {
    const m = this.me, ok = e => e.flags & FLAG.main && !(e.flags & FLAG.private), n = this.roads.nearest(m.x, m.z, m.y, { range: 60, filter: ok }) || this.roads.nearest(m.x, m.z, m.y, { range: 400, filter: ok });
    return n && { edge: n.edge.id, s: n.s, dir: -(Math.sin(m.h) * n.dirX + Math.cos(m.h) * n.dirZ) < 0 ? -1 : 1 };
  }
  async _route(a, b) { if (!a) return null; const r = await this.roads.route(a, { edge: b.edge, s: b.s }); if (r) r.goal = b.s; return r; }
  area(x, z) { let n = '', d = Infinity; for (const a of this.areas) { const q = (a[2] - x) ** 2 + (a[3] - z) ** 2; if (q < d) { d = q; n = a[0]; } } return n; }
  _kerb(reach, lo) {                                                         // someone waiting along any named street that is loaded and can be reached
    const ok = []; for (const [id, m] of reach) {
      const e = this.roads.edges.get(id); if (!e || m < lo || !e.name || e.raised || e.length < 30 || e.cls < 2 || e.cls > 6 || !(e.flags & FLAG.main) || e.flags & (FLAG.private | FLAG.bridge | FLAG.tunnel | FLAG.link | FLAG.roundabout)) continue; ok.push(e);
    }
    if (!ok.length) return null; const e = pick(ok), s = rnd(12, e.length - 12), p = this.roads.pointAt(e, s); return { name: e.name.split(';')[0], kind: 'street', area: this.area(p.x, p.z), edge: e.id, s, x: p.x, z: p.z };
  }
  _place(x, z, lo, hi, not) {
    const by = {}; for (const p of this.places) { const d = Math.hypot(p.x - x, p.z - z); if (d >= lo && d <= hi && p.name !== not) (by[p.kind] ??= []).push(p); }
    const k = Object.keys(by); if (!k.length) return null; let t = Math.random() * k.reduce((a, n) => a + WANT[n], 0); for (const n of k) if ((t -= WANT[n]) <= 0) return { ...pick(by[n]) }; return { ...pick(by[k[0]]) };
  }
  async _find() {
    const { x, z } = this.me, here = this._here(); if (!here) return null; const service = pick(this.services), food = service === 'food', S = this.stats, first = (food ? S.orders : service === 'bike' ? S.bikeRides : S.rides) === 0, lo = 150, spots = food ? await this.foodPlaces() : this.places; let near, ways;
    for (const far of [900, 1800, 3500, 7000, 15000]) {                           // ahead of the player by road, so nobody asks for a ride on the wrong side of a long divider
      ways = await this.roads.reach(here, far); near = spots.filter(p => ways.get(p.edge) >= lo); if (near.length > 2 || (!food && this._kerb(ways, lo))) break;
    }
    for (let i = 0; i < 6; i++) {
      const spot = near.length && (food || Math.random() < .45) ? { ...pick(near) } : null, from = spot || (!food && this._kerb(ways, lo)) || (near.length ? { ...pick(near) } : null); if (!from) return null;
      const far = first ? 2200 : Math.random() < .7 || food ? 4000 : 8500, home = food && Math.random() < .8 ? this._kerb(await this.roads.reach({ edge: from.edge, s: from.s }, first ? 2000 : 3500), 600) : null, to = home || this._place(from.x, from.z, first ? 800 : 1200, far, from.name) || this._place(from.x, from.z, 1200, 30000, from.name); if (!to) return null;
      const reach = await this._route(here, from); if (!reach) continue;
      await new Promise(r => setTimeout(r, 30));                             // one search per frame keeps the game moving
      const trip = await this._route({ edge: from.edge, s: from.s }, to); if (!trip || trip.length < 500 || trip.length > 3 * Math.hypot(from.x - to.x, from.z - to.z) + 1500) continue;
      const jobs = food ? FOOD_JOBS : JOBS.filter(j => !j.on || j.on.includes(to.kind)), job = !first && Math.random() < (food ? .65 : .5) ? pick(jobs) : null, par = Math.round(trip.time * 1.35 + 30);
      return { service, item: food ? pick(DISH[from.kind] || DISH.meal) : '', careful: !!job?.careful, who: { name: pick(NAMES), stars: rnd(4.2, 5).toFixed(1), look: Math.random() }, from, to, reach, metres: trip.length, away: reach.length, fare: SERVICES[service].pay(trip.length), par, limit: job?.limit ? Math.round(par * job.limit) : 0,
        bonus: job?.bonus || 0, job: job?.id || '', tag: job?.tag || '', say: job?.say || pick(food ? DOOR : service === 'bike' ? BIKE_LINES : LINES), t: 0, bumps: 0 };
    }
    return null;
  }

  // ---------------------------------------------------------------- every frame
  /** player: {x, y, z, h, v}. bumped: true in a frame where the player hit a vehicle or a wall. */
  update(dt, player, bumped = false) {
    const m = this.me, r = this.ride, was = this.phase; m.x = player.x; m.y = player.y; m.z = player.z; m.h = player.h; m.v = player.v; this.time = (this.time || 0) + dt; this.calm -= dt; if (this.noticeFor > 0 && (this.noticeFor -= dt) <= 0) this.notice = '';
    if (was === 'wait') {
      if ((this.next -= dt) <= 0 && !this.finding) {
        this.finding = true; this._find().then(o => { this.trouble = ''; if (this.phase !== 'wait') return; if (!o || !this.services.includes(o.service)) { this.next = 6; return; } this.ride = o; o.answer = OFFER; this._to('offer', 'offer'); })
          .catch(e => { console.error(e); this.trouble = 'No network. Trying again.'; this.next = 12; this._say('phase'); }).finally(() => { this.finding = false; });
      }
    } else if (was === 'offer') { if ((r.answer -= dt) <= 0) { this.notice = 'Request missed'; this.noticeFor = 4; this.decline(); } }
    else if (was === 'pickup') {
      r.t += dt; if (r.t > r.patience) this._end(r.service === 'food' ? 'The order went to another rider' : r.who.name + ' got tired of waiting'); else if (this._arrived(r.from)) { if (this.who) this.who.goal = { x: this.me.x, z: this.me.z }; this._to('board', 'board'); }
    } else if (was === 'board') {
      const w = this.who; if (!w) this._to('pickup'); else if (Math.hypot(w.x - m.x, w.z - m.z) > REACH + 6) { w.goal = null; this._to('pickup'); }
      else if (w.goal) { const c = Math.cos(m.h), s = Math.sin(m.h); const k = this._step; w.goal.x = m.x - c * k; w.goal.z = m.z + s * k; if (Math.hypot(w.x - w.goal.x, w.z - w.goal.z) < .35 && Math.abs(m.v) < 1.5) this._loaded(r); }
    } else if (was === 'drop') {
      r.t += dt; if (bumped && Math.abs(m.v) > 2.5 && this.calm <= 0) { r.bumps++; this.calm = 2.5; this._say('bump'); }
      if (this._arrived(r.to)) this._pay(r);
    }
    if (this.active && !this.routed && !this.finding && this.phase !== 'board' && (this.retry = (this.retry || 0) - dt) <= 0) { this.retry = 4; this.reroute().then(ok => { if (ok) this.trouble = ''; }).catch(() => { this.trouble = 'No network. Trying again.'; }); }
    this._figures(dt);
  }
  _arrived(p) { const d = Math.hypot(p.x - this.me.x, p.z - this.me.z); this.close = d < REACH; return this.close && this.placed && Math.abs(this.me.y - this.kerbY) < 3 && Math.abs(this.me.v) < .8; }
  get _step() { return this.vehicle?.spec.step ?? 1.15; }
  _loaded(r) {                                                               // the passenger got on, or the food is in the box
    const w = this.who; this.who = null;
    if (r.service === 'food') { w.arms[0].remove(w.bag); dispose(w.bag); w.bag = null; w.goal = { x: this.stand.x, z: this.stand.z }; w.bye = 6; this.walkers.push(w); } else { this.group.remove(w.obj); dispose(w.obj); this._seat(r); }
    r.t = 0; this.calm = 1; this.beam.visible = this.ring.visible = false; this.phase = 'drop'; this._say('ride'); this.placed = this.routed = false; this.retry = 0; this.go(null, r.to);
  }
  _pay(r) {
    const S = this.stats, over = r.t / r.par, inTime = !r.limit || r.t <= r.limit, kept = r.careful ? r.bumps === 0 : inTime, food = r.service === 'food';
    const stars = Math.max(1, 5 - Math.min(2.5, r.bumps * .5) - (over > 2 ? 1.5 : over > 1.6 ? 1 : over > 1.25 ? .5 : 0) - (inTime ? 0 : .5)), tip = stars >= 4.75 ? Math.max(5, Math.round(r.fare * .04) * 5) : stars >= 4 ? Math.max(5, Math.round(r.fare * .02) * 5) : 0, bonus = kept ? r.bonus : 0;
    S.fares += r.fare; if (food) { S.orders++; if (!r.bumps) S.neat++; if (r.limit && inTime) S.hot++; } else { S.rides++; if (r.service === 'bike') S.bikeRides++; if (!r.bumps) S.smooth++; if (r.to.kind === 'station') S.stations++; if (r.limit && inTime) S.onTime++; if (r.metres >= 5000) S.long++; if (!S.areas.includes(r.to.area)) S.areas.push(r.to.area); }
    S.streak = stars === 5 ? S.streak + 1 : 0; S.bestStreak = Math.max(S.bestStreak, S.streak); this._stars(stars);
    const goals = GOALS.filter(g => !S.goals.includes(g.id) && g.at(S) >= g.need); for (const g of goals) S.goals.push(g.id); const extra = goals.reduce((a, g) => a + g.reward, 0), total = r.fare + tip + bonus;
    S.money += total + extra; S.log.unshift({ service: r.service, who: r.who.name, from: r.from.name, to: r.to.name, km: +(r.metres / 1000).toFixed(1), got: total, stars }); S.log.length = Math.min(S.log.length, 20); this._save();
    this.bill = { service: r.service, who: r.who.name, to: r.to.name, fare: r.fare, tip, bonus, tag: r.tag, missed: r.bonus > 0 && !kept, stars, bumps: r.bumps, late: over > 1.25 || !inTime, goals, total: total + extra };
    if (this.rider) { this.seat.remove(this.rider.obj); dispose(this.rider.obj); this.rider = null; }
    const m = this.me, c = Math.cos(m.h), s = Math.sin(m.h), w = food && this.who || figure(r.who.look), k = this.stand, away = food ? .5 : .15; if (food) { giveBag(w); this.who = null; } else { w.x = m.x - c * this._step; w.z = m.z + s * this._step; w.y = m.y; }
    w.goal = { x: k.x + (k.x - r.to.x) * away, z: k.z + (k.z - r.to.z) * away }; w.y1 = k.y; w.bye = 6; this.group.add(w.obj); this.walkers.push(w);
    this.ride = null; this.beam.visible = this.ring.visible = false; this.go(null, null); this._to('done', 'paid'); if (goals.length) this._say('goal');
  }

  // ---------------------------------------------------------------- picking up where a reload left off
  /** Plain data of the ride in progress, or null. */
  save() { return this.active ? { phase: this.phase === 'board' ? 'pickup' : this.phase, ride: { ...this.ride, reach: null } } : null; }
  restore(o) {
    if (!o?.ride || !o.ride.from || !o.ride.to || !(this.vehicle?.spec.work || ['auto']).includes(o.ride.service)) return; this.ride = o.ride; this.phase = o.phase;
    if (o.phase === 'drop') this._seat(o.ride); this.routed = false; this._say('phase');
  }
  _seat(r) {
    if (r.service === 'bike') { this.rider = seated(this.vehicle.pillion, { seed: r.who.look, helmet: 0xffc814 }); this.seat.add(this.rider.obj); return; }
    const f = this.rider = figure(r.who.look); f.obj.scale.setScalar(.86); f.legs.forEach(l => { l.rotation.x = 1.45; }); f.arms.forEach(a => { a.rotation.x = .5; }); if (f.skirt) f.skirt.scale.y = .45; this.seat.add(f.obj);
  }

  // ---------------------------------------------------------------- figures and markers
  _marker() {
    const c = document.createElement('canvas'); c.width = 1; c.height = 64; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 64); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,.75)'); x.fillStyle = g; x.fillRect(0, 0, 1, 64);
    const o = { transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide };
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 60, 20, 1, true).translate(0, 30, 0), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), ...o }));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(2.1, 2.6, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ opacity: .9, ...o })); this.beam.visible = this.ring.visible = false; this.beam.renderOrder = this.ring.renderOrder = 3; this.group.add(this.beam, this.ring);
  }
  _clear() { this.beam.visible = this.ring.visible = false; if (this.who) { this.who.goal = null; this.who.bye = 0; this.walkers.push(this.who); this.who = null; } if (this.rider) { this.seat.remove(this.rider.obj); dispose(this.rider.obj); this.rider = null; } }
  _set(spot) {                                                               // the road at the stop has been loaded: put the marker and the passenger there
    const e = this.roads.edges.get(spot.edge); if (!e) return; const side = spot.side || 1, p = this.roads.pointAt(e, spot.s, this.roads.laneOffset(e, side, 0)), q = this.roads.pointAt(e, spot.s, side * (e.width / 2 + 1)), hit = this.city?.collide(q.x, q.z, .3, q.y);
    this.stand = hit && Math.hypot(hit.x - q.x, hit.z - q.z) < 1.2 ? { x: hit.x, y: q.y, z: hit.z } : { x: q.x, y: q.y, z: q.z }; this.kerbY = p.y; this.placed = true; spot.x = p.x; spot.z = p.z;
    const col = this.phase === 'drop' ? 0xff5a36 : 0xffc814; this.beam.material.color.set(col); this.ring.material.color.set(col); this.beam.position.set(p.x, p.y, p.z); this.ring.position.set(p.x, p.y + .08, p.z); this.beam.visible = this.ring.visible = true;
    const food = this.ride.service === 'food'; if (this.phase !== 'drop' || food) { if (!this.who) { this.who = figure(food && this.phase !== 'drop' ? 1 - this.ride.who.look : this.ride.who.look); if (food && this.phase !== 'drop') giveBag(this.who); this.group.add(this.who.obj); } Object.assign(this.who, { x: this.stand.x, y: this.stand.y, z: this.stand.z, goal: null }); }
  }
  _figures(dt) {
    const t = this.time, spot = this.target; if (spot && !this.placed && Math.hypot(spot.x - this.me.x, spot.z - this.me.z) < 1500) this._set(spot);
    if (this.ring.visible) { const k = 1 + .08 * Math.sin(t * 4); this.ring.scale.set(k, 1, k); this.beam.material.opacity = Math.min(1, Math.max(.12, (Math.hypot(this.beam.position.x - this.me.x, this.beam.position.z - this.me.z) - 6) / 45)); }
    if (this.who) this._pose(this.who, dt);
    this.walkers = this.walkers.filter(w => { w.bye -= dt; if (w.bye <= 0) { this.group.remove(w.obj); dispose(w.obj); return false; } this._pose(w, dt); return true; });
  }
  _pose(w, dt) {
    const t = this.time; let go = false, dx = this.me.x - w.x, dz = this.me.z - w.z;
    if (w.goal) { dx = w.goal.x - w.x; dz = w.goal.z - w.z; const d = Math.hypot(dx, dz), v = Math.min(d, 2.6 * dt); if (d > .1) { w.x += dx / d * v; w.z += dz / d * v; go = true; } if (w.y1 !== undefined) w.y += (w.y1 - w.y) * Math.min(1, dt * 2); }
    if (dx || dz) w.obj.rotation.y = Math.atan2(-dx, -dz); w.obj.position.set(w.x, w.y + (go ? Math.abs(Math.sin(t * 9)) * .04 : 0), w.z);
    w.legs[0].rotation.x = go ? Math.sin(t * 9) * .55 : 0; w.legs[1].rotation.x = -w.legs[0].rotation.x; w.arms[0].rotation.set(go && !w.bag ? -w.legs[0].rotation.x : 0, 0, -.08);
    if (go || w.bye) w.arms[1].rotation.set(w.legs[0].rotation.x, 0, .08); else w.arms[1].rotation.set(0, 0, 2.6 + Math.sin(t * 7) * .3);       // hailing the driver
  }
}
