# Nutrición 0.8: lista de prueba manual

Para probar en la PC y en el celular antes de dar la versión por cerrada. Marcá cada casilla a medida que la verificás. Cada paso dice qué tendría que pasar. Los pasos marcados **(solo PC)** piden escribir una dirección en el navegador y no se pueden hacer en el APK de Android, que no tiene barra de direcciones.

## 0. Preparación

- [ ] **PC:** levantá la app (`npm start` o el acceso directo) y abrila en el navegador.
- [ ] **Celular:** instalá un APK reconstruido (`npm run apk`).
- [ ] Tené una persona con plan armado de la semana actual y cuestionario completo, y otra de prueba para los casos sin plan o bloqueada. Para cambiar de persona tocá el botón con el nombre arriba ("Cambiar de persona").
- [ ] Para la prueba del CSV con dos personas, tené registros de comidas en al menos dos personas del equipo.

## 1. Lista de compras en el súper

- [ ] Abrí Nutrición (`/nutricion`) y tocá "Lista de compras". También probá el mismo botón desde "Ver la semana".
  - Esperado: se abre "Lista de compras" con un botón "Hoy" arriba a la derecha y las secciones por góndola (por ejemplo Verdulería, Carnicería, Lácteos y huevos, Almacén), con cada producto y su cantidad.
- [ ] Recorré todos los productos como si estuvieras en el súper.
  - Esperado: las cantidades son razonables y se pueden comprar de verdad (por ejemplo "7" en lugar de "0,3 huevos"); los pesos y volúmenes aparecen en g/kg o ml/L, y lo que se vende en envase muestra el detalle (por ejemplo "1 paquete de 1 kg", o "2 × paquete de 1 kg" si hace falta más de uno; con un pote de yogur de 190 g dice "190 g" y "1 pote de 190 g"). Lo cocido figura "(en crudo)". Ningún número raro ni con decimales de más.
- [ ] Mirá el final de la lista.
  - Esperado: si corresponde, una sección "Seguro ya tenés" con lo básico de la despensa, y abajo el texto "Cantidades aproximadas para tu plan. Revisá lo que ya tenés."

## 2. "Desde hoy" y "Toda la semana"

- [ ] En la semana actual, mirá los dos botones arriba de la lista.
  - Esperado: "Desde hoy" está activo por defecto y la lista cuenta solo lo que falta comer desde hoy hasta el domingo.
- [ ] Tocá "Toda la semana".
  - Esperado: el botón queda activo y las cantidades suben o se mantienen: ahora cuentan los 7 días, de lunes a domingo.
- [ ] Volvé a "Desde hoy".
  - Esperado: vuelve la lista anterior. Si hoy es lunes, ambas opciones dan lo mismo.
- [ ] **(solo PC)** Abrí `/nutricion/compras?semana=` con el lunes de otra semana que tenga plan (escribiendo la dirección en el navegador).
  - Esperado: no aparecen los botones "Desde hoy" y "Toda la semana" y la lista cuenta la semana entera.

## 3. Tildes en la lista

- [ ] Tildá un producto.
  - Esperado: pasa al final de su góndola y queda marcado como ya comprado; los demás siguen en su lugar.
- [ ] Cerrá la app por completo y volvé a abrirla en la lista (PC: recargá la página; celular: sacala de las apps recientes).
  - Esperado: los tildes siguen ahí.
- [ ] Cambiá a "Toda la semana" y volvé a "Desde hoy".
  - Esperado: la lista cambia sin errores. Los tildes de productos que siguen estando se conservan.
- [ ] Con algún producto tildado, tocá "Destildar todo".
  - Esperado: se destildan todos, el botón desaparece y no quedan productos marcados al recargar. Sin tildes, el botón "Destildar todo" no aparece.
- [ ] Cambiá a otra persona, abrí su lista y tildá algo; volvé a la primera.
  - Esperado: los tildes son de cada persona; no se mezclan.

## 4. Persona sin plan, bloqueada o con el cuestionario incompleto

