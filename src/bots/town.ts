import { ROLES, mixSeed, random, votesNeededFor } from '../engine/index.ts';
import type {
  Decision, PlayerId, PlayerView, Reason, Response, Rng, Statement, TownRole, Verdict,
} from '../engine/index.ts';
import { believe } from './mind/beliefs.ts';
import type { Beliefs } from './mind/beliefs.ts';
import { changedStory, killerRoleOn, mafiaKilledOn, nightDeath, readCase, sameReport } from './mind/casefile.ts';
import type { CaseFile, Report } from './mind/casefile.ts';
import { gainFromDeath, headcount } from './mind/odds.ts';
import type { ThinkingAgent, Thought } from './thinking.ts';

/** The smallest improvement in the town's odds worth acting on. */
const WORTH_VOTING = 0.04;
const WORTH_SHOOTING = 0.02;
/** From this many players down, hiding a role helps the Mafia more than the town. */
const OPEN_UP_AT = 5;

/** How much the Mafia would like each claimed role gone. An unclaimed player counts 1. */
const PRIZE: Record<TownRole, number> = { Sheriff: 4, Investigator: 3.5, Lookout: 3, Doctor: 3, Vigilante: 2.5, Escort: 2.5 };

interface Situation {
  view: PlayerView;
  file: CaseFile;
  beliefs: Beliefs;
  names: string[];
  /** Living players other than me. */
  others: PlayerId[];
  /** What executing each player would do for the town, best first. */
  suspects: { id: PlayerId; gain: number }[];
}

type Choice<T> = { pick: T; why: string };

/** Plays any town role: works out who is who, then follows a decision tree for each choice. */
export function createTownBot(gameSeed: number, seat: PlayerId, onThought?: (t: Thought) => void): ThinkingAgent {
  const source: Rng = { rng: mixSeed(gameSeed, seat, 0x70e4) };
  let cached: { key: number; situation: Situation } | null = null;

  function assess(view: PlayerView): Situation {
    // Nomination votes are not evidence, so beliefs hold steady through a ballot.
    const key = view.events.reduce((n, e) => (e.type === 'nominated' || e.type === 'voteStart' ? n : n + 1), 0);
    if (cached?.key === key) return { ...cached.situation, view };
    const file = readCase(view);
    const beliefs = believe(view, file);
    const others = view.players.filter((p) => p.alive && p.id !== view.me).map((p) => p.id);
    const count = headcount(view);
    const suspects = others
      .map((id) => ({ id, gain: gainFromDeath(count, beliefs, id, 'execution') }))
      .sort((a, b) => b.gain - a.gain);
    const situation = { view, file, beliefs, others, suspects, names: view.players.map((p) => p.name) };
    cached = { key, situation };
    return situation;
  }

  function decide(view: PlayerView, decision: Decision): Response {
    const s = assess(view);
    const note = (why: string) =>
      onThought?.({ player: view.me, day: view.day, about: decision.kind, why, mafia: [...s.beliefs.mafia], jester: [...s.beliefs.jester] });
    switch (decision.kind) {
      case 'night': {
        const { pick, why } = chooseTarget(s, decision.targets, source);
        note(why);
        return { kind: 'night', target: pick };
      }
      case 'speak': {
        const { pick, why } = chooseWords(s);
        note(why);
        return { kind: 'speak', statements: pick.slice(0, decision.maxStatements) };
      }
      case 'defend':
        note('I am on trial, so I tell the town everything I know');
        return { kind: 'defend', statements: testify(s, decision.maxStatements) };
      case 'nominate': {
        const { pick, why } = chooseNominee(s, decision.candidates);
        note(why);
        return { kind: 'nominate', target: pick };
      }
      case 'judge': {
        const { pick, why } = chooseVerdict(s, decision.accused);
        note(why);
        return { kind: 'judge', verdict: pick };
      }
    }
  }

  return {
    decide,
    beliefs: (view) => assess(view).beliefs,
    writeWill: (view) => testify({ view, file: readCase(view) }, Infinity),
  };
}

// --- Night ---------------------------------------------------------------

