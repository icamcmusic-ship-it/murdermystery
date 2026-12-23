import type { Mood, PlayerId, Question, Reason, Role, Statement } from '../engine/index.ts';
import { article, describeReport, describeStatement } from './describe.ts';

/** How a neighbor talks. It says nothing about their role: it goes with the name. */
export type Voice = 'blunt' | 'gentle' | 'nervous' | 'folksy' | 'grand';

const VOICES: Record<string, Voice> = {
  Rose: 'grand', Finn: 'folksy', Cole: 'blunt', Ada: 'gentle', Hugo: 'grand',
  Ivy: 'blunt', Milo: 'nervous', Nora: 'gentle', Otis: 'folksy', Wren: 'nervous',
  Theo: 'blunt', Juno: 'folksy', Silas: 'grand', Edith: 'gentle', Basil: 'nervous',
};

export function voiceOf(name: string): Voice {
  return VOICES[name] ?? 'blunt';
}

/** Said before a line now and then. */
const OPENERS: Record<Voice, string[]> = {
  blunt: ['Look.', 'Simple.', 'Listen.', "I'll say it straight."],
  gentle: ['Forgive me, but this matters.', "I've thought about this.", 'I say this with care.', 'Oh dear.'],
  nervous: ['Um…', 'Okay, okay.', "Please don't be angry.", 'I barely slept.'],
  folksy: ['Well now.', 'I tell you what.', "Here's the thing, friends.", 'Mark my words.'],
  grand: ['Neighbors, hear me.', 'Let it be known.', 'Ladies and gentlemen.', 'Consider this.'],
};

type Line = (name: string, other: string) => string;

/** Wordings anyone might use, then extra ones for some voices. */
interface Pool {
  any: Line[];
  blunt?: Line[];
  gentle?: Line[];
  nervous?: Line[];
  folksy?: Line[];
  grand?: Line[];
}

const ACCUSE: Record<Reason, Pool> = {
  hunch: {
    any: [
      (n) => `Something about ${n} feels wrong to me.`,
      (n) => `I can't prove it, but I think it's ${n}.`,
      (n) => `My gut says ${n}.`,
      (n) => `I keep coming back to ${n}.`,
    ],
    blunt: [(n) => `${n} did it. Call it instinct.`, (n) => `I don't trust ${n}. Never have.`],
    gentle: [(n) => `I hate to say it, but ${n} worries me.`],
    nervous: [(n) => `${n} scares me. I can't explain it.`, (n) => `Is it just me, or is ${n} acting strange?`],
    folksy: [(n) => `${n}'s about as straight as a dog's hind leg.`, (n) => `I smell a rat, and it smells like ${n}.`],
    grand: [(n) => `Every instinct I possess points to ${n}.`],
  },
  result: {
    any: [
      (n) => `I have evidence against ${n}. Real evidence.`,
      (n) => `I found something in the night, and it points at ${n}.`,
      (n) => `This isn't a guess. ${n} is guilty.`,
    ],
    blunt: [(n) => `${n} is guilty. I checked.`],
    nervous: [(n) => `I saw something last night. It was about ${n}. Please believe me.`],
    folksy: [(n) => `I've got the goods on ${n}, sure as sunrise.`],
    grand: [(n) => `I possess proof, neighbors, and it condemns ${n}.`],
  },
  contradiction: {
    any: [
      (n) => `${n}'s story doesn't add up.`,
      (n) => `Has anyone else noticed the holes in ${n}'s story?`,
      (n) => `${n} can't be telling the truth. Compare the stories.`,
    ],
    blunt: [(n) => `${n} is lying. Check the facts.`],
    gentle: [(n) => `I tried to make ${n}'s story fit. It just doesn't.`],
    folksy: [(n) => `${n}'s tale has more holes than my old roof.`],
    grand: [(n) => `The testimony of ${n} collapses under the lightest touch.`],
  },
  voting: {
    any: [
      (n) => `Look at how ${n} voted.`,
      (n) => `${n}'s votes tell me whose side they're on.`,
      (n) => `Why did ${n} vote like that? I think I know.`,
    ],
    blunt: [(n) => `${n} voted to save a killer.`],
    folksy: [(n) => `Watch what folks do, not what they say. And watch how ${n} votes.`],
  },
  quiet: {
    any: [
      (n) => `${n} has hardly said a word.`,
      (n) => `Why is ${n} so quiet? What are they hiding?`,
      (n) => `We've heard from everyone but ${n}.`,
    ],
    blunt: [(n) => `${n}. Silent. Suspicious.`],
    nervous: [(n) => `${n} just sits there, staring. Say something!`],
    folksy: [(n) => `It's the quiet ones like ${n} you have to watch.`],
  },
  cover: {
    any: [
      (n) => `${n} stood up for a killer. Remember that.`,
      (n) => `Who did ${n} defend? Exactly.`,
      (n) => `${n} keeps protecting the wrong people.`,
    ],
    grand: [(n) => `A friend of killers is a killer's friend. I mean you, ${n}.`],
  },
  pushy: {
    any: [
      (n) => `${n} is pointing at everyone. That's what I'd do if I were guilty.`,
      (n) => `${n} wants blood a little too badly.`,
      (n) => `Slow down, ${n}. Who are you trying to distract us from?`,
    ],
    folksy: [(n) => `The hen that cackles loudest laid the egg. Isn't that right, ${n}?`],
  },
  story: { any: [(n) => `${n}'s story bothers me.`] },
  helpful: { any: [(n) => `${n} is too eager to help.`] },
};

