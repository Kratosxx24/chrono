(() => {
'use strict';

/* ───────────── Helpers ───────────── */
const $ = (q, r = document) => r.querySelector(q);
const $$ = (q, r = document) => [...r.querySelectorAll(q)];
const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.append(e); return e; };
const pad = (n, w = 2) => String(Math.floor(n)).padStart(w, '0');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const store = {
  get(k, d) { try { const v = localStorage.getItem('chrono:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('chrono:' + k, JSON.stringify(v)); } catch {} },
};

/* ───────────── Config ───────────── */
const FACES = ['halo', 'flip', 'segment', 'nixie', 'analog', 'roll'];
const FACE_NAMES = { halo: 'Halo', flip: 'Flip', segment: 'Segment', nixie: 'Nixie', analog: 'Analog', roll: 'Roll' };
const THEMES = [
  ['aurora', 'Aurora', '#6c4dff', '#00c2b8'], ['ember', 'Ember', '#ff3d1f', '#ffc34d'],
  ['glacier', 'Glacier', '#1f6fff', '#b9f3ff'], ['verdant', 'Verdant', '#00b36b', '#d4ff5c'],
  ['mono', 'Mono', '#1a1a1a', '#bdbdbd'], ['paper', 'Paper', '#6b7248', '#e9e3d4'],
];
const CITIES = [
  ['Los Angeles', 'America/Los_Angeles'], ['Chicago', 'America/Chicago'], ['New York', 'America/New_York'],
  ['São Paulo', 'America/Sao_Paulo'], ['London', 'Europe/London'], ['Paris', 'Europe/Paris'],
  ['Dubai', 'Asia/Dubai'], ['Mumbai', 'Asia/Kolkata'], ['Singapore', 'Asia/Singapore'],
  ['Tokyo', 'Asia/Tokyo'], ['Sydney', 'Australia/Sydney'], ['Honolulu', 'Pacific/Honolulu'],
];
const PRESETS = [60, 180, 300, 600, 900, 1500, 1800, 2700, 3600];

const PREF_DEFAULTS = {
  mode: 'timer', theme: 'aurora', birth: '2005-09-24', lifespan: 80,
  h24: false, seconds: true, dir: 'down', sound: true, notify: false, volume: .7, chime: 'bell',
  cities: ['America/New_York', 'Europe/London', 'Asia/Tokyo', 'Australia/Sydney'],
};
const FACE_DEFAULTS = { timer: 'halo', stopwatch: 'roll', clock: 'flip', life: 'roll' };
// Saved data can come from an older version or be damaged, so anything unusable falls back to its default.
function cleanPrefs(saved) {
  const p = Object.assign({}, PREF_DEFAULTS, saved), faces = p.faces || {};
  p.faces = {};
  for (const m in FACE_DEFAULTS) p.faces[m] = FACES.includes(faces[m]) ? faces[m] : FACE_DEFAULTS[m];
  if (!(p.mode in FACE_DEFAULTS)) p.mode = PREF_DEFAULTS.mode;
  if (!THEMES.some(t => t[0] === p.theme)) p.theme = PREF_DEFAULTS.theme;
  if (!/^\d{4}-\d\d-\d\d$/.test(p.birth)) p.birth = PREF_DEFAULTS.birth;
  if (!(p.lifespan >= 1 && p.lifespan <= 130)) p.lifespan = PREF_DEFAULTS.lifespan;
  if (!Array.isArray(p.cities)) p.cities = PREF_DEFAULTS.cities;
  return p;
}
const prefs = cleanPrefs(store.get('prefs', {}));
const savePrefs = () => store.set('prefs', prefs);

// `duration` is the length the user set; `total` is the current run, including any added minutes.
const T = Object.assign({ duration: 300000, total: 0, state: 'idle', endAt: 0, remaining: 0, doneAt: 0 }, store.get('timer', {}));
if (!T.total) T.total = T.duration;
const W = Object.assign({ state: 'idle', startAt: 0, acc: 0, laps: [] }, store.get('sw', {}));
const saveT = () => store.set('timer', T);
const saveW = () => store.set('sw', W);

/* ───────────── Formatting ───────────── */
function fmt(ms, withCs) {
  ms = Math.max(0, ms);
  const t = Math.floor(ms / 1000), hr = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
  return { main: hr > 0 ? `${hr}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`, frac: withCs ? pad(ms % 1000 / 10) : '' };
}
const fmtShort = ms => { const f = fmt(ms, true); return `${f.main}.${f.frac}`; };
const clockStr = (d, secs = false) => {
  const H = d.getHours();
  const hh = prefs.h24 ? pad(H) : String(H % 12 || 12);
  return `${hh}:${pad(d.getMinutes())}${secs ? ':' + pad(d.getSeconds()) : ''}${prefs.h24 ? '' : ' ' + (H < 12 ? 'AM' : 'PM')}`;
};

/* ───────────── Model ───────────── */
const DAY = 864e5, YEAR = 365.2425 * DAY;
function life(now) {
  const [y, mo, d] = (prefs.birth || '2005-09-24').split('-').map(Number);
  const birth = new Date(y, mo - 1, d).getTime();
  const end = new Date(y + prefs.lifespan, mo - 1, d).getTime();
  // Count from real birthdays: an average year length drifts by up to a day.
  const bday = n => new Date(y + n, mo - 1, d).getTime();
  let n = Math.max(0, Math.floor((now - birth) / YEAR));
  while (n > 0 && bday(n) > now) n--;
  while (bday(n + 1) <= now) n++;
  const age = Math.max(0, n + (now - bday(n)) / (bday(n + 1) - bday(n)));
  return { birth, end, rem: end - now, span: end - birth, age, yearsLeft: prefs.lifespan - age };
}
function swElapsed(now) { return W.acc + (W.state === 'running' ? now - W.startAt : 0); }
function timerRemaining(now) {
  return T.state === 'running' ? Math.max(0, T.endAt - now) : T.state === 'paused' ? T.remaining : T.state === 'done' ? 0 : T.duration;
}

function model(now, mode = prefs.mode) {
  if (mode === 'timer') {
    const rem = timerRemaining(now), dur = (T.state === 'idle' ? T.duration : T.total) || 1;
    if (T.state === 'done') {
      const f = fmt(now - T.doneAt);
      return { mode, main: '+' + f.main, frac: '', progress: prefs.dir === 'down' ? 0 : 1, remFrac: 0, label: "Time's up", sub: 'Overtime', total: now - T.doneAt };
    }
    const shown = prefs.dir === 'down' ? Math.ceil(rem / 1000) * 1000 : Math.floor((dur - rem) / 1000) * 1000;
    const labels = { idle: prefs.dir === 'down' ? 'Ready' : 'Count up', running: prefs.dir === 'down' ? 'Remaining' : 'Elapsed', paused: 'Paused' };
    const ends = new Date(now + rem);
    return {
      mode, main: fmt(shown).main, frac: '', remFrac: rem / dur,
      progress: prefs.dir === 'down' ? rem / dur : 1 - rem / dur,
      label: labels[T.state], sub: T.state === 'running' ? 'Ends ' + clockStr(ends) : prefs.dir === 'up' ? 'Target ' + fmt(dur).main : fmt(dur).main + ' total',
    };
  }
  if (mode === 'life') {
    const L = life(now);
    const secs = Math.floor(Math.abs(L.rem) / 1000).toLocaleString('en-US');
    return {
      mode, main: (L.rem < 0 ? '+' : '') + secs, frac: pad(Math.abs(L.rem) % 1000 / 10),
      progress: clamp(L.rem / L.span, 0, 1), remFrac: clamp(L.rem / L.span, 0, 1),
      label: L.rem < 0 ? 'Bonus seconds' : `Seconds until ${prefs.lifespan}`,
      sub: `Age ${L.age.toFixed(8)} · ${(clamp(1 - L.rem / L.span, 0, 1) * 100).toFixed(4)}% lived`,
      readout: `${Math.floor(Math.abs(L.yearsLeft))}y ${Math.floor(Math.abs(L.yearsLeft) % 1 * YEAR / DAY)}d`,
    };
  }
  if (mode === 'stopwatch') {
    const ms = swElapsed(now), f = fmt(ms, true);
    const lastTotal = W.laps.length ? W.laps[W.laps.length - 1] : 0;
    return {
      mode, main: f.main, frac: f.frac, total: ms, progress: (ms % 60000) / 60000,
      label: W.state === 'idle' ? 'Stopwatch' : W.state === 'paused' ? 'Paused' : `Lap ${W.laps.length + 1}`,
      sub: W.laps.length ? fmtShort(ms - lastTotal) : '',
    };
  }
  const d = new Date(now), H = d.getHours(), M = d.getMinutes(), S = d.getSeconds(), ms = d.getMilliseconds();
  const hh = prefs.h24 ? pad(H) : String(H % 12 || 12);
  return {
    mode, main: `${hh}:${pad(M)}${prefs.seconds ? ':' + pad(S) : ''}`, frac: '',
    sfx: prefs.h24 ? '' : H < 12 ? 'AM' : 'PM', progress: (S + ms / 1000) / 60,
    blink: !prefs.seconds && ms >= 500, date: d, H, M, S, ms,
    label: d.toLocaleDateString(undefined, { weekday: 'long' }),
    sub: d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }),
  };
}

/* ───────────── Glyph rows (shared by faces) ───────────── */
// Rebuilds only when the digit/separator pattern changes, and only touches digits that changed.
function glyphRow(cls, makeDigit, setDigit, makeSep) {
  const el = h('div', cls);
  let pattern = null, nodes = [];
  return {
    el,
    set(str) {
      const pat = str.replace(/\d/g, 'd');
      let rebuilt = false;
      if (pat !== pattern) {
        el.textContent = ''; pattern = pat; rebuilt = true;
        nodes = [...str].map(c => {
          const n = /\d/.test(c) ? makeDigit() : { el: makeSep(c), sep: true };
          el.append(n.el); return n;
        });
      }
      [...str].forEach((c, i) => {
        const n = nodes[i];
        if (!n.sep && n.v !== c) { setDigit(n, c, n.v); n.v = c; }
      });
      return rebuilt;
    },
  };
}
const textSep = cls => c => h('span', cls + ' sep' + (c === ':' ? ' colon' : c === '+' ? ' plus' : ''), c);
const textDigit = () => ({ el: h('span', 'g') });
const setText = (d, v) => { d.el.textContent = v; };

/* ───────────── Faces ───────────── */
const Faces = {};

Faces.halo = root => {
  const C = 280, R = 236, CIRC = 2 * Math.PI * R;
  const wrap = h('div', 'halo');
  const svg = sv('svg', { viewBox: '0 0 560 560', class: 'halo-svg' }, wrap);
  const defs = sv('defs', {}, svg);
  const lg = sv('linearGradient', { id: 'haloGrad', x1: '0', y1: '0', x2: '1', y2: '1' }, defs);
  sv('stop', { offset: '0', style: 'stop-color:var(--accent)' }, lg);
  sv('stop', { offset: '1', style: 'stop-color:var(--accent2)' }, lg);
  const fl = sv('filter', { id: 'haloGlow', x: '-50%', y: '-50%', width: '200%', height: '200%' }, defs);
  sv('feGaussianBlur', { stdDeviation: '8', result: 'b' }, fl);
  const mg = sv('feMerge', {}, fl); sv('feMergeNode', { in: 'b' }, mg); sv('feMergeNode', { in: 'SourceGraphic' }, mg);
  const ticks = [];
  for (let i = 0; i < 60; i++) {
    const a = i / 60 * Math.PI * 2 - Math.PI / 2, major = i % 5 === 0, r1 = major ? 258 : 263, r2 = 272;
    ticks.push(sv('line', { x1: C + r1 * Math.cos(a), y1: C + r1 * Math.sin(a), x2: C + r2 * Math.cos(a), y2: C + r2 * Math.sin(a), class: 'tick' + (major ? ' major' : '') }, svg));
  }
  sv('circle', { cx: C, cy: C, r: R, fill: 'none', stroke: 'var(--track)', 'stroke-width': 10 }, svg);
  sv('circle', { cx: C, cy: C, r: R - 26, fill: 'none', stroke: 'var(--track)', 'stroke-width': 1, 'stroke-dasharray': '2 8' }, svg);
  const prog = sv('circle', { cx: C, cy: C, r: R, fill: 'none', stroke: 'url(#haloGrad)', 'stroke-width': 10, 'stroke-linecap': 'round',
    'stroke-dasharray': CIRC, transform: `rotate(-90 ${C} ${C})`, filter: 'url(#haloGlow)', class: 'prog' }, svg);
  const head = sv('circle', { r: 8, fill: 'var(--head)', filter: 'url(#haloGlow)' }, svg);

  const center = h('div', 'halo-center');
  const label = h('div', 'halo-label'), sub = h('div', 'halo-sub');
  const digits = h('div', 'halo-digits');
  const row = glyphRow('halo-main', textDigit, setText, textSep(''));
  row.el.style.display = 'flex';
  const frac = glyphRow('frac', textDigit, setText, textSep(''));
  const sfx = h('span', 'sfx');
  digits.append(row.el, frac.el, sfx);
  center.append(label, digits, sub);
  wrap.append(center);
  root.append(wrap);

  let lit = -1;
  return {
    ownCaption: true,
    update(m) {
      if (row.set(m.main) | frac.set(m.frac)) {
        const em = [...m.main].reduce((s, c) => s + (/\d/.test(c) ? .6 : c === '+' ? .55 : .3), 0) + (m.frac ? .5 : 0) + (m.sfx ? .35 : 0);
        digits.style.fontSize = Math.min(150, 390 / em) + 'px';
      }
      frac.el.style.display = m.frac ? '' : 'none';
      if (sfx.textContent !== (m.sfx || '')) sfx.textContent = m.sfx || '';
      if (label.textContent !== m.label) label.textContent = m.label;
      if (sub.textContent !== m.sub) sub.textContent = m.sub;
      const p = clamp(m.progress, 0, 1);
      prog.setAttribute('stroke-dashoffset', CIRC * (1 - p));
      prog.style.opacity = p < .002 ? 0 : 1;
      const a = p * Math.PI * 2 - Math.PI / 2;
      head.setAttribute('cx', C + R * Math.cos(a)); head.setAttribute('cy', C + R * Math.sin(a));
      head.style.opacity = p < .002 ? 0 : 1;
      const n = Math.round(p * 60);
      if (n !== lit) { lit = n; ticks.forEach((t, i) => t.classList.toggle('lit', i < n)); }
    },
  };
};

Faces.flip = root => {
  const wrap = h('div', 'flip-face');
  const row = glyphRow('flip-row', () => {
    const el = h('div', 'card', '<div class="half top"><span></span></div><div class="half bot"><span></span></div>');
    return { el, top: el.children[0].firstChild, bot: el.children[1].firstChild };
  }, (d, v, prev) => {
    if (d.flaps) { d.flaps.forEach(f => f.remove()); d.flaps = null; d.bot.textContent = prev; }
    if (prev === undefined || reduceMotion.matches || document.hidden) { d.top.textContent = d.bot.textContent = v; return; }
    d.top.textContent = v;
    const ft = h('div', 'half top flap', '<span></span>'); ft.firstChild.textContent = prev;
    const fb = h('div', 'half bot flap', '<span></span>'); fb.firstChild.textContent = v;
    d.el.append(ft, fb); d.flaps = [ft, fb];
    fb.addEventListener('animationend', () => { d.bot.textContent = v; ft.remove(); fb.remove(); d.flaps = null; }, { once: true });
  }, c => h('div', 'flip-sep' + (c === ':' ? ' colon' : ''), c === ':' ? '<i></i><i></i>' : `<b>${c}</b>`));
  const extra = h('div', 'flip-extra');
  const sfx = h('div', 'sfx'), frac = h('div', 'frac');
  extra.append(sfx, frac);
  wrap.append(row.el, extra);
  root.append(wrap);
  return {
    fontBase: 150,
    update(m) {
      const r = row.set(m.main);
      if (sfx.textContent !== (m.sfx || '')) sfx.textContent = m.sfx || '';
      frac.textContent = m.frac ? '.' + m.frac : '';
      return r;
    },
  };
};

const SEGS = (() => {
  const t = 10, g = 2;
  const H = (x1, x2, y) => `${x1},${y} ${x1 + t / 2},${y - t / 2} ${x2 - t / 2},${y - t / 2} ${x2},${y} ${x2 - t / 2},${y + t / 2} ${x1 + t / 2},${y + t / 2}`;
  const V = (x, y1, y2) => `${x},${y1} ${x + t / 2},${y1 + t / 2} ${x + t / 2},${y2 - t / 2} ${x},${y2} ${x - t / 2},${y2 - t / 2} ${x - t / 2},${y1 + t / 2}`;
  return { a: H(5 + g, 55 - g, 5), b: V(55, 5 + g, 50 - g), c: V(55, 50 + g, 95 - g), d: H(5 + g, 55 - g, 95), e: V(5, 50 + g, 95 - g), f: V(5, 5 + g, 50 - g), g: H(5 + g, 55 - g, 50) };
})();
const SEGMAP = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };

Faces.segment = (root, ctx) => {
  const wrap = h('div', 'seg-face');
  wrap.append(h('div', 'seg-tag', 'CHRONO · ' + ctx.mode.toUpperCase()));
  const mkDigit = () => {
    const el = sv('svg', { viewBox: '0 0 60 100', class: 'seg-digit' }), segs = {};
    for (const k in SEGS) segs[k] = sv('polygon', { points: SEGS[k], class: 'seg' }, el);
    return { el, segs };
  };
  const setDigit = (d, v) => { const on = SEGMAP[v]; for (const k in d.segs) d.segs[k].classList.toggle('on', on.includes(k)); };
  const mkSep = c => {
    const el = sv('svg', { viewBox: '0 0 20 100', class: 'seg-sepsvg' + (c === ':' ? ' colon' : '') });
    if (c === ':') { sv('rect', { x: 4, y: 26, width: 11, height: 11, class: 'seg on' }, el); sv('rect', { x: 4, y: 64, width: 11, height: 11, class: 'seg on' }, el); }
    else if (c === '.') sv('rect', { x: 4, y: 86, width: 11, height: 11, class: 'seg on' }, el);
    else if (c === ',') sv('polygon', { points: '6,84 16,84 12,104 3,104', class: 'seg on' }, el);
    else { sv('rect', { x: -6, y: 45, width: 30, height: 10, class: 'seg on' }, el); if (c === '+') sv('rect', { x: 4, y: 35, width: 10, height: 30, class: 'seg on' }, el); }
    return el;
  };
  const row = glyphRow('seg-row', mkDigit, setDigit, mkSep);
  const side = h('div', 'seg-side');
  const sfx = h('div', 'sfx');
  const frac = glyphRow('seg-row small', mkDigit, setDigit, mkSep);
  side.append(sfx, frac.el);
  wrap.append(row.el, side);
  root.append(wrap);
  return {
    update(m) {
      const r = row.set(m.main) | frac.set(m.frac);
      if (sfx.textContent !== (m.sfx || '')) sfx.textContent = m.sfx || '';
      side.style.display = m.frac || m.sfx ? '' : 'none';
      return r;
    },
  };
};

Faces.nixie = root => {
  const wrap = h('div', 'nixie-face');
  const mkTube = () => {
    const el = h('div', 'tube'), digs = {};
    for (const n of [1, 0, 2, 9, 3, 8, 4, 7, 5, 6]) { const c = h('span', 'cath', String(n)); el.append(c); digs[n] = c; }
    el.append(h('i', 'mesh'), h('i', 'shine'));
    return { el, digs };
  };
  const setTube = (d, v, prev) => { if (prev !== undefined) d.digs[prev].classList.remove('lit'); d.digs[v].classList.add('lit'); };
  const mkSep = c => h('div', 'nixie-sep' + (c === ':' ? ' colon' : ''), c === ':' ? '<i></i><i></i>' : c === '.' || c === ',' ? '<i style="margin-top:auto;margin-bottom:12px"></i>' : `<b>${c}</b>`);
  const row = glyphRow('nixie-row', mkTube, setTube, mkSep);
  const side = h('div', 'nixie-side'), sfx = h('div', 'sfx');
  const frac = glyphRow('nixie-row small', mkTube, setTube, mkSep);
  side.append(sfx, frac.el);
  wrap.append(row.el, side);
  root.append(wrap);
  return {
    update(m) {
      const r = row.set(m.main) | frac.set(m.frac);
      if (sfx.textContent !== (m.sfx || '')) sfx.textContent = m.sfx || '';
      side.style.display = m.frac || m.sfx ? '' : 'none';
      return r;
    },
  };
};

Faces.analog = (root, ctx) => {
  const C = 270, svg = sv('svg', { viewBox: '0 0 540 540', class: 'analog' });
  const defs = sv('defs', {}, svg);
  const rg = sv('linearGradient', { id: 'wedgeGrad', x1: '0', y1: '0', x2: '1', y2: '1' }, defs);
  sv('stop', { offset: '0', style: 'stop-color:var(--accent)' }, rg);
  sv('stop', { offset: '1', style: 'stop-color:var(--accent2)' }, rg);
  const sh = sv('filter', { id: 'handShadow', x: '-50%', y: '-50%', width: '200%', height: '200%' }, defs);
  sv('feDropShadow', { dx: 0, dy: 3, stdDeviation: 4, 'flood-opacity': .35 }, sh);
  sv('circle', { cx: C, cy: C, r: 258, class: 'rim' }, svg);
  const tickR = (i, n, r1, r2, cls, cx = C, cy = C) => {
    const a = i / n * Math.PI * 2 - Math.PI / 2;
    sv('line', { x1: cx + r1 * Math.cos(a), y1: cy + r1 * Math.sin(a), x2: cx + r2 * Math.cos(a), y2: cy + r2 * Math.sin(a), class: cls }, svg);
  };
  const mode = ctx.mode, wedgeMode = mode === 'timer' || mode === 'life';
  let wedge;
  if (wedgeMode) wedge = sv('path', { fill: 'url(#wedgeGrad)', opacity: .9 }, svg);
  for (let i = 0; i < 60; i++) tickR(i, 60, i % 5 ? 238 : 226, 246, 'tk' + (i % 5 ? '' : ' major'));
  if (mode === 'clock') {
    for (let i = 1; i <= 12; i++) {
      const a = i / 12 * Math.PI * 2 - Math.PI / 2;
      const t = sv('text', { x: C + 196 * Math.cos(a), y: C + 196 * Math.sin(a), class: 'num' }, svg); t.textContent = i;
    }
    sv('rect', { x: 330, y: 256, width: 70, height: 28, rx: 6, class: 'datebox' }, svg);
  }
  const lbl = sv('text', { x: C, y: mode === 'clock' ? 180 : 190, class: 'small-lbl' }, svg);
  const rbox = mode === 'clock' ? null : sv('rect', { x: C - 110, y: 350, width: 220, height: 44, rx: 22, class: 'readbox' }, svg);
  const readout = sv('text', { x: C, y: 384, class: 'readout' }, svg);
  const date = mode === 'clock' ? sv('text', { x: 365, y: 270, class: 'datetxt' }, svg) : null;
  // Chronograph subdials for stopwatch.
  const subs = [];
  if (mode === 'stopwatch') {
    for (const [cx, n, name] of [[180, 30, 'min'], [360, 10, '1 sec']]) {
      sv('circle', { cx, cy: C, r: 50, class: 'sub' }, svg);
      for (let i = 0; i < n; i++) tickR(i, n, i % 5 ? 43 : 38, 48, 'tk', cx, C);
      const t = sv('text', { x: cx, y: C + 26, class: 'small-lbl tiny' }, svg); t.textContent = name;
      const g = sv('g', {}, svg);
      sv('line', { x1: cx, y1: C + 8, x2: cx, y2: C - 42, class: 'hand acc', 'stroke-width': 3 }, g);
      sv('circle', { cx, cy: C, r: 5, class: 'cap acc' }, svg);
      subs.push({ g, cx });
    }
  }
  const hand = (len, w, tail, cls) => {
    const g = sv('g', { filter: 'url(#handShadow)' }, svg);
    sv('line', { x1: C, y1: C + tail, x2: C, y2: C - len, class: 'hand ' + cls, 'stroke-width': w }, g);
    return g;
  };
  const hh = mode === 'clock' ? hand(120, 11, 16, '') : null;
  const mh = mode === 'clock' ? hand(185, 7, 20, '') : null;
  const secH = hand(wedgeMode ? 226 : 214, wedgeMode ? 4 : 2.5, wedgeMode ? 0 : 42, 'acc');
  sv('circle', { cx: C, cy: C, r: 10, class: 'cap' }, svg);
  sv('circle', { cx: C, cy: C, r: 4.5, class: 'cap acc' }, svg);
  const box = h('div', 'analog-wrap'); box.append(svg); root.append(box);
  const rot = (g, deg, cx = C, cy = C) => g.setAttribute('transform', `rotate(${deg} ${cx} ${cy})`);

  return {
    ownCaption: mode !== 'clock',
    update(m) {
      if (lbl.textContent !== m.label) lbl.textContent = m.label;
      if (mode === 'clock') {
        const s = m.S + m.ms / 1000, mi = m.M + s / 60, hr = (m.H % 12) + mi / 60;
        rot(hh, hr * 30); rot(mh, mi * 6); rot(secH, s * 6);
        readout.textContent = '';
        const dt = m.date.toLocaleDateString(undefined, { weekday: 'short' }).toUpperCase() + ' ' + m.date.getDate();
        if (date.textContent !== dt) date.textContent = dt;
      } else if (wedgeMode) {
        const f = clamp(m.remFrac, 0, 1), a = f * Math.PI * 2, r = 222;
        const x = C + r * Math.sin(a), y = C - r * Math.cos(a);
        wedge.setAttribute('d', f >= .9999 ? `M${C},${C - r}A${r},${r} 0 1 1 ${C - .01},${C - r}Z` : f <= 0 ? '' : `M${C},${C}L${C},${C - r}A${r},${r} 0 ${f > .5 ? 1 : 0} 1 ${x},${y}Z`);
        rot(secH, f * 360);
        readout.textContent = m.readout || m.main;
      } else {
        const ms = m.total;
        rot(secH, (ms % 60000) / 60000 * 360);
        rot(subs[0].g, (ms % 1800000) / 1800000 * 360, subs[0].cx);
        rot(subs[1].g, (ms % 1000) / 1000 * 360, subs[1].cx);
        readout.textContent = m.main + '.' + m.frac;
      }
    },
  };
};

Faces.roll = root => {
  const wrap = h('div', 'roll-face');
  const mkRoll = () => {
    const el = h('div', 'roll'), strip = h('div', 'strip');
    for (let i = 0; i <= 10; i++) strip.append(h('span', '', String(i % 10)));
    el.append(strip);
    const d = { el, strip, idx: 0 };
    d.go = (i, anim) => {
      strip.style.transition = anim ? '' : 'none';
      strip.style.transform = `translateY(${-i}em)`;
      d.idx = i;
      if (!anim) void strip.offsetHeight;
    };
    strip.addEventListener('transitionend', () => { if (d.idx === 10) d.go(0, false); });
    return d;
  };
  const setRoll = (d, v, prev) => {
    const n = +v;
    if (prev === undefined || reduceMotion.matches || document.hidden) return d.go(n, false);
    const p = +prev;
    if (p === 9 && n === 0) d.go(10, true);
    else if (p === 0 && n === 9) { d.go(10, false); d.go(9, true); }
    else d.go(n, true);
  };
  const row = glyphRow('roll-row', mkRoll, setRoll, textSep(''));
  const frac = glyphRow('frac-wrap', mkRoll, (d, v) => d.go(+v, false), textSep(''));
  const sfx = h('span', 'sfx');
  row.el.append(frac.el, sfx);
  const bar = h('div', 'roll-bar', '<i></i>');
  wrap.append(row.el, bar);
  root.append(wrap);
  return {
    update(m) {
      // frac + sfx live inside row.el; re-append after a rebuild.
      const r = row.set(m.main);
      if (r) row.el.append(frac.el, sfx);
      frac.set(m.frac);
      if (sfx.textContent !== (m.sfx || '')) sfx.textContent = m.sfx || '';
      bar.firstChild.style.transform = `scaleX(${clamp(m.progress, 0, 1)})`;
      return r;
    },
  };
};

/* ───────────── Stage ───────────── */
const fitEl = $('#fit'), fitArea = $('#fitArea'), caption = $('#caption'), capLabel = $('#capLabel'), capSub = $('#capSub');
let face = null;

function mountFace() {
  fitEl.textContent = '';
  const id = prefs.faces[prefs.mode];
  face = Faces[id](fitEl, { mode: prefs.mode });
  $('#faceName').textContent = FACE_NAMES[id];
  caption.classList.toggle('hidden', !!face.ownCaption);
  fitEl.classList.remove('enter'); void fitEl.offsetWidth; fitEl.classList.add('enter');
  face.update(model(Date.now()));
  fit();
  faceEdit = prefs.mode; renderFaceGrid();
}

function fit() {
  const el = fitEl.firstElementChild; if (!el) return;
  // Faces with a fontBase size themselves in real pixels (3D flip halves go soft
  // and misalign under a CSS scale); the rest are scaled as a whole.
  const base = face && face.fontBase;
  if (base) el.style.fontSize = base + 'px';
  const w = el.offsetWidth, hgt = el.offsetHeight;
  const aw = fitArea.clientWidth * .94, ah = fitArea.clientHeight * .92;
  const k = Math.min(aw / w, ah / hgt, 2.2);
  if (base) {
    el.style.fontSize = Math.floor(base * k) + 'px';
    fitEl.style.transform = 'translate(-50%, -50%)';
  } else fitEl.style.transform = `translate(-50%, -50%) scale(${k})`;
}
new ResizeObserver(fit).observe(fitArea);

/* ───────────── Audio ───────────── */
let actx, master;
function audio() {
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (!master) { master = actx.createGain(); master.connect(actx.destination); }
  if (actx.state !== 'running') actx.resume().catch(() => {});
  return actx;
}
function bell(t0, f, vol) {
  const a = actx, out = a.createGain();
  out.gain.value = vol; out.connect(master);
  for (const [r, amp, dur] of [[1, 1, 2.4], [2, .5, 1.6], [2.76, .35, 1.1], [5.4, .18, .6], [8.9, .08, .35]]) {
    const o = a.createOscillator(), g = a.createGain();
    o.type = 'sine'; o.frequency.value = f * r;
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(amp, t0 + .006); g.gain.exponentialRampToValueAtTime(.0001, t0 + dur);
    o.connect(g).connect(out); o.start(t0); o.stop(t0 + dur + .05);
  }
}
function beep(t0, f, dur, vol, type) {
  const a = actx, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.value = f;
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + .004);
  g.gain.setValueAtTime(vol, t0 + dur - .01); g.gain.linearRampToValueAtTime(0, t0 + dur);
  o.connect(g).connect(master); o.start(t0); o.stop(t0 + dur + .02);
}
function marimba(t0, f, vol) {
  const a = actx;
  for (const [r, amp, dur] of [[1, 1, .9], [4, .25, .12], [10, .06, .05]]) {
    const o = a.createOscillator(), g = a.createGain();
    o.type = 'sine'; o.frequency.value = f * r;
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(amp * vol, t0 + .003); g.gain.exponentialRampToValueAtTime(.0001, t0 + dur);
    o.connect(g).connect(master); o.start(t0); o.stop(t0 + dur + .05);
  }
}
let chimeWaiting = false;
function chime(force) {
  if (!prefs.sound && !force) return;
  const a = audio(); if (!a) return;
  // Browsers keep audio locked until the page is touched (after a refresh, say).
  // Hold one chime until it unlocks, rather than queueing them all on the same instant.
  if (a.state !== 'running') {
    if (chimeWaiting) return;
    chimeWaiting = true;
    a.resume().then(() => { chimeWaiting = false; if (force || T.state === 'done') chime(force); }, () => { chimeWaiting = false; });
    return;
  }
  const t = a.currentTime + .05, v = prefs.volume;
  if (prefs.chime === 'digital') [0, .16, .32, .48].forEach(d => { beep(t + d, 2093, .08, v * .07, 'square'); beep(t + .8 + d, 2093, .08, v * .07, 'square'); });
  else if (prefs.chime === 'marimba') [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5].forEach((f, i) => marimba(t + i * .13 + (i > 3 ? .12 : 0), f, v * .5));
  else [880, 1108.73, 1318.51, 1760].forEach((f, i) => bell(t + i * .22, f, v * .22 * (i === 3 ? 1.2 : 1)));
}
// Repeats are driven by tick(), so they keep time in a background tab too.
let nextChime = 0, chimeCount = 0;
function startAlarm() {
  document.body.classList.add('alerting');
  chime(); chimeCount = 1; nextChime = Date.now() + 4000;
  notifyDone();
}
function repeatAlarm(now) {
  if (T.state !== 'done' || !chimeCount || now < nextChime) return;
  if (++chimeCount > 6) { chimeCount = 0; return; }
  chime(); nextChime = now + 4000;
}
function stopAlarm() {
  chimeCount = 0; document.body.classList.remove('alerting');
  if (master) { master.disconnect(); master = null; } // cut whatever is still ringing
  note?.close(); note = null;
  swReg?.getNotifications?.({ tag: 'chrono-timer' }).then(l => l.forEach(n => n.close()), () => {});
}

