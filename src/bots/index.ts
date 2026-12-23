import { ROLES } from '../engine/index.ts';
import type { Agent, PlayerId, Role } from '../engine/index.ts';
import { createRandomBot } from './random.ts';
import type { Thought } from './thinking.ts';
import { createTownBot } from './town.ts';

export type BotKind = 'smart' | 'random';

export interface Lineup {
  town?: BotKind;
  onThought?: (t: Thought) => void;
}

/** One bot per seat. Evil seats still play at random. */
export function createBots(seed: number, seats: number, { town = 'smart', onThought }: Lineup = {}): Agent[] {
  return Array.from({ length: seats }, (_, seat) => createBot(seed, seat, town, onThought));
}

function createBot(seed: number, seat: PlayerId, town: BotKind, onThought?: (t: Thought) => void): Agent {
  const baseline = createRandomBot(seed, seat);
  if (town === 'random') return baseline;
  const smart = createTownBot(seed, seat, onThought);
  // A bot finds out its role from its own view, like any player.
  const mindFor = (role: Role) => (ROLES[role].side === 'town' ? smart : baseline);
  return {
    decide: (view, decision) => mindFor(view.myRole).decide(view, decision),
    writeWill: (view) => mindFor(view.myRole).writeWill!(view),
  };
}
