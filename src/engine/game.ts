import { emit } from './log.ts';
import { abilityTonight, legalTargets, resolveNight } from './night.ts';
import type { NightDeath } from './night.ts';
import { isMafia, voteWeight, winnerNow } from './outcome.ts';
import { ALL_ROLES, CLASSIC_ROLES, PASSIVE, ROLES } from './roles.ts';
import type { Role } from './roles.ts';
import { pick, shuffle } from './rng.ts';
import { NAMES } from './setup.ts';
import { checkStatement } from './statements.ts';
import type {
  Decision, GameConfig, GameState, Phase, Player, PlayerId, Response, Statement, Verdict, Winner,
} from './types.ts';

export const DEFAULT_CONFIG: Readonly<GameConfig> = {
  names: NAMES.slice(0, CLASSIC_ROLES.length),
  roles: [...CLASSIC_ROLES],
  spares: [],
  discussionRounds: 2,
  maxStatementsPerTurn: 3,
  maxWillLength: 30,
  nominationPasses: 2,
  trialsPerDay: 2,
  firstKillNight: 1,
  maxDays: 20,
};

export interface NewGame {
  seed: number;
  config?: Partial<GameConfig>;
  /** Fixes who gets which role, by seat, instead of shuffling. For tests and scenarios. */
  deal?: Role[];
}

/** Deals the roles and starts night 1. */
export function createGame({ seed, config: overrides, deal }: NewGame): GameState {
  const config: GameConfig = structuredClone({ ...DEFAULT_CONFIG, ...overrides });
  if (deal) config.roles = [...deal];
  if (config.names.length !== config.roles.length) throw new Error('Need exactly one role per player');
  if (new Set(config.names).size !== config.names.length) throw new Error('Player names must be unique');
  const listed = [...config.roles, ...config.spares];
  if (new Set(listed).size !== listed.length) throw new Error('Every role on the list must be different');
  if (config.spares.some((r) => ROLES[r].side !== 'town')) throw new Error('Only town roles can be spare');
  // Public, so it must not hint at the deal.
  config.roles.sort((a, b) => ALL_ROLES.indexOf(a) - ALL_ROLES.indexOf(b));

  const source = { rng: seed >>> 0 };
  const roles = deal ?? shuffle(source, config.roles);
  const state: GameState = {
    config,
    rng: source.rng,
    players: config.names.map((name, id) => ({
      id,
      name,
      role: roles[id]!,
      alive: true,
      will: [],
      charges: ROLES[roles[id]!].charges ?? null,
      selfHeal: roles[id] === 'Doctor',
      armor: roles[id] === 'Blacksmith',
      mark: null,
      doused: false,
      poisoned: null,
      silenced: null,
      revealed: false,
      triedOnce: false,
      goalMet: false,
    })),
    day: 0,
    phase: { kind: 'night', actions: {} },
    trialsToday: 0,
    acquittedToday: [],
    log: [],
  };
  if (winnerNow(state)) throw new Error('This role list is already decided before the game starts');

  emit(state, 'all', { type: 'gameStart', roleList: publicRoles(config), spareCount: config.spares.length });
  for (const p of state.players) emit(state, [p.id], { type: 'yourRole', player: p.id, role: p.role });
  const mafia = state.players.filter(isMafia);
  emit(state, mafia.map((p) => p.id), {
    type: 'mafiaTeam',
    members: mafia.map((p) => ({ player: p.id, role: p.role })),
    spares: config.spares,
  });
  for (const p of state.players) {
    if (p.role !== 'Executioner' && p.role !== 'Guardian') continue;
    // A Mayor can clear themselves too easily to be a fair target.
    const choices = state.players.filter((t) => ROLES[t.role].side === 'town' && t.role !== 'Mayor');
    if (choices.length === 0) throw new Error(`The ${p.role} needs a town member to care about`);
    p.mark = pick(state, choices).id;
    emit(state, [p.id], { type: 'mark', player: p.id, target: p.mark });
  }
  startNight(state);
  return state;
}

/** The list everyone sees, in a fixed order so that it hides which roles are spare. */
export function publicRoles(config: GameConfig): Role[] {
  return [...config.roles, ...config.spares].sort((a, b) => ALL_ROLES.indexOf(a) - ALL_ROLES.indexOf(b));
}

export function living(state: GameState): Player[] {
  return state.players.filter((p) => p.alive);
}

/** Votes that put someone on trial: more than half of the living. */
export function votesNeededFor(livingPlayers: number): number {
  return Math.floor(livingPlayers / 2) + 1;
}

