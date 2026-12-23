import { createBots } from '../bots/index.ts';
import type { Thought } from '../bots/thinking.ts';
import { DEFAULT_CONFIG, Table, createGame, pending, setWill, submit, viewFor } from '../engine/index.ts';
import type { Decision, GameState, PlayerView, Response, Role, Statement } from '../engine/index.ts';

/** The person always sits here. Turn order is shuffled daily, so the seat gives nothing away. */
export const ME = 0;

export interface Setup {
  seed: number;
  name: string;
  /** Whether the Mafia skip night 1, so nobody dies before their first day. */
  peacefulStart: boolean;
}

/** Something the player did, and how many decisions had been made by then. */
type Input = { step: number } & ({ response: Response } | { will: Statement[] });

/** Games are deterministic, so the setup and the player's own inputs rebuild everything. */
export interface SavedGame {
  version: 1;
  setup: Setup;
  inputs: Input[];
  steps: number;
}

/** One game with a person in it. Knows nothing about the screen. */
export class Session {
  readonly setup: Setup;
  readonly state: GameState;
  /** What each bot was thinking, filed under the log position it led to. For the replay only. */
  readonly thoughts = new Map<number, Thought[]>();
  readonly #table: Table;
  readonly #inputs: Input[] = [];
  #steps = 0;

  constructor(setup: Setup) {
    this.setup = setup;
    const others = DEFAULT_CONFIG.names.filter((n) => n.toLowerCase() !== setup.name.toLowerCase());
    const names = [setup.name, ...others].slice(0, DEFAULT_CONFIG.names.length);
    this.state = createGame({ seed: setup.seed, config: { names, firstKillNight: setup.peacefulStart ? 2 : 1 } });
    const bots = createBots(setup.seed, names.length, {
      onThought: (t) => {
        const at = this.state.log.length;
        this.thoughts.set(at, [...(this.thoughts.get(at) ?? []), t]);
      },
    });
    this.#table = new Table(this.state, bots.map((bot, seat) => (seat === ME ? null : bot)));
  }

  static load(saved: SavedGame): Session {
    const session = new Session(saved.setup);
    const inputs = [...saved.inputs];
    for (;;) {
      while (inputs[0]?.step === session.#steps) {
        const input = inputs.shift()!;
        if ('will' in input) session.writeWill(input.will);
        else session.respond(input.response);
      }
      if (session.#steps >= saved.steps || !session.advance()) break;
    }
    if (inputs.length > 0) throw new Error('This saved game does not match this version of the rules');
    return session;
  }

  save(): SavedGame {
    return structuredClone({ version: 1, setup: this.setup, inputs: this.#inputs, steps: this.#steps });
  }

  view(): PlayerView {
    return viewFor(this.state, ME);
  }

  myDecision(): Decision | null {
    return pending(this.state).find((d) => d.player === ME) ?? null;
  }

  get over(): boolean {
    return this.state.phase.kind === 'over';
  }

  /** Lets one bot act. Returns false if everyone is waiting for the player, or the game is over. */
  advance(): boolean {
    if (!this.#table.advance()) return false;
    this.#steps++;
    return true;
  }

  respond(response: Response): void {
    submit(this.state, ME, response);
    this.#inputs.push({ step: this.#steps, response: structuredClone(response) });
    this.#steps++;
  }

  writeWill(will: Statement[]): void {
    setWill(this.state, ME, will);
    this.#inputs.push({ step: this.#steps, will: structuredClone(will) });
  }
}

/** A random seed, or one that deals the player a role they asked for. */
export function findSeed(role: Role | null, name: string, randomSeed: () => number): number {
  for (;;) {
    const seed = randomSeed();
    if (role === null || new Session({ seed, name, peacefulStart: true }).state.players[ME]!.role === role) return seed;
  }
}
