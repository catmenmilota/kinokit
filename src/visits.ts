/** Aggregate visits only: no IP address, account name or project identifier is sent. */
const seen = new Set<string>();
export function recordVisit(path: 'home'|'app'|'share'|'landing') {
  if (seen.has(path)) return;
  seen.add(path);
  try {
    let visitorId = localStorage.getItem('kinokit.visitor');
    if (!visitorId || !/^[a-f0-9]{32}$/.test(visitorId)) {
      visitorId = crypto.randomUUID().replaceAll('-', '');
      localStorage.setItem('kinokit.visitor', visitorId);
    }
    void fetch('/api/visits', { method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'}, body:JSON.stringify({visitorId,path}), keepalive:true }).catch(() => {});
  } catch { /* Optional aggregate metrics must never interrupt the app. */ }
}
