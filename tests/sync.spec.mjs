import { expect, test } from '@playwright/test';

function json(body) {
  return { status: 200, contentType: 'application/json', body: JSON.stringify(body) };
}

async function mockSync(page, store) {
  await page.route('**/sw.js', (route) => route.abort());
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith('/api/me')) return route.fulfill(json({ ok: true }));
    if (path.endsWith('/api/players')) {
      if (req.method() === 'PUT') store.players = req.postDataJSON();
      return route.fulfill(json({ players: [], updatedAt: '' }));
    }
    if (path.endsWith('/api/totals')) {
      if (req.method() === 'PUT') store.totals = req.postDataJSON();
      return route.fulfill(json({ totals: {}, moneyStart: '', updatedAt: '' }));
    }
    const hole = path.match(/\/api\/rounds\/([^/]+)\/holes\/(\d+)$/);
    if (hole) {
      if (store.failHole) return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"down"}' });
      store.holes.push(req.postDataJSON());
      return route.fulfill(json(Object.assign({ kept: false }, req.postDataJSON())));
    }
    const one = path.match(/\/api\/rounds\/([^/]+)$/);
    if (one && req.method() === 'PUT') {
      const body = req.postDataJSON();
      store.rounds.push(body);
      return route.fulfill(json({ id: one[1], round: body.round, holes: body.holes || {}, updatedAt: body.updatedAt }));
    }
    if (one && req.method() === 'DELETE') return route.fulfill(json({ ok: true }));
    if (path.endsWith('/api/rounds')) return route.fulfill(json({ rounds: store.server }));
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
}

test('first sign-in uploads rounds already on this phone', async ({ page }) => {
  const store = { rounds: [], holes: [], server: [] };
  await mockSync(page, store);
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('golf-rounds', JSON.stringify([{
      id: 'round-a',
      course: 'Wood Ranch',
      when: '2024-06-01T12:00:00',
      players: [{ id: 'A', name: 'Player A', initials: 'A' }],
      scores: [[4, 4, 4]],
      auto: false
    }]));
  });
  await page.reload();
  await expect.poll(() => store.rounds.length).toBe(1);
  expect(store.rounds[0].round.id).toBe('round-a');
  expect(store.rounds[0].round.players[0].id).toBe('A');
  await expect(page.locator('#syncStatus')).toHaveText('Synced');
  const kept = await page.evaluate(() => localStorage.getItem('golf-rounds'));
  expect(kept).toContain('round-a');
});

test('an offline score syncs later and a failed sync leaves the phone copy', async ({ page }) => {
  const store = { rounds: [], holes: [], server: [], failHole: false };
  await mockSync(page, store);
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('golf-rounds', JSON.stringify([{
      id: 'round-a',
      course: 'Wood Ranch',
      players: [{ id: 'A', name: 'Player A', initials: 'A' }],
      scores: [[4]],
      auto: false
    }]));
    localStorage.setItem('golf-hole-times', JSON.stringify({ 'round-a': { '0': '2024-06-01T00:00:00.000Z' } }));
  });
  await page.reload();
  await expect.poll(() => store.rounds.length).toBe(1);
  store.server = [{
    id: 'round-a',
    round: { id: 'round-a', players: [{ id: 'A' }], scores: [[4]] },
    holes: { '0': { scores: [4], marks: [], updatedAt: '2024-06-01T00:00:00.000Z' } },
    updatedAt: '2024-06-01T00:00:00.000Z'
  }];
  store.failHole = true;
  await page.context().setOffline(true);
  await page.evaluate(() => {
    const list = JSON.parse(localStorage.getItem('golf-rounds'));
    list[0].scores[0][0] = 3;
    localStorage.setItem('golf-rounds', JSON.stringify(list));
    const times = JSON.parse(localStorage.getItem('golf-hole-times'));
    times['round-a']['0'] = '2024-06-02T00:00:00.000Z';
    localStorage.setItem('golf-hole-times', JSON.stringify(times));
  });
  await page.context().setOffline(false);
  await page.evaluate(() => syncBoot());
  await expect(page.locator('#syncStatus')).toHaveText('Offline, will sync');
  const during = await page.evaluate(() => JSON.parse(localStorage.getItem('golf-rounds'))[0].scores[0][0]);
  expect(during).toBe(3);
  store.failHole = false;
  await page.evaluate(() => syncBoot());
  await expect.poll(() => store.holes.length).toBeGreaterThan(0);
  expect(store.holes[0].scores[0]).toBe(3);
  expect(store.holes[0].updatedAt).toBe('2024-06-02T00:00:00.000Z');
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('golf-rounds'))[0].scores[0][0]);
  expect(after).toBe(3);
});