export function votesNeeded(state: GameState): number {
  return votesNeededFor(living(state).length);
}

/**
 * Every decision the game is waiting for. At night and in judgement several
 * players decide at once, in any order; otherwise it is one player's turn.
 * Empty only when the game is over.
 */
export function pending(state: GameState): Decision[] {
  const { phase } = state;
  switch (phase.kind) {
    case 'night':
      return state.players.flatMap((p): Decision[] => {
        const ability = abilityTonight(state, p);
        if (ability === null || PASSIVE.has(ability) || p.id in phase.actions) return [];
        return [{ kind: 'night', player: p.id, ability, targets: legalTargets(state, p, ability) }];
      });
    case 'discussion':
      return [{ kind: 'speak', player: phase.queue[0]!, maxStatements: state.config.maxStatementsPerTurn }];
    case 'nomination': {
      const player = phase.queue[0]!;
      const candidates = living(state)
        .map((p) => p.id)
        .filter((id) => id !== player && !state.acquittedToday.includes(id));
      return [{ kind: 'nominate', player, candidates, votesNeeded: votesNeeded(state) }];
    }
    case 'defense':
      return [{ kind: 'defend', player: phase.accused, maxStatements: state.config.maxStatementsPerTurn }];
    case 'judgement':
      return living(state)
        .filter((p) => p.id !== phase.accused && !(p.id in phase.ballots))
        .map((p) => ({ kind: 'judge', player: p.id, accused: phase.accused }));
    case 'over':
      return [];
  }
}

/** Answers one pending decision and advances the game in place. Throws, changing nothing, if it is illegal. */
export function submit(state: GameState, player: PlayerId, response: Response): void {
  const decision = pending(state).find((d) => d.player === player);
  if (!decision) throw new Error(`Player ${player} has nothing to decide right now`);
  if (decision.kind !== response.kind) throw new Error(`Expected a "${decision.kind}" response, got "${response.kind}"`);
  const { phase } = state;

  if (phase.kind === 'night' && decision.kind === 'night' && response.kind === 'night') {
    checkTarget(response.target, decision.targets);
    phase.actions[player] = response.target;
    if (pending(state).length === 0) endNight(state, phase.actions);
  } else if (phase.kind === 'discussion' && response.kind === 'speak') {
    say(state, player, response.statements, 'discussion');
    phase.queue.shift();
    if (phase.queue.length > 0) return;
    if (phase.round < state.config.discussionRounds) startDiscussion(state, phase.round + 1);
    else startNomination(state);
  } else if (phase.kind === 'nomination' && decision.kind === 'nominate' && response.kind === 'nominate') {
    checkTarget(response.target, decision.candidates);
    castNomination(state, phase, player, response.target);
  } else if (phase.kind === 'defense' && response.kind === 'defend') {
    say(state, player, response.statements, 'defense');
    state.phase = { kind: 'judgement', accused: phase.accused, ballots: {} };
  } else if (phase.kind === 'judgement' && response.kind === 'judge') {
    if (!['guilty', 'innocent', 'abstain'].includes(response.verdict)) throw new Error(`Unknown verdict: ${response.verdict}`);
    phase.ballots[player] = response.verdict;
    if (pending(state).length === 0) endTrial(state, phase.accused, phase.ballots);
  }
}

/** Replaces a living player's will, which everyone reads if they die. Allowed at any time. */
export function setWill(state: GameState, player: PlayerId, will: Statement[]): void {
  const p = state.players[player];
  if (!p?.alive) throw new Error('Only living players can write a will');
  if (will.length > state.config.maxWillLength) throw new Error('That will is too long');
  for (const s of will) {
    if (s.type === 'reveal') throw new Error('A Mayor can only reveal themselves in person');
    checkStatement(state, player, s);
  }
  p.will = structuredClone(will);
}

function checkTarget(target: PlayerId | null, legal: PlayerId[]): void {
  if (target !== null && !legal.includes(target)) throw new Error(`Illegal target: ${target}`);
}

function say(state: GameState, player: PlayerId, statements: Statement[], during: 'discussion' | 'defense'): void {
  if (statements.length > state.config.maxStatementsPerTurn) throw new Error('Too many statements in one turn');
  for (const s of statements) checkStatement(state, player, s);
  const speaker = state.players[player]!;
  for (const statement of statements) {
    emit(state, 'all', { type: 'said', day: state.day, player, statement, during });
    if (statement.type === 'reveal' && !speaker.revealed) {
      speaker.revealed = true;
      emit(state, 'all', { type: 'revealed', day: state.day, player });
    }
  }
}

