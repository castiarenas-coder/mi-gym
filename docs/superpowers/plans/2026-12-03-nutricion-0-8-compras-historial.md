# Nutrición 0.8: compras e historial, plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** lista de compras del plan en unidades de compra, historial semanal de lo anotado contra la meta, peso objetivo en el gráfico de peso y exportación del registro a CSV.

**Architecture:**
- **Catálogo:** cada alimento de `server/nutricion/alimentos.json` gana `compra`, validado por `cargarCatalogo`.
- **Cálculo:** tres módulos puros nuevos (`compras.js`, `historial.js`, `exportar.js` en `server/nutricion/`). Las rutas nuevas se suman a `server/routes/nutricion.js` y reusan `planNoVisible`, `leerPlan`, `perfilYPeso`, `leerNp` y `fechaDeRegistro`, que ya viven dentro de `nutricionRouter`.
- **Cliente:** dos páginas nuevas (`/nutricion/compras` y `/nutricion/historial`), un componente de barras por día y la prop `referencia` de `GraficoLinea`.

**Tech Stack:** Node 22, Express 5, `node:sqlite`, `node:test`; React, Vite, TypeScript, react-query, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-03-nutricion-0-8-compras-historial-design.md`. Manda sobre este plan; acá se fijan nombres, firmas y las decisiones que el spec dejó abiertas (marcadas "Decisión").

## Global Constraints

- **Rama:** al empezar, `git checkout -b feat/compras-historial` desde `main`. Sin push.
- **Commits:** convencionales, en español, sin `Co-Authored-By` ni atribución a IA. Los archivos se agregan uno por uno (nunca `-A`). `recursos/` nunca se commitea.
- **Finales de línea:** se preservan. `client/src/App.tsx` y `client/src/components/GraficoBarras.tsx` son CRLF: se editan con Edit o con split/join de node, nunca con `sed -i`, y se verifica con `git diff --stat` que no cambió todo el archivo. `docs/nutricion/catalogo-revision.csv` es CRLF con BOM (lo escribe el script). `alimentos.json` es LF, un alimento por línea: mantener ese formato.
- **Sin migración nueva y sin cambios en la nube.** No se sube `VERSION_CATALOGO`. La 0.8 solo lee datos de la persona.
- **Textos de la interfaz** en español rioplatense, plan "orientativo", sin "dieta", "tratamiento", "mal" ni "exceso". Los colores fuera de meta usan `var(--aviso)`, nunca el de peligro.
- **Textos fijos:** "Desde hoy", "Toda la semana", "Destildar todo", "Seguro ya tenés", "Todavía no armaste el plan de esta semana" (app) / "Todavía no armaste el plan de esa semana" (servidor, 404), "Cantidades aproximadas para tu plan. Revisá lo que ya tenés.", "Descargar mi registro (CSV)", "Objetivo 75 kg" (formato `Objetivo ${kg(valor)} kg`).
- **Góndolas** (en este orden): `verduleria`, `carniceria`, `pescaderia`, `lacteos`, `almacen`, `panaderia`, `bebidas`. Títulos: "Verdulería", "Carnicería", "Pescadería", "Lácteos y huevos", "Almacén", "Panadería", "Bebidas".
- **Comandos:** servidor `npm test` (desde `D:\apps\Mi_Gym`; un archivo: `node --test test/<archivo>`); cliente `npm --prefix client test -- <patrón>`; tipos `npm run build`.

## Review Focus

1. **Plan guardado con un alimento que ya no está en el catálogo** (plan viejo): la lista no se cae. Va a "Almacén" con el `nombre` del item, factor 1, por peso y paso 50 g. La prueba va en la Task 2.
2. **`desde` inválido o fuera de la semana** (`desde=2026-13-01`, un día de otra semana): 400 con mensaje en español, nunca 500 ni una lista vacía silenciosa. La prueba va en la Task 2.
3. **Bordes de la semana actual en el historial:** el lunes cuenta 1 día pasado y el domingo 7. Un registro de mañana (permitido por la 0.7) no suma ni cuenta, porque ese día es `futuro`. La prueba va en la Task 3.
4. **Descarga del CSV con varias personas:** el `<a download>` (y el `DownloadListener` de Android, que vuelve a pedir la URL) no manda `X-Persona`. La persona viaja en `?persona=<id>`, y el archivo es de esa persona. Un nombre como "José María" da `jose-maria`, y uno sin letras útiles da `persona`. Las pruebas van en la Task 4.
5. **Tildes guardados rotos o viejos:** JSON corrupto en `localStorage` da cero tildes sin romper la página. Un `alimento_id` tildado que ya no está en la lista (porque se rearmó el plan) se ignora. La prueba va en la Task 5.

---

### Task 1: Datos de compra en el catálogo

**Files:**
- Modify: `server/nutricion/catalogo.js` (validación de `compra` dentro de `validar`, junto a los demás campos del alimento)
- Modify: `server/nutricion/alimentos.json` (los 117 alimentos)
- Modify: `scripts/planilla-nutricion.js`, `docs/nutricion/catalogo-revision.csv` (regenerado con `node scripts/planilla-nutricion.js`)
- Test: `test/nutricion-catalogo.test.js`

**Interfaces:**
- Produce en `catalogo.js`: `export const GONDOLAS = ['verduleria','carniceria','pescaderia','lacteos','almacen','panaderia','bebidas']` y `export const UNIDADES_COMPRA = ['g','ml','u']`.
- Produce la forma de `alimento.compra`:
  - **No despensa:** `{ gondola, factor, unidad: 'g'|'ml'|'u', paso, nombre?, g_unidad?, ml_por_g?, envase?: { texto, g } }`.
  - **Despensa:** `{ gondola, despensa: true, nombre? }`.
  - `envase.g` está en la misma magnitud que la cantidad redondeada: gramos para `g` y `u` (unidades × `g_unidad`), y ml para `ml`.

**Reglas de validación** (cada falla agrega un error con el id, como los demás):
- Falta `compra` → `${id}: falta compra`.
- `gondola` fuera de `GONDOLAS` → error.
- **Con `despensa: true`:** no puede tener `factor`, `unidad`, `paso`, `g_unidad`, `ml_por_g` ni `envase`.
- **Sin despensa:**
  - `factor` es un número entre 0,2 y 3.
  - `unidad` está en `UNIDADES_COMPRA`.
  - `paso` > 0. **Decisión:** el spec lo exige siempre, así que en `u` va `paso: 1`, que no se usa.
  - `g_unidad` > 0 si `unidad === 'u'`.
  - `ml_por_g` > 0 si está.
  - `envase`, si está, tiene `texto` no vacío y `g` > 0.
- `nombre`, si está, es un texto no vacío.
- `despensa`, si está, es `true`.

**Cómo cargar los datos (criterio, uso común en Argentina):**
- **`factor`:**
  - **Cocido → crudo:** arroz, fideos, quinoa y legumbres ~0,4; polenta ~0,25 (harina); ñoquis ~0,9.
  - **Carnes "(cocida)" → crudo:** ~1,35 (pierden agua).
  - **Fruta y verdura con cáscara o descarte:** banana ~1,5, palta ~1,4, ananá ~1,8, sandía y melón ~1,6, naranja y mandarina ~1,35. El resto, 1.
- **`unidad`:**
  - `u` para huevos, frutas y verduras enteras que se compran por pieza (tomate, cebolla, morrón, zapallito, pepino, banana, manzana, naranja, palta, limón, etc.), pan de hamburguesa, tapas y latas. En `u`, `g_unidad` es el peso de una unidad tal como se compra, con cáscara, y por eso se combina con el `factor`.
  - `ml` para leches y bebidas.
  - `g` para el resto.
- **`paso`:**
  - Verdulería por peso 250.
  - Carne y pescado 250.
  - Fiambres y quesos en feta 100.
  - Almacén a granel 100.
  - Leche 500 ml; jugos y gaseosas 500 ml.
- **`envase`:** solo donde el envase es estándar, por ejemplo "paquete de 1 kg", "paquete de 500 g", "pote de 190 g", "sachet de 1 L", "lata de 170 g" o "caja de 520 g".
- **Despensa:**
  - Infusiones: `cafe`, `te`, `mate-cocido`, con nombres "Café", "Té en saquitos" y "Yerba o saquitos de mate cocido".
  - Aceites: `aceite-oliva`, `aceite-maiz`.
  - `azucar`.
  - Opcional, según el criterio: `queso-rallado`, `pan-rallado`, `ajo` y `soda`.
- **`nombre`:** sin "(cocido)" ni "(escurrido)": "Arroz", "Fideos secos", "Lentejas secas", "Pechuga de pollo", "Atún al natural".

**Valores de referencia (fijos):**

| id | compra |
|---|---|
| `arroz-blanco` | `{"gondola":"almacen","factor":0.4,"unidad":"g","paso":100,"nombre":"Arroz","envase":{"texto":"paquete de 1 kg","g":1000}}` |
| `fideos-cocidos` | `{"gondola":"almacen","factor":0.4,"unidad":"g","paso":100,"nombre":"Fideos secos","envase":{"texto":"paquete de 500 g","g":500}}` |
| `huevo` | `{"gondola":"lacteos","factor":1,"unidad":"u","paso":1,"g_unidad":50,"nombre":"Huevos"}` |
| `leche-entera` | `{"gondola":"lacteos","factor":1,"unidad":"ml","paso":500,"ml_por_g":0.97,"envase":{"texto":"sachet de 1 L","g":1000}}` |
| `tomate` | `{"gondola":"verduleria","factor":1,"unidad":"u","paso":1,"g_unidad":150}` |
| `pollo-pechuga` | `{"gondola":"carniceria","factor":1.35,"unidad":"g","paso":250,"nombre":"Pechuga de pollo"}` |
| `merluza` | `{"gondola":"pescaderia","factor":1,"unidad":"g","paso":250,"nombre":"Filet de merluza"}` |
| `pan-frances` | `{"gondola":"panaderia","factor":1,"unidad":"g","paso":250,"nombre":"Pan francés"}` |
| `aceite-oliva` | `{"gondola":"almacen","despensa":true}` |
| `mate-cocido` | `{"gondola":"almacen","despensa":true,"nombre":"Yerba o saquitos de mate cocido"}` |

- [ ] **Step 1: Pruebas que fallan** en `test/nutricion-catalogo.test.js`
  - `test('cada alimento tiene compra válido')`: para cada alimento, `a.compra` existe, `GONDOLAS.includes(a.compra.gondola)`, y si no es despensa: `0.2 <= factor <= 3`, `UNIDADES_COMPRA.includes(unidad)`, `paso > 0`, `g_unidad > 0` cuando `unidad === 'u'`.
  - `test('valores de referencia de compra')`: `arroz-blanco` tiene factor 0,4, unidad `g`, paso 100 y nombre "Arroz"; `huevo` tiene unidad `u` y g_unidad 50; `leche-entera` tiene unidad `ml`; `aceite-oliva` y `mate-cocido` son despensa.
  - Agregar a `'un catalogo invalido lanza error'`:
    - sin `compra` → `/compra/`;
    - góndola `'feria'` → `/gondola/`;
    - factor 5 → `/factor/`;
    - unidad `u` sin `g_unidad` → `/g_unidad/`;
    - despensa con `factor` → `/despensa/`;
    - `ml_por_g: 0` → `/ml_por_g/`.
  - Cambiar `'la planilla de revision…'`: el encabezado pasa a `id;nombre;grupo;porcion;g;kcal;prot;carb;grasa;tags;alergenos;fdc_id;revisar;foto_commons;compra_gondola;compra_despensa;compra_factor;compra_unidad;compra_paso;compra_g_unidad;compra_ml_por_g;compra_nombre;compra_envase`. Además, la fila de `arroz-blanco` termina en `;almacen;;0,4;g;100;;;Arroz;paquete de 1 kg (1000)`.
- [ ] **Step 2:** `node --test test/nutricion-catalogo.test.js` falla: falta `compra` y faltan las exportaciones.
- [ ] **Step 3: Implementar.** Primero la validación y las constantes. Después cargar los datos con un script descartable en el scratchpad, que lea el JSON, agregue `compra` por id y reescriba un objeto por línea igual que hoy (no se commitea). Por último, las columnas nuevas en `planilla-nutricion.js`, con `compra_despensa` = `si` o vacío, decimales con `num()` y `compra_envase` = `texto (g)`.
- [ ] **Step 4:** `node scripts/planilla-nutricion.js`; `npm test` en verde (el arranque de todas las suites carga el catálogo real).
- [ ] **Step 5: Commit** `feat(nutricion): datos de compra en el catálogo` (catalogo.js, alimentos.json, planilla-nutricion.js, catalogo-revision.csv y el test).

### Task 2: Lista de compras en el servidor

**Files:**
- Create: `server/nutricion/compras.js`
- Modify: `server/routes/nutricion.js` (ruta `GET /compras`)
- Test: `test/nutricion-compras.test.js` (puro y API, con el mismo armado que `test/nutricion-registro-api.test.js`: `servidorDePrueba({ ahora })`, `AHORA = new Date(2026, 11, 2, 12)`, `LUNES = '2026-11-30'`, el helper `persona()` y `DATOS`)

**Interfaces:**
- Consume `alimento.compra` y `GONDOLAS` (Task 1); `normalizar` de `server/normalizar.js`; `planNoVisible`, `leerPlan` y `esLunes` del router.
- Produce:
  - `export const TITULOS_GONDOLA: Record<gondola, string>`, con los títulos de las restricciones globales.
  - `export function cantidadCompra(gramosPlan, alimento) → { cantidad_texto, detalle_texto? }`.
  - `export function listaCompras(dias, catalogo, desde) → { dias: number, gondolas: [{ gondola, titulo, items: [{ alimento_id, nombre, cantidad_texto, detalle_texto?, gramos_plan }] }], despensa: [{ alimento_id, nombre }] }`.
    - `dias` es el arreglo `dias` del `contenido` guardado.
    - El `dias` de la salida cuenta los días del plan con `fecha >= desde`.
    - Solo aparecen las góndolas con items.
- La ruta responde `{ semana, desde, ...listaCompras(...) }`.

**Reglas de `cantidadCompra`** (`x = gramosPlan × factor`):
- **`g`:**
  - `q = max(paso, ceil(x / paso) × paso)`.
  - Si `q < 1000`, se muestra `"${q} g"`; si no, en kg con una sola cifra decimal, redondeada hacia arriba, coma decimal y sin ",0": 1000 → "1 kg", 1500 → "1,5 kg", 1250 → "1,3 kg".
  - **Decisión:** si el `nombre` del alimento contiene "(cocid", se agrega " (en crudo)", que no tiene género: "400 g (en crudo)".
- **`ml`:**
  - `q = max(paso, ceil(x × (ml_por_g ?? 1) / paso) × paso)`.
  - "500 ml"; desde 1000 se pasa a L con la misma regla: "1,5 L".
- **`u`:**
  - `n = max(1, ceil(x / g_unidad))`, y `cantidad_texto = String(n)`.
  - En `verduleria`, `detalle_texto = "~${round(n × g_unidad / 10) × 10} g"`.
- **`envase`** (gana sobre el peso aproximado):
  - `k = ceil(qEnMagnitud / envase.g)`, donde `qEnMagnitud` es `q` en `g` y en `ml`, o `n × g_unidad` en `u`.
  - `detalle_texto = k === 1 ? "1 ${texto}" : "${k} × ${texto}"`.

**Reglas de `listaCompras`:**
- Suma `it.g` de cada `comida.items[]` de los días con `fecha >= desde`, agrupando por `alimento_id`. `gramos_plan` es el total redondeado a entero.
- Nombre: `compra.nombre ?? alimento.nombre`.
- Los alimentos con despensa van a `despensa`.
- **Alimento que no está en el catálogo** (Review Focus 1): góndola `almacen`, `nombre` del item, factor 1, `g` y paso 50.
- Orden dentro de cada góndola y de la despensa: `normalizar(nombre)` con `localeCompare`.

**Reglas de la ruta `GET /compras?semana&desde`:**
- `!esLunes(semana)` → 400 "La semana debe ser AAAA-MM-DD y caer en lunes".
- `desde` por defecto es `semana`.
- Si `desde` no es una fecha válida o queda fuera de `[semana, semana+6]` → 400 "La fecha desde tiene que caer dentro de esa semana" (Review Focus 2).
- `planNoVisible` → `falla(res, ...oculto)`. Va **antes** del 404, igual que en `/cambios`.
- Sin plan → 404 "Todavía no armaste el plan de esa semana".

- [ ] **Step 1: Pruebas que fallan**
  - **Puras, con un alimento armado a mano por caso:**
    - `cantidadCompra(900, arroz)` da `{ cantidad_texto: '400 g (en crudo)', detalle_texto: '1 paquete de 1 kg' }`. La cuenta: 900 × 0,4 = 360, que redondea a 400.
    - Por peso con factor 1 y paso 100: 30 g → "100 g" (mínimo comprable); 2420 g → "2,5 kg".
    - Leche con 1500 g de plan y `ml_por_g` 0,97: 1455 ml redondea a 1500 → "1,5 L", "2 × sachet de 1 L".
    - Huevo con 260 g → "6". Tomate con 400 g → "3" y "~450 g". Un `u` con 10 g → "1".
  - `listaCompras`:
    - Dos comidas con arroz 150 g y 200 g → un solo item con `gramos_plan` 350.
    - El orden de las góndolas sigue `GONDOLAS`.
    - Dentro de una góndola, "Ñoquis" queda entre "Naranja" y "Nueces" (orden sin acentos).
    - El aceite va a `despensa` con solo `alimento_id` y `nombre`.
    - Con `desde` = miércoles, se excluyen lunes y martes y `dias` vale 5.
    - Un `alimento_id` inexistente cae en "Almacén" con paso 50 (Review Focus 1).
  - **API:**
    - Con el plan armado por `persona()`, la suma de `gramos_plan` por alimento coincide con la suma de los `g` del plan de `GET /planes/:semana`.
    - Sin plan → 404 con el texto exacto.
    - Una persona bloqueada (plan armado y después `embarazo: true`) → 409 y cuerpo igual al de `/cambios` (`error` y `motivo`, sin `gondolas`).
    - Cuestionario incompleto → 400 con `faltan: ['cuestionario']`.
    - `desde` inválido o de otra semana → 400.
    - Un test recorre los 117 alimentos con `cantidadCompra(100, a)` y verifica que no lanza y que `cantidad_texto` no tiene "0," inicial ni "NaN".
- [ ] **Step 2:** `node --test test/nutricion-compras.test.js` falla.
- [ ] **Step 3: Implementar** `compras.js` y la ruta. `planNoVisible` ya es una función compartida dentro de `nutricionRouter`: se reusa tal cual, sin duplicar el chequeo.
- [ ] **Step 4:** `npm test` en verde.
- [ ] **Step 5: Commit** `feat(nutricion): lista de compras del plan`.

### Task 3: Historial semanal en el servidor

**Files:**
- Create: `server/nutricion/historial.js`
- Modify: `server/routes/nutricion.js` (ruta `GET /historial`)
- Test: `test/nutricion-historial.test.js` (mismo armado que la Task 2)

**Interfaces:**
- Consume `totales` de `registro.js`; `inicioDeSemana` y `sumarDias` de `calculos.js`.
- Produce `export function armarHistorial({ hoy, semanas, registros, metaDe }) → { semanas: SemanaHistorial[] }`.
  - **Entradas:**
    - `registros` son filas `{ fecha, origen, kcal, prot, carb, grasa, ml }`.
    - `metaDe(semana) → { kcal, prot } | null`.
  - **Salida:**
    - **Decisión:** las semanas van de la más nueva a la más vieja (índice 0 = semana actual), que es el orden en que las muestra la app.
    - Cada semana es `{ semana, meta, dias, dias_anotados, dias_pasados, promedio }`.
    - Cada día es `{ fecha, kcal, prot, carb, grasa, ml, anotado, futuro }`, siempre 7, de lunes a domingo.
    - `futuro` es `fecha > hoy`, y en un día futuro los totales van en 0 con `anotado: false`.
    - `anotado` = el día tiene al menos un registro con `origen !== 'agua'`.
    - `dias_pasados` cuenta los días no futuros (7 en las semanas pasadas). **Decisión:** se suma al contrato del spec para que la app arme "3 de 4 días anotados" sin recalcular.
    - `promedio` es `{ kcal: Math.round(media), prot: r1(media) }` sobre los días anotados, o `null` si no hay ninguno.
- La ruta responde `{ semanas }`.

**Reglas de la ruta `GET /historial?semanas=N`:**
- **Rango:**
  - N es un entero de 1 a 26, y 8 por defecto.
  - **Decisión:** fuera de rango o no entero → 400 "semanas tiene que ser un número entre 1 y 26", sin recortar en silencio.
- `hoy = aFechaLocal(ahora())`, `lunes = inicioDeSemana(hoy)`.
- **Consultas:**
  - Una sola consulta: `SELECT fecha, origen, kcal, prot, carb, grasa, ml FROM nutricion_registro WHERE persona_id = ? AND fecha BETWEEN ? AND ?`, desde `sumarDias(lunes, -7×(N-1))` hasta `sumarDias(lunes, 6)`.
  - Otra para los planes: `SELECT semana, objetivos FROM nutricion_planes WHERE persona_id = ? AND semana BETWEEN ? AND ?`.
- **`metaDe`:**
  - Si `planNoVisible(persona)`, es `null` en todas las semanas.
  - Si hay plan esa semana, sale de `JSON.parse(objetivos)` con `{ kcal, prot }`.
  - Si no hay plan y es la semana actual, sale de `objetivos(perfil, peso_kg, np)`, siempre que no falten datos (misma condición `sinMetas` que `GET /registro`).
  - En los demás casos, `null`.

- [ ] **Step 1: Pruebas que fallan**
  - **Puras:**
    - Un día sin registros da `anotado: false` y no entra al promedio.
    - Un día con solo agua da `anotado: false` y `ml` sumado.
    - Con dos días anotados de 1800 y 2000 kcal, el promedio de kcal es 1900.
    - Sin días anotados, `promedio: null`.
    - Con `hoy` un miércoles: jueves a domingo son `futuro`, `dias_pasados` vale 3, y un registro del jueves no suma (Review Focus 3).
    - Con `hoy` lunes, `dias_pasados` vale 1; con `hoy` domingo, 7.
    - `semanas: 3` devuelve 3 semanas, la primera es la actual y la última empieza `sumarDias(lunes, -14)`.
  - **API, con `AHORA` el miércoles 2026-12-02:**
    - Por defecto devuelve 8 semanas.
    - `semanas=26` → 26; `0`, `27` y `abc` → 400.
    - La meta de la semana actual con plan es igual a `objetivos` del plan guardado.
    - Una semana pasada sin plan da `meta: null`.
    - La semana actual sin plan (persona con `plan: false`) da la meta actual.
    - Una persona bloqueada recibe sus días y promedios, pero todas las semanas con `meta: null`.
    - Otra persona no ve registros ajenos.
- [ ] **Step 2:** `node --test test/nutricion-historial.test.js` falla.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** `npm test` en verde.
- [ ] **Step 5: Commit** `feat(nutricion): historial semanal del registro`.

### Task 4: Exportar el registro a CSV

**Files:**
- Create: `server/nutricion/exportar.js`
- Modify: `server/routes/nutricion.js` (ruta `GET /registro/exportar`), `server/personas.js` (`conPersona`)
- Test: `test/nutricion-exportar.test.js`, `test/personas-api.test.js` (el caso de `?persona=`)

**Interfaces:**
- Consume `ORDEN` del motor y `normalizar`.
- Produce:
  - `export const NOMBRE_MOMENTO`: `{ desayuno: 'Desayuno', colacion_manana: 'Colación de la mañana', almuerzo: 'Almuerzo', merienda: 'Merienda', cena: 'Cena', colacion_noche: 'Colación de la noche' }`.
  - `export const TIPO_ORIGEN`: `{ plan: 'Del plan', cambio: 'Cambio', alimento: 'Alimento', propio: 'Mío', agua: 'Agua' }`.
  - `export function registroACsv(filas) → string`. `filas` trae las columnas de `nutricion_registro` más `id`.
  - `export function nombreArchivo(nombrePersona, fecha) → string`.
- **`conPersona`:**
  - Si falta el encabezado `X-Persona` y el pedido es `GET`, usa `req.query.persona` con la misma validación.
  - **Decisión:** el spec pide `<a href download>`, pero un enlace no puede mandar encabezados, y `Descargas.kt` vuelve a pedir la URL sin ellos (Review Focus 4). Solo se toma de la URL en `GET`, porque los cambios siguen exigiendo el encabezado.

**Formato (del spec, exacto):**
- **Estructura del archivo:**
  - Empieza con el BOM `\uFEFF`.
  - El separador es `;` y cada línea termina en `\r\n`, incluida la última.
  - El encabezado es `fecha;momento;tipo;nombre;cantidad;unidad;gramos;kcal;proteinas_g;carbohidratos_g;grasas_g;agua_ml`.
- **Orden:** por `fecha`, después por el índice de `momento` en `ORDEN` (sin momento al final) y después por `id`.
- **Columnas de texto:**
  - `momento` sale de `NOMBRE_MOMENTO`, o vacío.
  - `tipo` sale de `TIPO_ORIGEN[origen]`.
  - **Decisión:** `unidad` es `g` → "g", `porcion` → "porción", `null` → vacío.
- **Números:** coma decimal (`String(n).replace('.', ',')`), y `null` → vacío.
- **Agua:** **Decisión:** solo se completan `fecha`, `tipo` y `agua_ml`.
- **Escape:**
  - Si un texto empieza con `=`, `+`, `-` o `@`, se le antepone `'`.
  - Después, si contiene `;`, `"`, `\r` o `\n`, va entre comillas con las comillas internas duplicadas.