/* ───────────── Notifications ───────────── */
let note = null, swReg = null;
const canNotify = () => 'Notification' in window && Notification.permission === 'granted';
// Android only allows these from the service worker, so that is the fallback. False if neither works.
function notify(title, body, stay) {
  try {
    note?.close();
    // The shared tag means several open Chrono tabs still show one notification.
    note = new Notification(title, { body, tag: 'chrono-timer', requireInteraction: !!stay, silent: true });
    note.onclick = () => { window.focus(); setMode('timer'); note?.close(); };
    return true;
  } catch {
    if (!swReg?.showNotification) return false;
    swReg.showNotification(title, { body, tag: 'chrono-timer', requireInteraction: !!stay, icon: 'icons/icon-192.png' }).catch(() => {});
    return true;
  }
}
function notifyDone() {
  if (prefs.notify && canNotify() && (document.hidden || !document.hasFocus())) notify("Time's up", `Your ${fmt(T.total).main} timer has finished.`, true);
}

/* ───────────── Wake lock ───────────── */
let wake = null;
async function syncWake() {
  const want = T.state === 'running' || W.state === 'running' || prefs.mode === 'clock' || prefs.mode === 'life';
  try {
    if (want && !wake && 'wakeLock' in navigator && !document.hidden) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); }
    else if (!want && wake) { await wake.release(); wake = null; }
  } catch {}
}

