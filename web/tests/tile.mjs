// Writes a map tile with the made-up city in it, as OpenFreeMap would serve it
const varint = (n) => { const out = []; while (n > 127) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); return out; };
const field = (number, bytes) => [...varint(number * 8 + 2), ...varint(bytes.length), ...bytes];
const zig = (n) => (n >= 0 ? n * 2 : -n * 2 - 1);
const letters = (s) => [...new TextEncoder().encode(s)];
export function tileOf({ z, x, y }, streets, way) {
  const n = 2 ** z, features = [];
  const inTile = ([lat, lon]) => { const r = lat * Math.PI / 180; return [((lon + 180) / 360 * n - x) * 4096, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n - y) * 4096].map(Math.round); };
  for (const s of streets) {
    let run = [], before = null;
    const end = () => {
      if (run.length > 1) {
        const shape = [9, zig(run[0][0]), zig(run[0][1]), (run.length - 1) * 8 + 2];
        for (let i = 1; i < run.length; i++) shape.push(zig(run[i][0] - run[i - 1][0]), zig(run[i][1] - run[i - 1][1]));
        features.push(field(2, [...field(2, [0, s.wide ? 1 : 0]), 24, 2, ...field(4, shape.flatMap(varint))]));
      }
      run = [];
    };
    for (const p of s.line.map(inTile)) {
      const inside = (q) => q && q[0] > -900 && q[0] < 5000 && q[1] > -900 && q[1] < 5000;
      if (inside(p)) { if (!run.length && before) run.push(before); run.push(p); } else if (run.length) { run.push(p); end(); }
      before = p;
    }
    end();
  }
  const layer = [...field(1, letters('transportation')), ...features.flat(), ...field(3, letters('class')),
    ...field(4, field(1, letters(way || 'minor'))), ...field(4, field(1, letters(way || 'primary'))), 40, ...varint(4096)];
  return Uint8Array.from(field(3, layer));
}
