// The same math as the iPhone app's StarwalkCore (Core/Sources), carried over line by line. Change them together:
// tests/core.test.mjs compares the two on made-up walks. Places are [lat, lon]; points are [x, y] in metres, east and north.

export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export function distanceToLine(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  if (l2 === 0) return distance(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}
export const lengthOf = (line) => { let sum = 0; for (let i = 1; i < line.length; i++) sum += distance(line[i - 1], line[i]); return sum; };

/** A flat map of the ground around one place, good to a few metres over a city */
export class Plane {
  static perLat = 111195;
  constructor([lat, lon]) { this.lat = lat; this.lon = lon; this.perLon = Plane.perLat * Math.max(0.01, Math.cos(lat * Math.PI / 180)); }
  point([lat, lon]) {
    let d = lon - this.lon;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    return [d * this.perLon, (lat - this.lat) * Plane.perLat];
  }
  place([x, y]) {
    let lon = this.lon + x / this.perLon;
    if (lon > 180) lon -= 360;
    if (lon < -180) lon += 360;
    return [this.lat + y / Plane.perLat, lon];
  }
}

/** The smallest box around points or places: [min, min, max, max] */
export function boundsOf(points) {
  if (!points.length) return null;
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b;
}
export const middleOf = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];

/** The points a line needs to stay within `tolerance` of all of them (Douglas-Peucker), with how far off it would be without each */
export function corners(points, tolerance) {
  if (points.length < 2) return points.length ? [[0, Infinity]] : [];
  const kept = [[0, Infinity], [points.length - 1, Infinity]], open = [[0, points.length - 1]];
  while (open.length) {
    const [from, to] = open.pop();
    if (to - from <= 1) continue;
    let worst = 0, at = from;
    for (let i = from + 1; i < to; i++) { const d = distanceToLine(points[i], points[from], points[to]); if (d > worst) { worst = d; at = i; } }
    if (worst <= tolerance) continue;
    kept.push([at, worst]);
    open.push([from, at], [at, to]);
  }
  return kept.sort((a, b) => a[0] - b[0]);
}

// ---- The line of a walk, from its raw readings (Track.swift) ----

export const LIMIT = { accuracy: 65, silence: 30, blind: 45, jump: 25, agreeing: 5, ride: 7, rideTime: 15, stay: 15, stayTime: 50, tolerance: 2.5, shortest: 15 };

const variance = (fix) => { const s = Math.max(3, fix.accuracy); return s * s * 1.5; };
function predict(s, dt) {
  const q = 0.12;
  return { time: s.time + dt, x: s.x + s.vx * dt, y: s.y + s.vy * dt, vx: s.vx, vy: s.vy,
    pp: s.pp + 2 * dt * s.pv + dt * dt * s.vv + q * dt * dt * dt / 3, pv: s.pv + dt * s.vv + q * dt * dt / 2, vv: s.vv + q * dt };
}

function follow(fixes, plane) {
  const runs = [];
  let run = [], odd = [];
  const start = (p, fix) => {
    if (run.length) runs.push(run);
    const s = { time: fix.time, x: p[0], y: p[1], vx: 0, vy: 0, pp: variance(fix), pv: 0, vv: 2 };
    run = [[s, s]];
  };
  const take = (p, fix, a) => {
    const s = a.pp + variance(fix), kp = a.pp / s, kv = a.pv / s, ox = p[0] - a.x, oy = p[1] - a.y;
    run.push([a, { time: fix.time, x: a.x + ox * kp, y: a.y + oy * kp, vx: a.vx + ox * kv, vy: a.vy + oy * kv,
      pp: (1 - kp) * a.pp, pv: (1 - kp) * a.pv, vv: a.vv - kv * a.pv }]);
  };
  for (const fix of fixes) {
    if (!(fix.accuracy > 0 && fix.accuracy <= LIMIT.accuracy) || Math.abs(fix.lat) > 90) continue;
    const p = plane.point([fix.lat, fix.lon]);
    if (!run.length) { start(p, fix); continue; }
    const last = run[run.length - 1][1], dt = fix.time - last.time;
    if (!(dt > 0.05)) continue;
    if (dt > LIMIT.silence && !odd.length) {
      if (distance(p, [last.x, last.y]) > LIMIT.blind + fix.accuracy) start(p, fix);
      else take(p, fix, { ...last, time: fix.time, vx: 0, vy: 0, pv: 0, vv: 2, pp: last.pp + 100 });
      continue;
    }
    const ahead = predict(last, dt), off = distance(p, [ahead.x, ahead.y]);
    if (off > LIMIT.jump && off * off > 12 * (ahead.pp + variance(fix))) {
      if (odd.length) {
        const [q, before] = odd[odd.length - 1];
        if (distance(p, q) > 4 * Math.max(1, fix.time - before.time) + fix.accuracy) odd = [];
      }
      odd.push([p, fix]);
      if (odd.length >= LIMIT.agreeing) {
        const there = odd;
        odd = [];
        start(...there[0]);
        for (const [q, f] of there.slice(1)) { const s = run[run.length - 1][1]; take(q, f, predict(s, f.time - s.time)); }
      }
      continue;
    }
    odd = [];
    take(p, fix, ahead);
  }
  if (run.length) runs.push(run);
  return runs;
}

