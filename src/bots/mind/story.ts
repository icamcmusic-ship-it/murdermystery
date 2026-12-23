import { CLUES, ROLES, TOWN_ROLES, pick, random } from '../../engine/index.ts';
import type { PlayerId, PlayerView, Rng, Role, Statement, TownRole } from '../../engine/index.ts';
import { diedBefore, nightDeath } from './casefile.ts';
import type { CaseFile, Report } from './casefile.ts';

/** A false identity: a town role, and what "I" did each night. */
export interface Story {
  role: TownRole;
  reports: Report[];
}

/** Town roles I could still pretend to have, sticking to any claim I have already made. */
export function rolesToFake(view: PlayerView, file: CaseFile): TownRole[] {
  const claimed = file.testimony[view.me]!.claims.at(-1);
  const revealed = new Set([...file.deaths.values()].map((d) => d.role));
  const teammates = view.players.filter((p) => p.role !== null && p.alive && p.id !== view.me);
  const taken = new Set(teammates.flatMap((p) => file.testimony[p.id]!.claims));
  const options = TOWN_ROLES.filter((r) => view.roleList.includes(r));
  if (claimed !== undefined && options.includes(claimed as TownRole)) return [claimed as TownRole];
  return options.filter((r) => !revealed.has(r) && !taken.has(r));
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
  const survived = around.filter((id) => nightDeath(file, id, night).length === 0);
  const theirNight = (id: PlayerId) => file.testimony[id]!.reports.find((r) => r.night === night);
  const iKnow = (id: PlayerId): Role | null => view.players[id]!.role;

  switch (role) {
    case 'Sheriff': {
      const target = pick(source, around);
      const real = iKnow(target);
      // Clear teammates. Tell the truth about the dead, whose roles are public. Guess at the rest.
      let suspicious = random(source) < 0.4;
      if (real !== null) suspicious = !view.players[target]!.alive && ROLES[real].side === 'mafia' && real !== 'Godfather';
      return { night, target, finding: { by: 'Sheriff', suspicious } };
    }
    case 'Investigator': {
      const target = pick(source, around);
      const real = view.players[target]!.alive ? null : iKnow(target);
      const says = real ?? file.testimony[target]!.claims[0];
      const clue = says && (real !== null || random(source) < 0.7) ? ROLES[says].clue : pick(source, CLUES);
      return { night, target, finding: { by: 'Investigator', clue } };
    }
    case 'Lookout': {
      if (survived.length === 0) return null;
      const target = pick(source, survived);
      // Anyone who says they were there must have been "seen".
      const visitors = around.filter((id) => id !== target && theirNight(id)?.target === target);
      return { night, target, finding: { by: 'Lookout', visitors } };
    }
    case 'Doctor': {
      // The Mafia know who survived their attack, and so can take credit for it.
      const failed = view.events.find((e) => e.type === 'mafiaAction' && e.ability === 'kill' && e.night === night && survived.includes(e.target));
      if (failed?.type === 'mafiaAction') return { night, target: failed.target, finding: { by: 'Doctor', saved: true } };
      return survived.length > 0 ? { night, target: pick(source, survived), finding: { by: 'Doctor', saved: false } } : null;
    }
    case 'Escort': {
      // Only the dead can't say "nobody blocked me".
      const silenced = around.filter((id) => !view.players[id]!.alive && !theirNight(id));
      return silenced.length > 0 ? { night, target: pick(source, silenced), finding: { by: 'Escort' } } : null;
    }
    case 'Vigilante': {
      const shot = around.find((id) => nightDeath(file, id, night).includes('vigilante'));
      return shot !== undefined ? { night, target: shot, finding: { by: 'Vigilante' } } : null;
    }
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