- **Nombre del archivo:**
  - `rumbo-fit-registro-${slug}-${fecha}.csv`, donde `slug = normalizar(nombre).replace(/[^a-z0-9]+/g, '-')` sin guiones en las puntas, o `persona` si queda vacío.
  - La fecha es `aFechaLocal(ahora())`.
- **Ruta:**
  - Encabezados `Content-Type: text/csv; charset=utf-8` y `Content-Disposition: attachment; filename="…"`, con el patrón de `server/respaldo.js`.
  - Responde con `res.send(registroACsv(filas))`.

- [ ] **Step 1: Pruebas que fallan**
  - **Puras:**
    - Registro vacío → exactamente BOM + encabezado + `\r\n`.
    - Un alimento de 150,5 g y 195,8 kcal da `…;150,5;195,8;…`.
    - El nombre `Tarta; "casera"` sale como `"Tarta; ""casera"""`.
    - `=SUMA(A1)` sale como `'=SUMA(A1)`, y `-mitad` como `'-mitad`.
    - Agua de 250 ml da la línea `2026-12-02;;Agua;;;;;;;;;250`.
    - Orden: una cena del día 1 va antes que un desayuno del día 2, y en el mismo día el desayuno va antes que la cena y el agua al final.
    - `nombreArchivo('José María', '2026-12-03')` da `rumbo-fit-registro-jose-maria-2026-12-03.csv`; `nombreArchivo('!!!', …)` da `…-persona-…`.
  - **API:**
    - Revisar `status` 200, el `content-type` con `text/csv` y que `content-disposition` contenga `attachment; filename="rumbo-fit-registro-`.
    - El texto empieza con BOM y trae las filas de esa persona y no las de otra.
    - Con dos personas creadas, `GET /api/nutricion/registro/exportar?persona=<id>` sin `X-Persona` devuelve el CSV de esa persona. Para los pedidos usar `s.pedir` con `headers` sin `X-Persona` y leer `text`.
    - `?persona=999` → 400 "La persona elegida no existe".
    - Un `POST` sin encabezado y con `?persona=` sigue dando 400.
