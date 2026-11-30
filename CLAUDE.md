# Tradewind Ledger

An original pirate game for the make.fun "best pirate game" contest: 2D top-down sailing, trading and naval combat on a charted sea. Canvas 1280x720, vanilla JS (ES modules) in `game/src/`.

## Hard rules
- Static files under `game/`, no build step, no network loads. Do not edit `vendor/makefun-game.ts`, `main.ts`, `serve.ts` or `game/src/random.js`.
- Keep the starter's harness contract: `?shot=start|play|end&seed=N` stages a scene deterministically and sets `window.__shotReady` after two renders; seeded RNG (`random.js`); fixed 1/60 step; `shots.json` lists `1-start.jpg`, `2-play.jpg`, `3-end.jpg`.
- Source shown to the judge is capped at 160 KiB: keep code lean.

## Design policy
- Sail with the wind: wind direction and strength drift over time; sail angle against wind sets speed; cargo weight slows the ship. Cargo vs speed vs guns is the core trade-off.
- A chart worth exploring in several directions: islands, shallows, several ports, a treasure island.
- Ports have their own prices; buy low, sell high.
- Enemy ships (black sails) approach, fire and flee. Cannon fire draws a parabolic arc on the water and a splash.
- Silhouettes: player white sail, enemy black sail, merchant striped sail.
- A crew/cargo panel (crew, hold, gold, hull) is always visible on the right.
- Look: parchment chart, deep blue sea, compass rose, chart grid.
- Flow: title -> sailing -> port/combat -> return and score. Win by reaching the gold goal; lose if sunk.

## Screenshots must show, across the three
A ship under sail on a charted sea; the crew/cargo panel; an enemy sail on the horizon; a cannon arc on the water.
- start: title over the chart, player under full sail, panel visible.
- play: mid-battle, enemy near the horizon edge, cannon arc on the water.
- end: return with treasure / score screen (or port trading screen).

## Judging priorities
1. Screenshots show the 4 elements above, readable when shrunk.
2. Depth: wind / cargo / guns trade-offs and an explorable sea.
3. Feel: responsive helm, weighty cannon.
4. Look: chart palette, distinct silhouettes.
5. Structure: one file, one job; names that say what they do.

## Decisions later sessions must respect
- The chart is fixed, not seeded: `PORTS`, `ISLANDS`, `SHOALS`, `TREASURE_ISLAND` in config.js (all inside the 3600x2400 `CHART`, clear of `edgeMargin`). The seed only drives wind gusts, enemy spawns and AI jitter.
- Screen = sea view 980 wide (`VIEW`) + panel 300 (`PANEL`) = 1280. The camera centres the player in the sea view.
- Angles: radians, 0 = east, clockwise on screen. Wind angle = direction it blows toward.
- Win (docked at the `home` port): deliver the chest (`GOAL.treasureGold`) or hold `GOAL.winGold`. Lose if hull reaches 0.
- Port prices are the table `TRADE.priceByPort` (multiplier of `basePrice`); trade.js adds only the dynamic part (`sellImpact`, `buyImpact`, `recoverPerSecond`).
- Ball flight: time = distance / `COMBAT.shotSpeed`, clamped to `flightMin..flightMax`; the arc's height is `arcHeight` at mid-flight. Render derives arcs from ball state; no extra storage.
- Shot scenes read `SHOT` in config.js (offsets from the player; `balls[].progress` freezes an arc mid-flight). shots.js builds them by placing real world objects, never by drawing fakes.
- Values that depend on code (formulas, AI state machines) live in the file that uses them; config.js holds only numbers, lists and colours.

## File plan
- `config.js` palette and all tuning constants
- `world.js` chart, wind, ships, cargo, cannonballs, `step()` returning event flags
- `terrain.js` shoal lookup, clear-water test, land push-out and chart-edge clamp
- `geom.js` shared `clamp` and `distance` helpers (imports nothing)
- `combat.js` cannon and enemy AI; `trade.js` port prices and buy/sell
- `render.js` canvas, camera and draw order (public entry); it calls the view modules below
- `canvas-pen.js` shared canvas primitives (text, label, disc, bar, box, dim)
- `chart-view.js` sea, grid, shoals, islands, ports, wind streaks, compass rose
- `ship-view.js` ship silhouettes, wakes, cannon arc, balls and splashes
- `hud-view.js` crew/cargo panel, minimap, floating numbers
- `scene-view.js` title, port market, pause and score screens
- `input.js` rudder left/right, sail trim up/down, fire Space, Enter confirm, P pause
- `main.js` loop, state transitions, shot staging entry; `shots.js` staged scenes
