import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bmr, tdee } from '../server/calculos.js';
import { traducirObjetivo, bloqueo, objetivos, faltantes, reparto, momentosValidos, candidatas, escalar, porcionTexto, generarPlan } from '../server/nutricion/motor.js';
import { cargarCatalogo, etiquetasReceta } from '../server/nutricion/catalogo.js';

const perfil = { altura_cm: 165, edad: 30, sexo: 'mujer', actividad: 'sedentario' };
const np = (datos = {}) => ({ datos: { objetivo: 'bajar_grasa', ritmo: 0.5, ...datos } });

test('traducirObjetivo', () => {
  assert.equal(traducirObjetivo('bajar_grasa'), 'bajar');
  assert.equal(traducirObjetivo('ganar_musculo'), 'subir');
  assert.equal(traducirObjetivo('mantener'), 'mantener');
  assert.equal(traducirObjetivo('comer_sano'), 'mantener');
});

test('bloqueo', () => {
  assert.deepEqual(bloqueo({ ...perfil, edad: 17 }, np()), { motivo: 'menor' });
  assert.deepEqual(bloqueo(perfil, np({ embarazo: true })), { motivo: 'embarazo' });
  assert.deepEqual(bloqueo(perfil, np({ condicion: true })), { motivo: 'condicion' });
  assert.equal(bloqueo(perfil, np()), null);
});

test('objetivos: bajar a 0,5 con mujer de 60 kg', () => {
  const b = bmr({ peso_kg: 60, altura_cm: 165, edad: 30, sexo: 'mujer' });
  const t = tdee(b, 'sedentario');
  const o = objetivos(perfil, 60, np());
  assert.equal(o.kcal, Math.max(1200, b, t - 550));
  assert.equal(o.agua_ml, 2100);
  assert.ok(o.prot > 0 && o.carb >= 0 && o.grasa > 0);
});

test('objetivos: el ritmo se limita al 1 % del peso', () => {
  const b = bmr({ peso_kg: 40, altura_cm: 165, edad: 30, sexo: 'mujer' });
  const t = tdee(b, 'sedentario');
  const o = objetivos(perfil, 40, np());
  assert.equal(o.kcal, Math.max(1200, b, Math.round(t - 0.4 * 7700 / 7)));
});

test('objetivos: subir no pasa de tdee + 500 y bajar respeta el piso', () => {
  const b = bmr({ peso_kg: 60, altura_cm: 165, edad: 30, sexo: 'mujer' });
  const t = tdee(b, 'sedentario');
  const s = objetivos(perfil, 60, np({ objetivo: 'ganar_musculo', ritmo: 0.5 }));
  assert.ok(s.kcal > t && s.kcal <= t + 500);
  const h = objetivos({ ...perfil, sexo: 'hombre', actividad: 'sedentario' }, 50, np());
  assert.ok(h.kcal >= 1500);
});

test('objetivos y faltantes con datos incompletos', () => {
  assert.equal(objetivos({ ...perfil, altura_cm: null }, 60, np()), null);
  assert.equal(objetivos(perfil, null, np()), null);
  assert.deepEqual(faltantes({}, null), ['altura', 'edad', 'sexo', 'actividad', 'peso']);
  assert.deepEqual(faltantes(perfil, 60), []);
});

const M = ['desayuno', 'colacion_manana', 'almuerzo', 'merienda', 'cena', 'colacion_noche'];
const suma = r => r.reduce((a, x) => a + x.pct, 0);
test('reparto sin entrenamiento', () => {
  const r = reparto(['desayuno', 'almuerzo', 'merienda', 'cena'], null);
  assert.deepEqual(r.map(x => x.pct), [25, 35, 15, 25]);
  assert.ok(r.every(x => x.marca === null));
  assert.deepEqual(reparto(['desayuno', 'almuerzo', 'cena'], null).map(x => x.pct), [30, 40, 30]);
  // desayuno, colación de la mañana y almuerzo no es el juego estándar de 3: va por pesos
  assert.deepEqual(reparto(M.slice(0, 3), null).map(x => x.pct), [36, 14, 50]);
  assert.deepEqual(reparto(M.slice(0, 5), null).map(x => x.pct), [20, 10, 30, 15, 25]);
  assert.deepEqual(reparto(M, null).map(x => x.pct), [20, 10, 30, 15, 20, 5]);
});

test('reparto con entrenamiento a la tarde', () => {
  const r = reparto(['desayuno', 'almuerzo', 'merienda', 'cena'], 'tarde');
  assert.deepEqual(r, [
    { momento: 'desayuno', pct: 20, marca: null },
    { momento: 'almuerzo', pct: 40, marca: 'antes' },
    { momento: 'merienda', pct: 20, marca: 'despues' },
    { momento: 'cena', pct: 20, marca: null },
  ]);
});