function chooseTarget(s: Situation, targets: PlayerId[], source: Rng): Choice<PlayerId | null> {
  const { beliefs, names, view } = s;
  if (targets.length === 0) return { pick: null, why: 'There is nobody I can visit' };
  switch (view.myRole) {
    case 'Sheriff': {
      const caught = (id: PlayerId) => beliefs.mafia[id]! - beliefs.role(id, 'Godfather');
      const pick = best(targets, (id) => uncertainty([caught(id), 1 - caught(id)]), source);
      return { pick, why: `Checking ${names[pick]} tells me the most` };
    }
    case 'Investigator': {
      const pick = best(targets, (id) => uncertainty([beliefs.mafia[id]!, beliefs.town[id]!, beliefs.jester[id]!]), source);
      return { pick, why: `${names[pick]} is the player I am least sure about` };
    }
    case 'Doctor':
    case 'Lookout': {
      // Before the killing starts, protecting myself would waste my only chance to.
      const quiet = view.day < view.firstKillNight;
      const options = quiet ? targets.filter((id) => id !== view.me) : targets;
      const pick = weighted(options, (id) => mafiaInterest(s, id) ** 2, source);
      if (quiet) return { pick, why: `Nobody can be attacked tonight, so visiting ${names[pick]} is just practice` };
      const verb = view.myRole === 'Doctor' ? 'protect' : 'watch';
      return { pick, why: `The Mafia may well go for ${pick === view.me ? 'me, so I protect myself' : `${names[pick]}, so I ${verb} them`}` };
    }
    case 'Escort': {
      if (view.day < view.firstKillNight) {
        // No kill to stop, and a block could only get in the way of a town member.
        return { pick: null, why: 'Nobody can be attacked tonight, so I stay out of the way' };
      }
      const killer = (id: PlayerId) => killerChance(s, id);
      const pick = best(targets, killer, source);
      return { pick, why: `${names[pick]} is the likeliest killer (${percent(killer(pick))}), so I block them` };
    }
    case 'Vigilante': {
      const count = headcount(view);
      const gain = (id: PlayerId) => gainFromDeath(count, beliefs, id, 'shot');
      const pick = best(targets, gain, source);
      if (gain(pick) < WORTH_SHOOTING) return { pick: null, why: `Not sure enough to shoot anyone. Best guess: ${describe(s, pick)}` };
      return { pick, why: `Shooting ${describe(s, pick)}` };
    }
    default:
      throw new Error(`${view.myRole} is not a town role with a night action`);
  }
}

/** How attractive a player looks as the Mafia's next victim. */
function mafiaInterest(s: Situation, id: PlayerId): number {
  const claims = s.file.testimony[id]!.claims;
  const claimed = claims.length === 1 && ROLES[claims[0]!].side === 'town' ? PRIZE[claims[0] as TownRole] : 1;
  return s.beliefs.town[id]! * claimed;
}

function killerChance({ beliefs, file, view }: Situation, id: PlayerId): number {
  const killer = killerRoleOn(file, view.day, view);
  return killer ? beliefs.role(id, killer) : 0;
}

// --- Day: talking --------------------------------------------------------

