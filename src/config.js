// Tuning values for Buoy Runner. Units are metres and seconds.
// The player runs toward -Z; lane 0 is on the left of the screen.

// Shown in Settings. Keep in step with VERSION in sw.js.
export const APP_VERSION = 'v71';

// Fingerprint of the course a seed builds. A ghost only runs on the course it was recorded on. When a change
// moves obstacles, tools/ghost-test.mjs fails and prints the new value to put here.
export const COURSE = '5b2f67';

// Public leaderboard: the Supabase project's address and its publishable (public) key.
// Both are meant to be public. Leave them empty to switch the leaderboard off.
export const BOARD = { url: 'https://dsekecpydagxxrqteseg.supabase.co', key: 'sb_publishable_qhoodKPbvCHnV1hf6nUQpQ_OYiVQY7T' };

// Race buttons on the leaderboard, from the recordings in the database (docs/ghosts.sql). False: none are sent or
// asked for, and ghosts travel only in challenge links.
export const BOARD_GHOSTS = true;

export const LANES = [-2.2, 0, 2.2];

// The bots to choose from. Prices and abilities: bots.js.
export const SKINS = ['Engineer', 'Racer', 'Astronaut', 'Explorer', 'Diver', 'Skipper', 'Watchman'];

// Speed never stops rising: an easing curve toward start + rise, plus a slow
// linear term on top.  speed(d) = start + rise * (1 - e^(-d / ease)) + linear * d
// unlock: multiplies every STAGES distance.  startStage: stages open from the start.
// gap: multiplies row spacing (bigger = more room).
// One run for everyone: it starts gentle and never stops getting faster, as in other endless runners.
// About 11 m/s at the start, 20 at 1000 m, 26 at 2000 m, 34 at 4000 m and 42 at 8000 m.
// The key stays 'medium' because the leaderboard and saved best scores are filed under it.
export const DIFFICULTY = {
  medium: { label: 'Endless', start: 11, rise: 20, ease: 2000, linear: 0.0014, unlock: 1, startStage: 0, gap: 1 },
};

// Tutorial: slow, roomy, and every obstacle type arrives early so each hint shows once.
export const TUTORIAL = { label: 'Tutorial', start: 9, rise: 5, ease: 2400, linear: 0.0004, unlock: 0.45, startStage: 0, gap: 1.45, lesson: true };

export function speedAt(diff, d) {
  return diff.start + diff.rise * (1 - Math.exp(-d / diff.ease)) + diff.linear * d;
}

export const PHYS = {
  gravity: 38,
  jumpV: 12,        // peak about 1.9 m, about 0.63 s in the air
  slideTime: 0.75,
  laneSnap: 14,     // higher = faster lane change
  standH: 1.45,     // hitbox height (top of the body, beacon ignored)
  slideH: 0.7,
  halfW: 0.42,
  halfD: 0.35,
};

