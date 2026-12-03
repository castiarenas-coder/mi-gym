import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { servidorDePrueba } from './helpers.js';
import { conPersona } from '../server/personas.js';
import { nutricionRouter } from '../server/routes/nutricion.js';
import { cargarCatalogo } from '../server/nutricion/catalogo.js';
import { candidatas, escalar } from '../server/nutricion/motor.js';

// Miércoles 2 de diciembre de 2026 al mediodía; su lunes es 2026-11-30.
const AHORA = new Date(2026, 11, 2, 12, 0, 0);
const LUNES = '2026-11-30';
const HOY = '2026-12-02';
const catalogo = cargarCatalogo();
let s;
before(async () => { s = await servidorDePrueba({ ahora: () => AHORA }); });
after(() => s.cerrar());

const api = (id, ruta, init = {}) => s.pedir('/api/nutricion' + ruta, { ...init, headers: { 'X-Persona': String(id), ...init.headers } });
const base = (id, ruta, init = {}) => s.pedir(ruta, { ...init, headers: { 'X-Persona': String(id), ...init.headers } });
const DATOS = { objetivo: 'bajar_grasa', ritmo: 0.25, momentos: ['desayuno', 'almuerzo', 'merienda', 'cena'], aviso_aceptado: '2026-12-01T15:00:00.000Z',
  condicion: false, embarazo: false, completo: true };
async function persona(nombre, { plan = true, datos = DATOS } = {}) {
  const id = (await s.pedir('/api/personas', { method: 'POST', body: { nombre } })).json.id;
  await base(id, '/api/perfil', { method: 'PUT', body: { altura_cm: 170, edad: 30, sexo: 'mujer', actividad: 'moderado' } });
  await base(id, '/api/medidas', { method: 'POST', body: { fecha: '2026-12-01', peso_kg: 70 } });
  assert.equal((await api(id, '/perfil', { method: 'PUT', body: { datos } })).status, 200);
  if (plan) assert.equal((await api(id, '/planes', { method: 'POST', body: { semana: LUNES } })).status, 201);
  return id;
}
const diaPlan = async (id, fecha = HOY) => (await api(id, `/planes/${LUNES}`)).json.dias.find(d => d.fecha === fecha);
const registro = (id, fecha = HOY) => api(id, `/registro?fecha=${fecha}`);
const post = (id, body) => api(id, '/registro', { method: 'POST', body: { fecha: HOY, ...body } });

test('tildar una comida del plan: 201 con los valores del plan y una sola fila al repetir', async () => {
  const id = await persona('Tilda');
  const c = (await diaPlan(id)).comidas[0];
  const r = await post(id, { origen: 'plan', momento: c.momento });
  assert.equal(r.status, 201);
  assert.equal(r.json.kcal, c.kcal);
  assert.equal(r.json.prot, c.prot);
  assert.equal(r.json.receta_id, c.receta_id);
  assert.equal(r.json.nombre, c.nombre);
  assert.equal(r.json.version_anterior, false);
  assert.match(r.json.uid, /^pm\|.+\|2026-12-02\|/);
  const otra = await post(id, { origen: 'plan', momento: c.momento });
  assert.equal(otra.status, 201);
  assert.equal(otra.json.uid, r.json.uid);
  const g = (await registro(id)).json;
  assert.equal(g.items.length, 1);
  assert.equal(g.totales.kcal, c.kcal);
  assert.deepEqual(g.plan_del_dia.map(x => x.momento), (await diaPlan(id)).comidas.map(x => x.momento));
  assert.ok(g.objetivos.kcal > 1000);
  // destildar
  assert.equal((await api(id, `/registro/${r.json.uid}`, { method: 'DELETE' })).status, 204);
  assert.equal((await registro(id)).json.items.length, 0);
});

