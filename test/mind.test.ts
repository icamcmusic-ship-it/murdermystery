import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBots } from '../src/bots/index.ts';
import { believe, solve } from '../src/bots/mind/beliefs.ts';
import { readCase } from '../src/bots/mind/casefile.ts';
import { weighEvidence } from '../src/bots/mind/evidence.ts';
import type { Weights } from '../src/bots/mind/weights.ts';
import { ROLES, createGame, mixedTable, runGame, viewFor } from '../src/engine/index.ts';
import type { GameState, PlayerView, Role } from '../src/engine/index.ts';

/** The weight of one complete deal, computed the obvious way. */
function weightOf(weights: Weights, deal: Role[]): number {
  const indexOf = (role: Role) => weights.roles.indexOf(role);
  let w = deal.reduce((product, role, id) => product * weights.single[id]![indexOf(role)]!, 1);
  for (const [key, table] of weights.pairs) {
    const a = Math.floor(key / weights.size);
    w *= table[indexOf(deal[a]!) * weights.roles.length + indexOf(deal[key % weights.size]!)]!;
  }
  return w;
}

/** Mafia chances by trying every deal, leaving out any roles that turn out to be spare. */
function bruteForce(view: PlayerView, weights: Weights): number[] {
  const deal = view.players.map((p) => p.role!);
  const unknown = view.players.filter((p) => p.role === null).map((p) => p.id);
  const cards = [...view.roleList];
  for (const p of view.players) if (p.role) cards.splice(cards.indexOf(p.role), 1);
  const mafia = view.players.map(() => 0);
  let total = 0;
  const go = (i: number) => {
    if (i === unknown.length) {
      if (cards.some((c) => ROLES[c].side !== 'town')) return;
      const w = weightOf(weights, deal);
      total += w;
      deal.forEach((role, id) => { if (ROLES[role].side === 'mafia') mafia[id]! += w; });
      return;
    }
    for (const card of [...cards]) {
      cards.splice(cards.indexOf(card), 1);
      deal[unknown[i]!] = card;
      go(i + 1);
      cards.push(card);
    }
  };
  go(0);
  return mafia.map((m) => m / total);
}

/** Plays smart games and calls back with every view a town member has to act on. */
function eachTownView(seeds: number[], visit: (view: PlayerView, state: GameState) => void, players: number | null = null): void {
  for (const seed of seeds) {
    const state = createGame({ seed, config: players === null ? {} : mixedTable(players, seed) });
    runGame(state, createBots(seed, state.players.length).map((bot) => ({
      ...bot,
      decide(view, decision) {
        if (ROLES[view.myRole].side === 'town') visit(view, state);
        return bot.decide(view, decision);
      },
    })));
  }
}

const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

test('beliefs match a brute-force sum over every deal', () => {
  const checked = new Map<number, number>();
  const compare = (view: PlayerView) => {
    const unknown = view.players.filter((p) => p.role === null).length;
    const done = checked.get(unknown) ?? 0;
    if (unknown > 7 || done >= (unknown === 7 ? 6 : 40)) return;
    checked.set(unknown, done + 1);
    const weights = weighEvidence(view, readCase(view));
    const expected = bruteForce(view, weights);
    solve(view, weights, 'exact').team.mafia.forEach((m, id) => assert.ok(Math.abs(m - expected[id]!) < 1e-6, `${m} vs ${expected[id]}`));
  };
  eachTownView(range(1, 25), compare);
  checked.clear();
  // With rumored roles in the mix, some cards go to nobody.
  eachTownView(range(1, 12), compare, 8);
  assert.ok((checked.get(7) ?? 0) > 0 && (checked.get(6) ?? 0) > 0);
});

test('sampling comes close to the exact answer', () => {
  let count = 0;
  let squares = 0;
  let views = 0;
  eachTownView(range(1, 4), (view) => {
    if (++views % 12 !== 0) return;
    const weights = weighEvidence(view, readCase(view));
    const exact = solve(view, weights, 'exact').threat;
    solve(view, weights, 'sampled').threat.forEach((t, id) => {
      assert.ok(Math.abs(t - exact[id]!) < 0.2, `${t} vs ${exact[id]}`);
      squares += (t - exact[id]!) ** 2;
      count++;
    });
  }, 10);
  assert.ok(count > 100 && Math.sqrt(squares / count) < 0.04, `${Math.sqrt(squares / count)} over ${count}`);
});

test('the truth is never ruled out', () => {
  let views = 0;
  const check = (view: PlayerView, state: GameState) => {
    views++;
    const truth = state.players.map((p) => p.role);
    assert.ok(weightOf(weighEvidence(view, readCase(view)), truth) > 0);
  };
  eachTownView(range(100, 40), check);
  eachTownView(range(200, 30), check, 9);
  assert.ok(views > 1000);
});

test('with nothing to go on, everyone is equally suspicious', () => {
  const state = createGame({ seed: 1 });
  const me = state.players.find((p) => p.role === 'Sheriff')!.id;
  const view = viewFor(state, me);
  const { mafia, jester } = believe(view, readCase(view)).team;
  for (const p of view.players) {
    assert.ok(Math.abs(mafia[p.id]! - (p.id === me ? 0 : 3 / 9)) < 1e-6);
    assert.ok(Math.abs(jester[p.id]! - (p.id === me ? 0 : 1 / 9)) < 1e-6);
  }
});