- [ ] **Step 2:** `node --test test/nutricion-exportar.test.js` falla.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** `npm test` en verde.
- [ ] **Step 5: Commit** `feat(nutricion): exportar el registro a CSV`.

### Task 5: Página de compras

**Files:**
- Create: `client/src/pages/nutricion/Compras.tsx`, `client/src/pages/nutricion/tildesCompras.ts`
- Modify: `client/src/api/tipos.ts`, `client/src/api/nutricion.ts`, `client/src/App.tsx` (CRLF; ruta lazy `/nutricion/compras`), `client/src/pages/nutricion/Nutricion.tsx` (enlace "Lista de compras" junto a "Ver la semana", en el `pie` de `Hoy`), `client/src/pages/nutricion/Semana.tsx` (enlace en la cabecera o al pie), `client/src/styles/nutricion.css`
- Test: `client/src/pages/nutricion/Compras.test.tsx` (con `instalarApi` y `verApp('/nutricion/compras')` de `src/test/utils`)

**Interfaces:**
- Consume la respuesta de `GET /compras` (Task 2).
- Produce:
  - **Tipos** en `tipos.ts`:
    - `ItemCompra { alimento_id; nombre; cantidad_texto; detalle_texto?; gramos_plan }`.
    - `GondolaCompra { gondola; titulo; items: ItemCompra[] }`.
    - `ListaCompras { semana; desde; dias; gondolas: GondolaCompra[]; despensa: { alimento_id; nombre }[] }`.
  - `useCompras(semana: string, desde: string)`, con queryKey `['nutricion','compras',semana,desde]` y `retry: false`.
  - **Tildes**, con la clave `rf-nutri-compras-${personaId}-${semana}` (un arreglo JSON de `alimento_id`) y try/catch como `detallado.ts`:
    - `leerTildes(personaId, semana): string[]`, que devuelve `[]` si el JSON está corrupto o no es un arreglo de textos;
    - `guardarTildes(personaId, semana, ids: string[])`;
    - `borrarTildes(personaId, semana)`.

