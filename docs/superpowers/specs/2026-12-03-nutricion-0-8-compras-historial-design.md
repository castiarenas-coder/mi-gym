# Nutrición 0.8: lista de compras, historial, peso objetivo y CSV (diseño)

Fecha: 2026-12-03. Es la tercera entrega de Nutrición prevista en `docs/superpowers/plans/2026-12-02-hoja-de-ruta-mejoras.md`. Se apoya en la 0.6 (plan semanal, `docs/superpowers/specs/2026-12-02-nutricion-0-6-design.md`) y en la 0.7 (registro, `docs/superpowers/specs/2026-12-03-nutricion-0-7-registro-design.md`), las dos publicadas.

## Intención

La app arma un plan y deja anotar lo que se come, pero no ayuda a **comprar** lo del plan ni a **ver cómo vienen las semanas**. La 0.8 cierra ese ciclo:

- **Lista de compras** que sirva en el súper. Las cantidades van en unidades de compra ("Arroz 400 g (crudo)", "Huevos: 6", "Leche 1,5 L"), no en gramos cocidos.
- **Historial semanal** de lo anotado contra la meta.
- **Peso objetivo** como línea en el gráfico de peso de Progreso.
- **Exportar el registro** a CSV, para la persona o su nutricionista.

El dueño eligió la opción "para comprar" (B) en lugar de mostrar los gramos tal cual el plan (A).

## Objetivos

- Que la lista se pueda llevar al súper sin hacer cuentas: agrupada por góndola, redondeada a lo que se compra y con tildes.
- Que el historial muestre en una mirada si la persona viene cumpliendo: días anotados, calorías promedio contra la meta y proteína promedio.
- Que el CSV abra bien en Excel en español y en Google Sheets.
- Que todo funcione sin conexión, igual en la PC y en el celular.

## No objetivos

- Lista de compras desde el registro o desde los cambios: la lista sale del plan guardado tal como está.
- Precios, supermercados o compra en línea.
- Sincronizar los tildes de la lista entre equipos.
- Gráficos de macros por día en el historial (solo calorías por día; proteína como promedio semanal).
- Recetas destacadas (0.9).

## Anti-objetivos

- Una lista con cantidades absurdas, como "0,3 huevos" o "37 g de leche". Si un número no sirve para comprar, la lista falló aunque sume bien.
- Mostrarle a una persona bloqueada o con el cuestionario incompleto datos del plan (sigue la regla de la 0.7: `planNoVisible`).
- Un CSV que Excel abra con tildes rotas o todo en una sola columna.
- Perder o modificar datos: la 0.8 solo lee.

## Restricciones

- **Sin migración nueva y sin cambios en la nube.** El peso objetivo ya existe como `peso_objetivo` en `nutricion_perfil.datos` (20–400 kg, opcional).
- **Las cuentas las hace el servidor** (funciones puras con `node:test`), como en la 0.6 y la 0.7.
- **El catálogo vive en `server/nutricion/alimentos.json`.** Los datos de compra se agregan ahí y los valida `cargarCatalogo` al arrancar.
- **Mantener los finales de línea** de cada archivo (algunos del cliente son CRLF). Commits convencionales, sin atribución de IA.
- **Español rioplatense** en toda la interfaz, sin promesas de salud (plan "orientativo").

## Enfoques considerados

1. **El servidor calcula lista e historial (elegido).** Nuevos endpoints leen el plan guardado, el catálogo y el registro y devuelven todo armado. El catálogo ya está en el servidor, las reglas de redondeo quedan probadas en un solo lugar y la PC y el celular muestran lo mismo.
2. **La app calcula.** Habría que mandarle el catálogo completo con los datos de compra y duplicar reglas en TypeScript. Se descartó.
3. **Mostrar los gramos del plan tal cual (opción A).** Era lo más rápido, pero "Arroz cocido 900 g" no sirve en el súper. El dueño eligió B.

## Diseño

### 1. Datos de compra en el catálogo

Cada uno de los 117 alimentos de `alimentos.json` gana un campo obligatorio `compra`:

