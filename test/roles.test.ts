import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ALL_ROLES, MAX_PLAYERS, MIN_PLAYERS, ROLES, TOWN_ROLES, drawRoles, mixedTable, pending, submit, victors,
} from '../src/engine/index.ts';
import type { GameState, Role } from '../src/engine/index.ts';
import { alive, eventsOf, execute, finding, judge, newGame, nominate, playNight } from './helpers.ts';

/** A game with these roles in seat order, made up to a workable size with Mafia and quiet townsfolk. */
function cast(...roles: Role[]): GameState {
  const filler: Role[] = ['Mafioso', 'Villager', 'Blacksmith', 'Alchemist', 'Sheriff', 'Doctor', 'Mayor'];
  return newGame({}, [...roles, ...filler.filter((r) => !roles.includes(r))]);
}
const seat = (s: GameState, role: Role) => s.players.find((p) => p.role === role)!.id;
const mafiaSees = (s: GameState, role: Role) => eventsOf(s, 'mafiaAction').find((e) => e.player === seat(s, role));

test('there are 38 different roles, and every one is explained', () => {
  assert.equal(ALL_ROLES.length, 38);
  for (const r of ALL_ROLES) assert.ok(ROLES[r].summary.length > 20);
});

test('drawn casts are balanced, varied and include whatever was asked for', () => {
  for (let count = MIN_PLAYERS; count <= MAX_PLAYERS; count++) {
    for (const wanted of [null, ...ALL_ROLES]) {
      const { roles, spares } = drawRoles(count, { rng: count * 100 + ALL_ROLES.indexOf(wanted!) }, wanted);
      assert.equal(roles.length, count);
      assert.equal(new Set([...roles, ...spares]).size, count + spares.length);
      if (wanted) assert.ok(roles.includes(wanted), `${wanted} at ${count}`);
      const mafia = roles.filter((r) => ROLES[r].side === 'mafia').length;
      assert.ok(mafia >= 2 && mafia < count / 2 - 1);
      assert.ok(roles.filter((r) => ROLES[r].team === 'killer').length <= 1);
      assert.ok(spares.length >= 2 && spares.every((r) => TOWN_ROLES.includes(r as never)));
    }
  }
  assert.notDeepEqual(mixedTable(12, 1).roles, mixedTable(12, 2).roles);
});

test('the Tracker, Detective, Gunsmith and Spy learn what really happened', () => {
  const s = cast('Tracker', 'Detective', 'Gunsmith', 'Spy');
  const [mafioso, villager, sheriff] = [seat(s, 'Mafioso'), seat(s, 'Villager'), seat(s, 'Sheriff')];
  playNight(s, { 0: mafioso, 1: sheriff, 2: villager, [mafioso]: villager });
  assert.deepEqual(finding(s, 0), { by: 'Tracker', visited: villager });
  assert.deepEqual(finding(s, 1), { by: 'Detective', active: false });
  assert.deepEqual(finding(s, 2), { by: 'Gunsmith', armed: false });
  assert.deepEqual(finding(s, 3), { by: 'Spy', visited: [villager] });
});

test('a Bodyguard dies in place of whoever they guard, and takes the attacker along', () => {
  const s = cast('Bodyguard', 'Godfather', 'Framer');
  const villager = seat(s, 'Villager');
  playNight(s, { 0: villager, [seat(s, 'Mafioso')]: villager });
  assert.ok(alive(s, villager));
  assert.deepEqual(eventsOf(s, 'death').map((e) => [e.role, e.causes]), [['Bodyguard', ['guarding']], ['Mafioso', ['bodyguard']]]);
});

test('a jailed player can neither act nor be attacked', () => {
  const s = cast('Jailer');
  const sheriff = seat(s, 'Sheriff');
  playNight(s, { 0: sheriff, [sheriff]: 0, [seat(s, 'Mafioso')]: sheriff });
  assert.ok(alive(s, sheriff));
  assert.equal(finding(s, sheriff), undefined);
});

test('a locked house keeps everyone out', () => {
  const s = cast('Locksmith', 'Tracker');
  const [mafioso, villager, sheriff] = [seat(s, 'Mafioso'), seat(s, 'Villager'), seat(s, 'Sheriff')];
  playNight(s, { 0: villager, 1: mafioso, [mafioso]: villager, [sheriff]: villager });
  assert.ok(alive(s, villager));
  assert.equal(finding(s, sheriff), undefined);
  assert.deepEqual(finding(s, 1), { by: 'Tracker', visited: null });
});

test('a Veteran on alert survives and shoots every visitor, and runs out of alerts', () => {
  const s = cast('Veteran', 'Godfather', 'Framer');
  playNight(s, { 0: 0, [seat(s, 'Mafioso')]: 0, [seat(s, 'Sheriff')]: 0 });
  assert.ok(alive(s, 0));
  assert.deepEqual(eventsOf(s, 'death').map((e) => e.role).sort(), ['Mafioso', 'Sheriff']);
  assert.equal(s.players[0]!.charges, 2);
});

test("an Alchemist's killer dies with them, and a Blacksmith survives the first attack", () => {
  const s = cast('Godfather', 'Framer');
  const [mafioso, smith, alchemist] = [seat(s, 'Mafioso'), seat(s, 'Blacksmith'), seat(s, 'Alchemist')];
  playNight(s, { [mafioso]: smith });
  assert.ok(alive(s, smith));
  nominate(s, null);
  playNight(s, { [mafioso]: alchemist });
  assert.deepEqual(eventsOf(s, 'death').map((e) => [e.role, e.causes]).sort(), [['Alchemist', ['mafia']], ['Mafioso', ['explosion']]]);
});

