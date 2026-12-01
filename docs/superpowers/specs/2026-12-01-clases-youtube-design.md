# Clases con videos de YouTube — diseño

Fecha: 2026-12-01. Reemplaza al diseño `2026-11-30-clases-guiadas-design.md` (clases con videos generados por IA), que se abandona: la rama `feat/clases-guiadas` no se une a `main`.

## Intención

El dueño de Rumbo Fit no quiere videos hechos con IA en la app. Quiere una sección **Clases** con categorías (por ejemplo "Mini trampolín") y, adentro, clases que son videos de YouTube cargados a mano: un título y un link. Hay dos fuentes:

- **Clases de Rumbo (del dueño, para todos):** el dueño las carga desde su propia app y les llegan a todos los usuarios sin sacar una versión nueva. Cada categoría puede llevar candado Pro.
- **Clases propias (de cada usuario):** cada usuario suma las suyas, pegando un link o buscándolo en YouTube.

El Running no cambia.

## Objetivos

- Entrenar en casa siguiendo videos de YouTube elegidos por el dueño o por uno mismo, sin salir de la app cuando YouTube lo permite.
- Que el dueño administre categorías y clases desde la app (PC o celular), sin depender de un desarrollador.
- Que una clase hecha quede registrada en el Historial.

## No objetivos

- Videos sin conexión: YouTube no permite bajarlos. Sin internet se ve la lista, pero no el video.
- Buscar dentro de la app (la API de YouTube tiene un tope diario compartido). La búsqueda abre YouTube.
- Listas de reproducción de YouTube: una clase es un solo video.
- Voz, temporizadores o pasos sobre el video.
- Que los usuarios compartan sus clases entre ellos.

## Anti-objetivos

- Cualquier video, imagen o voz generados por IA.
- Que una cuenta que no es la del dueño pueda crear, editar o borrar clases de Rumbo.
- Romper el funcionamiento sin conexión del resto de la app.

## Enfoques considerados

- **A — Tabla en la nube editable desde la app (elegido).** Tablas nuevas en Supabase que cualquiera puede leer y solo una cuenta administradora puede modificar. El dueño tiene un modo administrador en la app. Los cambios llegan al abrir la app y quedan guardados en el equipo para verse sin conexión. Costo: una migración en la nube y la pantalla de administrador.
- **B — Archivo `clases.json` en el sitio (GitHub Pages).** Sin pantalla de administrador ni tabla. Descartado: el dueño quiere cargar las clases él mismo, y con B cada cambio pasa por editar y publicar un archivo.
- **C — Clases dentro de la app.** Descartado: cada clase nueva obligaría a sacar otra versión.

Decisiones del dueño: las dos fuentes (Rumbo y propias); link pegado más botón "Buscar en YouTube"; candado Pro por categoría; enfoque A.

## Diseño

### Nube (repo privado `D:\apps\rumbo-fit-nube`, migración `0003_clases.sql`)

- `cuentas.es_admin boolean not null default false`. Se activa a mano con SQL para la cuenta del dueño, y el README lo explica. El usuario no puede cambiarla (misma regla que `plan`).
- Función `es_admin()` (security definer): verdadero si la fila de `cuentas` de `auth.uid()` tiene `es_admin`.
- `clases_categorias(id uuid PK default gen_random_uuid(), nombre text not null check (largo 1–60), pro boolean not null default false, orden int not null default 0, actualizado timestamptz not null default now())`.
- `clases_videos(id uuid PK default gen_random_uuid(), categoria_id uuid not null references clases_categorias on delete cascade, titulo text not null check (largo 1–100), youtube_id text not null check (~ '^[A-Za-z0-9_-]{11}$'), minutos int null check (1–240), orden int not null default 0, actualizado timestamptz not null default now())`.
- RLS en las dos: `select` para `anon` y `authenticated`; `insert`/`update`/`delete` solo si `es_admin()`. Un disparador toca `actualizado` en cada update.
- Prueba de RLS (`test/rls.sql`): un usuario común no puede insertar, editar ni borrar; el administrador sí; un anónimo puede leer.

