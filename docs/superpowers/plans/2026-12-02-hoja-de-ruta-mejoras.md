# Plan de mejoras de Rumbo Fit (después de la v0.5.0)

## Contexto
Rumbo Fit (D:\apps\Mi_Gym) ya tiene entrenamiento, rutinas, catálogo de 873 ejercicios, Running con GPS, clases de YouTube, Progreso y sync Pro. Le falta una sección de **Nutrición**, y hay mejoras pendientes en el resto. El dueño pidió un plan completo: Nutrición con cuestionario por persona, lista de alimentos que se consiguen en Argentina, planes de comida completos con imágenes y registro; y un análisis con mejoras para lo demás.

Decisiones del dueño (2026-12-02):
- Los planes los arma un **motor propio con reglas**, dentro de la app: sin IA, sin internet, sin costo por uso, siempre el mismo resultado.
- **Fotos reales con licencia libre** de Wikimedia Commons, con crédito al autor, empaquetadas para usarse sin conexión. Ninguna imagen hecha con IA.
- **Registro en dos modos**: simple (tildar comidas del plan, cambiarlas, sumar extras) y detallado (gramos y porciones con total de calorías y macros).
- **Nutrición es toda gratis.** Pro sigue sumando solo la sincronización.

Hallazgos que ordenan el diseño:
- **La nube no cambia.** Supabase guarda documentos genéricos y las versiones viejas ignoran los tipos nuevos (`server/sync/documentos.js:472`). La migración v9 sí tiene que borrar el cursor de la sync.
- **Alimentos y recetas van como JSON en el repo** (patrón `server/carreras/planes.json`). Solo las fotos se empaquetan aparte, en `dist-alimentos/`. No pueden ir en `dist-catalogo`, porque `preparar-catalogo.js` lo borra entero.
- **El peso objetivo va en un documento nuevo `nutri_perfil`, no en `perfil`.** Si fuera en `perfil`, una v0.5 que guarde el perfil lo pisaría.
- **Se reutiliza lo que ya existe:**
  - `server/calculos.js`: `bmr` Mifflin-St Jeor, `tdee`, `caloriasObjetivo`, `macros`.
  - `respuestaPerfil` en `server/routes/progreso.js`.
  - El último peso de `medidas`.
  - El patrón de fotos del catálogo de ejercicios (`scripts/preparar-catalogo.js`, sharp, webp 480 px).

---

## Fase 0 — Versión 0.5.1 (antes de Nutrición, ~1 semana)
Cosas baratas que corrigen lo que se ve y bajan el riesgo de la 0.6:
1. Publicar el arreglo del "0 kg" del Historial (`c330f01`, ya en `main` local).
2. Probar las clases de la 0.5.0 en el celular con `docs/superpowers/2026-12-01-clases-youtube-lista-de-prueba.md` y cargar las primeras categorías de Rumbo.
3. Que el notch no tape el buscador fijo (`env(safe-area-inset-top)`).
4. Estabilizar las pruebas inestables de `EntrenarGrupo` y `Correr`: esperas con `findBy` y relojes falsos en lugar de tiempos fijos. Sin esto no se sostiene el desarrollo guiado por pruebas de Nutrición.
5. Cargar cada página por separado con `React.lazy` en `client/src/App.tsx` (CRLF). Hoy todo es un solo archivo de 483 KB y Nutrición suma varias páginas.

## Fase 1 — Nutrición

### Fuente de los datos
- **Valores nutricionales:** USDA FoodData Central (dominio público, CC0). Cada alimento guarda su `fdc_id` para poder rastrear el valor.
- **Fuentes que no se redistribuyen:** ARGENFOODS y CENEXA (licencia dudosa) solo sirven para chequear a mano. Open Food Facts no se usa (ODbL).
- **Productos envasados:** valores del rótulo (`fuente:'rotulo'`).
- **Nombres argentinos y porciones caseras:** escritos de cero, basados en las Guías Alimentarias para la Población Argentina.
- **Platos (milanesa, tarta, guiso):** son recetas, y sus valores se calculan desde los ingredientes.

### Datos estáticos (`server/nutricion/`)
- **`alimentos.json`** (~250 alimentos), con esta forma:
  `{id, nombre, grupo, por100:{kcal,prot,carb,grasa,fibra}, porcion:{texto:'1 taza', g}, paso_g, tags:[vegano, vegetariano, sin_tacc, sin_lactosa], alergenos:[...], costo:1..3, basico, fdc_id, fuente, foto}`.
  Grupos: cereales, legumbres, verduras, frutas, lácteos, carnes, huevos, aceites, frutos secos, azúcares, bebidas.
