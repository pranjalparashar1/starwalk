// Follows a walk with what a web app gets: positions while it's on screen, and a screen that stays on.
// Everything that can go wrong on the way is noted, so that a strange line can be explained afterwards.
export class Recorder {
  constructor({ onFix, onEvent, onTrouble, onSoon }) {
    Object.assign(this, { onFix, onEvent, onTrouble, onSoon, isOn: false });
    document.addEventListener('visibilitychange', () => this.seen());
    addEventListener('pagehide', () => { if (this.isOn) this.note('left'); });
    // Some phones only keep the screen on after a touch
    addEventListener('pointerdown', () => { if (this.isOn && !this.lock) this.keepOn(); }, true);
  }
  note(what, detail) { this.onEvent({ time: Date.now() / 1000, what, ...(detail === undefined ? {} : { detail }) }); }

  start() {
    this.isOn = true;
    this.last = Date.now();
    this.keepOn();
    this.watch();
    clearInterval(this.guard);
    this.guard = setInterval(() => this.check(), 5000);
  }
  stop() {
    this.isOn = false;
    clearInterval(this.guard);
    navigator.geolocation?.clearWatch(this.id);
    this.lock?.release().catch(() => {});
    this.lock = null;
  }

  watch() {
    if (!navigator.geolocation) { this.onTrouble('refused'); return; }
    navigator.geolocation.clearWatch(this.id);
    this.id = navigator.geolocation.watchPosition((p) => this.take(p), (e) => {
      if (!this.isOn) return;
      this.note('gps error', `${e.code} ${e.message}`.slice(0, 120));
      if (e.code === 1) this.onTrouble('refused');
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 60000 });
  }
  take(p) {
    if (!this.isOn) return;
    this.last = Date.now();
    const known = (v) => (v === null || v === undefined || Number.isNaN(v) ? -1 : v), time = p.timestamp / 1000, c = p.coords;
    this.onFix({ time: Math.abs(time - this.last / 1000) < 3600 ? time : this.last / 1000, lat: c.latitude, lon: c.longitude,
      accuracy: c.accuracy, speed: known(c.speed), course: known(c.heading), altitude: c.altitude ?? 0 });
  }
  /** Positions can stop without a word. Ask again, more patiently each time. */
  check() {
    if (document.hidden) return;
    const quiet = (Date.now() - this.last) / 1000;
    if (quiet > 10) this.onSoon();
    if (quiet > (this.patience ||= 20)) { this.note('asked again', Math.round(quiet)); this.patience = Math.min(120, this.patience * 2); this.watch(); }
    if (quiet < 10) this.patience = 20;
  }
  seen() {
    if (!this.isOn) return;
    if (document.hidden) { this.hiddenAt = Date.now(); this.note('hidden'); return; }
    this.note('visible', this.hiddenAt ? Math.round((Date.now() - this.hiddenAt) / 1000) : 0);
    this.keepOn();
    this.watch(); // what was watching may not have survived
  }
  async keepOn() {
    if (this.lock || this.isAsking || document.hidden) return;
    if (!navigator.wakeLock) { this.refuse('not there'); return; }
    this.isAsking = true;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (!this.isOn) { lock.release().catch(() => {}); return; }
      this.lock = lock;
      this.note('screen kept on');
      this.onTrouble('awake');
      lock.addEventListener('release', () => { if (this.lock === lock) { this.lock = null; if (this.isOn) this.note('screen let go'); } });
    } catch (e) { this.refuse(e?.name || 'error'); } finally { this.isAsking = false; }
  }
  refuse(why) {
    if (this.refused !== why) this.note('screen not kept on', why);
    this.refused = why;
    this.onTrouble('sleepy');
  }
}
