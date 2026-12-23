import { ROLES, pick, random } from '../engine/index.ts';
import type { GameEvent, Mood, PlayerId, Rng, Statement } from '../engine/index.ts';
import { iSaidToday, reasonAgainst, saidToday, standsOut } from './mind/situation.ts';
import type { Situation } from './mind/situation.ts';
import type { Temperament } from './temperament.ts';

/** How someone comes across in conversation, whatever they are up to underneath. */
interface Manner {
  /** The situation they speak from. A schemer speaks from the public's. */
  s: Situation;
  temper: Temperament;
  source: Rng;
  /** Players they won't speak against. */
  friends: readonly PlayerId[];
  /** What they would say about last night if asked. Empty means they would rather not say. */
  lastNight: Statement[];
}

/**
 * Fills out a turn with the things people say to each other: answers to
 * questions, opinions on what others claimed, and small talk. `planned` is
 * what they were going to say anyway, which comes first.
 */
export function converse(planned: Statement[], manner: Manner, max: number): Statement[] {
  const lines = [...planned];
  const add = (s: Statement | null) => {
    if (s && lines.length < max && !lines.some((l) => JSON.stringify(l) === JSON.stringify(s))) lines.push(s);
  };
  if (!planned.some((l) => l.type === 'claim' || l.type === 'counter' || l.type === 'reveal')) add(answer(manner, lines));
  const { temper, source, s } = manner;
  if (lines.length < 2 && random(source) < temper.talkative) add(opinion(manner));
  const firstTurn = !s.view.events.some((e) => e.type === 'said' && e.player === s.view.me && e.day === s.view.day);
  if (lines.length < 2 && random(source) < (firstTurn ? temper.chatty : temper.chatty / 2)) {
    const remark = smallTalk(manner, firstTurn);
    // An opening remark sounds odd after the accusations.
    if (remark && firstTurn && lines.length < max) lines.unshift(remark);
    else add(remark);
  }
  return lines.slice(0, max);
}

/** Answers the latest question put to me since I last spoke. */
function answer({ s, friends, lastNight }: Manner, planned: Statement[]): Statement | null {
  const { view } = s;
  const said = saidToday(view);
  const since = said.slice(said.findLastIndex((e) => e.player === view.me) + 1);
  const asked = since.findLast((e) => e.statement.type === 'ask' && e.statement.target === view.me);
  if (asked?.statement.type !== 'ask') return null;
  const mine = s.file.testimony[view.me]!;
  const top = s.suspects.find((x) => !friends.includes(x.id) && standsOut(s, x.id));
  const suspicion = (id: PlayerId): Statement => ({ type: 'accuse', target: id, reason: reasonAgainst(s, id) });
  switch (asked.statement.question) {
    case 'role':
      return mine.claims.length > 0 ? { type: 'claim', role: mine.claims.at(-1)! } : { type: 'dodge' };
    case 'lastNight':
      return lastNight[0] ?? { type: 'dodge' };
    case 'suspect':
      if (planned.some((l) => l.type === 'accuse')) return null;
      return top ? suspicion(top.id) : { type: 'unsure' };
    case 'vote': {
      const last = s.file.ballots.at(-1)?.accused;
      const voted = view.events.findLast((e) => e.type === 'nominated' && e.player === view.me && e.target !== null);
      const target = voted?.type === 'nominated' ? voted.target! : last;
      return target !== undefined && target !== view.me && !friends.includes(target) ? suspicion(target) : { type: 'unsure' };
    }
    case 'whyMe':
      return friends.includes(asked.player) || !mine.accused.has(asked.player) ? { type: 'unsure' } : suspicion(asked.player);
  }
}