function smooth(run) {
  const out = run.map(([, s]) => ({ ...s }));
  for (let i = out.length - 2; i >= 0; i--) {
    const s = run[i][1], n = run[i + 1][0], later = out[i + 1], dt = n.time - s.time, det = n.pp * n.vv - n.pv * n.pv;
    if (!(det > 1e-9 && dt <= LIMIT.silence)) continue;
    const a = s.pp + dt * s.pv, b = s.pv, c = s.pv + dt * s.vv, d = s.vv;
    const c00 = (a * n.vv - b * n.pv) / det, c01 = (b * n.pp - a * n.pv) / det, c10 = (c * n.vv - d * n.pv) / det, c11 = (d * n.pp - c * n.pv) / det;
    const dx = later.x - n.x, dy = later.y - n.y, ex = later.vx - n.vx, ey = later.vy - n.vy;
    out[i].x = s.x + dx * c00 + ex * c01; out[i].y = s.y + dy * c00 + ey * c01;
    out[i].vx = s.vx + dx * c10 + ex * c11; out[i].vy = s.vy + dy * c10 + ey * c11;
  }
  return out;
}

function withoutRides(states) {
  const speed = states.map((s) => Math.hypot(s.vx, s.vy)), fast = new Array(states.length).fill(false);
  for (let i = 0; i < states.length;) {
    if (!(speed[i] > LIMIT.ride)) { i++; continue; }
    let end = i;
    while (end + 1 < states.length && speed[end + 1] > LIMIT.ride) end++;
    if (states[end].time - states[i].time >= LIMIT.rideTime) {
      let from = i, to = end;
      while (from > 0 && speed[from - 1] > 3) from--;
      while (to + 1 < states.length && speed[to + 1] > 3) to++;
      fast.fill(true, from, to + 1);
      i = to + 1;
    } else i = end + 1;
  }
  const parts = [[]];
  states.forEach((s, k) => {
    if (fast[k]) { if (parts[parts.length - 1].length) parts.push([]); } else parts[parts.length - 1].push([s.x, s.y, s.time]);
  });
  return parts.filter((p) => p.length);
}

function withoutStays(line) {
  const out = [];
  for (let i = 0; i < line.length;) {
    let j = i;
    while (j + 1 < line.length && distance(line[j + 1], line[i]) < LIMIT.stay) j++;
    if (line[j][2] - line[i][2] >= LIMIT.stayTime) {
      let x = 0, y = 0;
      for (let k = i; k <= j; k++) { x += line[k][0]; y += line[k][1]; }
      out.push([x / (j - i + 1), y / (j - i + 1), line[j][2]]);
      i = j + 1;
    } else out.push(line[i++]);
  }
  return out;
}

/** { pieces: [[[lat, lon, time]]], length }: a piece ends where nothing was recorded, and nothing is drawn or counted between two */
export function track(fixes) {
  const first = fixes.find((f) => f.accuracy > 0 && f.accuracy <= LIMIT.accuracy);
  if (!first) return { pieces: [], length: 0 };
  const plane = new Plane([first.lat, first.lon]), found = [];
  for (const run of follow(fixes, plane)) for (const part of withoutRides(smooth(run))) found.push(withoutStays(part));
  let lines = found.map((line) => corners(line, LIMIT.tolerance).map(([i]) => line[i]));
  const long = lines.filter((l) => lengthOf(l) >= LIMIT.shortest);
  lines = (long.length ? long : lines.sort((a, b) => lengthOf(b) - lengthOf(a)).slice(0, 1)).filter((l) => l.length > 1);
  return { pieces: lines.map((l) => l.map((p) => [...plane.place(p), p[2]])), length: lines.reduce((s, l) => s + lengthOf(l), 0) };
}

