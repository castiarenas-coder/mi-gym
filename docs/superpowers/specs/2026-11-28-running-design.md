# Running — diseño

Fecha: 2026-11-28 · Estado: aprobado por el usuario

## Intención

Rumbo Fit hoy cubre fuerza (catálogo, rutinas, series). Mucha gente que entrena también corre, y hoy tiene que usar otra app. El usuario lo marcó como "muy importante": una sección Running donde, desde el celular, se elija un objetivo o un plan, el GPS registre tiempo y distancia, y al terminar se vea un gráfico. Suma valor al plan gratis y al Pro (las carreras se sincronizan).

## Objetivos

- Registrar una carrera en Android con el GPS del teléfono: tiempo, distancia, ritmo actual y promedio, con la pantalla apagada y el teléfono en el bolsillo.
- Tres modos de salida: carrera libre, objetivo (distancia o tiempo) y día de un plan.
- Planes incluidos: "Empezar a correr" (8 semanas, intervalos caminar/correr), "Primeros 5 km" y "10 km".
- Avisos por voz cada kilómetro y en cada cambio de intervalo, más vibración.
- Al terminar: resumen (tiempo, distancia, ritmo promedio), dibujo del recorrido, gráfico de ritmo por kilómetro y récords (mejor 5 km, mejor 10 km, carrera más larga).
- En Progreso: kilómetros por semana.
- Cada carrera pertenece a una persona de la familia (como las sesiones) y se sincroniza como un documento más.
- En la PC (Windows) la sección muestra historial, detalle y gráficos; no registra.

## No objetivos (por ahora)

Mapa con calles, pulso/relojes, pausa automática, exportar a Strava/GPX, iPhone, competir con otros, planes personalizables por el usuario.

## Anti-objetivos (fracaso aunque funcione)

- Perder una carrera porque Android cerró la app, se apagó la pantalla o se cortó internet.
- Que la app pida permiso de ubicación a alguien que nunca usa Running.
- Distancias infladas por saltos del GPS (puntos imprecisos).
- Romper la sincronización existente o la app de escritorio.

## Restricciones

- Android hoy: caparazón Kotlin (MainActivity con WebView + NodeRunner con nodejs-mobile), permisos INTERNET y VIBRATE. El servidor Node local corre en el mismo proceso; el cliente React vive en la WebView.
- Una WebView en segundo plano se congela: el registro GPS debe vivir en código nativo (servicio en primer plano de tipo `location`) y no depender del JS.
- Sin Google Play Services: usar `LocationManager` (GPS_PROVIDER) del sistema.
- Offline primero: nada de mapas ni servicios externos.
- Sincronización existente: documentos por tipo con `uid`, `actualizado` y lápidas; gana el último cambio (ver `docs/superpowers/specs/2026-11-27-cuentas-y-sincronizacion-design.md`). Las tablas nuevas tienen que seguir ese patrón (uid, actualizado, disparadores, `sync_borrados`) y el contrato de la nube (tipo nuevo `carrera`, sin cambios en Supabase: la tabla `documentos` es genérica).
- Ley 25.326: la ubicación es dato personal; el recorrido solo sale del equipo con la cuenta y el consentimiento que ya existen. Actualizar el texto del consentimiento y la política de privacidad para nombrar "recorridos de carrera".
- Strict TDD en servidor y cliente; el código Kotlin se prueba a mano en un celular (no hay pruebas Android automáticas en el proyecto).

## Enfoques considerados

1. **GPS en la WebView (`navigator.geolocation`)**: casi sin código nativo, pero Android lo corta con la pantalla apagada o la app en segundo plano. Descartado (viola el primer anti-objetivo).
2. **Servicio nativo que guarda los puntos y se los entrega al servidor local (elegido)**: un servicio en primer plano registra con `LocationManager`, filtra, y envía lotes de puntos al servidor Node por HTTP a localhost (con la clave `MI_GYM_TOKEN`); si el servidor no responde, los guarda en un archivo y reintenta. La WebView solo muestra el estado leyendo al servidor. Sobrevive a la pantalla apagada.
3. **App nativa completa para Running**: duplicaría pantallas fuera de React. Descartado por costo.

## Diseño

### Flujo
Running (pestaña nueva) → elegir: Libre / Objetivo (distancia o tiempo) / Plan (día que toca) → cuenta regresiva 3 s → pantalla en curso (tiempo, distancia, ritmo actual y promedio, barra hacia el objetivo, intervalo actual en planes; Pausa y Terminar) → resumen.

