/** Screen counts without cookies, visitor identifiers, account names or project IDs. */
const seen = new Set<string>();
export function recordVisit(path: 'home'|'app'|'share'|'landing') {
  if (seen.has(path)) return;
  seen.add(path);
  try {
    localStorage.removeItem('kinokit.visitor');
    void fetch('/api/visits', { method:'POST', credentials:'omit', headers:{'Content-Type':'application/json'}, body:JSON.stringify({path}), keepalive:true }).catch(() => {});
  } catch { /* Optional aggregate metrics must never interrupt the app. */ }
}
