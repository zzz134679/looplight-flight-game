# LOOPLIGHT 画圈收星 — Draw a Loop, Harvest the Stars: 6 Sorties × 3 Skies, Storm Clouds, Combo Loops, Lit-Runway Landings

[![make.fun bounty](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/zzz134679/looplight-flight-game/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/zzz134679/looplight-flight-game/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200)

An original flight game for the make.fun bounty
[Make the best flight game](https://make.fun/bounty/best-flight-game-20261220-1200).

## The idea: the ribbon is the net

Your aircraft trails a **glowing ribbon**. Fly a full circle so the ribbon
**closes on itself into a loop**, and every star inside the loop is
harvested at once. A bigger loop takes more; chained loops multiply the
harvest; a storm cloud through the ribbon **snaps it**, and a storm
through you costs hull. Harvested stars refill the fuel tank, so the
greedy line and the safe line are never the same line.

You open already flying in chase view over a dusk coast, first star ring
dead ahead, one hint on screen: draw a loop around the stars. A dashed
guide circle helps the first closure land inside ten seconds.

- **6 sorties × 3 skies** — Dusk Coast, Night Peaks, Dawn Towers; every
  sortie is a 90-second harvest flight with a star quota, a special goal
  (one huge loop, a combo chain, a clean storm run) and a **lit-runway
  landing** to finish: threshold stripes, edge lights, PAPI glidepath
  lights, touchdown ring, greaser-to-crash grading
- **Real flight decisions**: throttle discipline (Shift/Ctrl), brake for
  tight circles (Space), gusting wind on later sorties, fuel that only
  harvested stars refill, hull damage from storms and hard landings
- **Chase and cockpit cameras** (C), compass tape with heading, speed and
  altitude tapes, attitude ball, lit fuel/hull/throttle instruments
- Star clusters in rings, arcs, diamonds, twin rings and spirals; storm
  cells with rain and lightning; procedural coast, snow peaks and a dawn
  city with lit towers; synthesized WebAudio engine, wind, loop harp
  arpeggios that climb with your combo, thunder and touchdown chimes
- **12 trophies**, per-sortie star ratings, saved progress — keyboard,
  mouse and touch, **zero network requests**, plays offline from static
  files

## Controls

`←→↑↓` / `WASD` / drag to steer · `Shift`/`Ctrl` throttle · `Space`
brake · `C` camera · `M` mute · `R` restart · `Esc` mission board ·
`Enter` next sortie. Touch drag steers, on-screen buttons work the
throttle and brake.

## Play

Serve `game/` with any static server and open it in a desktop browser:

```sh
python3 -m http.server -d game 8132
# open http://localhost:8132/
```

## Layout

- `game/` — the playable game (`index.html` + `src/style.css` + ES
  modules: `data.js` the 3 skies, 6 sorties and 12 trophies; `world.js`
  flight-plane geometry, star clusters and loop maths; `render.js` the
  chase/cockpit view, terrain, ribbon, storm cells, runway and instrument
  HUD; `audio.js` synthesized engine, wind and effects; `game.js` flight
  model, loop closure and harvest, storms, landing and settlement)
- `screenshots/` — 4 real browser renders: the loop closing around a
  star ring at dusk, a combo chain among night-peak storm cells, a
  cockpit final approach to the lit runway, and the mission board
  (cover first)
- `main.ts` — Node 22 entry program: copies `game/` and `screenshots/`
  to `/output` and writes `dossier.json` via `vendor/makefun-game.ts`
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged
- `LICENSE` — MIT
