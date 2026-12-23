import { ROLES, mixSeed, pick, random, votesNeededFor } from '../engine/index.ts';
import type { Decision, PlayerId, PlayerView, Response, Rng, Statement, TownRole, Verdict } from '../engine/index.ts';
import { readCase } from './mind/casefile.ts';
import { heatOn, publicEye } from './mind/image.ts';
import {
  VALUE, createAssessor, describe, iSaidToday, mafiaInterest, mustSpeakUp, percent, reasonAgainst, standsOut, uncertainty,
  votesAgainst, weighted,
} from './mind/situation.ts';
import type { Choice, Situation } from './mind/situation.ts';
import { inventStory, rolesToFake, tell } from './mind/story.ts';
import type { Story } from './mind/story.ts';
import { converse } from './talk.ts';
import { closeCall, temperamentOf } from './temperament.ts';
import type { Temperament } from './temperament.ts';
import type { ThinkingAgent, Thought } from './thinking.ts';

/** Above this, the town will convict whatever I do, so I may as well join in. */
const DOOMED = 0.12;
/** Executing the Jester ends the game, so schemers back off beyond this chance of it. */
const JESTER_RISK = 0.35;

interface Scene {
  /** What I know. */
  mine: Situation;
  /** What the town makes of it all. */
  eye: Situation;
  /** Living players I look after: teammates, a Guardian's ward, or the Mafia a Sympathizer believes in. */
  friends: PlayerId[];
  /** The Executioner's target, while they still need them executed. */
  prey: PlayerId | null;
  temper: Temperament;
  source: Rng;
}

interface Line {
  words: Statement[];
  story: Story | null;
  why: string;
}

/**
 * Plays everyone outside the town. They all imagine how the town would react to
 * a lie before telling it. The Jester picks what makes the town most eager to
 * execute them. Everyone else picks what makes them and their friends look best.
 */
export function createEvilBot(gameSeed: number, seat: PlayerId, onThought?: (t: Thought) => void): ThinkingAgent {
  const source: Rng = { rng: mixSeed(gameSeed, seat, 0xe711) };
  const temper = temperamentOf(source);
  /** Whether this one would rather admit to being a harmless loner than make something up. */
  const frank = random(source) < 0.5;
  const assessMine = createAssessor();
  const assessPublic = createAssessor();
  let story: Story | null = null;

  function look(view: PlayerView): Scene {
    const mine = assessMine(view);
    const eye = assessPublic(publicEye(view).view);
    const friends = view.players.filter((p) => p.alive && p.id !== view.me && p.role !== null && ROLES[p.role].side === 'mafia').map((p) => p.id);
    const markAlive = view.mark !== null && view.players[view.mark]!.alive;
    if (view.myRole === 'Guardian' && markAlive) friends.push(view.mark!);
    if (view.myRole === 'Sympathizer') friends.push(...mine.others.filter((id) => mine.beliefs.team.mafia[id]! > 0.5));
    const prey = view.myRole === 'Executioner' && markAlive ? view.mark : null;
    return { mine, eye: { ...eye, view: { ...eye.view, votes: view.votes } }, friends, prey, temper, source };
  }

  function decide(view: PlayerView, decision: Decision): Response {
    const scene = look(view);
    const note = (why: string) => onThought?.({ player: view.me, day: view.day, about: decision.kind, why, team: scene.mine.beliefs.team });
    const jester = view.myRole === 'Jester';
    switch (decision.kind) {
      case 'night': {
        const { pick, why } = nightWork(scene, decision);
        note(why);
        return { kind: 'night', target: pick };
      }
      case 'speak':
      case 'defend': {
        const onTrial = decision.kind === 'defend';
        const line = jester ? jesterTalk(scene, story, onTrial) : schemerTalk(scene, story, frank, onTrial);
        story = line.story ?? story;
        note(line.why);
        if (onTrial) return { kind: 'defend', statements: line.words.slice(0, decision.maxStatements) };
        const { mine, eye } = scene;
        const face: Situation = { ...eye, view, others: mine.others, suspects: eye.suspects.filter((x) => x.id !== view.me) };
        const claimed = mine.file.testimony[view.me]!.claims.length > 0;
        const lastNight = claimed && story ? story.reports.filter((r) => r.night === view.day).map((r): Statement => ({ type: 'report', ...r })) : [];
        return {
          kind: 'speak',
          statements: converse(line.words, { s: face, temper, source, friends: scene.friends, lastNight }, decision.maxStatements),
        };
      }
      case 'nominate': {
        const { pick, why } = jester ? jesterNominee(scene, decision.candidates) : schemerNominee(scene, decision.candidates);
        note(why);
        return { kind: 'nominate', target: pick };
      }
      case 'judge': {
        const { pick, why } = jester ? jesterVerdict(scene, decision.accused) : schemerVerdict(scene, decision.accused);
        note(why);
        return { kind: 'judge', verdict: pick };
      }
    }
  }

  return {
    decide,
    memory: () => structuredClone({ rng: source.rng, story }),
    recall(memory) {
      source.rng = memory.rng;
      story = (memory.story ?? null) as Story | null;
    },
    beliefs: (view) => assessMine(view).beliefs,
    writeWill(view) {
      const file = readCase(view);
      const roles = rolesToFake(view, file);
      const kept = roles.find((r) => r === story?.role);
      const role = kept ?? (roles.length > 0 ? pick(source, roles) : null);
      if (role === null) return [];
      story = inventStory(view, file, role, story, source);
      return [{ type: 'claim', role }, ...story.reports.map((r): Statement => ({ type: 'report', ...r }))];
    },
  };
}

