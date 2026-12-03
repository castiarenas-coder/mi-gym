import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

// Reloj de las marcas de sincronización. Los disparadores llaman a `ahora_sync()`, una función que cada conexión registra en
// openDb. Las pruebas pueden reemplazar el reloj (`fijarReloj(() => milisegundos)`) para que los milisegundos sean controlados
// (y los empates, frecuentes); `fijarReloj(null)` vuelve al reloj real.
let reloj = null;
export function fijarReloj(fn) { reloj = fn; }
// Lo mismo con los uid: las pruebas pueden inyectar un generador con semilla (`fijarUuid(() => '...')`; null = aleatorio).
let generadorUuid = null;
export function fijarUuid(fn) { generadorUuid = fn; }
const ahoraIso = () => new Date(reloj ? reloj() : Date.now()).toISOString();
/** Registra en la conexión las funciones que usan los disparadores (migrar y openDb lo hacen solos). */
export function registrarFunciones(db) {
  // La marca de un cambio nuevo nunca es menor ni igual al último envío de este equipo (los reintentos de marca +1 ms de la
  // sincronización pueden dejar el último envío "en el futuro" del reloj): si no, ese cambio no se subiría jamás.
  let envio = null;
  db.function('ahora_sync', { deterministic: true }, () => {
    const ahora = ahoraIso();
    let ultimo = null;
    try { envio ??= db.prepare("SELECT valor FROM sync_estado WHERE clave = 'ultimo_envio'"); ultimo = envio.get()?.valor ?? null; } catch { envio = null; }
    return ultimo && ahora <= ultimo ? new Date(Date.parse(ultimo) + 1).toISOString() : ahora;
  });
  db.function('uuid_sync', () => (generadorUuid ? generadorUuid() : randomUUID()));
}

// Ayudas para la migración 6 (identidades y marcas de cambio para sincronizar).
const AHORA = '(SELECT ahora_sync())';
// Marca de un cambio sobre una fila que ya la tiene: nunca menor ni igual a la anterior (+1 ms, aritmética exacta de
// SQLite en milisegundos), así una edición local supera siempre a una versión con fecha adelantada y se sube y gana.
const MONOTONO = `MAX(${AHORA}, COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', actualizado, '+0.001 seconds'), ''))`;
// UUID v4 (la función `uuid_sync` se evalúa una vez por fila).
const UUID_V4 = () => 'uuid_sync()';
// Columnas de contenido de cada tabla sincronizada (todas menos `actualizado` y `uid`). El disparador de cambio
// escucha solo estas: un UPDATE que únicamente escribe `actualizado` no lo dispara, así que fijar la marca a mano
// siempre se respeta (aunque el valor sea igual al anterior). Si una migración futura agrega columnas, hay que sumarlas acá.
const COLUMNAS = {
  personas: 'nombre, color, avatar, creada',
  rutinas: 'nombre, dias, descripcion, persona_id',
  sesiones: 'rutina_id, fecha, duracion, nota, dia_id, estado, titulo, fin, persona_id, grupo',
  medidas: 'persona_id, fecha, peso_kg, cintura, pecho, brazo, pierna, grasa_pct',
  perfil: 'persona_id, altura, edad, sexo, actividad, objetivo, fecha_nacimiento',
  favoritos: 'persona_id, ejercicio_id',
  carreras: 'persona_id, inicio, fin, duracion_s, distancia_m, modo, objetivo, plan_id, plan_dia, nota, parciales, recorrido, mejor_5k_s, mejor_10k_s',
  mis_clases_categorias: 'persona_id, nombre, orden',
  mis_clases: 'persona_id, categoria_ref, titulo, youtube_id, minutos, orden',
  nutricion_perfil: 'persona_id, datos',
  nutricion_planes: 'persona_id, semana, semilla, version_catalogo, objetivos, contenido, generado',
  nutricion_alimentos_propios: 'persona_id, nombre, porcion_texto, porcion_g, kcal, prot, carb, grasa',
  nutricion_registro: 'persona_id, fecha, momento, origen, semana, receta_id, alimento_id, propio_uid, nombre, cantidad, unidad, gramos, kcal, prot, carb, grasa, ml, reemplaza',
};
const TRIGGERS_DOCUMENTO = [['personas', 'persona'], ['rutinas', 'rutina'], ['sesiones', 'sesion']];
const TRIGGERS_NATURALES = [
  ['medidas', 'medida', (r) => `p.uid || '|' || ${r}.fecha`, (r) => `persona_id = ${r}.persona_id AND fecha = ${r}.fecha`],
  ['perfil', 'perfil', () => 'p.uid', (r) => `persona_id = ${r}.persona_id`],
  ['favoritos', 'favorito', (r) => `p.uid || '|' || ${r}.ejercicio_id`, (r) => `persona_id = ${r}.persona_id AND ejercicio_id = ${r}.ejercicio_id`],
];
const HIJOS = [
  ['rutina_dias', 'rutinas', (r) => `${r}.rutina_id`],
  ['rutina_ejercicios', 'rutinas', (r) => `(SELECT rutina_id FROM rutina_dias WHERE id = ${r}.dia_id)`],
  ['sesion_ejercicios', 'sesiones', (r) => `${r}.sesion_id`],
  ['series_hechas', 'sesiones', (r) => `${r}.sesion_id`],
];

