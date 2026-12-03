import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { cambiosLocales, aplicarDocumento, registrarAlias, fusionarPersona } from '../server/sync/documentos.js';
import { sincronizar } from '../server/sync/motor.js';
import { crearRemotoEnMemoria } from './helpers-remoto.js';

// Los cortes se toman con el reloj de la base (el mismo que escribe `actualizado`), no con el de JS.
// (las marcas son monótonas: varios hijos insertados en el mismo instante adelantan al padre unos milisegundos, así que
// el corte es el mayor entre el reloj y todas las marcas existentes)
const corteDb = (db) => db.prepare(`SELECT MAX(strftime('%Y-%m-%dT%H:%M:%fZ','now'), COALESCE((SELECT MAX(a) FROM (
  SELECT MAX(actualizado) a FROM personas UNION ALL SELECT MAX(actualizado) FROM rutinas UNION ALL SELECT MAX(actualizado) FROM sesiones
  UNION ALL SELECT MAX(actualizado) FROM medidas UNION ALL SELECT MAX(actualizado) FROM perfil UNION ALL SELECT MAX(actualizado) FROM favoritos
  UNION ALL SELECT MAX(actualizado) FROM carreras UNION ALL SELECT MAX(actualizado) FROM mis_clases_categorias
  UNION ALL SELECT MAX(actualizado) FROM mis_clases UNION ALL SELECT MAX(actualizado) FROM nutricion_alimentos_propios
  UNION ALL SELECT MAX(actualizado) FROM nutricion_registro)), '')) t`).get().t;
const esperar = (ms = 5) => { const t = Date.now() + ms; while (Date.now() < t); };

function base() {
  const db = openDb(':memory:');
  db.exec("INSERT INTO ejercicios (id, nombre) VALUES ('A', 'A'), ('B', 'B')");
  return db;
}
const uidPersona = (db, nombre) => db.prepare('SELECT uid FROM personas WHERE nombre = ?').get(nombre).uid;
const filas = (db, sql, ...p) => db.prepare(sql).all(...p).map(f => ({ ...f }));

function conDatos() {
  const db = base();
  db.exec("INSERT INTO personas (nombre, color, creada) VALUES ('Ana', '#fff', 'x')");
  const pid = db.prepare("SELECT id FROM personas WHERE nombre = 'Ana'").get().id;
  db.exec(`
    INSERT INTO rutinas (id, nombre, dias, descripcion, persona_id) VALUES (10, 'R1', '[1,3]', 'desc', ${pid});
    INSERT INTO rutina_dias (id, rutina_id, nombre, orden) VALUES (100, 10, 'D1', 0), (101, 10, 'D2', 1);
    INSERT INTO rutina_ejercicios (dia_id, ejercicio_id, orden, series, reps, descanso_seg, nota) VALUES (100, 'A', 0, 4, '8', 60, 'n'), (101, 'B', 0, 3, '10', 90, NULL);
    INSERT INTO sesiones (id, rutina_id, fecha, duracion, nota, dia_id, estado, titulo, fin, persona_id, grupo)
      VALUES (20, 10, '2026-01-01T10:00:00.000Z', 3600, 'ok', 101, 'finalizada', 'T', '2026-01-01T11:00:00.000Z', ${pid}, 'g1');
    INSERT INTO sesion_ejercicios (sesion_id, ejercicio_id, orden, series_plan, reps_plan, descanso_seg) VALUES (20, 'B', 0, 2, '10', 90);
    INSERT INTO series_hechas (sesion_id, ejercicio_id, n, peso_kg, reps, rpe, hecha) VALUES (20, 'B', 1, 50, 10, 8, 1), (20, 'B', 2, 55, 8, 9, 0);
    INSERT INTO sesiones (id, fecha, estado, persona_id) VALUES (21, '2026-01-02T10:00:00.000Z', 'en_curso', ${pid});
    INSERT INTO medidas (persona_id, fecha, peso_kg, grasa_pct) VALUES (${pid}, '2026-01-01', 60, 20);
    INSERT INTO perfil (persona_id, altura, edad, sexo, actividad, objetivo, fecha_nacimiento) VALUES (${pid}, 165, 30, 'f', 'media', 'masa', '1996-01-01');
    INSERT INTO favoritos (persona_id, ejercicio_id) VALUES (${pid}, 'A');
    INSERT INTO carreras (id, persona_id, inicio, fin, duracion_s, distancia_m, modo, objetivo, plan_id, plan_dia, nota, parciales, recorrido, mejor_5k_s, mejor_10k_s)
      VALUES (30, ${pid}, '2026-01-03T07:00:00.000Z', '2026-01-03T07:30:00.000Z', 1700, 5200.5, 'objetivo', '{"tipo":"distancia","valor":5000}', 'empezar', 4, 'linda',
        '[{"km":1,"segundos":330}]', '[{"lat":-34.6,"lon":-58.4,"t":0},{"lat":-34.61,"lon":-58.41,"t":1700000}]', 1650, NULL);
    INSERT INTO carrera_puntos (carrera_id, orden, t, lat, lon, precision, pausa) VALUES
      (30, 0, 1767423600000, -34.6, -58.4, 5, 0), (30, 1, 1767423602000, -34.605, -58.405, 6, 0), (30, 2, 1767425300000, -34.61, -58.41, 4, 0);
  `);
  return db;
}
// Aplica todos los documentos de `origen` en `destino` en un orden fijo (personas primero).
function copiar(origen, destino) {
  const orden = ['persona', 'rutina', 'sesion', 'carrera', 'medida', 'perfil', 'favorito'];
  const docs = cambiosLocales(origen, null).sort((a, b) => orden.indexOf(a.tipo) - orden.indexOf(b.tipo));
  return docs.map(d => aplicarDocumento(destino, d));
}
const ANA = "(SELECT id FROM personas WHERE nombre = 'Ana')";
const snapshot = (db) => ({
  personas: filas(db, "SELECT uid, nombre, color, avatar, creada, actualizado FROM personas WHERE nombre = 'Ana'"),
  rutinas: filas(db, 'SELECT r.uid, r.nombre, r.dias, r.descripcion, r.actualizado, p.uid p FROM rutinas r JOIN personas p ON p.id = r.persona_id'),
  dias: filas(db, 'SELECT d.nombre, d.orden, e.ejercicio_id, e.orden eo, e.series, e.reps, e.descanso_seg, e.nota FROM rutina_dias d LEFT JOIN rutina_ejercicios e ON e.dia_id = d.id ORDER BY d.orden, e.orden'),
  sesiones: filas(db, "SELECT s.uid, s.fecha, s.duracion, s.nota, s.estado, s.titulo, s.fin, s.grupo, s.actualizado, p.uid p, r.uid r, d.nombre dia FROM sesiones s JOIN personas p ON p.id = s.persona_id LEFT JOIN rutinas r ON r.id = s.rutina_id LEFT JOIN rutina_dias d ON d.id = s.dia_id WHERE s.estado = 'finalizada'"),
  sesion_ej: filas(db, 'SELECT ejercicio_id, orden, series_plan, reps_plan, descanso_seg FROM sesion_ejercicios ORDER BY orden'),
  series: filas(db, 'SELECT ejercicio_id, n, peso_kg, reps, rpe, hecha FROM series_hechas ORDER BY ejercicio_id, n'),
  medidas: filas(db, 'SELECT fecha, peso_kg, grasa_pct, actualizado FROM medidas'),
  perfil: filas(db, `SELECT altura, edad, sexo, actividad, objetivo, fecha_nacimiento, actualizado FROM perfil WHERE persona_id = ${ANA}`),
  favoritos: filas(db, `SELECT ejercicio_id, actualizado FROM favoritos WHERE persona_id = ${ANA}`),
  carreras: filas(db, `SELECT c.uid, c.inicio, c.fin, c.duracion_s, c.distancia_m, c.modo, c.objetivo, c.plan_id, c.plan_dia, c.nota, c.parciales, c.recorrido,
    c.mejor_5k_s, c.mejor_10k_s, c.actualizado, p.uid p FROM carreras c JOIN personas p ON p.id = c.persona_id ORDER BY c.uid`),
});

test('cambiosLocales lista cada tipo de documento y excluye sesiones en curso', () => {
  const db = conDatos();
  const docs = cambiosLocales(db, null);
  const tipos = docs.map(d => d.tipo).sort();
  assert.deepEqual(tipos, ['carrera', 'favorito', 'medida', 'perfil', 'persona', 'persona', 'rutina', 'sesion']);
  assert.ok(docs.every(d => d.borrado === false && d.datos && d.clave && d.actualizado));
  const ana = uidPersona(db, 'Ana');
  assert.ok(docs.some(d => d.tipo === 'medida' && d.clave === `${ana}|2026-01-01`));
  assert.ok(docs.some(d => d.tipo === 'favorito' && d.clave === `${ana}|A`));
  assert.ok(docs.some(d => d.tipo === 'perfil' && d.clave === ana));
});

test('cambiosLocales filtra por fecha y lista borrados', () => {
  const db = conDatos();
  const corte = corteDb(db);
  esperar(10);
  assert.deepEqual(cambiosLocales(db, corte), []);
  const uidSesion = db.prepare('SELECT uid FROM sesiones WHERE id = 20').get().uid;
  db.exec('DELETE FROM sesiones WHERE id = 20');
  db.exec('UPDATE medidas SET peso_kg = 61');
  const nuevos = cambiosLocales(db, corte);
  const bor = nuevos.find(d => d.tipo === 'sesion');
  assert.equal(bor.clave, uidSesion);
  assert.equal(bor.borrado, true);
  assert.equal(bor.datos, null);
  assert.ok(bor.actualizado > corte);
  assert.ok(nuevos.some(d => d.tipo === 'medida' && !d.borrado));
});

test('ida y vuelta de todos los tipos: la base destino queda igual', () => {
  const a = conDatos();
  const b = base();
  const res = copiar(a, b);
  assert.ok(res.every(r => r === 'aplicado' || r === 'ignorado'), res.join());
  assert.deepEqual(snapshot(b), snapshot(a));
  assert.equal(filas(b, "SELECT 1 FROM sesiones WHERE estado = 'en_curso'").length, 0);
});

test('un documento no más nuevo que el local se ignora', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  for (const d of cambiosLocales(a, null)) assert.equal(aplicarDocumento(b, d), 'ignorado');
  const viejo = cambiosLocales(a, null).find(d => d.tipo === 'rutina');
  esperar(); b.exec("UPDATE rutinas SET nombre = 'Local'");
  const localAct = b.prepare('SELECT actualizado FROM rutinas').get().actualizado;
  assert.equal(aplicarDocumento(b, { ...viejo, datos: { ...viejo.datos, nombre: 'Remoto' } }), 'ignorado');
  assert.equal(b.prepare('SELECT nombre FROM rutinas').get().nombre, 'Local');
  assert.equal(b.prepare('SELECT actualizado FROM rutinas').get().actualizado, localAct);
});

