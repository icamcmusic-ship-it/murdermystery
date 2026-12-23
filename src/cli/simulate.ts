import { parseArgs } from 'node:util';
import { createRandomBot } from '../bots/random.ts';
import { createGame, runGame } from '../engine/index.ts';
import type { Winner } from '../engine/index.ts';

const { values } = parseArgs({
  options: { games: { type: 'string', default: '1000' }, seed: { type: 'string', default: '1' } },
});
const games = Number(values.games);
const firstSeed = Number(values.seed);
if (!Number.isInteger(games) || games < 1 || !Number.isInteger(firstSeed) || firstSeed < 0) {
  console.error('Usage: npm run simulate -- [--games <count>] [--seed <first seed>]');
  process.exit(1);
}

const wins: Record<Winner, number> = { town: 0, mafia: 0, jester: 0, draw: 0 };
let days = 0;
let trials = 0;
const started = performance.now();
for (let seed = firstSeed; seed < firstSeed + games; seed++) {
  const state = createGame({ seed });
  wins[runGame(state, state.players.map((p) => createRandomBot(seed, p.id)))]++;
  days += state.day;
  trials += state.log.filter((e) => e.event.type === 'trial').length;
}
const seconds = (performance.now() - started) / 1000;

console.log(`${games} games of random bots in ${seconds.toFixed(1)}s`);
for (const [winner, count] of Object.entries(wins)) {
  console.log(`  ${winner.padEnd(7)} ${((100 * count) / games).toFixed(1).padStart(5)}%`);
}
console.log(`  average length ${(days / games).toFixed(1)} days, ${(trials / games).toFixed(1)} trials`);
