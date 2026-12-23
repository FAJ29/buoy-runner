# Buoy Runner

An endless runner on a floating jetty. Play as Buoy Bot, a blocky orange buoy robot: dodge
barriers, jump plank gaps, slide under gates and crane nets, and get out of the way when a
ship rams the jetty. It runs in the browser and installs as an app (PWA) on phones.

**Play:** https://faj29.github.io/buoy-runner/

## Screenshots

| A sunny run past the floating solar farm | Sunset in the container harbour | Night: glowing lamps and moonlight |
| --- | --- | --- |
| ![Running at midday past floating solar islands with the x5 flow multiplier](docs/screenshots/sunny-solar.jpg) | ![Sunset over the container harbour, lamps glowing along the quay](docs/screenshots/sunset-harbour.jpg) | ![Night run with glowing walkway lamps and a moonlit sea](docs/screenshots/night-lamps.jpg) |

| The whale breaches every 500 m | Rogue drone boss chase in the oil field | Ice field |
| --- | --- | --- |
| ![A blocky whale leaps out of the sea beside the walkway](docs/screenshots/whale.jpg) | ![The rogue cargo drone drops barriers across the steel deck past an oil rig](docs/screenshots/boss.jpg) | ![Running on the ice deck past icebergs](docs/screenshots/ice.jpg) |

| Snow | Rain | Start screen: coin bank, missions |
| --- | --- | --- |
| ![Running through snow toward a giant snowball](docs/screenshots/snow.jpg) | ![Running in the rain](docs/screenshots/rain.jpg) | ![Start screen with coin bank, skin prices, Trophies and missions](docs/screenshots/menu.jpg) |

| Shop: colours, trails and power-up upgrades | Trophies and stats |
| --- | --- |
| ![Shop with beacon colours, trails and power-up upgrades priced in coins](docs/screenshots/shop.jpg) | ![Trophies page with 12 of 21 trophies earned](docs/screenshots/trophies.jpg) |

| Phone: a run | Phone: game over |
| --- | --- |
| <img src="docs/screenshots/phone-run.jpg" width="260" alt="Phone run entering the floating solar farm"> | <img src="docs/screenshots/phone-game-over.jpg" width="260" alt="Game over screen with Share score card and Challenge a friend"> |

Screenshots are from v24, taken in a headless browser (software rendering), so they show the look but not the frame rate.

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Change lane | ← → or A D | Swipe left / right |
| Jump | ↑, W or Space | Swipe up |
| Slide | ↓ or S | Swipe down |
| Pause | P or Esc | Pause button |

Pick a bot and press Play. There is one game for everyone: it starts gentle (about 11 m/s) and never stops
getting faster (about 20 m/s at 1000 m, 34 at 4000 m). Tutorial is a separate slow run with hints.

### Scoring and coins

Coins you grab are saved in a coin bank. Spend them on new bots, or in the Shop on beacon colours, trails and
upgrades (five levels for each power-up: each level makes it last 15% longer, and the magnet also reaches further; three levels for the jet ski hull: each takes one more container in a ride).

**Bots.** Each of the seven has one small ability (`src/bots.js`):

| Bot | Price | Ability |
|---|---|---|
| Engineer | free | +10 coins for each obstacle you smash |
| Racer | 1500 | +10 coins for each close call |
| Astronaut | 4000 | +15 coins for each rope swing and jet ski ramp |
| Explorer | 8000 | +25 coins at every 500 m mark |
| Diver | 15000 | Coins under the sea and in the kraken pay double |
| Skipper | 20000 | Coins in rain and snow pay double |
| Watchman | 30000 | Coins after dark pay double |

An ability only pays coins into the bank. It never changes the score, the speed, the course or a crash, so the leaderboard and challenges are fair whichever bot you run. Upgrades do count on the leaderboard: everyone earns them by running. `node tools/economy-test.mjs` checks that every bot gets the same score from the same run, and that old saves keep their coins and purchases.

The **flow multiplier** goes up one step for each close call, smashed obstacle, power-up and every 10th coin of a streak, up to ×5. It drops back to ×1 after 7 seconds with none of these.