/** Reacts to what others have claimed and argued today. */
function opinion({ s, friends, source, temper }: Manner): Statement | null {
  const { view, beliefs, file } = s;
  const mine = file.testimony[view.me]!;
  const alive = (id: PlayerId) => view.players[id]!.alive;
  const accuser = saidToday(view).find(
    (e) => e.player !== view.me && 'target' in e.statement && e.statement.target === view.me && (e.statement.type === 'accuse' || e.statement.type === 'urge'),
  );
  if (accuser && !mine.accused.has(accuser.player) && !iSaidToday(view, (x) => x.type === 'ask') && random(source) < 0.7) {
    return { type: 'ask', target: accuser.player, question: 'whyMe' };
  }

  const claimants = [...new Set(saidToday(view).filter((e) => e.statement.type === 'claim' || e.statement.type === 'report').map((e) => e.player))]
    .filter((id) => id !== view.me && alive(id) && !mine.defended.has(id) && !mine.accused.has(id));
  const convincing = claimants.filter((id) => beliefs.team.town[id]! > 0.8);
  if (convincing.length > 0) return { type: 'believe', target: pick(source, convincing) };
  const fishy = claimants.filter((id) => !friends.includes(id) && beliefs.threat[id]! > 0.45 && standsOut(s, id));
  if (fishy.length > 0) return { type: 'doubt', target: pick(source, fishy) };

  // Two suspects who stick up for each other look like partners.
  const shady = s.others.filter((id) => !friends.includes(id) && beliefs.threat[id]! > 0.5);
  for (const a of shady) {
    const b = shady.find((x) => x !== a && file.testimony[a]!.defended.has(x));
    if (b !== undefined && !iSaidToday(view, (x) => x.type === 'link')) return { type: 'link', target: a, other: b };
  }

  const prime = s.suspects.find((x) => !friends.includes(x.id));
  if (view.roundsLeft === 0 && prime && prime.gain > 0.1 * temper.caution && !iSaidToday(view, (x) => x.type === 'urge')) {
    return { type: 'urge', target: prime.id };
  }
  const trusted = s.others.filter((id) => beliefs.team.town[id]! > 0.9 && file.testimony[id]!.reports.length > 0 && !mine.defended.has(id));
  if (trusted.length > 0 && random(source) < 0.3) return { type: 'defend', target: pick(source, trusted), reason: 'helpful' };
  if (!iSaidToday(view, (x) => x.type === 'ask') && s.others.length > 0 && random(source) < 0.35) {
    return { type: 'ask', target: pick(source, s.others), question: pick(source, view.day > 1 ? (['suspect', 'lastNight', 'suspect'] as const) : (['suspect', 'role'] as const)) };
  }
  return null;
}

function smallTalk({ s, friends, source }: Manner, firstTurn: boolean): Statement | null {
  const { view } = s;
  const react = (mood: Mood, target: PlayerId | null = null): Statement => ({ type: 'react', mood, target });
  if (iSaidToday(view, (x) => x.type === 'react')) return null;
  const heard = new Set(saidToday(view).flatMap((e) => (e.statement.type === 'react' ? [`${e.statement.mood} ${e.statement.target}`] : [])));
  const options: Statement[] = [];

  const dead = view.events.filter((e): e is Extract<GameEvent, { type: 'death' }> => e.type === 'death' && e.day === view.day && !e.causes.includes('execution'));
  if (firstTurn) {
    for (const d of dead) if (ROLES[d.role].side === 'town') options.push(react('grief', d.player), react('grief', d.player));
    if (dead.length === 0 && view.day >= view.firstKillNight) options.push(react('relief'), react('relief'));
    options.push(react('nervous'));
  }
  const target = s.others.length > 0 ? pick(source, s.others) : null;
  if (target !== null && !friends.includes(target) && s.beliefs.team.town[target]! < 0.8) options.push(react('tease', target), react('threat', target));
  const useful = saidToday(view).findLast((e) => e.statement.type === 'report' && e.player !== view.me && s.beliefs.team.town[e.player]! > 0.7);
  if (useful) options.push(react('thanks', useful.player), react('thanks', useful.player));
  if (view.roundsLeft === 0) options.push(react('wait'));
  if (s.file.testimony[view.me]!.claims.length === 0) options.push(react('innocent'));

  // Nobody wants to be the third person to say the same thing.
  const fresh = options.filter((o) => o.type === 'react' && !heard.has(`${o.mood} ${o.target}`));
  return fresh.length > 0 ? pick(source, fresh) : null;
}
