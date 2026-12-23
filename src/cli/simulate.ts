import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { createBots } from '../bots/index.ts';
import type { BotKind } from '../bots/index.ts';
import { ROLES, createGame, runGame } from '../engine/index.ts';
import type { Side, Winner } from '../engine/index.ts';

interface Job {
  firstSeed: number;
  games: number;
  town: BotKind;
  evil: BotKind;
  firstKillNight: number;
}

const BUCKETS = 10;

function emptyStats() {
  return {
    wins: { town: 0, mafia: 0, jester: 0, draw: 0 } as Record<Winner, number>,
    executed: { town: 0, mafia: 0, neutral: 0 } as Record<Side, number>,
    shot: { town: 0, mafia: 0, neutral: 0 } as Record<Side, number>,
    days: 0,
    /** Per tenth of "chance they are Mafia": how often it was said, the sum of it, and how often it was true. */
    guesses: Array.from({ length: BUCKETS }, () => ({ count: 0, said: 0, right: 0 })),
  };
}
type Stats = ReturnType<typeof emptyStats>;

function play({ firstSeed, games, town, evil, firstKillNight }: Job): Stats {
  const stats = emptyStats();
  for (let seed = firstSeed; seed < firstSeed + games; seed++) {
    const state = createGame({ seed, config: { firstKillNight } });
    const bots = createBots(seed, state.players.length, {
      town,
      evil,
      onThought(t) {
        if (t.about !== 'judge' || ROLES[state.players[t.player]!.role].side !== 'town') return;
        for (const p of state.players) {
          if (!p.alive || p.id === t.player) continue;
          const chance = t.mafia[p.id]!;
          const bucket = stats.guesses[Math.min(Math.floor(chance * BUCKETS), BUCKETS - 1)]!;
          bucket.count++;
          bucket.said += chance;
          if (ROLES[p.role].side === 'mafia') bucket.right++;
        }
      },
    });
    stats.wins[runGame(state, bots)]++;
    stats.days += state.day;
    for (const { event } of state.log) {
      if (event.type !== 'death') continue;
      const { side } = ROLES[event.role];
      if (event.causes.includes('execution')) stats.executed[side]++;
      if (event.causes.includes('vigilante')) stats.shot[side]++;
    }
  }
  return stats;
}

function add(a: Stats, b: Stats): Stats {
  const sum = <K extends string>(x: Record<K, number>, y: Record<K, number>) => {
    for (const k in x) x[k] += y[k];
  };
  sum(a.wins, b.wins);
  sum(a.executed, b.executed);
  sum(a.shot, b.shot);
  a.days += b.days;
  a.guesses.forEach((g, i) => sum(g, b.guesses[i]!));
  return a;
}

function runInWorker(job: Job): Promise<Stats> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: job });
    worker.once('message', resolve);
    worker.once('error', reject);
  });
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      games: { type: 'string', default: '1000' },
      seed: { type: 'string', default: '1' },
      town: { type: 'string', default: 'smart' },
      evil: { type: 'string', default: 'smart' },
      peaceful: { type: 'boolean', default: false },
    },
  });
  const games = Number(values.games);
  const firstSeed = Number(values.seed);
  const { town, evil } = values;
  const isKind = (x: string): x is BotKind => x === 'smart' || x === 'random';
  if (!Number.isInteger(games) || games < 1 || !Number.isInteger(firstSeed) || firstSeed < 0 || !isKind(town) || !isKind(evil)) {
    console.error('Usage: npm run simulate -- [--games <count>] [--seed <first seed>] [--town smart|random] [--evil smart|random] [--peaceful]');
    process.exit(1);
  }

  const started = performance.now();
  // Games are independent and seeded, so the split does not affect the result.
  const workers = Math.min(availableParallelism(), Math.ceil(games / 50));
  const jobs = Array.from({ length: workers }, (_, i): Job => {
    const from = Math.floor((games * i) / workers);
    return { firstSeed: firstSeed + from, games: Math.floor((games * (i + 1)) / workers) - from, town, evil, firstKillNight: values.peaceful ? 2 : 1 };
  });
  const stats = (await Promise.all(jobs.map(runInWorker))).reduce(add, emptyStats());

  const percent = (part: number, whole: number) => `${((100 * part) / Math.max(whole, 1)).toFixed(1).padStart(5)}%`;
  const sides = (r: Record<Side, number>) => {
    const total = r.town + r.mafia + r.neutral;
    return `${(total / games).toFixed(2)} per game: Mafia ${percent(r.mafia, total)}, Town ${percent(r.town, total)}, Jester ${percent(r.neutral, total)}`;
  };
  console.log(`${games} games, ${town} town against ${evil} evil${values.peaceful ? ', peaceful first night' : ''}, in ${((performance.now() - started) / 1000).toFixed(1)}s`);
  for (const [winner, count] of Object.entries(stats.wins)) console.log(`  ${winner.padEnd(7)} ${percent(count, games)}`);
  console.log(`  average length ${(stats.days / games).toFixed(1)} days`);
  console.log(`  executions ${sides(stats.executed)}`);
  console.log(`  shootings  ${sides(stats.shot)}`);
  if (town === 'smart') {
    console.log('\nWhen a bot says "X% likely to be Mafia", how often is it right?');
    for (const g of stats.guesses) {
      if (g.count > 0) console.log(`  says ${percent(g.said, g.count)}  true ${percent(g.right, g.count)}  (${g.count} guesses)`);
    }
  }
}

if (isMainThread) await main();
else parentPort!.postMessage(play(workerData as Job));
