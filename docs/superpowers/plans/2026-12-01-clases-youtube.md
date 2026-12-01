# Clases con videos de YouTube — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sección Clases con categorías y videos de YouTube: las de Rumbo, que el dueño administra desde la app y se publican en Supabase, y las propias de cada persona, sincronizadas como el resto de los datos.

**Architecture:**
- Supabase guarda `clases_categorias`/`clases_videos`, con lectura pública y escritura solo para `es_admin()`.
- El servidor local las cachea en `sync_estado`, aplica el candado Pro, reenvía las escrituras de administración con el token del usuario y guarda las clases propias en SQLite como dos tipos de documento nuevos de la sincronización.
- La app lista categorías, agrega clases pegando el link y reproduce con la IFrame Player API de YouTube, con registro en el Historial.

**Tech Stack:** Node 22 + Express 5 + `node:sqlite` + `node:test`; React + Vite + TS + react-query + Vitest; Kotlin (WebView); Supabase (Postgres, RLS, PostgREST).

**Spec:** `docs/superpowers/specs/2026-12-01-clases-youtube-design.md`

## Global Constraints

- **Textos:** UI en español rioplatense. Textos fijos:
  - "Ese link no es de un video de YouTube"
  - "Solo la cuenta de Rumbo Fit puede cambiar estas clases"
  - "Disponible con el plan Pro"
  - "Necesitás internet para ver esta clase"
  - "Este video no se puede ver dentro de la app" + botón "Abrir en YouTube"
  - "¿La hiciste?"
  - "Terminé la clase"
  - "¿Guardar igual?"
  - "Terminaste"
  - "+ Agregar clase"
  - "+ Nueva categoría"
  - "Buscar en YouTube"
  - "Editar clases de Rumbo"
  - "Mis clases"
  - marcas "Rumbo" / "Mía"
- **Sesión de clase:** título `"Clase: " + titulo`, sin series, `estado 'finalizada'`, duración en segundos; llama a `alFinalizar`.
- **Candado:** una categoría `pro` está bloqueada salvo que `planGuardado(db) === 'pro'` o `esAdmin(db)`. Sin cuenta o con plan desconocido cuenta como gratis. Una bloqueada llega sin clases (`clases: []`) pero con `cantidad`.
- **Id de YouTube:** `^[A-Za-z0-9_-]{11}$`. Formatos de link aceptados: `youtube.com/watch?v=`, `youtu.be/`, `youtube.com/shorts/`, `youtube.com/embed/`, `youtube.com/live/`, `m.youtube.com`, con o sin `www.`, http o https, con parámetros extra.
- **Largos:** título 1–100 caracteres, nombre de categoría 1–60, minutos enteros 1–240 o `null`.
- **Caché de Rumbo:** se refresca desde la nube como mucho cada 10 min, o con `?refrescar=1`. Timeout de 5 s. Si falla, se usa la última foto; sin foto, la respuesta es `sin_conexion: true` con lista vacía.
- **Fuera de alcance:** sin voz, sin descargas de video, sin búsqueda dentro de la app, sin IA.
- **Commits:** convencionales, en español, SIN `Co-Authored-By` ni atribución a IA. Sin push.
- **Finales de línea:** son CRLF y se preservan `server/routes/sesiones.js`, `client/src/App.tsx`, `client/src/pages/Inicio.tsx`, `client/src/pages/Inicio.test.tsx` y `client/src/pages/Entrenar.test.tsx`. `client/src/styles/entrenar.css` tiene finales mixtos. Editar con Edit o con node split/join, nunca `sed -i`, y verificar con `git diff --stat` que no se reescribió el archivo entero.
- **Repos:** la nube está en `D:\apps\rumbo-fit-nube` (LF, SQL en minúscula, comentarios sin tildes). La migración no se aplica sin el OK del dueño.

## Review Focus

