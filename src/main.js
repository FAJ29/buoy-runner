// Buoy Runner: game state, main loop, camera, sound hooks and HUD.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SKINS, STAGES, POWERS, SCORE, STORE, DIFFICULTY, MILESTONE_EVERY, speedAt } from './config.js';
import { World } from './world.js';
import { Player } from './player.js';
import { Spawner, stageAt } from './spawner.js';
import { bindInput } from './input.js';
import { GameAudio } from './audio.js';
import { Particles } from './fx.js';
import { bendObject, updateBend } from './bend.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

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
  { master: 0.8, music: 0.5, sfx: 0.8, muted: false, graphics: 'auto', reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches },
  savedSettings,
);
const saveSettings = () => store.set(STORE.settings, JSON.stringify(settings));

// ---------- renderer ----------
const mobile = matchMedia('(pointer: coarse)').matches;
const quality = { shadows: !mobile && !params.has('noshadows') };
if (!['auto', 'sharp', 'battery'].includes(settings.graphics)) settings.graphics = 'auto';
const canvas = $('game');
// Antialiasing is fixed when the WebGL context is made, so a change to or from Battery saver needs a reload.
const aaAtStart = settings.graphics !== 'battery';
const renderer = new THREE.WebGLRenderer({ canvas, antialias: aaAtStart, powerPreference: 'high-performance' });

// Render resolution. Phones have pixel ratios near 3; the old fixed cap of 1.5 drew them at half
// sharpness. Sharp = the screen's full ratio (max 3), Battery saver = 1.5, Auto starts at 2 and
// steps down by itself if a run drops below about 50 fps.
const MAX_RATIO = { sharp: 3, auto: 2, battery: 1.5 };
const AUTO_MIN = 1;
let autoRatio = Infinity;   // Auto mode's current ceiling, lowered by the fps watchdog
function targetRatio() {
  const cap = settings.graphics === 'auto' ? Math.min(MAX_RATIO.auto, autoRatio) : MAX_RATIO[settings.graphics];
  return Math.min(window.devicePixelRatio || 1, cap);
}
function applyRatio() {
  const r = targetRatio();
  if (renderer.getPixelRatio() !== r) {
    renderer.setPixelRatio(r);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  }
}
applyRatio();

// Auto mode watchdog: average fps over 2 s windows of play; below 50, lower the ratio by 0.25.
const watch = { t: 0, frames: 0 };
function watchFps(rawMs) {
  if (settings.graphics !== 'auto' || g.state !== 'playing' || rawMs > 250) { watch.t = 0; watch.frames = 0; return; }
  watch.t += rawMs; watch.frames++;
  if (watch.t < 2000) return;
  const fps = 1000 * watch.frames / watch.t;
  watch.t = 0; watch.frames = 0;
  const cur = targetRatio();
  if (fps < 50 && cur > AUTO_MIN) {
    autoRatio = Math.max(AUTO_MIN, cur - 0.25);
    applyRatio();
    if (DEBUG) console.log(`[buoy] auto graphics: ${fps.toFixed(0)} fps, ratio now ${renderer.getPixelRatio()}`);
  }
}
renderer.shadowMap.enabled = quality.shadows;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 220);
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  if (renderer.getPixelRatio() !== targetRatio()) renderer.setPixelRatio(targetRatio());
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.userData.baseFov = camera.aspect < 0.8 ? 78 : 60;  // keep all lanes in view in portrait
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const audio = new GameAudio(settings);
const particles = new Particles(scene);
const world = new World(scene, quality);
const spawner = new Spawner(scene, quality, particles);
let player = null;

// ---------- game state ----------
const g = {
  state: 'loading', // loading | menu | settings | credits | intro | playing | paused | dying | over
  distance: 0, score: 0, coins: 0, speed: 0, t: 0, real: 0, stage: 0, shake: 0,
  timeScale: 1, introT: 0, dyingT: 0, overT: 0, isBest: false, bestAnnounced: false, best: 0,
  nextMilestone: MILESTONE_EVERY, swoop: null, swoopPending: 0, lastNear: -9, swoops: 0, nearMisses: 0,
  diffKey: DIFFICULTY[store.get(STORE.difficulty)] ? store.get(STORE.difficulty) : 'medium',
  skin: SKINS.includes(store.get(STORE.skin)) ? store.get(STORE.skin) : SKINS[0],
  powers: { speed: 0, shield: 0, magnet: 0, double: 0 },
};
const diff = () => DIFFICULTY[g.diffKey];
const bestKey = () => STORE.best + '.' + g.diffKey;
const getBest = () => Number(store.get(bestKey(), 0)) || 0;

