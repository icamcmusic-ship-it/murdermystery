import { ROLES, rolesWithClue } from '../engine/index.ts';
import type {
  Ability, Clue, DeathCause, GameEvent, PlayerId, Question, Reason, Role, Statement, Winner,
} from '../engine/index.ts';

type Names = readonly string[];

const REASON: Record<Reason, string> = {
  result: 'my results back it up',
  contradiction: "the stories don't add up",
  voting: 'of the way they voted',
  quiet: "of how little they've said",
  hunch: 'I have a feeling',
};

const QUESTION: Record<Question, string> = {
  role: "what's your role?",
  lastNight: 'what did you do last night?',
  vote: 'why did you vote that way?',
};

const CLUE: Record<Clue, string> = {
  blood: 'had blood on their hands',
  papers: 'kept a desk full of secret papers',
  whispers: 'moved quietly after dark',
};

const VERB: Record<Ability, string> = {
  check: 'checks', investigate: 'investigates', watch: 'watches', protect: 'protects',
  block: 'blocks', shoot: 'shoots at', kill: 'attacks', frame: 'frames',
};

const CAUSE: Record<DeathCause, string> = {
  mafia: 'killed by the Mafia',
  vigilante: 'shot by a Vigilante',
  execution: 'executed by the town',
};

const WINNER: Record<Winner, string> = {
  town: 'The Town wins!',
  mafia: 'The Mafia wins!',
  jester: 'The Jester wins!',
  draw: 'Nobody wins. The game is a draw.',
};

export function listNames(ids: readonly PlayerId[], names: Names): string {
  const list = ids.map((id) => names[id]!);
  if (list.length === 0) return 'nobody';
  return list.length === 1 ? list[0]! : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
}

function article(role: Role): string {
  return /^[AEIOU]/.test(role) ? `an ${role}` : `a ${role}`;
}

export function describeStatement(s: Statement, names: Names, speaker: PlayerId): string {
  switch (s.type) {
    case 'claim':
      return `I'm the ${s.role}.`;
    case 'blocked':
      return `Night ${s.night}: someone blocked me.`;
    case 'report':
      return `Night ${s.night}: ${describeReport(s, names, speaker)}`;
    case 'accuse':
      return `I think ${names[s.target]} is guilty, because ${REASON[s.reason]}.`;
    case 'defend':
      return s.target === speaker ? "I'm innocent." : `I trust ${names[s.target]}, because ${REASON[s.reason]}.`;
    case 'ask':
      return `${names[s.target]}, ${QUESTION[s.question]}`;
    case 'counter':
      return `${names[s.target]} is lying. I'm the ${s.role}.`;
  }
}

function describeReport(s: Extract<Statement, { type: 'report' }>, names: Names, speaker: PlayerId): string {
  const target = s.target === speaker ? 'myself' : names[s.target]!;
  switch (s.finding.by) {
    case 'Sheriff':
      return `I checked ${target}, who looked ${s.finding.suspicious ? 'suspicious' : 'clean'}.`;
    case 'Investigator':
      return `I investigated ${target}, who ${CLUE[s.finding.clue]} (${rolesWithClue(s.finding.clue).join(', ')}).`;
    case 'Lookout':
      return `I watched ${target}. Visitors: ${listNames(s.finding.visitors, names)}.`;
    case 'Doctor':
      return `I protected ${target}${s.finding.saved ? ', and they were attacked' : ''}.`;
    case 'Escort':
      return `I blocked ${target}.`;
    case 'Vigilante':
      return `I shot at ${target}.`;
  }
}

/** One or more lines of plain text for an event. */
export function describeEvent(e: GameEvent, names: Names): string[] {
  const name = (id: PlayerId) => names[id]!;
  switch (e.type) {
    case 'gameStart':
      return [`${names.length} players: ${names.join(', ')}`, `Roles in play: ${e.roleList.join(', ')}`];
    case 'yourRole':
      return [`${name(e.player)} is the ${e.role}. ${ROLES[e.role].summary}`];
    case 'mafiaTeam':
      return [`The Mafia know each other: ${listNames(e.members.map((m) => m.player), names)}`];
    case 'nightStart':
      return [`Night ${e.night}`];
    case 'nightAction': {
      if (e.outcome === 'ordered') return [`${name(e.player)} orders the attack on ${name(e.target)}`];
      const note = { done: '', blocked: ' (blocked)', overruled: ' (overruled or called off)' }[e.outcome];
      const target = e.target === e.player ? 'themselves' : name(e.target);
      return [`${name(e.player)} ${VERB[e.ability]} ${target}${note}`];
    }
    case 'result':
      return [`${name(e.player)} learns: "${describeStatement({ ...e, type: 'report' }, names, e.player)}"`];
    case 'mafiaAction':
      return [`The Mafia know that ${name(e.player)} ${VERB[e.ability]} ${name(e.target)}`];
    case 'wasBlocked':
      return [`${name(e.player)} is told someone blocked them`];
    case 'wasSaved':
      return [`${name(e.player)} is told they were attacked, but a Doctor saved them`];
    case 'dayStart':
      return [`Day ${e.day}`];
    case 'death': {
      const lines = [`${name(e.player)} was ${e.causes.map((c) => CAUSE[c]).join(' and ')}. They were ${article(e.role)}.`];
      if (e.will.length === 0) return [...lines, 'They left no will.'];
      return [...lines, 'Their will reads:', ...e.will.map((s) => `  ${describeStatement(s, names, e.player)}`)];
    }
    case 'said':
      return [`${name(e.player)}: "${describeStatement(e.statement, names, e.player)}"`];
    case 'voteStart':
      return [e.pass === 1 ? 'The town votes on who to put on trial.' : 'No majority. The vote goes around again.'];
    case 'nominated':
      return [e.target === null ? `${name(e.player)} doesn't vote` : `${name(e.player)} votes for ${name(e.target)}`];
    case 'trial':
      return [`${name(e.accused)} goes on trial with ${e.votes} votes`];
    case 'verdict': {
      const by = (v: string) => listNames(e.ballots.filter((b) => b.verdict === v).map((b) => b.player), names);
      return [
        `Guilty: ${by('guilty')}`,
        `Innocent: ${by('innocent')}`,
        `Abstained: ${by('abstain')}`,
        `The town finds ${name(e.accused)} ${e.guilty ? 'guilty' : 'not guilty'}.`,
      ];
    }
    case 'gameOver':
      return [WINNER[e.winner]];
  }
}
