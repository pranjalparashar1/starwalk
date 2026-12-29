// The web core against the iPhone app's own, on the same made-up walks (tests/native.json, written by StarwalkCore)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as core from '../core.js';
import { tileOf } from './tile.mjs';

const native = JSON.parse(fs.readFileSync(new URL('./native.json', import.meta.url)));
const metres = (a, b) => core.distance([0, 0], new core.Plane(a).point(b));
const fixesOf = (w) => w.fixes.map(([time, lat, lon, accuracy]) => ({ time, lat, lon, accuracy, speed: -1, course: -1, altitude: 0 }));

for (const w of native.walks) {
  test(`draws the walk with "${w.trouble}" as the iPhone app does`, () => {
    const t = core.track(fixesOf(w));
    assert.deepEqual(t.pieces.map((p) => p.length), w.pieces.map((p) => p.length));
    t.pieces.forEach((p, i) => p.forEach((c, j) => assert.ok(metres(c, w.pieces[i][j]) < 0.05, `${i}/${j}`)));
    assert.ok(Math.abs(t.length - w.length) < 0.1);
    const s = core.constellation(t.pieces);
    assert.equal(s.stars.length, w.stars.length);
    s.stars.forEach((star, i) => {
      const [lat, lon, size, at, last] = w.stars[i];
      assert.ok(metres(star.place, [lat, lon]) < 0.05 && Math.abs(star.size - size) < 0.002 && Math.abs(star.at - at) < 0.002 && +star.isLast === last);
    });
    const plane = new core.Plane(core.middleOf(s.box));
    const lit = core.litStreets(t.pieces.map((p) => p.map((c) => plane.point(c))), native.streets.map((r) => r.line.map((c) => plane.point(c))));
    const long = (lines) => lines.reduce((sum, l) => sum + core.lengthOf(l), 0), there = (lines) => long(lines.map((l) => l.map((c) => plane.point(c))));
    assert.equal(lit.streets.length, w.lit.length);
    assert.ok(Math.abs(long(lit.streets) - there(w.lit)) < 1);
    assert.ok(Math.abs(long(lit.off) - there(w.off)) < 1);
  });
}
test('a stretch without readings stays a gap', () => {
  const t = core.track(fixesOf(native.walks.find((w) => w.trouble === 'gap')));
  assert.equal(t.pieces.length, 2);
  assert.ok(metres(t.pieces[0].at(-1), t.pieces[1][0]) > 45);
});
test('reads streets out of a tile, and survives broken ones', () => {
  const tile = core.tileAt([0.4, -28]), data = tileOf(tile, native.streets), streets = core.streetsIn(data, tile);
  assert.ok(streets.length > 20 && streets.some((s) => s.wide) && streets.some((s) => !s.wide));
  for (const s of streets.slice(0, 40)) for (const c of s.line) {
    const plane = new core.Plane(c);
    assert.ok(Math.min(...native.streets.flatMap((r) => r.line.slice(1).map((b, i) => core.distanceToLine([0, 0], plane.point(r.line[i]), plane.point(b))))) < 1);
  }
  assert.equal(core.streetsIn(tileOf(tile, native.streets, 'rail'), tile).length, 0);
  let seed = 5; const chance = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let cut = 0; cut < data.length; cut += 97) core.streetsIn(data.slice(0, cut), tile);
  for (let i = 0; i < 300; i++) { const broken = data.slice(); broken[chance(data.length)] = chance(256); core.streetsIn(broken, tile); }
});
test('a backup comes back as it was, and nothing else is taken for one', () => {
  const walk = { id: 'A-1', start: 1000, end: 2300.5, fixes: fixesOf(native.walks[0]) };
  const [back] = core.readBackup(core.writeBackup([walk]));
  assert.equal(back.end, 2300.5);
  assert.equal(back.fixes.length, walk.fixes.length);
  assert.ok(Math.abs(back.fixes[9].lat - walk.fixes[9].lat) < 1e-7);
  assert.throws(() => core.readBackup('{"app":"scale","walks":[]}'), /not a backup/);
  assert.throws(() => core.readBackup('hello'), /not a backup/);
  assert.throws(() => core.readBackup('{"app":"starwalk","format":2,"walks":[]}'), /newer/);
  assert.equal(core.readWalk('starwalk 1 a 5\n1 2 3 4 5 6 7\n8 9 10 1').fixes.length, 1);
  assert.equal(core.readWalk('starwalk 1 a"><b 5\n'), null);
});
test('says distances and times', () => {
  assert.deepEqual([0, 994, 996, 12345].map(core.say.meters), ['0 m', '990 m', '1.0 km', '12.3 km']);
  assert.deepEqual([59, 3599, 3720].map(core.say.time), ['0 min', '59 min', '1 h 2 min']);
});