// Disparadores de un documento propio (uid + actualizado + lápida al borrar). Mismo SQL que la migración 6 genera
// para `sesiones`; la 6 no se toca porque está publicada.
function sqlTriggersDocumento(t, tipo) {
  return `
      CREATE TRIGGER ${t}_uid AFTER INSERT ON ${t} WHEN NEW.uid IS NULL BEGIN
        UPDATE ${t} SET uid = ${UUID_V4(`${t}.id`)} WHERE id = NEW.id;
      END;
      CREATE TRIGGER ${t}_alta AFTER INSERT ON ${t} WHEN NEW.actualizado IS NULL BEGIN
        UPDATE ${t} SET actualizado = ${AHORA} WHERE id = NEW.id;
      END;
      CREATE TRIGGER ${t}_cambio AFTER UPDATE OF ${COLUMNAS[t]} ON ${t} WHEN NEW.actualizado IS OLD.actualizado BEGIN
        UPDATE ${t} SET actualizado = ${MONOTONO} WHERE id = NEW.id;
      END;
      CREATE TRIGGER ${t}_recrea AFTER INSERT ON ${t} WHEN NEW.uid IS NOT NULL BEGIN
        DELETE FROM sync_borrados WHERE tipo = '${tipo}' AND clave = NEW.uid;
      END;
      -- OR IGNORE: en un borrado en cascada la lápida ya la dejó la persona, con su fecha.
      CREATE TRIGGER ${t}_baja AFTER DELETE ON ${t} BEGIN
        INSERT OR IGNORE INTO sync_borrados (tipo, clave, fecha) VALUES ('${tipo}', OLD.uid, ${AHORA});
      END;`;
}

// Disparadores de un documento de clave natural (sin uid propio: la clave se arma con el uid de la persona). Mismo SQL
// que la migración 6 genera para `perfil`, `medidas` y `favoritos`; la 6 no se toca porque está publicada.
function sqlTriggersNatural(t, tipo, claveSql, where) {
  return `
      CREATE TRIGGER ${t}_alta AFTER INSERT ON ${t} WHEN NEW.actualizado IS NULL BEGIN
        UPDATE ${t} SET actualizado = ${AHORA} WHERE ${where('NEW')};
      END;
      CREATE TRIGGER ${t}_cambio AFTER UPDATE OF ${COLUMNAS[t]} ON ${t} WHEN NEW.actualizado IS OLD.actualizado BEGIN
        UPDATE ${t} SET actualizado = ${MONOTONO} WHERE ${where('NEW')};
      END;
      CREATE TRIGGER ${t}_recrea AFTER INSERT ON ${t} BEGIN
        DELETE FROM sync_borrados WHERE tipo = '${tipo}' AND clave = (SELECT ${claveSql('NEW')} FROM personas p WHERE p.id = NEW.persona_id);
      END;
      -- Si la persona ya no existe (borrado en cascada) no hay clave que registrar: su propia lápida cubre todo.
      CREATE TRIGGER ${t}_baja AFTER DELETE ON ${t} BEGIN
        INSERT OR IGNORE INTO sync_borrados (tipo, clave, fecha)
          SELECT '${tipo}', ${claveSql('OLD')}, ${AHORA} FROM personas p WHERE p.id = OLD.persona_id;
      END;`;
}

