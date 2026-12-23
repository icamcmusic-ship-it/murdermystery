export type Side = 'town' | 'mafia' | 'neutral';

/** Who a role wins with. Neutral roles split into those that threaten the town and those that don't. */
export type Team = 'town' | 'mafia' | 'killer' | 'jester' | 'loner';

export type Ability =
  | 'check' | 'investigate' | 'inspect' | 'detect' | 'track' | 'watch' | 'spy' | 'dream'
  | 'protect' | 'guard' | 'jail' | 'lock' | 'block' | 'shoot' | 'alert'
  | 'kill' | 'frame' | 'cover' | 'consult' | 'scout' | 'clean' | 'silence' | 'poison'
  | 'stab' | 'douse' | 'ward' | 'vest';

export type TownRole =
  | 'Sheriff' | 'Investigator' | 'Lookout' | 'Tracker' | 'Detective' | 'Gunsmith' | 'Psychic' | 'Spy'
  | 'Doctor' | 'Bodyguard' | 'Jailer' | 'Locksmith' | 'Escort'
  | 'Vigilante' | 'Veteran' | 'Alchemist'
  | 'Mayor' | 'Blacksmith' | 'Villager';
export type MafiaRole =
  | 'Godfather' | 'Mafioso' | 'Framer' | 'Consigliere' | 'Consort' | 'Janitor' | 'Lawyer'
  | 'Poisoner' | 'Scout' | 'Silencer' | 'Goon';
export type NeutralRole =
  | 'Jester' | 'Executioner' | 'Serial Killer' | 'Arsonist' | 'Survivor' | 'Guardian' | 'Hermit' | 'Sympathizer';
export type Role = TownRole | MafiaRole | NeutralRole;

/** What the Investigator learns: a trait shared by several roles, good and evil. */
export type Clue = 'blood' | 'papers' | 'whispers' | 'tools' | 'boots' | 'bottles';

export interface RoleInfo {
  side: Side;
  team: Team;
  ability: Ability | null;
  clue: Clue;
  /** What the role does, in one or two sentences. */
  summary: string;
  /** Looks guilty to the Sheriff. */
  suspicious: boolean;
  /** Looks armed to the Gunsmith. */
  armed: boolean;
  /** How many times the ability can be used. Unlimited if missing. */
  charges?: number;
  /** The first night the ability can be used. */
  from?: number;
}

type Extra = Partial<Pick<RoleInfo, 'suspicious' | 'armed' | 'charges' | 'from' | 'team'>>;

function town(ability: Ability | null, clue: Clue, summary: string, extra: Extra = {}): RoleInfo {
  return { side: 'town', team: 'town', ability, clue, summary, suspicious: false, armed: false, ...extra };
}
function mafia(ability: Ability | null, clue: Clue, summary: string, extra: Extra = {}): RoleInfo {
  return { side: 'mafia', team: 'mafia', ability, clue, summary, suspicious: true, armed: false, ...extra };
}
function neutral(ability: Ability | null, clue: Clue, summary: string, extra: Extra = {}): RoleInfo {
  return { side: 'neutral', team: 'loner', ability, clue, summary, suspicious: false, armed: false, ...extra };
}