/* ───────────── Timer actions ───────────── */
const Timer = {
  start() { if (!T.duration) return; audio(); T.state = 'running'; T.total = T.duration; T.endAt = Date.now() + T.total; this.after(); },
  pause() { T.remaining = Math.max(0, T.endAt - Date.now()); T.state = 'paused'; this.after(); },
  resume() { T.endAt = Date.now() + T.remaining; T.state = 'running'; this.after(); },
  reset() { stopAlarm(); T.state = 'idle'; this.after(); },
  restart() { stopAlarm(); this.start(); },
  add() {
    if (T.state === 'running') { T.endAt += 60000; T.total += 60000; }
    else if (T.state === 'paused') { T.remaining += 60000; T.total += 60000; }
    else if (T.state === 'done') { stopAlarm(); T.total = 60000; T.state = 'running'; T.endAt = Date.now() + 60000; }
    this.after();
  },
  toggle() { ({ idle: () => this.start(), running: () => this.pause(), paused: () => this.resume(), done: () => this.reset() })[T.state](); },
  after() { saveT(); renderTimerUI(); syncWake(); },
};
const SW = {
  start() { W.state = 'running'; W.startAt = Date.now(); this.after(); },
  pause() { W.acc = swElapsed(Date.now()); W.state = 'paused'; this.after(); },
  reset() { W.state = 'idle'; W.acc = 0; W.laps = []; this.after(); },
  lap() { if (W.state !== 'running') return; W.laps.push(swElapsed(Date.now())); this.after(); },
  toggle() { W.state === 'running' ? this.pause() : this.start(); },
  after() { saveW(); renderSwUI(); syncWake(); },
};

