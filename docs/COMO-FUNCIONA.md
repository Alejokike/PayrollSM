# Cómo funciona el código en Google Apps Script

Guía de aprendizaje para entender este proyecto. Todos los ejemplos son del código real.
Para decisiones de arquitectura ver [GUIA-ARQUITECTURA.md](GUIA-ARQUITECTURA.md); para estilos, [ESTILOS.md](ESTILOS.md).

## 1. La idea en una frase

Apps Script es un servidor de Google donde corre tu código JavaScript (archivos `.gs`) y que a la vez sirve páginas
HTML (archivos `.html`) a un navegador. **No hay un servidor tuyo**: Google ejecuta el código cuando alguien abre el
enlace o cuando el navegador le pide algo.

## 2. Dos mundos que no comparten nada

| | Servidor | Navegador |
|---|---|---|
| Archivos | `src/*.gs` | `src/*.html` (`index.html`, `js_*.html`, `styles.html`) |
| Dónde corre | En Google | En el equipo de la persona |
| Puede leer el Sheet | **Sí** (`SpreadsheetApp`) | **No, nunca** |
| Sabe quién es el usuario | **Sí** (`Session`) | No |
| Variables compartidas | No | No |

Lo único que los conecta es una llamada: `google.script.run`. Por eso toda la seguridad vive en el servidor:
el navegador solo *pide*, el servidor *decide*.

## 3. El recorrido de una acción (ejemplo: crear un departamento)

```
Navegador                              Servidor (Apps Script)
─────────                              ──────────────────────
1. clic en "Create"
2. api('departments.create', {name})
        │  google.script.run  ─────────►  3. api(method, payload)          [Code.gs]
        │                                 4. Auth.current()  → ¿quién eres? [Auth.gs]
        │                                 5. routes_()[method] → ¿permitido? ¿admin?
        │                                 6. Departments.create(p, user)    [Departments.gs]
        │                                 7. Db.tx(...) → bloqueo + escribir en la hoja [Db.gs]
8. recibe {ok:true, data}  ◄───────────  respuesta
9. actualiza la pantalla
```

### Paso 2 — el navegador ([src/js_core.html](../src/js_core.html))

```js
function api(method, payload) {
  return new Promise((resolve, reject) => {
    google.script.run
      .withSuccessHandler((r) => (r && r.ok ? resolve(r.data) : reject(r.error)))
      .withFailureHandler((err) => { /* error de Google: red, permisos, etc. */ })
      .api(method, payload || {});
  });
}
```

`google.script.run.api(...)` llama a la función `api` del servidor. Es **asíncrona**: no devuelve el resultado, lo entrega
a `withSuccessHandler`. Nosotros la envolvemos en una `Promise` para poder usar `await api(...)`.

### Pasos 3 a 6 — el servidor ([src/Code.gs](../src/Code.gs))

```js
function api(method, payload) {
  try {
    const user = Auth.current();                       // identidad: viene de Google, nunca del navegador
    const route = routes_()[method];                   // solo existe lo que está en la lista blanca
    if (!route) throw new AppError('NOT_FOUND', 'Unknown operation.');
    if (route.admin) Auth.requireAdmin(user);          // permisos
    return { ok: true, data: route.run(payload, user) };
  } catch (e) {
    if (e instanceof AppError) return { ok: false, error: { code: e.code, message: e.message } };
    console.error(e);                                  // el detalle queda en los registros del servidor
    return { ok: false, error: { code: 'INTERNAL', message: 'Something went wrong.' } };
  }
}
```

Ideas clave:
- **Un solo punto de entrada.** El navegador solo puede llamar a `api`. Las demás funciones del servidor no son accesibles.
- **Lista blanca de rutas.** `routes_()` enumera lo permitido y si exige administrador.
- **Respuesta uniforme:** siempre `{ok: true, data}` o `{ok: false, error}`. Los errores internos no se exponen.

### Paso 4 — identidad ([src/Auth.gs](../src/Auth.gs))

```js
const email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
if (!email) throw new AppError('UNAUTHENTICATED', 'Your identity could not be verified.');
const emp = Db.all('Employees').find((e) => e.email === email);
if (!emp || emp.status !== 'active') throw new AppError('FORBIDDEN', ...);
```

`Session.getActiveUser().getEmail()` es la identidad. Si llega vacío (por ejemplo, usuarios de otro dominio cuando la app
corre "como el dueño"), se bloquea. Después se comprueba que el correo esté **registrado y activo** en la hoja Employees.

### Paso 7 — escribir con bloqueo ([src/Db.gs](../src/Db.gs))

```js
function tx(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);        // espera hasta 15 s para ser el único que escribe
  try { cache = {}; return fn(); }
  finally { lock.releaseLock(); }
}
```

Si dos personas guardan a la vez, **una espera a la otra**. Dentro del bloqueo se vuelve a leer todo, se validan los
duplicados y se escribe. Así los códigos (`F-001`, `F-002`…) no se repiten.

## 4. El Sheet como base de datos

- Cada hoja es una tabla; la fila 1 son los encabezados. La estructura está en `SCHEMA` ([src/Config.gs](../src/Config.gs)).
- Las filas se identifican por `id` (ej. `emp_a1b2c3…`), **no por número de fila**.
- `Db.all(tabla)` lee la hoja completa **una vez por ejecución** (queda en `cache`) y devuelve objetos.
- Escribir: `Db.insert` y `Db.update`. Siempre con `actor` (el correo) para la auditoría.
- `setup()` ([src/Setup.gs](../src/Setup.gs)) crea las hojas y el primer administrador. Se puede repetir sin perder datos.
- La hoja a usar sale de la propiedad del script `SPREADSHEET_ID`
  (Configuración del proyecto → Propiedades del script).