// Milestone camera swoops need an empty stretch of track, so no obstacles spawn there.
function quietZone(d) {
  const k = Math.round(d / MILESTONE_EVERY);
  if (k < 1) return false;
  const m = k * MILESTONE_EVERY;
  return d > m - 8 && d < m + 2.6 * speedAt(diff(), m) + 6;
}

const SCREENS = ['loading', 'menu', 'pause', 'over', 'credits', 'settings'];
function show(id) {
  for (const s of SCREENS) $(s).classList.toggle('show', s === id);
  $('hud').classList.toggle('hidden', !['intro', 'playing', 'paused', 'dying'].includes(g.state));
}
function setState(s, screen) { g.state = s; show(screen); }

function newRun() {
  Object.assign(g, { distance: 0, score: 0, coins: 0, stage: diff().startStage, shake: 0, timeScale: 1, swoop: null,
    swoopPending: 0, nextMilestone: MILESTONE_EVERY, isBest: false, bestAnnounced: false, lastNear: -9,
    swoops: 0, nearMisses: 0 });
  g.best = getBest();
  for (const k in g.powers) g.powers[k] = 0;
  g.speed = diff().start;
  player.reset();
  world.reset(0);
  spawner.reset(diff(), quietZone);
  particles.clear();
  hud(true);
}

function startRun() {
  audio.unlock();
  audio.setPaused(false);
  newRun();
  g.introT = 0;
  player.play('intro');
  audio.startMusic();
  setState('intro', null);
}

function endIntro() {
  if (g.state !== 'intro') return;
  player.act = null;
  player.yaw = Math.atan2(Math.sin(player.yaw), Math.cos(player.yaw));
  setState('playing', null);
}

function toMenu() {
  audio.setPaused(false);
  newRun();
  audio.startMusic();
  audio.energy = 0;
  setState('menu', 'menu');
  refreshMenu();
}

function pause(on) {
  if (on && (g.state === 'playing' || g.state === 'intro')) {
    g.pausedFrom = g.state;
    setState('paused', 'pause');
    audio.setPaused(true);
  } else if (!on && g.state === 'paused') {
    setState(g.pausedFrom || 'playing', null);
    audio.setPaused(false);
  }
}