// ---- The stars (Constellation.swift) ----

/** All pieces of a day's walks, in order, as stars and lines */
export function constellation(pieces) {
  pieces = pieces.filter((p) => p.length > 1);
  const box = boundsOf(pieces.flat());
  if (!box) return { stars: [], lines: [], box: null };
  const plane = new Plane(middleOf(box)), a = plane.point([box[0], box[1]]), b = plane.point([box[2], box[3]]), span = Math.max(b[0] - a[0], b[1] - a[1]);
  const drawn = pieces.map((p) => p.map((c) => plane.point(c))), total = Math.max(1, drawn.reduce((s, l) => s + lengthOf(l), 0));
  const stars = [], lines = [];
  let walked = 0;
  drawn.forEach((points, n) => {
    const along = [walked / total];
    for (let i = 1; i < points.length; i++) along.push((walked += distance(points[i - 1], points[i])) / total);
    lines.push({ places: pieces[n], from: along[0], to: along[along.length - 1] });
    for (const [i, off] of corners(points, Math.max(8, span * 0.035))) {
      stars.push({ place: pieces[n][i], size: off === Infinity ? 0.7 : Math.min(1, off / (span * 0.4 + 1)), isLast: false, at: along[i] });
    }
  });
  Object.assign(stars[stars.length - 1], { isLast: true, size: 1 });
  return { stars, lines, box };
}

// ---- Streets out of a map tile (StreetTile.swift) ----

export const DEEPEST = 14;
export function tileAt([lat, lon], z = DEEPEST) {
  const n = 2 ** z, r = Math.max(-85, Math.min(85, lat)) * Math.PI / 180, inside = (v) => Math.max(0, Math.min(n - 1, Math.trunc(v)));
  return { z, x: inside((lon + 180) / 360 * n), y: inside((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n) };
}
export function placeInTile({ z, x, y }, u, v) {
  const n = 2 ** z;
  return [Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + v) / n))) * 180 / Math.PI, (x + u) / n * 360 - 180];
}
/** Every tile that a line passes through or comes within `margin` metres of */
export function tilesAlong(places, margin) {
  const out = new Map();
  for (const c of places) {
    const plane = new Plane(c);
    for (const corner of [[-margin, -margin], [margin, -margin], [-margin, margin], [margin, margin]]) {
      const t = tileAt(plane.place(corner));
      out.set(`${t.z}/${t.x}/${t.y}`, t);
    }
  }
  return [...out.values()];
}

const NOT_WALKED = new Set(['motorway', 'motorway_construction', 'rail', 'transit', 'ferry', 'aerialway']);
const WIDE = new Set(['trunk', 'primary', 'secondary', 'tertiary']);
const FAINT = new Set(['service', 'track', 'path']);
const text = new TextDecoder();

function* fields(bytes) { // Protocol Buffers, as much as a tile needs. Never reads past the end, whatever the bytes say
  let at = 0;
  const number = () => {
    let out = 0, times = 1;
    while (at < bytes.length) { const b = bytes[at++]; out += (b & 127) * times; if (b < 128) return out; times *= 128; if (times > 2 ** 63) return null; }
    return null;
  };
  while (at < bytes.length) {
    const key = number();
    if (key === null) return;
    const kind = key % 8, field = { number: Math.floor(key / 8), value: 0, bytes: null };
    if (kind === 0) { const n = number(); if (n === null) return; field.value = n; }
    else if (kind === 1 || kind === 5) { at += kind === 1 ? 8 : 4; if (at > bytes.length) return; }
    else if (kind === 2) { const n = number(); if (n === null || at + n > bytes.length) return; field.bytes = bytes.subarray(at, at + n); at += n; }
    else return;
    yield field;
  }
}
function numbers(bytes) {
  const out = [];
  let n = 0, times = 1;
  for (const b of bytes || []) { n += (b & 127) * times; if (b < 128) { out.push(n % 2 ** 32); n = 0; times = 1; } else times *= 128; }
  return out;
}
const words = (bytes) => text.decode(bytes || new Uint8Array());

