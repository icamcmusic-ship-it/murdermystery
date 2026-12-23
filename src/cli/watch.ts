import { parseArgs, styleText } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { createBots } from '../bots/index.ts';
import type { Thought } from '../bots/thinking.ts';
import { MAX_PLAYERS, MIN_PLAYERS, createGame, mixedTable, runGame } from '../engine/index.ts';
import type { GameEvent, LoggedEvent } from '../engine/index.ts';
import { describeEvent } from '../text/describe.ts';

const USAGE = `Watch an all-bot game.

  npm run watch -- [options]

  --seed <n>      Replay a particular game (default: random)
  --public        Show only what the whole town sees
  --as <name>     Show only what one player sees
  --thoughts      Show what the bots are thinking (with --as, only that bot)
  --town <kind>   smart or random (default: smart)
  --players <n>   deal a mixed cast to 7-15 players (default: the classic ten)
  --evil <kind>   smart or random, for the Mafia and the Jester (default: smart)
  --delay <ms>    Pause between lines (default: 0)`;

function fail(message: string): never {
  console.error(`${message}\n\n${USAGE}`);
  process.exit(1);
}

function wholeNumber(flag: string, text: string): number {
  if (!/^\d{1,10}$/.test(text) || Number(text) > 0xffffffff) fail(`--${flag} needs a whole number from 0 to 4294967295`);
  return Number(text);
}

function readArgs() {
  try {
    return parseArgs({
      options: {
        seed: { type: 'string' },
        public: { type: 'boolean', default: false },
        as: { type: 'string' },
        thoughts: { type: 'boolean', default: false },
        town: { type: 'string', default: 'smart' },
        evil: { type: 'string', default: 'smart' },
        players: { type: 'string' },
        delay: { type: 'string', default: '0' },
        help: { type: 'boolean', default: false },
      },
    }).values;
  } catch (error) {
    return fail((error as Error).message);
  }
}

const args = readArgs();
if (args.help) {
  console.log(USAGE);
  process.exit(0);
}
if (args.public && args.as !== undefined) fail('Use either --public or --as, not both');
if (args.town !== 'smart' && args.town !== 'random') fail('--town must be smart or random');
if (args.evil !== 'smart' && args.evil !== 'random') fail('--evil must be smart or random');
const seed = args.seed === undefined ? Math.floor(Math.random() * 2 ** 32) : wholeNumber('seed', args.seed);
const delay = wholeNumber('delay', args.delay);

const players = args.players === undefined ? null : wholeNumber('players', args.players);
if (players !== null && (players < MIN_PLAYERS || players > MAX_PLAYERS)) fail(`--players must be from ${MIN_PLAYERS} to ${MAX_PLAYERS}`);
const state = createGame({ seed, config: players === null ? {} : mixedTable(players, seed) });
const names = state.players.map((p) => p.name);
const viewer = args.as === undefined ? null : names.findIndex((n) => n.toLowerCase() === args.as!.toLowerCase());
if (viewer === -1) fail(`No player called "${args.as}". Players: ${names.join(', ')}`);
const thoughts = new Map<number, Thought[]>();
runGame(state, createBots(seed, names.length, {
  town: args.town,
  evil: args.evil,
  onThought(t) {
    // File each thought just before the event it led to.
    const at = state.log.length;
    thoughts.set(at, [...(thoughts.get(at) ?? []), t]);
  },
}));

function visible({ to }: LoggedEvent): boolean {
  if (to === 'all') return true;
  if (args.public) return false;
  return viewer === null || to.includes(viewer);
}

function print(e: GameEvent, secret: boolean): void {
  const lines = describeEvent(e, names);
  if (e.type === 'nightStart' || e.type === 'dayStart') {
    console.log(styleText(['bold', e.type === 'dayStart' ? 'yellow' : 'blue'], `\n=== ${lines[0]} ===`));
  } else if (secret) {
    for (const line of lines) console.log(styleText('dim', `  [secret] ${line}`));
  } else if (e.type === 'death' || e.type === 'trial') {
    console.log();
    for (const line of lines) console.log(styleText(e.type === 'death' ? 'red' : 'magenta', line));
  } else if (e.type === 'voteStart') {
    console.log(styleText('bold', `\n${lines[0]}`));
  } else if (e.type === 'gameOver') {
    console.log(styleText(['bold', 'green'], `\n${lines[0]}`));
  } else {
    for (const line of lines) console.log(line);
  }
}

function printThoughts(at: number): void {
  if (!args.thoughts) return;
  for (const t of thoughts.get(at) ?? []) {
    if (viewer !== null && t.player !== viewer) continue;
    console.log(styleText('cyan', `    (${names[t.player]} thinks: ${t.why})`));
  }
}

for (const [i, entry] of state.log.entries()) {
  printThoughts(i);
  if (!visible(entry)) continue;
  print(entry.event, entry.to !== 'all');
  if (delay > 0) await sleep(delay);
}

console.log('\nWho was who:');
for (const p of state.players) console.log(`  ${p.name.padEnd(6)} ${p.role.padEnd(13)} ${p.alive ? 'survived' : 'died'}`);
console.log(`\nWatch this game again: npm run watch -- --seed ${seed}${players === null ? '' : ` --players ${players}`}`);