test('un documento más nuevo reemplaza al local', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  esperar(); a.exec("UPDATE rutinas SET nombre = 'Nueva'");
  const doc = cambiosLocales(a, null).find(d => d.tipo === 'rutina');
  assert.equal(aplicarDocumento(b, doc), 'aplicado');
  assert.equal(b.prepare('SELECT nombre FROM rutinas').get().nombre, 'Nueva');
  assert.equal(b.prepare('SELECT actualizado FROM rutinas').get().actualizado, doc.actualizado);
});

test('una rutina remota con 3 días reemplaza a la local de 2', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  esperar();
  a.exec("INSERT INTO rutina_dias (rutina_id, nombre, orden) VALUES (10, 'D3', 2)");
  a.exec("INSERT INTO rutina_ejercicios (dia_id, ejercicio_id, orden) VALUES ((SELECT id FROM rutina_dias WHERE nombre = 'D3'), 'A', 0)");
  const doc = cambiosLocales(a, null).find(d => d.tipo === 'rutina');
  assert.equal(aplicarDocumento(b, doc), 'aplicado');
  assert.deepEqual(filas(b, 'SELECT nombre FROM rutina_dias ORDER BY orden').map(d => d.nombre), ['D1', 'D2', 'D3']);
  assert.equal(filas(b, 'SELECT * FROM rutina_ejercicios').length, 3);
  assert.equal(b.prepare('SELECT actualizado FROM rutinas').get().actualizado, doc.actualizado);
  esperar();
  a.exec('DELETE FROM rutina_dias WHERE orden > 0');
  const doc2 = cambiosLocales(a, null).find(d => d.tipo === 'rutina');
  assert.equal(aplicarDocumento(b, doc2), 'aplicado');
  assert.deepEqual(filas(b, 'SELECT nombre FROM rutina_dias').map(d => d.nombre), ['D1']);
  assert.equal(filas(b, 'SELECT * FROM rutina_ejercicios').length, 1);
});

test('un borrado remoto elimina el documento local sin dejar lápida que se re-suba', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  const corte = corteDb(a);
  esperar(10);
  a.exec('DELETE FROM sesiones WHERE id = 20');
  const doc = cambiosLocales(a, corte).find(d => d.tipo === 'sesion');
  assert.equal(doc.borrado, true);
  assert.equal(aplicarDocumento(b, doc), 'aplicado');
  assert.equal(filas(b, "SELECT 1 FROM sesiones WHERE estado = 'finalizada'").length, 0);
  assert.equal(filas(b, 'SELECT 1 FROM series_hechas').length, 0);
  assert.deepEqual(cambiosLocales(b, corte), []);
  assert.equal(aplicarDocumento(b, doc), 'ignorado');
});

test('un borrado más viejo que una edición local se ignora', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  const corte = corteDb(a);
  esperar(10);
  a.exec('DELETE FROM rutinas WHERE id = 10');
  const borrado = cambiosLocales(a, corte).find(d => d.tipo === 'rutina');
  esperar(10);
  b.exec("UPDATE rutinas SET nombre = 'Editada'");
  assert.equal(aplicarDocumento(b, borrado), 'ignorado');
  assert.equal(b.prepare('SELECT nombre FROM rutinas').get().nombre, 'Editada');
});

test('borrar una persona remota se lleva sus rutinas y sesiones y no deja lápidas por subir', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  const corte = corteDb(a);
  esperar(10);
  a.exec("DELETE FROM personas WHERE nombre = 'Ana'");
  const doc = cambiosLocales(a, corte).find(d => d.tipo === 'persona');
  assert.equal(aplicarDocumento(b, doc), 'aplicado');
  assert.equal(filas(b, "SELECT 1 FROM personas WHERE nombre = 'Ana'").length, 0);
  assert.equal(filas(b, 'SELECT 1 FROM rutinas').length, 0);
  assert.equal(filas(b, 'SELECT 1 FROM medidas').length, 0);
  assert.deepEqual(cambiosLocales(b, corte), []);
});

test('un borrado local más nuevo impide que reviva un documento remoto viejo', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  const doc = cambiosLocales(a, null).find(d => d.tipo === 'sesion');
  esperar(10);
  b.prepare('DELETE FROM sesiones WHERE uid = ?').run(doc.clave);
  assert.equal(aplicarDocumento(b, doc), 'ignorado');
  assert.equal(filas(b, 'SELECT 1 FROM sesiones WHERE uid = ?', doc.clave).length, 0);
});

test('un documento que depende de una persona ausente queda en espera', () => {
  const a = conDatos();
  const b = base();
  for (const tipo of ['rutina', 'sesion', 'carrera', 'medida', 'perfil', 'favorito'])
    assert.equal(aplicarDocumento(b, cambiosLocales(a, null).find(d => d.tipo === tipo)), 'en_espera', tipo);
  assert.equal(filas(b, 'SELECT 1 FROM sesiones').length, 0);
});

test('un ejercicio desconocido se omite sin romper la aplicación', () => {
  const a = conDatos();
  a.exec("INSERT INTO ejercicios (id, nombre) VALUES ('Z', 'Z')");
  a.exec("INSERT INTO sesion_ejercicios (sesion_id, ejercicio_id, orden) VALUES (20, 'Z', 1)");
  a.exec("INSERT INTO series_hechas (sesion_id, ejercicio_id, n, peso_kg, reps) VALUES (20, 'Z', 1, 10, 10)");
  a.exec("INSERT INTO rutina_ejercicios (dia_id, ejercicio_id, orden) VALUES (100, 'Z', 1)");
  a.exec(`INSERT INTO favoritos (persona_id, ejercicio_id) SELECT id, 'Z' FROM personas WHERE nombre = 'Ana'`);
  const b = base();
  const res = copiar(a, b);
  assert.ok(res.every(r => r !== 'en_espera'));
  assert.equal(filas(b, "SELECT 1 FROM sesion_ejercicios WHERE ejercicio_id = 'Z'").length, 0);
  assert.equal(filas(b, "SELECT 1 FROM series_hechas WHERE ejercicio_id = 'Z'").length, 0);
  assert.equal(filas(b, "SELECT 1 FROM rutina_ejercicios WHERE ejercicio_id = 'Z'").length, 0);
  assert.equal(filas(b, "SELECT 1 FROM favoritos WHERE ejercicio_id = 'Z'").length, 0);
  assert.equal(filas(b, 'SELECT 1 FROM series_hechas').length, 2);
});

test('aplicar documentos no genera cambios nuevos para subir', () => {
  const a = conDatos();
  const b = base();
  const antes = new Date().toISOString();
  esperar(10);
  copiar(a, b);
  const recibidos = cambiosLocales(a, null);
  for (const d of cambiosLocales(b, antes).filter(x => x.tipo !== 'persona' || x.datos.nombre === 'Ana')) {
    const origen = recibidos.find(x => x.tipo === d.tipo && x.clave === d.clave);
    assert.equal(d.actualizado, origen.actualizado, `${d.tipo} ${d.clave}`);
  }
  // reaplicar lo mismo más tarde no cambia nada
  esperar(10);
  const despues = new Date().toISOString();
  esperar(10);
  copiar(a, b);
  assert.deepEqual(cambiosLocales(b, despues), []);
});

test('medida y perfil se actualizan en su lugar', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  esperar();
  a.exec('UPDATE medidas SET peso_kg = 99');
  a.exec('UPDATE perfil SET altura = 190');
  for (const d of cambiosLocales(a, null).filter(d => d.tipo === 'medida' || d.tipo === 'perfil'))
    assert.equal(aplicarDocumento(b, d), 'aplicado');
  assert.equal(b.prepare('SELECT peso_kg FROM medidas').get().peso_kg, 99);
  assert.equal(b.prepare(`SELECT altura FROM perfil WHERE persona_id = ${ANA}`).get().altura, 190);
  assert.deepEqual(snapshot(b).medidas, snapshot(a).medidas);
  assert.deepEqual(snapshot(b).perfil, snapshot(a).perfil);
});

test('los hijos de una sesión aplicada no vuelven a marcar la sesión', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  const sa = a.prepare('SELECT actualizado FROM sesiones WHERE id = 20').get().actualizado;
  const sb = b.prepare("SELECT actualizado FROM sesiones WHERE estado = 'finalizada'").get().actualizado;
  assert.equal(sb, sa);
});

test('una sesión cuya rutina todavía no llegó queda en espera; si la borré yo, se aplica sin rutina', () => {
  const a = conDatos();
  const b = base();
  const orden = ['persona', 'rutina', 'sesion'];
  const docs = cambiosLocales(a, null).sort((x, y) => orden.indexOf(x.tipo) - orden.indexOf(y.tipo));
  const sesion = docs.find(d => d.tipo === 'sesion');
  const rutina = docs.find(d => d.tipo === 'rutina');
  aplicarDocumento(b, docs.find(d => d.tipo === 'persona' && d.datos.nombre === 'Ana'));
  assert.equal(aplicarDocumento(b, sesion), 'en_espera');
  assert.equal(aplicarDocumento(b, rutina), 'aplicado');
  b.prepare('DELETE FROM rutinas WHERE uid = ?').run(rutina.clave); // lápida local
  esperar(10);
  const nueva = { ...sesion, actualizado: new Date().toISOString() };
  assert.equal(aplicarDocumento(b, nueva), 'degradado');
  assert.equal(b.prepare('SELECT rutina_id FROM sesiones WHERE uid = ?').get(sesion.clave).rutina_id, null);
  // Quedó distinta del documento: se estampa más nueva para que se suba y todos converjan.
  assert.ok(b.prepare('SELECT actualizado FROM sesiones WHERE uid = ?').get(sesion.clave).actualizado > nueva.actualizado);
});

test('un día fuera de rango deja la sesión sin día pero la aplica', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  esperar(10);
  const s = cambiosLocales(a, null).find(d => d.tipo === 'sesion');
  const doc = { ...s, actualizado: new Date().toISOString(), datos: { ...s.datos, dia_posicion: 9 } };
  assert.equal(aplicarDocumento(b, doc), 'degradado');
  assert.equal(b.prepare('SELECT dia_id FROM sesiones WHERE uid = ?').get(s.clave).dia_id, null);
  assert.ok(b.prepare('SELECT actualizado FROM sesiones WHERE uid = ?').get(s.clave).actualizado > doc.actualizado);
});

test('un borrado remoto de persona no pisa ediciones locales más nuevas', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  const corte = corteDb(a);
  esperar(10);
  a.exec("DELETE FROM personas WHERE nombre = 'Ana'");
  const borrado = cambiosLocales(a, corte).find(d => d.tipo === 'persona');
  esperar(10);
  b.exec("UPDATE rutinas SET nombre = 'Sobrevive'");
  assert.equal(aplicarDocumento(b, borrado), 'ignorado');
  assert.equal(b.prepare('SELECT nombre FROM rutinas').get().nombre, 'Sobrevive');
  const p = cambiosLocales(b, corte).find(d => d.tipo === 'persona' && d.datos.nombre === 'Ana');
  assert.ok(p && !p.borrado && p.actualizado > borrado.actualizado);
});