1. **Links "raros" de YouTube** (`youtu.be/ID?si=...`, `watch?feature=share&v=ID`, `shorts/ID`, un link de playlist sin `v=`, texto que no es URL): se aceptan los de video y se rechazan los demás con el texto fijo. Prueba en Task 3.
2. **Sin internet al abrir la app con caché vieja:** se ve la lista guardada, con `sin_conexion: true`. Sin caché, lista vacía y no un error 500. Prueba en Task 4.
3. **El plan pasa de Pro a gratis o se cierra sesión:** las categorías Pro vuelven a bloquearse y las clases propias que el usuario tenía en ellas aparecen en "Mis clases". Prueba en Task 5.
4. **Se borra una persona:** sus clases y categorías propias se van con ella y dejan lápida para la sincronización. Prueba en Task 6.
5. **Video que no se puede insertar** (error 101/150/153 del reproductor): aparece "Abrir en YouTube" y no una pantalla negra. Prueba en Task 8.

---

### Task 1: Esquema de clases en la nube

**Files (repo `D:\apps\rumbo-fit-nube`):**
- Create: `supabase/migrations/0003_clases.sql`
- Modify: `test/rls.sql` (encabezado más bloque de clases), `README.md` (sección "Activar la cuenta administradora")

**Interfaces:**
- Produces: tablas `public.clases_categorias(id uuid pk default gen_random_uuid(), nombre text not null check (char_length(nombre) between 1 and 60), pro boolean not null default false, orden int not null default 0, actualizado timestamptz not null default now())` y `public.clases_videos(id uuid pk default gen_random_uuid(), categoria_id uuid not null references public.clases_categorias(id) on delete cascade, titulo text not null check (char_length(titulo) between 1 and 100), youtube_id text not null check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'), minutos int check (minutos between 1 and 240), orden int not null default 0, actualizado timestamptz not null default now())`.
- Produces: columna `cuentas.es_admin boolean not null default false`, sin grant de update, igual que `plan`.
- Produces: función `public.es_admin()` con el patrón de `es_pro()`.
- Produces: permisos. `grant select` a `anon, authenticated` en las dos tablas, y `grant insert, update, delete` a `authenticated`. Políticas de insert/update/delete con `(select public.es_admin())` y de select `using (true)`. Trigger `before update` que pone `actualizado = now()`.

- [ ] **Step 1: Pruebas en `test/rls.sql`.** Dentro del mismo `begin; ... rollback;`, con un `do $$` nuevo y un usuario `admin` (con `es_admin = true` vía `pg_temp.admin()`) y `beto` común:
  - `beto` no puede insertar, actualizar ni borrar en ninguna de las dos tablas (`insufficient_privilege` o 0 filas afectadas → `afirmar`).
  - `admin` inserta una categoría y un video.
  - Como `anon` se leen los dos.
  - `beto` no puede ponerse `es_admin = true` en `cuentas`.
  - Un `youtube_id` de 10 caracteres viola el check.
  - Borrar la categoría borra el video.
  - El encabezado pasa a decir "después de aplicar 0001, 0002 y 0003".
- [ ] **Step 2: Escribir `0003_clases.sql`** con lo de Interfaces.
- [ ] **Step 3: README.** Explica cómo activar al administrador (`update public.cuentas set es_admin = true where id = (select id from auth.users where email = '<mail>');`) y que hay que aplicar 0003.
- [ ] **Step 4: Verificación.** Si hay un Postgres local, `psql -f`; si no, revisión de lectura y NO aplicar. Reportar que la aplicación en Supabase espera el OK del dueño.
- [ ] **Step 5: Commit en rumbo-fit-nube** con `feat: tablas de clases de rumbo con escritura solo para administradores`.

### Task 2: Plan y permiso de administrador guardados

**Files:**
- Create: `server/plan.js`, `test/plan.test.js` (punto de partida: `git show feat/clases-guiadas:server/plan.js` y `git show feat/clases-guiadas:test/plan.test.js`)
- Modify: `server/sync/supabase.js` (`cuenta()`), `server/routes/cuenta.js`, `test/sync-supabase.test.js`

**Interfaces:**
- Produces, en `server/plan.js`:
  - `planGuardado(db): 'pro'|'gratis'|null`
  - `esAdmin(db): boolean` (lee `sync_estado` 'admin' === '1')
  - `olvidarPlan(db): void` (borra las claves 'plan' y 'admin')
- Produces: `cliente.cuenta()` devuelve también `es_admin: boolean` (`select=plan,consentimiento_en,generacion,es_admin`; `fila?.es_admin === true`).
- Produces: `crearCuenta(...)` devuelve `{ router, programador, cliente }`.

