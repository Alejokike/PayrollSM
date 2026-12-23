# Assets de marca

Coloca aquí los archivos que la app **usa** (png, svg, jpg o webp) y ejecuta `npm run assets`.

| Archivo | Clave en ASSETS | Uso |
|---|---|---|
| `Logo Supermarketing.svg` | `logo` | Logo del navbar expandido (fondo azul) |

Los archivos que todavía no se usan están en `assets/sin-usar/` (`Logo min.svg`, `Footer.svg`) y **no se incrustan**,
para no aumentar el peso de la app. Cuando se decida dónde van, muévelos a esta carpeta y ejecuta `npm run assets`
(el alias de `Logo min` → `logoMin` y `Footer` → `footer` ya está en `tools/embed-assets.js`).

Apps Script no sirve archivos estáticos, así que el script los incrusta como data URI en `src/assets.html`.
Ese archivo SÍ se versiona y se sube con el código. Máximo 150 KB por archivo.
