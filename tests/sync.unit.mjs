import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';

const sandbox = {
  localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  document: { getElementById() { return null; } },
  navigator: { onLine: true },
  fetch() { return Promise.resolve({ ok: false, headers: { get() { return ''; } } }); },
  setTimeout,
  clearTimeout,
  addEventListener() {}
};
sandbox.window = sandbox;
createContext(sandbox);
runInContext(readFileSync(new URL('../js/storage.js', import.meta.url), 'utf8'), sandbox);
runInContext(readFileSync(new URL('../js/sync.js', import.meta.url), 'utf8'), sandbox);

test('a newer hole time wins and an older one does not', () => {
  assert.equal(sandbox.syncPick('2024-06-02T00:00:00.000Z', '2024-06-01T00:00:00.000Z'), 'local');
  assert.equal(sandbox.syncPick('2024-06-01T00:00:00.000Z', '2024-06-02T00:00:00.000Z'), 'server');
  assert.equal(sandbox.syncPick('2024-06-01T00:00:00.000Z', '2024-06-01T00:00:00.000Z'), 'tie');
  assert.equal(sandbox.syncPick('', '2024-06-01T00:00:00.000Z'), 'server');
});

test('merging a round keeps the newer score on each hole', () => {
  const saved = {};
  sandbox.storageSave = (key, value) => { saved[key] = value; return true; };
  sandbox.storageLoad = (key) => saved[key] || null;
  sandbox.syncWrite('golf-hole-times', { 'round-a': { '0': '2024-06-02T00:00:00.000Z', '1': '2024-06-01T00:00:00.000Z' } });
  const local = { id: 'round-a', scores: [[5, 4]], marks: [[{}, {}]] };
  const remote = {
    id: 'round-a',
    round: { id: 'round-a', scores: [[3, 6]], marks: [[{}, {}]] },
    holes: {
      '0': { scores: [3], marks: [{}], updatedAt: '2024-06-01T00:00:00.000Z' },
      '1': { scores: [6], marks: [{}], updatedAt: '2024-06-03T00:00:00.000Z' }
    }
  };
  const merged = sandbox.syncMergeRound(local, remote);
  assert.equal(merged.scores[0][0], 5);
  assert.equal(merged.scores[0][1], 6);
});
