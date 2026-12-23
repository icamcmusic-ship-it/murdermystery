import type { Ability, Clue, Role } from './roles.ts';

/** A player's seat number, which is also their index in `GameState.players`. */
export type PlayerId = number;

export type Verdict = 'guilty' | 'innocent' | 'abstain';
export type Winner = 'town' | 'mafia' | 'killer' | 'jester' | 'draw';
export type DeathCause =
  | 'mafia' | 'vigilante' | 'killer' | 'fire' | 'poison' | 'veteran' | 'guarding' | 'bodyguard' | 'explosion' | 'execution';

/** What a town role learns from a night action. A report repeats one of these, truthfully or not. */
export type Finding =
  | { by: 'Sheriff'; suspicious: boolean }
  | { by: 'Investigator'; clue: Clue }
  | { by: 'Lookout'; visitors: PlayerId[] }
  | { by: 'Doctor'; saved: boolean }
  | { by: 'Tracker'; visited: PlayerId | null }
  | { by: 'Detective'; active: boolean }
  | { by: 'Gunsmith'; armed: boolean }
  | { by: 'Psychic'; good: boolean }
  | { by: 'Spy'; visited: PlayerId[] }
  | { by: 'Escort' }
  | { by: 'Jailer' }
  | { by: 'Locksmith' }
  | { by: 'Bodyguard' }
  | { by: 'Vigilante' }
  | { by: 'Veteran' };

/** Town roles that have something to report each morning. */
export type ReportingRole = Finding['by'];

export type Reason =
  | 'result' | 'contradiction' | 'voting' | 'quiet' | 'hunch'
  /** For accusing: they protect the wrong people, or push too hard. */
  | 'cover' | 'pushy'
  /** For defending: their story fits, or they have been useful. */
  | 'story' | 'helpful';
export type Question = 'role' | 'lastNight' | 'vote' | 'suspect' | 'whyMe';
export type Mood = 'grief' | 'relief' | 'nervous' | 'tease' | 'thanks' | 'threat' | 'innocent' | 'wait';

/** Everything a player can say. Structured, so bots understand all of it. */
export type Statement =
  | { type: 'claim'; role: Role }
  | { type: 'report'; night: number; target: PlayerId; finding: Finding }
  | { type: 'blocked'; night: number }
  | { type: 'accuse'; target: PlayerId; reason: Reason }
  | { type: 'defend'; target: PlayerId; reason: Reason }
  | { type: 'ask'; target: PlayerId; question: Question }
  | { type: 'counter'; target: PlayerId; role: Role }
  /** Whether they buy what someone has claimed. */
  | { type: 'believe'; target: PlayerId }
  | { type: 'doubt'; target: PlayerId }
  /** Two players look like partners. */
  | { type: 'link'; target: PlayerId; other: PlayerId }
  /** A call to put someone on trial today. */
  | { type: 'urge'; target: PlayerId }
  /** Refusing to say what they are. */
  | { type: 'dodge' }
  /** Has nobody in particular in mind. */
  | { type: 'unsure' }
  /** Small talk. It carries no information that the rules know of. */
  | { type: 'react'; mood: Mood; target: PlayerId | null }
  /** Proves that the speaker is the Mayor. Only the Mayor can say it. */
  | { type: 'reveal' };

export type GameEvent =
  /** The list includes `spareCount` town roles that nobody has. */
  | { type: 'gameStart'; roleList: Role[]; spareCount: number }
  | { type: 'yourRole'; player: PlayerId; role: Role }
  | { type: 'mafiaTeam'; members: { player: PlayerId; role: Role }[]; spares: Role[] }
  | { type: 'nightStart'; night: number }
  /** The truth about a night action. Nobody sees this until the game ends. */
  | { type: 'nightAction'; night: number; player: PlayerId; ability: Ability; target: PlayerId; outcome: 'done' | 'blocked' | 'ordered' | 'overruled' }
  | { type: 'result'; night: number; player: PlayerId; target: PlayerId; finding: Finding }
  /** A teammate's night, told to the whole Mafia, with anything it turned up. */
  | { type: 'mafiaAction'; night: number; player: PlayerId; ability: Ability; target: PlayerId; role?: Role; visitors?: PlayerId[] }
  /** The Executioner's target, or the player a Guardian looks after. */
  | { type: 'mark'; player: PlayerId; target: PlayerId }
  | { type: 'wasBlocked'; night: number; player: PlayerId }
  | { type: 'wasSaved'; night: number; player: PlayerId }
  | { type: 'dayStart'; day: number }
  /** Someone was poisoned in the night. Everyone can see they are unwell. */
  | { type: 'ill'; day: number; player: PlayerId }
  | { type: 'silenced'; day: number; player: PlayerId }
  | { type: 'revealed'; day: number; player: PlayerId }
  /** The Executioner has got their target executed. */
  | { type: 'goalMet'; day: number; player: PlayerId }
  | { type: 'death'; day: number; player: PlayerId; role: Role; causes: DeathCause[]; will: Statement[]; willDestroyed: boolean }
  | { type: 'said'; day: number; player: PlayerId; statement: Statement; during: 'discussion' | 'defense' }
  /** A pass of voting begins. On pass 1 all earlier votes are cleared; on later passes they stand until changed. */
  | { type: 'voteStart'; day: number; pass: number }
  | { type: 'nominated'; day: number; player: PlayerId; target: PlayerId | null; weight: number }
  | { type: 'trial'; day: number; accused: PlayerId; votes: number }
  | { type: 'verdict'; day: number; accused: PlayerId; ballots: { player: PlayerId; verdict: Verdict; weight: number }[]; guilty: boolean }
  | { type: 'gameOver'; winner: Winner };

/** `to` is the list of players who may see the event. An empty list means nobody. */
export interface LoggedEvent {
  to: 'all' | PlayerId[];
  event: GameEvent;
}

export interface GameConfig {
  names: string[];
  roles: Role[];
  /** Town roles on the public list that nobody has. Only the Mafia know which they are. */
  spares: Role[];
  /** How many times each living player gets the floor per day. */
  discussionRounds: number;
  maxStatementsPerTurn: number;
  maxWillLength: number;
  /** Passes over the living players to reach a majority. Votes can change in later passes. */
  nominationPasses: number;
  trialsPerDay: number;
  /** The Mafia cannot attack before this night. */
  firstKillNight: number;
  /** The game is a draw if this day ends without a winner. */
  maxDays: number;
}

export interface Player {
  id: PlayerId;
  name: string;
  role: Role;
  alive: boolean;
  will: Statement[];
  /** Uses left of a limited ability, or null if it is unlimited. */
  charges: number | null;
  /** Whether a Doctor can still protect themselves. */
  selfHeal: boolean;
  /** Whether a Blacksmith's armor is intact. */
  armor: boolean;
  /** The Executioner's target or the Guardian's ward. */
  mark: PlayerId | null;
  doused: boolean;
  /** The night they were poisoned. */
  poisoned: number | null;
  /** The day they cannot speak. */
  silenced: number | null;
  /** Whether they are the Mayor and have proved it. */
  revealed: boolean;
  triedOnce: boolean;
  /** Whether an Executioner has reached their goal. */
  goalMet: boolean;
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
