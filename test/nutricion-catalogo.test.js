import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cargarCatalogo, etiquetasReceta, VERSION_CATALOGO, GONDOLAS, UNIDADES_COMPRA } from '../server/nutricion/catalogo.js';

const leer = (n) => JSON.parse(fs.readFileSync(new URL(`../server/nutricion/${n}.json`, import.meta.url), 'utf8'));
const alimentos = leer('alimentos');
const recetas = leer('recetas');
const fotos = leer('fotos');

const GRUPOS = ['cereales', 'legumbres', 'verduras', 'frutas', 'lacteos', 'carnes', 'huevos', 'aceites', 'frutos_secos', 'azucares', 'bebidas'];
const MOMENTOS = ['desayuno', 'colacion_manana', 'almuerzo', 'merienda', 'cena', 'colacion_noche'];
const clon = (x) => JSON.parse(JSON.stringify(x));

test('cada alimento valida', () => {
  const ids = new Set();
  for (const a of alimentos) {
    assert.ok(!ids.has(a.id), `id repetido: ${a.id}`);
    ids.add(a.id);
    assert.ok(GRUPOS.includes(a.grupo), `${a.id}: grupo ${a.grupo}`);
    assert.ok(a.porcion.g > 0 && a.paso_g > 0, `${a.id}: porcion/paso`);
    assert.doesNotThrow(() => cargarCatalogo({ alimentos: [a], recetas: [], fotos }), `${a.id}: validador`);
    assert.ok([1, 2, 3].includes(a.costo), `${a.id}: costo`);
    if (a.fuente === 'usda') assert.ok(Number.isInteger(a.fdc_id), `${a.id}: fdc_id`);
    else assert.equal(a.fuente, 'rotulo', `${a.id}: fuente`);
  }
});

test('cada componente apunta a un alimento existente y respeta min_g <= g_base <= max_g', () => {
  const ids = new Set(alimentos.map(a => a.id));
  for (const r of recetas) {
    for (const c of r.componentes) {
      assert.ok(ids.has(c.alimento), `${r.id}: alimento ${c.alimento}`);
      assert.ok(c.min_g <= c.g_base && c.g_base <= c.max_g, `${r.id}/${c.alimento}: rango`);
    }
  }
});

test('cada momento tiene >= 4 recetas, >= 2 vegetarianas y >= 2 sin_tacc', () => {
  const { alimentos: mapa } = cargarCatalogo();
  for (const m of MOMENTOS) {
    const del = recetas.filter(r => r.momentos.includes(m) && !r.retirado);
    const tags = del.map(r => etiquetasReceta(r, mapa).tags);
    assert.ok(del.length >= 4, `${m}: ${del.length} recetas`);
    assert.ok(tags.filter(t => t.includes('vegetariano')).length >= 2, `${m}: vegetarianas`);
    assert.ok(tags.filter(t => t.includes('sin_tacc')).length >= 2, `${m}: sin_tacc`);
  }
});

test('cada foto referida existe en fotos.json', () => {
  for (const x of [...alimentos, ...recetas]) {
    if (x.foto) assert.ok(fotos[x.foto]?.archivo?.startsWith('File:'), `${x.id}: foto ${x.foto}`);
  }
});

test('hay entre 100 y 140 alimentos y entre 30 y 40 recetas', () => {
  assert.ok(alimentos.length >= 100 && alimentos.length <= 140, `alimentos: ${alimentos.length}`);
  assert.ok(recetas.length >= 30 && recetas.length <= 40, `recetas: ${recetas.length}`);
});

test('cargarCatalogo devuelve mapas y la version', () => {
  const c = cargarCatalogo();
  assert.equal(c.version, VERSION_CATALOGO);
  assert.equal(c.alimentos.size, alimentos.length);
  assert.equal(c.recetas.size, recetas.length);
  assert.equal(c.alimentos.get('arroz-blanco').grupo, 'cereales');
});

