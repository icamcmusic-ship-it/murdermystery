import type { CSSProperties } from 'react';
import { ROLES } from '../engine/index.ts';
import type { PlayerId } from '../engine/index.ts';
import { Portrait } from './Portrait.tsx';
import { ME } from './session.ts';
import type { Mark } from './storage.ts';
import { votesFor } from './table.ts';
import type { PlayerRecord, TableState } from './table.ts';

const WALLS = ['#a5793f', '#4f6f70', '#666b8c', '#8b5260', '#5f7382', '#a65f45', '#76844e', '#56748f', '#94674f', '#ab9160', '#5d6a4f', '#9c5b45', '#7a6a8f', '#4c7a78', '#b0894a'];

const ROOFS = [
  'M2 50 60 6l58 44z',
  'M6 50V38h12V26h12V14h60v12h12v12h12v12z',
  'M4 50 22 14h76l18 36z',
  'M2 50 38 12h22v-8h12v8h10l36 38z',
  'M4 50c0-26 24-42 56-42s56 16 56 42z',
];

interface Props {
  table: TableState;
  names: readonly string[];
  selected: PlayerId | null;
  /** Legal targets for the choice at hand, or null when there is nothing to pick. */
  targets: readonly PlayerId[] | null;
  marks: Record<PlayerId, Mark>;
  onSelect(id: PlayerId): void;
}

export function Street({ table, names, selected, targets, marks, onSelect }: Props) {
  const count = names.length;
  const columns = { '--wide': Math.ceil(count / 2), '--narrow': count > 10 ? 5 : Math.ceil(count / 2) } as CSSProperties;
  return (
    <section className="street" aria-label="The street">
      <div className="sky-body" aria-hidden="true" />
      <div className={count > 10 ? 'houses crowded' : 'houses'} style={columns}>
        {table.players.map((p, id) => {
          const votes = votesFor(table, id);
          const pickable = targets?.includes(id) ?? false;
          const state = [
            'house',
            p.alive ? '' : 'dead',
            selected === id ? 'selected' : '',
            targets && !pickable ? 'off-limits' : '',
            pickable ? 'pickable' : '',
            table.speaker === id ? 'speaking' : '',
            table.accused === id && p.alive ? 'accused' : '',
          ];
          return (
            <button
              key={id}
              type="button"
              className={state.filter(Boolean).join(' ')}
              aria-pressed={selected === id}
              aria-label={summary(names[id]!, id, p, votes, marks[id])}
              onClick={() => onSelect(id)}
            >
              <svg viewBox="0 0 120 124" className="facade" aria-hidden="true">
                <path d={ROOFS[(id * 2 + (id > 4 ? 1 : 0)) % ROOFS.length]} className="roof" />
                <rect x="8" y="48" width="104" height="76" fill={WALLS[id % WALLS.length]} />
                <path d="M8 48h104v5H8z" className="eave" />
                <path d="M27 124V82a33 30 0 0 1 66 0v42z" className="pane" />
                <Portrait name={names[id]!} x={26} y={56} size={68} />
                <path d="M27 124V82a33 30 0 0 1 66 0v42" className="frame" />
                {!p.alive && <path d="M20 74l80 34M20 108l80-34" className="boards" />}
              </svg>
              {votes > 0 && <span className="votes">{votes}</span>}
              {marks[id] && <span className={`mark ${marks[id]}`}>{marks[id] === 'trust' ? '✓' : '!'}</span>}
              {p.alive && (p.ill || p.silenced) && <span className="plight">{p.ill ? 'poisoned' : 'silenced'}</span>}
              <span className="plate">
                <span className="plate-name">{id === ME ? 'You' : names[id]}</span>
                <span className={`plate-role ${p.role ? ROLES[p.role].side : ''}`}>{label(p)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function label(p: PlayerRecord): string {
  if (p.role) return p.role;
  return p.claims.length > 0 ? `“${p.claims.at(-1)}”` : ' ';
}

function summary(name: string, id: PlayerId, p: PlayerRecord, votes: number, mark: Mark | undefined): string {
  return [
    id === ME ? `${name}, you` : name,
    p.alive ? '' : 'dead',
    p.ill ? 'poisoned' : '',
    p.silenced ? 'silenced today' : '',
    p.role ?? (p.claims.length > 0 ? `claims ${p.claims.join(', then ')}` : 'no claim yet'),
    votes > 0 ? `${votes} vote${votes === 1 ? '' : 's'}` : '',
    mark ? `you marked them: ${mark}` : '',
  ].filter(Boolean).join(', ');
}
