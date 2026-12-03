# Nutrición 0.7: registro de lo que se come (diseño)

Fecha: 2026-12-03. Segunda entrega de Nutrición prevista en `docs/superpowers/plans/2026-12-02-hoja-de-ruta-mejoras.md`. Se apoya en la 0.6 (`docs/superpowers/specs/2026-12-02-nutricion-0-6-design.md`), que ya está publicada.

## Intención

Hoy la app arma un plan semanal, pero no sabe qué comió la persona. La 0.7 agrega el registro diario:

- **Simple y rápido:** tildar las comidas del plan, cambiar una por otra equivalente y sumar extras.
- **Detallado, para quien quiere contar:** alimentos con gramos o porciones y el total del día contra la meta.
- **Agua.**
- **Alimentos libres:** comidas que no están en el catálogo, como pizza de la esquina, un alfajor de marca o el plato de la abuela, se cargan con nombre y calorías y quedan guardadas para reusarlas.

## Objetivos

- Que registrar el día lleve pocos toques en el modo simple.
- Que la pantalla Hoy muestre lo consumido contra la meta: un anillo de calorías, barras de macros y el agua.
- Que el registro funcione sin conexión y viaje entre equipos con la sincronización Pro sin pisarse.
- Que un registro viejo no cambie aunque cambie el catálogo o se borre un alimento libre.

## No objetivos

- La lista de compras, el historial semanal y el peso objetivo en Progreso: van en la 0.8.
- Exportar a CSV: va en la 0.8.
- Escanear códigos de barras, sacar fotos de la comida o llevar un diario de ánimo.
- Recalcular el plan según lo que se comió.

## Anti-objetivos

- Que el registro reemplace o modifique el plan semanal. El plan queda igual y lo que se registra va aparte.
- Mensajes que culpen o presionen, como "te pasaste", "mal" o rojo agresivo. El tono es informativo.
- Que una 0.6 pise o borre registros al sincronizar.

## Enfoques considerados

- **Una fila por evento, con valores copiados, en tablas por persona que viajan con la sincronización (elegido).** Es el mismo patrón que las sesiones, las carreras y las clases propias.
- **Guardar solo totales por día:** descartado. Pierde el detalle y dos equipos se pisarían.
- **Calcular siempre desde el catálogo:** descartado. Un cambio del catálogo alteraría registros viejos.

Decisiones del dueño: registro en dos modos (simple y detallado), Nutrición gratis (Pro solo suma la sincronización) y **alimentos libres guardados para reusar** (opción B).

## Diseño

### 1. Datos (migración 10 en `server/db.js`, sincronizada)

| Tabla | Tipo de sync | Clave | RANGO |
|---|---|---|---|
| `nutricion_alimentos_propios (id INTEGER PRIMARY KEY, uid TEXT, persona_id → personas ON DELETE CASCADE, nombre TEXT NOT NULL, porcion_texto TEXT, porcion_g REAL, kcal REAL NOT NULL, prot REAL, carb REAL, grasa REAL, actualizado TEXT)` | `alimento_propio` (CON_UID) | uid | 2 |
| `nutricion_registro (id INTEGER PRIMARY KEY, uid TEXT, persona_id → personas ON DELETE CASCADE, fecha TEXT NOT NULL, momento TEXT, origen TEXT NOT NULL, semana TEXT, receta_id TEXT, alimento_id TEXT, propio_uid TEXT, nombre TEXT NOT NULL, cantidad REAL, unidad TEXT, gramos REAL, kcal REAL NOT NULL, prot REAL, carb REAL, grasa REAL, ml REAL, reemplaza TEXT, actualizado TEXT)` | `comida` (CON_UID) | uid | 2 |

**Valores de `origen`:**
- `plan`: la comida del plan tildada.
- `cambio`: comió otra receta en lugar de la del plan. `reemplaza` guarda la receta del plan.
- `alimento`: modo detallado.
- `propio`: un alimento libre.
- `agua`: solo usa `ml`.

**Valores copiados:** `nombre`, `kcal`, `prot`, `carb` y `grasa` se guardan al registrar. Si el catálogo o el alimento libre cambian después, el registro no cambia.

**Unidades:** `unidad` es `'g'` o `'porcion'`. En el modo detallado, `cantidad` son los gramos o las porciones, según la unidad.

**Migración**, igual que las migraciones 8 y 9:
- `COLUMNAS`;
- `sqlTriggersDocumento` (las dos tablas tienen `uid`);
- recrear `personas_baja` sumando los tipos `alimento_propio` y `comida`;
- `DELETE FROM sync_estado WHERE clave IN ('cursor','eco','pendientes','rechazados')`.

