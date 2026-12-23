import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ROLES } from '../engine/index.ts';
import type { PlayerId } from '../engine/index.ts';
import { Ending, Help, RoleCard } from './Dialogs.tsx';
import { Dock } from './Dock.tsx';
import { Dossier, Notebook, WillEditor, willFrom } from './Notebook.tsx';
import { Start } from './Start.tsx';
import { Street } from './Street.tsx';
import { Talk } from './Talk.tsx';
import { ME, Session } from './session.ts';
import type { Setup } from './session.ts';
import { loadPrefs, loadSave, storePrefs, storeSave } from './storage.ts';
import type { Papers, Prefs, Speed } from './storage.ts';
import { tableAfter } from './table.ts';
import { usePlayback } from './usePlayback.ts';
import { momentHint, momentTitle } from './words.ts';

interface Opened {
  session: Session;
  papers: Papers;
  fresh: boolean;
}

export function App() {
  const [prefs, setPrefs] = useState(loadPrefs);
  const [opened, setOpened] = useState<Opened | null>(null);
  const updatePrefs = (next: Prefs) => {
    setPrefs(next);
    storePrefs(next);
  };

  if (opened) {
    return (
      <Game
        key={opened.session.setup.seed}
        {...opened}
        speed={prefs.speed}
        onSpeed={(speed) => updatePrefs({ ...prefs, speed })}
        onLeave={() => setOpened(null)}
      />
    );
  }
  return (
    <Start
      name={prefs.name}
      players={prefs.players}
      canResume={loadSave() !== null}
      onStart={(setup: Setup) => {
        updatePrefs({ ...prefs, name: setup.name, players: setup.players });
        const session = new Session(setup);
        const honestWill = ROLES[session.view().myRole].side === 'town';
        setOpened({ session, papers: { marks: {}, notes: '', honestWill, extraWill: [] }, fresh: true });
      }}
      onResume={() => {
        try {
          const save = loadSave()!;
          setOpened({ session: Session.load(save.game), papers: save.papers, fresh: false });
        } catch {
          // Saved by a version with different rules, so it can't be continued.
          storeSave(null);
          setPrefs({ ...prefs });
        }
      }}
    />
  );
}

type Tab = 'talk' | 'notebook' | 'will';
type Popup = 'role' | 'help' | 'ending' | null;

function Game({ session, papers: firstPapers, fresh, speed, onSpeed, onLeave }: Opened & {
  speed: Speed;
  onSpeed(s: Speed): void;
  onLeave(): void;
}) {
  const [papers, setPapers] = useState(firstPapers);
  const [tab, setTab] = useState<Tab>('talk');
  const [popup, setPopup] = useState<Popup>(fresh ? 'role' : null);
  const [selected, setSelected] = useState<PlayerId | null>(null);
  const [met, setMet] = useState(!fresh);

  const papersRef = useRef(papers);
  const save = useCallback(() => {
    storeSave(session.over ? null : { game: session.save(), papers: papersRef.current });
  }, [session]);
  const play = usePlayback(session, speed, popup !== null, save);

  const view = session.view();
  const names = useMemo(() => session.state.players.map((p) => p.name), [session]);
  const table = useMemo(() => tableAfter(play.events, names.length), [play.events, names]);
  const { decision } = play;
  // An Arsonist lights the match with a button, not by choosing their own house.
  const targets = decision?.kind === 'night' ? decision.targets.filter((id) => id !== ME || decision.ability !== 'douse') : decision?.kind === 'nominate' ? decision.candidates : null;

  // The will follows the paperwork and any new results.
  const updatePapers = (next: Papers) => {
    papersRef.current = next;
    setPapers(next);
    syncWill();
    save();
  };
  const syncWill = useCallback(() => {
    const current = session.view();
    if (!current.players[ME]!.alive || session.over) return;
    const will = willFrom(current, papersRef.current, session.state.config.maxWillLength);
    if (JSON.stringify(will) !== JSON.stringify(current.will)) session.writeWill(will);
  }, [session]);
  useEffect(syncWill, [syncWill, view.events.length]);

  // Whatever was selected for the last choice should not carry into the next one.
  const question = decision ? `${decision.kind} ${view.day} ${view.events.length}` : null;
  useEffect(() => {
    if (question) setSelected(null);
  }, [question]);
  useEffect(() => {
    if (play.finished) setPopup('ending');
  }, [play.finished]);

  const closePopup = () => {
    setPopup(null);
    setMet(true);
  };
  const time = table.moment === 'night' ? 'night' : 'day';

  return (
    <div className="game" data-time={time}>
      <header>
        <div className="when">
          <h1>{momentTitle(table)}</h1>
          <p>{momentHint(table, names)}</p>
        </div>
        <button type="button" className={`role-chip ${ROLES[view.myRole].side}`} onClick={() => setPopup('role')}>
          <span className="label">Your role</span>{view.myRole}
        </button>
        <label className="speed">
          <span className="label">Pace</span>
          <select value={speed} onChange={(e) => onSpeed(e.target.value as Speed)}>
            <option value="slow">Slow</option>
            <option value="normal">Normal</option>
            <option value="fast">Fast</option>
          </select>
        </label>
        <button type="button" className="ghost" aria-label="How to play" onClick={() => setPopup('help')}>?</button>
        <button type="button" className="ghost" onClick={onLeave}>Leave</button>
      </header>

      <Street table={table} names={names} selected={selected} targets={targets} marks={papers.marks} onSelect={(id) => setSelected(selected === id ? null : id)} />

      <div className="desk">
        {selected !== null && (
          <Dossier
            id={selected}
            table={table}
            names={names}
            mark={papers.marks[selected]}
            onClose={() => setSelected(null)}
            onMark={(mark) => {
              const { [selected]: _, ...marks } = papers.marks;
              updatePapers({ ...papers, marks: mark ? { ...marks, [selected]: mark } : marks });
            }}
          />
        )}
        <Dock
          session={session}
          view={view}
          table={table}
          names={names}
          decision={decision}
          finished={play.finished}
          selected={selected}
          onRespond={play.respond}
          onSkip={play.skip}
          onShowEnding={() => setPopup('ending')}
        />
      </div>

      <aside>
        <div className="tabs" role="tablist">
          {([['talk', 'Talk'], ['notebook', 'Notebook'], ['will', 'Will']] as const).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>
        {tab === 'talk' && <Talk events={play.events} names={names} roleList={view.roleList} />}
        {tab === 'notebook' && <Notebook events={play.events} table={table} view={view} names={names} papers={papers} onPapers={updatePapers} />}
        {tab === 'will' && <WillEditor state={session.state} view={view} names={names} papers={papers} onPapers={updatePapers} />}
      </aside>

      {popup === 'role' && <RoleCard view={view} names={names} action={met ? 'Back to the game' : 'Begin night 1'} onClose={closePopup} />}
      {popup === 'help' && <Help onClose={closePopup} />}
      {popup === 'ending' && table.winner && <Ending session={session} winner={table.winner} names={names} onClose={closePopup} onNewGame={onLeave} />}
    </div>
  );
}