/* ───────────── Controls UI ───────────── */
const ICONS = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L8.5 4.64A1 1 0 0 0 7 5.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>',
  reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/></svg>',
  flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 21V4M6 4h11l-2 4 2 4H6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 6v12M6 12h12"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
};
function setControls(el, key, list) {
  if (el.dataset.key === key) return;
  const hadFocus = el.contains(document.activeElement);
  el.dataset.key = key; el.textContent = '';
  for (const [label, icon, fn, cls] of list) {
    const b = h('button', 'btn' + (cls ? ' ' + cls : ''), (ICONS[icon] || '') + `<span>${label}</span>`);
    b.addEventListener('click', fn); el.append(b);
  }
  if (hadFocus) $('.primary', el).focus({ preventScroll: true });
}

function renderTimerUI() {
  const c = $('#timerControls');
  const L = {
    idle: [['Start', 'play', () => Timer.start(), 'primary']],
    running: [['Reset', 'reset', () => Timer.reset()], ['Pause', 'pause', () => Timer.pause(), 'primary'], ['1 min', 'plus', () => Timer.add()]],
    paused: [['Reset', 'reset', () => Timer.reset()], ['Resume', 'play', () => Timer.resume(), 'primary'], ['1 min', 'plus', () => Timer.add()]],
    done: [['Restart', 'reset', () => Timer.restart()], ['Stop', 'stop', () => Timer.reset(), 'primary'], ['1 min', 'plus', () => Timer.add()]],
  };
  setControls(c, T.state, L[T.state]);
  $('#setter').classList.toggle('hide', T.state !== 'idle');
  const t = Math.round(T.duration / 1000);
  const vals = { h: Math.floor(t / 3600), m: Math.floor(t % 3600 / 60), s: t % 60 };
  $$('.spin').forEach(sp => { const i = $('input', sp); if (document.activeElement !== i) i.value = pad(vals[sp.dataset.unit]); });
  $$('#presets .chip').forEach(b => b.classList.toggle('active', +b.dataset.s * 1000 === T.duration));
  const st = $('#timerControls .btn.primary'); if (st && T.state === 'idle') st.disabled = !T.duration;
}

