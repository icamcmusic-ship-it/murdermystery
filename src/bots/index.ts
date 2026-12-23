import { ROLES } from '../engine/index.ts';
import type { Agent, PlayerId, Role } from '../engine/index.ts';
import { createEvilBot } from './evil.ts';
import { createRandomBot } from './random.ts';
import type { Thought } from './thinking.ts';
import { createTownBot } from './town.ts';

export type BotKind = 'smart' | 'random';

export interface Lineup {
  town?: BotKind;
  /** Covers the Mafia and the Jester. */
  evil?: BotKind;
  onThought?: (t: Thought) => void;
}

/** One bot per seat. */
export function createBots(seed: number, seats: number, lineup: Lineup = {}): Agent[] {
  return Array.from({ length: seats }, (_, seat) => createBot(seed, seat, lineup));
}

function createBot(seed: number, seat: PlayerId, { town = 'smart', evil = 'smart', onThought }: Lineup): Agent {
  let mind: Agent | null = null;
  // A bot finds out its role from its own view, like any player.
  const mindFor = (role: Role): Agent => {
    if (mind) return mind;
    const isTown = ROLES[role].side === 'town';
    if ((isTown ? town : evil) === 'random') mind = createRandomBot(seed, seat);
    else mind = isTown ? createTownBot(seed, seat, onThought) : createEvilBot(seed, seat, onThought);
    return mind;
  };
  return {
    decide: (view, decision) => mindFor(view.myRole).decide(view, decision),
    writeWill: (view) => mindFor(view.myRole).writeWill!(view),
  };
}
