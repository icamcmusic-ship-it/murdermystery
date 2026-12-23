import type { Ability, Clue, Role } from './roles.ts';

/** A player's seat number, which is also their index in `GameState.players`. */
export type PlayerId = number;

export type Verdict = 'guilty' | 'innocent' | 'abstain';
export type Winner = 'town' | 'mafia' | 'jester' | 'draw';
export type DeathCause = 'mafia' | 'vigilante' | 'execution';

/** What a town role learns from a night action. A report repeats one of these, truthfully or not. */
export type Finding =
  | { by: 'Sheriff'; suspicious: boolean }
  | { by: 'Investigator'; clue: Clue }
  | { by: 'Lookout'; visitors: PlayerId[] }
  | { by: 'Doctor'; saved: boolean }
  | { by: 'Escort' }
  | { by: 'Vigilante' };

export type Reason = 'result' | 'contradiction' | 'voting' | 'quiet' | 'hunch';
export type Question = 'role' | 'lastNight' | 'vote';

/** Everything a player can say. Structured, so bots understand all of it. */
export type Statement =
  | { type: 'claim'; role: Role }
  | { type: 'report'; night: number; target: PlayerId; finding: Finding }
  | { type: 'blocked'; night: number }
  | { type: 'accuse'; target: PlayerId; reason: Reason }
  | { type: 'defend'; target: PlayerId; reason: Reason }
  | { type: 'ask'; target: PlayerId; question: Question }
  | { type: 'counter'; target: PlayerId; role: Role };

export type GameEvent =
  | { type: 'gameStart'; roleList: Role[] }
  | { type: 'yourRole'; player: PlayerId; role: Role }
  | { type: 'mafiaTeam'; members: { player: PlayerId; role: Role }[] }
  | { type: 'nightStart'; night: number }
  /** The truth about a night action. Nobody sees this until the game ends. */
  | { type: 'nightAction'; night: number; player: PlayerId; ability: Ability; target: PlayerId; outcome: 'done' | 'blocked' | 'ordered' | 'overruled' }
  | { type: 'result'; night: number; player: PlayerId; target: PlayerId; finding: Finding }
  | { type: 'mafiaAction'; night: number; player: PlayerId; ability: 'kill' | 'frame'; target: PlayerId }
  | { type: 'wasBlocked'; night: number; player: PlayerId }
  | { type: 'wasSaved'; night: number; player: PlayerId }
  | { type: 'dayStart'; day: number }
  | { type: 'death'; day: number; player: PlayerId; role: Role; causes: DeathCause[]; will: Statement[] }
  | { type: 'said'; day: number; player: PlayerId; statement: Statement; during: 'discussion' | 'defense' }
  /** A pass of voting begins. On pass 1 all earlier votes are cleared; on later passes they stand until changed. */
  | { type: 'voteStart'; day: number; pass: number }
  | { type: 'nominated'; day: number; player: PlayerId; target: PlayerId | null }
  | { type: 'trial'; day: number; accused: PlayerId; votes: number }
  | { type: 'verdict'; day: number; accused: PlayerId; ballots: { player: PlayerId; verdict: Verdict }[]; guilty: boolean }
  | { type: 'gameOver'; winner: Winner };

/** `to` is the list of players who may see the event. An empty list means nobody. */
export interface LoggedEvent {
  to: 'all' | PlayerId[];
  event: GameEvent;
}

export interface GameConfig {
  names: string[];
  roles: Role[];
  /** How many times each living player gets the floor per day. */
  discussionRounds: number;
  maxStatementsPerTurn: number;
  maxWillLength: number;
  /** Passes over the living players to reach a majority. Votes can change in later passes. */
  nominationPasses: number;
  trialsPerDay: number;
  vigilanteBullets: number;
  /** The Mafia cannot attack before this night. */
  firstKillNight: number;
  doctorSelfHeals: number;
  /** The game is a draw if this day ends without a winner. */
  maxDays: number;
}

export interface Player {
  id: PlayerId;
  name: string;
  role: Role;
  alive: boolean;
  will: Statement[];
  bullets: number;
  selfHeals: number;
}

export type Phase =
  | { kind: 'night'; actions: Record<PlayerId, PlayerId | null> }
  | { kind: 'discussion'; round: number; queue: PlayerId[] }
  | { kind: 'nomination'; pass: number; queue: PlayerId[]; votes: Record<PlayerId, PlayerId | null> }
  | { kind: 'defense'; accused: PlayerId }
  | { kind: 'judgement'; accused: PlayerId; ballots: Record<PlayerId, Verdict> }
  | { kind: 'over'; winner: Winner };

/** Plain JSON, so a game can be saved with `JSON.stringify`. */
export interface GameState {
  config: GameConfig;
  rng: number;
  players: Player[];
  /** Night N is followed by day N. */
  day: number;
  phase: Phase;
  trialsToday: number;
  acquittedToday: PlayerId[];
  log: LoggedEvent[];
}

/** A choice the game is waiting for, with the legal options. */
export type Decision =
  | { kind: 'night'; player: PlayerId; ability: Ability; targets: PlayerId[] }
  | { kind: 'speak'; player: PlayerId; maxStatements: number }
  | { kind: 'nominate'; player: PlayerId; candidates: PlayerId[]; votesNeeded: number }
  | { kind: 'defend'; player: PlayerId; maxStatements: number }
  | { kind: 'judge'; player: PlayerId; accused: PlayerId };

/** `null` targets and empty statement lists mean "pass". */
export type Response =
  | { kind: 'night'; target: PlayerId | null }
  | { kind: 'speak'; statements: Statement[] }
  | { kind: 'nominate'; target: PlayerId | null }
  | { kind: 'defend'; statements: Statement[] }
  | { kind: 'judge'; verdict: Verdict };
