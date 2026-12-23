import { mixSeed, pick, random, votesNeededFor } from '../engine/index.ts';
import type { Decision, PlayerId, PlayerView, Response, Rng, Role, Statement, Verdict } from '../engine/index.ts';
import { readCase } from './mind/casefile.ts';
import { heatOn, publicEye } from './mind/image.ts';
import {
  WORTH_VOTING, createAssessor, describe, iSaidToday, mafiaInterest, mustSpeakUp, percent, reasonAgainst, standsOut, votesAgainst, weighted,
} from './mind/situation.ts';
import type { Choice, Situation } from './mind/situation.ts';
import { inventStory, rolesToFake, tell } from './mind/story.ts';
import type { Story } from './mind/story.ts';
import { closeCall, temperamentOf } from './temperament.ts';
import type { Temperament } from './temperament.ts';
import type { ThinkingAgent, Thought } from './thinking.ts';

/** How much each role threatens the Mafia. */
const DANGER: Record<Role, number> = {
  Sheriff: 4, Investigator: 3.2, Lookout: 3.2, Vigilante: 2.8, Doctor: 2.5, Escort: 2.2,
  Jester: 0.8, Godfather: 0, Mafioso: 0, Framer: 0,
};
/** Above this, the town will convict whatever I do, so I may as well join in. */
const DOOMED = 0.12;
/** The Mafia lose if the Jester is executed, so they back off beyond this chance of it. */
const JESTER_RISK = 0.35;

interface Scene {
  /** What I know. */
  mine: Situation;
  /** What the town makes of it all. */
  eye: Situation;
  /** Living teammates. Empty for the Jester. */
  team: PlayerId[];
  temper: Temperament;
  source: Rng;
}

interface Line {
  words: Statement[];
  story: Story | null;
  why: string;
}

/**
 * Plays the Mafia and the Jester. Both imagine how the town would react to a
 * lie before telling it. The Mafia pick what makes them look best; the Jester
 * picks what makes the town most eager to execute them.
 */
export function createEvilBot(gameSeed: number, seat: PlayerId, onThought?: (t: Thought) => void): ThinkingAgent {
  const source: Rng = { rng: mixSeed(gameSeed, seat, 0xe711) };
  const temper = temperamentOf(source);
  const assessMine = createAssessor();
  const assessPublic = createAssessor();
  let story: Story | null = null;

  function look(view: PlayerView): Scene {
    const team = view.players.filter((p) => p.alive && p.id !== view.me && p.role !== null).map((p) => p.id);
    // The public's view changes only when mine does, so one cache key serves both.
    const eye = assessPublic(publicEye(view).view);
    return { mine: assessMine(view), eye: { ...eye, view: { ...eye.view, votes: view.votes } }, team, temper, source };
  }

  function decide(view: PlayerView, decision: Decision): Response {
    const scene = look(view);
    const { beliefs } = scene.mine;
    const note = (why: string) =>
      onThought?.({ player: view.me, day: view.day, about: decision.kind, why, mafia: [...beliefs.mafia], jester: [...beliefs.jester] });
    const jester = view.myRole === 'Jester';
    switch (decision.kind) {
      case 'night': {
        const { pick, why } = decision.ability === 'frame' ? chooseFrame(scene, decision.targets) : chooseVictim(scene, decision.targets);
        note(why);
        return { kind: 'night', target: pick };
      }
      case 'speak':
      case 'defend': {
        const onTrial = decision.kind === 'defend';
        const line = jester ? jesterTalk(scene, story, onTrial) : mafiaTalk(scene, story, onTrial);
        story = line.story ?? story;
        note(line.why);
        return { kind: decision.kind, statements: line.words.slice(0, decision.maxStatements) };
      }
      case 'nominate': {
        const { pick, why } = jester ? jesterNominee(scene, decision.candidates) : mafiaNominee(scene, decision.candidates);
        note(why);
        return { kind: 'nominate', target: pick };
      }
      case 'judge': {
        const { pick, why } = jester ? jesterVerdict(scene, decision.accused) : mafiaVerdict(scene, decision.accused);
        note(why);
        return { kind: 'judge', verdict: pick };
      }
    }
  }

  return {
    decide,
    beliefs: (view) => assessMine(view).beliefs,
    writeWill(view) {
      const file = readCase(view);
      const roles = rolesToFake(view, file);
      const role = story && roles.includes(story.role) ? story.role : roles.length > 0 ? pick(source, roles) : null;
      if (role === null) return [];
      story = inventStory(view, file, role, story, source);
      return [{ type: 'claim', role }, ...story.reports.map((r): Statement => ({ type: 'report', ...r }))];
    },
  };
}

// --- Night: the Mafia ----------------------------------------------------

