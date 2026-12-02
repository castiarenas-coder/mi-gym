# Nutrición 0.6: lista de prueba manual

Para probar en la PC y en el celular antes de dar la versión por cerrada. Marcá cada casilla a medida que la verificás. Cada paso dice qué tendría que pasar.

## 0. Preparación

- [ ] **Fotos de alimentos.** Si nunca las generaste, corré `npm run importar-fotos-alimentos` (necesita internet la primera vez). Las fotos quedan en `dist-alimentos`. `npm run instalador` y `npm run apk` las generan solas si faltan.
- [ ] **PC:** levantá la app (`npm start` o el acceso directo) y abrila en el navegador.
- [ ] **Celular:** instalá un APK **reconstruido** (`npm run apk`) para que lleve las fotos y la barra nueva.
- [ ] Para la sincronización necesitás **dos equipos con la misma cuenta Pro** (por ejemplo PC y celular).
- [ ] Tené a mano una persona de prueba que no uses a diario, para no pisar tu plan real.

## 1. Barra "Más" y navegación (celular)

- [ ] La barra inferior muestra: Inicio, Entrenar, Nutrición, Progreso y Más.
  - Esperado: cinco pestañas; Nutrición lleva a su pantalla y no hay pestañas repetidas.
- [ ] Tocá **Más**.
  - Esperado: se abre el resto de las secciones (las que antes estaban en la barra) y se puede volver sin perderse.
- [ ] En la PC, el menú lateral también muestra Nutrición y abre la misma pantalla.

## 2. Cuestionario completo (PC y celular)

- [ ] Entrá a Nutrición sin plan.
  - Esperado: te invita a completar el cuestionario (`/nutricion/cuestionario`).
- [ ] Recorré los **9 pasos** cargando datos razonables.
  - Esperado: cada paso avanza con "Siguiente", se puede volver con "Atrás" y se ve el avance.
- [ ] En los pasos de salud, intentá avanzar **sin responder**.
  - Esperado: no deja avanzar; las preguntas de salud son obligatorias.
- [ ] En el paso de alimentos, intentá avanzar **sin elegir ninguna proteína**.
  - Esperado: no deja; exige al menos un alimento proteico.
- [ ] En el paso de comidas, elegí **solo una** entre desayuno, almuerzo y cena.
  - Esperado: no deja; hacen falta al menos dos de las tres.
- [ ] Terminá el cuestionario.
  - Esperado: se genera el plan y llegás a la pantalla de Hoy.

## 3. Dejarlo y retomarlo

- [ ] Empezá el cuestionario, completá 4 o 5 pasos y salí (botón volver o cerrando la app).
- [ ] Volvé a entrar a Nutrición.
  - Esperado: te ofrece retomar y los pasos ya completados conservan lo que cargaste.
- [ ] Cerrá la app del todo y abrila de nuevo.
  - Esperado: sigue guardado el avance.
- [ ] Terminá el cuestionario desde donde quedaste.
  - Esperado: se genera el plan normalmente.

## 4. Bloqueo por edad (menor de 18)

- [ ] Empezá un cuestionario nuevo con una fecha de nacimiento que dé **menos de 18 años**.
  - Esperado: la app no arma el plan y muestra un mensaje claro (con el texto fijo de seguridad) en vez de seguir.
- [ ] Corregí la edad a 18 o más.
  - Esperado: el cuestionario se puede continuar con normalidad.

## 5. Plan vegano y plan sin TACC

- [ ] Armá un plan marcando que sos **vegano/a**.
  - Esperado: ninguna comida de la semana lleva carne, pescado, huevo, lácteos ni miel.
- [ ] Armá otro plan marcando **sin TACC** (celiaquía).
  - Esperado: ninguna comida lleva trigo, avena, cebada ni centeno (pan, fideos, harinas comunes). Revisá a ojo varias comidas.
- [ ] Anotá cualquier alimento dudoso con su nombre para cargarlo en la planilla de revisión (sección 11).

## 6. Pantallas Hoy, Semana y Comida

