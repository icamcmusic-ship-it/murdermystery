import { ROLES } from '../../engine/index.ts';
import type { PlayerId, PlayerView, Role } from '../../engine/index.ts';
import { Weights } from './weights.ts';
import {
  changedStory, diedBefore, frameChance, killerRoleOn, mafiaKilledOn, nightDeath,
} from './casefile.ts';
import type { CaseFile, Report } from './casefile.ts';

/**
 * How likely each kind of behaviour is, by who is doing it. These are
 * judgements about people, not rules of the game, so none of them is 0:
 * a player can always surprise you.
 */
const HABITS = {
  /** Claiming your real role, given that you claim something. */
  honestClaim: 0.9,
  /** A town member claiming a role they don't have. */
  townFalseClaim: 0.02,
  /** An evil player claiming one particular town role. */
  evilFalseClaim: 0.16,
  /** Admitting to an evil role: a Jester might, others hardly ever. */
  jesterAdmitsEvil: 0.2,
  othersAdmitEvil: 0.01,
  /** A town member claiming a second role, or giving two accounts of one night. */
  townChangesStory: 0.04,
  /** A true town result being misreported. */
  townMisreports: 0.02,
  /** A Mafia member calling a teammate suspicious, against calling anyone else that. */
  mafiaFramesTeammate: 0.15,
  mafiaFramesOther: 0.5,
} as const;

const isMafia = (r: Role) => ROLES[r].side === 'mafia';
const isTown = (r: Role) => ROLES[r].side === 'town';

export function weighEvidence(view: PlayerView, file: CaseFile): Weights {
  const weights = new Weights(view.players.length);
  // My own results are certain. What I said about them in public adds nothing.
  for (const r of file.myReports) weighReport(weights, view, file, view.me, r, 0);
  for (const { id } of view.players) {
    if (id === view.me) continue;
    weighClaims(weights, file, id);
    for (const r of file.testimony[id]!.reports) {
      weighReport(weights, view, file, id, r, HABITS.townMisreports);
      weighAgainstMyNight(weights, view, file, id, r);
    }
  }
  weighClashes(weights, view, file);
  weighBehaviour(weights, view, file);
  return weights;
}

function weighClaims(weights: Weights, file: CaseFile, id: PlayerId): void {
  const t = file.testimony[id]!;
  t.claims.forEach((claimed, i) => {
    weights.one(id, (role) => {
      if (i > 0) return isTown(role) ? HABITS.townChangesStory : 0.5;
      if (!isTown(claimed)) return role === 'Jester' ? HABITS.jesterAdmitsEvil : HABITS.othersAdmitEvil;
      if (role === claimed) return HABITS.honestClaim;
      return isTown(role) ? HABITS.townFalseClaim : HABITS.evilFalseClaim;
    });
  });
  if (changedStory(t)) weights.one(id, (role) => (isTown(role) ? HABITS.townChangesStory : 0.5));
}

/**
 * Weighs one night report. If the reporter really holds the role, the game's
 * rules say how likely the finding was; `floor` allows for them misreporting.
 * If not, the finding was invented.
 */
function weighReport(weights: Weights, view: PlayerView, file: CaseFile, reporter: PlayerId, r: Report, floor: number): void {
  const by = r.finding.by;
  weights.two(reporter, r.target, (role, target) =>
    role === by ? Math.max(floor, chanceIfTrue(view, file, r, target)) : chanceIfInvented(r, role, target),
  );
  if (r.finding.by !== 'Lookout') return;
  const { visitors } = r.finding;
  for (const { id } of view.players) {
    if (id === reporter || id === r.target || diedBefore(file, id, r.night)) continue;
    const seen = visitors.includes(id);
    weights.two(reporter, id, (role, other) => {
      if (role !== 'Lookout') return 1;
      return Math.max(floor, seen ? visitWeight(view, file, r, other, visitors.length) : absenceWeight(view, file, r, other));
    });
  }
}

/** The chance of a finding, if it is genuine, given the target's role. */
function chanceIfTrue(view: PlayerView, file: CaseFile, r: Report, target: Role): number {
  const f = r.finding;
  const killer = killerRoleOn(file, r.night, view.roleList);
  const framed = isMafia(target) ? 0 : frameChance(file, r.night, view);
  const died = nightDeath(file, r.target, r.night);
  switch (f.by) {
    case 'Sheriff': {
      const suspicious = isMafia(target) && target !== 'Godfather' ? 1 : framed;
      return f.suspicious ? suspicious : 1 - suspicious;
    }
    case 'Investigator': {
      const real = ROLES[target].clue === f.clue ? 1 - framed : 0;
      return real + (f.clue === ROLES.Framer.clue ? framed : 0);
    }
    case 'Doctor':
      // A protected player cannot die, and the only night 1 attackers are the Mafia.
      if (died.length > 0) return 0;
      if (!f.saved) return 0.9;
      if (r.night === 1 && (isMafia(target) || mafiaKilledOn(file, 1))) return 0;
      return isMafia(target) || mafiaKilledOn(file, r.night) ? 0.02 : 0.15;
    case 'Escort':
      // Blocking the killer stops the kill, so a quiet night points at the target.
      if (target === killer) return mafiaKilledOn(file, r.night) ? 0 : 5;
      return mafiaKilledOn(file, r.night) ? 1.05 : 0.75;
    case 'Vigilante':
      if (r.night === 1) return 0;
      if (died.includes('vigilante')) return 1;
      return died.length > 0 ? 0 : 0.1;
    case 'Lookout':
      return 1;
  }
}

