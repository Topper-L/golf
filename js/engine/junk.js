function engManualJunkIds() {
  return ['sandy', 'chip', 'poley', 'sharkie', 'other'];
}
function engTypeOn(state, id) {
  const row = state.junkTypes && state.junkTypes[id];
  return !!(row && row.on);
}
function engJunkRate(bet, id) {
  if (bet && bet.player && bet.player[id] != null) return Number(bet.player[id]) || 0;
  return 3;
}
function engBetAtRate(bet, id, rate) {
  const copy = Object.assign({}, bet || {});
  copy.player = Object.assign({}, (bet && bet.player) || {});
  copy.player[id] = rate;
  return copy;
}
function engScoreEntered(state, i, h) {
  return !!(state.scores[i] && state.scores[i][h] != null);
}
function engNineAllBlank(state, i, seg) {
  const holes = engHolesOfNine(seg, state.course, state.startAt, state.ninesPlayed);
  return holes.length > 0 && holes.every(h => !engScoreEntered(state, i, h));
}
function engSegmentVoid(state, ids, seg) {
  const idxs = [];
  (ids || []).forEach(id => {
    const i = (state.players || []).findIndex(p => p.id === id);
    if (i >= 0) idxs.push(i);
  });
  if (idxs.length < 2) return false;
  let skipped = false;
  let played = false;
  idxs.forEach(i => {
    if (engNineAllBlank(state, i, seg)) skipped = true;
    else played = true;
  });
  return skipped && played;
}
function engLaterScoreExists(state, h) {
  const order = engOrder(state);
  const at = order.indexOf(h);
  if (at < 0) return false;
  for (let k = at + 1; k < order.length; k++) {
    const hole = order[k];
    if ((state.scores || []).some(row => row && row[hole] != null)) return true;
  }
  return false;
}
function engGrossBirdieUnits(state, i, h) {
  const g = state.scores[i] && state.scores[i][h];
  if (typeof g !== 'number') return 0;
  const par = state.course && state.course.par && state.course.par[h];
  const under = par - g;
  return under >= 1 ? Math.min(4, under) : 0;
}
function engTypeStake(state, id, bet, playerId) {
  const row = (state.junkTypes && state.junkTypes[id]) || {};
  if (row.amt != null && row.amt !== '' && isFinite(Number(row.amt))) return Number(row.amt) || 0;
  return engJunkRate(bet, playerId);
}
function engEagleStake(state, bet, id) {
  const row = (state.junkTypes && state.junkTypes.eagle) || {};
  if (row.amt != null && row.amt !== '' && isFinite(Number(row.amt))) return Number(row.amt) || 0;
  return 2 * engTypeStake(state, 'birdie', bet, id);
}
function engAutoGrossValue(state, i, h, bet, id) {
  const under = engGrossBirdieUnits(state, i, h);
  if (!under) return 0;
  if (under >= 2 && engTypeOn(state, 'eagle')) {
    // The eagle amount is the price of a 2-under. Left unset, it is twice this player's birdie, so an eagle still pays 2× and an albatross 3×.
    return engEagleStake(state, bet, id) * under / 2;
  }
  if (under >= 1 && engTypeOn(state, 'birdie')) return engTypeStake(state, 'birdie', bet, id);
  return 0;
}
function engPayingJunkCount(state, i, h, type, n) {
  n = Number(n) || 0;
  if (!n || !engTypeOn(state, type)) return 0;
  if (type !== 'sandy' || state.sandyRule !== 'updown') return n;
  const gross = state.scores[i] && state.scores[i][h];
  const par = state.course && state.course.par && state.course.par[h];
  if (typeof gross !== 'number' || gross > par) return 0;
  return 1;
}
function engManualGrossValue(state, i, h, bet, id) {
  const m = (state.marks[i] && state.marks[i][h]) || {};
  let total = 0;
  engManualJunkIds().forEach(t => {
    const n = engPayingJunkCount(state, i, h, t, m[t]);
    if (n) total += n * engTypeStake(state, t, bet, id);
  });
  return total;
}
function engKpPays(state, i, h) {
  const mark = state.marks[i] && state.marks[i][h];
  if (!mark || !(Number(mark.KP) > 0)) return false;
  const par = state.course && state.course.par && state.course.par[h];
  if (par !== 3) return false;
  const gross = state.scores[i] && state.scores[i][h];
  return typeof gross === 'number' && gross <= par;
}
function engKpAwards(state, matchIds) {
  const par = (state.course && state.course.par) || [];
  const par3 = engOrder(state).filter(h => par[h] === 3);
  const awards = [];
  let carry = 0;
  par3.forEach(h => {
    if (engSegmentVoid(state, matchIds, engSegmentIndex(h, engPair(state)))) return;
    if (!engHoleReady(state, matchIds, h)) return;
    const winners = matchIds.filter(id => {
      const i = (state.players || []).findIndex(p => p.id === id);
      return i >= 0 && engKpPays(state, i, h);
    });
    if (winners.length) {
      const best = winners.reduce((x, y) => {
        const ix = (state.players || []).findIndex(p => p.id === x);
        const iy = (state.players || []).findIndex(p => p.id === y);
        const cx = state.marks[ix][h].KP || 0;
        const cy = state.marks[iy][h].KP || 0;
        if (cx !== cy) return cx < cy ? x : y;
        const xb = state.players[ix] && state.players[ix].box;
        const yb = state.players[iy] && state.players[iy].box;
        return xb && !yb ? y : x;
      });
      awards.push({ h: h, id: best, units: 1 + carry });
      carry = 0;
    } else carry += 1;
  });
  return awards;
}
function engPlayerJunkDollars(state, i, matchIds, bet, name) {
  const id = state.players[i] && state.players[i].id;
  if (!id) return 0;
  let turn = false;
  if (bet && bet.turnPress && bet.turnTaken && name) {
    const sides = engSidesOf(state.players, name);
    turn = engTurnApplies(state, name, sides.a, sides.b);
  }
  const turnRate = Number(bet && bet.turnJunk) || 0;
  const pair = engPair(state);
  let dollars = 0;
  for (const h of engPlayedHoles(pair)) {
    if (engSegmentVoid(state, matchIds, engSegmentIndex(h, pair))) continue;
    if (!engHoleReady(state, matchIds, h)) continue;
    const use = turn && engSegmentIndex(h, pair) === 1 ? engBetAtRate(bet, id, turnRate) : bet;
    dollars += engAutoGrossValue(state, i, h, use, id) + engManualGrossValue(state, i, h, use, id);
  }
  if (engTypeOn(state, 'greenie')) {
    engKpAwards(state, matchIds).forEach(a => {
      if (a.id !== id) return;
      const use = turn && engSegmentIndex(a.h, pair) === 1 ? engBetAtRate(bet, id, turnRate) : bet;
      dollars += a.units * engTypeStake(state, 'greenie', use, id);
    });
  }
  return dollars;
}
function engJunkUnit(state, name, a, b, bet) {
  const matchIds = a.concat(b);
  const junkOf = id => {
    const i = (state.players || []).findIndex(p => p.id === id);
    if (i < 0) return 0;
    return engPlayerJunkDollars(state, i, matchIds, bet, name);
  };
  return b.reduce((n, id) => n + junkOf(id), 0) - a.reduce((n, id) => n + junkOf(id), 0);
}
function engJunkPersonNets(a, b, junkOf) {
  const nets = {};
  a.concat(b).forEach(id => { nets[id] = 0; });
  const unit = b.reduce((n, id) => n + junkOf(id), 0) - a.reduce((n, id) => n + junkOf(id), 0);
  if (!unit) return nets;
  const winners = unit < 0 ? a : b;
  const losers = unit < 0 ? b : a;
  const share = winners.length > 1 ? Math.abs(unit) / winners.length : Math.abs(unit);
  losers.forEach(from => winners.forEach(to => { nets[from] -= share; nets[to] += share; }));
  return nets;
}
function engJunkShares(playerIds, playerId, boxIds, winPairs, amount) {
  const shares = {};
  (playerIds || []).forEach(id => { shares[id] = 0; });
  if ((boxIds || []).indexOf(playerId) >= 0) {
    (winPairs || []).forEach(pair => {
      pair.forEach(op => { shares[op.id] -= amount; });
      boxIds.forEach(id => { shares[id] += amount * pair.length / boxIds.length; });
    });
  } else {
    (winPairs || []).forEach(pair => {
      const partner = pair.find(op => op.id !== playerId);
      if (!partner) return;
      boxIds.forEach(id => { shares[id] -= amount; });
      [playerId, partner.id].forEach(id => { shares[id] += amount * boxIds.length / 2; });
    });
  }
  return shares;
}
function engMatchDollars(state, name, a, b, info) {
  info = info || {};
  const paid = info.paid || engNassauMoney(state, name, a, b, info);
  const bet = paid.bet || (info.sim && info.sim.bet) || {};
  const junk = engJunkUnit(state, name, a, b, bet);
  return { paid: paid, junk: junk, dollars: paid.nassau + junk };
}