```json
"compra": { "gondola": "almacen", "factor": 0.4, "unidad": "g", "paso": 100, "nombre": "Arroz" }
```

- **`gondola`:** dónde se compra. Valores: `verduleria`, `carniceria`, `pescaderia`, `lacteos`, `almacen`, `panaderia`, `bebidas`. El orden de las góndolas en la lista sigue ese mismo orden.
- **`factor`:** gramos que se compran por cada gramo del plan. `1` para lo que se compra igual que se come. Menos de 1 para lo cocido: arroz y fideos ~0,4, legumbres ~0,4, papa hervida 1. Más de 1 si hay desperdicio: carne con hueso, fruta con cáscara si corresponde.
- **`unidad`:** cómo se compra.
  - `g`: por peso. Se redondea hacia arriba a `paso` gramos. Se muestra en g o, desde 1000 g, en kg con una coma decimal ("1,5 kg").
  - `ml`: por volumen, para leche y bebidas. Lleva `ml_por_g` si la densidad no es 1. Redondea a `paso` ml, y desde 1000 se muestra en L.
  - `u`: por unidad, para huevos, frutas y verduras enteras, pan y latas. Lleva `g_unidad`, el peso de una unidad, y se redondea hacia arriba a unidades enteras. En verduras y frutas se agrega el peso aproximado: "Tomate: 3 (~450 g)".
- **`nombre`:** nombre para la lista, sin "(cocido)" ni "(escurrido)". Si falta, se usa el `nombre` del alimento.
- **Opcional `envase`:** `{ "texto": "paquete de 500 g", "g": 500 }`. Si está, se agrega cuántos envases cubren la cantidad: "Arroz 400 g (crudo), 1 paquete de 500 g".

- **Envase:** se calcula sobre la cantidad ya redondeada por `paso` o unidades.

**Mínimo comprable:** nunca menos de un `paso` ni de una unidad.

**Despensa** (*decisión de diseño*): los alimentos que se usan en cantidades chicas o que no tienen una cantidad de compra natural van en un bloque final "Seguro ya tenés", con el nombre solo y sin cantidad. Por ejemplo: aceites, edulcorante, infusiones (mate cocido, té, café) y condimentos. Se marcan con `compra.despensa: true` y entonces no llevan `factor`, `unidad` ni `paso`. Va adentro de `compra` a propósito, para no confundirlo con el campo `basico` que ya existe. `basico` significa "viene tildado en el cuestionario" y no tiene nada que ver con esto. Para una infusión, `nombre` dice lo que se compra ("Yerba o saquitos de mate cocido").

`cargarCatalogo` valida cada `compra`: góndola válida, y si no es despensa, `factor` entre 0,2 y 3, `paso` > 0, `g_unidad` > 0 si la unidad es `u`, y `ml_por_g` > 0 si está. Si un alimento no tiene `compra`, el servidor no arranca, como pasa hoy con los demás campos obligatorios. No hace falta subir `VERSION_CATALOGO`, porque los planes guardados no cambian.

**Carga de datos:** los valores los carga el implementador con criterio prudente, tomados del uso común en Argentina (rendimientos de cocción estándar y envases habituales). Se agregan como columnas a `docs/nutricion/catalogo-revision.csv` para que el dueño los revise.

### 2. Lista de compras

**Servidor.** `server/nutricion/compras.js` es puro: recibe el contenido del plan, el catálogo y un rango de fechas, y devuelve la lista. Expone `GET /api/nutricion/compras?semana=AAAA-MM-DD&desde=AAAA-MM-DD`.

