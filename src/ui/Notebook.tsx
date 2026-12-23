import { ROLES } from '../engine/index.ts';
import type { GameEvent, GameState, PlayerId, PlayerView, Statement } from '../engine/index.ts';
import { describeStatement, listNames } from '../text/describe.ts';
import { Builder, Lines, trueReports } from './Composer.tsx';
import { ME } from './session.ts';
import type { Mark, Papers } from './storage.ts';
import type { TableState } from './table.ts';

/** Everything on record about one player, shown when their house is selected. */
export function Dossier({ id, table, names, mark, onMark, onClose }: {
  id: PlayerId;
  table: TableState;
  names: readonly string[];
  mark: Mark | undefined;
  onMark(mark: Mark | undefined): void;
  onClose(): void;
}) {
  const p = table.players[id]!;
  const facts: string[] = [];
  if (p.ill) facts.push('Poisoned.');
  if (p.silenced) facts.push('Lost their voice today.');
  if (!p.alive) facts.push(`Dead. Role: ${p.role}.`);
  else if (p.role) facts.push(`Role: ${p.role}.`);
  if (p.claims.length > 0) facts.push(`Claims to be the ${p.claims.join(', then the ')}.`);
  else if (p.alive && id !== ME) facts.push('Has not claimed a role.');
  if (p.accusedBy.size > 0) facts.push(`Accused by ${listNames([...p.accusedBy], names.with(ME, 'you'))}.`);
  return (
    <section className="dossier" aria-label={`Notes on ${names[id]}`}>
      <div className="dossier-head">
        <h2>{id === ME ? 'You' : names[id]}</h2>
        {id !== ME && p.alive && (['trust', 'suspect'] as const).map((m) => (
          <button key={m} type="button" className={`chip ${m}`} aria-pressed={mark === m} onClick={() => onMark(mark === m ? undefined : m)}>
            {m === 'trust' ? '✓ Trust' : '! Suspect'}
          </button>
        ))}
        <button type="button" className="ghost" aria-label="Close notes" onClick={onClose}>×</button>
      </div>
      <p>{facts.join(' ')}</p>
      {p.reports.length > 0 && (
        <ul>{p.reports.map((r, i) => <li key={i}>{describeStatement({ type: 'report', ...r }, names, id)}</li>)}</ul>
      )}
    </section>
  );
}

export function Notebook({ events, table, view, names, papers, onPapers }: {
  events: readonly GameEvent[];
  table: TableState;
  view: PlayerView;
  names: readonly string[];
  papers: Papers;
  onPapers(p: Papers): void;
}) {
  const trials = events.filter((e) => e.type === 'verdict');
  const shownNames = names.with(ME, 'you');
  return (
    <div className="notebook">
      <h3>Roles in play</h3>
      {view.spareCount > 0 && (
        <p className="muted">
          {view.spares.length > 0
            ? `Nobody is the ${view.spares.join(' or the ')}. Only the Mafia know that.`
            : `${view.spareCount} of these town roles are only rumors: nobody has them.`}
        </p>
      )}
      <table>
        <tbody>
          {view.roleList.map((role, i) => {
            const holder = table.players.findIndex((p) => p.role === role);
            const claimants = table.players.flatMap((p, id) => (p.claims.includes(role) && id !== holder ? [id] : []));
            const gone = holder >= 0 && !table.players[holder]!.alive;
            return (
              <tr key={i} className={gone ? 'gone' : ''}>
                <th scope="row" className={ROLES[role].side}><details><summary>{role}</summary><p>{ROLES[role].summary}</p></details></th>
                <td>
                  {holder >= 0 && <span>{gone ? 'was ' : ''}{shownNames[holder]}{claimants.length > 0 ? '; ' : ''}</span>}
                  {claimants.length > 0 && <span className={claimants.length > 1 || holder >= 0 ? 'contested' : ''}>claimed by {listNames(claimants, shownNames)}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h3>Trials</h3>
      {trials.length === 0 ? <p className="muted">Nobody has been tried yet.</p> : (
        <ul className="trials">
          {trials.map((e, i) => (
            <li key={i}>
              <b>Day {e.day}: {names[e.accused]}, {e.guilty ? 'guilty' : 'not guilty'}.</b>{' '}
              For: {listNames(e.ballots.filter((b) => b.verdict === 'guilty').map((b) => b.player), shownNames)}.{' '}
              Against: {listNames(e.ballots.filter((b) => b.verdict === 'innocent').map((b) => b.player), shownNames)}.
            </li>
          ))}
        </ul>
      )}
      <h3><label htmlFor="notes">Your notes</label></h3>
      <textarea id="notes" rows={5} value={papers.notes} placeholder="Only you can read these" onChange={(e) => onPapers({ ...papers, notes: e.target.value })} />
    </div>
  );
}

/** What the player's will says, given their paperwork. */
export function willFrom(view: PlayerView, papers: Papers, max: number): Statement[] {
  const honest: Statement[] = papers.honestWill ? [{ type: 'claim', role: view.myRole }, ...trueReports(view)] : [];
  return [...honest, ...papers.extraWill].slice(0, max);
}

export function WillEditor({ state, view, names, papers, onPapers }: {
  state: GameState;
  view: PlayerView;
  names: readonly string[];
  papers: Papers;
  onPapers(p: Papers): void;
}) {
  const alive = view.players[ME]!.alive;
  return (
    <div className="will">
      <p className="muted">If you die, everyone reads this.</p>
      {alive && (
        <label className="switch">
          <input type="checkbox" checked={papers.honestWill} onChange={(e) => onPapers({ ...papers, honestWill: e.target.checked })} />
          Write down my real role and results for me
        </label>
      )}
      <blockquote>
        <span className="label">Last will</span>
        {view.will.length === 0 ? <p className="muted">Blank</p> : view.will.map((s, i) => <p key={i}>{describeStatement(s, names, ME)}</p>)}
      </blockquote>
      {alive && (
        <>
          <h3>Add your own lines</h3>
          {papers.extraWill.length > 0 && (
            <Lines lines={papers.extraWill} names={names} onRemove={(i) => onPapers({ ...papers, extraWill: papers.extraWill.filter((_, k) => k !== i) })} />
          )}
          <Builder forWill state={state} view={view} names={names} selected={null} onAdd={(s) => onPapers({ ...papers, extraWill: [...papers.extraWill, s] })} />
        </>
      )}
    </div>
  );
}
