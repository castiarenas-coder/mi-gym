# Clases con YouTube: lista de prueba manual

Para probar en la PC y en el celular antes de dar la función por cerrada. Marcá cada casilla a medida que la verificás.

## 0. Preparación

- [ ] **Aplicar 0003 en Supabase ANTES de distribuir esta versión.** (La app tolera que falte y sigue sincronizando, pero sin esa migración no hay admin ni clases de Rumbo.)
- [ ] **Nube (una sola vez).** En el editor SQL de Supabase (proyecto de Rumbo Fit):
  1. Pegá y ejecutá `supabase/migrations/0003_clases.sql` (repo `rumbo-fit-nube`, rama `feat/clases`).
  2. Pegá y ejecutá `test/rls.sql` y confirmá que termina sin errores.
- [ ] **Activar el admin.** Primero entrá una vez a la app con tu cuenta, y después ejecutá en el editor SQL:

  ```sql
  update public.cuentas set es_admin = true
  where id = (select id from auth.users where email = '<mail>');
  ```

  Reemplazá `<mail>` por el mail de tu cuenta. Debería decir `1 row affected`.
- [ ] **PC:** levantá la app (`npm start` o el acceso directo) y abrila en el navegador.
- [ ] **Celular:** instalá un APK **reconstruido** (`npm run apk`). Hay cambios de Android (pantalla completa y puente de pantalla encendida), así que el APK viejo no sirve para los puntos de Android.
- [ ] Para el candado y la sincronización necesitás una cuenta Pro y otra gratis (dos cuentas distintas).

## 1. Administración de categorías (PC, cuenta admin)

- [ ] En Entrenar aparece la sección de clases; entrá a `/clases/editar` (botón de editar clases). Con una cuenta sin admin, te redirige.
- [ ] Creá una categoría **Pro** con 2 videos (pegando links de YouTube).
- [ ] Creá una categoría **gratis** con 2 videos.
- [ ] Los títulos y miniaturas se ven bien; podés reordenar y editar.
- [ ] En el celular, con la misma cuenta, las dos categorías aparecen al abrir la app de nuevo o, como mucho, a los 10 minutos (caché de las clases de Rumbo).

## 2. Candado (otra cuenta gratis)

- [ ] Iniciá sesión con una cuenta gratis (PC o celular).
- [ ] La categoría gratis se abre y los videos se reproducen.
- [ ] La categoría Pro muestra el candado y no deja reproducir; muestra el texto "Disponible con el plan Pro" (no ofrece pasarse a Pro al tocarla).
- [ ] Esa cuenta no ve el acceso a `/clases/editar`.

## 3. Clase propia

- [ ] Agregá una clase propia pegando un link corto `https://youtu.be/<id>`; se guarda con el título y la miniatura correctos.
- [ ] Probá también un link normal `youtube.com/watch?v=...`; ambos funcionan.
- [ ] Un link inválido muestra un mensaje claro y no guarda nada.

## 4. Buscar en YouTube

- [ ] **PC:** "Buscar en YouTube" abre la búsqueda en una pestaña nueva.
- [ ] **Celular (revisión en el dispositivo):** abre la app de YouTube (o el navegador si no la tenés).
- [ ] Al volver, pegar el link de lo que encontraste agrega la clase.

## 5. Reproducción e Historial

- [ ] Abrí una clase (`/clase/...`): el reproductor carga y se reproduce.
- [ ] Mirá un video **hasta el final**.
- [ ] Aparece como entrenamiento en el **Historial** (una sola vez, con duración razonable).
- [ ] La tarjeta de **Inicio** refleja la clase hecha.
- [ ] Salir a la mitad (botón volver) no registra una clase completa.

## 6. Video no insertable

- [ ] Probá con un video que bloquea el reproductor incrustado (ej.: algunos videos musicales de canales oficiales).
- [ ] Se muestra un aviso claro con una forma de abrirlo en YouTube, sin pantalla en blanco ni error.

## 7. Android (APK reconstruido)

- [ ] **Pantalla completa:** el botón del reproductor pasa a pantalla completa y se puede salir.
- [ ] **Pantalla encendida:** durante un video largo la pantalla **no se apaga**.
- [ ] Al terminar o salir de la clase, la pantalla vuelve a apagarse normalmente.
- [ ] Rotar el celular no corta el video.

## 8. Sin conexión

- [ ] Activá el **modo avión** en el celular.
- [ ] La lista de clases (ya cargada antes) se sigue viendo.
- [ ] Al abrir una clase aparece el aviso de que no hay internet; no se cuelga.
- [ ] Al desactivar el modo avión y reintentar, funciona.

## 9. Sincronización PC a celular

- [ ] Con una cuenta **Pro** en la PC, agregá una clase propia.
- [ ] Sincronizá y abrí la app en el celular con la misma cuenta: la clase aparece.
- [ ] Borrá la clase en la PC, sincronizá, y confirmá que desaparece del celular.

## 10. Resultados de verificación automática (2026-12-01, rama `feat/clases-youtube`)

| Comando | Resultado |
| --- | --- |
| `npm test` (servidor) | 509 pasaron, 0 fallaron (50 s) |
| `npm --prefix client test` | 37 archivos, 300 pruebas pasaron, 0 fallaron (240 s); sin fallas intermitentes en esta corrida |
| `npx tsc --noEmit` (client) | sin salida, pero **no verifica nada**: el `tsconfig.json` raíz solo usa referencias; el chequeo real es `tsc -b` |
| `npm run build` (raíz) | OK: `tsc -b` sin errores y `vite build` genera `client/dist` (corregidos 9 errores de tipos: mocks de `Nativo` sin `pantallaEncendida` en `nativo.test.ts` y el `navigate` de `Clase.tsx`) |
| `npm --prefix client test -- nativo Clase` | 4 archivos, 44 pruebas pasaron |
