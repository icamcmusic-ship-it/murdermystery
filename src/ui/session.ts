import { createBots } from '../bots/index.ts';
import type { Bot, SavedMind } from '../bots/index.ts';
import { CLASSIC_ROLES, NAMES, Table, createGame, mixedTable, pending, setWill, submit, viewFor } from '../engine/index.ts';
import type { Decision, GameConfig, GameState, PlayerId, PlayerView, Response, Role, Statement } from '../engine/index.ts';

/** The person always sits here. Turn order is shuffled daily, so the seat gives nothing away. */
export const ME = 0;

export interface Setup {
  seed: number;
  name: string;
  /** Seats at the table, or null for the classic ten with their fixed roles. */
  players: number | null;
  /** A role the cast must include, because the player asked for it. */
  wanted: Role | null;
  /** Whether the Mafia skip night 1, so nobody dies before their first day. */
  peacefulStart: boolean;
}

/** What a bot was thinking, for the replay at the end. */
export interface Musing {
  player: PlayerId;
  why: string;
}

export interface SavedGame {
  version: 2;
  setup: Setup;
  state: GameState;
  minds: (SavedMind | null)[];
  musings: [number, Musing[]][];
  willsWrittenFor: number;
}

function configFor({ seed, name, players, wanted, peacefulStart }: Setup): Partial<GameConfig> {
  const cast = players === null ? { roles: [...CLASSIC_ROLES], spares: [] } : mixedTable(players, seed, wanted);
  const others = NAMES.filter((n) => n.toLowerCase() !== name.toLowerCase());
  const names = [name, ...others].slice(0, cast.roles.length);
  return { names, roles: cast.roles, spares: cast.spares, firstKillNight: peacefulStart ? 2 : 1 };
}

/** One game with a person in it. Knows nothing about the screen. */
export class Session {
  readonly setup: Setup;
  readonly state: GameState;
  /** What each bot was thinking, filed under the log position it led to. For the replay only. */
  readonly musings: Map<number, Musing[]>;
  readonly #bots: Bot[];
  readonly #table: Table;

  constructor(setup: Setup, saved?: SavedGame) {
    this.setup = setup;
    this.state = saved ? structuredClone(saved.state) : createGame({ seed: setup.seed, config: configFor(setup) });
    this.musings = new Map(saved?.musings);
    this.#bots = createBots(setup.seed, this.state.players.length, {
      onThought: ({ player, why }) => {
        const at = this.state.log.length;
        this.musings.set(at, [...(this.musings.get(at) ?? []), { player, why }]);
      },
    });
    saved?.minds.forEach((mind, seat) => mind && this.#bots[seat]!.recall(mind));
    this.#table = new Table(this.state, this.#bots.map((bot, seat) => (seat === ME ? null : bot)), saved?.willsWrittenFor);
  }

  static load(saved: SavedGame): Session {
    return new Session(saved.setup, saved);
  }

  save(): SavedGame {
    return structuredClone({
      version: 2, setup: this.setup, state: this.state, minds: this.#bots.map((b) => b.memory()), musings: [...this.musings],
      willsWrittenFor: this.#table.willsWrittenFor,
    });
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
    return this.#table.advance();
  }

  respond(response: Response): void {
    submit(this.state, ME, response);
  }

  writeWill(will: Statement[]): void {
    setWill(this.state, ME, will);
  }
}

/** Settles on a random seed, or one that deals the player the role they asked for. */
export function findSetup(wish: Omit<Setup, 'seed'>, randomSeed: () => number): Setup {
  for (;;) {
    const setup = { ...wish, seed: randomSeed() };
    if (wish.wanted === null) return setup;
    if (createGame({ seed: setup.seed, config: configFor(setup) }).players[ME]!.role === wish.wanted) return setup;
  }
}
