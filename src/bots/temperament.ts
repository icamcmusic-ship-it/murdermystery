import { random, weightedIndex } from '../engine/index.ts';
import type { Rng } from '../engine/index.ts';

/** What makes one bot differ from another with the same role and the same facts. */
export interface Temperament {
  /** How sure they want to be before acting. 1 is typical. */
  caution: number;
  /** The chance of speaking when they have nothing pressing to say. */
  talkative: number;
  /** How far other people's votes sway theirs. 1 is typical. */
  follower: number;
  /** Reveals what they know at once instead of hinting first. */
  blunt: boolean;
  /** The chance of adding a remark that isn't strictly business. */
  chatty: number;
  /** How readily they go with their second or third idea when it is nearly as good. */
  whim: number;
}

export function temperamentOf(source: Rng): Temperament {
  const between = (low: number, high: number) => low + random(source) * (high - low);
  return {
    caution: between(0.6, 1.5),
    talkative: between(0.35, 1),
    follower: between(0.4, 1.8),
    blunt: random(source) < 0.3,
    chatty: between(0.15, 0.7),
    whim: between(0.005, 0.03),
  };
}

/** Usually picks the best option, but sometimes a near-equal one, depending on whim. */
export function closeCall<T>(options: readonly T[], score: (option: T) => number, temper: Temperament, source: Rng): T {
  const scores = options.map(score);
  const top = Math.max(...scores);
  return options[weightedIndex(source, scores.map((x) => Math.exp((x - top) / temper.whim)))]!;
}