### Android (nativo)
- Permisos: `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `POST_NOTIFICATIONS`. Se piden recién al tocar "Empezar" la primera vez, con una explicación previa.
- `ServicioCarrera` (foreground service, tipo location) con notificación fija "Corriendo · 2,3 km · 12:40" y botones Pausa/Terminar.
- Filtro de puntos: descartar precisión > 25 m y saltos con velocidad > 30 km/h; distancia por Haversine entre puntos aceptados; tiempo en movimiento = tiempo total menos pausas.
- Voz con `TextToSpeech` del sistema (es-AR, o es si no hay) y vibración en cambios de intervalo.
- Puente con la WebView: interfaz JS mínima (`RumboNativo.iniciarCarrera(json)`, `pausar`, `reanudar`, `terminar`, `estado`) para que React mande órdenes; los datos viajan al servidor local, no por el puente.

### Servidor
- Tabla `carreras`: `id`, `uid`, `persona_id`, `inicio`, `fin`, `duracion_s` (en movimiento), `distancia_m`, `modo` (libre|objetivo|plan), `objetivo` (JSON), `plan_id`/`plan_dia`, `estado` (en_curso|finalizada), `nota`, `actualizado`; y `carrera_puntos` (`carrera_id`, `orden`, `t`, `lat`, `lon`, `precision`, `pausa`).
- Rutas `/api/carreras`: crear (en curso), agregar puntos en lote, pausar/reanudar, finalizar (calcula totales y splits por km), listar, detalle, borrar, récords y km por semana.
- Planes: catálogo fijo en el servidor (JSON) con semanas, días e intervalos; el progreso del plan es por persona (qué día sigue).
- Sincronización: documento `carrera` con clave `uid`, datos = resumen + puntos comprimidos (solo carreras finalizadas, como las sesiones). Lápida al borrar. Persona dueña como en sesiones (vale todo lo de alias/borrado de persona).

### Cliente
- Pestaña "Correr" en la barra inferior del celular y en la barra lateral de la PC.
- Pantallas: inicio de Running (planes, botón Empezar, últimas carreras, km de la semana), en curso, resumen/detalle (recorrido como línea SVG, gráfico de ritmo por km, récords), historial.
- En PC sin GPS: el botón Empezar no aparece; se ve el historial.

## Lo que decide quien construye

- Frecuencia exacta de muestreo GPS (orientativo 1–2 s) y tamaño de los lotes.
- Formato de compresión de los puntos en el documento sincronizado.
- Los textos de voz y el diseño visual exacto, siguiendo el sistema visual del rediseño.
- Cómo se reparte el trabajo nativo vs. servidor en tareas.

## Decisiones tomadas tras la revisión del constructor

- **Fuente de verdad de una carrera en curso: un archivo del servicio nativo.** `ServicioCarrera` escribe cada punto crudo (t, lat, lon, precisión, pausa) en un archivo JSONL en la carpeta de datos de la app y lleva totales en vivo para la notificación. No habla HTTP con el servidor (evita depender del puerto y de `MI_GYM_TOKEN`). Al terminar, React le pide al servidor importar ese archivo; al arrancar, el servidor importa cualquier archivo huérfano (carrera cortada por un cierre de Android) como carrera finalizada. Así nunca se pierde una carrera aunque el proceso muera.
- **Totales canónicos los calcula el servidor** al importar, re-filtrando los puntos crudos con el mismo filtro (precisión > 25 m fuera, saltos > 30 km/h fuera, Haversine). El nativo usa el mismo algoritmo solo para lo que muestra en vivo.
- **Pantalla en vivo:** React lee el estado con el puente `RumboNativo.estado()` mientras la WebView está visible; cuenta regresiva, voz, vibración e intervalos los maneja el nativo (la WebView se congela con la pantalla apagada).
- **Pausas:** manuales, nativas; los puntos en pausa se guardan marcados y no suman distancia. Ritmo actual = últimos 30 s. Parciales por km sobre tiempo en movimiento.
- **Permisos:** sin ubicación precisa no se puede empezar (se explica por qué y cómo habilitarla). Sin permiso de notificaciones igual registra. Se declara todo lo que pide Android 14 para servicios de tipo `location`.
- **Sincronización:** el documento `carrera` lleva el resumen y el recorrido reducido (Douglas-Peucker, a lo sumo ~500 puntos); el equipo que la registró conserva el recorrido completo. Los totales se calculan con el recorrido completo antes de reducir. Versiones viejas de la app que reciban `carrera` la ponen en cuarentena sin trabarse (comportamiento actual del motor). Borrar una persona arrastra sus carreras como las sesiones.
- **Progreso del plan:** no es una tabla aparte; se deriva de las carreras finalizadas con `plan_id`/`plan_dia` de esa persona. "Sigue" el primer día sin completar; se puede elegir otro día (repetir o adelantar).
- **Contenido de los planes:** lo escribe quien construye, con progresión clásica y conservadora: "Empezar a correr" 8 semanas × 3 días (de 1' correr / 1'30" caminar ×8 hasta 30' seguidos); "Primeros 5 km" 6 semanas × 3 días; "10 km" 8 semanas × 3 días. Queda en un JSON revisable.
- **Récords por persona:** mejor tiempo en 5 km y 10 km tomando el tramo más rápido dentro de cualquier carrera, y carrera más larga.
