import { ROLES, random } from '../../engine/index.ts';
import type { PlayerId, PlayerView, Role, Team } from '../../engine/index.ts';
import { weighEvidence } from './evidence.ts';
import type { CaseFile } from './casefile.ts';
import type { Weights } from './weights.ts';

export interface Beliefs {
  /** The chance that a player holds a role. */
  role(id: PlayerId, role: Role): number;
  /** The chance that a player is on each team, by player. */
  team: Record<Team, number[]>;
  /** The chance that a player wants the town dead: Mafia or a lone killer. */
  threat: number[];
}

/** Evidence linking two players: the factor for `a` holding card `x` and `b` holding card `y`. */
type Link = (x: number, y: number) => number;

/** Above this many steps, adding up every deal takes too long, and sampling is close enough. */
const EXACT_LIMIT = 6e5;

/** What a player should believe, given everything in their view. */
export function believe(view: PlayerView, file: CaseFile): Beliefs {
  return solve(view, weighEvidence(view, file));
}

/**
 * Considers the ways of dealing the unaccounted-for roles to the players whose
 * roles are unknown, each weighted by how well it fits. Roles that are only
 * rumoured go to empty chairs, which are dealt to like players.
 *
 * Small tables are added up exactly. Big ones are sampled, always with the same
 * random numbers, so the same facts always give the same beliefs.
 */
export function solve(view: PlayerView, weights: Weights, method: 'best' | 'exact' | 'sampled' = 'best'): Beliefs {
  const { roles } = weights;
  const known = view.players.filter((p) => p.role !== null);
  const unknown = view.players.filter((p) => p.role === null).map((p) => p.id);
  const index = new Map(roles.map((r, i) => [r, i]));
  const accounted = new Set([...known.map((p) => p.role!), ...view.spares]);
  const cards = roles.flatMap((r, i) => (accounted.has(r) ? [] : [i]));
  const chairs = cards.length - unknown.length;
  const nobody = view.players.length;

  const link = (a: PlayerId, b: PlayerId): Link | null => {
    if (a >= nobody || b >= nobody) return null;
    const table = weights.pairs.get(Math.min(a, b) * weights.size + Math.max(a, b));
    if (!table) return null;
    return a < b ? (x, y) => table[x * roles.length + y]! : (x, y) => table[y * roles.length + x]!;
  };
  /** Weight of each card for a player, with the known players folded in. */
  const alone = (id: PlayerId): Float64Array => {
    if (id >= nobody) return Float64Array.from(cards, (c) => (ROLES[roles[c]!].side === 'town' ? 1 : 0));
    const links = known.flatMap((p) => {
      const factor = link(p.id, id);
      return factor ? [{ factor, role: index.get(p.role!)! }] : [];
    });
    return Float64Array.from(cards, (r) => links.reduce((w, l) => w * l.factor(l.role, r), weights.single[id]![r]!));
  };

  const seats = [...unknown, ...Array.from({ length: chairs }, (_, i) => nobody + i)];
  const { core, free } = splitByLinks(seats, (a, b) => link(a, b) !== null);
  const order = [...core, ...free];
  const start = order.map(alone);
  let steps = 2 ** free.length * Math.max(free.length, 1);
  for (let i = 0; i < core.length; i++) steps *= order.length - i;
  const exact = method === 'exact' || (method === 'best' && steps <= EXACT_LIMIT);
  // Sampling copes even if the evidence seems to rule everything out.
  const totals = (exact ? addUp(order, core.length, cards, start, link) : null) ?? sample(order, cards, start, link);

  const chances: Float64Array[] = view.players.map((p) => {
    const row = new Float64Array(roles.length);
    if (p.role !== null) row[index.get(p.role)!] = 1;
    return row;
  });
  // Drop rounding noise, so that equally likely players compare as equal.
  order.forEach((id, i) => {
    if (id < nobody) totals[i]!.forEach((t, c) => (chances[id]![cards[c]!] = Math.round(t * 1e9) / 1e9));
  });

  const chanceOf = (team: Team) =>
    chances.map((row) => row.reduce((sum, c, r) => (ROLES[roles[r]!].team === team ? sum + c : sum), 0));
  const team: Record<Team, number[]> = {
    town: chanceOf('town'), mafia: chanceOf('mafia'), killer: chanceOf('killer'), jester: chanceOf('jester'), loner: chanceOf('loner'),
  };
  return {
    role: (id, role) => (index.has(role) ? chances[id]![index.get(role)!]! : 0),
    team,
    threat: team.mafia.map((m, id) => m + team.killer[id]!),
  };
}

/**
 * The chance of each card for each seat, by adding up every deal. Trying them
 * all one by one would be slow, so seats are split in two. The first `coreSize`
 * are enumerated. The rest share evidence only with those, so once the core is
 * dealt they can be summed over sets of cards instead of orders. Returns null if
 * no deal is possible.
 */
