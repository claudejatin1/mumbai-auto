// YouTube on the driver's phone: live channels, new videos and any pasted link, played by YouTube's own embedded player.
// YouTube asks that its player is at least 200 by 200 pixels and that nothing covers it. Keep that when changing the layout.

/** What the app offers. id is a YouTube channel id. live: its live streams, the one on air first, otherwise its newest uploads. */
export const CHANNELS = [
  { name: 'ABP Majha', note: 'Marathi news', id: 'UCH7nv1A9xIrAifZJNvt7cgA', live: true },
  { name: 'Aaj Tak', note: 'Hindi news', id: 'UCt4t-jeY85JegMlZ-E5UWtA', live: true },
  { name: 'NDTV', note: 'English news', id: 'UCZFMm1mMw0F81Z37aaEzTUA', live: true },
  { name: 'Lofi Girl', note: 'Calm music, day and night', id: 'UCSJ4gkVC6NrvII8umztf0Ow', live: true },
  { name: 'T-Series', note: 'Hindi film songs', id: 'UCq-Fj5jknLsUf-MWSy4_brA', live: false },
];

// Every channel has hidden playlists named after its id: UU for uploads, UULV for live streams. YouTube does not document UULV, but its old embed/live_stream?channel= address no longer plays.
const newest = (id, live) => (live ? 'UULV' : 'UU') + id.slice(2);

const CSS = `
#phone .ytb{padding:0 8px}#phone .ytb svg{display:block;width:30px;height:22px}#phone .ytb[aria-pressed=true]{background:#15140f;color:#fff8e2}
#phone .pick .on{float:right;background:#ff5a36;border-radius:6px;padding:1px 7px;font-size:13px;line-height:1.4}
#phone form{display:flex;gap:6px}#phone form input{flex:1;background:#fff;color:#15140f;border:2px solid #15140f;padding:0 10px;min-height:44px;font-size:16px;user-select:text;-webkit-user-select:text}
#phone .yta{display:flex;align-items:center;min-height:44px;color:#15140f;font-weight:700}
#phone .yt{flex:none;display:grid;margin-top:7px;border-radius:14px;overflow:hidden;background:#15140f;color:#fff8e2}#phone .yt[hidden]{display:none}
#phone .vid{background:#000;aspect-ratio:16/9;min-height:200px;width:100%}#phone .vid iframe{display:block;width:100%;height:100%;border:0}
#phone .yt .what{display:flex;align-items:center;gap:4px;padding-left:8px}#phone .yt .what span{flex:1;font-size:14px;line-height:1.2;max-height:2.4em;overflow:hidden;overflow-wrap:anywhere}#phone .yt a{color:#ffc814}
#phone .yt button{padding:0 10px;font-size:15px}
#phone.vids.ask header{display:none}
.touch #phone .big-v{display:none}
@media(min-width:900px) and (min-height:620px){body:not(.touch) #phone.vids.wide{width:494px}}
@media(max-width:899px),(max-height:619px){#phone .big-v{display:none}}
@media(max-height:460px){
#phone.vids .yt{position:fixed;left:calc(300px + var(--sl,0px));top:calc(12px + var(--st,0px));margin:0;width:min(300px,calc(100vw - 416px - var(--sl,0px) - var(--sr,0px)));min-width:200px}
#phone.vids .vid{aspect-ratio:auto;height:200px}
body.touch #phone.vids.ask{width:280px}#phone.vids.ask .stops{grid-template-columns:1fr}
body.touch #phone.vids.full{width:320px}#phone.vids.full .yt{left:calc(340px + var(--sl,0px));width:min(300px,calc(100vw - 456px - var(--sl,0px) - var(--sr,0px)))}
body:has(#phone.vids) #sign{display:none}
}
@media(max-height:345px){
body.touch:has(#phone.vids) #mini{display:none}
body.touch:has(#phone.vids) #acts{right:calc(12px + var(--sr));width:104px;grid-template-columns:1fr}
}
`;
const el = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; e.append(...k.filter(x => x || x === 0)); return e; };
const button = (text, f, c) => { const b = el('button', c, text); b.type = 'button'; b.onclick = () => { b.blur(); f(); }; return b; };
const LOGO = '<svg viewBox="0 0 30 22" aria-hidden="true"><rect x="1" y="1" width="28" height="20" rx="6" fill="currentColor"/><path d="M12 6.5v9l8-4.5z" fill="var(--cut,#ffc814)"/></svg>';

/** Reads a YouTube link. Returns {video}, {list}, {video, list} or null. A channel link gives its live streams. */
export function readLink(text) {
  text = text.trim(); const ID = /^[\w-]{11}$/; if (ID.test(text)) return { video: text };
  let u; try { u = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, ''), part = u.pathname.split('/').filter(Boolean); let video, list = u.searchParams.get('list');
  if (host === 'youtu.be') video = part[0]; else if (host === 'youtube.com' || host === 'youtube-nocookie.com') { if (part[0] === 'watch') video = u.searchParams.get('v'); else if (['live', 'shorts', 'embed', 'v'].includes(part[0])) video = part[1]; else if (part[0] === 'channel' && /^UC[\w-]{22}$/.test(part[1] || '')) return { list: newest(part[1], true) }; } else return null;
  if (!ID.test(video || '')) video = null; if (!/^[\w-]{10,64}$/.test(list || '')) list = null;
  return video || list ? { ...(video && { video }), ...(list && { list }) } : null;
}