**Comportamiento:**
- **Semana:**
  - `semana` sale de `?semana=`; por defecto es `lunesDe(new Date())`. `actual = semana === lunesDe(new Date())`.
  - El interruptor "Desde hoy" / "Toda la semana" solo se muestra si `actual`, y arranca en "Desde hoy".
  - `desde` es `hoyLocal()` en "Desde hoy" y `semana` en los demás casos.
- **Lista:**
  - Una sección por góndola con su `titulo`.
  - Cada item es un checkbox con `nombre`, `cantidad_texto` y `detalle_texto`.
  - Lo tildado baja al final de su sección con la clase `nutri-compra--tildada` (tachado).
  - Al final va el bloque "Seguro ya tenés", con nombres solos.
  - "Destildar todo" llama a `borrarTildes` y limpia el estado.
  - Los ids tildados que no están en la lista se ignoran al dibujar (Review Focus 5).
- **Errores:**
  - Un `ErrorApi` con `estado === 404` muestra "Todavía no armaste el plan de esta semana" con `<Link to="/nutricion">`.
  - Otro error muestra su `message` en `aviso aviso--error`.
- **Pie:** "Cantidades aproximadas para tu plan. Revisá lo que ya tenés."

- [ ] **Step 1: Pruebas que fallan**
  - **Desde hoy / Toda la semana:**
    - La semana actual pide `/api/nutricion/compras?semana=<lunes>&desde=<hoy>`.
    - Tocar "Toda la semana" pide `desde=<lunes>`.
    - Con `?semana=` de otra semana no hay interruptor, y se pide `desde=<esa semana>`.
  - **Contenido:**
    - Se ven los títulos de góndola, "400 g (en crudo)", "1 paquete de 1 kg" y el bloque "Seguro ya tenés".
  - **Tildes:**
    - Tildar "Arroz" guarda `["arroz-blanco"]` en `rf-nutri-compras-1-<lunes>`, y el item pasa al final de la sección con la clase de tachado.
    - Al volver a montar, sigue tildado.
    - "Destildar todo" borra la clave.
    - Con `localStorage` en `'{roto'`, la página carga sin tildes. Con `["no-esta"]`, no se rompe nada.
  - **Errores:**
    - Un 404 muestra el texto y el enlace a Hoy.
  - **Enlaces:**
    - Hoy y Semana muestran un enlace a `/nutricion/compras`. Agregar el caso en `Nutricion.test.tsx`.