**Sincronización y respaldo:**
- En `documentos.js`: tipos, lectores, `cambiosLocales`, manejadores con `personaOReviva` y todas las listas de tablas, incluidas las de unificar personas y alias.
- En `motor.js`: `RANGO`.
- En `respaldo.js`: `TABLAS_USUARIO` y la lista de `persona_id`.
- Las versiones viejas ignoran los tipos nuevos.

**Borrar** un registro o un alimento libre deja una lápida, como el resto de los datos.

### 2. API (en `server/routes/nutricion.js`)

**Registro del día:**
- `GET /registro?fecha=AAAA-MM-DD` devuelve `{ fecha, items: Registro[], totales: {kcal,prot,carb,grasa,ml}, objetivos: {kcal,prot,carb,grasa,agua_ml}|null, plan_del_dia: Comida[]|null }`. El plan del día sale del plan guardado de esa semana, si existe; nunca arma uno nuevo.
- `POST /registro` crea un registro. Valida según `origen`:
  - `plan`: hace falta `semana`, `fecha` y `momento`. Los valores salen del plan guardado: el cliente no los inventa.
  - `cambio`: hace falta `receta_id` y `momento`. El servidor escala la receta a las calorías de la comida del plan.
  - `alimento`: hace falta `alimento_id`, `cantidad` y `unidad`. El servidor calcula con `por100` del catálogo.
  - `propio`: hace falta `propio_uid` y `cantidad` (en porciones de ese alimento).
  - `agua`: hace falta `ml` entre 50 y 2000.
  - Devuelve 201 con el registro.
- `PATCH /registro/:uid` cambia `cantidad`, `unidad` o `momento` y recalcula los valores. Para `plan` y `cambio` solo cambia el momento.
- `DELETE /registro/:uid`.
- `GET /cambios?semana=&fecha=&momento=` devuelve hasta 3 recetas equivalentes para cambiar esa comida. Usa `candidatas` y `escalar` del motor con las mismas restricciones y alergias, sin aflojarlas nunca, escaladas a las calorías de la comida del plan. Cada una muestra nombre, foto, kcal y porciones.

**Alimentos libres:**
- `GET /propios` lista los de la persona.
- `POST /propios` crea uno con `{ nombre (1–60), kcal por porción (1–3000), porcion_texto? (máx. 40), porcion_g? (1–2000), prot?, carb?, grasa? (0–300 g) }`.
- `PATCH /propios/:uid` y `DELETE /propios/:uid`. Borrar un alimento libre no toca los registros ya hechos.

**Reglas generales:**
- Todo va limitado a `req.persona`, y un uid de otra persona da 404.
- `fecha` va como `AAAA-MM-DD`. No se aceptan fechas futuras más allá de mañana, ni anteriores a 1 año.
- Una persona **bloqueada** (menor de edad, embarazo, condición) **igual puede registrar**, como dice la 0.6 ("queda el registro libre"). `objetivos` vuelve `null` y no se muestran metas.
- Después de cada escritura se llama a `alFinalizar` para que salga la sincronización.

### 3. Pantallas (cliente)

**Hoy** (`/nutricion`):
- **Anillo del día:** calorías consumidas contra la meta (SVG propio).
- **Barras de macros:** consumido contra meta.
- **Agua:** ml contra la meta, con el botón **"+ 250 ml"** y un botón para deshacer el último.
- **Cada comida del plan:**
  - un check **"Comí esto"** que registra `origen: plan` y se destilda borrando ese registro;
  - **"Cambiar"**, que abre un diálogo con 3 equivalentes;
  - **"+ Extra"**.
  - Si la comida se cambió, se muestra lo que comió con la nota "en lugar de …".
- **"Otros registros del día":** extras, alimentos y alimentos libres, cada uno con opción de borrar.
- **Interruptor "Modo detallado"**, que la app recuerda por persona en el equipo:
  - En modo simple, "+ Extra" abre un buscador con porciones caseras.
  - En modo detallado, el buscador permite gramos o porciones y muestra el total en vivo.
- **Sin plan o bloqueado:** igual se muestra el registro libre del día, con totales y sin metas.

**Registrar** (`/nutricion/registrar?momento=`): buscador de alimentos del catálogo y de alimentos libres. Busca sin importar los acentos y muestra primero los alimentos libres y los usados hace poco. Elegís cantidad y momento y guardás.

**Mis alimentos** (`/nutricion/mis-alimentos`): lista de alimentos libres con crear, editar y borrar. Desde el buscador hay un atajo: "No lo encuentro: crear alimento".

