import type { Decision, PlayerId, PlayerView, Response } from '../engine/index.ts';
import { ROLES, votesNeededFor } from '../engine/index.ts';
import { listNames } from '../text/describe.ts';
import { Composer } from './Composer.tsx';
import { ME } from './session.ts';
import type { Session } from './session.ts';
import type { TableState } from './table.ts';
import { NIGHT, momentHint } from './words.ts';
import { votesFor } from './table.ts';

interface Props {
  session: Session;
  view: PlayerView;
  table: TableState;
  names: readonly string[];
  decision: Decision | null;
  finished: boolean;
  selected: PlayerId | null;
  onRespond(r: Response): void;
  onSkip(): void;
  onShowEnding(): void;
}

/** The one place where the player acts. Shows whatever the game is asking for right now. */
export function Dock(props: Props) {
  const { decision, finished, table, names, selected, onRespond, onSkip, session, view } = props;
  if (finished) {
    return (
      <div className="dock">
        <h2>The case is closed</h2>
        <div className="row"><button type="button" className="primary" onClick={props.onShowEnding}>See what really happened</button></div>
      </div>
    );
  }
  if (!decision) {
    const dead = !table.players[ME]!.alive;
    return (
      <div className="dock idle">
        <p>{dead ? 'You are dead, but you can watch how it ends.' : `${momentHint(table, names)}…`}</p>
        <button type="button" onClick={onSkip}>{dead ? 'Skip to the end' : 'Skip to my turn'}</button>
      </div>
    );
  }

  const name = (id: PlayerId) => (id === ME ? 'yourself' : names[id]!);
  switch (decision.kind) {
    case 'night': {
      const { prompt, verb } = NIGHT[decision.ability];
      // Some abilities have only one possible target, so there is nothing to choose.
      const only = decision.targets.length === 1 && ['alert', 'vest', 'ward'].includes(decision.ability) ? decision.targets[0]! : null;
      const canBurn = decision.ability === 'douse' && decision.targets.includes(ME);
      const chosen = selected !== null && decision.targets.includes(selected) && !(canBurn && selected === ME) ? selected : null;
      const target = only ?? chosen;
      const overruled = view.myRole === 'Mafioso' && view.players.some((p) => p.alive && p.role === 'Godfather');
      return (
        <div className="dock">
          <h2>{prompt}</h2>
          {overruled && <p className="muted">If the Godfather names someone else, you follow the order.</p>}
          {view.charges !== null && ROLES[view.myRole].ability === decision.ability && (
            <p className="muted">{decision.ability === 'shoot' ? 'Bullets' : 'Uses'} left: {view.charges}</p>
          )}
          {view.doused.length > 0 && <p className="muted">Soaked in oil: {listNames(view.doused, names)}.</p>}
          {decision.ability === 'protect' && !view.selfHeal && <p className="muted">You have already used your chance to protect yourself.</p>}
          <div className="row">
            <button type="button" className="primary" disabled={target === null} onClick={() => onRespond({ kind: 'night', target })}>
              {target === null ? 'Choose a house' : target === ME && only !== null ? verb : `${verb} ${name(target)}`}
            </button>
            {canBurn && <button type="button" className="danger" onClick={() => onRespond({ kind: 'night', target: ME })}>Light the match</button>}
            <button type="button" onClick={() => onRespond({ kind: 'night', target: null })}>{only !== null ? 'Not tonight' : 'Stay home'}</button>
          </div>
        </div>
      );
    }
    case 'nominate': {
      const target = selected !== null && decision.candidates.includes(selected) ? selected : null;
      const lead = tally(table)[0];
      return (
        <div className="dock">
          <h2>Who should stand trial?</h2>
          <p className="muted">
            {votesNeededFor(table.players.filter((p) => p.alive).length)} votes needed.{' '}
            {lead ? `${lead.id === ME ? 'You lead' : `${names[lead.id]} leads`} with ${lead.votes}.` : 'No votes yet.'}
          </p>
          <div className="row">
            <button type="button" className="primary" disabled={target === null} onClick={() => onRespond({ kind: 'nominate', target })}>
              {target === null ? 'Choose a house' : `Vote for ${name(target)}`}
            </button>
            <button type="button" onClick={() => onRespond({ kind: 'nominate', target: null })}>Don't vote</button>
          </div>
        </div>
      );
    }
    case 'judge':
      return (
        <div className="dock">
          <h2>Should {names[decision.accused]} die?</h2>
          <div className="row">
            <button type="button" className="danger" onClick={() => onRespond({ kind: 'judge', verdict: 'guilty' })}>Guilty</button>
            <button type="button" className="mercy" onClick={() => onRespond({ kind: 'judge', verdict: 'innocent' })}>Innocent</button>
            <button type="button" onClick={() => onRespond({ kind: 'judge', verdict: 'abstain' })}>Abstain</button>
          </div>
        </div>
      );
    case 'speak':
    case 'defend': {
      const { kind } = decision;
      return (
        <div className="dock">
          <Composer
            key={view.events.length}
            state={session.state}
            view={view}
            names={names}
            selected={selected}
            max={decision.maxStatements}
            prompt={kind === 'defend' ? 'You are on trial. Make your case.' : 'You have the floor'}
            quiet={kind === 'defend' ? 'Say nothing' : 'Stay quiet'}
            onSay={(statements) => onRespond({ kind, statements })}
          />
        </div>
      );
    }
  }
}

function tally(table: TableState): { id: PlayerId; votes: number }[] {
  return table.players.map((_, id) => ({ id, votes: votesFor(table, id) })).filter((x) => x.votes > 0).sort((a, b) => b.votes - a.votes);
}
