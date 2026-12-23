// Buoy Runner: game state, main loop, camera, sound hooks and HUD.
import './match.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SKINS, STAGES, POWERS, SCORE, STORE, DIFFICULTY, TUTORIAL, MILESTONE_EVERY, PHYS, speedAt, APP_VERSION, COURSE } from './config.js';
import { World } from './world.js';
import { Player } from './player.js';
import { Spawner, stageAt } from './spawner.js';
import { bindInput } from './input.js';
import { GameAudio } from './audio.js';
import { Particles } from './fx.js';
import { Weather } from './weather.js';
import * as pwa from './pwa.js';
import * as updates from './update.js';
import { bendObject, updateBend } from './bend.js';
import { buildBot } from './botmodel.js';
import { Post } from './post.js';
import { Pace } from './pace.js';
import { Water, WATER_Y } from './water.js';
import { Atmosphere } from './atmosphere.js';
import { Scenery, ZONE_TEXT, zoneAt } from './scenery.js';
import { bank, shop, skins, SKIN_PRICE, SHOP, SHOP_LABEL, missions, history as runLog, exportSave, importSave, randomSeed, stats, trophies, TROPHIES, upgrades, UPGRADES, UPGRADE_KEYS } from './meta.js';
import { BOTS, BotPay } from './bots.js';
import { Boss, bossAt } from './boss.js';
import { Keeper, KEEPER, keeperAt } from './keeper.js';
import { WaveRide, RIDE, rideAt, rideLift, CURRENT, currentAt, JetSki, JET, jetAt, Kraken, DIVE, diveAt, diveUnder, Rivals, Flow, GUT, gutAt, gutIn, gutUnder, gutStart, Gut, chargeAt } from './ride.js';
import { dealRoute, routePieces, doorsAt, tripAt } from './route.js';
import { Fork } from './fork.js';
import { FORK } from './forkplan.js';
import { Under } from './under.js';
import { UNDER, tripLength } from './underplan.js';
import { Taps } from './taps.js';
import * as board from './board.js';
import { Ghost } from './ghost.js';
import { Recorder, decode } from './ghosttrace.js';
import { today } from './meta.js';
import { SEASON, SeasonMissions, items } from './season.js';
import { Lanterns, Scarf } from './winter.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');

// A challenge link (?seed=&diff=&score=) replays a friend's exact course with their score to beat.
// Newer links add the friend's name (&by=) and a recording of the run (#g=), which races you as a ghost.
let challenge = null;
{
  const rec = /[#&]g=([A-Za-z0-9_-]+)/.exec(location.hash);
  const seed = Number(params.get('seed')) >>> 0, score = Math.floor(Number(params.get('score')) || 0);
  if (seed) challenge = { seed, diff: 'medium', score };      // links from before v38 named a difficulty; there is one now
  if (challenge) {
    const by = (params.get('by') || '').trim();
    challenge.name = by && !board.nameProblem(by) ? by : '';
    // The link ends in one spare letter: some chat apps leave a final - or _ out of a link.
    if (rec) loadTrace(challenge, rec[1].slice(0, -1));
  }
  if (params.has('seed')) {
    for (const k of ['seed', 'diff', 'score', 'by']) params.delete(k);
    const q = params.toString();
    history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + (rec ? '' : location.hash));
  }
}
// Puts the recording on the challenge if it can be read and was made on this version's course.
function loadTrace(c, text) {
  const tr = decode(text);
  if (tr && tr.course === COURSE) c.trace = tr;
  else c.noGhost = tr ? 'The ghost was recorded on another version of the game, so it cannot run here.' : 'The ghost in this link is damaged.';
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const DAY_LENGTH = 2000;   // every run starts at midday; sunset comes at about 840 m, night at 1200 m
const TOD_FIXED = params.has('tod') ? Number(params.get('tod')) : null;   // ?tod=0.6 pins the time of day (testing)

const START_AT = DEBUG ? Math.max(0, Number(params.get('from')) || 0) : 0;       // ?debug&from=5300 starts every run there (testing; never ranked)

const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

// ---------- saved choices (with migrations from earlier versions) ----------
if (store.get(STORE.skin) === 'Cyclist') store.set(STORE.skin, 'Racer');
if (store.get(STORE.best) && !store.get(STORE.best + '.medium')) store.set(STORE.best + '.medium', store.get(STORE.best));
let savedSettings = {};
try { savedSettings = JSON.parse(store.get(STORE.settings, '{}')) || {}; } catch { /* ignore a damaged entry */ }
const settings = Object.assign(
  { master: 0.8, music: 0.5, sfx: 0.8, muted: false, graphics: 'auto', vibrate: true, reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches },
  savedSettings,
);
const saveSettings = () => store.set(STORE.settings, JSON.stringify(settings));

// ---------- renderer and picture quality ----------
// Graphics setting: 'auto' starts at the maximum and steps down a ladder if a run drops below
// about 55 fps; 'sharp' is the maximum, locked; 'battery' is the plain renderer at low resolution.
// Each ladder rung: screen pixel ratio cap, shadow map size (0 = off), bloom, and "low" (plain
// renderer, simple sky and water).
if (!['auto', 'sharp', 'battery'].includes(settings.graphics)) settings.graphics = 'auto';
const LADDER = [
  // Shadows: the sun's shadow covers 20 x 24 m, so 1024 is already about 2 cm per texel.
  { ratio: 2.5, shadow: 1024, bloom: true },
  { ratio: 2.25, shadow: 1024, bloom: true },
  { ratio: 2, shadow: 1024, bloom: true },
  { ratio: 2, shadow: 1024, bloom: true },
  { ratio: 1.5, shadow: 1024, bloom: true },
  { ratio: 1.5, shadow: 0, bloom: true },
  { ratio: 1.25, shadow: 0, bloom: false },
  { ratio: 1.5, shadow: 0, bloom: false, low: true },
  { ratio: 1, shadow: 0, bloom: false, low: true },
];
const BATTERY = LADDER[7];
// Auto remembers the rung a phone needed. Every fifth launch without a step down tries one rung better
// (trying at every launch made the first run after each launch the slow one).
let autoLevel = clamp(Number(settings.autoLevel) || 0, 0, LADDER.length - 1);
settings.autoWait = autoLevel > 0 ? (Number(settings.autoWait) || 0) + 1 : 0;
if (settings.autoWait >= 5) { settings.autoWait = 0; autoLevel--; settings.autoLevel = autoLevel; }
saveSettings();
const pace = new Pace(settings.pace);      // resolution within a rung, frame by frame
const SHARP = { ratio: 3, shadow: 2048, bloom: true };
const Q = () => (settings.graphics === 'sharp' ? SHARP : settings.graphics === 'battery' ? BATTERY : LADDER[autoLevel]);
const quality = { shadowSize: params.has('noshadows') ? 0 : Q().shadow };
const canvas = $('game');
// Edge smoothing happens in the post-processing buffer, so the canvas itself needs none.
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.NeutralToneMapping;     // used by the plain renderer; post.js does its own
const post = new Post(renderer);

const targetRatio = () => Math.min(window.devicePixelRatio || 1, Q().ratio);
function applyQuality() {
  const q = Q();
  if (renderer.getPixelRatio() !== targetRatio()) renderer.setPixelRatio(targetRatio());
  const [w, h] = viewSize();
  renderer.setSize(w, h, false);
  if (q.low) post.dispose();
  else {
    const r = renderer.getPixelRatio();
    post.setSize(w * r, h * r, r > 2.1 ? 2 : 4);
    post.bloom = q.bloom;
  }
  world.setShadows(params.has('noshadows') ? 0 : q.shadow);
  water.setLow(!!q.low);
  atmosphere.setLow(!!q.low);
}
function drawFrame(cam = camera) {
  if (Q().low) renderer.render(scene, cam); else post.render(scene, cam);
}

// Auto mode watchdog: average fps over 2 s windows of play. When two slow windows in a row come with the
// resolution already at its lowest (pace.js), the next Play gets a lower rung, two at most per run.
const watch = { t: 0, frames: 0, bad: 0, grace: 0 };
function watchFps(rawMs) {
  if (settings.graphics !== 'auto' || g.state !== 'playing' || rawMs > 250) { watch.t = 0; watch.frames = 0; return; }
  if (watch.grace > 0) { watch.grace -= rawMs; return; }
  watch.t += rawMs; watch.frames++;
  if (watch.t < 2000) return;
  const fps = 1000 * watch.frames / watch.t;
  watch.t = 0; watch.frames = 0;
  watch.fps = fps;
  watch.bad = fps < 917 / pace.target && (Q().low || pace.atFloor) ? watch.bad + 1 : 0;      // 55 on a 60 Hz screen
  if (watch.bad >= 2 && (pendingLevel ?? autoLevel) < LADDER.length - 1 && pendingSteps < 2) {
    watch.bad = 0;
    watch.grace = 1500;                    // let the change settle before measuring again
    pendingSteps++;
    // Skip rungs that would look the same on this screen (a ratio cap above what the screen has).
    const sig = (q) => [Math.min(window.devicePixelRatio || 1, q.ratio), q.shadow, q.bloom, !!q.low].join();
    let next = pendingLevel ?? autoLevel;
    const before = sig(LADDER[next]);
    do next++; while (next < LADDER.length - 1 && sig(LADDER[next]) === before);
    // Not applied now: a change of resolution, shadows or shader quality rebuilds GPU state and stalls the
    // frame. It waits for the next Play, pause or game over (applyPendingQuality), where warmAll follows.
    pendingLevel = next;
    settings.autoLevel = next;
    settings.autoWait = 0;
    saveSettings();
    if (DEBUG) console.log(`[buoy] auto graphics: ${fps.toFixed(0)} fps, rung ${next} from the next Play or pause`, LADDER[next]);
  }
}
let pendingSteps = 0, runLevel = 0;      // runLevel: the rung this run was played on
let pendingLevel = null;
// Applies a step-down the watchdog asked for. Call only where nothing is moving (Play, pause, game over).
function applyPendingQuality() {
  if (pendingLevel === null) return false;
  const before = targetRatio();
  autoLevel = pendingLevel;
  pendingLevel = null; pendingSteps = 0;
  pace.rescale(before, targetRatio());
  applyQuality();
  return true;
}
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 220);
// The page (styles.css) decides how big the picture is; the canvas fills it and is measured, never guessed
// from the screen: an iPhone does not draw below the end of the page, so a taller picture was cut off.
function viewSize() {
  return [canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight];
}
// Some iPhones keep the page one status bar short of the bottom for good. The home bar is then in that
// strip, not over the page, so the buttons need no room for it (--short, see styles.css).
const insetProbe = document.createElement('div');
insetProbe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top,0px);visibility:hidden;pointer-events:none';
document.body.appendChild(insetProbe);
function fitInsets(w, h) {
  let short = 0;
  if (navigator.standalone === true && h > w) {
    const gap = Math.max(screen.width, screen.height) - h, top = insetProbe.offsetHeight;
    if (top > 0 && Math.abs(gap - top) <= 2) short = gap;
  }
  document.documentElement.style.setProperty('--short', short + 'px');
  $('stripNote').classList.toggle('hidden', !short);      // Settings says how to get rid of the strip
}
const PORTRAIT_FOV = 78, NARROW = 0.44;
let sized = '';
function resize() {
  const [w, h] = viewSize();
  sized = `${w}x${h}@${window.devicePixelRatio}`;
  fitInsets(w, h);
  applyQuality();
  camera.aspect = w / h;
  // Keep all lanes in view: wider upward in portrait, and more so in a strip narrower than any phone (split screen).
  camera.userData.baseFov = camera.aspect >= 0.8 ? 60 : camera.aspect >= NARROW ? PORTRAIT_FOV
    : Math.min(100, 2 * THREE.MathUtils.RAD2DEG * Math.atan(Math.tan(PORTRAIT_FOV / 2 * THREE.MathUtils.DEG2RAD) * NARROW / camera.aspect));
  camera.updateProjectionMatrix();
}
// Resizing frees and rebuilds every picture buffer (tens of MB), so a burst of resize events (Safari's
// toolbar sliding in and out) is handled once, after it settles, and only if the size really changed.
// The observer also catches changes that come without a resize event (an iPhone app growing after launch).
let resizeT = 0;
function resizeSoon() {
  clearTimeout(resizeT);
  resizeT = setTimeout(() => {
    const [w, h] = viewSize();
    if (sized !== `${w}x${h}@${window.devicePixelRatio}`) resize(); else fitInsets(w, h);
  }, 200);
}
window.addEventListener('resize', resizeSoon);
window.addEventListener('orientationchange', resizeSoon);
if (window.ResizeObserver) new ResizeObserver(resizeSoon).observe(canvas);
const audio = new GameAudio(settings);
const particles = new Particles(scene);
const trail = new Particles(scene, 48, { glow: 1.7 });
const sparks = new Particles(scene, 140, { glow: 2.4 });
const world = new World(scene, quality);
const water = new Water(scene);
const atmosphere = new Atmosphere(scene, world, water);
const weather = new Weather(scene, camera, world);
atmosphere.update(TOD_FIXED ?? 0, weather, 0);
resize();
const spawner = new Spawner(scene, quality, particles);
const spray = new Particles(scene, 200, { round: true });
const scenery = new Scenery(scene, spray, water, (big) => {
  later(1, () => audio.splash(big));
  if (big) { g.shake = Math.max(g.shake, 0.3); later(2, () => buzz(30)); g.lens = Math.max(g.lens || 0, 0.7); g.heavyT = Math.max(g.heavyT || 0, 1.2); }
});
const ride = new WaveRide(scene, scenery.waveGeo, scenery.waveMat);
const jet = new JetSki(scene);
const kraken = new Kraken(scene);
const gut = new Gut(scene);          // inside the kraken: from the second dive on it swallows you
// Rival gates: where the top run, the run just above yours and your own best ended (from the leaderboard).
const rivals = new Rivals(scene);
const flowFx = new Flow(scene);        // wind streaks on the walkway, current streaks under the sea
let rivalRows = null;
function fetchRivals() {
  if (!board.enabled()) return;
  board.top('all', 'medium').then((r) => { rivalRows = r; }).catch(() => {});
}
function setRivals() {
  const list = [];
  if (rivalRows && g.mode === 'normal') {
    const rows = rivalRows.rows || [], me = rows.find((r) => r.me);
    const add = (r) => { if (r && r.distance > 80 && !list.some((x) => Math.abs(x.dist - r.distance) < 40)) list.push({ dist: r.distance, name: r.name, rank: r.rank, me: !!r.me }); };
    add(rows[0]);
    if (me) { add(rows.find((r) => r.rank === me.rank - 1)); add(me); }
    else add(rows[rows.length - 1]);
  }
  rivals.set(list.slice(0, 3));
}
const rideNow = () => (g.mode === 'tutorial' ? 0 : rideLift(g.distance));
spawner.zone = (d) => (g.mode === 'tutorial' ? '' : zoneAt(d));
spawner.lift = (d) => (g.mode === 'tutorial' ? 0 : RIDE.height * rideLift(d));
spawner.lift.max = RIDE.height;
// The fork: the jetty, or a string of barges beside it with fewer lanes and more coins (fork.js).
const TOW_HINTS = 3;          // the first few times the sign is also explained in words
const fork = new Fork(scene, spawner, {
  near(f) {
    const n = Number(store.get('buoyRunner.tows', 0)) || 0;
    if (n >= TOW_HINTS) return;
    store.set('buoyRunner.tows', String(n + 1));
    toast(`${f.side < 0 ? 'Left' : 'Right'} lane: the tow. Harder, more coins`, 2.2);
  },
  take() { popup('On the tow!'); audio.horn(); buzz([15, 25, 15]); addFlow(); },
  pass() {},
  end() {
    g.tally.tows++;
    g.coins += FORK.reward;
    g.score += 300 * mult();
    addFlow();
    toast(`Tow crossed! +${FORK.reward} coins`, 2);
    audio.newBest();
  },
});
spawner.plain = (d) => !!fork.at(d, 40);
spawner.towY = (d, t) => fork.height(d, t);
world.opens = (d0, d1) => fork.opens(d0, d1);
world.side = scenery.side = (d, margin) => fork.side(d, margin);
// Where no fork can stand: a set piece or a trip under the jetty is there. The wind may blow; on the tow it does not reach the bot.
const forkBusy = (d) => rideAt(d, 20) >= 0 || jetAt(d) >= 0 || jetAt(d + 10) >= 0 || jetAt(d - 10) >= 0 || bossAt(d, 25, 5) >= 0
  || diveAt(d) >= 0 || diveAt(d + 30) >= 0 || gutAt(d) >= 0 || keeperAt(d, 40) >= 0 || tripAt(d);
