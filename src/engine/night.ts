import { emit } from './log.ts';
import { isMafia } from './outcome.ts';
import { KILLER_ORDER, ROLES, STAYS_HOME, UNBLOCKABLE, teamOf } from './roles.ts';
import type { Ability } from './roles.ts';
import { pick, random } from './rng.ts';
import type { DeathCause, Finding, GameState, Player, PlayerId } from './types.ts';

export interface NightDeath {
  causes: DeathCause[];
  willDestroyed: boolean;
}

/** How often a Psychic's vision is right. */
export const VISION_ACCURACY = 0.75;

const DEADLY: ReadonlySet<Ability> = new Set(['kill', 'stab', 'poison']);

/** The living Mafia member who does the killing. */
function mafiaKiller(state: GameState): Player | undefined {
  return KILLER_ORDER.flatMap((role) => state.players.filter((p) => p.alive && p.role === role))[0];
}

/** The ability a living player has tonight, or null. */
export function abilityTonight(state: GameState, player: Player): Ability | null {
  if (!player.alive) return null;
  const info = ROLES[player.role];
  // When the usual killers are gone, someone else has to take over.
  const ability = isMafia(player) && mafiaKiller(state) === player ? 'kill' : info.ability;
  if (ability === null) return null;
  if (DEADLY.has(ability) && state.day < state.config.firstKillNight) return null;
  if (ability === info.ability) {
    if (player.charges === 0 || state.day < (info.from ?? 1)) return null;
    if (ability === 'ward' && !state.players[player.mark!]!.alive) return null;
  }
  return ability;
}

export function legalTargets(state: GameState, player: Player, ability: Ability): PlayerId[] {
  const mine = isMafia(player);
  return state.players
    .filter((target) => {
      if (!target.alive) return false;
      const self = target.id === player.id;
      switch (ability) {
        case 'alert':
        case 'vest':
          return self;
        case 'ward':
          return target.id === player.mark;
        case 'cover':
          return isMafia(target);
        case 'protect':
          return !self || player.selfHeal;
        case 'douse':
          // Choosing your own house means lighting the match.
          if (self) return state.day >= state.config.firstKillNight && state.players.some((p) => p.alive && p.doused);
          return !target.doused;
        default:
          return !self && !(mine && isMafia(target));
      }
    })
    .map((target) => target.id);
}

interface Action {
  player: Player;
  ability: Ability;
  target: PlayerId;
}

interface Attack {
  target: PlayerId;
  cause: DeathCause;
  /** Whoever came to the house to do it, if anyone did. */
  attacker: Player | null;
}

/**
 * Resolves a night in this order: block and jail, lock, frame and cover,
 * protect, attack, find things out, clean up.
 *
 * Everyone acts at once, so a player killed tonight still completes their own
 * action, but never learns its result. Returns who died, and how.
 */
