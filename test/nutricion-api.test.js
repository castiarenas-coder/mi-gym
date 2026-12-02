import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { servidorDePrueba } from './helpers.js';
import { conPersona } from '../server/personas.js';
import { nutricionRouter } from '../server/routes/nutricion.js';
import { cargarCatalogo } from '../server/nutricion/catalogo.js';

// Miércoles 2 de diciembre de 2026 al mediodía; su lunes es 2026-11-30.
const AHORA = new Date(2026, 11, 2, 12, 0, 0);
const LUNES = '2026-11-30';
let s;
let creditos;
before(async () => {
  creditos = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nutri-')), 'creditos.json');
  s = await servidorDePrueba({ ahora: () => AHORA, creditosArchivo: creditos });
});
after(() => s.cerrar());

const como = id => ({ 'X-Persona': String(id) });
const api = (id, ruta, init = {}) => s.pedir(ruta, { ...init, headers: { ...como(id), ...init.headers } });
const nueva = async nombre => (await s.pedir('/api/personas', { method: 'POST', body: { nombre } })).json.id;
const perfilBase = id => api(id, '/api/perfil', { method: 'PUT', body: { altura_cm: 170, edad: 30, sexo: 'mujer', actividad: 'moderado' } });
const peso = (id, kg, fecha = '2026-12-01') => api(id, '/api/medidas', { method: 'POST', body: { fecha, peso_kg: kg } });
const cuestionario = (id, datos) => api(id, '/api/nutricion/perfil', { method: 'PUT', body: { datos } });
const DATOS = { objetivo: 'bajar_grasa', ritmo: 0.25, momentos: ['desayuno', 'almuerzo', 'merienda', 'cena'], aviso_aceptado: '2026-12-01T15:00:00.000Z',
  condicion: false, embarazo: false, completo: true };
const esperar = () => new Promise(r => setTimeout(r, 5));

async function listo(nombre) {
  const id = await nueva(nombre);
  await perfilBase(id);
  await peso(id, 70);
  assert.equal((await cuestionario(id, DATOS)).status, 200);
  return id;
}

test('PUT y GET de perfil, y perfil.objetivo queda traducido', async () => {
  const id = await nueva('Ana');
  await perfilBase(id);
  await peso(id, 70);
  const vacio = (await api(id, '/api/nutricion/perfil')).json;
  assert.deepEqual(vacio.datos, {});
  assert.ok(vacio.faltan.includes('cuestionario'));
  const put = await cuestionario(id, { ...DATOS, objetivo: 'ganar_musculo' });
  assert.equal(put.status, 200);
  assert.equal(put.json.datos.objetivo, 'ganar_musculo');
  assert.deepEqual(Object.keys(put.json).sort(), ['bloqueado', 'datos', 'desactualizado', 'dias_entreno_sugeridos', 'faltan', 'objetivos']);
  assert.equal(put.json.bloqueado, null);
  assert.deepEqual(put.json.faltan, []);
  assert.ok(put.json.objetivos.kcal > 1000);
  assert.equal(put.json.desactualizado, false);
  assert.deepEqual(put.json.dias_entreno_sugeridos, []);
  const g = (await api(id, '/api/nutricion/perfil')).json;
  assert.equal(g.datos.objetivo, 'ganar_musculo');
  assert.equal(g.bloqueado, null);
  assert.deepEqual(g.faltan, []);
  assert.ok(g.objetivos.kcal > 1000);
  assert.deepEqual(g.dias_entreno_sugeridos, []);
  assert.equal((await api(id, '/api/perfil')).json.perfil.objetivo, 'subir');
  await cuestionario(id, { ...DATOS, objetivo: 'comer_sano' });
  assert.equal((await api(id, '/api/perfil')).json.perfil.objetivo, 'mantener');
});

test('PUT de perfil valida campos con mensajes en español', async () => {
  const id = await nueva('Valida');
  const malos = [
    { objetivo: 'volar' }, { ritmo: 1 }, { restricciones: ['paleo'] }, { alergias: ['polen'] }, { no_como: ['tofu'] },
    { momentos: ['desayuno', 'colacion_manana', 'colacion_noche'] }, { momentos: ['desayuno', 'desayuno', 'cena', 'almuerzo'] },
    { momentos: ['desayuno', 'almuerzo'] }, { tiempo: 20 }, { presupuesto: 4 },
    { entreno: { dias: [7], momento: 'tarde' } }, { entreno: { dias: [1], momento: 'siesta' } },
    { disponibles: ['no-existe'] }, { no_me_gusta: ['no-existe'] }, { aviso_aceptado: true }, { aviso_aceptado: 'ayer' }, { raro: 1 },
  ];
  for (const m of malos) {
    const r = await cuestionario(id, m);
    assert.equal(r.status, 400, JSON.stringify(m));
    assert.match(r.json.error, /\S/);
  }
  const ok = await cuestionario(id, { restricciones: ['vegano'], alergias: ['mani'], no_como: ['cerdo'], tiempo: 10, presupuesto: 2,
    disponibles: ['arroz-blanco'], no_me_gusta: ['limon'], entreno: { dias: [0, 2], momento: 'tarde' }, momentos: ['desayuno', 'almuerzo', 'cena'] });
  assert.equal(ok.status, 200);
  assert.equal((await cuestionario(id, { aviso_aceptado: null })).status, 200);
});

