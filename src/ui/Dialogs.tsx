import { useState } from 'react';
import { ALL_ROLES, ROLES, victors } from '../engine/index.ts';
import type { PlayerView, Role, Side, Winner } from '../engine/index.ts';
import { describeEvent, listNames } from '../text/describe.ts';
import { Dialog } from './Dialog.tsx';
import { Portrait } from './Portrait.tsx';
import { ME } from './session.ts';
import type { Session } from './session.ts';
import { HEADLINE, SIDE_NAME, goalOf } from './words.ts';

export function RoleCard({ view, names, action, onClose }: { view: PlayerView; names: readonly string[]; action: string; onClose(): void }) {
  const { side } = ROLES[view.myRole];
  const team = view.players.filter((p) => p.id !== ME && p.role && ROLES[p.role].side === 'mafia' && side === 'mafia');
  return (
    <Dialog label="Your role" className={`role-card is-${side}`} onClose={onClose}>
      <p className="label">You are the</p>
      <h1>{view.myRole}</h1>
      <Portrait name={names[ME]!} size={120} />
      <p>{ROLES[view.myRole].summary}</p>
      <p><b>{goalOf(view.myRole)}</b></p>
      {view.mark !== null && <p>{view.myRole === 'Guardian' ? 'You look after' : 'Your target is'} <b>{names[view.mark]}</b>.</p>}
      {team.length > 0 && <p>Your partners are {listNames(team.map((p) => p.id), names.map((n, i) => `${n} (${view.players[i]!.role})`))}.</p>}
      {view.spares.length > 0 && <p>You also know that nobody here is the {view.spares.join(' or the ')}. Those are safe to claim.</p>}
      <button type="button" className="primary" onClick={onClose}>{action}</button>
    </Dialog>
  );
}

export function Help({ onClose }: { onClose(): void }) {
  return (
    <Dialog label="How to play" onClose={onClose}>
      <h1>How to play</h1>
      <p>Everyone has a secret role. Most are the town. A few are the Mafia, who know each other. One or two answer to nobody.</p>
      <h3>At night</h3>
      <p>Most roles visit one house. The Mafia kill. What you learn is yours alone until you share it.</p>
      <h3>By day</h3>
      <p>Everyone speaks twice, then votes. If more than half agree, that player stands trial, and the town decides if they die. The dead reveal their role and their will.</p>
      <h3>Winning</h3>
      <ul>
        <li><b>Town:</b> the Mafia and any lone killer are dead.</li>
        <li><b>Mafia:</b> they equal or outnumber everyone else, and no lone killer is left.</li>
        <li><b>Everyone else</b> has their own goal. It is on their role card.</li>
      </ul>
      <h3>Catching liars</h3>
      <p>No two people share a role. If two claim the same one, somebody is lying. But some town roles on the list are only rumors, and the Mafia know which, so an unchallenged claim proves nothing. You can lie too, and the others will check your story.</p>
      <h3>All the roles</h3>
      <RoleGuide />
      <button type="button" className="primary" onClick={onClose}>Got it</button>
    </Dialog>
  );
}

function RoleGuide() {
  return (['town', 'mafia', 'neutral'] as Side[]).map((side) => {
    const roles = ALL_ROLES.filter((r: Role) => ROLES[r].side === side);
    return (
      <details key={side} className="guide">
        <summary className={side}>{SIDE_NAME[side]} ({roles.length})</summary>
        <dl>{roles.map((r) => <div key={r}><dt className={side}>{r}</dt><dd>{ROLES[r].summary}</dd></div>)}</dl>
      </details>
    );
  });
}

export function Ending({ session, winner, names, onClose, onNewGame }: {
  session: Session;
  winner: Winner;
  names: readonly string[];
  onClose(): void;
  onNewGame(): void;
}) {
  const [thoughts, setThoughts] = useState(false);
  const happy = victors(session.state);
  const won = happy.includes(ME);
  return (
    <Dialog label="How it ended" className="ending" onClose={onClose}>
      <p className="outcome">{won ? 'You won.' : winner === 'draw' ? 'A draw.' : 'You lost.'}</p>
      <h1>{HEADLINE[winner]}</h1>
      <ul className="cast">
        {session.state.players.map((p) => (
          <li key={p.id} className={p.alive ? '' : 'dead'}>
            <Portrait name={p.name} size={52} />
            <b>{p.id === ME ? 'You' : p.name}</b>
            <span className={ROLES[p.role].side}>{p.role}</span>
            {happy.includes(p.id) && <span className="won">won</span>}
          </li>
        ))}
      </ul>
      <div className="row">
        <button type="button" className="primary" onClick={onNewGame}>Play again</button>
        <button type="button" onClick={onClose}>Back to the street</button>
      </div>
      <h3>What really happened</h3>
      <label className="switch">
        <input type="checkbox" checked={thoughts} onChange={(e) => setThoughts(e.target.checked)} />
        Show what everyone was thinking
      </label>
      <div className="truth-log">
        {session.state.log.map(({ to, event }, i) => {
          const notes = thoughts ? (session.musings.get(i) ?? []) : [];
          // The replay already lists what people did; being told about it adds nothing.
          const skip = ['gameStart', 'yourRole', 'mafiaTeam', 'mafiaAction', 'gameOver'].includes(event.type);
          return (
            <div key={i}>
              {notes.map((t, k) => <p key={k} className="thought">{names[t.player]} thinks: {t.why}</p>)}
              {!skip && describeEvent(event, names).map((line, k) =>
                event.type === 'nightStart' || event.type === 'dayStart'
                  ? <h4 key={k}>{line}</h4>
                  : <p key={k} className={to === 'all' ? '' : 'hidden-truth'}>{line}</p>)}
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}
