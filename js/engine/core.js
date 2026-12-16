function engCourseNines(course) {
  const listed = course && course.nines;
  if (Array.isArray(listed) && listed.filter(n => n && Array.isArray(n.holes) && n.holes.length).length >= 2) {
    return listed.filter(n => n && Array.isArray(n.holes) && n.holes.length).map((n, i) => ({
      id: n.id || ('n' + (i + 1)),
      name: n.name || '',
      press: n.press || '',
      holes: n.holes.map(Number)
    }));
  }
  const count = (course && course.par || []).length;
  const built = [];
  for (let start = 0; start < count; start += 9) {
    const holes = [];
    for (let h = start; h < Math.min(start + 9, count); h++) holes.push(h);
    if (holes.length) built.push({ id: 'n' + (built.length + 1), name: '', press: built.length === 1 ? 'pressBack' : 'pressFront', holes: holes });
  }
  return built.length >= 2 ? built : [{ id: 'n1', name: '', press: 'pressFront', holes: [0,1,2,3,4,5,6,7,8] }, { id: 'n2', name: '', press: 'pressBack', holes: [9,10,11,12,13,14,15,16,17] }];
}
function engHoleCount(course) { return (course && course.par || []).length || 18; }
function engClampStart(n, span) {
  n = Number(n);
  return n >= 0 && n < span ? n : 0;
}
function engNineById(nines, id) { return (nines || []).find(n => n.id === id) || null; }
function engNineOfHole(nines, h) { return (nines || []).find(n => n.holes.indexOf(h) >= 0) || null; }
function engPlayedPair(course, startAt, ninesPlayed) {
  const all = engCourseNines(course);
  const start = engClampStart(startAt, engHoleCount(course));
  const startNine = engNineOfHole(all, start) || all[0];
  const saved = Array.isArray(ninesPlayed) ? ninesPlayed : null;
  let first = null;
  let second = null;
  if (saved && saved.length === 2) {
    const a = engNineById(all, saved[0]);
    const b = engNineById(all, saved[1]);
    if (a && b && a.id !== b.id) {
      if (a.holes.indexOf(start) >= 0) { first = a; second = b; }
      else if (b.holes.indexOf(start) >= 0) { first = b; second = a; }
    }
  }
  if (!first) {
    first = startNine;
    const kept = saved && engNineById(all, saved[1]);
    second = kept && kept.id !== first.id ? kept : all.find(n => n.id !== first.id);
  }
  if (!second) second = all.find(n => n.id !== first.id) || first;
  return [first, second];
}
function engPressKey(nine, nines) {
  if (nine && nine.press) return nine.press;
  const idx = (nines || []).findIndex(n => nine && n.id === nine.id);
  if (idx === 1) return 'pressBack';
  if (idx > 1) return 'press_' + (nine && nine.id ? nine.id : idx);
  return 'pressFront';
}
function engPlayedHoles(pair) {
  const holes = pair[0].holes.concat(pair[1].holes);
  return holes.filter((h, i) => holes.indexOf(h) === i).sort((a, b) => a - b);
}
function engPlayOrder(course, startAt, ninesPlayed) {
  const pair = engPlayedPair(course, startAt, ninesPlayed);
  const first = pair[0].holes;
  const second = pair[1].holes;
  const start = engClampStart(startAt, engHoleCount(course));
  const i = first.indexOf(start);
  if (i < 0) return first.concat(second);
  return first.slice(i).concat(second, first.slice(0, i));
}
function engSegmentIndex(h, pair) { return pair[0].holes.indexOf(h) >= 0 ? 0 : 1; }
function engHolesOfNine(seg, course, startAt, ninesPlayed) {
  const pair = engPlayedPair(course, startAt, ninesPlayed);
  return engPlayOrder(course, startAt, ninesPlayed).filter(h => engSegmentIndex(h, pair) === seg);
}
function engSameCardNine(h, from0, pair) {
  return (pair[0].holes.indexOf(h) >= 0) === (pair[0].holes.indexOf(from0) >= 0);
}
function engHolesFrom(from0, allDay, course, startAt, ninesPlayed) {
  const order = engPlayOrder(course, startAt, ninesPlayed);
  const i = order.indexOf(from0);
  if (i < 0) return [];
  const rest = order.slice(i);
  if (allDay) return rest;
  const pair = engPlayedPair(course, startAt, ninesPlayed);
  return rest.filter(h => engSameCardNine(h, from0, pair));
}
function engNextPressStart(h, leg, allDay, course, startAt, ninesPlayed) {
  const order = engPlayOrder(course, startAt, ninesPlayed);
  const pos = order.indexOf(h);
  if (pos < 0) return null;
  if (allDay) return pos + 1 < order.length ? order[pos + 1] : null;
  const from0 = leg.from - 1;
  const pair = engPlayedPair(course, startAt, ninesPlayed);
  for (let k = pos + 1; k < order.length; k++) if (engSameCardNine(order[k], from0, pair)) return order[k];
  return null;
}
function engIndexFor(course, tee) {
  const table = (course && course.index) || {};
  if (tee && table[tee]) return table[tee];
  if (table.default) return table.default;
  const fallback = ((course && course.tees) || []).find(t => table[t]);
  return (fallback && table[fallback]) || table.default;
}
function engSiAt(course, tee, h, pair) {
  const table = engIndexFor(course, tee) || [];
  const raw = Number(table[h]) || 0;
  if (!raw || !course || course.indexMode !== 'nineRank') return raw;
  if (pair && pair[0] && pair[0].holes.indexOf(h) >= 0) return raw * 2 - 1;
  if (pair && pair[1] && pair[1].holes.indexOf(h) >= 0) return raw * 2;
  return raw;
}
function engHcpNum(p) { return Number(String(p && p.hcp != null ? p.hcp : 0).replace('+', '-')) || 0; }
function engRoundHalfUp(n) { return Math.floor(n + 0.5); }
function engCourseHandicap(p) { return engHcpNum(p || { hcp: 0 }); }
function engPlayingHandicap(p, pct) { return engRoundHalfUp(engCourseHandicap(p) * pct / 100); }
function engStrokePctForMatch(players, ids, pct, boxPct) {
  const box = (players || []).filter(p => p.box).map(p => p.id);
  if (box.length === 2 && ids && ids.length === 4 && box.every(id => ids.indexOf(id) >= 0)) return boxPct;
  return pct;
}
function engStrokesReceived(players, ids, id, pct, boxPct) {
  const list = ids && ids.length ? ids : [id];
  const use = engStrokePctForMatch(players, list, pct, boxPct);
  const value = pid => engPlayingHandicap((players || []).find(p => p.id === pid) || { hcp: 0 }, use);
  return value(id) - Math.min(...list.map(value));
}
function engStrokesOnHole(strokeIndex, strokes) {
  const n = Math.abs(strokes || 0);
  if (!n || !strokeIndex) return 0;
  const full = Math.floor(n / 18);
  const extra = n % 18;
  const rank = strokes > 0 ? strokeIndex : (19 - strokeIndex);
  const count = full + (rank <= extra ? 1 : 0);
  return strokes > 0 ? count : -count;
}
function engHoleNet(state, i, h, ids) {
  const g = state.scores[i][h];
  if (g === 'X' || g == null) return 99;
  const player = state.players[i];
  const pair = engPlayedPair(state.course, state.startAt, state.ninesPlayed);
  const n = ids ? engStrokesOnHole(engSiAt(state.course, player.tee, h, pair), engStrokesReceived(state.players, ids, player.id, state.strokePct, state.boxStrokePct)) : 0;
  return g - n;
}
function engSideNet(state, ids, h, all) {
  const match = all || ids;
  const nets = ids.map(id => {
    const i = (state.players || []).findIndex(p => p.id === id);
    return i < 0 ? 99 : engHoleNet(state, i, h, match);
  });
  return Math.min(...nets);
}
function engGrossNet(state, id, h, gross, ids) {
  const i = (state.players || []).findIndex(p => p.id === id);
  if (i < 0) return 99;
  const g = gross ? gross[id] : null;
  if (g == null || g === '' || g === 'X') return 99;
  const pair = engPlayedPair(state.course, state.startAt, state.ninesPlayed);
  const n = engStrokesOnHole(engSiAt(state.course, state.players[i].tee, h, pair), engStrokesReceived(state.players, ids, id, state.strokePct, state.boxStrokePct));
  return Number(g) - n;
}
function engBestGross(state, ids, h, gross, all) {
  return Math.min(...ids.map(id => engGrossNet(state, id, h, gross, all)));
}
function engSplitComp(amount, a, b) {
  const nets = {};
  a.concat(b).forEach(id => { nets[id] = 0; });
  const v = Math.round((Number(amount) || 0) * 100) / 100;
  if (!v) return nets;
  const winners = v < 0 ? a : b;
  const losers = v < 0 ? b : a;
  const share = Math.abs(v) / winners.length;
  losers.forEach(from => winners.forEach(to => {
    nets[from] -= share;
    nets[to] += share;
  }));
  return nets;
}
function engLedgerAdd(roll, id, amount) {
  roll[id] = Math.round(((roll[id] || 0) + (Number(amount) || 0)) * 100) / 100;
  return roll[id];
}
function engFewestPayments(roll) {
  const debtors = [];
  const creditors = [];
  Object.keys(roll || {}).forEach(id => {
    const cents = Math.round((Number(roll[id]) || 0) * 100);
    if (cents < 0) debtors.push({ id: id, cents: -cents });
    else if (cents > 0) creditors.push({ id: id, cents: cents });
  });
  const byAmt = (x, y) => y.cents - x.cents || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
  debtors.sort(byAmt);
  creditors.sort(byAmt);
  const out = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].cents, creditors[j].cents);
    if (pay) out.push({ payer: debtors[i].id, payee: creditors[j].id, amt: pay / 100 });
    debtors[i].cents -= pay;
    creditors[j].cents -= pay;
    if (!debtors[i].cents) i += 1;
    if (!creditors[j].cents) j += 1;
  }
  return out;
}