const DEFEND: Record<Reason, Pool> = {
  hunch: {
    any: [(n) => `I don't think it's ${n}.`, (n) => `${n} seems honest to me.`, (n) => `You're wrong about ${n}.`],
    blunt: [(n) => `Leave ${n} alone.`],
    gentle: [(n) => `${n} has a kind heart. I'm sure of it.`],
    folksy: [(n) => `I'd leave my house keys with ${n}.`],
    grand: [(n) => `I stake my good name on ${n}.`],
  },
  story: { any: [(n) => `${n}'s story fits everything we know.`, (n) => `I checked ${n}'s story against the rest. It holds up.`] },
  helpful: {
    any: [(n) => `${n} has been helping us from the start.`, (n) => `Listen to ${n}. They've earned it.`, (n) => `We need ${n} alive.`],
    grand: [(n) => `This town owes ${n} a debt.`],
  },
  voting: { any: [(n) => `${n} has voted with the town every time.`] },
  result: { any: [(n) => `I have good reason to trust ${n}. It isn't a guess.`, (n) => `What I found clears ${n}.`] },
  contradiction: { any: [(n) => `I trust ${n}.`] },
  quiet: { any: [(n) => `${n} is just quiet. That's no crime.`] },
  cover: { any: [(n) => `I trust ${n}.`] },
  pushy: { any: [(n) => `${n} is loud, but honest.`] },
};

const ASK: Record<Question, Pool> = {
  role: {
    any: [(n) => `${n}, what do you do at night?`, (n) => `${n}, what's your role?`, (n) => `Who are you really, ${n}?`],
    blunt: [(n) => `${n}. Role. Now.`],
    gentle: [(n) => `${n}, would you mind telling us what you are?`],
    nervous: [(n) => `${n}, could you maybe tell us your role? So I can sleep?`],
    folksy: [(n) => `Come on, ${n}, cards on the table. What are you?`],
    grand: [(n) => `${n}, declare yourself before the town!`],
  },
  lastNight: {
    any: [(n) => `Where were you last night, ${n}?`, (n) => `${n}, what did you do last night?`],
    nervous: [(n) => `I heard footsteps last night. Was that you, ${n}?`],
    grand: [(n) => `Account for your night, ${n}.`],
  },
  suspect: {
    any: [(n) => `Who do you suspect, ${n}?`, (n) => `What do you make of all this, ${n}?`, (n) => `${n}, if you had to choose, who is it?`],
    blunt: [(n) => `${n}, give us a name.`],
    folksy: [(n) => `You've got sharp eyes, ${n}. Who's crooked?`],
  },
  vote: {
    any: [(n) => `Explain your vote, ${n}.`, (n) => `Why did you vote that way, ${n}?`],
    gentle: [(n) => `Help me understand your vote, ${n}.`],
  },
  whyMe: {
    any: [(n) => `Why me, ${n}?`, (n) => `What have I ever done to you, ${n}?`, (n) => `${n}, on what grounds?`],
    blunt: [(n) => `Prove it, ${n}.`],
    nervous: [(n) => `Me? Why would you say that, ${n}?`],
    folksy: [(n) => `Now what did I do to ruffle your feathers, ${n}?`],
    grand: [(n) => `You dare accuse me, ${n}? Explain yourself.`],
  },
};

