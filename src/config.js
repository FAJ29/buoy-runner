// Tuning values for Buoy Runner. Units are metres and seconds.
// The player runs toward -Z; lane 0 is on the left of the screen.

// Shown in Settings. Keep in step with VERSION in sw.js.
export const APP_VERSION = 'v38';

// Public leaderboard: the Supabase project's address and its publishable (public) key.
// Both are meant to be public. Leave them empty to switch the leaderboard off.
export const BOARD = { url: 'https://dsekecpydagxxrqteseg.supabase.co', key: 'sb_publishable_qhoodKPbvCHnV1hf6nUQpQ_OYiVQY7T' };

export const LANES = [-2.2, 0, 2.2];

export const SKINS = ['Engineer', 'Racer', 'Astronaut', 'Explorer'];

// Speed never stops rising: an easing curve toward start + rise, plus a slow
// linear term on top.  speed(d) = start + rise * (1 - e^(-d / ease)) + linear * d
// unlock: multiplies every STAGES distance.  startStage: stages open from the start.
// gap: multiplies row spacing (bigger = more room).
// One run for everyone: it starts gentle and never stops getting faster, as in other endless runners.
// About 11 m/s at the start, 20 at 1000 m, 26 at 2000 m, 34 at 4000 m and 42 at 8000 m.
// The key stays 'medium' because the leaderboard, the Daily Run and saved best scores are filed under it.
export const DIFFICULTY = {
  medium: { label: 'Endless', start: 11, rise: 20, ease: 2000, linear: 0.0014, unlock: 1, startStage: 0, gap: 1 },
};

// Tutorial: slow, roomy, and every obstacle type arrives early so each hint shows once.
export const TUTORIAL = { label: 'Tutorial', start: 9, rise: 5, ease: 2400, linear: 0.0004, unlock: 0.3, startStage: 0, gap: 1.45 };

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

// Each stage unlocks one feature at a distance (times the difficulty's unlock factor).
export const STAGES = [
  { at: 0, feature: 'basic', text: '' },
  { at: 250, feature: 'gate', text: 'High bars ahead: slide under!' },
  { at: 450, feature: 'gap', text: 'Broken planks: jump the gaps!' },
  { at: 600, feature: 'gull', text: 'Seagulls! Slide under the flock' },
  { at: 700, feature: 'double', text: 'Double rows unlocked' },
  { at: 900, feature: 'barrel', text: 'Rolling barrels incoming!' },
  { at: 1150, feature: 'triple', text: 'Triple rows unlocked' },
  { at: 1350, feature: 'crane', text: 'Watch the crane: slide under the net!' },
  { at: 1600, feature: 'tight', text: 'Tight combos unlocked' },
  { at: 1800, feature: 'ship', text: 'Ships ahoy! Watch for the red warning' },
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