test('tildar un momento que no está en el plan da 400', async () => {
  const id = await persona('SinMomento');
  assert.equal((await post(id, { origen: 'plan', momento: 'colacion_noche' })).status, 400);
  assert.equal((await post(id, { origen: 'plan' })).status, 400);
  assert.equal((await post(id, { origen: 'plan', momento: 'cena', fecha: '2026-12-09' })).status, 400); // semana sin plan
});

test('cambiar: reemplaza la fila tildada con la misma uid y guarda reemplaza', async () => {
  const id = await persona('Cambia');
  const c = (await diaPlan(id)).comidas[0];
  const tilde = (await post(id, { origen: 'plan', momento: c.momento })).json;
  const otra = candidatas(c.momento, DATOS, catalogo).recetas.find(r => r.id !== c.receta_id);
  const r = await post(id, { origen: 'cambio', momento: c.momento, receta_id: otra.id });
  assert.equal(r.status, 201);
  assert.equal(r.json.uid, tilde.uid);
  assert.equal(r.json.origen, 'cambio');
  assert.equal(r.json.reemplaza, c.receta_id);
  assert.equal(r.json.receta_id, otra.id);
  assert.equal(r.json.nombre, otra.nombre);
  assert.ok(Math.abs(r.json.kcal - c.kcal) <= 0.2 * c.kcal);
  assert.equal(r.json.version_anterior, false);
  assert.equal((await registro(id)).json.items.length, 1);
});

test('cambiar valida la receta: inexistente, retirada o prohibida por restricciones', async () => {
  const id = await persona('Vegana', { datos: { ...DATOS, restricciones: ['vegano'] } });
  const c = (await diaPlan(id)).comidas[0];
  assert.equal((await post(id, { origen: 'cambio', momento: c.momento, receta_id: 'no-existe' })).status, 400);
  assert.equal((await post(id, { origen: 'cambio', momento: c.momento })).status, 400);
  const prohibida = [...catalogo.recetas.values()].find(r => !r.retirado && r.momentos.includes(c.momento)
    && !candidatas(c.momento, { restricciones: ['vegano'] }, catalogo).recetas.some(x => x.id === r.id));
  assert.ok(prohibida);
  const r = await post(id, { origen: 'cambio', momento: c.momento, receta_id: prohibida.id });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, 'Esa receta no está entre las opciones para esta comida');
  const igual = await post(id, { origen: 'cambio', momento: c.momento, receta_id: c.receta_id });
  assert.equal(igual.status, 400);
  assert.equal(igual.json.error, 'Esa ya es la comida del plan');
});

test('alimento del catálogo y alimento libre suman en totales', async () => {
  const id = await persona('Suma', { plan: false });
  const a = await post(id, { origen: 'alimento', alimento_id: 'arroz-blanco', cantidad: 200, unidad: 'g', momento: 'almuerzo' });
  assert.equal(a.status, 201);
  assert.equal(a.json.kcal, 260);
  assert.equal(a.json.gramos, 200);
  const p = await api(id, '/propios', { method: 'POST', body: { nombre: 'Alfajor', porcion_texto: '1 unidad', porcion_g: 50, kcal: 200, prot: 2, carb: 30, grasa: 8 } });
  assert.equal(p.status, 201);
  const l = await post(id, { origen: 'propio', propio_uid: p.json.uid, cantidad: 2, unidad: 'porcion' });
  assert.equal(l.status, 201);
  assert.equal(l.json.kcal, 400);
  assert.equal(l.json.gramos, 100);
  const g = (await registro(id)).json;
  assert.equal(g.totales.kcal, 660);
  assert.equal(g.items.length, 2);
  assert.equal(g.plan_del_dia, null);
  // propio sin gramos no admite gramos
  const sinG = (await api(id, '/propios', { method: 'POST', body: { nombre: 'Misterio', kcal: 100 } })).json;
  const e = await post(id, { origen: 'propio', propio_uid: sinG.uid, cantidad: 50, unidad: 'g' });
  assert.equal(e.status, 400);
  assert.equal(e.json.error, 'Ese alimento no tiene gramos por porción');
});