test('aplicarDocumento funciona dentro de una transacción externa', () => {
  const a = conDatos();
  const b = base();
  b.exec('BEGIN');
  const orden = ['persona', 'rutina', 'sesion', 'medida', 'perfil', 'favorito'];
  for (const d of cambiosLocales(a, null).sort((x, y) => orden.indexOf(x.tipo) - orden.indexOf(y.tipo)))
    aplicarDocumento(b, d);
  assert.equal(b.isTransaction, true);
  // un fallo dentro revierte solo ese documento
  const malo = cambiosLocales(a, null).find(d => d.tipo === 'medida');
  assert.throws(() => aplicarDocumento(b, { ...malo, actualizado: '9999', datos: { ...malo.datos, fecha: null } }));
  assert.equal(b.isTransaction, true);
  b.exec('COMMIT');
  assert.equal(filas(b, 'SELECT 1 FROM rutinas').length, 1);
  assert.equal(aplicarDocumento(b, cambiosLocales(a, null).find(d => d.tipo === 'rutina')), 'ignorado');
  assert.equal(b.isTransaction, false);
});

test('con la persona borrada localmente: lo anterior al borrado se ignora y lo posterior la recupera (gana el más nuevo)', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  b.exec("DELETE FROM personas WHERE nombre = 'Ana'");
  for (const tipo of ['rutina', 'sesion', 'carrera', 'medida', 'perfil', 'favorito']) {
    const d =cambiosLocales(a, null).find(x => x.tipo === tipo);
    assert.equal(aplicarDocumento(b, { ...d, actualizado: '0000' }), 'ignorado', tipo);
    assert.equal(aplicarDocumento(b, { ...d, actualizado: '9999' }), 'aplicado', tipo);
  }
  assert.deepEqual(filas(b, 'SELECT nombre FROM personas WHERE uid = ?', d0uid(a)), [{ nombre: 'Persona recuperada' }]);
});
const d0uid = (db) => cambiosLocales(db, null).find(x => x.tipo === 'persona' && x.datos.nombre === 'Ana').clave;

test('los días de una rutina se escriben con orden normalizado', () => {
  const a = conDatos();
  const b = base();
  const orden = ['persona', 'rutina'];
  const docs = cambiosLocales(a, null).sort((x, y) => orden.indexOf(x.tipo) - orden.indexOf(y.tipo));
  for (const d of docs) {
    if (d.tipo === 'rutina') d.datos.dias.forEach(x => { x.orden = 0; });
    if (d.tipo === 'persona' || d.tipo === 'rutina') aplicarDocumento(b, d);
  }
  assert.deepEqual(filas(b, 'SELECT nombre, orden FROM rutina_dias ORDER BY orden').map(x => [x.nombre, x.orden]), [['D1', 0], ['D2', 1]]);
});

// ---------- borrado de personas ----------

test('borrar una persona local deja lápida de ella y de todo lo suyo con la misma fecha, y la anota como muerta', () => {
  const db = conDatos();
  const corte = corteDb(db);
  esperar(10);
  const ana = uidPersona(db, 'Ana');
  db.exec("DELETE FROM personas WHERE nombre = 'Ana'");
  const borrados = cambiosLocales(db, corte).filter(d => d.borrado);
  assert.deepEqual(borrados.map(d => d.tipo).sort(), ['carrera', 'favorito', 'medida', 'perfil', 'persona', 'rutina', 'sesion', 'sesion']);
  assert.equal(new Set(borrados.map(d => d.actualizado)).size, 1);
  assert.equal(filas(db, 'SELECT fecha FROM sync_muertas WHERE persona = ?', ana)[0].fecha, borrados[0].actualizado);
});

test('un borrado remoto de una persona que nunca estuvo acá la anota como muerta: sus hijos viejos se ignoran y los nuevos la recuperan', () => {
  const a = conDatos();
  const b = base();
  const docs = cambiosLocales(a, null);
  const persona = docs.find(d => d.tipo === 'persona' && d.datos.nombre === 'Ana');
  const rutina = docs.find(d => d.tipo === 'rutina');
  const T = '2026-06-01T00:00:00.000Z';
  assert.equal(aplicarDocumento(b, { tipo: 'persona', clave: persona.clave, actualizado: T, borrado: true, datos: null }), 'ignorado');
  assert.equal(aplicarDocumento(b, { ...rutina, actualizado: '2026-05-01T00:00:00.000Z' }), 'aplicado');
  assert.equal(aplicarDocumento(b, { ...rutina, actualizado: T }), 'aplicado');
  // Muerta por el borrado: queda lápida con su marca (lo que dependa de ella no espera).
  assert.deepEqual(filas(b, "SELECT fecha FROM sync_borrados WHERE tipo = 'rutina'"), [{ fecha: T }]);
  // La persona viva más nueva la revive y limpia el registro; una más vieja o igual al borrado no.
  assert.equal(aplicarDocumento(b, { ...persona, actualizado: T }), 'ignorado');
  assert.equal(aplicarDocumento(b, { ...persona, actualizado: '2026-06-02T00:00:00.000Z' }), 'degradado');
  // Revivió sobre un borrado que el documento no declaraba: queda re-estampada (para subirla con `muerta_desde`).
  assert.deepEqual(filas(b, 'SELECT fecha, viva FROM sync_muertas'), [{ fecha: T, viva: 1 }]);
  assert.equal(cambiosLocales(b, null).find(d => d.tipo === 'persona' && d.clave === persona.clave).datos.muerta_desde, T);
  assert.equal(aplicarDocumento(b, { ...rutina, actualizado: '2026-07-01T00:00:00.000Z' }), 'aplicado');
  // Sin que la persona viva en ningún equipo, un hijo posterior al borrado la recrea ("gana el más nuevo") con el mismo uid.
  const c = base();
  aplicarDocumento(c, { tipo: 'persona', clave: persona.clave, actualizado: T, borrado: true, datos: null });
  assert.equal(aplicarDocumento(c, { ...rutina, actualizado: '2026-07-01T00:00:00.000Z' }), 'aplicado');
  assert.deepEqual(filas(c, 'SELECT nombre, creada, actualizado FROM personas WHERE uid = ?', persona.clave), [{ nombre: 'Persona recuperada', creada: T, actualizado: '2026-07-01T00:00:00.000Z' }]);
  assert.deepEqual(filas(c, 'SELECT fecha, viva FROM sync_muertas'), [{ fecha: T, viva: 1 }]);
});

test('un borrado remoto con hijos locales más nuevos revive la persona y mata lo anterior (con lápida de la fecha del borrado en las claves de la persona)', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  const ana = uidPersona(b, 'Ana');
  esperar(10);
  const T = corteDb(b);
  esperar(10);
  b.exec("UPDATE rutinas SET nombre = 'nueva' WHERE nombre = 'R1'"); // posterior al borrado
  b.exec("UPDATE medidas SET peso_kg = 99"); // otra, también posterior
  // Una sesión y un favorito anteriores al borrado: mueren.
  b.exec("UPDATE sesiones SET actualizado = '2000-01-01T00:00:00.000Z'; UPDATE favoritos SET actualizado = '2000-01-01T00:00:00.000Z'; UPDATE perfil SET actualizado = '2000-01-01T00:00:00.000Z'");
  assert.equal(aplicarDocumento(b, { tipo: 'persona', clave: ana, actualizado: T, borrado: true, datos: null }), 'ignorado');
  const vivo = filas(b, 'SELECT actualizado FROM personas WHERE uid = ?', ana)[0];
  assert.ok(vivo.actualizado > T, 'la persona se re-estampa con el reloj de la base');
  assert.equal(filas(b, 'SELECT 1 FROM rutinas').length, 1);
  assert.equal(filas(b, 'SELECT 1 FROM medidas').length, 1);
  assert.equal(filas(b, "SELECT 1 FROM sesiones WHERE estado = 'finalizada'").length, 0);
  assert.equal(filas(b, 'SELECT 1 FROM favoritos').length, 0);
  assert.equal(filas(b, 'SELECT 1 FROM perfil').length, 0);
  const lapidas = filas(b, 'SELECT tipo, fecha FROM sync_borrados').filter(l => l.tipo !== 'persona');
  // Las claves que llevan a la persona (favorito, perfil, medida) quedan con lápida de la fecha del borrado; las sesiones y
  // rutinas, que se identifican por su uid, se quitan sin lápida (una versión más nueva, pasada a otra persona, sigue viva).
  assert.ok(lapidas.length >= 2 && lapidas.every(l => l.fecha === T && l.tipo !== 'sesion' && l.tipo !== 'rutina'), JSON.stringify(lapidas));
  assert.deepEqual(filas(b, 'SELECT fecha, viva FROM sync_muertas'), [{ fecha: T, viva: 1 }]);
  // Y lo declara en su documento, para que los demás maten lo anterior aunque no hayan visto el borrado.
  assert.equal(cambiosLocales(b, null).find(d => d.tipo === 'persona' && d.clave === ana).datos.muerta_desde, T);
});

test('borrar una persona remota deja la persona muerta con la fecha del borrado y ninguna lápida por subir', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  const ana = uidPersona(a, 'Ana');
  esperar(10);
  const corte = corteDb(b);
  esperar(10);
  const T = corteDb(b);
  assert.equal(aplicarDocumento(b, { tipo: 'persona', clave: ana, actualizado: T, borrado: true, datos: null }), 'aplicado');
  assert.deepEqual(cambiosLocales(b, corte).filter(d => d.borrado), []);
  assert.equal(filas(b, 'SELECT fecha FROM sync_muertas WHERE persona = ?', ana)[0].fecha, T);
});

// ---------- marcas monótonas ----------

test('una edición local sobre una marca futura la supera por un milisegundo (también cruzando el segundo)', () => {
  const db = conDatos();
  db.exec("UPDATE rutinas SET actualizado = '2099-01-01T00:00:59.999Z'");
  db.exec("UPDATE rutinas SET nombre = 'otra'");
  assert.equal(filas(db, 'SELECT actualizado FROM rutinas')[0].actualizado, '2099-01-01T00:01:00.000Z');
  db.exec("UPDATE personas SET actualizado = '2099-05-05T10:00:00.500Z' WHERE nombre = 'Ana'");
  db.exec("UPDATE personas SET color = '#123' WHERE nombre = 'Ana'");
  assert.equal(filas(db, "SELECT actualizado FROM personas WHERE nombre = 'Ana'")[0].actualizado, '2099-05-05T10:00:00.501Z');
  db.exec("UPDATE medidas SET actualizado = '2099-01-01T00:00:00.000Z'");
  db.exec('UPDATE medidas SET peso_kg = 99');
  assert.equal(filas(db, 'SELECT actualizado FROM medidas')[0].actualizado, '2099-01-01T00:00:00.001Z');
  // Un cambio en un hijo también supera la marca futura del padre.
  db.exec("UPDATE rutinas SET actualizado = '2099-02-02T00:00:00.000Z'");
  db.exec("UPDATE rutina_dias SET nombre = 'nuevo' WHERE id = 100");
  assert.equal(filas(db, 'SELECT actualizado FROM rutinas')[0].actualizado, '2099-02-02T00:00:00.001Z');
  // Con una marca pasada manda el reloj.
  db.exec("UPDATE rutinas SET actualizado = '2000-01-01T00:00:00.000Z'");
  db.exec("UPDATE rutinas SET nombre = 'x'");
  assert.ok(filas(db, 'SELECT actualizado FROM rutinas')[0].actualizado > '2020');
});

