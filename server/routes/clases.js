// Clases en video: las de Rumbo (nube, solo lectura salvo administrador) y las propias de cada persona (sincronizadas).
import { Router } from 'express';
import { aplicarCandado } from '../clases/rumbo.js';
import { idDeYoutube, tituloDeYoutube, MENSAJE_LINK } from '../clases/youtube.js';
import { esAdmin } from '../plan.js';

const falla = (res, status, error) => res.status(status).json({ error });
const MENSAJE_ADMIN = 'Solo la cuenta de Rumbo Fit puede cambiar estas clases';
const MENSAJE_CATEGORIA = 'Esa categoría no existe';
const ID_YOUTUBE = /^[A-Za-z0-9_-]{11}$/;
const ID_NUBE = /^[A-Za-z0-9_-]{1,64}$/;
const REF_RUMBO = /^rumbo:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const MAX_SEGUNDOS = 21600;

function texto(valor, max) {
  if (typeof valor !== 'string') return null;
  const t = valor.trim();
  return t.length > 0 && t.length <= max ? t : null;
}
const entero = v => Number.isInteger(v);
const minutosValidos = v => v === null || (entero(v) && v >= 1 && v <= 240);
const ordenValido = v => entero(v) && v >= 0 && v <= 100000;
const porOrden = (a, b) => a.orden - b.orden || a.id - b.id;

