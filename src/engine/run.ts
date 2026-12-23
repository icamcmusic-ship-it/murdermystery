import { living, pending, setWill, submit } from './game.ts';
import type { Decision, GameState, PlayerId, Response, Statement, Winner } from './types.ts';
import { viewFor } from './view.ts';
import type { PlayerView } from './view.ts';

/** Anything that can play a seat. It sees a view, never the game state. */
export interface Agent {
  decide(view: PlayerView, decision: Decision): Response;
  /** Called at the start of each night and before a defense, the last chances to write before dying. */
  writeWill?(view: PlayerView): Statement[];
}

/** Moves a game along one bot decision at a time. A `null` seat belongs to a person. */
export class Table {
  readonly state: GameState;
  readonly #agents: readonly (Agent | null)[];
  #willsWrittenFor: number;

  /** `willsWrittenFor` is the last night that wills were written, when carrying on with a saved game. */
  constructor(state: GameState, agents: readonly (Agent | null)[], willsWrittenFor = 0) {
    if (agents.length !== state.players.length) throw new Error('Need exactly one agent per player');
    this.state = state;
    this.#agents = agents;
    this.#willsWrittenFor = willsWrittenFor;
  }

  get willsWrittenFor(): number {
    return this.#willsWrittenFor;
  }

  /** Plays the next bot decision. Returns false if only people are left to act, or the game is over. */
  advance(): boolean {
    const { state } = this;
    if (state.phase.kind === 'night' && this.#willsWrittenFor < state.day) {
      this.#willsWrittenFor = state.day;
      for (const p of living(state)) this.#updateWill(p.id);
    }
    const decision = pending(state).find((d) => this.#agents[d.player]);
    if (!decision) return false;
    if (decision.kind === 'defend') this.#updateWill(decision.player);
    const agent = this.#agents[decision.player]!;
    submit(state, decision.player, agent.decide(viewFor(state, decision.player), decision));
    return true;
  }

  #updateWill(id: PlayerId): void {
    const will = this.#agents[id]?.writeWill?.(viewFor(this.state, id));
    if (will) setWill(this.state, id, will);
  }
}

/** Plays a game to the end, with one agent per seat. */
export function runGame(state: GameState, agents: Agent[]): Winner {
  const table = new Table(state, agents);
  while (table.advance());
  if (state.phase.kind !== 'over') throw new Error('The game stopped before it was over');
  return state.phase.winner;
}
