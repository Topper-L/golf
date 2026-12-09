function localDateStr(d) {
  const dt = d || new Date();
  return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
}
function newRoundId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function dollarText(n) {
  const cents = Math.round(Math.abs(Number(n) || 0) * 100);
  const whole = Math.floor(cents / 100);
  const frac = cents % 100;
  return '$' + whole + (frac ? '.' + String(frac).padStart(2, '0') : '');
}
function cashText(n) {
  const v = Math.round(n * 100) / 100;
  if (!v) return '$0';
  return (v > 0 ? '+' : '−') + dollarText(v);
}
