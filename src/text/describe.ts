import { ROLES } from '../engine/index.ts';
import type {
  Ability, Clue, DeathCause, GameEvent, Mood, PlayerId, Question, Reason, Role, Statement, Winner,
} from '../engine/index.ts';

type Names = readonly string[];

export const REASON: Record<Reason, string> = {
  result: 'my results back it up',
  contradiction: "the stories don't add up",
  voting: 'of the way they voted',
  quiet: "of how little they've said",
  hunch: 'I have a feeling',
  cover: 'they keep protecting the wrong people',
  pushy: "they're pushing too hard",
  story: 'their story fits',
  helpful: "they've been helping us",
};

export const QUESTION: Record<Question, string> = {
  role: "what's your role?",
  lastNight: 'what did you do last night?',
  suspect: 'who do you suspect?',
  vote: 'why did you vote that way?',
  whyMe: 'why are you after me?',
};

export const CLUE: Record<Clue, string> = {
  blood: 'had blood on their hands',
  papers: 'kept a desk full of secret papers',
  whispers: 'moved quietly after dark',
  tools: 'had a bag of heavy tools',
  boots: 'had mud on their boots',
  bottles: 'had a shelf of strange bottles',
};

const VERB: Record<Ability, string> = {
  check: 'checks', investigate: 'investigates', inspect: 'searches', detect: 'keeps an eye on', track: 'follows',
  watch: 'watches', spy: 'spies on', dream: 'dreams of', protect: 'protects', guard: 'guards', jail: 'jails', lock: 'locks up the house of',
  block: 'blocks', shoot: 'shoots at', alert: 'goes on alert, guarding', kill: 'attacks', frame: 'frames', cover: 'covers for',
  consult: 'looks into', scout: 'scouts', clean: 'waits to clean up after', silence: 'silences', poison: 'poisons',
  stab: 'attacks', douse: 'douses the house of', ward: 'shields', vest: 'puts a vest on',
};

export const CAUSE: Record<DeathCause, string> = {
  mafia: 'killed by the Mafia',
  vigilante: 'shot by a Vigilante',
  killer: 'butchered by a serial killer',
  fire: 'burned alive by an arsonist',
  poison: 'finished off by poison',
  veteran: 'gunned down by a Veteran on alert',
  guarding: 'killed while guarding someone else',
  bodyguard: 'killed by a Bodyguard',
  explosion: "caught in an Alchemist's explosion",
  execution: 'executed by the town',
};

const WINNER: Record<Winner, string> = {
  town: 'The Town wins!',
  mafia: 'The Mafia wins!',
  killer: 'The killer wins!',
  jester: 'The Jester wins!',
  draw: 'Nobody wins. The game is a draw.',
};

const MOOD: Record<Mood, (target: string) => string> = {
  grief: (t) => `Poor ${t}. They deserved better.`,
  relief: () => 'We all made it through the night.',
  nervous: () => "I don't like this one bit.",
  tease: (t) => `You look nervous, ${t}.`,
  thanks: (t) => `Thank you, ${t}. That helps.`,
  threat: (t) => `I'm watching you, ${t}.`,
  innocent: () => "I'm on your side, all of you.",
  wait: () => "Let's not rush into this.",
};

export function listNames(ids: readonly PlayerId[], names: Names): string {
  const list = ids.map((id) => names[id]!);
  if (list.length === 0) return 'nobody';
  return list.length === 1 ? list[0]! : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
}

export function article(role: Role): string {
  return /^[AEIOU]/.test(role) ? `an ${role}` : `a ${role}`;
}

/** The plain wording of a statement. `voice.ts` gives each bot a livelier way to say the same thing. */
export function describeStatement(s: Statement, names: Names, speaker: PlayerId): string {
  const name = (id: PlayerId) => names[id]!;
  switch (s.type) {
    case 'claim':
      return `I'm the ${s.role}.`;
    case 'blocked':
      return `Night ${s.night}: someone blocked me.`;
    case 'report':
      return `Night ${s.night}: ${describeReport(s, names, speaker)}`;
    case 'accuse':
      return `I think ${name(s.target)} is guilty, because ${REASON[s.reason]}.`;
    case 'defend':
      return s.target === speaker ? "I'm innocent." : `I trust ${name(s.target)}, because ${REASON[s.reason]}.`;
    case 'ask':
      return `${name(s.target)}, ${QUESTION[s.question]}`;
    case 'counter':
      return `${name(s.target)} is lying. I'm the ${s.role}.`;
    case 'believe':
      return `I believe ${name(s.target)}.`;
    case 'doubt':
      return `I don't believe ${name(s.target)}.`;
    case 'link':
      return `${name(s.target)} and ${name(s.other)} are in this together.`;
    case 'urge':
      return `Let's put ${name(s.target)} on trial today.`;
    case 'dodge':
      return "I'd rather not say what I am yet.";
    case 'unsure':
      return "I don't suspect anyone in particular yet.";
    case 'react':
      return MOOD[s.mood](s.target === null ? '' : name(s.target));
    case 'reveal':
      return "I'm the Mayor, and here is the seal to prove it.";
  }
}

