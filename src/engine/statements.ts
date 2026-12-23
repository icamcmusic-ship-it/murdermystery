import { ALL_ROLES, CLUES } from './roles.ts';
import type { Finding, GameState, PlayerId, Question, Reason, Statement } from './types.ts';

export const REASONS: readonly Reason[] = ['result', 'contradiction', 'voting', 'quiet', 'hunch'];
export const QUESTIONS: readonly Question[] = ['role', 'lastNight', 'vote'];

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
      if (s.target === speaker && s.finding.by !== 'Doctor') fail('only a Doctor can target themselves');
      if (!isFinding(s.finding, isPlayer)) fail('bad finding');
      if (s.finding.by === 'Lookout' && s.finding.visitors.some((v) => v === s.target || v === speaker)) {
        fail('a Lookout only sees other people visiting');
      }
      return;
    case 'accuse':
    case 'defend':
      if (!isPlayer(s.target)) fail('unknown target');
      if (s.type === 'accuse' && s.target === speaker) fail('cannot accuse yourself');
      if (!REASONS.includes(s.reason)) fail('unknown reason');
      return;
    case 'ask':
      if (!isPlayer(s.target) || s.target === speaker) fail('bad target');
      if (!QUESTIONS.includes(s.question)) fail('unknown question');
      return;
    case 'counter':
      if (!isPlayer(s.target) || s.target === speaker) fail('bad target');
      if (!ALL_ROLES.includes(s.role)) fail('unknown role');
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
    case 'Escort':
    case 'Vigilante':
      return true;
    default:
      return false;
  }
}
