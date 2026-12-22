# Turbo Kart Racer

By Jay Owen. Part of [Owen Arcade](https://owenarcade.com).

A 3D kart racer built with Three.js (r128, vendored locally so it runs offline).
Drift-sim physics, mini-turbo boosts, item combat, 8-kart races with AI, three
tracks, and full race flow (title → countdown → race → results).

## Play

Just open it — no build step, no server required:

```bash
open index.html
```

(Everything is plain ES5-ish classic scripts + a local copy of Three.js in
`vendor/`. Works straight from `file://`.)

## Controls

| Action | Keys |
|---|---|
| Throttle | `W` / `↑` |
| Brake / Reverse | `S` / `↓` |
| Steer | `A` `D` / `←` `→` |
| Drift (hold while turning) | `Space` |
| Use item | `Shift` / `Enter` |
| Look back | `B` |
| Reset to track | `R` |
| Camera (chase / far / hood) | `C` |
| Pause | `P` |
| Mute | `M` |

Gamepad is supported (RT throttle, LT brake, A/B, RB drift, X item).

## What makes it feel real

- **Drift-sim physics** — velocity is a world-space vector; lateral grip
  realigns it to your heading, so letting off grip (drifting) makes the kart
  slide. Engine power tapers toward top speed; off-road kills grip and speed.
- **Mini-turbo** — hold a drift to charge blue → orange → purple sparks; release
  for a boost scaled to charge level. Rocket-start boost if you hit the gas right
  as the light hits GO.
- **Items** — mushroom (boost), banana (hazard), green shot (bounces off rails),
  red shot (homing), star (invincible + faster). Item odds are
  position-weighted (rubber-band): trailing racers pull better items.
- **AI** — racing-line lookahead steering, brakes & drifts through corners,
  dodges hazards, uses items tactically, with mild rubber-banding.
- **Presentation** — PBR materials, sun shadows that follow the player, gradient
  sky + fog, GPU particle sparks/flames/smoke/dirt, speed-reactive chase camera
  with FOV widening, minimap, speedometer, live standings, synthesized engine
  audio whose pitch tracks RPM.
- **Dynamic soundtrack** — a fully synthesized per-level score (no audio files):
  each track has its own key/tempo/chords/timbres (Sunset = synthwave, Coast =
  bright major, Mountain = epic dorian). Layers (pad/bass/arp/lead/drums) gate in
  by intensity — mellow on the menu and the level reveal, full groove the instant
  you hit GO, with a triumphant cadence on a win.
- **Cinematic level-to-level transition** — starting a level (or hitting NEXT
  TRACK on the results screen) plays a themed skew-wipe reveal of the track name
  before the countdown. `NEXT TRACK` cycles you straight into the next circuit.

## Files

```
index.html            entry
css/style.css         HUD + screens
vendor/three.min.js   Three.js r128 (vendored)
js/utils.js           math helpers
js/audio.js           synthesized WebAudio engine/SFX
js/particles.js       pooled GPU points particle system
js/track.js           procedural circuit + spatial query API
js/input.js           keyboard + gamepad
js/items.js           item boxes, roulette, projectiles
js/kart.js            kart model + drift physics
js/ai.js              CPU driver
js/hud.js             DOM HUD, minimap, speedometer, screens
js/game.js            orchestrator / main loop
```

## Tests

Headless, no browser needed (mocks WebGL/canvas/DOM, runs the real game logic):

```bash
node test/smoke.js     # end-to-end: drives a full 3-lap race, asserts clean finish
node test/regress.js   # 43 checks locking in the physics/item/audio/input fixes
```

`test/harness.js` is the shared sandbox. `test/visual.html` auto-starts a
self-driving race for screenshot/visual verification.

## Tuning

Kart/character stats live in `CHARACTERS` and `CLASSES` at the top of
`js/game.js`. Physics constants are in the `Kart` constructor (`js/kart.js`).
Track layouts are the `DEFS` array in `js/track.js` (control points are
`[x, z, elevation]`).

## What you can do

You can play it, change it and share your version for free. Schools and charities can use it too.

- **Give credit.** Every copy you share must include LICENSE.md with its "Required Notice" line. Please also put "Based on Turbo Kart Racer by Jay Owen, owenarcade.com" on your title screen.
- **No commercial use.** You can't sell the game or your version of it, and you can't run it to make money.
- **Use your own name.** The license covers the game's files. The Turbo Kart Racer name and the Owen Arcade name and logo are not included, so give your version a new title.

The full terms are in [LICENSE.md](LICENSE.md) (PolyForm Noncommercial 1.0.0). Outside work is listed in [THIRD-PARTY.md](THIRD-PARTY.md). To ask about commercial use, contact Jay through [owenarcade.com](https://owenarcade.com).