test('reparto: sumas, un solo lado y redondeo determinista', () => {
  const m6 = ['desayuno', 'colacion_manana', 'almuerzo', 'merienda', 'cena', 'colacion_noche'];
  for (const n of [3, 4, 5, 6]) {
    for (const e of [null, 'manana', 'mediodia', 'tarde', 'noche']) {
      assert.equal(suma(reparto(m6.slice(0, n), e)), 100, `${n} ${e}`);
    }
  }
  // 5 momentos, tarde: 10 puntos entre 3 comidas -> 3 c/u y el resto (1) al primero
  const r = reparto(['desayuno', 'colacion_manana', 'almuerzo', 'merienda', 'cena'], 'tarde');
  assert.deepEqual(r.map(x => x.pct), [16, 7, 35, 20, 22]);
  // un solo lado (nada despues de la merienda): se omite el ajuste de "despues"
  // (juego a medida: pesos por tipo 25/35/15 -> 33/47/20; +5 a la merienda, -3/-2 al resto)
  const u = reparto(['desayuno', 'almuerzo', 'merienda'], 'noche');
  assert.deepEqual(u.map(x => [x.pct, x.marca]), [[30, null], [45, null], [25, 'antes']]);
  // sin entrenamiento valido: sigue sumando 100
  assert.equal(suma(reparto(['desayuno', 'almuerzo'], 'manana')), 100);
});

test('objetivos: bajar por encima del piso usa tdee - ritmo*7700/7', () => {
  const h = { altura_cm: 180, edad: 35, sexo: 'hombre', actividad: 'moderado' };
  const b = bmr({ peso_kg: 95, ...h });
  const t = tdee(b, 'moderado');
  const piso = Math.max(1500, b);
  assert.ok(Math.round(t - 550) > piso);
  assert.equal(objetivos(h, 95, np()).kcal, Math.round(t - 0.5 * 7700 / 7));
  assert.equal(objetivos(h, 95, np({ ritmo: 0.25 })).kcal, Math.round(t - 0.25 * 7700 / 7));
});

test('objetivos: el tope del 1 % del peso se nota sobre el piso', () => {
  const h = { altura_cm: 180, edad: 25, sexo: 'hombre', actividad: 'muy_intenso' };
  const b = bmr({ peso_kg: 45, ...h });
  const t = tdee(b, 'muy_intenso');
  assert.ok(t - 550 > Math.max(1500, b)); // sin tope se vería 0,5 -> 550
  assert.equal(objetivos(h, 45, np()).kcal, Math.round(t - 0.45 * 7700 / 7));
});

test('objetivos: ritmo 0 = sin ajuste, invalido o ausente = 0,25, mantener lo ignora', () => {
  const h = { altura_cm: 180, edad: 35, sexo: 'hombre', actividad: 'moderado' };
  const t = tdee(bmr({ peso_kg: 95, ...h }), 'moderado');
  assert.equal(objetivos(h, 95, np({ ritmo: 0 })).kcal, t);
  assert.equal(objetivos(h, 95, np({ objetivo: 'ganar_musculo', ritmo: 0 })).kcal, t);
  const def = Math.round(t - 0.25 * 7700 / 7);
  for (const r of [undefined, -1, 0.3, '0.5', NaN]) assert.equal(objetivos(h, 95, np({ ritmo: r })).kcal, def);
  assert.equal(objetivos(h, 95, np({ objetivo: 'ganar_musculo', ritmo: undefined })).kcal, Math.round(t + 0.25 * 7700 / 7));
  for (const o of ['mantener', 'comer_sano']) assert.equal(objetivos(h, 95, np({ objetivo: o, ritmo: 0.5 })).kcal, t);
});

test('faltantes: actividad o sexo desconocidos cuentan como faltantes', () => {
  assert.deepEqual(faltantes({ ...perfil, actividad: 'loco' }, 60), ['actividad']);
  assert.deepEqual(faltantes({ ...perfil, sexo: 'x' }, 60), ['sexo']);
  assert.equal(objetivos({ ...perfil, actividad: 'loco' }, 60, np()), null);
});

