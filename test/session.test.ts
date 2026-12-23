import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRandomBot } from '../src/bots/random.ts';
import { createTownBot } from '../src/bots/town.ts';
import { ROLES, pending, runGame, viewFor } from '../src/engine/index.ts';
import type { Role } from '../src/engine/index.ts';
import { ME, Session, findSetup } from '../src/ui/session.ts';
import type { SavedGame, Setup } from '../src/ui/session.ts';
import { tableAfter } from '../src/ui/table.ts';
import { DOCTOR, ESCORT, JESTER, MAFIOSO, SHERIFF, alive, eventsOf, newGame, nominate, playNight } from './helpers.ts';

const CLASSIC: Setup = { seed: 1, name: 'Sam', players: null, wanted: null, peacefulStart: true };

/** Plays a session with a stand-in for the person, calling back after every step. */
function playThrough(seed: number, each: (s: Session) => void = () => {}, players: number | null = null): Session {
  const s = new Session({ ...CLASSIC, seed, players });
  const person = createRandomBot(seed + 999, ME);
  while (!s.over) {
    if (!s.advance()) {
      const decision = s.myDecision()!;
      if (decision.kind === 'night') s.writeWill(person.writeWill!(s.view()));
      s.respond(person.decide(s.view(), decision));
    }
    each(s);
  }
  return s;
}

test('the game always waits for the player, and finishes without them once they are dead', () => {
  let diedEarly = 0;
  for (let seed = 0; seed < 25; seed++) {
    const s = playThrough(seed);
    assert.equal(s.over, true);
    if (!alive(s.state, ME)) diedEarly++;
  }
  assert.ok(diedEarly > 0);
});

test('a loaded game carries on exactly as if it had never been closed', () => {
  // Reload at a few different points, at night and by day, and let the bots play on.
  for (const stop of [3, 40, 75]) {
    const original = new Session({ ...CLASSIC, seed: 8, players: 12 });
    for (let i = 0; i < stop; i++) step(original);
    const copy = Session.load(JSON.parse(JSON.stringify(original.save())) as SavedGame);
    for (let i = 0; i < 30; i++) {
      step(original);
      step(copy);
    }
    assert.deepEqual(copy.save(), original.save());
  }
});

/** One move: a bot's, or a silent one for the person. */
function step(s: Session): void {
  if (s.over || s.advance()) return;
  const d = s.myDecision()!;
  if (d.kind === 'speak' || d.kind === 'defend') s.respond({ kind: d.kind, statements: [] });
  else if (d.kind === 'judge') s.respond({ kind: 'judge', verdict: 'abstain' });
  else s.respond({ kind: d.kind, target: null });
}

test('you can ask for any role', () => {
  let n = 0;
  for (const role of Object.keys(ROLES) as Role[]) {
    for (const players of [7, 15]) {
      const setup = findSetup({ ...CLASSIC, players, wanted: role }, () => n++);
      assert.equal(new Session(setup).view().myRole, role);
    }
  }
});

test('a player who shares a name with a bot replaces it', () => {
  const s = new Session({ ...CLASSIC, name: 'rose' });
  assert.equal(s.state.players.length, 10);
  assert.equal(s.state.players.filter((p) => p.name.toLowerCase() === 'rose').length, 1);
});

test('the table drawn from events agrees with the real game', () => {
  const compare = (s: Session) => {
    const view = s.view();
    const table = tableAfter(view.events, view.players.length);
    assert.deepEqual(table.players.map((p) => p.alive), view.players.map((p) => p.alive));
    assert.deepEqual(table.players.map((p) => p.role), view.players.map((p) => p.role));
    assert.equal(table.day, view.day);
    if (view.phase === 'nomination') assert.deepEqual(table.votes, view.votes);
  };
  playThrough(4, compare);
  playThrough(5, compare, 9);
});

test('on a peaceful first night nobody can be attacked, and bots read nothing into it', () => {
  const s = newGame({ firstKillNight: 2 });
  assert.throws(() => playNight(s, { [MAFIOSO]: SHERIFF }), /cannot act tonight/);
  playNight(s, { [ESCORT]: JESTER });
  assert.equal(eventsOf(s, 'death').length, 0);
  const b = createTownBot(1, ESCORT).beliefs(viewFor(s, ESCORT));
  assert.ok(Math.abs(b.team.mafia[JESTER]! - b.team.mafia[DOCTOR]!) < 1e-6);
  nominate(s, null);
  playNight(s, { [MAFIOSO]: SHERIFF });
  assert.equal(alive(s, SHERIFF), false);
});

test('on a peaceful first night the Doctor saves their self-protection and the Escort stays home', () => {
  const s = newGame({ firstKillNight: 2 });
  for (let seed = 0; seed < 30; seed++) {
    const target = (id: number) => {
      const r = createTownBot(seed, id).decide(viewFor(s, id), pending(s).find((d) => d.player === id)!);
      return r.kind === 'night' ? r.target : undefined;
    };
    assert.notEqual(target(DOCTOR), DOCTOR);
    assert.equal(target(ESCORT), null);
  }
});

test('all-bot games still finish with a peaceful first night', () => {
  for (let seed = 0; seed < 20; seed++) {
    const s = newGame({ firstKillNight: 2 });
    runGame(s, s.players.map((p) => createRandomBot(seed, p.id)));
  }
});
