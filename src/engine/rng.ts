/** Seeded randomness (mulberry32). The whole state is one integer, so it saves and replays exactly. */
export interface Rng {
  rng: number;
}

/** Returns a number in [0, 1) and advances the state. */
export function random(source: Rng): number {
  source.rng = (source.rng + 0x6d2b79f5) >>> 0;
  let t = source.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
}

export function pick<T>(source: Rng, items: readonly T[]): T {
  if (items.length === 0) throw new Error('Cannot pick from an empty list');
  return items[Math.floor(random(source) * items.length)]!;
}

export function shuffle<T>(source: Rng, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random(source) * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Mixes numbers into one seed, so related streams (one per bot, say) do not overlap. */
export function mixSeed(...parts: number[]): number {
  let h = 0x811c9dc5;
  for (const part of parts) {
    h = Math.imul(h ^ (part >>> 0), 0x01000193);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h ^= h >>> 13;
  }
  return h >>> 0;
}

/** Picks a position at random, in proportion to its weight. */
export function weightedIndex(source: Rng, weights: readonly number[]): number {
  let roll = random(source) * weights.reduce((a, b) => a + b, 0);
  for (const [i, w] of weights.entries()) {
    roll -= w;
    if (roll < 0) return i;
  }
  return weights.length - 1;
}