const REACT: Record<Mood, Pool> = {
  grief: {
    any: [(n) => `Poor ${n}. They deserved better.`, (n) => `I can't believe ${n} is gone.`, (n) => `We'll find who did this to you, ${n}.`],
    blunt: [(n) => `${n} is dead. Someone here did it.`],
    nervous: [(n) => `${n}… I spoke to them only yesterday.`],
    folksy: [(n) => `${n} made the best soup on this street. Rest easy.`],
    grand: [(n) => `Weep for ${n}, and then avenge them.`],
  },
  relief: {
    any: [() => 'Everyone is still here. Thank goodness.', () => 'A quiet night. Somebody did something right.', () => 'Nobody died? I had prepared for worse.'],
    nervous: [() => "We're alive? We're all alive?"],
    folksy: [() => "Everybody up and breathing. That's a good morning."],
  },
  nervous: {
    any: [() => "I don't like this one bit.", () => 'One of us is lying.', () => 'I locked my door twice last night.'],
    nervous: [() => "I can't do another night of this.", () => 'Did anyone else hear scratching?'],
    grand: [() => 'A shadow has fallen on this street.'],
  },
  tease: {
    any: [(n) => `You look nervous, ${n}.`, (n) => `Trouble sleeping, ${n}?`, (n) => `Nice day for it, eh, ${n}?`],
    folksy: [(n) => `${n}, you're sweating like a pig at a fair.`],
    blunt: [(n) => `You're shaking, ${n}.`],
  },
  thanks: {
    any: [(n) => `Thank you, ${n}. That helps.`, (n) => `Good work, ${n}.`, (n) => `That's worth knowing, ${n}.`],
    grand: [(n) => `${n}, the town salutes you.`],
  },
  threat: {
    any: [(n) => `I'm watching you, ${n}.`, (n) => `Careful, ${n}.`, (n) => `I'll remember that, ${n}.`],
    grand: [(n) => `Justice has your address, ${n}.`],
  },
  innocent: {
    any: [() => "I'm on your side, all of you.", () => "You've got nothing to fear from me.", () => 'I just want us all to get through this.'],
    nervous: [() => "It isn't me. I swear it isn't me."],
  },
  wait: {
    any: [() => "Let's not rush into this.", () => 'If we get this wrong, someone innocent dies.', () => "I'd rather wait than guess."],
    folksy: [() => 'Measure twice, hang once.'],
  },
};

const OTHER: Record<'believe' | 'doubt' | 'link' | 'urge' | 'dodge' | 'unsure', Pool> = {
  believe: {
    any: [(n) => `I believe ${n}.`, (n) => `That sounds right to me, ${n}.`, (n) => `${n} is telling the truth, I think.`],
    folksy: [(n) => `${n}'s word is good enough for me.`],
    grand: [(n) => `${n} speaks the truth.`],
  },
  doubt: {
    any: [(n) => `I don't believe ${n}.`, (n) => `Convenient story, ${n}.`, (n) => `Anyone could say that, ${n}.`],
    blunt: [(n) => `Nonsense, ${n}.`],
    gentle: [(n) => `I want to believe you, ${n}. I can't.`],
    folksy: [(n) => `Pull the other one, ${n}.`],
  },
  link: {
    any: [(n, o) => `${n} and ${o} are in this together.`, (n, o) => `Notice how ${n} and ${o} cover for each other?`, (n, o) => `If ${n} is guilty, so is ${o}.`],
    folksy: [(n, o) => `${n} and ${o} are thick as thieves.`],
  },
  urge: {
    any: [(n) => `Let's put ${n} on trial today.`, (n) => `It has to be ${n} today. Who's with me?`, (n) => `Vote for ${n}. We may not get another chance.`],
    blunt: [(n) => `Enough talk. ${n}. Vote.`],
    nervous: [(n) => `Can we please just vote for ${n}? Before it gets dark?`],
    grand: [(n) => `Let ${n} answer to the town!`],
  },
  dodge: {
    any: [() => "I'd rather not say what I am yet.", () => 'If I tell you, I may not live till morning.', () => 'Not in front of everyone.'],
    blunt: [() => 'None of your business. Yet.'],
    folksy: [() => 'I keep some cards close to my chest.'],
    grand: [() => 'All will be revealed in due course.'],
  },
  unsure: {
    any: [() => "I don't suspect anyone in particular yet.", () => "Honestly? I don't know.", () => 'It could be any of you.'],
    nervous: [() => "Everyone! No one! I don't know!"],
    gentle: [() => "I'd hate to accuse the wrong person."],
  },
};

