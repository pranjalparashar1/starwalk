// CI runs this on every push. The web app and the iPhone app each carry their own version; PROGRESS.md says both, and
// the newest Changelog entry of each names it. With BASE set (pull requests) whatever changed carries a higher one.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const errors = [], read = (f) => fs.readFileSync(f, 'utf8'), progress = read('PROGRESS.md'), log = progress.split(/^## Changelog/m)[1] || '';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }), { BASE } = process.env;
const apps = [
  { name: 'Web app', tag: 'web', file: 'web/app.js', find: /const VERSION = '([\d.]+)'/, parts: /^web\/(?!tests\/)/ },
  { name: 'iPhone app', tag: 'app', file: 'project.yml', find: /MARKETING_VERSION: "([\d.]+)"/, parts: /^(App|Core\/Sources)\/|^project\.yml$/ },
];
for (const { name, tag, file, find, parts } of apps) {
  const version = read(file).match(find)?.[1];
  const current = progress.match(new RegExp(`^- \\*\\*${name}\\*\\*: \`v([\\d.]+)\``, 'm'))?.[1], newest = log.match(new RegExp(`\\(\`${tag} v([\\d.]+)\``))?.[1];
  if (current !== version) errors.push(`${name}: PROGRESS.md "Current state" says v${current}, ${file} says v${version}`);
  if (newest !== version) errors.push(`${name}: the newest Changelog entry is v${newest}, ${file} says v${version}`);
  if (BASE && git('diff', '--name-only', `${BASE}...HEAD`).split('\n').some((f) => parts.test(f))) {
    let before;
    try { before = git('show', `${BASE}:${file}`).match(find)?.[1]; } catch { /* new */ }
    const [a, b] = [before || '0', version].map((v) => v.split('.').map(Number));
    if ((b[0] - a[0] || b[1] - a[1] || b[2] - a[2]) <= 0) errors.push(`${name} changed but its version is still v${version}`);
  }
}
// Every file of the web app has to be on the list it keeps for opening offline
const kept = read('web/sw.js');
for (const f of [...fs.readdirSync('web').filter((f) => /\.(js|css|html|webmanifest)$/.test(f) && f !== 'sw.js'), ...fs.readdirSync('web/icons').map((f) => `icons/${f}`)]) if (!kept.includes(`'./${f}'`)) errors.push(`web/sw.js doesn't keep ${f}`);
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('The versions agree.');