// Migraciones en orden. Nunca se edita una ya publicada: se agrega una nueva al final.
export const MIGRACIONES = [
  {
    version: 1,
    sql: `
      CREATE TABLE ejercicios (
        id TEXT PRIMARY KEY,
        nombre TEXT NOT NULL,
        nombre_en TEXT NOT NULL DEFAULT '',
        busqueda TEXT NOT NULL DEFAULT '',
        musculo_principal TEXT,
        musculos_sec TEXT NOT NULL DEFAULT '[]',
        equipo TEXT,
        categoria TEXT,
        nivel TEXT,
        fuerza TEXT,
        mecanica TEXT,
        instrucciones TEXT NOT NULL DEFAULT '[]',
        traducido INTEGER NOT NULL DEFAULT 0,
        img_ini TEXT,
        img_fin TEXT,
        media_propia TEXT,
        favorito INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX idx_ejercicios_musculo ON ejercicios(musculo_principal);
      CREATE INDEX idx_ejercicios_equipo ON ejercicios(equipo);

      CREATE TABLE rutinas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nombre TEXT NOT NULL,
        dias TEXT NOT NULL DEFAULT '[]'
      );
      CREATE TABLE rutina_ejercicios (
        rutina_id INTEGER NOT NULL REFERENCES rutinas(id) ON DELETE CASCADE,
        ejercicio_id TEXT NOT NULL REFERENCES ejercicios(id),
        orden INTEGER NOT NULL,
        series INTEGER NOT NULL DEFAULT 3,
        reps TEXT NOT NULL DEFAULT '10',
        descanso_seg INTEGER NOT NULL DEFAULT 90,
        nota TEXT,
        PRIMARY KEY (rutina_id, orden)
      );

      CREATE TABLE sesiones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        rutina_id INTEGER REFERENCES rutinas(id) ON DELETE SET NULL,
        fecha TEXT NOT NULL,
        duracion INTEGER,
        nota TEXT
      );
      CREATE TABLE series_hechas (
        sesion_id INTEGER NOT NULL REFERENCES sesiones(id) ON DELETE CASCADE,
        ejercicio_id TEXT NOT NULL REFERENCES ejercicios(id),
        n INTEGER NOT NULL,
        peso_kg REAL,
        reps INTEGER,
        rpe REAL,
        PRIMARY KEY (sesion_id, ejercicio_id, n)
      );

      CREATE TABLE medidas (
        fecha TEXT PRIMARY KEY,
        peso_kg REAL,
        cintura REAL,
        pecho REAL,
        brazo REAL,
        pierna REAL,
        grasa_pct REAL
      );

      CREATE TABLE perfil (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        altura REAL,
        edad INTEGER,
        sexo TEXT,
        actividad TEXT,
        objetivo TEXT
      );
    `,
  },
  {
    // F3: las rutinas se dividen en días con nombre; los ejercicios cuelgan del día.
    version: 2,
    sql: `
      ALTER TABLE rutinas ADD COLUMN descripcion TEXT NOT NULL DEFAULT '';

      CREATE TABLE rutina_dias (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        rutina_id INTEGER NOT NULL REFERENCES rutinas(id) ON DELETE CASCADE,
        nombre TEXT NOT NULL,
        orden INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX idx_rutina_dias_rutina ON rutina_dias(rutina_id, orden);

      ALTER TABLE rutina_ejercicios RENAME TO rutina_ejercicios_v1;
      CREATE TABLE rutina_ejercicios (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        dia_id INTEGER NOT NULL REFERENCES rutina_dias(id) ON DELETE CASCADE,
        ejercicio_id TEXT NOT NULL REFERENCES ejercicios(id),
        orden INTEGER NOT NULL DEFAULT 0,
        series INTEGER NOT NULL DEFAULT 3,
        reps TEXT NOT NULL DEFAULT '10',
        descanso_seg INTEGER NOT NULL DEFAULT 90,
        nota TEXT
      );
      CREATE INDEX idx_rutina_ejercicios_dia ON rutina_ejercicios(dia_id, orden);

      -- Lo que ya hubiera guardado pasa a un "Día 1" por rutina.
      INSERT INTO rutina_dias (rutina_id, nombre, orden)
        SELECT DISTINCT rutina_id, 'Día 1', 0 FROM rutina_ejercicios_v1;
      INSERT INTO rutina_ejercicios (dia_id, ejercicio_id, orden, series, reps, descanso_seg, nota)
        SELECT d.id, o.ejercicio_id, o.orden, o.series, o.reps, o.descanso_seg, o.nota
        FROM rutina_ejercicios_v1 o JOIN rutina_dias d ON d.rutina_id = o.rutina_id;
      DROP TABLE rutina_ejercicios_v1;

      CREATE TABLE ajustes (
        clave TEXT PRIMARY KEY,
        valor TEXT NOT NULL
      );
    `,
  },
  {
    // F4: sesiones en curso/finalizadas, con los ejercicios que se hicieron en cada una.
    version: 3,
    sql: `
      ALTER TABLE sesiones ADD COLUMN dia_id INTEGER REFERENCES rutina_dias(id) ON DELETE SET NULL;
      ALTER TABLE sesiones ADD COLUMN estado TEXT NOT NULL DEFAULT 'finalizada';
      ALTER TABLE sesiones ADD COLUMN titulo TEXT;
      ALTER TABLE sesiones ADD COLUMN fin TEXT;
      ALTER TABLE series_hechas ADD COLUMN hecha INTEGER NOT NULL DEFAULT 1;

      CREATE TABLE sesion_ejercicios (
        sesion_id INTEGER NOT NULL REFERENCES sesiones(id) ON DELETE CASCADE,
        ejercicio_id TEXT NOT NULL REFERENCES ejercicios(id),
        orden INTEGER NOT NULL DEFAULT 0,
        series_plan INTEGER NOT NULL DEFAULT 0,
        reps_plan TEXT,
        descanso_seg INTEGER NOT NULL DEFAULT 90,
        PRIMARY KEY (sesion_id, ejercicio_id)
      );
      -- Lo que ya hubiera registrado pasa a la tabla nueva.
      INSERT INTO sesion_ejercicios (sesion_id, ejercicio_id, orden, series_plan)
        SELECT sesion_id, ejercicio_id, ROW_NUMBER() OVER (PARTITION BY sesion_id ORDER BY MIN(rowid)) - 1, COUNT(*)
        FROM series_hechas GROUP BY sesion_id, ejercicio_id;

      CREATE INDEX idx_sesiones_fecha ON sesiones(fecha);
      CREATE INDEX idx_series_ejercicio ON series_hechas(ejercicio_id);
      -- Solo una sesión en curso a la vez.
      CREATE UNIQUE INDEX idx_sesion_en_curso ON sesiones(estado) WHERE estado = 'en_curso';
    `,
  },
  {
    // F5: el perfil admite fecha de nacimiento (la edad se calcula sola).
    version: 4,
    sql: `ALTER TABLE perfil ADD COLUMN fecha_nacimiento TEXT;`,
  },
  {
    // F7: varias personas ("perfiles"). Todo lo que había pasa a la persona 1, "Yo".
    version: 5,
    sql: `
      CREATE TABLE personas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nombre TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#c6ff3d',
        avatar TEXT NOT NULL DEFAULT '',
        creada TEXT NOT NULL
      );
      INSERT INTO personas (id, nombre, color, avatar, creada) VALUES (1, 'Yo', '#c6ff3d', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

      ALTER TABLE rutinas ADD COLUMN persona_id INTEGER REFERENCES personas(id) ON DELETE CASCADE;
      UPDATE rutinas SET persona_id = 1;
      CREATE INDEX idx_rutinas_persona ON rutinas(persona_id);

      ALTER TABLE sesiones ADD COLUMN persona_id INTEGER REFERENCES personas(id) ON DELETE CASCADE;
      ALTER TABLE sesiones ADD COLUMN grupo TEXT;
      UPDATE sesiones SET persona_id = 1;
      DROP INDEX idx_sesion_en_curso;
      -- Una sesión en curso por persona (varias personas pueden entrenar a la vez, en grupo).
      CREATE UNIQUE INDEX idx_sesion_en_curso ON sesiones(persona_id) WHERE estado = 'en_curso';
      CREATE INDEX idx_sesiones_persona ON sesiones(persona_id, fecha);
      CREATE INDEX idx_sesiones_grupo ON sesiones(grupo) WHERE grupo IS NOT NULL;

      ALTER TABLE medidas RENAME TO medidas_v4;
      CREATE TABLE medidas (
        persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
        fecha TEXT NOT NULL,
        peso_kg REAL,
        cintura REAL,
        pecho REAL,
        brazo REAL,
        pierna REAL,
        grasa_pct REAL,
        PRIMARY KEY (persona_id, fecha)
      );
      INSERT INTO medidas (persona_id, fecha, peso_kg, cintura, pecho, brazo, pierna, grasa_pct)
        SELECT 1, fecha, peso_kg, cintura, pecho, brazo, pierna, grasa_pct FROM medidas_v4;
      DROP TABLE medidas_v4;

      ALTER TABLE perfil RENAME TO perfil_v4;
      CREATE TABLE perfil (
        persona_id INTEGER PRIMARY KEY REFERENCES personas(id) ON DELETE CASCADE,
        altura REAL,
        edad INTEGER,
        sexo TEXT,
        actividad TEXT,
        objetivo TEXT,
        fecha_nacimiento TEXT
      );
      INSERT INTO perfil (persona_id, altura, edad, sexo, actividad, objetivo, fecha_nacimiento)
        SELECT 1, altura, edad, sexo, actividad, objetivo, fecha_nacimiento FROM perfil_v4;
      DROP TABLE perfil_v4;

      -- Los favoritos pasan a ser de cada persona (la columna vieja de ejercicios queda sin uso).
      CREATE TABLE favoritos (
        persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
        ejercicio_id TEXT NOT NULL REFERENCES ejercicios(id) ON DELETE CASCADE,
        PRIMARY KEY (persona_id, ejercicio_id)
      );
      INSERT INTO favoritos (persona_id, ejercicio_id) SELECT 1, id FROM ejercicios WHERE favorito != 0;

      UPDATE ajustes SET clave = 'plantillas_sembradas:1' WHERE clave = 'plantillas_sembradas';
    `,
  },
  {
    // Cuentas y sincronización: identidad estable (uid) y marca de cambio (actualizado) por documento,
    // más el registro de borrados (lápidas) y el estado de la sincronización.
    version: 6,
    sql: `
      ALTER TABLE personas ADD COLUMN uid TEXT;
      ALTER TABLE personas ADD COLUMN actualizado TEXT;
      ALTER TABLE rutinas ADD COLUMN uid TEXT;
      ALTER TABLE rutinas ADD COLUMN actualizado TEXT;
      ALTER TABLE sesiones ADD COLUMN uid TEXT;
      ALTER TABLE sesiones ADD COLUMN actualizado TEXT;
      ALTER TABLE medidas ADD COLUMN actualizado TEXT;
      ALTER TABLE perfil ADD COLUMN actualizado TEXT;
      ALTER TABLE favoritos ADD COLUMN actualizado TEXT;

      -- UUID v4 a partir de 16 bytes al azar. La subconsulta depende de la fila para evaluarse una vez por fila.
      UPDATE personas SET uid = ${UUID_V4('personas.id')}, actualizado = ${AHORA};
      UPDATE rutinas SET uid = ${UUID_V4('rutinas.id')}, actualizado = ${AHORA};
      UPDATE sesiones SET uid = ${UUID_V4('sesiones.id')}, actualizado = ${AHORA};
      UPDATE medidas SET actualizado = ${AHORA};
      UPDATE perfil SET actualizado = ${AHORA};
      UPDATE favoritos SET actualizado = ${AHORA};

      CREATE UNIQUE INDEX idx_personas_uid ON personas(uid);
      CREATE UNIQUE INDEX idx_rutinas_uid ON rutinas(uid);
      CREATE UNIQUE INDEX idx_sesiones_uid ON sesiones(uid);

      CREATE TABLE sync_borrados (
        tipo TEXT NOT NULL,
        clave TEXT NOT NULL,
        fecha TEXT NOT NULL,
        -- 1 = lápida de la clave vieja de un documento que unificar movió a otra persona (no es un borrado del usuario)
        por_alias INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (tipo, clave)
      );
      CREATE TABLE sync_estado (
        clave TEXT PRIMARY KEY,
        valor TEXT
      );
      -- Personas muertas (borradas aquí o en otro equipo) y desde cuándo; sobrevive a la lápida y sirve para
      -- decidir si un documento hijo que llega sin su persona se descarta o espera a que la persona reviva.
      -- viva = 1: la persona revivió sobre un borrado de esa fecha (lo anterior a ella está muerto); viaja en su documento.
      CREATE TABLE sync_muertas (
        persona TEXT PRIMARY KEY,
        fecha TEXT NOT NULL,
        viva INTEGER NOT NULL DEFAULT 0
      );
      -- Unificar personas es un alias, no un borrado: la persona de origen sigue viva en la nube con unificada_en y
      -- todo lo suyo (también lo que llegue de equipos que aún no se enteraron) pasa a la conservada. datos guarda
      -- nombre, color, avatar y creada de la persona de origen para reconstruir su documento.
      CREATE TABLE sync_alias (
        origen TEXT PRIMARY KEY,
        destino TEXT NOT NULL,
        actualizado TEXT NOT NULL,
        datos TEXT NOT NULL
      );

      ${TRIGGERS_DOCUMENTO.map(([t, tipo]) => `
      CREATE TRIGGER ${t}_uid AFTER INSERT ON ${t} WHEN NEW.uid IS NULL BEGIN
        UPDATE ${t} SET uid = ${UUID_V4(`${t}.id`)} WHERE id = NEW.id;
      END;
      CREATE TRIGGER ${t}_alta AFTER INSERT ON ${t} WHEN NEW.actualizado IS NULL BEGIN
        UPDATE ${t} SET actualizado = ${AHORA} WHERE id = NEW.id;
      END;
      CREATE TRIGGER ${t}_cambio AFTER UPDATE OF ${COLUMNAS[t]} ON ${t} WHEN NEW.actualizado IS OLD.actualizado BEGIN
        UPDATE ${t} SET actualizado = ${MONOTONO} WHERE id = NEW.id;
      END;
      CREATE TRIGGER ${t}_recrea AFTER INSERT ON ${t} WHEN NEW.uid IS NOT NULL BEGIN
        DELETE FROM sync_borrados WHERE tipo = '${tipo}' AND clave = NEW.uid;
      END;
      ${t === 'personas' ? `
      -- Borrar una persona deja lápida de ella y de todo lo suyo con la misma fecha (una sola sentencia: mismo instante),
      -- antes de que el borrado en cascada se lleve los hijos.
      CREATE TRIGGER personas_baja BEFORE DELETE ON personas BEGIN
        INSERT OR REPLACE INTO sync_borrados (tipo, clave, fecha)
          SELECT k.tipo, k.clave, ${AHORA} FROM (
            SELECT 'persona' AS tipo, OLD.uid AS clave
            UNION ALL SELECT 'rutina', uid FROM rutinas WHERE persona_id = OLD.id
            UNION ALL SELECT 'sesion', uid FROM sesiones WHERE persona_id = OLD.id
            UNION ALL SELECT 'medida', OLD.uid || '|' || fecha FROM medidas WHERE persona_id = OLD.id
            UNION ALL SELECT 'perfil', OLD.uid FROM perfil WHERE persona_id = OLD.id
            UNION ALL SELECT 'favorito', OLD.uid || '|' || ejercicio_id FROM favoritos WHERE persona_id = OLD.id
          ) k;
        INSERT OR REPLACE INTO sync_muertas (persona, fecha)
          SELECT clave, fecha FROM sync_borrados WHERE tipo = 'persona' AND clave = OLD.uid;
      END;` : `
      -- OR IGNORE: en un borrado en cascada la lápida ya la dejó la persona, con su fecha.
      CREATE TRIGGER ${t}_baja AFTER DELETE ON ${t} BEGIN
        INSERT OR IGNORE INTO sync_borrados (tipo, clave, fecha) VALUES ('${tipo}', OLD.uid, ${AHORA});
      END;`}`).join('\n')}

      ${TRIGGERS_NATURALES.map(([t, tipo, claveSql, where]) => `
      CREATE TRIGGER ${t}_alta AFTER INSERT ON ${t} WHEN NEW.actualizado IS NULL BEGIN
        UPDATE ${t} SET actualizado = ${AHORA} WHERE ${where('NEW')};
      END;
      CREATE TRIGGER ${t}_cambio AFTER UPDATE OF ${COLUMNAS[t]} ON ${t} WHEN NEW.actualizado IS OLD.actualizado BEGIN
        UPDATE ${t} SET actualizado = ${MONOTONO} WHERE ${where('NEW')};
      END;
      CREATE TRIGGER ${t}_recrea AFTER INSERT ON ${t} BEGIN
        DELETE FROM sync_borrados WHERE tipo = '${tipo}' AND clave = (SELECT ${claveSql('NEW')} FROM personas p WHERE p.id = NEW.persona_id);
      END;
      -- Si la persona ya no existe (borrado en cascada) no hay clave que registrar: su propia lápida cubre todo.
      CREATE TRIGGER ${t}_baja AFTER DELETE ON ${t} BEGIN
        INSERT OR IGNORE INTO sync_borrados (tipo, clave, fecha)
          SELECT '${tipo}', ${claveSql('OLD')}, ${AHORA} FROM personas p WHERE p.id = OLD.persona_id;
      END;`).join('\n')}

      ${HIJOS.map(([t, padre, idPadre]) => ['INSERT', 'UPDATE', 'DELETE'].map(ev => `
      CREATE TRIGGER ${t}_${ev.toLowerCase()}_marca AFTER ${ev} ON ${t} BEGIN
        UPDATE ${padre} SET actualizado = ${MONOTONO} WHERE id = ${idPadre(ev === 'DELETE' ? 'OLD' : 'NEW')};
      END;`).join('\n')).join('\n')}
    `,
  },
  {
    // Running: carreras (documento sincronizado, con recorrido reducido) y sus puntos completos (solo locales).
    version: 7,
    sql: `
      CREATE TABLE carreras (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        uid TEXT,
        persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
        inicio TEXT NOT NULL,
        fin TEXT NOT NULL,
        duracion_s INTEGER NOT NULL,
        distancia_m REAL NOT NULL,
        modo TEXT NOT NULL DEFAULT 'libre',
        objetivo TEXT,
        plan_id TEXT,
        plan_dia INTEGER,
        nota TEXT,
        parciales TEXT NOT NULL DEFAULT '[]',
        recorrido TEXT NOT NULL DEFAULT '[]',
        mejor_5k_s INTEGER,
        mejor_10k_s INTEGER,
        actualizado TEXT
      );
      CREATE UNIQUE INDEX idx_carreras_uid ON carreras(uid);
      CREATE INDEX idx_carreras_persona ON carreras(persona_id, inicio);
      CREATE TABLE carrera_puntos (
        carrera_id INTEGER NOT NULL REFERENCES carreras(id) ON DELETE CASCADE,
        orden INTEGER NOT NULL,
        t INTEGER NOT NULL,
        lat REAL NOT NULL,
        lon REAL NOT NULL,
        precision REAL,
        pausa INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (carrera_id, orden)
      );
      ${sqlTriggersDocumento('carreras', 'carrera')}

      -- Igual que el de la migración 6, con una línea más: las carreras de la persona.
      DROP TRIGGER personas_baja;
      CREATE TRIGGER personas_baja BEFORE DELETE ON personas BEGIN
        INSERT OR REPLACE INTO sync_borrados (tipo, clave, fecha)
          SELECT k.tipo, k.clave, ${AHORA} FROM (
            SELECT 'persona' AS tipo, OLD.uid AS clave
            UNION ALL SELECT 'rutina', uid FROM rutinas WHERE persona_id = OLD.id
            UNION ALL SELECT 'sesion', uid FROM sesiones WHERE persona_id = OLD.id
            UNION ALL SELECT 'carrera', uid FROM carreras WHERE persona_id = OLD.id
            UNION ALL SELECT 'medida', OLD.uid || '|' || fecha FROM medidas WHERE persona_id = OLD.id
            UNION ALL SELECT 'perfil', OLD.uid FROM perfil WHERE persona_id = OLD.id
            UNION ALL SELECT 'favorito', OLD.uid || '|' || ejercicio_id FROM favoritos WHERE persona_id = OLD.id
          ) k;
        INSERT OR REPLACE INTO sync_muertas (persona, fecha)
          SELECT clave, fecha FROM sync_borrados WHERE tipo = 'persona' AND clave = OLD.uid;
      END;

      -- La versión anterior ignoró los 'carrera' que hubiera en la nube y su cursor los pasó de largo: se vuelve a bajar todo.
      DELETE FROM sync_estado WHERE clave IN ('cursor', 'eco', 'pendientes', 'rechazados');
    `,
  },
  {
    // Clases en video: categorías y clases propias de cada persona (documentos sincronizados). Las de Rumbo viven en la nube.
    version: 8,
    sql: `
      CREATE TABLE mis_clases_categorias (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        uid TEXT,
        persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
        nombre TEXT NOT NULL,
        orden INTEGER NOT NULL DEFAULT 0,
        actualizado TEXT
      );
      CREATE UNIQUE INDEX idx_mis_clases_categorias_uid ON mis_clases_categorias(uid);
      CREATE INDEX idx_mis_clases_categorias_persona ON mis_clases_categorias(persona_id, orden);
      CREATE TABLE mis_clases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        uid TEXT,
        persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
        categoria_ref TEXT NOT NULL,
        titulo TEXT NOT NULL,
        youtube_id TEXT NOT NULL,
        minutos INTEGER,
        orden INTEGER NOT NULL DEFAULT 0,
        actualizado TEXT
      );
      CREATE UNIQUE INDEX idx_mis_clases_uid ON mis_clases(uid);
      CREATE INDEX idx_mis_clases_persona ON mis_clases(persona_id, orden);
      ${sqlTriggersDocumento('mis_clases_categorias', 'clase_categoria')}
      ${sqlTriggersDocumento('mis_clases', 'clase')}

      -- Igual que el de la migración 7, con las clases propias de la persona.
      DROP TRIGGER personas_baja;
      CREATE TRIGGER personas_baja BEFORE DELETE ON personas BEGIN
        INSERT OR REPLACE INTO sync_borrados (tipo, clave, fecha)
          SELECT k.tipo, k.clave, ${AHORA} FROM (
            SELECT 'persona' AS tipo, OLD.uid AS clave
            UNION ALL SELECT 'rutina', uid FROM rutinas WHERE persona_id = OLD.id
            UNION ALL SELECT 'sesion', uid FROM sesiones WHERE persona_id = OLD.id
            UNION ALL SELECT 'carrera', uid FROM carreras WHERE persona_id = OLD.id
            UNION ALL SELECT 'clase_categoria', uid FROM mis_clases_categorias WHERE persona_id = OLD.id
            UNION ALL SELECT 'clase', uid FROM mis_clases WHERE persona_id = OLD.id
            UNION ALL SELECT 'medida', OLD.uid || '|' || fecha FROM medidas WHERE persona_id = OLD.id
            UNION ALL SELECT 'perfil', OLD.uid FROM perfil WHERE persona_id = OLD.id
            UNION ALL SELECT 'favorito', OLD.uid || '|' || ejercicio_id FROM favoritos WHERE persona_id = OLD.id
          ) k;
        INSERT OR REPLACE INTO sync_muertas (persona, fecha)
          SELECT clave, fecha FROM sync_borrados WHERE tipo = 'persona' AND clave = OLD.uid;
      END;

      -- La versión anterior ignoró los 'clase' y 'clase_categoria' que hubiera en la nube y su cursor los pasó de largo: se vuelve a bajar todo.
      DELETE FROM sync_estado WHERE clave IN ('cursor', 'eco', 'pendientes', 'rechazados');
    `,
  },
  {
    // Nutrición: cuestionario (uno por persona) y planes semanales (uno por persona y semana). Documentos sincronizados de
    // clave natural, como `perfil`: `nutri_perfil` por uid de la persona y `nutri_plan` por uid de la persona + semana.
    version: 9,
    sql: `
      CREATE TABLE nutricion_perfil (
        persona_id INTEGER PRIMARY KEY REFERENCES personas(id) ON DELETE CASCADE,
        datos TEXT NOT NULL,
        actualizado TEXT
      );
      CREATE TABLE nutricion_planes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
        semana TEXT NOT NULL,
        semilla INTEGER NOT NULL,
        version_catalogo INTEGER NOT NULL,
        objetivos TEXT NOT NULL,
        contenido TEXT NOT NULL,
        generado TEXT NOT NULL,
        actualizado TEXT,
        UNIQUE (persona_id, semana)
      );
      ${sqlTriggersNatural('nutricion_perfil', 'nutri_perfil', () => 'p.uid', (r) => `persona_id = ${r}.persona_id`)}
      ${sqlTriggersNatural('nutricion_planes', 'nutri_plan', (r) => `p.uid || '|' || ${r}.semana`,
        (r) => `persona_id = ${r}.persona_id AND semana = ${r}.semana`)}

      -- Igual que el de la migración 8, con el cuestionario y los planes de nutrición de la persona.
      DROP TRIGGER personas_baja;
      CREATE TRIGGER personas_baja BEFORE DELETE ON personas BEGIN
        INSERT OR REPLACE INTO sync_borrados (tipo, clave, fecha)
          SELECT k.tipo, k.clave, ${AHORA} FROM (
            SELECT 'persona' AS tipo, OLD.uid AS clave
            UNION ALL SELECT 'rutina', uid FROM rutinas WHERE persona_id = OLD.id
            UNION ALL SELECT 'sesion', uid FROM sesiones WHERE persona_id = OLD.id
            UNION ALL SELECT 'carrera', uid FROM carreras WHERE persona_id = OLD.id
            UNION ALL SELECT 'clase_categoria', uid FROM mis_clases_categorias WHERE persona_id = OLD.id
            UNION ALL SELECT 'clase', uid FROM mis_clases WHERE persona_id = OLD.id
            UNION ALL SELECT 'medida', OLD.uid || '|' || fecha FROM medidas WHERE persona_id = OLD.id
            UNION ALL SELECT 'perfil', OLD.uid FROM perfil WHERE persona_id = OLD.id
            UNION ALL SELECT 'favorito', OLD.uid || '|' || ejercicio_id FROM favoritos WHERE persona_id = OLD.id
            UNION ALL SELECT 'nutri_perfil', OLD.uid FROM nutricion_perfil WHERE persona_id = OLD.id
            UNION ALL SELECT 'nutri_plan', OLD.uid || '|' || semana FROM nutricion_planes WHERE persona_id = OLD.id
          ) k;
        INSERT OR REPLACE INTO sync_muertas (persona, fecha)
          SELECT clave, fecha FROM sync_borrados WHERE tipo = 'persona' AND clave = OLD.uid;
      END;

      -- Una versión anterior ignoró los 'nutri_perfil' y 'nutri_plan' que hubiera en la nube y su cursor los pasó de largo: se vuelve a bajar todo.
      DELETE FROM sync_estado WHERE clave IN ('cursor', 'eco', 'pendientes', 'rechazados');
    `,
  },
  {
    // Nutrición 0.7: registro de lo comido (tipo `comida`) y alimentos libres de cada persona (tipo `alimento_propio`). Los dos tienen
    // uid; el de las comidas del plan es fijo (`pm|<uid persona>|<fecha>|<momento>`) para que dos equipos lleguen a una sola fila.
    version: 10,
    sql: `
      CREATE TABLE nutricion_alimentos_propios (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        uid TEXT,
        persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
        nombre TEXT NOT NULL,
        porcion_texto TEXT,
        porcion_g REAL,
        kcal REAL NOT NULL,
        prot REAL,
        carb REAL,
        grasa REAL,
        actualizado TEXT
      );
      CREATE UNIQUE INDEX idx_nutricion_alimentos_propios_uid ON nutricion_alimentos_propios(uid);
      CREATE INDEX idx_nutricion_alimentos_propios_persona ON nutricion_alimentos_propios(persona_id);
      CREATE TABLE nutricion_registro (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        uid TEXT,
        persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
        fecha TEXT NOT NULL,
        momento TEXT,
        origen TEXT NOT NULL,
        semana TEXT,
        receta_id TEXT,
        alimento_id TEXT,
        propio_uid TEXT,
        nombre TEXT NOT NULL,
        cantidad REAL,
        unidad TEXT,
        gramos REAL,
        kcal REAL NOT NULL,
        prot REAL,
        carb REAL,
        grasa REAL,
        ml REAL,
        reemplaza TEXT,
        actualizado TEXT
      );
      CREATE UNIQUE INDEX idx_nutricion_registro_uid ON nutricion_registro(uid);
      CREATE INDEX idx_nutricion_registro_persona ON nutricion_registro(persona_id, fecha);
      ${sqlTriggersDocumento('nutricion_alimentos_propios', 'alimento_propio')}
      ${sqlTriggersDocumento('nutricion_registro', 'comida')}

      -- Igual que el de la migración 9, con los alimentos propios y el registro de la persona.
      DROP TRIGGER personas_baja;
      CREATE TRIGGER personas_baja BEFORE DELETE ON personas BEGIN
        INSERT OR REPLACE INTO sync_borrados (tipo, clave, fecha)
          SELECT k.tipo, k.clave, ${AHORA} FROM (
            SELECT 'persona' AS tipo, OLD.uid AS clave
            UNION ALL SELECT 'rutina', uid FROM rutinas WHERE persona_id = OLD.id
            UNION ALL SELECT 'sesion', uid FROM sesiones WHERE persona_id = OLD.id
            UNION ALL SELECT 'carrera', uid FROM carreras WHERE persona_id = OLD.id
            UNION ALL SELECT 'clase_categoria', uid FROM mis_clases_categorias WHERE persona_id = OLD.id
            UNION ALL SELECT 'clase', uid FROM mis_clases WHERE persona_id = OLD.id
            UNION ALL SELECT 'medida', OLD.uid || '|' || fecha FROM medidas WHERE persona_id = OLD.id
            UNION ALL SELECT 'perfil', OLD.uid FROM perfil WHERE persona_id = OLD.id
            UNION ALL SELECT 'favorito', OLD.uid || '|' || ejercicio_id FROM favoritos WHERE persona_id = OLD.id
            UNION ALL SELECT 'nutri_perfil', OLD.uid FROM nutricion_perfil WHERE persona_id = OLD.id
            UNION ALL SELECT 'nutri_plan', OLD.uid || '|' || semana FROM nutricion_planes WHERE persona_id = OLD.id
            UNION ALL SELECT 'alimento_propio', uid FROM nutricion_alimentos_propios WHERE persona_id = OLD.id
            UNION ALL SELECT 'comida', uid FROM nutricion_registro WHERE persona_id = OLD.id
          ) k;
        INSERT OR REPLACE INTO sync_muertas (persona, fecha)
          SELECT clave, fecha FROM sync_borrados WHERE tipo = 'persona' AND clave = OLD.uid;
      END;

      -- Una versión anterior ignoró los 'comida' y 'alimento_propio' que hubiera en la nube y su cursor los pasó de largo: se vuelve a bajar todo.
      DELETE FROM sync_estado WHERE clave IN ('cursor', 'eco', 'pendientes', 'rechazados');
    `,
  },
];

export function versionActual(db) {
  return db.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM schema_version').get().v;
}

export function migrar(db, migraciones = MIGRACIONES) {
  registrarFunciones(db);
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY, aplicada TEXT NOT NULL)');
  const actual = versionActual(db);
  for (const m of [...migraciones].sort((a, b) => a.version - b.version)) {
    if (m.version <= actual) continue;
    db.exec('BEGIN');
    try {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_version (version, aplicada) VALUES (?, ?)').run(m.version, new Date().toISOString());
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  return versionActual(db);
}

export function openDb(file = process.env.MI_GYM_DB || path.resolve('data', 'mi_gym.db')) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000'); // dos arranques casi simultaneos esperan en vez de fallar
  db.exec('PRAGMA foreign_keys = ON');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  migrar(db);
  return db;
}