const CLAIM: Record<Voice, ((r: Role) => string)[]> = {
  blunt: [(r) => `I'm the ${r}. That's all you need to know.`, (r) => `${r}. That's me.`],
  gentle: [(r) => `I think you should know: I'm the ${r}.`, (r) => `I'm the ${r}. I should have said so sooner.`],
  nervous: [(r) => `Okay, I'll say it. I'm the ${r}.`, (r) => `I'm the ${r}! Please don't hurt me.`],
  folksy: [(r) => `No use hiding it. I'm the ${r}.`, (r) => `I'm the ${r}, plain and simple.`],
  grand: [(r) => `Know me for what I am: the ${r}!`, (r) => `You stand before the ${r}.`],
};
const COUNTER: ((r: Role, n: string) => string)[] = [
  (r, n) => `${n} is lying. I'm the ${r}.`,
  (r, n) => `That's impossible, ${n}, because I'm the ${r}.`,
  (r, n) => `${n} is no ${r}. I am.`,
  (r, n) => `${n}, you're ${article(r)}? How odd. So am I, and there's only one.`,
];

/** Always picks the same wording for the same line, so re-reading the talk never changes it. */
function choose<T>(options: readonly T[], salt: number): T {
  // A quick scramble, so that neighboring lines don't get neighboring choices.
  let h = Math.imul(salt ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return options[((h ^ (h >>> 16)) >>> 0) % options.length]!;
}

/**
 * A statement in the speaker's own words. It always carries the same facts as
 * the plain version. `salt` should differ from line to line.
 */
export function sayInVoice(s: Statement, names: readonly string[], speaker: PlayerId, salt: number): string {
  const voice = voiceOf(names[speaker]!);
  const name = (id: PlayerId | null) => (id === null ? '' : names[id]!);
  const from = (pool: Pool, target: PlayerId | null = null, other: PlayerId | null = null) => {
    const own = pool[voice] ?? [];
    // Their own turns of phrase come up more often than the common ones.
    return choose([...pool.any, ...own, ...own], salt)(name(target), name(other));
  };
  const opened = (line: string) => (choose([true, false, false, false], salt * 7 + 3) ? `${choose(OPENERS[voice], salt * 3 + 1)} ${line}` : line);

  switch (s.type) {
    case 'accuse':
      return opened(from(ACCUSE[s.reason], s.target));
    case 'defend':
      return s.target === speaker
        ? choose(["I'm innocent. You're making a mistake.", "It isn't me. You'll see that too late.", 'I have nothing to hide.'], salt)
        : from(DEFEND[s.reason], s.target);
    case 'ask':
      return from(ASK[s.question], s.target);
    case 'react':
      return from(REACT[s.mood], s.target);
    case 'link':
      return opened(from(OTHER.link, s.target, s.other));
    case 'urge':
      return opened(from(OTHER.urge, s.target));
    case 'believe':
    case 'doubt':
      return from(OTHER[s.type], s.target);
    case 'dodge':
    case 'unsure':
      return from(OTHER[s.type]);
    case 'claim':
      return choose(CLAIM[voice], salt)(s.role);
    case 'counter':
      return choose(COUNTER, salt)(s.role, name(s.target));
    case 'report': {
      const report = describeReport(s, names, speaker);
      return choose([`Night ${s.night}: ${report}`, `On night ${s.night}, ${lower(report)}`, `Here's my night ${s.night}. ${upper(report)}`], salt);
    }
    case 'blocked':
      return choose([`Someone kept me busy on night ${s.night}.`, `I got nothing done on night ${s.night}. Somebody stopped me.`], salt);
    case 'reveal':
      return describeStatement(s, names, speaker);
  }
}

function lower(text: string): string {
  return /^(I |Mafia)/.test(text) ? text : text[0]!.toLowerCase() + text.slice(1);
}

function upper(text: string): string {
  return text[0]!.toUpperCase() + text.slice(1);
}
