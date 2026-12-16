var syncOn = false;
var syncSeen = null;
var syncTimer = 0;

function syncNowIso() { return new Date().toISOString(); }
function syncRead(key, fallback) {
  try { return JSON.parse(storageLoad(key) || ''); } catch (e) { return fallback; }
}
function syncWrite(key, value) { storageSave(key, JSON.stringify(value)); }
function syncTimes() { return syncRead('golf-hole-times', {}) || {}; }
function syncDeleted() { return syncRead('golf-sync-deleted', []) || []; }
function syncShow(mode) {
  var el = document.getElementById('syncStatus');
  if (!el) return;
  if (mode === 'hidden') { el.hidden = true; el.textContent = ''; return; }
  el.hidden = false;
  el.textContent = mode === 'synced' ? 'Synced' : mode === 'syncing' ? 'Syncing' : 'Offline, will sync';
}
function syncStamp(key) { storageSave(key, syncNowIso()); }
function syncTouchHole(roundId, hole) {
  if (!roundId || hole == null || hole < 0) return;
  var all = syncTimes();
  if (!all[roundId]) all[roundId] = {};
  all[roundId][String(hole)] = syncNowIso();
  syncWrite('golf-hole-times', all);
}
function syncRememberDelete(id) {
  if (!id) return;
  var ids = syncDeleted();
  if (ids.indexOf(id) < 0) ids.push(id);
  syncWrite('golf-sync-deleted', ids);
}
function syncNoteArchive(list) {
  var ids = (list || []).map(function (r) { return r && r.id; }).filter(Boolean);
  if (syncSeen) {
    syncSeen.forEach(function (id) { if (ids.indexOf(id) < 0) syncRememberDelete(id); });
  }
  syncSeen = ids;
}
function syncHoleColumn(round, hole) {
  var scores = (round.scores || []).map(function (row) { return row ? row[hole] : null; });
  var marks = (round.marks || []).map(function (row) { return row ? row[hole] : null; });
  return { scores: scores, marks: marks };
}
function syncApplyColumn(round, hole, cell) {
  (cell.scores || []).forEach(function (score, i) {
    if (!round.scores[i]) round.scores[i] = [];
    round.scores[i][hole] = score;
  });
  (cell.marks || []).forEach(function (mark, i) {
    if (!round.marks) round.marks = [];
    if (!round.marks[i]) round.marks[i] = [];
    round.marks[i][hole] = mark;
  });
}
function syncPick(localTime, serverTime) {
  if (!serverTime) return 'local';
  if (!localTime) return 'server';
  if (localTime > serverTime) return 'local';
  if (serverTime > localTime) return 'server';
  return 'tie';
}
function syncMergeRound(local, remote) {
  var round = JSON.parse(JSON.stringify(local || remote.round || {}));
  if (!round.scores) round.scores = [];
  var times = (syncTimes()[round.id] || {});
  var remoteHoles = remote && remote.holes || {};
  Object.keys(remoteHoles).forEach(function (hole) {
    var pick = syncPick(times[hole], remoteHoles[hole] && remoteHoles[hole].updatedAt);
    if (pick === 'server') {
      syncApplyColumn(round, Number(hole), remoteHoles[hole]);
      times[hole] = remoteHoles[hole].updatedAt;
    }
  });
  var all = syncTimes();
  all[round.id] = times;
  syncWrite('golf-hole-times', all);
  return round;
}
async function syncJson(url, options) {
  var res = await fetch(url, options || {});
  if (!res.ok) throw new Error('sync');
  var type = res.headers.get('content-type') || '';
  if (type.indexOf('application/json') < 0) throw new Error('sync');
  return res.json();
}
function syncBody(round) {
  var times = syncTimes()[round.id] || {};
  var holes = {};
  (round.scores || []).forEach(function (row) {
    (row || []).forEach(function (score, hole) {
      if (score == null && !(round.marks && round.marks[0] && round.marks[0][hole])) return;
      if (!times[String(hole)]) times[String(hole)] = syncNowIso();
      holes[String(hole)] = Object.assign({ updatedAt: times[String(hole)] }, syncHoleColumn(round, hole));
    });
  });
  var all = syncTimes();
  all[round.id] = times;
  syncWrite('golf-hole-times', all);
  return { round: round, holes: holes, updatedAt: syncNowIso() };
}
async function syncPutRound(round) {
  await syncJson('api/rounds/' + encodeURIComponent(round.id), {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(syncBody(round))
  });
}
async function syncPutHole(round, hole) {
  var times = syncTimes()[round.id] || {};
  var cell = syncHoleColumn(round, hole);
  cell.updatedAt = times[String(hole)] || syncNowIso();
  await syncJson('api/rounds/' + encodeURIComponent(round.id) + '/holes/' + hole, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(cell)
  });
}
async function syncPutPlayers(force) {
  var at = storageLoad('golf-players-at') || '';
  if (!force && !at) syncStamp('golf-players-at');
  var players = syncRead('golf-players', []);
  await syncJson('api/players', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ players: players, updatedAt: storageLoad('golf-players-at') || syncNowIso() })
  });
}
async function syncPutTotals(force) {
  if (!force && !storageLoad('golf-totals-at')) syncStamp('golf-totals-at');
  await syncJson('api/totals', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      totals: syncRead('golf-year-totals', {}),
      moneyStart: storageLoad('golf-money-start') || '',
      updatedAt: storageLoad('golf-totals-at') || syncNowIso()
    })
  });
}
function syncApplyPlayers(remote) {
  var localAt = storageLoad('golf-players-at') || '';
  var pick = syncPick(localAt, remote && remote.updatedAt);
  if (pick === 'server' && remote) {
    syncWrite('golf-players', remote.players || []);
    if (remote.updatedAt) storageSave('golf-players-at', remote.updatedAt);
  }
}
function syncApplyTotals(remote) {
  var localAt = storageLoad('golf-totals-at') || '';
  var pick = syncPick(localAt, remote && remote.updatedAt);
  if (pick === 'server' && remote) {
    syncWrite('golf-year-totals', remote.totals || {});
    if (remote.moneyStart) storageSave('golf-money-start', remote.moneyStart);
    if (remote.updatedAt) storageSave('golf-totals-at', remote.updatedAt);
  }
}
async function syncExchange() {
  var remoteRounds = await syncJson('api/rounds');
  var remotePlayers = await syncJson('api/players');
  var remoteTotals = await syncJson('api/totals');
  var local = [];
  try { local = JSON.parse(storageLoad('golf-rounds') || '[]'); } catch (e) { local = []; }
  if (!Array.isArray(local)) local = [];
  var deleted = syncDeleted();
  var server = (remoteRounds.rounds || []).filter(function (r) { return r && deleted.indexOf(r.id) < 0; });
  if (!server.length && local.length) {
    for (var i = 0; i < local.length; i++) if (local[i] && local[i].id) await syncPutRound(local[i]);
    await syncPutPlayers(true);
    await syncPutTotals(true);
    for (var d = 0; d < deleted.length; d++) {
      try { await syncJson('api/rounds/' + encodeURIComponent(deleted[d]), { method: 'DELETE' }); } catch (e) {}
    }
    return;
  }
  var byId = {};
  local.forEach(function (round) { if (round && round.id) byId[round.id] = round; });
  var merged = local.slice();
  for (var s = 0; s < server.length; s++) {
    var remote = server[s];
    var have = byId[remote.id];
    var next = syncMergeRound(have || remote.round, remote);
    if (have) {
      var at = merged.findIndex(function (r) { return r && r.id === remote.id; });
      if (at >= 0) merged[at] = next;
    } else merged.unshift(next);
    var times = syncTimes()[remote.id] || {};
    var holes = remote.holes || {};
    var holeNames = Object.keys(times);
    for (var h = 0; h < holeNames.length; h++) {
      if (syncPick(times[holeNames[h]], holes[holeNames[h]] && holes[holeNames[h]].updatedAt) === 'local') {
        await syncPutHole(next, Number(holeNames[h]));
      }
    }
  }
  storageSave('golf-rounds', JSON.stringify(merged));
  syncApplyPlayers(remotePlayers);
  syncApplyTotals(remoteTotals);
  if (syncPick(storageLoad('golf-players-at') || '', remotePlayers.updatedAt) === 'local') await syncPutPlayers(false);
    if (syncPick(storageLoad('golf-totals-at') || '', remoteTotals.updatedAt) === 'local') await syncPutTotals(false);
  var serverIds = server.map(function (r) { return r.id; });
  for (var n = 0; n < merged.length; n++) {
    if (merged[n] && merged[n].id && serverIds.indexOf(merged[n].id) < 0) await syncPutRound(merged[n]);
  }
  for (var x = 0; x < deleted.length; x++) {
    await syncJson('api/rounds/' + encodeURIComponent(deleted[x]), { method: 'DELETE' });
  }
  if (deleted.length) syncWrite('golf-sync-deleted', []);
}
async function syncRun() {
  if (!syncOn || !navigator.onLine) { if (syncOn) syncShow('offline'); return; }
  syncShow('syncing');
  try {
    await syncExchange();
    syncShow('synced');
  } catch (e) {
    syncShow('offline');
  }
}
function syncAfterSave() {
  if (!syncOn) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncRun, 400);
}
async function syncBoot() {
  if (!syncSeen) {
    try { syncSeen = (JSON.parse(storageLoad('golf-rounds') || '[]') || []).map(function (r) { return r && r.id; }).filter(Boolean); } catch (e) { syncSeen = []; }
  }
  if (!navigator.onLine) return;
  var me;
  try { me = await fetch('api/me', { headers: { accept: 'application/json' } }); } catch (e) { return; }
  if (!me.ok) return;
  var type = me.headers.get('content-type') || '';
  if (type.indexOf('application/json') < 0) return;
  syncOn = true;
  syncRun();
}
window.addEventListener('online', function () { syncBoot(); });