- **`recetas.json`** (~60 plantillas), con esta forma:
  `{id, nombre, momentos, minutos, costo, componentes:[{alimento, rol: proteina|carbo|grasa|libre, g_base, min_g, max_g}], pasos, foto}`.
  Las etiquetas de cada receta salen de sus ingredientes.
- **`fotos.json`:** id → archivo de Commons.
- **`catalogo.js`:** carga y valida los JSON al arrancar y expone la versión.

### Tablas por persona (migración v9 en `server/db.js`, sincronizadas)
| Tabla | Tipo de sync | RANGO | Contenido |
|---|---|---|---|
| `nutricion_perfil(persona_id PK, datos JSON, actualizado)` | `nutri_perfil` (clave persona_uid) | 1 | Cuestionario, alimentos tildados, peso objetivo, ritmo y fecha en que aceptó el aviso. |
| `nutricion_planes(id, persona_id, semana, semilla, version_catalogo, objetivos JSON, contenido JSON, generado, actualizado)` UNIQUE(persona_id, semana) | `nutri_plan` (persona_uid\|semana) | 2 | Copia completa de la semana: si el catálogo cambia, el plan no. |
| `nutricion_registro(id, uid, persona_id, fecha, momento, origen, plan_comida, alimento_id, receta_id, gramos, porciones, kcal, prot, carb, grasa, nota, actualizado)` | `comida` (CON_UID) | 2 | Una fila por registro, para que dos equipos no se pisen. El agua es `origen='agua'`. Los macros se copian, así un registro nunca se pierde. |

Lista para cada tipo nuevo (como las migraciones 7 y 8):
- **`server/db.js`:** `COLUMNAS`, `sqlTriggersDocumento`, recrear `personas_baja` con los tres tipos y `DELETE FROM sync_estado WHERE clave IN ('cursor','eco','pendientes','rechazados')`.
- **`server/sync/documentos.js`:** `TIPOS`, `CON_UID`, lectores, consulta en `cambiosLocales`, manejadores y las ~6 listas de tablas.
- **`server/sync/motor.js`:** agregar los tipos a `RANGO`.
- **`server/respaldo.js`:** `TABLAS_USUARIO` y la lista de `persona_id`.
- **`server/app.js`:** agregar `/api/nutricion` a `conPersona`.

### Cuestionario (asistente de ~8 pasos; se puede pausar y retomar)
0. **Aviso y seguridad.** Pregunta por embarazo o lactancia, y por diabetes, enfermedad renal o trastorno de la conducta alimentaria. Toma la edad de `perfil`. Si es menor de 18 o responde que sí a algo: **no se arma plan**, se muestra "Consultá con un/a nutricionista matriculado/a" y queda el registro libre. Hay que aceptar el aviso para seguir.
1. **Objetivo:** bajar grasa / mantener / ganar músculo / comer más sano. Peso objetivo (opcional). Ritmo: tranqui (0,25 kg/sem) o moderado (0,5 kg/sem), nunca más del 1 % del peso por semana.
2. **Datos del cuerpo:** salen de `perfil` y del último peso; se piden solo si faltan.
3. **Restricciones:** vegetariano, vegano, sin TACC, sin lactosa, alergias, "no me gusta", "no como cerdo/pescado".
4. **Alimentos que conseguís:** lista con foto por grupo. Botones "todo el grupo" y "lo básico". Vienen tildados los `basico`.
5. **Comidas por día:** de 3 a 6 (desayuno, colación, almuerzo, merienda, cena, colación de la noche).
6. **Tiempo para cocinar y presupuesto:** <10 min / ≤30 min / me gusta cocinar; ajustado / medio / sin drama.
7. **Entrenamiento:** días y horario. Se precargan con las sesiones de los últimos 30 días y sirven para ubicar la comida de antes y la de después.
8. **Agua:** meta de 35 ml por kg, que se puede editar. Resumen y botón "Generar mi plan".

### Motor de planes (`server/nutricion/motor.js`, funciones puras)
- **Objetivos:**
  - Calorías: `tdee(bmr)` menos el ritmo (kg × 7700 / 7), o `caloriasObjetivo`.
  - Piso: nunca menos de 1200 kcal (mujer) o 1500 (hombre), ni menos que el `bmr`.
  - Macros con `macros()`.
