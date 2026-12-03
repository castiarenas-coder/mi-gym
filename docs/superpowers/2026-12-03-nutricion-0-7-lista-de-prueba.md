# Nutrición 0.7: lista de prueba manual

Para probar en la PC y en el celular antes de dar la versión por cerrada. Marcá cada casilla a medida que la verificás. Cada paso dice qué tendría que pasar.

## 0. Preparación

- [ ] **PC:** levantá la app (`npm start` o el acceso directo) y abrila en el navegador.
- [ ] **Celular:** instalá un APK reconstruido (`npm run apk`).
- [ ] Tené una persona con plan armado y cuestionario completo, y otra de prueba para los casos sin plan o bloqueada.
- [ ] Para la sincronización necesitás **dos equipos con la misma cuenta Pro** (por ejemplo PC y celular).

## 1. Hoy: anillo, barras y navegación

- [ ] Abrí Nutrición (`/nutricion`).
  - Esperado: se ve el anillo de calorías y las barras de proteínas, carbohidratos y grasas; cada comida del plan tiene "Comí esto" y "Cambiar".
- [ ] Mirá los controles del día.
  - Esperado: el interruptor "Modo detallado", el enlace "Mis alimentos" y las flechas de día.

## 2. Tildar y destildar

- [ ] Tildá "Comí esto" en el desayuno.
  - Esperado: la comida queda marcada y el anillo y las barras suman sus calorías y macros.
- [ ] Destildala.
  - Esperado: el registro se borra y los totales vuelven a como estaban.
- [ ] Para cambiar de momento una comida tildada, destildala y tildala en el otro momento.
  - Esperado: la app no ofrece mover una comida tildada; al destildarla se borra y al tildarla en el otro momento queda registrada ahí.

## 3. Cambiar una comida

- [ ] Tocá "Cambiar" en el almuerzo.
  - Esperado: se abre un diálogo con hasta 3 opciones, ninguna es la receta actual ni otra del plan de ese día, y todas respetan tus restricciones y alergias.
- [ ] Elegí una opción.
  - Esperado: la comida muestra la receta nueva con "en lugar de" la original y las calorías de la comida del plan.
- [ ] Con una persona con restricciones muy fuertes, probá "Cambiar".
  - Esperado: si no hay alternativas, dice "No encontramos otra opción con tus restricciones".

## 4. Extra por porciones

- [ ] Tocá "+ Extra" en un momento (por ejemplo merienda).
  - Esperado: abre `/nutricion/registrar?momento=…&fecha=…` con ese momento ya elegido en "Momento".
- [ ] Buscá "manzana", y probá también "MANZANA" y "manzána".
  - Esperado: la búsqueda no distingue acentos ni mayúsculas; tus alimentos y los recientes salen primero.
- [ ] Con el modo detallado apagado, cargá 2 porciones y guardá.
  - Esperado: vuelve a Hoy y el extra aparece en "Otros registros del día" (o en su momento) y suma al anillo.

- [ ] Tocá "Registrar comida" (debajo del agua, siempre visible) y registrá un alimento sin tocar "Momento".
  - Esperado: "Momento" arranca en "Sin momento"; al guardar, el alimento aparece en "Otros registros del día".
- [ ] Entrá desde "+ Extra" de la cena y cambiá "Momento" a "Sin momento" antes de guardar.
  - Esperado: el alimento va a "Otros registros del día", no a la cena.
- [ ] Probá cargar más de 3000 g o más de 20 porciones (por ejemplo editando un registro desde otro equipo o la API).
  - Esperado: el servidor responde con un mensaje en español ("La cantidad no puede pasar de 3000 g" o "… de 20 porciones").

## 5. Modo detallado en gramos

- [ ] Activá "Modo detallado" y en el registro de un alimento elegí gramos, por ejemplo 150 g, y guardá.
  - Esperado: el registro queda en gramos, con las calorías y macros proporcionales a 150 g, y suma al día.
- [ ] Probá un alimento libre sin peso por porción.
  - Esperado: solo deja registrar en porciones, no en gramos.
- [ ] Apagá "Modo detallado".
  - Esperado: el registro vuelve a pedir porciones.

## 6. Crear y reusar un alimento libre

- [ ] En el registro buscá algo que no existe y tocá "No lo encuentro: crear alimento".
  - Esperado: abre el formulario; sin nombre o sin calorías no deja guardar (nombre de 1 a 60 caracteres, calorías por porción de 1 a 3000).
- [ ] Cargá nombre, calorías, porción y gramos por porción, y guardá.
  - Esperado: queda guardado y se puede registrar enseguida.