function chooseWords(s: Situation): Choice<Statement[]> {
  const { view, file, names } = s;
  const mine = file.testimony[view.me]!;
  const today = view.events.filter((e) => e.type === 'said' && e.day === view.day);
  const saidToday = (test: (st: Statement) => boolean) =>
    today.some((e) => e.type === 'said' && e.player === view.me && test(e.statement));

  const top = s.suspects[0];
  const accusation: Statement[] = [];
  if (top && top.gain > WORTH_VOTING && standsOut(s, top.id) && !saidToday((st) => st.type === 'accuse' && st.target === top.id)) {
    accusation.push({ type: 'accuse', target: top.id, reason: reasonAgainst(s, top.id) });
  }
  const hasClaimed = mine.claims.length > 0;
  const news = untold(s);

  // Already out in the open: hold nothing back.
  if (hasClaimed && news.length > 0) {
    return { pick: [...news.slice(0, 2), ...accusation], why: 'My role is known, so I share what I have learned' };
  }

  if (!hasClaimed) {
    const impostor = s.others.find((id) => file.testimony[id]!.claims.includes(view.myRole));
    if (impostor !== undefined) {
      return {
        pick: [{ type: 'counter', target: impostor, role: view.myRole }, ...news.slice(0, 2)],
        why: `${names[impostor]} claims my role, so they are lying`,
      };
    }
    const accusers = new Set(
      today.flatMap((e) =>
        e.type === 'said' && (e.statement.type === 'accuse' || e.statement.type === 'counter') && e.statement.target === view.me ? [e.player] : [],
      ),
    );
    const askers = new Set(
      today.flatMap((e) =>
        e.type === 'said' && e.statement.type === 'ask' && e.statement.question === 'role' && e.statement.target === view.me ? [e.player] : [],
      ),
    );
    if (accusers.size >= 2 || askers.size >= 2) return { pick: testify(s, 3), why: 'The town is turning on me, so I claim my role' };
    if (s.others.length + 1 <= OPEN_UP_AT) return { pick: testify(s, 3), why: 'Few of us are left, so it is time to be open' };

    const proof = file.myReports.find((r) => implicates(s, r).length > 0);
    if (proof) {
      const culprit = implicates(s, proof)[0]!;
      if (view.roundsLeft! > 0) {
        const hint: Statement = { type: 'accuse', target: culprit, reason: 'result' };
        return { pick: [hint], why: `My results point at ${names[culprit]}. I accuse them without giving my role away yet` };
      }
      return {
        pick: [{ type: 'claim', role: view.myRole }, { type: 'report', ...proof }, { type: 'accuse', target: culprit, reason: 'result' }],
        why: `Catching ${names[culprit]} is worth revealing my role`,
      };
    }
  }

  if (accusation.length > 0) return { pick: accusation, why: `I suspect ${describe(s, top!.id)}` };

  const pressed = s.others.find((id) => {
    const against = new Set(today.flatMap((e) => (e.type === 'said' && e.statement.type === 'accuse' && e.statement.target === id ? [e.player] : [])));
    return against.size >= 2 && s.beliefs.town[id]! > 0.85 && !file.testimony[view.me]!.defended.has(id);
  });
  if (pressed !== undefined) {
    return { pick: [{ type: 'defend', target: pressed, reason: 'hunch' }], why: `${names[pressed]} is under fire, and I trust them` };
  }

  // Nobody stands out, so press whoever is least accounted for.
  const silent = s.suspects.filter(({ id }) => file.testimony[id]!.claims.length === 0 && s.beliefs.town[id]! < 0.9);
  const target = silent.sort((a, b) => s.beliefs.town[a.id]! - s.beliefs.town[b.id]!)[0]?.id;
  if (target !== undefined && !saidToday((st) => st.type === 'ask')) {
    return { pick: [{ type: 'ask', target, question: 'role' }], why: `I want to hear from ${names[target]}` };
  }
  return { pick: [], why: 'I have nothing useful to add' };
}

function reasonAgainst(s: Situation, id: PlayerId): Reason {
  const t = s.file.testimony[id]!;
  if (s.file.myReports.some((r) => implicates(s, r).includes(id))) return 'result';
  const revealed = [...s.file.deaths.values()].map((d) => d.role);
  const contested = t.claims.some(
    (role) => role === s.view.myRole || revealed.includes(role) || s.others.some((o) => o !== id && s.file.testimony[o]!.claims.includes(role)),
  );
  if (t.claims.length > 1 || changedStory(t) || contested) return 'contradiction';
  const sidedWithMafia = s.file.ballots.some(
    (b) => ROLES[s.view.players[b.accused]!.role ?? 'Jester'].side === 'mafia' && b.votes.some((v) => v.player === id && v.verdict === 'innocent'),
  );
  if (sidedWithMafia) return 'voting';
  const spoken = s.view.events.some((e) => e.type === 'said' && e.player === id);
  // Only fair once everyone has had a turn.
  return !spoken && (s.view.day > 1 || s.view.roundsLeft === 0) ? 'quiet' : 'hunch';
}

/** Whether there is any real evidence against a player, beyond the odds everyone starts with. */
function standsOut({ view, beliefs }: Situation, id: PlayerId): boolean {
  const unknown = view.players.filter((p) => p.role === null).length;
  return beliefs.mafia[id]! > (1.1 * headcount(view).mafia) / unknown;
}

