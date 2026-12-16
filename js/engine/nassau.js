function engAmountFor(amounts, name) {
  if (amounts && amounts[name]) return amounts[name];
  const key = Object.keys(amounts || {}).find(k => k.toUpperCase() === name.toUpperCase());
  return key ? amounts[key] : null;
}
function engAutoPressOn(bet) {
  if (!bet) return true;
  if (bet.autoPress != null) return !!bet.autoPress;
  const mode = bet.pressMode || 'auto';
  return mode !== 'off' && mode !== 'manual';
}
function engPressModeOf(bet) {
  if (engAutoPressOn(bet)) return 'auto';
  return bet && bet.pressMode === 'off' ? 'off' : 'manual';
}
function engPressDownN(bet) {
  const n = Number(bet && bet.pressDown);
  return n >= 1 ? n : 2;
}
function engPressCap(bet) {
  if (!bet || bet.maxPresses == null || bet.maxPresses === '') return null;
  const n = Number(bet.maxPresses);
  return n >= 1 ? n : null;
}
function engPressesOnNine(legs, seg) {
  return legs.filter(l => l.kind === 'press' && l.seg === seg).length;
}
function engPressAmt(state, bet, hole1) {
  const fallback = Number(bet && bet.press) || 0;
  const nines = engCourseNines(state.course);
  const key = engPressKey(engNineOfHole(nines, hole1 - 1), nines);
  const raw = bet && bet[key] != null ? bet[key] : fallback;
  return Number(raw) || 0;
}
function engIsAllDayBet(bet) {
  return !!bet && !Number(bet.first) && !Number(bet.second) && Number(bet.overall) > 0;
}
function engOrder(state) { return engPlayOrder(state.course, state.startAt, state.ninesPlayed); }
function engPair(state) { return engPlayedPair(state.course, state.startAt, state.ninesPlayed); }
function engManualPresses(state, bet) {
  const out = [];
  (bet && bet.offers || []).forEach(o => {
    if (o && o.status === 'yes') out.push({ from: Number(o.from), by: o.by });
  });
  (bet && bet.manual || []).forEach(h => {
    if (!out.some(o => o.from === Number(h))) out.push({ from: Number(h), by: '' });
  });
  const holes = engPlayedHoles(engPair(state));
  return out.filter(o => holes.indexOf(o.from - 1) >= 0);
}
function engHoleReady(state, ids, h) {
  return (ids || []).every(id => {
    const i = (state.players || []).findIndex(p => p.id === id);
    return i >= 0 && state.scores[i] && state.scores[i][h] != null;
  });
}
function engSimulateMatch(state, name, a, b) {
  const bet = engAmountFor(state.amounts, name) || { first: 0, second: 0, overall: 0, press: 0, player: {} };
  const allDay = engIsAllDayBet(bet);
  const auto = engAutoPressOn(bet) && !(bet && bet.turnPress);
  const N = engPressDownN(bet);
  const cap = engPressCap(bet);
  const order = engOrder(state);
  const pair = engPair(state);
  const legs = [0, 1].map(seg => {
    const holes = engHolesOfNine(seg, state.course, state.startAt, state.ninesPlayed);
    return {
      kind: 'nine', seg: seg, from: holes.length ? holes[0] + 1 : 1, holes: holes,
      score: 0, played: false, cells: {}, auto: false, manual: false
    };
  });
  if (cap == null && !(bet && bet.turnPress)) {
    engManualPresses(state, bet).forEach(o => {
      const from0 = o.from - 1;
      legs.push({
        kind: 'press', seg: engSegmentIndex(from0, pair), from: o.from, by: o.by, auto: false, manual: true,
        holes: engHolesFrom(from0, allDay, state.course, state.startAt, state.ninesPlayed), score: 0, played: false, cells: {}
      });
    });
  }
  order.forEach(h => {
    if (cap != null && !(bet && bet.turnPress)) {
      engManualPresses(state, bet).filter(o => o.from === h + 1).forEach(o => {
        const from0 = o.from - 1;
        const seg = engSegmentIndex(from0, pair);
        if (engPressesOnNine(legs, seg) >= cap) return;
        legs.push({
          kind: 'press', seg: seg, from: o.from, by: o.by, auto: false, manual: true,
          holes: engHolesFrom(from0, allDay, state.course, state.startAt, state.ninesPlayed), score: 0, played: false, cells: {}
        });
      });
    }
    const ids = a.concat(b);
    if (!engHoleReady(state, ids, h)) return;
    const an = engSideNet(state, a, h, ids), bn = engSideNet(state, b, h, ids);
    const r = an < bn ? 1 : an > bn ? -1 : 0;
    const born = [];
    const n = legs.length;
    for (let i = 0; i < n; i++) {
      const leg = legs[i];
      if (leg.holes.indexOf(h) < 0) continue;
      leg.score += r;
      leg.played = true;
      leg.cells[h] = leg.score;
      if (!auto) continue;
      if (Math.abs(leg.score) !== N || Math.abs(leg.score - r) !== N - 1) continue;
      const next = engNextPressStart(h, leg, allDay, state.course, state.startAt, state.ninesPlayed);
      if (next == null) continue;
      const from1 = next + 1;
      if (legs.some(x => x.kind === 'press' && x.auto && x.from === from1 && x.spawnedBy === leg)) continue;
      if (born.some(b => b.from1 === from1 && b.by === leg)) continue;
      born.push({ from1: from1, by: leg });
    }
    born.forEach(item => {
      const from0 = item.from1 - 1;
      const seg = engSegmentIndex(from0, pair);
      if (cap != null && engPressesOnNine(legs, seg) >= cap) return;
      legs.push({
        kind: 'press', seg: seg, from: item.from1, auto: true, manual: false, spawnedBy: item.by,
        holes: engHolesFrom(from0, allDay, state.course, state.startAt, state.ninesPlayed), score: 0, played: false, cells: {}
      });
    });
  });
  return { bet: bet, legs: legs, allDay: allDay };
}
function engResolvePlayoff(state, name, a, b) {
  const order = engOrder(state);
  const ids = a.concat(b);
  const rounds = (state.playoffs && state.playoffs[name]) || [];
  for (let i = 0; i < rounds.length; i++) {
    const h = order[i];
    if (h == null) return { pending: null };
    const gross = rounds[i].scores || {};
    if (!ids.every(id => gross[id] != null && gross[id] !== '')) return { pending: h, index: i };
    const an = engBestGross(state, a, h, gross, ids), bn = engBestGross(state, b, h, gross, ids);
    if (an === 99 || bn === 99) return { pending: h, index: i };
    if (an < bn) return { winner: 'a', hole: h, index: i };
    if (an > bn) return { winner: 'b', hole: h, index: i };
  }
  const next = order[rounds.length];
  return { pending: next == null ? null : next, index: rounds.length };
}
function engMatchPlay(state, name, a, b) {
  const order = engOrder(state);
  const ids = a.concat(b);
  let score = 0, played = 0, closed = null, last = null;
  const cells = {};
  for (const h of order) {
    if (closed) break;
    if (!engHoleReady(state, ids, h)) continue;
    const an = engSideNet(state, a, h, ids), bn = engSideNet(state, b, h, ids);
    const delta = an < bn ? 1 : an > bn ? -1 : 0;
    score += delta;
    played += 1;
    const remain = order.length - played;
    const info = { score: score, delta: delta, remain: remain, closed: false };
    if (remain > 0 && Math.abs(score) > remain) {
      info.closed = true;
      closed = { score: score, remain: remain, hole: h };
    }
    cells[h] = info;
    last = h;
  }
  const dormie = !closed && played < order.length && Math.abs(score) === (order.length - played) && (order.length - played) > 0;
  const playoff = !closed && played >= order.length && score === 0 ? engResolvePlayoff(state, name, a, b) : null;
  return { score: score, played: played, cells: cells, closed: closed, dormie: dormie, playoff: playoff, last: last };
}
function engNineLead(state, name, a, b, holeNo) {
  let sim = null;
  try { sim = engSimulateMatch(state, name, a, b); } catch (e) { sim = { legs: [] }; }
  const leg = (sim.legs || []).find(l => l.kind === 'nine' && l.seg === engSegmentIndex(holeNo, engPair(state)));
  const score = leg && leg.played ? leg.score : 0;
  const side = score > 0 ? 'b' : score < 0 ? 'a' : '';
  return { sim: sim, score: score, side: side };
}
function engPressesUsed(state, name, a, b, hole1, holeNo) {
  const info = engNineLead(state, name, a, b, holeNo);
  const hole = (hole1 || holeNo + 1) - 1;
  return (info.sim.legs || []).filter(l => l.kind === 'press' && l.seg === engSegmentIndex(hole, engPair(state))).length;
}
function engFirstNineScore(state, name, a, b) {
  let sim = null;
  try { sim = engSimulateMatch(state, name, a, b); } catch (e) { sim = { legs: [] }; }
  const front = (sim.legs || []).find(l => l.kind === 'nine' && l.seg === 0);
  return front && front.played ? front.score : 0;
}
function engTurnApplies(state, name, a, b) {
  let sim = null;
  try { sim = engSimulateMatch(state, name, a, b); } catch (e) { return false; }
  const front = (sim.legs || []).find(l => l.kind === 'nine' && l.seg === 0);
  return !!(front && front.played && front.score);
}
function engLegSettled(leg) {
  return !!(leg && leg.holes && leg.holes.length && leg.cells && leg.cells[leg.holes[leg.holes.length - 1]] != null);
}
function engNineCanPay(leg, segVoid, asStand) {
  if (segVoid || asStand) return true;
  return engLegSettled(leg);
}
function engStakeForScore(score, amt) {
  return score && amt ? (score < 0 ? amt : -amt) : 0;
}
function engNassauMoney(state, name, a, b, info) {
  info = info || {};
  const sim = info.sim || engSimulateMatch(state, name, a, b);
  const bet = sim.bet || {};
  const void0 = !!info.void0;
  const void1 = !!info.void1;
  const asIs = !!info.asIs;
  const voidAll = void0 || void1;
  const allDay = engIsAllDayBet(bet);
  const nineLeg = seg => (sim.legs || []).find(l => l.kind === 'nine' && l.seg === seg);
  const frontLeg = nineLeg(0), backLeg = nineLeg(1);
  const frontPay = engNineCanPay(frontLeg, void0, asIs);
  const backPay = engNineCanPay(backLeg, void1, asIs);
  const front = !frontPay || void0 ? 0 : engStakeForScore(frontLeg ? frontLeg.score : 0, bet.first);
  const frontScore = frontLeg && frontLeg.played ? frontLeg.score : 0;
  const backAmt = (bet.turnPress && bet.turnTaken && frontScore) ? (Number(bet.turnSecond) || 0) : (Number(bet.second) || 0);
  const back = !backPay || void1 ? 0 : engStakeForScore(backLeg ? backLeg.score : 0, backAmt);
  const pressLegs = (sim.legs || []).filter(l => l.kind === 'press').sort((x, y) => x.from - y.from || (x.manual - y.manual));
  const frontPressLegs = pressLegs.filter(p => p.seg === 0);
  const backPressLegs = pressLegs.filter(p => p.seg === 1);
  const pressPay = (leg, segVoid) => (segVoid || (allDay && voidAll) || !engNineCanPay(leg, segVoid, asIs)) ? 0 : engStakeForScore(leg.score, engPressAmt(state, bet, leg.from));
  const frontPress = frontPressLegs.map(p => pressPay(p, void0));
  const backPress = backPressLegs.map(p => pressPay(p, void1));
  const overallReady = !voidAll && (asIs || (engLegSettled(frontLeg) && engLegSettled(backLeg)));
  const overall = overallReady ? engStakeForScore((frontLeg && frontLeg.played ? frontLeg.score : 0) + (backLeg && backLeg.played ? backLeg.score : 0), bet.overall) : 0;
  let mp = null;
  let mpPay = 0;
  if (bet.mp18 && Number(bet.mp)) {
    mp = engMatchPlay(state, name, a, b);
    const stake = Number(bet.mp) || 0;
    let unit = 0;
    if (mp.closed) unit = mp.closed.score > 0 ? 1 : -1;
    else if (mp.playoff && mp.playoff.winner) unit = mp.playoff.winner === 'a' ? 1 : -1;
    else if (mp.played >= engOrder(state).length && mp.score) unit = mp.score > 0 ? 1 : -1;
    else if (asIs && mp.score) unit = mp.score > 0 ? 1 : -1;
    mpPay = voidAll ? 0 : engStakeForScore(unit, stake);
  }
  const nassau = front + frontPress.reduce((n, v) => n + v, 0) + back + backPress.reduce((n, v) => n + v, 0) + overall;
  return {
    front: front, back: back, backAmt: backAmt, frontPress: frontPress, backPress: backPress,
    frontPressLegs: frontPressLegs, backPressLegs: backPressLegs, overall: overall,
    frontPay: frontPay, backPay: backPay, overallReady: overallReady, allDay: allDay, voidAll: voidAll,
    frontLeg: frontLeg, backLeg: backLeg, mp: mp, mpPay: mpPay, nassau: nassau, bet: bet
  };
}
function engBetsAsTheyStand(state, name, a, b, stoppedAsIs) {
  if (stoppedAsIs) return true;
  if (!name || !a || !b) return false;
  const bet = engAmountFor(state.amounts, name) || {};
  if (!bet.mp18) return false;
  const mp = engMatchPlay(state, name, a, b);
  if (mp.closed || (mp.playoff && mp.playoff.winner)) return true;
  return mp.played >= engOrder(state).length && !!mp.score;
}
function engPlayoffProgress(state, name, a, b) {
  const order = engOrder(state);
  const ids = a.concat(b);
  const rounds = (state.playoffs && state.playoffs[name]) || [];
  let score = 0;
  const rows = [];
  for (let i = 0; i < rounds.length; i++) {
    const h = order[i];
    if (h == null) break;
    const gross = rounds[i].scores || {};
    if (!ids.every(id => gross[id] != null && gross[id] !== '')) break;
    const an = engBestGross(state, a, h, gross, ids), bn = engBestGross(state, b, h, gross, ids);
    if (an === 99 || bn === 99) break;
    score += an < bn ? 1 : an > bn ? -1 : 0;
    rows.push({ i: i, h: h, gross: gross, score: score });
    if (score !== 0) break;
  }
  return rows;
}
