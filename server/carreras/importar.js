// Importa a la base los archivos de carrera que escribe el servicio nativo (JSONL, una linea por evento).
// El archivo solo se borra o aparta despues de que su contenido quedo confirmado en la base.
import fs from 'node:fs';
import path from 'node:path';
import { resolverAlias } from '../sync/documentos.js';
import { filtrar, parciales, mejorTramo, reducir } from './recorrido.js';

export const MIN_DURACION_S = 30;
export const NOMBRE_ARCHIVO = /^(carrera|en-curso)-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;

const num = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * Interpreta el texto de un archivo de carrera. Tolera una ultima linea cortada (el servicio pudo morir escribiendo).
 * Devuelve null si no hay cabecera valida.
 */
export function leerArchivo(texto) {
  let cabecera = null;
  const puntos = [];
  const pausas = [];
  let pausaDesde = null;
  let tramo = 0;
  let ultimoT = null;
  let fin = null;
  for (const crudo of String(texto).split('\n')) {
    const ln = crudo.trim();
    if (!ln) continue;
    let o;
    try { o = JSON.parse(ln); } catch { continue; }
    if (!o || typeof o !== 'object' || !num(o.t)) continue;
    if (!cabecera) {
      if (o.tipo === 'inicio' && typeof o.id === 'string' && o.id) { cabecera = o; ultimoT = o.t; }
      continue;
    }
    if (o.tipo === 'fin') { fin = o.t; break; }
    if (o.tipo === 'punto') {
      if (!num(o.lat) || !num(o.lon) || Math.abs(o.lat) > 90 || Math.abs(o.lon) > 180) continue;
      if (o.t < cabecera.t || (puntos.length && o.t <= puntos.at(-1).t)) continue;
      puntos.push({ t: o.t, lat: o.lat, lon: o.lon, precision: num(o.precision) ? o.precision : null, pausa: o.pausa === true, tramo });
      ultimoT = Math.max(ultimoT, o.t);
    } else if (o.tipo === 'pausa') {
      if (pausaDesde === null) pausaDesde = o.t;
      ultimoT = Math.max(ultimoT, o.t);
    } else if (o.tipo === 'reanudar') {
      if (pausaDesde !== null) { pausas.push([pausaDesde, Math.max(pausaDesde, o.t)]); pausaDesde = null; }
      tramo++;
      ultimoT = Math.max(ultimoT, o.t);
    }
  }
  if (!cabecera) return null;
  if (fin === null) fin = ultimoT;
  if (pausaDesde !== null) pausas.push([pausaDesde, Math.max(pausaDesde, fin)]);
  return { cabecera, puntos, pausas, fin };
}

/**
 * Resumen de la carrera. `duracion_s` es el total menos las pausas; los parciales y el mejor tramo usan los segundos
 * punto a punto de `serie.m`, asi que pueden diferir en segundos de `duracion_s` (decision tomada, no es un error).
 */
export function resumirCarrera({ cabecera, puntos, pausas, fin }) {
  const serie = filtrar(puntos);
  const enPausa = pausas.reduce((s, [a, b]) => s + (b - a), 0);
  const total = serie.length ? serie.at(-1).d : 0;
  return {
    inicio: new Date(cabecera.t).toISOString(),
    fin: new Date(fin).toISOString(),
    duracion_s: Math.round((fin - cabecera.t - enPausa) / 1000),
    distancia_m: Math.round(total * 10) / 10,
    parciales: parciales(serie),
    recorrido: reducir(serie),
    mejor_5k_s: mejorTramo(serie, 5000),
    mejor_10k_s: mejorTramo(serie, 10000),
    serie,
  };
}

function personaLocal(db, uidArchivo) {
  const uid = resolverAlias(db, String(uidArchivo ?? ''));
  const p = db.prepare('SELECT id FROM personas WHERE uid = ?').get(uid)
    ?? db.prepare('SELECT MIN(id) AS id FROM personas').get();
  if (!p?.id) throw new Error('no hay personas donde guardar la carrera');
  return p.id;
}