- [ ] **Step 2:** `npm --prefix client test -- Compras` falla.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** `npm --prefix client test` y `npm run build` en verde; `git diff --stat client/src/App.tsx` muestra solo las líneas agregadas.
- [ ] **Step 5: Commit** `feat(nutricion): página de lista de compras`.

### Task 6: Página de historial y descarga del CSV

**Files:**
- Create: `client/src/pages/nutricion/Historial.tsx`, `client/src/components/nutricion/BarrasCalorias.tsx`
- Modify: `client/src/api/tipos.ts`, `client/src/api/nutricion.ts`, `client/src/App.tsx` (CRLF; ruta lazy `/nutricion/historial`; la variable lazy se llama `HistorialNutri`, porque `Historial` ya existe), `client/src/pages/nutricion/Nutricion.tsx` (enlace "Historial" en el `pie` de `Hoy`), `client/src/styles/nutricion.css`
- Test: `client/src/pages/nutricion/Historial.test.tsx`

**Interfaces:**
- Consume la respuesta de `GET /historial` (Task 3) y la URL de la Task 4.
- Produce:
  - **Tipos:**
    - `DiaHistorial { fecha; kcal; prot; carb; grasa; ml; anotado; futuro }`.
    - `SemanaHistorial { semana; meta: { kcal; prot } | null; dias: DiaHistorial[]; dias_anotados; dias_pasados; promedio: { kcal; prot } | null }`.
  - `useHistorial(semanas = 8)`, con queryKey `['nutricion','historial',semanas]`.
  - `urlExportarRegistro(personaId: number) → '/api/nutricion/registro/exportar?persona=<id>'`.
  - `BarrasCalorias({ dias: DiaHistorial[], meta: number | null })`, un SVG propio con el estilo de `GraficoBarras` (clases `grafico`, `grafico__svg`, `grafico__guia`, `grafico__relleno`):
    - una barra por día con etiqueta "L M M J V S D";
    - los días no anotados o futuros no tienen barra: es un hueco, no un cero;
    - la escala es `escala([...kcal anotadas, meta ?? 0], 4, { desdeCero: true })`;
    - si hay meta, una línea horizontal `stroke-dasharray` con la clase `grafico__referencia`;
    - `role="img"` con `aria-label` "Calorías por día, semana del …".

