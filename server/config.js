import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Proyecto de Supabase de Rumbo Fit. La clave publicable está pensada para ir en la app (la seguridad la dan
// las reglas por fila del repo privado rumbo-fit-nube).
const NUBE = { url: 'https://zkxxncianhcfrgxwrvol.supabase.co', anonKey: 'sb_publishable_XIQeqwsUD17A9kIeWG68RA_D4EpR8WJ' };

const raizPorDefecto = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Resuelve rutas y puertos a partir de variables de entorno. Sin ninguna, todo vive en el repo (desarrollo).
//   MI_GYM_DATA      carpeta con la base, los medios propios, los respaldos y el log (instalación)
//   MI_GYM_IMG       fotos del catálogo (solo lectura)
//   MI_GYM_IMG_ALIMENTOS  fotos de alimentos y recetas (solo lectura); el creditos.json va en la carpeta de arriba
//   MI_GYM_CATALOGO  carpeta con catalogo.json empaquetado (se carga en la base al arrancar)
//   MI_GYM_PLATAFORMA  'android' en la app del celular (oculta lo que solo sirve en PC)
//   MI_GYM_TOKEN     clave de esta corrida: sin ella (cookie) el servidor no contesta (Android: otras apps del celular no lo leen)
//   MI_GYM_SUPABASE_URL / MI_GYM_SUPABASE_ANON_KEY  otro proyecto de la nube (clave pública); por defecto, el de Rumbo Fit
//   MI_GYM_SUPABASE=no  apaga la cuenta en la nube
//   MI_GYM_DB / MI_GYM_MEDIA / MI_GYM_BACKUPS / MI_GYM_PORT: ajustes puntuales, ganan sobre MI_GYM_DATA
export function resolverConfig(env = process.env, raiz = raizPorDefecto) {
  const abs = v => (v ? path.resolve(v) : null);
  const dataDir = abs(env.MI_GYM_DATA);
  const enDatos = (sub, porDefecto) => (dataDir ? path.join(dataDir, sub) : porDefecto);
  const imgAlimentosDir = abs(env.MI_GYM_IMG_ALIMENTOS) ?? path.join(raiz, 'dist-alimentos', 'img');
  return {
    raiz,
    dataDir,
    port: Number(env.MI_GYM_PORT) || 8788,
    token: env.MI_GYM_TOKEN || null,
    instalado: env.MI_GYM_INSTALADO === '1',
    plataforma: env.MI_GYM_PLATAFORMA === 'android' ? 'android' : 'escritorio',
    dbFile: abs(env.MI_GYM_DB) ?? enDatos('mi_gym.db', path.join(raiz, 'data', 'mi_gym.db')),
    imgDir: abs(env.MI_GYM_IMG) ?? path.join(raiz, 'data', 'img'),
    imgAlimentosDir,
    creditosAlimentos: path.join(path.dirname(imgAlimentosDir), 'creditos.json'),
    mediaDir: abs(env.MI_GYM_MEDIA) ?? enDatos('media', path.join(raiz, 'data', 'media')),
    backupsDir: abs(env.MI_GYM_BACKUPS) ?? enDatos('backups', path.join(raiz, 'backups')),
    carrerasDir: enDatos('carreras', path.join(raiz, 'data', 'carreras')),
    logFile: enDatos('server.log', path.join(raiz, 'data', 'server.log')),
    catalogoDir: abs(env.MI_GYM_CATALOGO),
    clientDir: path.join(raiz, 'client', 'dist'),
    // Cuenta en la nube: el proyecto de Rumbo Fit salvo que las variables indiquen otro o la apaguen (null).
    supabase: env.MI_GYM_SUPABASE === 'no' ? null
      : env.MI_GYM_SUPABASE_URL && env.MI_GYM_SUPABASE_ANON_KEY
        ? { url: env.MI_GYM_SUPABASE_URL, anonKey: env.MI_GYM_SUPABASE_ANON_KEY } : NUBE,
  };
}

export const config = resolverConfig();