export function describeReport(s: Extract<Statement, { type: 'report' }>, names: Names, speaker: PlayerId): string {
  const target = s.target === speaker ? 'myself' : names[s.target]!;
  const f = s.finding;
  switch (f.by) {
    case 'Sheriff':
      return `I checked ${target}, who looked ${f.suspicious ? 'suspicious' : 'clean'}.`;
    case 'Investigator':
      return `I investigated ${target}, who ${CLUE[f.clue]}.`;
    case 'Lookout':
      return `I watched ${target}. Visitors: ${listNames(f.visitors, names)}.`;
    case 'Tracker':
      return `I followed ${target}, who ${f.visited === null ? 'stayed home' : `visited ${f.visited === speaker ? 'me' : names[f.visited]}`}.`;
    case 'Detective':
      return `I kept an eye on ${target}, who ${f.active ? 'went out' : 'stayed home'}.`;
    case 'Gunsmith':
      return `I searched ${target}, who ${f.armed ? 'was armed' : 'had no weapon'}.`;
    case 'Psychic':
      return `My vision said ${target} is ${f.good ? 'good' : 'not with the town'}.`;
    case 'Spy':
      return f.visited.length > 0 ? `the Mafia visited ${listNames(f.visited, names.with(speaker, 'me'))}.` : 'the Mafia visited nobody.';
    case 'Doctor':
      return `I protected ${target}${f.saved ? ', and they were attacked' : ''}.`;
    case 'Bodyguard':
      return `I guarded ${target}.`;
    case 'Jailer':
      return `I locked up ${target}.`;
    case 'Locksmith':
      return `I locked the doors of ${target}'s house.`;
    case 'Escort':
      return `I blocked ${target}.`;
    case 'Vigilante':
      return `I shot at ${target}.`;
    case 'Veteran':
      return 'I was on alert.';
  }
}

/** What the Mafia learn from a teammate's night. */
export function describeMafiaAction(e: Extract<GameEvent, { type: 'mafiaAction' }>, names: Names): string {
  const who = names[e.player]!;
  const target = e.target === e.player ? 'themselves' : names[e.target]!;
  const did: Partial<Record<Ability, string>> = {
    kill: 'attacked', frame: 'framed', consult: 'looked into', block: 'blocked', clean: 'was ready to clean up after',
    cover: 'covered for', poison: 'poisoned', scout: 'scouted', silence: 'silenced',
  };
  const found = e.role ? `, who is the ${e.role}` : e.visitors ? `. Visitors: ${listNames(e.visitors, names)}` : '';
  return `Night ${e.night}: ${who} ${did[e.ability]} ${target}${found}.`;
}

/** One or more lines of plain text for an event. */
export function describeEvent(e: GameEvent, names: Names): string[] {
  const name = (id: PlayerId) => names[id]!;
  switch (e.type) {
    case 'gameStart': {
      const rumour = e.spareCount > 0 ? ` (${e.spareCount} of the town roles are only rumours)` : '';
      return [`${names.length} players: ${names.join(', ')}`, `Roles in play: ${e.roleList.join(', ')}${rumour}`];
    }
    case 'yourRole':
      return [`${name(e.player)} is the ${e.role}. ${ROLES[e.role].summary}`];
    case 'mafiaTeam': {
      const team = `The Mafia know each other: ${listNames(e.members.map((m) => m.player), names)}`;
      return e.spares.length > 0 ? [team, `They know that nobody is the ${e.spares.join(' or the ')}`] : [team];
    }
    case 'mark':
      return [`${name(e.player)} has their eye on ${name(e.target)}`];
    case 'nightStart':
      return [`Night ${e.night}`];
    case 'nightAction': {
      if (e.outcome === 'ordered') return [`${name(e.player)} orders the attack on ${name(e.target)}`];
      const note = { done: '', blocked: ' (stopped)', overruled: ' (overruled or called off)' }[e.outcome];
      if (e.ability === 'douse' && e.target === e.player) return [`${name(e.player)} lights the match${note}`];
      const target = e.target === e.player ? 'themselves' : name(e.target);
      return [`${name(e.player)} ${VERB[e.ability]} ${target}${note}`];
    }
    case 'result':
      return [`${name(e.player)} learns: "${describeStatement({ ...e, type: 'report' }, names, e.player)}"`];
    case 'mafiaAction':
      return [`The Mafia know: ${describeMafiaAction(e, names)}`];
    case 'wasBlocked':
      return [`${name(e.player)} is told someone stopped them`];
    case 'wasSaved':
      return [`${name(e.player)} is told they survived an attack`];
    case 'dayStart':
      return [`Day ${e.day}`];
    case 'ill':
      return [`${name(e.player)} has been poisoned, and will die tonight without a Doctor`];
    case 'silenced':
      return [`${name(e.player)} has lost their voice and can't join the discussion`];
    case 'revealed':
      return [`${name(e.player)} has proved they are the Mayor. Their vote now counts three times`];
    case 'goalMet':
      return [`${name(e.player)} got the execution they wanted`];
    case 'death': {
      const lines = [`${name(e.player)} was ${e.causes.map((c) => CAUSE[c]).join(' and ')}. They were ${article(e.role)}.`];
      if (e.willDestroyed) return [...lines, 'Their will was destroyed.'];
      if (e.will.length === 0) return [...lines, 'They left no will.'];
      return [...lines, 'Their will reads:', ...e.will.map((s) => `  ${describeStatement(s, names, e.player)}`)];
    }
    case 'said':
      return [`${name(e.player)}: "${describeStatement(e.statement, names, e.player)}"`];
    case 'voteStart':
      return [e.pass === 1 ? 'The town votes on who to put on trial.' : 'No majority. The vote goes around again.'];
    case 'nominated': {
      const weight = e.weight > 1 ? ` (${e.weight} votes)` : '';
      return [e.target === null ? `${name(e.player)} doesn't vote` : `${name(e.player)} votes for ${name(e.target)}${weight}`];
    }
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
