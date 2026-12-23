import type { Agent, Decision, PlayerId, PlayerView } from '../engine/index.ts';
import type { Beliefs } from './mind/beliefs.ts';

/** Why a bot did something, for replays and debugging. Never shown to other players. */
export interface Thought {
  player: PlayerId;
  day: number;
  about: Decision['kind'];
  why: string;
  /** Per player, how likely this bot thinks they are to be Mafia, or the Jester. */
  mafia: number[];
  jester: number[];
}

export interface ThinkingAgent extends Agent {
  beliefs(view: PlayerView): Beliefs;
}
