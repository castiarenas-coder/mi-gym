import { Router } from 'express';
import fs from 'node:fs';
import { aFechaLocal, diaLocal, edadDesde, fechaValida, inicioDeSemana } from '../calculos.js';
import { normalizar } from '../normalizar.js';
import { ALERGENOS, CARNES, GRUPOS, TAGS, etiquetasReceta } from '../nutricion/catalogo.js';
import { HUECO, bloqueo, faltaCuestionario, faltantes, generarPlan, momentosValidos, objetivos, traducirObjetivo } from '../nutricion/motor.js';

const falla = (res, status, error, extra = {}) => res.status(status).json({ error, ...extra });
const MSG_BLOQUEO = 'Para tu caso, armá tu alimentación con un/a nutricionista matriculado/a';
const MSG_FALTAN = 'Faltan datos para armar tu plan';
const OBJETIVOS_NUTRI = ['bajar_grasa', 'mantener', 'ganar_musculo', 'comer_sano'];
const DIAS_SUGERIDOS = 30;
const numero = v => typeof v === 'number' && Number.isFinite(v);
const subconjunto = (v, validos) => Array.isArray(v) && new Set(v).size === v.length && v.every(x => validos.includes(x));

/** Lunes de AAAA-MM-DD: true si la fecha es real y cae en lunes. */
const esLunes = semana => fechaValida(semana) && inicioDeSemana(semana) === semana;

