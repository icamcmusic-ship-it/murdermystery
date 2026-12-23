import { PASSIVE, ROLES, STAYS_HOME, UNBLOCKABLE, VISION_ACCURACY } from '../../engine/index.ts';
import type { DeathCause, PlayerId, PlayerView, Role } from '../../engine/index.ts';
import { Weights } from './weights.ts';
import {
  changedStory, coverChance, diedBefore, frameChance, killerRoleOn, mafiaKilledOn, nightDeath,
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
  /** An evil player claiming some town role or other, spread over the ones on the list. */
  evilFalseClaim: 1.1,
  /** Owning up to a role outside the town. Harmless loners do it now and then. */
  lonerOwnsUp: 0.35,
  jesterAdmitsEvil: 0.2,
  othersAdmitEvil: 0.01,
  /** Pretending to be a harmless loner. */
  evilPosesAsLoner: 0.03,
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

/** Deaths that a protector, lock or cell would have prevented. */
const PREVENTABLE: readonly DeathCause[] = ['mafia', 'vigilante', 'killer'];

export function weighEvidence(view: PlayerView, file: CaseFile): Weights {
  const weights = new Weights(view.players.length, view.roleList);
  weighPlainFacts(weights, view, file);
  // My own results are certain. What I said about them in public adds nothing.
  for (const r of file.myReports) weighReport(weights, view, file, view.me, r, 0);
  for (const { id } of view.players) {
    if (id === view.me) continue;
    weighClaims(weights, view, file, id);
    for (const r of file.testimony[id]!.reports) {
      weighReport(weights, view, file, id, r, HABITS.townMisreports);
      weighAgainstMyNight(weights, view, file, id, r);
    }
  }
  weighClashes(weights, view, file);
  weighBehaviour(weights, view, file);
  return weights;
}

/** Things that follow straight from the rules. */
function weighPlainFacts(weights: Weights, view: PlayerView, file: CaseFile): void {
  // The Mafia never poison or silence each other.
  for (const id of file.harmed) weights.one(id, (role) => (isMafia(role) ? 0 : 1));
  for (const [id, role] of file.uncovered) weights.one(id, (r) => (r === role ? 1 : 0));
  if (file.mark !== null) weights.one(file.mark, (role) => (isTown(role) ? 1 : 0));
  for (const s of file.scouted) {
    for (const { id, role } of view.players) {
      if (role !== null || id === s.target || diedBefore(file, id, s.night)) continue;
      const seen = s.visitors.includes(id);
      weights.one(id, (r) => (seen ? visitWeight(view, file, s, r, s.visitors.length) : absenceWeight(view, file, s, r)));
    }
  }
}

function weighClaims(weights: Weights, view: PlayerView, file: CaseFile, id: PlayerId): void {
  const t = file.testimony[id]!;
  const perRole = HABITS.evilFalseClaim / view.roleList.filter(isTown).length;
  t.claims.forEach((claimed, i) => {
    weights.one(id, (role) => {
      if (i > 0) return isTown(role) ? HABITS.townChangesStory : 0.5;
      if (!isTown(claimed)) return ownsUp(role, claimed);
      if (role === claimed) return HABITS.honestClaim;
      return isTown(role) ? HABITS.townFalseClaim : perRole;
    });
  });
  if (changedStory(t)) weights.one(id, (role) => (isTown(role) ? HABITS.townChangesStory : 0.5));
}

function ownsUp(role: Role, claimed: Role): number {
  if (ROLES[claimed].team !== 'loner') return role === 'Jester' ? HABITS.jesterAdmitsEvil : HABITS.othersAdmitEvil;
  if (role === claimed) return HABITS.lonerOwnsUp;
  return isTown(role) ? 0.002 : HABITS.evilPosesAsLoner;
}

/**
 * Weighs one night report. If the reporter really holds the role, the game's
 * rules say how likely the finding was; `floor` allows for them misreporting.
 * If not, the finding was invented.
 */
function weighReport(weights: Weights, view: PlayerView, file: CaseFile, reporter: PlayerId, r: Report, floor: number): void {
  const by = r.finding.by;
  const invented = inventor(file, r);
  weights.two(reporter, r.target, (role, target) =>
    role === by ? Math.max(floor, chanceIfTrue(view, file, r, target)) : invented(role, target),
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
  const killer = killerRoleOn(file, r.night, view);
  const framed = isMafia(target) ? 0 : frameChance(file, r.night, view);
  const covered = isMafia(target) ? coverChance(file, r.night, view) : 0;
  const died = nightDeath(file, r.target, r.night);
  const murdered = died.some((c) => PREVENTABLE.includes(c));
  const looks = (guilty: boolean) => (guilty ? 1 - covered : framed);
  switch (f.by) {
    case 'Sheriff':
      return f.suspicious ? looks(ROLES[target].suspicious) : 1 - looks(ROLES[target].suspicious);
    case 'Gunsmith':
      return f.armed ? looks(ROLES[target].armed) : 1 - looks(ROLES[target].armed);
    case 'Investigator': {
      const real = ROLES[target].clue === f.clue ? 1 - framed - covered : 0;
      return real + (f.clue === ROLES.Framer.clue ? framed : 0) + (f.clue === ROLES.Villager.clue ? covered : 0);
    }
    case 'Psychic':
      return isTown(target) === f.good ? VISION_ACCURACY : 1 - VISION_ACCURACY;
    case 'Detective':
      return f.active ? outing(view, file, r.night, target) : 1 - outing(view, file, r.night, target);
    case 'Tracker': {
      const out = outing(view, file, r.night, target);
      if (f.visited === null) return 1 - out;
      return out * visitWeight(view, file, { night: r.night, target: f.visited }, target, 1);
    }
    case 'Spy': {
      // The Mafia certainly called on anyone they killed.
      const { visited } = f;
      const missed = [...file.deaths].some(([id, d]) => d.day === r.night && d.causes.includes('mafia') && !visited.includes(id));
      return missed ? 0 : 1;
    }
    case 'Doctor':
      if (murdered) return 0;
      if (!f.saved) return 0.9;
      if (r.night === 1 && (killer === null || isMafia(target) || mafiaKilledOn(file, 1))) return 0.01;
      return isMafia(target) || mafiaKilledOn(file, r.night) ? 0.04 : 0.15;
    case 'Bodyguard':
    case 'Locksmith':
      return murdered ? 0 : 1;
    case 'Jailer':
    case 'Escort': {
      if (f.by === 'Jailer' && murdered) return 0;
      if (UNBLOCKABLE.has(target)) return 1;
      const lone = view.roleList.includes('Serial Killer') && r.night >= view.firstKillNight;
      if (lone && target === 'Serial Killer') return killedOn(file, r.night, 'killer') ? 0 : 2.5;
      // Someone attacked, but there is no telling who.
      if (killedOn(file, r.night, 'guarding')) return 1;
      // Blocking the killer stops the kill, so a quiet night points at the target.
      if (target === killer) return mafiaKilledOn(file, r.night) ? 0 : 5;
      return killer === null || mafiaKilledOn(file, r.night) ? 1.05 : 0.75;
    }
    case 'Vigilante':
      if (r.night === 1) return 0;
      if (died.includes('vigilante')) return 1;
      return murdered ? 0.02 : 0.1;
    case 'Veteran':
      return killedOn(file, r.night, 'veteran') ? 1.5 : 0.9;
    case 'Lookout':
      return 1;
  }
}

function killedOn(file: CaseFile, night: number, cause: DeathCause): boolean {
  return [...file.deaths.values()].some((d) => d.day === night && d.causes.includes(cause));
}

/** Returns the chance that a liar would invent this finding about a player with some role. */
function inventor(file: CaseFile, r: Report): (liar: Role, target: Role) => number {
  const f = r.finding;
  const accuses = (guilty: boolean) => (liar: Role, target: Role) => {
    const chance = isMafia(liar) && isMafia(target) ? HABITS.mafiaFramesTeammate : HABITS.mafiaFramesOther;
    return guilty ? chance : 1 - chance;
  };
  const always = (chance: number) => () => chance;
  switch (f.by) {
    case 'Sheriff':
      return accuses(f.suspicious);
    case 'Gunsmith':
      return accuses(f.armed);
    case 'Psychic':
      return accuses(!f.good);
    case 'Investigator':
      return always(0.25);
    case 'Detective':
      return always(0.5);
    case 'Tracker':
      return always(f.visited === null ? 0.4 : 0.6);
    case 'Doctor':
      return always(f.saved ? 0.15 : 0.85);
    case 'Veteran':
      // Hard to fake when the bodies are really there.
      return always(killedOn(file, r.night, 'veteran') ? 0.1 : 0.3);
    case 'Vigilante':
      return always(nightDeath(file, r.target, r.night).includes('vigilante') ? 0.6 : 0.2);
    default:
      return always(1);
  }
}

/** The chance that someone with this role left their house on a night. */
function outing(view: PlayerView, file: CaseFile, night: number, role: Role): number {
  if (role === killerRoleOn(file, night, view)) return mafiaKilledOn(file, night) ? 0.97 : 0.6;
  const { ability, from = 1, charges } = ROLES[role];
  if (ability === null || STAYS_HOME.has(ability) || PASSIVE.has(ability) || night < from || role === 'Godfather') return 0.01;
  if (role === 'Mafioso') return 0.01;
  if (role === 'Serial Killer') return night < view.firstKillNight ? 0.01 : killedOn(file, night, 'killer') ? 0.97 : 0.4;
  if (role === 'Vigilante') return 0.3;
  if (role === 'Poisoner') return night < view.firstKillNight ? 0.01 : 0.5;
  if (role === 'Lawyer') return 0.6;
  return charges !== undefined ? 0.4 : 0.88;
}

/** How well a role explains being seen at the target's house, against a typical town role (1). */
function visitWeight(view: PlayerView, file: CaseFile, r: { night: number; target: PlayerId }, visitor: Role, visitorCount: number): number {
  const died = nightDeath(file, r.target, r.night);
  const murdered = died.some((c) => PREVENTABLE.includes(c));
  // If nobody died, a protector stopped the attack: another visitor, or the target themselves.
  const failedAttack = murdered ? 0.02 : visitorCount > 1 ? 0.5 : 0.1;
  if (visitor === killerRoleOn(file, r.night, view)) return died.includes('mafia') ? 8 : failedAttack;
  if (outing(view, file, r.night, visitor) < 0.02) return 0;
  switch (visitor) {
    case 'Serial Killer':
      return died.includes('killer') ? 8 : failedAttack;
    case 'Vigilante':
      return died.includes('vigilante') ? 8 : failedAttack;
    case 'Doctor':
    case 'Jailer':
    case 'Locksmith':
    case 'Bodyguard':
      return murdered ? 0 : 1.4;
    default:
      return isMafia(visitor) ? 1.2 : 1;
  }
}

/** Whoever killed the target must have been seen there. */
function absenceWeight(view: PlayerView, file: CaseFile, r: { night: number; target: PlayerId }, absent: Role): number {
  const died = nightDeath(file, r.target, r.night);
  if (died.includes('mafia') && absent === killerRoleOn(file, r.night, view)) return 0;
  if (died.includes('vigilante') && absent === 'Vigilante') return 0;
  if (died.includes('killer') && absent === 'Serial Killer') return 0;
  return 1;
}

/** Checks what someone says they did to me against what I know happened. */
function weighAgainstMyNight(weights: Weights, view: PlayerView, file: CaseFile, id: PlayerId, r: Report): void {
  if (r.target !== view.me) return;
  const by = r.finding.by;
  const lying = () => weights.one(id, (role) => (role === by ? HABITS.townMisreports : 1));
  if ((by === 'Escort' || by === 'Jailer') && !UNBLOCKABLE.has(view.myRole) && !file.blockedNights.has(r.night)) lying();
  if (r.finding.by === 'Tracker' || r.finding.by === 'Detective') {
    const mine = file.myReports.find((x) => x.night === r.night);
    if (mine && clash(r, view.me, mine)) lying();
  }
  if (r.finding.by === 'Doctor') {
    const saved = file.savedNights.has(r.night);
    if (r.finding.saved && !saved) lying();
    // Only a protector and the attackers know about a failed attack.
    else if (r.finding.saved) weights.one(id, (role) => (role === by ? 1 : isMafia(role) ? 0.15 : 0.02));
  }
}

/** The house a reporter was at, or null if they stayed home. */
function whereabouts(reporter: PlayerId, r: Report): PlayerId | null {
  const { by } = r.finding;
  return by === 'Spy' || by === 'Psychic' || by === 'Veteran' || r.target === reporter ? null : r.target;
}

/** Pairs of stories that cannot both be true. */
function weighClashes(weights: Weights, view: PlayerView, file: CaseFile): void {
  for (const { id: a } of view.players) {
    const reports = a === view.me ? file.myReports : file.testimony[a]!.reports;
    for (const r of reports) {
      const by = r.finding.by;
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
  const place = whereabouts(other, theirs);
  switch (r.finding.by) {
    case 'Escort':
    case 'Jailer':
      return r.target === other && !UNBLOCKABLE.has(theirs.finding.by);
    case 'Tracker':
      return r.target === other && r.finding.visited !== place;
    case 'Detective':
      return r.target === other && r.finding.active !== (place !== null);
    case 'Lookout':
      // They were at one house and seen at another, or were not seen where they say they were.
      return r.target !== other && r.finding.visitors.includes(other) !== (place === r.target);
    default:
      return false;
  }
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
