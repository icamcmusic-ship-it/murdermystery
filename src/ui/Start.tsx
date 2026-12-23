import { useState } from 'react';
import { ALL_ROLES } from '../engine/index.ts';
import type { Role } from '../engine/index.ts';
import { Help } from './Dialogs.tsx';
import { findSeed } from './session.ts';
import type { Setup } from './session.ts';

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]!;

export function Start({ name: savedName, canResume, onStart, onResume }: {
  name: string;
  canResume: boolean;
  onStart(setup: Setup): void;
  onResume(): void;
}) {
  const [name, setName] = useState(savedName);
  const [role, setRole] = useState<Role | ''>('');
  const [peacefulStart, setPeacefulStart] = useState(true);
  const [help, setHelp] = useState(false);

  return (
    <main className="start">
      <Skyline />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const chosen = name.trim() || 'Sam';
          onStart({ seed: findSeed(role || null, chosen, randomSeed), name: chosen, peacefulStart });
        }}
      >
        <h1>Murder Mystery</h1>
        <p className="lead">Ten neighbors. Three killers. One of them may be you.</p>
        {canResume && <button type="button" className="primary wide" onClick={onResume}>Continue your game</button>}
        <label className="field">
          Your name
          <input value={name} maxLength={12} placeholder="Sam" autoComplete="given-name" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          Your role
          <select value={role} onChange={(e) => setRole(e.target.value as Role | '')}>
            <option value="">Surprise me</option>
            {ALL_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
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
