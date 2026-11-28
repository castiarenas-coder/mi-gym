// Running: planes, carreras guardadas, resumen y récords. La carrera en curso vive en el archivo del servicio nativo.
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { aFechaLocal, diaLocal, inicioDeSemana, sumarDias } from '../calculos.js';
import { importarPendientes } from '../carreras/importar.js';
import { PLANES, DIAS_POR_SEMANA, buscarDia, duracionPlanificada, progresoPlan, tituloCarrera } from '../carreras/planes.js';

const falla = (res, status, error) => res.status(status).json({ error });
const numero = v => typeof v === 'number' && Number.isFinite(v);
const SEMANAS_RESUMEN = 12;
const MAX_NOTA = 500;

function json(texto, defecto) {
  try { return JSON.parse(texto); } catch { return defecto; }
}

const ritmo = c => (c.distancia_m < 100 ? null : Math.round(c.duracion_s / c.distancia_m * 1000));

const item = c => ({
  id: c.id, inicio: c.inicio, duracion_s: c.duracion_s, distancia_m: c.distancia_m, ritmo_s_km: ritmo(c),
  titulo: tituloCarrera(c), modo: c.modo,
});

function validarObjetivo(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return 'Falta el objetivo de la carrera';
  if (o.tipo === 'distancia' && numero(o.valor) && o.valor >= 100 && o.valor <= 100000) return null;
  if (o.tipo === 'tiempo' && numero(o.valor) && o.valor >= 60 && o.valor <= 36000) return null;
  if (o.tipo === 'distancia') return 'La distancia objetivo debe estar entre 100 m y 100 km';
  if (o.tipo === 'tiempo') return 'El tiempo objetivo debe estar entre 1 y 600 minutos';
  return 'El tipo de objetivo no es válido';
}

