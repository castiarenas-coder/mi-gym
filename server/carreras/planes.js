// Planes de entrenamiento incluidos (fijos en el servidor) y progreso derivado de las carreras finalizadas.
import fs from 'node:fs';

export const PLANES = JSON.parse(fs.readFileSync(new URL('./planes.json', import.meta.url), 'utf8'));
export const DIAS_POR_SEMANA = 3;
export const UMBRAL_COMPLETADO = 0.8;

export function buscarDia(planId, numero) {
  const plan = PLANES.find(p => p.id === planId);
  if (!plan || !Number.isInteger(numero) || numero < 0) return null;
  const semana = plan.semanas[Math.floor(numero / DIAS_POR_SEMANA)];
  return semana?.dias[numero % DIAS_POR_SEMANA] ?? null;
}

export function duracionPlanificada(dia) {
  if (dia.intervalos) return dia.intervalos.reduce((a, i) => a + i.s, 0);
  return dia.objetivo.tipo === 'tiempo' ? dia.objetivo.valor : null;
}

export function diaCompletado(dia, carrera) {
  if (dia.objetivo?.tipo === 'distancia') return carrera.distancia_m >= UMBRAL_COMPLETADO * dia.objetivo.valor;
  return carrera.duracion_s >= UMBRAL_COMPLETADO * duracionPlanificada(dia);
}

export function progresoPlan(db, personaId, planId) {
  const filas = db.prepare(
    'SELECT plan_dia, duracion_s, distancia_m FROM carreras WHERE persona_id = ? AND plan_id = ? AND plan_dia IS NOT NULL',
  ).all(personaId, planId);
  const hechos = new Set();
  for (const f of filas) {
    const dia = buscarDia(planId, f.plan_dia);
    if (dia && diaCompletado(dia, f)) hechos.add(f.plan_dia);
  }
  const plan = PLANES.find(p => p.id === planId);
  const total = plan ? plan.semanas.length * DIAS_POR_SEMANA : 0;
  let siguiente = null;
  for (let n = 0; n < total; n++) if (!hechos.has(n)) { siguiente = n; break; }
  return { completados: [...hechos].sort((a, b) => a - b), siguiente };
}

const coma = (n) => String(Math.round(n * 10) / 10).replace('.', ',');

export function tituloCarrera({ modo, objetivo, plan_id, plan_dia }) {
  const plan = plan_id && PLANES.find(p => p.id === plan_id);
  if (plan && Number.isInteger(plan_dia) && plan_dia >= 0) {
    return `${plan.nombre} · Semana ${Math.floor(plan_dia / DIAS_POR_SEMANA) + 1}, día ${plan_dia % DIAS_POR_SEMANA + 1}`;
  }
  let obj = objetivo;
  if (typeof obj === 'string') { try { obj = JSON.parse(obj); } catch { obj = null; } }
  if (modo !== 'libre' && obj?.valor > 0) {
    if (obj.tipo === 'distancia') return `Objetivo: ${coma(obj.valor / 1000)} km`;
    if (obj.tipo === 'tiempo') return `Objetivo: ${coma(obj.valor / 60)} min`;
  }
  return 'Carrera libre';
}
