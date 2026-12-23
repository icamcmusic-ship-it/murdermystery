import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGame, pending, setWill, submit, votesNeeded } from '../src/engine/index.ts';
import {
  DOCTOR, FRAMER, GODFATHER, JESTER, LOOKOUT, MAFIOSO, SHERIFF, VIGILANTE,
  alive, eventsOf, execute, judge, newGame, nominate, playNight, skipDiscussion,
} from './helpers.ts';

test('a trial needs a strict majority of the living', () => {
  const s = newGame();
  playNight(s);
  assert.equal(votesNeeded(s), 6);
  nominate(s, SHERIFF);
  assert.equal(eventsOf(s, 'trial')[0]!.votes, 6);
  assert.equal(pending(s)[0]!.kind, 'defend');
});

test('with no majority, the town votes again and then night falls', () => {
  const s = newGame();
  playNight(s);
  nominate(s, null);
  assert.equal(eventsOf(s, 'nominated').length, 20);
  assert.equal(s.phase.kind, 'night');
  assert.equal(s.day, 2);
});

test('changing your vote on a later pass replaces the first one', () => {
  const s = newGame();
  playNight(s);
  skipDiscussion(s);
  // Five vote for the Sheriff, then on pass 2 the same five move to the Doctor: still no majority.
  for (let turn = 0; turn < 20; turn++) {
    const { player } = pending(s)[0]!;
    const target = turn < 10 ? SHERIFF : DOCTOR;
    submit(s, player, { kind: 'nominate', target: player >= LOOKOUT + 2 && player < 9 ? target : null });
  }
  assert.equal(eventsOf(s, 'trial').length, 0);
});

test('a tied verdict acquits, and that player is safe for the rest of the day', () => {
  const s = newGame();
  playNight(s);
  nominate(s, SHERIFF);
  judge(s, (id) => (id === 1 ? 'guilty' : id === 2 ? 'innocent' : 'abstain'));
  assert.equal(alive(s, SHERIFF), true);
  const d = pending(s)[0]!;
  assert.ok(d.kind === 'nominate' && !d.candidates.includes(SHERIFF));
  // The second trial is the last of the day.
  nominate(s, DOCTOR);
  judge(s, () => 'innocent');
  assert.equal(s.phase.kind, 'night');
});

test('the Jester wins by execution, but not by being killed at night', () => {
  const executed = newGame();
  playNight(executed);
  execute(executed, JESTER);
  assert.deepEqual(executed.phase, { kind: 'over', winner: 'jester' });
  assert.deepEqual(pending(executed), []);

  const killed = newGame();
  playNight(killed, { [MAFIOSO]: JESTER });
  assert.equal(killed.phase.kind, 'discussion');
});

test('the Town wins when the last Mafia member dies', () => {
  const s = newGame();
  for (const target of [GODFATHER, MAFIOSO, FRAMER]) {
    assert.equal(s.phase.kind, 'night');
    playNight(s);
    execute(s, target);
  }
  assert.deepEqual(s.phase, { kind: 'over', winner: 'town' });
});

test('the Mafia win when they equal everyone else, the Jester included', () => {
  const s = newGame({}, ['Sheriff', 'Doctor', 'Jester', 'Mafioso', 'Framer']);
  playNight(s, { 3: 0 });
  assert.deepEqual(s.phase, { kind: 'over', winner: 'mafia' });
});

test('if the last Mafia and the last Town die together, it is a draw', () => {
  const s = newGame({}, ['Vigilante', 'Jester', 'Mafioso', 'Survivor']);
  playNight(s);
  nominate(s, null);
  playNight(s, { 0: 2, 2: 0 });
  assert.deepEqual(s.phase, { kind: 'over', winner: 'draw' });
});

test('a game that never resolves is a draw on the last day', () => {
  const s = newGame({ maxDays: 3 });
  for (let day = 1; day <= 3; day++) {
    playNight(s);
    nominate(s, null);
  }
  assert.deepEqual(s.phase, { kind: 'over', winner: 'draw' });
});

test('a will is revealed on death, and cannot be changed afterwards', () => {
  const s = newGame();
  setWill(s, SHERIFF, [{ type: 'claim', role: 'Sheriff' }]);
  playNight(s, { [MAFIOSO]: SHERIFF });
  assert.deepEqual(eventsOf(s, 'death')[0]!.will, [{ type: 'claim', role: 'Sheriff' }]);
  assert.throws(() => setWill(s, SHERIFF, []), /Only living players/);
});

test('lies are allowed, nonsense is rejected without changing the game', () => {
  const s = newGame();
  playNight(s);
  const { player } = pending(s)[0]!;
  const target = (player + 1) % 10;
  const before = structuredClone(s);
  const speak = (statement: unknown) => submit(s, player, { kind: 'speak', statements: [statement as never] });
  assert.throws(() => speak({ type: 'report', night: 2, target, finding: { by: 'Escort' } }), /no such night/);
  assert.throws(() => speak({ type: 'accuse', target: player, reason: 'hunch' }), /cannot accuse yourself/);
  assert.throws(() => speak({ type: 'ask', target: 99, question: 'role' }), /bad target/);
  assert.throws(() => speak({ type: 'claim', role: 'Wizard' }), /unknown role/);
  assert.throws(() => speak({ type: 'report', night: 1, target, finding: { by: 'Lookout', visitors: [target] } }), /other people/);
  assert.throws(() => submit(s, player, { kind: 'judge', verdict: 'guilty' }), /Expected a "speak"/);
  assert.throws(() => submit(s, target, { kind: 'speak', statements: [] }), /nothing to decide/);
  assert.deepEqual(s, before);
  speak({ type: 'report', night: 1, target, finding: { by: 'Sheriff', suspicious: true } });
  assert.equal(eventsOf(s, 'said').length, 1);
});

test('setups that make no sense are refused', () => {
  assert.throws(() => createGame({ seed: 1, config: { names: ['A'] } }), /one role per player/);
  assert.throws(() => newGame({}, ['Sheriff', 'Doctor']), /already decided/);
  assert.throws(() => newGame({ spares: ['Goon'] }), /Only town roles/);
  assert.throws(() => newGame({ spares: ['Sheriff'] }), /must be different/);
  assert.throws(() => newGame({ names: ['A', 'A', 'B'] }, ['Sheriff', 'Doctor', 'Mafioso']), /unique/);
  assert.equal(newGame().players[VIGILANTE]!.charges, 2);
});
