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

/** Plays a game to the end, with one agent per seat. */
export function runGame(state: GameState, agents: Agent[]): Winner {
  if (agents.length !== state.players.length) throw new Error('Need exactly one agent per player');
  const updateWill = (id: PlayerId) => {
    const will = agents[id]!.writeWill?.(viewFor(state, id));
    if (will) setWill(state, id, will);
  };

  let willsWrittenFor = 0;
  while (state.phase.kind !== 'over') {
    if (state.phase.kind === 'night' && willsWrittenFor < state.day) {
      for (const p of living(state)) updateWill(p.id);
      willsWrittenFor = state.day;
    }
    const decision = pending(state)[0]!;
    if (decision.kind === 'defend') updateWill(decision.player);
    submit(state, decision.player, agents[decision.player]!.decide(viewFor(state, decision.player), decision));
  }
  return state.phase.winner;
}