test('etiquetasReceta: tags en interseccion, alergenos y carnes en union, costo maximo', () => {
  const al = new Map([
    ['a', { id: 'a', tags: ['vegano', 'vegetariano', 'sin_tacc'], alergenos: [], carne: null, costo: 1 }],
    ['b', { id: 'b', tags: ['vegetariano', 'sin_tacc'], alergenos: ['leche'], carne: null, costo: 3 }],
    ['c', { id: 'c', tags: ['sin_tacc'], alergenos: ['huevo'], carne: 'pollo', costo: 2 }],
  ]);
  const e = etiquetasReceta({ componentes: [{ alimento: 'a' }, { alimento: 'b' }] }, al);
  assert.deepEqual(e.tags, ['vegetariano', 'sin_tacc']);
  assert.deepEqual(e.alergenos, ['leche']);
  assert.equal(e.costo, 3);
  assert.deepEqual(e.carnes, []);
  const f = etiquetasReceta({ componentes: [{ alimento: 'a' }, { alimento: 'b' }, { alimento: 'c' }] }, al);
  assert.deepEqual(f.tags, ['sin_tacc']);
  assert.deepEqual(f.alergenos.sort(), ['huevo', 'leche']);
  assert.deepEqual(f.carnes, ['pollo']);
});

test('un catalogo invalido lanza error', () => {
  const base = () => ({ alimentos: clon(alimentos), recetas: clon(recetas), fotos: clon(fotos) });
  const roto = base();
  roto.recetas[0].componentes[0].alimento = 'no-existe';
  assert.throws(() => cargarCatalogo(roto), /no-existe/);
  const repetido = base();
  repetido.alimentos[1].id = repetido.alimentos[0].id;
  assert.throws(() => cargarCatalogo(repetido), /repetido/);
  const kcal = base();
  kcal.alimentos[0].por100.kcal = 999;
  assert.throws(() => cargarCatalogo(kcal), /kcal/);
  const sinFoto = base();
  sinFoto.alimentos[0].foto = 'foto-inexistente';
  assert.throws(() => cargarCatalogo(sinFoto), /foto-inexistente/);
  const rango = base();
  rango.recetas[0].componentes[0].min_g = rango.recetas[0].componentes[0].g_base + 1;
  assert.throws(() => cargarCatalogo(rango), /rango/);
  const sinCompra = base();
  delete sinCompra.alimentos[0].compra;
  assert.throws(() => cargarCatalogo(sinCompra), /compra/);
  const gondola = base();
  gondola.alimentos[0].compra.gondola = 'feria';
  assert.throws(() => cargarCatalogo(gondola), /gondola/);
  const factor = base();
  factor.alimentos[0].compra.factor = 5;
  assert.throws(() => cargarCatalogo(factor), /factor/);
  const sinGUnidad = base();
  const huevo = sinGUnidad.alimentos.find(a => a.id === 'huevo');
  delete huevo.compra.g_unidad;
  assert.throws(() => cargarCatalogo(sinGUnidad), /g_unidad/);
  const despensa = base();
  const aceite = despensa.alimentos.find(a => a.id === 'aceite-oliva');
  aceite.compra.factor = 1;
  assert.throws(() => cargarCatalogo(despensa), /despensa/);
  const mlPorG = base();
  mlPorG.alimentos.find(a => a.id === 'leche-entera').compra.ml_por_g = 0;
  assert.throws(() => cargarCatalogo(mlPorG), /ml_por_g/);
});

test('cada alimento tiene compra válido', () => {
  for (const a of alimentos) {
    const c = a.compra;
    assert.ok(c, `${a.id}: falta compra`);
    assert.ok(GONDOLAS.includes(c.gondola), `${a.id}: gondola`);
    if (c.despensa) continue;
    assert.ok(c.factor >= 0.2 && c.factor <= 3, `${a.id}: factor`);
    assert.ok(UNIDADES_COMPRA.includes(c.unidad), `${a.id}: unidad`);
    assert.ok(c.paso > 0, `${a.id}: paso`);
    if (c.unidad === 'u') assert.ok(c.g_unidad > 0, `${a.id}: g_unidad`);
  }
});

test('una porción nunca necesita más de una unidad de compra', () => {
  for (const a of alimentos) {
    const c = a.compra;
    if (c.unidad === 'u') assert.ok(a.porcion.g * c.factor <= c.g_unidad, `${a.id}: ${a.porcion.g * c.factor} g > g_unidad ${c.g_unidad}`);
  }
});