- [ ] **Step 1: Pruebas que fallan** en `test/plan.test.js`:
  - `leer la cuenta guarda plan y admin`: un cliente falso con `{plan:'pro', es_admin:true}` y `GET /api/cuenta` dan `planGuardado = 'pro'` y `esAdmin = true`.
  - `admin false se guarda como no administrador`.
  - `cerrar sesión olvida plan y admin` (`POST /api/cuenta/salir`).
  - `borrar la cuenta olvida plan y admin`.
  - `sesión vencida o inexistente olvida plan y admin`: el cliente lanza `ErrorSupabase('sin_sesion')` y también `'sesion_vencida'`.
  - `sin cuenta: planGuardado null y esAdmin false`.
  - En `test/sync-supabase.test.js`: `cuenta() devuelve es_admin` con un fetch falso que responde `[{plan:'gratis', es_admin:true, ...}]`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implementar.**
  - En `leerCuenta`: `guardar(db,'plan',c.plan)` si es 'pro' o 'gratis', y `guardar(db,'admin', c.es_admin ? '1' : '0')`.
  - Llamar a `olvidarPlan` en las ramas `sin_sesion` y `sesion_vencida` de `GET /`, en `/salir` y en `reiniciarLocal` (agregar 'plan' y 'admin' a la lista).
  - Devolver `cliente` desde `crearCuenta`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** con `feat(clases): guardar plan y permiso de administrador de la cuenta`.

### Task 3: Links y títulos de YouTube

**Files:**
- Create: `server/clases/youtube.js`, `test/clases-youtube.test.js`

**Interfaces:**
- Produces: `idDeYoutube(texto: string): string|null`.
- Produces: `tituloDeYoutube(id: string, { fetchFn = fetch, timeoutMs = 5000 } = {}): Promise<string|null>`. Hace GET `https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=<id>` y devuelve `json.title` recortado a 100 caracteres, o `null` ante cualquier error, estado distinto de 200 o timeout.
- Produces: `MENSAJE_LINK = 'Ese link no es de un video de YouTube'`.

- [ ] **Step 1: Pruebas que fallan.**
  - `idDeYoutube`, con el id `dQw4w9WgXcQ`, devuelve el id para:
    - `https://www.youtube.com/watch?v=dQw4w9WgXcQ`
    - `youtube.com/watch?feature=share&v=dQw4w9WgXcQ&t=30`
    - `https://youtu.be/dQw4w9WgXcQ?si=abc`
    - `https://m.youtube.com/watch?v=dQw4w9WgXcQ`
    - `https://www.youtube.com/shorts/dQw4w9WgXcQ`
    - `https://www.youtube.com/embed/dQw4w9WgXcQ`
    - `https://www.youtube.com/live/dQw4w9WgXcQ?feature=x`
    - `  https://youtu.be/dQw4w9WgXcQ  ` (con espacios)
  - Devuelve `null` para:
    - `https://www.youtube.com/playlist?list=PL123`
    - `https://vimeo.com/123`
    - `hola`
    - `''`
    - `https://youtu.be/corto`
    - `https://evil.com/watch?v=dQw4w9WgXcQ`
  - `tituloDeYoutube` devuelve el título con fetch falso 200 `{title:'Clase de prueba'}`; `null` con 404, con fetch que rechaza y con fetch que nunca responde (timeout de 50 ms en la prueba).
- [ ] **Step 2:** `node --test test/clases-youtube.test.js` → FAIL.
- [ ] **Step 3: Implementar.** Usar `new URL()`, agregando `https://` si falta el esquema. Host en lista blanca: `youtube.com`, `www.youtube.com`, `m.youtube.com`, `youtu.be`, `youtube-nocookie.com`, `www.youtube-nocookie.com`.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** con `feat(clases): reconocer links de youtube y sugerir el titulo`.

### Task 4: Caché de las clases de Rumbo y candado

**Files:**
- Modify: `server/sync/supabase.js` (dos métodos públicos nuevos), `test/sync-supabase.test.js`
- Create: `server/clases/rumbo.js`, `test/clases-rumbo.test.js`