test('poison is announced, kills a night later, and a Doctor can cure it', () => {
  for (const cured of [false, true]) {
    const s = cast('Poisoner');
    const [villager, doctor] = [seat(s, 'Villager'), seat(s, 'Doctor')];
    playNight(s, { 0: villager });
    assert.deepEqual(eventsOf(s, 'ill').map((e) => e.player), [villager]);
    nominate(s, null);
    playNight(s, cured ? { [doctor]: villager } : {});
    assert.equal(alive(s, villager), cured);
  }
});

test('a silenced player misses the discussion but can still vote', () => {
  const s = cast('Silencer');
  const sheriff = seat(s, 'Sheriff');
  playNight(s, { 0: sheriff });
  assert.ok(s.phase.kind === 'discussion' && !s.phase.queue.includes(sheriff));
  nominate(s, null);
  assert.ok(eventsOf(s, 'nominated').some((e) => e.player === sheriff));
});

test('the Consigliere, Janitor, Scout and Lawyer serve the Mafia', () => {
  const s = cast('Consigliere', 'Janitor', 'Scout', 'Lawyer', 'Tracker', 'Detective', 'Psychic', 'Spy');
  const [mafioso, villager, sheriff, doctor] = [seat(s, 'Mafioso'), seat(s, 'Villager'), seat(s, 'Sheriff'), seat(s, 'Doctor')];
  playNight(s, { 0: sheriff, 1: villager, 2: villager, 3: mafioso, [mafioso]: villager, [sheriff]: mafioso, [doctor]: sheriff });
  assert.equal(mafiaSees(s, 'Consigliere')?.role, 'Sheriff');
  assert.deepEqual(mafiaSees(s, 'Scout')?.visitors, [1, mafioso]);
  assert.deepEqual(finding(s, sheriff), { by: 'Sheriff', suspicious: false });
  assert.equal(eventsOf(s, 'death')[0]!.willDestroyed, true);
});

test('a Goon takes over once the killers above them are gone', () => {
  const s = cast('Goon', 'Tracker', 'Spy');
  playNight(s);
  assert.equal(pending(s).some((d) => d.player === 0), false);
  execute(s, seat(s, 'Mafioso'));
  playNight(s, { 0: seat(s, 'Villager') });
  assert.equal(alive(s, seat(s, 'Villager')), false);
});

test('the Mayor proves themselves once, then votes three times over', () => {
  const s = cast();
  const mayor = seat(s, 'Mayor');
  const villager = seat(s, 'Villager');
  playNight(s);
  while (s.phase.kind === 'discussion') {
    const { player } = pending(s)[0]!;
    if (player === villager) assert.throws(() => submit(s, player, { kind: 'speak', statements: [{ type: 'reveal' }] }), /only the Mayor/);
    submit(s, player, { kind: 'speak', statements: player === mayor ? [{ type: 'reveal' }] : [] });
  }
  assert.equal(eventsOf(s, 'revealed').length, 1);
  nominate(s, villager);
  judge(s, (id) => (id === mayor ? 'guilty' : id === seat(s, 'Mafioso') || id === seat(s, 'Sheriff') ? 'innocent' : 'abstain'));
  assert.equal(alive(s, villager), false);
});

test('an Arsonist burns every doused house at once', () => {
  const s = cast('Arsonist', 'Goon', 'Tracker', 'Spy');
  const [villager, smith] = [seat(s, 'Villager'), seat(s, 'Blacksmith')];
  playNight(s, { 0: villager });
  nominate(s, null);
  playNight(s, { 0: smith });
  nominate(s, null);
  playNight(s, { 0: 0 });
  assert.deepEqual(eventsOf(s, 'death').map((e) => [e.player, e.causes]), [[villager, ['fire']], [smith, ['fire']]]);
});

test('the Mafia cannot murder a Serial Killer, and neither side has won while both live', () => {
  const s = newGame({}, ['Serial Killer', 'Mafioso', 'Godfather', 'Villager', 'Sheriff']);
  playNight(s, { 0: 3, 1: 0 });
  assert.ok(alive(s, 0));
  assert.equal(s.phase.kind, 'discussion');
  execute(s, 1);
  playNight(s, { 0: 4 });
  nominate(s, null);
  playNight(s, { 0: 2, 2: 0 });
  assert.deepEqual(s.phase, { kind: 'over', winner: 'killer' });
  assert.deepEqual(victors(s), [0]);
});

test('loners win on their own terms', () => {
  const s = cast('Executioner', 'Survivor', 'Hermit', 'Guardian', 'Sympathizer');
  const mark = s.players[0]!.mark!;
  assert.equal(ROLES[s.players[mark]!.role].side, 'town');
  playNight(s);
  execute(s, mark);
  playNight(s);
  nominate(s, 2);
  judge(s, () => 'innocent');
  nominate(s, null);
  playNight(s);
  execute(s, seat(s, 'Mafioso'));
  assert.ok(s.phase.kind === 'over' && s.phase.winner === 'town');
  const won = victors(s);
  assert.ok(won.includes(0) && won.includes(1), 'Executioner and Survivor');
  assert.ok(!won.includes(2) && !won.includes(4), 'a tried Hermit, and a Sympathizer whose side lost');
  assert.equal(won.includes(3), alive(s, s.players[3]!.mark!));
});
