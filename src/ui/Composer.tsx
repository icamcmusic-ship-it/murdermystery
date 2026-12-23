import { useState } from 'react';
import { ALL_ROLES, CLUES, QUESTIONS, REASONS, TOWN_ROLES, checkStatement, rolesWithClue } from '../engine/index.ts';
import type { Clue, Finding, GameState, PlayerId, PlayerView, Question, Reason, Role, Statement, TownRole } from '../engine/index.ts';
import { describeStatement } from '../text/describe.ts';
import { ME } from './session.ts';

type Kind = Statement['type'];

const KINDS: { kind: Kind; label: string }[] = [
  { kind: 'accuse', label: 'Accuse' },
  { kind: 'claim', label: 'Claim a role' },
  { kind: 'report', label: 'Share a result' },
  { kind: 'ask', label: 'Ask' },
  { kind: 'defend', label: 'Defend' },
  { kind: 'counter', label: 'Call a liar' },
  { kind: 'blocked', label: 'I was blocked' },
];

const REASON_TEXT: Record<Reason, string> = {
  hunch: 'I have a feeling', voting: 'of the way they voted', quiet: "of how little they've said",
  contradiction: "the stories don't add up", result: 'my results back it up',
};
const QUESTION_TEXT: Record<Question, string> = {
  role: "what's your role?", lastNight: 'what did you do last night?', vote: 'why did you vote that way?',
};

