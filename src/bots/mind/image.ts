import type { GameEvent, PlayerId, PlayerView, Statement } from '../../engine/index.ts';
import { gainFromDeath, headcount } from './odds.ts';
import { assess } from './situation.ts';
import type { Situation } from './situation.ts';

const PRIVATE: ReadonlySet<GameEvent['type']> = new Set([
  'yourRole', 'mafiaTeam', 'result', 'mafiaAction', 'wasBlocked', 'wasSaved',
]);

/** A seat number that belongs to nobody. */
const NOBODY = -1;

/**
 * How things look to someone who knows only what the whole town knows. With
 * `lines`, how they would look if I said those next. It uses nothing but my own
 * view, so imagining is not cheating.
 */
export function publicEye(view: PlayerView, lines: readonly Statement[] = []): Situation {
  return assess({
    ...view,
    me: NOBODY,
    players: view.players.map((p) => ({ ...p, role: p.alive ? null : p.role })),
    events: [
      ...view.events.filter((e) => !PRIVATE.has(e.type)),
      ...lines.map((statement): GameEvent => ({ type: 'said', day: view.day, player: view.me, statement, during: 'discussion' })),
    ],
  });
}

/** How much the town would think it gains by executing a player. High means trouble for them. */
export function heatOn(eye: Situation, id: PlayerId): number {
  return gainFromDeath(headcount(eye.view), eye.beliefs, id, 'execution');
}
