import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { GameEvent, PlayerId, Statement } from '../engine/index.ts';
import { describeStatement, listNames } from '../text/describe.ts';
import { Portrait } from './Portrait.tsx';
import { ME } from './session.ts';
import { CAUSE } from './words.ts';

type Said = Extract<GameEvent, { type: 'said' }>;
type Vote = Extract<GameEvent, { type: 'nominated' }>;
type Block = { key: number } & ({ said: Said[] } | { votes: Vote[] } | { event: GameEvent });

/** Joins neighbouring lines by one speaker, and neighbouring votes, into single blocks. */
function group(events: readonly GameEvent[]): Block[] {
  const blocks: Block[] = [];
  events.forEach((e, key) => {
    const last = blocks.at(-1);
    if (e.type === 'said') {
      if (last && 'said' in last && last.said[0]!.player === e.player) last.said.push(e);
      else blocks.push({ key, said: [e] });
    } else if (e.type === 'nominated') {
      if (last && 'votes' in last) last.votes.push(e);
      else blocks.push({ key, votes: [e] });
    } else blocks.push({ key, event: e });
  });
  return blocks;
}

function isAboutMe(s: Statement): boolean {
  return 'target' in s && s.target === ME;
}

export function Talk({ events, names }: { events: readonly GameEvent[]; names: readonly string[] }) {
  const box = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useEffect(() => {
    if (following.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [events]);
  // The panel shrinks when the player has a choice to make. Keep the newest line in sight.
  useEffect(() => {
    const el = box.current!;
    const observer = new ResizeObserver(() => {
      if (following.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      className="talk"
      ref={box}
      role="log"
      aria-label="What has happened"
      tabIndex={0}
      onScroll={(e) => {
        const el = e.currentTarget;
        following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
      }}
    >
      {group(events).map((b) => {
        if ('said' in b) return <Speech key={b.key} lines={b.said} names={names} />;
        if ('votes' in b) return <Votes key={b.key} votes={b.votes} names={names} />;
        return <Notice key={b.key} event={b.event} names={names} />;
      })}
    </div>
  );
}

function Speech({ lines, names }: { lines: Said[]; names: readonly string[] }) {
  const { player, during } = lines[0]!;
  return (
    <div className={`speech ${player === ME ? 'mine' : ''}`}>
      <span className="face"><Portrait name={names[player]!} size={36} /></span>
      <div>
        <div className="who">{player === ME ? 'You' : names[player]}{during === 'defense' && ', on trial'}</div>
        {lines.map((l, i) => (
          <p key={i} className={isAboutMe(l.statement) && player !== ME ? 'line to-me' : 'line'}>
            {describeStatement(l.statement, names, player)}
          </p>
        ))}
      </div>
    </div>
  );
}

function Votes({ votes, names }: { votes: Vote[]; names: readonly string[] }) {
  const name = (id: PlayerId) => (id === ME ? 'You' : names[id]);
  return (
    <ul className="vote-list">
      {votes.map((v, i) => (
        <li key={i} className={v.target === null ? 'pass' : v.target === ME ? 'to-me' : ''}>
          {v.target === null ? `${name(v.player)}: no vote` : <>{name(v.player)} → <b>{name(v.target)}</b></>}
        </li>
      ))}
    </ul>
  );
}

function Notice({ event: e, names }: { event: GameEvent; names: readonly string[] }): ReactNode {
  const name = (id: PlayerId) => (id === ME ? 'You' : names[id]!);
  const was = (id: PlayerId) => (id === ME ? 'were' : 'was');
  switch (e.type) {
    case 'nightStart':
      return <h3 className="turn">Night {e.night}</h3>;
    case 'dayStart':
      return <h3 className="turn">Day {e.day}</h3>;
    case 'voteStart':
      return <p className="aside">{e.pass === 1 ? 'The town votes on who to put on trial.' : 'No majority, so the vote goes around once more.'}</p>;
    case 'result':
      return <Secret>{describeStatement({ ...e, type: 'report' }, names, ME)}</Secret>;
    case 'wasBlocked':
      return <Secret>Someone kept you busy on night {e.night}, so you got nothing done.</Secret>;
    case 'wasSaved':
      return <Secret>You were attacked on night {e.night}, but a Doctor saved you.</Secret>;
    case 'mafiaAction':
      return <Secret>{name(e.player)} {e.ability === 'kill' ? 'attacked' : 'framed'} {name(e.target)} on night {e.night}.</Secret>;
    case 'mafiaTeam':
      return <Secret>Your team: {listNames(e.members.filter((m) => m.player !== ME).map((m) => m.player), names)}.</Secret>;
    case 'death':
      return (
        <article className="obituary">
          <h4>{name(e.player)} {was(e.player)} {e.causes.map((c) => CAUSE[c]).join(' and ')}</h4>
          <p>Role: <b>{e.role}</b></p>
          {e.will.length === 0 ? <p>They left no will.</p> : (
            <blockquote>
              <span className="label">Last will</span>
              {e.will.map((s, i) => <p key={i}>{describeStatement(s, names, e.player)}</p>)}
            </blockquote>
          )}
        </article>
      );
    case 'trial':
      return <p className="aside strong">{name(e.accused)} {e.accused === ME ? 'go' : 'goes'} on trial with {e.votes} votes.</p>;
    case 'verdict': {
      const by = (v: string) => listNames(e.ballots.filter((b) => b.verdict === v).map((b) => b.player), names.with(ME, 'you'));
      return (
        <article className="verdict">
          <h4>{name(e.accused)}: {e.guilty ? 'guilty' : 'not guilty'}</h4>
          <dl>
            <dt>Guilty</dt><dd>{by('guilty')}</dd>
            <dt>Innocent</dt><dd>{by('innocent')}</dd>
            <dt>Abstained</dt><dd>{by('abstain')}</dd>
          </dl>
        </article>
      );
    }
    default:
      return null;
  }
}

function Secret({ children }: { children: ReactNode }) {
  return <p className="secret"><span className="label">Only you know</span>{children}</p>;
}
