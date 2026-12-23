import { useState } from 'react';
import { SIDE_NAME } from './words.ts';
import { ALL_ROLES, CLASSIC_ROLES, MAX_PLAYERS, MIN_PLAYERS, ROLES } from '../engine/index.ts';
import type { Role } from '../engine/index.ts';
import { Help } from './Dialogs.tsx';
import { findSetup } from './session.ts';
import type { Setup } from './session.ts';

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]!;

const COUNT = ['Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen'];
const SIZES = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);

export function Start({ name: savedName, players: savedPlayers, canResume, onStart, onResume }: {
  name: string;
  players: number | null;
  canResume: boolean;
  onStart(setup: Setup): void;
  onResume(): void;
}) {
  const [name, setName] = useState(savedName);
  const [role, setRole] = useState<Role | ''>('');
  const [players, setPlayers] = useState(savedPlayers);
  const choices = players === null ? CLASSIC_ROLES : ALL_ROLES;
  const [peacefulStart, setPeacefulStart] = useState(true);
  const [help, setHelp] = useState(false);

  return (
    <main className="start">
      <Skyline />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const chosen = name.trim() || 'Sam';
          onStart(findSetup({ name: chosen, players, wanted: role || null, peacefulStart }, randomSeed));
        }}
      >
        <h1>Murder Mystery</h1>
        <p className="lead">{COUNT[(players ?? 10) - MIN_PLAYERS]} neighbors. A few are killers. One of them may be you.</p>
        {canResume && <button type="button" className="primary wide" onClick={onResume}>Continue your game</button>}
        <label className="field">
          Your name
          <input value={name} maxLength={12} placeholder="Sam" autoComplete="given-name" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          The street
          <select
            value={players ?? 'classic'}
            onChange={(e) => {
              const next = e.target.value === 'classic' ? null : Number(e.target.value);
              setPlayers(next);
              if (next === null && role && !CLASSIC_ROLES.includes(role)) setRole('');
            }}
          >
            {SIZES.map((n) => <option key={n} value={n}>{n} players, roles drawn at random</option>)}
            <option value="classic">10 players, the classic roles</option>
          </select>
        </label>
        <label className="field">
          Your role
          <select value={role} onChange={(e) => setRole(e.target.value as Role | '')}>
            <option value="">Surprise me</option>
            {(['town', 'mafia', 'neutral'] as const).map((side) => (
              <optgroup key={side} label={SIDE_NAME[side]}>
                {choices.filter((r) => ROLES[r].side === side).map((r) => <option key={r} value={r}>{r}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="switch">
          <input type="checkbox" checked={peacefulStart} onChange={(e) => setPeacefulStart(e.target.checked)} />
          No killing on the first night
        </label>
        <div className="row">
          <button type="submit" className={canResume ? '' : 'primary'}>{canResume ? 'Start a new game' : 'Start'}</button>
          <button type="button" onClick={() => setHelp(true)}>How to play</button>
        </div>
      </form>
      {help && <Help onClose={() => setHelp(false)} />}
    </main>
  );
}

function Skyline() {
  return (
    <svg className="skyline" viewBox="0 0 1200 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <circle className="moon" cx="905" cy="92" r="62" />
      <path className="far" d="M0 300V170l60-50 60 50v-30h40v-40l20-30 20 30v40h50l50-45 50 45v20h60v-50h20v-12h50v12h20v50l70-60 70 60v-25h50v-60l25-55 25 55v60h60l60-50 60 50v15h70v-40h80v40l75-60 75 60v130z" />
      <path className="near" d="M0 300v-70l70-60 70 60v-20h20v-15h20v-15h60v15h20v15h20v25l80-65 80 65v-30l20-35h80l20 35v30l75-60 75 60v-15h20v-15h60v15h20v15l90-70 90 70v-20l20-35h80l20 35v20l60-50 45 38v82z" />
      <g className="lights">
        {[62, 215, 352, 505, 628, 752, 906, 1048].map((x, i) => <path key={x} d={`M${x} ${262 + (i % 3) * 6}v-14a7 7 0 0 1 14 0v14z`} />)}
      </g>
    </svg>
  );
}