export function clasesRouter(db, { clasesRumbo, cliente = null, ahora = () => new Date(), alFinalizar = () => {}, fetchFn } = {}) {
  const router = Router();

  const categoriaPropia = (uid, persona) => db.prepare('SELECT * FROM mis_clases_categorias WHERE uid = ? AND persona_id = ?').get(uid, persona);
  const clasePropia = (uid, persona) => db.prepare('SELECT * FROM mis_clases WHERE uid = ? AND persona_id = ?').get(uid, persona);

  /** `rumbo:<uuid>` o `propia:<uid>` de la persona; si no, null. */
  const refValida = (ref, persona) => {
    if (typeof ref !== 'string') return null;
    if (REF_RUMBO.test(ref)) return ref;
    if (ref.startsWith('propia:') && categoriaPropia(ref.slice(7), persona)) return ref;
    return null;
  };

  /** Valida un link de YouTube: devuelve { id } o { error }. */
  const idDeLink = (link) => {
    const id = idDeYoutube(link);
    return id ? { id } : { error: MENSAJE_LINK };
  };

  const proximoOrden = (tabla, persona) => db.prepare(`SELECT COALESCE(MAX(orden), -1) + 1 AS n FROM ${tabla} WHERE persona_id = ?`).get(persona).n;

  const vistaClasePropia = f => ({ origen: 'propia', id: f.uid, titulo: f.titulo, youtube_id: f.youtube_id, minutos: f.minutos });

  router.get('/', async (req, res) => {
    const { categorias, sin_conexion } = await clasesRumbo.leer({ refrescar: req.query.refrescar === '1' });
    const rumbo = aplicarCandado(categorias, { db });
    const propias = db.prepare('SELECT * FROM mis_clases_categorias WHERE persona_id = ? ORDER BY orden, id').all(req.persona);
    const clases = db.prepare('SELECT * FROM mis_clases WHERE persona_id = ? ORDER BY orden, id').all(req.persona);

    const destinos = new Map(); // ref de categoría desbloqueada -> clases propias
    for (const c of rumbo) if (!c.bloqueada) destinos.set(`rumbo:${c.id}`, []);
    for (const c of propias) destinos.set(`propia:${c.uid}`, []);
    const sueltas = [];
    for (const f of clases) (destinos.get(f.categoria_ref) ?? sueltas).push(vistaClasePropia(f));

    const vista = [
      ...rumbo.map((c) => {
        const lista = [
          ...c.videos.map(v => ({ origen: 'rumbo', id: v.id, titulo: v.titulo, youtube_id: v.youtube_id, minutos: v.minutos })),
          ...(destinos.get(`rumbo:${c.id}`) ?? []),
        ];
        // Bloqueada: el total de Rumbo; si no, las clases que realmente se devuelven (Rumbo + propias).
        return {
          ref: `rumbo:${c.id}`, origen: 'rumbo', id: c.id, nombre: c.nombre, pro: c.pro, bloqueada: c.bloqueada,
          cantidad: c.bloqueada ? c.cantidad : lista.length, clases: lista,
        };
      }),
      ...propias.map(c => {
        const lista = destinos.get(`propia:${c.uid}`);
        return { ref: `propia:${c.uid}`, origen: 'propia', id: c.uid, nombre: c.nombre, pro: false, bloqueada: false, cantidad: lista.length, clases: lista };
      }),
    ];
    if (sueltas.length) {
      vista.push({ ref: 'mis-clases', origen: 'auto', id: null, nombre: 'Mis clases', pro: false, bloqueada: false, cantidad: sueltas.length, clases: sueltas });
    }
    res.json({ sin_conexion, admin: esAdmin(db), categorias: vista });
  });

  router.get('/youtube/:id', async (req, res) => {
    if (!ID_YOUTUBE.test(req.params.id)) return falla(res, 400, MENSAJE_LINK);
    const titulo = await tituloDeYoutube(req.params.id, fetchFn ? { fetchFn } : undefined);
    res.json({ titulo: titulo || null });
  });

  // ---- Clases propias ----

  router.post('/mias/categorias', (req, res) => {
    const nombre = texto(req.body?.nombre, 60);
    if (!nombre) return falla(res, 400, 'El nombre debe tener entre 1 y 60 caracteres');
    const r = db.prepare('INSERT INTO mis_clases_categorias (persona_id, nombre, orden) VALUES (?, ?, ?)').run(req.persona, nombre, proximoOrden('mis_clases_categorias', req.persona));
    res.status(201).json({ id: db.prepare('SELECT uid FROM mis_clases_categorias WHERE id = ?').get(Number(r.lastInsertRowid)).uid });
  });

  router.patch('/mias/categorias/:uid', (req, res) => {
    const c = categoriaPropia(req.params.uid, req.persona);
    if (!c) return falla(res, 404, 'Categoría no encontrada');
    const body = req.body ?? {};
    const sets = [];
    const params = [];
    if ('nombre' in body) {
      const nombre = texto(body.nombre, 60);
      if (!nombre) return falla(res, 400, 'El nombre debe tener entre 1 y 60 caracteres');
      sets.push('nombre = ?'); params.push(nombre);
    }
    if ('orden' in body) {
      if (!ordenValido(body.orden)) return falla(res, 400, 'El orden no es válido');
      sets.push('orden = ?'); params.push(body.orden);
    }
    if (!sets.length) return falla(res, 400, 'No hay nada para actualizar');
    db.prepare(`UPDATE mis_clases_categorias SET ${sets.join(', ')} WHERE id = ?`).run(...params, c.id);
    res.json({ ok: true });
  });

  router.delete('/mias/categorias/:uid', (req, res) => {
    const c = categoriaPropia(req.params.uid, req.persona);
    if (!c) return falla(res, 404, 'Categoría no encontrada');
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM mis_clases WHERE persona_id = ? AND categoria_ref = ?').run(req.persona, `propia:${c.uid}`);
      db.prepare('DELETE FROM mis_clases_categorias WHERE id = ?').run(c.id);
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
    res.json({ ok: true });
  });

  router.post('/mias/clases', (req, res) => {
    const b = req.body ?? {};
    const ref = refValida(b.categoria_ref, req.persona);
    if (!ref) return falla(res, 400, MENSAJE_CATEGORIA);
    const { id, error } = idDeLink(b.link);
    if (error) return falla(res, 400, error);
    const titulo = texto(b.titulo, 100);
    if (!titulo) return falla(res, 400, 'El título debe tener entre 1 y 100 caracteres');
    const minutos = b.minutos ?? null;
    if (!minutosValidos(minutos)) return falla(res, 400, 'Los minutos deben ser un número entero entre 1 y 240');
    const r = db.prepare('INSERT INTO mis_clases (persona_id, categoria_ref, titulo, youtube_id, minutos, orden) VALUES (?, ?, ?, ?, ?, ?)')
      .run(req.persona, ref, titulo, id, minutos, proximoOrden('mis_clases', req.persona));
    res.status(201).json({ id: db.prepare('SELECT uid FROM mis_clases WHERE id = ?').get(Number(r.lastInsertRowid)).uid });
  });

  router.patch('/mias/clases/:uid', (req, res) => {
    const c = clasePropia(req.params.uid, req.persona);
    if (!c) return falla(res, 404, 'Clase no encontrada');
    const b = req.body ?? {};
    const sets = [];
    const params = [];
    if ('titulo' in b) {
      const titulo = texto(b.titulo, 100);
      if (!titulo) return falla(res, 400, 'El título debe tener entre 1 y 100 caracteres');
      sets.push('titulo = ?'); params.push(titulo);
    }
    if ('minutos' in b) {
      if (!minutosValidos(b.minutos)) return falla(res, 400, 'Los minutos deben ser un número entero entre 1 y 240');
      sets.push('minutos = ?'); params.push(b.minutos);
    }
    if ('link' in b) {
      const { id, error } = idDeLink(b.link);
      if (error) return falla(res, 400, error);
      sets.push('youtube_id = ?'); params.push(id);
    }
    if ('categoria_ref' in b) {
      const ref = refValida(b.categoria_ref, req.persona);
      if (!ref) return falla(res, 400, MENSAJE_CATEGORIA);
      sets.push('categoria_ref = ?'); params.push(ref);
    }
    if (!sets.length) return falla(res, 400, 'No hay nada para actualizar');
    db.prepare(`UPDATE mis_clases SET ${sets.join(', ')} WHERE id = ?`).run(...params, c.id);
    res.json({ ok: true });
  });

  router.delete('/mias/clases/:uid', (req, res) => {
    const c = clasePropia(req.params.uid, req.persona);
    if (!c) return falla(res, 404, 'Clase no encontrada');
    db.prepare('DELETE FROM mis_clases WHERE id = ?').run(c.id);
    res.json({ ok: true });
  });

  // ---- Clases de Rumbo (administración): se escriben en la nube y la caché se invalida ----

  /** Reenvía a la nube. Devuelve las filas escritas o responde el error y devuelve undefined. */
  async function escribir(res, args) {
    if (!esAdmin(db) || !cliente) { falla(res, 403, MENSAJE_ADMIN); return undefined; }
    try {
      const filas = await cliente.escribirClases(args);
      clasesRumbo.invalidar();
      const lista = Array.isArray(filas) ? filas : [];
      // PATCH/DELETE que no tocaron ninguna fila: RLS lo bloqueó o el id no existe.
      if (args.metodo !== 'POST' && !lista.length) { falla(res, 404, 'No existe'); return undefined; }
      return lista;
    } catch (err) {
      if (err?.codigo === 'plan_requerido') falla(res, 403, MENSAJE_ADMIN);
      else if (err?.codigo === 'sin_red') falla(res, 503, 'Sin conexión');
      else falla(res, 502, 'No se pudo guardar en la nube');
      return undefined;
    }
  }

  const idNube = (req, res) => {
    if (!esAdmin(db) || !cliente) { falla(res, 403, MENSAJE_ADMIN); return null; }
    if (ID_NUBE.test(req.params.id)) return req.params.id;
    falla(res, 404, 'No existe');
    return null;
  };

  /** Valida lo enviado de una categoría de Rumbo: { cuerpo } (solo lo presente) o { error }. */
  function cuerpoCategoria(b, completa) {
    const cuerpo = {};
    if (completa || 'nombre' in b) {
      const nombre = texto(b.nombre, 60);
      if (!nombre) return { error: 'El nombre debe tener entre 1 y 60 caracteres' };
      cuerpo.nombre = nombre;
    }
    if (completa || 'pro' in b) {
      if (typeof b.pro !== 'boolean') return { error: 'Indicá si la categoría es Pro' };
      cuerpo.pro = b.pro;
    }
    if ('orden' in b) {
      if (!ordenValido(b.orden)) return { error: 'El orden no es válido' };
      cuerpo.orden = b.orden;
    }
    return { cuerpo };
  }

  router.post('/rumbo/categorias', async (req, res) => {
    if (!esAdmin(db) || !cliente) return falla(res, 403, MENSAJE_ADMIN);
    const { cuerpo, error } = cuerpoCategoria(req.body ?? {}, true);
    if (error) return falla(res, 400, error);
    if (!('orden' in cuerpo)) {
      const { categorias } = await clasesRumbo.leer();
      cuerpo.orden = categorias.reduce((m, c) => Math.max(m, c.orden ?? 0), -1) + 1;
    }
    const filas = await escribir(res, { metodo: 'POST', tabla: 'clases_categorias', cuerpo });
    if (filas) res.status(201).json({ id: filas[0]?.id ?? null });
  });

  router.patch('/rumbo/categorias/:id', async (req, res) => {
    const id = idNube(req, res);
    if (!id) return undefined;
    if (!esAdmin(db) || !cliente) return falla(res, 403, MENSAJE_ADMIN);
    const { cuerpo, error } = cuerpoCategoria(req.body ?? {}, false);
    if (error) return falla(res, 400, error);
    if (!Object.keys(cuerpo).length) return falla(res, 400, 'No hay nada para actualizar');
    const filas = await escribir(res, { metodo: 'PATCH', tabla: 'clases_categorias', id, cuerpo });
    if (filas) res.json({ ok: true });
    return undefined;
  });

  router.delete('/rumbo/categorias/:id', async (req, res) => {
    const id = idNube(req, res);
    if (!id) return undefined;
    const filas = await escribir(res, { metodo: 'DELETE', tabla: 'clases_categorias', id });
    if (filas) res.json({ ok: true });
    return undefined;
  });

  router.post('/rumbo/videos', async (req, res) => {
    if (!esAdmin(db) || !cliente) return falla(res, 403, MENSAJE_ADMIN);
    const b = req.body ?? {};
    if (typeof b.categoria_id !== 'string' || !ID_NUBE.test(b.categoria_id)) return falla(res, 400, MENSAJE_CATEGORIA);
    const { id: youtubeId, error } = idDeLink(b.link);
    if (error) return falla(res, 400, error);
    const titulo = texto(b.titulo, 100);
    if (!titulo) return falla(res, 400, 'El título debe tener entre 1 y 100 caracteres');
    const minutos = b.minutos ?? null;
    if (!minutosValidos(minutos)) return falla(res, 400, 'Los minutos deben ser un número entero entre 1 y 240');
    const { categorias } = await clasesRumbo.leer();
    const categoria = categorias.find(c => c.id === b.categoria_id);
    const orden = (categoria?.videos ?? []).reduce((m, v) => Math.max(m, v.orden ?? 0), -1) + 1;
    const filas = await escribir(res, {
      metodo: 'POST', tabla: 'clases_videos', cuerpo: { categoria_id: b.categoria_id, titulo, youtube_id: youtubeId, minutos, orden },
    });
    if (filas) res.status(201).json({ id: filas[0]?.id ?? null });
    return undefined;
  });

  router.patch('/rumbo/videos/:id', async (req, res) => {
    const id = idNube(req, res);
    if (!id) return undefined;
    if (!esAdmin(db) || !cliente) return falla(res, 403, MENSAJE_ADMIN);
    const b = req.body ?? {};
    const cuerpo = {};
    if ('titulo' in b) {
      const titulo = texto(b.titulo, 100);
      if (!titulo) return falla(res, 400, 'El título debe tener entre 1 y 100 caracteres');
      cuerpo.titulo = titulo;
    }
    if ('minutos' in b) {
      if (!minutosValidos(b.minutos)) return falla(res, 400, 'Los minutos deben ser un número entero entre 1 y 240');
      cuerpo.minutos = b.minutos;
    }
    if ('orden' in b) {
      if (!ordenValido(b.orden)) return falla(res, 400, 'El orden no es válido');
      cuerpo.orden = b.orden;
    }
    if ('link' in b) {
      const { id: youtubeId, error } = idDeLink(b.link);
      if (error) return falla(res, 400, error);
      cuerpo.youtube_id = youtubeId;
    }
    if (!Object.keys(cuerpo).length) return falla(res, 400, 'No hay nada para actualizar');
    const filas = await escribir(res, { metodo: 'PATCH', tabla: 'clases_videos', id, cuerpo });
    if (filas) res.json({ ok: true });
    return undefined;
  });

  router.delete('/rumbo/videos/:id', async (req, res) => {
    const id = idNube(req, res);
    if (!id) return undefined;
    const filas = await escribir(res, { metodo: 'DELETE', tabla: 'clases_videos', id });
    if (filas) res.json({ ok: true });
    return undefined;
  });

  // ---- "Terminé la clase": queda como una sesión finalizada, sin series ----

  router.post('/terminar', (req, res) => {
    const b = req.body ?? {};
    if (b.origen !== 'rumbo' && b.origen !== 'propia') return falla(res, 400, 'El origen de la clase no es válido');
    const titulo = texto(b.titulo, 100);
    if (!titulo) return falla(res, 400, 'El título debe tener entre 1 y 100 caracteres');
    if (!entero(b.segundos) || b.segundos < 1 || b.segundos > MAX_SEGUNDOS) return falla(res, 400, 'La duración debe estar entre 1 segundo y 6 horas');
    const fin = ahora();
    const inicio = new Date(fin.getTime() - b.segundos * 1000);
    const r = db.prepare("INSERT INTO sesiones (persona_id, titulo, fecha, fin, duracion, estado) VALUES (?, ?, ?, ?, ?, 'finalizada')")
      .run(req.persona, `Clase: ${titulo}`, inicio.toISOString(), fin.toISOString(), b.segundos);
    try { alFinalizar(); } catch (err) { console.error('[clases]', err.message); }
    res.status(201).json({ sesion_id: Number(r.lastInsertRowid) });
  });

  return router;
}