export function resolveNight(
  state: GameState,
  chosen: Record<PlayerId, PlayerId | null>,
): Map<PlayerId, NightDeath> {
  const night = state.day;
  const mafiaIds = state.players.filter(isMafia).map((p) => p.id);

  // Seat order, not submission order, so nothing depends on who answered first.
  const actions: Action[] = [];
  for (const player of state.players) {
    const target = chosen[player.id];
    const ability = abilityTonight(state, player);
    if (ability !== null && target !== undefined && target !== null) actions.push({ player, ability, target });
  }
  const targetsOf = (list: Action[], ...abilities: Ability[]) =>
    new Set(list.filter((a) => abilities.includes(a.ability)).map((a) => a.target));

  // Blocks come first, then locks. Either way, the player gets nothing done.
  const stopped = new Set([...targetsOf(actions, 'block', 'jail')].filter((id) => !UNBLOCKABLE.has(state.players[id]!.role)));
  const locked = targetsOf(actions.filter((a) => !stopped.has(a.player.id)), 'lock');
  let kill = resolveMafiaKill(state, actions, stopped);
  if (kill && locked.has(kill.target)) {
    stopped.add(kill.killer.id);
    kill = null;
  }
  for (const a of actions) {
    const early = a.ability === 'block' || a.ability === 'jail' || a.ability === 'lock';
    if (!early && a.ability !== 'kill' && visits(a) && locked.has(a.target)) stopped.add(a.player.id);
  }
  const active = actions.filter((a) => !stopped.has(a.player.id));

  // Who was seen where. Ordering a kill is not a visit; carrying one out is.
  const seen = active.filter((a) => a.ability !== 'kill' && visits(a)).map((a) => ({ visitor: a.player, target: a.target }));
  if (kill) seen.push({ visitor: kill.killer, target: kill.target });

  const framed = targetsOf(active, 'frame');
  const covered = targetsOf(active, 'cover');
  const cured = targetsOf(active, 'protect');
  const onAlert = targetsOf(active, 'alert');
  const safe = new Set([...cured, ...onAlert, ...targetsOf(active, 'jail', 'ward', 'vest')]);

  // Attacks that someone could step in front of.
  const attacks: Attack[] = [];
  if (kill) attacks.push({ target: kill.target, cause: 'mafia', attacker: kill.killer });
  for (const a of active) {
    if (a.ability === 'shoot') attacks.push({ target: a.target, cause: 'vigilante', attacker: a.player });
    if (a.ability === 'stab') attacks.push({ target: a.target, cause: 'killer', attacker: a.player });
  }
  for (const v of seen) if (onAlert.has(v.target)) attacks.push({ target: v.visitor.id, cause: 'veteran', attacker: null });

  const causes = new Map<PlayerId, DeathCause[]>();
  const kills = (id: PlayerId, cause: DeathCause) => {
    const list = causes.get(id) ?? [];
    if (!list.includes(cause)) causes.set(id, [...list, cause]);
  };
  const survivedAttack = new Set<PlayerId>();
  const armorUsed = new Set<Player>();
  for (const { target, cause, attacker } of attacks) {
    const victim = state.players[target]!;
    const guard = attacker && active.find((a) => a.ability === 'guard' && a.target === target)?.player;
    // Lone killers are too wary to be caught at home by the Mafia.
    const wary = cause === 'mafia' && teamOf(victim.role) === 'killer';
    if (safe.has(target) || wary) survivedAttack.add(target);
    else if (victim.armor) {
      armorUsed.add(victim);
      survivedAttack.add(target);
    } else if (guard) {
      kills(guard.id, 'guarding');
      kills(attacker.id, 'bodyguard');
      survivedAttack.add(target);
    } else {
      kills(target, cause);
      if (victim.role === 'Alchemist' && attacker) kills(attacker.id, 'explosion');
    }
  }
  // Fire and poison get past everything, except that a Doctor cures poison.
  const ignited = active.some((a) => a.ability === 'douse' && a.target === a.player.id);
  for (const p of state.players) {
    if (!p.alive) continue;
    if (ignited && p.doused) kills(p.id, 'fire');
    if (p.poisoned !== null && p.poisoned < night) {
      if (!cured.has(p.id)) kills(p.id, 'poison');
      p.poisoned = null;
    }
  }

  // The hidden record of what really happened.
  for (const a of actions) {
    let outcome: 'done' | 'blocked' | 'ordered' | 'overruled' = 'done';
    if (stopped.has(a.player.id)) outcome = 'blocked';
    else if (a.ability === 'kill' && kill?.killer !== a.player) outcome = kill?.orderedBy === a.player ? 'ordered' : 'overruled';
    else if (a.ability === 'kill' && kill?.target !== a.target) outcome = 'overruled';
    emit(state, [], { type: 'nightAction', night, player: a.player.id, ability: a.ability, target: a.target, outcome });
  }

  // Lasting effects.
  for (const p of armorUsed) p.armor = false;
  for (const { player, ability, target } of active) {
    const other = state.players[target]!;
    if (player.charges !== null && ability === ROLES[player.role].ability) player.charges--;
    if (ability === 'protect' && other === player) player.selfHeal = false;
    if (ability === 'poison' && !cured.has(target)) other.poisoned = night;
    if (ability === 'silence') other.silenced = night;
    if (ability === 'douse' && other !== player) other.doused = true;
  }
  if (ignited) for (const p of state.players) p.doused = false;

  // Private news.
  for (const id of [...stopped].sort((a, b) => a - b)) {
    if (!causes.has(id)) emit(state, [id], { type: 'wasBlocked', night, player: id });
  }
  for (const id of [...survivedAttack].sort((a, b) => a - b)) {
    if (!causes.has(id)) emit(state, [id], { type: 'wasSaved', night, player: id });
  }
  for (const a of active) {
    if (isMafia(a.player)) {
      if (a.ability !== 'kill') reportToMafia(a);
    } else if (!causes.has(a.player.id)) {
      const finding = findingFor(a);
      if (finding) emit(state, [a.player.id], { type: 'result', night, player: a.player.id, target: a.target, finding });
    }
  }
  if (kill) {
    emit(state, mafiaIds, { type: 'mafiaAction', night, player: kill.killer.id, ability: 'kill', target: kill.target });
  }
  for (const p of state.players) {
    if (!p.alive || causes.has(p.id) || stopped.has(p.id)) continue;
    if (p.role === 'Spy') {
      const visited = [...new Set(seen.filter((v) => isMafia(v.visitor)).map((v) => v.target))].sort((x, y) => x - y);
      emit(state, [p.id], { type: 'result', night, player: p.id, target: p.id, finding: { by: 'Spy', visited } });
    }
    if (p.role === 'Psychic') {
      const target = pick(state, state.players.filter((t) => t.alive && t !== p));
      const right = random(state) < VISION_ACCURACY;
      const good = (ROLES[target.role].side === 'town') === right;
      emit(state, [p.id], { type: 'result', night, player: p.id, target: target.id, finding: { by: 'Psychic', good } });
    }
  }

  const cleaned = targetsOf(active, 'clean');
  return new Map([...causes].map(([id, list]) => [id, { causes: list, willDestroyed: cleaned.has(id) }]));

  function visits(a: Action): boolean {
    return !STAYS_HOME.has(a.ability) && a.target !== a.player.id;
  }

  function visitorsTo(target: PlayerId, watcher: Player): PlayerId[] {
    return seen.filter((v) => v.target === target && v.visitor !== watcher).map((v) => v.visitor.id).sort((x, y) => x - y);
  }

  function reportToMafia({ player, ability, target }: Action): void {
    const found =
      ability === 'consult' ? { role: state.players[target]!.role }
      : ability === 'scout' ? { visitors: visitorsTo(target, player) }
      : {};
    emit(state, mafiaIds, { type: 'mafiaAction', night, player: player.id, ability, target, ...found });
  }

  function findingFor(a: Action): Finding | null {
    const info = ROLES[state.players[a.target]!.role];
    // A lawyer's work outweighs a framer's, but the two never share a target anyway.
    const looks = <T>(real: T, guilty: T, innocent: T): T =>
      covered.has(a.target) ? innocent : framed.has(a.target) ? guilty : real;
    switch (a.ability) {
      case 'check':
        return { by: 'Sheriff', suspicious: looks(info.suspicious, true, false) };
      case 'investigate':
        return { by: 'Investigator', clue: looks(info.clue, ROLES.Framer.clue, ROLES.Villager.clue) };
      case 'inspect':
        return { by: 'Gunsmith', armed: looks(info.armed, true, false) };
      case 'detect':
        return { by: 'Detective', active: seen.some((v) => v.visitor.id === a.target) };
      case 'track':
        return { by: 'Tracker', visited: seen.find((v) => v.visitor.id === a.target)?.target ?? null };
      case 'watch':
        return { by: 'Lookout', visitors: visitorsTo(a.target, a.player) };
      case 'protect':
        return { by: 'Doctor', saved: attacks.some((x) => x.target === a.target) };
      case 'guard':
        return { by: 'Bodyguard' };
      case 'jail':
        return { by: 'Jailer' };
      case 'lock':
        return { by: 'Locksmith' };
      case 'block':
        return { by: 'Escort' };
      case 'shoot':
        return { by: 'Vigilante' };
      case 'alert':
        return { by: 'Veteran' };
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
  actions: Action[],
  stopped: ReadonlySet<PlayerId>,
): { killer: Player; target: PlayerId; orderedBy: Player } | null {
  const killer = mafiaKiller(state);
  if (!killer || stopped.has(killer.id)) return null;
  const kills = actions.filter((a) => a.ability === 'kill' && !stopped.has(a.player.id));
  const order = kills.find((a) => a.player.role === 'Godfather') ?? kills.find((a) => a.player === killer);
  return order ? { killer, target: order.target, orderedBy: order.player } : null;
}
