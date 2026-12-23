import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { rolesWithClue } from '../engine/index.ts';
import type { GameEvent, PlayerId, Role, Statement } from '../engine/index.ts';
import { CAUSE, describeMafiaAction, describeStatement, listNames } from '../text/describe.ts';
import { sayInVoice } from '../text/voice.ts';
import { Portrait } from './Portrait.tsx';
import { ME } from './session.ts';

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
  return ('target' in s && s.target === ME) || (s.type === 'link' && s.other === ME);
}

/** Explains an Investigator's clue in terms of the roles in this game. */
function clueNote(s: Statement | Extract<GameEvent, { type: 'result' }>, roleList: readonly Role[]): string {
  return 'finding' in s && s.finding.by === 'Investigator' ? ` (${rolesWithClue(s.finding.clue, roleList).join(', ')})` : '';
}

export function Talk({ events, names, roleList }: { events: readonly GameEvent[]; names: readonly string[]; roleList: readonly Role[] }) {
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
        if ('said' in b) return <Speech key={b.key} salt={b.key} lines={b.said} names={names} roleList={roleList} />;
        if ('votes' in b) return <Votes key={b.key} votes={b.votes} names={names} />;
        return <Notice key={b.key} event={b.event} names={names} roleList={roleList} />;
      })}
    </div>
  );
}

function Speech({ lines, names, salt, roleList }: { lines: Said[]; names: readonly string[]; salt: number; roleList: readonly Role[] }) {
  const { player, during } = lines[0]!;
  return (
    <div className={`speech ${player === ME ? 'mine' : ''}`}>
      <span className="face"><Portrait name={names[player]!} size={36} /></span>
      <div>
        <div className="who">{player === ME ? 'You' : names[player]}{during === 'defense' && ', on trial'}</div>
        {lines.map((l, i) => (
          <p key={i} className={isAboutMe(l.statement) && player !== ME ? 'line to-me' : 'line'}>
            {player === ME ? describeStatement(l.statement, names, player) : sayInVoice(l.statement, names, player, salt + i)}
            {clueNote(l.statement, roleList)}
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
          {v.target === null ? `${name(v.player)}: no vote` : <>{name(v.player)} → <b>{name(v.target)}</b>{v.weight > 1 && ` ×${v.weight}`}</>}
        </li>
      ))}
    </ul>
  );
}

function Notice({ event: e, names, roleList }: { event: GameEvent; names: readonly string[]; roleList: readonly Role[] }): ReactNode {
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
      return <Secret>{describeStatement({ ...e, type: 'report' }, names, ME)}{clueNote(e, roleList)}</Secret>;
    case 'wasBlocked':
      return <Secret>Someone stopped you on night {e.night}, so you got nothing done.</Secret>;
    case 'wasSaved':
      return <Secret>You were attacked on night {e.night}, but you survived.</Secret>;
    case 'mafiaAction':
      return <Secret>{describeMafiaAction(e, names.with(ME, 'you'))}</Secret>;
    case 'mafiaTeam':
      return (
        <Secret>
          Your team: {listNames(e.members.filter((m) => m.player !== ME).map((m) => m.player), names)}.
          {e.spares.length > 0 && ` Nobody here is the ${e.spares.join(' or the ')}, so those are safe to claim.`}
        </Secret>
      );
    case 'mark':
      return <Secret>Your eyes are on {name(e.target)}.</Secret>;
    case 'goalMet':
      return <Secret>Your target is dead. You have won, whatever happens next.</Secret>;
    case 'ill':
      return <p className="aside strong">{name(e.player)} {e.player === ME ? 'have' : 'has'} been poisoned. Without a Doctor, tonight is the end.</p>;
    case 'silenced':
      return <p className="aside strong">{name(e.player)} woke without a voice, and can't join today's discussion.</p>;
    case 'revealed':
      return <p className="aside strong">{name(e.player)} {e.player === ME ? 'are' : 'is'} the Mayor, beyond doubt. Their vote now counts three times.</p>;
    case 'death':
      return (
        <article className="obituary">
          <h4>{name(e.player)} {was(e.player)} {e.causes.map((c) => CAUSE[c]).join(' and ')}</h4>
          <p>Role: <b>{e.role}</b></p>
          {e.will.length === 0 ? <p>{e.willDestroyed ? 'Their will was burned.' : 'They left no will.'}</p> : (
            <blockquote>
              <span className="label">Last will</span>
              {e.will.map((s, i) => <p key={i}>{describeStatement(s, names, e.player)}{clueNote(s, roleList)}</p>)}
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
