import type { Agent, Decision, PlayerId, PlayerView, Team } from '../engine/index.ts';
import type { Beliefs } from './mind/beliefs.ts';

/** A look inside a bot's head, for the replay and for measuring how good its guesses are. */
export interface Thought {
  player: PlayerId;
  day: number;
  about: Decision['kind'];
  why: string;
  /** The chance they gave each player of being on each team. */
  team: Record<Team, number[]>;
}

/** Everything a bot carries from one decision to the next, as plain JSON. */
export interface Memory {
  rng: number;
  story?: unknown;
}

export interface ThinkingAgent extends Agent {
  memory(): Memory;
  /** Picks up where a bot with the same seed and seat left off. */
  recall(memory: Memory): void;
  beliefs(view: PlayerView): Beliefs;
}
