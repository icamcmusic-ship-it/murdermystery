import { useState } from 'react';
import {
  ACCUSE_REASONS, AIMED_MOODS, CLUES, DEFEND_REASONS, MOODS, QUESTIONS, REPORTING_ROLES, REPORTS_ON_SELF, ROLES, checkStatement, rolesWithClue,
} from '../engine/index.ts';
import type {
  Clue, Finding, GameState, Mood, PlayerId, PlayerView, Question, Reason, ReportingRole, Role, Statement,
} from '../engine/index.ts';
import { QUESTION, REASON, describeStatement } from '../text/describe.ts';
import { ME } from './session.ts';

type Kind = Statement['type'];

/** Everything there is to say, grouped so that the list stays easy to scan. */
const TOPICS: { label: string; kinds: { kind: Kind; label: string }[] }[] = [
  { label: 'Accuse', kinds: [
    { kind: 'accuse', label: 'I suspect…' }, { kind: 'urge', label: 'Put them on trial' }, { kind: 'doubt', label: "I don't believe…" },
    { kind: 'link', label: "They're partners" }, { kind: 'counter', label: "That's my role" },
  ] },
  { label: 'Support', kinds: [{ kind: 'defend', label: 'I trust…' }, { kind: 'believe', label: 'I believe…' }] },
  { label: 'Ask', kinds: [{ kind: 'ask', label: 'Ask' }] },
  { label: 'Reveal', kinds: [
    { kind: 'claim', label: 'My role' }, { kind: 'report', label: 'My night' }, { kind: 'blocked', label: 'I was stopped' }, { kind: 'reveal', label: 'Show the seal' },
  ] },
  { label: 'Chat', kinds: [{ kind: 'react', label: 'Remark' }, { kind: 'dodge', label: "I'd rather not say" }, { kind: 'unsure', label: "I don't know" }] },
];
/** Lines that make sense in a will. */
const FOR_WILL: ReadonlySet<Kind> = new Set(['accuse', 'link', 'defend', 'claim', 'report', 'blocked']);

const MOOD_TEXT: Record<Mood, string> = {
  grief: 'mourn', tease: 'tease', thanks: 'thank', threat: 'warn', relief: 'be relieved', nervous: 'be uneasy',
  innocent: 'plead innocence', wait: 'call for patience',
};

const DEED: Record<ReportingRole, string> = {
  Sheriff: 'checked', Investigator: 'investigated', Lookout: 'watched', Tracker: 'followed', Detective: 'kept an eye on', Gunsmith: 'searched',
  Psychic: 'had a vision of', Spy: 'spied on the Mafia', Doctor: 'protected', Bodyguard: 'guarded', Jailer: 'locked up', Locksmith: 'locked the house of',
  Escort: 'blocked', Vigilante: 'shot at', Veteran: 'was on alert',
};

const same = (a: Statement, b: Statement) => JSON.stringify(a) === JSON.stringify(b);

/** My real results, as statements. */
export function trueReports(view: PlayerView): Statement[] {
  return view.events.flatMap((e): Statement[] => {
    if (e.type === 'result') return [{ type: 'report', night: e.night, target: e.target, finding: e.finding }];
    if (e.type === 'wasBlocked') return [{ type: 'blocked', night: e.night }];
    return [];
  });
}

interface Suggestion {
  /** What it answers. */
  to?: string;
  say: Statement;
}