// ---------- carreras ----------

const docCarrera = (db) => cambiosLocales(db, null).find(d => d.tipo === 'carrera');
const puntos = (db) => db.prepare('SELECT COUNT(*) n FROM carrera_puntos').get().n;

test('cambiosLocales lista la carrera con resumen y recorrido, sin los puntos', () => {
  const db = conDatos();
  const d = docCarrera(db);
  assert.equal(d.clave, db.prepare('SELECT uid FROM carreras WHERE id = 30').get().uid);
  assert.equal(d.borrado, false);
  assert.deepEqual(Object.keys(d.datos), ['persona', 'inicio', 'fin', 'duracion_s', 'distancia_m', 'modo', 'objetivo', 'plan_id',
    'plan_dia', 'nota', 'parciales', 'recorrido', 'mejor_5k_s', 'mejor_10k_s']);
  assert.equal(d.datos.persona, uidPersona(db, 'Ana'));
  assert.ok(Array.isArray(d.datos.recorrido));
  assert.equal(d.datos.recorrido.length, 2);
  assert.deepEqual(d.datos.parciales, [{ km: 1, segundos: 330 }]);
  assert.deepEqual(d.datos.objetivo, { tipo: 'distancia', valor: 5000 });
  assert.ok(!('puntos' in d.datos));
  assert.ok(!JSON.stringify(d).includes('-34.605'), 'los puntos completos no viajan');
});

test('ida y vuelta de una carrera: mismo resumen en destino y sin carrera_puntos', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  assert.equal(snapshot(b).carreras.length, 1);
  assert.deepEqual(snapshot(b).carreras, snapshot(a).carreras);
  assert.equal(puntos(b), 0);
  assert.equal(puntos(a), 3);
  assert.deepEqual(docCarrera(b), docCarrera(a));
  // Una edición remota llega a quien la registró: pisa el resumen y conserva sus puntos completos.
  esperar();
  b.exec("UPDATE carreras SET nota = 'editada en B'");
  const editada = docCarrera(b);
  assert.equal(aplicarDocumento(a, editada), 'aplicado');
  assert.equal(a.prepare('SELECT nota FROM carreras').get().nota, 'editada en B');
  assert.equal(a.prepare('SELECT actualizado FROM carreras').get().actualizado, editada.actualizado);
  assert.equal(puntos(a), 3);
});

test('aplicar una carrera no genera cambios para subir', () => {
  const a = conDatos();
  const b = base();
  esperar(10);
  const antes = corteDb(a);
  esperar(10);
  copiar(a, b);
  const recibida = docCarrera(a);
  // Lo aplicado conserva la marca del documento (no es un cambio local nuevo).
  assert.deepEqual(cambiosLocales(b, antes).filter(d => d.tipo === 'carrera'), []);
  assert.deepEqual(docCarrera(b), recibida);
  assert.equal(aplicarDocumento(b, recibida), 'ignorado');
  // Y aplicada sobre la que tiene los puntos tampoco mueve la marca.
  esperar();
  b.exec("UPDATE carreras SET nota = 'otra'");
  const nueva = docCarrera(b);
  const corte = corteDb(a);
  esperar(10);
  assert.equal(aplicarDocumento(a, nueva), 'aplicado');
  assert.deepEqual(cambiosLocales(a, corte).filter(d => d.actualizado !== nueva.actualizado), []);
  assert.equal(docCarrera(a).actualizado, nueva.actualizado);
});

test('un borrado remoto de carrera la elimina sin dejar lápida que se re-suba', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  const viva = docCarrera(b);
  const corte = corteDb(b);
  esperar(10);
  b.exec('DELETE FROM carreras');
  const doc = cambiosLocales(b, corte).find(d => d.tipo === 'carrera');
  assert.equal(doc.borrado, true);
  const corteA = corteDb(a);
  esperar(10);
  assert.equal(aplicarDocumento(a, doc), 'aplicado');
  assert.equal(filas(a, 'SELECT 1 FROM carreras').length, 0);
  assert.equal(puntos(a), 0);
  assert.deepEqual(cambiosLocales(a, corteA), []);
  assert.equal(aplicarDocumento(a, doc), 'ignorado');
  // La versión viva vieja no revive sobre la lápida local.
  assert.equal(aplicarDocumento(b, viva), 'ignorado');
  assert.equal(filas(b, 'SELECT 1 FROM carreras').length, 0);
});

test('borrar una persona remota se lleva sus carreras y no deja lápidas por subir', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  assert.equal(filas(b, 'SELECT 1 FROM carreras').length, 1);
  const corte = corteDb(a);
  esperar(10);
  a.exec("DELETE FROM personas WHERE nombre = 'Ana'");
  const doc = cambiosLocales(a, corte).find(d => d.tipo === 'persona');
  assert.ok(cambiosLocales(a, corte).some(d => d.tipo === 'carrera' && d.borrado), 'quien borra deja lápida de la carrera');
  const corteB = corteDb(b);
  esperar(10);
  assert.equal(aplicarDocumento(b, doc), 'aplicado');
  assert.equal(filas(b, 'SELECT 1 FROM carreras').length, 0);
  assert.deepEqual(cambiosLocales(b, corteB), []);
  assert.equal(filas(b, "SELECT 1 FROM sync_borrados WHERE tipo = 'carrera'").length, 0);
});

test('un borrado remoto de persona con una carrera local más nueva revive la persona y conserva la carrera', () => {
  const a = conDatos();
  const b = base();
  copiar(a, b);
  const ana = uidPersona(b, 'Ana');
  esperar(10);
  const T = corteDb(b);
  esperar(10);
  b.exec("UPDATE carreras SET nota = 'posterior al borrado'");
  b.exec("UPDATE rutinas SET actualizado = '2000-01-01T00:00:00.000Z'; UPDATE sesiones SET actualizado = '2000-01-01T00:00:00.000Z'");
  b.exec("UPDATE medidas SET actualizado = '2000-01-01T00:00:00.000Z'; UPDATE perfil SET actualizado = '2000-01-01T00:00:00.000Z'; UPDATE favoritos SET actualizado = '2000-01-01T00:00:00.000Z'");
  assert.equal(aplicarDocumento(b, { tipo: 'persona', clave: ana, actualizado: T, borrado: true, datos: null }), 'ignorado');
  assert.ok(filas(b, 'SELECT actualizado FROM personas WHERE uid = ?', ana)[0].actualizado > T);
  assert.deepEqual(filas(b, 'SELECT nota FROM carreras'), [{ nota: 'posterior al borrado' }]);
  assert.equal(filas(b, 'SELECT 1 FROM rutinas').length, 0);
  assert.deepEqual(filas(b, 'SELECT fecha, viva FROM sync_muertas'), [{ fecha: T, viva: 1 }]);

  // Una carrera anterior al borrado muere sin lápida (se identifica por su uid, como rutinas y sesiones).
  const c = conDatos();
  const d = base();
  copiar(c, d);
  const anaD = uidPersona(d, 'Ana');
  esperar(10);
  const T2 = corteDb(d);
  esperar(10);
  d.exec("UPDATE rutinas SET nombre = 'nueva'"); // algo posterior: la persona revive
  d.exec("UPDATE carreras SET actualizado = '2000-01-01T00:00:00.000Z'");
  assert.equal(aplicarDocumento(d, { tipo: 'persona', clave: anaD, actualizado: T2, borrado: true, datos: null }), 'ignorado');
  assert.equal(filas(d, 'SELECT 1 FROM rutinas').length, 1);
  assert.equal(filas(d, 'SELECT 1 FROM carreras').length, 0);
  assert.equal(filas(d, "SELECT 1 FROM sync_borrados WHERE tipo = 'carrera'").length, 0);
});

test('una carrera no posterior al borrado de su persona muere (con lápida de su marca); una posterior la recupera', () => {
  const a = conDatos();
  const b = base();
  const persona = cambiosLocales(a, null).find(d => d.tipo === 'persona' && d.datos.nombre === 'Ana');
  const carrera = docCarrera(a);
  const T = '2026-06-01T00:00:00.000Z';
  aplicarDocumento(b, { tipo: 'persona', clave: persona.clave, actualizado: T, borrado: true, datos: null });
  assert.equal(aplicarDocumento(b, { ...carrera, actualizado: '2026-05-01T00:00:00.000Z' }), 'aplicado');
  assert.equal(aplicarDocumento(b, { ...carrera, actualizado: T }), 'aplicado');
  assert.deepEqual(filas(b, "SELECT fecha FROM sync_borrados WHERE tipo = 'carrera'"), [{ fecha: T }]);
  assert.equal(filas(b, 'SELECT 1 FROM carreras').length, 0);
  assert.equal(aplicarDocumento(b, { ...carrera, actualizado: '2026-07-01T00:00:00.000Z' }), 'aplicado');
  assert.deepEqual(filas(b, 'SELECT nombre FROM personas WHERE uid = ?', persona.clave), [{ nombre: 'Persona recuperada' }]);
  assert.deepEqual(filas(b, 'SELECT c.actualizado, p.uid FROM carreras c JOIN personas p ON p.id = c.persona_id'),
    [{ actualizado: '2026-07-01T00:00:00.000Z', uid: persona.clave }]);
});

test('una carrera de una persona unificada se aplica bajo la conservada y queda re-estampada', () => {
  const a = conDatos();
  const ana = uidPersona(a, 'Ana');
  const carrera = { ...docCarrera(a), actualizado: '2026-07-01T00:00:00.000Z' };
  const b = base();
  const conservada = '00000000-0000-4000-8000-000000000000'; // menor que cualquier uid aleatorio
  b.prepare("INSERT INTO personas (uid, nombre, color, creada) VALUES (?, 'Ana', '#fff', 'x')").run(conservada);
  registrarAlias(b, ana, conservada, '2026-06-01T00:00:00.000Z', { nombre: 'Ana', color: '#fff', avatar: '', creada: 'x' });
  assert.equal(aplicarDocumento(b, carrera), 'degradado');
  const fila = filas(b, 'SELECT persona_id, actualizado, nota FROM carreras WHERE uid = ?', carrera.clave)[0];
  assert.equal(fila.persona_id, b.prepare('SELECT id FROM personas WHERE uid = ?').get(conservada).id);
  assert.equal(fila.nota, 'linda');
  assert.ok(fila.actualizado > carrera.actualizado, 'se re-estampa para subirla bajo la conservada');
  assert.equal(docCarrera(b).datos.persona, conservada);
  assert.equal(filas(b, "SELECT 1 FROM sync_borrados WHERE tipo = 'carrera'").length, 0);
});

test('un objetivo guardado como texto que no es un objeto llega con el mismo valor a todos los equipos', () => {
  for (const objetivo of ['texto suelto', '"[1]"']) {
    const a = conDatos();
    a.prepare('UPDATE carreras SET objetivo = ?').run(objetivo);
    const b = base();
    copiar(a, b);
    const c = base();
    copiar(b, c);
    assert.deepEqual(docCarrera(b), docCarrera(a), objetivo);
    assert.deepEqual(docCarrera(c), docCarrera(a), objetivo);
  }
});

