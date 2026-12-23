import { CLUES, ROLES, TOWN_ROLES, UNBLOCKABLE, pick, random } from '../../engine/index.ts';
import type { PlayerId, PlayerView, Rng, Role, Statement, TownRole } from '../../engine/index.ts';
import { diedBefore, nightDeath } from './casefile.ts';
import type { CaseFile, Report } from './casefile.ts';

/** An identity to present to the town, usually false, and what "I" did each night. */
export interface Story {
  role: Role;
  reports: Report[];
}

/** Town roles I could still pretend to have, sticking to any claim I have already made. */
export function rolesToFake(view: PlayerView, file: CaseFile): TownRole[] {
  const claimed = file.testimony[view.me]!.claims.at(-1);
  const revealed = new Set([...file.deaths.values()].map((d) => d.role));
  const teammates = view.players.filter((p) => p.role !== null && p.alive && p.id !== view.me);
  const taken = new Set(teammates.flatMap((p) => file.testimony[p.id]!.claims));
  // A Mayor would be asked for the seal.
  const options = TOWN_ROLES.filter((r) => view.roleList.includes(r) && r !== 'Mayor');
  if (claimed !== undefined && options.includes(claimed as TownRole)) return [claimed as TownRole];
  const open = options.filter((r) => !revealed.has(r) && !taken.has(r));
  // Nobody can contradict a claim to a role that isn't in the game.
  const safe = open.filter((r) => view.spares.includes(r));
  return safe.length > 0 ? safe : open;
}

/**
 * Makes up a night log for a role that fits everything on the public record.
 * Nights already accounted for, in public or in `draft`, are kept, so that the
 * story never changes.
 */
export function inventStory(view: PlayerView, file: CaseFile, role: TownRole, draft: Story | null, source: Rng): Story {
  const told = file.testimony[view.me]!.reports.filter((r) => r.finding.by === role);
  const lastNight = view.phase === 'night' ? view.day - 1 : view.day;
  const reports: Report[] = [];
  for (let night = 1; night <= lastNight; night++) {
    const kept = told.find((r) => r.night === night) ?? (draft?.role === role ? draft.reports.find((r) => r.night === night) : undefined);
    const report = kept ?? inventReport(view, file, role, night, source);
    if (report) reports.push(report);
  }
  return { role, reports };
}

function inventReport(view: PlayerView, file: CaseFile, role: TownRole, night: number, source: Rng): Report | null {
  const around = view.players.map((p) => p.id).filter((id) => id !== view.me && !diedBefore(file, id, night));
  if (around.length < 2) return null;
  const survived = around.filter((id) => nightDeath(file, id, night).length === 0);
  const theirNight = (id: PlayerId) => file.testimony[id]!.reports.find((r) => r.night === night);
  /** Where someone says they went: null for home, undefined if they haven't said. */
  const theirTrip = (id: PlayerId): PlayerId | null | undefined => {
    const r = theirNight(id);
    if (!r) return undefined;
    return r.target === id || r.finding.by === 'Psychic' ? null : r.target;
  };
  /**
   * How a player should look: the truth about the dead, whose roles are public;
   * innocent for teammates; and a guess for the rest.
   */
  const looks = (id: PlayerId, test: (r: Role) => boolean): boolean => {
    const { role: real, alive } = view.players[id]!;
    if (!alive && real !== null) return test(real);
    return real === null && random(source) < 0.35;
  };

  switch (role) {
    case 'Sheriff': {
      const target = pick(source, around);
      return { night, target, finding: { by: role, suspicious: looks(target, (r) => ROLES[r].suspicious) } };
    }
    case 'Gunsmith': {
      const target = pick(source, around);
      return { night, target, finding: { by: role, armed: looks(target, (r) => ROLES[r].armed) } };
    }
    case 'Psychic': {
      const target = pick(source, around);
      return { night, target, finding: { by: role, good: !looks(target, (r) => ROLES[r].side !== 'town') } };
    }
    case 'Investigator': {
      const target = pick(source, around);
      const { role: real, alive } = view.players[target]!;
      const says = alive ? file.testimony[target]!.claims[0] : real;
      const clue = says && (!alive || random(source) < 0.7) ? ROLES[says].clue : pick(source, CLUES);
      return { night, target, finding: { by: role, clue } };
    }
    case 'Detective': {
      const target = pick(source, around);
      const trip = theirTrip(target);
      return { night, target, finding: { by: role, active: trip === undefined ? random(source) < 0.55 : trip !== null } };
    }
    case 'Tracker': {
      const target = pick(source, around);
      const guess = random(source) < 0.45 ? null : pick(source, survived.length > 1 ? survived : around);
      const trip = theirTrip(target);
      return { night, target, finding: { by: role, visited: trip !== undefined ? trip : guess === target ? null : guess } };
    }
    case 'Spy': {
      const victims = around.filter((id) => nightDeath(file, id, night).includes('mafia'));
      const extra = survived.length > 0 && random(source) < 0.7 ? [pick(source, survived)] : [];
      return { night, target: view.me, finding: { by: role, visited: [...victims, ...extra].sort((a, b) => a - b) } };
    }
    case 'Lookout': {
      if (survived.length === 0) return null;
      const target = pick(source, survived);
      // Anyone who says they were there must have been "seen".
      const visitors = around.filter((id) => id !== target && theirTrip(id) === target);
      return { night, target, finding: { by: role, visitors } };
    }
    case 'Doctor': {
      // The Mafia know who survived their attack, and so can take credit for it.
      const failed = view.events.find((e) => e.type === 'mafiaAction' && e.ability === 'kill' && e.night === night && survived.includes(e.target));
      if (failed?.type === 'mafiaAction') return { night, target: failed.target, finding: { by: role, saved: true } };
      return survived.length > 0 ? { night, target: pick(source, survived), finding: { by: role, saved: false } } : null;
    }
    case 'Bodyguard':
    case 'Locksmith':
      return survived.length > 0 ? { night, target: pick(source, survived), finding: { by: role } } : null;
    case 'Jailer':
    case 'Escort': {
      // Only the dead, or the unblockable, can't say "nobody stopped me".
      const silenced = around.filter((id) => {
        const { alive, role: real } = view.players[id]!;
        return !alive && !theirNight(id) && !UNBLOCKABLE.has(real!) && (role === 'Escort' || survived.includes(id));
      });
      return silenced.length > 0 ? { night, target: pick(source, silenced), finding: { by: role } } : null;
    }
    case 'Vigilante': {
      const shot = around.find((id) => nightDeath(file, id, night).includes('vigilante'));
      return shot !== undefined ? { night, target: shot, finding: { by: role } } : null;
    }
    case 'Veteran':
      return night >= view.firstKillNight && random(source) < 0.2 ? { night, target: view.me, finding: { by: role } } : null;
    default:
      return null;
  }
}

/** A story as things to say, leaving out what the town has already heard. Newest results first. */
export function tell(view: PlayerView, file: CaseFile, story: Story, limit: number): Statement[] {
  const me = file.testimony[view.me]!;
  const lines: Statement[] = [];
  if (!me.claims.includes(story.role)) {
    const rival = view.players.find((p) => p.alive && p.id !== view.me && file.testimony[p.id]!.claims.includes(story.role));
    lines.push(rival ? { type: 'counter', target: rival.id, role: story.role } : { type: 'claim', role: story.role });
  }
  const fresh = story.reports.filter((r) => !me.reports.some((t) => t.night === r.night)).reverse();
  return [...lines, ...fresh.map((r): Statement => ({ type: 'report', ...r }))].slice(0, limit);
}
