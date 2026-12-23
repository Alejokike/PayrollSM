# Guía rápida de estilos

Todo el estilo vive en [src/styles.html](../src/styles.html): CSS normal, sin compilación ni framework.

## Probar un cambio

1. Deja corriendo `npm run preview` y abre http://localhost:5173
2. Edita `src/styles.html` y guarda.
3. Recarga el navegador (F5). No hace falta reiniciar el servidor.
4. Ejecuta `npm test` para comprobar que no se rompió nada estructural.

Para ver qué clase tiene un elemento: clic derecho > Inspeccionar. Ahí puedes probar valores en vivo y,
cuando te guste el resultado, copiarlo a `styles.html`.

## Dónde tocar cada cosa

| Quiero cambiar…                              | Dónde                                                        |
|----------------------------------------------|--------------------------------------------------------------|
| Colores, espaciados, radios                  | `design/tokens.json` y luego `npm run tokens` (ver abajo)    |
| Navbar (tamaños, colores)                    | `.topbar`, `.nav-link`, `.nav-child` (opciones del desplegable) |
| Tablas, modales, filtros, tarjetas           | Busca con Ctrl+F: `.grid`, `.dialog`, `.filters`, `.cus-card` |
| Textos, orden de elementos, comportamiento   | Archivos `src/js_*.html` (pásamelo a mí)                     |

Consejos: prefiere cambiar un valor existente antes de añadir reglas nuevas, y usa las variables (`var(--brand)`)
en lugar de colores sueltos.

## Design tokens (importar cambios)

Los tokens (colores, espaciados, radios) están en [design/tokens.json](../design/tokens.json).
El bloque `:root` de `src/styles.html` se genera desde ese archivo:

```
npm run tokens
```

- Edita (o reemplaza) `design/tokens.json` y ejecuta el comando; reescribe solo lo que hay entre
  `tokens:start` y `tokens:end` en `styles.html`. No edites ese bloque a mano: se sobrescribe.
- Cada token se convierte en una variable CSS: `"brand": "#024B71"` → `--brand`.
- Formatos aceptados (se pueden mezclar):
  - Plano: `{ "brand": "#024B71", "sp-1": ".25rem" }`
  - Anidado, estilo Tailwind: `{ "slate": { "100": "#F1F5F9" } }` → `--slate-100`
  - Con valor, estilo Tokens Studio / W3C: `{ "brand": { "value": "#024B71" } }` o `{ "$value": ... }`
- Si exportas tokens desde Figma (plugin Tokens Studio) o desde un `tailwind.config`, conviértelos a JSON con
  uno de esos formatos y guárdalos como `design/tokens.json`.
- Si un token nuevo debe usarse en algún sitio, haz referencia a él en el CSS con `var(--nombre)`.

## Desplegar

El CSS se publica igual que el resto del código (`clasp push`). Los pasos están en el [README](../README.md).