test('una rutina muerta por el borrado de su persona deja lápida: la sesión de otra persona que la usa no queda esperando', () => {
  const uidMuerta = 'ffffffff-0000-4000-8000-000000000000';
  const uidRutina = 'aaaaaaaa-0000-4000-8000-000000000000';
  const T = '2026-06-01T12:00:00.077Z';
  const rutina = { tipo: 'rutina', clave: uidRutina, actualizado: '2026-06-01T12:00:00.067Z', borrado: false,
    datos: { persona: uidMuerta, nombre: 'R', descripcion: '', dias_semana: '[]', dias: [] } };
  const estados = [];
  // Dos equipos: uno se entera del borrado antes de ver la rutina; el otro tenía la rutina y después se entera.
  for (const tieneLaRutina of [false, true]) {
    const db = base();
    const viva = db.prepare('SELECT uid FROM personas').get().uid;
    if (tieneLaRutina) {
      db.prepare("INSERT INTO personas (uid, nombre, creada, actualizado) VALUES (?, 'M', 'x', '2026-06-01T12:00:00.000Z')").run(uidMuerta);
      assert.equal(aplicarDocumento(db, rutina), 'aplicado');
    }
    aplicarDocumento(db, { tipo: 'persona', clave: uidMuerta, actualizado: T, borrado: true, datos: null });
    // La versión de la nube de la rutina llega igual (es la más nueva que hay): está muerta.
    aplicarDocumento(db, rutina);
    assert.equal(filas(db, 'SELECT 1 FROM rutinas WHERE uid = ?', uidRutina).length, 0);
    const sesion = { tipo: 'sesion', clave: 'bbbbbbbb-0000-4000-8000-000000000000', actualizado: '2026-06-01T12:00:00.081Z', borrado: false,
      datos: { persona: viva, rutina: uidRutina, dia_posicion: null, fecha: '2026-07-01T10:00:00.000Z', estado: 'finalizada', ejercicios: [], series: [] } };
    assert.equal(aplicarDocumento(db, sesion), 'degradado');
    assert.equal(db.prepare('SELECT rutina_id FROM sesiones WHERE uid = ?').get(sesion.clave).rutina_id, null);
    estados.push(filas(db, "SELECT tipo, clave, fecha FROM sync_borrados WHERE tipo = 'rutina'"));
  }
  // La lápida es la misma en todos los equipos: la marca del documento muerto.
  assert.deepEqual(estados[0], [{ tipo: 'rutina', clave: uidRutina, fecha: rutina.actualizado }]);
  assert.deepEqual(estados[1], estados[0]);
});

// ---------- clases propias ----------

const YT = 'dQw4w9WgXcQ';
function conClases() {
  const db = conDatos();
  db.exec(`
    INSERT INTO mis_clases_categorias (persona_id, nombre, orden) VALUES (${ANA}, 'Movilidad', 2);
    INSERT INTO mis_clases (persona_id, categoria_ref, titulo, youtube_id, minutos, orden)
      VALUES (${ANA}, 'propia:' || (SELECT uid FROM mis_clases_categorias), 'Estiramientos', '${YT}', 15, 1);
    INSERT INTO mis_clases (persona_id, categoria_ref, titulo, youtube_id, minutos, orden)
      VALUES (${ANA}, 'rumbo:0a1b2c3d-0000-4000-8000-000000000001', 'Suelta', '${YT}', NULL, 3);
  `);
  return db;
}
const docs = (db, tipo) => cambiosLocales(db, null).filter(d => d.tipo === tipo && !d.borrado);
const clases = (db) => filas(db, 'SELECT c.uid, c.categoria_ref, c.titulo, c.youtube_id, c.minutos, c.orden, c.actualizado, p.uid p FROM mis_clases c JOIN personas p ON p.id = c.persona_id ORDER BY c.uid');
const categorias = (db) => filas(db, 'SELECT c.uid, c.nombre, c.orden, c.actualizado, p.uid p FROM mis_clases_categorias c JOIN personas p ON p.id = c.persona_id ORDER BY c.uid');
const copiarClases = (origen, destino) => {
  const orden = ['clase_categoria', 'clase'];
  return cambiosLocales(origen, null).filter(d => orden.includes(d.tipo)).sort((x, y) => orden.indexOf(x.tipo) - orden.indexOf(y.tipo))
    .map(d => aplicarDocumento(destino, d));
};

test('una clase propia nueva sale en cambiosLocales con sus datos', () => {
  const db = conClases();
  const [cat] = docs(db, 'clase_categoria');
  assert.equal(cat.clave, categorias(db)[0].uid);
  assert.deepEqual(cat.datos, { persona: uidPersona(db, 'Ana'), nombre: 'Movilidad', orden: 2 });
  const cl = docs(db, 'clase');
  assert.equal(cl.length, 2);
  const propia = cl.find(d => d.datos.titulo === 'Estiramientos');
  assert.deepEqual(propia.datos, { persona: uidPersona(db, 'Ana'), categoria_ref: `propia:${cat.clave}`, titulo: 'Estiramientos', youtube_id: YT, minutos: 15, orden: 1 });
  assert.equal(propia.clave, clases(db).find(c => c.titulo === 'Estiramientos').uid);
  assert.equal(cl.find(d => d.datos.titulo === 'Suelta').datos.minutos, null);
});

test('aplicar un documento clase crea, actualiza y borra la fila', () => {
  const a = conClases();
  const b = base();
  copiar(a, b);
  assert.deepEqual(copiarClases(a, b), ['aplicado', 'aplicado', 'aplicado']);
  assert.deepEqual(clases(b), clases(a));
  assert.deepEqual(categorias(b), categorias(a));
  // Actualizar
  esperar();
  a.exec("UPDATE mis_clases SET titulo = 'Nuevo título', minutos = 20 WHERE titulo = 'Estiramientos'; UPDATE mis_clases_categorias SET nombre = 'Flex'");
  assert.deepEqual(copiarClases(a, b).filter(r => r !== 'ignorado'), ['aplicado', 'aplicado']);
  assert.deepEqual(clases(b), clases(a));
  assert.deepEqual(categorias(b), categorias(a));
  assert.equal(aplicarDocumento(b, docs(a, 'clase')[0]), 'ignorado');
  // Borrar
  const corte = corteDb(a);
  esperar(10);
  a.exec("DELETE FROM mis_clases WHERE titulo = 'Suelta'; DELETE FROM mis_clases_categorias");
  const lapidas = cambiosLocales(a, corte).filter(d => d.borrado);
  assert.deepEqual(lapidas.map(d => d.tipo).sort(), ['clase', 'clase_categoria']);
  const corteB = corteDb(b);
  esperar(10);
  for (const l of lapidas) assert.equal(aplicarDocumento(b, l), 'aplicado');
  assert.deepEqual(clases(b), clases(a));
  assert.equal(categorias(b).length, 0);
  assert.equal(filas(b, "SELECT 1 FROM sync_borrados WHERE tipo IN ('clase', 'clase_categoria')").length, 0);
  assert.deepEqual(cambiosLocales(b, corteB), []);
  // Una lápida vieja no borra una versión más nueva.
  assert.equal(aplicarDocumento(b, { ...lapidas[0], actualizado: '2000-01-01T00:00:00.000Z' }), 'ignorado');
});

test('clase de una persona que aún no llegó queda en espera', () => {
  const a = conClases();
  const b = base();
  for (const tipo of ['clase_categoria', 'clase']) for (const d of docs(a, tipo)) assert.equal(aplicarDocumento(b, d), 'en_espera');
  assert.equal(clases(b).length, 0);
  assert.equal(categorias(b).length, 0);
  // Cuando llega la persona, ya se aplican.
  copiar(a, b);
  assert.deepEqual(copiarClases(a, b), ['aplicado', 'aplicado', 'aplicado']);
  assert.deepEqual(clases(b), clases(a));
});

test('borrar una persona borra sus clases y deja lápidas', () => {
  const a = conClases();
  const b = base();
  copiar(a, b);
  copiarClases(a, b);
  const corte = corteDb(a);
  esperar(10);
  a.exec("DELETE FROM personas WHERE nombre = 'Ana'");
  assert.equal(clases(a).length, 0);
  const lapidas = cambiosLocales(a, corte).filter(d => d.borrado);
  assert.equal(lapidas.filter(d => d.tipo === 'clase').length, 2, 'lápida de cada clase');
  assert.equal(lapidas.filter(d => d.tipo === 'clase_categoria').length, 1);
  // Quien recibe el borrado de la persona se lleva las clases y no deja lápidas por subir.
  const doc = lapidas.find(d => d.tipo === 'persona');
  const corteB = corteDb(b);
  esperar(10);
  assert.equal(aplicarDocumento(b, doc), 'aplicado');
  assert.equal(clases(b).length, 0);
  assert.equal(categorias(b).length, 0);
  assert.equal(filas(b, "SELECT 1 FROM sync_borrados WHERE tipo IN ('clase', 'clase_categoria')").length, 0);
  assert.deepEqual(cambiosLocales(b, corteB), []);
});

test('un borrado remoto de persona con una clase local más nueva revive la persona y conserva la clase', () => {
  const a = conClases();
  const b = base();
  copiar(a, b);
  copiarClases(a, b);
  const ana = uidPersona(b, 'Ana');
  esperar(10);
  const T = corteDb(b);
  esperar(10);
  b.exec("UPDATE mis_clases SET titulo = 'posterior al borrado' WHERE titulo = 'Suelta'");
  b.exec("UPDATE rutinas SET actualizado = '2000-01-01T00:00:00.000Z'; UPDATE sesiones SET actualizado = '2000-01-01T00:00:00.000Z'; UPDATE carreras SET actualizado = '2000-01-01T00:00:00.000Z'");
  b.exec("UPDATE medidas SET actualizado = '2000-01-01T00:00:00.000Z'; UPDATE perfil SET actualizado = '2000-01-01T00:00:00.000Z'; UPDATE favoritos SET actualizado = '2000-01-01T00:00:00.000Z'");
  b.exec("UPDATE mis_clases_categorias SET actualizado = '2000-01-01T00:00:00.000Z'; UPDATE mis_clases SET actualizado = '2000-01-01T00:00:00.000Z' WHERE titulo = 'Estiramientos'");
  assert.equal(aplicarDocumento(b, { tipo: 'persona', clave: ana, actualizado: T, borrado: true, datos: null }), 'ignorado');
  assert.deepEqual(clases(b).map(c => c.titulo), ['posterior al borrado']);
  assert.equal(categorias(b).length, 0, 'lo anterior al borrado muere');
  assert.equal(filas(b, "SELECT 1 FROM sync_borrados WHERE tipo IN ('clase', 'clase_categoria')").length, 0, 'sin lápida: se identifican por uid');
});

