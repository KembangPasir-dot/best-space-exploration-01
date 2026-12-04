# Far Signal

[![Far Signal](https://make.fun/badge/best-space-exploration-game-20261204-1200.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200)
[![Rank](https://make.fun/badge/best-space-exploration-game-20261204-1200/KembangPasir-dot/best-space-exploration-01/rank.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200)
[![Reward](https://make.fun/badge/best-space-exploration-game-20261204-1200/KembangPasir-dot/best-space-exploration-01/reward.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200)

Entry for the make.fun bounty **"Make the best space exploration game"**
([competition page](https://make.fun/bounty/best-space-exploration-game-20261204-1200)).

## The game

A lone deep-space probe crosses a procedurally generated star cluster,
following a mysterious repeating signal from system to system. Scan
planets, read what you find in the ship log, manage fuel, energy and
hull, dodge asteroid fields, radiation storms, black holes and solar
flares — and reach the signal's source to learn what is calling.

- **Galaxy map**: seven systems linked by jump lanes. Every jump burns
  fuel; the signal meter (and its pulse) grows stronger toward the source.
- **System flight**: thrust and drift with WASD or arrow keys, gravity
  around the star, hazards that hurt.
- **Scanning**: hold E near a planet to scan it. Scans fill the codex,
  top up fuel or energy, and drop clues about the signal.
- **Ending**: scan the Veil Relay in the farthest system for the reveal.
  Lose the probe and you rebuild and retry from the same system.
- **Seeded**: every cluster is generated from a seed, shown on screen
  and enterable on the title screen, so a run can be shared and replayed.

## How to play

| Key | Action |
| --- | --- |
| WASD / arrows | Fly the probe (thrust) |
| E or Space (hold) | Scan a nearby planet or anomaly |
| M | Galaxy map / back to flight |
| Enter | Jump to the selected system (on the map) |
| Esc | Pause |
| R | Retry after losing the probe |
| Click | Select a system on the map; buttons for jump, sound, map |

Fuel runs the jumps — fuel caches (⛽) are marked on one planet per
system, so a run can never strand you. Energy runs thrust and scans
and regenerates. Hull is lost to asteroids, radiation, black holes
and solar flares.

## How to run

Open `game/index.html` straight from the files (file:// works, no
network, no build step), or serve it locally:

```sh
node serve.ts
# then open http://localhost:8080
```

Screenshots were staged with `?shot=title|map|system|ending&seed=7`
(see `shots.json`); every screenshot is a real render of the game.

## Files

- `main.ts` — the hand-in program: copies `game/` and `screenshots/`
  to `/output` and writes `dossier.json` (Node 22, standard library only).
- `game/` — the playable game: `index.html`, `style.css`, `src/`:
  `main.js` (bootstrap + loop), `game.js` (state, physics, scanning,
  jumps, win/lose), `world.js` (seeded galaxy), `render.js` (canvas
  drawing), `input.js` (keyboard + mouse), `hud.js` (DOM HUD),
  `audio.js` (synthesised Web Audio), `rng.js` (seeded random).
- `vendor/makefun-game.ts` — the kit's library, unchanged.
- `screenshots/` — 4 real renders of the game.