En estos casos la pantalla Nutrición no ofrece "Lista de compras" (solo la ve quien tiene plan), pero sí "Historial": el enlace está abajo, junto a "Modo detallado" y "Mis alimentos", en todos los estados.

- [ ] Con una persona que todavía no armó el plan de esta semana, abrí Nutrición.
  - Esperado: no aparece "Lista de compras"; sí aparece "Historial".
- [ ] **(solo PC)** Con esa misma persona, abrí `/nutricion/compras` escribiendo la dirección en el navegador.
  - Esperado: dice "Todavía no armaste el plan de esta semana." con el enlace "Ir a Hoy" que lleva a Nutrición.
- [ ] Con una persona bloqueada (por ejemplo menor de 18, o que respondió embarazo o lactancia), abrí Nutrición.
  - Esperado: aparece el mensaje "Para tu caso, armá tu alimentación con un/a nutricionista matriculado/a", sin plan, sin "Lista de compras" y con "Historial" disponible. Puede registrar comidas con "Registrar comida".
- [ ] **(solo PC)** Con la persona bloqueada, abrí `/nutricion/compras` escribiendo la dirección.
  - Esperado: no ve ninguna lista; aparece en rojo el mismo mensaje del nutricionista matriculado/a. Con la persona de cuestionario incompleto: "Faltan datos para armar tu plan" y no hay lista.
- [ ] Con una persona a la que le falta completar el cuestionario, abrí Nutrición.
  - Esperado: aparece la lista de lo que falta (o "Empezar" si no empezó), sin "Lista de compras", y con "Historial" disponible.
- [ ] Con la persona bloqueada, tocá "Historial" (desde Nutrición, funciona también en el celular).
  - Esperado: se abre sin errores; lo que registró libremente figura en sus semanas (sin meta ni colores) o, si no registró nada, dice "Todavía no anotaste comidas."

## 5. Historial con días sin anotar y color de la meta

- [ ] Desde Nutrición tocá "Historial" (abajo, junto a "Mis alimentos").
  - Esperado: se abre "Historial" con una tarjeta por semana, de la más reciente a la más antigua, con el rango (por ejemplo "1 al 7 dic") y "N de M días anotados".
- [ ] Buscá una semana con algún día sin registrar y tocala.
  - Esperado: se despliegan las barras de calorías de lunes a domingo (L M M J V S D). Un día sin anotar o futuro queda como un hueco, no como una barra en cero. Si hay meta, aparece una línea punteada.
- [ ] En esa semana mirá "N de M días anotados".
  - Esperado: M cuenta solo los días que ya pasaron (la semana actual no cuenta los días que faltan) y N solo los que tienen comida anotada; tomar agua sola no cuenta como día anotado.
- [ ] Mirá las líneas "kcal promedio · meta …" y "Proteína … g promedio · meta … g".
  - Esperado: el texto va en verde si el promedio está a menos de 10 % de la meta, y en el color de aviso (no rojo de peligro) si está más lejos, tanto por arriba como por abajo. Las palabras nunca dicen "mal" ni "exceso".
- [ ] Con una persona sin meta (bloqueada o sin cuestionario completo) y con registros.
  - Esperado: el promedio se muestra sin "· meta …", sin color y sin línea punteada.
- [ ] Mirá una semana sin ninguna comida anotada (con otras semanas que sí tienen).
  - Esperado: dice "Sin días anotados". Si ninguna semana tiene comidas anotadas, la pantalla dice "Todavía no anotaste comidas." en lugar de la lista.

## 6. CSV en la PC

- [ ] En "Historial" tocá "Descargar mi registro (CSV)".
  - Esperado: se descarga un archivo `rumbo-fit-registro-<nombre>-<fecha>.csv` con el nombre de la persona activa.
- [ ] Abrilo con doble clic en Excel.
  - Esperado: las columnas aparecen separadas (fecha, momento, tipo, nombre, cantidad, unidad, gramos, kcal, proteinas_g, carbohidratos_g, grasas_g, agua_ml) sin tener que usar "Texto en columnas"; las tildes y la ñ se leen bien ("Colación de la mañana", "porción"); los decimales usan coma.
