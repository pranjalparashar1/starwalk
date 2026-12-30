// node scripts/live.mjs [commit]: is the web app that is online the one of this commit, whole, and does it work?
// Waits up to two minutes for the commit, asks for every file kept for opening offline, then records a made-up walk and
// goes through what can go wrong, on the live address in a browser of its own.
import { spawnSync } from 'node:child_process';

const live = 'https://pranjalparashar1.github.io/starwalk/', commit = process.argv[2]?.slice(0, 12), until = Date.now() + 120_000;
const get = (file) => fetch(`${live}${file}?check=${Date.now()}`, { cache: 'no-store' });
let worker = '';
for (;;) {
  const answer = await get('sw.js').catch(() => null);
  worker = answer?.ok ? await answer.text() : '';
  if (worker && (!commit || worker.includes(commit))) break;
  if (Date.now() > until) { console.error(`${live} does not show ${commit ?? 'the app'}`); process.exit(1); }
  await new Promise((r) => setTimeout(r, 3000));
}
const files = [...worker.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]);
const missing = (await Promise.all(files.map(async (f) => ((await get(f)).ok ? null : f)))).filter(Boolean);
if (!files.length || missing.length) { console.error(`Missing online: ${missing.join(', ') || 'the list of files'}`); process.exit(1); }
console.log(`Online, all ${files.length} files there`);
const run = (part) => spawnSync(process.execPath, ['web/tests/walk.cjs', 'chromium', '.tmp/live', `only=${part}`], { stdio: 'inherit', env: { ...process.env, WALK_URL: live } }).status;
process.exit(run('walk') || run('trouble') ? 1 : 0);
