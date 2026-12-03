# Nutrición 0.7: registro, plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** registrar lo que se come: tildar o cambiar las comidas del plan, sumar extras, un modo detallado y agua, y guardar alimentos libres para reusarlos, con totales del día contra la meta.

**Architecture:**
- **Datos:** dos tablas nuevas por persona en la migración 10, `nutricion_alimentos_propios` (tipo `alimento_propio`) y `nutricion_registro` (tipo `comida`). Viajan con la sincronización y entran en el respaldo.
- **Cálculo:** un módulo puro `server/nutricion/registro.js` calcula los valores que se copian. Las rutas nuevas se suman a `server/routes/nutricion.js`.
- **Cliente:** la pantalla Hoy suma el anillo del día y las acciones. Se agregan un buscador de registro y "Mis alimentos".

**Tech Stack:** Node 22, Express 5, `node:sqlite`, `node:test`; React, Vite, TypeScript, react-query, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-03-nutricion-0-7-registro-design.md`. Incluye la sección "Precisiones", que también es obligatoria.

## Global Constraints

- **Valores de `origen`:** `plan`, `cambio`, `alimento`, `propio`, `agua`. No existe `extra`: los extras son `alimento` o `propio` con `momento`.
- **uid de `plan` y `cambio`:** fijo, `pm|<uid persona>|<fecha>|<momento>`. Los demás registros usan un uid al azar (`randomUUID`).
- **Valores copiados:** `nombre`, `kcal`, `prot`, `carb` y `grasa` se calculan y se guardan al registrar. `PATCH` recalcula en proporción a los valores del mismo registro (nuevo = viejo × cantidad nueva / cantidad vieja; si cambia la unidad, pasa por `gramos`). Nunca relee el catálogo ni el alimento libre.
- **`fecha`:** formato `AAAA-MM-DD`, la fecha local del equipo. Se acepta desde la fecha local del servidor menos 365 días hasta la de mañana; si no, 400. La pantalla navega hasta 7 días hacia atrás.
- **Agua:** `ml` entre 50 y 2000 por registro, sin tope diario. Deshacer borra el registro de agua de ese día con mayor `actualizado`.
- **Alimento libre:**
  - `nombre`: 1 a 60 caracteres.
  - `kcal` por porción: 1 a 3000.
  - `porcion_texto` (opcional): hasta 40 caracteres.
  - `porcion_g` (opcional): 1 a 2000.
  - `prot`, `carb` y `grasa` (opcionales): 0 a 300.
  - Se puede registrar en gramos solo si tiene `porcion_g`.
- **Metas:** `objetivos` sale de `objetivos()` del motor si la persona no está bloqueada y `faltaCuestionario` está vacío, aunque esa semana no tenga plan. En cualquier otro caso es `null`.
- **Persona bloqueada:** puede registrar, pero no ve metas.
- **Cambiar una comida:**
  - Hasta 3 recetas, con `candidatas` del motor sin aflojar nunca restricciones ni alergias.
  - Se excluyen la receta actual y las demás recetas del plan de ese día.
  - Cada una se escala con `escalar` a las kcal de la comida del plan.
  - Si no queda ninguna: "No encontramos otra opción con tus restricciones".
- **Textos fijos:** "Comí esto", "Cambiar", "+ Extra", "+ 250 ml", "Deshacer", "Modo detallado", "Mis alimentos", "No lo encuentro: crear alimento", "en lugar de", "(versión anterior del plan)", "Otros registros del día", "Pasaste tu meta de hoy por N kcal". Pasarse de la meta se muestra con el color de aviso, nunca con el de peligro. Nunca se usan "dieta", "tratamiento", "mal" ni "exceso".
- **Commits:** convencionales, en español, sin `Co-Authored-By` ni atribución a IA. Sin push. Los archivos se agregan uno por uno (nunca `-A`), y `recursos/` queda afuera.
- **Finales de línea:** se preservan. `client/src/App.tsx` es CRLF: se edita con split/join de node o con Edit, nunca con `sed -i`, y se verifica con `git diff --stat`.
- **Verificación:** `npm test`, `npm --prefix client test` y `npm run build` (este último es el chequeo real de tipos).

## Review Focus

1. **Tildar en dos equipos sin conexión:** al sincronizar queda un solo registro y no se cuenta doble. La prueba va en la Task 1.
2. **Rearmar el plan después de tildar:** lo tildado conserva sus valores y Hoy lo marca "(versión anterior del plan)". Las pruebas van en la Task 3 (API) y la Task 5 (pantalla).
3. **Borrar o editar un alimento libre usado en un registro:** el registro no cambia. La prueba va en la Task 3.
4. **Registro de una persona bloqueada o sin plan:** guarda y suma, con `objetivos: null` y sin errores 500. La prueba va en la Task 3.
5. **Fechas inválidas, futuras o muy viejas, y cantidades en cero o negativas:** responden 400 con un mensaje en español. La prueba va en la Task 3.

---

### Task 1: Migración 10, sync y respaldo

**Files:**
- Modify: `server/db.js`, `server/sync/documentos.js`, `server/sync/motor.js`, `server/respaldo.js`, `server/sync/vincular.js` (si enumera tablas con datos)
- Test: `test/migracion10.test.js`, `test/sync-documentos.test.js`, `test/sync-motor.test.js`, `test/respaldo-api.test.js`, más los tests que fijan la versión de esquema (pasan de 9 a 10)

**Interfaces:**
- Produce las tablas con exactamente las columnas de la sección 1 del spec, sin `extra`.
- Produce los tipos `alimento_propio` (CON_UID, RANGO 2, datos `{persona, nombre, porcion_texto, porcion_g, kcal, prot, carb, grasa}`) y `comida` (CON_UID, RANGO 2, datos con todas las columnas de contenido del registro más `persona`).

- [ ] **Step 1: Pruebas que fallan**
  - **Migración:** pasa de v9 con datos a 10 sin perder nada, las tablas existen, se borra el cursor de la sync y se conserva `ultimo_envio`.
  - **Borrar persona:** deja lápidas de ambos tipos.
  - **Ida y vuelta:** funciona entre dos bases con `crearRemotoEnMemoria`.
  - **Mismo uid `pm|…` en dos equipos (Review Focus 1):** al sincronizar queda una sola fila y gana el `actualizado` más nuevo.
  - **Equipo que se actualiza tarde:** un equipo en v9 con el cursor al final migra y recibe los dos tipos, con `rechazados` vacío.
  - **Unificar personas:** mueve los registros y los alimentos libres. Los documentos dirigidos a la persona alias aterrizan en la que queda.
  - **Respaldo:** incluye y restaura las dos tablas. Un respaldo sin esas tablas se restaura con ellas vacías.
  - **Validación al recibir de la nube:** un `comida` sin `fecha` válida o sin `kcal` numérico lanza error y va a cuarentena.
- [ ] **Step 2:** correr las pruebas y confirmar que fallan.
- [ ] **Step 3: Implementar** siguiendo las migraciones 8 y 9 punto por punto: `sqlTriggersDocumento`, `personas_baja` con los tipos nuevos, todas las listas de `documentos.js`, unificar personas y alias.
- [ ] **Step 4:** `npm test` en verde.
- [ ] **Step 5: Commit** `feat(nutricion): tablas de registro y alimentos propios con sync y respaldo`.

### Task 2: Cálculo del registro

**Files:**
- Create: `server/nutricion/registro.js`
- Test: `test/nutricion-registro.test.js`

**Interfaces:**
- Consume `escalar` y `porcionTexto` del motor y el catálogo (`{alimentos: Map, recetas: Map}`).
- Produce:
  - `uidPlan(uidPersona, fecha, momento) → string`, que devuelve `pm|<uidPersona>|<fecha>|<momento>`.
  - `valoresAlimento(alimento, cantidad, unidad: 'g'|'porcion') → {nombre, gramos, kcal, prot, carb, grasa}`, calculado desde `por100` y `porcion.g`.
  - `valoresPropio(propio, cantidad, unidad) → {nombre, gramos|null, kcal, prot, carb, grasa}`. Lanza `Error('Ese alimento no tiene gramos por porción')` si piden `'g'` y no tiene `porcion_g`. Los macros que faltan valen 0.
  - `valoresComidaPlan(comida) → {nombre, kcal, prot, carb, grasa}`, desde una comida guardada del plan.
  - `valoresCambio(receta, kcalMeta, catalogo) → {nombre, kcal, prot, carb, grasa, items}`, escalada con `escalar`.
  - `reescalar(registro, cantidadNueva, unidadNueva) → {cantidad, unidad, gramos, kcal, prot, carb, grasa}`, en proporción a los valores guardados. Lanza un error si cambia la unidad y no hay `gramos`.
  - `totales(registros) → {kcal, prot, carb, grasa, ml}`, con valores redondeados a 1 decimal.
- [ ] **Step 1: Pruebas que fallan**
  - `valoresAlimento` con 150 g de arroz da `por100 × 1,5`.
  - `valoresAlimento` con 2 porciones da `porcion.g × 2`.
  - `valoresPropio` con 2 porciones duplica `kcal`, y en gramos sin `porcion_g` lanza error.
  - `reescalar` de 100 g a 50 g da la mitad. Pasar de porción a gramos usa `gramos`. Funciona igual aunque el catálogo haya cambiado, porque no lo lee.
  - `uidPlan` es estable.
  - `totales` suma y separa el agua.
- [ ] **Step 2:** correr las pruebas y confirmar que fallan.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** las pruebas pasan.
- [ ] **Step 5: Commit** `feat(nutricion): calculo de valores del registro`.

### Task 3: API de registro y alimentos libres

**Files:**
- Modify: `server/routes/nutricion.js`
- Test: `test/nutricion-registro-api.test.js`

**Interfaces:**
- Consume la Task 1 (tablas) y la Task 2 (`registro.js`), y `objetivos`, `bloqueo` y `faltaCuestionario` del motor.
- Produce las rutas de la sección 2 del spec (sin `/cambios`, que va en la Task 4), con estas formas:
  - `GET /registro?fecha` devuelve `{fecha, items: Registro[], totales, objetivos|null, plan_del_dia: Comida[]|null}`. `Registro` incluye `uid, origen, momento, nombre, cantidad, unidad, gramos, kcal, prot, carb, grasa, ml, receta_id, alimento_id, propio_uid, reemplaza, version_anterior: boolean`. `version_anterior` es `true` en un `plan` o `cambio` cuya receta del plan (`receta_id` o `reemplaza`) ya no coincide con la comida actual del plan para ese momento.
  - `POST /registro` responde 201 con el registro.
  - `PATCH /registro/:uid` y `DELETE /registro/:uid`.
  - `GET`, `POST`, `PATCH` y `DELETE /propios`.
- Comportamiento:
  - `POST origen:'plan'` hace un upsert con `uidPlan`.
  - `POST origen:'cambio'` hace un upsert con el mismo uid y guarda `reemplaza` = receta del plan.
  - Destildar es `DELETE /registro/:uidPlan`.
- [ ] **Step 1: Pruebas que fallan**
  - **Tildar:** una comida del plan da 201 con valores iguales a los del plan, y tildarla dos veces deja una sola fila.
  - **Cambiar:** reemplaza la fila tildada con la misma uid y deja `reemplaza` guardado.
  - **Alimento y libre:** suman en `totales`.
  - **Agua:** 50 da 201; 49 y 2001 dan 400.
  - **Rearmar después de tildar (Review Focus 2):** el registro conserva sus kcal y `version_anterior` es `true`.
  - **Borrar o editar un alimento libre usado (Review Focus 3):** el registro queda igual.
  - **Persona bloqueada (Review Focus 4):** `POST` da 201, `GET` trae `objetivos: null` y totales correctos.
  - **Sin plan esa semana y cuestionario completo:** `objetivos` sale del perfil.
  - **Errores (Review Focus 5):** fecha mal formada, a 2 días en el futuro o de hace más de 365 días da 400. Cantidad en 0 o negativa da 400. Alimento libre con nombre vacío o kcal 0 da 400. Todos con mensaje en español.
  - **`PATCH`:** cambia la cantidad y reescala.
  - **Personas aisladas:** un uid de otra persona da 404.
  - Se llama a `alFinalizar` después de cada escritura.
- [ ] **Step 2:** correr las pruebas y confirmar que fallan.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** `npm test` en verde.
- [ ] **Step 5: Commit** `feat(nutricion): api de registro y alimentos propios`.

### Task 4: Cambiar una comida

**Files:**
- Modify: `server/routes/nutricion.js`
- Test: `test/nutricion-registro-api.test.js`

**Interfaces:**
- Consume `candidatas`, `escalar`, el plan guardado y `valoresCambio` de la Task 2.
- Produce `GET /cambios?semana&fecha&momento` → `{opciones: [{receta_id, nombre, foto, kcal, prot, carb, grasa, items}]}` con hasta 3 opciones. Responde 404 si esa comida no existe en el plan y 409 si la persona está bloqueada.
- [ ] **Step 1: Pruebas que fallan**
  - Devuelve como mucho 3 opciones y ninguna repite la receta actual ni las del plan de ese día.
  - Con un cuestionario vegano o celíaco, ningún ingrediente de las opciones viola restricciones ni alergias.
  - Cada opción queda dentro de ±10 % de las kcal de la comida del plan, o es la mejor posible.
  - Sin candidatas devuelve `opciones: []`.
  - Las opciones salen en un orden determinístico.
- [ ] **Step 2:** correr las pruebas y confirmar que fallan.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** `npm test` en verde.
- [ ] **Step 5: Commit** `feat(nutricion): opciones equivalentes para cambiar una comida`.

### Task 5: Hoy con registro

**Files:**
- Modify: `client/src/api/nutricion.ts`, `client/src/api/tipos.ts`, `client/src/pages/nutricion/Nutricion.tsx`, `client/src/pages/nutricion/comun.tsx` (si hace falta), `client/src/styles/nutricion.css`
- Create: `client/src/components/nutricion/AnilloDia.tsx`, `client/src/components/nutricion/DialogoCambio.tsx`
- Test: `client/src/pages/nutricion/Nutricion.test.tsx`

**Interfaces:**
- Consume las APIs de las Tasks 3 y 4.
- Produce los hooks:
  - `useRegistro(fecha)` con clave `['nutricion','registro',fecha]`.
  - `useRegistrar()`, `useEditarRegistro()` y `useBorrarRegistro()`, que invalidan `['nutricion','registro']`.
  - `useCambios(semana, fecha, momento, habilitado)`.
  - `usePropios()`, `useGuardarPropio()` y `useBorrarPropio()`.
  - `hoyLocal()` ya existe; la pantalla agrega navegación de fecha de −7 a 0 días.

**Comportamiento:**
- Anillo de kcal consumido contra la meta y barras de macros.
- Agua con "+ 250 ml" y "Deshacer".
- En cada comida: el check "Comí esto", "Cambiar" (abre un diálogo con las opciones) y "+ Extra" (lleva a `/nutricion/registrar?momento=` de la Task 6).
- Si la comida se cambió, se muestra lo que comió con "en lugar de …".
- "(versión anterior del plan)" cuando `version_anterior` es `true`.
- "Otros registros del día", con opción de borrar cada uno.
- Al pasarse de la meta: "Pasaste tu meta de hoy por N kcal", en el color de aviso.
- Si la persona está bloqueada o no tiene plan: el registro del día sin metas.
- Las flechas de día van hasta 7 días hacia atrás y nunca a una fecha futura.

- [ ] **Step 1: Pruebas que fallan**
  - Tildar hace `POST` con `origen:'plan'` y destildar hace `DELETE` del uid `pm|…`.
  - "+ 250 ml" hace `POST` agua 250 y "Deshacer" borra el último registro de agua.
  - El diálogo de cambio lista las opciones y elegir una hace `POST` con `origen:'cambio'`. Sin opciones muestra el texto fijo.
  - Un registro con `version_anterior` muestra la nota.
  - Pasarse de la meta muestra el texto fijo y no usa la clase de peligro.
  - Una persona bloqueada ve el registro sin anillo de metas.
  - La navegación de días tiene el límite de 7.
  - Ninguna pantalla contiene "dieta", "tratamiento", "mal" ni "exceso".
- [ ] **Step 2:** correr las pruebas y confirmar que fallan.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** cliente completo y `npm run build` en verde.
- [ ] **Step 5: Commit** `feat(nutricion): registrar comidas, cambios y agua desde hoy`.

### Task 6: Buscador, modo detallado y Mis alimentos

**Files:**
- Create: `client/src/pages/nutricion/Registrar.tsx`, `client/src/pages/nutricion/MisAlimentos.tsx`
- Modify: `client/src/App.tsx` (CRLF; rutas lazy `/nutricion/registrar` y `/nutricion/mis-alimentos`), `client/src/pages/nutricion/Nutricion.tsx` (interruptor "Modo detallado" y enlace a "Mis alimentos")
- Test: `client/src/pages/nutricion/Registrar.test.tsx`

**Interfaces:**
- Consume los hooks de la Task 5 y `useCatalogoNutri`.
- Produce `modoDetallado(personaId) / guardarModoDetallado(personaId, v)`, guardado en `localStorage` con la clave `rf-nutri-detallado-<personaId>`.

**Comportamiento:**
- El buscador junta catálogo y alimentos libres, sin importar los acentos, y muestra primero los alimentos libres y los usados hace poco (los que aparecen en el registro de los últimos 7 días).
- En modo simple se registra por porciones caseras (½ a 10). En modo detallado se elige gramos o porciones y se ve el total en vivo.
- El momento viene del parámetro de la URL o queda vacío, y en ese caso el registro va a "Otros".
- "No lo encuentro: crear alimento" abre un formulario de alimento libre con las validaciones de las restricciones globales y, al guardar, lo deja elegido.
- Mis alimentos permite crear, editar y borrar, con confirmación usando `ConfirmarDialogo`.
- Un alimento libre sin `porcion_g` no ofrece la opción de gramos.

- [ ] **Step 1: Pruebas que fallan**
  - La búsqueda de "limon" encuentra "Limón".
  - Los alimentos libres aparecen primero.
  - Guardar en modo simple hace `POST` de `alimento` con `unidad:'porcion'`.
  - Guardar en modo detallado con 150 g hace `POST` con `unidad:'g'` y `cantidad: 150`, y el total en vivo es el correcto.
  - Crear un alimento libre desde "No lo encuentro" hace `POST /propios` y después lo registra.
  - Un alimento libre sin `porcion_g` no muestra la opción de gramos.
  - Los errores de validación del formulario se muestran sin enviar.
  - El modo detallado se recuerda por persona.
- [ ] **Step 2:** correr las pruebas y confirmar que fallan.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** cliente completo y `npm run build` en verde.
- [ ] **Step 5: Commit** `feat(nutricion): buscador de registro, modo detallado y mis alimentos`.

### Task 7: Lista de prueba y cierre

**Files:**
- Create: `docs/superpowers/2026-12-03-nutricion-0-7-lista-de-prueba.md`

- [ ] **Step 1: Lista manual para la PC y el celular.** Cubre:
  - tildar y destildar;
  - cambiar una comida;
  - extra por porciones;
  - modo detallado en gramos;
  - crear y reusar un alimento libre;
  - agua con deshacer;
  - días anteriores;
  - registro de una persona bloqueada;
  - tildar en dos equipos con Pro sin que se cuente doble;
  - rearmar el plan después de tildar;
  - textos fijos citados tal cual.
- [ ] **Step 2: Verificación.** `npm test`, `npm --prefix client test` y `npm run build` en verde. Pegar los resúmenes en la lista.
- [ ] **Step 3: Commit** `docs(nutricion): lista de prueba de la 0.7`.
