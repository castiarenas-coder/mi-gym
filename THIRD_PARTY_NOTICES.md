# Avisos de terceros

Rumbo Fit se distribuye bajo licencia MIT (ver `LICENSE`). Usa o se inspira en lo siguiente.

## Datos e imágenes de ejercicios

- **[yuhonas/free-exercise-db](https://github.com/yuhonas/free-exercise-db)**, bajo Unlicense (dominio público): datos y fotos de los ejercicios.
- Las fotos **no están en este repositorio**: `npm run importar` las descarga al instalar (a `data/img/`).
- Las traducciones al español de nombres e instrucciones son trabajo original de este repositorio y se distribuyen bajo MIT.

## Datos de alimentos (Nutrición)

- **[USDA FoodData Central](https://fdc.nal.usda.gov/)**: valores nutricionales por 100 g de los alimentos del catálogo (se guarda el `fdc_id` de cada uno). Es información del gobierno de EE. UU. en dominio público (CC0 1.0). Cita: U.S. Department of Agriculture, Agricultural Research Service, FoodData Central.
- Las tablas ARGENFOODS y CENEXA no se copian.

## Fotos de alimentos y recetas

- Las fotos vienen de **[Wikimedia Commons](https://commons.wikimedia.org/)**, cada una con su propia licencia: solo CC0, dominio público, CC BY o CC BY-SA. Se redimensionan (480 px, WebP) y por eso se marcan como modificadas.
- El autor, la licencia y el vínculo al original de cada foto están en `dist-alimentos/creditos.json` (se genera con `npm run importar-fotos-alimentos` y viaja con el instalador y el APK) y se muestran en la pantalla "Créditos de fotos" de la app.
- Las fotos **no están en este repositorio**.

## Inspiración

- **[doubtcrack/Fitness](https://github.com/doubtcrack/Fitness)** (MIT): inspiración de diseño y de funciones. No se copió código.

## Tipografías

- **Unbounded** y **Manrope**, bajo SIL Open Font License 1.1, a través de los paquetes `@fontsource-variable/unbounded` y `@fontsource-variable/manrope`.