/** One-tap lines for the moment: answers to whoever spoke to me, and news I have not shared. */
function suggestions(view: PlayerView): Suggestion[] {
  const said = view.events.filter((e) => e.type === 'said' && e.day === view.day).filter((e) => e.type === 'said');
  const since = said.slice(said.findLastIndex((e) => e.player === ME) + 1);
  const mine = view.events.flatMap((e) => (e.type === 'said' && e.player === ME ? [e.statement] : []));
  const news = trueReports(view).filter((r) => !mine.some((m) => same(m, r)));
  const isTown = ROLES[view.myRole].side === 'town';
  const myRole: Statement = view.myRole === 'Mayor' ? { type: 'reveal' } : { type: 'claim', role: view.myRole };
  const claimed = mine.some((m) => m.type === 'claim' || m.type === 'counter' || m.type === 'reveal' || m.type === 'report');
  // A rumored role that nobody has claimed yet, not even a teammate.
  const taken = view.events.flatMap((e) =>
    e.type !== 'said' ? [] : e.statement.type === 'claim' || e.statement.type === 'counter' ? [e.statement.role] : e.statement.type === 'report' ? [e.statement.finding.by] : []);
  const bluff = view.spares.find((r) => !taken.includes(r));
  const out: Suggestion[] = [];
  const add = (say: Statement, to?: string) => {
    if (!out.some((o) => same(o.say, say))) out.push(to === undefined ? { say } : { to, say });
  };

  for (const { player, statement: s } of since.slice().reverse()) {
    const name = view.players[player]!.name;
    if (s.type === 'ask' && s.target === ME) {
      const to = `${name} asked: ${QUESTION[s.question]}`;
      if (s.question === 'role') {
        if (isTown) add(myRole, to);
        else if (!claimed && bluff) add({ type: 'claim', role: bluff }, `${to} No one else has this role.`);
        add({ type: 'dodge' }, to);
      } else if (s.question === 'lastNight') add(news.at(-1) ?? { type: 'dodge' }, to);
      else if (s.question === 'whyMe') add({ type: 'accuse', target: player, reason: 'hunch' }, to);
      else add({ type: 'unsure' }, to);
    } else if ((s.type === 'accuse' || s.type === 'urge' || s.type === 'doubt' || s.type === 'counter') && s.target === ME) {
      add({ type: 'ask', target: player, question: 'whyMe' }, `${name} is against you`);
      add({ type: 'react', mood: 'innocent', target: null }, `${name} is against you`);
    } else if ((s.type === 'defend' || s.type === 'believe') && s.target === ME) {
      add({ type: 'react', mood: 'thanks', target: player }, `${name} is on your side`);
    }
    if (out.length >= 3) break;
  }
  if (isTown && news.length > 0) add(news.at(-1)!, claimed ? 'Not shared yet' : 'Only you know this');
  return out.slice(0, 4);
}

interface SpeakProps {
  state: GameState;
  view: PlayerView;
  names: readonly string[];
  selected: PlayerId | null;
  max: number;
  prompt: string;
  quiet: string;
  onSay(statements: Statement[]): void;
}

/** Builds up to `max` lines and says them together. */
export function Composer({ state, view, names, selected, max, prompt, quiet, onSay }: SpeakProps) {
  const [lines, setLines] = useState<Statement[]>([]);
  const [editing, setEditing] = useState(false);
  const quick = suggestions(view).filter((q) => !lines.some((l) => same(l, q.say)));
  return (
    <div className="composer">
      <h2>{prompt}</h2>
      {lines.length > 0 && <Lines lines={lines} names={names} onRemove={(i) => setLines(lines.filter((_, k) => k !== i))} />}
      {quick.length > 0 && !editing && lines.length < max && (
        <div className="quick" role="group" aria-label="Quick lines">
          {quick.map((q, i) => (
            <button key={i} type="button" className="truth" onClick={() => setLines([...lines, q.say])}>
              {q.to && <span className="label">{q.to}</span>}
              {describeStatement(q.say, names, ME)}
            </button>
          ))}
        </div>
      )}
      {lines.length < max ? (
        <Builder
          state={state}
          view={view}
          names={names}
          selected={selected}
          onAdd={(s) => setLines([...lines, s])}
          onSay={(s) => onSay([...lines, s])}
          addLabel={lines.length + 1 < max ? 'Add, and say more' : null}
          onEditing={setEditing}
        />
      ) : (
        <p className="muted">That is all you can say in one turn.</p>
      )}
      {(!editing || lines.length >= max) && (
        <div className="row">
          {lines.length > 0
            ? <button type="button" className="primary" onClick={() => onSay(lines)}>Say it</button>
            : <button type="button" onClick={() => onSay([])}>{quiet}</button>}
        </div>
      )}
    </div>
  );
}

