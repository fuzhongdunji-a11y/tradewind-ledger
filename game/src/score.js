// The score screen's numbers: how a finished voyage (victory or sunk) turns into score rows.
// Pure arithmetic on the world's state, shared by the live game (main.js) and the staged
// end-screen shot (shots.js) so both show the same breakdown.
import { GOAL, PORTS } from './config.js';
import { portPrices } from './trade.js';

const HOME_PORT = PORTS.find((port) => port.home);

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** Gold the hold's goods would fetch at the home port. */
function cargoValue(world) {
  let value = 0;
  for (const row of portPrices(world, HOME_PORT.id)) value += row.sell * row.held;
  return value;
}

/**
 * result: 'victory' | 'sunk'; via: 'chest' | 'gold' | null (as returned by world.js checkWin).
 * Returns { result, via, rows: [[label, text], ...], score } for render.js's `ui.over`
 * (the caller adds `best` and `newBest`). A sunk ship keeps only its gold: the hold went down with it.
 */
export function buildOver(world, result, via) {
  const won = result === 'victory';
  const gold = Math.floor(world.player.gold);
  const rows = [['Gold', `${gold}`]];
  let score = gold * GOAL.scorePerGold;
  if (won) {
    const cargo = cargoValue(world);
    rows.push(['Cargo value', `${cargo}`]);
    score += cargo * GOAL.scorePerGold;
    if (world.player.chest) {
      const treasure = GOAL.treasureGold * GOAL.scorePerGold + GOAL.scorePerChestBonus;
      rows.push(['Treasure chest', `${treasure}`]);
      score += treasure;
    }
    const bonus = Math.max(0, Math.round((GOAL.parSeconds - world.time) * GOAL.scorePerSecondUnderPar));
    rows.push([`Speed bonus (${clock(world.time)})`, `${bonus}`]);
    score += bonus;
  } else {
    rows.push(['Voyage lasted', clock(world.time)]);
  }
  return { result, via, rows, score: Math.round(score) };
}
