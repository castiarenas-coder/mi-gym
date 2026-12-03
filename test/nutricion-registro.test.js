import test from 'node:test';
import assert from 'node:assert/strict';
import { uidPlan, valoresAlimento, valoresPropio, valoresComidaPlan, valoresCambio, reescalar, totales } from '../server/nutricion/registro.js';

const arroz = { id: 'arroz', nombre: 'Arroz', por100: { kcal: 130, prot: 2.7, carb: 28, grasa: 0.3 }, porcion: { texto: '1 taza', g: 160 }, paso_g: 10 };
const pollo = { id: 'pollo', nombre: 'Pollo', por100: { kcal: 165, prot: 31, carb: 0, grasa: 3.6 }, porcion: { texto: '1 filet', g: 120 }, paso_g: 10 };
const catalogo = {
  alimentos: new Map([[arroz.id, arroz], [pollo.id, pollo]]),
  recetas: new Map(),
};
const receta = {
  id: 'r1', nombre: 'Pollo con arroz', momentos: ['almuerzo'], minutos: 20,
  componentes: [
    { alimento: 'pollo', rol: 'proteina', g_base: 150, min_g: 80, max_g: 300 },
    { alimento: 'arroz', rol: 'carbo', g_base: 150, min_g: 80, max_g: 300 },
  ],
};

test('uidPlan es estable', () => {
  assert.equal(uidPlan('u1', '2026-12-03', 'almuerzo'), 'pm|u1|2026-12-03|almuerzo');
  assert.equal(uidPlan('u1', '2026-12-03', 'almuerzo'), uidPlan('u1', '2026-12-03', 'almuerzo'));
});

test('valoresAlimento en gramos y en porciones', () => {
  const g = valoresAlimento(arroz, 150, 'g');
  assert.equal(g.nombre, 'Arroz');
  assert.equal(g.gramos, 150);
  assert.equal(g.kcal, 195);
  assert.equal(g.prot, 4.1);
  assert.equal(g.carb, 42);
  assert.equal(g.grasa, 0.5);
  const p = valoresAlimento(arroz, 2, 'porcion');
  assert.equal(p.gramos, 320);
  assert.equal(p.kcal, 416);
});

test('valoresPropio: porciones multiplican, gramos sin porcion_g falla, macros faltantes valen 0', () => {
  const propio = { nombre: 'Alfajor', kcal: 200 };
  const v = valoresPropio(propio, 2, 'porcion');
  assert.equal(v.kcal, 400);
  assert.equal(v.gramos, null);
  assert.equal(v.prot, 0); assert.equal(v.carb, 0); assert.equal(v.grasa, 0);
  assert.throws(() => valoresPropio(propio, 100, 'g'), /Ese alimento no tiene gramos por porción/);
  const c = valoresPropio({ nombre: 'Barra', kcal: 100, porcion_g: 40, prot: 5 }, 20, 'g');
  assert.equal(c.kcal, 50); assert.equal(c.prot, 2.5); assert.equal(c.gramos, 20);
});

test('valoresComidaPlan copia los valores de la comida', () => {
  assert.deepEqual(valoresComidaPlan({ nombre: 'X', kcal: 500, prot: 30, carb: 50, grasa: 10, items: [] }), { nombre: 'X', kcal: 500, prot: 30, carb: 50, grasa: 10 });
});

test('valoresCambio escala la receta a las kcal', () => {
  const v = valoresCambio(receta, 500, catalogo, 35);
  assert.equal(v.nombre, 'Pollo con arroz');
  assert.ok(Math.abs(v.kcal - 500) <= 50);
  assert.ok(v.items.length === 2);
  assert.equal(valoresCambio(receta, 500, catalogo).nombre, 'Pollo con arroz');
});