function addUp(
  order: PlayerId[], coreSize: number, cards: number[], start: Float64Array[], link: (a: PlayerId, b: PlayerId) => Link | null,
): Float64Array[] | null {
  const size = cards.length;
  // For each core player, what dealing them a card does to every later player.
  const effects = order.slice(0, coreSize).map((id, i) =>
    order.slice(i + 1).flatMap((later, k) => {
      const factor = link(id, later);
      if (!factor) return [];
      return [{ later: i + 1 + k, table: cards.map((x) => Float64Array.from(cards, (y) => factor(x, y))) }];
    }),
  );

  const totals = order.map(() => new Float64Array(size));
  // One working copy of the weights per level of the search.
  const levels = Array.from({ length: coreSize + 1 }, () => order.map((_, i) => Float64Array.from(start[i]!)));
  const sumFree = freeSummer(order.length - coreSize);

  const deal = (depth: number, used: number, weight: number): number => {
    const level = levels[depth]!;
    if (depth === coreSize) return sumFree(level, depth, used, weight, totals);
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
  if (!(total > 0) || !Number.isFinite(total)) return null;

  return totals.map((row) => row.map((t) => t / total));
}

/** The first walker weighs evidence properly. The second only half believes it, so it never gets stuck. */
const HEATS = [1, 0.5];
const WARM_UP = 15;
/** Pairs of seats to consider in total. Smaller tables get more rounds for the same work. */
const STEPS = 32_000;

/**
 * Estimates the same chances by wandering through deals: two seats at a time
 * consider swapping cards, and swap in proportion to how much better that fits.
 * Counting the chance of each swap, and not just whether it happened, makes the
 * estimate much steadier.
 *
 * This is where bots spend most of their time, hence the flat arrays.
 */
function sample(
  order: PlayerId[], cards: number[], start: Float64Array[], link: (a: PlayerId, b: PlayerId) => Link | null,
): Float64Array[] {
  const size = cards.length;
  const sweeps = Math.ceil(STEPS / Math.max((size * (size - 1)) / 2, 1));
  const square = size * size;
  const log = (w: number) => Math.log(Math.max(w, 1e-9));
  // `ties[(i * size + j) * square + x * size + y]` is for seat i holding card x and seat j holding y.
  const ties = new Float64Array(square * square);
  const linked: number[][] = order.map(() => []);
  order.forEach((a, i) => order.forEach((b, j) => {
    const factor = i === j ? null : link(a, b);
    if (!factor) return;
    linked[i]!.push(j);
    const at = (i * size + j) * square;
    for (let x = 0; x < size; x++) for (let y = 0; y < size; y++) ties[at + x * size + y] = log(factor(cards[x]!, cards[y]!));
  }));
  const counts = new Float64Array(square);
  const source = { rng: 0x5eed };

  const walkers = HEATS.map((_, w) => {
    const held = Int32Array.from(order, (_, i) => (i + w * 5) % size);
    // How well each card would suit each seat, given what everyone else holds.
    const fit = new Float64Array(square);
    let score = 0;
    for (let i = 0; i < size; i++) {
      for (let c = 0; c < size; c++) {
        const own = log(start[i]![c]!);
        let shared = 0;
        for (const j of linked[i]!) shared += ties[(i * size + j) * square + c * size + held[j]!]!;
        fit[i * size + c] = own + shared;
        if (c === held[i]) score += own + shared / 2;
      }
    }
    return { held, fit, score };
  });

  const move = ({ held, fit }: (typeof walkers)[number], i: number, from: number, to: number) => {
    held[i] = to;
    for (const j of linked[i]!) {
      const at = (i * size + j) * square;
      const old = at + from * size;
      const now = at + to * size;
      const row = j * size;
      for (let c = 0; c < size; c++) fit[row + c]! += ties[now + c]! - ties[old + c]!;
    }
  };

  for (let sweep = 0; sweep < WARM_UP + sweeps; sweep++) {
    for (let w = 0; w < walkers.length; w++) {
      const walker = walkers[w]!;
      const { held, fit } = walker;
      const care = HEATS[w]!;
      const counting = w === 0 && sweep >= WARM_UP;
      for (let i = 1; i < size; i++) {
        const a = i * size;
        for (let j = 0; j < i; j++) {
          const b = j * size;
          const x = held[i]!;
          const y = held[j]!;
          const pair = (a + j) * square;
          const better = fit[a + y]! + fit[b + x]! - fit[a + x]! - fit[b + y]!
            + ties[pair + x * size + y]! + ties[pair + y * size + x]! - ties[pair + y * size + y]! - ties[pair + x * size + x]!;
          const gain = care * better;
          const swap = gain < -16 ? 0 : gain > 16 ? 1 : 1 / (1 + Math.exp(-gain));
          if (counting) {
            counts[a + y]! += swap;
            counts[a + x]! += 1 - swap;
            counts[b + x]! += swap;
            counts[b + y]! += 1 - swap;
          }
          if (swap > 0 && random(source) < swap) {
            walker.score += better;
            move(walker, i, x, y);
            move(walker, j, y, x);
          }
        }
      }
    }
    // Let a good deal found by a freer walker pass down to the more careful ones.
    for (let w = walkers.length - 1; w > 0; w--) {
      const free = walkers[w]!;
      const careful = walkers[w - 1]!;
      const gain = (HEATS[w - 1]! - HEATS[w]!) * (free.score - careful.score);
      if (gain >= 0 || random(source) < Math.exp(gain)) [walkers[w], walkers[w - 1]] = [careful, free];
    }
  }
  const total = sweeps * Math.max(size - 1, 1);
  return order.map((_, i) => counts.slice(i * size, (i + 1) * size).map((n) => n / total));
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