test('faltan datos: POST /planes responde 400 con faltan', async () => {
  const id = await nueva('Falta');
  const r = await api(id, '/api/nutricion/planes', { method: 'POST', body: { semana: LUNES } });
  assert.equal(r.status, 400);
  assert.ok(r.json.faltan.includes('altura'));
  assert.ok(r.json.faltan.includes('cuestionario'));
});

test('cuestionario a medias: no hay plan (400 cuestionario) y GET /perfil lo informa', async () => {
  const id = await nueva('A medias');
  await perfilBase(id);
  await peso(id, 70);
  // Así queda el borrador después del paso 0: aviso aceptado, salud respondida y valores por defecto, sin completo.
  const borrador = { aviso_aceptado: '2026-12-01T15:00:00.000Z', condicion: false, embarazo: false, paso: 1,
    momentos: ['desayuno', 'almuerzo', 'merienda', 'cena'], tiempo: 30, presupuesto: 2 };
  const put = await cuestionario(id, borrador);
  assert.equal(put.status, 200);
  assert.deepEqual(put.json.faltan, ['cuestionario']);
  assert.equal(put.json.objetivos, null);
  const r = await api(id, '/api/nutricion/planes', { method: 'POST', body: { semana: LUNES } });
  assert.equal(r.status, 400);
  assert.deepEqual(r.json.faltan, ['cuestionario']);
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM nutricion_planes WHERE persona_id = ?').get(id).n, 0);
  // completo sin aviso válido o sin la respuesta de salud tampoco alcanza.
  for (const malo of [{ ...DATOS, aviso_aceptado: null }, { ...DATOS, condicion: undefined }, { ...DATOS, completo: false }]) {
    await cuestionario(id, JSON.parse(JSON.stringify(malo)));
    const x = await api(id, '/api/nutricion/planes', { method: 'POST', body: { semana: LUNES } });
    assert.equal(x.status, 400, JSON.stringify(malo));
    assert.deepEqual(x.json.faltan, ['cuestionario']);
  }
  assert.equal((await cuestionario(id, DATOS)).json.faltan.length, 0);
  assert.equal((await api(id, '/api/nutricion/planes', { method: 'POST', body: { semana: LUNES } })).status, 201);
});

test('completo debe ser sí o no', async () => {
  const id = await nueva('Completo');
  for (const completo of ['si', 1, null]) assert.equal((await cuestionario(id, { completo })).status, 400, String(completo));
  assert.equal((await cuestionario(id, { completo: true })).status, 200);
});

test('mujer sin respuesta de embarazo: faltan embarazo y 400; al responder, 201', async () => {
  const id = await nueva('Sin embarazo');
  await api(id, '/api/perfil', { method: 'PUT', body: { altura_cm: 170, edad: 30, sexo: 'hombre', actividad: 'moderado' } });
  await peso(id, 70);
  const { embarazo, ...sinEmbarazo } = DATOS;
  assert.equal(embarazo, false);
  assert.deepEqual((await cuestionario(id, sinEmbarazo)).json.faltan, []);
  // Cambia el sexo a mujer después de haber terminado: hasta responder, no hay plan.
  await api(id, '/api/perfil', { method: 'PUT', body: { sexo: 'mujer' } });
  assert.deepEqual((await api(id, '/api/nutricion/perfil')).json.faltan, ['embarazo']);
  const r = await api(id, '/api/nutricion/planes', { method: 'POST', body: { semana: LUNES } });
  assert.equal(r.status, 400);
  assert.deepEqual(r.json.faltan, ['embarazo']);
  await cuestionario(id, { ...sinEmbarazo, embarazo: false });
  assert.equal((await api(id, '/api/nutricion/planes', { method: 'POST', body: { semana: LUNES } })).status, 201);
});