function quitar(ruta) {
  try { fs.rmSync(ruta, { force: true }); } catch (err) { console.error('[carreras]', `no se pudo borrar ${ruta}: ${err.message}`); }
}

function apartar(ruta, nuevoNombre) {
  fs.renameSync(ruta, path.join(path.dirname(ruta), nuevoNombre));
}

/** Importa un archivo. Idempotente por uid; el archivo se borra recien despues del commit. */
export function importarArchivo(db, ruta) {
  // El id sale del nombre (validado como UUID), nunca del contenido: asi ningun destino de rename puede escapar de la carpeta.
  const m = NOMBRE_ARCHIVO.exec(path.basename(ruta));
  if (!m) throw new Error(`nombre de archivo de carrera no valido: ${path.basename(ruta)}`);
  const uid = m[2];
  const lectura = leerArchivo(fs.readFileSync(ruta, 'utf8'));
  if (!lectura) {
    apartar(ruta, `invalida-${path.basename(ruta)}`);
    return { estado: 'invalida', uid, id: null };
  }
  const { cabecera } = lectura;
  const existente = db.prepare('SELECT id FROM carreras WHERE uid = ?').get(uid);
  if (existente) {
    quitar(ruta);
    return { estado: 'ya_estaba', uid, id: existente.id };
  }
  const r = resumirCarrera(lectura);
  if (r.serie.length < 2 || r.duracion_s < MIN_DURACION_S) {
    apartar(ruta, `descartada-${uid}.jsonl`);
    return { estado: 'descartada', uid, id: null };
  }
  const personaId = personaLocal(db, cabecera.persona);
  const objetivo = cabecera.objetivo == null ? null : typeof cabecera.objetivo === 'string' ? cabecera.objetivo : JSON.stringify(cabecera.objetivo);
  let id;
  db.exec('BEGIN IMMEDIATE');
  try {
    id = Number(db.prepare(`INSERT INTO carreras
      (uid, persona_id, inicio, fin, duracion_s, distancia_m, modo, objetivo, plan_id, plan_dia, parciales, recorrido, mejor_5k_s, mejor_10k_s)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      uid, personaId, r.inicio, r.fin, r.duracion_s, r.distancia_m,
      typeof cabecera.modo === 'string' && cabecera.modo ? cabecera.modo : 'libre', objetivo,
      typeof cabecera.plan_id === 'string' ? cabecera.plan_id : null, num(cabecera.plan_dia) ? cabecera.plan_dia : null,
      JSON.stringify(r.parciales), JSON.stringify(r.recorrido), r.mejor_5k_s, r.mejor_10k_s,
    ).lastInsertRowid);
    const ins = db.prepare('INSERT INTO carrera_puntos (carrera_id, orden, t, lat, lon, precision, pausa) VALUES (?, ?, ?, ?, ?, ?, ?)');
    lectura.puntos.forEach((p, i) => ins.run(id, i, p.t, p.lat, p.lon, p.precision, p.pausa ? 1 : 0));
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* la transaccion ya no esta */ }
    throw err;
  }
  quitar(ruta);
  return { estado: 'importada', uid, id };
}

/** Importa los `carrera-*.jsonl` de la carpeta (y los `en-curso-*` huerfanos si se pide). Un archivo con error queda para despues. */
export function importarPendientes(db, dir, { huerfanas = false } = {}) {
  let nombres;
  try { nombres = fs.readdirSync(dir); } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const out = [];
  for (const nombre of nombres.sort()) {
    const m = NOMBRE_ARCHIVO.exec(nombre);
    if (!m || (m[1] === 'en-curso' && !huerfanas)) continue;
    try { out.push(importarArchivo(db, path.join(dir, nombre))); } catch (err) {
      console.error('[carreras]', `${nombre}: ${err.message}`);
    }
  }
  return out;
}