- **Reparto:** porcentajes fijos por comida (con 4 comidas: 25/35/15/25). Los días de entrenamiento, la comida de antes y la de después reciben un 5 % más de calorías y más carbohidratos.
- **Candidatas:**
  - Recetas que cumplen restricciones, alergias, disgustos, alimentos tildados, tiempo y presupuesto.
  - Si quedan menos de 2, se afloja en este orden: costo → tiempo → alimentos tildados. Restricciones y alergias nunca se aflojan. Lo aflojado queda marcado en el plan.
- **Elección semanal:**
  - Se sortea con una semilla fija por persona y semana (mulberry32), así sale siempre el mismo plan.
  - Sin repetir una receta en 2 días seguidos ni más de 2 veces por semana.
- **Escalado:**
  - Se ajustan las porciones por rol dentro de mín/máx y se redondean a `paso_g` y a una porción casera ("1½ taza").
  - Tolerancia: ±10 % de calorías por comida, ±5 % por día, proteína ≥ 90 % de la meta.
- **Cambios:** alimentos del mismo grupo que respeten las restricciones, con la cantidad ajustada a las mismas calorías.
- **Lista de compras:** suma los gramos por alimento y los pasa a unidades de compra, agrupados por góndola.

### API (`server/routes/nutricion.js`)
- `GET/PUT /perfil`
- `GET /catalogo?q=&grupo=`: busca sin importar los acentos (`normalizar.js`).
- `POST /planes {semana}`: genera el plan o lo vuelve a generar con otra semilla.
- `GET /planes/:semana`
- `GET/POST /registro` y `DELETE /registro/:id`
- `GET /resumen?fecha=`
- `GET /compras?desde&hasta`

### Pantallas (`client/src/pages/nutricion/`, API en `client/src/api/nutricion.ts`)
- **Hoy:**
  - Anillo de calorías y barras de macros en SVG propio (como `GraficoBarras`).
  - Botón para sumar agua de a 250 ml.
  - Tarjetas de las comidas con foto, para tildar, "Cambiar" y "+ Extra".
- **Cuestionario.**
- **Plan de la semana:** grilla de 7 días, "Regenerar" y "Lista de compras".
- **Comida:** foto, ingredientes en porción casera y gramos, pasos y macros.
- **Cambiar comida:** diálogo con equivalentes.
- **Registrar:** modo simple o detallado (buscar un alimento y elegir porciones o gramos). La app recuerda el modo elegido.
- **Lista de compras:** el tildado queda solo en el equipo.
- **Historial semanal:** calorías contra objetivo, y el peso objetivo como línea punteada en el gráfico de peso de Progreso.
- **Créditos de fotos:** pantalla propia en Ajustes, y el crédito al pie de cada foto.

**Navegación:**
- En la PC, la barra lateral muestra las 7 secciones.
- En el celular, la barra inferior queda en 5: **Inicio · Entrenar · Nutrición · Progreso · Más**. "Más" agrupa Ejercicios, Rutinas, Correr y Ajustes.
- Hace falta un campo `movil` en `client/src/app/rutas.ts` y el botón "Más" en `client/src/app/Layout.tsx`.

### Fotos (sin IA)
- **Script `scripts/importar-fotos-alimentos.js`:**
  - Consulta la API de Commons (`imageinfo` + `extmetadata`) y **falla si la licencia no es CC0, dominio público, CC BY o CC BY-SA**.
  - Convierte con sharp a webp de 480 px y genera `dist-alimentos/img/<id>.webp` y `dist-alimentos/creditos.json` (~8 MB).
- **Cableado, como el catálogo de ejercicios:**
  - `server/config.js` lee `MI_GYM_IMG_ALIMENTOS`.
  - `server/app.js` sirve `/img-alimentos`.
  - `scripts/instalador.js` y `scripts/android-stage.js` copian la carpeta (el de Android falla si falta).
  - `NodeRunner.kt` pasa la variable de entorno.
- **Si falta una foto:** se muestra el ícono del grupo.
- **Créditos:** se agregan a `THIRD_PARTY_NOTICES.md` (USDA y fotos de Commons).

### Entregas
- **0.6.0: catálogo, cuestionario y plan semanal.**
  - Incluye: la migración v9 con las 3 tablas, la sync y el respaldo, la barra "Más", las fotos y la pantalla de créditos.
  - Curar los datos lleva unas 2 semanas. Si hace falta, sale con ~150 alimentos.
- **0.7.0: registro.** Modos simple y detallado, cambios, extras, agua y anillo del día.
- **0.8.0: compras e historial.** Lista de compras, historial semanal, peso objetivo en Progreso y exportar el registro a CSV.
- **0.9.0 (opcional): recetas destacadas.** Las carga el dueño, con el mismo patrón de las clases (`server/clases/rumbo.js` + Supabase + modo administrador).

