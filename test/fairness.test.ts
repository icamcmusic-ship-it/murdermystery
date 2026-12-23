import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRandomBot } from '../src/bots/random.ts';
import { ROLES, createGame, mixedTable, pending, runGame, submit, viewFor } from '../src/engine/index.ts';
import type { Agent, GameState, PlayerView, Role } from '../src/engine/index.ts';
import { describeEvent } from '../src/text/describe.ts';
import { DEAL, ESCORT, GODFATHER, JESTER, LOOKOUT, SHERIFF, newGame, nominate, playNight } from './helpers.ts';

function bots(state: GameState, seed: number): Agent[] {
  return state.players.map((p) => createRandomBot(seed, p.id));
}

test('hidden roles do not affect what a player sees', () => {
  // Swap two strangers' roles. The Sheriff must not be able to tell the games apart.
  const swapped: Role[] = [...DEAL];
  [swapped[GODFATHER], swapped[JESTER]] = [swapped[JESTER]!, swapped[GODFATHER]!];
  const a = newGame();
  const b = newGame({}, swapped);
  assert.deepEqual(viewFor(a, SHERIFF), viewFor(b, SHERIFF));
  // Both look clean to a Sheriff, so a quiet night must keep the games identical.
  playNight(a, { [SHERIFF]: GODFATHER });
  playNight(b, { [SHERIFF]: GODFATHER });
  assert.deepEqual(viewFor(a, SHERIFF), viewFor(b, SHERIFF));
});

test('nobody can tell that someone else has already submitted a secret choice', () => {
  const s = newGame();
  const night = viewFor(s, LOOKOUT);
  submit(s, ESCORT, { kind: 'night', target: LOOKOUT });
  assert.deepEqual(viewFor(s, LOOKOUT), night);
  for (const d of pending(s)) submit(s, d.player, { kind: 'night', target: null });

  nominate(s, SHERIFF);
  submit(s, SHERIFF, { kind: 'defend', statements: [] });
  const judgement = viewFor(s, LOOKOUT);
  submit(s, ESCORT, { kind: 'judge', verdict: 'guilty' });
  assert.deepEqual(viewFor(s, LOOKOUT), judgement);
});

test('views never leak in full games', () => {
  const check = (view: PlayerView, state: GameState) => {
    const iAmMafia = ROLES[view.myRole].side === 'mafia';
    for (const p of view.players) {
      const teammate = iAmMafia && ROLES[state.players[p.id]!.role].side === 'mafia';
      const known = !p.alive || p.id === view.me || teammate || state.players[p.id]!.revealed;
      assert.equal(p.role, known ? state.players[p.id]!.role : null);
    }
    if (!iAmMafia) assert.deepEqual(view.spares, []);
    for (const e of view.events) {
      assert.notEqual(e.type, 'nightAction');
      if (e.type === 'mafiaTeam' || e.type === 'mafiaAction') assert.ok(iAmMafia);
      if (e.type === 'mark' || e.type === 'goalMet' || e.type === 'yourRole' || e.type === 'result' || e.type === 'wasBlocked' || e.type === 'wasSaved') {
        assert.equal(e.player, view.me);
      }
    }
    assert.deepEqual(Object.keys(view).filter((k) => ['seed', 'rng', 'log', 'config'].includes(k)), []);
  };
  for (let seed = 0; seed < 60; seed++) {
    const state = createGame({ seed, config: seed < 20 ? {} : mixedTable(7 + (seed % 9), seed) });
    const watched = bots(state, seed).map((bot): Agent => ({
      ...bot,
      decide(view, decision) {
        check(view, state);
        return bot.decide(view, decision);
      },
    }));
    runGame(state, watched);
  }
});

test('a bot cannot change the game through its view', () => {
  const s = newGame();
  const before = structuredClone(s);
  const view = viewFor(s, SHERIFF);
  view.players[0]!.alive = false;
  view.roleList.pop();
  view.will.push({ type: 'claim', role: 'Doctor' });
  const start = view.events[0]!;
  assert.throws(() => start.type === 'gameStart' && start.roleList.pop(), TypeError);
  assert.deepEqual(s, before);
});

test('the same seed always gives the same game', () => {
  const play = (seed: number) => {
    const s = createGame({ seed });
    runGame(s, bots(s, seed));
    return s;
  };
  assert.deepEqual(play(42), play(42));
  assert.notDeepEqual(play(42).log, play(43).log);
});

test('a game saved as JSON carries on exactly as before', () => {
  const s = createGame({ seed: 5 });
  playNight(s);
  const loaded = JSON.parse(JSON.stringify(s)) as GameState;
  runGame(s, bots(s, 5));
  runGame(loaded, bots(loaded, 5));
  assert.deepEqual(loaded, s);
});

test('random games of every size finish properly, and every event can be described', () => {
  for (let seed = 0; seed < 600; seed++) {
    const s = createGame({ seed, config: seed < 150 ? {} : mixedTable(7 + (seed % 9), seed) });
    const names = s.players.map((p) => p.name);
    runGame(s, bots(s, seed));
    assert.equal(s.log.at(-1)!.event.type, 'gameOver');
    for (const { event } of s.log) {
      for (const line of describeEvent(event, names)) assert.doesNotMatch(line, /undefined|null|NaN|\[object/);
    }
  }
});

test('roles are dealt evenly across seats', () => {
  const games = 5000;
  let count = 0;
  for (let seed = 0; seed < games; seed++) if (createGame({ seed }).players[0]!.role === 'Jester') count++;
  assert.ok(Math.abs(count / games - 0.1) < 0.02, `seat 0 was the Jester in ${count} of ${games} games`);
});
