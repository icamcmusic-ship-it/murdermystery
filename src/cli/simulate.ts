import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { createBots } from '../bots/index.ts';
import type { BotKind } from '../bots/index.ts';
import { MAX_PLAYERS, MIN_PLAYERS, ROLES, createGame, mixedTable, runGame, victors } from '../engine/index.ts';
import type { Role, Side, Winner } from '../engine/index.ts';

interface Job {
  firstSeed: number;
  games: number;
  town: BotKind;
  evil: BotKind;
  firstKillNight: number;
  /** Seats at a table with a freshly drawn cast, or null for the classic ten. */
  players: number | null;
}

const BUCKETS = 10;

function emptyStats() {
  return {
    wins: { town: 0, mafia: 0, killer: 0, jester: 0, draw: 0 } as Record<Winner, number>,
    executed: { town: 0, mafia: 0, neutral: 0 } as Record<Side, number>,
    shot: { town: 0, mafia: 0, neutral: 0 } as Record<Side, number>,
    days: 0,
    lines: 0,
    /** By role: how often it was in play, and how often it got what it wanted. */
    roles: {} as Partial<Record<Role, { played: number; won: number }>>,
    /** Per tenth of "chance they are Mafia": how often it was said, the sum of it, and how often it was true. */
    guesses: Array.from({ length: BUCKETS }, () => ({ count: 0, said: 0, right: 0 })),
  };
}
type Stats = ReturnType<typeof emptyStats>;

function play({ firstSeed, games, town, evil, firstKillNight, players }: Job): Stats {
  const stats = emptyStats();
  for (let seed = firstSeed; seed < firstSeed + games; seed++) {
    const state = createGame({ seed, config: { firstKillNight, ...(players === null ? {} : mixedTable(players, seed)) } });
    const bots = createBots(seed, state.players.length, {
      town,
      evil,
      onThought(t) {
        if (t.about !== 'judge' || ROLES[state.players[t.player]!.role].side !== 'town') return;
        for (const p of state.players) {
          if (!p.alive || p.id === t.player) continue;
          const chance = t.team.mafia[p.id]!;
          const bucket = stats.guesses[Math.min(Math.floor(chance * BUCKETS), BUCKETS - 1)]!;
          bucket.count++;
          bucket.said += chance;
          if (ROLES[p.role].side === 'mafia') bucket.right++;
        }
      },
    });
    stats.wins[runGame(state, bots)]++;
    stats.days += state.day;
    const happy = new Set(victors(state));
    for (const p of state.players) {
      const record = (stats.roles[p.role] ??= { played: 0, won: 0 });
      record.played++;
      if (happy.has(p.id)) record.won++;
    }
    for (const { event } of state.log) {
      if (event.type === 'said') stats.lines++;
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
  a.lines += b.lines;
  for (const [role, r] of Object.entries(b.roles)) sum((a.roles[role as Role] ??= { played: 0, won: 0 }), r);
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
      players: { type: 'string' },
      roles: { type: 'boolean', default: false },
      peaceful: { type: 'boolean', default: false },
    },
  });
  const games = Number(values.games);
  const firstSeed = Number(values.seed);
  const { town, evil } = values;
  const players = values.players === undefined ? null : Number(values.players);
  const badTable = players !== null && !(Number.isInteger(players) && players >= MIN_PLAYERS && players <= MAX_PLAYERS);
  const isKind = (x: string): x is BotKind => x === 'smart' || x === 'random';
  if (!Number.isInteger(games) || games < 1 || !Number.isInteger(firstSeed) || firstSeed < 0 || badTable || !isKind(town) || !isKind(evil)) {
    console.error('Usage: npm run simulate -- [--games <count>] [--seed <first seed>] [--town smart|random] [--evil smart|random] [--players 7-15] [--roles] [--peaceful]');
    process.exit(1);
  }

  const started = performance.now();
  // Games are independent and seeded, so the split does not affect the result.
  const workers = Math.min(availableParallelism(), Math.ceil(games / 10));
  const jobs = Array.from({ length: workers }, (_, i): Job => {
    const from = Math.floor((games * i) / workers);
    return { firstSeed: firstSeed + from, games: Math.floor((games * (i + 1)) / workers) - from, town, evil, players, firstKillNight: values.peaceful ? 2 : 1 };
  });
  const stats = (await Promise.all(jobs.map(runInWorker))).reduce(add, emptyStats());

  const percent = (part: number, whole: number) => `${((100 * part) / Math.max(whole, 1)).toFixed(1).padStart(5)}%`;
  const sides = (r: Record<Side, number>) => {
    const total = r.town + r.mafia + r.neutral;
    return `${(total / games).toFixed(2)} per game: Mafia ${percent(r.mafia, total)}, Town ${percent(r.town, total)}, Neutral ${percent(r.neutral, total)}`;
  };
  console.log(`${games} games of ${players === null ? 'the classic ten' : `${players} players`}, ${town} town against ${evil} evil${values.peaceful ? ', peaceful first night' : ''}, in ${((performance.now() - started) / 1000).toFixed(1)}s`);
  for (const [winner, count] of Object.entries(stats.wins)) console.log(`  ${winner.padEnd(7)} ${percent(count, games)}`);
  console.log(`  average length ${(stats.days / games).toFixed(1)} days, ${(stats.lines / Math.max(stats.days, 1)).toFixed(0)} lines said per day`);
  console.log(`  executions ${sides(stats.executed)}`);
  console.log(`  shootings  ${sides(stats.shot)}`);
  if (values.roles) {
    console.log('\nHow often each role got what it wanted:');
    const rows = Object.entries(stats.roles).sort(([, a], [, b]) => b.won / b.played - a.won / a.played);
    for (const [role, r] of rows) console.log(`  ${role.padEnd(14)} ${percent(r.won, r.played)}  (${r.played} games)`);
  }
  if (town === 'smart') {
    console.log('\nWhen a bot says "X% likely to be Mafia", how often is it right?');
    for (const g of stats.guesses) {
      if (g.count > 0) console.log(`  says ${percent(g.said, g.count)}  true ${percent(g.right, g.count)}  (${g.count} guesses)`);
    }
  }
}

if (isMainThread) await main();
else parentPort!.postMessage(play(workerData as Job));
