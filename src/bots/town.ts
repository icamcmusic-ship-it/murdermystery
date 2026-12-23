import { ROLES, mixSeed, random, votesNeededFor } from '../engine/index.ts';
import type { Decision, PlayerId, PlayerView, Response, Rng, Statement, Verdict } from '../engine/index.ts';
import { killerRoleOn, mafiaKilledOn, nightDeath, readCase, sameReport } from './mind/casefile.ts';
import type { Report } from './mind/casefile.ts';
import { gainFromDeath, headcount } from './mind/odds.ts';
import {
  accusersOf, best, createAssessor, describe, iSaidToday, mafiaInterest, mustSpeakUp, percent, reasonAgainst, standsOut,
  uncertainty, votesAgainst, weighted,
} from './mind/situation.ts';
import type { Choice, Situation } from './mind/situation.ts';
import { closeCall, temperamentOf } from './temperament.ts';
import type { Temperament } from './temperament.ts';
import { converse } from './talk.ts';
import type { ThinkingAgent, Thought } from './thinking.ts';

const WORTH_SHOOTING = 0.02;

/** Plays any town role: works out who is who, then follows a decision tree for each choice. */
export function createTownBot(gameSeed: number, seat: PlayerId, onThought?: (t: Thought) => void): ThinkingAgent {
  const source: Rng = { rng: mixSeed(gameSeed, seat, 0x70e4) };
  const temper = temperamentOf(source);
  const assess = createAssessor();

  function decide(view: PlayerView, decision: Decision): Response {
    const s = assess(view);
    const note = (why: string) =>
      onThought?.({ player: view.me, day: view.day, about: decision.kind, why, team: s.beliefs.team });
    switch (decision.kind) {
      case 'night': {
        const { pick, why } = chooseTarget(s, decision.targets, temper, source);
        note(why);
        return { kind: 'night', target: pick };
      }
      case 'speak': {
        const { pick, why } = chooseWords(s, temper, source);
        note(why);
        const open = s.file.testimony[view.me]!.claims.length > 0 || temper.blunt;
        const lastNight = open ? testify(s, Infinity).filter((x) => 'night' in x && x.night === view.day) : [];
        return { kind: 'speak', statements: converse(pick, { s, temper, source, friends: [], lastNight }, decision.maxStatements) };
      }
      case 'defend':
        note('I am on trial, so I tell the town everything I know');
        return { kind: 'defend', statements: testify(s, decision.maxStatements) };
      case 'nominate': {
        const { pick, why } = chooseNominee(s, decision.candidates, temper);
        note(why);
        return { kind: 'nominate', target: pick };
      }
      case 'judge': {
        const { pick, why } = chooseVerdict(s, decision.accused, temper);
        note(why);
        return { kind: 'judge', verdict: pick };
      }
    }
  }

  return {
    decide,
    memory: () => ({ rng: source.rng }),
    recall(memory) {
      source.rng = memory.rng;
    },
    beliefs: (view) => assess(view).beliefs,
    writeWill: (view) => testify({ view, file: readCase(view) }, Infinity).map((x) => (x.type === 'reveal' ? { type: 'claim', role: 'Mayor' } : x)),
  };
}

// --- Night ---------------------------------------------------------------

