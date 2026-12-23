import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBots } from '../src/bots/index.ts';
import { createTownBot } from '../src/bots/town.ts';
import { createGame, pending, pick, runGame, submit, viewFor } from '../src/engine/index.ts';
import type { Agent, GameState, PlayerId, Response, Statement } from '../src/engine/index.ts';
import {
  DOCTOR, ESCORT, FRAMER, GODFATHER, INVESTIGATOR, JESTER, LOOKOUT, MAFIOSO, SHERIFF, VIGILANTE,
  execute, newGame, nominate, playNight,
} from './helpers.ts';

const bot = (id: PlayerId) => createTownBot(1, id);
const beliefs = (s: GameState, id: PlayerId) => bot(id).beliefs(viewFor(s, id));

/** Runs the discussion with scripted lines. Each player's lines come out on their first turn. */
function discuss(s: GameState, script: Record<PlayerId, Statement[]>): void {
  const lines = { ...script };
  while (s.phase.kind === 'discussion') {
    const { player } = pending(s)[0]!;
    submit(s, player, { kind: 'speak', statements: lines[player] ?? [] });
    delete lines[player];
  }
}

/** Advances to a player's turn in the given discussion round and asks the bot what to say. */
function words(s: GameState, id: PlayerId, round: number): Statement[] {
  while (s.phase.kind === 'discussion' && !(s.phase.round === round && s.phase.queue[0] === id)) {
    submit(s, pending(s)[0]!.player, { kind: 'speak', statements: [] });
  }
  const r = bot(id).decide(viewFor(s, id), pending(s)[0]!);
  assert.equal(r.kind, 'speak');
  return (r as Extract<Response, { kind: 'speak' }>).statements;
}

function nightTarget(s: GameState, id: PlayerId): PlayerId | null {
  const r = bot(id).decide(viewFor(s, id), pending(s).find((d) => d.player === id)!);
  return (r as Extract<Response, { kind: 'night' }>).target;
}

test('the Sheriff trusts a suspicious result, allowing for a frame', () => {
  const s = newGame();
  playNight(s, { [SHERIFF]: MAFIOSO });
  // Prior 2 in 9 for the Mafioso or Framer, against 6 in 9 for someone framed 1 time in 7.
  const expected = (2 / 9) / (2 / 9 + 6 / 9 / 7);
  assert.ok(Math.abs(beliefs(s, SHERIFF).team.mafia[MAFIOSO]! - expected) < 0.01);
});

test('with the Framer dead, a suspicious result is proof', () => {
  const s = newGame();
  playNight(s);
  execute(s, FRAMER);
  playNight(s, { [SHERIFF]: MAFIOSO });
  assert.equal(beliefs(s, SHERIFF).team.mafia[MAFIOSO], 1);
});

test('a clean result leaves only the Godfather and non-Mafia', () => {
  const s = newGame();
  playNight(s, { [SHERIFF]: GODFATHER });
  const b = beliefs(s, SHERIFF);
  assert.equal(b.role(GODFATHER, 'Mafioso') + b.role(GODFATHER, 'Framer'), 0);
  assert.ok(b.role(GODFATHER, 'Godfather') > 0);
});

test('the Lookout knows the killer was among the visitors', () => {
  const s = newGame();
  playNight(s, { [LOOKOUT]: JESTER, [MAFIOSO]: JESTER });
  assert.equal(beliefs(s, LOOKOUT).role(MAFIOSO, 'Mafioso'), 1);
});

test('the Escort suspects whoever they blocked on a quiet night, and clears them otherwise', () => {
  const quiet = newGame();
  playNight(quiet, { [ESCORT]: MAFIOSO, [MAFIOSO]: DOCTOR });
  const b = beliefs(quiet, ESCORT);
  assert.ok(b.role(MAFIOSO, 'Mafioso') > 2 * b.role(DOCTOR, 'Mafioso'));

  const deadly = newGame();
  playNight(deadly, { [ESCORT]: SHERIFF, [MAFIOSO]: DOCTOR });
  assert.equal(beliefs(deadly, ESCORT).role(SHERIFF, 'Mafioso'), 0);
});

test('two players claiming one role are both doubted, and the role holder knows better', () => {
  const s = newGame();
  playNight(s);
  discuss(s, { [SHERIFF]: [{ type: 'claim', role: 'Sheriff' }], [MAFIOSO]: [{ type: 'claim', role: 'Sheriff' }] });
  const outsider = beliefs(s, DOCTOR);
  assert.ok(outsider.team.town[MAFIOSO]! < 0.6 && outsider.team.town[SHERIFF]! < 0.6);
  assert.ok(outsider.team.town[INVESTIGATOR]! > outsider.team.town[MAFIOSO]!);
  assert.ok(beliefs(s, SHERIFF).team.town[MAFIOSO]! < 0.2);
});

test('claiming a role that has already been revealed is a giveaway', () => {
  const s = newGame();
  playNight(s, { [MAFIOSO]: DOCTOR });
  discuss(s, { [FRAMER]: [{ type: 'claim', role: 'Doctor' }] });
  assert.ok(beliefs(s, LOOKOUT).team.town[FRAMER]! < 0.15);
});