**Interfaces:**
- Produces, en el cliente Supabase:
  - `clasesPublicas(): Promise<Array<{id, nombre, pro, orden, clases_videos: Array<{id, titulo, youtube_id, minutos, orden}>}>>`. GET anónimo (sin token) a `/rest/v1/clases_categorias?select=id,nombre,pro,orden,clases_videos(id,titulo,youtube_id,minutos,orden)&order=orden.asc,nombre.asc` con `timeout: 5000`.
  - `escribirClases({ metodo: 'POST'|'PATCH'|'DELETE', tabla: 'clases_categorias'|'clases_videos', id?: string, cuerpo?: object }): Promise<object|null>`. Va por `autenticada` + `exigir`, con `Prefer: return=representation` y `?id=eq.<id>` cuando hay id. Un 403 sale como `ErrorSupabase('plan_requerido')`.
- Produces, en `server/clases/rumbo.js`: `crearClasesRumbo({ db, cliente, ahora })` → `{ leer({ refrescar = false } = {}): Promise<{ categorias: CategoriaRumbo[], sin_conexion: boolean }>, invalidar(): void }`.
  - `CategoriaRumbo = { id, nombre, pro, orden, videos: Array<{id, titulo, youtube_id, minutos, orden}> }`, con los videos ordenados por `orden`.
  - Guarda la foto en `sync_estado` con la clave `'clases_rumbo'`, como JSON `{ fecha, categorias }`.
  - Refresca si no hay foto, si `refrescar`, si pasó `invalidar()` o si la foto tiene más de 10 min según `ahora()`.
  - Con `cliente` null devuelve `{categorias: [], sin_conexion: false}`.
- Produces: `aplicarCandado(categorias, { db }): Array<CategoriaRumbo & { bloqueada: boolean, cantidad: number }>`. Una bloqueada lleva `videos: []`.

- [ ] **Step 1: Pruebas que fallan.**
  - `clasesPublicas` hace GET sin Authorization, con `apikey`, a la ruta exacta.
  - `escribirClases` manda método, `?id=eq.X` y el token.
  - `primera lectura baja y guarda la foto`.
  - `dentro de 10 min no vuelve a pedir`.
  - `después de 10 min o con refrescar vuelve a pedir`.
  - `si la nube falla usa la foto y marca sin_conexion` (Review Focus 2).
  - `sin foto y sin red: lista vacía y sin_conexion true`.
  - `aplicarCandado`:
    - con plan gratis, la categoría pro queda `bloqueada:true, videos:[], cantidad:2`;
    - con plan pro o admin, desbloqueada;
    - la categoría no pro siempre está desbloqueada.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** con `feat(clases): cache de las clases de rumbo con candado pro`.

### Task 5: Tablas de clases propias y API de clases

**Files:**
- Modify: `server/db.js` (migración `{version: 8}` y `COLUMNAS`), `server/app.js` (`conPersona` para `/api/clases` y montar el router antes del 404 de `/api`)
- Create: `server/routes/clases.js`, `test/clases-api.test.js`

**Interfaces:**
- Consumes: `idDeYoutube`, `tituloDeYoutube`, `MENSAJE_LINK` (Task 3); `crearClasesRumbo`, `aplicarCandado` (Task 4); `esAdmin` (Task 2); `cuenta?.cliente` (Task 2).
- Produces, migración 8, según el patrón de la migración 7 (`uid`, `actualizado`, índice único de uid, `sqlTriggersDocumento`):
  - `mis_clases_categorias(id INTEGER PRIMARY KEY, uid TEXT, persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE, nombre TEXT NOT NULL, orden INTEGER NOT NULL DEFAULT 0, actualizado TEXT)`, tipo `clase_categoria`.
  - `mis_clases(id INTEGER PRIMARY KEY, uid TEXT, persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE, categoria_ref TEXT NOT NULL, titulo TEXT NOT NULL, youtube_id TEXT NOT NULL, minutos INTEGER, orden INTEGER NOT NULL DEFAULT 0, actualizado TEXT)`, tipo `clase`.
  - Recrea `personas_baja` sumando las dos tablas. Agrega las entradas a `COLUMNAS`.