/** [{ line: [[lat, lon]], wide, faint }] */
export function streetsIn(data, tile) {
  const out = [];
  for (const layer of fields(data)) {
    if (layer.number !== 3 || !layer.bytes) continue;
    let name = '', extent = 4096;
    const features = [], keys = [], values = [];
    for (const f of fields(layer.bytes)) {
      if (f.number === 1) name = words(f.bytes);
      else if (f.number === 2 && f.bytes) features.push(f.bytes);
      else if (f.number === 3) keys.push(words(f.bytes));
      else if (f.number === 4) { let v = ''; for (const p of fields(f.bytes || new Uint8Array())) if (p.number === 1) v = words(p.bytes); values.push(v); }
      else if (f.number === 5) extent = Math.max(1, f.value);
    }
    if (name !== 'transportation') continue;
    for (const feature of features) {
      let tags = [], kind = 0, shape = [], way = '';
      for (const f of fields(feature)) { if (f.number === 2) tags = numbers(f.bytes); else if (f.number === 3) kind = f.value; else if (f.number === 4) shape = numbers(f.bytes); }
      if (kind !== 2) continue;
      for (let i = 0; i + 1 < tags.length; i += 2) if (keys[tags[i]] === 'class') way = values[tags[i + 1]] ?? '';
      if (NOT_WALKED.has(way)) continue;
      for (const line of linesOf(shape)) out.push({ line: line.map(([x, y]) => placeInTile(tile, x / extent, y / extent)), wide: WIDE.has(way), faint: FAINT.has(way) });
    }
  }
  return out;
}
function linesOf(shape) {
  const out = [], step = (n) => (n >>> 1) ^ -(n & 1), inside = (v) => Math.max(-1e5, Math.min(1e5, v));
  let line = [], x = 0, y = 0, i = 0;
  while (i < shape.length) {
    const command = shape[i] & 7, times = shape[i] >>> 3;
    i++;
    if (command !== 1 && command !== 2) continue;
    for (let k = 0; k < times && i + 1 < shape.length; k++, i += 2) {
      x = inside(x + step(shape[i])); y = inside(y + step(shape[i + 1]));
      if (command === 1) { if (line.length > 1) out.push(line); line = []; }
      line.push([x, y]);
    }
  }
  if (line.length > 1) out.push(line);
  return out;
}

// ---- The streets a walk lights (LitStreets.swift) ----

const STEP = 8, REACH = 16, AGREE = Math.cos(32 * Math.PI / 180);

function everyStep(points, visit) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
    if (!(l > 0)) continue;
    const n = Math.max(1, Math.ceil(l / STEP));
    for (let k = 0; k < n; k++) visit([a[0] + dx * k / n, a[1] + dy * k / n], dx / l, dy / l);
    if (i === points.length - 1) visit(b, dx / l, dy / l);
  }
}

/** The stretches of street that ran along the walk, and the parts of the walk that ran along no street the map knows. In and out: points. */
export function litStreets(pieces, streets) {
  const samples = [], near = new Map(), cell = (v) => Math.floor(v / REACH);
  pieces.forEach((piece, n) => everyStep(piece, (p, ax, ay) => {
    const key = `${cell(p[0])},${cell(p[1])}`;
    if (!near.has(key)) near.set(key, []);
    near.get(key).push(samples.length);
    samples.push({ p, ax, ay, n });
  }));
  const onStreet = new Array(samples.length).fill(false), runs = [];
  for (const street of streets) {
    const spots = [];
    everyStep(street, (p, ax, ay) => {
      const cx = cell(p[0]), cy = cell(p[1]);
      let isLit = false;
      for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (const i of near.get(`${x},${y}`) || []) {
        const s = samples[i];
        if (distance(s.p, p) <= REACH && Math.abs(s.ax * ax + s.ay * ay) >= AGREE) { isLit = true; onStreet[i] = true; }
      }
      spots.push([p, isLit]);
    });
    let from = -1, hole = 0;
    const end = (last) => { if (last - from >= 3) runs.push(spots.slice(from, last + 1).map(([p]) => p)); from = -1; hole = 0; };
    spots.forEach(([, isLit], i) => {
      if (isLit) { if (from < 0) from = i; hole = 0; } else if (from >= 0 && ++hole > 3) end(i - hole);
    });
    if (from >= 0) end(spots.length - 1 - hole);
  }
  const off = [];
  let line = [], away = 0;
  const close = () => { if (away >= 4) off.push(corners(line, 1).map(([i]) => line[i])); line = []; away = 0; };
  samples.forEach((s, i) => {
    const before = i > 0 && samples[i - 1].n === s.n ? samples[i - 1] : null;
    if (i > 0 && !before) close();
    if (onStreet[i]) { if (line.length) { line.push(s.p); close(); } } else {
      if (!line.length && before) line.push(before.p);
      line.push(s.p);
      away++;
    }
  });
  close();
  return { streets: runs.map((r) => corners(r, 0.7).map(([i]) => r[i])), off };
}

