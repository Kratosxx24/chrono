(() => {
'use strict';

/* ───────────── Helpers ───────────── */
const $ = (q, r = document) => r.querySelector(q);
const $$ = (q, r = document) => [...r.querySelectorAll(q)];
// Shows which option is picked, to the eye and to screen readers.
const mark = (b, on, cls = 'active') => { b.classList.toggle(cls, on); b.setAttribute('aria-pressed', on); };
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
  mode: 'timer', theme: 'aurora', birth: null, lifespan: 80,
  h24: false, seconds: true, dir: 'down', sound: true, ticks: true, notify: false, volume: .7, chime: 'bell',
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
  if (!/^\d{4}-\d\d-\d\d$/.test(p.birth) || Number.isNaN(Date.parse(p.birth))) p.birth = PREF_DEFAULTS.birth;
  if (!(Number.isInteger(p.lifespan) && p.lifespan >= 1 && p.lifespan <= 130)) p.lifespan = PREF_DEFAULTS.lifespan;
  if (!(typeof p.volume === 'number' && p.volume >= 0 && p.volume <= 1)) p.volume = PREF_DEFAULTS.volume;
  if (!Array.isArray(p.cities)) p.cities = PREF_DEFAULTS.cities;
  return p;
}
const prefs = cleanPrefs(store.get('prefs', {}));
const savePrefs = () => store.set('prefs', prefs);

// What Start will run: a length, or a routine such as Pomodoro.
const setup = { duration: 300000, routine: null };
// The timer that is on (running, paused or ringing), or null. See runs.js.
let run = null;
function loadTimer() {
  const old = store.get('timer', null), saved = store.get('runs', null); // 'timer' is from older versions
  Object.assign(setup, store.get('setup', null) || { duration: old?.duration });
  if (!(setup.duration >= 0)) setup.duration = 300000;
  if (!Runs.has(setup.routine)) setup.routine = null;
  const r = saved ? saved.list?.[0] : Runs.fromOld(old);
  run = Runs.valid(r) ? r : null;
}
// A list, ready for several timers at once.
const saveTimer = () => { store.set('setup', setup); store.set('runs', { v: 1, list: run ? [run] : [] }); };
loadTimer(); saveTimer();
const timerState = () => run ? run.state : 'idle';
const isRoutine = () => !!run && run.steps.length > 1;
function loadSw() {
  const s = store.get('sw', null), num = Number.isFinite;
  const ok = s && ['idle', 'running', 'paused'].includes(s.state) && num(s.startAt) && num(s.acc) && Array.isArray(s.laps) && s.laps.every(num);
  return ok ? s : { state: 'idle', startAt: 0, acc: 0, laps: [] };
}
const W = loadSw();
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
  const [y, mo, d] = prefs.birth.split('-').map(Number);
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
const stepLabel = s => s.name + (s.rounds ? ` · ${s.round} of ${s.rounds}` : '');

function model(now, mode = prefs.mode) {
  if (mode === 'timer') {
    const state = timerState(), down = prefs.dir === 'down';
    if (state === 'done') {
      const f = fmt(now - run.doneAt);
      return { mode, main: '+' + f.main, frac: '', progress: down ? 0 : 1, remFrac: 0, label: run.routine ? run.name + ' done' : "Time's up", sub: 'Overtime', total: now - run.doneAt };
    }
    const routine = !run && setup.routine ? Runs.ROUTINES[setup.routine] : null;
    const p = run && Runs.at(run, now);
    const idleMs = routine ? Runs.total({ steps: routine.build() }) : setup.duration;
    const rem = p ? p.left : idleMs, dur = (p ? p.step.ms : idleMs) || 1;
    const shown = down ? Math.ceil(rem / 1000) * 1000 : Math.floor((dur - rem) / 1000) * 1000;
    let label = { idle: down ? 'Ready' : 'Count up', running: down ? 'Remaining' : 'Elapsed', paused: 'Paused' }[state];
    let sub = state === 'running' ? 'Ends ' + clockStr(new Date(now + rem)) : down ? fmt(dur).main + ' total' : 'Target ' + fmt(dur).main;
    if (routine) { label = routine.name; sub = routine.note; }
    else if (isRoutine()) {
      if (state === 'running') label = stepLabel(p.step);
      sub = state === 'paused' ? stepLabel(p.step) : p.next ? `Next: ${p.next.name} ${fmt(p.next.ms).main}` : 'Last step';
    }
    return { mode, main: fmt(shown).main, frac: '', remFrac: rem / dur, progress: down ? rem / dur : 1 - rem / dur, label, sub };
  }
  if (mode === 'life') {
    if (!prefs.birth) return { mode, main: '0,000,000,000', frac: '', progress: 0, remFrac: 0, label: 'Your life in seconds', sub: 'Add your birthday to begin' };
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
// With Chrono open in several tabs, only one makes each sound. The tab that gets there first holds
// a lock for about as long as the sound lasts; `play` never runs in the others.
let endTurn = null;
function solo(ms, play) {
  if (endTurn || !navigator.locks) return play();
  navigator.locks.request('chrono-sound', { ifAvailable: true }, lock => {
    if (!lock) return;
    play();
    return new Promise(done => { endTurn = () => { endTurn = null; clearTimeout(t); done(); }; const t = setTimeout(() => endTurn?.(), ms); });
  }).catch(() => {});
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
    a.resume().then(() => { chimeWaiting = false; if (force || timerState() === 'done') chime(force); }, () => { chimeWaiting = false; });
    return;
  }
  if (force) ring(); else solo(3000, () => { if (timerState() === 'done') ring(); });
}
function ring() {
  const t = audio().currentTime + .05, v = prefs.volume;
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
  if (timerState() !== 'done' || !chimeCount || now < nextChime) return;
  if (++chimeCount > 6) { chimeCount = 0; return; }
  chime(); nextChime = now + 4000;
}
// Cuts whatever is sounding or scheduled.
function silence() { endTurn?.(); if (master) { master.disconnect(); master = null; } }
function stopAlarm() {
  chimeCount = 0; document.body.classList.remove('alerting');
  silence();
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
const away = () => prefs.notify && canNotify() && (document.hidden || !document.hasFocus());
function notifyDone() {
  if (away()) notify("Time's up", run.routine ? `${run.name} is finished.` : `Your ${fmt(Runs.total(run)).main} timer has finished.`, true);
}

/* ───────────── Steps of a routine ───────────── */
let seenStep = null, tickedStep = null;
const STEP_NOTES = { work: [659.25, 987.77, 659.25, 987.77], rest: [783.99, 523.25] };
function watchSteps(now) {
  if (timerState() !== 'running' || !isRoutine()) return;
  const p = Runs.at(run, now);
  if (p.i !== seenStep) {
    // One cue, however many steps went by while the computer slept.
    seenStep = p.i;
    if (prefs.sound && audio()?.state === 'running') solo(1000, () => { audio(); (STEP_NOTES[p.step.kind] || STEP_NOTES.rest).forEach((f, i) => marimba(actx.currentTime + .03 + i * .15, f, prefs.volume * .7)); });
    if (away() && p.step.ms >= 60000) notify(p.step.name, fmt(p.step.ms).main + (p.next ? `, then ${p.next.name.toLowerCase()}` : ', last step'));
  }
  // Ticks for the last three seconds go on the audio clock, so they land exactly.
  if (prefs.sound && prefs.ticks && p.step.ms <= 120000 && p.left <= 3300 && tickedStep !== p.i) {
    tickedStep = p.i;
    if (audio()?.state === 'running') solo(3300, () => {
      if (timerState() !== 'running' || tickedStep !== p.i) return; // paused or skipped meanwhile
      audio();
      const left = p.left - (Date.now() - now);
      for (const n of [3, 2, 1]) {
        const wait = (left - n * 1000) / 1000;
        if (wait > -.05) beep(actx.currentTime + Math.max(0, wait), 880, .07, prefs.volume * .16, 'sine');
      }
    });
  }
}

/* ───────────── Wake lock ───────────── */
let wake = null, wakeBusy = false;
async function syncWake() {
  if (wakeBusy || !('wakeLock' in navigator)) return; // the call under way looks again before it ends
  wakeBusy = true;
  const want = () => !document.hidden && (timerState() === 'running' || W.state === 'running' || prefs.mode === 'clock' || prefs.mode === 'life');
  try {
    while (want() !== !!wake) {
      if (wake) { const w = wake; wake = null; await w.release(); }
      else { const w = await navigator.wakeLock.request('screen'); wake = w; w.addEventListener('release', () => { if (wake === w) wake = null; }); }
    }
  } catch {} // refused, on low battery say
  wakeBusy = false;
}

/* ───────────── Timer actions ───────────── */
const Timer = {
  start() {
    if (!setup.routine && !setup.duration) return;
    audio();
    run = setup.routine ? Runs.fromRoutine(setup.routine, Date.now()) : Runs.plain(setup.duration, Date.now());
    this.after();
  },
  pause() { silence(); Runs.pause(run, Date.now()); this.after(); },
  resume() { audio(); Runs.resume(run, Date.now()); this.after(); },
  reset() { stopAlarm(); run = null; this.after(); },
  restart() { stopAlarm(); this.start(); },
  add() {
    if (timerState() === 'done') { stopAlarm(); audio(); run = Runs.plain(60000, Date.now()); }
    else if (run) { silence(); Runs.extend(run, 60000, Date.now()); }
    this.after();
  },
  skip() { if (!isRoutine() || run.state === 'done') return; silence(); audio(); if (Runs.skip(run, Date.now())) this.after(); else this.reset(); },
  back() { if (!isRoutine() || run.state === 'done') return; silence(); audio(); Runs.back(run, Date.now()); this.after(); },
  choose(next) { Object.assign(setup, { routine: null }, next); this.after(); },
  toggle() { ({ idle: () => this.start(), running: () => this.pause(), paused: () => this.resume(), done: () => this.reset() })[timerState()](); },
  after() { saveTimer(); this.sync(); },
  // Also used when another tab made the change.
  sync() {
    seenStep = run ? Runs.at(run, Date.now()).i : null; tickedStep = null;
    renderTimerUI(); syncWake();
  },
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
  back: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5.5" width="2.6" height="13" rx="1.1"/><path d="M19 6.2v11.6a.9.9 0 0 1-1.4.75l-8.3-5.8a.9.9 0 0 1 0-1.5l8.3-5.8a.9.9 0 0 1 1.4.75z"/></svg>',
  skip: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="16.4" y="5.5" width="2.6" height="13" rx="1.1"/><path d="M5 6.2v11.6a.9.9 0 0 0 1.4.75l8.3-5.8a.9.9 0 0 0 0-1.5l-8.3-5.8A.9.9 0 0 0 5 6.2z"/></svg>',
  steps: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="2" y="9" width="10" height="6" rx="2"/><rect x="14" y="9" width="3.5" height="6" rx="1.5"/><rect x="19.5" y="9" width="2.5" height="6" rx="1.2"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
};
function setControls(el, key, list) {
  if (el.dataset.key === key) return;
  const hadFocus = el.contains(document.activeElement);
  el.dataset.key = key; el.textContent = '';
  for (const [label, icon, fn, cls] of list) {
    const b = h('button', 'btn' + (cls ? ' ' + cls : ''), (ICONS[icon] || '') + `<span>${label}</span>`);
    if (cls === 'ico') { b.title = label; b.setAttribute('aria-label', label); }
    b.addEventListener('click', fn); el.append(b);
  }
  if (hadFocus) $('.primary', el).focus({ preventScroll: true });
}

function renderTimerUI() {
  const state = timerState(), steps = isRoutine();
  const reset = ['Reset', 'reset', () => Timer.reset()], add = ['1 min', 'plus', () => Timer.add()];
  const main = {
    idle: ['Start', 'play', () => Timer.start(), 'primary'], running: ['Pause', 'pause', () => Timer.pause(), 'primary'],
    paused: ['Resume', 'play', () => Timer.resume(), 'primary'], done: ['Stop', 'stop', () => Timer.reset(), 'primary'],
  }[state];
  const ico = ([label, icon, fn]) => [label, icon, fn, 'ico'];
  const list = state === 'idle' ? [main]
    : state === 'done' ? [['Restart', 'reset', () => Timer.restart()], main, add]
    : steps ? [ico(reset), ['Back', 'back', () => Timer.back(), 'ico'], main, ['Skip', 'skip', () => Timer.skip(), 'ico'], ico(['Add 1 min', ...add.slice(1)])]
    : [reset, main, add];
  setControls($('#timerControls'), state + (steps ? ' steps' : ''), list);
  $('#timerControls').classList.toggle('many', steps && state !== 'done');
  $('#setter').classList.toggle('hide', state !== 'idle');
  $('#setter').classList.toggle('routine', !!setup.routine);
  const t = Math.round(setup.duration / 1000);
  const vals = { h: Math.floor(t / 3600), m: Math.floor(t % 3600 / 60), s: t % 60 };
  // Left alone while one is being typed in, or a carried hour would be counted twice.
  if (!document.activeElement?.matches('.spin input')) showSpins(vals);
  $$('#presets .chip').forEach(b => mark(b, b.dataset.routine ? b.dataset.routine === setup.routine : !setup.routine && +b.dataset.s * 1000 === setup.duration));
  if (state === 'idle') $('#timerControls .primary').disabled = !setup.routine && !setup.duration;
  renderSteps(Date.now());
}

const showSpins = vals => $$('.spin').forEach(sp => { $('input', sp).value = pad(vals[sp.dataset.unit]); });

// One bar per step, as wide as it is long, filling as it goes.
let stepsKey = '';
function renderSteps(now) {
  const box = $('#steps'), idle = !run && setup.routine;
  const steps = isRoutine() && run.state !== 'done' ? run.steps : idle ? Runs.ROUTINES[setup.routine].build() : [];
  const key = steps.map(s => s.kind + s.ms).join();
  if (key !== stepsKey) {
    stepsKey = key; box.textContent = ''; box.hidden = !steps.length;
    for (const s of steps) { const b = h('i', s.kind); b.style.flexGrow = s.ms; b.title = `${stepLabel(s)}, ${fmt(s.ms).main}`; box.append(b); }
  }
  if (!steps.length) return;
  const p = idle ? null : Runs.at(run, now);
  [...box.children].forEach((b, i) => {
    const v = !p || i > p.i ? '0%' : i < p.i ? '100%' : (p.into / p.step.ms * 100).toFixed(1) + '%';
    if (b.dataset.p !== v) { b.dataset.p = v; b.style.setProperty('--p', v); }
    b.classList.toggle('now', !!p && i === p.i);
  });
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
  // Typing 90 minutes means an hour and a half, so anything over 59 carries.
  Timer.choose({ duration: Math.min(v('h') * 3600 + v('m') * 60 + v('s'), 99 * 3600 + 3599) * 1000 });
}
$$('.spin').forEach(sp => {
  const max = sp.dataset.unit === 'h' ? 99 : 59;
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
  // A mouse sends one big step per notch, a trackpad a stream of tiny ones that have to add up.
  let rolled = 0;
  sp.addEventListener('wheel', e => {
    if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
    e.preventDefault();
    const d = e.deltaY * (e.deltaMode ? 40 : 1);
    rolled = rolled * d < 0 ? d : rolled + d;
    if (Math.abs(rolled) >= 50) { bump(rolled < 0 ? 1 : -1); rolled = 0; }
  }, { passive: false });
  input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 2); setDurationFromSpins(); });
  input.addEventListener('blur', () => renderTimerUI()); // shows 90 min as 1:30
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowUp') { e.preventDefault(); bump(1); }
    if (e.key === 'ArrowDown') { e.preventDefault(); bump(-1); }
    if (e.key === 'Enter') { input.blur(); Timer.start(); }
  });
  input.addEventListener('focus', () => input.select());
});
for (const s of PRESETS) {
  const b = h('button', 'chip', s < 3600 ? `${s / 60} min` : `${s / 3600} hr`);
  b.dataset.s = s;
  b.addEventListener('click', () => { Timer.choose({ duration: s * 1000 }); });
  $('#presets').append(b);
}
for (const key in Runs.ROUTINES) {
  const b = h('button', 'chip routine', ICONS.steps + Runs.ROUTINES[key].name);
  b.dataset.routine = key; b.title = Runs.ROUTINES[key].note;
  b.addEventListener('click', () => Timer.choose({ routine: setup.routine === key ? null : key })); // tap again to go back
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
  $('#lifeSetup').hidden = !!prefs.birth; $('#lifeData').hidden = !prefs.birth;
  if (!prefs.birth) return;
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
  $$('#modes button').forEach(b => mark(b, b.dataset.mode === mode));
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
  $$('.theme-opt').forEach(b => mark(b, b.dataset.theme === id));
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
  $$('#faceModeCtl button').forEach(b => mark(b, b.dataset.m === faceEdit));
  $$('.face-opt').forEach(b => mark(b, b.dataset.face === prefs.faces[faceEdit]));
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
  $$('#dirCtl button').forEach(b => mark(b, b.dataset.dir === prefs.dir));
  $$('#soundCtl button').forEach(b => mark(b, b.dataset.s === prefs.chime));
  $('#optSound').checked = prefs.sound; $('#optTicks').checked = prefs.ticks;
  $('#optNotify').checked = prefs.notify && canNotify();
  const vol = $('#optVol'); vol.value = prefs.volume; vol.style.setProperty('--v', prefs.volume * 100 + '%');
  $('#volVal').textContent = Math.round(prefs.volume * 100) + '%';
  $('#opt24').checked = prefs.h24; $('#optSec').checked = prefs.seconds;
  $('#h24Hint').textContent = prefs.h24 ? '14:30, not 2:30 PM' : '2:30 PM, not 14:30';
  mark($('#q24'), prefs.h24); mark($('#qSec'), prefs.seconds);
  $$('.city-chip').forEach(b => mark(b, prefs.cities.includes(b.dataset.tz), 'on'));
  $('#cityCount').textContent = `${prefs.cities.length} of ${CITIES.length} shown`;
  $('#world').dataset.key = '';
  if (document.activeElement !== $('#optBirth')) $('#optBirth').value = prefs.birth || '';
  if (document.activeElement !== $('#optSpan')) $('#optSpan').value = prefs.lifespan;
  $$('#spanPresets .chip').forEach(b => mark(b, +b.dataset.y === prefs.lifespan));
  if (!prefs.birth) { $('#lifeNote').textContent = 'Add your birthday to start the countdown. It stays on this device.'; return; }
  const L = life(Date.now());
  const when = new Date(L.end).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
  $('#lifeNote').innerHTML = L.rem > 0
    ? `You turn ${prefs.lifespan} on <b>${when}</b>, <b>${L.yearsLeft.toFixed(1)} years</b> from now.`
    : `You passed ${prefs.lifespan} on <b>${when}</b>. Every second now is a bonus.`;
}
$$('#dirCtl button').forEach(b => b.addEventListener('click', () => { prefs.dir = b.dataset.dir; savePrefs(); syncSettings(); }));
$$('#soundCtl button').forEach(b => b.addEventListener('click', () => { prefs.chime = b.dataset.s; savePrefs(); syncSettings(); chime(true); }));
$('#optSound').addEventListener('change', e => { prefs.sound = e.target.checked; savePrefs(); });
$('#optTicks').addEventListener('change', e => { prefs.ticks = e.target.checked; savePrefs(); });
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
// Both birthday fields end here. False if the date can't be used.
function setBirth(v) {
  if (!v || v < '1900-01-01' || v > today()) return false;
  prefs.birth = v; savePrefs(); lifeKey = ''; syncSettings();
  return true;
}
const BIRTH_ERROR = 'Pick a birthday between 1900 and today.';
$('#optBirth').addEventListener('change', e => { if (e.target.value && !setBirth(e.target.value)) $('#lifeNote').textContent = BIRTH_ERROR; });
$('#lifeSetup').addEventListener('submit', e => { e.preventDefault(); $('#lifeSetupNote').textContent = setBirth($('#firstBirth').value) ? '' : BIRTH_ERROR; });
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
    if (k === ' ' && timerState() === 'done' && !el.closest('#timerControls')) { e.preventDefault(); Timer.reset(); return; }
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
  else if (k === 'n') { if (mode === 'timer') Timer.skip(); }
  else if (k === 'b') { if (mode === 'timer') Timer.back(); }
  // Like the on-screen button, a running stopwatch has to be paused before it can be reset.
  else if (k === 'r') { if (mode === 'timer') Timer.reset(); else if (mode === 'stopwatch' && W.state !== 'running') SW.reset(); }
});
// Runs after the handlers above, so stopping a locked alarm never makes it sound first.
for (const type of ['click', 'keydown']) addEventListener(type, () => { if (actx ? actx.state !== 'running' : timerState() === 'running') audio(); });