// --- Night ---------------------------------------------------------------

function nightWork(scene: Scene, { ability, targets }: Extract<Decision, { kind: 'night' }>): Choice<PlayerId | null> {
  const { mine, eye, friends, temper, source } = scene;
  const { view, names, beliefs } = mine;
  const { me } = view;
  if (targets.length === 0) return { pick: null, why: 'There is nobody to visit' };
  const danger = (id: PlayerId) => view.roleList.reduce((sum, r) => sum + beliefs.role(id, r) * VALUE[r], 0);
  const loosely = { ...temper, whim: temper.whim * 12 };

  switch (ability) {
    case 'kill':
      return chooseVictim(scene, targets);
    case 'stab': {
      // Everyone is an enemy, the Mafia included.
      const target = closeCall(targets, (id) => danger(id) + 3 * beliefs.team.mafia[id]!, loosely, source);
      return { pick: target, why: `${names[target]} stands in my way` };
    }
    case 'clean': {
      if (view.day < view.firstKillNight || random(source) < 0.3) return { pick: null, why: 'I save my cleaning kit for a better night' };
      const { pick: target } = chooseVictim({ ...scene, temper: { ...temper, whim: 0.002 } }, targets);
      return { pick: target, why: `If ${names[target!]} dies tonight, nobody will read their will` };
    }
    case 'poison':
    case 'silence':
    case 'block': {
      const target = closeCall(targets, danger, loosely, source);
      const verb = { poison: 'poison', silence: 'silence', block: 'distract' }[ability];
      return { pick: target, why: `${names[target]} could hurt us, so I ${verb} them` };
    }
    case 'consult': {
      const known = (id: PlayerId) => mine.file.uncovered.has(id);
      const target = closeCall(targets, (id) => (known(id) ? -1 : uncertainty(view.roleList.map((r) => beliefs.role(id, r))) / 4), loosely, source);
      return { pick: target, why: `Knowing what ${names[target]} is would help us most` };
    }
    case 'scout': {
      const target = weighted(targets, (id) => mafiaInterest(eye, id) ** 2, source);
      return { pick: target, why: `Whoever protects ${names[target]} will show themselves` };
    }
    case 'cover': {
      const target = closeCall(targets, (id) => heatOn(eye, id), loosely, source);
      return { pick: target, why: `The town may look into ${target === me ? 'me' : names[target]}, so I tidy up the evidence` };
    }
    case 'frame': {
      // Investigators go for people they can't place, so frame whoever the town is least sure about.
      const unsure = (id: PlayerId) => eye.beliefs.team.town[id]! * (1 - eye.beliefs.team.town[id]!) + 0.02;
      const target = weighted(targets, (id) => (beliefs.team.town[id]! * unsure(id)) ** 2, source);
      return { pick: target, why: `The town may well look into ${names[target]}, so I make them look guilty` };
    }
    case 'douse': {
      const ready = view.doused.length;
      const houses = targets.filter((id) => id !== me);
      if (targets.includes(me) && (houses.length === 0 || ready >= Math.max(2, Math.ceil(mine.others.length * 0.35)))) {
        return { pick: me, why: `${ready} houses are soaked in oil. Time to light the match` };
      }
      if (houses.length === 0) return { pick: null, why: 'Every house is soaked' };
      const target = closeCall(houses, danger, loosely, source);
      return { pick: target, why: `${names[target]}'s house is next for the oil` };
    }
    case 'vest':
    case 'ward': {
      const who = ability === 'vest' ? me : view.mark!;
      const nights = view.day >= view.firstKillNight;
      const attractive = mafiaInterest(eye, who) / Math.max(...eye.others.map((id) => mafiaInterest(eye, id)), 0.01);
      const use = nights && random(source) < 0.2 + 0.4 * attractive;
      const why = use ? `Someone might come for ${who === me ? 'me' : names[who]} tonight` : 'I save it for a more dangerous night';
      return { pick: use ? who : null, why };
    }
    default:
      throw new Error(`${view.myRole} can't use ${ability}`);
  }

  function chooseVictim({ temper }: Scene, options: PlayerId[]): Choice<PlayerId | null> {
    const doctorAbout = view.roleList.includes('Doctor') && ![...mine.file.deaths.values()].some((d) => d.role === 'Doctor');
    const interest = (id: PlayerId) => mafiaInterest(eye, id) ** 2;
    const allInterest = options.reduce((sum, id) => sum + interest(id), 0.01);
    const value = (id: PlayerId) => {
      // Someone the town distrusts is more use alive: they may get executed instead of us.
      const trusted = 0.25 + 0.75 * eye.beliefs.team.town[id]!;
      const guarded = doctorAbout ? 0.8 * (interest(id) / allInterest) : 0;
      const onToUs = [me, ...friends].some((m) => mine.file.testimony[id]!.accusedOnResult.has(m));
      const dying = mine.file.harmed.has(id) && view.events.some((e) => e.type === 'ill' && e.player === id && e.day === view.day - 1);
      return danger(id) * trusted * (1 - guarded) * (onToUs ? 1.4 : 1) * (dying ? 0.3 : 1);
    };
    const victim = closeCall(options, value, { ...temper, whim: temper.whim * 12 }, source);
    const claim = mine.file.testimony[victim]!.claims.at(-1);
    return { pick: victim, why: `${names[victim]} is the biggest threat to us${claim ? `: they say they are the ${claim}` : ''}` };
  }
}

