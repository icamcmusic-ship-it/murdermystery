import { ROLES } from '../engine/index.ts';
import type { Ability, Role, Team, Winner } from '../engine/index.ts';
import type { TableState } from './table.ts';

/** Text that only the browser version uses. Statements come from `text/`. */
export const NIGHT: Record<Ability, { prompt: string; verb: string }> = {
  check: { prompt: 'Whose home will you search tonight?', verb: 'Check' },
  investigate: { prompt: 'Who will you investigate tonight?', verb: 'Investigate' },
  inspect: { prompt: 'Who will you search for weapons?', verb: 'Search' },
  detect: { prompt: 'Whose movements will you follow tonight?', verb: 'Keep an eye on' },
  track: { prompt: 'Who will you follow tonight?', verb: 'Follow' },
  watch: { prompt: 'Whose door will you watch tonight?', verb: 'Watch' },
  spy: { prompt: '', verb: '' },
  dream: { prompt: '', verb: '' },
  protect: { prompt: 'Who will you protect tonight?', verb: 'Protect' },
  guard: { prompt: 'Who would you die for tonight?', verb: 'Guard' },
  jail: { prompt: 'Who spends the night in a cell?', verb: 'Lock up' },
  lock: { prompt: 'Whose doors will you lock tonight?', verb: 'Lock in' },
  block: { prompt: 'Who will you keep busy tonight?', verb: 'Block' },
  shoot: { prompt: 'Will you shoot someone tonight?', verb: 'Shoot' },
  alert: { prompt: 'Will you wait up with your rifle?', verb: 'Go on alert' },
  kill: { prompt: 'Who should the Mafia kill tonight?', verb: 'Attack' },
  frame: { prompt: 'Who will you frame tonight?', verb: 'Frame' },
  cover: { prompt: 'Whose tracks will you cover tonight?', verb: 'Cover for' },
  consult: { prompt: 'Whose secrets do you want?', verb: 'Look into' },
  scout: { prompt: 'Whose house will you scout tonight?', verb: 'Scout' },
  clean: { prompt: 'Whose will should never be found?', verb: 'Clean up after' },
  silence: { prompt: 'Who should lose their voice?', verb: 'Silence' },
  poison: { prompt: 'Will you poison someone tonight?', verb: 'Poison' },
  stab: { prompt: 'Who dies tonight?', verb: 'Kill' },
  douse: { prompt: 'Whose house will you soak in oil?', verb: 'Douse' },
  ward: { prompt: 'Will you shield them tonight?', verb: 'Shield' },
  vest: { prompt: 'Will you wear a vest tonight?', verb: 'Wear a vest' },
};

const TEAM_GOAL: Record<Team, string> = {
  town: 'Win with the town: every Mafia member and lone killer must die.',
  mafia: 'Win with the Mafia: outnumber or equal everyone else, with no lone killer left.',
  killer: 'Win alone: outlast the Mafia and everyone who could stop you.',
  jester: 'Win alone: be executed by the town.',
  loner: '',
};
const OWN_GOAL: Partial<Record<Role, string>> = {
  Executioner: 'Win by getting your target executed.',
  Survivor: 'Win by being alive when the game ends, whoever else wins.',
  Guardian: 'Win by keeping your ward alive until the game ends.',
  Hermit: 'Win by surviving to the end without ever standing trial.',
  Sympathizer: 'Win if the Mafia win, dead or alive.',
};

export function goalOf(role: Role): string {
  return OWN_GOAL[role] ?? TEAM_GOAL[ROLES[role].team];
}

export const SIDE_NAME = { town: 'The town', mafia: 'The Mafia', neutral: 'Everyone else' } as const;

export const HEADLINE: Record<Winner, string> = {
  town: 'The town is safe',
  mafia: 'The Mafia own the town',
  killer: 'The street belongs to a lone killer',
  jester: 'The Jester gets the last laugh',
  draw: 'Nobody wins',
};

export function momentTitle(t: TableState): string {
  return t.moment === 'over' ? 'The end' : `${t.moment === 'night' ? 'Night' : 'Day'} ${t.day}`;
}

export function momentHint(t: TableState, names: readonly string[]): string {
  switch (t.moment) {
    case 'night':
      return 'The street is dark';
    case 'day':
      return 'The town is talking';
    case 'vote':
      return 'The town is voting';
    case 'trial':
      return `${names[t.accused!]} is on trial`;
    case 'over':
      return 'The case is closed';
  }
}
