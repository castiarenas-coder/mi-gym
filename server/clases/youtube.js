/** Texto de error cuando el link pegado no es de un video de YouTube. */
export const MENSAJE_LINK = 'Ese link no es de un video de YouTube';

const HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);
const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const RUTA_CON_ID_RE = /^\/(shorts|embed|live)\/([^/]+)/;

/** Id de 11 caracteres de un link de YouTube (watch, youtu.be, shorts, embed, live); null si no lo es. */
export function idDeYoutube(texto) {
  let s = String(texto ?? '').trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
  let url;
  try { url = new URL(s); } catch { return null; }
  const host = url.hostname.toLowerCase();
  if (!HOSTS.has(host)) return null;

  let id = null;
  if (host === 'youtu.be') {
    id = url.pathname.slice(1).split('/')[0];
  } else if (url.pathname === '/watch') {
    id = url.searchParams.get('v');
  } else {
    const m = RUTA_CON_ID_RE.exec(url.pathname);
    id = m ? m[2] : null;
  }
  return id && ID_RE.test(id) ? id : null;
}

/** Título del video vía oEmbed (máx. 100 caracteres); null ante error, estado distinto de 200 o timeout. */
export async function tituloDeYoutube(id, { fetchFn = fetch, timeoutMs = 5000 } = {}) {
  const controlador = new AbortController();
  let timer;
  const limite = new Promise((resolve) => {
    timer = setTimeout(() => { controlador.abort(); resolve(null); }, timeoutMs);
  });
  const pedido = (async () => {
    try {
      const destino = `https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${id}`;
      const res = await fetchFn(destino, { signal: controlador.signal });
      if (res.status !== 200) return null;
      const json = await res.json();
      return typeof json?.title === 'string' ? [...json.title].slice(0, 100).join('') : null;
    } catch {
      return null;
    }
  })();
  try {
    return await Promise.race([pedido, limite]);
  } finally {
    clearTimeout(timer);
  }
}