Very rarely a life ring floats by: it forgives one crash in that run.
Three missions on the start screen pay extra coins. Four set pieces are dealt in a new order each run, two or three of them between dives, the first one after 430 m (`src/route.js`); a challenge link replays its exact order. Wave ride: a wave lifts the bot for 280 m on a board; coins weave across the lanes, driftwood is for jumping and loose mooring buoys are for dodging, and the end pays 40 coins. Jet ski: faster, low obstacles are ramps that throw the bot into a flip, ramps in a row pay more, and a container ends the ride (but not the run). Cross wind: the side it comes from glows, then a gust shoves the bot one lane sideways. Under the sea the same push is a current. Rogue drone: see below. In the deep (from 3100 m) a kraken arm rises beside the walkway and slams one or two lanes; the lanes it will hit glow red first. At 2150 m a whirlpool pulls the walkway under the sea for 420 m. The kraken waits there: its arms slam the lanes, and a tap on an arm sends it back. Four arms sent back and it lets go (+150 coins). The dive repeats every 2200 m. After a crash you can pay coins from the bank to get up and keep going: 250 the first time and 600 the second time in a run. A revived run is not sent to the leaderboard and cannot set a best score. The Trophies page also shows your numbers and a chart of your last twelve runs.
After a run, **Challenge a friend** shares a link that gives them your exact course and your score to beat. The link also carries a recording of your run (about 3 to 5 characters a second), so they race your see-through ghost. A ghost runs only on the version of the course it was recorded on (`COURSE` in `src/config.js`, checked by `tools/ghost-test.mjs`). `docs/ghosts.sql` adds a Race button to each leaderboard place that has a recording.

**Trophies:** 27 trophies, each with a coin reward (for example: run 3000 m, reach ×5 flow, run 400 m in the dark, outlast the rogue drone). The Trophies page also shows your lifetime stats.

### Seasons

From December to February the game opens in a winter harbor: red cabins and fishing boats beside the walkway, strings of light over the deck, a low sun, early dusk and a few flakes in the air. The course is the same in every season, so scores and challenge links stay fair. Blue lanterns stand at the rail; run past in the lane beside one and it lights. Eight winter missions pay coins, and any five of them earn a striped scarf for the bot, which stays when winter is over. **Settings > Seasonal looks and missions** switches all of it off.

Dates, colours, scenery mix, missions and rewards are one table in `src/season.js` (`REWARD_SCALE` turns all rewards at once); the models are in `src/winter.js`. `?season=winter` shows it at any time of year and `?season=none` hides it. Test: `node tools/season-test.mjs`.

### World leaderboard

Scores can be posted to a public leaderboard: one all-time board. In a run, banners over the walkway mark where the top player, the player just above you and your own best run ended. You pick a nickname the first time. Only the nickname, score, distance, coins, a replay of the run
and run length are stored, with a random id made on your device. The backend is a free Supabase project;
`docs/leaderboard.sql` holds its tables and the checks every score must pass. The source is public, so
the checks keep scores humanly possible rather than cheat-proof.

### The sea

- **Day, sunset and night.** Every run starts sunny at midday. A full day takes 2000 m: sunset comes at about 840 m and night at about 1200 m, when the walkway lamps glow.
- **Weather.** Rain brings lightning that strikes a glowing lane. Snow brings giant snowballs you must dodge.
- **Seagulls.** Low flocks appear after 600 m: slide under them.
- **Taps.** A tap is a short press that does not move, so it never clashes with a swipe. No tap is needed to survive. Tap a glowing orb for coins (a blue orb also knocks the next obstacle out of your lane). Tap a crate the rogue drone dropped to send it back. Tap just before a hole and the bot swings over it on a rope: the later the tap, the bigger the bonus. On a computer, click or press E.
- **Tsunami.** After 450 m a big wave can roll in from one side. Red markers show the one or two lanes it will smash out of the jetty: change lane or jump the hole.
- **Frost on the lens.** In snow and over the ice field, ice crystals creep in from the edges of the screen.
- **Water on the lens.** Rain puts running drops on the screen, and so does the splash of a tsunami or the whale.
- **Obstacle patterns.** Obstacles come in 37 short designed patterns (`src/patterns.js`), easy, medium and hard, each either way round. Hard ones come in from 600 m and get more common little by little (there is no single distance where the game jumps), and an easy one follows each hard one. Two rows are never less than 0.85 s apart, closing to 0.78 s by 7000 m. Coins show a line through; where that line goes over an obstacle beside a free lane, there are more of them. `node tools/pattern-test.mjs` proves that every pattern can be passed along its coins from every lane, from 11 to 59 m/s.
- **Go under.** A blue glowing hole in the deck is also a way down (`src/under.js`). Slide into it: the bot drops to the seabed and runs between the piles on one breath (the air bar), with richer coins. At the daylight, swipe up: a buoy floats, so it shoots out of the water and lands on container roofs with a second coin route. Without the swipe it floats up by itself and only the roofs are lost. Hitting a pile ends the run. The first way down comes before 900 m in every run; a course always has the same ones. The tutorial has one too.
- **Rogue drone.** On its stretch of the route a cargo drone flies ahead for 620 m and drops crates, bars and gates onto lanes marked in red. Outlast it for 100 coins.
- **The Keeper.** At about 5,450 m, soon after the kraken spits you out, a giant hermit crab that lives in a lighthouse climbs onto the walkway and runs backwards ahead of the bot (`src/keeper.js`). It is fought by steering: green signal flares stand in one lane at a time, and running into one fires it at the lamp. Four hits put the lamp out (+250 coins, its hoard of coins, trophy "Lights out"). Watch its body: both claws up means a ridge of broken planks (jump), a swinging claw means a mooring line across the deck (slide), and a red lane is about to burn (get out). After two hits it also burns the lane with the flare. It comes back every 4,400 m. `node tools/keeper-test.mjs` checks that the fight is fair.
- **The farther from shore, the stranger the sea.** The coast (0 to 200 m) has islands, surfers, sailing boats and a lighthouse. Then come the floating solar farm (200 m), the offshore wind park (800 m), a shipping lane with barges and cranes (1450 m) and the oil field (1800 m, steel deck, rigs with burning flares). Past 2550 m an ice field (icebergs, penguins on floes) and the deep take turns: a kraken, a sea serpent, a ghost ship and glowing jellyfish.
- **Evenly dealt scenery.** Each 40 m of route holds one piece or open water. Pieces are dealt by share, not rolled, so open water is always the largest share (about a third to a half), nothing comes twice in a row, and a few turbines already stand among the solar islands.
- **Hydroelastic floating solar.** Each solar island is a thin round membrane in a floater ring, with the panels lying on the membrane. The graphics chip moves every point of it with the same wave function as the sea, so the island rides the swell and flexes with it. The swell is about three times taller through the solar farm. Boats, barges, floes and buoys heave on the same waves.
- **Aurora.** A rippling green, pink and purple aurora shows from dusk and through the night. It is strongest over the ice field and the deep.
- **Wildlife.** A whale breaches every 500 m and dolphin pods leap beside the walkway.
- Biomes and wildlife are for show only: lanes, obstacles and collisions stay the same, so challenge links stay fair.

