# Nutrición 0.6: catálogo, cuestionario y plan semanal (diseño)

Fecha: 2026-12-02. Primera entrega de la sección Nutrición prevista en `docs/superpowers/plans/2026-12-02-hoja-de-ruta-mejoras.md`. La 0.7 agrega el registro de comidas y la 0.8 la lista de compras y el historial.

## Intención

El dueño quiere que Rumbo Fit ayude a comer según el objetivo de cada persona, con alimentos que se consiguen en Argentina. En esta entrega la persona completa un cuestionario y la app le arma un plan semanal de comidas, con fotos, porciones caseras, calorías y macros.

El plan lo genera la propia app con reglas fijas: funciona sin internet, no usa IA, no tiene costo por uso y, con los mismos datos, da siempre el mismo resultado.

## Objetivos

- Que cualquier persona del equipo (las personas de la app) tenga un plan semanal orientativo armado con sus datos y sus gustos.
- Que el plan use solo alimentos que esa persona marcó como disponibles y respete sus restricciones y alergias, sin excepción.
- Que todo funcione sin conexión, en la PC y en el celular.
- Que el cuestionario y los planes viajen entre equipos con la sincronización Pro, como el resto de los datos.

## No objetivos (quedan para después)

- Registrar lo que se comió, los extras, el agua consumida o los cambios de una comida por otra: va en la 0.7.
- Lista de compras, historial y peso objetivo en el gráfico de Progreso: van en la 0.8.
- Recetas destacadas cargadas por el dueño desde la nube: van en la 0.9.
- Escanear códigos de barra, sacar fotos de la comida, recordatorios.

## Anti-objetivos

- Cualquier imagen, texto o plan generado con IA.
- Presentar el plan como "dieta", "tratamiento" o indicación médica. Es un **plan orientativo** (la Ley 24.301 reserva la prescripción de dietas a nutricionistas matriculados).
- Armar un plan para alguien que no debería seguirlo sin un profesional (ver Seguridad).
- Que una versión vieja de la app (0.5) borre o pise datos de Nutrición al sincronizar.

## Enfoques considerados

- **Datos en archivos de la app + motor en el servidor local + guardado por persona sincronizado (elegido).** Es el mismo camino que ya usan los planes de Running (archivo JSON en el repo), el catálogo de ejercicios (fotos empaquetadas aparte) y las rutinas y carreras (tablas por persona que viajan con la sync).
- **Catálogo en la nube (Supabase):** descartado, porque rompería el uso sin conexión.
- **Motor en el cliente (React):** descartado, porque duplicaría `server/calculos.js` y sería más difícil de probar.
- **Catálogo cargado en una tabla de la base:** descartado, porque obliga a importarlo en cada actualización sin ninguna ventaja.

Decisiones del dueño:
- Motor propio con reglas.
- Fotos reales con licencia libre de Wikimedia Commons, con crédito al autor.
- Nutrición toda gratis; Pro solo suma la sincronización, como hoy.
- **Catálogo chico** para salir antes: unos 120 alimentos y 35 recetas, que Claude arma y el dueño revisa en una planilla antes de bajar las fotos.

## Diseño

### 1. Catálogo (archivos en `server/nutricion/`)

**Fuente de los valores:** USDA FoodData Central (SR Legacy y Foundation), de dominio público. Cada alimento guarda su `fdc_id` para poder rastrear el valor.
- Los valores de productos envasados típicos argentinos pueden salir del rótulo, marcados `fuente: 'rotulo'`.
- ARGENFOODS y CENEXA solo se usan para chequear a mano; sus datos no se copian.
- Los nombres argentinos y las porciones caseras se escriben de cero, tomando como referencia las Guías Alimentarias para la Población Argentina.

**`alimentos.json`** (unos 120 alimentos):
```
{ id: 'arroz-blanco', nombre: 'Arroz blanco (cocido)', grupo: 'cereales',
  por100: { kcal, prot, carb, grasa, fibra },
  porcion: { texto: '1 taza', g: 160 }, paso_g: 20,
  tags: ['vegano', 'vegetariano', 'sin_tacc', 'sin_lactosa'],
  alergenos: [],            // gluten, leche, huevo, mani, frutos_secos, pescado, mariscos, soja
  carne: null,              // 'vaca' | 'pollo' | 'cerdo' | 'pescado' | null, para "no como cerdo/pescado"
  costo: 1,                 // 1 barato, 2 medio, 3 caro
  basico: true,             // viene tildado en el cuestionario
  fdc_id: 168878, fuente: 'usda', foto: 'arroz-blanco' }
```
Grupos: cereales y derivados, legumbres, verduras, frutas, lácteos, carnes, huevos, aceites y grasas, frutos secos y semillas, azúcares y dulces, bebidas.