/** The chance that a liar would invent this finding about a player with this role. */
function chanceIfInvented(r: Report, liar: Role, target: Role): number {
  switch (r.finding.by) {
    case 'Sheriff': {
      const suspicious = isMafia(liar) && isMafia(target) ? HABITS.mafiaFramesTeammate : HABITS.mafiaFramesOther;
      return r.finding.suspicious ? suspicious : 1 - suspicious;
    }
    case 'Investigator':
      return 1 / 3;
    case 'Doctor':
      return r.finding.saved ? 0.15 : 0.85;
    default:
      return 1;
  }
}

/** How well a role explains being seen at the target's house, against a typical town role (1). */
function visitWeight(view: PlayerView, file: CaseFile, r: Report, visitor: Role, visitorCount: number): number {
  const died = nightDeath(file, r.target, r.night);
  const killer = killerRoleOn(file, r.night, view.roleList);
  // If nobody died, a Doctor stopped the attack: another visitor, or the target protecting themselves.
  const failedAttack = died.length > 0 ? 0 : visitorCount > 1 ? 0.5 : 0.1;
  if (visitor === killer) return died.includes('mafia') ? 8 : failedAttack;
  switch (visitor) {
    case 'Jester':
    case 'Godfather':
    case 'Mafioso':
      return 0;
    case 'Vigilante':
      if (r.night === 1) return 0;
      return died.includes('vigilante') ? 8 : failedAttack;
    case 'Doctor':
      return died.length > 0 ? 0 : 1.5;
    case 'Framer':
      return 1.3;
    default:
      return 1;
  }
}

/** Whoever killed the target must have been seen there. */
function absenceWeight(view: PlayerView, file: CaseFile, r: Report, absent: Role): number {
  const died = nightDeath(file, r.target, r.night);
  if (died.includes('mafia') && absent === killerRoleOn(file, r.night, view.roleList)) return 0;
  if (died.includes('vigilante') && absent === 'Vigilante') return 0;
  return 1;
}

/** Checks what someone says they did to me against what I know happened. */
function weighAgainstMyNight(weights: Weights, view: PlayerView, file: CaseFile, id: PlayerId, r: Report): void {
  if (r.target !== view.me) return;
  const by = r.finding.by;
  if (r.finding.by === 'Escort' && view.myRole !== 'Escort' && !file.blockedNights.has(r.night)) {
    weights.one(id, (role) => (role === by ? HABITS.townMisreports : 1));
  }
  if (r.finding.by === 'Doctor') {
    const saved = file.savedNights.has(r.night);
    if (saved !== r.finding.saved) weights.one(id, (role) => (role === by ? HABITS.townMisreports : 1));
    // Only the Doctor and the attackers know about a failed attack.
    else if (saved) weights.one(id, (role) => (role === by ? 1 : isMafia(role) ? 0.15 : 0.02));
  }
}

/** Pairs of stories that cannot both be true. */
function weighClashes(weights: Weights, view: PlayerView, file: CaseFile): void {
  for (const { id: a } of view.players) {
    const reports = a === view.me ? file.myReports : file.testimony[a]!.reports;
    for (const r of reports) {
      const by = r.finding.by;
      if (by !== 'Lookout' && by !== 'Escort') continue;
      for (const { id: b } of view.players) {
        if (b === a || b === view.me) continue;
        const theirs = file.testimony[b]!.reports.find((x) => x.night === r.night);
        if (!theirs || !clash(r, b, theirs)) continue;
        weights.two(a, b, (roleA, roleB) => (roleA === by && roleB === theirs.finding.by ? HABITS.townMisreports : 1));
      }
    }
  }
}

function clash(r: Report, other: PlayerId, theirs: Report): boolean {
  if (r.finding.by === 'Escort') return r.target === other && theirs.finding.by !== 'Escort';
  if (r.finding.by !== 'Lookout' || theirs.target === other) return false;
  // They were at one house and seen at another, or were not seen where they say they were.
  return r.finding.visitors.includes(other) !== (theirs.target === r.target);
}

/** Weak hints: the Mafia tend not to attack each other in public. */
function weighBehaviour(weights: Weights, view: PlayerView, file: CaseFile): void {
  for (const { id: a } of view.players) {
    if (a === view.me) continue;
    const t = file.testimony[a]!;
    for (const b of t.accused) weights.two(a, b, (x, y) => (isMafia(x) && isMafia(y) ? 0.6 : 1));
    for (const b of t.defended) weights.two(a, b, (x, y) => (isMafia(x) && isMafia(y) ? 1.4 : 1));
    for (const b of t.accusedOnResult) weights.two(a, b, (x, y) => (isTown(x) ? (isMafia(y) ? 2 : 0.8) : 1));
  }
  for (const { accused, votes } of file.ballots) {
    for (const { player, verdict } of votes) {
      if (player === view.me || verdict === 'abstain') continue;
      const guilty = verdict === 'guilty';
      weights.two(player, accused, (voter, target) => {
        if (!isMafia(voter)) return 1;
        if (isMafia(target)) return guilty ? 0.65 : 1.5;
        return guilty ? 1.1 : 0.9;
      });
    }
  }
}