function startNight(state: GameState): void {
  state.day++;
  state.phase = { kind: 'night', actions: {} };
  emit(state, 'all', { type: 'nightStart', night: state.day });
  if (pending(state).length === 0) endNight(state, {});
}

function endNight(state: GameState, actions: Record<PlayerId, PlayerId | null>): void {
  const deaths = resolveNight(state, actions);
  emit(state, 'all', { type: 'dayStart', day: state.day });
  for (const [id, death] of [...deaths].sort(([a], [b]) => a - b)) die(state, id, death);
  for (const p of living(state)) {
    if (p.poisoned === state.day) emit(state, 'all', { type: 'ill', day: state.day, player: p.id });
    if (p.silenced === state.day) emit(state, 'all', { type: 'silenced', day: state.day, player: p.id });
  }
  if (finishIfWon(state)) return;
  state.trialsToday = 0;
  state.acquittedToday = [];
  startDiscussion(state, 1);
}

function turnOrder(state: GameState): PlayerId[] {
  return shuffle(state, living(state).map((p) => p.id));
}

function startDiscussion(state: GameState, round: number): void {
  if (state.config.discussionRounds < 1) return startNomination(state);
  const queue = turnOrder(state).filter((id) => state.players[id]!.silenced !== state.day);
  if (queue.length === 0) return startNomination(state);
  state.phase = { kind: 'discussion', round, queue };
}

function startNomination(state: GameState): void {
  if (state.trialsToday >= state.config.trialsPerDay) return endDay(state);
  state.phase = { kind: 'nomination', pass: 1, queue: turnOrder(state), votes: {} };
  emit(state, 'all', { type: 'voteStart', day: state.day, pass: 1 });
}

function castNomination(
  state: GameState,
  phase: Extract<Phase, { kind: 'nomination' }>,
  player: PlayerId,
  target: PlayerId | null,
): void {
  phase.votes[player] = target;
  phase.queue.shift();
  emit(state, 'all', { type: 'nominated', day: state.day, player, target, weight: voteWeight(state.players[player]!) });

  if (target !== null) {
    const votes = living(state).reduce((sum, p) => (phase.votes[p.id] === target ? sum + voteWeight(p) : sum), 0);
    if (votes >= votesNeeded(state)) {
      state.trialsToday++;
      state.players[target]!.triedOnce = true;
      emit(state, 'all', { type: 'trial', day: state.day, accused: target, votes });
      state.phase = { kind: 'defense', accused: target };
      return;
    }
  }
  if (phase.queue.length > 0) return;
  if (phase.pass < state.config.nominationPasses) {
    phase.pass++;
    phase.queue = turnOrder(state);
    emit(state, 'all', { type: 'voteStart', day: state.day, pass: phase.pass });
  } else {
    endDay(state);
  }
}

function endTrial(state: GameState, accused: PlayerId, ballots: Record<PlayerId, Verdict>): void {
  const cast = living(state)
    .filter((p) => p.id !== accused)
    .map((p) => ({ player: p.id, verdict: ballots[p.id]!, weight: voteWeight(p) }));
  const count = (v: Verdict) => cast.reduce((sum, b) => (b.verdict === v ? sum + b.weight : sum), 0);
  const guilty = count('guilty') > count('innocent');
  emit(state, 'all', { type: 'verdict', day: state.day, accused, ballots: cast, guilty });

  if (!guilty) {
    state.acquittedToday.push(accused);
    startNomination(state);
    return;
  }
  die(state, accused, { causes: ['execution'], willDestroyed: false });
  for (const p of living(state)) {
    if (p.role !== 'Executioner' || p.mark !== accused) continue;
    p.goalMet = true;
    emit(state, [p.id], { type: 'goalMet', day: state.day, player: p.id });
  }
  if (state.players[accused]!.role === 'Jester') finish(state, 'jester');
  else if (!finishIfWon(state)) endDay(state);
}

function endDay(state: GameState): void {
  if (state.day >= state.config.maxDays) finish(state, 'draw');
  else startNight(state);
}

function die(state: GameState, id: PlayerId, { causes, willDestroyed }: NightDeath): void {
  const p = state.players[id]!;
  p.alive = false;
  const will = willDestroyed ? [] : p.will;
  emit(state, 'all', { type: 'death', day: state.day, player: id, role: p.role, causes, will, willDestroyed });
}

function finishIfWon(state: GameState): boolean {
  const winner = winnerNow(state);
  if (winner) finish(state, winner);
  return winner !== null;
}

function finish(state: GameState, winner: Winner): void {
  state.phase = { kind: 'over', winner };
  emit(state, 'all', { type: 'gameOver', winner });
}
