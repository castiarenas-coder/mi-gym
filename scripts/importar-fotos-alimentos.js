// Baja de Wikimedia Commons las fotos de alimentos y recetas listadas en server/nutricion/fotos.json,
// verifica la licencia de cada una y las deja listas para empaquetar:
//   npm run importar-fotos-alimentos  ->  dist-alimentos/img/<id>.webp + dist-alimentos/creditos.json
// Solo se aceptan CC0, dominio público, CC BY y CC BY-SA. Si una foto no cumple (o el archivo no existe),
// el script termina con error y dice qué id hay que reemplazar en fotos.json.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { conReintentos } from './importar-catalogo.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://commons.wikimedia.org/w/api.php';
const USER_AGENT = 'RumboFit-catalogo/1.0';
export const ANCHO_MAX = 480;
export const CALIDAD = 70;
const PAUSA_MS = 1500;

const valor = (v) => String(v?.value ?? '').trim();

export function licenciaPermitida(ext) {
  const nombre = valor(ext?.LicenseShortName);
  const url = valor(ext?.LicenseUrl);
  if (!nombre) return { ok: false, licencia: '', url };
  const ok = /^cc0\b/i.test(nombre)
    || /^(public domain|pd)\b/i.test(nombre) || /^pd-/i.test(nombre)
    || /^cc[ -]by(?:[ -]sa)?[ -]\d/i.test(nombre);
  return { ok, licencia: nombre, url };
}

