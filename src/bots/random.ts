import { CLUES, QUESTIONS, REPORTS_ON_SELF, ROLES, TOWN_ROLES, mixSeed, pick, random, shuffle } from '../engine/index.ts';
import type {
  Agent, Decision, Finding, PlayerId, PlayerView, ReportingRole, Response, Rng, Statement, TownRole, Verdict,
} from '../engine/index.ts';

/**
 * The baseline opponent: no reasoning, only legal noise. Town members are
 * honest about their role and results; everyone else makes theirs up.
 * Later bots are measured against this one.
 */
export function createRandomBot(gameSeed: number, seat: PlayerId): Agent {
  const source: Rng = { rng: mixSeed(gameSeed, seat, 0xb07) };
  const chance = (p: number) => random(source) < p;
  let fakeRole: TownRole | null = null;

  function claimedRole(view: PlayerView): TownRole {
    const honest = TOWN_ROLES.find((r) => r === view.myRole);
    return honest ?? (fakeRole ??= pick(source, TOWN_ROLES.filter((r) => view.roleList.includes(r))));
  }

  function others(view: PlayerView): PlayerId[] {
    return view.players.filter((p) => p.alive && p.id !== view.me).map((p) => p.id);
  }

  function honestReports(view: PlayerView): Statement[] {
    return view.events.flatMap((e): Statement[] => {
      if (e.type === 'result') return [{ type: 'report', night: e.night, target: e.target, finding: e.finding }];
      if (e.type === 'wasBlocked') return [{ type: 'blocked', night: e.night }];
      return [];
    });
  }

  function madeUpFinding(view: PlayerView, by: ReportingRole, target: PlayerId): Finding {
    switch (by) {
      case 'Sheriff':
        return { by, suspicious: chance(0.4) };
      case 'Investigator':
        return { by, clue: pick(source, CLUES) };
      case 'Lookout': {
        const suspects = others(view).filter((id) => id !== target);
        return { by, visitors: suspects.length > 0 && chance(0.5) ? [pick(source, suspects)] : [] };
      }
      case 'Doctor':
        return { by, saved: chance(0.2) };
      case 'Tracker':
        return { by, visited: chance(0.5) ? view.me : null };
      case 'Detective':
        return { by, active: chance(0.5) };
      case 'Gunsmith':
        return { by, armed: chance(0.4) };
      case 'Psychic':
        return { by, good: chance(0.6) };
      case 'Spy':
        return { by, visited: [target] };
      default:
        return { by };
    }
  }

  function report(view: PlayerView): Statement | null {
    if (ROLES[view.myRole].side === 'town') {
      const known = honestReports(view);
      return known.length > 0 ? pick(source, known) : null;
    }
    const by = claimedRole(view);
    if (by === 'Mayor' || by === 'Villager' || by === 'Blacksmith' || by === 'Alchemist') return null;
    const other = pick(source, others(view));
    return { type: 'report', night: view.day, target: REPORTS_ON_SELF.has(by) ? view.me : other, finding: madeUpFinding(view, by, other) };
  }

  function chatter(view: PlayerView): Statement[] {
    const target = pick(source, others(view));
    const roll = random(source);
    if (roll < 0.35) return [];
    if (roll < 0.55) return [{ type: 'accuse', target, reason: pick(source, ['voting', 'quiet', 'hunch'] as const) }];
    if (roll < 0.65) return [{ type: 'defend', target, reason: 'hunch' }];
    if (roll < 0.8) return [{ type: 'ask', target, question: pick(source, QUESTIONS) }];
    if (roll < 0.85) return [{ type: 'counter', target, role: claimedRole(view) }];
    return defense(view);
  }

  function defense(view: PlayerView): Statement[] {
    const said = report(view);
    return [{ type: 'claim', role: claimedRole(view) }, ...(said ? [said] : [])];
  }

  /** Joins the leading candidate about half the time; otherwise votes at random or passes. */
  function nominate(view: PlayerView, candidates: PlayerId[]): PlayerId | null {
    const mine = view.votes[view.me];
    if (candidates.length === 0) return null;
    const tally = candidates.map((id) => ({ id, votes: Object.values(view.votes).filter((v) => v === id).length }));
    const leader = shuffle(source, tally).reduce((a, b) => (b.votes > a.votes ? b : a));
    if (leader.votes > 0 && chance(0.55)) return leader.id;
    if (mine !== undefined) return mine;
    return chance(0.6) ? pick(source, candidates) : null;
  }

  return {
    decide(view: PlayerView, decision: Decision): Response {
      switch (decision.kind) {
        case 'night': {
          const idle = decision.targets.length === 0 || chance(decision.ability === 'shoot' ? 0.7 : 0.05);
          return { kind: 'night', target: idle ? null : pick(source, decision.targets) };
        }
        case 'speak':
          return { kind: 'speak', statements: chatter(view) };
        case 'nominate':
          return { kind: 'nominate', target: nominate(view, decision.candidates) };
        case 'defend':
          return { kind: 'defend', statements: defense(view) };
        case 'judge':
          return { kind: 'judge', verdict: pick<Verdict>(source, ['guilty', 'guilty', 'innocent', 'innocent', 'abstain']) };
      }
    },
    writeWill(view: PlayerView): Statement[] {
      const claim: Statement = { type: 'claim', role: claimedRole(view) };
      if (ROLES[view.myRole].side !== 'town') return [claim];
      return [claim, ...honestReports(view)];
    },
  };
}