**Comportamiento:**
- **Lista de semanas,** de la más nueva a la más vieja, cada una con un botón con `aria-expanded`:
  - el rango ("1 al 7 dic", o "29 dic al 4 ene" si cambia el mes);
  - `${dias_anotados} de ${dias_pasados} días anotados`;
  - `${miles(promedio.kcal)} kcal promedio · meta ${miles(meta.kcal)}`, sin "· meta …" si `meta` es null, y "Sin días anotados" si `promedio` es null;
  - `Proteína ${promedio.prot} g promedio · meta ${meta.prot} g`.
- **Color:**
  - `cercania(valor, meta)` devuelve `'bien'` si `|valor − meta| <= 0,1 × meta`, y `'aviso'` si no.
  - Las clases son `nutri-historial__dato--bien` (con `var(--ok)`) y `--aviso` (con `var(--aviso)`).
  - Sin meta, no hay color.
- **Detalle:** al tocar una semana se abre `BarrasCalorias`.
- **Descarga:** abajo va `<a className="boton boton--secundario" href={urlExportarRegistro(persona.id)} download>Descargar mi registro (CSV)</a>`, con `usePersonaActiva()`.

- [ ] **Step 1: Pruebas que fallan**
  - Con dos semanas simuladas, se ven en orden "1 al 7 dic" antes de "24 al 30 nov".
  - Se ve "5 de 7 días anotados", "1.850 kcal promedio · meta 2.000" y "Proteína 110 g promedio · meta 120 g".
  - Con 1850 contra 2000 la clase es `--bien`; con 1700 contra 2000, `--aviso`.
  - Sin meta, no aparece "meta".
  - Tocar la semana muestra el `img` "Calorías por día…".
  - En `BarrasCalorias`, un día sin anotar no tiene `rect.grafico__relleno` y la línea de meta existe.
  - El enlace "Descargar mi registro (CSV)" tiene `href` `/api/nutricion/registro/exportar?persona=1` y el atributo `download`.
  - Hoy muestra el enlace a `/nutricion/historial`.