function renderSwUI() {
  const L = {
    idle: [['Start', 'play', () => SW.start(), 'primary']],
    running: [['Lap', 'flag', () => SW.lap()], ['Pause', 'pause', () => SW.pause(), 'primary']],
    paused: [['Reset', 'reset', () => SW.reset()], ['Resume', 'play', () => SW.start(), 'primary']],
  };
  setControls($('#swControls'), W.state, L[W.state]);
  renderLaps();
}

let liveLap = null;
function renderLaps() {
  const box = $('#laps'); box.textContent = ''; liveLap = null;
  if (!W.laps.length) return;
  const laps = W.laps.map((t, i) => t - (i ? W.laps[i - 1] : 0));
  const max = Math.max(...laps), min = Math.min(...laps);
  const row = (n, lap, tot, cls) => {
    const r = h('div', 'lap ' + cls, `<span class="n">Lap ${n}</span><span class="bar"><i style="width:${lap / max * 100}%"></i></span><span class="t">${fmtShort(lap)}</span><span class="tot">${fmtShort(tot)}</span>`);
    box.append(r); return r;
  };
  if (W.state !== 'idle') liveLap = row(laps.length + 1, 0, 0, 'live');
  for (let i = laps.length - 1; i >= 0; i--) {
    const cls = laps.length > 1 && laps[i] === min ? 'best' : laps.length > 1 && laps[i] === max ? 'worst' : '';
    row(i + 1, laps[i], W.laps[i], cls);
  }
  liveLap && (liveLap.maxLap = max);
}
function updateLiveLap(now) {
  if (!liveLap) return;
  const tot = swElapsed(now), lap = tot - W.laps[W.laps.length - 1];
  liveLap.querySelector('.t').textContent = fmtShort(lap);
  liveLap.querySelector('.tot').textContent = fmtShort(tot);
  liveLap.querySelector('.bar i').style.width = Math.min(100, lap / liveLap.maxLap * 100) + '%';
}

/* Timer setter: spinners + presets */
function setDurationFromSpins() {
  const v = u => +($(`.spin[data-unit="${u}"] input`).value || 0);
  T.duration = (clamp(v('h'), 0, 99) * 3600 + clamp(v('m'), 0, 59) * 60 + clamp(v('s'), 0, 59)) * 1000;
  Timer.after();
}
$$('.spin').forEach(sp => {
  const unit = sp.dataset.unit, step = { h: 3600, m: 60, s: 1 }[unit], max = unit === 'h' ? 99 : 59;
  const input = $('input', sp);
  const bump = d => {
    const cur = +input.value || 0;
    input.value = pad((cur + d + max + 1) % (max + 1));
    setDurationFromSpins();
  };
  let hold;
  const press = d => { bump(d); hold = setTimeout(function rep() { bump(d); hold = setTimeout(rep, 70); }, 400); };
  const release = () => clearTimeout(hold);
  for (const [cls, d] of [['.up', 1], ['.down', -1]]) {
    const b = $(cls, sp);
    b.addEventListener('pointerdown', e => { e.preventDefault(); if (e.button === 0) press(d); });
    b.addEventListener('click', e => { if (!e.detail) bump(d); }); // keyboard and screen readers
    b.addEventListener('pointerup', release); b.addEventListener('pointerleave', release);
  }
  sp.addEventListener('wheel', e => { e.preventDefault(); bump(e.deltaY < 0 ? 1 : -1); }, { passive: false });
  input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 2); setDurationFromSpins(); });
  input.addEventListener('change', setDurationFromSpins);
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowUp') { e.preventDefault(); bump(1); }
    if (e.key === 'ArrowDown') { e.preventDefault(); bump(-1); }
    if (e.key === 'Enter') { input.blur(); setDurationFromSpins(); Timer.start(); }
  });
  input.addEventListener('focus', () => input.select());
  void step;
});
for (const s of PRESETS) {
  const b = h('button', 'chip', s < 3600 ? `${s / 60} min` : `${s / 3600} hr`);
  b.dataset.s = s;
  b.addEventListener('click', () => { T.duration = s * 1000; Timer.after(); });
  $('#presets').append(b);
}

