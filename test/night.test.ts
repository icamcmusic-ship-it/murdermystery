import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pending, submit } from '../src/engine/index.ts';
import type { GameState } from '../src/engine/index.ts';
import {
  DOCTOR, ESCORT, FRAMER, GODFATHER, INVESTIGATOR, JESTER, LOOKOUT, MAFIOSO, SHERIFF, VIGILANTE,
  alive, eventsOf, execute, finding, newGame, nominate, playNight,
} from './helpers.ts';

function toNight2(state: GameState, night1: Record<number, number> = {}): GameState {
  playNight(state, night1);
  nominate(state, null);
  return state;
}

test('the Sheriff finds Mafia suspicious, but not the Godfather or the Jester', () => {
  for (const [target, suspicious] of [[MAFIOSO, true], [FRAMER, true], [GODFATHER, false], [JESTER, false], [DOCTOR, false]] as const) {
    const s = newGame();
    playNight(s, { [SHERIFF]: target });
    assert.deepEqual(finding(s, SHERIFF), { by: 'Sheriff', suspicious }, `target ${target}`);
  }
});

test('a frame fools the Sheriff and the Investigator that night only', () => {
  const s = newGame();
  playNight(s, { [SHERIFF]: DOCTOR, [INVESTIGATOR]: DOCTOR, [FRAMER]: DOCTOR });
  assert.deepEqual(finding(s, SHERIFF), { by: 'Sheriff', suspicious: true });
  assert.deepEqual(finding(s, INVESTIGATOR), { by: 'Investigator', clue: 'papers' });
  nominate(s, null);
  playNight(s, { [SHERIFF]: DOCTOR, [INVESTIGATOR]: DOCTOR });
  assert.deepEqual(finding(s, SHERIFF, 2), { by: 'Sheriff', suspicious: false });
  assert.deepEqual(finding(s, INVESTIGATOR, 2), { by: 'Investigator', clue: 'blood' });
});

test('the Mafioso carries out the Godfather\'s order and is the one seen visiting', () => {
  const s = newGame();
  playNight(s, { [GODFATHER]: JESTER, [MAFIOSO]: SHERIFF, [LOOKOUT]: JESTER, [ESCORT]: JESTER });
  assert.equal(alive(s, JESTER), false);
  assert.equal(alive(s, SHERIFF), true);
  assert.deepEqual(finding(s, LOOKOUT), { by: 'Lookout', visitors: [ESCORT, MAFIOSO] });
});

test('blocking the Mafioso stops the kill; blocking the Godfather only stops the order', () => {
  const stopped = newGame();
  playNight(stopped, { [GODFATHER]: JESTER, [MAFIOSO]: JESTER, [ESCORT]: MAFIOSO });
  assert.equal(eventsOf(stopped, 'death').length, 0);

  const redirected = newGame();
  playNight(redirected, { [GODFATHER]: JESTER, [MAFIOSO]: SHERIFF, [ESCORT]: GODFATHER });
  assert.equal(alive(redirected, JESTER), true);
  assert.equal(alive(redirected, SHERIFF), false);
});

test('a blocked player gets no result, is told so, and is not seen visiting', () => {
  const s = newGame();
  playNight(s, { [SHERIFF]: DOCTOR, [ESCORT]: SHERIFF, [LOOKOUT]: DOCTOR });
  assert.equal(finding(s, SHERIFF), undefined);
  assert.deepEqual(eventsOf(s, 'wasBlocked').map((e) => e.player), [SHERIFF]);
  assert.deepEqual(finding(s, LOOKOUT), { by: 'Lookout', visitors: [] });
});

test('the Doctor saves the target, and only those two are told', () => {
  const s = newGame();
  playNight(s, { [MAFIOSO]: SHERIFF, [DOCTOR]: SHERIFF });
  assert.equal(alive(s, SHERIFF), true);
  assert.deepEqual(finding(s, DOCTOR), { by: 'Doctor', saved: true });
  assert.deepEqual(s.log.find((e) => e.event.type === 'wasSaved')?.to, [SHERIFF]);
});