function gameOver() {
  g.isBest = g.score > g.best && g.score > 0;
  if (g.isBest) { g.best = Math.floor(g.score); store.set(bestKey(), g.best); }
  $('finalScore').textContent = Math.floor(g.score);
  $('finalDist').textContent = Math.floor(g.distance) + ' m';
  $('finalCoins').textContent = g.coins;
  $('finalBest').textContent = g.best;
  $('finalDiff').textContent = diff().label;
  $('newBest').classList.toggle('hidden', !g.isBest);
  g.overT = 0;
  spawner.clearNear(player.z, 14);
  audio.stopMusic();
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
function hud(force) {
  if (force) for (const k in hudCache) delete hudCache[k];
  setText('score', String(Math.floor(g.score)));
  setText('coins', String(g.coins));
  setText('dist', Math.floor(g.distance) + ' m');
  $('mult').classList.toggle('hidden', !(g.powers.double > 0));
  for (const [k, r] of Object.entries(powerRows)) {
    const left = g.powers[k];
    r.row.classList.toggle('hidden', !(left > 0));
    if (left > 0) r.fill.style.width = (100 * left / POWERS[k].dur).toFixed(1) + '%';
  }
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
  g.skin = name;
  store.set(STORE.skin, name);
  player?.setSkin(name);
  for (const b of $('skins').children) b.classList.toggle('selected', b.dataset.skin === name);
}
for (const s of SKINS) {
  const b = document.createElement('button');
  b.className = 'skin';
  b.dataset.skin = s;
  b.innerHTML = `<img src="assets/thumbs/skin_${s.toLowerCase()}.png" alt=""><span>${s}</span>`;
  b.onclick = () => { audio.unlock(); audio.click(); selectSkin(s); if (player && !player.act) player.play('wave'); };
  $('skins').appendChild(b);
}
for (const [k, d] of Object.entries(DIFFICULTY)) {
  const b = document.createElement('button');
  b.className = 'diff';
  b.dataset.diff = k;
  b.textContent = d.label;
  b.onclick = () => { audio.unlock(); audio.click(); selectDiff(k); };
  $('diffs').appendChild(b);
}
function selectDiff(k) {
  g.diffKey = k;
  store.set(STORE.difficulty, k);
  refreshMenu();
}
function refreshMenu() {
  for (const b of $('diffs').children) b.classList.toggle('selected', b.dataset.diff === g.diffKey);
  $('menuBest').textContent = getBest();
  $('menuDiff').textContent = diff().label;
}

let settingsFrom = 'menu';
function openSettings() {
  settingsFrom = g.state;
  for (const k of ['master', 'music', 'sfx']) $('set_' + k).value = Math.round(settings[k] * 100);
  $('set_muted').checked = settings.muted;
  $('set_reduce').checked = settings.reduceMotion;
  $('set_graphics').value = settings.graphics;
  graphicsNote();
  setState('settings', 'settings');
}
function closeSettings() {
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
  autoRatio = Infinity;
  saveSettings();
  applyRatio();
  graphicsNote();
};
function graphicsNote() {
  const reload = (settings.graphics !== 'battery') !== aaAtStart;
  $('graphicsNote').textContent = reload ? 'Restart the game to switch edge smoothing.' : '';
}
function updateMute() {
  $('muteBtn').textContent = settings.muted ? '🔇' : '🔊';
  $('muteBtn').setAttribute('aria-label', settings.muted ? 'Unmute' : 'Mute');
}
$('muteBtn').onclick = () => { audio.unlock(); settings.muted = !settings.muted; audio.applyLevels(); saveSettings(); updateMute(); };
updateMute();

// ---------- input ----------
function onInput(action) {
  if (g.state === 'intro') {
    if (action === 'pause') pause(true); else endIntro();   // any input skips the intro
  } else if (g.state === 'playing') {
    if (action === 'left' || action === 'right') { if (player.move(action === 'left' ? -1 : 1)) audio.lane(); }
    else if (action === 'up') { if (player.jump()) audio.jump(); }
    else if (action === 'down') { player.slide(); audio.slide(); }
    else if (action === 'pause') pause(true);
  } else if (g.state === 'paused') {
    if (action === 'pause' || action === 'confirm') pause(false);
  } else if (g.state === 'menu') {
    if (action === 'confirm' || action === 'up') startRun();
    else if (action === 'left' || action === 'right') {
      const i = SKINS.indexOf(g.skin) + (action === 'left' ? -1 : 1);
      selectSkin(SKINS[(i + SKINS.length) % SKINS.length]);
      audio.click();
    }
  } else if (g.state === 'over') {
    if (action === 'confirm') startRun();
  } else if (g.state === 'credits') {
    if (action === 'confirm' || action === 'pause') toMenu();
  } else if (g.state === 'settings') {
    if (action === 'pause') closeSettings();
  }
}
bindInput(onInput);
// Browsers only allow sound after a user gesture.
for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, () => audio.unlock(), { passive: true });
canvas.addEventListener('pointerdown', () => { if (g.state === 'intro') endIntro(); });  // a tap skips the intro

$('playBtn').onclick = startRun;
$('restartBtn').onclick = startRun;
$('restartBtn2').onclick = startRun;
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
  else if (g.state !== 'paused') audio.setPaused(false);
});

// ---------- gameplay events ----------
const events = {
  coin() {
    g.coins++;
    g.score += SCORE.perCoin * (g.powers.double > 0 ? 2 : 1);
    audio.coin(g.real);
    player.pulseBeacon();
  },
  power(type) {
    g.powers[type] = POWERS[type].dur;
    toast(POWERS[type].label + '!', 1.2);
    audio.power(type);
    player.play('spin');
  },
  smash(o) {
    g.shake = Math.max(g.shake, 0.25);
    audio.smash();
    particles.burst(o.cx, 0.8, o.z, 14, '#c99258', { speed: 5, up: 6 });
  },
  near(o, side) {
    if (g.real - g.lastNear < 1.2) return;
    g.lastNear = g.real;
    g.nearMisses++;
    const bonus = SCORE.nearMiss * (g.powers.double > 0 ? 2 : 1);
    g.score += bonus;
    popup(`Close! +${bonus}`);
    audio.near();
    if (!player.act) player.play('look', { side });
  },
  shipWarn(o) {
    audio.horn();
    toast('⚠ Ship incoming! Watch the red lanes', 1.8);
    edgeWarn(o.side);
  },
  shipImpact(o) {
    edgeWarn(0);
    audio.shipHit();
    g.shake = Math.max(g.shake, 0.55);
    particles.burst(o.tip, 0.6, o.z, 30, '#a8743f', { speed: 7, up: 8, size: 0.22 });
    particles.burst(o.side * 3.8, -0.5, o.z, 24, '#e8f7ff', { speed: 4, up: 9, size: 0.2, spread: 2 });
  },
  hit() {
    g.state = 'dying';
    g.dyingT = 0;
    g.shake = 0.5;
    g.swoop = null;
    g.swoopPending = 0;
    player.dead = true;
    audio.crash();
    particles.burst(player.x, 1, player.z - 0.5, 16, '#ff6a00', { speed: 4, up: 5, size: 0.14 });
  },
};