**`recetas.json`** (unas 35 plantillas de comida):
```
{ id: 'tostadas-queso-tomate', nombre: 'Tostadas con queso y tomate',
  momentos: ['desayuno', 'merienda'], minutos: 5, costo: 1,
  componentes: [ { alimento: 'pan-integral', rol: 'carbo', g_base: 60, min_g: 30, max_g: 120 },
                 { alimento: 'queso-untable', rol: 'proteina', g_base: 30, min_g: 15, max_g: 60 },
                 { alimento: 'tomate', rol: 'libre', g_base: 80, min_g: 80, max_g: 80 } ],
  pasos: ['Tostá el pan...', '...'], foto: 'tostadas-queso-tomate' }
```
- Las etiquetas, los alérgenos y el costo de cada receta se calculan desde sus ingredientes: una receta es vegana solo si todos sus ingredientes lo son.
- Momentos posibles: `desayuno`, `colacion_manana`, `almuerzo`, `merienda`, `cena`, `colacion_noche`. Cada momento necesita al menos 4 recetas, y al menos 2 de ellas tienen que servir para vegetarianos y 2 para sin TACC.

**`fotos.json`:** `id → { archivo: 'File:...jpg' }` en Commons.

**`catalogo.js`:** carga y valida los JSON al arrancar. Valida que:
- cada componente apunte a un alimento existente;
- las calorías cierren con la cuenta 4/4/9 con un margen de ±15 %;
- no haya ids repetidos.

Si algo no cierra, la app no arranca y las pruebas fallan. También expone `VERSION_CATALOGO`: un número fijo que se sube a mano al cambiar los datos.

**Planilla de revisión:** antes de bajar las fotos, se genera `docs/nutricion/catalogo-revision.csv` con nombre, grupo, porción, calorías, macros, etiquetas y la foto propuesta (con el link a Commons) para que el dueño la revise. Las correcciones vuelven a los JSON.

### 2. Fotos (sin IA)

- **`scripts/importar-fotos-alimentos.js`:**
  - Lee `fotos.json` y consulta la API de Commons (`imageinfo` + `extmetadata`).
  - **Falla** si la licencia no es CC0, dominio público, CC BY o CC BY-SA.
  - Descarga cada foto, la convierte con sharp a webp de 480 px de ancho con calidad 70 (como `scripts/preparar-catalogo.js`) y escribe `dist-alimentos/img/<id>.webp` y `dist-alimentos/creditos.json` (autor, licencia, link a la licencia, link al original y la nota "redimensionada").
  - Las fotos van en una carpeta propia: no pueden ir en `dist-catalogo`, porque `preparar-catalogo.js` la borra entera.
- **Cableado** (igual que el catálogo de ejercicios):
  - `server/config.js` lee `MI_GYM_IMG_ALIMENTOS`, por defecto `dist-alimentos/img`.
  - `server/app.js` sirve `/img-alimentos` con `express.static`.
  - `scripts/instalador.js` copia `dist-alimentos`.
  - `scripts/android-stage.js` la copia y falla si falta.
  - `NodeRunner.kt` pasa la variable de entorno.
- **Si falta una foto:** la app muestra el ícono del grupo, nunca una imagen rota.
- **Créditos:**
  - Una pantalla "Créditos de fotos" en Ajustes, que lee `creditos.json` desde `GET /api/nutricion/creditos`.
  - Una línea chica "Foto: Autor, licencia" debajo de cada foto grande.
  - Un párrafo en `THIRD_PARTY_NOTICES.md` (USDA y Wikimedia Commons, remitiendo a `creditos.json`).

### 3. Datos por persona (migración 9 en `server/db.js`)

