import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';

const sandbox = {};
createContext(sandbox);
runInContext(readFileSync(new URL('../js/engine/core.js', import.meta.url), 'utf8'), sandbox);
runInContext(readFileSync(new URL('../js/engine/nassau.js', import.meta.url), 'utf8'), sandbox);
const eng = sandbox;

const holes = n => Array.from({ length: n }, (_, i) => i);
const course = {
  par: Array(18).fill(4),
  tees: ['Blue'],
  index: { default: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18] },
  nines: [
    { id: 'n1', press: 'pressFront', holes: holes(9) },
    { id: 'n2', press: 'pressBack', holes: holes(9).map(h => h + 9) }
  ]
};

function state(extra) {
  const players = [
    { id: 'A', hcp: '0', tee: 'Blue', box: false },
    { id: 'B', hcp: '0', tee: 'Blue', box: false }
  ];
  const scores = [Array(18).fill(4), Array(18).fill(4)];
  return Object.assign({
    course: course,
    startAt: 0,
    ninesPlayed: null,
    players: players,
    scores: scores,
    amounts: {},
    strokePct: 100,
    boxStrokePct: 100,
    playoffs: {}
  }, extra);
}

test('1st 9 and 2nd 9 follow the nine that was started', () => {
  assert.deepEqual(eng.engHolesOfNine(0, course, 0, null), holes(9));
  assert.deepEqual(eng.engHolesOfNine(1, course, 0, null), holes(9).map(h => h + 9));
  assert.equal(eng.engPlayedPair(course, 9, null)[0].holes[0], 9);
  assert.deepEqual(eng.engHolesOfNine(0, course, 9, null), holes(9).map(h => h + 9));
});

test('net strokes: A 5 receives 0 and B 12 receives 7', () => {
  const players = [
    { id: 'A', hcp: '5', tee: 'Blue' },
    { id: 'B', hcp: '12', tee: 'Blue' }
  ];
  assert.equal(eng.engStrokesReceived(players, ['A', 'B'], 'A', 100, 100), 0);
  assert.equal(eng.engStrokesReceived(players, ['A', 'B'], 'B', 100, 100), 7);
  assert.equal(eng.engStrokesOnHole(1, 7), 1);
  assert.equal(eng.engStrokesOnHole(8, 7), 0);
  const rankCourse = {
    par: Array(18).fill(4),
    indexMode: 'nineRank',
    index: { default: Array(18).fill(1) },
    nines: course.nines
  };
  const pair = eng.engPlayedPair(rankCourse, 0, null);
  assert.equal(eng.engSiAt(rankCourse, 'Blue', 0, pair), 1);
  assert.equal(eng.engSiAt(rankCourse, 'Blue', 9, pair), 2);
});

test('auto press opens on the next hole when a nine reaches 2 down', () => {
  const scores = [Array(18).fill(null), Array(18).fill(null)];
  scores[0][0] = 4; scores[1][0] = 5;
  scores[0][1] = 4; scores[1][1] = 5;
  const round = state({
    scores: scores,
    amounts: { 'A vs B': { first: 5, second: 5, overall: 5, press: 5, pressDown: 2, autoPress: true, player: {} } }
  });
  const sim = eng.engSimulateMatch(round, 'A vs B', ['A'], ['B']);
  const press = sim.legs.find(l => l.kind === 'press');
  assert.equal(press && press.from, 3);
  assert.equal(press.auto, true);
  assert.equal(eng.engPressesUsed(round, 'A vs B', ['A'], ['B'], 3, 1), 1);
});

test('turn press uses the 2nd 9 stake and does not multiply the bet', () => {
  const scores = [Array(18).fill(4), Array(18).fill(5)];
  const bet = { first: 5, second: 5, overall: 0, press: 5, turnPress: true, turnTaken: true, turnSecond: 7, autoPress: true, player: {} };
  const round = state({ scores: scores, amounts: { 'A vs B': bet } });
  assert.equal(eng.engTurnApplies(round, 'A vs B', ['A'], ['B']), true);
  const sim = eng.engSimulateMatch(round, 'A vs B', ['A'], ['B']);
  assert.equal(sim.legs.some(l => l.kind === 'press'), false);
  const paid = eng.engNassauMoney(round, 'A vs B', ['A'], ['B'], { sim: sim, void0: false, void1: false, asIs: false });
  assert.equal(paid.front, -5);
  assert.equal(paid.backAmt, 7);
  assert.equal(paid.back, -7);
  assert.equal(paid.nassau, -12);
});

test('match play closes when the lead is bigger than the holes left', () => {
  const scores = [Array(18).fill(null), Array(18).fill(null)];
  for (let h = 0; h < 10; h++) { scores[0][h] = 4; scores[1][h] = 5; }
  const round = state({ scores: scores, amounts: { 'A vs B': { first: 0, second: 0, overall: 0, press: 0, mp18: true, mp: 5, player: {} } } });
  const mp = eng.engMatchPlay(round, 'A vs B', ['A'], ['B']);
  assert.equal(mp.closed.score, 10);
  assert.equal(mp.closed.remain, 8);
  const paid = eng.engNassauMoney(round, 'A vs B', ['A'], ['B'], { sim: eng.engSimulateMatch(round, 'A vs B', ['A'], ['B']), void0: false, void1: false, asIs: false });
  assert.equal(paid.mpPay, -5);
});

test('money ledger splits a stake and keeps a running total', () => {
  const nets = eng.engSplitComp(-9, ['A'], ['B']);
  assert.equal(nets.A, 9);
  assert.equal(nets.B, -9);
  const roll = { A: 0, B: 0, C: 0, D: 0, E: 0 };
  eng.engLedgerAdd(roll, 'A', nets.A);
  eng.engLedgerAdd(roll, 'B', nets.B);
  eng.engLedgerAdd(roll, 'A', 0.015);
  assert.equal(roll.A, 9.02);
  assert.equal(roll.C, 0);
  const pays = eng.engFewestPayments(roll);
  assert.equal(pays.length, 1);
  assert.equal(pays[0].payer, 'B');
  assert.equal(pays[0].payee, 'A');
  assert.equal(pays[0].amt, 9);
});
