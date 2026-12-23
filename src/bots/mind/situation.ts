import { ROLES, random, weightedIndex } from '../../engine/index.ts';
import type { GameEvent, PlayerId, PlayerView, Reason, Rng, Role, Statement } from '../../engine/index.ts';
import { believe } from './beliefs.ts';
import type { Beliefs } from './beliefs.ts';
import { changedStory, readCase } from './casefile.ts';
import type { CaseFile } from './casefile.ts';
import { atDusk, gainFromDeath, headcount } from './odds.ts';

/** The smallest improvement in the town's odds that a typical town member acts on. */
const WORTH_VOTING = 0.04;
/** From this many players down, hiding a role helps the Mafia more than the town. */
export const OPEN_UP_AT = 5;

/** How much a role gets in the Mafia's way. An unknown player counts 1. */
export const VALUE: Record<Role, number> = {
  Sheriff: 4, Investigator: 3.2, Lookout: 3.2, Tracker: 3, Detective: 2.6, Gunsmith: 3, Psychic: 2.6, Spy: 3,
  Doctor: 3, Bodyguard: 2.4, Jailer: 3.2, Locksmith: 2.4, Escort: 2.4, Vigilante: 2.8, Veteran: 1.2, Alchemist: 0.9,
  Mayor: 4.5, Blacksmith: 1.1, Villager: 1,
  Godfather: 0, Mafioso: 0, Framer: 0, Consigliere: 0, Consort: 0, Janitor: 0, Lawyer: 0, Poisoner: 0, Scout: 0, Silencer: 0, Goon: 0,
  Jester: 0.6, Executioner: 0.5, 'Serial Killer': 3.5, Arsonist: 3.5, Survivor: 0.6, Guardian: 0.6, Hermit: 0.6, Sympathizer: 0.3,
};

export interface Situation {
  view: PlayerView;
  file: CaseFile;
  beliefs: Beliefs;
  names: string[];
  /** Living players other than me. */
  others: PlayerId[];
  /** What executing each player would do for the town, best first. */
  suspects: { id: PlayerId; gain: number }[];
  /** How much an execution has to gain to be worth it. The closer the town is to winning, the less there is left to gain. */
  worthwhile: number;
}

export type Choice<T> = { pick: T; why: string };

const NO_EVIDENCE: ReadonlySet<GameEvent['type']> = new Set(['nominated', 'voteStart', 'trial', 'nightStart', 'dayStart', 'gameStart', 'goalMet']);
const IDLE_TALK: ReadonlySet<Statement['type']> = new Set(['ask', 'react', 'dodge', 'unsure']);

/** Whether an event could change what anyone believes. */
function tellsSomething(e: GameEvent): boolean {
  return !NO_EVIDENCE.has(e.type) && !(e.type === 'said' && IDLE_TALK.has(e.statement.type));
}

/** Works a view into a situation, remembering the last one while nothing new has been learned. */
export function createAssessor(): (view: PlayerView) => Situation {
  let cached: { key: number; situation: Situation } | null = null;
  return (view) => {
    const key = view.events.reduce((n, e) => (tellsSomething(e) ? n + 1 : n), 0);
    if (cached?.key !== key) cached = { key, situation: assess(view) };
    return { ...cached.situation, view };
  };
}

export function assess(view: PlayerView): Situation {
  const file = readCase(view);
  const beliefs = believe(view, file);
  const others = view.players.filter((p) => p.alive && p.id !== view.me).map((p) => p.id);
  const count = headcount(view);
  const suspects = others
    .map((id) => ({ id, gain: gainFromDeath(count, beliefs, id, 'execution') }))
    .sort((a, b) => b.gain - a.gain);
  return { view, file, beliefs, others, suspects, worthwhile: WORTH_VOTING * Math.min(1, 2.5 * (1 - atDusk(count)) + 0.08), names: view.players.map((p) => p.name) };
}

// --- What has been said today --------------------------------------------

type Said = Extract<GameEvent, { type: 'said' }>;

export function saidToday(view: PlayerView): Said[] {
  return view.events.filter((e): e is Said => e.type === 'said' && e.day === view.day);
}

export function iSaidToday(view: PlayerView, test: (s: Statement) => boolean): boolean {
  return saidToday(view).some((e) => e.player === view.me && test(e.statement));
}

/** Everyone who accused a player today. */
export function accusersOf(view: PlayerView, id: PlayerId): Set<PlayerId> {
  const against = (s: Statement) =>
    ((s.type === 'accuse' || s.type === 'counter' || s.type === 'urge' || s.type === 'link') && s.target === id) || (s.type === 'link' && s.other === id);
  return new Set(saidToday(view).filter((e) => against(e.statement)).map((e) => e.player));
}