test('plan guardado y después falta embarazo: GET y POST sin regenerar responden 400 y la fila sigue', async () => {
  const id = await nueva('Plan viejo');
  await api(id, '/api/perfil', { method: 'PUT', body: { altura_cm: 170, edad: 30, sexo: 'hombre', actividad: 'moderado' } });
  await peso(id, 70);
  const { embarazo, ...sinEmbarazo } = DATOS;
  assert.equal(embarazo, false);
  await cuestionario(id, sinEmbarazo);
  assert.equal((await api(id, '/api/nutricion/planes', { method: 'POST', body: { semana: LUNES } })).status, 201);
  await api(id, '/api/perfil', { method: 'PUT', body: { sexo: 'mujer' } });
  const g = await api(id, `/api/nutricion/planes/${LUNES}`);
  assert.equal(g.status, 400);
  assert.deepEqual(g.json.faltan, ['embarazo']);
  assert.match(g.json.error, /\S/);
  const p = await api(id, '/api/nutricion/planes', { method: 'POST', body: { semana: LUNES } });
  assert.equal(p.status, 400);
  assert.deepEqual(p.json.faltan, ['embarazo']);
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM nutricion_planes WHERE persona_id = ?').get(id).n, 1);
  await cuestionario(id, { ...sinEmbarazo, embarazo: false });
  assert.equal((await api(id, `/api/nutricion/planes/${LUNES}`)).status, 200);
});

test('plan generado y guardado; el segundo POST devuelve el mismo; regenerar cambia la semilla en la misma fila', async () => {
  const id = await listo('Plan');
  const a = await api(id, '/api/nutricion/planes', { method: 'POST', body: { semana: LUNES } });
  assert.equal(a.status, 201);
  assert.equal(a.json.semilla, 0);
  assert.equal(a.json.dias.length, 7);
  assert.equal(a.json.semana, LUNES);
  const b = await api(id, '/api/nutricion/planes', { method: 'POST', body: { semana: LUNES } });
  assert.equal(b.status, 200);
  assert.deepEqual(b.json, a.json);
  const c = await api(id, '/api/nutricion/planes', { method: 'POST', body: { semana: LUNES, regenerar: true } });
  assert.equal(c.status, 200);
  assert.equal(c.json.semilla, 1);
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM nutricion_planes WHERE persona_id = ?').get(id).n, 1);
  const g = await api(id, `/api/nutricion/planes/${LUNES}`);
  assert.equal(g.status, 200);
  assert.deepEqual(g.json, c.json);
  assert.equal((await api(id, '/api/nutricion/planes/2026-12-07')).status, 404);
});

test('bloqueado: POST 409 con motivo; GET 409 pero la fila sigue guardada', async () => {
  const id = await listo('Bloq');
  assert.equal((await api(id, '/api/nutricion/planes', { method: 'POST', body: { semana: LUNES } })).status, 201);
  await cuestionario(id, { ...DATOS, embarazo: true });
  const g = await api(id, `/api/nutricion/planes/${LUNES}`);
  assert.equal(g.status, 409);
  assert.equal(g.json.motivo, 'embarazo');
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM nutricion_planes WHERE persona_id = ?').get(id).n, 1);
  const p = await api(id, '/api/nutricion/planes', { method: 'POST', body: { semana: LUNES, regenerar: true } });
  assert.equal(p.status, 409);
  assert.equal(p.json.motivo, 'embarazo');
  const pr = (await api(id, '/api/nutricion/perfil')).json;
  assert.deepEqual(pr.bloqueado, { motivo: 'embarazo' });
  await cuestionario(id, { ...DATOS, embarazo: false });
  assert.equal((await api(id, `/api/nutricion/planes/${LUNES}`)).status, 200);
});

test('desactualizado pasa a true al cargar un peso nuevo', async () => {
  const id = await listo('Desact');
  assert.equal((await api(id, '/api/nutricion/perfil')).json.desactualizado, false);
  await esperar();
  await api(id, '/api/nutricion/planes', { method: 'POST', body: { semana: LUNES } });
  assert.equal((await api(id, '/api/nutricion/perfil')).json.desactualizado, false);
  await esperar();
  await peso(id, 68, '2026-12-02');
  assert.equal((await api(id, '/api/nutricion/perfil')).json.desactualizado, true);
  await esperar();
  await api(id, '/api/nutricion/planes', { method: 'POST', body: { semana: LUNES, regenerar: true } });
  assert.equal((await api(id, '/api/nutricion/perfil')).json.desactualizado, false);
  await esperar();
  await cuestionario(id, { ...DATOS, ritmo: 0.5 });
  assert.equal((await api(id, '/api/nutricion/perfil')).json.desactualizado, true);
});

test('la semana debe ser AAAA-MM-DD y caer en lunes', async () => {
  const id = await listo('Semana');
  for (const semana of ['2026-12-01', '2026-13-01', 'hoy', undefined, 5]) {
    const r = await api(id, '/api/nutricion/planes', { method: 'POST', body: { semana } });
    assert.equal(r.status, 400, String(semana));
  }
  assert.equal((await api(id, '/api/nutricion/planes/2026-12-01')).status, 400);
});

