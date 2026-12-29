import { Plane, boundsOf, lengthOf, constellation, middleOf, readBackup, say, track, writeBackup } from './core.js';
import { drawCity, drawReveal, drawShape, drawSmall, onPlane, ring, TIMES } from './sky.js';
import { store } from './store.js';
import { Recorder } from './recorder.js';
import { hand, howItWent, reportOf } from './report.js';
import * as streets from './streets.js';
import { fillOf, gapsOf, way } from './route.js';

const VERSION = '0.3.0';
const $ = (s) => document.querySelector(s), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), now = () => performance.now() / 1000, clock = () => Date.now() / 1000;
const el = { sky: $('#sky'), ui: $('#ui'), big: $('#big'), small: $('#small'), more: $('#more'), menu: $('#menu'), main: $('#main'), calendar: $('#calendar'), city: $('#city'), whole: $('#whole'), notice: $('#notice'), credit: $('#credit'), example: $('#example'), probe: $('#probe') };
const c = el.sky.getContext('2d');
const isStill = matchMedia('(prefers-reduced-motion: reduce)');

// ---- What it holds ----

const state = { isLoading: true, walks: [], days: [], day: null, scope: 'day', hasCity: false, recording: null, reveal: null, showsReadings: false, example: null };
const midnight = (t) => { const d = new Date(t * 1000); d.setHours(0, 0, 0, 0); return d.getTime(); };
const worked = (w) => { const t = track(w.fixes); return Object.assign(w, { pieces: t.pieces, meters: t.length, seconds: Math.max(0, (w.end ?? w.fixes.at(-1)?.time ?? w.start) - w.start) }); };

function sort() {
  const by = new Map();
  for (const w of state.walks.sort((a, b) => a.start - b.start)) { const d = midnight(w.start); if (!by.has(d)) by.set(d, []); by.get(d).push(w); }
  state.days = [...by].map(([date, walks]) => ({ date, walks, stars: { ...constellation(walks.flatMap((w) => w.pieces)), fills: fillsOf(walks) }, meters: walks.reduce((s, w) => s + w.meters, 0), seconds: walks.reduce((s, w) => s + w.seconds, 0) }))
    .sort((a, b) => b.date - a.date);
}
/** What was filled in, each to be drawn when the drawing gets to the piece after it */
function fillsOf(walks) {
  const long = (p) => lengthOf(p.map((c) => new Plane(p[0]).point(c))), total = walks.reduce((s, w) => s + w.meters, 0) || 1, out = [];
  let walked = 0;
  for (const w of walks) for (const piece of w.pieces) {
    const f = w.fills?.length && gapsOf(w).filter((g) => g.to === piece[0][2]).map((g) => fillOf(w, g))[0];
    if (f) out.push({ places: f.places, at: walked / total, meters: long(f.places) });
    walked += long(piece);
  }
  return out;
}
const shown = () => state.days.find((d) => d.date === state.day);

/** Everything is drawn flat around the day (or walk) that is looked at */
let plane = new Plane([0, 0]), shape = null, near = [];
function settle(isKeepingView) {
  const stars = state.recording ? state.recording.stars : shown()?.stars;
  if (!stars?.box) { shape = null; near = []; cityChanged(); return; }
  if (!state.recording || !state.recording.hasPlane) {
    const next = new Plane(middleOf(stars.box));
    if (view.k && isKeepingView) [view.x, view.y] = next.point(plane.place([view.x, view.y]));
    plane = next;
    if (state.recording) state.recording.hasPlane = true;
  }
  shape = onPlane(stars, plane);
  near = state.walks.filter((w) => w.pieces.length && Math.hypot(...plane.point(w.pieces[0][0])) < 30000);
}

// ---- The city ----

const city = { pool: [], lit: [], isWanted: false, turn: 0, at: 0 };
const flat = (lines) => { const path = new Path2D(); for (const l of lines) l.forEach((p, i) => { const [x, y] = plane.point(p); if (i) path.lineTo(x, y); else path.moveTo(x, y); }); return path; };
function cityChanged() { city.key = null; }
function buildCity() {
  const live = state.recording?.pieces || [], given = state.example?.streets;
  city.lit = near.map((w) => { const l = streets.lightOf(w, plane, given); return flat(l ? [...l.streets, ...l.off] : w.pieces); });
  city.pool = streets.pool([...near.flatMap((w) => [...w.pieces.flat(), ...(w.fills || []).flatMap((f) => f.places)]), ...live.flat()], plane, given);
  city.at = now();
  kick();
}
/** Streets are only asked for while the city is shown */
async function wantCity() {
  if (!(state.hasCity || state.scope === 'all') || state.isLoading) return;
  const walks = [...(shown()?.walks || []), ...near], key = `${plane.lat},${plane.lon},${near.length},${state.day}`;
  if (city.key === key && !state.recording) return;
  city.key = key;
  const turn = ++city.turn;
  await streets.readLit();
  if (turn !== city.turn) return;
  buildCity();
  if (state.example) return;
  const live = state.recording?.pieces.flat() || [], places = [...live.filter((_, i) => i % 8 === 0), ...live.slice(-1), ...walks.flatMap((w) => w.pieces.flat())];
  try {
    if (await streets.load(places, 320, () => { if (turn === city.turn) buildCity(); })) el.credit.hidden = !hasCredit();
  } catch {
    city.key = null;
    if (turn === city.turn) tell(navigator.onLine ? 'The streets didn\'t load. Try again in a moment.' : 'The streets need a connection the first time.');
  }
}
const hasCredit = () => (state.hasCity || state.scope === 'all') && !state.example && city.pool.length > 0;