/** Everyone who asked a player for their role today. */
export function askersOf(view: PlayerView, id: PlayerId): Set<PlayerId> {
  const asks = (s: Statement) => s.type === 'ask' && s.question === 'role' && s.target === id;
  return new Set(saidToday(view).filter((e) => asks(e.statement)).map((e) => e.player));
}

/** The point at which any sensible town member claims, so staying quiet past it looks bad. */
export function mustSpeakUp(view: PlayerView, id: PlayerId): boolean {
  return accusersOf(view, id).size >= 2 || askersOf(view, id).size >= 2 || view.players.filter((p) => p.alive).length <= OPEN_UP_AT;
}

export function votesAgainst(view: PlayerView, id: PlayerId): number {
  const weight = (by: number) => (view.players[by]!.role === 'Mayor' ? 3 : 1);
  return Object.entries(view.votes).reduce((sum, [by, v]) => (v === id && Number(by) !== view.me ? sum + weight(Number(by)) : sum), 0);
}

// --- Judging players -----------------------------------------------------

/** Whether there is any real evidence against a player, beyond the odds everyone starts with. */
export function standsOut({ view, beliefs }: Situation, id: PlayerId): boolean {
  const unknown = view.players.filter((p) => p.role === null).length;
  const count = headcount(view);
  return beliefs.threat[id]! > (1.2 * (count.mafia + count.killer)) / unknown;
}

/** How attractive a player looks as the Mafia's next victim. */
export function mafiaInterest(s: Situation, id: PlayerId): number {
  const claims = s.file.testimony[id]!.claims;
  const claimed = claims.length === 1 && ROLES[claims[0]!].side === 'town' ? VALUE[claims[0]!] : 1;
  return s.beliefs.team.town[id]! * claimed;
}

/** The most convincing honest reason to give for suspecting someone. */
export function reasonAgainst(s: Situation, id: PlayerId, haveResult = false): Reason {
  const t = s.file.testimony[id]!;
  if (haveResult) return 'result';
  const revealed = [...s.file.deaths.values()].map((d) => d.role);
  const contested = t.claims.some(
    (role) => role === s.view.myRole || revealed.includes(role) || s.others.some((o) => o !== id && s.file.testimony[o]!.claims.includes(role)),
  );
  if (t.claims.length > 1 || changedStory(t) || contested) return 'contradiction';
  const sidedWithMafia = s.file.ballots.some(
    (b) => ROLES[s.view.players[b.accused]!.role ?? 'Jester'].side === 'mafia' && b.votes.some((v) => v.player === id && v.verdict === 'innocent'),
  );
  if (sidedWithMafia) return 'voting';
  const wasMafia = (b: PlayerId) => s.view.players[b]!.role !== null && ROLES[s.view.players[b]!.role!].side === 'mafia';
  if ([...t.defended].some((b) => b !== s.view.me && !s.view.players[b]!.alive && wasMafia(b))) return 'cover';
  const spoken = s.view.events.some((e) => e.type === 'said' && e.player === id);
  // Only fair once everyone has had a turn.
  if (!spoken && !s.file.harmed.has(id) && (s.view.day > 1 || s.view.roundsLeft === 0)) return 'quiet';
  return t.accused.size >= 3 ? 'pushy' : 'hunch';
}

// --- Small tools ---------------------------------------------------------

export function percent(chance: number): string {
  return `${Math.round(100 * chance)}%`;
}

export function describe({ beliefs, names }: Situation, id: PlayerId): string {
  const parts = [`${percent(beliefs.team.mafia[id]!)} Mafia`];
  if (beliefs.team.killer[id]! >= 0.05) parts.push(`${percent(beliefs.team.killer[id]!)} killer`);
  if (beliefs.team.jester[id]! >= 0.05) parts.push(`${percent(beliefs.team.jester[id]!)} Jester`);
  return `${names[id]} (${parts.join(', ')})`;
}

export function uncertainty(chances: number[]): number {
  return chances.reduce((sum, c) => (c > 0 ? sum - c * Math.log2(c) : sum), 0);
}

/** The highest scorer, breaking near-ties at random so that bots are not predictable. */
export function best(ids: PlayerId[], score: (id: PlayerId) => number, source: Rng): PlayerId {
  const scored = ids.map((id) => ({ id, score: score(id) + random(source) * 0.01 }));
  return scored.reduce((a, b) => (b.score > a.score ? b : a)).id;
}

export function weighted(ids: PlayerId[], weight: (id: PlayerId) => number, source: Rng): PlayerId {
  return ids[weightedIndex(source, ids.map((id) => Math.max(weight(id), 1e-6)))]!;
}
