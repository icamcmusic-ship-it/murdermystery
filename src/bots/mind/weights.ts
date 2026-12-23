import type { PlayerId, Role } from '../../engine/index.ts';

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
 * such as "if Rose is the Sheriff, then Finn is Mafia". Tables are indexed by
 * a role's position in `roles`.
 */
export class Weights {
  readonly size: number;
  readonly roles: readonly Role[];
  readonly single: Float64Array[];
  readonly pairs = new Map<number, Float64Array>();

  constructor(size: number, roles: readonly Role[]) {
    this.size = size;
    this.roles = roles;
    this.single = Array.from({ length: size }, () => new Float64Array(roles.length).fill(1));
  }

  one(id: PlayerId, factor: (role: Role) => number): void {
    this.roles.forEach((role, i) => (this.single[id]![i] = bounded(this.single[id]![i]! * factor(role))));
  }

  two(a: PlayerId, b: PlayerId, factor: (roleA: Role, roleB: Role) => number): void {
    if (a === b) return this.one(a, (role) => factor(role, role));
    const [low, high] = a < b ? [a, b] : [b, a];
    const key = low * this.size + high;
    const count = this.roles.length;
    let table = this.pairs.get(key);
    if (!table) this.pairs.set(key, (table = new Float64Array(count * count).fill(1)));
    this.roles.forEach((x, i) => this.roles.forEach((y, j) => {
      const at = i * count + j;
      table[at] = bounded(table[at]! * (a < b ? factor(x, y) : factor(y, x)));
    }));
  }
}
