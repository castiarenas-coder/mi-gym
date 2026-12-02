import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bmr, tdee } from '../server/calculos.js';
import { traducirObjetivo, bloqueo, objetivos, faltantes, reparto } from '../server/nutricion/motor.js';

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
  assert.deepEqual(reparto(M.slice(0, 3), null).map(x => x.pct), [30, 40, 30]);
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
  const u = reparto(['desayuno', 'almuerzo', 'merienda'], 'noche');
  assert.deepEqual(u.map(x => [x.pct, x.marca]), [[27, null], [38, null], [35, 'antes']]);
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
