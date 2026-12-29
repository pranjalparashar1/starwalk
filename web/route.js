// Filling a gap: the shortest way along the streets between where the readings stopped and where they went on.
// Worked out on the phone. It is a guess about the walk, so it is kept apart from the readings and drawn as dots.
import { distance, LIMIT } from './core.js';

/** The stretches of a walk without readings that its line breaks at: [{ from, to, a, b }], times and places. Rides are not gaps. */
export function gapsOf(walk) {
  const out = [], times = walk.fixes.filter((f) => f.accuracy > 0 && f.accuracy <= LIMIT.accuracy).map((f) => f.time);
  for (let i = 1; i < walk.pieces.length; i++) {
    const a = walk.pieces[i - 1].at(-1), b = walk.pieces[i][0], between = [a[2], ...times.filter((t) => t > a[2] && t < b[2]), b[2]];
    let longest = 0;
    for (let k = 1; k < between.length; k++) longest = Math.max(longest, between[k] - between[k - 1]);
    if (longest > LIMIT.silence && longest > (b[2] - a[2]) / 2) out.push({ from: a[2], to: b[2], a: [a[0], a[1]], b: [b[0], b[1]] });
  }
  return out;
}
/** The filled part that belongs to a gap, even if the line has been worked out a little differently since */
export const fillOf = (walk, gap) => (walk.fills || []).find((f) => Math.min(f.to, gap.to) - Math.max(f.from, gap.from) > (gap.to - gap.from) / 2);

const CELL = 60, TOUCH = 5, REACH = 60;
/** From point a to point b along lines of points, in metres on one plane. null when no street joins them. */
export function way(a, b, lines) {
  const segments = [], grid = new Map();
  const cells = (p, q, visit) => {
    for (let x = Math.floor(Math.min(p[0], q[0]) / CELL); x <= Math.floor(Math.max(p[0], q[0]) / CELL); x++) for (let y = Math.floor(Math.min(p[1], q[1]) / CELL); y <= Math.floor(Math.max(p[1], q[1]) / CELL); y++) visit(`${x},${y}`);
  };
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    if (distance(l[i - 1], l[i]) < 0.01) continue;
    const n = segments.push({ p: l[i - 1], q: l[i], cuts: [0, 1] }) - 1;
    cells(l[i - 1], l[i], (key) => { if (!grid.has(key)) grid.set(key, []); grid.get(key).push(n); });
  }
  const on = (p, s) => { // the nearest place on a segment: how far along, how far off
    const dx = s.q[0] - s.p[0], dy = s.q[1] - s.p[1], t = Math.max(0, Math.min(1, ((p[0] - s.p[0]) * dx + (p[1] - s.p[1]) * dy) / (dx * dx + dy * dy)));
    return [t, Math.hypot(p[0] - s.p[0] - dx * t, p[1] - s.p[1] - dy * t)];
  };
  const place = (s, t) => [s.p[0] + (s.q[0] - s.p[0]) * t, s.p[1] + (s.q[1] - s.p[1]) * t];
  // The map doesn't say where streets meet: they do where they cross, or where one ends at another
  const links = [], met = new Set();
  for (const here of grid.values()) for (let i = 0; i < here.length; i++) for (let j = i + 1; j < here.length; j++) {
    const m = Math.min(here[i], here[j]), n = Math.max(here[i], here[j]), key = m * 1e6 + n;
    if (met.has(key)) continue;
    met.add(key);
    const s = segments[m], r = segments[n], d1 = [s.q[0] - s.p[0], s.q[1] - s.p[1]], d2 = [r.q[0] - r.p[0], r.q[1] - r.p[1]], det = d1[0] * d2[1] - d1[1] * d2[0];
    const join = (t, u) => { s.cuts.push(t); r.cuts.push(u); links.push([m, t, n, u]); };
    if (Math.abs(det) > 1e-9) {
      const w = [r.p[0] - s.p[0], r.p[1] - s.p[1]], t = (w[0] * d2[1] - w[1] * d2[0]) / det, u = (w[0] * d1[1] - w[1] * d1[0]) / det;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) { join(t, u); continue; }
    }
    for (const [u, end] of [[0, r.p], [1, r.q]]) { const [t, off] = on(end, s); if (off < TOUCH) join(t, u); }
    for (const [t, end] of [[0, s.p], [1, s.q]]) { const [u, off] = on(end, r); if (off < TOUCH) join(t, u); }
  }
  const nearest = (p) => {
    let best = null;
    segments.forEach((s, n) => { const [t, off] = on(p, s); if (off < REACH && (!best || off < best.off)) best = { n, t, off }; });
    if (best) segments[best.n].cuts.push(best.t);
    return best;
  };
  const start = nearest(a), end = nearest(b);
  if (!start || !end) return null;
  // Every cut is a corner; along a segment and across a link one can go on
  const names = new Map(), points = [], next = [];
  const node = (n, t) => { const key = `${n}:${t}`; if (!names.has(key)) { names.set(key, points.push(place(segments[n], t)) - 1); next.push([]); } return names.get(key); };
  const connect = (i, j) => { const d = distance(points[i], points[j]); next[i].push([j, d]); next[j].push([i, d]); };
  segments.forEach((s, n) => { const cuts = [...new Set(s.cuts)].sort((x, y) => x - y); for (let i = 1; i < cuts.length; i++) connect(node(n, cuts[i - 1]), node(n, cuts[i])); });
  for (const [m, t, n, u] of links) connect(node(m, t), node(n, u));
  const from = node(start.n, start.t), to = node(end.n, end.t), far = new Float64Array(points.length).fill(Infinity), back = new Int32Array(points.length).fill(-1);
  const heap = [[0, from]];
  far[from] = 0;
  while (heap.length) {
    const [d, i] = heap[0], last = heap.pop();
    if (heap.length) { // sift down
      let k = 0;
      for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= last[0]) break; heap[k] = heap[c]; k = c; }
      heap[k] = last;
    }
    if (i === to) break;
    if (d > far[i]) continue;
    for (const [j, step] of next[i]) if (d + step < far[j]) {
      far[j] = d + step; back[j] = i;
      let k = heap.push(null) - 1;
      while (k && heap[(k - 1) >> 1][0] > far[j]) { heap[k] = heap[(k - 1) >> 1]; k = (k - 1) >> 1; }
      heap[k] = [far[j], j];
    }
  }
  if (far[to] === Infinity || far[to] > 8 * distance(a, b) + 500) return null;
  const out = [b];
  for (let i = to; i !== -1; i = back[i]) out.push(points[i]);
  out.push(a);
  return out.reverse().filter((p, i, all) => !i || distance(p, all[i - 1]) > 0.5);
}