/** Every role in the game. The order here is the order lists are shown in. */
export const ROLES: Record<Role, RoleInfo> = {
  // Finding things out
  Sheriff: town('check', 'papers', 'Each night, check whether one player looks suspicious. Most killers and Mafia do, but the Godfather never does, and a framed innocent will.', { armed: true }),
  Investigator: town('investigate', 'papers', 'Each night, find a clue about one player that narrows them down to a few roles. A framed player looks like a Framer.'),
  Lookout: town('watch', 'whispers', "Each night, watch one player's house and see everyone who visits."),
  Tracker: town('track', 'boots', 'Each night, follow one player and see whose house they visit.'),
  Detective: town('detect', 'boots', 'Each night, learn whether one player left their house.'),
  Gunsmith: town('inspect', 'tools', 'Each night, learn whether one player carries a weapon. Killers do, but so do the Sheriff, Vigilante, Veteran and Bodyguard.', { armed: true }),
  Psychic: town('dream', 'bottles', 'Each night, a vision tells you whether a random player is with the town. One vision in four is wrong.'),
  Spy: town('spy', 'whispers', 'Each morning, learn which houses the Mafia visited in the night.'),
  // Keeping people safe
  Doctor: town('protect', 'blood', 'Each night, protect one player from attack, or cure them of poison. You can protect yourself once.'),
  Bodyguard: town('guard', 'boots', 'Each night, guard one player. If they are attacked, you and the attacker die in their place.', { armed: true }),
  Jailer: town('jail', 'tools', "Each night, lock one player up. They can't act, and they can't be attacked."),
  Locksmith: town('lock', 'tools', 'Each night, lock one house. Nobody can get in, killers and friends alike.'),
  Escort: town('block', 'whispers', "Each night, keep one player busy so they can't act. You can't be blocked yourself."),
  // Fighting back
  Vigilante: town('shoot', 'blood', 'Shoot a player at night. You have two bullets, for use from night 2.', { armed: true, charges: 2, from: 2 }),
  Veteran: town('alert', 'blood', 'Go on alert three times. On those nights nothing can hurt you, and everyone who visits you dies.', { armed: true, charges: 3 }),
  Alchemist: town(null, 'bottles', 'You have no night action, but whoever murders you in your house dies in the explosion.'),
  // Everything else
  Mayor: town(null, 'papers', 'Reveal yourself by day to prove who you are. From then on, your vote counts three times.'),
  Blacksmith: town(null, 'tools', 'You have no night action, but your armor stops the first attack on you.'),
  Villager: town(null, 'bottles', 'You have no special power. Listen, think and vote well.'),

  Godfather: mafia('kill', 'whispers', 'Each night, choose who dies. The Mafioso does the work, so nobody sees you. You never look suspicious to the Sheriff.', { suspicious: false, armed: true }),
  Mafioso: mafia('kill', 'blood', "Each night, carry out the Godfather's order. If there is none, you choose who dies.", { armed: true }),
  Framer: mafia('frame', 'papers', 'Each night, frame one player, so that they look guilty until morning.'),
  Consigliere: mafia('consult', 'papers', "Each night, learn one player's exact role."),
  Consort: mafia('block', 'whispers', "Each night, keep one player busy so they can't act. You can't be blocked yourself."),
  Janitor: mafia('clean', 'tools', 'Three times, choose a player. If they die that night, their will is destroyed.', { charges: 3 }),
  Lawyer: mafia('cover', 'papers', 'Each night, make one Mafia member look innocent to the Sheriff, Investigator and Gunsmith.'),
  Poisoner: mafia('poison', 'bottles', 'Twice, poison a player. They die the following night unless a Doctor cures them.', { charges: 2 }),
  Scout: mafia('scout', 'boots', "Each night, watch one player's house and see everyone who visits."),
  Silencer: mafia('silence', 'whispers', "Each night, silence one player. They can't join the next day's discussion."),
  Goon: mafia(null, 'tools', 'You have no special power until the killers above you die. Then the killing falls to you.', { armed: true }),

  Jester: neutral(null, 'whispers', 'Get the town to execute you. If they do, you win and the game ends.', { team: 'jester' }),
  Executioner: neutral(null, 'papers', 'You have a target. Get the town to execute them while you live. If they die another way, survive to the end instead.'),
  'Serial Killer': neutral('stab', 'blood', 'Each night, kill a player. The Mafia can\'t kill you at night. You win if nobody is left who can stop you.', { team: 'killer', suspicious: true, armed: true }),
  Arsonist: neutral('douse', 'bottles', 'Each night, douse a house in oil, or set fire to every house you have doused. The Mafia can\'t kill you at night. You win if nobody is left who can stop you.', { team: 'killer', suspicious: true }),
  Survivor: neutral('vest', 'boots', 'Stay alive to the end, whoever wins. Three times, you can wear a vest that stops attacks for a night.', { charges: 3 }),
  Guardian: neutral('ward', 'bottles', 'You have someone to look after. Keep them alive to the end. Twice, you can shield them for a night.', { charges: 2 }),
  Hermit: neutral(null, 'boots', 'Stay alive to the end without ever being put on trial.'),
  Sympathizer: neutral(null, 'bottles', "You win if the Mafia win. They don't know you, and you don't know them."),
};

export const ALL_ROLES = Object.keys(ROLES) as Role[];
export const TOWN_ROLES = ALL_ROLES.filter((r): r is TownRole => ROLES[r].side === 'town');
export const CLUES: readonly Clue[] = ['blood', 'papers', 'whispers', 'tools', 'boots', 'bottles'];

/** The original ten-player cast. */
export const CLASSIC_ROLES: readonly Role[] = [
  'Sheriff', 'Investigator', 'Lookout', 'Doctor', 'Escort', 'Vigilante', 'Godfather', 'Mafioso', 'Framer', 'Jester',
];

/** Who does the Mafia's killing, in order of preference. */
export const KILLER_ORDER: readonly MafiaRole[] = [
  'Mafioso', 'Godfather', 'Goon', 'Framer', 'Janitor', 'Consort', 'Silencer', 'Poisoner', 'Scout', 'Lawyer', 'Consigliere',
];

/** Roles too slippery to be blocked. This also means that blocks can never form a loop. */
export const UNBLOCKABLE: ReadonlySet<Role> = new Set(['Escort', 'Consort', 'Jailer', 'Veteran']);

/** Abilities used without leaving the house. */
export const STAYS_HOME: ReadonlySet<Ability> = new Set(['alert', 'vest', 'spy', 'dream']);

/** Abilities that work every night without a choice. */
export const PASSIVE: ReadonlySet<Ability> = new Set(['spy', 'dream']);

export function teamOf(role: Role): Team {
  return ROLES[role].team;
}

export function rolesWithClue(clue: Clue, roleList: readonly Role[] = ALL_ROLES): Role[] {
  return ALL_ROLES.filter((r) => ROLES[r].clue === clue && roleList.includes(r));
}
