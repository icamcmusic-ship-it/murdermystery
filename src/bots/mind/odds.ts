import { ROLES } from '../../engine/index.ts';
import type { PlayerId, PlayerView, Side } from '../../engine/index.ts';
import type { Beliefs } from './beliefs.ts';

/** How many of each side are alive. Public, because deaths reveal roles. */
export type Headcount = Record<Side, number>;

export function headcount(view: PlayerView): Headcount {
  const count: Headcount = { town: 0, mafia: 0, neutral: 0 };
  for (const r of view.roleList) count[ROLES[r].side]++;
  for (const p of view.players) if (!p.alive) count[ROLES[p.role!].side]--;
  return count;
}

/** A rough model of a competent town: how often each thing happens in a day and night. */
const EXECUTION = 0.6;
const EXECUTED: Headcount = { town: 0.2, mafia: 0.7, neutral: 0.1 };
const KILL = 0.85;

const memo = new Map<string, number>();

/** The town's rough chance to win, with the day about to start. */
function atDawn(c: Headcount): number {
  if (c.mafia <= 0) return c.town > 0 ? 1 : 0;
  if (c.mafia >= c.town + c.neutral) return 0;
  const key = `${c.town},${c.mafia},${c.neutral}`;
  const cached = memo.get(key);
  if (cached !== undefined) return cached;

  // The jester being executed is a loss, so it adds nothing to the sum.
  const neutral = c.neutral > 0 ? EXECUTED.neutral : 0;
  const share = EXECUTION / (EXECUTED.town + EXECUTED.mafia + neutral);
  const changes =
    share * EXECUTED.mafia * atDusk({ ...c, mafia: c.mafia - 1 }) +
    share * EXECUTED.town * atDusk({ ...c, town: c.town - 1 }) +
    (1 - EXECUTION) * KILL * afterKill(c);
  // With no execution and no kill, the same day starts again.
  const value = changes / (1 - (1 - EXECUTION) * (1 - KILL));
  memo.set(key, value);
  return value;
}

function afterKill(c: Headcount): number {
  const targets = c.town + c.neutral;
  const town = c.town > 0 ? (c.town / targets) * atDawn({ ...c, town: c.town - 1 }) : 0;
  return town + (c.neutral > 0 ? (c.neutral / targets) * atDawn({ ...c, neutral: c.neutral - 1 }) : 0);
}

/** The town's rough chance to win, with the night about to start. */
export function atDusk(c: Headcount): number {
  if (c.mafia <= 0) return c.town > 0 ? 1 : 0;
  if (c.mafia >= c.town + c.neutral) return 0;
  return KILL * afterKill(c) + (1 - KILL) * atDawn(c);
}

/**
 * How much the town's chance to win changes if this player dies. Executing
 * the Jester loses the game; shooting them at night is safe.
 */
export function gainFromDeath(count: Headcount, beliefs: Beliefs, id: PlayerId, how: 'execution' | 'shot'): number {
  const without = (side: Side) => (count[side] > 0 ? atDusk({ ...count, [side]: count[side] - 1 }) : 0);
  const jester = how === 'execution' ? 0 : without('neutral');
  return (
    beliefs.mafia[id]! * without('mafia') + beliefs.town[id]! * without('town') + beliefs.jester[id]! * jester - atDusk(count)
  );
}
