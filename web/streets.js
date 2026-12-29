// The streets around walks, from OpenFreeMap: squares about 2 km wide, asked for only when the city is shown and
// kept on the phone afterwards. The server sees which squares, never the path.
import { boundsOf, distance, lengthOf, litStreets, streetsIn, tilesAlong } from './core.js';
import { store } from './store.js';

const INDEX = 'https://tiles.openfreemap.org/planet', KEPT = 'starwalk-streets', RECIPE = 1;
const known = new Map(); // "z/x/y": [{ line, wide, faint }], in places
const lit = new Map(); // walk id: { streets, off }, in places
let template = null, litRead = null;

async function square(tile) {
  const name = `${tile.z}/${tile.x}/${tile.y}`;
  if (known.has(name)) return;
  const cache = await caches.open(KEPT).catch(() => null), own = new URL(`./streets/${name}`, location.href).href;
  let response = await cache?.match(own);
  if (!response) {
    template ||= (async () => { const r = await fetch(INDEX); if (!r.ok) throw new Error('index'); return (await r.json()).tiles[0]; })().catch((e) => { template = null; throw e; });
    response = await fetch((await template).replace('{z}', tile.z).replace('{x}', tile.x).replace('{y}', tile.y));
    if (![200, 204, 404].includes(response.status)) throw new Error(`square ${response.status}`);
    response = new Response(response.status === 200 ? await response.arrayBuffer() : new ArrayBuffer(0));
    await cache?.put(own, response.clone()).catch(() => {});
  }
  known.set(name, streetsIn(new Uint8Array(await response.arrayBuffer()), tile));
}

/** Loads what's missing around `places`, 4 squares at a time, telling after each four. Throws without a connection. */
export async function load(places, margin, onSome, most = 60) {
  const missing = tilesAlong(places, margin).filter((t) => !known.has(`${t.z}/${t.x}/${t.y}`)).slice(0, most);
  for (let i = 0; i < missing.length; i += 4) { await Promise.all(missing.slice(i, i + 4).map(square)); onSome?.(); }
  return missing.length;
}
/** Every street within `margin` of `places` that is on the phone, as lines of points on `plane` */
export const linesAround = (places, margin, plane) => around(places, margin).map((s) => s.line.map((c) => plane.point(c)));
const around = (places, margin) => tilesAlong(places, margin).flatMap((t) => known.get(`${t.z}/${t.x}/${t.y}`) || []);

export async function readLit() {
  litRead ||= store.lit().then((all) => { for (const e of all) if (e.recipe === RECIPE) lit.set(e.id, e); }).catch(() => {});
  return litRead;
}
export const forget = (id) => lit.delete(id);
/** The streets a walk ran along, or null while its squares aren't here yet */
export function lightOf(walk, plane, given) {
  if (lit.has(walk.id)) return lit.get(walk.id);
  const places = walk.pieces.flat();
  if (!given && tilesAlong(places, 30).some((t) => !known.has(`${t.z}/${t.x}/${t.y}`))) return null;
  const pieces = walk.pieces.map((p) => p.map((c) => plane.point(c))), box = boundsOf(pieces.flat());
  if (!box) return null;
  const close = (given || around(places, 30)).map((s) => s.line.map((c) => plane.point(c))).filter((l) => { const b = boundsOf(l); return b[0] < box[2] + 20 && b[2] > box[0] - 20 && b[1] < box[3] + 20 && b[3] > box[1] - 20; });
  const found = litStreets(pieces, close), back = (lines) => lines.map((l) => l.map((p) => plane.place(p)));
  const entry = { id: walk.id, recipe: RECIPE, streets: back(found.streets), off: back(found.off) };
  lit.set(walk.id, entry);
  if (!given && walk.end != null) store.keepLit(entry).catch(() => {});
  return entry;
}

const FAR = 290, FADE = 190, CELL = 25, STEPS = 8;
/** The streets near where was walked, sorted by how bright they are: [{ path, wide, faint, step }], in metres on `plane` */
export function pool(places, plane, given) {
  const near = new Map(), reach = Math.ceil(FAR / CELL);
  let last = null;
  for (const c of places) {
    const p = plane.point(c);
    if (last && distance(p, last) < 30) continue;
    // Long straight stretches have points only at their ends
    const n = last && distance(p, last) < 2000 ? Math.ceil(distance(p, last) / 40) : 1;
    for (let i = 1; i <= n; i++) {
      const x = last && n > 1 ? last[0] + (p[0] - last[0]) * i / n : p[0], y = last && n > 1 ? last[1] + (p[1] - last[1]) * i / n : p[1];
      const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
      for (let gx = cx - reach; gx <= cx + reach; gx++) for (let gy = cy - reach; gy <= cy + reach; gy++) {
        const d = (gx * CELL + CELL / 2 - x) ** 2 + (gy * CELL + CELL / 2 - y) ** 2, key = gx * 1e6 + gy;
        if (d < FAR * FAR && d < (near.get(key) ?? Infinity)) near.set(key, d);
      }
    }
    last = p;
  }
  const groups = new Map();
  const add = (line, s) => {
    const m = line[line.length >> 1], a = line[0], b = line[line.length - 1];
    const x = line.length === 2 ? (a[0] + b[0]) / 2 : m[0], y = line.length === 2 ? (a[1] + b[1]) / 2 : m[1];
    const d = near.get(Math.floor(x / CELL) * 1e6 + Math.floor(y / CELL));
    if (d === undefined) return;
    const step = Math.ceil(Math.exp(-d / (FADE * FADE)) * STEPS), key = `${step}${s.wide}${s.faint}`;
    if (!groups.has(key)) groups.set(key, { path: new Path2D(), step, wide: s.wide, faint: s.faint });
    const { path } = groups.get(key);
    line.forEach((p, i) => (i ? path.lineTo(p[0], p[1]) : path.moveTo(p[0], p[1])));
  };
  for (const s of given || around(places, 320)) {
    let line = [];
    const points = s.line.map((c) => plane.point(c));
    points.forEach((p, i) => {
      if (i) {
        const a = points[i - 1], n = Math.ceil(distance(a, p) / 45);
        for (let k = 1; k < n; k++) { line.push([a[0] + (p[0] - a[0]) * k / n, a[1] + (p[1] - a[1]) * k / n]); add(line, s); line = [line[line.length - 1]]; }
      }
      line.push(p);
      if (line.length > 1 && lengthOf(line) > 30) { add(line, s); line = [p]; }
    });
    if (line.length > 1) add(line, s);
  }
  return [...groups.values()];
}