// Under the jetty: a hole is a way down where no set piece and no fork stands over the whole trip.
const trip = new Under(scene, spawner);
const LESSON = 400;        // the tutorial's one way down (metres); holes over all three lanes, so everybody meets it
spawner.doors = () => (g.mode === 'tutorial' ? [LESSON] : doorsAt());
spawner.door = (d) => {
  if (g.mode === 'tutorial') return d >= LESSON && d < LESSON + 40;
  const end = d + tripLength(speedAt(diff(), d));
  for (let x = d; x < end + 10; x += 10) if (rideAt(x) >= 0 || jetAt(x) >= 0 || bossAt(x, 20) >= 0 || diveAt(x) >= 0 || gutAt(x) >= 0 || keeperAt(x, 20) >= 0 || fork.at(x)) return false;
  return true;
};
// Taps: zap orbs, knock the drone's crates back, swing over holes.
const taps = new Taps(scene, camera, sparks, {
  zap(orb, kind) {
    g.tally.zaps++;
    g.coins += kind.coins * mult(); g.zaps = (g.zaps || 0) + 1;
    addFlow(); audio.power('magnet'); buzz(12);
    popup(`Zap! +${kind.coins * mult()}`);
    if (orb.kind !== 'blue') return;
    // Blue: the next solid obstacle in the bot's lane is knocked away.
    let best = null;
    for (const o of spawner.obstacles) {
      if (!o.on || !o.live || o.flying || o.type === 'gap' || o.type === 'tsunami' || o.type === 'link' || Math.abs(o.cx - player.x) > (o.hit?.hw ?? 1) + 0.3) continue;
      const ahead = player.z - o.z;
      if (ahead > 2 && ahead < 60 && (!best || o.z > best.z)) best = o;
    }
    if (best) knock(best, 0);
  },
  deflect(o) {
    knock(o, 1);
    if (o.type === 'tentacle' && g.diveK >= 0) krakenHit();
    g.coins += 5 * mult(); g.deflects = (g.deflects || 0) + 1;
    addFlow(); buzz(18);
    popup('Sent back! +' + 5 * mult());
  },
  swing(o, perfect) {
    g.tally.swings++; botPay.event('air');
    o.live = false; o.passed = true;                      // the rope carries the bot over, whatever the speed
    player.grounded = true; player.jump();
    const coins = (perfect ? 12 : 4) * mult();
    g.coins += coins; g.swings = (g.swings || 0) + 1; g.jumps++;
    addFlow(); if (perfect) addFlow();
    audio.jump(); audio.near(); buzz(perfect ? [10, 30, 20] : 10);
    popup((perfect ? 'Perfect swing! +' : 'Swing! +') + coins);
  },
});
// Throws an obstacle off the jetty. up 1: straight up, back at the drone.
function knock(o, up) {
  o.flying = true; o.live = false;
  o.vx = up ? 0 : (o.cx >= 0 ? 1 : -1) * 7; o.vy = up ? 17 : 9; o.spin = 9; o.dropY = 0;
  if (o.markers) o.markers.forEach((m) => { m.visible = false; });
  audio.smash();
  sparks.burst(o.cx, o.mesh.position.y + 0.8, o.z, 18, '#ffd36a', { speed: 6, up: 5, size: 0.13, life: 0.6, grav: 10 });
}
function onTap(x, y) {
  const did = taps.tap(x, y, { player, speed: g.speed, obstacles: spawner.obstacles });
  if (did === 'swing' && g.hint) endHint();
}
spawner.makeWave = () => new THREE.Mesh(scenery.waveGeo, scenery.waveMat);
const boss = new Boss(scene, spawner, sparks, {
  warn() { toast(touch ? '⚠ Rogue drone! Tap its crates to send them back' : '⚠ Rogue drone! Click its crates to send them back', 2.8); audio.horn(); buzz([40, 60, 40]); setText('bossName', 'Rogue drone'); $('bossBar').classList.remove('hidden'); watchObj(boss.root, 1.8); },
  drop() { audio.lane(); },
  down(reward) {
    g.coins += reward; g.bosses++;
    g.score += 500 * mult();
    addFlow();
    toast(`Drone down! +${reward} coins`, 2.4);
    audio.shipHit(); audio.newBest();
    g.shake = Math.max(g.shake, 0.4);
    buzz([30, 40, 30]);
    $('bossBar').classList.add('hidden');
  },
  gone() { $('bossBar').classList.add('hidden'); },
});
// The Keeper: a hermit crab in a lighthouse, far beyond the kraken. Running into a flare fires it at the lamp.
const keeper = new Keeper(scene, spawner, sparks, {
  warn() {
    toast('🦀 The Keeper! Run into the green flares to put out its lamp', 3.2);
    audio.horn(); later(2, () => audio.splash(true)); buzz([40, 60, 40, 60, 80]);
    setText('bossName', 'The Keeper'); $('bossBar').classList.remove('hidden');
    g.shake = Math.max(g.shake, 0.4); g.heavyT = Math.max(g.heavyT || 0, 1.5);
    watchObj(keeper.root, 2);
  },
  windup(type) { if (type === 'ridge') audio.whale(); else audio.slide(); },
  slam(z) {
    later(1, () => audio.shipHit());
    g.shake = Math.max(g.shake, 0.35); buzz(30);
    particles.burst(0, 0.4, z, 24, '#a8743f', { speed: 7, up: 8, size: 0.22, spread: 5 });
  },
  hawser(z) { audio.smash(); spray.burst(0, 1.4, z, 16, '#e8f7ff', { speed: 4, up: 3, size: 0.16, life: 0.5, spread: 5 }); },
  burn(x) { audio.hiss((x - player.x) / 3); },
  scorch() {
    particles.burst(player.x, 0.5, player.z, 14, '#fff3a0', { speed: 5, up: 7, size: 0.13, life: 0.6 });
    events.hit({ type: 'beam' });
  },
  fire() { audio.power('speed'); addFlow(); buzz(20); popup('Flare away!'); },
  hit(n, need) {
    g.coins += KEEPER.perHit * mult();
    g.score += 150 * mult();
    toast(`Lamp hit ${n} / ${need}`, 1.2);
    audio.thunder(); g.shake = Math.max(g.shake, 0.35); buzz([20, 30, 40]);
  },
  down(reward) {
    g.coins += reward; g.bosses++; g.tally.keepers++;
    g.score += 1500 * mult();
    addFlow();
    toast(`Lights out! +${reward} coins, and its hoard`, 3);
    audio.shipHit(); later(3, () => audio.newBest());
    g.shake = Math.max(g.shake, 0.6); g.heavyT = Math.max(g.heavyT || 0, 1.8);
    buzz([40, 40, 80, 40, 120]);
    $('bossBar').classList.add('hidden');
  },
  away(reward) {
    g.coins += reward;
    toast(`It scuttles off. +${reward} coins. Use more flares next time`, 2.8);
    $('bossBar').classList.add('hidden');
  },
  gone() { $('bossBar').classList.add('hidden'); },
});
let player = null;
const botPay = new BotPay();         // coins the bot's ability earns: they go to the bank, never into the score
let ghost = null;                      // the friend's recorded run, made with the player at load
const recorder = new Recorder();       // records this run, for a challenge link or the leaderboard
const friend = () => challenge?.name || 'Your friend';
// The season (season.js): its lanterns, its missions and what was earned in it. All null outside a season.
const winter = SEASON ? new SeasonMissions(SEASON, bank) : null;
if (SEASON) weather.driftN = SEASON.flakes;
let scarf = null;
const lanterns = SEASON?.id === 'winter' ? new Lanterns(scene, {
  blocked: (d) => rideAt(d) >= 0 || diveAt(d) >= 0 || gutAt(d) >= 0 || !!chargeAt(d),
  lit(x, y, z) {
    sparks.burst(x, y, z, 10, '#ffb347', { speed: 2.4, up: 3, size: 0.07, life: 0.5, grav: 6, spread: 0.2 });
    audio.flow(Math.min(4, lanterns.count % 5));
    popup(`Lantern ${lanterns.count}`);
    buzz(10);
  },
}) : null;

// ---------- game state ----------
const g = {
  state: 'loading', // loading | menu | settings | credits | intro | playing | paused | dying | over
  distance: 0, score: 0, coins: 0, speed: 0, t: 0, real: 0, stage: 0, shake: 0,
  timeScale: 1, introT: 0, dyingT: 0, overT: 0, isBest: false, bestAnnounced: false, best: 0,
  nextMilestone: MILESTONE_EVERY, swoop: null, swoopPending: 0, lastNear: -9, swoops: 0, nearMisses: 0,
  diffKey: 'medium',
  skin: SKINS.includes(store.get(STORE.skin)) && skins.owned(store.get(STORE.skin)) ? store.get(STORE.skin) : SKINS[0],
  lives: 0,
  powers: { speed: 0, shield: 0, magnet: 0, double: 0 },
  mode: 'normal',          // normal | tutorial | challenge
  runDiffKey: null, seed: 0, jumps: 0, slides: 0, powersN: 0, smashes: 0,
  flow: 0, flowT: 0, maxFlow: 0, camRoll: 0, camDip: 0, camG: 0, lastX: 0,
  combo: 0, lastCoin: -9, hitstop: 0, hint: null, trailT: 0, missionT: 0, mark: { coins: 0, dist: 0 }, runMissions: [],
};
const diff = () => (g.runDiffKey === 'tutorial' ? TUTORIAL : DIFFICULTY[g.runDiffKey || g.diffKey]);
const buzz = (ms) => { if (settings.vibrate) pwa.haptic(ms); };
// Work that can wait a frame or two. A crash starts its particles at once; its sound and its haptic tap
// follow on the next frames, so they do not all land in the same 16 ms.
const laterQ = [];
const later = (frames, fn) => laterQ.push({ frames, fn });
function runLater() {
  for (let i = laterQ.length - 1; i >= 0; i--) if (--laterQ[i].frames <= 0) { const f = laterQ[i].fn; laterQ.splice(i, 1); f(); }
}
pwa.setAudioMode(!!settings.loud);
const bestKey = () => STORE.best + '.' + (g.runDiffKey || g.diffKey);
// A best score made on the old Hard setting still counts; Hard was the harder game.
const getBest = () => Math.max(Number(store.get(bestKey(), 0)) || 0, g.runDiffKey === 'tutorial' ? 0 : Number(store.get(STORE.best + '.hard', 0)) || 0);

// Milestone camera swoops need an empty stretch of track, so no obstacles spawn there.
function quietZone(d) {
  if (g.mode !== 'tutorial' && bossAt(d, -15, 5) >= 0) return true;       // normal rows run on while the drone flies in
  if (g.mode !== 'tutorial' && keeperAt(d, 25, 5) >= 0) return 'bare';      // the Keeper: no rows and no coins, it brings its own
  if (g.mode !== 'tutorial' && rideAt(d, 14) >= 0) return true;      // the wave ride and the drone's stretch have their own obstacles
  if (fork.quiet(d)) return true;
  const k = Math.round(d / MILESTONE_EVERY);
  if (k < 1 || k % 2) return false;      // the swoop comes every 1000 m; at 500, 1500 ... the whale leaps at the side and the run goes on
  const m = k * MILESTONE_EVERY;
  // Close to the wave or the drone there is no swoop (the whale leaps at the side instead): two quiet stretches in a row are dull.
  if (g.mode !== 'tutorial' && (rideAt(m, 150) >= 0 || bossAt(m, 150) >= 0 || keeperAt(m, 150) >= 0)) return false;
  return d > m - 2 && d < m + 2.2 * speedAt(diff(), m) + 6;
}

const SCREENS = ['loading', 'welcome', 'menu', 'pause', 'over', 'credits', 'settings', 'shop', 'install', 'trophies', 'board', 'season'];
function show(id) {
  for (const s of SCREENS) $(s).classList.toggle('show', s === id);
  $('hud').classList.toggle('hidden', !['intro', 'playing', 'paused', 'dying', 'revive'].includes(g.state));
}
function setState(s, screen) {
  g.state = s;
  g.gate = false;          // any real screen change ends the welcome gate
  show(screen);
  if (typeof showUpdate === 'function') showUpdate();
  pwa.keepAwake(s === 'intro' || s === 'playing');    // no screen dimming mid-run
}

function newRun() {
  laterQ.length = 0;      // sounds and taps queued by the last run do not play in the next one
  g.runDiffKey = g.mode === 'tutorial' ? 'tutorial' : g.mode === 'challenge' && challenge ? challenge.diff : null;
  hintsSeen = new Set();
  g.seed = g.mode === 'challenge' && challenge ? challenge.seed : randomSeed();
  Object.assign(g, { flow: 0, flowT: 0, maxFlow: 0, maxCombo: 0, nightDist: 0, storms: 0, snows: 0, lifeSaves: 0, runSecs: 0, revives: 0, rideA: 0, rideK: -1, curK: -1, curT: 0, curWarn: 0, curDir: 0, curHold: 0, jetK: -1, jetT: 0, jetOff: -1, chain: 0, chainT: 0, ramps: 0, krakenSeen: false, diveK: -1, diveA: 0, diveHits: 0, diveT: 0, lookUntil: 0, lookObj: null, lookSide: 0, chargeK: -1, chargeT: 0, crunchT: 0, gutK: -1, gutA: 0, tally: { ramps: 0, rides: 0, krakens: 0, swings: 0, zaps: 0, guts: 0, tows: 0, keepers: 0 } });
  $('flow').classList.add('hidden');
  Object.assign(g, { lives: 0, jumps: 0, slides: 0, powersN: 0, smashes: 0, combo: 0, lastCoin: -9, hitstop: 0, hint: null,
    missionT: 0, mark: { coins: 0, dist: 0 }, runMissions: [] });
  $('combo').classList.add('hidden');
  $('hint').classList.remove('show');
  Object.assign(g, { distance: 0, score: 0, coins: 0, stage: diff().startStage, shake: 0, timeScale: 1, swoop: null,
    swoopPending: 0, nextMilestone: MILESTONE_EVERY, isBest: false, bestAnnounced: false, lastNear: -9,
    swoops: 0, nearMisses: 0 });
  g.best = getBest();
  for (const k in g.powers) g.powers[k] = 0;
  g.speed = diff().start;
  dealRoute(g.seed);
  fork.deal(g.seed, forkBusy, g.mode !== 'tutorial');
  player.reset();
  world.reset(0);
  spawner.reset(diff(), quietZone, g.seed);
  trip.reset(); trip.arm = UNDER.arm + upgrades.airTime(); g.camG = 0; g.doorSaid = false; g.unders = 0; g.roofs = 0;
  $('airBar').classList.add('hidden');
  setRivals();
  recorder.reset();
  ghost?.reset();
  if (g.mode === 'challenge') ghost?.start();
  particles.clear();
  trail.clear();
  sparks.clear();
  spray.clear();
  scenery.reset();
  flowFx.reset(); g.gust = 0; g.flowDir = 1;
  taps.reset();
  g.tapTips = g.mode === 'tutorial' ? { zap: 6, swing: true } : null;
  boss.reset(g.seed);
  keeper.reset(g.seed);
  if (START_AT && g.mode !== 'tutorial') startAt(START_AT);
  $('bossBar').classList.add('hidden');
  g.bosses = 0;
  g.powerMax = {};
  for (const k of UPGRADE_KEYS) g.powerMax[k] = POWERS[k].dur * upgrades.durMult(k);
  botPay.start(g.skin);
  g.jetHull = 0;
  g.magnetRadius = POWERS.magnet.radius + upgrades.magnetBonus();
  g.zone = 'sea';
  weather.set(null, true);
  g.weather = null;
  g.todStart = TOD_FIXED ?? (g.mode === 'tutorial' ? 0 : SEASON?.tod ?? 0);
  lanterns?.reset();
  g.balls = 0; g.lanternTip = false; g.markS = { lanterns: 0, snowballs: 0, snows: 0 };
  hud(true);
}

// Testing: puts the bot at distance d before the run begins.
function startAt(d) {
  g.distance = d;
  g.ticket = null;
  g.nextMilestone = (Math.floor(d / MILESTONE_EVERY) + 1) * MILESTONE_EVERY;
  g.stage = stageAt(d, diff());
  g.bestAnnounced = true;
  player.z = -d;
  spawner.nextZ = -d - 45;
  world.reset(-d);
}

// Builds, compiles and draws once (off screen) everything a run can show. Run at load, at every Play
// and when the app comes back from the background, where iOS may have dropped what was prepared.
function warmAll() {
  if (!player) return;
  spawner.warm(renderer, camera, Q().low ? null : post.sceneRT);
  progsAtPlay = renderer.info.programs.length;     // any shader compiled after this point is flagged as a mid-run build
}
function startRun(mode = g.mode) {
  g.mode = mode === 'challenge' && !challenge ? 'normal' : mode;
  pwa.goFullscreen();
  if (!g.persistAsked) { g.persistAsked = true; pwa.protectStorage(); }
  missions.startRun();
  // World leaderboard: every counted run starts by asking the server for a ticket.
  g.ticket = g.mode === 'tutorial' ? null : board.startTicket('medium');
  audio.unlock();
  audio.setPaused(false);
  applyPendingQuality();
  runLevel = autoLevel;
  pace.startRun();
  Object.assign(lag, { count: 0, worst: 0, at: 0, zone: '' });
  watch.bad = 0;
  ghost?.set(g.mode === 'challenge' ? challenge.trace || null : null, challenge?.name || 'Friend');      // before warmAll, which sends the name sign to the graphics chip
  warmAll();          // behind the Play press: everything the run can show is ready before the first step
  newRun();
  g.introT = 0;
  player.play('intro');
  audio.startMusic('run');
  setState('intro', null);
}