let api = null;                                                                    // YouTube's script. It tells us about errors and titles; videos play without it.
const loadApi = () => api ??= new Promise((ok, no) => { if (window.YT?.Player) return ok(window.YT); const before = window.onYouTubeIframeAPIReady; window.onYouTubeIframeAPIReady = () => { before?.(); ok(window.YT); }; const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = () => { api = null; s.remove(); no(new Error('YouTube did not load')); }; document.head.append(s); });

export class YouTubeApp {
  /** root: the phone. onPlay: called when a video starts from the app's screen. */
  constructor(root, onPlay) {
    document.head.append(el('style', '', CSS)); this.root = root; this.onPlay = onPlay; this.player = null; this.over = false; this.paused = false;
    this.box = el('div', 'yt'); this.box.hidden = true; root.append(this.box); this.screen = this._screen();
    this.box.addEventListener('pointerenter', () => { this.over = true; }); this.box.addEventListener('pointerleave', () => { this.over = false; });
    // A click on the player takes the keyboard with it, and the driving keys would go dead. Someone who tabbed into the player keeps it.
    addEventListener('blur', () => setTimeout(() => { if (this.over && this.frame && document.activeElement === this.frame) { this.frame.blur(); window.focus(); } }, 300));
    new MutationObserver(() => this._cover(document.body.classList.contains('mapped'))).observe(document.body, { attributeFilter: ['class'] });
  }
  /** The button that opens the app. */
  icon(open, on) { const b = button('', open, 'ytb'); b.innerHTML = LOGO; b.setAttribute('aria-label', 'YouTube'); b.setAttribute('aria-pressed', on); if (on) b.style.setProperty('--cut', '#15140f'); return b; }

  _screen() {
    const row = c => { const b = el('button', 'pick', el('b', '', c.live && el('span', 'on', 'Live'), c.name), el('small', '', c.note + (c.live ? '' : ', newest first'))); b.type = 'button'; b.onclick = () => { b.blur(); this.play({ list: newest(c.id, c.live) }, c.name); }; return b; };
    const input = el('input'), said = el('p'), form = el('form', '', input, el('button', '', 'Play')); input.placeholder = 'Paste a YouTube link'; input.setAttribute('aria-label', 'YouTube link'); input.autocomplete = 'off'; input.inputMode = 'url'; said.setAttribute('role', 'status'); said.hidden = true;
    form.onsubmit = e => { e.preventDefault(); const v = readLink(input.value); said.hidden = !!v; if (!v) { said.textContent = 'That is not a link to a video or a playlist. In YouTube, tap Share, then Copy link.'; return; } input.value = ''; input.blur(); this.play(v, 'YouTube'); };
    input.addEventListener('paste', () => setTimeout(() => { if (readLink(input.value)) form.requestSubmit(); }));
    const find = el('a', 'yta', 'Search on YouTube'); find.href = 'https://www.youtube.com/'; find.target = '_blank'; find.rel = 'noopener';
    return el('div', 'in', ...CHANNELS.map(row), form, said, find);
  }

  /** True while a video can be heard. Before YouTube's script has loaded, a video that is on the screen counts. */
  get playing() { const s = this.player?.getPlayerState?.(); return !!this.frame && (s === undefined || s === 1 || s === 3); }
  /** what: {video}, {list} or {video, list}. */
  play(what, name) {
    this.stop(); const q = new URLSearchParams({ autoplay: 1, playsinline: 1, rel: 0, enablejsapi: 1, origin: location.origin }); if (what.list) q.set('list', what.list);
    const f = this.frame = el('iframe'); f.title = 'YouTube player'; f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; f.allowFullscreen = true; f.referrerPolicy = 'strict-origin-when-cross-origin';   // YouTube refuses to play without a referrer
    f.src = 'https://www.youtube.com/embed/' + (what.video || 'videoseries') + '?' + q;
    const link = 'https://www.youtube.com/' + (what.video ? 'watch?v=' + what.video : 'playlist?list=' + what.list);
    this.label = el('span', '', name); const big = button(this.root.classList.contains('wide') ? 'Smaller' : 'Bigger', () => { big.textContent = this.root.classList.toggle('wide') ? 'Smaller' : 'Bigger'; }, 'big-v');
    this.box.replaceChildren(el('div', 'vid', f), el('div', 'what', this.label, big, button('Stop', () => this.stop()))); this.box.hidden = false; this.root.classList.add('vids'); this.onPlay?.();
    loadApi().then(YT => {
      if (this.frame !== f) return;
      const title = e => { const t = e.target.getVideoData?.()?.title; if (t && this.frame === f) this.label.textContent = t; };
      this.player = new YT.Player(f, { events: { onReady: title, onStateChange: title, onError: () => { if (this.frame !== f) return; const a = el('a', '', 'Open on YouTube'); a.href = link; a.target = '_blank'; a.rel = 'noopener'; this.label.replaceChildren('Cannot play here. ', a); } } });
    }).catch(() => { if (this.frame === f) this.label.textContent = 'YouTube did not load. Check your connection.'; });
  }
  stop() { try { this.player?.destroy(); } catch { /* already gone */ } this.player = this.frame = null; this.over = this.paused = false; this.box.replaceChildren(); this.box.hidden = true; this.root.classList.remove('vids'); }
  /** The full map hides the player, so the video waits until the map closes. */
  _cover(on) { const p = this.player; if (!p?.getPlayerState) return; if (on && [1, 3].includes(p.getPlayerState())) { p.pauseVideo(); this.paused = true; } else if (!on && this.paused) { this.paused = false; p.playVideo(); } }
}
