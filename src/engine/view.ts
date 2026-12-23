import { isMafia } from './outcome.ts';
import { publicRoles } from './game.ts';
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
  /** Roles that may be in play. `spareCount` of the town roles here belong to nobody. */
  roleList: Role[];
  spareCount: number;
  /** Which roles are spare, if I know: only the Mafia are told. */
  spares: Role[];
  firstKillNight: number;
  day: number;
  phase: Phase['kind'];
  /** Discussion rounds still to come today, or null outside discussion. 0 means this is the last one. */
  roundsLeft: number | null;
  accused: PlayerId | null;
  /** Nomination votes cast so far in the current ballot. */
  votes: Record<PlayerId, PlayerId | null>;
  acquittedToday: PlayerId[];
  /** Uses left of my ability, or null if it is unlimited. */
  charges: number | null;
  selfHeal: boolean;
  /** My target as the Executioner, or my ward as the Guardian. */
  mark: PlayerId | null;
  /** Houses I have doused, as the Arsonist. */
  doused: PlayerId[];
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
      role: !p.alive || p.revealed || p.id === id || (isMafia(me) && isMafia(p)) ? p.role : null,
    })),
    roleList: publicRoles(state.config),
    spareCount: state.config.spares.length,
    spares: isMafia(me) ? [...state.config.spares] : [],
    firstKillNight: state.config.firstKillNight,
    day: state.day,
    phase: phase.kind,
    roundsLeft: phase.kind === 'discussion' ? state.config.discussionRounds - phase.round : null,
    accused: phase.kind === 'defense' || phase.kind === 'judgement' ? phase.accused : null,
    votes: phase.kind === 'nomination' ? { ...phase.votes } : {},
    acquittedToday: [...state.acquittedToday],
    charges: me.charges,
    selfHeal: me.selfHeal,
    mark: me.mark,
    doused: me.role === 'Arsonist' ? state.players.filter((p) => p.alive && p.doused).map((p) => p.id) : [],
    will: structuredClone(me.will),
    events: state.log.filter((e) => e.to === 'all' || e.to.includes(id)).map((e) => e.event),
  };
}