function endIntro() {
  if (g.state !== 'intro') return;
  player.act = null;
  player.yaw = Math.atan2(Math.sin(player.yaw), Math.cos(player.yaw));
  setState('playing', null);
}

function toMenu() {
  if (g.mode === 'tutorial') g.mode = 'normal';
  audio.setPaused(false);
  newRun();
  audio.startMusic('menu');
  setState('menu', 'menu');
  refreshMenu();
}

function pause(on) {
  if (on && (g.state === 'playing' || g.state === 'intro')) {
    g.pausedFrom = g.state;
    setState('paused', 'pause');
    missions.flush(); winter?.flush(); // the app may be closed from here
    settings.pace = pace.save(); saveSettings();
    if (applyPendingQuality()) warmAll();
    audio.setPaused(true);
  } else if (!on && g.state === 'paused') {
    setState(g.pausedFrom || 'playing', null);
    audio.setPaused(false);
  }
}

// ---------- revive: pay coins from the bank to get up and keep the run going ----------
// Twice a run at most, dearer the second time. The Yes button is dead for the first moment, so a
// swipe still in the air when the card opens cannot buy by accident.
// The price follows what the run has paid: a third of its coins the first time, all of them the second
// (to the next 50), so it stays a real choice after a short run and after a long one.
const REVIVE = { floor: [250, 600], share: [1 / 3, 1], time: 5, guard: 0.7 };
const revivePrice = () => Math.max(REVIVE.floor[g.revives], Math.ceil((g.coins * REVIVE.share[g.revives]) / 50) * 50);
const canRevive = () => g.mode !== 'tutorial' && g.revives < REVIVE.floor.length && bank.get() >= revivePrice();
function offerRevive() {
  const price = revivePrice();
  g.state = 'revive';
  g.reviveT = REVIVE.time;
  $('reviveText').textContent = `Keep going? You have 🪙 ${bank.get()}. A revived run is not ranked.`;
  $('reviveYes').textContent = `Continue for 🪙 ${price}`;
  $('reviveYes').disabled = true;
  $('revive').classList.remove('hidden');
}
function endRevive(yes) {
  if (g.state !== 'revive') return;
  $('revive').classList.add('hidden');
  if (!yes || !bank.spend(revivePrice())) { gameOver(); return; }
  g.revives++;
  player.dead = false;
  player.y = trip.state === 'under' ? UNDER.floor : player.ground; player.vy = 0; player.grounded = true; player.gravK = 1; player.rising = false;
  player.root.rotation.x = 0;
  spawner.clearNear(player.z, 45);
  g.powers.shield = Math.max(g.powers.shield, 3);
  g.shake = Math.max(g.shake, 0.3);
  g.state = 'playing';
  buzz(40);
  audio.newBest();
  toast('Back on your feet!', 1.6);
  particles.burst(player.x, 1, player.z - 0.5, 18, '#ffd23f', { speed: 4, up: 6, size: 0.14 });
}
$('reviveYes').onclick = () => endRevive(true);
$('reviveNo').onclick = () => { audio.click(); endRevive(false); };

// Wave ride: a word when it starts, coins when it has carried the bot to the end.
function rideEvents() {
  const k = g.rideA > 0 ? rideAt(g.distance) : -1;
  if (k >= 0 && g.rideK !== k) {
    g.rideK = k;
    toast('🌊 Wave ride! Weave for the coins', 2.4);
    audio.milestone();
    g.lens = Math.max(g.lens || 0, 0.6);
  } else if (k < 0 && g.rideK >= 0 && g.rideA === 0) {
    g.rideK = -1;
    g.coins += RIDE.reward; g.tally.rides++;
    g.score += 300 * mult();
    toast(`Wave ridden! +${RIDE.reward} coins`, 2.2);
    audio.newBest();
  }
}

// Cross wind: warn (the side it comes from glows, streaks fly), then shove the bot one lane.
// A shove waits for a gap in the obstacles, so it never throws the bot straight into one.
function currents(dt) {
  if (trip.state) return;               // no wind under the jetty, and none on the roofs
  if (fork.at(g.distance)) { g.curWarn = 0; g.curT = Math.max(g.curT, 1); return; }      // no shove at a fork: the lane is the player's choice there
  // On the walkway it is a cross wind. Under the sea, in the dive, the same push is a current.
  const under = g.diveK >= 0;
  const k = g.mode === 'tutorial' ? -1 : under ? 1000 + g.diveK : currentAt(g.distance);
  if (k < 0) {
    if (g.curK >= 1000) g.curK = -1;      // surfaced: the dive pays its own reward
    if (g.curK >= 0) {
      g.curK = -1; g.curWarn = 0;
      g.coins += CURRENT.reward;
      toast(`Through the wind! +${CURRENT.reward} coins`, 2.2);
      audio.newBest();
    }
    return;
  }
  if (g.curK !== k) {
    g.curK = k; g.curT = under ? 3 : 1.6; g.curWarn = 0;
    if (!under) { toast('💨 Cross wind! It pushes you sideways', 2.6); audio.horn(); }
  }
  if (g.curWarn > 0) {
    g.curWarn -= dt;
    if (g.curWarn <= 0) {
      if (spawner.clearAhead(player.z, g.speed, 0.7)) {
        player.move(g.curDir);
        audio.lane();
        buzz(25);
        g.shake = Math.max(g.shake, 0.18);
        spray.burst(player.x - g.curDir * 1.2, 0.9, player.z, 12, under ? '#d8f6ff' : '#ffffff', { speed: under ? 3 : 9, up: 1, size: under ? 0.16 : 0.09, life: 0.5, spread: 1.2, grav: under ? -1 : 2 });
        if (!player.act) player.play('look', { side: g.curDir });
        g.curT = CURRENT.gap + Math.random() * 1.2 + (under ? 1.5 : 0);
      } else if ((g.curHold += dt) < 2) g.curWarn = 0.001;       // obstacles close ahead: hold the shove
      else g.curT = 1;                                           // no gap came: let this one go
    }
  } else if ((g.curT -= dt) <= 0) {
    g.curDir = player.lane === 0 ? 1 : player.lane === 2 ? -1 : (Math.random() < 0.5 ? -1 : 1);
    g.curWarn = CURRENT.warn; g.curHold = 0; g.curT = 99;
    edgeWarn(-g.curDir);
    toast(under ? (g.curDir > 0 ? 'Current ➡' : '⬅ Current') : (g.curDir > 0 ? 'Gust ➡' : '⬅ Gust'), 0.9);
    // Wind: thin streaks blown low across the deck. Current: a slow cloud of bubbles.
    if (under) spray.burst(-g.curDir * 3.6, 0.6, player.z - 7, 16, '#d8f6ff', { speed: 3, up: 1.5, size: 0.16, life: 1.2, spread: 2.5, grav: -1 });
    else spray.burst(-g.curDir * 4.2, 1.1, player.z - 8, 22, '#ffffff', { speed: 11, up: 0.6, size: 0.09, life: 0.5, spread: 3.5, grav: 2 });
  }
}

// Jet ski: an obstacle is a ramp: up it goes, with a flip and coins, more for each ramp in a row.
// A container is the exception: it ends the ride.
const RAMP_KNOCK = new Set(['barrier', 'gate', 'barrel', 'crane', 'gull', 'snowball']);      // not ship, hole, bolt, tentacle
function jetEvents(dt) {
  const k = g.mode === 'tutorial' ? -1 : jetAt(g.distance);
  if (k >= 0 && k === g.jetOff) return;                    // thrown off this one: run on
  if (g.chainT > 0 && (g.chainT -= dt) <= 0) g.chain = 0;
  if (k >= 0 && g.jetK !== k) {
    g.jetK = k; g.ramps = 0; g.chain = 0; g.jetHull = upgrades.jetHull();
    toast('🚤 Jet ski! Hit the ramps, miss the containers', 2.6);
    audio.horn();
    g.lens = Math.max(g.lens || 0, 0.5);
  } else if (k < 0 && g.jetK >= 0) {
    g.jetK = -1;
    g.powers.shield = Math.max(g.powers.shield, 1.5);      // a moment to get the feet back on the deck
    g.coins += JET.reward;
    toast(`Jet ski done! ${g.ramps} ramps, +${JET.reward} coins`, 2.4);
    audio.newBest();
  }
  if (g.jetK >= 0 && (g.jetT -= dt) <= 0) {
    g.jetT = 0.12;
    spray.burst(player.x, 0.15, player.z + 1.3, 3, '#e8f7ff', { speed: 3, up: 3.5, size: 0.16, life: 0.5, spread: 0.6 });
  }
}
function jetRamp(o) {
  if (o.type === 'block') {
    knock(o, false);
    o.vx *= 2.4;                       // well out of the camera's way
    if (g.jetHull > 0) {               // the upgraded hull takes it and rides on
      g.jetHull--;
      g.shake = Math.max(g.shake, 0.3);
      buzz(30);
      popup(g.jetHull ? `Hull held! ${g.jetHull} left` : 'Hull held! Last one');
      return;
    }
    g.jetOff = g.jetK; g.jetK = -1;
    g.powers.shield = Math.max(g.powers.shield, 1.5);
    g.shake = Math.max(g.shake, 0.4);
    endFlow();
    buzz([30, 30, 30]);
    toast(`Thrown off! ${g.ramps} ramps`, 2);
    return;
  }
  if (RAMP_KNOCK.has(o.type) && !o.flying) knock(o, false);
  else o.live = false;                  // ships, holes and the like: sail over, leave them be
  if (player.grounded || player.vy < 4) {
    player.grounded = false;
    player.vy = PHYS.jumpV * 1.15;
    player.sliding = 0;
    player.play('flip');
    g.ramps++; g.tally.ramps++; botPay.event('air');
    g.chain = Math.min(JET.chainMax, g.chain + 1); g.chainT = JET.chainTime;
    const pay = JET.ramp + JET.chain * (g.chain - 1);
    g.coins += pay;
    g.score += 60 * g.chain * mult();
    popup(g.chain > 1 ? `Ramp ×${g.chain}! +${pay}` : `Ramp! +${pay}`);
    addFlow();
    g.shake = Math.max(g.shake, 0.25);
    buzz(20);
  }
}

// The dive: under the sea, the kraken. Send DIVE.hits of its arms back with a tap and it lets go.
function diveEvents(dt) {
  const k = g.mode === 'tutorial' ? -1 : diveAt(g.distance);
  if (k >= 0 && g.diveK !== k) {
    g.diveK = k; g.diveHits = 0; spawner.calm = false;
    g.lens = 1; g.heavyT = 1.5;
    later(1, () => audio.splash(true));
    toast(touch ? '🐙 The kraken! Tap its arms to send them back' : '🐙 The kraken! Click its arms to send them back', 3);
    watchObj(kraken.root, 2.2);
  } else if (k < 0 && g.diveK >= 0) {
    g.diveK = -1;
    const beaten = spawner.calm;
    spawner.calm = false;
    if (gutAt(g.distance) >= 0) return;                  // no surface here: the kraken swallows you (gutEvents)
    g.lens = 1; g.heavyT = 1.5;
    later(1, () => audio.splash(true));
    if (!beaten) { g.coins += DIVE.through; toast(`Back in the air! +${DIVE.through} coins`, 2.4); }
  }
  if (g.diveK >= 0 && (g.diveT -= dt) <= 0) {
    g.diveT = 0.22;
    spray.burst(player.x + (Math.random() - 0.5) * 5, 0.3, player.z - 4 - Math.random() * 10, 2, '#d8f6ff', { speed: 0.6, up: 2.2, size: 0.13, life: 1.4, spread: 0.6, grav: -1.5 });
  }
}
function krakenHit() {
  if (spawner.calm) return;
  g.diveHits++;
  if (g.diveHits < DIVE.hits) { toast(`Kraken ${g.diveHits} / ${DIVE.hits}`, 1.2); return; }
  spawner.calm = true;
  g.coins += DIVE.reward; g.bosses++; g.tally.krakens++;
  g.score += 800 * mult();
  spawner.clearNear(player.z, 120);
  toast(g.diveK >= GUT.from ? `Hit! +${DIVE.reward} coins. Hold on, it opens its mouth…` : `The kraken lets go! +${DIVE.reward} coins`, 2.8);
  audio.shipHit(); audio.newBest();
  g.shake = Math.max(g.shake, 0.5);
  buzz([40, 40, 80]);
}

// Inside the kraken: acid and the wrecks of what it swallowed on a bone bridge, then it spits you out.
function gutEvents() {
  // The head comes down the jetty: planks fly, the deck crunches, the shake grows as it closes in.
  const ch = g.mode === 'tutorial' ? null : chargeAt(g.distance);
  if (ch) {
    if (g.chargeK !== ch.k) {
      g.chargeK = ch.k;
      spawner.calm = true;                                // no more arms: it comes for you itself
      toast('🐙 It is eating the jetty! Keep running…', 2.8);
      audio.horn(0);
      watchObj(kraken.root, 2.5);
    }
    if ((g.chargeT = (g.chargeT || 0) - 1 / 60) <= 0) {
      g.chargeT = 0.1;
      const mz = -ch.mouth;
      particles.burst((Math.random() - 0.5) * 5, 0.4, mz + 1, 9, '#a8743f', { speed: 7, up: 9, size: 0.3, spread: 2 });
      spray.burst((Math.random() - 0.5) * 6, 0.2, mz + 2, 4, '#d8f6ff', { speed: 3, up: 4, size: 0.18, life: 0.8, spread: 1 });
    }
    if (g.real > (g.crunchT || 0)) { g.crunchT = g.real + 0.38; audio.smash(); }
    const close = 1 - ch.x / GUT.charge;
    g.shake = Math.max(g.shake, 0.1 + 0.35 * close * close);
    if (ch.x < 30) g.heavyT = Math.max(g.heavyT || 0, 0.5);
  }
  const k = g.mode === 'tutorial' ? -1 : gutAt(g.distance);
  if (k >= 0 && g.gutK !== k) {
    g.gutK = k;
    g.heavyT = 1.5; g.shake = Math.max(g.shake, 0.5);
    later(1, () => audio.shipHit());
    buzz([30, 40, 60]);
  } else if (k < 0 && g.gutK >= 0) {
    g.gutK = -1;
    g.coins += GUT.reward; g.tally.guts++;
    g.lens = 1; g.heavyT = 1.5; g.shake = Math.max(g.shake, 0.4);
    later(1, () => audio.splash(true));
    buzz([40, 30, 40]);
    toast(`Spat out! +${GUT.reward} coins`, 2.6);
  }
}

// A swipe down a little early still reaches the blue hole: the slide lasts until it gets there.
function reachDoor() {
  for (const o of spawner.obstacles) {
    if (!o.on || !o.live || !o.door || o.lane !== player.lane) continue;
    const secs = (player.z - o.z) / g.speed;
    if (secs > 0 && secs < 1.2) player.sliding = Math.max(player.sliding, secs + 0.1);
  }
}

// Under the jetty: words, sound and the launch. The trip itself is in under.js.
const underRuns = () => Number(store.get('buoyRunner.unders', 0)) || 0;      // trips made so far, for the hints
function underEvents(dt) {
  if (!g.doorSaid && underRuns() < 3 && g.mode !== 'tutorial') {
    const o = spawner.obstacles.find((x) => x.on && x.door && player.z - x.z > 0 && player.z - x.z < 2.2 * g.speed);
    if (o) { g.doorSaid = true; toast(touch ? 'Blue hole: swipe down to go under' : 'Blue hole: press down to go under', 2.6); }
  }
  const was = trip.window && trip.d > trip.at - trip.arm * trip.v;
  const out = trip.update(g.distance, player, g.speed, dt);
  if (!was && trip.window && trip.d > trip.at - trip.arm * trip.v) { popup(touch ? 'Swipe up!' : 'Jump!'); audio.lane(); }
  if (out) {
    g.lens = 1; g.heavyT = 1.5;
    later(1, () => audio.splash(true));
    spray.burst(player.x, 0.1, -trip.at - 2, 40, '#ffffff', { speed: 5, up: 11, size: 0.13, life: 0.9, spread: 1.6 });
    if (out === 'roof') {
      g.roofs++;
      const tank = 10 * upgrades.level('air');
      if (tank) { g.coins += tank; popup(`Air left! +${tank}`); }
      g.shake = Math.max(g.shake, 0.3);
      player.play('flip');
      addFlow();
      buzz([20, 30, 40]);
      toast('Shot out! Run the roofs', 1.8);
    } else { buzz(15); toast('Floated up. Swipe up at the light for the roofs', 2.4); }
  }
  if (trip.state === 'under' && (g.diveT -= dt) <= 0) {
    g.diveT = 0.2;
    spray.burst(player.x + (Math.random() - 0.5) * 5, UNDER.floor + 0.4, player.z - 4 - Math.random() * 12, 2, '#d8f6ff', { speed: 0.6, up: 2.2, size: 0.12, life: 1.2, spread: 0.6, grav: -1.5 });
  }
}

