import type { PlayerId, Statement } from '../engine/index.ts';
import type { SavedGame } from './session.ts';

export type Mark = 'trust' | 'suspect';
export type Speed = 'slow' | 'normal' | 'fast';

/** The player's private paperwork. None of it affects the game, except the will. */
export interface Papers {
  marks: Record<PlayerId, Mark>;
  notes: string;
  /** Whether my real role and results go into my will by themselves. */
  honestWill: boolean;
  extraWill: Statement[];
}

export interface SaveFile {
  game: SavedGame;
  papers: Papers;
}

const SAVE = 'murdermystery.save';
const PREFS = 'murdermystery.prefs';

export interface Prefs {
  name: string;
  speed: Speed;
  /** Seats, or null for the classic ten. */
  players: number | null;
}

// Storage can be missing or full (private browsing, for one). The game must still run.
function read<T>(key: string): T | null {
  try {
    const text = localStorage.getItem(key);
    return text === null ? null : (JSON.parse(text) as T);
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Playing on without saving beats stopping the game.
  }
}

/** Null if there is no saved game, or it was saved under older rules and can't be continued. */
export function loadSave(): SaveFile | null {
  const file = read<SaveFile>(SAVE);
  return file?.game?.version === 2 ? file : null;
}
export const storeSave = (file: SaveFile | null) => write(SAVE, file);
export const loadPrefs = (): Prefs => ({ name: '', speed: 'normal', players: 12, ...read<Partial<Prefs>>(PREFS) });
export const storePrefs = (prefs: Prefs) => write(PREFS, prefs);