test('catálogo: busca sin acentos, filtra por grupo y valida', async () => {
  const id = await nueva('Cat');
  const r = await api(id, '/api/nutricion/catalogo?q=limon');
  assert.equal(r.status, 200);
  assert.ok(r.json.some(a => a.nombre === 'Limón'));
  const g = await api(id, '/api/nutricion/catalogo?grupo=frutas');
  assert.ok(g.json.length > 0 && g.json.every(a => a.grupo === 'frutas'));
  assert.equal((await api(id, '/api/nutricion/catalogo?grupo=postres')).status, 400);
  const todos = await api(id, '/api/nutricion/catalogo');
  assert.ok(todos.json.length > 50);
});

test('recetas: devuelve la receta con sus ingredientes o 404', async () => {
  const id = await nueva('Rec');
  const r = await api(id, '/api/nutricion/recetas/arroz-con-pollo');
  assert.equal(r.status, 200);
  assert.equal(r.json.id, 'arroz-con-pollo');
  assert.ok(r.json.componentes.every(c => c.nombre));
  assert.equal((await api(id, '/api/nutricion/recetas/nada')).status, 404);
});

test('dias_entreno_sugeridos refleja las sesiones finalizadas de los últimos 30 días', async () => {
  const id = await nueva('Entreno');
  const ins = (fecha, estado = 'finalizada') =>
    s.db.prepare('INSERT INTO sesiones (persona_id, fecha, estado) VALUES (?, ?, ?)').run(id, fecha.toISOString(), estado);
  ins(new Date(2026, 11, 1, 18)); // martes -> 1
  ins(new Date(2026, 10, 28, 9)); // sábado -> 5
  ins(new Date(2026, 10, 21, 9)); // sábado -> 5 (sin repetir)
  ins(new Date(2026, 10, 2, 9)); // lunes de hace más de 30 días: no cuenta
  ins(new Date(2026, 11, 2, 7), 'en_curso'); // en curso: no cuenta
  const r = (await api(id, '/api/nutricion/perfil')).json;
  assert.deepEqual(r.dias_entreno_sugeridos, [1, 5]);
});

test('créditos: lee el archivo o devuelve []', async () => {
  const id = await nueva('Cred');
  assert.deepEqual((await api(id, '/api/nutricion/creditos')).json, []);
  fs.writeFileSync(creditos, JSON.stringify([{ foto: 'x', autor: 'Autor', licencia: 'CC0' }]));
  assert.deepEqual((await api(id, '/api/nutricion/creditos')).json, [{ foto: 'x', autor: 'Autor', licencia: 'CC0' }]);
});

test('las personas están aisladas por X-Persona', async () => {
  const a = await listo('Aislada A');
  const b = await listo('Aislada B');
  await api(a, '/api/nutricion/planes', { method: 'POST', body: { semana: LUNES } });
  assert.equal((await api(b, `/api/nutricion/planes/${LUNES}`)).status, 404);
  await cuestionario(a, { ...DATOS, objetivo: 'mantener' });
  assert.equal((await api(b, '/api/nutricion/perfil')).json.datos.objetivo, 'bajar_grasa');
  assert.equal((await s.pedir('/api/nutricion/perfil', { headers: { 'X-Persona': '9999' } })).status, 400);
});

test('alFinalizar se llama tras escribir y un fallo no rompe la respuesta', async () => {
  const t = await servidorDePrueba({ ahora: () => AHORA });
  let avisos = 0;
  const app = express();
  app.use(express.json());
  app.use('/api/nutricion', conPersona(t.db), nutricionRouter(t.db, {
    catalogo: cargarCatalogo(), ahora: () => AHORA, alFinalizar: () => { avisos += 1; throw new Error('x'); },
  }));
  const srv = await new Promise(r => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
  const url = `http://127.0.0.1:${srv.address().port}/api/nutricion`;
  const pedir = (ruta, init = {}) => fetch(url + ruta, { ...init, headers: { 'content-type': 'application/json' }, body: init.body && JSON.stringify(init.body) });
  try {
    await t.pedir('/api/perfil', { method: 'PUT', body: { altura_cm: 170, edad: 30, sexo: 'mujer', actividad: 'moderado' } });
    await t.pedir('/api/medidas', { method: 'POST', body: { fecha: '2026-12-01', peso_kg: 70 } });
    assert.equal((await pedir('/perfil', { method: 'PUT', body: { datos: DATOS } })).status, 200);
    assert.equal((await pedir('/planes', { method: 'POST', body: { semana: LUNES } })).status, 201);
    assert.equal(avisos, 2);
  } finally { srv.close(); t.cerrar(); }
});