test('ida y vuelta de clases con crearRemotoEnMemoria entre dos bases', async () => {
  const [A, B, remoto] = [conClases(), base(), crearRemotoEnMemoria()];
  await sincronizar(A, remoto, {});
  assert.deepEqual(remoto.documentos().map(d => d.tipo).filter(t => t.startsWith('clase')).sort(), ['clase', 'clase', 'clase_categoria']);
  const r = await sincronizar(B, remoto, {});
  assert.equal(r.rechazados, 0);
  assert.equal(r.enEspera, 0);
  assert.deepEqual(clases(B), clases(A));
  assert.deepEqual(categorias(B), categorias(A));
  // B edita y borra; A lo recibe.
  esperar(10);
  B.exec("UPDATE mis_clases SET titulo = 'Editada en B' WHERE titulo = 'Estiramientos'; DELETE FROM mis_clases WHERE titulo = 'Suelta'");
  await sincronizar(B, remoto, {});
  await sincronizar(A, remoto, {});
  assert.deepEqual(clases(A), clases(B));
  assert.deepEqual(clases(A).map(c => c.titulo), ['Editada en B']);
  for (const db of [A, B]) assert.deepEqual(await sincronizar(db, remoto, {}), { subidos: 0, bajados: 0, enEspera: 0, rechazados: 0 });
});

test('una clase con youtube_id inválido se rechaza y no se guarda', () => {
  const a = conClases();
  const b = base();
  copiar(a, b);
  const d = docs(a, 'clase')[0];
  assert.throws(() => aplicarDocumento(b, { ...d, datos: { ...d.datos, youtube_id: 'no valido' } }), /youtube_id/);
  assert.equal(clases(b).length, 0);
});

// ---------- nutrición: cuestionario y planes ----------

function conNutricion() {
  const db = conDatos();
  db.exec(`
    INSERT INTO nutricion_perfil (persona_id, datos) VALUES (${ANA}, '{"paso":3,"objetivo":"bajar"}');
    INSERT INTO nutricion_planes (persona_id, semana, semilla, version_catalogo, objetivos, contenido, generado)
      VALUES (${ANA}, '2026-12-07', 0, 1, '{"kcal":2000}', '{"dias":[]}', '2026-12-02T10:00:00.000Z'),
             (${ANA}, '2026-12-14', 1, 1, '{"kcal":2100}', '{"dias":[1]}', '2026-12-09T10:00:00.000Z');
  `);
  return db;
}
const nutriPerfil = (db) => filas(db, 'SELECT p.uid p, n.datos, n.actualizado FROM nutricion_perfil n JOIN personas p ON p.id = n.persona_id ORDER BY p.uid');
const nutriPlanes = (db) => filas(db, `SELECT p.uid p, n.semana, n.semilla, n.version_catalogo, n.objetivos, n.contenido, n.generado, n.actualizado
  FROM nutricion_planes n JOIN personas p ON p.id = n.persona_id ORDER BY p.uid, n.semana`);
const copiarNutri = (origen, destino) => {
  const orden = ['nutri_perfil', 'nutri_plan'];
  return cambiosLocales(origen, null).filter(d => orden.includes(d.tipo)).sort((x, y) => orden.indexOf(x.tipo) - orden.indexOf(y.tipo))
    .map(d => aplicarDocumento(destino, d));
};

test('un perfil y un plan de nutrición nuevos salen en cambiosLocales con sus datos', () => {
  const db = conNutricion();
  const ana = uidPersona(db, 'Ana');
  const [np] = docs(db, 'nutri_perfil');
  assert.equal(np.clave, ana);
  assert.deepEqual(np.datos, { persona: ana, datos: { paso: 3, objetivo: 'bajar' } });
  const planes = docs(db, 'nutri_plan');
  assert.deepEqual(planes.map(d => d.clave).sort(), [`${ana}|2026-12-07`, `${ana}|2026-12-14`]);
  const p1 = planes.find(d => d.clave.endsWith('12-07'));
  assert.deepEqual(p1.datos, { persona: ana, semana: '2026-12-07', semilla: 0, version_catalogo: 1, objetivos: { kcal: 2000 }, contenido: { dias: [] }, generado: '2026-12-02T10:00:00.000Z' });
});

test('aplicar nutri_perfil y nutri_plan crea, actualiza y borra', () => {
  const a = conNutricion();
  const b = base();
  copiar(a, b);
  assert.deepEqual(copiarNutri(a, b), ['aplicado', 'aplicado', 'aplicado']);
  assert.deepEqual(nutriPerfil(b), nutriPerfil(a));
  assert.deepEqual(nutriPlanes(b), nutriPlanes(a));
  esperar();
  a.exec(`UPDATE nutricion_perfil SET datos = '{"paso":5}'; UPDATE nutricion_planes SET contenido = '{"dias":[2]}' WHERE semana = '2026-12-07'`);
  assert.deepEqual(copiarNutri(a, b).filter(r => r !== 'ignorado'), ['aplicado', 'aplicado']);
  assert.deepEqual(nutriPerfil(b), nutriPerfil(a));
  assert.deepEqual(nutriPlanes(b), nutriPlanes(a));
  assert.equal(aplicarDocumento(b, docs(a, 'nutri_plan')[0]), 'ignorado');
  const corte = corteDb(a);
  esperar(10);
  a.exec("DELETE FROM nutricion_planes WHERE semana = '2026-12-14'; DELETE FROM nutricion_perfil");
  const lapidas = cambiosLocales(a, corte).filter(d => d.borrado);
  assert.deepEqual(lapidas.map(d => d.tipo).sort(), ['nutri_perfil', 'nutri_plan']);
  const corteB = corteDb(b);
  esperar(10);
  for (const l of lapidas) assert.equal(aplicarDocumento(b, l), 'aplicado');
  assert.deepEqual(nutriPlanes(b), nutriPlanes(a));
  assert.equal(nutriPerfil(b).length, 0);
  assert.equal(filas(b, "SELECT 1 FROM sync_borrados WHERE tipo IN ('nutri_perfil', 'nutri_plan')").length, 0);
  assert.deepEqual(cambiosLocales(b, corteB), []);
  assert.equal(aplicarDocumento(b, { ...lapidas[0], actualizado: '2000-01-01T00:00:00.000Z' }), 'ignorado');
});

test('nutrición de una persona que aún no llegó queda en espera', () => {
  const a = conNutricion();
  const b = base();
  for (const tipo of ['nutri_perfil', 'nutri_plan']) for (const d of docs(a, tipo)) assert.equal(aplicarDocumento(b, d), 'en_espera');
  assert.equal(nutriPerfil(b).length, 0);
  assert.equal(nutriPlanes(b).length, 0);
});

test('ida y vuelta de nutrición con crearRemotoEnMemoria entre dos bases', async () => {
  const [A, B, remoto] = [conNutricion(), base(), crearRemotoEnMemoria()];
  await sincronizar(A, remoto, {});
  assert.deepEqual(remoto.documentos().map(d => d.tipo).filter(t => t.startsWith('nutri')).sort(), ['nutri_perfil', 'nutri_plan', 'nutri_plan']);
  const r = await sincronizar(B, remoto, {});
  assert.equal(r.rechazados, 0);
  assert.equal(r.enEspera, 0);
  assert.deepEqual(nutriPerfil(B), nutriPerfil(A));
  assert.deepEqual(nutriPlanes(B), nutriPlanes(A));
  esperar(10);
  B.exec(`UPDATE nutricion_perfil SET datos = '{"paso":7}'; DELETE FROM nutricion_planes WHERE semana = '2026-12-14'`);
  await sincronizar(B, remoto, {});
  await sincronizar(A, remoto, {});
  assert.deepEqual(nutriPerfil(A), nutriPerfil(B));
  assert.deepEqual(nutriPlanes(A).map(p => p.semana), ['2026-12-07']);
  for (const db of [A, B]) assert.deepEqual(await sincronizar(db, remoto, {}), { subidos: 0, bajados: 0, enEspera: 0, rechazados: 0 });
});

test('borrar la persona en A borra su nutrición en B', async () => {
  const [A, B, remoto] = [conNutricion(), base(), crearRemotoEnMemoria()];
  await sincronizar(A, remoto, {});
  await sincronizar(B, remoto, {});
  esperar(10);
  A.exec("DELETE FROM personas WHERE nombre = 'Ana'");
  await sincronizar(A, remoto, {});
  await sincronizar(B, remoto, {});
  assert.equal(nutriPerfil(B).length, 0);
  assert.equal(nutriPlanes(B).length, 0);
  assert.equal(filas(B, "SELECT 1 FROM sync_borrados WHERE tipo LIKE 'nutri%'").length, 0);
});

test('unificar personas pasa el cuestionario y los planes de nutrición a la conservada', () => {
  const db = conNutricion();
  db.exec("INSERT INTO personas (nombre, color, creada) VALUES ('Beto', '#000', 'x')");
  const beto = db.prepare("SELECT id FROM personas WHERE nombre = 'Beto'").get().id;
  const ana = db.prepare("SELECT id FROM personas WHERE nombre = 'Ana'").get().id;
  db.prepare("INSERT INTO nutricion_planes (persona_id, semana, semilla, version_catalogo, objetivos, contenido, generado) VALUES (?, '2026-12-21', 0, 1, '{}', '{}', 'g')").run(beto);
  assert.ok(fusionarPersona(db, ana, beto) >= 3);
  assert.deepEqual(filas(db, 'SELECT semana FROM nutricion_planes WHERE persona_id = ? ORDER BY semana', beto).map(r => r.semana), ['2026-12-07', '2026-12-14', '2026-12-21']);
  assert.equal(filas(db, 'SELECT 1 FROM nutricion_perfil WHERE persona_id = ?', beto).length, 1);
  assert.equal(filas(db, 'SELECT 1 FROM nutricion_planes WHERE persona_id = ?', ana).length, 0);
});

// ---------- nutrición: alias, unificar y validación ----------

const CONSERVADA = '00000000-0000-4000-8000-000000000000'; // menor que cualquier uid aleatorio
function conAlias() {
  const a = conNutricion();
  const ana = uidPersona(a, 'Ana');
  const b = base();
  b.prepare("INSERT INTO personas (uid, nombre, color, creada) VALUES (?, 'Ana', '#fff', 'x')").run(CONSERVADA);
  registrarAlias(b, ana, CONSERVADA, '2026-06-01T00:00:00.000Z', { nombre: 'Ana', color: '#fff', avatar: '', creada: 'x' });
  return { a, b, ana };
}

test('nutri_perfil y nutri_plan de una persona unificada se aplican bajo la conservada con la clave nueva y lápida de la vieja', () => {
  const { a, b, ana } = conAlias();
  const perfil = { ...docs(a, 'nutri_perfil')[0], actualizado: '2026-07-01T00:00:00.000Z' };
  const plan = { ...docs(a, 'nutri_plan').find(d => d.clave.endsWith('12-07')), actualizado: '2026-07-01T00:00:00.000Z' };
  assert.equal(aplicarDocumento(b, perfil), 'degradado');
  assert.equal(aplicarDocumento(b, plan), 'degradado');
  assert.deepEqual(nutriPerfil(b).map(f => f.p), [CONSERVADA]);
  assert.deepEqual(nutriPlanes(b).map(f => [f.p, f.semana]), [[CONSERVADA, '2026-12-07']]);
  assert.ok(nutriPlanes(b)[0].actualizado > plan.actualizado, 'se re-estampa');
  assert.deepEqual(docs(b, 'nutri_plan').map(d => d.clave), [`${CONSERVADA}|2026-12-07`]);
  const lapidas = filas(b, "SELECT tipo, clave FROM sync_borrados WHERE tipo LIKE 'nutri%' ORDER BY tipo");
  assert.deepEqual(lapidas, [{ tipo: 'nutri_perfil', clave: ana }, { tipo: 'nutri_plan', clave: `${ana}|2026-12-07` }]);
});