test('agua: 50 y 2000 entran; 49 y 2001 dan 400', async () => {
  const id = await persona('Agua', { plan: false });
  assert.equal((await post(id, { origen: 'agua', ml: 50 })).status, 201);
  assert.equal((await post(id, { origen: 'agua', ml: 250 })).status, 201);
  assert.equal((await post(id, { origen: 'agua', ml: 2000 })).status, 201);
  for (const ml of [49, 2001, 'x', undefined]) {
    const r = await post(id, { origen: 'agua', ml });
    assert.equal(r.status, 400, String(ml));
    assert.match(r.json.error, /agua/i);
  }
  const g = (await registro(id)).json;
  assert.equal(g.totales.ml, 2300);
  assert.equal(g.totales.kcal, 0);
});

test('rearmar el plan después de tildar: el registro conserva sus kcal y queda como versión anterior', async () => {
  const id = await persona('Rearma');
  const antes = await diaPlan(id);
  const tildes = [];
  for (const c of antes.comidas) tildes.push((await post(id, { origen: 'plan', momento: c.momento })).json);
  let cambio = false;
  for (let i = 0; i < 6 && !cambio; i++) {
    assert.equal((await api(id, '/planes', { method: 'POST', body: { semana: LUNES, regenerar: true } })).status, 200);
    const ahora = await diaPlan(id);
    cambio = ahora.comidas.some(c => c.receta_id !== antes.comidas.find(x => x.momento === c.momento).receta_id);
  }
  assert.ok(cambio, 'el plan regenerado cambia alguna comida');
  const g = (await registro(id)).json;
  const actual = await diaPlan(id);
  for (const t of tildes) {
    const it = g.items.find(x => x.uid === t.uid);
    assert.equal(it.kcal, t.kcal);
    assert.equal(it.version_anterior, actual.comidas.find(c => c.momento === it.momento).receta_id !== it.receta_id);
  }
  const movidas = antes.comidas.filter(c => actual.comidas.find(x => x.momento === c.momento).receta_id !== c.receta_id);
  assert.ok(movidas.length > 0);
  for (const c of movidas) assert.equal(g.items.find(x => x.momento === c.momento).version_anterior, true);
  for (const c of antes.comidas.filter(c => !movidas.includes(c))) assert.equal(g.items.find(x => x.momento === c.momento).version_anterior, false);
});

test('borrar o editar un alimento libre usado no cambia el registro', async () => {
  const id = await persona('Propio', { plan: false });
  const p = (await api(id, '/propios', { method: 'POST', body: { nombre: 'Barrita', porcion_g: 40, kcal: 150, prot: 5, carb: 20, grasa: 5 } })).json;
  const r = (await post(id, { origen: 'propio', propio_uid: p.uid, cantidad: 1, unidad: 'porcion' })).json;
  const ed = await api(id, `/propios/${p.uid}`, { method: 'PATCH', body: { nombre: 'Otra', kcal: 999 } });
  assert.equal(ed.status, 200);
  assert.equal(ed.json.kcal, 999);
  assert.equal(ed.json.porcion_g, 40);
  let it = (await registro(id)).json.items[0];
  assert.equal(it.kcal, r.kcal);
  assert.equal(it.nombre, 'Barrita');
  assert.equal((await api(id, `/propios/${p.uid}`, { method: 'DELETE' })).status, 204);
  assert.deepEqual((await api(id, '/propios')).json, []);
  it = (await registro(id)).json.items[0];
  assert.equal(it.kcal, 150);
  assert.equal(it.nombre, 'Barrita');
  assert.equal(it.propio_uid, p.uid);
});

