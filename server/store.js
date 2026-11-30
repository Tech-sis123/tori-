// A tiny JSON-file database. Good enough for a hackathon demo and no native modules to install.
// Three collections: episodes (what was generated), events (every request and answer, feeds the
// dashboard), calls (phone call state).
const fs = require('fs');
const path = require('path');
const { DATA_DIR, MEDIA_DIR } = require('./config');

fs.mkdirSync(MEDIA_DIR, { recursive: true });

const FILE = path.join(DATA_DIR, 'db.json');
let db = { episodes: {}, events: [], calls: {} };
try { db = { ...db, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch {}

let timer = null;
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    fs.writeFileSync(FILE + '.tmp', JSON.stringify(db));
    fs.renameSync(FILE + '.tmp', FILE);
  }, 200);
}

// Live listeners (dashboard SSE) get every new event.
const listeners = new Set();

module.exports = {
  db,
  save,
  onEvent(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  logEvent(ev) {
    const e = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ts: new Date().toISOString(), ...ev };
    db.events.push(e);
    save();
    for (const fn of listeners) { try { fn(e); } catch {} }
    return e;
  },
  putEpisode(ep) { db.episodes[ep.id] = ep; save(); return ep; },
  getEpisode(id) { return db.episodes[id]; },
  putCall(c) { db.calls[c.id] = c; save(); return c; },
  getCall(id) { return db.calls[id]; },
};