// ---------- camera rig ----------
// Orbits the bot: theta 0 = in front of it (menu side, -Z), PI = behind it (chase).
// Easing these numbers instead of positions makes every camera move an arc around the bot.
const RIG_KEYS = ['theta', 'r', 'h', 'lookX', 'lookY', 'lookZ', 'follow', 'lookFollow'];
function rigFront() {
  // This camera looks back along the walkway, so +X is on the left of the screen.
  return camera.aspect < 0.8
    ? { theta: 0.12, r: 7.45, h: 2.9, lookX: 0.3, lookY: -1.3, lookZ: 0, follow: 1, lookFollow: 1 }
    : { theta: 0.335, r: 4.87, h: 1.9, lookX: 1.4, lookY: 1.05, lookZ: 0, follow: 1, lookFollow: 1 };
}
const RIG_OVER = { theta: 0.4, r: 5.2, h: 2.1, lookX: 1.9, lookY: 0.95, lookZ: 0, follow: 1, lookFollow: 1 };
const RIG_CHASE = { theta: Math.PI, r: 6.2, h: 3.4, lookX: 0, lookY: 1.3, lookZ: -7, follow: 0.55, lookFollow: 0.7 };
const RIG_SWOOP = { theta: 0.5, r: 5.0, h: 1.8, lookX: 0, lookY: 0.95, lookZ: 0, follow: 1, lookFollow: 1 };
const rig = { ...rigFront() };
let snapCamera = true;

function updateCamera(dt) {
  const st = g.state;
  if (st === 'paused') return;
  let target = RIG_CHASE, k = 10;
  if (st === 'menu' || st === 'credits' || st === 'settings' || st === 'loading') { target = rigFront(); k = 3; }
  else if (st === 'intro') { target = g.introT < 0.7 ? rigFront() : RIG_CHASE; k = 3.4; }
  else if (st === 'dying' || st === 'over') {
    target = camera.aspect < 0.8 ? { ...RIG_OVER, r: 7, h: 2.9, lookX: 0.3, lookY: -0.6 } : RIG_OVER;
    k = settings.reduceMotion ? 40 : 2.2;
  } else if (g.swoop) { target = g.swoop.t < g.swoop.dur * 0.55 ? RIG_SWOOP : RIG_CHASE; k = 4.5; }
  const a = snapCamera ? 1 : 1 - Math.exp(-k * dt);
  snapCamera = false;
  for (const key of RIG_KEYS) rig[key] += (target[key] - rig[key]) * a;

  const p = player.root.position;
  camera.position.set(p.x * rig.follow + rig.r * Math.sin(rig.theta), rig.h + p.y * 0.35, p.z - rig.r * Math.cos(rig.theta));
  if (g.shake > 0 && !settings.reduceMotion) {
    camera.position.x += (Math.random() - 0.5) * g.shake * 0.6;
    camera.position.y += (Math.random() - 0.5) * g.shake * 0.6;
  }
  camera.lookAt(p.x * rig.lookFollow + rig.lookX, rig.lookY + p.y * 0.3, p.z + rig.lookZ);
  const fov = camera.userData.baseFov + (g.powers.speed > 0 && st === 'playing' ? 12 : 0);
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
  g.timeScale = ts;
  const dt = rawDt * ts;
  g.t += dt;

  if (g.state === 'intro') {
    g.introT += rawDt;
    player.update(dt, 0, 'intro', g.powers, g.t);
    if (g.introT >= 1.5) endIntro();
  } else if (g.state === 'playing') {
    const base = speedAt(diff(), g.distance);
    g.speed = base * (g.powers.speed > 0 ? POWERS.speed.mult : 1);
    audio.energy = clamp((base - diff().start) / 18, 0, 1);
    const step = g.speed * dt;
    g.distance += step;
    g.score += step * SCORE.perMeter * (g.powers.double > 0 ? 2 : 1);
    player.z = -g.distance;
    for (const k in g.powers) g.powers[k] = Math.max(0, g.powers[k] - dt);
    if (player.update(dt, g.speed, 'run', g.powers, g.t)) audio.land();
    spawner.update({ player, dt, t: g.t, speed: g.speed, powers: g.powers }, events);

    if (g.state === 'playing') {
      const st = stageAt(g.distance, diff());
      if (st > g.stage) { g.stage = st; if (STAGES[st].text) toast(STAGES[st].text, 2.6); }
      if (g.distance >= g.nextMilestone) {
        toast(`${g.nextMilestone} m!`, 1.4);
        audio.milestone();
        if (!settings.reduceMotion) g.swoopPending = g.real + 2.5;
        g.nextMilestone += MILESTONE_EVERY;
      }
      if (g.swoopPending && !g.swoop) {
        if (g.real > g.swoopPending) g.swoopPending = 0;                     // no safe moment came: skip it
        else if (spawner.clearAhead(player.z, g.speed, 2)) { g.swoop = { t: 0, dur: 1.5 }; g.swoopPending = 0; g.swoops++; }
      }
      if (!g.bestAnnounced && g.best > 0 && g.score > g.best) {
        g.bestAnnounced = true;
        toast('New best score!', 1.6);
        audio.newBest();
      }
    }
    hud();
  } else if (g.state === 'dying') {
    g.dyingT += rawDt;
    g.speed = Math.max(0, g.speed - 40 * rawDt);
    player.z -= g.speed * rawDt * 0.3;
    player.root.rotation.x = Math.min(1.2, player.root.rotation.x + rawDt * 5);  // knocked onto its back
    player.update(rawDt, 0, 'dead', g.powers, g.t);
    if (g.dyingT >= 0.6) gameOver();
  } else if (g.state === 'over') {
    g.overT += rawDt;
    player.root.rotation.x *= Math.exp(-rawDt * 5);                         // gets back up
    player.update(rawDt, 0, g.isBest && g.overT > 1.2 ? 'celebrate' : 'dizzy', g.powers, g.real);
  } else if (g.state === 'menu' || g.state === 'credits' || g.state === 'settings') {
    player.update(rawDt, 0, 'idle', g.powers, g.real);
  }
  particles.update(dt);
  world.update(dt, player.z, g.t);
  updateBend(g.distance, player.z, settings.reduceMotion ? 0.35 : 1);
  updateCamera(rawDt);
}