test('the Sheriff hints first, then reveals the result before the vote', () => {
  const s = newGame();
  playNight(s, { [SHERIFF]: MAFIOSO });
  const hint = words(s, SHERIFF, 1);
  assert.ok(hint.some((x) => x.type === 'accuse' && x.target === MAFIOSO && x.reason === 'result'));
  assert.ok(!hint.some((x) => x.type === 'claim' || x.type === 'report'));
  const reveal = words(s, SHERIFF, 2);
  assert.deepEqual(reveal[0], { type: 'claim', role: 'Sheriff' });
  assert.ok(reveal.some((x) => x.type === 'report' && x.target === MAFIOSO));
});

test('a town member counters anyone who claims their role', () => {
  const s = newGame();
  playNight(s);
  // The impostor speaks in round 1, whoever's turn comes first; the Doctor answers in round 2.
  while (s.phase.kind === 'discussion' && s.phase.round === 1) {
    const { player } = pending(s)[0]!;
    submit(s, player, { kind: 'speak', statements: player === JESTER ? [{ type: 'claim', role: 'Doctor' }] : [] });
  }
  assert.deepEqual(words(s, DOCTOR, 2)[0], { type: 'counter', target: JESTER, role: 'Doctor' });
});

test('on trial, a town member claims and gives their results', () => {
  const s = newGame();
  playNight(s, { [SHERIFF]: MAFIOSO });
  nominate(s, SHERIFF);
  const r = bot(SHERIFF).decide(viewFor(s, SHERIFF), pending(s)[0]!);
  assert.ok(r.kind === 'defend' && r.statements[0]!.type === 'claim' && r.statements[1]!.type === 'report');
});

test('the Vigilante holds fire without evidence and shoots a caught Mafia member', () => {
  const s = newGame();
  playNight(s);
  nominate(s, null);
  assert.equal(nightTarget(s, VIGILANTE), null);
  playNight(s, { [SHERIFF]: MAFIOSO });
  discuss(s, {
    [SHERIFF]: [
      { type: 'claim', role: 'Sheriff' },
      { type: 'report', night: 2, target: MAFIOSO, finding: { by: 'Sheriff', suspicious: true } },
    ],
  });
  nominate(s, null);
  assert.equal(nightTarget(s, VIGILANTE), MAFIOSO);
});

test('a likely Jester is spared', () => {
  // With all but one Mafia member gone, admitting to being a Jester is believable.
  const s = newGame();
  playNight(s);
  execute(s, MAFIOSO);
  playNight(s);
  execute(s, FRAMER);
  playNight(s);
  discuss(s, { [JESTER]: [{ type: 'claim', role: 'Jester' }] });
  assert.ok(beliefs(s, SHERIFF).team.jester[JESTER]! > 0.5);
  nominate(s, JESTER);
  submit(s, JESTER, { kind: 'defend', statements: [] });
  const r = bot(SHERIFF).decide(viewFor(s, SHERIFF), pending(s).find((d) => d.player === SHERIFF)!);
  assert.deepEqual(r, { kind: 'judge', verdict: 'innocent' });
});

test('smart games replay exactly from their seed', () => {
  const play = () => {
    const s = createGame({ seed: 9 });
    runGame(s, createBots(9, s.players.length));
    return s;
  };
  assert.deepEqual(play(), play());
});

test('spamming contradictions cannot crash a town bot', () => {
  for (let seed = 0; seed < 8; seed++) {
    const s = createGame({ seed, config: { discussionRounds: 4, maxDays: 8 } });
    const source = { rng: seed };
    const spam = (base: Agent): Agent => ({
      decide(view, decision) {
        if (decision.kind !== 'speak' && decision.kind !== 'defend') return base.decide(view, decision);
        const others = view.players.filter((p) => p.id !== view.me).map((p) => p.id);
        const line = (): Statement => {
          const target = pick(source, others);
          const night = 1 + (pick(source, others) % view.day);
          return pick<Statement>(source, [
            { type: 'report', night, target, finding: { by: 'Sheriff', suspicious: true } },
            { type: 'report', night, target, finding: { by: 'Doctor', saved: true } },
            { type: 'report', night, target, finding: { by: 'Escort' } },
            { type: 'report', night, target, finding: { by: 'Lookout', visitors: others.filter((o) => o !== target) } },
            { type: 'counter', target, role: 'Vigilante' },
          ]);
        };
        return { kind: decision.kind, statements: [line(), line(), line()] };
      },
    });
    const bots = createBots(seed, 10).map((b, i) => (['Sheriff', 'Doctor', 'Lookout'].includes(s.players[i]!.role) ? b : spam(b)));
    runGame(s, bots);
    assert.equal(s.phase.kind, 'over');
  }
});

test('against random opponents, a smart town clearly beats a random one', () => {
  const townWins = (town: 'smart' | 'random') => {
    let wins = 0;
    for (let seed = 0; seed < 80; seed++) {
      const s = createGame({ seed });
      if (runGame(s, createBots(seed, 10, { town, evil: 'random' })) === 'town') wins++;
    }
    return wins;
  };
  const smart = townWins('smart');
  const random = townWins('random');
  assert.ok(smart > 50 && random < 20, `smart ${smart}, random ${random} of 80`);
});
