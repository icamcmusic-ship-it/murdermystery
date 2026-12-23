import { ROLES, teamOf } from './roles.ts';
import type { Team } from './roles.ts';
import type { GameState, Player, PlayerId, Winner } from './types.ts';

export function isMafia(player: Player): boolean {
  return ROLES[player.role].side === 'mafia';
}

/** A Mayor who has proved who they are has three votes. */
export function voteWeight(player: Pick<Player, 'revealed'>): number {
  return player.revealed ? 3 : 1;
}

/** Who has won with the players now alive, or null if the game goes on. */
export function winnerNow(state: GameState): Winner | null {
  const alive = state.players.filter((p) => p.alive);
  const count = (team: Team) => alive.filter((p) => teamOf(p.role) === team).length;
  const mafia = count('mafia');
  const killers = count('killer');
  if (mafia === 0 && killers === 0) return count('town') > 0 ? 'town' : 'draw';
  if (killers === 0) return mafia >= alive.length - mafia ? 'mafia' : null;
  // A lone killer has to be the last real threat, with at most one other player left.
  if (mafia === 0) return alive.length <= 2 ? 'killer' : null;
  return null;
}

/** Everyone who achieved their own goal once the game is over, including those who won alongside others. */
export function victors(state: GameState): PlayerId[] {
  if (state.phase.kind !== 'over') return [];
  const { winner } = state.phase;
  return state.players.filter((p) => {
    switch (p.role) {
      case 'Executioner':
        return p.goalMet || (p.alive && !state.players[p.mark!]!.alive);
      case 'Survivor':
        return p.alive;
      case 'Guardian':
        return state.players[p.mark!]!.alive;
      case 'Hermit':
        return p.alive && !p.triedOnce;
      case 'Sympathizer':
        return winner === 'mafia';
      default:
        return teamOf(p.role) === winner;
    }
  }).map((p) => p.id);
}
