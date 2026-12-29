// What a walk's recording was like: for the owner to look at, and for whoever mends the app. The report gives every
// reading as metres from the first one, so it holds the shape of the walk and no place on earth.
import { Plane, LIMIT } from './core.js';

export function howItWent(walk) {
  const { fixes, events } = walk, end = walk.end ?? fixes.at(-1)?.time ?? walk.start;
  const sorted = fixes.map((f) => f.accuracy).sort((a, b) => a - b);
  let before = walk.start, longest = 0;
  for (const t of [...fixes.map((f) => f.time), end]) { longest = Math.max(longest, t - before); before = Math.max(before, t); }
  const back = events.filter((e) => e.what === 'visible'), times = (what) => events.filter((e) => e.what === what).length;
  return {
    readings: fixes.length, weak: fixes.filter((f) => f.accuracy > LIMIT.accuracy).length,
    accuracy: sorted.length ? sorted[sorted.length >> 1] : null, longest, breaks: Math.max(0, walk.pieces.length - 1),
    away: back.length, awayFor: back.reduce((s, e) => s + (e.detail || 0), 0), reopened: times('opened again'),
    keptOn: times('screen kept on') > 0 && times('screen not kept on') === 0,
  };
}
export function reportOf(walks, version) {
  return JSON.stringify({
    starwalk: version, phone: navigator.userAgent, homeScreen: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
    screen: `${screen.width}x${screen.height}@${devicePixelRatio}`,
    walks: walks.map((w) => {
      const first = w.fixes[0], plane = first && new Plane([first.lat, first.lon]), at = (t) => +(t - w.start).toFixed(1);
      return { seconds: Math.round(w.seconds), meters: Math.round(w.meters), howItWent: howItWent(w), pieces: w.pieces.map((p) => p.length),
        events: w.events.map((e) => [at(e.time), e.what, ...(e.detail === undefined ? [] : [e.detail])]),
        columns: 'seconds since the start, meters east, meters north, accuracy, speed',
        readings: w.fixes.map((f) => { const [x, y] = plane.point([f.lat, f.lon]); return [at(f.time), +x.toFixed(1), +y.toFixed(1), +f.accuracy.toFixed(1), +f.speed.toFixed(2)].join(' '); }) };
    }),
  }, null, 1);
}
/** Hands a file to the share sheet, or downloads it. false when the person closed the sheet. */
export async function hand(name, text, type = 'text/plain') {
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}
