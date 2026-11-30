# Tradewind Ledger

An original 2D top-down pirate game of sailing, trading and naval combat on a charted sea, built for the make.fun bounty "best-pirate-game-20261130-1000".

[![bounty](https://make.fun/badge/best-pirate-game-20261130-1000.svg)](https://make.fun/bounty/best-pirate-game-20261130-1000)
[![rank](https://make.fun/badge/best-pirate-game-20261130-1000/fuzhongdunji-a11y/tradewind-ledger/rank.svg)](https://make.fun/bounty/best-pirate-game-20261130-1000)
[![reward](https://make.fun/badge/best-pirate-game-20261130-1000/fuzhongdunji-a11y/tradewind-ledger/reward.svg)](https://make.fun/bounty/best-pirate-game-20261130-1000)

## The game

Sail by the wind: it shifts and gusts, and pointing too high stalls you. Every ton of cargo slows you, and guns cost hold space, so you always trade cargo against speed against firepower. Trade rum, spice, silk and iron between five ports, fight black-sailed pirates for loot, then dig up the treasure chest or amass 2500 gold. Get home with it to win. If your hull hits zero, you lose.

## Play

Static files, no build step. Serve the repo root with any static HTTP server (or run `serve.ts`) and open `game/index.html` in desktop Chrome.

- **At sea:** Left/Right rudder, Up/Down trim sail, Space fire, Enter confirm / open market at a port, P pause. (A/D and W/S work as the arrow keys.)
- **In port:** Up/Down choose, Left sell / Right buy, Enter use a service, Esc leave.

## Screenshots

![Title: full sail on the chart, crew/cargo panel on the right](screenshots/1-start.jpg)
*Start: the title over the charted sea, the player under full sail, the crew/cargo panel on the right.*

![Battle: enemy sail near the horizon, cannon arc over the water](screenshots/2-play.jpg)
*Play: mid-battle, a cannon arc across the water between the white sail and a black-sailed pirate.*

![Port: the Lantern Quay market](screenshots/3-end.jpg)
*End: docked at Lantern Quay, with its market, shipwright services and prices.*

## Source

Everything is in `game/src/`:

- `config.js`: palette and all tuning constants, plus the fixed chart data.
- `world.js`: chart, wind, ships, cargo and cannonballs; `step()` returns event flags.
- `terrain.js`: shoal lookup, clear-water test, land push-out and chart-edge clamp.
- `geom.js`: shared `clamp` and `distance` helpers (imports nothing).
- `combat.js`: cannon fire and enemy AI.
- `trade.js`: port prices and buy/sell.
- `render.js`: chart, ship silhouettes, side panel and cannon arcs.
- `input.js`: keyboard handling for helm, sail, fire and menus.
- `shots.js`: staged scenes for the screenshot harness, built from real world objects.
- `score.js`: the score-screen rows for a finished voyage (win or sunk).
- `main.js`: game loop, state transitions and shot staging entry.
- `random.js`: seeded RNG.

`vendor/makefun-game.ts` is the kit's harness library, unchanged.

## License

MIT (see [LICENSE](LICENSE)).