// ---- The view: x and y in metres, k pixels a metre ----

const view = { x: 0, y: 0, k: 0, w: 0, h: 0, middle: 0, px: 1 };
let move = null, glow = 0, dayGlow = 1, insets = [0, 0], fingers = false;
function measure() {
  const box = el.sky.getBoundingClientRect(), p = getComputedStyle(el.probe);
  view.w = box.width; view.h = box.height; view.px = Math.min(3, devicePixelRatio || 1);
  insets = [parseFloat(p.paddingTop) || 0, parseFloat(p.paddingBottom) || 0];
  el.sky.width = Math.round(view.w * view.px); el.sky.height = Math.round(view.h * view.px);
  view.middle = (insets[0] + 150 + view.h - insets[1] - 130) / 2;
}
function fit(points, least, side) {
  const b = boundsOf(points), across = Math.max(b[2] - b[0], least), up = Math.max(b[3] - b[1], least);
  const [x, y] = middleOf(b);
  return { x, y, k: Math.min((view.w - 2 * side) / across, (view.h - insets[0] - insets[1] - 280) / up) };
}
function dayView() {
  if (!shape) return null;
  const points = [...shape.lines, ...shape.fills].flatMap((l) => l.p);
  return state.recording ? fit([...points, ...shape.stars.map((s) => s.p)], 260, 56) : fit(points, 200, 44);
}
function goal() {
  if (state.scope === 'day' || !shape) return dayView();
  const all = near.flatMap((w) => w.pieces.flat().map((p) => plane.point(p))), day = dayView();
  const whole = fit(all.length ? all : shape.lines.flatMap((l) => l.p), 1500, 16);
  return { ...whole, k: Math.min(whole.k, day.k / 2.2) };
}
function fly(isJump) {
  const to = goal();
  if (!to) return;
  if (isJump || !view.k || isStill.matches) { Object.assign(view, to); move = null; } else move = { from: { x: view.x, y: view.y, k: view.k }, to, at: now() };
  kick();
}

// ---- One picture ----

let isDue = false, last = 0;
function kick() { if (!isDue) { isDue = true; requestAnimationFrame(frame); } }
function toward(value, goal, step) { return value + clamp(goal - value, -step, step); }
function frame() {
  isDue = false;
  const t = now(), dt = Math.min(0.1, t - last);
  last = t;
  let isBusy = false;
  if (state.recording && !fingers && shape) {
    const g = dayView();
    if (!view.k) Object.assign(view, g);
    const q = 1 - Math.exp(-dt * 3.2), z = Math.log2(g.k / view.k);
    view.x += (g.x - view.x) * q; view.y += (g.y - view.y) * q; view.k *= 2 ** (z * q);
    isBusy = Math.abs(z) > 0.001 || Math.hypot(g.x - view.x, g.y - view.y) * view.k > 0.2;
  } else if (move) {
    const q = clamp((t - move.at) / 1.1, 0, 1), s = 1 - (1 - q) ** 4, { from: a, to: b } = move;
    // Along a straight zoom, the place it is heading for stays put on the screen
    view.k = a.k * (b.k / a.k) ** s;
    const u = Math.abs(a.k - b.k) < b.k * 1e-6 ? s : (1 / a.k - 1 / view.k) / (1 / a.k - 1 / b.k);
    view.x = a.x + (b.x - a.x) * u; view.y = a.y + (b.y - a.y) * u;
    if (q >= 1) move = null; else isBusy = true;
  }
  const day = dayView(), off = day && !state.recording ? Math.log2(view.k / day.k) : 0, isEnding = state.reveal?.isNew;
  const wantGlow = isEnding ? 0 : state.scope === 'all' || state.hasCity ? 1 : clamp((-0.35 - off) / 1.05, 0, 1);
  const wantDay = state.scope === 'all' ? 0 : clamp((off + 1.4) / 0.9, 0, 1);
  glow = toward(glow, wantGlow, dt / 0.55); dayGlow = toward(dayGlow, wantDay, dt / 0.45);
  if (glow !== wantGlow || dayGlow !== wantDay) isBusy = true;

  const { px, w, h } = view, at = (p) => [w / 2 + (p[0] - view.x) * view.k, view.middle - (p[1] - view.y) * view.k];
  c.setTransform(px, 0, 0, px, 0, 0); c.globalAlpha = 1; c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
  if (view.k) {
    drawCity(c, view, glow, city.pool, city.lit, 1 - 0.45 * dayGlow);
    if (state.reveal && shape) {
      const r = state.reveal, time = r.isNew ? TIMES.new : TIMES.old, since = t - r.at;
      drawReveal(c, view, shape, at, r.isNew, since);
      if (since > time.wait + time.length + time.after) { state.reveal = null; words(); }
      isBusy = true;
    } else if (shape) drawShape(c, shape, at, 1, null, dayGlow);
    if (state.showsReadings) {
      c.globalAlpha = 1;
      for (const walk of state.recording ? [state.recording] : shown()?.walks || []) for (const f of walk.fixes) {
        const [x, y] = at(plane.point([f.lat, f.lon])); c.fillStyle = f.accuracy > 65 ? '#8b8f92' : '#099197'; c.fillRect(x - 1.25, y - 1.25, 2.5, 2.5);
      }
    }
  }
  if (isBusy) kick();
}