// ---- The file of a walk (Walk.swift). The iPhone app reads the same backup. ----

const fixed = (v, n) => (Number.isFinite(v) ? v : 0).toFixed(n);
export const fixLine = (f) => [fixed(f.time, 3), fixed(f.lat, 7), fixed(f.lon, 7), fixed(f.accuracy, 1), fixed(f.speed, 2), fixed(f.course, 1), fixed(f.altitude, 1)].join(' ') + '\n';
/** A filled gap. The iPhone app skips lines it doesn't know. */
const fillLine = (f) => `fill ${fixed(f.from, 3)} ${fixed(f.to, 3)} ${f.places.map(([a, b]) => `${fixed(a, 7)} ${fixed(b, 7)}`).join(' ')}\n`;
export const walkText = (w) => `starwalk 1 ${w.id} ${fixed(w.start, 3)}\n${w.fixes.map(fixLine).join('')}${w.end == null ? '' : `end ${fixed(w.end, 3)}\n`}${(w.fills || []).map(fillLine).join('')}`;
export function readWalk(file) {
  const lines = String(file).split('\n').slice(0, -1), head = (lines[0] || '').split(' ');
  if (head.length !== 4 || head[0] !== 'starwalk' || head[1] !== '1' || !/^[A-Za-z0-9-]{1,64}$/.test(head[2]) || !Number.isFinite(+head[3])) return null;
  const walk = { id: head[2], start: +head[3], end: null, fixes: [], fills: [] };
  for (const line of lines.slice(1)) {
    const parts = line.split(' ').filter(Boolean), n = parts.map(Number);
    if (parts.length === 2 && parts[0] === 'end' && Number.isFinite(n[1])) { walk.end = n[1]; continue; }
    if (parts[0] === 'fill' && n.length > 6 && n.length % 2 && n.slice(1).every(Number.isFinite)) {
      const places = [];
      for (let i = 3; i < n.length; i += 2) if (Math.abs(n[i]) <= 90 && Math.abs(n[i + 1]) <= 180) places.push([n[i], n[i + 1]]);
      if (places.length > 1) walk.fills.push({ from: n[1], to: n[2], places });
      continue;
    }
    if (n.length !== 7 || !n.every(Number.isFinite) || Math.abs(n[1]) > 90 || Math.abs(n[2]) > 180) continue;
    walk.end = null;
    walk.fixes.push({ time: n[0], lat: n[1], lon: n[2], accuracy: n[3], speed: n[4], course: n[5], altitude: n[6] });
  }
  return walk;
}
export const writeBackup = (walks) => JSON.stringify({ app: 'starwalk', format: 1, walks: walks.map(walkText) }, null, 2);
/** Throws 'not a backup' or 'newer' */
export function readBackup(file) {
  let data;
  try { data = JSON.parse(file); } catch { throw new Error('not a backup'); }
  if (data?.app !== 'starwalk' || !Array.isArray(data.walks) || !Number.isInteger(data.format)) throw new Error('not a backup');
  if (data.format > 1) throw new Error('newer');
  return data.walks.map(readWalk).filter(Boolean);
}

// ---- Words ----

export const say = {
  meters: (m) => (m < 995 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(m < 99950 ? 1 : 0)} km`),
  time: (s) => { const m = Math.floor(Math.max(0, s) / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; },
};