/* World clocks */
function renderWorld(now) {
  const box = $('#world');
  const d = new Date(now);
  // Wall-clock times compared as UTC, so a daylight saving change can't skew the difference.
  const localDay = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const key = prefs.cities.join() + prefs.h24 + Math.floor(now / 60000);
  if (box.dataset.key === key) return;
  box.dataset.key = key; box.textContent = '';
  for (const tz of prefs.cities) {
    const name = (CITIES.find(c => c[1] === tz) || [tz])[0];
    let parts;
    try { parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(d).map(p => [p.type, p.value])); } catch { continue; }
    const H = +parts.hour % 24, M = +parts.minute;
    const theirDay = Date.UTC(+parts.year, +parts.month - 1, +parts.day);
    const dayDiff = Math.round((theirDay - localDay) / 864e5);
    const offMin = Math.round(((theirDay + (H * 60 + M) * 60000) - (localDay + (d.getHours() * 60 + d.getMinutes()) * 60000)) / 60000);
    const off = offMin === 0 ? 'Same time' : `${offMin > 0 ? '+' : '−'}${Math.abs(offMin) / 60}h`;
    const t = prefs.h24 ? `${pad(H)}:${pad(M)}` : `${H % 12 || 12}:${pad(M)}<small>${H < 12 ? 'AM' : 'PM'}</small>`;
    const night = H < 6 || H >= 19;
    box.append(h('div', 'city', `<div class="nm"><span>${name}</span><span>${night ? '☾' : '☀'}</span></div><div class="tm">${t}</div><div class="mt">${dayDiff === 0 ? 'Today' : dayDiff > 0 ? 'Tomorrow' : 'Yesterday'} · ${off}</div>`));
  }
}

/* Life: a year grid plus the numbers that give it scale */
let lifeKey = '';
function renderLife(now) {
  const L = life(now), key = prefs.birth + prefs.lifespan + Math.floor(now / 1000);
  if (key === lifeKey) return; lifeKey = key;
  const grid = $('#lifeYears');
  if (grid.childElementCount !== prefs.lifespan) {
    grid.textContent = '';
    for (let i = 0; i < prefs.lifespan; i++) { const c = h('i', ''); c.title = `Age ${i}`; grid.append(c); }
  }
  const age = L.age, cur = Math.floor(age);
  [...grid.children].forEach((c, i) => {
    c.className = i < cur ? 'lived' : i === cur ? 'now' : '';
    if (i === cur) c.style.setProperty('--p', (age % 1) * 100 + '%');
  });
  $('#lifeCap').textContent = `Each square is one year. ${cur} lived, ${Math.max(0, prefs.lifespan - cur - 1)} ahead.`;
  const rem = Math.max(0, L.rem), n = v => Math.floor(v).toLocaleString('en-US');
  const stats = [
    [n(Math.max(0, L.yearsLeft)), 'Summers'], [n(rem / (29.530588 * DAY)), 'Full moons'], [n(rem / (7 * DAY)), 'Weekends'],
    [n(rem / DAY), 'Sunrises'], [n(rem / 36e5), 'Hours'], [n(rem / 1000), 'Seconds'],
  ];
  const box = $('#lifeStats');
  if (!box.childElementCount) stats.forEach(() => box.append(h('div', 'stat', '<b></b><span></span>')));
  stats.forEach(([v, l], i) => { const c = box.children[i]; c.firstChild.textContent = v; c.lastChild.textContent = l + ' left'; });
}

/* ───────────── Mode / face / theme ───────────── */
function setMode(mode) {
  prefs.mode = mode; savePrefs();
  $$('#modes button').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  $$('.panel').forEach(p => p.classList.toggle('active', p.dataset.for === mode));
  moveInd();
  mountFace(); syncWake();
}
function moveInd() {
  const b = $(`#modes button[data-mode="${prefs.mode}"]`);
  const ind = $('#modesInd');
  ind.style.width = b.offsetWidth + 'px';
  ind.style.transform = `translateX(${b.offsetLeft}px)`;
}
function setFace(id) { prefs.faces[prefs.mode] = id; savePrefs(); mountFace(); }
function stepFace(d) { const i = FACES.indexOf(prefs.faces[prefs.mode]); setFace(FACES[(i + d + FACES.length) % FACES.length]); }
function setTheme(id) {
  prefs.theme = id; savePrefs(); paintTheme();
}
function paintTheme() {
  const id = prefs.theme;
  document.body.dataset.theme = id;
  $$('.theme-opt').forEach(b => b.classList.toggle('active', b.dataset.theme === id));
  const meta = document.querySelector('meta[name=theme-color]') || document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'theme-color' }));
  meta.content = getComputedStyle(document.body).getPropertyValue('--bg').trim();
}
function stepTheme() { const i = THEMES.findIndex(t => t[0] === prefs.theme); setTheme(THEMES[(i + 1) % THEMES.length][0]); }

/* ───────────── Settings drawer ───────────── */
// Faces can be set for any mode from here, not just the one on screen.
let faceEdit = prefs.mode;
for (const id of FACES) {
  const b = h('button', 'face-opt', `<span class="face-prev"></span><span class="tname">${FACE_NAMES[id]}</span>`);
  b.dataset.face = id;
  b.addEventListener('click', () => {
    prefs.faces[faceEdit] = id; savePrefs();
    faceEdit === prefs.mode ? mountFace() : renderFaceGrid();
  });
  $('#faceGrid').append(b);
}
function renderFaceGrid() {
  $$('#faceModeCtl button').forEach(b => b.classList.toggle('active', b.dataset.m === faceEdit));
  $$('.face-opt').forEach(b => b.classList.toggle('active', b.dataset.face === prefs.faces[faceEdit]));
  if (previewMode !== faceEdit && document.body.classList.contains('drawer-open')) renderFacePreviews();
}
// Each tile holds a real, frozen miniature of the face showing the selected mode.
let previewMode = null;
function renderFacePreviews() {
  previewMode = faceEdit;
  const m = model(Date.now(), faceEdit);
  $$('.face-opt').forEach(b => {
    const box = $('.face-prev', b), fp = h('div', 'fp');
    box.textContent = ''; box.append(fp);
    Faces[b.dataset.face](fp, { mode: faceEdit }).update(m);
    const el = fp.firstElementChild;
    const k = Math.min((box.clientWidth - 14) / el.offsetWidth, (box.clientHeight - 12) / el.offsetHeight);
    fp.style.transform = `translate(-50%, -50%) scale(${k})`;
  });
}
$$('#faceModeCtl button').forEach(b => b.addEventListener('click', () => { faceEdit = b.dataset.m; renderFaceGrid(); }));

// Theme tiles are tiny previews of the real thing.
const THEME_PREVIEW = {
  aurora: ['#0d0d1f', '#8b7bff', '#3de0d0', '#eef0ff', '#6c4dff'], ember: ['#1a0b06', '#ff6a2b', '#ffc34d', '#fff1e8', '#ff3d1f'],
  glacier: ['#06121f', '#4cb8ff', '#b9f3ff', '#eaf6ff', '#1f6fff'], verdant: ['#04140c', '#2ff59a', '#d4ff5c', '#eafff3', '#00b36b'],
  mono: ['#0e0e0e', '#ffffff', '#8a8a8a', '#f5f5f5', '#444'], paper: ['#ebe5d6', '#6b7248', '#a0714a', '#2e2a20', '#d8c9a6'],
};
for (const [id, name] of THEMES) {
  const [bg, a1, a2, ink, glow] = THEME_PREVIEW[id];
  const b = h('button', 'theme-opt', `<span class="theme-prev"><svg viewBox="0 0 120 62" preserveAspectRatio="xMidYMid slice">
    <defs><linearGradient id="tp-${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a1}"/><stop offset="1" stop-color="${a2}"/></linearGradient>
    <radialGradient id="tg-${id}" cx=".15" cy=".1" r=".9"><stop offset="0" stop-color="${glow}" stop-opacity=".55"/><stop offset="1" stop-color="${bg}" stop-opacity="0"/></radialGradient></defs>
    <rect width="120" height="62" fill="${bg}"/><rect width="120" height="62" fill="url(#tg-${id})"/>
    <circle cx="36" cy="31" r="18" fill="none" stroke="${ink}" stroke-opacity=".12" stroke-width="3.5"/>
    <path d="M36 13a18 18 0 1 1-17.1 23.6" fill="none" stroke="url(#tp-${id})" stroke-width="3.5" stroke-linecap="round"/>
    <text x="36" y="34.5" font-size="9" font-family="Inter" font-weight="300" fill="${ink}" text-anchor="middle">5:00</text>
    <rect x="66" y="22" width="36" height="5" rx="2.5" fill="${ink}" opacity=".7"/><rect x="66" y="33" width="24" height="4" rx="2" fill="${ink}" opacity=".3"/>
    <rect x="66" y="42" width="18" height="6" rx="3" fill="url(#tp-${id})"/></svg></span><span class="tname">${name}</span>`);
  b.dataset.theme = id; b.addEventListener('click', () => setTheme(id)); $('#themeGrid').append(b);
}