// ---- What it says ----

const icons = {
  city: '<svg viewBox="0 0 24 24"><path d="M3 6.6 9 4l6 2.6L21 4v13.4L15 20l-6-2.6L3 20zM9 4v13.4M15 6.6V20"/></svg>',
  out: '<svg viewBox="0 0 24 24"><path d="M14.500 4H20v5.500M20 4l-6 6M9.500 20H4v-5.500M4 20l6-6"/></svg>',
  in: '<svg viewBox="0 0 24 24"><path d="M19.500 10H14V4.500M14 10l6-6M4.500 14H10v5.500M10 14l-6 6"/></svg>',
};
const dayName = (date, isLong) => {
  const days = Math.round((midnight(clock()) - date) / 864e5), d = new Date(date);
  if (!isLong && days <= 1) return days === 0 ? 'Today' : 'Yesterday';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(isLong || d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
};
const hour = (t) => new Date(t * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
let said = '';
function words() {
  const r = state.recording, day = shown(), hasWalks = state.walks.length > 0;
  document.body.classList.toggle('walking', !!r);
  document.body.classList.toggle('hush', !!state.reveal?.isNew);
  document.body.classList.toggle('loading', state.isLoading);
  let big = '', small = [];
  if (r) {
    const quiet = clock() - (r.goodAt || r.start), time = say.time(clock() - r.start + (state.example ? r.ahead : 0));
    big = say.meters(r.meters);
    small = state.example ? [say.time(r.seconds)] : !r.goodAt ? ['Finding you'] : quiet > 15 ? [time, `No GPS for ${quiet < 60 ? `${Math.floor(quiet)} s` : `${Math.floor(quiet / 60)} min`}`] : [time];
  } else if (state.scope === 'all') { big = 'Every walk'; small = [say.meters(state.walks.reduce((s, w) => s + w.meters, 0)), state.walks.length === 1 ? '1 walk' : `${state.walks.length} walks`]; }
  else if (day) { big = dayName(day.date); small = [say.meters(day.meters), say.time(day.seconds)]; const filled = day.stars.fills.reduce((s, f) => s + f.meters, 0); if (filled) small.push(`${say.meters(filled)} filled in`); }
  const key = [big, ...small].join('|');
  if (key !== said) { said = key; el.big.textContent = big; el.small.replaceChildren(...small.map((s) => Object.assign(document.createElement('span'), { textContent: s }))); }
  el.main.textContent = !r ? 'Go for a walk' : r.isArmed ? 'Tap again to end' : 'End walk';
  el.main.classList.toggle('filled', !r || !!r.isArmed);
  el.main.disabled = state.isLoading;
  el.calendar.hidden = !hasWalks;
  el.city.hidden = !hasWalks && !r;
  el.city.setAttribute('aria-pressed', state.hasCity || state.scope === 'all');
  el.whole.classList.toggle('gone', !!r || !hasWalks || !(state.hasCity || state.scope === 'all'));
  const whole = state.scope === 'day' ? 'Whole city' : 'Back to the walk';
  if (el.whole.getAttribute('aria-label') !== whole) { el.whole.innerHTML = state.scope === 'day' ? icons.out : icons.in; el.whole.setAttribute('aria-label', whole); }
  el.example.hidden = hasWalks || !!r || state.isLoading;
  el.credit.hidden = !hasCredit();
}
let undo = null, noticeEnds = 0;
function tell(text, name, act, seconds = name ? 8 : 5) {
  clearTimeout(noticeEnds);
  el.notice.replaceChildren(Object.assign(document.createElement('span'), { textContent: text }));
  if (name) { const b = Object.assign(document.createElement('button'), { textContent: name }); b.onclick = () => { hush(); act(); }; el.notice.append(b); }
  el.notice.classList.add('is-shown');
  if (seconds < Infinity) noticeEnds = setTimeout(hush, seconds * 1000);
}
function hush() { clearTimeout(noticeEnds); el.notice.classList.remove('is-shown'); undo = null; }

/** One question at a time: [name, act, kind] for each button */
function ask(title, text, buttons) {
  const box = $('#question');
  box.querySelector('h2').textContent = title; box.querySelector('p').textContent = text;
  box.querySelector('div').replaceChildren(...buttons.map(([name, act, kind]) => { const b = Object.assign(document.createElement('button'), { textContent: name, className: kind || '' }); b.onclick = () => { box.close(); act?.(); }; return b; }));
  box.oncancel = (e) => { e.preventDefault(); box.querySelector('div').lastElementChild.click(); };
  if (!box.open) box.showModal();
}

// ---- Looking around ----

function show(date, isNew) {
  state.day = date; state.scope = 'day';
  const hadView = !!view.k;
  settle(true);
  fly(!hadView);
  state.reveal = isStill.matches || !shape ? null : { at: now(), isNew: !!isNew };
  words(); wantCity(); kick();
}
function toggleCity() {
  state.reveal = null;
  if (state.hasCity || state.scope === 'all') { state.hasCity = false; if (state.scope === 'all') { state.scope = 'day'; fly(); } } else state.hasCity = true;
  words(); wantCity(); kick();
}
function toggleWhole() {
  state.reveal = null;
  if (state.scope === 'day') { state.scope = 'all'; state.hasCity = true; } else state.scope = 'day';
  words(); wantCity(); fly();
}

// ---- Filling a gap, only when asked to ----

const openGaps = (day) => day.walks.flatMap((w) => gapsOf(w).filter((g) => !fillOf(w, g)).map((g) => [w, g]));
async function fillIn() {
  const day = shown(), gaps = openGaps(day), changed = new Set();
  let straight = 0;
  tell(gaps.length === 1 ? 'Filling in the gap' : 'Filling in the gaps', null, null, Infinity);
  try {
    for (const [walk, gap] of gaps) {
      const flat = new Plane(gap.a), b = flat.point(gap.b), n = Math.ceil(Math.hypot(...b) / 400), between = [];
      for (let i = 0; i <= n; i++) between.push(flat.place([b[0] * i / n, b[1] * i / n]));
      if (!state.example) await streets.load(between, 400);
      const found = way([0, 0], b, state.example ? state.example.streets.map((s) => s.line.map((c) => flat.point(c))) : streets.linesAround(between, 400, flat));
      if (!found) straight++;
      (walk.fills ||= []).push({ from: gap.from, to: gap.to, places: (found || [[0, 0], b]).map((p) => flat.place(p)) });
      changed.add(walk);
    }
  } catch { tell('The streets need a connection to fill this in.'); }
  for (const w of changed) if (!state.example) save(() => store.head({ id: w.id, start: w.start, end: w.end, fills: w.fills }));
  if (!changed.size) return;
  sort(); cityChanged();
  if (state.day === day.date) show(day.date);
  tell(straight ? 'No street joins the two ends, so the dots go straight' : gaps.length === 1 ? 'Gap filled in along the streets' : `${gaps.length} gaps filled in along the streets`, 'Undo', () => unfill(day.date));
}
function unfill(date) {
  for (const w of state.days.find((d) => d.date === date)?.walks || []) if (w.fills?.length) { w.fills = []; if (!state.example) save(() => store.head({ id: w.id, start: w.start, end: w.end })); }
  sort(); cityChanged(); show(date);
}

// ---- Walking ----

let writing = Promise.resolve();
function save(act) { writing = writing.then(act).catch(() => { if (!save.hasFailed) { save.hasFailed = true; ask('Starwalk can\'t save', 'Free some storage on this iPhone. Until then, new parts of a walk can be lost.', [['OK']]); } }); return writing; }

const recorder = new Recorder({
  onFix(f) {
    const r = state.recording;
    if (!r) return;
    r.fixes.push(f);
    if (f.accuracy <= 65) r.goodAt = clock();
    if (!state.example) save(() => store.fix(r.id, f));
    drawSoon();
  },
  onEvent(e) { const r = state.recording; if (r) { r.events.push(e); if (!state.example) save(() => store.event(r.id, e)); } },
  onTrouble(kind) {
    if (!state.recording) return;
    if (kind === 'refused') refused();
    if (kind === 'sleepy') tell('Your iPhone won\'t keep the screen on. Touch it now and then.', null, null, Infinity);
    if (kind === 'awake' && el.notice.textContent.includes('keep the screen on')) hush();
  },
  onSoon() { words(); kick(); },
});
setInterval(() => {
  const r = state.recording;
  if (!r || document.hidden) return;
  words();
  if (!state.example && !r.goodAt && !r.isTold && clock() - r.start > 25 && r.fixes.length > 2) {
    r.isTold = true;
    tell('Your place is only roughly known. Turn on Precise Location for Safari Websites, in the iPhone\'s Settings under Location Services.', 'OK', () => {}, 30);
  }
}, 1000);

/** Works the line out again, at most once a second, and less often once a walk is very long */
let drawTimer = 0, drawnAt = 0;
function drawSoon() {
  if (drawTimer) return;
  const every = state.example ? 0.06 : Math.max(0.9, state.recording.fixes.length / 4000);
  drawTimer = setTimeout(() => { drawTimer = 0; drawnAt = now(); drawLive(); }, Math.max(0, (drawnAt + every - now()) * 1000));
}
function drawLive() {
  const r = state.recording;
  if (!r) return;
  const t = track(r.fixes);
  r.meters = t.length; r.pieces = t.pieces; r.seconds = (r.fixes.at(-1)?.time ?? r.start) - r.start;
  // Before there is a line, there is the star where they stand
  const good = r.fixes.findLast((f) => f.accuracy <= 65);
  if (t.pieces.length) r.stars = constellation(t.pieces);
  else if (good) r.stars = { box: [good.lat, good.lon, good.lat, good.lon], lines: [], stars: [{ place: [good.lat, good.lon], size: 1, isLast: true, at: 0 }] };
  if (r.stars) settle(true);
  words(); kick();
  if (state.hasCity && now() - city.at > (state.example ? 1 : 12)) wantCity();
}

function start() {
  if (state.recording || state.isLoading) return;
  const hasView = view.k && state.example;
  hush();
  state.reveal = null; state.scope = 'day'; move = null;
  const t = clock();
  state.recording = { id: crypto.randomUUID().toUpperCase(), start: t, end: null, fixes: [], events: [], pieces: [], meters: 0, seconds: 0 };
  shape = null;
  if (!hasView) view.k = 0;
  if (state.example) { playExample(); words(); return; }
  save(() => store.head(state.recording));
  navigator.storage?.persist?.().catch(() => {});
  recorder.note('started', matchMedia('(display-mode: standalone)').matches ? 'home screen' : 'browser');
  recorder.start();
  words(); kick();
}
function resume(walk) {
  state.recording = Object.assign(walk, { end: null, pieces: [], meters: 0, goodAt: null });
  recorder.note('opened again', Math.round(clock() - (walk.fixes.at(-1)?.time ?? walk.start)));
  recorder.start();
  drawLive(); words();
}
function press() {
  const r = state.recording;
  if (!r) { start(); return; }
  if (!r.isArmed) { r.isArmed = true; ring(); clearTimeout(press.timer); press.timer = setTimeout(() => { r.isArmed = false; words(); }, 4000); words(); return; }
  finish();
}
function finish(end = clock()) {
  const r = state.recording;
  if (!r) return;
  clearTimeout(press.timer); clearTimeout(drawTimer); drawTimer = 0; clearInterval(playExample.timer);
  if (!state.example) { recorder.note('ended'); recorder.stop(); hush(); }
  state.recording = null;
  keep(Object.assign(r, { end: state.example ? r.fixes.at(-1)?.time ?? end : end }), true);
}
/** A walk that is over: kept when there's something to draw */
function keep(walk, isNew) {
  const { id, start, end, fixes, events } = walk, w = worked({ id, start, end, fixes, events });
  if (w.meters < 20) {
    if (!state.example) save(() => store.delete([id]));
    const day = state.days[0];
    if (day) show(day.date); else { shape = null; view.k = 0; words(); kick(); }
    ask('That walk was too short to draw', 'It came to under 20 meters, so it wasn\'t kept.', state.example ? [['OK']] : [['Share a report', () => hand('Starwalk report.txt', reportOf([w], VERSION))], ['OK']]);
    return;
  }
  if (!state.example) save(() => store.head({ id, start, end }));
  state.walks.push(w); sort(); cityChanged();
  show(midnight(start), isNew);
  const missing = gapsOf(w), minutes = missing.reduce((s, g) => s + g.to - g.from, 0);
  if (missing.length) setTimeout(() => { if (state.walks.includes(w) && !state.recording && !w.fills?.length) tell(`${minutes < 90 ? `${Math.round(minutes)} s` : say.time(minutes)} of this walk ${minutes >= 120 || minutes < 90 ? 'are' : 'is'} missing`, missing.length === 1 ? 'Fill it in' : 'Fill them in', fillIn, 12); }, isStill.matches ? 0 : (TIMES.new.wait + TIMES.new.length + TIMES.new.after) * 1000);
}
function refused() {
  const r = state.recording;
  if (r && !r.fixes.length) { recorder.stop(); state.recording = null; save(() => store.delete([r.id])); const day = state.days[0]; if (day) show(day.date); else { words(); kick(); } }
  ask('Starwalk needs your location to draw a walk', 'In the iPhone\'s Settings, open Privacy & Security, Location Services, Safari Websites. Choose While Using the App and turn on Precise Location. Then close Starwalk and open it again.', [['OK']]);
}

// ---- The example ----

async function openExample() {
  const { CITY, ORIGIN } = await import('./example.js'), home = new Plane(ORIGIN), today = midnight(clock()) / 1000;
  const places = (line) => { const out = []; for (let i = 0; i < line.length; i += 2) out.push(home.place([line[i], line[i + 1]])); return out; };
  state.example = { next: CITY.next, home, streets: CITY.streets.map((s) => ({ line: places(s.line), wide: !!s.wide, faint: false })) };
  state.kept = state.walks;
  state.walks = CITY.walks.map((w, i) => {
    const day = new Date(today * 1000); day.setDate(day.getDate() - w.daysAgo); day.setMinutes(w.minute);
    const begin = Math.min(day.getTime() / 1000, clock() - w.seconds - 600), pieces = w.lines.map(places);
    return { id: `example-${i}`, start: begin, end: begin + w.seconds, fixes: [], events: [], pieces, seconds: w.seconds, meters: pieces.reduce((s, p) => s + p.slice(1).reduce((t, b, k) => t + Math.hypot(...new Plane(p[k]).point(b)), 0), 0) };
  });
  leave();
}
function closeExample() { for (const w of state.walks) streets.forget(w.id); state.example = null; state.walks = state.kept; leave(); }
function leave() {
  Object.assign(state, { recording: null, reveal: null, scope: 'day', hasCity: false });
  view.k = 0; glow = 0; city.pool = []; city.lit = []; cityChanged(); sort();
  if (state.days.length) show(state.days[0].date); else { shape = null; words(); kick(); }
}
/** A walk along the made-up streets, 60 times as fast, with readings that wander as GPS does */
function playExample() {
  const { next, home } = state.example, line = [], r = state.recording;
  for (let i = 0; i < next.length; i += 2) line.push([next[i], next[i + 1]]);
  let walked = 0, i = 1, before = 0, off = [0, 0], time = r.start;
  const bell = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2;
  const step = () => {
    const long = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    if (walked - before > long) { before += long; if (++i >= line.length) { i = line.length - 1; clearInterval(playExample.timer); return; } step(); return; }
    const q = (walked - before) / long, a = line[i - 1], b = line[i];
    off = off.map((o) => o * 0.96 + bell() * 0.9);
    const [lat, lon] = home.place([a[0] + (b[0] - a[0]) * q + off[0], a[1] + (b[1] - a[1]) * q + off[1]]);
    recorder.onFix({ time: (time += 1), lat, lon, accuracy: 6, speed: 1.35, course: -1, altitude: 0 });
    walked += 1.35;
  };
  step();
  playExample.timer = setInterval(() => { if (!document.hidden) for (let n = 0; n < 6; n++) step(); }, 100);
}

// ---- The menu, the calendar, how it went ----

function menu() {
  const day = state.scope === 'day' ? shown() : null, items = [], add = (name, act, kind) => items.push(Object.assign(document.createElement('button'), { textContent: name, className: kind || '', onclick: act }));
  if (day) {
    const n = openGaps(day).length;
    if (n) add(n === 1 ? 'Fill in the gap' : `Fill in ${n} gaps`, fillIn);
    if (day.stars.fills.length) add(day.stars.fills.length === 1 ? 'Take out the filled part' : 'Take out the filled parts', () => unfill(state.day));
  }
  if (state.example) add('Close the example', closeExample);
  else {
    if (day) add('How it went', () => openSheet('went'));
    if (state.walks.length) add('Save a backup', () => hand('Starwalk backup.json', writeBackup(state.walks), 'application/json'));
    add('Restore a backup', () => $('#file').click());
    add('Open the example', openExample);
    if (day) for (const w of day.walks) add(`Delete the walk at ${hour(w.start)}`, () => remove([w]), 'risky');
    if (state.walks.length > 1) add('Delete every walk', () => ask('Delete every walk?', 'Save a backup first if you may want them later. You can undo this for 8 seconds.', [[`Delete ${state.walks.length} walks`, () => remove([...state.walks]), 'risky'], ['Cancel']]), 'risky');
  }
  el.menu.replaceChildren(...items);
  el.menu.togglePopover ? el.menu.togglePopover() : el.menu.toggleAttribute('open');
}
function remove(walks) {
  const ids = new Set(walks.map((w) => w.id)), day = state.day, was = state.walks;
  state.walks = was.filter((w) => !ids.has(w.id)); sort(); cityChanged();
  ids.forEach(streets.forget);
  save(() => store.delete([...ids]));
  if (state.days.length) show((state.days.find((d) => d.date <= day) || state.days.at(-1)).date); else { state.scope = 'day'; state.hasCity = false; shape = null; city.pool = []; city.lit = []; }
  words(); kick();
  tell(walks.length === 1 ? 'Walk deleted' : `${walks.length} walks deleted`, 'Undo', () => {
    for (const w of walks) save(() => store.write({ id: w.id, start: w.start, end: w.end, fills: w.fills || [], fixes: w.fixes, events: w.events }));
    state.walks = [...state.walks, ...walks]; sort(); cityChanged(); show(day);
  });
}
$('#file').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let walks;
  try { walks = readBackup(await file.text()); } catch (error) {
    ask('Nothing was restored', error.message === 'newer' ? 'A newer version of Starwalk made this file. Update Starwalk, then restore it.' : 'This file isn\'t a Starwalk backup. Your walks haven\'t changed.', [['OK']]);
    return;
  }
  const have = new Set(state.walks.map((w) => w.id)), fresh = walks.filter((w) => !have.has(w.id) && w.fixes.length).map((w) => worked({ ...w, end: w.end ?? w.fixes.at(-1).time, events: [] })).filter((w) => w.pieces.length);
  for (const w of fresh) save(() => store.write({ id: w.id, start: w.start, end: w.end, fills: w.fills, fixes: w.fixes, events: [] }));
  state.walks.push(...fresh); sort(); cityChanged();
  if (fresh.length) show(state.days[0].date);
  words();
  tell(fresh.length === 0 ? 'Every walk in this backup is already here' : fresh.length === 1 ? '1 walk restored' : `${fresh.length} walks restored`);
};

const sheet = $('#sheet');
function openSheet(kind) {
  const body = sheet.querySelector('.body');
  body.replaceChildren(...(kind === 'went' ? went() : months()));
  sheet.setAttribute('aria-label', kind === 'went' ? 'How it went' : 'Calendar');
  if (!sheet.open) sheet.showModal();
  body.scrollTop = kind === 'went' ? 0 : 1e7;
}
function closeSheet() {
  if (!sheet.open || sheet.classList.contains('closing')) return;
  sheet.style.transform = '';
  sheet.classList.add('closing');
  setTimeout(() => { sheet.classList.remove('closing'); sheet.close(); }, 260);
}
function months() {
  const out = [], days = new Map(state.days.map((d) => [d.date, d])), end = new Date(), m = new Date(Math.min(state.days.at(-1).date, end)), today = midnight(clock());
  m.setDate(1); m.setHours(0, 0, 0, 0);
  for (; m <= end; m.setMonth(m.getMonth() + 1)) {
    const part = document.createElement('section'), grid = document.createElement('div');
    grid.className = 'days';
    part.append(Object.assign(document.createElement('h2'), { textContent: m.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) }), grid);
    for (let i = 0; i < m.getDay(); i++) grid.append(document.createElement('span'));
    for (let n = 1; n <= new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(); n++) {
      const date = new Date(m.getFullYear(), m.getMonth(), n).getTime(), day = days.get(date), b = document.createElement('button');
      b.append(Object.assign(document.createElement('em'), { textContent: n }));
      b.className = `${day ? 'has' : ''} ${date === today ? 'today' : ''}`;
      b.disabled = !day;
      if (day) {
        const t = document.createElement('canvas'), p = new Plane(middleOf(day.stars.box)); t.width = 38 * 3; t.height = 36 * 3;
        const k = t.getContext('2d'); k.scale(3, 3); drawSmall(k, 38, 36, onPlane(day.stars, p));
        b.append(t); b.setAttribute('aria-label', dayName(date, true)); b.onclick = () => { closeSheet(); show(date); };
      }
      grid.append(b);
    }
    out.push(part);
  }
  out.push(Object.assign(document.createElement('p'), { className: 'version', textContent: `Starwalk ${VERSION}` }));
  return out;
}
function went() {
  const day = shown(), out = [Object.assign(document.createElement('h2'), { textContent: 'How it went' })], long = (s) => (s < 60 ? `${Math.round(s)} s` : say.time(s) === '1 min' || s < 3600 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : say.time(s));
  for (const w of [...day.walks].reverse()) {
    const h = howItWent(w), part = document.createElement('section'), rows = [
      ['GPS readings', h.weak ? `${h.readings}, ${h.weak} too weak` : `${h.readings}`],
      ['Half of them within', h.accuracy === null ? 'None' : `${Math.round(h.accuracy)} m`],
      ['Longest without GPS', long(h.longest)],
      ['Gaps in the line', `${h.breaks}`],
      ...(w.events.length ? [['Off the screen', h.away ? `${h.away === 1 ? 'once' : `${h.away} times`}, ${long(h.awayFor)}` : 'Never'], ['Screen kept on', h.keptOn ? 'Yes' : 'No'], ...(h.reopened ? [['Closed and opened again', h.reopened === 1 ? 'once' : `${h.reopened} times`]] : [])] : []),
    ];
    if (day.walks.length > 1) part.append(Object.assign(document.createElement('h3'), { textContent: hour(w.start) }));
    const list = document.createElement('dl');
    for (const [name, value] of rows) { const row = document.createElement('div'); row.append(Object.assign(document.createElement('dt'), { textContent: name }), Object.assign(document.createElement('dd'), { textContent: value })); list.append(row); }
    part.append(list); out.push(part);
  }
  const label = document.createElement('label'), box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: state.showsReadings });
  box.setAttribute('switch', ''); box.onchange = () => { state.showsReadings = box.checked; kick(); };
  label.append('Show every reading', box);
  const share = Object.assign(document.createElement('button'), { className: 'wide', textContent: 'Share a report' });
  share.onclick = () => hand('Starwalk report.txt', reportOf(day.walks, VERSION));
  out.push(label, share, Object.assign(document.createElement('p'), { className: 'note', textContent: 'The report has the shape of the walk, in meters from where it started. It doesn\'t say where that is.' }));
  return out;
}
{ // The sheet follows a finger down from its top
  let from = null, by = 0;
  sheet.addEventListener('pointerdown', (e) => { if (e.target.closest('.grab')) { from = e.clientY; by = 0; sheet.setPointerCapture(e.pointerId); } else if (e.target === sheet) closeSheet(); });
  sheet.addEventListener('pointermove', (e) => { if (from !== null) { by = Math.max(0, e.clientY - from); sheet.style.transform = `translateY(${by}px)`; } });
  const up = () => { if (from === null) return; from = null; if (by > 90 || by < 4) closeSheet(); else sheet.style.transform = ''; };
  sheet.addEventListener('pointerup', up); sheet.addEventListener('pointercancel', up);
  sheet.addEventListener('cancel', (e) => { e.preventDefault(); closeSheet(); });
}

