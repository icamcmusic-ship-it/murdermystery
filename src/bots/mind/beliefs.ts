import { ALL_ROLES, ROLES } from '../../engine/index.ts';
import type { PlayerId, PlayerView, Role } from '../../engine/index.ts';
import { weighEvidence } from './evidence.ts';
import type { CaseFile } from './casefile.ts';
import { ROLE_COUNT } from './weights.ts';
import type { Weights } from './weights.ts';

const INDEX = new Map(ALL_ROLES.map((r, i) => [r, i]));

export interface Beliefs {
  /** The chance that a player holds a role. */
  role(id: PlayerId, role: Role): number;
  mafia: number[];
  jester: number[];
  town: number[];
}

/** What a player should believe, given everything in their view. */
export function believe(view: PlayerView, file: CaseFile): Beliefs {
  return solve(view, weighEvidence(view, file));
}

/**
 * Adds up every way of dealing the unaccounted-for roles to the players whose
 * roles are unknown, each weighted by how well it fits. This is exact, not
 * sampled.
 *
 * Trying all 9! deals would be slow, so players are split in two. The "core"
 * is enumerated. Everyone else shares evidence only with core players, so once
 * the core is dealt they can be summed over sets of roles instead of orders.
 */
export function solve(view: PlayerView, weights: Weights): Beliefs {
  const n = view.players.length;
  const known = view.players.filter((p) => p.role !== null);
  const unknown = view.players.filter((p) => p.role === null).map((p) => p.id);
  // The cards still to be dealt. Two copies of a role count as two cards, which
  // scales every deal equally.
  const cards = view.roleList.map((r) => INDEX.get(r)!);
  for (const p of known) cards.splice(cards.indexOf(INDEX.get(p.role!)!), 1);
  const size = cards.length;

  /** The factor for `a` holding role `x` and `b` holding role `y`, or null if nothing links them. */
  const link = (a: PlayerId, b: PlayerId): ((x: number, y: number) => number) | null => {
    const table = weights.pairs.get(Math.min(a, b) * n + Math.max(a, b));
    if (!table) return null;
    return a < b ? (x, y) => table[x * ROLE_COUNT + y]! : (x, y) => table[y * ROLE_COUNT + x]!;
  };

  const { core, free } = splitByLinks(unknown, (a, b) => link(a, b) !== null);
  const order = [...core, ...free];
  // Weight of each card for each player, with the known players folded in.
  const start = order.map((id) => {
    const links = known.flatMap((p) => {
      const factor = link(p.id, id);
      return factor ? [{ factor, role: INDEX.get(p.role!)! }] : [];
    });
    return Float64Array.from(cards, (r) => links.reduce((w, l) => w * l.factor(l.role, r), weights.single[id]![r]!));
  });
  // For each core player, what dealing them a card does to every later player.
  const effects = core.map((id, i) =>
    order.slice(i + 1).flatMap((later, k) => {
      const factor = link(id, later);
      if (!factor) return [];
      return [{ later: i + 1 + k, table: cards.map((x) => Float64Array.from(cards, (y) => factor(x, y))) }];
    }),
  );

  const totals = order.map(() => new Float64Array(size));
  // One working copy of the weights per level of the search.
  const levels = Array.from({ length: core.length + 1 }, () => order.map((_, i) => Float64Array.from(start[i]!)));
  const sumFree = freeSummer(free.length);

  const deal = (depth: number, used: number, weight: number): number => {
    const level = levels[depth]!;
    if (depth === core.length) return sumFree(level, depth, used, weight, totals);
    const next = levels[depth + 1]!;
    let sum = 0;
    for (let c = 0; c < size; c++) {
      if (used & (1 << c)) continue;
      const w = weight * level[depth]![c]!;
      if (w === 0) continue;
      for (let i = depth + 1; i < order.length; i++) next[i]!.set(level[i]!);
      for (const { later, table } of effects[depth]!) {
        const row = table[c]!;
        const target = next[later]!;
        for (let k = 0; k < size; k++) target[k]! *= row[k]!;
      }
      const below = deal(depth + 1, used | (1 << c), w);
      totals[depth]![c]! += below;
      sum += below;
    }
    return sum;
  };
  const total = deal(0, 0, 1);
  if (!(total > 0) || !Number.isFinite(total)) throw new Error('The evidence rules out every possible deal');

  const chances: Float64Array[] = view.players.map((p) => {
    const row = new Float64Array(ROLE_COUNT);
    if (p.role !== null) row[INDEX.get(p.role)!] = 1;
    return row;
  });
  order.forEach((id, i) => totals[i]!.forEach((t, c) => (chances[id]![cards[c]!]! += t / total)));

  // Drop rounding noise, so that equally likely players compare as equal.
  for (const row of chances) row.forEach((c, r) => (row[r] = Math.round(c * 1e9) / 1e9));

  const sideChance = (side: string) =>
    chances.map((row) => row.reduce((sum, c, r) => (ROLES[ALL_ROLES[r]!].side === side ? sum + c : sum), 0));
  return {
    role: (id, role) => chances[id]![INDEX.get(role)!]!,
    mafia: sideChance('mafia'),
    jester: sideChance('neutral'),
    town: sideChance('town'),
  };
}

/** Greedily picks a core that touches every link, so that no two of the rest are linked. */
function splitByLinks(ids: PlayerId[], linked: (a: PlayerId, b: PlayerId) => boolean): { core: PlayerId[]; free: PlayerId[] } {
  const core: PlayerId[] = [];
  let free = [...ids];
  for (;;) {
    const degrees = free.map((a) => free.filter((b) => a !== b && linked(a, b)).length);
    const most = Math.max(0, ...degrees);
    if (most === 0) return { core, free };
    const id = free[degrees.indexOf(most)]!;
    core.push(id);
    free = free.filter((x) => x !== id);
  }
}

/**
 * Sums over every way to deal the remaining cards to `count` unlinked players.
 * Works through sets of cards: `before[set]` is the total weight of dealing that
 * set to the first players, and `after[set]` of dealing the rest to the others.
 */
function freeSummer(count: number) {
  const full = (1 << count) - 1;
  const before = new Float64Array(full + 1);
  const after = new Float64Array(full + 1);
  const holders = Array.from({ length: full + 1 }, (_, set) => {
    let bits = 0;
    for (let s = set; s > 0; s &= s - 1) bits++;
    return bits;
  });
  const hand = new Array<number>(count);

  return (level: Float64Array[], offset: number, used: number, weight: number, totals: Float64Array[]): number => {
    if (count === 0) return weight;
    for (let c = 0, k = 0; k < count; c++) if (!(used & (1 << c))) hand[k++] = c;
    after[full] = 1;
    for (let set = full - 1; set >= 0; set--) {
      const w = level[offset + holders[set]!]!;
      let sum = 0;
      for (let k = 0; k < count; k++) if (!(set & (1 << k))) sum += w[hand[k]!]! * after[set | (1 << k)]!;
      after[set] = sum;
    }
    if (after[0] === 0) return 0;
    before.fill(0);
    before[0] = weight;
    for (let set = 0; set < full; set++) {
      const reach = before[set]!;
      if (reach === 0) continue;
      const player = offset + holders[set]!;
      const w = level[player]!;
      for (let k = 0; k < count; k++) {
        if (set & (1 << k)) continue;
        const step = reach * w[hand[k]!]!;
        const next = set | (1 << k);
        before[next]! += step;
        totals[player]![hand[k]!]! += step * after[next]!;
      }
    }
    return weight * after[0]!;
  };
}