// --- Day: talking --------------------------------------------------------

/** Tries out a few identities. Fewer early on, when imagining takes longest. */
function possibleStories({ mine, source }: Scene, draft: Story | null, frank: boolean): { story: Story; words: Statement[] }[] {
  const { view, file } = mine;
  const roles: TownRole[] = rolesToFake(view, file);
  const drafted = roles.find((r) => r === draft?.role);
  const tries = view.players.filter((p) => p.alive).length > 8 ? 4 : 7;
  const stories: Story[] = [];
  const claimed = file.testimony[view.me]!.claims.at(-1);
  // Harmless loners can simply tell the truth.
  if (ROLES[view.myRole].team === 'loner' && (claimed === view.myRole || (frank && claimed === undefined))) stories.push({ role: view.myRole, reports: [] });
  else if (roles.length === 1) for (let i = 0; i < 2; i++) stories.push(inventStory(view, file, roles[0]!, draft, source));
  else if (roles.length > 1) {
    if (drafted) stories.push(inventStory(view, file, drafted, draft, source));
    while (stories.length < tries) stories.push(inventStory(view, file, pick(source, roles), draft, source));
  }
  return stories.map((story) => ({ story, words: tell(view, file, story, 3) }));
}

/** How good my position looks to the town after some words. Higher is better. */
function standing(scene: Scene, words: Statement[]): number {
  const { mine, friends, prey } = scene;
  const eye = words.length > 0 ? publicEye(mine.view, words) : scene.eye;
  const me = heatOn(eye, mine.view.me);
  const others = friends.reduce((sum, id) => sum + Math.max(0, heatOn(eye, id)), 0);
  const ours = [mine.view.me, ...friends];
  const scapegoat = Math.max(0, ...eye.suspects.filter((x) => !ours.includes(x.id)).map((x) => x.gain));
  return -me - 0.5 * others + (prey !== null ? heatOn(eye, prey) : 0.3 * scapegoat);
}