// ---- Fingers: drag, pinch or wheel; a tap on a walked street opens its day ----

{
  const on = new Map(), isBusy = () => state.recording || state.reveal?.isNew || !shape;
  let gap = 0, moved = 0, wheel = 0;
  const place = (e) => { const b = el.sky.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const zoom = (by, [x, y]) => {
    const wx = view.x + (x - view.w / 2) / view.k, wy = view.y - (y - view.middle) / view.k;
    view.k = clamp(view.k * by, 0.002, 6);
    view.x = wx - (x - view.w / 2) / view.k; view.y = wy + (y - view.middle) / view.k;
  };
  const letGo = () => { move = null; if (state.reveal) { state.reveal = null; words(); } kick(); };
  const rest = () => {
    if (state.scope !== 'day') return;
    const off = Math.log2(view.k / dayView().k);
    if (off < -0.7) { state.scope = 'all'; state.hasCity = true; words(); wantCity(); if (off > -1.4) fly(); } else if (off < 0.3 && !state.hasCity) fly();
  };
  el.sky.addEventListener('pointerdown', (e) => { el.sky.setPointerCapture(e.pointerId); on.set(e.pointerId, place(e)); if (on.size === 1) moved = 0; gap = 0; });
  el.sky.addEventListener('pointermove', (e) => {
    const was = on.get(e.pointerId), is = place(e);
    if (!was) return;
    on.set(e.pointerId, is);
    moved += Math.hypot(is[0] - was[0], is[1] - was[1]);
    if (moved < 6 || isBusy()) return;
    letGo();
    view.x -= (is[0] - was[0]) / view.k / on.size; view.y += (is[1] - was[1]) / view.k / on.size;
    if (on.size === 2) { const [a, b] = [...on.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) zoom(d / gap, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); gap = d; }
    // The streets are needed as soon as the city begins to show
    if (state.scope === 'day' && !state.hasCity && !city.key && view.k < dayView().k * 0.78) { state.scope = 'all'; wantCity(); state.scope = 'day'; }
  });
  const up = (e) => {
    if (!on.delete(e.pointerId)) return;
    gap = 0;
    if (on.size) return;
    if (moved < 6 && e.type === 'pointerup') tap(place(e)); else if (!isBusy()) rest();
  };
  el.sky.addEventListener('pointerup', up); el.sky.addEventListener('pointercancel', up);
  el.sky.addEventListener('wheel', (e) => { if (isBusy()) return; e.preventDefault(); letGo(); zoom(2 ** (-e.deltaY * (e.ctrlKey ? 0.012 : 0.0022)), place(e)); clearTimeout(wheel); wheel = setTimeout(rest, 160); }, { passive: false });
  function tap(p) {
    if (state.reveal) { state.reveal = null; words(); kick(); return; }
    if (state.scope !== 'all' || state.recording) return;
    let best = 24, found = null;
    for (const w of near) for (const l of w.pieces) l.forEach((q, i) => {
      if (!i) return;
      const at = (s) => { const [x, y] = plane.point(s); return [view.w / 2 + (x - view.x) * view.k, view.middle - (y - view.y) * view.k]; };
      const a = at(l[i - 1]), b = at(q), dx = b[0] - a[0], dy = b[1] - a[1], t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      const d = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
      if (d < best) { best = d; found = w; }
    });
    if (found) show(midnight(found.start));
  }
}

// ---- Beginning ----

el.city.innerHTML = icons.city;
el.main.onclick = press;
el.city.onclick = toggleCity;
el.whole.onclick = toggleWhole;
el.calendar.onclick = () => openSheet('calendar');
el.example.onclick = openExample;
el.more.onclick = menu;
el.notice.onclick = (e) => { if (e.target.tagName !== 'BUTTON') hush(); };
el.menu.addEventListener('click', () => (el.menu.hidePopover ? el.menu.hidePopover() : el.menu.removeAttribute('open')));
addEventListener('resize', () => { measure(); fly(true); kick(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { measure(); if (!state.recording) { sort(); words(); } drawLive(); kick(); reloadSoon(); } });

async function begin() {
  measure(); words();
  let all = [];
  try { all = await store.load(); } catch { ask('Your walks can\'t be read', 'Close Starwalk and open it again. Nothing was deleted.', [['OK']]); }
  const open = all.filter((w) => w.end == null);
  state.walks = all.filter((w) => w.end != null).map(worked).filter((w) => w.pieces.length);
  sort();
  state.isLoading = false;
  const unfinished = open.pop();
  // An older one that was never ended either: it ends where its readings do
  for (const w of open) close(w, true);
  if (!unfinished) { if (state.days.length) show(state.days[0].date); else { words(); kick(); } return; }
  const seen = unfinished.fixes.at(-1)?.time ?? unfinished.start;
  if (clock() - seen < 600) { resume(unfinished); return; }
  if (state.days.length) show(state.days[0].date);
  words();
  if (!unfinished.fixes.length) { save(() => store.delete([unfinished.id])); return; }
  ask('Are you still on your walk?', `Starwalk closed at ${hour(seen)}, before you ended the walk.`, [['Keep walking', () => resume(unfinished)], [`End it at ${hour(seen)}`, () => close(unfinished)]]);
}
function close(walk, isQuiet) {
  const end = walk.fixes.at(-1)?.time;
  if (isQuiet) { const w = worked({ ...walk, end }); if (w.pieces.length) { state.walks.push(w); sort(); save(() => store.head({ id: w.id, start: w.start, end })); } else save(() => store.delete([walk.id])); return; }
  keep({ ...walk, end }, true);
}

// A new version waits until nothing can be interrupted
let isStale = false;
function reloadSoon() { if (isStale && !state.recording && !state.example && !sheet.open && !$('#question').open && !undo && !state.reveal) location.reload(); }
if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') {
  const had = !!navigator.serviceWorker?.controller;
  navigator.serviceWorker?.addEventListener('controllerchange', () => { if (had) isStale = true; });
  navigator.serviceWorker?.register('./sw.js', { updateViaCache: 'none' }).then((r) => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !state.recording) r.update().catch(() => {}); });
  }).catch(() => {});
}
globalThis.starwalk = { state, view, version: VERSION }; // for the tests
begin();