// The friend's ghost: move it, and say so when the lead changes.
function ghostEvents(dt) {
  const said = ghost ? ghost.update(dt, g.distance, g.t) : '';
  if (!said) return;
  toast(said === 'outran' ? `👻 You ran further than ${friend()}!` : said === 'passed' ? `👻 You passed ${friend()}!` : `👻 ${friend()} is ahead!`, 1.8);
  if (said === 'behind') audio.lane(); else audio.newBest();
}
function ghostGap() {
  const m = Math.round(ghost.d - g.distance);
  return m > 0 ? `${m} m ahead` : m < 0 ? `${-m} m behind` : 'level';
}

// The bot reacts to the world: it watches creatures and warnings, leans into the wind, surfs the wave.
const _lookV = new THREE.Vector3();
function watchObj(obj, secs) { g.lookObj = obj; g.lookUntil = g.real + secs; }
function watchSide(side, secs) { g.lookObj = null; g.lookSide = side; g.lookUntil = g.real + secs; }
function botReacts() {
  const r = player.react;
  r.surf = g.rideA || 0;
  r.wind = g.curK >= 0 ? (g.flowDir || 0) * (g.gust || 0) : 0;
  if (!(g.real < g.lookUntil)) return;
  if (g.lookObj) {
    if (!g.lookObj.visible) { g.lookUntil = 0; return; }
    g.lookObj.getWorldPosition(_lookV);
    player.look.x = _lookV.x; player.look.z = _lookV.z;
  } else { player.look.x = g.lookSide * 9; player.look.z = player.z - 8; }
  player.look.on = 0.15;
}

function gameOver() {
  checkMissions(true);
  const banked = bank.add(g.coins + botPay.coins);
  g.isBest = g.mode !== 'tutorial' && !g.revives && g.score > g.best && g.score > 0;      // a bought revive: no best score, no ranking
  if (g.isBest) { g.best = Math.floor(g.score); store.set(bestKey(), g.best); }
  $('finalScore').textContent = Math.floor(g.score);
  $('finalDist').textContent = Math.floor(g.distance) + ' m';
  $('finalCoins').textContent = g.coins;
  $('finalBest').textContent = g.best;
  $('finalDiff').textContent = (g.mode === 'tutorial' ? 'Tutorial' : diff().label) + (g.mode === 'challenge' ? ' (Challenge)' : '');
  $('finalBank').textContent = banked;
  $('newBest').classList.toggle('hidden', !g.isBest);
  winter?.flush();
  const lines = [];
  if (g.mode === 'challenge' && challenge) {
    const s = Math.floor(g.score);
    if (ghost?.on) {
      const far = Math.floor(ghost.trace.total), you = Math.floor(g.distance);
      lines.push(you > far ? `👻 You ran ${you - far} m further than ${friend()}` : `👻 ${friend()} ran ${far - you} m further than you`);
    }
    lines.push(s > challenge.score ? `Challenge beaten! ${s} vs ${challenge.score}` : `Challenge: ${challenge.score - s} short of ${challenge.score}`);
  }
  if (botPay.coins) lines.push(`${botPay.name}, ${botPay.bot.skill}: +${botPay.coins} coins`);
  for (const m of g.runMissions) lines.push(`✔ ${m.text}` + (m.reward ? ` +${m.reward}` : ''));
  if (g.mode !== 'tutorial') {
    const run = { dist: Math.floor(g.distance), coins: g.coins, secs: g.runSecs, near: g.nearMisses, smashes: g.smashes, powers: g.powersN,
      jumps: g.jumps, slides: g.slides, lifeSaves: g.lifeSaves, flow: 1 + g.maxFlow, streak: g.maxCombo, nightDist: g.nightDist,
      storms: g.storms, snows: g.snows, bosses: g.bosses, diff: g.runDiffKey || g.diffKey,
      score: g.score, revives: g.revives, ramps: g.tally.ramps, rides: g.tally.rides, krakens: g.tally.krakens, guts: g.tally.guts, swings: g.tally.swings, zaps: g.tally.zaps, unders: g.unders, roofs: g.roofs, tows: g.tally.tows, keepers: g.tally.keepers };
    runLog.add(run);
    const fresh = trophies.check(stats.record(run), run);
    for (const t of fresh) lines.push(`${t.icon} Trophy: ${t.name} +${t.reward}`);
    if (fresh.length) { $('finalBank').textContent = bank.get(); buzz([20, 30, 20]); }
  }
  $('shareLink').classList.add('hidden');
  $('overNotes').innerHTML = '';
  for (const l of lines) { const p = document.createElement('p'); p.textContent = l; $('overNotes').appendChild(p); }
  $('shareBtn').textContent = 'Challenge a friend';
  postWorld();
  g.overT = 0;
  if (applyPendingQuality()) warmAll();
  settings.pace = pace.save();
  settings.lag = g.mode === 'tutorial' ? settings.lag : { ...lag };
  saveSettings();
  if (pace.drops) probeScreen();
  spawner.clearNear(player.z, 14);
  audio.startMusic('menu');   // no silent gap after a run
  if (g.isBest) audio.newBest();
  setState('over', 'over');
}

// ---------- HUD ----------
const hudCache = {};
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
const powerRows = {};
for (const [k, p] of Object.entries(POWERS)) {
  const row = document.createElement('div');
  row.className = 'power hidden';
  row.innerHTML = `<span>${p.label}</span><div class="bar"><div class="fill" style="background:${p.color}"></div></div>`;
  $('powers').appendChild(row);
  powerRows[k] = { row, fill: row.querySelector('.fill') };
}
function showTarget() {
  const on = g.mode === 'challenge' && !!challenge;
  $('targetStat').classList.toggle('hidden', !on);
  $('ghostStat').classList.toggle('hidden', !(on && ghost?.on));
  if (on) $('ghostName').textContent = '👻 ' + friend();
}
let hudTick = 0;
const setWidth = (el, key, v) => { if (hudCache[key] !== v) { hudCache[key] = v; el.style.width = v; } };
const setHidden = (el, key, v) => { if (hudCache[key] !== v) { hudCache[key] = v; el.classList.toggle('hidden', v); } };
function hud(force) {
  if (force) showTarget();
  if (force) for (const k in hudCache) delete hudCache[k];
  if (force) g.hudWake = g.real;
  setText('score', String(Math.floor(g.score)));
  if (hudCache.coins !== String(g.coins)) g.hudWake = g.real;      // a coin wakes the HUD up
  setText('coins', String(g.coins));
  setHidden($('botCoins'), 'h:bot', !botPay.coins);
  if (botPay.coins) setText('botCoins', '+' + botPay.coins);
  setText('dist', Math.floor(g.distance) + ' m');
  if (g.mode === 'challenge' && challenge) setText('target', g.score > challenge.score ? 'Beaten!' : String(challenge.score));
  if (ghost?.on) setText('ghostGap', ghostGap());
  const m = mult();
  setHidden($('mult'), 'h:mult', m <= 1);
  if (m > 1) setText('mult', '×' + m);
  setHidden($('airBar'), 'h:air', trip.state !== 'under');
  if (trip.state === 'under') setWidth($('airFill'), 'w:air', (100 * trip.air).toFixed(0) + '%');
  if (g.flow > 0) setWidth($('flowFill'), 'w:flow', (100 * g.flowT / FLOW_TIME).toFixed(0) + '%');
  setHidden($('lifeBadge'), 'h:life', !(g.lives > 0));
  for (const k in powerRows) {
    const left = g.powers[k], r = powerRows[k];
    setHidden(r.row, 'h:' + k, !(left > 0));
    if (left > 0) setWidth(r.fill, 'w:' + k, Math.min(100, 100 * left / g.powerMax[k]).toFixed(0) + '%');
  }
  // Slim HUD: after a few quiet seconds in a run it fades back so the sea fills the screen.
  const calm = g.state === 'playing' && g.real - (g.hudWake || 0) > 2.5;
  if (hudCache.calm !== calm) { hudCache.calm = calm; $('hud').classList.toggle('calm', calm); }
}
let toastTimer = 0;
function toast(text, secs = 2.2) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  toastTimer = secs;
}
// Red glow on the screen edge the ship is coming from (-1 left, 1 right, 0 off).
let edgeTimer = 0;
function edgeWarn(side) {
  const el = $('edgeWarn');
  el.classList.toggle('left', side < 0);
  el.classList.toggle('right', side > 0);
  edgeTimer = side ? 2 : 0;
}
let popupTimer = 0;
function popup(text) {
  const el = $('popup');
  el.textContent = text;
  el.classList.remove('show');
  void el.offsetWidth; // restart the animation
  el.classList.add('show');
  popupTimer = 0.9;
}