- Produces: `clasesRouter(db, { clasesRumbo, cliente, ahora, alFinalizar })`, montado en `/api/clases`:
  - `GET /` (`?refrescar=1`) → `{ sin_conexion, admin, categorias: CategoriaVista[] }`.
    - `CategoriaVista = { ref, origen: 'rumbo'|'propia'|'auto', id, nombre, pro, bloqueada, cantidad, clases: ClaseVista[] }`.
    - `ClaseVista = { origen: 'rumbo'|'propia', id, titulo, youtube_id, minutos }`.
    - `ref` es `'rumbo:<uuid>'`, `'propia:<uid>'` o `'mis-clases'`.
    - Orden: las de Rumbo por `orden`, después las propias por `orden`, después "Mis clases" (`origen:'auto'`, `id:null`) solo si tiene clases.
    - Dentro de una categoría de Rumbo desbloqueada van primero las de Rumbo y después las propias de la persona con ese `categoria_ref`.
    - Las propias cuyo `categoria_ref` no existe o está bloqueado van a "Mis clases".
  - `GET /youtube/:id` → `{ titulo: string|null }`. Un id inválido da 400.
  - Clases propias:
    - `POST /mias/categorias {nombre}` → 201 `{ id: uid }`.
    - `PATCH /mias/categorias/:uid {nombre?, orden?}` y `DELETE /mias/categorias/:uid`. Borrar una categoría borra sus clases.
    - `POST /mias/clases {categoria_ref, link, titulo, minutos?}` → 201 `{ id: uid }`.
    - `PATCH /mias/clases/:uid {titulo?, minutos?, link?, categoria_ref?}` y `DELETE /mias/clases/:uid`.
    - Todo limitado a `req.persona`; un uid de otra persona da 404.
    - `categoria_ref` válido: `rumbo:<uuid>` o `propia:<uid>` de la persona. Si no, 400 "Esa categoría no existe".
    - El orden nuevo es el máximo + 1.
  - Clases de Rumbo (administración):
    - `POST /rumbo/categorias {nombre, pro}`, `PATCH /rumbo/categorias/:id {nombre?, pro?, orden?}`, `DELETE /rumbo/categorias/:id`.
    - `POST /rumbo/videos {categoria_id, link, titulo, minutos?}`, `PATCH /rumbo/videos/:id {titulo?, minutos?, orden?, link?}`, `DELETE /rumbo/videos/:id`.
    - Si `!esAdmin(db)` → 403 "Solo la cuenta de Rumbo Fit puede cambiar estas clases", sin llamar a la nube. Un `plan_requerido` de la nube da el mismo 403. Sin red → 503 "Sin conexión".
    - Después de cada escritura exitosa llama a `clasesRumbo.invalidar()`.
  - `POST /terminar {origen, id, titulo, segundos}`. `segundos` entero de 1 a 21600 y `titulo` de 1 a 100; si no, 400. Inserta la sesión según Global Constraints, llama a `alFinalizar` en try/catch y responde 201 `{ sesion_id }`.
- Validación común: título 1–100 recortado, nombre 1–60, minutos `null` o entero 1–240. Un link inválido da 400 `MENSAJE_LINK`.

- [ ] **Step 1: Pruebas que fallan** en `test/clases-api.test.js`, con `servidorDePrueba`, un `cliente` falso que implementa `cuenta`, `clasesPublicas` y `escribirClases` (más los métodos que exige `crearCuenta`) y el header `x-persona`:
  - `GET arma Rumbo + propias + Mis clases en orden`.
  - `una propia en categoria pro bloqueada aparece en Mis clases` (Review Focus 3, con plan gratis guardado).
  - `al pasar a pro vuelve a su categoria`.
  - `POST clase con link invalido → 400 con el texto`.
  - `clases de otra persona no se ven ni se editan (404)`.
  - `borrar categoria propia borra sus clases`.
  - `admin false → 403 sin llamar a escribirClases`.
  - `admin true → reenvía a escribirClases con tabla/método/id correctos e invalida la cache`.
  - `plan_requerido de la nube → 403 con el texto`.
  - `terminar guarda sesión "Clase: X" con duración y llama alFinalizar`.
  - `terminar con segundos 0 o titulo vacío → 400`.
  - `GET /youtube/:id devuelve titulo o null`.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3: Implementar** migración, router y montaje. En `app.js`, `crearClasesRumbo({db, cliente: cuenta?.cliente ?? null, ahora})`.
- [ ] **Step 4:** `npm test` completo → PASS.
- [ ] **Step 5: Commit** con `feat(clases): api de clases de rumbo y propias`.

### Task 6: Las clases propias viajan con la sincronización y el respaldo

