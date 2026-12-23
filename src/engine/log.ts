import type { GameEvent, GameState, PlayerId } from './types.ts';

/**
 * Appends to the log. Events are copied and frozen, so views can share them
 * without a bot being able to change history.
 */
export function emit(state: GameState, to: 'all' | PlayerId[], event: GameEvent): void {
  state.log.push({ to, event: deepFreeze(structuredClone(event)) });
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