/** Living players that one of my results gives me good reason to suspect. */
function implicates(s: Situation, r: Report): PlayerId[] {
  const f = r.finding;
  let named: PlayerId[] = [];
  if (f.by === 'Sheriff' && f.suspicious) named = [r.target];
  if (f.by === 'Investigator') named = [r.target];
  if (f.by === 'Lookout' && nightDeath(s.file, r.target, r.night).includes('mafia')) named = f.visitors;
  if (f.by === 'Escort' && r.night >= s.view.firstKillNight && !mafiaKilledOn(s.file, r.night)) named = [r.target];
  return named.filter((id) => s.view.players[id]!.alive && s.beliefs.mafia[id]! > 0.5);
}

/** My results that the town has not heard, newest first. */
function untold(s: Pick<Situation, 'view' | 'file'>): Statement[] {
  const told = s.file.testimony[s.view.me]!.reports;
  return s.file.myReports
    .filter((r) => !told.some((t) => sameReport(t, r)))
    .reverse()
    .map((r) => ({ type: 'report', ...r }));
}

/** My role and results, most useful first: evidence of guilt, then whatever is newest. */
function testify(s: Pick<Situation, 'view' | 'file'>, limit: number): Statement[] {
  const damning = (r: Report) => (r.finding.by === 'Sheriff' && r.finding.suspicious ? 1 : 0);
  const reports = [...s.file.myReports].sort((a, b) => damning(b) - damning(a) || b.night - a.night);
  return [
    { type: 'claim', role: s.view.myRole } as Statement,
    ...reports.map((r): Statement => ({ type: 'report', ...r })),
    ...[...s.file.blockedNights].map((night): Statement => ({ type: 'blocked', night })),
  ].slice(0, limit);
}

// --- Day: voting ---------------------------------------------------------

function chooseNominee(s: Situation, candidates: PlayerId[]): Choice<PlayerId | null> {
  const votes = (id: PlayerId) => Object.entries(s.view.votes).filter(([by, v]) => v === id && Number(by) !== s.view.me).length;
  const worthwhile = s.suspects.filter(({ id, gain }) => candidates.includes(id) && gain > WORTH_VOTING);
  if (worthwhile.length === 0) return { pick: null, why: 'Nobody is worth the risk of a trial' };
  // A slightly weaker suspect who can actually be convicted beats a lone vote.
  const needed = votesNeededFor(s.others.length + 1);
  const { id } = worthwhile.reduce((a, b) => {
    const score = (x: typeof a) => x.gain * (1 + votes(x.id) / needed);
    return score(b) > score(a) ? b : a;
  });
  return { pick: id, why: `Voting for ${describe(s, id)}` };
}

function chooseVerdict(s: Situation, accused: PlayerId): Choice<Verdict> {
  const gain = s.suspects.find((x) => x.id === accused)!.gain;
  if (gain > 0) return { pick: 'guilty', why: `Convicting ${describe(s, accused)}` };
  return { pick: 'innocent', why: `Sparing ${describe(s, accused)}: it is not worth the risk` };
}

// --- Helpers -------------------------------------------------------------

function percent(chance: number): string {
  return `${Math.round(100 * chance)}%`;
}

function describe({ beliefs, names }: Situation, id: PlayerId): string {
  return `${names[id]} (${percent(beliefs.mafia[id]!)} Mafia, ${percent(beliefs.jester[id]!)} Jester)`;
}

function uncertainty(chances: number[]): number {
  return chances.reduce((sum, c) => (c > 0 ? sum - c * Math.log2(c) : sum), 0);
}

/** The highest scorer, breaking near-ties at random so that bots are not predictable. */
function best(ids: PlayerId[], score: (id: PlayerId) => number, source: Rng): PlayerId {
  const scored = ids.map((id) => ({ id, score: score(id) + random(source) * 0.01 }));
  return scored.reduce((a, b) => (b.score > a.score ? b : a)).id;
}

function weighted(ids: PlayerId[], weight: (id: PlayerId) => number, source: Rng): PlayerId {
  const weights = ids.map((id) => Math.max(weight(id), 1e-6));
  let roll = random(source) * weights.reduce((a, b) => a + b, 0);
  for (const [i, w] of weights.entries()) {
    roll -= w;
    if (roll < 0) return ids[i]!;
  }
  return ids.at(-1)!;
}
