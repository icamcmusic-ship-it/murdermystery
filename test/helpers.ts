import { createGame, pending, submit } from '../src/engine/index.ts';
import type { GameConfig, GameEvent, GameState, PlayerId, Role, Verdict } from '../src/engine/index.ts';

/** The standard seating used by most tests. */
export const SHERIFF = 0, INVESTIGATOR = 1, LOOKOUT = 2, DOCTOR = 3, ESCORT = 4, VIGILANTE = 5,
  GODFATHER = 6, MAFIOSO = 7, FRAMER = 8, JESTER = 9;

export const DEAL: Role[] = [
  'Sheriff', 'Investigator', 'Lookout', 'Doctor', 'Escort', 'Vigilante', 'Godfather', 'Mafioso', 'Framer', 'Jester',
];

export function newGame(config: Partial<GameConfig> = {}, deal: Role[] = DEAL): GameState {
  const names = deal.map((_, i) => `P${i}`);
  return createGame({ seed: 1, deal, config: { names, ...config } });
}

/** Plays one night. Anyone not listed does nothing. */
export function playNight(state: GameState, targets: Record<PlayerId, PlayerId> = {}): void {
  for (const id of Object.keys(targets).map(Number)) {
    if (!pending(state).some((d) => d.player === id)) throw new Error(`P${id} cannot act tonight`);
  }
  for (const d of pending(state)) submit(state, d.player, { kind: 'night', target: targets[d.player] ?? null });
}

export function skipDiscussion(state: GameState): void {
  while (state.phase.kind === 'discussion') submit(state, pending(state)[0]!.player, { kind: 'speak', statements: [] });
}

/** Everyone who can votes for `target`, or nobody votes. Stops at a trial or at nightfall. */
export function nominate(state: GameState, target: PlayerId | null): void {
  skipDiscussion(state);
  const trials = state.trialsToday;
  while (state.phase.kind === 'nomination' && state.trialsToday === trials) {
    const { player } = pending(state)[0]!;
    submit(state, player, { kind: 'nominate', target: player === target ? null : target });
  }
}

export function judge(state: GameState, verdictOf: (id: PlayerId) => Verdict): void {
  if (state.phase.kind === 'defense') submit(state, state.phase.accused, { kind: 'defend', statements: [] });
  for (const d of pending(state)) submit(state, d.player, { kind: 'judge', verdict: verdictOf(d.player) });
}

export function execute(state: GameState, target: PlayerId): void {
  nominate(state, target);
  judge(state, () => 'guilty');
}

export function eventsOf<T extends GameEvent['type']>(state: GameState, type: T): Extract<GameEvent, { type: T }>[] {
  return state.log.map((e) => e.event).filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
}

export function finding(state: GameState, player: PlayerId, night = 1) {
  return eventsOf(state, 'result').find((e) => e.player === player && e.night === night)?.finding;
}

export function alive(state: GameState, id: PlayerId): boolean {
  return state.players[id]!.alive;
}