function chooseVictim(scene: Scene, targets: PlayerId[]): Choice<PlayerId | null> {
  if (targets.length === 0) return { pick: null, why: 'There is nobody to attack' };
  const { mine, eye, team, temper, source } = scene;
  const doctorAlive = mine.view.roleList.includes('Doctor') && ![...mine.file.deaths.values()].some((d) => d.role === 'Doctor');
  const interest = (id: PlayerId) => mafiaInterest(eye, id) ** 2;
  const allInterest = targets.reduce((sum, id) => sum + interest(id), 0);
  const value = (id: PlayerId) => {
    const danger = (Object.keys(DANGER) as Role[]).reduce((sum, r) => sum + mine.beliefs.role(id, r) * DANGER[r], 0);
    // Someone the town distrusts is more use alive: they may get executed instead of us.
    const trusted = 0.25 + 0.75 * eye.beliefs.town[id]!;
    const guarded = doctorAlive ? 0.8 * (interest(id) / allInterest) : 0;
    const onToUs = [mine.view.me, ...team].some((m) => mine.file.testimony[id]!.accusedOnResult.has(m));
    return danger * trusted * (1 - guarded) * (onToUs ? 1.4 : 1);
  };
  const victim = closeCall(targets, value, { ...temper, whim: temper.whim * 12 }, source);
  const claim = mine.file.testimony[victim]!.claims.at(-1);
  return { pick: victim, why: `${mine.names[victim]} is the biggest threat to us${claim ? `: they say they are the ${claim}` : ''}` };
}

function chooseFrame({ mine, eye, source }: Scene, targets: PlayerId[]): Choice<PlayerId | null> {
  if (targets.length === 0) return { pick: null, why: 'There is nobody to frame' };
  // Investigators go for people they can't place, so frame whoever the town is least sure about.
  const unsure = (id: PlayerId) => eye.beliefs.town[id]! * (1 - eye.beliefs.town[id]!) + 0.02;
  const target = weighted(targets, (id) => (mine.beliefs.town[id]! * unsure(id)) ** 2, source);
  return { pick: target, why: `The town may well look into ${mine.names[target]}, so I make them look guilty` };
}

// --- Day: talking --------------------------------------------------------

/** Tries out a few false identities. Fewer early on, when imagining takes longest. */
function possibleStories({ mine, source }: Scene, draft: Story | null): { story: Story; words: Statement[] }[] {
  const { view, file } = mine;
  const roles = rolesToFake(view, file);
  if (roles.length === 0) return [];
  const tries = view.players.filter((p) => p.alive).length > 8 ? 4 : 9;
  const stories = Array.from({ length: roles.length === 1 ? 3 : tries }, (_, i) =>
    inventStory(view, file, roles[i % roles.length]!, draft, source));
  return stories.map((story) => ({ story, words: tell(view, file, story, 3) }));
}

/** How good the Mafia's position looks to the town after some words. Higher is better for us. */
function standing(scene: Scene, words: Statement[]): number {
  const eye = words.length > 0 ? publicEye(scene.mine.view, words) : scene.eye;
  const me = heatOn(eye, scene.mine.view.me);
  const team = scene.team.reduce((sum, id) => sum + Math.max(0, heatOn(eye, id)), 0);
  const ours = [scene.mine.view.me, ...scene.team];
  const scapegoat = Math.max(0, ...eye.suspects.filter((x) => !ours.includes(x.id)).map((x) => x.gain));
  return -me - 0.5 * team + 0.3 * scapegoat;
}

function mafiaTalk(scene: Scene, draft: Story | null, onTrial: boolean): Line {
  const { mine, eye, team, temper, source } = scene;
  const { view, file, names } = mine;
  const me = view.me;
  const ours = [me, ...team];
  const claimed = file.testimony[me]!.claims.length > 0;
  const heat = `${percent(eye.beliefs.mafia[me]!)} of the town's suspicion is on me`;

  // Someone's evidence points at us: consider calling them a liar before the vote.
  const witness = mine.others.find((id) => {
    if (ours.includes(id)) return false;
    const t = file.testimony[id]!;
    return t.reports.some((r) => r.finding.by === 'Sheriff' && r.finding.suspicious && ours.includes(r.target));
  });
  const cornered = onTrial || claimed || mustSpeakUp(view, me);
  if (cornered || (witness !== undefined && heatOn(eye, me) > WORTH_VOTING)) {
    const options = possibleStories(scene, draft).filter((o) => o.words.length > 0);
    if (options.length > 0) {
      const scored = options.map((o) => ({ ...o, score: standing(scene, o.words) }));
      const chosen = closeCall(scored, (o) => o.score, temper, source);
      if (cornered || chosen.score > standing(scene, [])) {
        const words = onTrial ? chosen.words : [...chosen.words.slice(0, 2), ...accuseForUs(scene)];
        return { words, story: chosen.story, why: `${heat}. Posing as the ${chosen.story.role} looks best` };
      }
    }
    if (onTrial) return { words: [{ type: 'defend', target: me, reason: 'hunch' }], story: null, why: 'I have no story left to tell' };
  }

  const accusation = accuseForUs(scene);
  if (accusation.length > 0) {
    const [a] = accusation;
    const target = (a as Extract<Statement, { type: 'accuse' }>).target;
    const why = team.includes(target) ? `${names[target]} is finished, so I turn on them to look honest` : `The town already doubts ${names[target]}. I push them along`;
    return { words: accusation, story: null, why };
  }

  // Sound helpful, and learn who holds the dangerous roles.
  const silent = mine.others.filter((id) => !ours.includes(id) && file.testimony[id]!.claims.length === 0);
  if (silent.length > 0 && random(source) < temper.talkative && !iSaidToday(view, (s) => s.type === 'ask')) {
    const target = pick(source, silent);
    const question = view.day > 1 && random(source) < 0.3 ? 'lastNight' : 'role';
    return { words: [{ type: 'ask', target, question }], story: null, why: `If ${names[target]} answers, we learn whether to kill them` };
  }
  return { words: [], story: null, why: `Only ${heat}, so I keep my head down` };
}

