function engCanonPlayerId(s) {
  s = String(s || '').trim();
  if (s.indexOf('p_') === 0) return s;
  if (s.indexOf('P_') === 0) return 'p_' + s.slice(2);
  return s.toUpperCase();
}
function engSidesOf(players, name) {
  const box = (players || []).filter(p => p.box).map(p => p.id);
  const isBox = name.indexOf('Box') === 0;
  const parts = name.split(' vs ');
  const a = isBox ? box : [engCanonPlayerId(parts[0])];
  const b = isBox ? String(parts[1] || '').split('+').map(engCanonPlayerId).filter(Boolean) : [engCanonPlayerId(parts[1])];
  return { a: a, b: b, isBox: isBox };
}