// Hitboxes relative to the obstacle's position (lane centre, deck level).
export const HIT = {
  barrier: { hw: 0.95, y0: 0, y1: 0.65, hd: 0.2 },   // jump over
  gate: { hw: 0.95, y0: 1.0, y1: 2.6, hd: 0.12 },    // slide under
  block: { hw: 0.95, y0: 0, y1: 2.4, hd: 1.5 },      // change lane
  gap: { hw: 0.95, y0: -2, y1: 0.05, hd: 1.0 },      // jump the hole
  barrel: { hw: 0.5, y0: 0, y1: 0.9, hd: 0.45 },     // rolls toward you: jump or dodge
  crane: { hw: 0.65, y0: 0.9, y1: 2.2, hd: 0.3 },    // swinging net: slide under or time it
  ship: { hw: 1, y0: 0, y1: 1.2, hd: 1.3 },          // wreck across 1-2 lanes: dodge or jump
  tsunami: { hw: 1, y0: -2, y1: 0.05, hd: 1.5 },     // a big wave smashes 1-2 lanes away: dodge or jump the hole
  gull: { hw: 0.95, y0: 0.85, y1: 2.2, hd: 0.7 },    // low flock of seagulls: slide under or dodge
  snowball: { hw: 0.9, y0: 0, y1: 1.9, hd: 0.9 },    // snow only: giant snowball rolls at you, dodge it
  bolt: { hw: 0.95, y0: 0, y1: 5, hd: 1.0 },
  tentacle: { hw: 0.95, y0: 0, y1: 1.7, hd: 0.9 },
  acid: { hw: 0.95, y0: 0, y1: 5, hd: 0.9 },        // inside the kraken: an acid geyser bursts from the glowing lane: dodge
  turbine: { hw: 3.4, y0: 0, y1: 0.68, hd: 0.36 },  // inside the kraken: a swallowed wind turbine tower lies across the bridge: jump
  solar: { hw: 3.4, y0: 1.05, y1: 3.0, hd: 0.5 },   // inside the kraken: a torn floating-solar raft hangs across the bridge: slide under
  rig: { hw: 0.95, y0: 0, y1: 4.2, hd: 0.55 },      // inside the kraken: a bent oil-rig leg stands in one lane: dodge
  pile: { hw: 0.8, y0: 0, y1: 4.4, hd: 0.5 },       // under the jetty: a cluster of old piles, dodge
  stack: { hw: 0.95, y0: 0, y1: 2.35, hd: 6.1 },    // a 40-foot container with a roof to run on: from the deck, dodge
  log: { hw: 0.95, y0: 0, y1: 0.6, hd: 0.3 },       // wave ride: driftwood, jump
  buoy: { hw: 0.7, y0: 0, y1: 2.6, hd: 0.6 },       // wave ride: a mooring buoy that broke loose, dodge
  link: { hw: 0.95, y0: -2, y1: 0.05, hd: 1.0 },    // the tow: open water between two barges, jump (its length is set in forkplan.js)
  ridge: { hw: 3.4, y0: 0, y1: 0.62, hd: 0.25 },    // the Keeper: planks it smashed up across the deck: jump
  hawser: { hw: 3.4, y0: 1.05, y1: 2.4, hd: 0.25 }, // the Keeper: a mooring line snapped tight across the deck: slide under
  wreck: { hw: 2.05, y0: 0, y1: 2.6, hd: 1.6 },     // inside the kraken: a half-digested wreck over two lanes: take the free one   // the deep only: a kraken arm slams one or two lanes from the side         // rain only: lightning strikes the glowing lane
};

// Each stage unlocks one feature at a distance (times the difficulty's unlock factor).
export const STAGES = [
  { at: 0, feature: 'basic', text: '' },
  { at: 120, feature: 'gate', text: 'High bars ahead: slide under!' },
  { at: 180, feature: 'double', text: 'Double rows unlocked' },
  { at: 320, feature: 'gap', text: 'Broken planks: jump the gaps!' },
  { at: 450, feature: 'gull', text: 'Seagulls! Slide under the flock' },
  { at: 560, feature: 'triple', text: 'Triple rows unlocked' },
  { at: 700, feature: 'barrel', text: 'Rolling barrels incoming!' },
  { at: 1000, feature: 'crane', text: 'Watch the crane: slide under the net!' },
  { at: 1500, feature: 'tight', text: 'Tight combos unlocked' },
  { at: 1700, feature: 'ship', text: 'Ships ahoy! Watch for the red warning' },
];

export const MILESTONE_EVERY = 500;

export const POWERS = {
  speed: { label: 'Speed', color: '#ff4b3a', dur: 5, mult: 1.5 },
  shield: { label: 'Shield', color: '#3ba7ff', dur: 10 },
  magnet: { label: 'Magnet', color: '#e4389a', dur: 10, radius: 9 },
  double: { label: 'Score x2', color: '#ffc928', dur: 12 },
};

export const SCORE = { perMeter: 1, perCoin: 5, nearMiss: 25 };

export const STORE = {
  best: 'buoyRunner.best',          // + '.easy' / '.medium' / '.hard'
  skin: 'buoyRunner.skin',
  difficulty: 'buoyRunner.difficulty',
  settings: 'buoyRunner.settings',
};