- [ ] Volvé a buscarlo otro día.
  - Esperado: sale entre los primeros porque es tuyo o reciente.
- [ ] Entrá a "Mis alimentos" (`/nutricion/mis-alimentos`), editá sus calorías y después borralo.
  - Esperado: la lista permite editar y borrar; los registros que ya hiciste con ese alimento no cambian.

## 7. Agua con deshacer

- [ ] Tocá "+ 250 ml" dos veces.
  - Esperado: el contador de agua sube 250 ml cada vez.
- [ ] Tocá "Deshacer".
  - Esperado: se borra el último registro de agua y vuelve a 250 ml.

## 8. Días anteriores

- [ ] Usá la flecha para ir al día anterior y registrá un extra o tildá una comida.
  - Esperado: se guarda en ese día y no en hoy.
- [ ] En un día anterior tocá "+ Extra" (o "Registrar comida"), registrá un alimento y guardá.
  - Esperado: la pantalla de registro dice "Para el …" con ese día; al guardar vuelve a Nutrición en ese mismo día y el alimento aparece ahí, no en hoy.
- [ ] En un día anterior con más calorías que la meta.
  - Esperado: dice "Pasaste tu meta de ese día por N kcal".
- [ ] Dejá la app abierta en Hoy pasada la medianoche y volvé a ella.
  - Esperado: pasa sola al día nuevo. Si estabas mirando otro día, se queda en ese día.
- [ ] Seguí hacia atrás.
  - Esperado: se puede ir hasta 7 días para atrás; más allá, la flecha no avanza.
- [ ] Volvé a hoy.
  - Esperado: los totales de hoy no cambiaron.

## 9. Pasarse de la meta

- [ ] Registrá varios extras hasta superar las calorías del día.
  - Esperado: aparece "Pasaste tu meta de hoy por N kcal" con el color de aviso (no el rojo de peligro) y sin las palabras "mal" ni "exceso".

## 10. Persona bloqueada, sin plan o sin cuestionario

- [ ] Con una persona bloqueada (por ejemplo menor de 18), abrí Nutrición.
  - Esperado: se puede registrar con "Registrar comida" y suma, pero no aparecen metas, anillo contra meta ni comidas del plan; sin errores.
- [ ] Con una persona sin plan o sin cuestionario completo, hacé lo mismo.
  - Esperado: registro libre sin metas, con "Registrar comida"; se guarda y se suma.
- [ ] Con una persona que tenía plan y después pasa a bloqueada (por ejemplo responde embarazo o lactancia) o deja el cuestionario sin terminar.
  - Esperado: Hoy deja de mostrar las comidas del plan (lo ya tildado sigue sumando en "Otros registros del día") y no se puede tildar ni cambiar comidas del plan.

## 11. Rearmar el plan después de tildar

- [ ] Tildá una comida, entrá a Ver la semana y tocá "Armar otra versión".
  - Esperado: el plan se rearma, pero la comida que tildaste conserva sus valores.
- [ ] Volvé a Hoy.
  - Esperado: esa comida aparece marcada con "(versión anterior del plan)".

## 12. Sincronización entre dos equipos con Pro

- [ ] En la PC y el celular, con la misma cuenta Pro, tildá la misma comida en cada uno (sin conexión si podés) y sincronizá los dos.
  - Esperado: queda un solo registro de esa comida y las calorías se cuentan una sola vez.
- [ ] Destildala en uno y sincronizá.
  - Esperado: en el otro equipo también queda destildada.
- [ ] Si quedaron personas repetidas (aparece en Ajustes > Cuenta > Unificar), unificalas con registros del mismo día.
  - Esperado: queda una sola fila por comida.

## 13. Textos fijos

- [ ] Confirmá que aparecen tal cual: "Comí esto", "Cambiar", "+ Extra", "+ 250 ml", "Deshacer", "Modo detallado", "Mis alimentos", "Registrar comida", "Sin momento", "No lo encuentro: crear alimento", "en lugar de", "(versión anterior del plan)", "Otros registros del día", "Pasaste tu meta de hoy por N kcal".
- [ ] Revisá que en ninguna pantalla aparezcan "dieta" ni "tratamiento".

## 14. Resultados de verificación automática

| Comando | Resultado |
| --- | --- |
| `npm test` (servidor) | 669 pasaron, 0 fallaron |
| `npm --prefix client test` | 42 archivos, 430 pruebas pasaron, 0 fallaron |
| `npm run build` (raíz) | OK: `tsc -b` sin errores y `vite build` genera `client/dist` |