test('reparto: juegos a medida usan pesos por tipo (25/10/35/15/25/5) normalizados', () => {
  // desayuno, colación de la mañana y almuerzo: 25/10/35 de 70 -> 35,71/14,29/50 -> 36/14/50
  assert.deepEqual(reparto(['desayuno', 'colacion_manana', 'almuerzo'], null).map(x => x.pct), [36, 14, 50]);
  // almuerzo, merienda, cena, colación de la noche: 35/15/25/5 de 80 -> 43,75/18,75/31,25/6,25 -> 44/19/31/6
  assert.deepEqual(reparto(['almuerzo', 'merienda', 'cena', 'colacion_noche'], null).map(x => x.pct), [44, 19, 31, 6]);
  // desayuno, almuerzo, merienda, cena, colación de la noche: 25/35/15/25/5 de 105
  const c5 = reparto(['desayuno', 'almuerzo', 'merienda', 'cena', 'colacion_noche'], null);
  assert.deepEqual(c5.map(x => x.pct), [24, 33, 14, 24, 5]);
  // con entrenamiento a la tarde: almuerzo antes (+5), merienda después (+5), el resto -10 en partes iguales
  const t5 = reparto(['desayuno', 'almuerzo', 'merienda', 'cena', 'colacion_noche'], 'tarde');
  // la colación de la noche (5) cede como máximo la mitad (2); el punto que no cede lo pone el desayuno
  assert.deepEqual(t5.map(x => [x.pct, x.marca]), [[19, null], [38, 'antes'], [19, 'despues'], [21, null], [3, null]]);
  // ningún porcentaje queda en cero o negativo
  for (const l of [['desayuno', 'almuerzo', 'colacion_noche'], ['desayuno', 'colacion_manana', 'cena', 'colacion_noche'], ['almuerzo', 'merienda', 'cena', 'colacion_noche']]) {
    for (const e of [null, 'manana', 'mediodia', 'tarde', 'noche']) {
      const r = reparto(l, e);
      assert.equal(suma(r), 100, `${l} ${e}`);
      assert.ok(r.every(x => x.pct > 0), `${l} ${e}: ${r.map(x => x.pct)}`);
    }
  }
  for (const e of [null, 'manana', 'mediodia', 'tarde', 'noche']) assert.equal(suma(reparto(['desayuno', 'almuerzo', 'cena', 'colacion_noche'], e)), 100);
  // los juegos estándar siguen con las tablas del spec
  assert.deepEqual(reparto(['desayuno', 'almuerzo', 'cena'], null).map(x => x.pct), [30, 40, 30]);
});

test('momentosValidos: de 3 a 6, sin repetir, conocidos y con 2 de desayuno/almuerzo/cena', () => {
  assert.equal(momentosValidos(['desayuno', 'almuerzo', 'cena']), true);
  assert.equal(momentosValidos(['desayuno', 'colacion_manana', 'almuerzo']), true);
  assert.equal(momentosValidos(['desayuno', 'colacion_manana', 'almuerzo', 'merienda', 'cena', 'colacion_noche']), true);
  assert.equal(momentosValidos(['colacion_manana', 'almuerzo', 'colacion_noche']), false);
  assert.equal(momentosValidos(['desayuno', 'almuerzo']), false);
  assert.equal(momentosValidos(['desayuno', 'almuerzo', 'almuerzo']), false);
  assert.equal(momentosValidos(['desayuno', 'almuerzo', 'zzz']), false);
  assert.equal(momentosValidos(null), false);
});

test('reparto: entrada desordenada, duplicada o desconocida', () => {
  const r = reparto(['cena', 'desayuno', 'merienda', 'desayuno', 'zzz', 'almuerzo'], null);
  assert.deepEqual(r.map(x => [x.momento, x.pct]), [['desayuno', 25], ['almuerzo', 35], ['merienda', 15], ['cena', 25]]);
});

test('reparto: entrenar a la manana y al mediodia', () => {
  const m = ['desayuno', 'colacion_manana', 'almuerzo', 'merienda', 'cena'];
  const a = reparto(m, 'manana');
  assert.deepEqual(a.map(x => x.marca), ['antes', 'despues', null, null, null]);
  assert.equal(suma(a), 100);
  const b = reparto(m, 'mediodia');
  assert.deepEqual(b.map(x => x.marca), [null, 'antes', 'despues', null, null]);
  assert.equal(suma(b), 100);
});

// ---------- Candidatas, sorteo, escalado y plan ----------
const catalogo = cargarCatalogo();
const TODOS = [...catalogo.alimentos.keys()];
const SEMANA = '2026-12-07';
const P60 = { altura_cm: 165, edad: 30, sexo: 'mujer', actividad: 'moderado', objetivo: 'mantener' };
// Cuestionario terminado: aviso aceptado, salud respondida y "Armar mi plan" tocado.
const TERMINADO = { aviso_aceptado: '2026-12-01T15:00:00.000Z', condicion: false, embarazo: false, completo: true };
const amplio = (extra = {}) => ({
  datos: {
    ...TERMINADO,
    objetivo: 'mantener', restricciones: [], alergias: [], no_como: [], no_me_gusta: [],
    disponibles: TODOS, momentos: ['desayuno', 'almuerzo', 'merienda', 'cena'],
    tiempo: null, presupuesto: 3, entreno: { dias: [0, 2, 4], momento: 'tarde' }, ...extra,
  },
});
const plan = (npx, o = {}) => generarPlan({ perfil: P60, peso_kg: 60, np: npx, catalogo, uidPersona: 'uid-1', semana: SEMANA, semilla: 0, ...o });
const pisoDe = (perfil, peso) => Math.max(perfil.sexo === 'hombre' ? 1500 : 1200, bmr({ peso_kg: peso, ...perfil }));

