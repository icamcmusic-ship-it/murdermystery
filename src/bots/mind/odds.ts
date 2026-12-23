import { ROLES, teamOf } from '../../engine/index.ts';
import type { PlayerId, PlayerView, Team } from '../../engine/index.ts';
import type { Beliefs } from './beliefs.ts';

/** How many of each team are alive. Public, because deaths reveal roles. */
export type Headcount = Record<Team, number>;

const TEAMS: readonly Team[] = ['town', 'mafia', 'killer', 'jester', 'loner'];

export function headcount(view: PlayerView): Headcount {
  const count: Headcount = { town: -view.spareCount, mafia: 0, killer: 0, jester: 0, loner: 0 };
  for (const r of view.roleList) count[ROLES[r].team]++;
  for (const p of view.players) if (!p.alive) count[teamOf(p.role!)]--;
  return count;
}

/** A rough model of a competent town: how often each thing happens in a day and night. */
const EXECUTION = 0.6;
/** Who gets executed, before allowing for how many of each are left. */
const EXECUTED = { threat: 0.7, town: 0.2, jester: 0.1, loner: 0.08 };
const MAFIA_KILL = 0.8;
const LONE_KILL = 0.7;

const memo = new Map<string, number>();

function settled(c: Headcount): number | null {
  if (c.town <= 0) return 0;
  if (c.mafia + c.killer <= 0) return 1;
  const total = TEAMS.reduce((sum, t) => sum + c[t], 0);
  if (c.mafia >= total - c.mafia) return 0;
  return c.killer > 0 && total <= 2 ? 0 : null;
}

const without = (c: Headcount, team: Team): Headcount => ({ ...c, [team]: c[team] - 1 });

/** The town's rough chance to win, with the day about to start. */
function atDawn(c: Headcount): number {
  const end = settled(c);
  if (end !== null) return end;
  const key = TEAMS.map((t) => c[t]).join();
  const cached = memo.get(key);
  if (cached !== undefined) return cached;

  const threats = c.mafia + c.killer;
  const chances: [Team, number][] = [
    ['mafia', (EXECUTED.threat * c.mafia) / threats],
    ['killer', (EXECUTED.threat * c.killer) / threats],
    ['town', EXECUTED.town],
    ['jester', c.jester > 0 ? EXECUTED.jester : 0],
    ['loner', c.loner > 0 ? EXECUTED.loner : 0],
  ];
  const all = chances.reduce((sum, [, p]) => sum + p, 0);
  let value = 0;
  for (const [team, p] of chances) {
    // The Jester being executed is a loss, so it adds nothing.
    if (p > 0 && team !== 'jester') value += ((EXECUTION * p) / all) * atDusk(without(c, team));
  }
  const { quiet, rest } = night(c);
  value += (1 - EXECUTION) * rest;
  // With no execution and no kill, the same day starts again.
  value /= 1 - (1 - EXECUTION) * quiet;
  memo.set(key, value);
  return value;
}

/** Plays out a night: the chance that nobody dies, and the value of everything else. */
function night(c: Headcount): { quiet: number; rest: number } {
  const mafiaKills = c.mafia > 0 ? MAFIA_KILL : 0;
  const loneKills = c.killer > 0 ? LONE_KILL : 0;
  const afterLone = (state: Headcount): number => {
    const prey = TEAMS.filter((t) => t !== 'killer' && state[t] > 0);
    const total = prey.reduce((sum, t) => sum + state[t], 0);
    return prey.reduce((sum, t) => sum + (state[t] / total) * atDawn(without(state, t)), 0);
  };
  let rest = (1 - mafiaKills) * loneKills * (loneKills > 0 ? afterLone(c) : 0);
  const prey = TEAMS.filter((t) => t !== 'mafia' && c[t] > 0);
  const total = prey.reduce((sum, t) => sum + c[t], 0);
  if (mafiaKills > 0) {
    for (const t of prey) {
      const left = without(c, t);
      const share = mafiaKills * (c[t] / total);
      const strikesBack = c.killer > 0 && settled(left) === null ? loneKills : 0;
      rest += share * (strikesBack > 0 ? strikesBack * afterLone(left) : 0);
      rest += share * (1 - strikesBack) * atDawn(left);
    }
  }
  return { quiet: (1 - mafiaKills) * (1 - loneKills), rest };
}

/** The town's rough chance to win, with the night about to start. */
export function atDusk(c: Headcount): number {
  const end = settled(c);
  if (end !== null) return end;
  const { quiet, rest } = night(c);
  return rest + quiet * atDawn(c);
}

/**
 * How much the town's chance to win changes if this player dies. Executing
 * the Jester loses the game; shooting them at night is safe.
 */
export function gainFromDeath(count: Headcount, beliefs: Beliefs, id: PlayerId, how: 'execution' | 'shot'): number {
  let value = 0;
  for (const team of TEAMS) {
    const chance = beliefs.team[team][id]!;
    if (chance === 0 || count[team] <= 0 || (team === 'jester' && how === 'execution')) continue;
    value += chance * atDusk(without(count, team));
  }
  return value - atDusk(count);
}
