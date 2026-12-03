import { Router } from 'express';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { aFechaLocal, diaLocal, edadDesde, fechaValida, inicioDeSemana, sumarDias } from '../calculos.js';
import { normalizar } from '../normalizar.js';
import { ALERGENOS, CARNES, GRUPOS, TAGS, etiquetasReceta } from '../nutricion/catalogo.js';
import { listaCompras } from '../nutricion/compras.js';
import { nombreArchivo, registroACsv } from '../nutricion/exportar.js';
import { armarHistorial } from '../nutricion/historial.js';
import { uidPlan, valoresAlimento, valoresPropio, valoresComidaPlan, valoresCambio, reescalar, totales } from '../nutricion/registro.js';
import { HUECO, ORDEN, bloqueo, candidatas, faltaCuestionario, faltantes, generarPlan, momentosValidos, objetivos, traducirObjetivo } from '../nutricion/motor.js';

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

  // ---- Registro de comidas y alimentos libres ----
  const personaUid = persona => db.prepare('SELECT uid FROM personas WHERE id = ?').get(persona).uid;
  const ML_MIN = 50, ML_MAX = 2000;
  const ORIGENES = ['plan', 'cambio', 'alimento', 'propio', 'agua'];
  const COLS_REG = 'uid, origen, momento, nombre, cantidad, unidad, gramos, kcal, prot, carb, grasa, ml, receta_id, alimento_id, propio_uid, reemplaza, semana, fecha, actualizado';
  const COLS_PROPIO = 'uid, nombre, porcion_texto, porcion_g, kcal, prot, carb, grasa';
  const MSG_AGUA = `El agua debe estar entre ${ML_MIN} y ${ML_MAX} ml`;

  /** Rango de fechas aceptado: hoy local menos 365 días hasta mañana. */
  function fechaDeRegistro(f) {
    if (!fechaValida(f)) return 'La fecha debe ser AAAA-MM-DD';
    const hoy = aFechaLocal(ahora());
    if (f < sumarDias(hoy, -365) || f > sumarDias(hoy, 1)) return 'La fecha está fuera del rango permitido (hasta un año atrás y hasta mañana)';
    return null;
  }
  const comidasDelPlan = (persona, fecha) => {
    const fila = leerPlan(persona, inicioDeSemana(fecha));
    if (!fila) return null;
    return JSON.parse(fila.contenido).dias.find(d => d.fecha === fecha)?.comidas ?? null;
  };
  const leerRegistro = (uid, persona) => db.prepare(`SELECT ${COLS_REG} FROM nutricion_registro WHERE uid = ? AND persona_id = ?`).get(uid, persona);
  const guardar = (persona, v) => {
    const cols = ['uid', 'persona_id', 'fecha', 'momento', 'origen', 'semana', 'receta_id', 'alimento_id', 'propio_uid', 'nombre', 'cantidad', 'unidad', 'gramos', 'kcal', 'prot', 'carb', 'grasa', 'ml', 'reemplaza'];
    const fila = { momento: null, semana: null, receta_id: null, alimento_id: null, propio_uid: null, cantidad: null, unidad: null, gramos: null, ml: null, reemplaza: null, ...v, persona_id: persona };
    db.prepare(`INSERT INTO nutricion_registro (${cols.join(', ')}) VALUES (${cols.map(c => '@' + c).join(', ')})
      ON CONFLICT (uid) DO UPDATE SET ${cols.slice(2).map(c => `${c} = excluded.${c}`).join(', ')}`).run(fila);
    return leerRegistro(v.uid, persona);
  };
  /**
   * Si la persona puede ver su plan: misma regla que GET /planes (no bloqueada y cuestionario completo).
   * Devuelve null si puede, o la respuesta de error (409 bloqueo / 400 faltan) que corresponde.
   */
  function planNoVisible(persona) {
    const { perfil } = perfilYPeso(persona);
    const np = leerNp(persona);
    const bloq = bloqueo(perfil, np);
    if (bloq) return [409, MSG_BLOQUEO, { motivo: bloq.motivo }];
    const faltaQ = faltaCuestionario(perfil, np);
    if (faltaQ.length) return [400, MSG_FALTAN, { faltan: faltaQ }];
    return null;
  }
  // Comidas del plan de ese día, solo si la persona puede ver el plan.
  const comidasVisibles = (persona, fecha) => (planNoVisible(persona) ? null : comidasDelPlan(persona, fecha));
  const salidaRegistro = (r, comidas) => {
    const { semana, fecha, ...resto } = r;
    let version_anterior = false;
    // Sin plan visible (o sin plan ese día) no hay contra qué comparar: nunca es "versión anterior".
    if (comidas && (r.origen === 'plan' || r.origen === 'cambio')) {
      const actual = comidas?.find(c => c.momento === r.momento)?.receta_id ?? null;
      version_anterior = actual !== (r.origen === 'plan' ? r.receta_id : r.reemplaza);
    }
    return { ...resto, version_anterior };
  };

  router.get('/registro', (req, res) => {
    const fecha = req.query.fecha ?? aFechaLocal(ahora());
    const e = fechaDeRegistro(fecha);
    if (e) return falla(res, 400, e);
    const comidas = comidasVisibles(req.persona, fecha);
    const filas = db.prepare(`SELECT ${COLS_REG} FROM nutricion_registro WHERE persona_id = ? AND fecha = ? ORDER BY id`).all(req.persona, fecha);
    const { perfil, peso_kg } = perfilYPeso(req.persona);
    const np = leerNp(req.persona);
    const sinMetas = bloqueo(perfil, np) || faltantes(perfil, peso_kg).length || faltaCuestionario(perfil, np).length;
    res.json({
      fecha, items: filas.map(r => salidaRegistro(r, comidas)), totales: totales(filas),
      objetivos: sinMetas ? null : objetivos(perfil, peso_kg, np), plan_del_dia: comidas,
    });
  });

  router.get('/historial', (req, res) => {
    const n = req.query.semanas === undefined ? 8 : Number(req.query.semanas);
    if (!Number.isInteger(n) || n < 1 || n > 26 || req.query.semanas === '') return falla(res, 400, 'semanas tiene que ser un número entre 1 y 26');
    const hoy = aFechaLocal(ahora());
    const lunes = inicioDeSemana(hoy);
    const desde = sumarDias(lunes, -7 * (n - 1)), hasta = sumarDias(lunes, 6);
    const registros = db.prepare('SELECT fecha, origen, kcal, prot, carb, grasa, ml FROM nutricion_registro WHERE persona_id = ? AND fecha BETWEEN ? AND ?').all(req.persona, desde, hasta);
    const planes = new Map(db.prepare('SELECT semana, objetivos FROM nutricion_planes WHERE persona_id = ? AND semana BETWEEN ? AND ?').all(req.persona, desde, hasta).map(f => [f.semana, f.objetivos]));
    const { perfil, peso_kg } = perfilYPeso(req.persona);
    const np = leerNp(req.persona);
    const visible = !planNoVisible(req.persona);
    const sinMetas = bloqueo(perfil, np) || faltantes(perfil, peso_kg).length || faltaCuestionario(perfil, np).length;
    const metaDe = semana => {
      if (!visible) return null;
      let o = null;
      if (planes.has(semana)) o = JSON.parse(planes.get(semana));
      else if (semana === lunes && !sinMetas) o = objetivos(perfil, peso_kg, np);
      return o ? { kcal: o.kcal, prot: o.prot } : null;
    };
    res.json(armarHistorial({ hoy, semanas: n, registros, metaDe }));
  });

  // ---- Exportar todo el registro de la persona a CSV (descarga) ----
  router.get('/registro/exportar', (req, res) => {
    const filas = db.prepare('SELECT id, fecha, momento, origen, nombre, cantidad, unidad, gramos, kcal, prot, carb, grasa, ml FROM nutricion_registro WHERE persona_id = ?').all(req.persona);
    const { nombre } = db.prepare('SELECT nombre FROM personas WHERE id = ?').get(req.persona);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${nombreArchivo(nombre, aFechaLocal(ahora()))}"`);
    res.send(registroACsv(filas));
  });

  router.post('/registro', (req, res) => {
    const b = req.body ?? {};
    const eF = fechaDeRegistro(b.fecha);
    if (eF) return falla(res, 400, eF);
    if (!ORIGENES.includes(b.origen)) return falla(res, 400, 'El origen no es válido');
    const base = { fecha: b.fecha };
    let v;
    try {
      if (b.origen === 'agua') {
        if (!numero(b.ml) || b.ml < ML_MIN || b.ml > ML_MAX) return falla(res, 400, MSG_AGUA);
        v = { ...base, uid: randomUUID(), origen: 'agua', nombre: 'Agua', ml: b.ml, kcal: 0, prot: 0, carb: 0, grasa: 0 };
      } else if (b.origen === 'plan' || b.origen === 'cambio') {
        const oculto = planNoVisible(req.persona);
        if (oculto) return falla(res, ...oculto);
        if (typeof b.momento !== 'string') return falla(res, 400, 'Falta el momento de la comida');
        const comida = comidasDelPlan(req.persona, b.fecha)?.find(c => c.momento === b.momento);
        if (!comida) return falla(res, 400, 'Esa comida no está en tu plan');
        const comun = { ...base, uid: uidPlan(personaUid(req.persona), b.fecha, b.momento), momento: b.momento, semana: inicioDeSemana(b.fecha) };
        if (b.origen === 'plan') {
          v = { ...comun, origen: 'plan', receta_id: comida.receta_id ?? null, ...valoresComidaPlan(comida) };
        } else {
          const receta = typeof b.receta_id === 'string' ? catalogo.recetas.get(b.receta_id) : null;
          if (!receta || receta.retirado) return falla(res, 400, 'Esa receta no existe');
          if (receta.id === comida.receta_id) return falla(res, 400, 'Esa ya es la comida del plan');
          const np = leerNp(req.persona);
          if (!candidatas(b.momento, np?.datos, catalogo).recetas.some(r => r.id === receta.id)) return falla(res, 400, 'Esa receta no está entre las opciones para esta comida');
          const c = valoresCambio(receta, Number(comida.kcal) || 0, catalogo, Number(comida.prot) || 0);
          v = { ...comun, origen: 'cambio', receta_id: receta.id, reemplaza: comida.receta_id ?? null, nombre: c.nombre, kcal: c.kcal, prot: c.prot, carb: c.carb, grasa: c.grasa };
        }
      } else {
        if (b.momento !== undefined && b.momento !== null && !ORDEN.includes(b.momento)) return falla(res, 400, 'El momento no es válido');
        const comun = { ...base, uid: randomUUID(), origen: b.origen, momento: b.momento ?? null, cantidad: b.cantidad, unidad: b.unidad };
        if (b.origen === 'alimento') {
          const a = typeof b.alimento_id === 'string' ? catalogo.alimentos.get(b.alimento_id) : null;
          if (!a || a.retirado) return falla(res, 400, 'Ese alimento no existe');
          v = { ...comun, alimento_id: a.id, ...valoresAlimento(a, b.cantidad, b.unidad) };
        } else {
          const p = typeof b.propio_uid === 'string'
            ? db.prepare('SELECT * FROM nutricion_alimentos_propios WHERE uid = ? AND persona_id = ?').get(b.propio_uid, req.persona) : null;
          if (!p) return falla(res, 404, 'No existe ese alimento');
          v = { ...comun, propio_uid: p.uid, ...valoresPropio(p, b.cantidad, b.unidad) };
        }
      }
    } catch (err) { return falla(res, 400, err.message); }
    const r = guardar(req.persona, v);
    avisar();
    res.status(201).json(salidaRegistro(r, comidasVisibles(req.persona, r.fecha)));
  });

  router.patch('/registro/:uid', (req, res) => {
    const r = leerRegistro(req.params.uid, req.persona);
    if (!r) return falla(res, 404, 'No existe ese registro');
    const b = req.body ?? {};
    let cambios;
    if (r.origen === 'agua') {
      if (!numero(b.ml) || b.ml < ML_MIN || b.ml > ML_MAX) return falla(res, 400, MSG_AGUA);
      cambios = { ml: b.ml };
    } else if (r.origen === 'plan' || r.origen === 'cambio') {
      return falla(res, 400, 'Para mover esta comida, destildala y tildala en otro momento');
    } else {
      cambios = {};
      if (b.momento !== undefined) {
        if (b.momento !== null && !ORDEN.includes(b.momento)) return falla(res, 400, 'El momento no es válido');
        cambios.momento = b.momento;
      }
      if (b.cantidad !== undefined || b.unidad !== undefined || b.momento === undefined) {
        try { Object.assign(cambios, reescalar(r, b.cantidad, b.unidad ?? r.unidad)); } catch (err) { return falla(res, 400, err.message); }
      }
    }
    db.prepare(`UPDATE nutricion_registro SET ${Object.keys(cambios).map(c => `${c} = @${c}`).join(', ')} WHERE uid = @uid AND persona_id = @persona_id`)
      .run({ ...cambios, uid: r.uid, persona_id: req.persona });
    avisar();
    const nuevo = leerRegistro(r.uid, req.persona);
    res.json(salidaRegistro(nuevo, comidasVisibles(req.persona, nuevo.fecha)));
  });

  router.delete('/registro/:uid', (req, res) => {
    const x = db.prepare('DELETE FROM nutricion_registro WHERE uid = ? AND persona_id = ?').run(req.params.uid, req.persona);
    if (!x.changes) return falla(res, 404, 'No existe ese registro');
    avisar();
    res.status(204).end();
  });

  // ---- Lista de compras de la semana (desde un día en adelante) ----
  router.get('/compras', (req, res) => {
    const { semana } = req.query;
    if (!esLunes(semana)) return falla(res, 400, 'La semana debe ser AAAA-MM-DD y caer en lunes');
    const desde = req.query.desde ?? semana;
    if (!fechaValida(desde) || desde < semana || desde > sumarDias(semana, 6)) return falla(res, 400, 'La fecha desde tiene que caer dentro de esa semana');
    const oculto = planNoVisible(req.persona);
    if (oculto) return falla(res, ...oculto);
    const fila = leerPlan(req.persona, semana);
    if (!fila) return falla(res, 404, 'Todavía no armaste el plan de esa semana');
    res.json({ semana, desde, ...listaCompras(JSON.parse(fila.contenido).dias, catalogo.alimentos, desde) });
  });

  // ---- Cambiar una comida: hasta 3 recetas equivalentes (misma regla que POST /registro origen 'cambio') ----
  router.get('/cambios', (req, res) => {
    const { semana, fecha, momento } = req.query;
    if (!esLunes(semana)) return falla(res, 400, 'La semana debe ser AAAA-MM-DD y caer en lunes');
    const e = fechaDeRegistro(fecha);
    if (e) return falla(res, 400, e);
    if (typeof momento !== 'string' || !ORDEN.includes(momento)) return falla(res, 400, 'El momento no es válido');
    const oculto = planNoVisible(req.persona);
    if (oculto) return falla(res, ...oculto);
    const np = leerNp(req.persona);
    const fila = leerPlan(req.persona, semana);
    const dia = fila ? JSON.parse(fila.contenido).dias.find(d => d.fecha === fecha) : null;
    const comida = dia?.comidas.find(c => c.momento === momento);
    if (!comida) return falla(res, 404, 'Esa comida no está en tu plan');
    const delDia = new Set(dia.comidas.map(c => c.receta_id));
    const meta = Number(comida.kcal) || 0, prot = Number(comida.prot) || 0;
    const opciones = candidatas(momento, np?.datos, catalogo).recetas
      .filter(r => !delDia.has(r.id))
      .map(r => {
        const v = valoresCambio(r, meta, catalogo, prot);
        return { receta_id: r.id, nombre: r.nombre, foto: r.foto ?? null, kcal: v.kcal, prot: v.prot, carb: v.carb, grasa: v.grasa, items: v.items };
      })
      .sort((a, b) => Math.abs(a.kcal - meta) - Math.abs(b.kcal - meta) || (a.receta_id < b.receta_id ? -1 : a.receta_id > b.receta_id ? 1 : 0))
      .slice(0, 3);
    res.json({ opciones });
  });

  // ---- Alimentos libres ("Mis alimentos") ----
  const rango = (v, min, max) => numero(v) && v >= min && v <= max;
  const NOMBRE_MACRO = { prot: 'Las proteínas', carb: 'Los carbohidratos', grasa: 'Las grasas' };
  function validarPropio(p) {
    if (typeof p.nombre !== 'string' || !p.nombre || p.nombre.length > 60) return 'El nombre debe tener entre 1 y 60 caracteres';
    if (!rango(p.kcal, 1, 3000)) return 'Las kcal por porción deben estar entre 1 y 3000';
    if (p.porcion_texto !== null && (typeof p.porcion_texto !== 'string' || p.porcion_texto.length > 40)) return 'La porción puede tener hasta 40 caracteres';
    if (p.porcion_g !== null && !rango(p.porcion_g, 1, 2000)) return 'Los gramos por porción deben estar entre 1 y 2000';
    for (const k of ['prot', 'carb', 'grasa']) if (!rango(p[k], 0, 300)) return `${NOMBRE_MACRO[k]} deben estar entre 0 y 300`;
    return null;
  }
  const normalizarPropio = b => ({
    nombre: typeof b.nombre === 'string' ? b.nombre.trim() : b.nombre,
    porcion_texto: b.porcion_texto === undefined || b.porcion_texto === '' ? null : b.porcion_texto,
    porcion_g: b.porcion_g ?? null,
    kcal: b.kcal, prot: b.prot ?? 0, carb: b.carb ?? 0, grasa: b.grasa ?? 0,
  });
  const leerPropio = (uid, persona) => db.prepare(`SELECT ${COLS_PROPIO} FROM nutricion_alimentos_propios WHERE uid = ? AND persona_id = ?`).get(uid, persona);

  router.get('/propios', (req, res) => {
    res.json(db.prepare(`SELECT ${COLS_PROPIO} FROM nutricion_alimentos_propios WHERE persona_id = ? ORDER BY nombre COLLATE NOCASE, id`).all(req.persona));
  });

  router.post('/propios', (req, res) => {
    const p = normalizarPropio(req.body ?? {});
    const e = validarPropio(p);
    if (e) return falla(res, 400, e);
    const uid = randomUUID();
    db.prepare('INSERT INTO nutricion_alimentos_propios (uid, persona_id, nombre, porcion_texto, porcion_g, kcal, prot, carb, grasa) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(uid, req.persona, p.nombre, p.porcion_texto, p.porcion_g, p.kcal, p.prot, p.carb, p.grasa);
    avisar();
    res.status(201).json(leerPropio(uid, req.persona));
  });

  router.patch('/propios/:uid', (req, res) => {
    const actual = leerPropio(req.params.uid, req.persona);
    if (!actual) return falla(res, 404, 'No existe ese alimento');
    const { uid: _uid, ...datos } = actual;
    const p = normalizarPropio({ ...datos, ...(req.body ?? {}) });
    const e = validarPropio(p);
    if (e) return falla(res, 400, e);
    db.prepare('UPDATE nutricion_alimentos_propios SET nombre = ?, porcion_texto = ?, porcion_g = ?, kcal = ?, prot = ?, carb = ?, grasa = ? WHERE uid = ? AND persona_id = ?')
      .run(p.nombre, p.porcion_texto, p.porcion_g, p.kcal, p.prot, p.carb, p.grasa, actual.uid, req.persona);
    avisar();
    res.json(leerPropio(actual.uid, req.persona));
  });

  router.delete('/propios/:uid', (req, res) => {
    const x = db.prepare('DELETE FROM nutricion_alimentos_propios WHERE uid = ? AND persona_id = ?').run(req.params.uid, req.persona);
    if (!x.changes) return falla(res, 404, 'No existe ese alimento');
    avisar();
    res.status(204).end();
  });

  // ---- Créditos de fotos ----
  router.get('/creditos', (_req, res) => {
    try { res.json(creditosArchivo ? JSON.parse(fs.readFileSync(creditosArchivo, 'utf8')) : []); } catch { res.json([]); }
  });

  return router;
}