test('reescalar proporcional, sin leer el catálogo', () => {
  const reg = { cantidad: 100, unidad: 'g', gramos: 100, kcal: 200, prot: 10, carb: 20, grasa: 4 };
  const m = reescalar(reg, 50, 'g');
  assert.deepEqual(m, { cantidad: 50, unidad: 'g', gramos: 50, kcal: 100, prot: 5, carb: 10, grasa: 2 });
  const p = { cantidad: 2, unidad: 'porcion', gramos: 320, kcal: 416, prot: 8.6, carb: 89.6, grasa: 1 };
  const aG = reescalar(p, 160, 'g');
  assert.equal(aG.gramos, 160); assert.equal(aG.kcal, 208); assert.equal(aG.unidad, 'g');
  const sinG = { cantidad: 1, unidad: 'porcion', gramos: null, kcal: 100, prot: 0, carb: 0, grasa: 0 };
  assert.throws(() => reescalar(sinG, 50, 'g'));
  assert.equal(reescalar(sinG, 3, 'porcion').kcal, 300);
});

test('totales suma y separa el agua', () => {
  const t = totales([
    { origen: 'alimento', kcal: 100.04, prot: 1.26, carb: 2, grasa: 3 },
    { origen: 'plan', kcal: 200, prot: 10, carb: 20, grasa: 5 },
    { origen: 'agua', ml: 250 },
    { origen: 'agua', ml: 500 },
  ]);
  assert.deepEqual(t, { kcal: 300, prot: 11.3, carb: 22, grasa: 8, ml: 750 });
});

test('cantidad y unidad inválidas lanzan error', () => {
  for (const c of [0, -1, NaN, Infinity, '5', undefined]) {
    assert.throws(() => valoresAlimento(arroz, c, 'g'), /Cantidad inválida/);
    assert.throws(() => valoresPropio({ nombre: 'X', kcal: 1, porcion_g: 10 }, c, 'porcion'), /Cantidad inválida/);
    assert.throws(() => reescalar({ cantidad: 1, unidad: 'g', gramos: 1, kcal: 1, prot: 0, carb: 0, grasa: 0 }, c, 'g'), /Cantidad inválida/);
  }
  assert.throws(() => valoresAlimento(arroz, 1, 'kg'), /Unidad inválida/);
  assert.throws(() => valoresPropio({ nombre: 'X', kcal: 1 }, 1, 'kg'), /Unidad inválida/);
  assert.throws(() => reescalar({ cantidad: 1, unidad: 'g', gramos: 1, kcal: 1 }, 1, 'kg'), /Unidad inválida/);
  assert.throws(() => reescalar({ cantidad: 0, unidad: 'g', gramos: 1, kcal: 1 }, 1, 'g'), /Cantidad inválida/);
});

test('valoresAlimento con macros faltantes no da NaN', () => {
  const v = valoresAlimento({ nombre: 'X', por100: { kcal: 100 }, porcion: { texto: 'u', g: 10 } }, 50, 'g');
  assert.deepEqual([v.kcal, v.prot, v.carb, v.grasa], [50, 0, 0, 0]);
});

test('g a porción lanza (limitación aceptada)', () => {
  const reg = { cantidad: 100, unidad: 'g', gramos: 100, kcal: 100, prot: 0, carb: 0, grasa: 0 };
  assert.throws(() => reescalar(reg, 1, 'porcion'), /Ese registro no tiene porción para cambiar la unidad/);
});

test('valoresPropio con porcion_g 0 o negativo no permite gramos', () => {
  for (const pg of [0, -5]) assert.throws(() => valoresPropio({ nombre: 'X', kcal: 10, porcion_g: pg }, 10, 'g'), /no tiene gramos por porción/);
  assert.equal(valoresPropio({ nombre: 'X', kcal: 10, porcion_g: 0 }, 2, 'porcion').gramos, null);
});

test('totales de lista vacía', () => {
  assert.deepEqual(totales([]), { kcal: 0, prot: 0, carb: 0, grasa: 0, ml: 0 });
});