test('persona bloqueada: registra, objetivos null y totales correctos', async () => {
  const id = await persona('Bloqueada', { plan: false, datos: { ...DATOS, embarazo: true } });
  assert.equal((await post(id, { origen: 'alimento', alimento_id: 'arroz-blanco', cantidad: 100, unidad: 'g' })).status, 201);
  assert.equal((await post(id, { origen: 'agua', ml: 500 })).status, 201);
  const g = await registro(id);
  assert.equal(g.status, 200);
  assert.equal(g.json.objetivos, null);
  assert.equal(g.json.totales.kcal, 130);
  assert.equal(g.json.totales.ml, 500);
});

test('sin plan esa semana y cuestionario completo: objetivos sale del perfil', async () => {
  const id = await persona('SinPlan', { plan: false });
  const g = (await registro(id)).json;
  assert.ok(g.objetivos.kcal > 1000);
  assert.equal(g.plan_del_dia, null);
  // cuestionario incompleto: null
  const nuevo = (await s.pedir('/api/personas', { method: 'POST', body: { nombre: 'Incompleta' } })).json.id;
  assert.equal((await registro(nuevo)).json.objetivos, null);
});

test('errores de fecha y cantidad: 400 con mensaje en español', async () => {
  const id = await persona('Errores', { plan: false });
  for (const fecha of ['2026-13-01', '02/12/2026', '2026-12-04', '2025-12-01', undefined, 5]) {
    const r = await api(id, '/registro', { method: 'POST', body: { fecha, origen: 'agua', ml: 250 } });
    assert.equal(r.status, 400, String(fecha));
    assert.match(r.json.error, /fecha/i);
    if (typeof fecha === 'string') assert.equal((await registro(id, fecha)).status, 400);
  }
  assert.equal((await post(id, { origen: 'agua', ml: 250, fecha: '2026-12-03' })).status, 201); // mañana
  assert.equal((await post(id, { origen: 'agua', ml: 250, fecha: '2025-12-02' })).status, 201); // 365 días atrás
  for (const cantidad of [0, -5, 'x', undefined]) {
    const r = await post(id, { origen: 'alimento', alimento_id: 'arroz-blanco', cantidad, unidad: 'g' });
    assert.equal(r.status, 400, String(cantidad));
    assert.equal(r.json.error, 'Cantidad inválida');
  }
  assert.equal((await post(id, { origen: 'alimento', alimento_id: 'arroz-blanco', cantidad: 1, unidad: 'kg' })).json.error, 'Unidad inválida');
  assert.equal((await post(id, { origen: 'alimento', alimento_id: 'nada', cantidad: 1, unidad: 'g' })).status, 400);
  assert.equal((await post(id, { origen: 'raro' })).status, 400);
  for (const body of [{ nombre: '', kcal: 100 }, { nombre: '   ', kcal: 100 }, { nombre: 'x', kcal: 0 }, { nombre: 'x'.repeat(61), kcal: 100 },
    { nombre: 'x', kcal: 3001 }, { nombre: 'x', kcal: 100, porcion_g: 0 }, { nombre: 'x', kcal: 100, prot: -1 }, { nombre: 'x', kcal: 100, porcion_texto: 'y'.repeat(41) }]) {
    const r = await api(id, '/propios', { method: 'POST', body });
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.match(r.json.error, /\S/);
  }
});

test('PATCH cambia la cantidad y reescala; errores y agua', async () => {
  const id = await persona('Patch', { plan: false });
  const a = (await post(id, { origen: 'alimento', alimento_id: 'arroz-blanco', cantidad: 100, unidad: 'g' })).json;
  const r = await api(id, `/registro/${a.uid}`, { method: 'PATCH', body: { cantidad: 300 } });
  assert.equal(r.status, 200);
  assert.equal(r.json.cantidad, 300);
  assert.equal(r.json.kcal, 390);
  assert.equal(r.json.gramos, 300);
  assert.equal((await api(id, `/registro/${a.uid}`, { method: 'PATCH', body: { cantidad: 0 } })).json.error, 'Cantidad inválida');
  const w = (await post(id, { origen: 'agua', ml: 250 })).json;
  assert.equal((await api(id, `/registro/${w.uid}`, { method: 'PATCH', body: { ml: 500 } })).json.ml, 500);
  assert.equal((await api(id, `/registro/${w.uid}`, { method: 'PATCH', body: { ml: 10 } })).status, 400);
  assert.equal((await api(id, '/registro/no-existe', { method: 'PATCH', body: { cantidad: 1 } })).status, 404);
});

