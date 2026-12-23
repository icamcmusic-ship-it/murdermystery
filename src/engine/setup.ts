import { ALL_ROLES, KILLER_ORDER, ROLES, TOWN_ROLES } from './roles.ts';
import type { Role, Side, TownRole } from './roles.ts';
import { mixSeed, pick, random, shuffle } from './rng.ts';
import type { Rng } from './rng.ts';

export const MIN_PLAYERS = 7;
export const MAX_PLAYERS = 15;

/** Names for the bots. There are enough to fill every seat. */
export const NAMES: readonly string[] = [
  'Rose', 'Finn', 'Cole', 'Ada', 'Hugo', 'Ivy', 'Milo', 'Nora', 'Otis', 'Wren', 'Theo', 'Juno', 'Silas', 'Edith', 'Basil',
];

/** Players on each side, by the number of players. */
const SPLIT: Record<number, Record<Side, number>> = {
  7: { town: 4, mafia: 2, neutral: 1 },
  8: { town: 5, mafia: 2, neutral: 1 },
  9: { town: 6, mafia: 2, neutral: 1 },
  10: { town: 6, mafia: 3, neutral: 1 },
  11: { town: 7, mafia: 3, neutral: 1 },
  12: { town: 7, mafia: 3, neutral: 2 },
  13: { town: 8, mafia: 3, neutral: 2 },
  14: { town: 8, mafia: 4, neutral: 2 },
  15: { town: 9, mafia: 4, neutral: 2 },
};

const FINDERS: readonly TownRole[] = ['Sheriff', 'Investigator', 'Lookout', 'Tracker', 'Detective', 'Gunsmith', 'Psychic', 'Spy'];
const KEEPERS: readonly TownRole[] = ['Doctor', 'Bodyguard', 'Jailer', 'Locksmith'];

export interface Cast {
  roles: Role[];
  /** Town roles that are only rumoured: listed, but held by nobody. */
  spares: Role[];
}

/**
 * Draws a cast of different roles. There are always a Godfather and Mafioso, at
 * least two town roles that find things out and one that protects people, and at
 * most one neutral killer. `include` makes sure of one particular role.
 */
export function drawRoles(count: number, source: Rng, include: Role | null = null): Cast {
  const split = SPLIT[count];
  if (!split) throw new Error(`Need between ${MIN_PLAYERS} and ${MAX_PLAYERS} players`);

  const cast: Role[] = include ? [include] : [];
  const add = (from: readonly Role[], total: number, belongs: (r: Role) => boolean) => {
    const pool = shuffle(source, from.filter((r) => !cast.includes(r)));
    while (cast.filter(belongs).length < total && pool.length > 0) cast.push(pool.pop()!);
  };
  const on = (side: Side) => (r: Role) => ROLES[r].side === side;

  const bosses: Role[] = ['Godfather', 'Mafioso'];
  add(bosses, 2, (r) => bosses.includes(r));
  // With two seats and another Mafia role asked for, the Godfather makes way.
  if (cast.filter(on('mafia')).length > split.mafia) cast.splice(cast.indexOf('Godfather'), 1);
  add(KILLER_ORDER, split.mafia, on('mafia'));

  add(FINDERS, 2, (r) => FINDERS.includes(r as TownRole));
  add(KEEPERS, 1, (r) => KEEPERS.includes(r as TownRole));
  add(TOWN_ROLES, split.town, on('town'));

  const neutrals = ALL_ROLES.filter(on('neutral'));
  const killers = neutrals.filter((r) => ROLES[r].team === 'killer');
  if (split.neutral > 1 && random(source) < 0.5) add([pick(source, killers)], 1, on('neutral'));
  const killerIn = cast.some((r) => killers.includes(r));
  add(neutrals.filter((r) => !killers.includes(r) || (!killerIn && split.neutral === 1)), split.neutral, on('neutral'));
  const unused = shuffle(source, TOWN_ROLES.filter((r) => !cast.includes(r)));
  return { roles: cast, spares: unused.slice(0, count >= 12 ? 3 : 2) };
}

/** Names and roles for a table of any size, drawn from the seed. */
export function mixedTable(count: number, seed: number, include: Role | null = null): { names: string[] } & Cast {
  return { names: NAMES.slice(0, count), ...drawRoles(count, { rng: mixSeed(seed, count, 0xca57) }, include) };
}