export function carrerasRouter(db, { carrerasDir = null, ahora = () => new Date(), alImportar = () => {} } = {}) {
  const router = Router();
  const propia = (id, persona) => db.prepare('SELECT * FROM carreras WHERE id = ? AND persona_id = ?').get(id, persona);
  const idDe = crudo => (/^\d{1,15}$/.test(crudo) ? Number(crudo) : null);

  router.get('/planes', (req, res) => {
    res.json(PLANES.map(p => {
      const { completados, siguiente } = progresoPlan(db, req.persona, p.id);
      const dias = [];
      p.semanas.forEach((sem, i) => sem.dias.forEach((d, j) => dias.push({
        numero: i * DIAS_POR_SEMANA + j, semana: i + 1, dia: j + 1, titulo: d.titulo, duracion_s: duracionPlanificada(d),
      })));
      return {
        id: p.id, nombre: p.nombre, descripcion: p.descripcion, semanas: p.semanas.length,
        dias_por_semana: DIAS_POR_SEMANA, completados, siguiente, dias,
      };
    }));
  });

  // Solo arma la configuración que el servicio nativo escribe en su archivo: no guarda nada.
  router.post('/iniciar', (req, res) => {
    const b = req.body ?? {};
    const { modo } = b;
    let objetivo = null;
    let intervalos = null;
    let planId = null;
    let planDia = null;
    if (modo === 'objetivo') {
      const err = validarObjetivo(b.objetivo);
      if (err) return falla(res, 400, err);
      objetivo = { tipo: b.objetivo.tipo, valor: b.objetivo.valor };
    } else if (modo === 'plan') {
      const dia = typeof b.plan_id === 'string' ? buscarDia(b.plan_id, b.plan_dia) : null;
      if (!dia) return falla(res, 400, 'El día del plan no existe');
      planId = b.plan_id;
      planDia = b.plan_dia;
      objetivo = dia.objetivo ? { tipo: dia.objetivo.tipo, valor: dia.objetivo.valor } : null;
      intervalos = dia.intervalos ? dia.intervalos.map(i => ({ tipo: i.tipo, s: i.s })) : null;
    } else if (modo !== 'libre') {
      return falla(res, 400, 'El modo de carrera no es válido');
    }
    const uid = db.prepare('SELECT uid FROM personas WHERE id = ?').get(req.persona).uid;
    res.json({
      id: randomUUID(), persona: uid, modo, objetivo, plan_id: planId, plan_dia: planDia, intervalos,
      titulo: tituloCarrera({ modo, objetivo, plan_id: planId, plan_dia: planDia }),
    });
  });

  // Trae las carreras terminadas por el servicio nativo (nunca las que siguen en curso).
  router.post('/importar', (_req, res) => {
    const resultados = carrerasDir ? importarPendientes(db, carrerasDir) : [];
    const importadas = resultados.filter(r => r.estado === 'importada' || r.estado === 'ya_estaba').map(r => ({ uid: r.uid, id: r.id }));
    const descartadas = resultados.filter(r => r.estado === 'descartada' || r.estado === 'invalida').map(r => r.uid);
    if (resultados.some(r => r.estado === 'importada')) {
      try { alImportar(); } catch (err) { console.error('[carreras]', err.message); }
    }
    res.json({ importadas, descartadas });
  });

  router.get('/', (req, res) => {
    const limit = req.query.limit === undefined ? 50 : /^\d{1,4}$/.test(req.query.limit) ? Number(req.query.limit) : NaN;
    const offset = req.query.offset === undefined ? 0 : /^\d{1,9}$/.test(req.query.offset) ? Number(req.query.offset) : NaN;
    if (!(limit >= 1 && limit <= 200)) return falla(res, 400, 'El límite debe estar entre 1 y 200');
    if (!Number.isSafeInteger(offset)) return falla(res, 400, 'El desplazamiento no es válido');
    const total = db.prepare('SELECT COUNT(*) AS n FROM carreras WHERE persona_id = ?').get(req.persona).n;
    const filas = db.prepare('SELECT * FROM carreras WHERE persona_id = ? ORDER BY inicio DESC, id DESC LIMIT ? OFFSET ?').all(req.persona, limit, offset);
    res.json({ total, limit, offset, items: filas.map(item) });
  });

  router.get('/resumen', (req, res) => {
    const filas = db.prepare('SELECT id, inicio, distancia_m, mejor_5k_s, mejor_10k_s FROM carreras WHERE persona_id = ? ORDER BY inicio, id').all(req.persona);
    const actual = inicioDeSemana(aFechaLocal(ahora()));
    const semanas = [];
    for (let i = SEMANAS_RESUMEN - 1; i >= 0; i--) semanas.push({ inicio: sumarDias(actual, -7 * i), distancia_m: 0, carreras: 0 });
    const porInicio = new Map(semanas.map(sem => [sem.inicio, sem]));
    let mejor5 = null;
    let mejor10 = null;
    let larga = null;
    for (const f of filas) {
      const sem = porInicio.get(inicioDeSemana(diaLocal(f.inicio)));
      if (sem) { sem.distancia_m += f.distancia_m; sem.carreras++; }
      if (f.mejor_5k_s !== null && (!mejor5 || f.mejor_5k_s < mejor5.segundos)) mejor5 = { segundos: f.mejor_5k_s, carrera_id: f.id, inicio: f.inicio };
      if (f.mejor_10k_s !== null && (!mejor10 || f.mejor_10k_s < mejor10.segundos)) mejor10 = { segundos: f.mejor_10k_s, carrera_id: f.id, inicio: f.inicio };
      if (!larga || f.distancia_m > larga.distancia_m) larga = { distancia_m: f.distancia_m, carrera_id: f.id, inicio: f.inicio };
    }
    for (const sem of semanas) sem.distancia_m = Math.round(sem.distancia_m * 10) / 10;
    const { distancia_m, carreras } = semanas.at(-1);
    res.json({ semanas, esta_semana: { distancia_m, carreras }, total: filas.length, records: { mejor_5k: mejor5, mejor_10k: mejor10, mas_larga: larga } });
  });

  // Récords que esta carrera logró frente a las anteriores de la misma persona.
  function recordsDe(c) {
    const prev = db.prepare(`SELECT MIN(mejor_5k_s) AS m5, MIN(mejor_10k_s) AS m10, MAX(distancia_m) AS larga, COUNT(*) AS n
      FROM carreras WHERE persona_id = ? AND id != ? AND (inicio < ? OR (inicio = ? AND id < ?))`).get(c.persona_id, c.id, c.inicio, c.inicio, c.id);
    const out = [];
    if (c.mejor_5k_s !== null && (prev.m5 === null || c.mejor_5k_s < prev.m5)) out.push({ tipo: '5k', valor: c.mejor_5k_s, anterior: prev.m5 });
    if (c.mejor_10k_s !== null && (prev.m10 === null || c.mejor_10k_s < prev.m10)) out.push({ tipo: '10k', valor: c.mejor_10k_s, anterior: prev.m10 });
    if (prev.n > 0 && c.distancia_m > prev.larga) out.push({ tipo: 'larga', valor: c.distancia_m, anterior: prev.larga });
    return out;
  }

  const detalle = c => ({
    ...item(c), fin: c.fin, nota: c.nota, objetivo: c.objetivo === null ? null : json(c.objetivo, null),
    plan_id: c.plan_id, plan_dia: c.plan_dia, parciales: json(c.parciales, []), recorrido: json(c.recorrido, []), records: recordsDe(c),
  });

  router.get('/:id', (req, res) => {
    const id = idDe(req.params.id);
    const c = id === null ? null : propia(id, req.persona);
    if (!c) return falla(res, 404, 'No existe esa carrera');
    res.json(detalle(c));
  });

  router.patch('/:id', (req, res) => {
    const id = idDe(req.params.id);
    const c = id === null ? null : propia(id, req.persona);
    if (!c) return falla(res, 404, 'No existe esa carrera');
    const { nota } = req.body ?? {};
    if (nota !== null && typeof nota !== 'string') return falla(res, 400, 'La nota debe ser un texto');
    const limpia = nota === null ? null : nota.trim() || null;
    if (limpia !== null && limpia.length > MAX_NOTA) return falla(res, 400, `La nota admite hasta ${MAX_NOTA} caracteres`);
    db.prepare('UPDATE carreras SET nota = ? WHERE id = ?').run(limpia, id);
    res.json(detalle(propia(id, req.persona)));
  });

  router.delete('/:id', (req, res) => {
    const id = idDe(req.params.id);
    if (id === null || !propia(id, req.persona)) return falla(res, 404, 'No existe esa carrera');
    db.prepare('DELETE FROM carreras WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  return router;
}
