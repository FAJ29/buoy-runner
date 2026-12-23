// The bots: names, prices and one small ability each.
//
// Fairness rule: an ability only ever pays coins into the bank. It never touches the score, the speed, the
// course, a crash, or the coins of the run that go to the leaderboard. So the same run gives the same score
// with every bot, and a challenge or a ghost is fair whoever runs it. tools/economy-test.mjs checks this.
//
// Prices: runs pay about 0.3 coins a metre (measured December 2026: 250 for 1000 m, 600 for 2000 m, 2000 for 5700 m).
// The first bot is two or three good runs away, the last one is for players who run far.
export const BOTS = {
  Engineer: { price: 0, skill: 'Salvage', text: '+10 coins for each obstacle you smash', on: 'smash', pay: 10 },
  Racer: { price: 1500, skill: 'Slipstream', text: '+10 coins for each close call', on: 'near', pay: 10 },
  Astronaut: { price: 4000, skill: 'Air time', text: '+15 coins for each rope swing and jet ski ramp', on: 'air', pay: 15 },
  Explorer: { price: 8000, skill: 'Surveyor', text: '+25 coins at every 500 m mark', on: 'mark', pay: 25 },
  Diver: { price: 15000, skill: 'Treasure hunter', text: 'Coins under the sea and in the kraken pay double', on: 'sea', pay: 1 },
  Skipper: { price: 20000, skill: 'Storm pay', text: 'Coins in rain and snow pay double', on: 'storm', pay: 1 },
  Watchman: { price: 30000, skill: 'Night shift', text: 'Coins after dark pay double', on: 'night', pay: 1 },
};
export const BOT_NAMES = Object.keys(BOTS);

// What the bot's ability has earned in this run. Paid into the bank at the end.
export class BotPay {
  constructor() { this.start(BOT_NAMES[0]); }
  start(name) { this.name = BOTS[name] ? name : BOT_NAMES[0]; this.bot = BOTS[this.name]; this.coins = 0; }
  // Something happened. Returns the coins it paid (0 if this bot has another ability).
  event(what) {
    if (this.bot.on !== what) return 0;
    this.coins += this.bot.pay;
    return this.bot.pay;
  }
  // A coin was picked up; where says in what conditions.
  coin(sea, storm, night) {
    const on = this.bot.on;
    if ((on === 'sea' && sea) || (on === 'storm' && storm) || (on === 'night' && night)) this.coins += this.bot.pay;
  }
}
