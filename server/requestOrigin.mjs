// A fixed public origin survives TLS termination and Host rewriting by outer proxies.
function parseOrigin(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Пустой адрес приложения.');
  const url = new URL(value.trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
    || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Ожидается http(s)://адрес[:порт] без пути, параметров и секретов.');
  }
  return url.origin;
}

let publicOrigin;
if (process.env.KINOKIT_PUBLIC_ORIGIN?.trim()) {
  try { publicOrigin = parseOrigin(process.env.KINOKIT_PUBLIC_ORIGIN); }
  catch { throw new Error('KINOKIT_PUBLIC_ORIGIN: укажите внешний адрес приложения, например https://kinokit.example.com, без пути.'); }
}

export function requestOrigin(req) {
  if (publicOrigin) return publicOrigin;
  const protocol = req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (!['http', 'https'].includes(protocol) || typeof host !== 'string' || /[\s,/@?#\\]/.test(host)) {
    throw new Error('Некорректный адрес от прокси.');
  }
  return parseOrigin(`${protocol}://${host}`);
}

export function assertRequestOrigin(req) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !req.headers.origin) return;
  try {
    if (parseOrigin(req.headers.origin) === requestOrigin(req)) return;
  } catch { /* Invalid or ambiguous headers must not bypass the check. */ }
  throw Object.assign(new Error('Недопустимый источник запроса. Если приложение работает через прокси, проверьте KINOKIT_PUBLIC_ORIGIN на сервере.'), { status: 403 });
}

export const secureRequest = req => requestOrigin(req).startsWith('https://');
