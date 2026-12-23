import { KILLER_ORDER, ROLES } from '../../engine/index.ts';
import type { DeathCause, Finding, PlayerId, PlayerView, Role, Statement, Verdict } from '../../engine/index.ts';

export interface Report {
  night: number;
  target: PlayerId;
  finding: Finding;
}

/** What one player has said in public, their will included. Repeats are dropped. */
export interface Testimony {
  /** Distinct roles claimed, in order. Reporting a result counts as claiming its role. */
  claims: Role[];
  reports: Report[];
  blockedNights: number[];
  accused: Set<PlayerId>;
  /** The accusations said to rest on a night result. */
  accusedOnResult: Set<PlayerId>;
  defended: Set<PlayerId>;
}

export interface Death {
  day: number;
  role: Role;
  causes: DeathCause[];
}

/** The game so far as one player knows it, organised for reasoning. */
export interface CaseFile {
  testimony: Testimony[];
  deaths: Map<PlayerId, Death>;
  ballots: { accused: PlayerId; votes: { player: PlayerId; verdict: Verdict }[] }[];
  /** My own results, which I know to be true. */
  myReports: Report[];
  savedNights: Set<number>;
  blockedNights: Set<number>;
  /** Roles a Consigliere has uncovered. */
  uncovered: Map<PlayerId, Role>;
  /** What a teammate saw while scouting: houses and their visitors. */
  scouted: { night: number; target: PlayerId; visitors: PlayerId[] }[];
  /** Players that the Mafia poisoned or silenced, so they can't be Mafia. */
  harmed: Set<PlayerId>;
  /** My target or ward, who is certainly with the town. */
  mark: PlayerId | null;
}

export function readCase(view: PlayerView): CaseFile {
  const file: CaseFile = {
    testimony: view.players.map(() => ({
      claims: [], reports: [], blockedNights: [], accused: new Set(), accusedOnResult: new Set(), defended: new Set(),
    })),
    deaths: new Map(),
    ballots: [],
    myReports: [],
    savedNights: new Set(),
    blockedNights: new Set(),
    uncovered: new Map(),
    scouted: [],
    harmed: new Set(),
    mark: null,
  };
  for (const e of view.events) {
    switch (e.type) {
      case 'said':
        hear(file.testimony[e.player]!, e.statement);
        break;
      case 'death':
        file.deaths.set(e.player, { day: e.day, role: e.role, causes: e.causes });
        for (const s of e.will) hear(file.testimony[e.player]!, s);
        break;
      case 'verdict':
        file.ballots.push({ accused: e.accused, votes: e.ballots });
        break;
      case 'result':
        file.myReports.push({ night: e.night, target: e.target, finding: e.finding });
        break;
      case 'mafiaAction':
        if (e.role) file.uncovered.set(e.target, e.role);
        if (e.visitors) file.scouted.push({ night: e.night, target: e.target, visitors: e.visitors });
        break;
      case 'ill':
      case 'silenced':
        file.harmed.add(e.player);
        break;
      case 'mark':
        file.mark = e.target;
        break;
      case 'wasSaved':
        file.savedNights.add(e.night);
        break;
      case 'wasBlocked':
        file.blockedNights.add(e.night);
        break;
    }
  }
  return file;
}

function hear(t: Testimony, s: Statement): void {
  const claim = (role: Role) => {
    if (!t.claims.includes(role)) t.claims.push(role);
  };
  switch (s.type) {
    case 'claim':
      claim(s.role);
      break;
    case 'counter':
      claim(s.role);
      t.accused.add(s.target);
      break;
    case 'report':
      claim(s.finding.by);
      if (!t.reports.some((r) => sameReport(r, s))) t.reports.push({ night: s.night, target: s.target, finding: s.finding });
      break;
    case 'blocked':
      if (!t.blockedNights.includes(s.night)) t.blockedNights.push(s.night);
      break;
    case 'accuse':
      t.accused.add(s.target);
      if (s.reason === 'result') t.accusedOnResult.add(s.target);
      break;
    case 'doubt':
    case 'urge':
      t.accused.add(s.target);
      break;
    case 'link':
      t.accused.add(s.target);
      t.accused.add(s.other);
      break;
    case 'defend':
    case 'believe':
      t.defended.add(s.target);
      break;
    case 'reveal':
      claim('Mayor');
      break;
  }
}

export function sameReport(a: Report, b: Report): boolean {
  return a.night === b.night && a.target === b.target && JSON.stringify(a.finding) === JSON.stringify(b.finding);
}

/** Two different accounts of one night. An honest player never gives these. */
export function changedStory(t: Testimony): boolean {
  const nights = [...t.reports.map((r) => r.night), ...t.blockedNights];
  return new Set(nights).size < nights.length;
}

export function diedBefore(file: CaseFile, id: PlayerId, night: number): boolean {
  const death = file.deaths.get(id);
  return death !== undefined && death.day < night;
}

/** How a player died during a night, or an empty list. */
export function nightDeath(file: CaseFile, id: PlayerId, night: number): DeathCause[] {
  const death = file.deaths.get(id);
  return death?.day === night ? death.causes.filter((c) => c !== 'execution') : [];
}

export function mafiaKilledOn(file: CaseFile, night: number): boolean {
  return [...file.deaths.values()].some((d) => d.day === night && d.causes.includes('mafia'));
}

function roleAliveOn(file: CaseFile, role: Role, night: number): boolean {
  return ![...file.deaths.values()].some((d) => d.role === role && d.day < night);
}

/** Which role was doing the killing that night, if any. Public, because deaths reveal roles. */
export function killerRoleOn(file: CaseFile, night: number, view: PlayerView): Role | null {
  if (night < view.firstKillNight) return null;
  return KILLER_ORDER.find((r) => view.roleList.includes(r) && roleAliveOn(file, r, night)) ?? null;
}

/** The chance that one particular non-Mafia player was framed that night. */
export function frameChance(file: CaseFile, night: number, view: PlayerView): number {
  if (!view.roleList.includes('Framer') || !roleAliveOn(file, 'Framer', night)) return 0;
  if (killerRoleOn(file, night, view) === 'Framer') return 0;
  const targets = view.players.filter((p) => !diedBefore(file, p.id, night)).length - mafiaAliveOn(file, night, view);
  return 1 / Math.max(targets, 2);
}

/** The chance that one particular Mafia member had the Lawyer's help that night. */
export function coverChance(file: CaseFile, night: number, view: PlayerView): number {
  if (!view.roleList.includes('Lawyer') || !roleAliveOn(file, 'Lawyer', night)) return 0;
  if (killerRoleOn(file, night, view) === 'Lawyer') return 0;
  return 1 / Math.max(mafiaAliveOn(file, night, view), 1);
}

function mafiaAliveOn(file: CaseFile, night: number, view: PlayerView): number {
  return view.roleList.filter((r) => ROLES[r].side === 'mafia' && roleAliveOn(file, r, night)).length;
}
