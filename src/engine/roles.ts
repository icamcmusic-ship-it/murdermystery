export type Side = 'town' | 'mafia' | 'neutral';

export type TownRole = 'Sheriff' | 'Investigator' | 'Lookout' | 'Doctor' | 'Escort' | 'Vigilante';
export type Role = TownRole | 'Godfather' | 'Mafioso' | 'Framer' | 'Jester';

export type Ability = 'check' | 'investigate' | 'watch' | 'protect' | 'block' | 'shoot' | 'kill' | 'frame';

/** What the Investigator learns: a group of roles, each mixing town with evil. */
export type Clue = 'blood' | 'papers' | 'whispers';

export interface RoleInfo {
  side: Side;
  ability: Ability | null;
  clue: Clue;
  summary: string;
}

export const ROLES: Record<Role, RoleInfo> = {
  Sheriff: { side: 'town', ability: 'check', clue: 'papers', summary: 'Checks whether a player is suspicious.' },
  Investigator: { side: 'town', ability: 'investigate', clue: 'papers', summary: 'Narrows a player down to a few roles.' },
  Lookout: { side: 'town', ability: 'watch', clue: 'whispers', summary: 'Sees who visits a player.' },
  Doctor: { side: 'town', ability: 'protect', clue: 'blood', summary: 'Saves a player from attacks.' },
  Escort: { side: 'town', ability: 'block', clue: 'whispers', summary: "Stops a player's night action." },
  Vigilante: { side: 'town', ability: 'shoot', clue: 'blood', summary: 'Shoots a player. Limited bullets, none on night 1.' },
  Godfather: { side: 'mafia', ability: 'kill', clue: 'whispers', summary: 'Orders the Mafia kill. Never looks suspicious to the Sheriff.' },
  Mafioso: { side: 'mafia', ability: 'kill', clue: 'blood', summary: 'Carries out the Mafia kill.' },
  Framer: { side: 'mafia', ability: 'frame', clue: 'papers', summary: 'Makes a player look guilty. Kills once the other killers are dead.' },
  Jester: { side: 'neutral', ability: null, clue: 'whispers', summary: 'Wins by being voted out.' },
};

export const ALL_ROLES = Object.keys(ROLES) as Role[];
export const TOWN_ROLES = ALL_ROLES.filter((r): r is TownRole => ROLES[r].side === 'town');
export const CLUES: readonly Clue[] = ['blood', 'papers', 'whispers'];

export function rolesWithClue(clue: Clue): Role[] {
  return ALL_ROLES.filter((r) => ROLES[r].clue === clue);
}