test('valores de referencia de compra', () => {
  const por = (id) => alimentos.find(a => a.id === id).compra;
  const arroz = por('arroz-blanco');
  assert.equal(arroz.factor, 0.4);
  assert.equal(arroz.unidad, 'g');
  assert.equal(arroz.paso, 100);
  assert.equal(arroz.nombre, 'Arroz');
  assert.equal(por('huevo').unidad, 'u');
  assert.equal(por('huevo').g_unidad, 50);
  assert.equal(por('leche-entera').unidad, 'ml');
  assert.equal(por('aceite-oliva').despensa, true);
  assert.equal(por('mate-cocido').despensa, true);
});

test('los textos del catalogo no usan palabras prohibidas', () => {
  const texto = JSON.stringify([alimentos, recetas]).toLowerCase();
  assert.ok(!/\bdieta\b/.test(texto) && !/tratamiento/.test(texto));
});

test('la planilla de revision sale con BOM, separador ";" y las recetas al final', async () => {
  const { armarPlanilla } = await import('../scripts/planilla-nutricion.js');
  const csv = armarPlanilla();
  assert.equal(csv.charCodeAt(0), 0xFEFF);
  const lineas = csv.slice(1).split('\r\n');
  assert.equal(lineas[0], 'id;nombre;grupo;porcion;g;kcal;prot;carb;grasa;tags;alergenos;fdc_id;revisar;foto_commons;compra_gondola;compra_despensa;compra_factor;compra_unidad;compra_paso;compra_g_unidad;compra_ml_por_g;compra_nombre;compra_envase');
  assert.ok(lineas.some(l => l.startsWith('arroz-blanco;')));
  assert.ok(lineas.find(l => l.startsWith('arroz-blanco;')).endsWith(';almacen;;0,4;g;100;;;Arroz;paquete de 1 kg (1000)'));
  assert.equal(lineas.filter(l => l.startsWith('receta;') && l !== 'receta;id;nombre;momentos;ingredientes').length, recetas.length);
  assert.ok(lineas.includes('receta;id;nombre;momentos;ingredientes'));
});

test('coherencia de tags y alergenos en cada alimento', () => {
  for (const a of alimentos) {
    const t = new Set(a.tags); const al = new Set(a.alergenos);
    if (al.has('gluten')) assert.ok(!t.has('sin_tacc'), `${a.id}: gluten y sin_tacc`);
    if (al.has('leche')) assert.ok(!t.has('sin_lactosa') && !t.has('vegano'), `${a.id}: leche y sin_lactosa/vegano`);
    if (a.carne) assert.ok(!t.has('vegetariano') && !t.has('vegano'), `${a.id}: carne y vegetariano`);
    if (t.has('vegano')) assert.ok(t.has('vegetariano') && t.has('sin_lactosa'), `${a.id}: vegano incompleto`);
    if (t.has('vegetariano') && !t.has('vegano') && a.id !== 'miel') assert.ok(al.has('leche') || al.has('huevo'), `${a.id}: vegetariano sin leche/huevo`);
  }
});

test('el validador rechaza incoherencias de tags y alergenos', () => {
  const malo = clon(alimentos);
  malo.find(a => a.id === 'pan-frances').tags.push('sin_tacc');
  assert.throws(() => cargarCatalogo({ alimentos: malo, recetas: [], fotos }), /gluten/);
});

test('complemento: booleano si está, y hay complementos para cada restricción', () => {
  const malo = clon(alimentos);
  malo.find(a => a.id === 'huevo').complemento = 'si';
  assert.throws(() => cargarCatalogo({ alimentos: malo, recetas: [], fotos }), /complemento/);
  const comp = alimentos.filter(a => a.complemento === true);
  for (const t of ['vegano', 'vegetariano', 'sin_tacc', 'sin_lactosa']) {
    const con = comp.filter(a => a.tags.includes(t));
    assert.ok(con.length >= 3, `${t}: ${con.length} complementos`);
    assert.ok(con.some(a => a.por100.prot * 4 / a.por100.kcal >= 0.3), `${t}: sin complemento proteico`);
  }
});

test('con envase, el paso de compra divide al envase (no se ofrece medio pote de más)', () => {
  const conEnvase = alimentos.filter(a => a.compra?.envase);
  assert.ok(conEnvase.length > 0);
  for (const a of conEnvase) {
    const { paso, envase } = a.compra;
    assert.equal(envase.g % paso, 0, `${a.id}: envase ${envase.g} no es múltiplo del paso ${paso}`);
  }
});