**Días anteriores:** flechas para ir al día anterior y al siguiente en Hoy, hasta 7 días hacia atrás. En días sin plan se ve solo el registro.

### 4. Tono y textos fijos

- **Botones y etiquetas:** "Comí esto", "Cambiar", "+ Extra", "+ 250 ml", "Modo detallado", "Mis alimentos", "No lo encuentro: crear alimento", "en lugar de".
- **Pasarse de la meta:** se muestra en el color de aviso de los tokens, con el texto "Pasaste tu meta de hoy por N kcal". Nunca con "mal", "exceso" ni rojo de peligro.
- **Aviso de salud:** el aviso fijo de la 0.6 sigue al pie.

## Restricciones

- Textos en español rioplatense, sin "dieta" ni "tratamiento". Commits convencionales en español sin atribución. Se respetan los finales de línea: `App.tsx` es CRLF.
- Desarrollo guiado por pruebas, con `npm test`, `npm --prefix client test` y `npm run build`.
- Pruebas obligatorias:
  - migración 10 desde la v9 con datos;
  - ida y vuelta de la sync para los dos tipos nuevos, incluido el caso de un equipo que se actualiza tarde;
  - lápidas al borrar una persona;
  - unificar personas mueve los registros;
  - totales del día;
  - valores copiados que no cambian si cambia el catálogo;
  - "Cambiar" nunca ofrece recetas que violen restricciones o alergias;
  - una persona bloqueada registra sin metas;
  - aislamiento entre personas.
- No se publica sin el OK del dueño.

## Precisiones (decisiones de Claude, revisables por el dueño)

1. **Si el plan se rearma:** las comidas tildadas o cambiadas se buscan por `semana + fecha + momento`. Si el plan se rearma después de tildar, el registro conserva sus valores. Si en Hoy no coincide la receta tildada con la del plan actual, lo anotado se muestra con la nota "(versión anterior del plan)". No se bloquea rearmar el plan.
2. **Un solo registro por comida del plan:** los registros `plan` y `cambio` usan un uid fijo, `pm|<uid persona>|<fecha>|<momento>`. Si dos equipos tildan la misma comida, se llega a un solo registro (gana el más nuevo) y no se cuenta doble. Cambiar una comida ya tildada reemplaza ese registro y destildar lo borra (deja lápida). Los demás registros usan un uid al azar.
3. **Fecha:** `fecha` es la fecha local del equipo que registra. El servidor acepta desde un año atrás hasta mañana, según su fecha local. La pantalla navega solo 7 días hacia atrás.
4. **Metas sin plan:**
   - Si la persona no está bloqueada y terminó el cuestionario, `objetivos` sale de `objetivos()` del motor con su perfil, aunque esa semana no tenga plan. Así el anillo y el agua tienen meta.
   - Si está bloqueada o le falta el cuestionario, `objetivos` es `null`: se ven solo los totales, sin metas.
5. **Cambiar:**
   - La receta se escala a las calorías de la comida del plan, y los macros salen de lo que da la receta escalada.
   - Se excluyen la receta actual y las que ya están en el plan de ese día.
   - Si hay menos de 3 equivalentes se muestran las que haya. Con ninguna aparece el texto "No encontramos otra opción con tus restricciones".
   - Se puede cambiar una comida ya tildada (reemplaza el registro).
6. **Alimentos libres en gramos:** solo se pueden registrar en gramos si tienen `porcion_g`; si no, solo por porciones. `PATCH /registro` recalcula proporcionalmente desde los valores guardados en el mismo registro (nuevo = viejo × cantidad nueva / cantidad vieja, pasando por `gramos` si cambia la unidad). Nunca usa el alimento libre actual, para que editarlo o borrarlo no cambie registros viejos.
7. **Sin origen `extra`:** se simplifica. Los extras son registros `alimento` o `propio` con `momento`. En el modo detallado el momento es opcional; si queda vacío, el registro va a "Otros registros del día". Valores finales de `origen`: `plan`, `cambio`, `alimento`, `propio`, `agua`.
8. **Agua:** no hay tope diario. "Deshacer" borra el registro de agua más reciente de ese día, el de mayor `actualizado`.
9. **Respaldos viejos:** un respaldo anterior a la 0.7 se restaura con las dos tablas nuevas vacías. Hay una prueba para eso.

## Qué queda para quien construye

- La estructura de componentes.
- El diseño visual del anillo, siguiendo los tokens actuales.
- El orden de los resultados del buscador, más allá de "libres y recientes primero".
- Los textos de ayuda no fijados acá.
- Cómo se recuerda el modo detallado, con `localStorage` por persona en el equipo.
