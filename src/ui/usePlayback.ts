import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Decision, GameEvent, Response } from '../engine/index.ts';
import type { Session } from './session.ts';
import type { Speed } from './storage.ts';

const PACE: Record<Speed, number> = { slow: 1.6, normal: 1, fast: 0.35 };

/** How long an event stays the newest thing on screen, in milliseconds. */
function readingTime(e: GameEvent | undefined): number {
  switch (e?.type) {
    case 'said':
      return e.statement.type === 'report' ? 1900 : e.statement.type === 'react' || e.statement.type === 'ask' ? 1100 : 1400;
    case 'nominated':
      return 450;
    case 'death':
      return e.will.length > 1 ? 3200 : 2200;
    case 'verdict':
      return 2200;
    case 'result':
    case 'wasBlocked':
    case 'wasSaved':
    case 'trial':
    case 'ill':
    case 'silenced':
    case 'revealed':
    case 'goalMet':
      return 1500;
    case 'nightStart':
      return 1600;
    case 'dayStart':
    case 'voteStart':
      return 900;
    default:
      return 0;
  }
}

export interface Playback {
  /** Events shown so far. */
  events: readonly GameEvent[];
  /** The choice in front of the player, once everything before it has been shown. */
  decision: Decision | null;
  finished: boolean;
  respond(response: Response): void;
  /** Jumps to the player's next decision, or to the end. */
  skip(): void;
}

/** Steps the game forward one bot at a time, revealing what happens at a readable pace. */
export function usePlayback(session: Session, speed: Speed, paused: boolean, onChange: () => void): Playback {
  const [version, setVersion] = useState(0);
  const [shown, setShown] = useState(() => session.view().events.length);
  const [waiting, setWaiting] = useState(false);
  const all = useMemo(() => session.view().events, [session, version]);
  const caughtUp = shown >= all.length;

  const changed = useCallback(() => {
    setWaiting(false);
    setVersion((v) => v + 1);
    onChange();
  }, [onChange]);

  useEffect(() => {
    if (paused || waiting) return;
    if (!caughtUp) {
      const timer = setTimeout(() => setShown((n) => n + 1), readingTime(all[shown - 1]) * PACE[speed]);
      return () => clearTimeout(timer);
    }
    if (session.over) return;
    const timer = setTimeout(() => (session.advance() ? changed() : setWaiting(true)), 0);
    return () => clearTimeout(timer);
  }, [all, shown, caughtUp, waiting, paused, speed, session, changed]);

  const events = useMemo(() => all.slice(0, shown), [all, shown]);
  return {
    events,
    decision: waiting && caughtUp ? session.myDecision() : null,
    finished: session.over && caughtUp,
    respond(response) {
      session.respond(response);
      changed();
    },
    skip() {
      while (session.advance());
      setShown(session.view().events.length);
      changed();
    },
  };
}
