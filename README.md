# Buoy Runner

An endless runner on a floating jetty. Play as Buoy Bot, a blocky orange buoy robot: dodge
barriers, jump plank gaps, slide under gates and crane nets, and get out of the way when a
ship rams the jetty. It runs in the browser and installs as an app (PWA) on phones.

**Play:** https://faj29.github.io/buoy-runner/

## Screenshots

| Start screen and skins | Power-ups (magnet and score x2) | Crashing into a crate |
| --- | --- | --- |
| ![Start screen with the four skins](docs/screenshots/menu-skins.jpg) | ![Running with the magnet and score x2 power-ups](docs/screenshots/power-ups.jpg) | ![Buoy Bot tumbling after hitting a crate](docs/screenshots/crash.jpg) |

| Phone: start screen | Phone: crane net ahead | Phone: shield pickup |
| --- | --- | --- |
| <img src="docs/screenshots/phone-menu.jpg" width="240" alt="Start screen on a phone"> | <img src="docs/screenshots/phone-crane.jpg" width="240" alt="Running toward the crane net on a phone"> | <img src="docs/screenshots/phone-shield-pickup.jpg" width="240" alt="Shield power-up ahead on a phone"> |

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Change lane | ← → or A D | Swipe left / right |
| Jump | ↑, W or Space | Swipe up |
| Slide | ↓ or S | Swipe down |
| Pause | P or Esc | Pause button |

Pick a skin and Easy, Medium or Hard on the start screen.

Coins you grab are saved in a coin bank. Spend them on the Racer, Astronaut and Explorer skins, or in the Shop on beacon colours and trails.
Very rarely a life ring floats by: it forgives one crash in that run.
Weather rolls in now and then: rain brings lightning that strikes a glowing lane, snow brings giant
snowballs you must dodge. Low flocks of seagulls appear after 600 m: slide under them.
New to the game? Press **Tutorial** on the start screen.

The installed app updates itself: it checks for a new version when opened, and shows
**Update now** on the menu (never mid-run). Saved coins and scores are kept. Three
missions on the start screen pay extra coins. The Daily Run is the same course for everyone that day.
After a run, **Challenge a friend** shares a link that gives them your exact course and your score to
beat. Settings has a save code to move your coins to another device.

 Speed keeps rising the longer
you run. Settings has volume, mute and a Reduce motion option.

## Install on a phone

- **Android (Chrome):** open the link, then menu ⋮ → *Add to Home screen* / *Install app*.
- **iPhone (Safari):** open the link, tap Share → *Add to Home Screen*.

After the first load it also works offline.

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