- [ ] Revisá las filas.
  - Esperado: están ordenadas por fecha y momento del día; el agua figura como "Agua" con los ml en la última columna; las comidas del plan figuran como "Del plan", los cambios como "Cambio", lo propio como "Mío".
- [ ] Cambiá a otra persona del equipo y descargá de nuevo.
  - Esperado: el archivo es de la otra persona, con su nombre en el archivo y solo sus registros.

## 7. CSV en el celular

- [ ] En el celular, abrí "Historial" y tocá "Descargar mi registro (CSV)".
  - Esperado: aparece un aviso de que el archivo se guardó y queda en la carpeta Descargas del teléfono (en Android 9 o anterior se abre el menú de compartir).
- [ ] Abrí el archivo desde Descargas con Sheets o con Excel del teléfono.
  - Esperado: se ve en columnas, con las tildes bien y las comas decimales.
- [ ] Con dos personas en el equipo, descargá el CSV de una, cambiá a la otra con "Cambiar de persona" y descargá el de la otra.
  - Esperado: son dos archivos distintos, cada uno con el nombre de su persona y con sus propios registros; no se mezclan comidas de una en el archivo de la otra.

## 8. Línea de peso objetivo en Progreso

- [ ] Con una persona que tiene "peso objetivo" cargado en el cuestionario (Paso 1, objetivo) y al menos 2 pesos cargados, abrí Progreso > Medidas (`/progreso?tab=medidas`) y, en "Evolución", tocá "Peso".
  - Esperado: el gráfico "Peso corporal" muestra una línea de referencia con la etiqueta "Objetivo N kg" (con el valor que cargaste).
- [ ] Tocá otro chip de "Evolución" (por ejemplo "Cintura").
  - Esperado: ahí no aparece la línea de objetivo.
- [ ] Con una persona sin peso objetivo (o borrá el valor en "Editar mis respuestas"), volvé a "Peso".
  - Esperado: no aparece la línea "Objetivo N kg" y el gráfico funciona normal.
- [ ] Cambiá el peso objetivo desde Nutrición > "Editar mis respuestas" y volvé a Medidas.
  - Esperado: la línea se mueve al valor nuevo.

## 9. Textos fijos

- [ ] Confirmá que aparecen tal cual: "Lista de compras", "Historial", "Desde hoy", "Toda la semana", "Destildar todo", "Seguro ya tenés", "Cantidades aproximadas para tu plan. Revisá lo que ya tenés.", "Todavía no armaste el plan de esta semana.", "Ir a Hoy", "Todavía no anotaste comidas.", "Sin días anotados", "N de M días anotados", "Descargar mi registro (CSV)", "Objetivo N kg".
- [ ] Revisá que en ninguna pantalla nueva aparezcan "dieta" ni "tratamiento".

## 10. Revisión del catálogo (a cargo del dueño)

- [ ] Abrí `docs/nutricion/catalogo-revision.csv` en Excel y revisá, alimento por alimento, las columnas `compra_gondola`, `compra_despensa`, `compra_factor`, `compra_unidad`, `compra_paso`, `compra_g_unidad`, `compra_ml_por_g`, `compra_nombre` y `compra_envase`.
  - Esperado: cada alimento cae en la góndola correcta, se compra en la unidad y el paso que tiene sentido (por ejemplo huevos por unidad, arroz en paquete de 1 kg), y el factor refleja cuánto se compra en crudo por lo que se come cocido.
- [ ] Anotá en la planilla lo que haya que corregir y pasáselo a quien mantiene la app.

## 11. Resultados de verificación automática

| Comando | Resultado |
| --- | --- |
| `npm test` (servidor) | 722 pasaron, 0 fallaron |
| `npm --prefix client test` | 44 archivos, 466 pruebas pasaron, 0 fallaron |
| `npm run build` (raíz) | OK: `tsc -b` sin errores y `vite build` genera `client/dist` |