**Files:**
- Modify: `server/sync/documentos.js`, `server/sync/motor.js` (`RANGO`), `server/respaldo.js` (`TABLAS_USUARIO` y validación de `persona_id`), `server/sync/vincular.js` (lista de tablas con datos)
- Test: `test/sync-documentos.test.js`, `test/respaldo.test.js` (o el archivo de pruebas de respaldo que exista)

**Interfaces:**
- Consumes: las tablas de la migración 8 (Task 5).
- Produces: tipos de documento `clase_categoria` (datos `{persona, nombre, orden}`, rango 1) y `clase` (datos `{persona, categoria_ref, titulo, youtube_id, minutos, orden}`, rango 2), copiando el patrón de `carrera`: identidad por `uid`, `personaOReviva`, `quitarLapida`, `matarAnteriores` y `persona.borrar`.

- [ ] **Step 1: Pruebas que fallan.**
  - `una clase propia nueva sale en cambiosLocales con sus datos`.
  - `aplicar un documento clase crea/actualiza/borra la fila`.
  - `clase de una persona que aún no llegó queda en espera`.
  - `borrar una persona borra sus clases y deja lápidas` (Review Focus 4).
  - `ida y vuelta con crearRemotoEnMemoria entre dos bases`.
  - `el respaldo incluye y restaura mis_clases y mis_clases_categorias`.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** `npm test` completo → PASS.
- [ ] **Step 5: Commit** con `feat(clases): sincronizar y respaldar las clases propias`.

### Task 7: Sección Clases en Entrenar

**Files:**
- Create: `client/src/api/clases.ts`, `client/src/components/clases/SeccionClases.tsx`, `client/src/components/clases/FormClase.tsx`, `client/src/components/clases/SeccionClases.test.tsx`, `client/src/styles/clases.css`
- Modify: `client/src/api/tipos.ts`, `client/src/pages/Entrenar.tsx` (sección después del botón "Empezar sesión libre"), `client/src/main.tsx` o el import de estilos que use el proyecto

**Interfaces:**
- Consumes: la API de Task 5 (formas `CategoriaVista` y `ClaseVista`).
- Produces, en `api/clases.ts`:
  - `useClases(): UseQueryResult<{sin_conexion, admin, categorias: CategoriaVista[]}>` (queryKey `['clases']`).
  - `useGuardarClasePropia()`, `useBorrarClasePropia()`, `useGuardarCategoriaPropia()`, `useBorrarCategoriaPropia()`. Cada uno invalida `['clases']`.
  - `tituloDeVideo(id): Promise<string|null>`.
  - `idDeYoutube(texto): string|null`, que replica la regla de Task 3 para validar mientras se escribe.
  - `urlBusqueda(texto) = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(texto)`.
  - `miniatura(id) = 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg'`.
- Produces: `<FormClase inicial? categoriaNombre onGuardar(datos:{link,titulo,minutos}) onCancelar />`, que reutiliza el modo administrador (Task 9).

- [ ] **Step 1: Pruebas que fallan** (`instalarApi` + `conProveedores`):
  - `lista categorías con cantidad y la marca Rumbo/Mía`.
  - `categoría bloqueada muestra "Disponible con el plan Pro" y no muestra Agregar`.
  - `al pegar un link válido completa el título con /api/clases/youtube/:id`.
  - `link inválido muestra "Ese link no es de un video de YouTube" y no envía`.
  - `"Buscar en YouTube" es un enlace target=_blank a urlBusqueda(nombre de la categoría)`.
  - `+ Nueva categoría crea con POST /clases/mias/categorias`.
  - `borrar una clase propia pide confirmación`.
  - `miniatura con onError muestra el cuadro de respaldo`.
  - `sin_conexion muestra aviso y la lista guardada`.
  - `"Editar clases de Rumbo" aparece solo con admin true`.
  - Cada clase es un enlace a `/clase/<origen>/<id>`.
- [ ] **Step 2:** `npm --prefix client test -- SeccionClases` → FAIL.
- [ ] **Step 3: Implementar** con los componentes y tokens actuales (`seccion`, `tarjeta`, `boton`). La confirmación de borrado usa el diálogo que ya usa la app.
- [ ] **Step 4:** cliente completo → PASS, más `npx tsc --noEmit` en `client/`.
- [ ] **Step 5: Commit** con `feat(clases): seccion de clases con categorias y clases propias`.

### Task 8: Reproductor de clase

