// Goes through the whole app in a browser with made-up walks and a made-up map, and keeps a picture of each step.
//   node web/tests/walk.cjs [chromium|webkit] [folder for the pictures] [real: use the real map, over Paris] [only=gap]
// It goes in five parts at once, each on a phone of its own (`parts` below): a new screen goes into the part it belongs to.
const { createServer } = require('node:http');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const args = process.argv.slice(2), only = args.find((a) => a.startsWith('only='))?.slice(5), [kind = 'chromium', out = '/tmp/starwalk', real] = args.filter((a) => !a.startsWith('only='));
const pw = (() => { try { return require('playwright'); } catch { return require('playwright-core'); } })(), web = path.join(__dirname, '..');
const native = JSON.parse(fs.readFileSync(path.join(__dirname, 'native.json')));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
fs.mkdirSync(out, { recursive: true });

(async () => {
  const { tileOf } = await import('./tile.mjs');
  const server = createServer((q, r) => {
    const name = decodeURIComponent(q.url.split('?')[0]).replace(/^\/starwalk\//, '') || 'index.html', file = path.join(web, name);
    if (!q.url.startsWith('/starwalk/') || !file.startsWith(web) || !fs.existsSync(file)) { r.writeHead(404).end(); return; }
    r.writeHead(200, { 'content-type': types[path.extname(file)] || 'text/plain' }).end(fs.readFileSync(file));
  }).listen(0);
  await new Promise((y) => server.once('listening', y));
  const home = process.env.WALK_URL || `http://localhost:${server.address().port}/starwalk/`; // WALK_URL: the app that is online
  const browser = await pw[kind].launch(kind === 'chromium' ? { channel: process.env.CHROME_CHANNEL || undefined, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] } : {});
  const phone = async (part) => {
  const context = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: real || kind !== 'chromium' ? 'block' : 'allow' });
  // (In WebKit the made-up map can't stand in for the real one once a service worker is there, so that step is Chromium's)
  const errors = [], asked = [];
  if (!real) await context.route('https://tiles.openfreemap.org/**', async (route) => {
    const url = route.request().url(); asked.push(url);
    const headers = { 'access-control-allow-origin': '*' };
    if (url.endsWith('/planet')) { await route.fulfill({ json: { tiles: ['https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf'] }, headers }); return; }
    const [z, x, y] = url.match(/(\d+)\/(\d+)\/(\d+)\.pbf/).slice(1).map(Number);
    await route.fulfill({ body: Buffer.from(tileOf({ z, x, y }, native.streets)), headers });
  });
  // A GPS that says what it is told
  await context.addInitScript(() => {
    const watching = new Map(); let id = 0;
    globalThis.gps = { watching, say: (list) => { for (const [seconds, lat, lon, accuracy] of list) for (const { ok } of watching.values()) ok({ timestamp: Date.now() + seconds * 1000, coords: { latitude: lat, longitude: lon, accuracy, speed: 1.3, heading: null, altitude: 5 } }); }, fail: (code) => { for (const { no } of [...watching.values()]) no({ code, message: 'test' }); } };
    const fake = { watchPosition: (ok, no) => { watching.set(++id, { ok, no }); return id; }, clearWatch: (n) => watching.delete(n), getCurrentPosition() {} };
    Object.defineProperty(Navigator.prototype, 'geolocation', { get: () => fake });
  });
  let page = null, n = 0;
  const open = async () => { page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); await page.goto(home); await page.waitForFunction(() => !starwalk.state.isLoading); };
  const shot = async (name) => page.screenshot({ path: path.join(out, `${part}-${String(++n).padStart(2, '0')}-${name}.png`) });
  const wait = (ms) => page.waitForTimeout(ms), big = () => page.textContent('#big'), small = () => page.textContent('#small');
  const walk = (name) => native.walks.find((w) => w.trouble === name).fixes.map(([t, lat, lon, a]) => (real ? [t - 1000, 48.857 + (lat - 0.4), 2.335 + (lon + 28) / Math.cos(0.8527), a] : [t - 1000, lat, lon, a]));
  const say = (list) => page.evaluate((l) => gps.say(l), list);
  const step = async (name, act) => { try { await act(); } catch (e) { await page.screenshot({ path: path.join(out, `failed-${part}.png`) }).catch(() => {}); e.message = `${part}, "${name}": ${e.message}`; throw e; } console.log('ok', name); };
  // A check that may take a moment to come true: tried again for ten seconds, since GitHub's machine is far slower
  const soon = async (check) => { for (const until = Date.now() + 10000; ;) { try { return await check(); } catch (e) { if (Date.now() > until) throw e; await wait(100); } } };
  const over = () => page.waitForFunction(() => !starwalk.state.reveal); // the end of a walk has been shown
  const end = async () => { await page.click('#main'); await page.click('#main'); };

  // The app writes one reading after the other. Here 500 come at once, not one a second, so closing it has to wait for them
  const written = (count) => page.evaluate(async (n) => {
    const { store } = await import('./store.js');
    for (let i = 0; i < 100; i++) { if ((await store.load()).at(-1)?.fixes.length === n) return; await new Promise((y) => setTimeout(y, 100)); }
    throw new Error(`Never wrote all ${n} readings`);
  }, count);
  // A walk of today that is already there, for the parts that need one
  const already = async ({ closed } = {}) => { await page.click('#main'); await say(none.slice(0, 500)); await wait(300); if (closed) { await written(500); await page.close(); await open(); await wait(300); } await say(none.slice(500)); await wait(300); await end(); await wait(400); await page.touchscreen.tap(200, 400); await over(); await wait(400); };
  const none = walk('none');
  const parts = {
  async walk() {
  await step('opens empty', async () => { await soon(async () => assert.equal(await page.isVisible('#example'), true)); await wait(200); await shot('first-open'); });
  await step('records a walk', async () => {
    await page.click('#main'); await wait(150);
    await soon(async () => assert.equal(await small(), 'Finding you'));
    await say(none.slice(0, 1)); await wait(1100); await shot('standing');
    await say(none.slice(1, 500)); await wait(2600);
    await soon(async () => assert.match(await big(), /^\d+ m$/)); await shot('walking');
    await page.click('#city'); await wait(real ? 6000 : 1800); await shot('walking-with-the-city');
    if (!real) assert.ok(asked.length > 1); else await soon(async () => assert.ok(await page.evaluate(() => !document.querySelector('#credit').hidden), 'the real streets came'));
    await page.click('#city');
  });
  await step('survives being closed in the middle', async () => {
    await written(500); await page.close(); await open(); await wait(300);
    await soon(async () => assert.match(await page.textContent('#main'), /End walk/));
    await soon(async () => assert.equal(await page.evaluate(() => starwalk.state.recording.fixes.length), 500));
    await say(none.slice(500)); await wait(2500);
  });
  await step('ends with a ring, on the day', async () => {
    await end(); await wait(4400); await shot('ending'); await over(); await wait(600); await shot('ended');
    await soon(async () => assert.equal(await big(), 'Today')); await soon(async () => assert.match(await small(), /1\.\d km/));
  });
  await step('shows the city around the walk, then the whole of it, then hides it', async () => {
    await page.click('#city'); await wait(real ? 6000 : 1500); await shot('city-around');
    await page.click('#whole'); await wait(1800); await shot('whole-city'); await soon(async () => assert.equal(await big(), 'Every walk'));
    await page.click('#whole'); await wait(1500); await soon(async () => assert.equal(await big(), 'Today'));
    await page.click('#city'); await wait(900); await shot('city-hidden');
    await soon(async () => assert.equal(await page.evaluate(() => document.querySelector('#whole').classList.contains('gone')), true));
  });
  },
  async gap() {
    await already({ closed: true });
    await step('leaves a gap where nothing was recorded', async () => {
      await page.click('#main'); await say(walk('gap')); await wait(1500); await end(); await wait(400);
      await page.touchscreen.tap(200, 400); await over(); await wait(1300);
      await soon(async () => assert.equal(await page.evaluate(() => starwalk.state.walks[1].pieces.length), 2)); await shot('two-walks-one-with-a-gap');
    });
    await step('fills the gap when asked, and takes it out again', async () => {
      await page.click('text=Fill it in', { timeout: 15000 }); await page.waitForFunction(() => starwalk.state.walks[1].fills?.length === 1); await wait(2600); await shot('gap-filled');
      await soon(async () => assert.match(await small(), /filled in/)); await page.click('#city'); await wait(1300); await shot('gap-filled-with-the-city'); await page.click('#city');
      await page.click('#more'); await page.click('text=Take out the filled part'); await wait(2300); await soon(async () => assert.ok(!/filled/.test(await small())));
      await page.click('#more'); await page.click('text=Fill in the gap'); await wait(600); await page.close(); await open(); await wait(400); await soon(async () => assert.match(await small(), /filled in/));
    });
    await step('says how it went', async () => {
      await page.click('#more'); await wait(400); await shot('menu'); await page.click('text=How it went'); await wait(600);
      await soon(async () => assert.match(await page.textContent('#sheet'), /Closed and opened againonce/)); await page.click('#sheet input'); await shot('how-it-went');
      const report = await page.evaluate(async () => (await import('./report.js')).reportOf(starwalk.state.walks, 'test'));
      assert.ok(!report.includes('-28.0') && !report.includes('27.99'), 'no place in the report'); assert.equal(JSON.parse(report).walks.length, 2);
      await page.click('#sheet .grab'); await wait(500); await shot('every-reading');
      await page.click('#more'); await page.click('text=How it went'); await page.click('#sheet input'); await page.click('#sheet .grab'); await wait(400);
    });
  },
  async keeping() {
    await already(); await page.click('#main'); await say(walk('standing').map(([t, ...r]) => [t - 2000, ...r])); await wait(300); await end(); await wait(400); await page.touchscreen.tap(200, 400); await over(); await wait(400);
    await step('has a calendar', async () => { await page.click('#calendar'); await wait(600); await shot('calendar'); await page.click('.days .has'); await wait(2600); await soon(async () => assert.equal(await big(), 'Today')); });
    await step('deletes, and takes it back', async () => {
      await page.click('#more'); await page.click('#menu .risky >> nth=0'); await wait(500); await shot('deleted');
      await soon(async () => assert.equal(await page.evaluate(() => starwalk.state.walks.length), 1));
      await page.click('#notice button'); await wait(300); await soon(async () => assert.equal(await page.evaluate(() => starwalk.state.walks.length), 2));
    });
    await step('keeps a walk that is too short out, and offers the report', async () => {
      await page.click('#main'); await say(none.slice(0, 3)); await wait(200); await end(); await wait(400); await shot('too-short'); await page.click('#question >> text=OK');
    });
    await step('backs up and restores', async () => {
      const file = await page.evaluate(async () => (await import('./core.js')).writeBackup(starwalk.state.walks));
      await page.click('#more'); await page.click('text=Delete every walk'); await wait(300); await shot('delete-every-walk'); await page.click('#question .risky'); await wait(300);
      await soon(async () => assert.equal(await page.isVisible('#example'), true));
      await page.setInputFiles('#file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(file) }); await wait(500);
      await soon(async () => assert.equal(await page.evaluate(() => starwalk.state.walks.length), 2));
      await page.setInputFiles('#file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from('{}') }); await wait(300);
      await soon(async () => assert.match(await page.textContent('#question'), /isn't a Starwalk backup/)); await page.click('#question >> text=OK');
      await page.close(); await open(); await wait(300); await soon(async () => assert.equal(await page.evaluate(() => starwalk.state.walks.length), 2));
    });
    await step('asks about a walk it was closed in long ago', async () => {
      await page.click('#main'); await say(walk('standing').slice(0, 300).map(([t, ...r]) => [t - 3000, ...r])); await wait(300); await page.close(); await open(); await wait(400); await shot('still-walking');
      await page.click('#question button >> nth=1'); await wait(500); await soon(async () => assert.equal(await page.evaluate(() => starwalk.state.walks.length), 3));
    });
  },
  async trouble() {
    await already(); await page.click('#city'); await wait(1500); await page.click('#city'); await wait(300); // the squares of the city are kept from here on
    await step('says what to do without permission', async () => {
      await page.click('#main'); await page.evaluate(() => gps.fail(1)); await wait(400); await shot('refused'); await page.click('#question >> text=OK');
      await soon(async () => assert.equal(await page.evaluate(() => starwalk.state.recording), null));
    });
    if (kind === 'chromium') await step('works without a connection', async () => {
      await page.evaluate(() => navigator.serviceWorker.ready); await context.setOffline(true); await page.close(); await open(); await wait(500);
      await page.click('#city'); await wait(1200); await shot('offline-city'); await soon(async () => assert.equal(await page.evaluate(() => document.querySelector('#notice').classList.contains('is-shown')), false));
      await context.setOffline(false);
    });
  },
  async example() {
    await step('has an example', async () => {
      const before = await page.evaluate(() => starwalk.state.walks.length); await page.click('#example'); await wait(2600); await shot('example');
      await page.click('#main'); await wait(5000); await shot('example-walking'); await end(); await wait(4500); await shot('example-ending'); await over(); await wait(600);
      await page.click('#city'); await wait(900); await shot('example-city'); await page.click('#whole'); await wait(1700); await shot('example-whole');
      await page.click('#more'); await page.click('text=Close the example'); await wait(300); await soon(async () => assert.equal(await page.evaluate(() => starwalk.state.walks.length), before));
    });
  },
  };
  if (part === 'names') return Object.keys(parts);
  await open(); await parts[part]();
  assert.deepEqual(errors.filter((e) => !/GL Driver Message/.test(e)), [], part);
  await context.close();
  };
  // With the real map only the walk itself: the rest needs made-up streets
  const chosen = only ? [only] : real ? ['walk'] : await phone('names'), started = Date.now();
  // Safari's engine draws without a graphics chip here, so three at a time is as much as it can take. The longest go first
  const order = ['walk', 'gap', 'example', 'trouble', 'keeping'], left = chosen.sort((a, b) => order.indexOf(a) - order.indexOf(b)), failed = [];
  await Promise.all(Array.from({ length: kind === 'webkit' ? 3 : 5 }, async () => { while (left.length) await phone(left.shift()).catch((reason) => failed.push({ reason })); }));
  for (const { reason } of failed) console.error(reason);
  if (failed.length) process.exit(1);
  await browser.close(); server.close();
  console.log(`Every step passed in ${kind}, ${Math.round((Date.now() - started) / 1000)} s`);
})().catch((e) => { console.error(e); process.exit(1); });