/** An accusation that helps the Mafia and that an honest player could have made. */
function accuseForUs({ mine, eye, team, temper, source }: Scene): Statement[] {
  const { view } = mine;
  const fresh = (id: PlayerId) => !iSaidToday(view, (s) => (s.type === 'accuse' || s.type === 'counter') && s.target === id);
  const accuse = (id: PlayerId): Statement[] => [{ type: 'accuse', target: id, reason: reasonAgainst(mine, id) }];

  const suspects = eye.suspects.filter((x) => x.id !== view.me && x.gain > temper.caution * WORTH_VOTING && standsOut(eye, x.id));
  const doomed = suspects.find((x) => team.includes(x.id) && x.gain > DOOMED);
  if (doomed && fresh(doomed.id) && random(source) < 0.5) return accuse(doomed.id);
  const useful = suspects.filter((x) => !team.includes(x.id) && mine.beliefs.jester[x.id]! < JESTER_RISK && fresh(x.id));
  return useful.length > 0 ? accuse(closeCall(useful, (x) => x.gain, temper, source).id) : [];
}

function jesterTalk(scene: Scene, draft: Story | null, onTrial: boolean): Line {
  const { mine, eye, temper, source } = scene;
  const { view, names } = mine;
  // Starting too early looks like exactly what it is.
  if (!onTrial && view.day === 1 && view.roundsLeft! > 0) {
    const target = pick(source, mine.others);
    return { words: [{ type: 'ask', target, question: 'role' }], story: null, why: 'I play it straight for now' };
  }
  const trusted = closeCall(mine.others, (id) => eye.beliefs.town[id]!, temper, source);
  const shady = eye.suspects.find((x) => x.id !== view.me)?.id;
  const options: Line[] = [
    { words: [], story: null, why: 'Saying nothing looks bad enough' },
    { words: [{ type: 'accuse', target: trusted, reason: 'hunch' }], story: null, why: `Attacking ${names[trusted]}, whom everyone trusts, looks suspicious` },
    ...possibleStories(scene, draft).map(({ story, words }) => ({ words, story, why: `Badly posing as the ${story.role} should get their attention` })),
  ];
  if (shady !== undefined) options.push({ words: [{ type: 'defend', target: shady, reason: 'hunch' }], story: null, why: `Sticking up for ${names[shady]} makes me look like their partner` });
  return closeCall(options, (o) => heatOn(o.words.length > 0 ? publicEye(view, o.words) : eye, view.me), temper, source);
}

// --- Day: voting ---------------------------------------------------------

function mafiaNominee({ mine, eye, team, temper, source }: Scene, candidates: PlayerId[]): Choice<PlayerId | null> {
  const { view } = mine;
  const needed = votesNeededFor(mine.others.length + 1);
  const votes = (id: PlayerId) => votesAgainst(view, id);
  const lost = candidates.find((id) => team.includes(id) && votes(id) >= 2 && heatOn(eye, id) > DOOMED);
  if (lost !== undefined) return { pick: lost, why: `I can't save ${mine.names[lost]}, so I vote with the town` };

  const targets = candidates.filter((id) => !team.includes(id) && mine.beliefs.jester[id]! < JESTER_RISK);
  // A vote needs some excuse: public doubt, or company.
  const plausible = targets.filter((id) => heatOn(eye, id) > 0 || votes(id) > 0);
  if (plausible.length === 0) return { pick: null, why: 'There is nobody I could vote for without raising eyebrows' };
  const chosen = closeCall(plausible, (id) => heatOn(eye, id) + (0.15 * votes(id)) / needed, temper, source);
  return { pick: chosen, why: `${mine.names[chosen]} is not one of us, and the town may go along with it` };
}

function mafiaVerdict({ mine, eye, team }: Scene, accused: PlayerId): Choice<Verdict> {
  const heat = heatOn(eye, accused);
  const name = mine.names[accused]!;
  if (team.includes(accused)) {
    if (heat > DOOMED) return { pick: 'guilty', why: `${name} is one of us, but they are finished. Voting guilty buys me trust` };
    return { pick: 'innocent', why: `${name} is one of us, and might still be saved` };
  }
  if (mine.beliefs.jester[accused]! > JESTER_RISK) return { pick: 'innocent', why: `${describe(mine, accused)}: executing the Jester would lose us the game` };
  if (heat < -0.1) return { pick: 'abstain', why: `Everyone trusts ${name}. Voting guilty would give me away` };
  return { pick: 'guilty', why: `${name} is not one of us, so one fewer to deal with` };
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