export function nutricionRouter(db, { catalogo, ahora = () => new Date(), alFinalizar = () => {}, creditosArchivo = null } = {}) {
  const router = Router();
  const avisar = () => { try { alFinalizar(); } catch (err) { console.error('[nutricion]', err.message); } };
  // Marca de tiempo del mismo reloj que las columnas `actualizado` de la sincronización, así `generado` y los cambios son comparables.
  const marca = () => db.prepare('SELECT ahora_sync() AS t').get().t;

  // Mismo perfil y último peso que GET /api/perfil (progreso.js), en la forma que espera el motor.
  function perfilYPeso(persona) {
    const p = db.prepare('SELECT altura AS altura_cm, edad, fecha_nacimiento, sexo, actividad, objetivo FROM perfil WHERE persona_id = ?').get(persona)
      ?? { altura_cm: null, edad: null, fecha_nacimiento: null, sexo: null, actividad: null, objetivo: null };
    if (p.fecha_nacimiento) p.edad = edadDesde(p.fecha_nacimiento, ahora());
    const ultimo = db.prepare('SELECT peso_kg FROM medidas WHERE persona_id = ? AND peso_kg IS NOT NULL ORDER BY fecha DESC LIMIT 1').get(persona);
    return { perfil: p, peso_kg: ultimo?.peso_kg ?? null };
  }
  const leerNp = persona => {
    const f = db.prepare('SELECT datos, actualizado FROM nutricion_perfil WHERE persona_id = ?').get(persona);
    return f ? { datos: JSON.parse(f.datos), actualizado: f.actualizado } : null;
  };
  const leerPlan = (persona, semana) => db.prepare('SELECT * FROM nutricion_planes WHERE persona_id = ? AND semana = ?').get(persona, semana);
  const planDeFila = f => {
    const { dias, aflojado, avisos } = JSON.parse(f.contenido);
    return { semana: f.semana, semilla: f.semilla, version_catalogo: f.version_catalogo, objetivos: JSON.parse(f.objetivos), dias, aflojado, avisos, generado: f.generado };
  };

  // ---- Validación del cuestionario ----
  function validarDatos(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return 'Los datos del cuestionario no son válidos';
    const ids = v => Array.isArray(v) && new Set(v).size === v.length && v.every(x => typeof x === 'string' && catalogo.alimentos.has(x));
    const reglas = {
      objetivo: v => OBJETIVOS_NUTRI.includes(v) || 'El objetivo no es válido',
      ritmo: v => [0, 0.25, 0.5].includes(v) || 'El ritmo debe ser 0, 0,25 o 0,5 kg por semana',
      restricciones: v => subconjunto(v, TAGS) || 'Alguna restricción no es válida',
      alergias: v => subconjunto(v, ALERGENOS) || 'Alguna alergia no es válida',
      no_como: v => subconjunto(v, CARNES) || 'Alguna carne elegida no es válida',
      no_me_gusta: v => ids(v) || 'Hay alimentos que no existen en la lista de "no me gusta"',
      disponibles: v => ids(v) || 'Hay alimentos que no existen en la lista de disponibles',
      momentos: v => momentosValidos(v) || 'Elegí entre 3 y 6 comidas sin repetir, con al menos 2 entre desayuno, almuerzo y cena',
      tiempo: v => v === null || v === 10 || v === 30 || 'El tiempo debe ser 10 o 30 minutos',
      presupuesto: v => v === null || [1, 2, 3].includes(v) || 'El presupuesto debe ser 1, 2 o 3',
      entreno: v => (v !== null && typeof v === 'object' && !Array.isArray(v)
        && Array.isArray(v.dias) && new Set(v.dias).size === v.dias.length && v.dias.every(x => Number.isInteger(x) && x >= 0 && x <= 6)
        && (v.momento === null || v.momento === undefined || Object.hasOwn(HUECO, v.momento))) || 'El entrenamiento no es válido (días de 0 a 6 y momento mañana, mediodía, tarde o noche)',
      agua_ml: v => v === null || (numero(v) && v >= 500 && v <= 10000) || 'El agua debe estar entre 500 y 10000 ml',
      // Fecha y hora (ISO) en que la persona aceptó el aviso, o null si todavía no.
      aviso_aceptado: v => v === null || (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) && !Number.isNaN(Date.parse(v))) || 'El aviso aceptado debe ser una fecha y hora válida o null',
      paso: v => (Number.isInteger(v) && v >= 0 && v <= 20) || 'El paso del cuestionario no es válido',
      peso_objetivo: v => v === null || (numero(v) && v >= 20 && v <= 400) || 'El peso objetivo debe estar entre 20 y 400 kg',
      embarazo: v => typeof v === 'boolean' || 'Embarazo o lactancia debe ser sí o no',
      condicion: v => typeof v === 'boolean' || 'La condición de salud debe ser sí o no',
      // "Armar mi plan" lo pone en true: la persona terminó el cuestionario al menos una vez.
      completo: v => typeof v === 'boolean' || 'Completo debe ser sí o no',
    };
    for (const [k, v] of Object.entries(d)) {
      const regla = reglas[k];
      if (!regla) return `El campo "${k}" no existe en el cuestionario`;
      const r = regla(v);
      if (r !== true) return r;
    }
    return null;
  }

  function diasDeEntreno(persona) {
    const desde = new Date(ahora().getTime() - DIAS_SUGERIDOS * 86400000).toISOString();
    const filas = db.prepare("SELECT fecha FROM sesiones WHERE persona_id = ? AND estado = 'finalizada' AND fecha >= ?").all(persona, desde);
    const dias = new Set();
    for (const f of filas) {
      const [y, m, d] = diaLocal(f.fecha).split('-').map(Number);
      dias.add((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7);
    }
    return [...dias].sort((a, b) => a - b);
  }

  // El plan de esta semana se generó antes del último cambio del perfil, de la medida de peso más reciente o del cuestionario.
  function desactualizado(persona, np) {
    const plan = db.prepare('SELECT generado FROM nutricion_planes WHERE persona_id = ? AND semana = ?').get(persona, inicioDeSemana(aFechaLocal(ahora())));
    if (!plan) return false;
    const peso = db.prepare('SELECT actualizado, fecha FROM medidas WHERE persona_id = ? AND peso_kg IS NOT NULL ORDER BY fecha DESC LIMIT 1').get(persona);
    const perfil = db.prepare('SELECT actualizado FROM perfil WHERE persona_id = ?').get(persona);
    const marcas = [perfil?.actualizado, peso ? (peso.actualizado ?? peso.fecha) : null, np?.actualizado].filter(Boolean);
    return marcas.some(m => m > plan.generado);
  }

  function respuestaPerfil(persona) {
    const { perfil, peso_kg } = perfilYPeso(persona);
    const np = leerNp(persona);
    const bloq = bloqueo(perfil, np);
    const faltan = faltantes(perfil, peso_kg);
    faltan.push(...faltaCuestionario(perfil, np));
    return {
      datos: np?.datos ?? {},
      objetivos: bloq || faltan.length ? null : objetivos(perfil, peso_kg, np),
      bloqueado: bloq,
      faltan,
      desactualizado: desactualizado(persona, np),
      dias_entreno_sugeridos: diasDeEntreno(persona),
    };
  }

  router.get('/perfil', (req, res) => res.json(respuestaPerfil(req.persona)));

  // PUT reemplaza `datos` completo: el cliente siempre manda el objeto entero.
  router.put('/perfil', (req, res) => {
    const body = req.body ?? {};
    const datos = body.datos !== undefined ? body.datos : body;
    const error = validarDatos(datos);
    if (error) return falla(res, 400, error);
    db.prepare(`INSERT INTO nutricion_perfil (persona_id, datos) VALUES (?, ?)
      ON CONFLICT (persona_id) DO UPDATE SET datos = excluded.datos`).run(req.persona, JSON.stringify(datos));
    if (datos.objetivo !== undefined) {
      const objetivo = traducirObjetivo(datos.objetivo);
      db.prepare('INSERT OR IGNORE INTO perfil (persona_id) VALUES (?)').run(req.persona);
      const actual = db.prepare('SELECT objetivo FROM perfil WHERE persona_id = ?').get(req.persona)?.objetivo;
      if (actual !== objetivo) db.prepare('UPDATE perfil SET objetivo = ? WHERE persona_id = ?').run(objetivo, req.persona);
    }
    avisar();
    res.json(respuestaPerfil(req.persona));
  });

  // ---- Catálogo ----
  router.get('/catalogo', (req, res) => {
    const { grupo, q } = req.query;
    if (grupo !== undefined && !GRUPOS.includes(grupo)) return falla(res, 400, 'El grupo no existe');
    const buscado = typeof q === 'string' ? normalizar(q) : '';
    const lista = [...catalogo.alimentos.values()]
      .filter(a => !a.retirado && (grupo === undefined || a.grupo === grupo) && (!buscado || normalizar(a.nombre).includes(buscado)))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    res.json(lista);
  });

  router.get('/recetas/:id', (req, res) => {
    const r = catalogo.recetas.get(req.params.id);
    if (!r) return falla(res, 404, 'No existe esa receta');
    const componentes = r.componentes.map(c => ({ ...c, nombre: catalogo.alimentos.get(c.alimento)?.nombre ?? c.alimento }));
    res.json({ ...r, componentes, etiquetas: etiquetasReceta(r, catalogo.alimentos) });
  });

  // ---- Planes ----
  router.post('/planes', (req, res) => {
    const { semana, regenerar } = req.body ?? {};
    if (!esLunes(semana)) return falla(res, 400, 'La semana debe ser AAAA-MM-DD y caer en lunes');
    const { perfil, peso_kg } = perfilYPeso(req.persona);
    const np = leerNp(req.persona);
    const bloq = bloqueo(perfil, np);
    if (bloq) return falla(res, 409, MSG_BLOQUEO, { motivo: bloq.motivo });
    // Antes de devolver un plan guardado: el cuestionario tiene que seguir completo (por ejemplo, si el sexo
    // cambió a mujer y falta la respuesta de embarazo). La fila no se borra.
    const faltaQ = faltaCuestionario(perfil, np);
    if (faltaQ.length) return falla(res, 400, MSG_FALTAN, { faltan: [...faltantes(perfil, peso_kg), ...faltaQ] });
    const previo = leerPlan(req.persona, semana);
    if (previo && !regenerar) return res.json(planDeFila(previo));

    const uid = db.prepare('SELECT uid FROM personas WHERE id = ?').get(req.persona).uid;
    const semilla = previo ? previo.semilla + 1 : 0;
    const plan = generarPlan({ perfil, peso_kg, np, catalogo, uidPersona: uid, semana, semilla });
    if (plan.bloqueado) return falla(res, 409, MSG_BLOQUEO, { motivo: plan.bloqueado.motivo });
    if (plan.faltan) return falla(res, 400, MSG_FALTAN, { faltan: plan.faltan });

    const contenido = JSON.stringify({ dias: plan.dias, aflojado: plan.aflojado, avisos: plan.avisos });
    const generado = marca();
    if (previo) {
      db.prepare('UPDATE nutricion_planes SET semilla = ?, version_catalogo = ?, objetivos = ?, contenido = ?, generado = ? WHERE id = ?')
        .run(semilla, plan.version_catalogo, JSON.stringify(plan.objetivos), contenido, generado, previo.id);
    } else {
      db.prepare('INSERT INTO nutricion_planes (persona_id, semana, semilla, version_catalogo, objetivos, contenido, generado) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(req.persona, semana, semilla, plan.version_catalogo, JSON.stringify(plan.objetivos), contenido, generado);
    }
    avisar();
    res.status(previo ? 200 : 201).json(planDeFila(leerPlan(req.persona, semana)));
  });

  router.get('/planes/:semana', (req, res) => {
    if (!esLunes(req.params.semana)) return falla(res, 400, 'La semana debe ser AAAA-MM-DD y caer en lunes');
    const fila = leerPlan(req.persona, req.params.semana);
    if (!fila) return falla(res, 404, 'No hay un plan para esa semana');
    const { perfil } = perfilYPeso(req.persona);
    const np = leerNp(req.persona);
    const bloq = bloqueo(perfil, np);
    if (bloq) return falla(res, 409, MSG_BLOQUEO, { motivo: bloq.motivo });
    const faltaQ = faltaCuestionario(perfil, np);
    if (faltaQ.length) return falla(res, 400, MSG_FALTAN, { faltan: faltaQ });
    res.json(planDeFila(fila));
  });

  // ---- Créditos de fotos ----
  router.get('/creditos', (_req, res) => {
    try { res.json(creditosArchivo ? JSON.parse(fs.readFileSync(creditosArchivo, 'utf8')) : []); } catch { res.json([]); }
  });

  return router;
}