- `semana` es el lunes del plan. `desde` es opcional, va dentro de esa semana y por defecto es el lunes. La app manda hoy si la semana es la actual.
- Suma los `g` de cada `items[]` de las comidas con `fecha >= desde`, agrupando por `alimento_id`.
- Pasa cada total por `compra` y agrupa por góndola.
- Si no hay plan guardado para esa semana, responde 404 "Todavía no armaste el plan de esa semana". No genera un plan, porque generar es `POST /planes`.
- Si `planNoVisible`, responde exactamente lo mismo que `/cambios` en la 0.7: el mismo código y el mismo cuerpo. Conviene sacar ese chequeo a una función compartida.
- La lista usa el plan guardado aunque la persona haya registrado cambios. Esto ya lo aprobó el dueño. Si alguien reemplazó una receta, la lista igual incluye los ingredientes de la original.
- Respuesta:
  `{ semana, desde, dias: n, gondolas: [{ gondola, titulo, items: [{ alimento_id, nombre, cantidad_texto, detalle_texto?, gramos_plan }] }], despensa: [{ alimento_id, nombre }] }`.
  `cantidad_texto` es lo que se ve ("400 g (crudo)", "6", "1,5 L"). `detalle_texto` es el envase o el peso aproximado. Dentro de cada góndola los items van en orden alfabético sin importar los acentos.

**App.** Hay una página nueva, `/nutricion/compras`, con enlaces desde Hoy (junto a "Ver la semana") y desde Semana.

- Arriba hay un interruptor **"Desde hoy" / "Toda la semana"**. Por defecto es "Desde hoy" si la semana es la actual. Si se mira una semana que no es la actual, siempre es la semana entera.
- Las secciones van por góndola. Cada item tiene una tilde, y lo tildado baja al final de su sección, tachado.
- Los tildes se guardan en `localStorage` con la clave `rf-nutri-compras-<personaId>-<semana>`, un arreglo JSON de `alimento_id`. Siguen el patrón de `detallado.ts`, solo en ese equipo. Un botón "Destildar todo" los borra.
- Si no hay plan, se muestra "Todavía no armaste el plan de esta semana" con un enlace a Hoy.
- El pie aclara: "Cantidades aproximadas para tu plan. Revisá lo que ya tenés."

### 3. Historial semanal

**Servidor.** `GET /api/nutricion/historial?semanas=8` (de 1 a 26, 8 por defecto) devuelve las últimas N semanas, de lunes a domingo, terminando en la actual:

`{ semanas: [{ semana, meta: { kcal, prot } | null, dias: [{ fecha, kcal, prot, carb, grasa, ml, anotado }], dias_anotados, promedio: { kcal, prot } | null }] }`

- **"Hoy"** es `aFechaLocal(ahora())`, igual que el resto de las rutas de Nutrición.
- En la semana actual, los días posteriores a hoy vienen con `futuro: true`. La app los muestra vacíos y no los cuenta. Se lee "3 de 4 días anotados", donde 4 son los días que ya pasaron, contando hoy.
- Un día está **anotado** si tiene al menos un registro que no es agua.
- Los **promedios** se toman solo sobre los días anotados. Si ninguno lo está, el promedio es `null`.
- La **meta** de una semana es `objetivos.kcal` y `objetivos.prot` del plan guardado de esa semana (`nutricion_planes.objetivos`). Si no hay plan esa semana, se usa la meta actual (`objetivos(perfil, peso, np)`) **solo para la semana actual**. Para las semanas pasadas sin plan, `meta: null`.
- Los totales por día usan `totales()` de `registro.js`, con una sola consulta por rango (`fecha BETWEEN`), que ya usa el índice `(persona_id, fecha)`.
- **Personas bloqueadas o con el cuestionario incompleto:** el historial de lo anotado se muestra igual, porque es su propio registro, pero con `meta: null` en todas las semanas. Así no se filtran metas del plan.

**App.** Hay una página nueva, `/nutricion/historial`, con un enlace desde Hoy.

- Muestra una lista de semanas, de la más nueva a la más vieja.
- Cada semana muestra el rango de fechas ("1 al 7 dic"), "5 de 7 días anotados", "1.850 kcal promedio · meta 2.000" y "Proteína 110 g promedio · meta 120 g".
- El color va según cuánto se acerca a la meta: ±10 % bien, fuera de eso aviso. No se usan colores de alarma.
- Al tocar una semana se abre el detalle: barras de calorías por día (SVG propio, como `GraficoBarras`) con la meta como línea horizontal punteada. Los días sin anotar se ven vacíos y no como cero.
- Abajo está el botón **"Descargar mi registro (CSV)"**.