function chooseTarget(s: Situation, targets: PlayerId[], temper: Temperament, source: Rng): Choice<PlayerId | null> {
  const { beliefs, names, view } = s;
  if (targets.length === 0) return { pick: null, why: 'There is nobody I can visit' };
  const quiet = view.day < view.firstKillNight;
  const others = targets.filter((id) => id !== view.me);
  /** Usually the most telling target, but not always: a town that always looked in the same place would be easy to fool. */
  const study = (score: (id: PlayerId) => number) => closeCall(targets, score, { ...temper, whim: temper.whim * 3 }, source);
  const eitherWay = (chance: number) => uncertainty([chance, 1 - chance]);

  switch (view.myRole) {
    case 'Sheriff':
    case 'Gunsmith': {
      const flag = view.myRole === 'Sheriff' ? 'suspicious' : 'armed';
      const caught = (id: PlayerId) => view.roleList.reduce((sum, r) => (ROLES[r].side !== 'town' && ROLES[r][flag] ? sum + beliefs.role(id, r) : sum), 0);
      const pick = study((id) => eitherWay(caught(id)));
      return { pick, why: `Checking ${names[pick]} tells me the most` };
    }
    case 'Investigator':
    case 'Tracker':
    case 'Detective': {
      const pick = study((id) => uncertainty([beliefs.threat[id]!, beliefs.team.town[id]!, beliefs.team.jester[id]! + beliefs.team.loner[id]!]));
      return { pick, why: `${names[pick]} is the player I am least sure about` };
    }
    case 'Doctor':
    case 'Bodyguard':
    case 'Locksmith':
    case 'Lookout': {
      const sick = view.events.flatMap((e) => (e.type === 'ill' && e.day === view.day - 1 && targets.includes(e.player) ? [e.player] : []))[0];
      if (view.myRole === 'Doctor' && sick !== undefined && beliefs.team.town[sick]! > 0.3) {
        return { pick: sick, why: `${sick === view.me ? 'I have' : `${names[sick]} has`} been poisoned, and only I can help` };
      }
      // Before the killing starts, protecting myself would waste my only chance to.
      const pick = weighted(quiet && others.length > 0 ? others : targets, (id) => mafiaInterest(s, id) ** 2, source);
      if (quiet) return { pick, why: `Nobody can be attacked tonight, so visiting ${names[pick]} is just practice` };
      const verb = { Doctor: 'protect', Bodyguard: 'guard', Locksmith: 'lock up the house of', Lookout: 'watch' }[view.myRole];
      return { pick, why: `The Mafia may well go for ${pick === view.me ? 'me, so I protect myself' : `${names[pick]}, so I ${verb} them`}` };
    }
    case 'Jailer':
    case 'Escort': {
      if (quiet) {
        // No kill to stop, and a block could only get in the way of a town member.
        return { pick: null, why: 'Nobody can be attacked tonight, so I stay out of the way' };
      }
      const killer = (id: PlayerId) => killerChance(s, id);
      const pick = closeCall(targets, killer, { ...temper, whim: temper.whim * 2 }, source);
      return { pick, why: `${names[pick]} could well be the killer (${percent(killer(pick))}), so I ${view.myRole === 'Jailer' ? 'lock them up' : 'keep them busy'}` };
    }
    case 'Vigilante': {
      const count = headcount(view);
      const gain = (id: PlayerId) => gainFromDeath(count, beliefs, id, 'shot');
      const pick = best(targets, gain, source);
      if (gain(pick) < temper.caution * WORTH_SHOOTING) return { pick: null, why: `Not sure enough to shoot anyone. Best guess: ${describe(s, pick)}` };
      return { pick, why: `Shooting ${describe(s, pick)}` };
    }
    case 'Veteran': {
      if (quiet) return { pick: null, why: 'Nobody can attack me tonight, so I save my strength' };
      // Friends may visit too, so only expect trouble when I am worth attacking.
      const exposed = s.file.testimony[view.me]!.claims.length === 0 ? 0.3 : 0.15;
      if (random(source) < exposed) return { pick: view.me, why: 'I have a feeling someone will come for me tonight' };
      return { pick: null, why: 'I keep my powder dry tonight' };
    }
    default:
      throw new Error(`${view.myRole} is not a town role with a night action`);
  }
}

function killerChance({ beliefs, file, view }: Situation, id: PlayerId): number {
  const killer = killerRoleOn(file, view.day, view);
  return (killer ? beliefs.role(id, killer) : 0) + beliefs.role(id, 'Serial Killer');
}

// --- Day: talking --------------------------------------------------------

