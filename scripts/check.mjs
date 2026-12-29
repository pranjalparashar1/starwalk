// CI runs this on every push: the version is the same in project.yml and PROGRESS.md, and with BASE set
// (pull requests) a change to the app carries a higher one.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const errors = [];
const versionIn = (text) => text.match(/MARKETING_VERSION: "([\d.]+)"/)?.[1];
const version = versionIn(fs.readFileSync('project.yml', 'utf8'));
const progress = fs.readFileSync('PROGRESS.md', 'utf8');
const current = progress.match(/^- \*\*Version\*\*: `v([\d.]+)`/m)?.[1];
const newest = progress.split(/^## Changelog/m)[1]?.match(/\(`v([\d.]+)`/)?.[1];
if (current !== version) errors.push(`PROGRESS.md "Current state" says v${current}, project.yml says v${version}`);
if (newest !== version) errors.push(`The newest Changelog entry is v${newest}, project.yml says v${version}`);

const { BASE } = process.env;
if (BASE) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
  const changed = git('diff', '--name-only', `${BASE}...HEAD`).split('\n').filter((f) => /^(App|Core\/Sources)\/|^project\.yml$/.test(f));
  let before;
  try { before = versionIn(git('show', `${BASE}:project.yml`)); } catch { /* the first pull request */ }
  if (before && changed.length) {
    const [a, b] = [before, version].map((v) => v.split('.').map(Number));
    if ((b[0] - a[0] || b[1] - a[1] || b[2] - a[2]) <= 0) errors.push(`The app changed but the version is still v${version}`);
  }
}
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log(`Starwalk v${version}: the versions agree.`);
