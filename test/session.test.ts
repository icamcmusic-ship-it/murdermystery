import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRandomBot } from '../src/bots/random.ts';
import { createTownBot } from '../src/bots/town.ts';
import { ROLES, pending, runGame, viewFor } from '../src/engine/index.ts';
import type { Role } from '../src/engine/index.ts';
import { ME, Session, findSeed } from '../src/ui/session.ts';
import type { SavedGame } from '../src/ui/session.ts';
import { tableAfter } from '../src/ui/table.ts';
import { DOCTOR, ESCORT, JESTER, MAFIOSO, SHERIFF, alive, eventsOf, newGame, nominate, playNight } from './helpers.ts';

/** Plays a session with a stand-in for the person, calling back after every step. */
function playThrough(seed: number, each: (s: Session) => void = () => {}): Session {
  const s = new Session({ seed, name: 'Sam', peacefulStart: true });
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

test('a saved game resumes exactly, from any point', () => {
  const saves: SavedGame[] = [];
  const logs: string[] = [];
  const finished = playThrough(3, (s) => {
    saves.push(JSON.parse(JSON.stringify(s.save())) as SavedGame);
    logs.push(JSON.stringify(s.state));
  });
  assert.ok(saves.length > 20);
  for (let i = 0; i < saves.length; i += 7) assert.equal(JSON.stringify(Session.load(saves[i]!).state), logs[i]);
  assert.equal(JSON.stringify(Session.load(saves.at(-1)!).state), JSON.stringify(finished.state));
});

test('you can ask for any role', () => {
  let n = 0;
  for (const role of Object.keys(ROLES) as Role[]) {
    const seed = findSeed(role, 'Sam', () => n++);
    assert.equal(new Session({ seed, name: 'Sam', peacefulStart: true }).view().myRole, role);
  }
});

test('a player who shares a name with a bot replaces it', () => {
  const s = new Session({ seed: 1, name: 'rose', peacefulStart: true });
  assert.equal(s.state.players.length, 10);
  assert.equal(s.state.players.filter((p) => p.name.toLowerCase() === 'rose').length, 1);
});

test('the table drawn from events agrees with the real game', () => {
  playThrough(4, (s) => {
    const view = s.view();
    const table = tableAfter(view.events, view.players.length);
    assert.deepEqual(table.players.map((p) => p.alive), view.players.map((p) => p.alive));
    assert.deepEqual(table.players.map((p) => p.role), view.players.map((p) => p.role));
    assert.equal(table.day, view.day);
    if (view.phase === 'nomination') assert.deepEqual(table.votes, view.votes);
  });
});

test('on a peaceful first night nobody can be attacked, and bots read nothing into it', () => {
  const s = newGame({ firstKillNight: 2 });
  assert.throws(() => playNight(s, { [MAFIOSO]: SHERIFF }), /cannot act tonight/);
  playNight(s, { [ESCORT]: JESTER });
  assert.equal(eventsOf(s, 'death').length, 0);
  const b = createTownBot(1, ESCORT).beliefs(viewFor(s, ESCORT));
  assert.ok(Math.abs(b.mafia[JESTER]! - b.mafia[DOCTOR]!) < 1e-6);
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