const ENTIDADES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
// Quita etiquetas, decodifica entidades y vuelve a quitar cualquier `<` o `>` que haya quedado: el autor nunca lleva marcado.
// Se toma solo la primera línea (cortes: <br>, </p>, </div>, </li>, </tr>), sin correos, sin el "/ Thank you..." que
// algunos agregan y con un tope de 80 caracteres.
export const AUTOR_MAX = 80;
const compactar = (s) => s.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();
const limpiarHtml = (s) => {
  const texto = s.replace(/\s+/g, ' ')
    .replace(/<br\s*\/?>|<\/(?:p|div|li|tr|ul|ol|table|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, ' ').replace(/&(?:amp|lt|gt|quot|nbsp|#39);/g, (e) => ENTIDADES[e])
    .replace(/<[^>]*>/g, ' ').replace(/[<>]/g, '');
  let linea = texto.split('\n').map(compactar).find(Boolean) ?? '';
  linea = compactar(linea.replace(/[^\s@()]+@[^\s@()]+/g, '').replace(/\(\s*\)/g, ''))
    .replace(/\s*\/\s*Thank.*$/i, '')
    .replace(/^(.+?) \(\1\)$/, '$1');
  if (linea.length > AUTOR_MAX) {
    const corte = linea.slice(0, AUTOR_MAX - 1);
    linea = `${corte.slice(0, Math.max(corte.lastIndexOf(' '), 1)).trimEnd()}…`;
  }
  return linea;
};
// creativecommons.org también sirve por https: las licencias viejas que lo traen con http se suben a https.
const soloHttps = (u) => {
  const v = u.replace(/^http:\/\/(creativecommons\.org\/)/i, 'https://$1');
  return /^https:\/\//i.test(v) ? v : null;
};

export function creditoDe(id, ext, archivo) {
  const { licencia, url } = licenciaPermitida(ext);
  return {
    id,
    autor: limpiarHtml(valor(ext?.Artist)) || 'Desconocido',
    licencia,
    licencia_url: soloHttps(url),
    original_url: `https://commons.wikimedia.org/wiki/${encodeURI(archivo.replaceAll(' ', '_'))}`,
    nota: 'redimensionada',
  };
}

/** Hash corto (8 hex) del nombre del archivo de Commons, para la clave de la caché. */
export const claveArchivo = (archivo) => createHash('sha1').update(archivo).digest('hex').slice(0, 8);

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function pedirReal(url, tipo) {
  return conReintentos(async () => {
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
    if (res.status === 429 || res.status >= 500) { await dormir(5000); throw new Error(`${res.status} ${url}`); }
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    return tipo === 'json' ? res.json() : Buffer.from(await res.arrayBuffer());
  }, { intentos: 6, espera: 3000 });
}

// Datos de Commons (url de la miniatura y metadatos de licencia) de hasta 50 títulos por pedido.
async function consultar(titulos, pedir = pedirReal, pausa = PAUSA_MS) {
  const mapa = new Map();
  for (let i = 0; i < titulos.length; i += 40) {
    const lote = titulos.slice(i, i + 40);
    const q = new URLSearchParams({ action: 'query', prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: '960', titles: lote.join('|'), format: 'json', redirects: '1' });
    const json = await pedir(`${API}?${q}`, 'json');
    const alias = new Map();
    for (const n of [...(json.query?.normalized ?? []), ...(json.query?.redirects ?? [])]) alias.set(n.from, n.to);
    const resuelve = (t) => { let x = t; for (let k = 0; k < 4 && alias.has(x); k++) x = alias.get(x); return x; };
    const paginas = new Map(Object.values(json.query?.pages ?? {}).map((p) => [p.title, p]));
    for (const t of lote) mapa.set(t, paginas.get(resuelve(t)) ?? null);
    await dormir(pausa);
  }
  return mapa;
}

// `pedir` y `pausa` se pueden inyectar (pruebas sin red).
export async function importarFotos({ fotos, destino, cache, convertir = true, pedir = pedirReal, pausa = PAUSA_MS } = {}) {
  const ids = Object.keys(fotos);
  const info = await consultar([...new Set(ids.map((id) => fotos[id].archivo))], pedir, pausa);
  const fallas = [];
  const creditos = [];
  fs.rmSync(destino, { recursive: true, force: true });
  fs.mkdirSync(path.join(destino, 'img'), { recursive: true });
  fs.mkdirSync(cache, { recursive: true });
  for (const id of ids) {
    const archivo = fotos[id].archivo;
    const pagina = info.get(archivo);
    const ii = pagina?.imageinfo?.[0];
    if (!ii || pagina.missing !== undefined) { fallas.push({ id, archivo, motivo: 'el archivo no existe en Commons' }); continue; }
    const lic = licenciaPermitida(ii.extmetadata);
    if (!lic.ok) { fallas.push({ id, archivo, motivo: `licencia no permitida: ${lic.licencia || 'sin licencia'}` }); continue; }
    // La caché va por id + archivo: si en fotos.json cambia el archivo de un id, se baja la imagen nueva
    // (si no, quedaría la vieja con los créditos de la nueva).
    const crudo = path.join(cache, `${id}-${claveArchivo(archivo)}.img`);
    if (!fs.existsSync(crudo)) {
      fs.writeFileSync(crudo, await pedir(ii.thumburl ?? ii.url, 'buf'));
      await dormir(pausa);
    }
    if (convertir) {
      try { await sharp(crudo).resize({ width: ANCHO_MAX, withoutEnlargement: true }).webp({ quality: CALIDAD }).toFile(path.join(destino, 'img', `${id}.webp`)); } catch (err) {
        fs.rmSync(crudo, { force: true });
        fallas.push({ id, archivo, motivo: `imagen ilegible: ${err.message}` }); continue;
      }
    }
    creditos.push(creditoDe(id, ii.extmetadata, archivo));
  }
  // Sin fallas no hay creditos.json: su presencia es lo que el instalador y el APK toman como "juego completo".
  if (!fallas.length) fs.writeFileSync(path.join(destino, 'creditos.json'), JSON.stringify(creditos, null, 1));
  return { creditos, fallas };
}

export async function main() {
  const fotos = JSON.parse(fs.readFileSync(path.join(raiz, 'server', 'nutricion', 'fotos.json'), 'utf8'));
  const destino = path.join(raiz, 'dist-alimentos');
  console.log(`Bajando ${Object.keys(fotos).length} fotos de Commons...`);
  const { creditos, fallas } = await importarFotos({ fotos, destino, cache: path.join(raiz, 'data', 'fotos-alimentos-cache') });
  const bytes = creditos.reduce((n, c) => n + fs.statSync(path.join(destino, 'img', `${c.id}.webp`)).size, 0);
  console.log(`Fotos listas en dist-alimentos/: ${creditos.length} (${(bytes / 1024 / 1024).toFixed(1)} MB)`);
  if (fallas.length) {
    for (const f of fallas) console.error(`REEMPLAZAR ${f.id} (${f.archivo}): ${f.motivo}`);
    throw new Error(`${fallas.length} foto(s) para reemplazar en server/nutricion/fotos.json`);
  }
  return { creditos };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