| Tabla | Tipo de sync | Clave | RANGO |
|---|---|---|---|
| `nutricion_perfil (persona_id INTEGER PRIMARY KEY REFERENCES personas ON DELETE CASCADE, datos TEXT NOT NULL, actualizado TEXT)` | `nutri_perfil` | uid de la persona | 1 |
| `nutricion_planes (id INTEGER PRIMARY KEY, persona_id ... ON DELETE CASCADE, semana TEXT NOT NULL, semilla INTEGER NOT NULL, version_catalogo INTEGER NOT NULL, objetivos TEXT NOT NULL, contenido TEXT NOT NULL, generado TEXT NOT NULL, actualizado TEXT, UNIQUE(persona_id, semana))` | `nutri_plan` | `uid_persona\|semana` | 2 |

- **`nutricion_perfil.datos`** es un JSON con:
  - las respuestas del cuestionario;
  - los ids de alimentos tildados;
  - el peso objetivo y el ritmo;
  - la fecha en que aceptó el aviso (`aviso_aceptado`);
  - el paso del cuestionario en el que quedó (`paso`), para poder retomarlo.

  El peso objetivo va acá y no en `perfil`: una 0.5 que guarde el perfil pisaría el documento entero.
- **`nutricion_planes.contenido`** es la semana completa ya calculada: por día, las comidas con receta, ingredientes en gramos y porción casera, y calorías y macros. Así el plan guardado no cambia aunque el catálogo se actualice.
- **`semana`** es la fecha ISO del lunes (`2026-12-07`).
- **La migración**, como las migraciones 7 y 8:
  - `COLUMNAS`;
  - `sqlTriggersDocumento` para las dos tablas;
  - recrear `personas_baja` sumando `nutri_perfil` y `nutri_plan`;
  - `DELETE FROM sync_estado WHERE clave IN ('cursor','eco','pendientes','rechazados')`, para que un equipo que se actualice tarde vuelva a bajar lo que antes ignoraba.
- **La sync:**
  - En `server/sync/documentos.js`: los tipos en `TIPOS`, los lectores, la consulta en `cambiosLocales`, los manejadores con `personaOReviva` y todas las listas de tablas (baja por persona, máximo de `actualizado`, unificación de personas).
  - `RANGO` en `server/sync/motor.js`.
  - `TABLAS_USUARIO` y la lista de `persona_id` en `server/respaldo.js`.
  - Los tipos nuevos que llegan a una 0.5 se ignoran (`documentos.js:472`), y la nube no cambia.
- La tabla del registro de comidas (`nutricion_registro`, tipo `comida`) recién se crea en la 0.7, con su propia migración.

### 4. Cuestionario

Es un asistente paso a paso. El borrador se guarda en cada paso y se puede salir y retomar.

0. **Aviso y seguridad:**
   - Se muestra el texto del aviso (ver Seguridad) y hay que tildar "Entiendo" para seguir.
   - Preguntas: "¿Estás embarazada o dando la teta?" (solo si el perfil dice mujer) y "¿Tenés diabetes, una enfermedad renal o un trastorno de la conducta alimentaria, actual o pasado?".
   - Si la edad del perfil es menor a 18 o responde que sí a alguna: **no se arma plan**. Se muestra "Para tu caso, armá tu alimentación con un/a nutricionista matriculado/a" y la pantalla de Nutrición lo recuerda. Las respuestas igual se guardan.
1. **Objetivo:**
   - Bajar grasa, mantener, ganar músculo o comer más sano. "Comer más sano" usa las calorías de mantenimiento.
   - Peso objetivo, opcional: solo para mostrar el avance, no cambia las calorías.
   - Ritmo, solo al bajar o subir: "tranqui" (0,25 kg por semana) o "moderado" (0,5 kg por semana), nunca más del 1 % del peso por semana.
2. **Datos del cuerpo:**
   - Toma altura, edad, sexo y actividad de `perfil` y el último peso de `medidas`.
   - Si falta algo, lo pide acá y lo guarda en esos mismos lugares (`PUT /api/perfil` y una medida nueva), así la calculadora de Progreso queda al día.
3. **Restricciones:**
   - Vegetariano, vegano, sin TACC, sin lactosa.
   - Alergias (la lista de alérgenos).
   - "No como" cerdo o pescado.
   - "No me gusta": buscador de alimentos del catálogo.
4. **Alimentos que conseguís:**
   - Lista por grupo con foto chica.
   - Botones "Todo el grupo" y "Solo lo básico". Vienen tildados los `basico`.
   - Hace falta tener al menos un alimento con proteína tildado.
