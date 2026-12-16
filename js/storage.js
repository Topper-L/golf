function storageLoad(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}
function storageSave(key, value) {
  try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
}
function storageRemove(key) {
  try { localStorage.removeItem(key); return true; } catch (e) { return false; }
}