- [ ] **Hoy:** muestra las comidas del día con sus fotos y porciones.
- [ ] **Semana:** muestra los siete días de la semana actual.
  - Esperado: **solo se puede ver la semana actual**; no hay forma de navegar a otras semanas.
- [ ] Tocá una comida.
  - Esperado: se abre el detalle (Comida) con ingredientes, cantidades y foto.
- [ ] Volvé atrás desde el detalle.
  - Esperado: regresás a donde estabas (Hoy o Semana).

## 7. Armar otra versión (regenerar)

- [ ] En la pantalla del plan tocá **"Armar otra versión"**.
  - Esperado: te pide confirmar y después genera un plan distinto con las mismas preferencias.
- [ ] Repetilo dos o tres veces.
  - Esperado: cada versión respeta las restricciones (vegano, sin TACC, alimentos excluidos) y no se rompe.

## 8. Plan desactualizado

- [ ] Cambiá un dato del perfil que afecte el plan (peso, objetivo o actividad).
  - Esperado: aparece el aviso de **plan desactualizado** con la opción de armar uno nuevo.
- [ ] Armá el plan nuevo.
  - Esperado: el aviso desaparece.

## 9. Fotos sin conexión (celular, modo avión)

- [ ] Con el plan ya armado, activá el **modo avión**.
- [ ] Abrí Hoy, Semana y el detalle de varias comidas.
  - Esperado: **todas las fotos se ven**, porque van empaquetadas en la app, y no aparece ningún error de red.
- [ ] Si alguna foto no carga, anotá de qué alimento es (puede faltar en `dist-alimentos`).
- [ ] Desactivá el modo avión.

## 10. Créditos y textos de seguridad

- [ ] Andá a **Ajustes > Acerca de** y abrí **"Créditos de fotos"**.
  - Esperado: lista las fuentes y autores de las fotos de los alimentos.
- [ ] En las pantallas del plan se ve el texto fijo de seguridad (no reemplaza a un profesional de la salud) y no aparecen las palabras "dieta" ni "tratamiento".

## 11. Sincronización entre dos equipos con Pro

- [ ] Con la misma cuenta **Pro** en la PC y el celular, armá el plan en la PC y sincronizá.
- [ ] Abrí la app en el celular y sincronizá.
  - Esperado: aparecen el perfil (`nutri_perfil`) y el plan (`nutri_plan`) sin repetir el cuestionario.
- [ ] En el celular, tocá "Armar otra versión" y sincronizá; abrí la PC y sincronizá.
  - Esperado: la PC muestra la versión nueva (gana la modificación más reciente).
- [ ] **Equipo viejo que actualiza tarde:** con un equipo que todavía tiene la versión anterior de la app, sincronizá y después actualizá.
  - Esperado: el equipo viejo no se rompe ni borra los datos de Nutrición; al actualizar, los recibe en la siguiente sincronización.

## 12. Antes de publicar (para el dueño)

- [ ] **Planilla revisada.** Revisá `docs/nutricion/catalogo-revision.csv` completa. Prestá atención especial a las filas marcadas `revisar` y a todo lo que diga **sin TACC** (que de verdad no tenga gluten, ni contaminación cruzada evidente).
- [ ] **Nutricionista.** Pedile a un nutricionista que revise los menús y los textos antes de publicar. Se recomienda no publicar sin esta revisión.
- [ ] **Probar en el celular.** Pasá por esta lista completa en un celular real, con el APK reconstruido.
- [ ] Hacé la ronda de Créditos (sección 10) con la lista final de fotos.

## 13. Resultados de verificación automática (2026-12-02, rama `feat/nutricion`)

| Comando | Resultado |
| --- | --- |
| `npm test` (servidor) | 601 pasaron, 0 fallaron (58 s) |
| `npm --prefix client test` | 41 archivos, 371 pruebas pasaron, 0 fallaron (228 s); sin fallas intermitentes en esta corrida |
| `npm run build` (raíz) | OK: `tsc -b` sin errores y `vite build` genera `client/dist` |
