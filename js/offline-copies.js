// The copies that let a page never opened today still open without a signal — saved so slowly that the database does not feel it.
//
// On 26 Dec 2026 every open tab reloaded after a release and read some 40 heavy pages a farm unit again, on top of its own page: the
// database server has little processor and answered nothing for ten minutes, FarmNet's reads included (each asks it first). So:
//   · a copy younger than FRESH is kept, not read again — a reload or a release reads nothing, and a run cut short goes on where it stopped;
//   · the first read waits one to three minutes, by chance, so that computers updated together do not start together;
//   · one read at a time, only while the page itself asks nothing, and a rest after each, longer the longer it took;
//   · an answer slower than SLOW, or refused by a server that is busy, means a rest of ten minutes; three in a row and it leaves the
//     database alone for two hours (AGAIN);
//   · one tab of this computer at a time (the lock): the next one then finds the copies fresh.
// app.js looks every hour whether a copy is due, so a tab left open for days keeps its copies young, and a run cut short is taken up again.
// No import: scripts/check-offline-copies.mjs runs it in Node with a clock of its own.
export const FRESH = 20 * 3600e3, SLOW = 3000, REST = 10 * 60e3, STRIKES = 3, AGAIN = 2 * 3600e3;
export const firstWait = (chance = Math.random()) => 60e3 + chance * 120e3;
export const gapAfter = took => Math.max(3000, 4 * took);
// the server busy or down (5xx, 429) or a statement cancelled for its time: not a "no" about this person's rights (401, 403, 404)
export const isBusy = e => e?.status >= 500 || e?.status === 429 || /statement timeout|57014/i.test(String(e?.message || ''));

const sleep = ms => new Promise(r => setTimeout(r, ms));
export const oneTab = async work => (globalThis.navigator?.locks ? navigator.locks.request('fbc-offline-copies', work) : work());

// calls: [[name, args], …] · ask(name, args) reads one, once · savedAt(name, args) → when its copy was kept, or 0
// alive() false: another person, signed out, offline · busy(): the page's own requests on their way
// tried: what this tab was refused, kept between runs: a "no" is not asked again for FRESH; a read the server was too busy for goes
//   last next time, so that one that always fails never keeps the others from being saved
// → 'done' | 'stopped' (alive said no) | 'slow' (the database is struggling)
export async function saveCopies(calls, { ask, savedAt, alive, busy, tried = new Map(), now = Date.now, wait = sleep }) {
  // Few timers: a hidden tab's are held back to one a minute. A rest is cut in pieces of 15 s so the lock is let go soon after a sign-out.
  const hold = async ms => {
    for (let last = now(), left = ms; left > 0;) {
      if (!alive()) return false;
      await wait(Math.min(15e3, left));
      const t = now(); left -= t > last ? t - last : 15e3; last = t;      // a clock set back does not make the rest longer
    }
    return alive();
  };
  const idle = async () => { while (busy()) { if (!alive()) return false; await wait(500); } return alive(); };
  const keyOf = c => JSON.stringify(c), late = calls.filter(c => tried.get(keyOf(c))?.busy);
  let strikes = 0;
  for (const call of [...calls.filter(c => !late.includes(c)), ...late]) {
    const [name, args] = call, k = keyOf(call), no = tried.get(k);
    if (!alive()) return 'stopped';
    if (no && !no.busy && now() - no.at < FRESH) continue;
    const age = now() - await savedAt(name, args);
    if (age >= 0 && age < FRESH) continue;
    if (!await idle()) return 'stopped';
    const t0 = now();
    let refused = false;
    try { await ask(name, args); tried.delete(k); } catch (e) { refused = isBusy(e); if (e?.status) tried.set(k, { at: now(), busy: refused }); }
    const took = now() - t0;
    if (refused || took > SLOW) {
      if (++strikes >= STRIKES) return 'slow';
      if (!await hold(REST)) return 'stopped';
    } else { strikes = 0; if (!await hold(gapAfter(took))) return 'stopped'; }
  }
  return 'done';
}
