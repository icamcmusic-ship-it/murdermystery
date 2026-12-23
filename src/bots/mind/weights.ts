import { ALL_ROLES } from '../../engine/index.ts';
import type { PlayerId, Role } from '../../engine/index.ts';

export const ROLE_COUNT = ALL_ROLES.length;

/**
 * Keeps piled-up evidence within a million to one, unless it is a flat
 * impossibility. Otherwise a player could spam contradictions until every deal
 * underflowed to zero.
 */
function bounded(weight: number): number {
  return weight === 0 ? 0 : Math.min(Math.max(weight, 1e-6), 1e6);
}

/**
 * How well each possible role fits the evidence, as multipliers. 1 is neutral,
 * 0 is impossible. Pair factors cover evidence about two players at once,
 * such as "if Rose is the Sheriff, then Finn is Mafia".
 */
export class Weights {
  readonly size: number;
  readonly single: Float64Array[];
  readonly pairs = new Map<number, Float64Array>();

  constructor(size: number) {
    this.size = size;
    this.single = Array.from({ length: size }, () => new Float64Array(ROLE_COUNT).fill(1));
  }

  one(id: PlayerId, factor: (role: Role) => number): void {
    ALL_ROLES.forEach((role, i) => (this.single[id]![i] = bounded(this.single[id]![i]! * factor(role))));
  }

  two(a: PlayerId, b: PlayerId, factor: (roleA: Role, roleB: Role) => number): void {
    if (a === b) return this.one(a, (role) => factor(role, role));
    const [low, high] = a < b ? [a, b] : [b, a];
    const key = low * this.size + high;
    let table = this.pairs.get(key);
    if (!table) this.pairs.set(key, (table = new Float64Array(ROLE_COUNT * ROLE_COUNT).fill(1)));
    ALL_ROLES.forEach((x, i) => ALL_ROLES.forEach((y, j) => {
      const at = i * ROLE_COUNT + j;
      table[at] = bounded(table[at]! * (a < b ? factor(x, y) : factor(y, x)));
    }));
  }
}