5. **Comidas por día:**
   - De 3 a 6, eligiendo cuáles: desayuno, colación de la mañana, almuerzo, merienda, cena, colación de la noche.
   - Por defecto: desayuno, almuerzo, merienda y cena.
6. **Tiempo y presupuesto:**
   - Tiempo para cocinar: "casi nada" (recetas de hasta 10 min), "un rato" (hasta 30) o "me gusta cocinar" (sin tope).
   - Presupuesto: "ajustado" (costo 1), "medio" (hasta 2) o "sin drama" (hasta 3).
7. **Entrenamiento:**
   - Qué días y en qué momento entrena: mañana, mediodía, tarde o noche.
   - Se precarga con los días de la semana en que tuvo sesiones en los últimos 30 días.
8. **Agua y resumen:**
   - Meta sugerida de 35 ml por kg, que se puede editar. En la 0.6 solo se muestra.
   - Resumen de lo elegido y botón **"Armar mi plan"**.

### 5. Motor (`server/nutricion/motor.js`, funciones puras sin acceso a la base)

1. **`objetivos(perfil, peso, np)`:**
   - Base: `tdee(bmr(...), actividad)`, de `server/calculos.js`.
   - Calorías al bajar o subir: base −/+ `ritmo_kg × 7700 / 7`. Al mantener o comer sano: igual a la base.
   - **Piso:** nunca menos de 1200 kcal (mujer) o 1500 (hombre), ni menos que el `bmr`.
   - **Techo:** al subir, como máximo base + 500.
   - Macros con `macros()` de `calculos.js`.
   - Devuelve `{kcal, prot, carb, grasa, agua_ml}`.
2. **`reparto(momentos, entrenamiento, dia)`:**
   - Porcentajes fijos por cantidad de comidas:
     - 3 comidas: 30/40/30.
     - 4 comidas: 25/35/15/25.
     - 5 comidas: 20/10/30/15/25.
     - 6 comidas: 20/10/30/15/20/5.
   - En un día de entrenamiento, la comida anterior al momento de entrenar se marca "antes de entrenar" y la siguiente "después de entrenar". Cada una recibe un 5 % más de calorías, que se descuentan de las demás en partes iguales.
3. **`candidatas(momento, np, catalogo)`:**
   - Recetas del momento cuyos ingredientes:
     - cumplen las restricciones, las alergias, el "no como" y el "no me gusta";
     - están todos tildados como disponibles (los de rol `libre` también);
     - y entran en el tiempo y el presupuesto.
   - Si quedan menos de 2, se afloja en este orden: presupuesto → tiempo → disponibles. Las restricciones, las alergias y el "no como" **nunca se aflojan**.
   - Lo aflojado queda en el plan para mostrar "Algunas comidas usan alimentos que no marcaste" o lo que corresponda.
   - Si aun así no queda ninguna, ese momento queda vacío y se avisa "No encontramos comidas para la cena con tus restricciones".
4. **`elegir(semana, uidPersona, semilla)`:**
   - Sorteo con `mulberry32(hash(uidPersona + semana + semilla))`.
   - Para cada día y momento elige entre las candidatas, sin repetir la receta del día anterior en ese momento y sin usar una misma receta más de 2 veces por semana.
   - Si no alcanza, permite hasta 3 y lo marca.
5. **`escalar(receta, kcalMeta, protMeta)`:**
   - Busca factores por rol (proteína, carbo, grasa) dentro de `min_g..max_g`, en una grilla fija para que sea determinístico, minimizando el error de calorías y luego el de proteína.
   - Los `libre` quedan en `g_base`.
   - Redondea cada ingrediente a `paso_g` y lo traduce a porción casera: `g / porcion.g` redondeado a ½ ("1½ taza"; si da menos de ½, se muestran los gramos).
6. **Tolerancias:** cada comida dentro de ±10 % de su meta; el día dentro de ±5 %; la proteína del día en al menos el 90 % de la meta.
   - Si el escalado no llega, se prueba otra candidata.
   - Si ninguna llega, se acepta la mejor y el día queda marcado "aproximado".
7. **`generarPlan(...)`** devuelve `{semana, semilla, version_catalogo, objetivos, dias:[{fecha, entrena, comidas:[{momento, receta_id, nombre, foto, items:[{alimento_id, nombre, g, porcion_texto, kcal, prot, carb, grasa}], kcal, prot, carb, grasa, marca}], kcal, prot, carb, grasa, aproximado}], aflojado:[...]}`.