function schemerTalk(scene: Scene, draft: Story | null, frank: boolean, onTrial: boolean): Line {
  const { mine, eye, friends, prey, temper, source } = scene;
  const { view, file, names } = mine;
  const me = view.me;
  const ours = [me, ...friends];
  const claimed = file.testimony[me]!.claims.length > 0;
  const heat = `the town thinks there is a ${percent(eye.beliefs.threat[me]!)} chance that I am a killer`;

  // Someone's evidence points at us: consider calling them a liar before the vote.
  const witness = mine.others.find((id) => !ours.includes(id) && [...file.testimony[id]!.accusedOnResult].some((t) => ours.includes(t)));
  const cornered = onTrial || claimed || mustSpeakUp(view, me);
  if (cornered || (witness !== undefined && heatOn(eye, me) > eye.worthwhile)) {
    const options = possibleStories(scene, draft, frank).filter((o) => o.words.length > 0);
    if (options.length > 0) {
      const scored = options.length > 1 ? options.map((o) => ({ ...o, score: standing(scene, o.words) })) : options.map((o) => ({ ...o, score: 0 }));
      const chosen = closeCall(scored, (o) => o.score, temper, source);
      if (cornered || chosen.score > standing(scene, [])) {
        const words = onTrial ? chosen.words : [...chosen.words.slice(0, 2), ...accuseForUs(scene)];
        const honest = chosen.story.role === view.myRole;
        return { words, story: chosen.story, why: `Since ${heat}, ${honest ? 'I tell them what I really am' : `posing as the ${chosen.story.role} looks best`}` };
      }
    }
    if (onTrial) return { words: [{ type: 'defend', target: me, reason: 'hunch' }], story: null, why: 'I have no story left to tell' };
  }

  const accusation = accuseForUs(scene);
  if (accusation.length > 0) {
    const target = accusation[0]!.target;
    let why = `The town already doubts ${names[target]}. I push them along`;
    if (target === prey) why = `${names[target]} is the one I need executed`;
    else if (friends.includes(target)) why = `${names[target]} is finished, so I turn on them to look honest`;
    return { words: accusation, story: null, why };
  }

  // Sound helpful, and learn who holds the dangerous roles.
  const silent = mine.others.filter((id) => !ours.includes(id) && file.testimony[id]!.claims.length === 0);
  if (silent.length > 0 && random(source) < 0.6 * temper.talkative && !iSaidToday(view, (s) => s.type === 'ask')) {
    const target = pick(source, silent);
    const question = view.day > 1 && random(source) < 0.4 ? 'lastNight' : 'role';
    return { words: [{ type: 'ask', target, question }], story: null, why: `I would love to know what ${names[target]} is` };
  }
  return { words: [], story: null, why: `Only a little pressure: ${heat}. I keep my head down` };
}

/** An accusation that helps me and that an honest player could have made. */
function accuseForUs({ mine, eye, friends, prey, temper, source }: Scene): Extract<Statement, { type: 'accuse' }>[] {
  const { view } = mine;
  const fresh = (id: PlayerId) => !iSaidToday(view, (s) => (s.type === 'accuse' || s.type === 'counter') && s.target === id);
  const accuse = (id: PlayerId): Extract<Statement, { type: 'accuse' }>[] => [{ type: 'accuse', target: id, reason: reasonAgainst(mine, id) }];
  // Pushing at once, or every single time, would give the Executioner away.
  if (prey !== null && fresh(prey) && (view.day > 1 || view.roundsLeft === 0) && random(source) < 0.75) return accuse(prey);

  const suspects = eye.suspects.filter((x) => x.id !== view.me && x.gain > temper.caution * eye.worthwhile && standsOut(eye, x.id));
  const doomed = suspects.find((x) => friends.includes(x.id) && x.gain > DOOMED);
  if (doomed && fresh(doomed.id) && random(source) < 0.5) return accuse(doomed.id);
  const useful = suspects.filter((x) => !friends.includes(x.id) && mine.beliefs.team.jester[x.id]! < JESTER_RISK && fresh(x.id));
  return useful.length > 0 ? accuse(closeCall(useful, (x) => x.gain, temper, source).id) : [];
}

function jesterTalk(scene: Scene, draft: Story | null, onTrial: boolean): Line {
  const { mine, eye, temper, source } = scene;
  const { view, names } = mine;
  // Starting too early looks like exactly what it is.
  if (!onTrial && view.day === 1 && view.roundsLeft! > 0) return { words: [], story: null, why: 'I play it straight for now' };
  const trusted = closeCall(mine.others, (id) => eye.beliefs.team.town[id]!, temper, source);
  const shady = eye.suspects.find((x) => x.id !== view.me)?.id;
  const options: Line[] = [
    { words: [], story: null, why: 'Saying nothing looks bad enough' },
    { words: [{ type: 'accuse', target: trusted, reason: 'hunch' }], story: null, why: `Attacking ${names[trusted]}, whom everyone trusts, looks suspicious` },
    ...possibleStories(scene, draft, false).map(({ story, words }) => ({ words, story, why: `Badly posing as the ${story.role} should get their attention` })),
  ];
  if (shady !== undefined) options.push({ words: [{ type: 'defend', target: shady, reason: 'hunch' }], story: null, why: `Sticking up for ${names[shady]} makes me look like their partner` });
  return closeCall(options, (o) => heatOn(o.words.length > 0 ? publicEye(view, o.words) : eye, view.me), temper, source);
}

