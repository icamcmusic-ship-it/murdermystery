import type {
  Finding, GameEvent, PlayerId, Role, Statement, Verdict, Winner,
} from '../engine/index.ts';

export type Moment = 'night' | 'day' | 'vote' | 'trial' | 'over';

export interface PlayerRecord {
  alive: boolean;
  /** Poisoned, and still alive. */
  ill: boolean;
  /** Has lost their voice today. */
  silenced: boolean;
  /** Known only once they die, or if they are me, a teammate, or a revealed Mayor. */
  role: Role | null;
  claims: Role[];
  reports: { night: number; target: PlayerId; finding: Finding }[];
  accusedBy: Set<PlayerId>;
  /** How they voted at each trial. */
  verdicts: { accused: PlayerId; verdict: Verdict }[];
}

/**
 * What the table looks like after the events shown so far. The screen reveals
 * events one at a time, so it draws from this and not from the live game,
 * which may already be a step ahead.
 */
export interface TableState {
  moment: Moment;
  day: number;
  players: PlayerRecord[];
  votes: Record<PlayerId, PlayerId | null>;
  accused: PlayerId | null;
  speaker: PlayerId | null;
  winner: Winner | null;
}

export function tableAfter(events: readonly GameEvent[], playerCount: number): TableState {
  const t: TableState = {
    moment: 'night', day: 1, votes: {}, accused: null, speaker: null, winner: null,
    players: Array.from({ length: playerCount }, () => ({
      alive: true, ill: false, silenced: false, role: null, claims: [], reports: [], accusedBy: new Set(), verdicts: [],
    })),
  };
  for (const e of events) {
    t.speaker = e.type === 'said' ? e.player : null;
    switch (e.type) {
      case 'yourRole':
        t.players[e.player]!.role = e.role;
        break;
      case 'mafiaTeam':
        for (const m of e.members) t.players[m.player]!.role = m.role;
        break;
      case 'nightStart':
        Object.assign(t, { moment: 'night', day: e.night, votes: {}, accused: null });
        for (const p of t.players) p.silenced = false;
        break;
      case 'dayStart':
        t.moment = 'day';
        for (const p of t.players) p.ill = false;
        break;
      case 'ill':
        t.players[e.player]!.ill = true;
        break;
      case 'silenced':
        t.players[e.player]!.silenced = true;
        break;
      case 'revealed':
        t.players[e.player]!.role = 'Mayor';
        break;
      case 'voteStart':
        t.moment = 'vote';
        t.accused = null;
        if (e.pass === 1) t.votes = {};
        break;
      case 'nominated':
        t.votes[e.player] = e.target;
        break;
      case 'trial':
        t.moment = 'trial';
        t.accused = e.accused;
        break;
      case 'verdict':
        t.votes = {};
        for (const b of e.ballots) t.players[b.player]!.verdicts.push({ accused: e.accused, verdict: b.verdict });
        break;
      case 'death':
        Object.assign(t.players[e.player]!, { alive: false, ill: false, role: e.role });
        for (const s of e.will) note(t, e.player, s);
        break;
      case 'said':
        note(t, e.player, e.statement);
        break;
      case 'gameOver':
        t.moment = 'over';
        t.winner = e.winner;
        break;
    }
  }
  return t;
}

/** Votes for a player in the current ballot. A Mayor who has shown the seal counts three times. */
export function votesFor(t: TableState, id: PlayerId): number {
  return Object.entries(t.votes).reduce((sum, [by, v]) => (v === id ? sum + (t.players[Number(by)]!.role === 'Mayor' && t.players[Number(by)]!.claims.includes('Mayor') ? 3 : 1) : sum), 0);
}

function note(t: TableState, speaker: PlayerId, s: Statement): void {
  const me = t.players[speaker]!;
  const claim = (role: Role) => {
    if (!me.claims.includes(role)) me.claims.push(role);
  };
  if (s.type === 'claim') claim(s.role);
  if (s.type === 'counter') claim(s.role);
  if (s.type === 'reveal') claim('Mayor');
  if (s.type === 'accuse' || s.type === 'counter' || s.type === 'urge' || s.type === 'doubt' || s.type === 'link') t.players[s.target]!.accusedBy.add(speaker);
  if (s.type === 'link') t.players[s.other]!.accusedBy.add(speaker);
  if (s.type === 'report') {
    claim(s.finding.by);
    const same = (r: PlayerRecord['reports'][number]) =>
      r.night === s.night && r.target === s.target && JSON.stringify(r.finding) === JSON.stringify(s.finding);
    if (!me.reports.some(same)) me.reports.push({ night: s.night, target: s.target, finding: s.finding });
  }
}