### 6. API (`server/routes/nutricion.js`, montada con `conPersona` en `/api/nutricion`)

- **`GET /perfil`:** devuelve `{datos, objetivos, bloqueado: {motivo}|null, faltan: [...]}`. `faltan` lista los datos del cuerpo que faltan.
- **`PUT /perfil`:** guarda las respuestas validadas y devuelve lo mismo que el `GET`.
- **`GET /catalogo?grupo=&q=`:** alimentos para el cuestionario. Busca sin importar acentos con `server/normalizar.js`.
- **`GET /recetas/:id`:** la receta con sus pasos, para la pantalla de la comida.
- **`POST /planes {semana, regenerar?}`:**
  - Sin `regenerar`, devuelve el plan guardado de esa semana o lo arma con `semilla = 0`.
  - Con `regenerar`, arma uno nuevo con `semilla + 1` y lo reemplaza.
  - Si está bloqueado, devuelve 409 con el motivo.
  - Si falta el cuestionario o los datos del cuerpo, devuelve 400 con la lista.
- **`GET /planes/:semana`:** devuelve el plan, o 404.
- **`GET /creditos`:** el contenido de `creditos.json`.
- **Errores:** en español, con el helper `falla()` de cada router.

### 7. Pantallas (`client/src/pages/nutricion/`, API en `client/src/api/nutricion.ts`)

- **Nutrición (inicio de la sección):**
  - Sin cuestionario: una tarjeta que explica qué hace la sección y el botón "Empezar".
  - Bloqueado: el mensaje del profesional.
  - Con plan: el **día de hoy**, con la meta de calorías y las barras de proteína, carbos y grasa (SVG propio), y las comidas en tarjetas con foto, nombre, porciones y calorías.
  - Abajo, "Ver la semana" y "Editar mis respuestas".
  - Si al entrar es una semana nueva sin plan, lo arma solo.
- **Cuestionario:** un paso por pantalla, con "Atrás", "Siguiente" y una barra de avance.
- **Semana:**
  - Siete días en lista (en el celular) o grilla (en la PC), con el total de calorías de cada día y sus comidas.
  - Botón "Armar otra versión", que regenera con confirmación: "Se reemplaza el plan de esta semana".
- **Comida:** la foto grande con su crédito, los ingredientes con porción casera y gramos, los pasos, y las calorías y macros.
- **Créditos de fotos:** la lista en Ajustes.
- **Navegación:**
  - En la PC, la barra lateral muestra las 7 secciones.
  - En el celular, la barra inferior queda en 5: **Inicio · Entrenar · Nutrición · Progreso · Más**. "Más" abre una hoja con Ejercicios, Rutinas, Correr y Ajustes.
  - Cambios: un campo `movil` en `client/src/app/rutas.ts` y el botón "Más" en `client/src/app/Layout.tsx`.
  - Rutas nuevas en `client/src/App.tsx` (CRLF), cargadas con `React.lazy`.

### 8. Seguridad (textos fijos)

- **Aviso, en el paso 0 y en el pie de la sección:** "Este es un plan orientativo armado con reglas generales a partir de tus datos. No reemplaza la consulta con un/a nutricionista o médico/a. Si tenés una enfermedad, tomás medicación o tenés dudas, consultá con un profesional."
- **Bloqueo:** menores de 18, embarazo o lactancia, diabetes, enfermedad renal y trastornos de la conducta alimentaria.
- **Límites:** piso y techo de calorías y ritmo máximo, como en el Motor.
- **Sin afirmaciones de salud** sobre alimentos o productos (Ley 27.642). Nunca se usan las palabras "dieta" ni "tratamiento" en la interfaz.

## Restricciones

- Textos en español rioplatense. Commits convencionales en español sin atribución. Se respetan los finales de línea (CRLF en `App.tsx` y los demás de la lista).
- Desarrollo guiado por pruebas: servidor con `npm test`, cliente con `npm --prefix client test`, y el chequeo de tipos real con `npm run build` (`npx tsc --noEmit` no revisa nada).
- Las pruebas del motor incluyen estas propiedades:
  - la misma entrada da el mismo plan;
  - 200 cuestionarios al azar nunca violan restricciones ni alergias;
  - el día queda dentro de ±5 % y nunca debajo del piso;
  - ninguna receta se repite más de 2 veces sin estar marcada;
  - menores y casos de exclusión quedan bloqueados.