**Files:**
- Create: `client/src/pages/Clase.tsx`, `client/src/pages/Clase.test.tsx`, `client/src/lib/youtube.ts`, `client/src/lib/pantalla.ts` (punto de partida: `mantenerPantalla` de `git show feat/clases-guiadas:client/src/lib/voz.ts`, solo la pantalla)
- Modify: `client/src/App.tsx` (CRLF: ruta `/clase/:origen/:id`), `client/src/lib/nativo.ts` (`pantallaEncendida`), `client/src/test/puente.ts`, `android/.../PuenteCarrera.kt` (método `pantallaEncendida(clave, encendida)` con validación de clave y `runOnUiThread`; punto de partida en la rama vieja, sin `hablar`), `android/.../MainActivity.kt` (`onShowCustomView`/`onHideCustomView` para pantalla completa, y limpiar `FLAG_KEEP_SCREEN_ON` en `onDestroy`), `test/android.test.js` (cantidad de métodos +1)

**Interfaces:**
- Consumes: `useClases`, `enviar`; `POST /api/clases/terminar` (Task 5).
- Produces: `cargarApiYoutube(): Promise<typeof YT>` (inserta `https://www.youtube.com/iframe_api` una sola vez) y `crearReproductor(elemento, videoId, { onEstado(estado:number), onError(codigo:number) }): { tiempoActual(): number, destruir(): void }`. Usa `host: 'https://www.youtube-nocookie.com'`, `playerVars: { playsinline: 1, rel: 0, modestbranding: 1 }`, `allow: fullscreen`.
- Produces: `mantenerPantalla(encendida: boolean): Promise<void>`.

Comportamiento:
- **Segundos reproducidos:** se acumulan con un intervalo de 1 s mientras el estado es PLAYING (1).
- **Fin del video:** con ENDED (0) guarda solo y muestra "Terminaste" con la duración.
- **"Terminé la clase":** con ≥ 60 s guarda; con < 60 s pide "¿Guardar igual?".
- **"Volver":** sale sin guardar.
- **Error del reproductor** (2, 5, 100, 101, 150, 153): muestra "Este video no se puede ver dentro de la app" con el enlace "Abrir en YouTube" (`https://www.youtube.com/watch?v=<id>`, `target=_blank`). Al tocarlo aparece "¿La hiciste?". "Sí" guarda con `minutos*60`; sin minutos, pregunta cuántos minutos con un campo numérico de 1–240.
- **Sin internet:** con `navigator.onLine === false` o si falla la carga del script, muestra "Necesitás internet para ver esta clase".
- **Pantalla encendida:** `mantenerPantalla(true)` mientras el estado es PLAYING, y `false` al pausar, terminar o desmontar.
- **Clase no encontrada:** si no está en `useClases` o está bloqueada, muestra "No encontramos esa clase" con Volver.

- [ ] **Step 1: Pruebas que fallan**, con `lib/youtube` mockeado por un reproductor falso que permite emitir estados y errores:
  - `guarda solo al terminar el video con los segundos reproducidos`.
  - `Terminé la clase con 30 s pide confirmar y con confirmación guarda`.
  - `Volver no guarda`.
  - `error 150 muestra Abrir en YouTube y luego ¿La hiciste? → guarda minutos*60` (Review Focus 5).
  - `error sin minutos pide minutos`.
  - `sin internet muestra el aviso`.
  - `mantenerPantalla true al reproducir y false al pausar/desmontar`.
  - `clase bloqueada o inexistente → No encontramos esa clase`.
  - `test/android.test.js`: la cantidad de métodos del puente sube en 1.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** cliente completo, `npx tsc --noEmit` y servidor `npm test` → PASS.
- [ ] **Step 5: Commit** con `feat(clases): reproductor de youtube con registro en el historial`.

### Task 9: Modo administrador

**Files:**
- Create: `client/src/pages/AdminClases.tsx`, `client/src/pages/AdminClases.test.tsx`
- Modify: `client/src/App.tsx` (CRLF: ruta `/clases/editar`), `client/src/api/clases.ts` (mutaciones de administración)