export function Lines({ lines, names, onRemove }: { lines: Statement[]; names: readonly string[]; onRemove(i: number): void }) {
  return (
    <ul className="lines">
      {lines.map((s, i) => (
        <li key={i}>
          <span>{describeStatement(s, names, ME)}</span>
          <button type="button" className="ghost" aria-label={`Remove: ${describeStatement(s, names, ME)}`} onClick={() => onRemove(i)}>×</button>
        </li>
      ))}
    </ul>
  );
}

interface BuilderProps {
  state: GameState;
  view: PlayerView;
  names: readonly string[];
  selected: PlayerId | null;
  forWill?: boolean;
  onAdd(s: Statement): void;
  /** Adds a button that says the sentence straight away. */
  onSay?(s: Statement): void;
  /** Null hides the add button. */
  addLabel?: string | null;
  onEditing?(editing: boolean): void;
}

/** Fill-in-the-blanks sentences, so that every bot understands exactly what was said. */
export function Builder({ state, view, names, selected, forWill = false, onAdd, onSay, addLabel = 'Add this line', onEditing }: BuilderProps) {
  const others = view.players.filter((p) => p.id !== ME);
  const livingOthers = others.filter((p) => p.alive);
  const lastNight = view.phase === 'night' ? view.day - 1 : view.day;
  const nights = Array.from({ length: lastNight }, (_, i) => lastNight - i);
  const reporters = REPORTING_ROLES.filter((r) => view.roleList.includes(r));
  const isTown = ROLES[view.myRole].side === 'town';

  const [topic, setTopic] = useState<string | null>(null);
  const [kind, chooseKind] = useState<Kind | null>(null);
  const setKind = (next: Kind | null) => {
    chooseKind(next);
    onEditing?.(next !== null);
  };
  const [picked, setPicked] = useState<PlayerId | null>(null);
  const [partner, setPartner] = useState<PlayerId | null>(null);
  const [role, setRole] = useState<Role>(isTown ? view.myRole : (view.spares[0] ?? view.roleList[0]!));
  const [reason, setReason] = useState<Reason>('hunch');
  const [question, setQuestion] = useState<Question>('role');
  const [mood, setMood] = useState<Mood>('tease');
  const [night, setNight] = useState(lastNight);
  const [by, setBy] = useState<ReportingRole>(reporters.find((r) => r === view.myRole) ?? reporters[0]!);
  const [yes, setYes] = useState(true);
  const [clue, setClue] = useState<Clue>('blood');
  const [visited, setVisited] = useState<PlayerId | null>(null);
  const [seen, setSeen] = useState<PlayerId[]>([]);

  const topics = TOPICS.map((t) => ({
    ...t,
    kinds: t.kinds.filter(({ kind: k }) =>
      (!forWill || FOR_WILL.has(k)) && (nights.length > 0 || (k !== 'report' && k !== 'blocked')) && (k !== 'reveal' || view.myRole === 'Mayor')),
  })).filter((t) => t.kinds.length > 0);
  const open = topics.find((t) => t.label === topic);

  // The house selected on the street fills the blank, until a name is chosen here.
  const pool = kind === 'report' || kind === 'react' ? others : livingOthers;
  const wanted = picked ?? selected;
  const target = pool.some((p) => p.id === wanted) ? wanted! : (pool[0]?.id ?? 1);
  const partners = livingOthers.filter((p) => p.id !== target);
  const other = partners.some((p) => p.id === partner) ? partner! : partners[0]?.id;

  const finding = (): Finding => {
    switch (by) {
      case 'Sheriff': return { by, suspicious: yes };
      case 'Gunsmith': return { by, armed: yes };
      case 'Detective': return { by, active: yes };
      case 'Psychic': return { by, good: !yes };
      case 'Doctor': return { by, saved: yes };
      case 'Investigator': return { by, clue };
      case 'Tracker': return { by, visited: visited === target ? null : visited };
      case 'Lookout': return { by, visitors: seen.filter((v) => v !== target) };
      case 'Spy': return { by, visited: seen };
      default: return { by };
    }
  };
  const draft = (): Statement | null => {
    switch (kind) {
      case 'claim': return { type: kind, role };
      case 'accuse': return { type: kind, target, reason: ACCUSE_REASONS.includes(reason) ? reason : 'hunch' };
      case 'defend': return { type: kind, target, reason: DEFEND_REASONS.includes(reason) ? reason : 'hunch' };
      case 'ask': return { type: kind, target, question };
      case 'counter': return { type: kind, target, role };
      case 'believe':
      case 'doubt':
      case 'urge': return { type: kind, target };
      case 'link': return other === undefined ? null : { type: kind, target, other };
      case 'react': return { type: kind, mood, target: AIMED_MOODS.has(mood) ? target : null };
      case 'blocked': return { type: kind, night };
      case 'report': return { type: kind, night, target: REPORTS_ON_SELF.has(by) ? ME : target, finding: finding() };
      case 'dodge':
      case 'unsure':
      case 'reveal': return { type: kind };
      default: return null;
    }
  };
  const add = (s: Statement | null) => {
    if (!s) return;
    checkStatement(state, ME, s);
    onAdd(s);
    setKind(null);
    setTopic(null);
    setPicked(null);
    setSeen([]);
  };

  const pickPlayer = (label: string, value: PlayerId, from: typeof pool, onChange: (id: PlayerId) => void) => (
    <Blank label={label} value={value} options={from.map((p) => p.id)} text={(id) => names[id]!} onChange={onChange} />
  );
  const who = pickPlayer('Player', target, pool, setPicked);
  const when = <Blank label="Night" value={night} options={nights} text={(n) => `Night ${n}`} onChange={setNight} />;
  const which = <Blank label="Role" value={role} options={view.roleList} onChange={setRole} />;
  const why = (reasons: readonly Reason[]) => (
    <Blank label="Reason" value={reasons.includes(reason) ? reason : 'hunch'} options={reasons} text={(r) => REASON[r]} onChange={setReason} />
  );
  const either = (whenYes: string, whenNo: string) => (
    <Blank label="Result" value={yes ? whenYes : whenNo} options={[whenYes, whenNo]} onChange={(v) => setYes(v === whenYes)} />
  );
  const mine = trueReports(view).reverse();
  const sentence = draft();

  return (
    <div className="builder">
      <div className="chips" role="group" aria-label="What to say">
        {topics.map((t) => (
          <button key={t.label} type="button" className="chip" aria-pressed={topic === t.label} onClick={() => {
            const next = topic === t.label ? null : t;
            setTopic(next?.label ?? null);
            setKind(next?.kinds[0]!.kind ?? null);
          }}>
            {t.label}
          </button>
        ))}
      </div>
      {open && open.kinds.length > 1 && (
        <div className="chips small" role="group" aria-label={open.label}>
          {open.kinds.map((k) => (
            <button key={k.kind} type="button" className="chip" aria-pressed={kind === k.kind} onClick={() => setKind(k.kind)}>{k.label}</button>
          ))}
        </div>
      )}

      {kind === 'report' && mine.length > 0 && (
        <div className="truths">
          <span className="label">What you really found</span>
          {mine.map((s, i) => (
            <button key={i} type="button" className="truth" onClick={() => add(s)}>{describeStatement(s, names, ME)}</button>
          ))}
          <span className="label">Or say something else</span>
        </div>
      )}

      {kind !== null && (
        <div className="sentence">
          {kind === 'claim' && <p>I'm the {which}.</p>}
          {kind === 'accuse' && <p>I think {who} is guilty, because {why(ACCUSE_REASONS)}.</p>}
          {kind === 'defend' && <p>I trust {who}, because {why(DEFEND_REASONS)}.</p>}
          {kind === 'ask' && <p>{who}, <Blank label="Question" value={question} options={QUESTIONS} text={(q) => QUESTION[q]} onChange={setQuestion} /></p>}
          {kind === 'counter' && <p>{who} is lying. I'm the {which}.</p>}
          {kind === 'believe' && <p>I believe {who}.</p>}
          {kind === 'doubt' && <p>I don't believe {who}.</p>}
          {kind === 'urge' && <p>Let's put {who} on trial today.</p>}
          {kind === 'link' && other !== undefined && <p>{who} and {pickPlayer('Partner', other, partners, setPartner)} are in this together.</p>}
          {kind === 'react' && (
            <p>I want to <Blank label="Remark" value={mood} options={MOODS} text={(m) => MOOD_TEXT[m]} onChange={setMood} />{AIMED_MOODS.has(mood) && <> {who}</>}</p>
          )}
          {kind === 'blocked' && <p>{when}: someone stopped me.</p>}
          {(kind === 'dodge' || kind === 'unsure' || kind === 'reveal') && <p>{describeStatement({ type: kind }, names, ME)}</p>}
          {kind === 'report' && (
            <>
              <p>
                As the <Blank label="Role" value={by} options={reporters} onChange={setBy} />, on {when} I {DEED[by]}
                {!REPORTS_ON_SELF.has(by) && <> {who}</>}
                {by === 'Sheriff' && <>, who looked {either('suspicious', 'clean')}</>}
                {by === 'Gunsmith' && <>, who {either('was armed', 'had no weapon')}</>}
                {by === 'Detective' && <>, who {either('went out', 'stayed home')}</>}
                {by === 'Psychic' && <>, who is {either('not with the town', 'good')}</>}
                {by === 'Doctor' && <>, and they {either('were attacked', 'were not attacked')}</>}
                {by === 'Investigator' && <>, who could be <Blank label="Result" value={clue} options={CLUES.filter((c) => rolesWithClue(c, view.roleList).length > 0)} text={(c) => rolesWithClue(c, view.roleList).join(', ')} onChange={setClue} /></>}
                {by === 'Tracker' && (
                  <>, who <Blank
                    label="Result"
                    value={visited ?? -1}
                    options={[-1, ...others.filter((p) => p.id !== target).map((p) => p.id)]}
                    text={(id) => (id === -1 ? 'stayed home' : `visited ${names[id]}`)}
                    onChange={(id) => setVisited(id === -1 ? null : id)}
                  /></>
                )}
                .
              </p>
              {(by === 'Lookout' || by === 'Spy') && (
                <fieldset className="visitors">
                  <legend>{by === 'Spy' ? 'Who did they visit?' : 'Who visited?'}</legend>
                  {others.filter((p) => by === 'Spy' || p.id !== target).map((p) => (
                    <label key={p.id}>
                      <input
                        type="checkbox"
                        checked={seen.includes(p.id)}
                        onChange={() => setSeen(seen.includes(p.id) ? seen.filter((v) => v !== p.id) : [...seen, p.id])}
                      />
                      {names[p.id]}
                    </label>
                  ))}
                </fieldset>
              )}
            </>
          )}
          {kind === 'react' && sentence && <p className="muted">“{describeStatement(sentence, names, ME)}”</p>}
          <div className="row">
            {onSay && <button type="button" className="primary" onClick={() => sentence && onSay(sentence)}>Say it</button>}
            {addLabel && <button type="button" onClick={() => add(sentence)}>{addLabel}</button>}
          </div>
        </div>
      )}
    </div>
  );
}

function Blank<T extends string | number>({ label, value, options, text = String, onChange }: {
  label: string;
  value: T;
  options: readonly T[];
  text?: (value: T) => string;
  onChange: (value: T) => void;
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(options[e.target.selectedIndex]!)}>
      {options.map((v) => <option key={v} value={v}>{text(v)}</option>)}
    </select>
  );
}
