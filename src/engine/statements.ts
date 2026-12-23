import { ALL_ROLES, CLUES } from './roles.ts';
import type { Finding, GameState, Mood, PlayerId, Question, Reason, ReportingRole, Statement } from './types.ts';

/** Roles whose reports are about themselves: they learn things, or act, without choosing a player. */
export const REPORTS_ON_SELF: ReadonlySet<ReportingRole> = new Set(['Spy', 'Veteran']);

/** Town roles with something to report. The others have no night action, or prove themselves by day. */
export const REPORTING_ROLES: readonly ReportingRole[] = [
  'Sheriff', 'Investigator', 'Lookout', 'Tracker', 'Detective', 'Gunsmith', 'Psychic', 'Spy',
  'Doctor', 'Bodyguard', 'Jailer', 'Locksmith', 'Escort', 'Vigilante', 'Veteran',
];

export const ACCUSE_REASONS: readonly Reason[] = ['hunch', 'voting', 'quiet', 'contradiction', 'cover', 'pushy', 'result'];
export const DEFEND_REASONS: readonly Reason[] = ['hunch', 'story', 'helpful', 'voting', 'result'];
export const QUESTIONS: readonly Question[] = ['role', 'lastNight', 'suspect', 'vote', 'whyMe'];
export const MOODS: readonly Mood[] = ['grief', 'relief', 'nervous', 'tease', 'thanks', 'threat', 'innocent', 'wait'];
/** Moods that are always aimed at someone. */
export const AIMED_MOODS: ReadonlySet<Mood> = new Set(['grief', 'tease', 'thanks', 'threat']);

/**
 * Throws if a statement is malformed. Lies are allowed: this checks that a
 * statement makes sense, never whether it is true, so an error leaks nothing.
 */
export function checkStatement(state: GameState, speaker: PlayerId, s: Statement): void {
  const fail = (why: string): never => {
    throw new Error(`Bad statement (${why}): ${JSON.stringify(s)}`);
  };
  const isPlayer = (id: PlayerId) => state.players[id] !== undefined;
  const checkNight = (night: number) => {
    // While night N is still running, only nights before it have happened.
    const last = state.phase.kind === 'night' ? state.day - 1 : state.day;
    if (!Number.isInteger(night) || night < 1 || night > last) fail('no such night');
  };

  switch (s.type) {
    case 'claim':
      if (!ALL_ROLES.includes(s.role)) fail('unknown role');
      return;
    case 'blocked':
      checkNight(s.night);
      return;
    case 'report':
      checkNight(s.night);
      if (!isPlayer(s.target)) fail('unknown target');
      if (s.target === speaker ? s.finding.by !== 'Doctor' && !REPORTS_ON_SELF.has(s.finding.by) : REPORTS_ON_SELF.has(s.finding.by)) {
        fail('wrong kind of target');
      }
      if (!isFinding(s.finding, isPlayer)) fail('bad finding');
      if (s.finding.by === 'Lookout' && s.finding.visitors.some((v) => v === s.target || v === speaker)) {
        fail('a Lookout only sees other people visiting');
      }
      if (s.finding.by === 'Tracker' && s.finding.visited === s.target) fail('nobody visits themselves');
      return;
    case 'accuse':
    case 'defend':
      if (!isPlayer(s.target)) fail('unknown target');
      if (s.type === 'accuse' && s.target === speaker) fail('cannot accuse yourself');
      if (!(s.type === 'accuse' ? ACCUSE_REASONS : DEFEND_REASONS).includes(s.reason)) fail('unknown reason');
      return;
    case 'ask':
      if (!isPlayer(s.target) || s.target === speaker) fail('bad target');
      if (!QUESTIONS.includes(s.question)) fail('unknown question');
      return;
    case 'counter':
      if (!isPlayer(s.target) || s.target === speaker) fail('bad target');
      if (!ALL_ROLES.includes(s.role)) fail('unknown role');
      return;
    case 'believe':
    case 'doubt':
    case 'urge':
      if (!isPlayer(s.target) || s.target === speaker) fail('bad target');
      return;
    case 'link':
      if (!isPlayer(s.target) || !isPlayer(s.other)) fail('unknown target');
      if (new Set([s.target, s.other, speaker]).size < 3) fail('needs two other players');
      return;
    case 'dodge':
    case 'unsure':
      return;
    case 'react':
      if (!MOODS.includes(s.mood)) fail('unknown mood');
      if (AIMED_MOODS.has(s.mood) !== (s.target !== null)) fail('wrong kind of target');
      if (s.target !== null && (!isPlayer(s.target) || s.target === speaker)) fail('bad target');
      return;
    case 'reveal':
      if (state.players[speaker]!.role !== 'Mayor') fail('only the Mayor can reveal themselves');
      return;
    default:
      fail('unknown type');
  }
}

function isFinding(f: Finding, isPlayer: (id: PlayerId) => boolean): boolean {
  switch (f.by) {
    case 'Sheriff':
      return typeof f.suspicious === 'boolean';
    case 'Investigator':
      return CLUES.includes(f.clue);
    case 'Lookout':
      return f.visitors.every(isPlayer);
    case 'Doctor':
      return typeof f.saved === 'boolean';
    case 'Tracker':
      return f.visited === null || isPlayer(f.visited);
    case 'Detective':
      return typeof f.active === 'boolean';
    case 'Gunsmith':
      return typeof f.armed === 'boolean';
    case 'Psychic':
      return typeof f.good === 'boolean';
    case 'Spy':
      return f.visited.every(isPlayer);
    case 'Escort':
    case 'Jailer':
    case 'Locksmith':
    case 'Bodyguard':
    case 'Vigilante':
    case 'Veteran':
      return true;
    default:
      return false;
  }
}
