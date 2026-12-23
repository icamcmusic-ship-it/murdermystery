import { emit } from './log.ts';
import { ROLES } from './roles.ts';
import type { Ability, Role } from './roles.ts';
import type { DeathCause, Finding, GameState, Player, PlayerId } from './types.ts';

/** Who carries out the Mafia kill, in order of preference. */
export const KILLER_ORDER: readonly Role[] = ['Mafioso', 'Godfather', 'Framer'];

export function isMafia(player: Player): boolean {
  return ROLES[player.role].side === 'mafia';
}

/** The ability a living player can use tonight, or null. */
export function abilityTonight(state: GameState, player: Player): Ability | null {
  if (!player.alive) return null;
  if (player.role === 'Vigilante') return player.bullets > 0 && state.day > 1 ? 'shoot' : null;
  if (player.role === 'Framer') {
    const killerAlive = state.players.some((p) => p.alive && (p.role === 'Godfather' || p.role === 'Mafioso'));
    if (killerAlive) return 'frame';
  }
  const ability = ROLES[player.role].side === 'mafia' ? 'kill' : ROLES[player.role].ability;
  return ability === 'kill' && state.day < state.config.firstKillNight ? null : ability;
}

export function legalTargets(state: GameState, player: Player, ability: Ability): PlayerId[] {
  return state.players
    .filter((target) => {
      if (!target.alive) return false;
      if (ability === 'kill' || ability === 'frame') return !isMafia(target);
      if (target.id === player.id) return ability === 'protect' && player.selfHeals > 0;
      return true;
    })
    .map((target) => target.id);
}

interface Action {
  player: Player;
  ability: Ability;
  target: PlayerId;
}

/**
 * Resolves a night: block, frame, protect, kill, investigate, watch.
 *
 * Everyone acts at once, so a player killed tonight still completes their own
 * action, but never learns its result. Returns who died, and how.
 */
export function resolveNight(
  state: GameState,
  chosen: Record<PlayerId, PlayerId | null>,
): Map<PlayerId, DeathCause[]> {
  const night = state.day;
  const mafiaIds = state.players.filter(isMafia).map((p) => p.id);

  // Seat order, not submission order, so nothing depends on who answered first.
  const actions: Action[] = [];
  for (const player of state.players) {
    const target = chosen[player.id];
    const ability = abilityTonight(state, player);
    if (ability !== null && target !== undefined && target !== null) actions.push({ player, ability, target });
  }

  // Block. Escorts are immune, so blocks can never form a loop.
  const blocked = new Set<PlayerId>();
  for (const a of actions) {
    if (a.ability === 'block' && state.players[a.target]!.role !== 'Escort') blocked.add(a.target);
  }
  const active = actions.filter((a) => !blocked.has(a.player.id));
  const kill = resolveMafiaKill(state, active, blocked);

  // Visits. Ordering a kill is not a visit, and neither is staying home; carrying out a kill is.
  const visits: { visitor: PlayerId; target: PlayerId }[] = active
    .filter((a) => a.ability !== 'kill' && a.target !== a.player.id)
    .map((a) => ({ visitor: a.player.id, target: a.target }));
  if (kill) visits.push({ visitor: kill.killer, target: kill.target });

  const targetsOf = (ability: Ability) => new Set(active.filter((a) => a.ability === ability).map((a) => a.target));
  const framed = targetsOf('frame');
  const protectedPlayers = targetsOf('protect');

  // Attacks.
  const attacks = new Map<PlayerId, DeathCause[]>();
  if (kill) attacks.set(kill.target, ['mafia']);
  for (const target of targetsOf('shoot')) attacks.set(target, [...(attacks.get(target) ?? []), 'vigilante']);
  const deaths = new Map([...attacks].filter(([target]) => !protectedPlayers.has(target)));

  // The hidden record of what really happened.
  for (const a of actions) {
    let outcome: 'done' | 'blocked' | 'ordered' | 'overruled' = 'done';
    if (blocked.has(a.player.id)) outcome = 'blocked';
    else if (a.ability === 'kill' && kill?.killer !== a.player.id) outcome = kill?.orderedBy === a.player.id ? 'ordered' : 'overruled';
    else if (a.ability === 'kill' && kill?.target !== a.target) outcome = 'overruled';
    emit(state, [], { type: 'nightAction', night, player: a.player.id, ability: a.ability, target: a.target, outcome });
  }

  // Used-up charges.
  for (const a of active) {
    if (a.ability === 'shoot') a.player.bullets--;
    if (a.ability === 'protect' && a.target === a.player.id) a.player.selfHeals--;
  }

  // Private news.
  for (const id of [...blocked].sort((a, b) => a - b)) {
    if (!deaths.has(id)) emit(state, [id], { type: 'wasBlocked', night, player: id });
  }
  for (const id of attacks.keys()) {
    if (!deaths.has(id)) emit(state, [id], { type: 'wasSaved', night, player: id });
  }
  for (const a of active) {
    if (a.ability === 'frame') {
      emit(state, mafiaIds, { type: 'mafiaAction', night, player: a.player.id, ability: 'frame', target: a.target });
      continue;
    }
    if (deaths.has(a.player.id)) continue;
    const finding = findingFor(a);
    if (finding) emit(state, [a.player.id], { type: 'result', night, player: a.player.id, target: a.target, finding });
  }
  if (kill) {
    emit(state, mafiaIds, { type: 'mafiaAction', night, player: kill.killer, ability: 'kill', target: kill.target });
  }

  return deaths;

  function findingFor(a: Action): Finding | null {
    const target = state.players[a.target]!;
    switch (a.ability) {
      case 'check':
        return { by: 'Sheriff', suspicious: framed.has(a.target) || (isMafia(target) && target.role !== 'Godfather') };
      case 'investigate':
        return { by: 'Investigator', clue: framed.has(a.target) ? ROLES.Framer.clue : ROLES[target.role].clue };
      case 'watch':
        return {
          by: 'Lookout',
          visitors: visits
            .filter((v) => v.target === a.target && v.visitor !== a.player.id)
            .map((v) => v.visitor)
            .sort((x, y) => x - y),
        };
      case 'protect':
        return { by: 'Doctor', saved: attacks.has(a.target) };
      case 'block':
        return { by: 'Escort' };
      case 'shoot':
        return { by: 'Vigilante' };
      default:
        return null;
    }
  }
}

/**
 * The Godfather's choice wins; the Mafioso carries it out. If the Godfather is
 * dead, blocked or passes, the killer uses their own choice. A blocked killer
 * means no kill at all.
 */
function resolveMafiaKill(
  state: GameState,
  active: Action[],
  blocked: ReadonlySet<PlayerId>,
): { killer: PlayerId; target: PlayerId; orderedBy: PlayerId } | null {
  const killer = KILLER_ORDER.flatMap((role) => state.players.filter((p) => p.alive && p.role === role))[0];
  if (!killer || blocked.has(killer.id)) return null;
  const kills = active.filter((a) => a.ability === 'kill');
  const order = kills.find((a) => a.player.role === 'Godfather') ?? kills.find((a) => a.player.id === killer.id);
  return order ? { killer: killer.id, target: order.target, orderedBy: order.player.id } : null;
}