### Look and feel

- No work is left for the middle of a run: every obstacle is built, every shader is compiled and everything is drawn once off screen (at load, at every Play and when the app returns from the background), and scenery that is not near the bot is neither updated nor drawn. The "Show frame rate" setting also prints the worst frame of the last 3 seconds and the count of late frames (over 25 ms) in the run.
- The Buoy Bot is a smooth nun buoy (src/botmodel.js): a round can body with soft rims and a domed top, a wide glowing visor, round arms and soft boots. It is built in code; the Blender file only lends its materials. The outfits of Engineer, Racer, Astronaut and Explorer are in the same file; Diver, Skipper and Watchman are in `src/botgear.js`.
- Living things have smooth bodies: the dolphins, the whale, the gulls, the jellyfish, the sea serpent, the kraken (head and arms), the surfer and the penguins are built from rounded shapes and swept tubes. Islands, palms, rocks and icebergs are rounded too, and machines are built like real steel: tubular rig legs and braces, a lattice derrick, curved hulls, filled sails, rounded container edges and tapered turbine blades.
- The menus are dark navy panels with one orange button for the main action (Play) and the Bricolage Grotesque font (bundled, works offline). The main menu shows the wordmark over the live sea, coin and best chips, the skins, a Play pill and four tiles (Shop, Ranks, Trophies, Settings). In a run the HUD is plain text on the scene, without boxes.
- The fork (`src/forkplan.js`, `src/fork.js`): usually twice in 9 km, the first one mostly before 900 m, a sign over the jetty offers a second way. Be in the outer lane under the sign to take the tow: a string of loose barges beside the jetty with two lanes instead of three, open water to jump, containers that slide across when the barge heels, and about twice the coins you would get on the jetty. A power-up and 20 coins wait at the end, where the two ways join. The jetty's own course runs on in view. `node tools/fork-test.mjs` proves that every tow can be passed along its coins.
- Inside the kraken (from the second dive, about 4,770 m): near the end of the dive the kraken stops attacking and comes down the jetty, eating it, until you run into its mouth. For 560 m you run a bone bridge through its stomach past the wrecks of what it swallowed: a wind turbine tower lying across the bridge (jump), a torn floating-solar raft hanging across it (slide), bent oil-rig legs (dodge), the back half of a ship over two lanes (take the free lane), and acid. Treasure coins lie in the free lanes. When it spits you out you get 120 coins (trophy "Swallowed whole").
- Sound: every zone has its own background (surf on the coast, gusts in the wind park, machine hum on the oil field, thin wind and cracking ice, bubbles under the sea, a heartbeat inside the kraken). Under the sea and inside the kraken all sound is muffled. Obstacles are heard from their lane: ships and tsunamis horn from their side, things rush past left or right (best with headphones).
- Music that follows the run (src/music.js): it starts with bass and a light beat, and adds snare and melody, chords, fast hats and a second voice as speed, the flow multiplier and close calls build up. A close call plays a short rising fill on the beat. The drone, the kraken, its charge, its stomach and the wave ride each have their own part, and a crash stops the band. New parts start on the beat.
- Camera: a lower chase view close behind the bot; the view widens as you get faster (more on the jet ski and with Speed); hits shake the camera smoothly and tilt it a little. Reduce motion in Settings turns the widening and the shake off.
- The bot reacts: it turns to watch the whale, the kraken and the drone, looks towards a ship or tsunami horn, leans into the wind and the current, and rides the wave in a surf stance with its arms out.
- Slim HUD: the score stays big; coins and distance are small with an icon; the mute and pause buttons are lighter. After a few quiet seconds in a run, everything but the score fades back, and a coin brings it back.
- Cross wind and underwater current are visible: streaks blow across the walkway and build up before each gust; under the sea they drift and weave. Spray and bubbles are round drops.
- Scenery draws only the copies near the bot, which halved the triangle count.
- HDR rendering with bloom and tone mapping, an animated sea, a sky that follows the time of day, and real-time shadows (also on phones).
- Glowing sparks, camera banking in the bends, a camera swoop at each 500 m milestone, and a slow-motion crash.
- Taps you can feel on iPhone (the "Vibration and taps" setting) and vibration on Android.