// ---------- menu, difficulty, settings ----------
function selectSkin(name) {
  if (!skins.owned(name)) return;
  g.skin = name;
  store.set(STORE.skin, name);
  player?.setSkin(name);
  refreshSkins();
}
// The ability of the chosen bot, or of the one just tapped.
function showSkill(name) { $('botSkill').innerHTML = '<b></b> <span></span>'; $('botSkill').firstChild.textContent = BOTS[name].skill; $('botSkill').lastChild.textContent = BOTS[name].text; }
function refreshSkins() {
  showSkill(g.skin);
  for (const b of $('skins').children) {
    const s = b.dataset.skin, owned = skins.owned(s);
    b.classList.toggle('selected', s === g.skin);
    if (s === g.skin) { const row = $('skins'), x = b.offsetLeft - row.offsetLeft; if (x < row.scrollLeft || x + b.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = x - row.clientWidth / 2 + b.offsetWidth / 2; }
    b.classList.toggle('locked', !owned);
    const tag = b.querySelector('.price');
    tag.textContent = owned ? '' : `🪙 ${SKIN_PRICE[s]}`;
  }
}
// Nothing is bought on a single tap: every purchase asks first.
let confirmYes = null;
function confirmBuy(name, price, onYes, note = '') {
  $('confirmText').textContent = `Buy ${name} for 🪙 ${price}? You have ${bank.get()}.${note && ' ' + note + '.'}`;
  $('confirmYes').textContent = `Buy for ${price}`;
  confirmYes = onYes;
  $('confirm').classList.remove('hidden');
}
function closeConfirm() { confirmYes = null; $('confirm').classList.add('hidden'); }
$('confirmYes').onclick = () => { const f = confirmYes; closeConfirm(); if (f) f(); };
$('confirmNo').onclick = () => { audio.click(); closeConfirm(); };
$('confirm').addEventListener('pointerdown', (e) => { if (e.target === $('confirm')) closeConfirm(); });

function tapSkin(s) {
  audio.unlock();
  $('menuMsg').textContent = '';
  if (skins.owned(s)) { audio.click(); selectSkin(s); if (player && !player.act) player.play('wave'); return; }
  showSkill(s);
  const need = SKIN_PRICE[s] - bank.get();
  if (need > 0) { audio.click(); $('menuMsg').textContent = `${s} costs ${SKIN_PRICE[s]} coins. ${need} more to go!`; return; }
  audio.click();
  confirmBuy(`the ${s}`, SKIN_PRICE[s], () => {
    if (!skins.buy(s)) return;
    audio.newBest();
    $('menuMsg').textContent = `${s} unlocked!`;
    selectSkin(s);
    if (player && !player.act) player.play('spin');
    refreshMenu();
  }, BOTS[s].text);
}
for (const s of SKINS) {
  const b = document.createElement('button');
  b.className = 'skin';
  b.dataset.skin = s;
  b.innerHTML = `<img src="assets/thumbs/skin_${s.toLowerCase()}.png" alt=""><span>${s}</span><span class="price"></span>`;
  b.onclick = () => tapSkin(s);
  $('skins').appendChild(b);
}
function selectDiff() {}      // kept for old test hooks: there is one difficulty now
function refreshMenu() {
  $('menuBest').textContent = getBest();
  $('menuDiff').textContent = diff().label;
  $('menuBank').textContent = bank.get();
  refreshSkins();
  renderMissions($('menuMissions'));
  refreshSeason();
  $('trophyInfo').textContent = `${Object.keys(trophies.got()).length} of ${TROPHIES.length}`;
  $('challengeBox').classList.toggle('hidden', !challenge);
  if (challenge) {
    const whose = challenge.own ? 'your own' : challenge.name ? challenge.name + "'s" : "your friend's";
    $('challengeText').textContent = challenge.trace ? `Race ${whose} ghost on the same course. Score to beat: ${challenge.score}.`
      : `Beat ${challenge.score} on ${whose} exact course.${challenge.noGhost ? ' ' + challenge.noGhost : ''}`;
  }
  $('playBtn').textContent = challenge ? (challenge.trace ? 'Race the ghost' : 'Play challenge') : 'Play';
  $('boardBtn').classList.toggle('hidden', !board.enabled());
}

let settingsFrom = 'menu';
function openSettings() {
  settingsFrom = g.state;
  for (const k of ['master', 'music', 'sfx']) $('set_' + k).value = Math.round(settings[k] * 100);
  $('set_muted').checked = settings.muted;
  $('set_reduce').checked = settings.reduceMotion;
  $('set_vibrate').checked = settings.vibrate;
  $('set_loud').checked = !!settings.loud;
  $('set_fps').checked = !!settings.showFps;
  $('loudRow').classList.toggle('hidden', !pwa.hasAudioMode());
  $('set_season').checked = !settings.seasonOff;
  $('scarfRow').classList.toggle('hidden', !items.has('scarf'));
  $('set_scarf').checked = items.worn('scarf');
  $('saveMsg').textContent = '';
  updates.showVersion();
  $('set_graphics').value = settings.graphics;
  graphicsNote();
  setState('settings', 'settings');
}
function closeSettings() {
  // The season's models are built at load. From the menu, load again; from a paused run, it waits for the next launch.
  if (seasonChanged && settingsFrom !== 'paused') { location.reload(); return; }
  if (settingsFrom === 'paused') setState('paused', 'pause');
  else { setState('menu', 'menu'); refreshMenu(); }
}
for (const k of ['master', 'music', 'sfx']) {
  $('set_' + k).oninput = (e) => { settings[k] = e.target.value / 100; audio.applyLevels(); saveSettings(); };
}
$('set_sfx').onchange = () => audio.coin(performance.now() / 1000);   // sample of the new level
$('set_muted').onchange = (e) => { settings.muted = e.target.checked; audio.applyLevels(); saveSettings(); updateMute(); };
$('set_reduce').onchange = (e) => { settings.reduceMotion = e.target.checked; saveSettings(); };
$('set_graphics').onchange = (e) => {
  settings.graphics = e.target.value;
  autoLevel = 0;
  settings.autoLevel = 0; settings.autoWait = 0;
  pendingLevel = null; pendingSteps = 0;
  saveSettings();
  applyQuality();
};
function graphicsNote() {
  const l = settings.lag, notes = [];
  if (pace.capped) notes.push('Your phone limits the game to 30 frames a second. Turn off Low Power Mode for smooth motion.');
  if (settings.showFps && l) notes.push(l.count ? `Last run: ${l.count} late frames, the longest ${l.worst} ms at ${l.at} m (${l.zone}).` : 'Last run: no late frames.');
  $('graphicsNote').textContent = notes.join(' ');
}
function updateMute() {
  $('muteBtn').textContent = settings.muted ? '🔇' : '🔊';
  $('muteBtn').setAttribute('aria-label', settings.muted ? 'Unmute' : 'Mute');
}
$('muteBtn').onclick = () => { audio.unlock(); settings.muted = !settings.muted; audio.applyLevels(); saveSettings(); updateMute(); };
updateMute();

// ---------- input ----------
function onInput(action, src, px = -1, py = -1) {
  if (g.gate) { if (src !== 'swipe') passGate(); return; }
  if (action === 'tap') { if (g.state === 'playing' && $('confirm').classList.contains('hidden')) onTap(src === 'key' ? -1 : px, py); return; }
  // Swipes steer the bot only during a run; on menus a stray swipe or scroll does nothing.
  if (src === 'swipe' && !['intro', 'playing'].includes(g.state)) return;
  if (!$('confirm').classList.contains('hidden')) { if (action === 'pause') closeConfirm(); return; }
  if (g.state === 'intro') {
    if (action === 'pause') pause(true); else endIntro();   // any input skips the intro
  } else if (g.state === 'playing') {
    if (action === 'left' || action === 'right') { if (player.move(action === 'left' ? -1 : 1)) { audio.lane(); buzz(8); } }
    else if (action === 'up' && trip.up(g.distance)) { audio.jump(); g.jumps++; buzz(12); }
    else if (action === 'down' && trip.flying) { /* wait for the roofs */ }
    else if (action === 'up') { if (player.jump()) { audio.jump(); g.jumps++; buzz(8); } }
    else if (action === 'down') { player.slide(); reachDoor(); audio.slide(); g.slides++; buzz(8); }
    else if (action === 'pause') pause(true);
    if (g.hint && g.hint.answers.includes(action)) endHint();
  } else if (g.state === 'paused') {
    if (action === 'pause' || action === 'confirm') pause(false);
  } else if (g.state === 'menu') {
    if (action === 'confirm') startRun(challenge ? 'challenge' : 'normal');   // Enter or controller A, like pressing Play
    else if (action === 'left' || action === 'right') {
      const own = SKINS.filter((k) => skins.owned(k));
      const i = own.indexOf(g.skin) + (action === 'left' ? -1 : 1);
      selectSkin(own[(i + own.length) % own.length]);
      audio.click();
    }
  } else if (g.state === 'over') {
    if (action === 'confirm') startRun();
  } else if (g.state === 'credits') {
    if (action === 'confirm' || action === 'pause') toMenu();
  } else if (g.state === 'settings') {
    if (action === 'pause') closeSettings();
  } else if (g.state === 'season' || g.state === 'shop' || g.state === 'install' || g.state === 'trophies' || g.state === 'board') {
    if (action === 'pause' || action === 'confirm') toMenu();
  }
}
bindInput(onInput);
// Browsers only allow sound after a user gesture. Touch browsers count touchend/pointerup/click
// as the gesture, not pointerdown, so listen to all of them; unlock() also resumes a context that
// iOS set to 'interrupted' (a call, or the app in the background).
for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(ev, () => audio.unlock(), { passive: true, capture: true });
// The welcome gate: its tap opens the sound, then the menu (music already playing) shows.
function passGate() {
  if (!g.gate) return;
  audio.unlock();
  g.gate = false;
  show('menu');
  refreshMenu();
  runShortcut();
}
$('welcome').addEventListener('click', passGate);
canvas.addEventListener('pointerdown', () => { if (g.state === 'intro') endIntro(); });  // a tap skips the intro

$('playBtn').onclick = () => startRun(challenge ? 'challenge' : 'normal');
$('tutorialBtn').onclick = () => startRun('tutorial');
$('restartBtn').onclick = () => startRun();
$('restartBtn2').onclick = () => startRun();
$('shopBtn').onclick = openShop;
$('shopBack').onclick = toMenu;
$('trophyBack').onclick = toMenu;
$('trophyBtn').onclick = () => {
  audio.click();
  trophies.check(stats.get(), { dist: 0, coins: 0, near: 0, smashes: 0, flow: 0, streak: 0, nightDist: 0, storms: 0, snows: 0, lifeSaves: 0, bosses: 0 });   // ones earned outside a run, like owning every skin
  const got = trophies.got();
  const list = $('trophyList');
  list.innerHTML = '';
  for (const t of [...TROPHIES].sort((a, b) => !!got[b.id] - !!got[a.id])) {
    const li = document.createElement('li');
    li.className = got[t.id] ? 'got' : 'locked';
    li.innerHTML = '<span class="ticon"></span><span class="tname"></span><span class="treward"></span><span class="ttext"></span>';
    li.querySelector('.ticon').textContent = t.icon;
    li.querySelector('.tname').textContent = t.name;
    li.querySelector('.ttext').textContent = t.text;
    li.querySelector('.treward').textContent = got[t.id] ? '✔' : `+${t.reward}`;
    list.appendChild(li);
  }
  const s = stats.get();
  const mins = Math.round(s.secs / 60);
  const rows = [['Runs', s.runs], ['Total distance', (s.dist / 1000).toFixed(1) + ' km'], ['Longest run', s.bestDist + ' m'],
    ['Coins collected', s.coins], ['Most coins in a run', s.bestCoins], ['Best coin streak', s.bestStreak], ['Best flow', '×' + s.bestFlow],
    ['Close calls', s.near], ['Obstacles smashed', s.smashes], ['Power-ups', s.powers], ['Jumps', s.jumps], ['Slides', s.slides],
    ['Life ring saves', s.lifeSaves], ['Revives bought', s.revives], ['Wave rides', s.rides], ['Jet ski ramps', s.ramps], ['Krakens beaten', s.krakens], ['Kraken escapes', s.guts],
    ['Rope swings', s.swings], ['Orbs zapped', s.zaps], ['Trips under the jetty', s.unders], ['Roof landings', s.roofs], ['Tows crossed', s.tows], ['Keepers beaten', s.keepers], ['Time played', mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`]];
  const dl = $('statList');
  dl.innerHTML = '';
  for (const [k, v] of rows) {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = k; dd.textContent = v;
    dl.append(dt, dd);
  }
  // Last runs: one bar a run, newest on the right; the best of them in orange, revived runs hatched grey.
  const runs = runLog.get(), bars = $('runBars');
  bars.innerHTML = '';
  const top = Math.max(1, ...runs.map((r) => r.score));
  for (const r of runs) {
    const b = document.createElement('div');
    b.className = 'bar' + (r.score === top ? ' best' : '') + (r.rev ? ' rev' : '');
    b.style.height = Math.max(4, Math.round(100 * r.score / top)) + '%';
    b.title = `${r.score} points, ${r.dist} m, ${r.coins} coins`;
    bars.appendChild(b);
  }
  const last = runs[runs.length - 1];
  $('runNote').textContent = runs.length ? `Last run: ${last.score} points, ${last.dist} m${last.rev ? ' (revived)' : ''}. Best of these: ${top}.` : 'Play a run to start the chart.';
  setState('trophies', 'trophies');
};
$('shareBtn').onclick = shareRun;
$('challengeCancel').onclick = () => { challenge = null; if (g.mode === 'challenge') g.mode = 'normal'; refreshMenu(); };
$('set_vibrate').onchange = (e) => { settings.vibrate = e.target.checked; saveSettings(); buzz(30); };
$('set_fps').onchange = (e) => { settings.showFps = e.target.checked; saveSettings(); $('fps').classList.toggle('hidden', !showFps()); graphicsNote(); };
let seasonChanged = false;
$('set_season').onchange = (e) => { settings.seasonOff = !e.target.checked; seasonChanged = !seasonChanged; saveSettings(); };
$('set_scarf').onchange = (e) => { items.wear('scarf', e.target.checked); wearScarf(); };
$('set_loud').onchange = (e) => { settings.loud = e.target.checked; saveSettings(); pwa.setAudioMode(settings.loud); };
$('copySave').onclick = async () => {
  const code = exportSave();
  $('saveCode').value = code;
  try { await navigator.clipboard.writeText(code); $('saveMsg').textContent = 'Save code copied. Keep it somewhere safe.'; }
  catch { $('saveCode').select(); $('saveMsg').textContent = 'Select the code above and copy it.'; }
};
$('loadSave').onclick = () => {
  try {
    importSave($('saveCode').value);
    $('saveMsg').textContent = 'Save loaded. Restarting…';
    setTimeout(() => location.reload(), 600);
  } catch (e) { $('saveMsg').textContent = e.message; }
};
$('menuBtn').onclick = toMenu;
$('menuBtn2').onclick = toMenu;
$('resumeBtn').onclick = () => pause(false);
$('pauseBtn').onclick = () => pause(true);
$('creditsBtn').onclick = () => setState('credits', 'credits');
$('settingsBtn').onclick = openSettings;
$('settingsBtn2').onclick = openSettings;
$('settingsBack').onclick = closeSettings;
$('backBtn').onclick = toMenu;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { pause(true); audio.setPaused(true); }
  else if (g.state !== 'paused') audio.setPaused(false);   // if iOS refuses without a tap, the next tap resumes it
  if (!document.hidden) warmAll();
});

// ---------- flow multiplier ----------
// Close calls, smashes, power-ups and every 10th coin of a streak raise the multiplier one step
// (up to x5). It lasts FLOW_TIME seconds from the last of them, then drops back to x1.
const FLOW_TIME = 7, FLOW_MAX = 4;
const mult = () => (1 + g.flow) * (g.powers.double > 0 ? 2 : 1);
function addFlow() {
  if (g.state !== 'playing') return;
  g.flowT = FLOW_TIME;
  if (g.flow < FLOW_MAX) {
    g.flow++;
    g.maxFlow = Math.max(g.maxFlow, g.flow);
    audio.flow(g.flow);
    setText('flowN', '×' + (1 + g.flow));
    const el = $('flow');
    el.classList.remove('hidden', 'bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }
}
function endFlow() {
  g.flow = 0; g.flowT = 0;
  $('flow').classList.add('hidden');
}

// ---------- gameplay events ----------
const events = {
  coin(c) {
    g.coins++;
    botPay.coin(atmosphere.under > 0.5 || g.gutA > 0.5, !!g.weather, atmosphere.night > 0.5);
    g.combo = g.real - g.lastCoin < 0.6 ? g.combo + 1 : 1;
    g.maxCombo = Math.max(g.maxCombo, g.combo);
    g.lastCoin = g.real;
    if (g.combo >= 5) { setText('comboN', '×' + g.combo); $('combo').classList.remove('hidden'); }
    if (g.combo % 10 === 0) addFlow();
    g.score += SCORE.perCoin * mult();
    if (c) sparks.burst(c.x, c.y, c.z, 4, '#ffd84a', { speed: 2.2, up: 2.6, size: 0.07, life: 0.4, grav: 7, spread: 0.3 });
    audio.coin(g.real);
    player.pulseBeacon();
  },
  power(type) {
    if (type === 'life') {
      g.lives = 1;
      g.powersN++;
      toast('Life ring! Your next crash is forgiven', 2);
      audio.newBest();
      buzz([20, 30, 20]);
      player.play('spin');
      return;
    }
    g.powers[type] = g.powerMax[type];
    g.powersN++;
    addFlow();
    sparks.burst(player.x, player.y + 0.9, player.z, 18, POWERS[type].color, { speed: 4, up: 4, size: 0.06, life: 0.6, grav: 8, spread: 0.6 });
    buzz(25);
    toast(POWERS[type].label + '!', 1.2);
    audio.power(type);
    player.play('spin');
  },
  landed(o) {
    particles.burst(o.cx, 0.1, o.z, 5, '#d9c4a0', { speed: 2.5, up: 1.5, size: 0.12, life: 0.35, spread: 0.8, grav: 5 });
    audio.land();
  },
  // Slid into a glowing hole: down under the jetty.
  door(o) {
    trip.enter(o, player, speedAt(diff(), -o.z), g.seed, g.mode === 'tutorial');
    g.unders++;
    const n = underRuns();
    if (g.mode !== 'tutorial') store.set('buoyRunner.unders', String(n + 1));
    g.lens = Math.max(g.lens || 0, 0.8); g.heavyT = 1.2;
    later(1, () => audio.splash(true));
    buzz([20, 20, 30]);
    addFlow();
    spray.burst(o.cx, 0.1, o.z, 26, '#e8f7ff', { speed: 4, up: 8, size: 0.2, life: 0.8, spread: 0.8 });
    if (n < 3 && g.mode !== 'tutorial') toast('One breath! Follow the coins to the light', 2.4);
  },
  smash(o) {
    g.smashes++; botPay.event('smash');
    addFlow();
    buzz(20);
    g.shake = Math.max(g.shake, 0.25);
    audio.smash();
    particles.burst(o.cx, 0.8, o.z, 14, '#c99258', { speed: 5, up: 6 });
  },
  near(o, side) {
    if (o.type === 'snowball') g.balls++;
    if (g.real - g.lastNear < 1.2) return;
    g.lastNear = g.real;
    g.nearMisses++; botPay.event('near');
    addFlow();
    const bonus = SCORE.nearMiss * mult();
    g.score += bonus;
    popup(`Close! +${bonus}`);
    buzz(15);
    if (!settings.reduceMotion) g.hitstop = 0.09;   // a beat of slow motion sells the close call
    audio.near();
    if (!player.act) player.play('look', { side });
  },
  tentacleWarn(o) {
    if (!g.krakenSeen) { g.krakenSeen = true; toast('🐙 Something is awake down there…', 2.6); }
    watchSide(o.side, 1.0);
  },
  pass(o, dx) {
    if (o.type === 'snowball') g.balls++;
    if (g.real - (g.passT || 0) < 0.15) return;
    g.passT = g.real;
    audio.pass(dx / 3, o.type === 'ship' || o.type === 'wreck' || o.type === 'crane' || o.type === 'tsunami');
  },
  tentacle(o) {
    later(1, () => audio.shipHit(o.side * 0.7));
    g.shake = Math.max(g.shake, 0.4);
    g.heavyT = 1.2;
    buzz(30);
    spray.burst(o.side * 3.8, -0.2, o.z, 22, '#bfe6f7', { speed: 5, up: 9, size: 0.22, life: 0.9, spread: 2 });
  },
  cargo(o) {
    audio.hiss((o.cx - player.x) / 3);
    spray.burst(o.cx, 0.2, o.z + 1.5, 10, '#ffd36a', { speed: 4, up: 3, size: 0.09, life: 0.4, spread: 1, grav: 8 });
  },
  acid(o) {
    later(1, () => audio.hiss((o.cx - player.x) / 3));
    g.shake = Math.max(g.shake, 0.25);
    buzz(20);
  },
  bolt(o) {
    audio.thunder((o.cx - player.x) / 3);
    weather.lightning();
    g.shake = Math.max(g.shake, 0.3);
    buzz(30);
  },
  shipWarn(o) {
    audio.horn(o.side * 0.7);
    watchSide(o.side, 1.2);
    toast('⚠ Ship incoming! Watch the red lanes', 1.8);
    edgeWarn(o.side);
  },
  tsunamiWarn(o) {
    audio.horn(o.side * 0.7);
    watchSide(o.side, 1.2);
    toast('🌊 Tsunami! It will smash the red lanes', 2.0);
    g.heavyT = Math.max(g.heavyT || 0, 2.5);           // the wave rears up close to the camera
    edgeWarn(o.side);
  },
  tsunamiImpact(o) {
    edgeWarn(0);
    later(1, () => { audio.shipHit(o.side * 0.6); audio.splash(true, o.side * 0.6); });
    later(2, () => buzz(30));
    g.shake = Math.max(g.shake, 0.65);
    g.lens = 1;                                            // water hits the camera
    g.heavyT = 1.8;
    particles.burst(o.cx, 0.5, o.z, 34, '#a8743f', { speed: 8, up: 9, size: 0.22, spread: 1.5 });
    spray.burst(o.cx, 0.4, o.z, 46, '#ffffff', { speed: 7, up: 12, size: 0.3, life: 1.2, spread: 3 });
    spray.burst(o.side * 3.8, -0.3, o.z, 30, '#bfe6f7', { speed: 5, up: 10, size: 0.24, life: 1.0, spread: 2.5 });
  },
  shipImpact(o) {
    edgeWarn(0);
    later(1, () => audio.shipHit(o.side * 0.6));
    g.shake = Math.max(g.shake, 0.55);
    g.heavyT = 1.5;
    particles.burst(o.tip, 0.6, o.z, 30, '#a8743f', { speed: 7, up: 8, size: 0.22 });
    particles.burst(o.side * 3.8, -0.5, o.z, 24, '#e8f7ff', { speed: 4, up: 9, size: 0.2, spread: 2 });
  },
  hit(o) {
    if (g.jetK >= 0) { jetRamp(o); return; }
    if (g.lives > 0) {
      // Life ring used: clear the way, a moment of shield, keep running.
      g.lives = 0;
      g.lifeSaves++;
      spawner.clearNear(player.z, 30);
      g.powers.shield = Math.max(g.powers.shield, 2);
      g.shake = Math.max(g.shake, 0.35);
      buzz(40);
      audio.smash();
      toast('Saved by the life ring!', 1.6);
      particles.burst(player.x, 1, player.z - 0.5, 18, '#ff3b2f', { speed: 4, up: 6, size: 0.14 });
      return;
    }
    g.state = 'dying';
    g.dyingT = 0;
    endFlow();
    g.shake = 0.5;
    g.swoop = null;
    g.swoopPending = 0;
    player.dead = true;
    buzz([60, 40, 90]);
    $('combo').classList.add('hidden');
    $('hint').classList.remove('show');
    g.hint = null;
    audio.crash();
    particles.burst(player.x, 1, player.z - 0.5, 16, '#ff6a00', { speed: 4, up: 5, size: 0.14 });
  },
};


// ---------- first-run hints ----------
// The first time each obstacle type comes at you, time slows and a prompt says what to do.
const touch = matchMedia('(pointer: coarse)').matches;
const HINTS = {
  block: { text: touch ? 'Swipe left or right to dodge!' : 'Press ← or → to dodge!', answers: ['left', 'right'] },
  barrier: { text: touch ? 'Swipe up to jump!' : 'Press ↑ or Space to jump!', answers: ['up', 'left', 'right'] },
  gate: { text: touch ? 'Swipe down to slide under!' : 'Press ↓ to slide under!', answers: ['down', 'left', 'right'] },
  gap: { text: touch ? 'Swipe up to jump the gap!' : 'Press ↑ to jump the gap!', answers: ['up', 'left', 'right', 'tap'] },
  barrel: { text: touch ? 'Barrel! Jump it or swipe aside' : 'Barrel! Jump it or change lane', answers: ['up', 'left', 'right'] },
  crane: { text: touch ? 'Swipe down to slide under the net!' : 'Press ↓ to slide under the net!', answers: ['down', 'left', 'right'] },
  door: { text: touch ? 'Blue hole: swipe down to go under!' : 'Blue hole: press ↓ to go under!', answers: ['down', 'up', 'left', 'right'] },
  pile: { text: touch ? 'Swipe left or right round the piles!' : 'Press ← or → to go round the piles!', answers: ['left', 'right'] },
  hatch: { text: touch ? 'Daylight! Swipe up to shoot out' : 'Daylight! Press ↑ to shoot out', answers: ['up'] },
  gull: { text: touch ? 'Seagulls! Swipe down to slide under' : 'Seagulls! Press ↓ to slide under', answers: ['down', 'left', 'right'] },
};
let hintsSeen = new Set();   // per tutorial run
function updateHint() {
  if (g.mode !== 'tutorial') return;
  if (g.hint) {
    const o = g.hint.o;
    if (!o.on || !o.live || o.z - 1 > player.z) endHint();
    return;
  }
  if (hintsSeen.size >= Object.keys(HINTS).length) return;
  // The opening is no obstacle: time waits just before the launch until the swipe comes.
  if (trip.window && !hintsSeen.has('hatch') && trip.at - g.distance < UNDER.arm * trip.v) return showHint('hatch', { on: true, live: true, z: -trip.launchAt });
  if (trip.state === 'under' && trip.a < 0.97) return;      // not while the camera is still on its way down
  const lead = g.speed * 1.1;
  for (const o of spawner.obstacles) {
    const type = o.door ? 'door' : o.type;
    if (!o.on || !o.live || o.flying || !HINTS[type] || hintsSeen.has(type) || (o.base < 0) !== (trip.state === 'under')) continue;
    const ahead = player.z - o.z;
    const inLane = Math.abs(o.cx - player.x) < (o.hit?.hw ?? 1) + 0.5;
    if (ahead > 0 && ahead < lead && inLane) return showHint(type, o);
  }
}
function showHint(type, o) {
  g.hint = { o, type, answers: HINTS[type].answers };
  $('hint').textContent = HINTS[type].text;
  $('hint').classList.add('show');
}
function endHint() {
  if (!g.hint) return;
  hintsSeen.add(g.hint.type);
  g.hint = null;
  $('hint').classList.remove('show');
}

// ---------- cosmetics ----------
let look = shop.equipped();
function applyCosmetics() {
  look = shop.equipped();
  player?.setBeacon(look.beacon.color);
}
function emitTrail(dt) {
  const cols = look.trail.colors;
  if (!cols.length) return;
  g.trailT -= dt;
  if (g.trailT > 0) return;
  g.trailT = 0.035;
  const c = cols[Math.floor(g.t * 8) % cols.length];
  trail.burst(player.x, player.y + (player.sliding > 0 && player.grounded ? 0.3 : 0.65), player.z + 0.45, 1, c,
    { speed: 0.4, up: 0.3, size: 0.09, life: 0.45, spread: 0.45, grav: -1 });
}

// ---------- missions ----------
function checkMissions(final) {
  const run = { coins: g.coins, dist: Math.floor(g.distance), near: g.nearMisses, powers: g.powersN,
    jumps: g.jumps, slides: g.slides, smashes: g.smashes };
  const delta = { coins: g.coins - g.mark.coins, dist: run.dist - g.mark.dist, runs: final ? 1 : 0 };
  g.mark = { coins: g.coins, dist: run.dist };
  const done = missions.update(run, delta);
  for (const m of done) {
    g.runMissions.push(m);
    if (!final) { toast(`Mission done! +${m.reward} coins`, 1.8); audio.newBest(); }
  }
  checkSeason(final);
}

// ---------- seasonal missions ----------
function checkSeason(final) {
  if (!winter || g.mode === 'tutorial') return;
  const run = { lanterns: lanterns?.count || 0, snowballs: g.balls, snows: g.snows, dist: Math.floor(g.distance), night: Math.floor(g.nightDist) };
  const m = g.markS, delta = { lanterns: run.lanterns - m.lanterns, snowballs: run.snowballs - m.snowballs, snows: run.snows - m.snows, days: final ? winter.day() : 0 };
  m.lanterns = run.lanterns; m.snowballs = run.snowballs; m.snows = run.snows;
  const done = winter.update(run, delta);
  for (const d of done) {
    g.runMissions.push({ text: `${SEASON.icon} ${d.text}`, reward: d.reward });
    if (!final) { toast(`${SEASON.icon} ${SEASON.name}: +${d.reward} coins`, 2); audio.newBest(); }
  }
  if (done.item) {
    wearScarf();
    if (!final) toast(`${SEASON.icon} You earned the ${done.item.name.toLowerCase()}!`, 2.6);
    g.runMissions.push({ text: `${SEASON.icon} Earned: ${done.item.name}`, reward: 0 });
  }
}
function wearScarf() { if (scarf) scarf.root.visible = items.worn('scarf'); }
function refreshSeason() {
  $('seasonBtn').classList.toggle('hidden', !winter);
  if (!winter) return;
  const n = winter.next();
  $('seasonName').textContent = `${SEASON.icon} ${SEASON.name}`;
  $('seasonCount').textContent = `${winter.done()} of ${SEASON.missions.length}`;
  $('seasonNext').textContent = n ? (n.progress > 0 ? `${n.text} (${n.progress}/${n.target}${n.unit || ''})` : n.text) : 'All done. See you next winter!';
}
$('seasonBtn').onclick = () => {
  audio.click();
  $('seasonTitle').textContent = SEASON.name;
  $('seasonInfo').textContent = `Blue lanterns stand at the rail: run past in the lane beside one to light it. Finish any ${SEASON.item.at} missions to earn the ${SEASON.item.name.toLowerCase()} for your bot. You keep it after winter.`;
  const el = $('seasonList');
  el.innerHTML = '';
  for (const m of winter.list()) {
    const li = document.createElement('li');
    if (m.got) li.className = 'got';
    li.innerHTML = `<span class="mtext"></span><span class="mreward">${m.got ? '✔' : '+' + m.reward}</span>` + (m.got ? '' : `<div class="bar"><div class="fill" style="width:${(100 * m.progress / m.target).toFixed(0)}%"></div></div>`);
    li.querySelector('.mtext').textContent = m.text + (m.got || !m.progress ? '' : ` (${m.scope === 'run' ? 'best ' : ''}${m.progress}/${m.target}${m.unit || ''})`);
    el.appendChild(li);
  }
  setState('season', 'season');
};
$('seasonBack').onclick = toMenu;
function renderMissions(el) {
  el.innerHTML = '';
  for (const m of missions.state().active) {
    const li = document.createElement('li');
    const pct = Math.min(100, (100 * m.progress) / m.target);
    const runOnly = missions.scope(m) === 'run';
    li.innerHTML = `<span class="mtext"></span><span class="mreward">+${m.reward}</span>` +
      (runOnly ? '' : `<div class="bar"><div class="fill" style="width:${pct.toFixed(0)}%"></div></div>`);
    li.querySelector('.mtext').textContent = missions.text(m) + (runOnly ? '' : ` (${Math.floor(m.progress)}/${m.target})`);
    el.appendChild(li);
  }
}

// ---------- shop ----------
function openShop() {
  renderShop();
  setState('shop', 'shop');
}
function renderShop() {
  $('shopBank').textContent = bank.get();
  const root = $('shopItems');
  root.innerHTML = '';
  const eq = shop.equipped();
  for (const [cat, items] of Object.entries(SHOP)) {
    const h = document.createElement('h2');
    h.textContent = SHOP_LABEL[cat];
    root.appendChild(h);
    const grid = document.createElement('div');
    grid.className = 'shopgrid';
    for (const item of items) {
      const b = document.createElement('button');
      const owned = shop.isOwned(cat, item);
      const on = eq[cat].id === item.id;
      b.className = 'shopitem' + (on ? ' selected' : '') + (owned ? '' : ' locked');
      const sw = cat === 'beacon' ? item.color : (item.colors[0] || '#dfe7ee');
      const grad = cat === 'trail' && item.colors.length > 1 ? `linear-gradient(90deg, ${item.colors.join(', ')})` : sw;
      b.innerHTML = `<span class="swatch" style="background:${grad}"></span><span class="iname"></span><span class="iprice"></span>`;
      b.querySelector('.iname').textContent = item.name;
      b.querySelector('.iprice').textContent = on ? 'On' : owned ? 'Owned' : `🪙 ${item.price}`;
      b.onclick = () => {
        const r = shop.choose(cat, item, false);
        if (r === 'poor') { shopMsg(`You need ${item.price - bank.get()} more coins.`); audio.click(); return; }
        if (r === 'ask') {
          audio.click();
          confirmBuy(`${item.name} ${cat === 'beacon' ? 'beacon' : 'trail'}`, item.price, () => {
            if (shop.choose(cat, item) === 'bought') { shopMsg(`Bought ${item.name}!`); audio.newBest(); }
            applyCosmetics();
            renderShop();
          });
          return;
        }
        if (r === 'bought') { shopMsg(`Bought ${item.name}!`); audio.newBest(); } else { shopMsg(''); audio.click(); }
        applyCosmetics();
        renderShop();
      };
      grid.appendChild(b);
    }
    root.appendChild(grid);
  }
  renderUpgrades(root);
}
const UPGRADE_TEXT = { speed: 'Speed boost lasts longer', shield: 'Shield lasts longer', magnet: 'Magnet lasts longer and reaches further', double: 'Score ×2 lasts longer' };
const upgradeName = (k) => (k === 'jet' ? 'Jet ski hull' : k === 'air' ? 'Air tank' : POWERS[k].label);
const upgradeText = (k, lv) => (k === 'jet' ? (lv ? `Takes ${lv} container hit${lv > 1 ? 's' : ''} a ride` : 'Takes a container hit and rides on')
  : k === 'air' ? `More time to swipe for the roofs (${(UNDER.arm + upgrades.airTime()).toFixed(2)} s)${lv ? `, +${10 * lv} coins a launch` : ''}`
  : `${UPGRADE_TEXT[k]} (${(POWERS[k].dur * upgrades.durMult(k)).toFixed(1)} s)`);
function renderUpgrades(root) {
  const h = document.createElement('h2');
  h.textContent = 'Upgrades';
  root.appendChild(h);
  for (const k of Object.keys(UPGRADES)) {
    const lv = upgrades.level(k), price = upgrades.price(k);
    const row = document.createElement('div');
    row.className = 'upgrade';
    row.innerHTML = '<span class="uname"></span><button></button><span class="udesc"></span>';
    row.querySelector('.uname').innerHTML = `${upgradeName(k)} <span class="pips">${'●'.repeat(lv)}${'○'.repeat(UPGRADES[k].length - lv)}</span>`;
    row.querySelector('.udesc').textContent = upgradeText(k, lv);
    const b = row.querySelector('button');
    b.textContent = price === null ? 'Max' : `🪙 ${price}`;
    b.disabled = price === null;
    b.onclick = () => {
      if (bank.get() < price) { shopMsg(`You need ${price - bank.get()} more coins.`); audio.click(); return; }
      audio.click();
      confirmBuy(`${upgradeName(k)} level ${lv + 1}`, price, () => {
        if (upgrades.buy(k) === 'bought') { shopMsg(`${upgradeName(k)} upgraded!`); audio.newBest(); }
        renderShop();
      });
    };
    root.appendChild(row);
  }
}
function shopMsg(t) { $('shopMsg').textContent = t; }

// ---------- world leaderboard ----------
// At game over the run is posted with its ticket. The first time, the player picks a nickname.
let pendingPost = null;
function postWorld() {
  const box = $('worldBox');
  pendingPost = null;
  box.classList.add('hidden');
  if (g.revives > 0 && g.mode !== 'tutorial') {
    // Rule (v48): a run that used a paid revive is for coins and fun. It is not sent to the leaderboard.
    g.ticket = null;
    $('nameRow').classList.add('hidden');
    $('worldMsg').textContent = 'Revived run: not ranked. Coins, missions and trophies still count.';
    box.classList.remove('hidden');
    return;
  }
  if (!board.enabled() || !g.ticket || g.mode === 'tutorial' || g.score < 1) return;
  const run = { score: g.score, distance: g.distance, coins: g.coins, secs: g.runSecs };
  const seed = g.seed, trace = recorder.encode(COURSE, SKINS.indexOf(g.skin));
  const ticket = g.ticket, label = 'the world board';
  g.ticket = null;
  box.classList.remove('hidden');
  const send = async () => {
    $('nameRow').classList.add('hidden');
    $('worldMsg').textContent = 'Posting to the leaderboard…';
    try {
      const id = await ticket;
      if (!id) throw new Error('offline');
      const r = await board.submit(id, run);
      if (r.best === Math.floor(run.score)) board.saveGhost(run.score, seed, COURSE, trace);      // this run holds the place now
      fetchRivals();
      $('worldMsg').textContent = r.held ? 'Wow, what a run! It will show on the leaderboard after a quick check.' : `🌍 World rank #${r.rank} on ${label}` + (r.best > Math.floor(run.score) ? ` (your best: ${r.best})` : '');
    } catch (e) {
      if (/bad name/.test(e.message)) { $('worldMsg').textContent = 'That nickname is not allowed. Pick another.'; $('nameRow').classList.remove('hidden'); pendingPost = send; return; }
      $('worldMsg').textContent = 'Leaderboard not reachable. This run was not posted.';
    }
  };
  if (board.getName()) send();
  else {
    pendingPost = send;
    $('worldMsg').textContent = 'Post this score to the world leaderboard?';
    $('nameRow').classList.remove('hidden');
  }
}
function saveName(input, msgEl) {
  const n = input.value.trim(), bad = board.nameProblem(n);
  if (bad) { msgEl.textContent = bad; return false; }
  board.setName(n);
  return true;
}
$('nameBtn').onclick = () => { audio.click(); if (saveName($('nameInput'), $('worldMsg')) && pendingPost) { const p = pendingPost; pendingPost = null; p(); } };
for (const id of ['nameInput', 'nameInput2']) $(id).addEventListener('keydown', (e) => e.stopPropagation());   // typing a name must not steer the game

const boardView = { kind: 'all', diff: 'medium' };
let boardReq = 0;
async function loadBoard() {
  const list = $('boardList'), req = ++boardReq;
  list.innerHTML = '';
  $('boardMe').textContent = '';
  $('boardMsg').textContent = 'Loading…';
  try {
    const [r, racers] = await Promise.all([board.top('all', 'medium'), board.ghosts(COURSE)]);
    if (req !== boardReq) return;
    $('boardMsg').textContent = r.rows.length ? '' : 'No scores yet. Be the first!';
    for (const row of r.rows) {
      const li = document.createElement('li');
      if (row.me) li.className = 'me';
      li.innerHTML = '<span class="brank"></span><span class="bname"></span><span><span class="bscore"></span><span class="bdist"></span></span>';
      li.querySelector('.brank').textContent = '#' + row.rank;
      li.querySelector('.bname').textContent = row.name;
      li.querySelector('.bscore').textContent = row.score;
      li.querySelector('.bdist').textContent = row.distance + ' m';
      if (racers.has(row.name + '|' + row.score)) {
        const b = document.createElement('button');
        b.className = 'race';
        b.textContent = 'Race';
        b.setAttribute('aria-label', `Race ${row.me ? 'your own' : row.name + "'s"} ghost`);
        b.onclick = () => raceRow(row, b);
        li.appendChild(b);
      }
      list.appendChild(li);
    }
    if (r.me && r.me.rank > r.rows.length) $('boardMe').textContent = `You: #${r.me.rank} with ${r.me.score}`;
  } catch {
    if (req === boardReq) $('boardMsg').textContent = 'Leaderboard not reachable. Check your connection.';
  }
}
// Race a run from the leaderboard: its course, its score to beat and its ghost.
async function raceRow(row, btn) {
  audio.click();
  btn.disabled = true;
  try {
    const r = await board.ghost(row.name, row.score);
    const c = { seed: Number(r.seed) >>> 0, diff: 'medium', score: row.score, name: row.me ? 'Your best' : row.name, own: row.me };
    loadTrace(c, r.data);
    if (!c.seed || !c.trace) throw new Error('bad ghost');
    if (g.state !== 'board') return;                 // left the board while it loaded
    challenge = c;
    startRun('challenge');
  } catch {
    btn.disabled = false;
    $('boardMsg').textContent = 'That ghost could not be loaded. Try again.';
  }
}
$('boardBtn').onclick = () => {
  audio.click();
  boardView.diff = g.diffKey;
  $('nameInput2').value = board.getName();
  setState('board', 'board');
  loadBoard();
};
$('boardBack').onclick = toMenu;
$('nameBtn2').onclick = () => { audio.click(); if (saveName($('nameInput2'), $('boardMsg'))) $('boardMsg').textContent = 'Name saved. It updates on the boards with your next posted run.'; };

// ---------- challenge links ----------
async function shareRun() {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('seed', String(g.seed));
  url.searchParams.set('diff', g.runDiffKey || g.diffKey);
  url.searchParams.set('score', String(Math.floor(g.score)));
  const me = board.getName(), trace = recorder.encode(COURSE, SKINS.indexOf(g.skin));
  if (me) url.searchParams.set('by', me);
  if (trace) url.hash = 'g=' + trace + 'x';
  const text = `I scored ${Math.floor(g.score)} on Buoy Runner. ${trace ? 'Race my ghost' : 'Same course'}, can you beat it?`;
  try {
    if (navigator.share) { await navigator.share({ title: 'Buoy Runner challenge', text, url: url.href }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(`${text} ${url.href}`); toast('Challenge link copied!', 1.8); }
  catch { $('shareLink').value = url.href; $('shareLink').classList.remove('hidden'); $('shareLink').select(); }
}

// ---------- camera rig ----------
// Orbits the bot: theta 0 = in front of it (menu side, -Z), PI = behind it (chase).
// Easing these numbers instead of positions makes every camera move an arc around the bot.
const RIG_KEYS = ['theta', 'r', 'h', 'lookX', 'lookY', 'lookZ', 'follow', 'lookFollow'];
const RIG_FRONT_TALL = { theta: 0.12, r: 7.45, h: 2.9, lookX: 0.3, lookY: -1.3, lookZ: 0, follow: 1, lookFollow: 1 };
const RIG_FRONT_WIDE = { theta: 0.335, r: 4.87, h: 1.9, lookX: 1.4, lookY: 1.05, lookZ: 0, follow: 1, lookFollow: 1 };
// This camera looks back along the walkway, so +X is on the left of the screen. Read only: copy before changing.
function rigFront() { return camera.aspect < 0.8 ? RIG_FRONT_TALL : RIG_FRONT_WIDE; }
const RIG_OVER = { theta: 0.4, r: 5.2, h: 2.1, lookX: 1.9, lookY: 0.95, lookZ: 0, follow: 1, lookFollow: 1 };
const RIG_CHASE = { theta: Math.PI, r: 5.8, h: 2.75, lookX: 0, lookY: 1.2, lookZ: -8, follow: 0.6, lookFollow: 0.7 };   // low, close behind the bot
const RIG_OVER_TALL = { ...RIG_OVER, r: 7, h: 2.9, lookX: 0.3, lookY: -0.6 };
const IDLE_STATES = new Set(['menu', 'credits', 'settings', 'shop', 'install', 'trophies', 'board', 'season']);
// Per-frame arguments for the modules' update(), filled in place each frame.
const CTX = { spawner: {}, taps: {}, boss: {}, scenery: {} };
const RIG_SWOOP = { theta: 0.5, r: 5.0, h: 1.8, lookX: 0, lookY: 0.95, lookZ: 0, follow: 1, lookFollow: 1 };
const rig = { ...rigFront() };
let snapCamera = true;

function updateCamera(dt) {
  const st = g.state;
  if (st === 'paused') return;
  let target = RIG_CHASE, k = 10;
  if (IDLE_STATES.has(st) || st === 'loading') { target = rigFront(); k = 3; }
  else if (st === 'intro') { target = g.introT < 0.7 ? rigFront() : RIG_CHASE; k = 3.4; }
  else if (st === 'dying' || st === 'revive' || st === 'over') {
    target = camera.aspect < 0.8 ? RIG_OVER_TALL : RIG_OVER;
    k = settings.reduceMotion ? 40 : 2.2;
  } else if (g.swoop) { target = g.swoop.t < g.swoop.dur * 0.55 ? RIG_SWOOP : RIG_CHASE; k = 4.5; }
  const a = snapCamera ? 1 : 1 - Math.exp(-k * dt);
  snapCamera = false;
  for (const key of RIG_KEYS) rig[key] += (target[key] - rig[key]) * a;

  // The level the camera rides at: the wave's at once, the seabed's and a roof's on a short glide.
  g.camG = trip.state || Math.abs(g.camG - player.ground) > 0.5 ? g.camG + (player.ground - g.camG) * (1 - Math.exp(-dt * 8)) : player.ground;
  const p = player.root.position, way = player.off * (1 + 1.1 / FORK.off);      // the middle of the way it is on: the jetty, or the two lanes of the tow
  camera.position.set(way + (p.x - way) * rig.follow + rig.r * Math.sin(rig.theta), rig.h + (p.y - g.camG) * 0.35 + g.camG * 0.9, p.z - rig.r * Math.cos(rig.theta));
  // Impact shake: smooth (layered sine waves, not a random jump each frame), strongest right at the hit.
  const tr = settings.reduceMotion ? 0 : Math.min(1, g.shake * 1.6), tq = tr * tr, sr = g.real * 31;
  if (tq > 0) {
    camera.position.x += (Math.sin(sr) + Math.sin(sr * 2.3 + 1.7) * 0.5) * tq * 0.32;
    camera.position.y += (Math.sin(sr * 1.37 + 0.6) + Math.sin(sr * 2.9 + 2.1) * 0.5) * tq * 0.26;
  }
  g.camDip = Math.max(0, g.camDip - dt * 0.9);
  camera.position.y -= Math.sin(Math.min(1, g.camDip / 0.14) * Math.PI) * 0.09;
  camera.lookAt(way + player.turn * 1.5 + (p.x - way) * rig.lookFollow + rig.lookX, rig.lookY + (p.y - g.camG) * 0.3 + g.camG * 0.8, p.z + rig.lookZ);
  // Bank into lane changes, and widen the view as the run gets faster.
  const vx = dt > 0 ? (player.lx - g.lastX) / dt : 0;
  g.lastX = player.lx;
  const chase = st === 'playing' && !g.swoop && !settings.reduceMotion;
  g.camRoll += ((chase ? clamp(vx * -0.006, -0.05, 0.05) : 0) - g.camRoll) * Math.min(1, dt * 8);
  camera.rotateZ(g.camRoll + (tq > 0 ? Math.sin(sr * 0.83 + 4) * tq * 0.045 : 0));
  // The view widens with speed (and more on the jet ski or a Speed boost), so going fast feels fast.
  const play = st === 'playing' && !settings.reduceMotion;
  const rush = play ? 9 * clamp((g.speed - 12) / 30, 0, 1) + (g.jetK >= 0 ? 4 : 0) : 0;
  const fov = camera.userData.baseFov + rush + (g.powers.speed > 0 && st === 'playing' ? 10 : 0);
  if (Math.abs(camera.fov - fov) > 0.05) {
    camera.fov += (fov - camera.fov) * Math.min(1, dt * 5);
    camera.updateProjectionMatrix();
  }
}

// ---------- update ----------
function update(rawDt) {
  g.real += rawDt;
  g.shake = Math.max(0, g.shake - rawDt);
  if (toastTimer > 0 && (toastTimer -= rawDt) <= 0) $('toast').classList.remove('show');
  if (popupTimer > 0 && (popupTimer -= rawDt) <= 0) $('popup').classList.remove('show');
  if (edgeTimer > 0 && ((edgeTimer -= rawDt) <= 0 || g.state !== 'playing')) edgeWarn(0);

  // Milestone swoop: time slows to 0.4x while the camera swings round to the front.
  let ts = 1;
  if (g.swoop) {
    g.swoop.t += rawDt;
    const u = g.swoop.t / g.swoop.dur;
    ts = 1 - 0.6 * Math.sin(Math.PI * clamp(u, 0, 1));
    if (u >= 1) g.swoop = null;
  }
  if (g.hitstop > 0) { g.hitstop -= rawDt; ts *= 0.3; }
  if (g.state === 'dying' && !settings.reduceMotion) ts *= 0.35;   // the crash plays out in slow motion
  if (g.hint) ts *= player.z - g.hint.o.z < 3.5 ? 0 : 0.3;   // tutorial: wait right in front of it until you act
  g.timeScale = ts;
  const dt = rawDt * ts;
  g.t += dt;

  if (g.state === 'intro') {
    g.introT += rawDt;
    player.update(dt, 0, 'intro', g.powers, g.t);
    if (g.introT >= 1.5) endIntro();
  } else if (g.state === 'playing') {
    const base = speedAt(diff(), g.distance);
    g.rideA = rideNow();
    g.speed = base * (g.powers.speed > 0 ? POWERS.speed.mult : 1) * (1 + (RIDE.speed - 1) * g.rideA) * (g.jetK >= 0 ? JET.speed : 1);
    const step = g.speed * dt;
    g.distance += step;
    g.score += step * SCORE.perMeter * mult();
    if (g.flow > 0 && (g.flowT -= dt) <= 0) endFlow();
    g.runSecs += rawDt;
    if (atmosphere.night > 0.85) g.nightDist += step;
    player.z = -g.distance;
    player.ground = RIDE.height * g.rideA;
    fork.update(g.distance, player, g.t);
    rideEvents();
    currents(dt);
    jetEvents(dt);
    diveEvents(dt);
    gutEvents();
    underEvents(dt);
    const gate = rivals.update(player.z);
    if (gate) { toast(gate.me ? '⭐ Past your own best distance!' : `🏁 You passed ${gate.name} (#${gate.rank})!`, 2.4); audio.newBest(); addFlow(); }
    for (const k in g.powers) g.powers[k] = Math.max(0, g.powers[k] - dt);
    botReacts();
    if (player.update(dt, g.speed, 'run', g.powers, g.t)) {
      audio.land();
      g.camDip = 0.14;
      particles.burst(player.x, player.ground + 0.05, player.z, 6, '#d9c4a0', { speed: 2, up: 1.2, size: 0.1, life: 0.35, spread: 0.5, grav: 4 });
    }
    if (g.mode !== 'tutorial') recorder.sample(dt, g.distance, player, fork.on ? player.ground : RIDE.height * g.rideA);
    ghostEvents(dt);
    const sc = CTX.spawner;      // reused every frame: no new object to collect
    sc.player = player; sc.dt = dt; sc.t = g.t; sc.speed = g.speed; sc.powers = g.powers; sc.magnetRadius = g.magnetRadius;
    spawner.update(sc, events);
    if (g.state === 'playing') {
      const w = spawner.weatherAt(g.distance);
      if (w !== g.weather) {
        if (!w && g.weather === 'rain') g.storms++;      // came out the far side of the weather
        if (!w && g.weather === 'snow') g.snows++;
        g.weather = w;
        weather.set(w);
        if (weather.cover > 0.5) { /* under the sea nobody hears of the weather */ }
        else if (w === 'rain') toast('🌧 Rain! Lightning strikes glowing lanes', 2.4);
        else if (w === 'snow') toast('❄ Snow! Giant snowballs are rolling', 2.4);
        else toast('☀ The sky clears', 1.4);
      }
      if (!g.gullT || g.real > g.gullT) {
        const gull = spawner.obstacles.find((o) => o.on && o.type === 'gull' && player.z - o.z < 30 && player.z - o.z > 0);
        if (gull) { audio.gulls(); g.gullT = g.real + 3; }
      }
      updateHint();
      emitTrail(dt);
      if (player.sliding > 0 && player.grounded && (g.dustT = (g.dustT || 0) - dt) <= 0) {
        g.dustT = 0.05;
        particles.burst(player.x, player.ground + 0.05, player.z + 0.5, 2, player.slideStyle === 'roll' ? '#e8d3b0' : '#c9a777',
          { speed: 1.4, up: 2, size: 0.1, life: 0.35, spread: 0.6 });
      }
      if (g.combo >= 5 && g.real - g.lastCoin > 0.6) { g.combo = 0; $('combo').classList.add('hidden'); }
      if ((g.missionT += rawDt) > 0.5) { g.missionT = 0; checkMissions(false); }
    }

    if (g.state === 'playing') {
      const st = stageAt(g.distance, diff());
      if (st > g.stage) { g.stage = st; if (STAGES[st].text) toast(STAGES[st].text, 2.6); }
      if (g.distance >= g.nextMilestone) {
        const survey = botPay.event('mark');
        toast(survey ? `${g.nextMilestone} m! +${survey} coins` : `${g.nextMilestone} m!`, 1.4);
        audio.milestone();
        if (g.diveA > 0 || g.gutA > 0 || trip.state || fork.on) { /* no whale under the sea or inside the kraken */ }
        else if (!settings.reduceMotion && g.nextMilestone % (2 * MILESTONE_EVERY) === 0 && !boss.active && !(keeperAt(g.distance, 60) >= 0) && !(g.rideA > 0)) g.swoopPending = g.real + 2.5;
        else { scenery.breach('side', player.z, g.speed); audio.whale(); watchObj(scenery.whale, 2.4); }
        g.nextMilestone += MILESTONE_EVERY;
      }
      if (g.swoopPending && !g.swoop && !trip.state) {
        if (g.real > g.swoopPending) { g.swoopPending = 0; scenery.breach('side', player.z, g.speed); audio.whale(); watchObj(scenery.whale, 2.4); }   // no safe moment for the swoop: the whale still shows up
        else if (!fork.at(g.distance, 30) && spawner.clearAhead(player.z, g.speed, 2)) {
          g.swoop = { t: 0, dur: 1.9 }; g.swoopPending = 0; g.swoops++;
          scenery.breach('cross', player.z + 7, g.speed);      // the whale leaps over the walkway right behind the bot
          audio.whale();
        }
      }
      if (!g.bestAnnounced && g.best > 0 && g.score > g.best) {
        g.bestAnnounced = true;
        toast('New best score!', 1.6);
        audio.newBest();
      }
    }
    if ((hudTick = (hudTick + 1) % 4) === 0) hud();      // 15 times a second is enough for numbers; DOM writes every frame cost frames
  } else if (g.state === 'dying') {
    g.dyingT += rawDt;
    g.speed = Math.max(0, g.speed - 40 * dt);
    player.z -= g.speed * dt * 0.3;
    ghost?.update(dt, g.distance, g.t);                                     // it runs on while you fall
    player.root.rotation.x = Math.min(1.2, player.root.rotation.x + dt * 5);  // knocked onto its back
    player.update(dt, 0, 'dead', g.powers, g.t);
    if (g.dyingT >= (settings.reduceMotion ? 0.6 : 1.0)) { if (canRevive()) offerRevive(); else gameOver(); }
  } else if (g.state === 'revive') {
    g.reviveT -= rawDt;
    player.update(rawDt, 0, 'dizzy', g.powers, g.real);
    $('reviveFill').style.width = Math.max(0, 100 * g.reviveT / REVIVE.time).toFixed(1) + '%';
    if (g.reviveT < REVIVE.time - REVIVE.guard) $('reviveYes').disabled = false;
    if (g.reviveT <= 0) endRevive(false);
  } else if (g.state === 'over') {
    g.overT += rawDt;
    player.root.rotation.x *= Math.exp(-rawDt * 5);                         // gets back up
    player.update(rawDt, 0, g.isBest && g.overT > 1.2 ? 'celebrate' : 'dizzy', g.powers, g.real);
  } else if (IDLE_STATES.has(g.state)) {
    player.update(rawDt, 0, 'idle', g.powers, g.real);
  }
  particles.update(dt);
  trail.update(dt);
  const tc = CTX.taps;
  tc.dt = dt; tc.t = g.real; tc.player = player; tc.speed = g.speed; tc.playing = g.state === 'playing'; tc.auto = g.mode !== 'tutorial' && g.distance > 120 && !(g.rideA > 0) && !trip.state;
  taps.update(tc);
  // Tutorial: one orb with its instruction, and the rope swing named at the first hole.
  if (g.tapTips && g.state === 'playing') {
    if (g.tapTips.zap > 0 && (g.tapTips.zap -= dt) <= 0) { taps.spawn('gold'); toast(touch ? 'Tap the glowing orb for coins' : 'Click the glowing orb (or press E) for coins', 3.2); }
    if (g.tapTips.swing && g.hint && g.hint.type === 'gap') { g.tapTips.swing = false; toast(touch ? 'Or tap just before a hole to swing over it' : 'Or click just before a hole to swing over it', 3.2); }
  }
  const bc = CTX.boss;
  bc.dt = dt; bc.player = player; bc.speed = g.speed; bc.distance = g.distance; bc.t = g.t; bc.playing = g.state === 'playing' && g.mode !== 'tutorial';
  boss.update(bc);
  bc.safe = g.powers.shield > 0 || g.powers.speed > 0;
  keeper.update(bc);
  if (keeper.active) setWidth($('bossFill'), 'w:boss', (100 * keeper.left).toFixed(0) + '%');
  ride.update(g.rideA > 0 && !trip.state ? player.ground / RIDE.height : 0, player, rawDt);
  jet.update(g.jetK >= 0 && (g.state === 'playing' || g.state === 'paused'), player, rawDt);
  if (boss.active) setWidth($('bossFill'), 'w:boss', (100 * (1 - boss.progress)).toFixed(0) + '%');
  sparks.update(dt);
  spray.update(dt);
  const nc = CTX.scenery;
  nc.dt = dt; nc.rawDt = rawDt; nc.playerZ = player.z; nc.distance = g.distance; nc.speed = g.state === 'playing' ? g.speed : 0;
  nc.t = g.t; nc.night = atmosphere.night; nc.playing = g.state === 'playing';
  scenery.update(nc);
  if (scenery.zone !== g.zone) { g.zone = scenery.zone; if (g.state === 'playing' && ZONE_TEXT[g.zone]) toast(ZONE_TEXT[g.zone], 2.2); }
  weather.cover = Math.max(atmosphere.under, atmosphere.gut);
  if (SEASON) weather.drift = (1 - Math.max(atmosphere.under, atmosphere.gut)) * (g.mode === 'tutorial' && g.state !== 'menu' ? 0 : 1);
  if (lanterns) {
    lanterns.update(g.distance, player, g.mode !== 'tutorial', g.state === 'playing', g.real);
    if (!g.lanternTip && g.state === 'playing' && g.distance > 25 && g.mode !== 'tutorial') {
      g.lanternTip = true;
      if (winter.done() === 0) toast('Run beside a blue lantern to light it', 2.6);
    }
  }
  scarf?.update(g.state === 'playing' ? g.speed : 0, g.real);
  weather.update(dt, g.state === 'playing' ? g.speed : 0, g.real);
  // One full day passes every DAY_LENGTH metres of a run.
  atmosphere.aurora += ((g.zone === 'ice' || g.zone === 'deep' ? 1 : 0.6) - atmosphere.aurora) * Math.min(1, rawDt * 0.5);
  const routed = !(g.mode === 'tutorial' || IDLE_STATES.has(g.state) || g.state === 'loading');
  g.diveA = routed ? diveUnder(g.distance) : 0;
  g.gutA = routed ? gutIn(g.distance) : 0;
  const gutU = routed ? gutUnder(g.distance) : 0;
  trip.draw(player, rawDt);
  atmosphere.under = Math.max(g.diveA, gutU * (1 - g.gutA), trip.a);
  atmosphere.gut = g.gutA;
  water.mesh.position.y = WATER_Y + 9 * Math.max(g.diveA, gutU);     // the surface closes over the walkway
  water.mesh.visible = g.gutA < 0.97;                                 // inside the kraken there is no sea above
  const ch = routed ? chargeAt(g.distance) : null;
  kraken.update(g.diveA, spawner.calm, player, g.real, rawDt, ch ? -ch.mouth : null);
  atmosphere.farBoost = ch ? 90 * Math.min(1, (GUT.charge - ch.x) / 25) : 0;     // clearer water so you see it coming
  audio.ambience(g.zone, atmosphere.under, g.gutA, g.state === 'playing' || g.state === 'intro', g.real);
  audio.score?.hear(g, boss, ch, rawDt);       // the music follows speed, flow, close calls and bosses (music.js)
  // The mouth stands across the route at the end of every swallowing dive.
  const gk = routed ? gutAt(g.distance) : -1;
  gut.update(g.gutA, player.z, ch ? -ch.mouth : gk >= 0 ? -gutStart(gk) : null, g.real);
  // Wind or current you can see: it builds while the side warning shows and dies away after the shove.
  const flowOn = g.state === 'playing' || g.state === 'dying' ? (g.curK >= 1000 || g.diveA > 0.5 ? 2 : g.curK >= 0 ? 1 : 0) : 0;
  if (g.curWarn > 0) { g.flowDir = g.curDir || g.flowDir; g.gust = Math.min(1, (g.gust || 0) + rawDt * 2.5); } else g.gust = Math.max(0, (g.gust || 0) - rawDt * 1.1);
  flowFx.update(dt, flowOn, g.flowDir || 1, g.gust, player.z, g.real);
  atmosphere.update(g.todStart + g.distance / DAY_LENGTH, weather, g.real);
  spawner.coinMat.emissiveIntensity = 1 + atmosphere.night * 1.6;
  world.update(dt, player.z, g.t, player.off);
  fork.draw(g.t);
  water.update(player.z, g.real);
  // Picture effects: streaks during a speed boost, a white flash with lightning.
  const pu = post.u;
  // Rain, and the splash of a tsunami or a whale, put running drops on the lens.
  g.lens = Math.max(0, (g.lens || 0) - rawDt / 3.5);
  pu.uWet.value += ((settings.reduceMotion ? 0 : Math.max(weather.amount.rain, g.lens)) - pu.uWet.value) * Math.min(1, rawDt * 3);
  pu.uTime.value = g.real;
  // Snow, and the ice field, freeze the edges of the lens instead.
  pu.uFrost.value += ((settings.reduceMotion ? 0 : Math.max(weather.amount.snow, g.zone === 'ice' && g.state !== 'menu' ? 1 : 0) * (1 - atmosphere.under)) - pu.uFrost.value) * Math.min(1, rawDt * 0.45);
  pu.uRadial.value += ((g.powers.speed > 0 && g.state === 'playing' && !settings.reduceMotion ? 1 : 0) - pu.uRadial.value) * Math.min(1, rawDt * 6);
  pu.uFlash.value = weather.flash * 0.25;
  const sat = g.state === 'dying' || g.state === 'revive' ? 0.3 : g.state === 'over' ? 0.85 : 1.08;
  pu.uSaturation.value += (sat - pu.uSaturation.value) * Math.min(1, rawDt * 6);
  g.heavyT = Math.max(0, (g.heavyT || 0) - rawDt);
  updateBend(g.distance, player.z, settings.reduceMotion ? 0.35 : 1);
  updateCamera(rawDt);
}

// ---------- steady frames ----------
// Sets the resolution of the next frame from how long the last one took (pace.js). A heavy moment (an impact,
// a splash on the lens, the wave ride, which fills the view with water) has its own, lower scale.
// Locked Maximum keeps 100%.
const lag = { count: 0, worst: 0, at: 0, zone: '' };       // this run's late frames, shown in Settings
let wasPlaying = false;
function steadyFrames(ms) {
  const playing = g.state === 'playing', both = playing && wasPlaying;
  wasPlaying = playing;
  if (both && ms < 250 && ms > pace.target * 1.5) {
    lag.count++;
    if (ms > lag.worst) { lag.worst = Math.round(ms); lag.at = Math.round(g.distance); lag.zone = g.gutA > 0.5 ? 'gut' : g.diveA > 0.5 ? 'dive' : g.rideA > 0 ? 'wave' : g.zone; }
  }
  if (Q().low || settings.graphics === 'sharp') { post.scale = 1; return; }
  if (g.state === 'paused') return;                        // the picture behind the pause card stays as it is
  const live = playing || g.state === 'dying' || g.state === 'intro' || g.state === 'revive';
  if (!live) { post.scale = 1; return; }
  const heavy = g.heavyT > 0 || g.rideA > 0 || post.u.uWet.value > 0.3;
  if (both) pace.frame(ms, heavy);
  post.scale = pace.scale(heavy);
}

// Measures how often the screen lets the game draw: for a moment the picture stands still and only the
// time between frames is taken. Done once behind the first menu, and at the end of a run that lagged.
const probe = { left: 0, ms: [] };
function probeScreen() { if (!probe.left) { probe.left = 14; probe.ms.length = 0; } }
// Returns true while the frame must not be drawn.
function probing(ms) {
  if (!probe.left) return false;
  if (g.state === 'intro' || g.state === 'playing' || document.hidden) { probe.left = 0; return false; }
  if (probe.left <= 11) probe.ms.push(ms);                 // the first ones still carry the last drawn frame
  if (--probe.left === 0) { probe.ms.sort((a, b) => a - b); const was = pace.capped; pace.setInterval(probe.ms[probe.ms.length >> 1]);
    settings.pace = pace.save();
    if (pace.capped && !was && (pendingLevel ?? autoLevel) > runLevel) { pendingLevel = settings.autoLevel = runLevel; }     // the screen was the limit, not the phone
    saveSettings();
  }
  return probe.left > 0;
}

// ---------- loop ----------
let last = performance.now(), frames = 0, fpsT = 0;
const showFps = () => DEBUG || !!settings.showFps;
$('fps').classList.toggle('hidden', !showFps());
let fpsLast = performance.now(), worstMs = 0, worstShown = 0, worstAt = 0, lateFrames = 0, worstRun = 0, worstDraw = 0, shownRun = 0, shownDraw = 0;
let prevRun = 0, prevDraw = 0, progsAtPlay = 0, buildFlag = '';
function frame(now) {
  requestAnimationFrame(frame);
  const rawMs = now - last;
  watchFps(rawMs);
  steadyFrames(rawMs);
  pwa.pollGamepads(onInput);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t0 = performance.now();
  runLater();
  if (player && g.state !== 'paused' && !(DEBUG && window.__buoy.freeze)) update(dt);
  audio.tick();
  const t1 = performance.now();
  if (!probing(rawMs)) drawFrame();
  const t2 = performance.now();
  if (showFps()) {
    // worst: the longest frame of the last 3 seconds. late: frames over 25 ms since the run began (a hitch you can feel).
    // ms is the gap that ends now. The work that made it long ran in the PREVIOUS call of frame() (run: the
    // game's own work, draw: handing the picture to the graphics chip), so the previous call's times go with it.
    // What run and draw do not explain went to the graphics chip and the browser.
    const ms = now - fpsLast;
    if (ms > worstMs) { worstMs = ms; worstRun = prevRun; worstDraw = prevDraw; }
    if (ms > 25 && g.state === 'playing') lateFrames++;
    if (g.state !== 'playing' && g.state !== 'dying' && g.state !== 'paused') lateFrames = 0;
    if (now - worstAt > 3000) { worstShown = worstMs; shownRun = worstRun; shownDraw = worstDraw; worstMs = 0; worstAt = now; }
    // A shader compiled during a run is a hitch by design error: flag it on the readout.
    if (g.state === 'playing' && renderer.info.programs.length > progsAtPlay) {
      progsAtPlay = renderer.info.programs.length; buildFlag = ' · build!';
      console.warn('[buoy] shader compiled mid-run');
    }
    frames++; fpsT += ms / 1000;
    if (fpsT >= 0.5) {
      const r = renderer.getPixelRatio(), q = Q(), cur = worstMs > worstShown;
      const step = settings.graphics === 'auto' ? ' · step ' + autoLevel + (pendingLevel !== null ? '>' + pendingLevel : '') : '';
      const res = post.scale < 0.999 ? ' · res ' + Math.round(post.scale * 100) + '%' : '';
      $('fps').textContent = `${Math.round(frames / fpsT)} fps · ${r}x${q.low ? ' lite' : ''}${step}${res} · worst ${Math.round(cur ? worstMs : worstShown)} ms (run ${Math.round(cur ? worstRun : shownRun)}, draw ${Math.round(cur ? worstDraw : shownDraw)}) · late ${lateFrames}${buildFlag}`;
      frames = 0; fpsT = 0;
    }
  }
  prevRun = t1 - t0; prevDraw = t2 - t1;
  fpsLast = now;
}

// ?debug exposes hooks for testing.
if (DEBUG) {
  board.lock();           // these hooks can set any score, so a debug run is never posted
  window.__buoy = { keeper, startAt, fork, botPay, revivePrice, lanterns, winter, items, SEASON, get scarf() { return scarf; }, trip, doorsAt, pace, probeScreen, rivals, routePieces, get rivalRows() { return rivalRows; }, g, settings, taps, get player() { return player; }, spawner, audio, particles, renderer, scene, camera, post, scenery, boss, board, atmosphere, world, water, LADDER, get autoLevel() { return autoLevel; },
    get pixelRatio() { return renderer.getPixelRatio(); }, step: (dt) => update(dt), input: (a) => onInput(a), start: () => startRun(), skipIntro: () => endIntro(),
    setDiff: (k) => selectDiff(k), toMenu, events, startMode: (m) => startRun(m), get challenge() { return challenge; }, get ghost() { return ghost; }, recorder, shareRun };
}

// ---------- boot ----------
new GLTFLoader().load(
  'assets/models/buoy_bot.glb',
  (gltf) => {
    // v55: the bot is built in code as a smooth nun buoy; the Blender file still lends its materials.
    const bot = buildBot(gltf.scene.getObjectByName('BuoyBot') || gltf.scene, 'nun');
    ghost = new Ghost(scene, bot.clone(), quality, (d) => RIDE.height * rideLift(d), fork);
    player = new Player(scene, bot, quality);
    scarf = new Scarf(bot);
    wearScarf();
    bendObject(scene);   // world, bot, effects and particles all follow the track bend
    warmAll();
    selectSkin(g.skin);
    applyCosmetics();
    fetchRivals();
    toMenu();
    // Sound is still locked (no tap while loading): show the welcome gate over the menu scene.
    if (!audio.running) { g.gate = true; show('welcome'); }
    updateBadge();
    updates.booted();
    runShortcut();
    snapCamera = true;
    setTimeout(probeScreen, 1200);      // after the load work has settled
  },
  (e) => { if (e.total && e.loaded <= e.total) $('loadText').textContent = `Loading… ${Math.round(100 * e.loaded / e.total)}%`; },  // compressed downloads can report loaded > total
  (err) => {
    console.error('Could not load the Buoy Bot model', err);
    $('loadText').textContent = 'Could not load the model. Run the game from a local web server, not by opening the file.';
  },
);
requestAnimationFrame(frame);

// Offline support. Add ?nosw to the address to run without the service worker.

// ---------- app features: install, badge, score card, shortcuts ----------
function refreshInstall() {
  const m = pwa.installMode();
  $('installBtn').classList.toggle('hidden', !m);
}
pwa.initInstall(refreshInstall);
refreshInstall();
$('installBtn').onclick = async () => {
  audio.click();
  if (pwa.installMode() === 'prompt') { await pwa.promptInstall(); refreshInstall(); }
  else setState('install', 'install');
};
$('installBack').onclick = toMenu;

// The Daily Run is gone (v42). Its "1" on the app icon must not stay behind.
function updateBadge() { pwa.setDailyBadge(false); }

$('cardBtn').onclick = async () => {
  audio.click();
  const info = { score: Math.floor(g.score), distance: Math.floor(g.distance), coins: g.coins,
    label: g.mode === 'tutorial' ? 'Tutorial' : diff().label };
  // Photo camera: in front of the bot, a little to the side and above, so the face, the whole body
  // and some sea and walkway behind it are in frame. Rendered at the card's own aspect, so no cropping.
  const cardCam = new THREE.PerspectiveCamera(50, 960 / 760, 0.1, 220);
  const px = player.x, py = player.y, pz = player.z;
  cardCam.position.set(px + 1.1, py + 1.6, pz - 3.7);
  cardCam.lookAt(px + 0.15, py + 0.85, pz + 1.0);
  const ratio = renderer.getPixelRatio();
  const blob = await pwa.scoreCard(renderer.domElement, () => {
    renderer.setPixelRatio(1);
    renderer.setSize(960, 760, false);
    if (!Q().low) post.setSize(960, 760, 4);
    drawFrame(cardCam);
  }, info);
  renderer.setPixelRatio(ratio);
  resize();
  if (!blob) return;
  const file = new File([blob], 'buoy-runner-score.png', { type: 'image/png' });
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('seed', String(g.seed));
  url.searchParams.set('diff', g.runDiffKey === 'tutorial' ? 'easy' : (g.runDiffKey || g.diffKey));
  url.searchParams.set('score', String(info.score));
  const text = `I scored ${info.score} on Buoy Runner! Same course, can you beat it? ${url.href}`;
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text, title: 'Buoy Runner' }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a');            // no file sharing: download the picture instead
  a.href = URL.createObjectURL(blob);
  a.download = 'buoy-runner-score.png';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};

// Home-screen shortcuts (Android long-press) open with ?start=play|daily|tutorial.
const startParam = params.get('start');
if (startParam) {
  params.delete('start');
  const q = params.toString();
  history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash);
}
function runShortcut() {
  const m = { play: 'normal', daily: 'normal', tutorial: 'tutorial' }[startParam];
  if (m && g.state === 'menu' && !g.gate) startRun(m);
}

// ---------- updates (src/update.js) ----------
// The "Update ready" button shows on the menu or game-over screen, never during a run.
const CALM = new Set(['menu', 'over', 'settings', 'shop', 'credits', 'loading', 'install', 'trophies', 'board', 'season']);
function showUpdate() { updates.showBar(CALM.has(g.state)); }
if (!params.has('nosw')) updates.start(showUpdate);
