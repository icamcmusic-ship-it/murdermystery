import type { Ability, DeathCause, Role, Winner } from '../engine/index.ts';
import type { TableState } from './table.ts';

/** Text that only the browser version uses. Statements come from `text/describe.ts`. */
export const NIGHT: Record<Ability, { prompt: string; verb: string }> = {
  check: { prompt: 'Whose home will you search tonight?', verb: 'Check' },
  investigate: { prompt: 'Who will you investigate tonight?', verb: 'Investigate' },
  watch: { prompt: 'Whose door will you watch tonight?', verb: 'Watch' },
  protect: { prompt: 'Who will you protect tonight?', verb: 'Protect' },
  block: { prompt: 'Who will you keep busy tonight?', verb: 'Block' },
  shoot: { prompt: 'Will you shoot someone tonight?', verb: 'Shoot' },
  kill: { prompt: 'Who should the Mafia kill tonight?', verb: 'Attack' },
  frame: { prompt: 'Who will you frame tonight?', verb: 'Frame' },
};

export const CAUSE: Record<DeathCause, string> = {
  mafia: 'killed by the Mafia',
  vigilante: 'shot by the Vigilante',
  execution: 'executed by the town',
};

export const HOW_TO_PLAY: Record<Role, string> = {
  Sheriff: 'Each night, check one player. The Mafioso and Framer look suspicious. The Godfather looks clean, and a framed innocent looks guilty.',
  Investigator: 'Each night, investigate one player to learn three or four roles they could have. A framed player looks like a Framer.',
  Lookout: 'Each night, watch one house and see who visits. If its owner is murdered, the killer was among them.',
  Doctor: 'Each night, protect one player from any attack. You can protect yourself once.',
  Escort: "Each night, keep one player busy so they can't act. If nobody dies, you may have stopped the killer.",
  Vigilante: 'You have two bullets, for use from night 2. Shoot the guilty; an innocent death helps the Mafia.',
  Godfather: 'Each night, choose who dies. The Mafioso does the work, so you are not seen. The Sheriff finds you clean.',
  Mafioso: "Each night, you carry out the Godfather's order. If there is none, you choose. You can be seen visiting.",
  Framer: 'Each night, frame one player so they look guilty until morning. If the other two die, you do the killing.',
  Jester: 'You have no night action. Get the town to vote you out and you win, but be subtle: they know a Jester is about.',
};

export const GOAL = {
  town: 'Win with the town: every Mafia member must die.',
  mafia: 'Win with the Mafia: outnumber or equal everyone else.',
  neutral: 'Win alone: be executed by the town.',
};

export const HEADLINE: Record<Winner, string> = {
  town: 'The town is safe',
  mafia: 'The Mafia own the town',
  jester: 'The Jester gets the last laugh',
  draw: 'Nobody wins',
};

export function momentTitle(t: TableState): string {
  return t.moment === 'over' ? 'The end' : `${t.moment === 'night' ? 'Night' : 'Day'} ${t.day}`;
}

export function momentHint(t: TableState, names: readonly string[]): string {
  switch (t.moment) {
    case 'night':
      return 'The street is dark';
    case 'day':
      return 'The town is talking';
    case 'vote':
      return 'The town is voting';
    case 'trial':
      return `${names[t.accused!]} is on trial`;
    case 'over':
      return 'The case is closed';
  }
}
