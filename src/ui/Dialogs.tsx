import { useState } from 'react';
import { ROLES } from '../engine/index.ts';
import type { PlayerView, Winner } from '../engine/index.ts';
import { describeEvent, listNames } from '../text/describe.ts';
import { Dialog } from './Dialog.tsx';
import { Portrait } from './Portrait.tsx';
import { ME } from './session.ts';
import type { Session } from './session.ts';
import { GOAL, HEADLINE, HOW_TO_PLAY } from './words.ts';

export function RoleCard({ view, names, action, onClose }: { view: PlayerView; names: readonly string[]; action: string; onClose(): void }) {
  const { side } = ROLES[view.myRole];
  const team = view.players.filter((p) => p.id !== ME && p.role && ROLES[p.role].side === 'mafia' && side === 'mafia');
  return (
    <Dialog label="Your role" className={`role-card is-${side}`} onClose={onClose}>
      <p className="label">You are the</p>
      <h1>{view.myRole}</h1>
      <Portrait name={names[ME]!} size={120} />
      <p>{HOW_TO_PLAY[view.myRole]}</p>
      <p><b>{GOAL[side]}</b></p>
      {team.length > 0 && <p>Your partners are {listNames(team.map((p) => p.id), names.map((n, i) => `${n} (${view.players[i]!.role})`))}.</p>}
      <button type="button" className="primary" onClick={onClose}>{action}</button>
    </Dialog>
  );
}

export function Help({ onClose }: { onClose(): void }) {
  return (
    <Dialog label="How to play" onClose={onClose}>
      <h1>How to play</h1>
      <p>Ten neighbors, each with a secret role. Six are the town. Three are the Mafia, who know each other. One is the Jester.</p>
      <h3>At night</h3>
      <p>Most roles visit one house. The Mafia kill. What you learn is yours alone until you share it.</p>
      <h3>By day</h3>
      <p>Everyone speaks twice, then votes. If more than half agree, that player stands trial, and the town decides if they die. The dead reveal their role and their will.</p>
      <h3>Winning</h3>
      <ul>
        <li><b>Town:</b> every Mafia member is dead.</li>
        <li><b>Mafia:</b> they equal or outnumber everyone else.</li>
        <li><b>Jester:</b> the town executes them. This ends the game.</li>
      </ul>
      <h3>Catching liars</h3>
      <p>There is exactly one of each role. If two people claim the same one, somebody is lying. The Notebook keeps track. You can lie too, and the others will check your story.</p>
      <button type="button" className="primary" onClick={onClose}>Got it</button>
    </Dialog>
  );
}

function iWon(session: Session, winner: Winner): boolean {
  const { side } = ROLES[session.state.players[ME]!.role];
  return winner === (side === 'neutral' ? 'jester' : side);
}

export function Ending({ session, winner, names, onClose, onNewGame }: {
  session: Session;
  winner: Winner;
  names: readonly string[];
  onClose(): void;
  onNewGame(): void;
}) {
  const [thoughts, setThoughts] = useState(false);
  return (
    <Dialog label="How it ended" className="ending" onClose={onClose}>
      <p className="outcome">{winner === 'draw' ? 'A draw.' : iWon(session, winner) ? 'You won.' : 'You lost.'}</p>
      <h1>{HEADLINE[winner]}</h1>
      <ul className="cast">
        {session.state.players.map((p) => (
          <li key={p.id} className={p.alive ? '' : 'dead'}>
            <Portrait name={p.name} size={52} />
            <b>{p.id === ME ? 'You' : p.name}</b>
            <span className={ROLES[p.role].side}>{p.role}</span>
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
        Show what the town was thinking
      </label>
      <div className="truth-log">
        {session.state.log.map(({ to, event }, i) => {
          const notes = thoughts ? (session.thoughts.get(i) ?? []) : [];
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