- [ ] **Step 2:** `npm --prefix client test -- Historial` falla.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** `npm --prefix client test` y `npm run build` en verde; revisar `git diff --stat client/src/App.tsx`.
- [ ] **Step 5: Commit** `feat(nutricion): historial semanal y descarga del registro`.

### Task 7: Peso objetivo en el gráfico de Progreso

**Files:**
- Modify: `client/src/components/GraficoLinea.tsx` (LF), `client/src/pages/progreso/TabMedidas.tsx`, `client/src/styles/entrenar.css` (donde vive `grafico__guia`)
- Test: `client/src/components/Graficos.test.tsx`, `client/src/pages/Progreso.test.tsx`

**Interfaces:**
- Consume `useNutriPerfil()` (`datos.peso_objetivo?: number | null`), que ya existe y siempre responde 200.
- Produce la prop `referencia?: { valor: number; etiqueta: string }` en `GraficoLinea`.
  - La escala pasa a `escala([...valores, referencia.valor], 4)`.
  - La línea va de `M.izquierda` a `W - M.derecha` en `y(valor)`, con la clase `grafico__referencia` (punteada).
  - El texto de la etiqueta va con `textAnchor="end"` en `W - M.derecha`, un poco arriba de la línea.
  - La descripción del `aria-label` suma ` ${etiqueta}.`.
  - Con menos de 2 puntos no cambia nada.