test('the Doctor can protect themselves once', () => {
  const s = newGame();
  const canSelfHeal = () => {
    const d = pending(s).find((x) => x.player === DOCTOR);
    return d?.kind === 'night' && d.targets.includes(DOCTOR);
  };
  assert.equal(canSelfHeal(), true);
  playNight(s, { [DOCTOR]: DOCTOR, [MAFIOSO]: DOCTOR });
  assert.equal(alive(s, DOCTOR), true);
  nominate(s, null);
  assert.equal(canSelfHeal(), false);
});

test('protecting yourself does not look like a visit', () => {
  const s = newGame();
  playNight(s, { [DOCTOR]: DOCTOR, [LOOKOUT]: DOCTOR });
  assert.deepEqual(finding(s, LOOKOUT), { by: 'Lookout', visitors: [] });
});

test('a blocked self-heal is not used up', () => {
  const s = newGame();
  playNight(s, { [DOCTOR]: DOCTOR, [ESCORT]: DOCTOR });
  assert.equal(s.players[DOCTOR]!.selfHeal, true);
});

test('the Vigilante cannot shoot on night 1, then has two bullets', () => {
  const s = newGame();
  assert.equal(pending(s).some((d) => d.player === VIGILANTE), false);
  toNight2(s);
  playNight(s, { [VIGILANTE]: JESTER });
  assert.equal(alive(s, JESTER), false);
  nominate(s, null);
  playNight(s, { [VIGILANTE]: FRAMER });
  nominate(s, null);
  assert.equal(pending(s).some((d) => d.player === VIGILANTE), false);
});

test('a player killed tonight still completes their action but learns nothing', () => {
  const shootout = toNight2(newGame());
  playNight(shootout, { [VIGILANTE]: MAFIOSO, [MAFIOSO]: VIGILANTE });
  assert.equal(alive(shootout, VIGILANTE), false);
  assert.equal(alive(shootout, MAFIOSO), false);

  const s = newGame();
  playNight(s, { [SHERIFF]: MAFIOSO, [MAFIOSO]: SHERIFF });
  assert.equal(finding(s, SHERIFF), undefined);
});

test('two attackers on one target are both named', () => {
  const s = toNight2(newGame());
  playNight(s, { [VIGILANTE]: JESTER, [MAFIOSO]: JESTER });
  assert.deepEqual(eventsOf(s, 'death')[0]!.causes, ['mafia', 'vigilante']);
});

test('the Framer takes over the killing when the other killers are dead', () => {
  const s = newGame();
  const ability = () => {
    const d = pending(s).find((x) => x.player === FRAMER);
    return d?.kind === 'night' ? d.ability : null;
  };
  playNight(s);
  execute(s, GODFATHER);
  assert.equal(ability(), 'frame');
  playNight(s);
  execute(s, MAFIOSO);
  assert.equal(ability(), 'kill');
  playNight(s, { [FRAMER]: SHERIFF });
  assert.equal(alive(s, SHERIFF), false);
});

test('the Mafia cannot target each other', () => {
  const s = newGame();
  const before = structuredClone(s);
  assert.throws(() => submit(s, MAFIOSO, { kind: 'night', target: FRAMER }), /Illegal target/);
  assert.deepEqual(s, before);
});

test('the order in which players submit does not change the night', () => {
  const targets: Record<number, number> = {
    [SHERIFF]: FRAMER, [INVESTIGATOR]: SHERIFF, [LOOKOUT]: SHERIFF, [DOCTOR]: ESCORT,
    [ESCORT]: GODFATHER, [GODFATHER]: JESTER, [MAFIOSO]: SHERIFF, [FRAMER]: ESCORT,
  };
  const forward = newGame();
  const backward = newGame();
  playNight(forward, targets);
  for (const d of pending(backward).reverse()) submit(backward, d.player, { kind: 'night', target: targets[d.player]! });
  assert.deepEqual(backward.log, forward.log);
});