**Interfaces:**
- Consumes: `FormClase` (Task 7) y las rutas `/api/clases/rumbo/*` (Task 5).
- Produces: `useAdminClases()` → mutaciones `crearCategoria({nombre, pro})`, `editarCategoria(id, cambios)`, `borrarCategoria(id)`, `crearVideo({categoria_id, link, titulo, minutos})`, `editarVideo(id, cambios)`, `borrarVideo(id)`. Al terminar, invalidan `['clases']` con `?refrescar=1`.

Comportamiento:
- Solo con `admin: true`. Si no, redirige a `/entrenar`.
- Lista solo las categorías de Rumbo. Cada una tiene renombrar, interruptor "Pro", subir/bajar (intercambia `orden` con la vecina en dos PATCH), borrar y "+ Agregar clase".
- Borrar una categoría pide confirmación con el texto "Se borra con sus clases para todos los usuarios".
- Cada video tiene editar, subir/bajar y borrar.
- Los errores 403 y 503 se muestran con su mensaje.

- [ ] **Step 1: Pruebas que fallan:**
  - `sin admin redirige`.
  - `crear categoría Pro manda POST con pro true`.
  - `subir intercambia orden con dos PATCH`.
  - `borrar categoría pide confirmación con el texto`.
  - `agregar video con link inválido no envía`.
  - `403 muestra "Solo la cuenta de Rumbo Fit puede cambiar estas clases"`.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** cliente completo y tsc → PASS.
- [ ] **Step 5: Commit** con `feat(clases): modo administrador de las clases de rumbo`.

### Task 10: Inicio e Historial

**Files:**
- Modify: `client/src/pages/Inicio.tsx` (CRLF), `client/src/pages/Inicio.test.tsx` (CRLF), `client/src/pages/Historial.tsx`, `client/src/pages/HistorialDetalle.tsx` (o donde se arma el detalle), `client/src/components/ResumenSesion.tsx`, `client/src/pages/Historial.test.tsx`
- Create: `client/src/lib/clase.ts` con `esSesionDeClase(s: { titulo: string|null; series_hechas?: number }): boolean` (punto de partida: la rama vieja, solo esa función)

**Interfaces:**
- Consumes: `useClases` (Task 7) y la lista del Historial existente.

Comportamiento:
- **Inicio:** una tarjeta "Clases", entre `inicio__hoy` e `inicio__ultimo`, que enlaza a `/entrenar#clases`. Muestra "Última: <título sin 'Clase: '>" si el Historial tiene una sesión de clase; si no, "Videos para entrenar en casa".
- **Historial:** una sesión de clase muestra el ícono `Clapperboard` y "N min" (`Math.round(duracion/60)`) en lugar de series/volumen. En el detalle, `ResumenSesion` con `soloDuracion` oculta Volumen, Series y Ejercicios.

- [ ] **Step 1: Pruebas que fallan:**
  - `Inicio muestra la tarjeta Clases con la última clase`.
  - `Inicio sin clases muestra el texto por defecto`.
  - `Historial muestra ícono y minutos para "Clase: X" sin series`.
  - `una sesión normal llamada "Clase: X" con series se muestra como siempre`.
  - `detalle de clase oculta Volumen/Series/Ejercicios`.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** cliente completo y tsc → PASS.
- [ ] **Step 5: Commit** con `feat(clases): tarjeta en inicio y clases en el historial`.

### Task 11: Lista de prueba y cierre

**Files:**
- Create: `docs/superpowers/2026-12-01-clases-youtube-lista-de-prueba.md`

- [ ] **Step 1: Lista de prueba manual**, para PC y celular:
  - aplicar 0003 y activar `es_admin`;
  - crear una categoría Pro y otra gratis con 2 videos cada una;
  - en otra cuenta gratis, ver el candado;
  - agregar una clase propia pegando un link de `youtu.be`;
  - usar "Buscar en YouTube" (en el celular abre la app de YouTube);
  - ver un video hasta el final y confirmar que queda en el Historial;
  - probar un video no insertable;
  - pantalla completa en Android;
  - modo avión: la lista se ve y la clase muestra el aviso;
  - sincronizar una clase propia de la PC al celular con una cuenta Pro;
  - la pantalla no se apaga durante el video.
- [ ] **Step 2:** `npm test`, `npm --prefix client test`, `npx tsc --noEmit` (client) y `npm run build` → todo verde. Pegar los resúmenes.
- [ ] **Step 3: Commit** con `docs(clases): lista de prueba de clases con youtube`.