## 5. Cómo se arma la página

`doGet()` es lo primero que se ejecuta cuando alguien abre el enlace. Comprueba la identidad y devuelve una página:
`index` (administrador), `worker` o `denied`.

`index.html` incluye el resto con `<?!= include('styles') ?>`: cada `js_*.html` es un `<script>` que se pega dentro de
la página. En el navegador, el código se organiza así:

- **`html\`...\``**: una plantilla que **escapa automáticamente** lo que viene de la base de datos. Evita que un nombre
  como `<img onerror=…>` se ejecute como código.
- **Eventos delegados:** los botones llevan `data-action="..."` y un solo escuchador busca la acción en `Actions`.
- **Rutas:** la parte de la URL después de `#` (`#/fees`) decide qué pantalla se dibuja (`Pages[ruta].mount`).
- **Pantallas:** cada `js_*.html` define su estado y sus funciones de dibujo (`js_fees.html`, `js_employees.html`, …).

## 6. Versiones y despliegues

| | `/dev` | `/exec` |
|---|---|---|
| Qué ejecuta | **Lo último guardado** en el proyecto | Una **versión congelada** |
| Quién puede abrirla | Solo editores del proyecto | Según "Usuarios con acceso" |
| ¿Cambia al subir código? | Sí, de inmediato | No, hasta crear una nueva versión |

- **Subir código:** `npx clasp push` copia `src/` al proyecto de Apps Script.
- **Publicar:** Implementar → Administrar implementaciones → lápiz → **Nueva versión** → Implementar. El enlace no cambia.
  "Nueva implementación" crea **otro enlace distinto**.
- **Ejecutar como:** *Yo* usa los permisos del dueño (la hoja puede quedar privada; Google solo entrega el correo de los
  visitantes de tu mismo dominio). *Usuario que accede* usa los permisos de cada persona (Google entrega su correo, pero
  necesita acceso al Sheet).
- El archivo [src/appsscript.json](../src/appsscript.json) guarda esa configuración y los permisos que la app pide.

## 7. Cosas de Apps Script que ya nos pasaron

| Síntoma | Causa | Solución |
|---|---|---|
| `ReferenceError: Employees is not defined` | Los archivos se cargan en orden alfabético y `Code.gs` usaba `Employees` al cargarse | Construir la lista de rutas de forma perezosa (`routes_()`) |
| Página en blanco al pulsar el menú | `<base target="_top">` hacía que los enlaces `#/…` navegaran la ventana superior fuera del iframe | Quitar el `base` e interceptar los clics |
| El editor "revirtió" el código | Una pestaña vieja del editor sobrescribió lo subido con `clasp` | Recargar el editor (Ctrl+F5) antes de implementar |
| `/exec` seguía con el error | `/exec` es una versión congelada | Crear una **Nueva versión** |
| "Your identity could not be verified" | El correo del visitante llegó vacío (otro dominio, "Ejecutar como: Yo") | Ejecutar como el usuario que accede, o usar un Workspace común |
| "Cannot set properties of null" al navegar rápido | La respuesta de una pantalla llegaba cuando ya se había cambiado de pantalla | Comprobar que el contenedor existe antes de dibujar |
| Mensaje de Google Drive "No se pudo abrir el archivo" | Cuenta sin acceso, o cookies de terceros bloqueadas (Edge) | Revisar la cuenta y las cookies |

## 8. Cómo depurar

1. **Ejecuciones** (reloj en el editor): lista cada llamada con su estado. Haz clic en una fila roja para ver el error.
2. **Consola del navegador** (F12 → Console): errores de la parte del navegador. La app corre dentro de un iframe; si
   no ves nada, cambia el selector `top` por `userCodeAppPanel`.
3. **`console.error(...)`** en el servidor escribe en Ejecuciones. No uses `alert`.
4. **Local:** `npm run preview` ejecuta el mismo código con un Sheet simulado; `npm test` corre las pruebas.
   Lo que **no** reproduce: permisos de Google, `Session`, el iframe y los tiempos reales.

## 9. Flujo de trabajo para un cambio

1. Edita en `src/` (servidor y/o navegador).
2. Prueba en local: `npm run preview` y `npm test`.
3. `npx clasp push`.
4. Prueba en `/dev` (cierra o recarga antes cualquier pestaña vieja del editor).
5. Publica: Nueva versión de la implementación existente.

## 10. Glosario

- **GAS:** Google Apps Script.
- **Web app:** una app publicada con `doGet`; tiene una URL `/dev` y otra `/exec`.
- **Script asociado (container-bound):** proyecto creado desde un Sheet. **Independiente (standalone):** proyecto suelto.
  Para producción conviene el independiente.
- **Propiedades del script:** pares clave-valor guardados en el proyecto (aquí, `SPREADSHEET_ID`).
- **`clasp`:** herramienta de línea de comandos para subir/bajar el código del proyecto.
- **LockService:** bloqueo para que no escriban dos personas a la vez.
- **Cuota:** límite diario de Google (tiempo de ejecución, correos, etc.).