test('un borrado de nutrición con la clave de la persona unificada se traduce a la conservada', () => {
  const { a, b, ana } = conAlias();
  copiarNutri(a, b); // aplicados bajo la conservada
  const T = '2099-01-01T00:00:00.000Z'; // posterior al re-estampado de lo aplicado bajo la conservada
  assert.equal(aplicarDocumento(b, { tipo: 'nutri_plan', clave: `${ana}|2026-12-07`, actualizado: T, borrado: true, datos: null }), 'degradado');
  assert.deepEqual(nutriPlanes(b).map(f => f.semana), ['2026-12-14']);
  assert.equal(aplicarDocumento(b, { tipo: 'nutri_perfil', clave: ana, actualizado: T, borrado: true, datos: null }), 'degradado');
  assert.equal(nutriPerfil(b).length, 0);
  const l = filas(b, "SELECT tipo, clave FROM sync_borrados WHERE tipo LIKE 'nutri%' AND clave LIKE ? ORDER BY tipo", `${CONSERVADA}%`);
  assert.deepEqual(l, [{ tipo: 'nutri_perfil', clave: CONSERVADA }, { tipo: 'nutri_plan', clave: `${CONSERVADA}|2026-12-07` }]);
});

function dosPersonasConPlan() {
  const db = base();
  db.exec("INSERT INTO personas (nombre, color, creada) VALUES ('Ori', '#fff', 'x'), ('Des', '#fff', 'x')");
  const [o, d] = ['Ori', 'Des'].map(n => db.prepare('SELECT id FROM personas WHERE nombre = ?').get(n).id);
  const ins = db.prepare("INSERT INTO nutricion_planes (persona_id, semana, semilla, version_catalogo, objetivos, contenido, generado, actualizado) VALUES (?, '2026-12-07', ?, 1, '{}', ?, 'g', ?)");
  return { db, o, d, ins };
}

test('al unificar con un plan de la misma semana en las dos personas gana el más nuevo y queda una fila', () => {
  for (const [marcaOrigen, marcaDestino, gana] of [['2026-05-02T00:00:00.000Z', '2026-05-01T00:00:00.000Z', 'origen'], ['2026-05-01T00:00:00.000Z', '2026-05-02T00:00:00.000Z', 'destino']]) {
    const { db, o, d, ins } = dosPersonasConPlan();
    ins.run(o, 1, '{"de":"origen"}', marcaOrigen);
    ins.run(d, 2, '{"de":"destino"}', marcaDestino);
    fusionarPersona(db, o, d);
    const f = filas(db, 'SELECT persona_id, contenido FROM nutricion_planes');
    assert.equal(f.length, 1);
    assert.equal(f[0].persona_id, d);
    assert.equal(f[0].contenido, `{"de":"${gana}"}`);
  }
});

test('el receptor de un alias encola nutri_plan y nutri_perfil en resubir', () => {
  const { db, o, d, ins } = dosPersonasConPlan();
  ins.run(o, 1, '{}', '2026-05-02T00:00:00.000Z');
  db.prepare("INSERT INTO nutricion_perfil (persona_id, datos, actualizado) VALUES (?, '{}', '2026-05-02T00:00:00.000Z')").run(o);
  const uidD = db.prepare('SELECT uid FROM personas WHERE id = ?').get(d).uid;
  fusionarPersona(db, o, d, { receptor: true });
  const cola = JSON.parse(db.prepare("SELECT valor FROM sync_estado WHERE clave = 'resubir'").get().valor);
  assert.ok(cola.includes(`nutri_plan|${uidD}|2026-12-07`));
  assert.ok(cola.includes(`nutri_perfil|${uidD}`));
  assert.equal(filas(db, 'SELECT actualizado FROM nutricion_planes')[0].actualizado, '2026-05-02T00:00:00.000Z', 'conserva su marca');
});

test('un nutri_plan con semana inválida o distinta de la clave se rechaza', () => {
  const a = conNutricion();
  const b = base();
  copiar(a, b);
  const d = docs(a, 'nutri_plan')[0];
  const ana = d.datos.persona;
  for (const datos of [{ ...d.datos, semana: undefined }, { ...d.datos, semana: 'lunes' }, { ...d.datos, semana: '2030-01-07' }])
    assert.throws(() => aplicarDocumento(b, { ...d, datos }), /semana/);
  assert.throws(() => aplicarDocumento(b, { ...d, clave: `${ana}|2030-01-07` }), /semana/);
  assert.equal(nutriPlanes(b).length, 0);
});


// ---------- nutrición: registro de comidas y alimentos propios ----------

function conRegistro() {
  const db = conDatos();
  db.exec(`
    INSERT INTO nutricion_alimentos_propios (persona_id, nombre, porcion_texto, porcion_g, kcal, prot, carb, grasa)
      VALUES (${ANA}, 'Mate cocido', '1 taza', 200, 120, 2, 20, 3);
    INSERT INTO nutricion_registro (uid, persona_id, fecha, momento, origen, semana, receta_id, nombre, cantidad, unidad, gramos, kcal, prot, carb, grasa)
      VALUES ('pm|ANA|2026-12-03|almuerzo', ${ANA}, '2026-12-03', 'almuerzo', 'plan', '2026-11-30', 'r1', 'Pollo con arroz', 1, 'porcion', 350, 520, 40, 50, 12);
    INSERT INTO nutricion_registro (persona_id, fecha, origen, nombre, kcal, ml) VALUES (${ANA}, '2026-12-03', 'agua', 'Agua', 0, 250);
  `);
  return db;
}
const alimentos = (db) => filas(db, 'SELECT a.uid, a.nombre, a.porcion_texto, a.porcion_g, a.kcal, a.prot, a.carb, a.grasa, a.actualizado, p.uid p FROM nutricion_alimentos_propios a JOIN personas p ON p.id = a.persona_id ORDER BY a.uid');
const registros = (db) => filas(db, 'SELECT r.uid, r.fecha, r.momento, r.origen, r.semana, r.receta_id, r.alimento_id, r.propio_uid, r.nombre, r.cantidad, r.unidad, r.gramos, r.kcal, r.prot, r.carb, r.grasa, r.ml, r.reemplaza, r.actualizado, p.uid p FROM nutricion_registro r JOIN personas p ON p.id = r.persona_id ORDER BY r.uid');
const copiarRegistro = (origen, destino) => {
  const orden = ['alimento_propio', 'comida'];
  return cambiosLocales(origen, null).filter(d => orden.includes(d.tipo)).sort((x, y) => orden.indexOf(x.tipo) - orden.indexOf(y.tipo))
    .map(d => aplicarDocumento(destino, d));
};

test('alimentos propios y comidas salen en cambiosLocales con sus datos', () => {
  const db = conRegistro();
  const ana = uidPersona(db, 'Ana');
  const [al] = docs(db, 'alimento_propio');
  assert.deepEqual(al.datos, { persona: ana, nombre: 'Mate cocido', porcion_texto: '1 taza', porcion_g: 200, kcal: 120, prot: 2, carb: 20, grasa: 3 });
  const cs = docs(db, 'comida');
  assert.equal(cs.length, 2);
  const pm = cs.find(d => d.clave === 'pm|ANA|2026-12-03|almuerzo');
  assert.equal(pm.datos.persona, ana);
  assert.equal(pm.datos.origen, 'plan');
  assert.equal(pm.datos.kcal, 520);
  assert.equal(pm.datos.receta_id, 'r1');
  assert.ok(!('id' in pm.datos) && !('persona_id' in pm.datos) && !('actualizado' in pm.datos) && !('uid' in pm.datos));
  assert.equal(cs.find(d => d.datos.origen === 'agua').datos.ml, 250);
});

test('aplicar alimento_propio y comida crea, actualiza y borra', () => {
  const a = conRegistro();
  const b = base();
  copiar(a, b);
  assert.deepEqual(copiarRegistro(a, b), ['aplicado', 'aplicado', 'aplicado']);
  assert.deepEqual(alimentos(b), alimentos(a));
  assert.deepEqual(registros(b), registros(a));
  esperar();
  a.exec("UPDATE nutricion_registro SET kcal = 600 WHERE origen = 'plan'; UPDATE nutricion_alimentos_propios SET kcal = 130");
  assert.deepEqual(copiarRegistro(a, b).filter(r => r !== 'ignorado'), ['aplicado', 'aplicado']);
  assert.deepEqual(registros(b), registros(a));
  assert.deepEqual(alimentos(b), alimentos(a));
  const corte = corteDb(a);
  esperar(10);
  a.exec("DELETE FROM nutricion_registro WHERE origen = 'agua'; DELETE FROM nutricion_alimentos_propios");
  const lapidas = cambiosLocales(a, corte).filter(d => d.borrado);
  assert.deepEqual(lapidas.map(d => d.tipo).sort(), ['alimento_propio', 'comida']);
  const corteB = corteDb(b);
  esperar(10);
  for (const l of lapidas) assert.equal(aplicarDocumento(b, l), 'aplicado');
  assert.deepEqual(registros(b), registros(a));
  assert.equal(alimentos(b).length, 0);
  assert.equal(filas(b, "SELECT 1 FROM sync_borrados WHERE tipo IN ('alimento_propio', 'comida')").length, 0);
  assert.deepEqual(cambiosLocales(b, corteB), []);
});

test('registro de una persona que aún no llegó queda en espera', () => {
  const a = conRegistro();
  const b = base();
  for (const tipo of ['alimento_propio', 'comida']) for (const d of docs(a, tipo)) assert.equal(aplicarDocumento(b, d), 'en_espera');
  assert.equal(registros(b).length, 0);
  assert.equal(alimentos(b).length, 0);
});

test('ida y vuelta de registro con crearRemotoEnMemoria entre dos bases', async () => {
  const [A, B, remoto] = [conRegistro(), base(), crearRemotoEnMemoria()];
  await sincronizar(A, remoto, {});
  assert.deepEqual(remoto.documentos().map(d => d.tipo).filter(t => t === 'comida' || t === 'alimento_propio').sort(), ['alimento_propio', 'comida', 'comida']);
  const r = await sincronizar(B, remoto, {});
  assert.equal(r.rechazados, 0);
  assert.equal(r.enEspera, 0);
  assert.deepEqual(registros(B), registros(A));
  assert.deepEqual(alimentos(B), alimentos(A));
  esperar(10);
  B.exec("UPDATE nutricion_registro SET kcal = 700 WHERE origen = 'plan'; DELETE FROM nutricion_registro WHERE origen = 'agua'");
  await sincronizar(B, remoto, {});
  await sincronizar(A, remoto, {});
  assert.deepEqual(registros(A), registros(B));
  assert.equal(registros(A).length, 1);
  for (const db of [A, B]) assert.deepEqual(await sincronizar(db, remoto, {}), { subidos: 0, bajados: 0, enEspera: 0, rechazados: 0 });
});