New to the game? Press **Tutorial** on the start screen.

## Settings

- Volume, music and sound effects, Mute, and **Reduce motion** (no camera swoops, gentler bends).
- **Graphics:** *Maximum (adapts if slow)* is the default. It starts at full quality. If frames run late it lowers the resolution within a second, remembers what the phone can hold for the next runs and launches, and tries a sharper picture again after clean runs. *Maximum, locked* never steps down. *Battery saver* turns the effects off.
- **Show frame rate:** shows fps, render scale, quality step, resolution and the worst frame (split into the game's own work and the hand-off to the graphics chip) during a run. Settings then also shows the last run's late frames and where the longest one was.
- iPhone: **Play sound even when the silent switch is on**.
- **Save code:** copy it to move your coins, skins and trophies to another device.

## Performance

The minimum target device is the **iPhone 14 Pro**. On it the game averages about 60 fps on the default Maximum graphics setting. Older or slower phones adapt automatically, or you can pick Battery saver.

- Every push runs a headless test (`tools/perf-test.mjs`, GitHub Actions *perf*): a 6.4 km run on a fixed course fails if a shader is compiled, an obstacle is built or a geometry, texture or render target is created after Play, if draw calls pass 160, or if the game makes more than 1 MB/s of garbage.
- Rule for new screen effects: draw them into a small permanent buffer (at most 256 x 512) and add at most one texture read to the final full-screen pass. No loops or noise per screen pixel.
- In heavy moments (a ship or tsunami hit, a wet lens) and while frames run long, the scene is drawn at 70-100% resolution with no new buffer and no shader change. A quality step-down waits for the next Play, pause or game over. The frame-rate line shows `res N%` and `step A>B` when these are active, and `build!` if anything was built mid-run.

## Install on a phone

- **iPhone (Safari):** open the link, tap Share → *Add to Home Screen*. The game shows a short install guide the first time.
- **Android (Chrome):** open the link, then menu ⋮ → *Add to Home screen* / *Install app*.

After the first load it also works offline.

As an installed app on iPhone it has a launch splash screen, keeps the screen awake during a run,
asks the phone to keep its saved data, shares a score card image, and supports game controllers.

**Updates:** the installed app checks for a new version each time you open it, and shows **Update now** on the menu
(never mid-run). Your coins, trophies and scores are kept. The version number is at the bottom of Settings.
A new version is used only when every file of it arrived intact, and the version before stays on the phone until
the new one has reached its menu. If a new version does not start, a card offers **Repair** and **Go back**.

**Releasing:** as the last change before the release commit run `node tools/stamp.mjs vNN`. It sets the version in `sw.js` and
`src/config.js` and writes the fingerprint of every file; phones refuse a version whose files do not match.
New files in `src/` must be listed in `PRECACHE` in `sw.js`. Then run `node tools/update-test.mjs --old <folder with the live version>`.

Note for iPhone: the home-screen app and Safari keep separate saved data. Use the save code in Settings to move progress between them.

## Run locally

It is a static site with no build step. Serve the folder with any web server, for example:

```
python -m http.server 8000
```

Then open http://localhost:8000. Opening `index.html` straight from disk does not work,
because browsers block loading the 3D model from `file://`.

The character is built from Python scripts in `blender/` (Blender 5.3):
`blender --background --factory-startup --python blender/build_skins.py`.

## Credits

- Game idea and direction: Farhan
- Built with Claude
- Buoy Bot modelled in Blender
- 3D engine: [three.js](https://threejs.org) (MIT licence, see `vendor/THREE_LICENSE.txt`)
- All sound is generated in code with the Web Audio API