### 4. Peso objetivo en Progreso

- `GraficoLinea` gana una prop opcional `referencia?: { valor: number; etiqueta: string }`. Dibuja una línea horizontal punteada con la etiqueta a la derecha ("Objetivo 75 kg"), e incluye el valor en la escala del eje para que la línea siempre se vea.
- En Progreso > Medidas, solo cuando el gráfico es el de peso, se lee `peso_objetivo` del perfil de Nutrición de la persona elegida, con el `GET /api/nutricion/perfil` que ya existe. Esa ruta siempre responde 200 con `datos` (`{}` si no hay perfil), también para personas bloqueadas. El peso objetivo es un dato de la propia persona, así que se muestra igual. No hace falta un endpoint nuevo. Si es `null`, o no hay perfil de Nutrición, no se dibuja nada.
- El caso de menos de 2 puntos sigue como hoy: el gráfico no se dibuja.

### 5. Exportar el registro a CSV

- `GET /api/nutricion/registro/exportar` responde con `Content-Type: text/csv; charset=utf-8` y `Content-Disposition: attachment; filename="rumbo-fit-registro-<persona>-<AAAA-MM-DD>.csv"`. El nombre de la persona va sin acentos ni espacios.
- Incluye todo el registro de la persona, ordenado por fecha y momento.
- Formato:
  - Empieza con BOM UTF-8, usa `;` como separador y finales de línea `\r\n`.
  - Los decimales llevan coma.
  - Los campos que contienen `;`, comillas o saltos de línea van entre comillas, con las comillas internas duplicadas.
  - Para evitar fórmulas, los textos que empiezan con `=`, `+`, `-` o `@` se prefijan con `'`.
- Columnas: `fecha;momento;tipo;nombre;cantidad;unidad;gramos;kcal;proteinas_g;carbohidratos_g;grasas_g;agua_ml`. `momento` va en español legible ("Almuerzo"), y vacío si el registro no tiene momento, como el agua. `tipo` sale de `origen`, que tiene cinco valores: `plan`→"Del plan", `cambio`→"Cambio", `alimento`→"Alimento", `propio`→"Mío", `agua`→"Agua". En el agua solo se completa `agua_ml`.
- Se descarga con un `<a href download>`, igual que el respaldo JSON. En Android lo toma el `DownloadListener` que ya existe (`Descargas.kt`) y lo guarda en Descargas, sin tocar código nativo. **A verificar en el celular.**
- Si el registro está vacío, igual se descarga, con solo los encabezados.

## Calidad

- **Servidor:**
  - `test/nutricion-compras.test.js`: la suma coincide con el plan, el factor de cocción, el redondeo por paso y por unidad, g→kg y ml→L, el mínimo comprable, el bloque despensa, el filtro `desde`, sin plan → 404, bloqueado → 409/400, y que cada alimento del catálogo tenga `compra` válido.
  - Pruebas del historial: días sin anotar, solo agua no cuenta, meta del plan guardado, meta actual solo en la semana actual, bloqueado sin metas y tope de semanas.
  - Pruebas del CSV: BOM, separador, escape de comillas y de `;`, decimales con coma, prevención de fórmulas, registro vacío y encabezados.
- **App:** Compras (interruptor, tildes guardados y destildar todo), Historial (lista, detalle y botón de descarga) y la línea de referencia de `GraficoLinea`.
- **`npm run build`** como chequeo de tipos.
- **Lista de prueba en el celular** en `docs/superpowers/`: la lista en el súper, el CSV abierto en Excel o Sheets en el teléfono y la línea de peso.

## Lo que queda a criterio de quien construye

- Los valores concretos de `compra` para cada alimento, dentro de las reglas de arriba.
- Los textos de los títulos de góndola y el diseño visual, siguiendo el estilo actual de las pantallas de Nutrición.
- La división del trabajo en tareas.