### Servidor local

- **Caché de Rumbo:** `GET /api/clases` devuelve categorías y videos de Rumbo junto con las clases propias de la persona activa.
  - Con internet, el servidor baja la lista de la nube con la clave pública, como mucho una vez cada 10 minutos o cuando se pide refrescar, y la guarda en SQLite (`clases_rumbo`, una foto JSON con fecha).
  - Sin internet, o si la nube falla, responde con la última foto guardada. Sin foto, responde lista vacía con `sin_conexion: true`.
- **Candado:** una categoría `pro` llega como `bloqueada: true`, sin sus videos, salvo que el último plan guardado sea `pro` o la cuenta sea administradora. Sin cuenta o con plan desconocido cuenta como gratis. El candado es blando: la tabla de la nube es pública y el valor que se cobra es la curaduría.
- **Plan y administrador:** el último plan conocido y el permiso de administrador se guardan en `sync_estado` al leer la cuenta (`plan`, `admin`) y se olvidan al cerrar sesión, al borrar la cuenta o cuando la sesión deja de ser válida. Esto rescata `server/plan.js` y los cambios de `server/routes/cuenta.js` de la rama `feat/clases-guiadas`, y suma `admin`.
- **Administración:** `POST/PUT/DELETE /api/clases/rumbo/categorias[/:id]` y `/api/clases/rumbo/videos[/:id]`. El servidor los reenvía a Supabase con el token del usuario, así que la seguridad por filas decide en última instancia. El 403 se traduce a "Solo la cuenta de Rumbo Fit puede cambiar estas clases". Después de cada cambio se refresca la caché.
- **Clases propias:** tablas locales `mis_clases_categorias(id, uid, persona_id, nombre, orden, actualizado)` y `mis_clases(id, uid, persona_id, categoria_ref, titulo, youtube_id, minutos, orden, actualizado)`.
  - `categoria_ref` apunta a una categoría propia (`propia:<uid>`) o de Rumbo (`rumbo:<uuid>`).
  - Las clases son por persona, como las rutinas.
  - Rutas CRUD en `/api/clases/mias/...`.
  - Se suman a la sincronización existente como tipos de documento nuevos (`clase_categoria`, `clase`, rango 1 y 2), así que viajan entre PC y celular para usuarios Pro, igual que el resto de los datos. Los usuarios gratis las tienen solo en su equipo.
- **Link pegado:** el servidor valida y extrae el id de 11 caracteres de `youtube.com/watch?v=`, `youtu.be/`, `youtube.com/shorts/`, `youtube.com/embed/`, `youtube.com/live/` y `m.youtube.com`.
  - Si el link no sirve, el error es "Ese link no es de un video de YouTube".
  - Para sugerir el título, `GET /api/clases/youtube/:id` consulta `https://www.youtube.com/oembed?format=json&url=...`, sin clave, con un tiempo máximo de 5 s. Devuelve `{ titulo }`, o `null` si falla o no hay conexión. El título siempre se puede editar.
- **Registro:** `POST /api/clases/terminar { origen: 'rumbo'|'propia', id, titulo, segundos }` guarda una sesión `finalizada` con título "Clase: <título>", sin series, con la duración en segundos. Llama a `alFinalizar` para que la sincronización salga enseguida.

### App

- **Entrenar → Clases:** una lista de categorías. Las de Rumbo van primero, en el orden que elija el dueño, y después las propias. Cada categoría muestra la cantidad de clases.
  - Las categorías bloqueadas muestran el candado y "Disponible con el plan Pro".
  - Cada clase muestra la miniatura de YouTube (`https://i.ytimg.com/vi/<id>/mqdefault.jpg`, con un cuadro neutro de respaldo si no carga), el título, los minutos si los tiene y la marca "Rumbo" o "Mía". Las propias tienen editar y borrar, con confirmación.
