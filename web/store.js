// What stays on the phone: every raw reading the moment it arrives, and what happened to the app meanwhile.
// Nothing here is ever sent anywhere. The name is Starwalk's own, since Scale and StandBy share the address.
const NAME = 'starwalk';
const done = (request) => new Promise((yes, no) => { request.onsuccess = () => yes(request.result); request.onerror = () => no(request.error); });

let opening = null;
function open() {
  return (opening ||= new Promise((yes, no) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      db.createObjectStore('walks', { keyPath: 'id' });
      for (const name of ['fixes', 'events']) db.createObjectStore(name, { autoIncrement: true }).createIndex('walk', 'walk');
      db.createObjectStore('lit', { keyPath: 'id' });
    };
    r.onsuccess = () => {
      const lose = () => { opening = null; };
      r.result.onversionchange = () => { r.result.close(); lose(); };
      r.result.onclose = lose; // iOS can close it while the app is away
      yes(r.result);
    };
    r.onerror = () => { opening = null; no(r.error); };
  }));
}
async function change(names, act, isAgain) {
  try {
    const t = (await open()).transaction(names, 'readwrite');
    act(...names.map((n) => t.objectStore(n)));
    await new Promise((yes, no) => { t.oncomplete = yes; t.onabort = t.onerror = () => no(t.error); });
  } catch (e) {
    if (isAgain || e?.name === 'QuotaExceededError') throw e;
    opening = null;
    await change(names, act, true);
  }
}
const drop = (store, id) => { store.index('walk').openKeyCursor(IDBKeyRange.only(id)).onsuccess = (e) => { const c = e.target.result; if (c) { store.delete(c.primaryKey); c.continue(); } }; };

export const store = {
  async load() {
    const t = (await open()).transaction(['walks', 'fixes', 'events']);
    const [walks, fixes, events] = await Promise.all(['walks', 'fixes', 'events'].map((n) => done(t.objectStore(n).getAll())));
    const by = new Map(walks.map((w) => [w.id, { ...w, fixes: [], events: [] }]));
    for (const { walk, ...f } of fixes) by.get(walk)?.fixes.push(f);
    for (const { walk, ...e } of events) by.get(walk)?.events.push(e);
    return [...by.values()].sort((a, b) => a.start - b.start);
  },
  head: ({ fixes, events, ...head }) => change(['walks'], (s) => s.put(head)),
  fix: (walk, f) => change(['fixes'], (s) => s.add({ walk, ...f })),
  event: (walk, e) => change(['events'], (s) => s.add({ walk, ...e })),
  /** A whole walk at once, in place of the one with the same id */
  write: ({ fixes, events = [], ...head }) => change(['walks', 'fixes', 'events', 'lit'], (w, f, e, lit) => {
    lit.delete(head.id); drop(f, head.id); drop(e, head.id); w.put(head);
    for (const x of fixes) f.add({ walk: head.id, ...x });
    for (const x of events) e.add({ walk: head.id, ...x });
  }),
  delete: (ids) => change(['walks', 'fixes', 'events', 'lit'], (w, f, e, lit) => { for (const id of ids) { w.delete(id); lit.delete(id); drop(f, id); drop(e, id); } }),
  async lit() { return done((await open()).transaction('lit').objectStore('lit').getAll()); },
  keepLit: (entry) => change(['lit'], (s) => s.put(entry)),
};