## Fase 2 — Mejoras del resto, en este orden
| # | Mejora | Impacto / esfuerzo | Dónde |
|---|---|---|---|
| 1 | Sugerir subir el peso cuando se completaron las repeticiones (+2,5 kg tren superior, +5 kg inferior) | Alto / bajo | Función pura junto a `ultimasSeries` en `server/routes/sesiones.js:75` |
| 2 | Festejo de récords (peso máximo y 1RM) | Medio / bajo | `e1rmEpley` ya existe |
| 3 | Peso objetivo por ejercicio en la rutina | Medio / bajo | Migración v10 en `rutina_ejercicios` + documento de rutina |
| 4 | Bienvenida inicial: persona → perfil → rutina o plan de comidas | Alto / medio | Pantalla nueva en el primer arranque |
| 5 | Rachas y meta semanal (entrenos y días con comidas anotadas) | Medio / bajo | Inicio |
| 6 | Mails de inicio de sesión por dominio propio + Resend en lugar de Gmail SMTP | Medio / bajo | Supabase, configuración de Auth |
| 7 | Selector "Ver de:" en Progreso (requisito del modelo B2B) | Medio / bajo | `client/src/pages/Progreso.tsx` |
| 8 | Recordatorios locales (entreno, agua, comidas) | Alto / alto | Android: WorkManager + método del puente con clave. Windows: notificación del sistema |
| 9 | Rediseñar la pantalla Elegir persona | Bajo / bajo | Junto con la barra "Más" |
| 10 | iPhone como PWA (necesita modo solo nube o IndexedDB) | Alto para el negocio / muy alto | Diseño propio, no antes de la 0.8 |
| 11 | Panel para profes: compartir y que el profe vea a sus alumnos | Alto más adelante / alto | Después de 6 y 7, cuando 3 gimnasios confirmen que pagarían |
| 12 | Superseries | Bajo / medio | Más adelante |

## Riesgos y notas legales
- **Salud (Argentina):**
  - Se habla de "plan orientativo", nunca de "dieta" ni "tratamiento": la Ley 24.301 reserva la prescripción a nutricionistas matriculados.
  - Lleva el aviso aceptado con fecha, el piso de calorías, el tope de pérdida semanal y las exclusiones.
  - No se hacen afirmaciones de salud sobre productos (Ley 27.642).
  - Conviene que un nutricionista revise la 0.6 antes de publicarla, lo que además sirve como respaldo para promocionarla.
- **Fotos:**
  - CC BY-SA pide crédito, enlace a la licencia y aviso de "redimensionada".
  - Evitar fotos con marcas o personas reconocibles.
- **Datos:**
  - USDA es libre.
  - ARGENFOODS y CENEXA no se publican sin permiso escrito.
- **No perder datos:**
  - El registro va en filas con uid y el plan como copia guardada.
  - Los tipos nuevos entran en el respaldo y en la prueba de sync con cambios al azar.
  - La migración incluye la limpieza del cursor.
  - Mezclar equipos con 0.5 y 0.6 es seguro.

## Verificación (cada entrega)
- **Pruebas del servidor (`npm test`):**
  - `test/nutricion-catalogo.test.js`: porciones mayores a 0, calorías que cierran con 4/4/9 ±15 %, etiquetas coherentes, cada foto con crédito.
  - `test/nutricion-motor.test.js`: mismo plan con la misma entrada; ningún alimento que viole restricciones (200 cuestionarios al azar); día dentro de ±5 % y nunca bajo el piso; repeticiones ≤ 2 por semana; los cambios conservan las calorías ±10 %; la lista de compras suma igual que el plan; menores y exclusiones bloqueados.
  - `test/nutricion-api.test.js`.
  - `test/migracion9.test.js`, que migra desde v8 con datos.
  - Ida y vuelta de la sync y lápidas al borrar una persona, en `sync-documentos`/`respaldo`.
  - Los tests de cableado: `estaticos`, `instalador`, `android`.
- **Cliente:** `npm --prefix client test` con el asistente, el plan, el registro y la barra "Más".
- **Tipos:** `npm run build`, que es el chequeo real con `tsc -b`.
- **A mano:**
  - Sincronizar entre dos equipos con una cuenta Pro.
  - Probar el APK en un celular real: fotos sin conexión, barra "Más" y cuestionario completo.
  - Una lista de prueba por versión en `docs/superpowers/`.
- **Forma de trabajo:** como en las entregas anteriores, cada entrega arranca con su propio diseño y plan de tareas (brainstorming → writing-plans) y se ejecuta con subagentes y revisión.
