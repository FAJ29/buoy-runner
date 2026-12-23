// Public leaderboard (Supabase). The game only ever calls three checked functions: start a run
// (get a ticket), submit a finished run, and read a board. See docs/leaderboard.sql.
// With no address configured, or offline, every call quietly does nothing.
import { BOARD, BOARD_GHOSTS } from './config.js';

const P = 'buoyRunner.';
const get = (k) => { try { return localStorage.getItem(P + k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(P + k, v); } catch { /* private mode */ } };

let cfg = { ...BOARD };
let readOnly = false;
export function configure(url, key) { cfg = { url, key }; readOnly = false; }       // tests point this at a local server
export function lock() { readOnly = true; }                       // read the board, but post nothing
export const enabled = () => !!(cfg.url && cfg.key);

export function device() {
  let d = get('device');
  if (!d || !/^[A-Za-z0-9-]{16,40}$/.test(d)) {
    d = crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    set('device', d);
  }
  return d;
}

const BAD = /(fuck|shit|cunt|nigg|fagg|bitch|dick|cock|pussy|rape|nazi|hitler|porn|penis|vagina|whore|slut|admin)/;
export const getName = () => get('name') || '';
// Returns '' if the name is fine, otherwise what is wrong with it.
export function nameProblem(n) {
  n = String(n || '').trim();
  if (n.length < 3 || n.length > 12) return 'Use 3 to 12 characters.';
  if (!/^[A-Za-z0-9 _-]+$/.test(n)) return 'Letters, digits, spaces, - and _ only.';
  if (BAD.test(n.toLowerCase().replace(/[ _-]/g, ''))) return 'Pick a different name.';
  return '';
}
export function setName(n) { set('name', String(n).trim()); }

async function rpc(fn, body) {
  const res = await fetch(`${cfg.url.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: cfg.key, Authorization: `Bearer ${cfg.key}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
  });
  if (!res.ok) {
    let msg = '';
    try { msg = (await res.json()).message || ''; } catch { /* not JSON */ }
    throw new Error(msg || 'HTTP ' + res.status);
  }
  return res.json();
}

// v38 has one game. Its scores go on a fresh board, 'endless', once the database knows that name
// (docs/leaderboard.sql). Until then the old 'medium' board is used. Asked once per launch.
let main = null;
function mainBoard() {
  if (!main) {
    main = rpc('br_top', { p_kind: 'all', p_key: 'endless', p_device: device(), p_limit: 1 }).then(() => 'endless', (e) => {
      if (!/bad board/.test(String(e && e.message))) main = null;      // offline: ask again next time
      return 'medium';
    });
  }
  return main;
}
// board: 'medium' (the main board) | 'daily:YYYY-MM-DD'. Resolves to a ticket id, or null.
export async function startTicket(board) {
  if (!enabled() || readOnly) return null;
  try {
    if (board === 'medium') board = await mainBoard();
    return await rpc('br_start', { p_device: device(), p_board: board });
  } catch { return null; }
}
// run: { score, distance, coins, secs }. Resolves to { rank, best, held } or throws. held: the server put
// the score aside for a check, so it is not on the board yet.
export async function submit(ticket, run) {
  return rpc('br_submit', { p_ticket: ticket, p_name: getName(), p_score: Math.floor(run.score), p_distance: Math.floor(run.distance),
    p_coins: Math.floor(run.coins), p_secs: Math.floor(run.secs) });
}
// kind: 'all' | 'week' | 'daily'; key: difficulty, or the date for daily. Resolves to { rows, me }.
export async function top(kind, key) {
  if (key === 'medium') key = await mainBoard();
  return rpc('br_top', { p_kind: kind, p_key: key, p_device: device(), p_limit: 50 });
}

// ---------- ghosts (docs/ghosts.sql) ----------
// The recording of the run that holds a player's place on the board. Until the database has these functions
// every call fails quietly: the board then simply has no Race buttons.
export async function saveGhost(score, seed, course, data) {
  if (!BOARD_GHOSTS || !enabled() || readOnly || !data) return false;
  try { return await rpc('br_ghost_save', { p_device: device(), p_board: await mainBoard(), p_score: Math.floor(score), p_seed: seed, p_course: course, p_data: data }) === true; }
  catch { return false; }
}
// Resolves to a Set of 'name|score' for the places on the board that can be raced on this course.
export async function ghosts(course) {
  if (!BOARD_GHOSTS) return new Set();
  try { return new Set((await rpc('br_ghost_list', { p_board: await mainBoard(), p_course: course })).map((r) => r.name + '|' + r.score)); }
  catch { return new Set(); }
}
// Resolves to { seed, data } or throws.
export async function ghost(name, score) {
  const r = await rpc('br_ghost_get', { p_board: await mainBoard(), p_name: name, p_score: score });
  if (!r || !r.data) throw new Error('no ghost');
  return r;
}