/** My real results, as statements. */
export function trueReports(view: PlayerView): Statement[] {
  return view.events.flatMap((e): Statement[] => {
    if (e.type === 'result') return [{ type: 'report', night: e.night, target: e.target, finding: e.finding }];
    if (e.type === 'wasBlocked') return [{ type: 'blocked', night: e.night }];
    return [];
  });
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
  return (
    <div className="composer">
      <h2>{prompt}</h2>
      {lines.length > 0 && <Lines lines={lines} names={names} onRemove={(i) => setLines(lines.filter((_, k) => k !== i))} />}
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
  onAdd(s: Statement): void;
  /** Adds a button that says the sentence straight away. */
  onSay?(s: Statement): void;
  /** Null hides the add button. */
  addLabel?: string | null;
  onEditing?(editing: boolean): void;
}

/** Fill-in-the-blanks sentences, so that every bot understands exactly what was said. */
export function Builder({ state, view, names, selected, onAdd, onSay, addLabel = 'Add this line', onEditing }: BuilderProps) {
  const others = view.players.filter((p) => p.id !== ME);
  const livingOthers = others.filter((p) => p.alive);
  const lastNight = view.phase === 'night' ? view.day - 1 : view.day;
  const nights = Array.from({ length: lastNight }, (_, i) => lastNight - i);
  const honest = TOWN_ROLES.find((r) => r === view.myRole);

  const [kind, chooseKind] = useState<Kind | null>(null);
  const setKind = (next: Kind | null) => {
    chooseKind(next);
    onEditing?.(next !== null);
  };
  const [picked, setPicked] = useState<PlayerId | null>(null);
  const [role, setRole] = useState<Role>(honest ?? 'Lookout');
  const [reason, setReason] = useState<Reason>('hunch');
  const [question, setQuestion] = useState<Question>('role');
  const [night, setNight] = useState(lastNight);
  const [by, setBy] = useState<TownRole>(honest ?? 'Lookout');
  const [suspicious, setSuspicious] = useState(true);
  const [clue, setClue] = useState<Clue>('blood');
  const [saved, setSaved] = useState(false);
  const [visitors, setVisitors] = useState<PlayerId[]>([]);

  // The house selected on the street fills the blank, until a name is chosen here.
  const pool = kind === 'report' ? others : livingOthers;
  const wanted = picked ?? selected;
  const target = pool.some((p) => p.id === wanted) ? wanted! : (pool[0]?.id ?? 1);

  const finding = (): Finding => {
    switch (by) {
      case 'Sheriff': return { by, suspicious };
      case 'Investigator': return { by, clue };
      case 'Lookout': return { by, visitors: visitors.filter((v) => v !== target) };
      case 'Doctor': return { by, saved };
      default: return { by };
    }
  };
  const draft = (): Statement | null => {
    switch (kind) {
      case 'claim': return { type: 'claim', role };
      case 'accuse': return { type: 'accuse', target, reason };
      case 'defend': return { type: 'defend', target, reason };
      case 'ask': return { type: 'ask', target, question };
      case 'counter': return { type: 'counter', target, role };
      case 'blocked': return { type: 'blocked', night };
      case 'report': return { type: 'report', night, target, finding: finding() };
      default: return null;
    }
  };
  const add = (s: Statement | null) => {
    if (!s) return;
    checkStatement(state, ME, s);
    onAdd(s);
    setKind(null);
    setPicked(null);
    setVisitors([]);
  };

  const who = <Blank label="Player" value={target} options={pool.map((p) => p.id)} text={(id) => names[id]!} onChange={setPicked} />;
  const why = <Blank label="Reason" value={reason} options={REASONS} text={(r) => REASON_TEXT[r]} onChange={setReason} />;
  const when = <Blank label="Night" value={night} options={nights} text={(n) => `Night ${n}`} onChange={setNight} />;
  const which = <Blank label="Role" value={role} options={ALL_ROLES} onChange={setRole} />;
  const mine = trueReports(view).reverse();

  return (
    <div className="builder">
      <div className="chips" role="group" aria-label="What to say">
        {KINDS.filter((k) => nights.length > 0 || (k.kind !== 'report' && k.kind !== 'blocked')).map((k) => (
          <button key={k.kind} type="button" className="chip" aria-pressed={kind === k.kind} onClick={() => setKind(kind === k.kind ? null : k.kind)}>
            {k.label}
          </button>
        ))}
      </div>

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
          {kind === 'accuse' && <p>I think {who} is guilty, because {why}.</p>}
          {kind === 'defend' && <p>I trust {who}, because {why}.</p>}
          {kind === 'ask' && <p>{who}, <Blank label="Question" value={question} options={QUESTIONS} text={(q) => QUESTION_TEXT[q]} onChange={setQuestion} /></p>}
          {kind === 'counter' && <p>{who} is lying. I'm the {which}.</p>}
          {kind === 'blocked' && <p>{when}: someone blocked me.</p>}
          {kind === 'report' && (
            <>
              <p>
                As the <Blank label="Role" value={by} options={TOWN_ROLES} onChange={setBy} />, on {when} I{' '}
                {{ Sheriff: 'checked', Investigator: 'investigated', Lookout: 'watched', Doctor: 'protected', Escort: 'blocked', Vigilante: 'shot at' }[by]} {who}
                {by === 'Sheriff' && <>, who looked <Blank label="Result" value={suspicious ? 'suspicious' : 'clean'} options={['suspicious', 'clean']} onChange={(v) => setSuspicious(v === 'suspicious')} /></>}
                {by === 'Investigator' && <>, who could be <Blank label="Result" value={clue} options={CLUES} text={(c) => rolesWithClue(c).join(', ')} onChange={setClue} /></>}
                {by === 'Doctor' && <>, and they <Blank label="Result" value={saved ? 'were attacked' : 'were not attacked'} options={['were not attacked', 'were attacked']} onChange={(v) => setSaved(v === 'were attacked')} /></>}
                .
              </p>
              {by === 'Lookout' && (
                <fieldset className="visitors">
                  <legend>Who visited?</legend>
                  {others.filter((p) => p.id !== target).map((p) => (
                    <label key={p.id}>
                      <input
                        type="checkbox"
                        checked={visitors.includes(p.id)}
                        onChange={() => setVisitors(visitors.includes(p.id) ? visitors.filter((v) => v !== p.id) : [...visitors, p.id])}
                      />
                      {names[p.id]}
                    </label>
                  ))}
                </fieldset>
              )}
            </>
          )}
          <div className="row">
            {onSay && <button type="button" className="primary" onClick={() => onSay(draft()!)}>Say it</button>}
            {addLabel && <button type="button" onClick={() => add(draft())}>{addLabel}</button>}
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