// ---------- loop ----------
let last = performance.now(), frames = 0, fpsT = 0;
if (DEBUG) $('fps').classList.remove('hidden');
function frame(now) {
  requestAnimationFrame(frame);
  watchFps(now - last);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (player && g.state !== 'paused' && !(DEBUG && window.__buoy.freeze)) update(dt);
  audio.tick();
  renderer.render(scene, camera);
  if (DEBUG) {
    frames++; fpsT += dt;
    if (fpsT >= 0.5) { $('fps').textContent = Math.round(frames / fpsT) + ' fps'; frames = 0; fpsT = 0; }
  }
}

// ?debug exposes hooks for testing.
if (DEBUG) {
  window.__buoy = { g, settings, get player() { return player; }, spawner, audio, particles, renderer, scene, camera,
    get pixelRatio() { return renderer.getPixelRatio(); }, step: (dt) => update(dt), input: (a) => onInput(a), start: () => startRun(), skipIntro: () => endIntro(),
    setDiff: (k) => selectDiff(k), toMenu, events };
}

// ---------- boot ----------
new GLTFLoader().load(
  'assets/models/buoy_bot.glb',
  (gltf) => {
    const bot = gltf.scene.getObjectByName('BuoyBot') || gltf.scene;
    player = new Player(scene, bot, quality);
    bendObject(scene);   // world, bot, effects and particles all follow the track bend
    spawner.warm(renderer, camera, Object.values(player.fx));
    selectSkin(g.skin);
    toMenu();
    snapCamera = true;
  },
  (e) => { if (e.total && e.loaded <= e.total) $('loadText').textContent = `Loading… ${Math.round(100 * e.loaded / e.total)}%`; },  // compressed downloads can report loaded > total
  (err) => {
    console.error('Could not load the Buoy Bot model', err);
    $('loadText').textContent = 'Could not load the model. Run the game from a local web server, not by opening the file.';
  },
);
requestAnimationFrame(frame);

// Offline support. Add ?nosw to the address to run without the service worker.
if ('serviceWorker' in navigator && !params.has('nosw')) {
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service worker not registered', err));
}
