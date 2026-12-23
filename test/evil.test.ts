import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBots } from '../src/bots/index.ts';
import { publicEye } from '../src/bots/mind/image.ts';
import { ROLES, createGame, mixedTable, runGame, viewFor } from '../src/engine/index.ts';
import type { GameState } from '../src/engine/index.ts';
import { describeStatement } from '../src/text/describe.ts';
import { sayInVoice, voiceOf } from '../src/text/voice.ts';
import { DOCTOR, FRAMER, GODFATHER, MAFIOSO, eventsOf, newGame, playNight } from './helpers.ts';

function play(seed: number, players: number, lineup = {}): GameState {
  const s = createGame({ seed, config: mixedTable(players, seed) });
  runGame(s, createBots(seed, players, lineup));
  return s;
}
const games = Array.from({ length: 24 }, (_, seed) => play(seed, 9));

test('the public eye knows nothing that only the Mafia know', () => {
  const s = newGame({ spares: ['Tracker'] });
  playNight(s, { [GODFATHER]: DOCTOR, [FRAMER]: DOCTOR });
  const mafia = publicEye(viewFor(s, MAFIOSO));
  const doctor = publicEye(viewFor(s, GODFATHER));
  assert.deepEqual(mafia.beliefs.team, doctor.beliefs.team);
  assert.deepEqual(mafia.view.spares, []);
  assert.ok(mafia.view.players.every((p) => (p.role === null) === p.alive));
});

test('liars bluff, but never change their story', () => {
  let bluffs = 0;
  for (const s of games) {
    for (const p of s.players.filter((x) => ROLES[x.role].side !== 'town')) {
      const said = eventsOf(s, 'said').filter((e) => e.player === p.id).map((e) => e.statement);
      const reports = said.flatMap((x) => (x.type === 'report' ? [x] : []));
      const claims = new Set(said.flatMap((x) => (x.type === 'claim' || x.type === 'counter' ? [x.role] : x.type === 'report' ? [x.finding.by] : [])));
      assert.ok(claims.size <= 1, `${p.role} claimed ${[...claims].join(' and ')}`);
      if (claims.size > 0 && ![...claims].includes(p.role)) bluffs++;
      const byNight = new Map<number, string>();
      for (const r of reports) {
        const told = JSON.stringify([r.target, r.finding]);
        assert.equal(byNight.get(r.night) ?? told, told);
        byNight.set(r.night, told);
      }
    }
  }
  assert.ok(bluffs > 15, `only ${bluffs} bluffs`);
});

test('people answer each other instead of only accusing', () => {
  const kinds = new Set(games.flatMap((s) => eventsOf(s, 'said').map((e) => e.statement.type)));
  for (const kind of ['ask', 'dodge', 'unsure', 'react', 'believe', 'accuse', 'defend', 'claim', 'report']) assert.ok(kinds.has(kind as never), kind);
});

test('scheming beats playing at random', () => {
  const townWins = (evil: 'smart' | 'random') =>
    Array.from({ length: 40 }, (_, seed) => play(500 + seed, 8, { evil }).log.at(-1)!.event).filter((e) => e.type === 'gameOver' && e.winner === 'town').length;
  const against = { smart: townWins('smart'), random: townWins('random') };
  assert.ok(against.smart + 4 < against.random, JSON.stringify(against));
});

test('a voice changes the words, never the facts', () => {
  const wordings = new Set<string>();
  for (const s of games) {
    const names = s.players.map((p) => p.name);
    eventsOf(s, 'said').forEach(({ statement, player }, i) => {
      const line = sayInVoice(statement, names, player, i);
      assert.doesNotMatch(line, /undefined|null|NaN|\[object/);
      assert.equal(line, sayInVoice(statement, names, player, i));
      // Everyone and every role named in the plain wording is named in the lively one too.
      for (const word of [...names, ...s.config.roles, ...s.config.spares]) {
        if (describeStatement(statement, names, player).includes(word)) assert.ok(line.includes(word), `"${line}" leaves out ${word}`);
      }
      wordings.add(line);
    });
  }
  assert.ok(wordings.size > 400);
  assert.ok(new Set(['Rose', 'Finn', 'Cole', 'Ada', 'Milo'].map(voiceOf)).size >= 5);
});