- **Agregar clase propia:** el botón "+ Agregar clase" está en cada categoría de Rumbo desbloqueada y en cada categoría propia. Además hay "+ Nueva categoría".
  - El formulario pide el link, el título (se completa solo al pegar el link) y los minutos (opcional).
  - El botón "Buscar en YouTube" abre `https://www.youtube.com/results?search_query=<nombre de la categoría>` en el navegador o en la app de YouTube. En el celular usa el camino que ya existe para abrir enlaces externos.
- **Si una categoría de Rumbo desaparece o queda bloqueada:** las clases propias que el usuario tenía en ella aparecen en un grupo automático "Mis clases". No se pierden.
- **Mirar una clase** (`/clase/:origen/:id`):
  - Usa el reproductor oficial embebido de YouTube (IFrame Player API, dominio `youtube-nocookie.com`) y permite pantalla completa.
  - Cuenta los segundos realmente reproducidos según el estado del reproductor.
  - Cuando el video termina, guarda la sesión sola y muestra "Terminaste" con la duración.
  - El botón "Terminé la clase" guarda con los segundos reproducidos (mínimo 60 s; con menos pide confirmar "¿Guardar igual?").
  - "Volver" sale sin guardar.
  - La pantalla se mantiene encendida mientras el video se reproduce. En `main` no hay nada para esto: se rescata `mantenerPantalla` de la rama vieja (`navigator.wakeLock` en la PC y el método `pantallaEncendida` del puente en Android, con `FLAG_KEEP_SCREEN_ON`).
- **Si YouTube no deja verlo adentro** (error del reproductor por video no insertable o por restricción del WebView): se muestra "Este video no se puede ver dentro de la app" con el botón "Abrir en YouTube". Al volver aparece "¿La hiciste?", y "Sí" guarda con los minutos de la clase (si no los tiene, pregunta cuántos).
- **Sin internet:** la lista se ve desde la caché. Al abrir una clase aparece "Necesitás internet para ver esta clase".
- **Modo administrador:** solo con la cuenta administradora, en Clases aparece "Editar clases de Rumbo". Desde ahí se crean, renombran, ordenan (subir/bajar) y borran categorías, con un interruptor Pro por categoría. Las clases se agregan con el mismo formulario de link, título y minutos, y también se editan, ordenan y borran. Borrar una categoría de Rumbo pide confirmación y avisa que borra sus clases para todos.
- **Inicio:** la tarjeta destacada pasa a ser "Clases": abre Entrenar → Clases y muestra la última clase hecha, si hay.
- **Historial:** una sesión sin series se muestra con el ícono de clase y "N min" (rescatado de la rama anterior).

### Android

- `WebChromeClient.onShowCustomView`/`onHideCustomView` para que la pantalla completa del reproductor funcione en el WebView.
- Los enlaces de YouTube abren afuera con el `ACTION_VIEW` que ya existe.

### Qué se descarta de `feat/clases-guiadas`

Manifiesto, descargas con sha256, reproductor de pasos, motor de avisos, voz, la música, las portadas incluidas y los métodos `hablar`/`pantallaEncendida` del puente. Se rescatan, copiándolos a la rama nueva `feat/clases-youtube` (creada desde `main`): `server/plan.js`, el guardado y olvido del plan en `cuenta.js`, la presentación en el Historial de las sesiones sin series y el estilo de tarjeta. La rama vieja queda como archivo hasta que el dueño apruebe borrarla.

## Restricciones

- Textos en español rioplatense. Commits convencionales en español sin atribución. Finales de línea preservados.
- La migración de la nube se aplica en el proyecto de Supabase del dueño, con su OK.
- Strict TDD: servidor `npm test`, cliente `npm --prefix client test`.

## Qué queda para quien construye

Estructura interna de componentes y rutas, nombres exactos de tablas locales y migración SQLite, cómo se refresca la caché (con el tope de 10 min), el estilo visual siguiendo el diseño actual y el texto exacto de mensajes no fijados acá.