// Cada comida de un día no aproximado queda dentro de ±25 % de su meta del reparto (obj.kcal × pct / 100).
function comidasEnReparto(d, momentos, p, entreno, txt) {
  const rep = reparto(momentos, d.entrena ? entreno : null);
  for (const c of d.comidas) {
    const meta = (p.objetivos.kcal * rep.find(x => x.momento === c.momento).pct) / 100;
    assert.ok(Math.abs(c.kcal - meta) <= 0.25 * meta, `${txt} ${d.fecha} ${c.momento}: ${c.kcal} vs meta ${Math.round(meta)}`);
  }
}

const complementosPosibles = d => [...catalogo.alimentos.values()].filter(a => a.complemento && !a.retirado
  && (d.restricciones || []).every(t => a.tags.includes(t)) && !(d.alergias || []).some(x => a.alergenos.includes(x))
  && !(d.no_como || []).includes(a.carne) && !(d.no_me_gusta || []).includes(a.id));

// mulberry32 propio de la prueba, para armar los cuestionarios al azar
function rngPrueba(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('porcionTexto redondea a ½ y muestra gramos por debajo de ½', () => {
  assert.equal(porcionTexto(240, { texto: '1 taza', g: 160 }), '1½ taza');
  assert.equal(porcionTexto(50, { texto: '1 taza', g: 160 }), '50 g');
  assert.equal(porcionTexto(80, { texto: '1 taza', g: 160 }), '½ taza');
  assert.equal(porcionTexto(320, { texto: '1 taza', g: 160 }), '2 tazas');
  assert.equal(porcionTexto(60, { texto: '3 unidades', g: 30 }), '6 unidades');
});

test('candidatas: perfil amplio no afloja y respeta el momento', () => {
  const c = candidatas('almuerzo', amplio().datos, catalogo);
  assert.deepEqual(c.aflojado, []);
  assert.ok(c.recetas.length >= 4);
  assert.ok(c.recetas.every(r => r.momentos.includes('almuerzo')));
});

test('candidatas: afloja presupuesto -> tiempo -> disponibles, nunca restricciones', () => {
  const d = amplio({ restricciones: ['vegano'], disponibles: ['banana'], tiempo: 10, presupuesto: 1 }).datos;
  const c = candidatas('almuerzo', d, catalogo);
  assert.deepEqual(c.aflojado.filter(x => x !== 'presupuesto'), ['tiempo', 'disponibles']);
  assert.ok(c.recetas.length >= 2);
  assert.ok(c.recetas.every(r => etiquetasReceta(r, catalogo.alimentos).tags.includes('vegano')));
  const n = candidatas('almuerzo', amplio({ alergias: ['soja'], no_como: ['pescado'], no_me_gusta: ['papa'] }).datos, catalogo);
  for (const r of n.recetas) {
    const t = etiquetasReceta(r, catalogo.alimentos);
    assert.ok(!t.alergenos.includes('soja') && !t.carnes.includes('pescado'));
    assert.ok(!r.componentes.some(x => x.alimento === 'papa'));
  }
});

test('escalar: cerca de la meta, en pasos y dentro de min/max', () => {
  const r = catalogo.recetas.get('arroz-con-pollo');
  const e = escalar(r, 600, 40, catalogo);
  assert.ok(Math.abs(e.kcal - 600) <= 60, `kcal ${e.kcal}`);
  for (const it of e.items) {
    const c = r.componentes.find(x => x.alimento === it.alimento_id);
    const a = catalogo.alimentos.get(it.alimento_id);
    assert.ok(it.g >= c.min_g && it.g <= c.max_g, `${it.alimento_id} ${it.g}`);
    if (c.rol === 'libre') assert.equal(it.g, c.g_base);
    else assert.equal(it.g % a.paso_g, 0, `${it.alimento_id} paso`);
    assert.equal(typeof it.porcion_texto, 'string');
  }
  assert.deepEqual(escalar(r, 600, 40, catalogo), e);
});

test('generarPlan: bloqueado y faltan', () => {
  assert.deepEqual(plan(amplio({ embarazo: true })), { bloqueado: { motivo: 'embarazo' } });
  assert.deepEqual(plan(amplio({ momentos: ['colacion_manana', 'merienda', 'colacion_noche'] })), { faltan: ['momentos'] });
  const f = generarPlan({ perfil: { ...P60, altura_cm: null }, peso_kg: 60, np: amplio(), catalogo, uidPersona: 'u', semana: SEMANA, semilla: 0 });
  assert.deepEqual(f, { faltan: ['altura'] });
});

test('generarPlan: sin terminar el cuestionario no arma plan; mujer sin respuesta de embarazo tampoco', () => {
  const { completo, ...aMedias } = amplio().datos;
  assert.equal(completo, true);
  assert.deepEqual(plan({ datos: aMedias }), { faltan: ['cuestionario'] });
  assert.deepEqual(plan(amplio({ aviso_aceptado: null })), { faltan: ['cuestionario'] });
  assert.deepEqual(plan(amplio({ condicion: undefined })), { faltan: ['cuestionario'] });
  assert.deepEqual(plan(null), { faltan: ['cuestionario'] });
  const { embarazo, ...sinEmbarazo } = amplio().datos;
  assert.equal(embarazo, false);
  assert.deepEqual(plan({ datos: sinEmbarazo }), { faltan: ['embarazo'] });
  assert.ok(plan({ datos: sinEmbarazo }, { perfil: { ...P60, sexo: 'hombre' } }).dias);
});

test('generarPlan: mismo input -> mismo plan; otra semilla -> otro plan', () => {
  const a = plan(amplio());
  assert.deepEqual(plan(amplio()), a);
  assert.notDeepEqual(plan(amplio(), { semilla: 1 }), a);
  assert.equal(a.semana, SEMANA);
  assert.equal(a.semilla, 0);
  assert.equal(a.version_catalogo, catalogo.version);
  assert.equal(a.dias.length, 7);
  assert.equal(a.dias[0].fecha, '2026-12-07');
  assert.equal(a.dias[6].fecha, '2026-12-13');
  assert.deepEqual(a.dias.map(d => d.entrena), [true, false, true, false, true, false, false]);
  assert.ok(a.dias[0].comidas.some(c => c.marca === 'antes'));
  assert.ok(a.dias[1].comidas.every(c => c.marca === null));
});

// Perfiles amplios de ~1500 a ~3500 kcal, con 3, 4, 5 y 6 comidas (incluye subir con 3 comidas y bajar con 6).
const PERFILES_AMPLIOS = [
  ['1500 mantener', { altura_cm: 162, edad: 40, sexo: 'mujer', actividad: 'sedentario' }, 62, 'mantener', 1500],
  ['2000 mantener', { altura_cm: 165, edad: 30, sexo: 'mujer', actividad: 'moderado' }, 60, 'mantener', 2000],
  ['2500 mantener', { altura_cm: 178, edad: 30, sexo: 'hombre', actividad: 'ligero' }, 78, 'mantener', 2500],
  ['3000 mantener', { altura_cm: 180, edad: 30, sexo: 'hombre', actividad: 'intenso' }, 80, 'mantener', 3000],
  ['3500 subir', { altura_cm: 182, edad: 28, sexo: 'hombre', actividad: 'moderado' }, 90, 'ganar_musculo', 3500],
  ['mujer bajar', { altura_cm: 165, edad: 30, sexo: 'mujer', actividad: 'moderado' }, 60, 'bajar_grasa', 1500],
  ['hombre bajar', { altura_cm: 180, edad: 30, sexo: 'hombre', actividad: 'moderado' }, 85, 'bajar_grasa', 2300],
];
const LISTAS = [['desayuno', 'almuerzo', 'merienda', 'cena'], ['desayuno', 'almuerzo', 'cena'], ['desayuno', 'colacion_manana', 'almuerzo', 'merienda', 'cena'], ['desayuno', 'colacion_manana', 'almuerzo', 'merienda', 'cena', 'colacion_noche']];

test('generarPlan: perfiles amplios de 1500 a 3500 kcal sin días aproximados ni recetas más de 2 veces', () => {
  for (const [nombre, perfil, peso, objetivo, cerca] of PERFILES_AMPLIOS) {
    for (const momentos of LISTAS) {
      for (const semilla of [0, 1, 2]) {
        const p = generarPlan({ perfil, peso_kg: peso, np: amplio({ objetivo, ritmo: 0.5, momentos }), catalogo, uidPersona: 'uid-amplio', semana: SEMANA, semilla });
        assert.ok(Math.abs(p.objetivos.kcal - cerca) <= 250, `${nombre}: ${p.objetivos.kcal}`);
        const usos = new Map();
        for (const d of p.dias) {
          assert.equal(d.aproximado, false, `${nombre} ${momentos.length}c s${semilla} ${d.fecha}: ${d.kcal}/${p.objetivos.kcal} prot ${d.prot}/${p.objetivos.prot}`);
          comidasEnReparto(d, momentos, p, 'tarde', `${nombre} ${momentos.length}c s${semilla}`);
          for (const c of d.comidas) usos.set(c.receta_id, (usos.get(c.receta_id) || 0) + 1);
        }
        for (const [id, n] of usos) assert.ok(n <= 2, `${nombre}: ${id} usada ${n} veces`);
        assert.deepEqual(p.aflojado, []);
      }
    }
  }
});

test('generarPlan: techo de proteína y porciones realistas de complementos en perfiles amplios', () => {
  let dias = 0, sobre = 0, max = 0;
  for (const [, perfil, peso, objetivo] of PERFILES_AMPLIOS) for (const momentos of LISTAS) for (const semilla of [0, 1, 2]) {
    const p = generarPlan({ perfil, peso_kg: peso, np: amplio({ objetivo, ritmo: 0.5, momentos }), catalogo, uidPersona: 'uid-amplio', semana: SEMANA, semilla });
    for (const d of p.dias) {
      dias++;
      const r = d.prot / p.objetivos.prot;
      max = Math.max(max, r);
      if (r > 1.3) sobre++;
      for (const c of d.comidas) for (const it of c.items) {
        const a = catalogo.alimentos.get(it.alimento_id);
        // Leche, yogur, tofu y otros de porción grande (no fruta): hasta 3 porciones.
        if (it.complemento && a.porcion.g >= 100 && a.grupo !== 'frutas') assert.ok(it.g <= 3 * a.porcion.g, `${a.id} ${it.g} g`);
      }
    }
  }
  console.log('proteina amplios', JSON.stringify({ dias, sobre130: sobre, max: Math.round(max * 100) / 100 }));
  assert.ok(sobre <= 0.1 * dias, `días con más de 130 % de proteína: ${sobre}/${dias}`);
});

test('generarPlan: los complementos salen marcados, del catálogo y uno por comida como máximo', () => {
  const [, perfil, peso, objetivo] = PERFILES_AMPLIOS[4];
  const p = generarPlan({ perfil, peso_kg: peso, np: amplio({ objetivo, ritmo: 0.5, momentos: LISTAS[1] }), catalogo, uidPersona: 'uid-amplio', semana: SEMANA, semilla: 0 });
  let total = 0;
  for (const d of p.dias) for (const c of d.comidas) {
    const extra = c.items.filter(it => it.complemento);
    assert.ok(extra.length <= 1);
    for (const it of extra) {
      total++;
      const al = catalogo.alimentos.get(it.alimento_id);
      assert.equal(al.complemento, true);
      assert.ok(!catalogo.recetas.get(c.receta_id).componentes.some(x => x.alimento === it.alimento_id));
      assert.equal(it.g % (al.porcion.g / 2), 0, `${al.id} ${it.g}`);
    }
  }
  assert.ok(total > 0, 'subir con 3 comidas necesita complementos');
});

test('generarPlan: no repite la receta del día anterior en el mismo momento', () => {
  for (const semilla of [0, 1, 2, 3]) {
    const p = plan(amplio(), { semilla });
    for (let i = 1; i < 7; i++) {
      for (const c of p.dias[i].comidas) {
        const ayer = p.dias[i - 1].comidas.find(x => x.momento === c.momento);
        if (ayer) assert.notEqual(c.receta_id, ayer.receta_id, `${p.dias[i].fecha} ${c.momento}`);
      }
    }
  }
});

test('generarPlan: vegano con 3 alimentos tildados afloja disponibles y avisa sin romperse', () => {
  const npx = amplio({ restricciones: ['vegano', 'sin_tacc'], alergias: ['mani', 'frutos_secos'], disponibles: ['lentejas-cocidas', 'papa', 'banana'],
    momentos: ['desayuno', 'colacion_manana', 'almuerzo', 'cena'] });
  let p;
  assert.doesNotThrow(() => { p = plan(npx); });
  assert.deepEqual(p.aflojado, ['disponibles']);
  assert.ok(p.avisos.some(a => /desayuno/.test(a)), JSON.stringify(p.avisos));
  for (const d of p.dias) {
    assert.ok(!d.comidas.some(c => c.momento === 'desayuno'));
    for (const c of d.comidas) {
      const t = etiquetasReceta(catalogo.recetas.get(c.receta_id), catalogo.alimentos);
      assert.ok(t.tags.includes('vegano') && t.tags.includes('sin_tacc'));
    }
  }
});

test('generarPlan: una receta retirada nunca se elige', () => {
  const fuera = ['arroz-con-pollo', 'yogur-fruta-avena'];
  const recetas = [...catalogo.recetas.values()].map(r => (fuera.includes(r.id) ? { ...r, retirado: true } : r));
  const cat = { ...catalogo, recetas: new Map(recetas.map(r => [r.id, r])) };
  for (const semilla of [0, 1, 2, 3]) {
    const p = generarPlan({ perfil: P60, peso_kg: 60, np: amplio(), catalogo: cat, uidPersona: 'uid-1', semana: SEMANA, semilla });
    for (const d of p.dias) for (const c of d.comidas) assert.ok(!fuera.includes(c.receta_id));
  }
});

test('fuzz: 200 cuestionarios al azar nunca violan restricciones, alergias ni no_como; ±5 % y piso', () => {
  const rnd = rngPrueba(20261202);
  const elegir = (lista, p) => lista.filter(() => rnd() < p);
  const RESTR = ['vegetariano', 'vegano', 'sin_tacc', 'sin_lactosa'];
  const ALER = ['gluten', 'leche', 'huevo', 'mani', 'frutos_secos', 'pescado', 'mariscos', 'soja'];
  const MOMS = ['desayuno', 'colacion_manana', 'almuerzo', 'merienda', 'cena', 'colacion_noche'];
  const stats = { planes: 0, dias: 0, aproximados: 0, topados: 0, planesAflojados: 0, avisos: 0, repetidas: 0, complementos: 0, diasEstandar: 0, aproxEstandar: 0 };
  // Juegos de comidas para los que están pensadas las tablas del reparto (spec, Motor 2).
  const ESTANDAR = [['desayuno', 'almuerzo', 'cena'], ['desayuno', 'almuerzo', 'merienda', 'cena'],
    ['desayuno', 'colacion_manana', 'almuerzo', 'merienda', 'cena'], MOMS].map(l => l.join(','));
  for (let i = 0; i < 200; i++) {
    const sexo = rnd() < 0.5 ? 'mujer' : 'hombre';
    const perfil = { altura_cm: 150 + Math.floor(rnd() * 40), edad: 18 + Math.floor(rnd() * 60), sexo,
      actividad: ['sedentario', 'ligero', 'moderado', 'intenso', 'muy_intenso'][Math.floor(rnd() * 5)] };
    const peso = 45 + Math.floor(rnd() * 70);
    // Solo juegos válidos: de 3 a 6 comidas y al menos 2 de desayuno, almuerzo y cena.
    let momentos = elegir(MOMS, 0.6);
    while (momentos.length < 3) momentos = [...new Set([...momentos, MOMS[Math.floor(rnd() * 6)]])];
    while (!momentosValidos(momentos)) momentos = [...new Set([...momentos, ['desayuno', 'almuerzo', 'cena'][Math.floor(rnd() * 3)]])];
    const datos = {
      ...TERMINADO,
      objetivo: ['bajar_grasa', 'mantener', 'ganar_musculo', 'comer_sano'][Math.floor(rnd() * 4)],
      ritmo: [0.25, 0.5][Math.floor(rnd() * 2)],
      restricciones: elegir(RESTR, 0.2), alergias: elegir(ALER, 0.1), no_como: elegir(['cerdo', 'pescado'], 0.3),
      no_me_gusta: elegir(TODOS, 0.03), disponibles: rnd() < 0.3 ? TODOS : elegir(TODOS, 0.2 + rnd() * 0.6),
      momentos, tiempo: [10, 30, null][Math.floor(rnd() * 3)], presupuesto: [1, 2, 3][Math.floor(rnd() * 3)],
      entreno: { dias: elegir([0, 1, 2, 3, 4, 5, 6], 0.4), momento: ['manana', 'mediodia', 'tarde', 'noche'][Math.floor(rnd() * 4)] },
    };
    const p = generarPlan({ perfil, peso_kg: peso, np: { datos }, catalogo, uidPersona: `uid-${i}`, semana: SEMANA, semilla: i % 3 });
    assert.ok(p.dias, `caso ${i}: ${JSON.stringify(p)}`);
    stats.planes++;
    const estandar = ESTANDAR.includes(MOMS.filter(m => datos.momentos.includes(m)).join(','));
    if (p.aflojado.length) stats.planesAflojados++;
    stats.avisos += p.avisos.length;
    const piso = pisoDe(perfil, peso);
    const sinMarca = new Map();
    for (const d of p.dias) for (const c of d.comidas) if (!c.repetida) sinMarca.set(c.receta_id, (sinMarca.get(c.receta_id) || 0) + 1);
    for (const [id, n] of sinMarca) assert.ok(n <= 2, `caso ${i}: ${id} ${n} veces sin marca`);
    // Hasta 3 usos (con marca); más solo con 2 candidatas o menos, o si todas las candidatas del momento
    // (salvo una, la del día anterior) ya llegaron a 3. Nunca la misma receta en el
    // mismo momento en días seguidos si hay 2 o más candidatas.
    const nCands = Object.fromEntries(datos.momentos.map(m => [m, candidatas(m, datos, catalogo).recetas.length]));
    const usosT = new Map();
    for (const d of p.dias) for (const c of d.comidas) usosT.set(c.receta_id, [...(usosT.get(c.receta_id) || []), c.momento]);
    const cand = Object.fromEntries(datos.momentos.map(m => [m, candidatas(m, datos, catalogo).recetas.map(r => r.id)]));
    // Cada uso a partir del 4.º se mira en el momento donde ocurrió.
    const cuenta = new Map();
    for (const d of p.dias) for (const c of d.comidas) {
      const n = (cuenta.get(c.receta_id) || 0) + 1;
      cuenta.set(c.receta_id, n);
      if (n <= 3) continue;
      const m = c.momento;
      const llenas = cand[m].filter(x => (usosT.get(x) || []).length >= 3).length;
      assert.ok(nCands[m] <= 2 || llenas >= nCands[m] - 1, `caso ${i}: ${c.receta_id} uso ${n} en ${m} (${llenas}/${nCands[m]} llenas)`);
    }
    for (let k = 1; k < 7; k++) for (const c of p.dias[k].comidas) {
      const ayer = p.dias[k - 1].comidas.find(x => x.momento === c.momento);
      if (ayer && nCands[c.momento] >= 2) assert.notEqual(c.receta_id, ayer.receta_id, `caso ${i} ${p.dias[k].fecha} ${c.momento}`);
    }
    const conComida = datos.momentos.filter(m => nCands[m] > 0);
    for (const d of p.dias) {
      stats.dias++;
      if (estandar) { stats.diasEstandar++; if (d.aproximado) stats.aproxEstandar++; }
      if (d.aproximado) stats.aproximados++;
      else {
        comidasEnReparto(d, conComida, p, datos.entreno.momento, `caso ${i}`);
        assert.ok(Math.abs(d.kcal - p.objetivos.kcal) <= 0.05 * p.objetivos.kcal, `caso ${i} ${d.fecha}: ${d.kcal} vs ${p.objetivos.kcal}`);
      }
      // Piso: siempre. Solo puede faltar si la persona no tiene ningún complemento posible; entonces el día
      // queda aproximado y marcado `tope`.
      if (d.tope) { assert.ok(d.aproximado && !complementosPosibles(datos).length, `caso ${i} ${d.fecha}: tope con complementos`); stats.topados++; }
      else if (d.comidas.length) assert.ok(d.kcal >= piso, `caso ${i} ${d.fecha}: ${d.kcal} < piso ${piso}`);
      for (const c of d.comidas) {
        if (c.repetida) stats.repetidas++;
        const r = catalogo.recetas.get(c.receta_id);
        const t = etiquetasReceta(r, catalogo.alimentos);
        for (const x of datos.restricciones) assert.ok(t.tags.includes(x), `caso ${i}: ${r.id} no es ${x}`);
        for (const x of datos.alergias) assert.ok(!t.alergenos.includes(x), `caso ${i}: ${r.id} tiene ${x}`);
        for (const x of datos.no_como) assert.ok(!t.carnes.includes(x), `caso ${i}: ${r.id} tiene ${x}`);
        for (const it of c.items) {
          const al = catalogo.alimentos.get(it.alimento_id);
          assert.ok(!datos.no_me_gusta.includes(it.alimento_id), `caso ${i}: ${it.alimento_id} no le gusta`);
          for (const x of datos.restricciones) assert.ok(al.tags.includes(x), `caso ${i}: ${al.id} no es ${x}`);
          for (const x of datos.alergias) assert.ok(!al.alergenos.includes(x), `caso ${i}: ${al.id} tiene ${x}`);
          assert.ok(!datos.no_como.includes(al.carne), `caso ${i}: ${al.id} es ${al.carne}`);
          if (it.complemento) { stats.complementos++; assert.equal(al.complemento, true); }
        }
      }
    }
  }
  console.log('fuzz', JSON.stringify(stats));
  // Tope de aproximados sobre todos los días del fuzz (los estándar se cuentan aparte solo para el informe).
  assert.ok(stats.aproximados <= 0.25 * stats.dias, `aproximados ${stats.aproximados}/${stats.dias}`);
});