/* ───────────── Loop ───────────── */
function tick(now) {
  if (run && Runs.settle(run, now)) {
    saveTimer(); renderTimerUI();
    if (now - run.doneAt < 60000) startAlarm(); else document.body.classList.add('alerting');
  }
  watchSteps(now);
  const state = timerState(), p = state === 'running' ? Runs.at(run, now) : null;
  repeatAlarm(now);
  // Short steps are nearly all "last ten seconds", so they stay calm.
  const urgent = !!p && p.left <= 10000 && prefs.mode === 'timer' && (!isRoutine() || p.step.ms >= 60000);
  document.body.classList.toggle('urgent', urgent);
  document.body.classList.toggle('alerting', state === 'done' && prefs.mode === 'timer');
  const pill = $('#alarmPill'), showPill = state === 'done' && (prefs.mode !== 'timer' || document.body.classList.contains('drawer-open'));
  if (pill.hidden === showPill) pill.hidden = !showPill;
  if (showPill) { const over = '+' + fmt(now - run.doneAt).main; if ($('#alarmOver').textContent !== over) $('#alarmOver').textContent = over; }
  // A refresh can leave sound locked until the next tap, so don't offer one while a timer needs it.
  const showUpd = updateReady && state !== 'running' && state !== 'done', upd = $('#updatePill');
  if (upd.hidden === showUpd) upd.hidden = !showUpd;
  // Title
  let title = 'Chrono';
  if (state === 'done') title = "⏰ Time's up · Chrono";
  else if (p && prefs.mode === 'timer') title = `${fmt(Math.ceil(p.left / 1000) * 1000).main} · ${p.step.name || 'Timer'}`;
  else if (W.state === 'running' && prefs.mode === 'stopwatch') title = `${fmt(swElapsed(now)).main} · Stopwatch`;
  else if (prefs.mode === 'clock') title = clockStr(new Date(now));
  else if (prefs.mode === 'life' && prefs.birth) title = `${Math.max(0, Math.floor(life(now).rem / 1000)).toLocaleString('en-US')} s · Life`;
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
  if (prefs.mode === 'timer') renderSteps(now);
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
  if (e.key === 'chrono:runs' || e.key === 'chrono:setup') {
    const was = timerState();
    loadTimer();
    if (timerState() !== 'done') { if (was === 'done') stopAlarm(); else silence(); }
    else if (was !== 'done' && Date.now() - run.doneAt < 60000) startAlarm();
    Timer.sync(); syncBeat();
  } else if (e.key === 'chrono:sw') {
    Object.assign(W, loadSw()); renderSwUI(); syncWake();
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
  const want = document.hidden && (timerState() === 'running' || (timerState() === 'done' && chimeCount > 0));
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
if (run) seenStep = Runs.at(run, Date.now()).i; // no cue for a step already under way
if (timerState() === 'done' && Date.now() - run.doneAt < 60000) startAlarm(); // refreshed mid-alarm
setTheme(prefs.theme);
syncSettings();
renderTimerUI();
renderSwUI();
setMode(prefs.mode);
document.fonts?.ready.then(() => { fit(); moveInd(); });
requestAnimationFrame(frame);
syncBeat(); // opened straight into a background tab
})();