function chooseWords(s: Situation, temper: Temperament, source: Rng): Choice<Statement[]> {
  const { view, file, names } = s;
  const mine = file.testimony[view.me]!;

  // Not always the very top suspect: people differ on close calls.
  const top = s.suspects.length > 0 ? closeCall(s.suspects, (x) => x.gain, temper, source) : undefined;
  const accusation: Statement[] = [];
  if (top && top.gain > temper.caution * s.worthwhile && standsOut(s, top.id) && !iSaidToday(view, (st) => st.type === 'accuse' && st.target === top.id)) {
    accusation.push({ type: 'accuse', target: top.id, reason: reasonAgainst(s, top.id, file.myReports.some((r) => implicates(s, r).includes(top.id))) });
  }
  if (view.myRole === 'Mayor' && !mine.claims.includes('Mayor')) {
    const impostor = s.others.some((id) => file.testimony[id]!.claims.includes('Mayor'));
    const useful = top !== undefined && top.gain > 0.12;
    if (impostor || useful || mustSpeakUp(view, view.me) || (view.day >= 3 && random(source) < 0.4)) {
      return { pick: [{ type: 'reveal' }, ...accusation], why: 'The town needs my votes now, so I show them who I am' };
    }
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
    if (mustSpeakUp(view, view.me)) {
      const why = accusersOf(view, view.me).size >= 2 ? 'The town is turning on me' : 'It is time to be open';
      return { pick: testify(s, 3), why: `${why}, so I claim my role` };
    }

    const proof = file.myReports.find((r) => implicates(s, r).length > 0);
    if (proof) {
      const culprit = implicates(s, proof)[0]!;
      if (view.roundsLeft! > 0 && !temper.blunt) {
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

  const pressed = s.others.find(
    (id) => accusersOf(view, id).size >= 2 && s.beliefs.team.town[id]! > 0.85 && !mine.defended.has(id),
  );
  if (pressed !== undefined) {
    return { pick: [{ type: 'defend', target: pressed, reason: 'hunch' }], why: `${names[pressed]} is under fire, and I trust them` };
  }

  // Nobody stands out, so press whoever is least accounted for.
  const silent = s.suspects.filter(({ id }) => file.testimony[id]!.claims.length === 0 && s.beliefs.team.town[id]! < 0.9);
  const target = silent.length > 0 ? closeCall(silent, ({ id }) => 1 - s.beliefs.team.town[id]!, temper, source).id : undefined;
  if (target !== undefined && random(source) < temper.talkative && !iSaidToday(view, (st) => st.type === 'ask')) {
    return { pick: [{ type: 'ask', target, question: 'role' }], why: `I want to hear from ${names[target]}` };
  }
  return { pick: [], why: 'I have nothing useful to add' };
}

/** Living players that one of my results gives me good reason to suspect. */
function implicates(s: Situation, r: Report): PlayerId[] {
  const f = r.finding;
  let named: PlayerId[] = [];
  const murdered = (id: PlayerId) => nightDeath(s.file, id, r.night).some((c) => c === 'mafia' || c === 'killer');
  const quietNight = r.night >= s.view.firstKillNight && !mafiaKilledOn(s.file, r.night);
  if (points(r) || f.by === 'Investigator') named = [r.target];
  if (f.by === 'Lookout' && murdered(r.target)) named = f.visitors;
  if (f.by === 'Tracker' && f.visited !== null && murdered(f.visited)) named = [r.target];
  if ((f.by === 'Escort' || f.by === 'Jailer') && quietNight) named = [r.target];
  return named.filter((id) => s.view.players[id]!.alive && s.beliefs.threat[id]! > 0.5);
}

/** Whether a finding speaks against its target all by itself. */
function points({ finding: f }: Report): boolean {
  return (f.by === 'Sheriff' && f.suspicious) || (f.by === 'Gunsmith' && f.armed) || (f.by === 'Psychic' && !f.good);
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
  const damning = (r: Report) => (points(r) ? 1 : 0);
  const reports = [...s.file.myReports].sort((a, b) => damning(b) - damning(a) || b.night - a.night);
  return [
    (s.view.myRole === 'Mayor' ? { type: 'reveal' } : { type: 'claim', role: s.view.myRole }) as Statement,
    ...reports.map((r): Statement => ({ type: 'report', ...r })),
    ...[...s.file.blockedNights].map((night): Statement => ({ type: 'blocked', night })),
  ].slice(0, limit);
}

// --- Day: voting ---------------------------------------------------------

function chooseNominee(s: Situation, candidates: PlayerId[], temper: Temperament): Choice<PlayerId | null> {
  const worthwhile = s.suspects.filter(({ id, gain }) => candidates.includes(id) && gain > temper.caution * s.worthwhile);
  if (worthwhile.length === 0) return { pick: null, why: 'Nobody is worth the risk of a trial' };
  // A slightly weaker suspect who can actually be convicted beats a lone vote.
  const needed = votesNeededFor(s.others.length + 1);
  const { id } = worthwhile.reduce((a, b) => {
    const score = (x: typeof a) => x.gain * (1 + (temper.follower * votesAgainst(s.view, x.id)) / needed);
    return score(b) > score(a) ? b : a;
  });
  return { pick: id, why: `Voting for ${describe(s, id)}` };
}

function chooseVerdict(s: Situation, accused: PlayerId, temper: Temperament): Choice<Verdict> {
  const gain = s.suspects.find((x) => x.id === accused)!.gain;
  if (gain > (temper.caution - 1) * 0.02) return { pick: 'guilty', why: `Convicting ${describe(s, accused)}` };
  return { pick: 'innocent', why: `Sparing ${describe(s, accused)}: it is not worth the risk` };
}