- [ ] **Step 1: Pruebas que fallan**
  - **`GraficoLinea`:**
    - Con `referencia={{ valor: 60, etiqueta: 'Objetivo 60 kg' }}` y los puntos 78,5 a 80, se ve el texto "Objetivo 60 kg".
    - El `img` contiene "Objetivo 60 kg".
    - `.grafico__referencia` tiene `y1` entre 16 y 244, o sea adentro del área.
    - Sin `referencia`, no hay `.grafico__referencia`.
    - Con 1 punto y `referencia`, sigue el estado vacío.
  - **Progreso > Medidas:**
    - Con `GET /api/nutricion/perfil` → `{ datos: { peso_objetivo: 75 }, … }` y 2 medidas de peso, se ve "Objetivo 75 kg".
    - Al cambiar a "Cintura", desaparece.
    - Con `datos: {}`, no aparece.
- [ ] **Step 2:** `npm --prefix client test -- Graficos Progreso` falla.
- [ ] **Step 3:** implementar. En `TabMedidas`, `referencia` solo se pasa si `campo === 'peso_kg'` y `typeof peso_objetivo === 'number'`, con la etiqueta `Objetivo ${kg(valor)} kg`.
- [ ] **Step 4:** `npm --prefix client test` y `npm run build` en verde.
- [ ] **Step 5: Commit** `feat(progreso): línea de peso objetivo en el gráfico de peso`.

### Task 8: Lista de prueba y cierre

**Files:**
- Create: `docs/superpowers/2026-12-03-nutricion-0-8-lista-de-prueba.md` (mismo formato que `docs/superpowers/2026-12-03-nutricion-0-7-lista-de-prueba.md`)

- [ ] **Step 1: Lista manual para la PC y el celular.** Cubre:
  - la lista de compras en el súper (cantidades razonables, sin "0,3 huevos");
  - "Desde hoy" contra "Toda la semana";
  - tildes que sobreviven a cerrar la app, y "Destildar todo";
  - persona sin plan, y persona bloqueada (no ve la lista);
  - el historial con días sin anotar y el color de la meta;
  - el CSV descargado en la PC y abierto en Excel, en columnas y con tildes bien;
  - el CSV descargado en el celular (queda en Descargas por `Descargas.kt`) y abierto en Sheets o Excel del teléfono, con dos personas en el equipo;
  - la línea "Objetivo N kg" en Progreso > Medidas > Peso, y que no aparezca sin peso objetivo;
  - los textos fijos citados tal cual;
  - revisar en `docs/nutricion/catalogo-revision.csv` las columnas `compra_*`, a cargo del dueño.
- [ ] **Step 2: Verificación.** `npm test`, `npm --prefix client test` y `npm run build` en verde. Pegar los resúmenes en la lista.
- [ ] **Step 3: Commit** `docs(nutricion): lista de prueba de la 0.8`.