- Pruebas del catálogo: las calorías cierran, las referencias existen, cada momento tiene suficientes recetas y cada foto tiene crédito.
- Pruebas de la migración 9 desde la v8 con datos, y de la sync de ida y vuelta, con lápidas al borrar una persona.
- No se publica ninguna versión sin el OK del dueño. Antes de publicar la 0.6 conviene que la revise un nutricionista.

## Precisiones (decisiones de Claude, revisables por el dueño)

1. **Objetivo:** el paso 1 se precarga desde `perfil.objetivo` y, al guardar, lo escribe de vuelta ("bajar grasa" → `bajar`, "ganar músculo" → `subir`, "mantener" y "comer más sano" → `mantener`). Así la calculadora de Progreso y el plan coinciden. Las calorías salen del ritmo, como se describe en el Motor. Los macros salen de `macros({kcal, peso_kg, objetivo})` con el objetivo ya traducido, y el `proteina_g` que devuelve se usa como `prot` del plan.
2. **Tolerancias en las pruebas:** la prueba de propiedades no exige que todos los días estén dentro de ±5 %. Exige que cada día **no marcado** "aproximado" esté dentro de ±5 % y que ninguno baje del piso. Además pide que, con un perfil amplio (sin restricciones y con todo tildado), ningún día salga aproximado. Las restricciones y las alergias se cumplen siempre, sin excepción.
3. **Ids estables:** los ids de alimentos y recetas nunca se borran ni se renombran. Lo que sale del catálogo queda con `retirado: true`: no se usa para planes nuevos, pero se sigue mostrando en planes viejos. El validador lo controla. La pantalla de la comida usa los datos guardados en el plan y solo pide `GET /recetas/:id` para los pasos; si la receta no existe, la muestra sin pasos.
4. **Cuando cambian los datos de la persona:** el plan de la semana se mantiene y aparece el aviso "Tus datos cambiaron. ¿Armamos el plan de nuevo?". Si la persona pasa a estar bloqueada, se ocultan sus planes, que no se borran. En una semana nueva el plan se arma solo, salvo que la persona esté bloqueada o le falten datos; en ese caso la pantalla muestra qué falta.
5. **Sync:** cada documento se reemplaza entero y gana el más nuevo, como `perfil`. El campo `paso` también viaja. "Armar otra versión" actualiza el mismo documento `uid|semana`, sin borrarlo. La lápida solo aparece al borrar la persona.
6. **Dos equipos que arman la misma semana sin conexión:** con la misma semilla y la misma versión del catálogo sale el mismo plan, así que no hay conflicto. Si las versiones del catálogo difieren, gana el más nuevo, que es un plan válido igual.
7. **Datos del catálogo:** Claude transcribe los valores de USDA FoodData Central consultando la base en línea. Si no puede acceder, marca el alimento para revisión en la planilla. También elige los archivos de Commons, verificando su licencia con la API. El dueño revisa ambas cosas en la planilla antes de publicar.
8. **Antes y después de entrenar:** los momentos tienen un orden fijo: desayuno, colación de la mañana, almuerzo, merienda, cena, colación de la noche. La hora de entrenamiento cae en un hueco entre comidas:
   - mañana: después del desayuno;
   - mediodía: antes del almuerzo;
   - tarde: antes de la merienda;
   - noche: antes de la cena.

   "Antes de entrenar" es la última comida elegida antes del hueco, y "después" la primera elegida después. Si no hay ninguna de un lado, ese ajuste no se aplica.

## Qué queda para quien construye

- La estructura interna de componentes.
- La grilla exacta del escalado.
- Los textos de ayuda que no están fijados acá.
- El estilo visual, siguiendo el diseño actual (tokens, `tarjeta`, `chips`).
- Qué 120 alimentos y 35 recetas exactos. Tienen que ser comidas argentinas comunes: mate cocido, tostadas, milanesa al horno, guiso de lentejas, ensalada mixta, tarta de verdura, arroz con pollo, fideos con tuco, yogur con fruta, etc.
- El orden de las tareas, con una condición: la planilla de revisión tiene que estar lista temprano, para que el dueño la revise mientras se construye el resto.