test('PATCH mueve un extra de momento (y a null) y deja plan/cambio como están', async () => {
  const id = await persona('Mueve');
  const a = (await post(id, { origen: 'alimento', alimento_id: 'arroz-blanco', cantidad: 100, unidad: 'g', momento: 'almuerzo' })).json;
  let r = await api(id, `/registro/${a.uid}`, { method: 'PATCH', body: { momento: 'cena' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.momento, 'cena');
  assert.equal(r.json.kcal, a.kcal);
  r = await api(id, `/registro/${a.uid}`, { method: 'PATCH', body: { momento: null, cantidad: 200 } });
  assert.equal(r.json.momento, null);
  assert.equal(r.json.kcal, a.kcal * 2);
  assert.equal((await api(id, `/registro/${a.uid}`, { method: 'PATCH', body: { momento: 'siesta' } })).status, 400);
  assert.equal((await api(id, `/registro/${a.uid}`, { method: 'PATCH', body: {} })).json.error, 'Cantidad inválida');
  const c = (await diaPlan(id)).comidas[0];
  const t = (await post(id, { origen: 'plan', momento: c.momento })).json;
  const m = await api(id, `/registro/${t.uid}`, { method: 'PATCH', body: { momento: 'cena' } });
  assert.equal(m.status, 400);
  assert.equal(m.json.error, 'Para mover esta comida, destildala y tildala en otro momento');
});

test('objetivos es null con perfil completo pero cuestionario sin terminar (completo: false)', async () => {
  const id = await persona('NoCompleto', { plan: false, datos: { ...DATOS, completo: false } });
  assert.equal((await registro(id)).json.objetivos, null);
});

test('las personas están aisladas: un uid ajeno da 404', async () => {
  const a = await persona('AisladaA', { plan: false });
  const b = await persona('AisladaB', { plan: false });
  const reg = (await post(a, { origen: 'agua', ml: 250 })).json;
  const prop = (await api(a, '/propios', { method: 'POST', body: { nombre: 'Mio', kcal: 100 } })).json;
  assert.equal((await api(b, `/registro/${reg.uid}`, { method: 'PATCH', body: { ml: 300 } })).status, 404);
  assert.equal((await api(b, `/registro/${reg.uid}`, { method: 'DELETE' })).status, 404);
  assert.equal((await api(b, `/propios/${prop.uid}`, { method: 'PATCH', body: { kcal: 5 } })).status, 404);
  assert.equal((await api(b, `/propios/${prop.uid}`, { method: 'DELETE' })).status, 404);
  assert.equal((await post(b, { origen: 'propio', propio_uid: prop.uid, cantidad: 1, unidad: 'porcion' })).status, 404);
  assert.deepEqual((await api(b, '/propios')).json, []);
  assert.equal((await registro(b)).json.items.length, 0);
  assert.equal((await registro(a)).json.items.length, 1);
});

test('alFinalizar se llama después de cada escritura', async () => {
  const t = await servidorDePrueba({ ahora: () => AHORA });
  let avisos = 0;
  const app = express();
  app.use(express.json());
  app.use('/api/nutricion', conPersona(t.db), nutricionRouter(t.db, { catalogo, ahora: () => AHORA, alFinalizar: () => { avisos += 1; } }));
  const srv = await new Promise(r => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
  const url = `http://127.0.0.1:${srv.address().port}/api/nutricion`;
  const pedir = (ruta, init = {}) => fetch(url + ruta, { ...init, headers: { 'content-type': 'application/json' }, body: init.body && JSON.stringify(init.body) });
  try {
    const p = await (await pedir('/propios', { method: 'POST', body: { nombre: 'A', kcal: 10 } })).json();
    assert.equal(avisos, 1);
    const r = await (await pedir('/registro', { method: 'POST', body: { fecha: HOY, origen: 'agua', ml: 250 } })).json();
    assert.equal(avisos, 2);
    await pedir(`/registro/${r.uid}`, { method: 'PATCH', body: { ml: 300 } });
    await pedir(`/registro/${r.uid}`, { method: 'DELETE' });
    await pedir(`/propios/${p.uid}`, { method: 'PATCH', body: { kcal: 20 } });
    await pedir(`/propios/${p.uid}`, { method: 'DELETE' });
    assert.equal(avisos, 6);
    await pedir('/registro', { method: 'POST', body: { fecha: 'mal', origen: 'agua', ml: 250 } });
    await pedir('/registro');
    assert.equal(avisos, 6);
  } finally { srv.close(); t.cerrar(); }
});

// ---- GET /cambios ----
const cambios = (id, momento) => api(id, `/cambios?semana=${LUNES}&fecha=${HOY}&momento=${momento}`);

test('cambios: hasta 3 opciones, sin las recetas del plan del día, con forma completa', async () => {
  const id = await persona('Opciones1');
  const dia = await diaPlan(id);
  const r = await cambios(id, dia.comidas[0].momento);
  assert.equal(r.status, 200);
  const { opciones } = r.json;
  assert.ok(opciones.length >= 1 && opciones.length <= 3);
  const delDia = new Set(dia.comidas.map(x => x.receta_id));
  for (const o of opciones) {
    assert.ok(!delDia.has(o.receta_id));
    for (const k of ['receta_id', 'nombre', 'foto', 'kcal', 'prot', 'carb', 'grasa', 'items']) assert.ok(k in o, k);
    assert.ok(Array.isArray(o.items));
  }
  assert.equal(new Set(opciones.map(o => o.receta_id)).size, opciones.length);
});

test('cambios: cada opción es aceptada por POST cambio, el orden es determinístico y por cercanía de kcal', async () => {
  const id = await persona('Opciones2');
  const c = (await diaPlan(id)).comidas[1];
  const a = await cambios(id, c.momento);
  const b = await cambios(id, c.momento);
  assert.deepEqual(a.json, b.json);
  const { opciones } = a.json;
  for (let i = 1; i < opciones.length; i++) {
    const d0 = Math.abs(opciones[i - 1].kcal - c.kcal), d1 = Math.abs(opciones[i].kcal - c.kcal);
    assert.ok(d0 < d1 || (d0 === d1 && opciones[i - 1].receta_id < opciones[i].receta_id));
  }
  const delDia = new Set((await diaPlan(id)).comidas.map(x => x.receta_id));
  const ultima = Math.abs(opciones.at(-1).kcal - c.kcal);
  const devueltas = new Set(opciones.map(o => o.receta_id));
  for (const r of candidatas(c.momento, DATOS, catalogo).recetas) {
    if (delDia.has(r.id) || devueltas.has(r.id)) continue;
    const e = escalar(r, c.kcal, c.prot, catalogo);
    assert.ok(Math.abs(e.kcal - c.kcal) >= ultima, `${r.id} quedó afuera pero está más cerca`);
  }
  for (const o of opciones) {
    const p = await post(id, { origen: 'cambio', momento: c.momento, receta_id: o.receta_id });
    assert.equal(p.status, 201, o.receta_id);
    assert.equal(p.json.kcal, o.kcal);
  }
});

test('cambios: vegano y celíaco solo reciben recetas que cumplen restricciones y alergias', async () => {
  for (const [nombre, extra] of [['OpcVegano', { restricciones: ['vegano'], alergias: ['mani'] }], ['OpcCeliaco', { restricciones: ['sin_tacc'] }]]) {
    const datos = { ...DATOS, ...extra };
    const id = await persona(nombre, { datos });
    for (const c of (await diaPlan(id)).comidas) {
      const permitidas = new Set(candidatas(c.momento, datos, catalogo).recetas.map(r => r.id));
      const { opciones } = (await cambios(id, c.momento)).json;
      assert.ok(opciones.length > 0, `${nombre} ${c.momento} sin opciones`);
      for (const o of opciones) {
        assert.ok(permitidas.has(o.receta_id), `${nombre} ${o.receta_id}`);
        for (const it of catalogo.recetas.get(o.receta_id).componentes) {
          const a = catalogo.alimentos.get(it.alimento);
          assert.ok(extra.restricciones.every(t => a.tags.includes(t)), `${o.receta_id}/${it.alimento} tags`);
          assert.ok(!(extra.alergias ?? []).some(x => (a.alergenos ?? []).includes(x)), `${o.receta_id}/${it.alimento}`);
        }
      }
    }
  }
});

test('cambios: sin candidatas devuelve opciones vacías', async () => {
  const id = await persona('OpcSin');
  const c = (await diaPlan(id)).comidas[0];
  const todos = [...new Set([...catalogo.recetas.values()].flatMap(r => r.componentes.map(x => x.alimento)))];
  assert.equal((await api(id, '/perfil', { method: 'PUT', body: { datos: { ...DATOS, no_me_gusta: todos } } })).status, 200);
  const r = await cambios(id, c.momento);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { opciones: [] });
});

test('cambios: 400 por parámetros inválidos, 404 si la comida no está, 409 si está bloqueada', async () => {
  const id = await persona('OpcErr');
  const c = (await diaPlan(id)).comidas[0];
  assert.equal((await api(id, `/cambios?semana=2026-12-01&fecha=${HOY}&momento=${c.momento}`)).status, 400);
  assert.equal((await api(id, `/cambios?semana=${LUNES}&fecha=2026-13-40&momento=${c.momento}`)).status, 400);
  assert.equal((await api(id, `/cambios?semana=${LUNES}&fecha=${HOY}&momento=brunch`)).status, 400);
  assert.equal((await api(id, `/cambios?semana=${LUNES}&fecha=${HOY}`)).status, 400);
  assert.equal((await api(id, `/cambios?semana=2026-11-23&fecha=2026-11-24&momento=${c.momento}`)).status, 404);
  const sin = await persona('OpcSinPlan', { plan: false });
  assert.equal((await cambios(sin, 'almuerzo')).status, 404);
  const bloq = await persona('OpcBloq');
  assert.equal((await api(bloq, '/perfil', { method: 'PUT', body: { datos: { ...DATOS, embarazo: true } } })).status, 200);
  assert.equal((await cambios(bloq, c.momento)).status, 409);
});

test('cambios: otra persona no ve el plan ajeno (404)', async () => {
  const a = await persona('OpcAislaA');
  const b = await persona('OpcAislaB', { plan: false });
  const c = (await diaPlan(a)).comidas[0];
  assert.equal((await cambios(a, c.momento)).status, 200);
  assert.equal((await cambios(b, c.momento)).status, 404);
});

// ---- El plan solo se muestra si la persona puede verlo (misma regla que GET /planes) ----
test('persona con plan que después queda bloqueada: no recibe el plan ni puede tildar ni cambiar', async () => {
  const id = await persona('LuegoBloq');
  const c = (await diaPlan(id)).comidas[0];
  const t = (await post(id, { origen: 'plan', momento: c.momento })).json;
  assert.equal((await api(id, '/perfil', { method: 'PUT', body: { datos: { ...DATOS, embarazo: true } } })).status, 200);
  const g = (await registro(id)).json;
  assert.equal(g.plan_del_dia, null);
  assert.equal(g.objetivos, null);
  assert.equal(g.items.length, 1);
  assert.equal(g.items[0].uid, t.uid);
  assert.equal(g.items[0].version_anterior, false);
  for (const body of [{ origen: 'plan', momento: c.momento }, { origen: 'cambio', momento: c.momento, receta_id: 'cualquiera' }]) {
    const r = await post(id, body);
    assert.equal(r.status, 409, body.origen);
    assert.match(r.json.error, /nutricionista/);
    assert.equal(r.json.nombre, undefined);
    assert.equal(r.json.kcal, undefined);
  }
  // registrar alimentos sigue andando
  assert.equal((await post(id, { origen: 'alimento', alimento_id: 'arroz-blanco', cantidad: 100, unidad: 'g' })).status, 201);
});

test('persona con plan cuyo cuestionario deja de estar completo: sin plan, 400 al tildar, cambiar y pedir cambios', async () => {
  const id = await persona('LuegoIncompleta');
  const c = (await diaPlan(id)).comidas[0];
  assert.equal((await api(id, '/perfil', { method: 'PUT', body: { datos: { ...DATOS, completo: false } } })).status, 200);
  const g = (await registro(id)).json;
  assert.equal(g.plan_del_dia, null);
  for (const body of [{ origen: 'plan', momento: c.momento }, { origen: 'cambio', momento: c.momento, receta_id: 'cualquiera' }]) {
    const r = await post(id, body);
    assert.equal(r.status, 400, body.origen);
    assert.equal(r.json.error, 'Faltan datos para armar tu plan');
    assert.deepEqual(r.json.faltan, ['cuestionario']);
  }
  const ca = await cambios(id, c.momento);
  assert.equal(ca.status, 400);
  assert.equal(ca.json.error, 'Faltan datos para armar tu plan');
  assert.equal(ca.json.opciones, undefined);
});

test('cantidad máxima: 3000 g y 20 porciones (POST y PATCH)', async () => {
  const id = await persona('Topes', { plan: false });
  assert.equal((await post(id, { origen: 'alimento', alimento_id: 'arroz-blanco', cantidad: 3000, unidad: 'g' })).status, 201);
  assert.equal((await post(id, { origen: 'alimento', alimento_id: 'arroz-blanco', cantidad: 20, unidad: 'porcion' })).status, 201);
  let r = await post(id, { origen: 'alimento', alimento_id: 'arroz-blanco', cantidad: 3001, unidad: 'g' });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, 'La cantidad no puede pasar de 3000 g');
  r = await post(id, { origen: 'alimento', alimento_id: 'arroz-blanco', cantidad: 21, unidad: 'porcion' });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, 'La cantidad no puede pasar de 20 porciones');
  const p = (await api(id, '/propios', { method: 'POST', body: { nombre: 'Barrita', porcion_g: 40, kcal: 150 } })).json;
  assert.equal((await post(id, { origen: 'propio', propio_uid: p.uid, cantidad: 21, unidad: 'porcion' })).status, 400);
  const a = (await post(id, { origen: 'alimento', alimento_id: 'arroz-blanco', cantidad: 100, unidad: 'g' })).json;
  r = await api(id, `/registro/${a.uid}`, { method: 'PATCH', body: { cantidad: 3001 } });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, 'La cantidad no puede pasar de 3000 g');
  assert.equal((await api(id, `/registro/${a.uid}`, { method: 'PATCH', body: { cantidad: 3000 } })).status, 200);
  const b = (await post(id, { origen: 'alimento', alimento_id: 'arroz-blanco', cantidad: 1, unidad: 'porcion' })).json;
  r = await api(id, `/registro/${b.uid}`, { method: 'PATCH', body: { cantidad: 21 } });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, 'La cantidad no puede pasar de 20 porciones');
});
