import { isMafia } from './night.ts';
import type { Role } from './roles.ts';
import type { GameEvent, GameState, Phase, PlayerId, Statement } from './types.ts';

/**
 * Everything one player may legitimately know, and the only thing a bot is
 * given. It never holds the seed, other players' hidden roles, or the fact
 * that another player has already submitted a secret choice.
 */
export interface PlayerView {
  me: PlayerId;
  myRole: Role;
  /** `role` is null until it is known to this player. */
  players: { id: PlayerId; name: string; alive: boolean; role: Role | null }[];
  roleList: Role[];
  firstKillNight: number;
  day: number;
  phase: Phase['kind'];
  /** Discussion rounds still to come today, or null outside discussion. 0 means this is the last one. */
  roundsLeft: number | null;
  accused: PlayerId | null;
  /** Nomination votes cast so far in the current ballot. */
  votes: Record<PlayerId, PlayerId | null>;
  acquittedToday: PlayerId[];
  bullets: number;
  selfHeals: number;
  will: Statement[];
  events: GameEvent[];
}

export function viewFor(state: GameState, id: PlayerId): PlayerView {
  const me = state.players[id];
  if (!me) throw new Error(`No such player: ${id}`);
  const { phase } = state;
  return {
    me: id,
    myRole: me.role,
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      alive: p.alive,
      role: !p.alive || p.id === id || (isMafia(me) && isMafia(p)) ? p.role : null,
    })),
    roleList: [...state.config.roles],
    firstKillNight: state.config.firstKillNight,
    day: state.day,
    phase: phase.kind,
    roundsLeft: phase.kind === 'discussion' ? state.config.discussionRounds - phase.round : null,
    accused: phase.kind === 'defense' || phase.kind === 'judgement' ? phase.accused : null,
    votes: phase.kind === 'nomination' ? { ...phase.votes } : {},
    acquittedToday: [...state.acquittedToday],
    bullets: me.bullets,
    selfHeals: me.selfHeals,
    will: structuredClone(me.will),
    events: state.log.filter((e) => e.to === 'all' || e.to.includes(id)).map((e) => e.event),
  };
}