// --- Day: voting ---------------------------------------------------------

function schemerNominee({ mine, eye, friends, prey, temper, source }: Scene, candidates: PlayerId[]): Choice<PlayerId | null> {
  const { view, names } = mine;
  const needed = votesNeededFor(mine.others.length + 1);
  const votes = (id: PlayerId) => votesAgainst(view, id);
  if (prey !== null && candidates.includes(prey) && (votes(prey) > 0 || heatOn(eye, prey) > 0 || random(source) < 0.5)) {
    return { pick: prey, why: `I need ${names[prey]} executed` };
  }
  const lost = candidates.find((id) => friends.includes(id) && votes(id) >= 2 && heatOn(eye, id) > DOOMED);
  if (lost !== undefined && view.myRole !== 'Guardian') return { pick: lost, why: `I can't save ${names[lost]}, so I vote with the town` };

  const targets = candidates.filter((id) => !friends.includes(id) && mine.beliefs.team.jester[id]! < JESTER_RISK);
  // A lone killer is everyone's problem, and the Mafia can't deal with them at night.
  const rival = targets.find((id) => mine.beliefs.team.killer[id]! > 0.6);
  if (rival !== undefined) return { pick: rival, why: `${describe(mine, rival)} will kill us all if we let them` };
  // A vote needs some excuse: public doubt, or company.
  const plausible = targets.filter((id) => heatOn(eye, id) > 0 || votes(id) > 0);
  if (plausible.length === 0) return { pick: null, why: 'There is nobody I could vote for without raising eyebrows' };
  const chosen = closeCall(plausible, (id) => heatOn(eye, id) + (0.15 * votes(id)) / needed, temper, source);
  return { pick: chosen, why: `Better ${names[chosen]} than me, and the town may go along with it` };
}

function schemerVerdict({ mine, eye, friends, prey }: Scene, accused: PlayerId): Choice<Verdict> {
  const heat = heatOn(eye, accused);
  const name = mine.names[accused]!;
  if (accused === prey) return { pick: 'guilty', why: `This is what I came for: ${name} has to die` };
  if (friends.includes(accused)) {
    if (heat > DOOMED && mine.view.myRole !== 'Guardian') return { pick: 'guilty', why: `I would rather keep ${name}, but they are finished. Voting guilty buys me trust` };
    return { pick: 'innocent', why: `I need ${name} alive, and they might still be saved` };
  }
  if (mine.beliefs.team.jester[accused]! > JESTER_RISK) return { pick: 'innocent', why: `${describe(mine, accused)}: executing the Jester would lose me the game` };
  if (ROLES[mine.view.myRole].team === 'loner' && mine.view.myRole !== 'Sympathizer') {
    return heat > 0 ? { pick: 'guilty', why: 'I go along with the town' } : { pick: 'innocent', why: 'I go along with the town' };
  }
  if (heat < -0.1) return { pick: 'abstain', why: `Everyone trusts ${name}. Voting guilty would give me away` };
  return { pick: 'guilty', why: `${name} is in my way, so one fewer to deal with` };
}

function jesterNominee({ mine, source }: Scene, candidates: PlayerId[]): Choice<PlayerId | null> {
  if (candidates.length === 0 || random(source) < 0.4) return { pick: null, why: 'I would rather they voted for me' };
  const target = pick(source, candidates);
  return { pick: target, why: `A strange vote for ${mine.names[target]} might draw attention` };
}

function jesterVerdict({ mine, eye, source }: Scene, accused: PlayerId): Choice<Verdict> {
  const guilty = heatOn(eye, accused) > 0;
  const contrary = random(source) < 0.75;
  if (contrary) return { pick: guilty ? 'innocent' : 'guilty', why: `The town thinks otherwise about ${mine.names[accused]}, so this looks bad for me` };
  return { pick: guilty ? 'guilty' : 'innocent', why: 'I go along with the town this time' };
}