for (const [name, tz] of CITIES) {
  const b = h('button', 'city-chip', name);
  b.dataset.tz = tz;
  b.addEventListener('click', () => {
    const on = !prefs.cities.includes(tz);
    prefs.cities = CITIES.map(c => c[1]).filter(z => z === tz ? on : prefs.cities.includes(z));
    savePrefs(); syncSettings();
  });
  $('#cityGrid').append(b);
}
for (const y of [70, 80, 90, 100]) {
  const b = h('button', 'chip', `${y} years`); b.dataset.y = y;
  b.addEventListener('click', () => setSpan(y));
  $('#spanPresets').append(b);
}
function setSpan(y) { prefs.lifespan = clamp(Math.round(+y || 80), 1, 130); savePrefs(); lifeKey = ''; syncSettings(); }

function syncSettings() {
  $$('#dirCtl button').forEach(b => b.classList.toggle('active', b.dataset.dir === prefs.dir));
  $$('#soundCtl button').forEach(b => b.classList.toggle('active', b.dataset.s === prefs.chime));
  $('#optSound').checked = prefs.sound;
  $('#optNotify').checked = prefs.notify && canNotify();
  const vol = $('#optVol'); vol.value = prefs.volume; vol.style.setProperty('--v', prefs.volume * 100 + '%');
  $('#volVal').textContent = Math.round(prefs.volume * 100) + '%';
  $('#opt24').checked = prefs.h24; $('#optSec').checked = prefs.seconds;
  $('#h24Hint').textContent = prefs.h24 ? '14:30, not 2:30 PM' : '2:30 PM, not 14:30';
  $('#q24').classList.toggle('active', prefs.h24); $('#qSec').classList.toggle('active', prefs.seconds);
  $$('.city-chip').forEach(b => b.classList.toggle('on', prefs.cities.includes(b.dataset.tz)));
  $('#cityCount').textContent = `${prefs.cities.length} of ${CITIES.length} shown`;
  $('#world').dataset.key = '';
  if (document.activeElement !== $('#optBirth')) $('#optBirth').value = prefs.birth;
  if (document.activeElement !== $('#optSpan')) $('#optSpan').value = prefs.lifespan;
  $$('#spanPresets .chip').forEach(b => b.classList.toggle('active', +b.dataset.y === prefs.lifespan));
  const L = life(Date.now());
  const when = new Date(L.end).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
  $('#lifeNote').innerHTML = L.rem > 0
    ? `You turn ${prefs.lifespan} on <b>${when}</b>, <b>${L.yearsLeft.toFixed(1)} years</b> from now.`
    : `You passed ${prefs.lifespan} on <b>${when}</b>. Every second now is a bonus.`;
}
$$('#dirCtl button').forEach(b => b.addEventListener('click', () => { prefs.dir = b.dataset.dir; savePrefs(); syncSettings(); }));
$$('#soundCtl button').forEach(b => b.addEventListener('click', () => { prefs.chime = b.dataset.s; savePrefs(); syncSettings(); chime(true); }));
$('#optSound').addEventListener('change', e => { prefs.sound = e.target.checked; savePrefs(); });
const NOTIFY_HINT = $('#notifyHint').textContent;
$('#optNotify').addEventListener('change', async e => {
  let hint = NOTIFY_HINT;
  prefs.notify = false;
  if (e.target.checked) {
    if (!('Notification' in window)) hint = "This browser doesn't support them here";
    else if (await Notification.requestPermission() !== 'granted') hint = "Blocked. Allow them in your browser's site settings";
    else if (!notify('Notifications are on', "Chrono will tell you when a timer ends.")) hint = "This browser doesn't support them here";
    else prefs.notify = true;
  }
  $('#notifyHint').textContent = hint;
  savePrefs(); syncSettings();
});
$('#optVol').addEventListener('input', e => { prefs.volume = +e.target.value; savePrefs(); syncSettings(); });
$('#optVol').addEventListener('change', () => chime(true));
$('#testSound').addEventListener('click', () => chime(true));
const toggle24 = () => { prefs.h24 = !prefs.h24; savePrefs(); syncSettings(); };
const toggleSec = () => { prefs.seconds = !prefs.seconds; savePrefs(); syncSettings(); };
$('#opt24').addEventListener('change', toggle24); $('#q24').addEventListener('click', toggle24);
$('#optSec').addEventListener('change', toggleSec); $('#qSec').addEventListener('click', toggleSec);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
$('#optBirth').addEventListener('change', e => {
  const v = e.target.value; if (!v) return;
  if (v < '1900-01-01' || v > today()) { $('#lifeNote').textContent = 'Pick a birthday between 1900 and today.'; return; }
  prefs.birth = v; savePrefs(); lifeKey = ''; syncSettings();
});
$('#optBirth').addEventListener('blur', () => setTimeout(syncSettings)); // drop a rejected date
$('#optSpan').addEventListener('change', e => setSpan(e.target.value));
$('#optSpan').addEventListener('keydown', e => {
  if (e.key === 'ArrowUp') { e.preventDefault(); setSpan(prefs.lifespan + 1); }
  if (e.key === 'ArrowDown') { e.preventDefault(); setSpan(prefs.lifespan - 1); }
  if (e.key === 'Enter') e.target.blur();
});
$('#spanDown').addEventListener('click', () => setSpan(prefs.lifespan - 1));
$('#spanUp').addEventListener('click', () => setSpan(prefs.lifespan + 1));

// Two-step reset so a stray click can't wipe everything.
let armT;
$('#resetAll').addEventListener('click', e => {
  const b = e.currentTarget;
  if (!b.classList.contains('armed')) {
    b.classList.add('armed'); b.textContent = 'Click again to reset';
    clearTimeout(armT); armT = setTimeout(() => { b.classList.remove('armed'); b.textContent = 'Reset all settings'; }, 3000);
    return;
  }
  try { Object.keys(localStorage).filter(k => k.startsWith('chrono:')).forEach(k => localStorage.removeItem(k)); } catch {}
  location.reload();
});

// The hidden side is inert, so Tab never lands on something that can't be seen.
let drawerOpener = null;
const openDrawer = (open, e) => {
  if (open) drawerOpener = e?.detail ? null : document.activeElement; // only keyboard users get focus handed back
  document.body.classList.toggle('drawer-open', open);
  $('#drawer').inert = !open; $('.app').inert = open;
  if (!open) { document.activeElement?.blur(); drawerOpener?.focus({ preventScroll: true }); drawerOpener = null; }
  if (open) { faceEdit = prefs.mode; previewMode = null; renderFaceGrid(); syncSettings(); setTimeout(() => $('#closeDrawer').focus({ preventScroll: true }), 50); }
};
$('#settingsBtn').addEventListener('click', e => openDrawer(true, e));
$('#hintSettings').addEventListener('click', e => openDrawer(true, e));
$('#closeDrawer').addEventListener('click', () => openDrawer(false));
$('#scrim').addEventListener('click', () => openDrawer(false));

/* ───────────── Header wiring ───────────── */
$$('#modes button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
$('#facePrev').addEventListener('click', () => stepFace(-1));
$('#faceNext').addEventListener('click', () => stepFace(1));
const toggleFs = () => { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {}); };
$('#fsBtn').addEventListener('click', toggleFs);
window.addEventListener('resize', moveInd);

// Fade chrome after 3s of stillness in fullscreen.
let idleT;
const wakeChrome = () => {
  document.body.classList.remove('idle'); clearTimeout(idleT);
  idleT = setTimeout(() => { if (document.fullscreenElement && !document.body.classList.contains('drawer-open')) document.body.classList.add('idle'); }, 3000);
};
['mousemove', 'pointerdown', 'keydown'].forEach(e => addEventListener(e, wakeChrome));
document.addEventListener('fullscreenchange', wakeChrome);

/* ───────────── Keyboard ───────────── */
$('#alarmStop').addEventListener('click', () => Timer.reset());
// A mouse click shouldn't leave its button holding focus, or the next Space would press it again.
addEventListener('click', e => { if (e.detail && document.activeElement?.matches('button')) document.activeElement.blur(); });

addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const el = e.target, k = e.key.toLowerCase(), mode = prefs.mode;
  const drawer = document.body.classList.contains('drawer-open');
  if (k === 'escape') { if (drawer) openDrawer(false); return; }
  if (el.matches('input:not([type=checkbox]):not([type=range])')) return;
  if (k === ' ' || k === 'enter') {
    if (e.repeat) { if (!el.closest('.spin')) e.preventDefault(); return; }
    // A finished timer comes first, whatever is on screen or focused.
    if (k === ' ' && T.state === 'done' && !el.closest('#timerControls')) { e.preventDefault(); Timer.reset(); return; }
    if (drawer || el.closest('button, a, input')) return; // let the focused control have it
    e.preventDefault();
    if (mode === 'timer') Timer.toggle(); else if (mode === 'stopwatch') SW.toggle();
    return;
  }
  if (k === 'arrowright' || k === 'arrowleft') { if (!el.matches('input')) stepFace(k === 'arrowright' ? 1 : -1); return; }
  if (e.repeat) return;
  if ('1234'.includes(k)) setMode(['timer', 'stopwatch', 'clock', 'life'][+k - 1]);
  else if (k === 't') stepTheme();
  else if (k === 'f') toggleFs();
  else if (k === 's' || k === ',') openDrawer(!drawer);
  else if (drawer) return;
  else if (k === 'l') { if (mode === 'stopwatch') SW.lap(); }
  // Like the on-screen button, a running stopwatch has to be paused before it can be reset.
  else if (k === 'r') { if (mode === 'timer') Timer.reset(); else if (mode === 'stopwatch' && W.state !== 'running') SW.reset(); }
});
// Runs after the handlers above, so stopping a locked alarm never makes it sound first.
for (const type of ['click', 'keydown']) addEventListener(type, () => { if (actx && actx.state !== 'running') actx.resume().catch(() => {}); });

/* ───────────── Loop ───────────── */
function tick(now) {
  if (T.state === 'running' && now >= T.endAt) {
    T.state = 'done'; T.doneAt = T.endAt; saveT(); renderTimerUI();
    if (now - T.endAt < 60000) startAlarm(); else document.body.classList.add('alerting');
  }
  repeatAlarm(now);
  const urgent = T.state === 'running' && T.endAt - now <= 10000 && prefs.mode === 'timer';
  document.body.classList.toggle('urgent', urgent);
  document.body.classList.toggle('alerting', T.state === 'done' && prefs.mode === 'timer');
  const pill = $('#alarmPill'), showPill = T.state === 'done' && (prefs.mode !== 'timer' || document.body.classList.contains('drawer-open'));
  if (pill.hidden === showPill) pill.hidden = !showPill;
  if (showPill) { const over = '+' + fmt(now - T.doneAt).main; if ($('#alarmOver').textContent !== over) $('#alarmOver').textContent = over; }
  // A refresh can leave sound locked until the next tap, so don't offer one while a timer needs it.
  const showUpd = updateReady && T.state !== 'running' && T.state !== 'done', upd = $('#updatePill');
  if (upd.hidden === showUpd) upd.hidden = !showUpd;
  // Title
  let title = 'Chrono';
  if (T.state === 'done') title = "⏰ Time's up · Chrono";
  else if (T.state === 'running' && prefs.mode === 'timer') title = `${fmt(Math.ceil((T.endAt - now) / 1000) * 1000).main} · Timer`;
  else if (W.state === 'running' && prefs.mode === 'stopwatch') title = `${fmt(swElapsed(now)).main} · Stopwatch`;
  else if (prefs.mode === 'clock') title = clockStr(new Date(now));
  else if (prefs.mode === 'life') title = `${Math.max(0, Math.floor(life(now).rem / 1000)).toLocaleString('en-US')} s · Life`;
  if (document.title !== title) document.title = title;
}

function frame() {
  const now = Date.now();
  tick(now);
  const m = model(now);
  if (face.update(m)) fit();
  fitEl.classList.toggle('colon-dim', !!m.blink);
  if (!face.ownCaption) {
    if (capLabel.textContent !== m.label) capLabel.textContent = m.label;
    if (capSub.textContent !== m.sub) capSub.textContent = m.sub;
  }
  if (prefs.mode === 'stopwatch') updateLiveLap(now);
  if (prefs.mode === 'clock') renderWorld(now);
  if (prefs.mode === 'life') renderLife(now);
  requestAnimationFrame(frame);
}

/* ───────────── Installed app ───────────── */
let updateReady = false, lastCheck = 0;
// Skipped on localhost, where a saved copy would hide edits; add ?sw to try it there.
const local = ['localhost', '127.0.0.1'].includes(location.hostname) && !new URLSearchParams(location.search).has('sw');
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !local) {
  const sw = navigator.serviceWorker;
  const checkUpdate = () => { if (Date.now() - lastCheck > 60000) { lastCheck = Date.now(); swReg?.active?.postMessage('check'); } };
  sw.addEventListener('message', e => {
    if (e.data === 'updated') updateReady = true;
    if (e.data === 'show-timer') setMode('timer');
  });
  const register = () => sw.register('sw.js').then(() => sw.ready).then(r => { swReg = r; checkUpdate(); }).catch(() => {});
  if (document.readyState === 'complete') register(); else addEventListener('load', register);
  // An installed clock can stay open for weeks, so look again on return and every few hours.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
  setInterval(checkUpdate, 4 * 36e5);
}
$('#updateNow').addEventListener('click', () => location.reload());
$('#updateLater').addEventListener('click', () => { updateReady = false; });

let installPrompt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; $('#install').hidden = false; });
addEventListener('appinstalled', () => { installPrompt = null; $('#install').hidden = true; });
$('#installBtn').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null; // each prompt works once
  $('#install').hidden = true;
});
// iPhones and iPads have no install prompt, only the Share menu.
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (ios && !navigator.standalone) {
  $('#install').hidden = false; $('#installBtn').hidden = true;
  $('#installHint').textContent = 'Tap Share, then Add to Home Screen. Works offline too';
}

/* ───────────── Other tabs ───────────── */
// Every open tab follows the same timer, stopwatch and settings; only the mode on screen is its own.
addEventListener('storage', e => {
  if (e.key === null || (e.key.startsWith('chrono:') && e.newValue === null)) return location.reload(); // reset elsewhere
  if (e.key === 'chrono:timer') {
    const was = T.state;
    Object.assign(T, store.get('timer', {}));
    if (T.state !== 'done') stopAlarm();
    else if (was !== 'done' && Date.now() - T.doneAt < 60000) startAlarm();
    renderTimerUI(); syncWake(); syncBeat();
  } else if (e.key === 'chrono:sw') {
    Object.assign(W, store.get('sw', {})); renderSwUI(); syncWake();
  } else if (e.key === 'chrono:prefs') {
    const { mode, theme } = prefs, faceWas = prefs.faces[mode];
    Object.assign(prefs, cleanPrefs(store.get('prefs', {})), { mode });
    lifeKey = '';
    if (prefs.theme !== theme) paintTheme();
    if (prefs.faces[mode] !== faceWas) mountFace(); else renderFaceGrid();
    syncSettings();
  }
});

// Background tabs pause rAF; keep the alarm and title honest anyway.
const bgTick = () => { if (document.hidden) tick(Date.now()); };
setInterval(bgTick, 500);
// Browsers can cut a hidden page's own timers to one a minute, which made the alarm late.
// A worker's timers aren't held back like that, so it keeps the beat while a timer is on.
let beat = null;
function syncBeat() {
  const want = document.hidden && (T.state === 'running' || (T.state === 'done' && chimeCount > 0));
  if (want && !beat) {
    try {
      const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 250)'], { type: 'text/javascript' }));
      beat = new Worker(url); URL.revokeObjectURL(url);
      beat.onmessage = () => { bgTick(); syncBeat(); };
    } catch {} // the interval above still covers it, just less precisely
  } else if (!want && beat) { beat.terminate(); beat = null; }
}
document.addEventListener('visibilitychange', () => { syncBeat(); if (!document.hidden) { syncWake(); mountFace(); } });

/* ───────────── Boot ───────────── */
if (T.state === 'done' && Date.now() - T.doneAt < 60000) startAlarm(); // refreshed mid-alarm
setTheme(prefs.theme);
syncSettings();
renderTimerUI();
renderSwUI();
setMode(prefs.mode);
document.fonts?.ready.then(() => { fit(); moveInd(); });
requestAnimationFrame(frame);
syncBeat(); // opened straight into a background tab
})();