test('borrar la persona en A borra su registro y alimentos en B', async () => {
  const [A, B, remoto] = [conRegistro(), base(), crearRemotoEnMemoria()];
  await sincronizar(A, remoto, {});
  await sincronizar(B, remoto, {});
  esperar(10);
  A.exec("DELETE FROM personas WHERE nombre = 'Ana'");
  await sincronizar(A, remoto, {});
  await sincronizar(B, remoto, {});
  assert.equal(registros(B).length, 0);
  assert.equal(alimentos(B).length, 0);
  assert.equal(filas(B, "SELECT 1 FROM sync_borrados WHERE tipo IN ('comida', 'alimento_propio')").length, 0);
});

test('unificar personas pasa el registro y los alimentos propios a la conservada', () => {
  const db = conRegistro();
  db.exec("INSERT INTO personas (nombre, color, creada) VALUES ('Beto', '#000', 'x')");
  const beto = db.prepare("SELECT id FROM personas WHERE nombre = 'Beto'").get().id;
  const ana = db.prepare("SELECT id FROM personas WHERE nombre = 'Ana'").get().id;
  db.prepare("INSERT INTO nutricion_registro (persona_id, fecha, origen, nombre, kcal) VALUES (?, '2026-12-02', 'propio', 'Mate', 50)").run(beto);
  assert.ok(fusionarPersona(db, ana, beto) >= 3);
  assert.equal(filas(db, 'SELECT 1 FROM nutricion_registro WHERE persona_id = ?', beto).length, 3);
  assert.equal(filas(db, 'SELECT 1 FROM nutricion_alimentos_propios WHERE persona_id = ?', beto).length, 1);
  assert.equal(filas(db, 'SELECT 1 FROM nutricion_registro WHERE persona_id = ?', ana).length, 0);
  assert.equal(filas(db, 'SELECT 1 FROM nutricion_alimentos_propios WHERE persona_id = ?', ana).length, 0);
});

test('comida y alimento_propio de una persona unificada se aplican bajo la conservada', () => {
  const a = conRegistro();
  const ana = uidPersona(a, 'Ana');
  const b = base();
  b.prepare("INSERT INTO personas (uid, nombre, color, creada) VALUES (?, 'Ana', '#fff', 'x')").run(CONSERVADA);
  registrarAlias(b, ana, CONSERVADA, '2026-06-01T00:00:00.000Z', { nombre: 'Ana', color: '#fff', avatar: '', creada: 'x' });
  const comidaDoc = { ...docs(a, 'comida').find(d => d.datos.origen === 'plan'), actualizado: '2026-07-01T00:00:00.000Z' };
  const alimentoDoc = { ...docs(a, 'alimento_propio')[0], actualizado: '2026-07-01T00:00:00.000Z' };
  assert.equal(aplicarDocumento(b, comidaDoc), 'degradado');
  assert.equal(aplicarDocumento(b, alimentoDoc), 'degradado');
  assert.deepEqual(registros(b).map(f => f.p), [CONSERVADA]);
  assert.deepEqual(alimentos(b).map(f => f.p), [CONSERVADA]);
  assert.ok(registros(b)[0].actualizado > comidaDoc.actualizado, 'se re-estampa');
  assert.ok(alimentos(b)[0].actualizado > alimentoDoc.actualizado, 'se re-estampa');
  assert.equal(docs(b, 'comida')[0].datos.persona, CONSERVADA);
});

test('una comida con fecha, kcal u origen inválidos o un alimento propio inválido se rechaza', () => {
  const a = conRegistro();
  const b = base();
  copiar(a, b);
  const c = docs(a, 'comida').find(d => d.datos.origen === 'plan');
  for (const datos of [{ ...c.datos, fecha: undefined }, { ...c.datos, fecha: '3/12/2026' }, { ...c.datos, fecha: '2026-12-03T10:00' },
    { ...c.datos, kcal: undefined }, { ...c.datos, kcal: 'mucho' }, { ...c.datos, kcal: null }, { ...c.datos, kcal: Infinity },
    { ...c.datos, origen: 'extra' }, { ...c.datos, origen: undefined }])
    assert.throws(() => aplicarDocumento(b, { ...c, datos }), /comida/);
  const al = docs(a, 'alimento_propio')[0];
  for (const datos of [{ ...al.datos, nombre: '' }, { ...al.datos, nombre: 'x'.repeat(61) }, { ...al.datos, nombre: undefined },
    { ...al.datos, kcal: 'x' }, { ...al.datos, kcal: undefined }])
    assert.throws(() => aplicarDocumento(b, { ...al, datos }), /alimento/);
  assert.equal(registros(b).length, 0);
  assert.equal(alimentos(b).length, 0);
});

// ---------- nutrición: la clave pm| sigue a la persona (unificar y alias) ----------

function dosPersonasConComidas() {
  const db = base();
  db.exec("INSERT INTO personas (nombre, color, creada) VALUES ('Ori', '#fff', 'x'), ('Des', '#fff', 'x')");
  const [o, d] = ['Ori', 'Des'].map(n => db.prepare('SELECT id, uid FROM personas WHERE nombre = ?').get(n));
  const ins = db.prepare(`INSERT INTO nutricion_registro (uid, persona_id, fecha, momento, origen, nombre, kcal, actualizado)
    VALUES (?, ?, ?, ?, 'plan', ?, ?, ?)`);
  return { db, o, d, ins };
}

test('al unificar con la misma comida del plan en las dos personas queda una fila, gana la más nueva y la clave vieja deja lápida', () => {
  for (const [marcaOrigen, marcaDestino, kcal] of [['2026-05-02T00:00:00.000Z', '2026-05-01T00:00:00.000Z', 111], ['2026-05-01T00:00:00.000Z', '2026-05-02T00:00:00.000Z', 222]]) {
    const { db, o, d, ins } = dosPersonasConComidas();
    ins.run(`pm|${o.uid}|2026-12-03|almuerzo`, o.id, '2026-12-03', 'almuerzo', 'Del origen', 111, marcaOrigen);
    ins.run(`pm|${d.uid}|2026-12-03|almuerzo`, d.id, '2026-12-03', 'almuerzo', 'Del destino', 222, marcaDestino);
    ins.run(`pm|${o.uid}|2026-12-03|cena`, o.id, '2026-12-03', 'cena', 'Cena', 300, marcaOrigen);
    fusionarPersona(db, o.id, d.id);
    const f = filas(db, 'SELECT uid, persona_id, kcal, momento FROM nutricion_registro ORDER BY uid');
    assert.deepEqual(f.map(r => r.uid), [`pm|${d.uid}|2026-12-03|almuerzo`, `pm|${d.uid}|2026-12-03|cena`]);
    assert.ok(f.every(r => r.persona_id === d.id));
    assert.equal(f.find(r => r.momento === 'almuerzo').kcal, kcal);
    const lapidas = filas(db, "SELECT clave, por_alias FROM sync_borrados WHERE tipo = 'comida' ORDER BY clave");
    assert.deepEqual(lapidas.map(l => l.clave).sort(), [`pm|${o.uid}|2026-12-03|almuerzo`, `pm|${o.uid}|2026-12-03|cena`].sort());
    assert.ok(lapidas.every(l => l.por_alias === 1));
    // la lápida vieja es anterior a la fila nueva: la fila nueva sube y no la borra
    for (const r of filas(db, 'SELECT actualizado FROM nutricion_registro')) assert.ok(r.actualizado > '2026-05-02T00:00:00.000Z');
  }
});

test('el receptor de un alias mueve la comida pm| conservando su marca, sin lápida, y la encola para subir', () => {
  const { db, o, d, ins } = dosPersonasConComidas();
  ins.run(`pm|${o.uid}|2026-12-03|almuerzo`, o.id, '2026-12-03', 'almuerzo', 'X', 111, '2026-05-02T00:00:00.000Z');
  fusionarPersona(db, o.id, d.id, { receptor: true });
  const f = filas(db, 'SELECT uid, actualizado FROM nutricion_registro');
  assert.deepEqual(f, [{ uid: `pm|${d.uid}|2026-12-03|almuerzo`, actualizado: '2026-05-02T00:00:00.000Z' }]);
  assert.equal(filas(db, "SELECT 1 FROM sync_borrados WHERE tipo = 'comida'").length, 0);
  const cola = JSON.parse(db.prepare("SELECT valor FROM sync_estado WHERE clave = 'resubir'").get().valor);
  assert.ok(cola.includes(`comida|pm|${d.uid}|2026-12-03|almuerzo`));
});

function conAliasPm() {
  const a = conRegistro();
  const ana = uidPersona(a, 'Ana');
  const b = base();
  b.prepare("INSERT INTO personas (uid, nombre, color, creada) VALUES (?, 'Ana', '#fff', 'x')").run(CONSERVADA);
  registrarAlias(b, ana, CONSERVADA, '2026-06-01T00:00:00.000Z', { nombre: 'Ana', color: '#fff', avatar: '', creada: 'x' });
  const clave = `pm|${ana}|2026-12-03|almuerzo`;
  const doc = { ...docs(a, 'comida').find(x => x.datos.origen === 'plan'), clave, actualizado: '2026-07-01T00:00:00.000Z' };
  return { b, ana, clave, doc };
}

test('una comida pm| de una persona unificada se aplica con la clave de la conservada y lápida de la vieja', () => {
  const { b, ana, clave, doc } = conAliasPm();
  assert.equal(aplicarDocumento(b, doc), 'degradado');
  const nueva = `pm|${CONSERVADA}|2026-12-03|almuerzo`;
  assert.deepEqual(registros(b).map(r => [r.uid, r.p]), [[nueva, CONSERVADA]]);
  assert.ok(registros(b)[0].actualizado > doc.actualizado, 'se re-estampa');
  assert.deepEqual(docs(b, 'comida').map(x => x.clave), [nueva]);
  assert.deepEqual(filas(b, "SELECT clave, por_alias FROM sync_borrados WHERE tipo = 'comida'"), [{ clave, por_alias: 1 }]);
  assert.ok(clave.includes(ana));
});

test('un borrado de una comida pm| con la clave de la persona unificada borra la fila de la conservada', () => {
  const { b, clave, doc } = conAliasPm();
  aplicarDocumento(b, doc);
  const T = '2099-01-01T00:00:00.000Z';
  assert.equal(aplicarDocumento(b, { tipo: 'comida', clave, actualizado: T, borrado: true, datos: null }), 'degradado');
  assert.equal(registros(b).length, 0);
  const l = filas(b, "SELECT clave FROM sync_borrados WHERE tipo = 'comida' AND clave = ?", `pm|${CONSERVADA}|2026-12-03|almuerzo`);
  assert.equal(l.length, 1);
});
