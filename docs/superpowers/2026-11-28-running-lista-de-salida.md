# Lista de salida 0.4.0 (Running)

Manual, antes de `gh release`. Anotar OK/FALLA en cada punto. Nada de esto se automatiza: el código Kotlin no tiene pruebas JVM.

## 0. Antes de empezar

- [ ] `npm test`, `npm run test:client` y `npm run build` en verde (si falla solo `EntrenarGrupo`, es la prueba intermitente conocida: repetirla sola).
- [ ] Versión `0.4.0` en `package.json` y `client/package.json`.

## 1. Celular: APK 0.4.0 (`release/Rumbo-Fit-0.4.0-arm64.apk` y `release/Rumbo-Fit-0.4.0-arm32.apk`)

Probar la arm64 en el celular principal. La arm32 (`Rumbo-Fit-0.4.0-arm32.apk`) se instala y se prueba en un equipo de 32 bits si hay uno (si hay equipo); si no, al menos verificar que el archivo existe y que su versión es 0.4.0.

La pantalla Correr ya existe: se puede probar desde la interfaz. Si algún punto exige la consola del WebView, usar `chrome://inspect`.

1. [ ] Instalación limpia. Inicio, Entrenar y Progreso: no aparece ningún pedido de permiso.
2. [ ] Correr > Empezar: primero la explicación de la app y después el diálogo de Android. Elegir "Aproximada": la app explica que necesita ubicación precisa y no empieza (`iniciarCarrera` devuelve `sin_permiso`). Dar la precisa: se oye la cuenta "3, 2, 1, ¡Ya!" y pasa a corriendo. Tras el diálogo se dispara el evento `rumbo-nativo` (`detail: 'permisos'`).
3. [ ] Android 13 o más: negar las notificaciones. La carrera igual se registra (no hay notificación, el archivo sigue creciendo).
4. [ ] Apagar la ubicación del sistema: `disponible().gps === false` y `iniciarCarrera` devuelve `sin_gps`. La app dice "Activá la ubicación" y su botón abre los ajustes de ubicación.
5. [ ] Carrera libre de 1,5 km al aire libre, pantalla apagada, celular en el bolsillo:
   - [ ] la voz dice "Kilómetro 1. Ritmo M minutos S segundos.";
   - [ ] la notificación muestra "Corriendo · x,x km · mm:ss" y se actualiza;
   - [ ] Pausa desde la notificación dice "Pausa" y el texto pasa a "En pausa · …";
   - [ ] Reanudar dice "Seguimos".
6. [ ] Plan "Empezar a correr", semana 1 día 1: en cada cambio de intervalo hay vibración (2 pulsos) y voz ("Caminar 5 minutos", "Correr 1 minuto", "Caminar 1 minuto 30"…), con la pantalla apagada. Al final dice "Terminaste el entrenamiento de hoy".
7. [ ] Terminar desde la app: **devuelve el id de la carrera y la carrera se abre** (detalle con recorrido y ritmo por km). Comparar la distancia con otra app o un recorrido conocido (diferencia menor al 5 %).
8. [ ] (si hay equipo) Empezar otra carrera, caminar 2 minutos y Ajustes > Rumbo Fit > Forzar detención. Reabrir la app: la carrera aparece en el historial como terminada (el `en-curso-` huérfano se importa al arrancar el servidor, no antes: puede tardar hasta el próximo arranque de la app).
9. [ ] Terminar desde la notificación con la app cerrada (sacada de recientes). Abrir la app: la carrera está en el historial, sin duplicar.
10. [ ] Terminar durante la cuenta regresiva devuelve `""`, `fase` vuelve a `inactiva` y no se crea ningún archivo en `files/datos/carreras`.
11. [ ] Después de Terminar, `estado().fase === 'terminada'` con los totales finales, hasta el próximo `iniciarCarrera`.
12. [ ] En `chrome://inspect`, marco principal: `typeof RumboNativo.estado()` es `"string"`. En el contexto del iframe de YouTube de la animación del ejercicio: `window.RumboNativo` es `undefined` y `RumboNativoPuente.estado('x')` devuelve `""`.
13. [ ] (si hay equipo) Android 8 o 9: tocar Empezar y llamar a Terminar enseguida, durante el "3": no se cierra la app y no queda ninguna notificación.
14. [ ] Tocar una acción "Pausa" vieja de una notificación después de terminada la carrera: el servicio no queda corriendo.
15. [ ] (si hay equipo con WebView viejo) En un celular con WebView antiguo, las pantallas de Correr abren y el mapa/gráfico se ven bien.
16. [ ] Android 14 o más (targetSdk 36): al tocar Empezar, el servicio de ubicación arranca (aparece la notificación y la carrera suma distancia) y con permiso "Aproximada" la app se niega a empezar.
17. [ ] Pantallas de Correr (inicio, en curso, resumen, historial, detalle) y la pestaña Running de Progreso, en **claro y oscuro**, en el celular.

## 2. PC (Windows)

18. [ ] Instalar `npm run instalador` sobre una 0.3.0 con datos: arranca, la base pasa a la versión 7 y la sección Correr muestra historial sin botón Empezar.
19. [ ] Las mismas pantallas (Correr, detalle, Progreso > Running) en **claro y oscuro** en la PC. En Progreso > Running, los dos datos de arriba ocupan todo el ancho (sin columnas vacías).

## 3. Sincronización y consentimiento

20. [ ] Cuenta Pro que ya había aceptado el consentimiento en 0.3.0: al actualizar a 0.4.0, Ajustes > Cuenta muestra de nuevo el consentimiento (nombra "recorridos de carrera" y la ubicación) y **no sincroniza** hasta tocar Aceptar. Después de aceptar, sincroniza y no lo vuelve a pedir. Nota: la marca del consentimiento es por equipo, así que **cada equipo (celular y PC) lo pide una vez** tras actualizar. No es un bug.
21. [ ] Con una cuenta Pro y dos equipos (celular 0.4.0 y PC 0.3.0): registrar una carrera en el celular y sincronizar los dos; la PC 0.3.0 sigue sincronizando sin errores. Actualizar la PC a 0.4.0: después de sincronizar, la carrera aparece con su recorrido y gráfico.
22. [ ] Borrar la carrera en la PC y sincronizar: desaparece del celular.

## 4. Sitio

23. [ ] Revisar `sitio/privacidad.html` en el navegador (sección "Ubicación (carreras)", las dos listas con "recorridos de carrera" y que diga que el consentimiento se vuelve a pedir si cambia el texto).

## 5. Después de crear el release

24. [ ] Repuntar los enlaces de descarga de `sitio/index.html` a v0.4.0 (arm64 y arm32) y publicar `gh-pages` **después** de crear el release en GitHub; recién ahí probar los enlaces.
