# Guía de arquitectura y desarrollo — Sistema de Registro de Horas y Gestión de Pagos ("Payroll")

> **Versión actualizada.** Esta guía conserva las decisiones originales y añade lo que se ha construido y decidido
> hasta ahora. Las secciones marcadas con **[Estado]** indican qué está hecho y qué falta.
> Para ajustes de estilo, ver [ESTILOS.md](ESTILOS.md).

## 1. Contexto y objetivo

Aplicación web administrativa para una empresa de marketing que trabaja con empleados y contratistas independientes.

El objetivo principal es centralizar el registro de horas trabajadas, las actividades realizadas, las tarifas de cada
trabajador y la información necesaria para preparar los pagos semanales y facilitar la facturación y la contabilidad.

Se estiman pocos usuarios al inicio y un máximo de 30 a 50 usuarios activos a futuro. Todos los trabajadores tienen
cuentas corporativas del mismo Google Workspace.

El desarrollo lo realiza un proveedor externo, pero la empresa es propietaria del sistema, de los datos y del despliegue
de producción. El administrador de la empresa recibe el código y publica con su propia cuenta corporativa.

**Decisiones de negocio acordadas durante el desarrollo**

- Zona horaria: `America/New_York`. Moneda: solo USD.
- Solo existe borrado lógico (soft delete); no se borra información.
- El portal del trabajador se diseñará después; por ahora el trabajador ve una página provisional.
- Las pantallas de Invoices, Work Orders, Reports y Home no están diseñadas y permanecen ocultas.
- Los detalles de los *imports* de tarifas se revisarán más adelante.

## 2. Decisión tecnológica

| Componente | Tecnología |
|---|---|
| Interfaz web | HTML, CSS y JavaScript propios (sin frameworks) |
| Backend | Google Apps Script (GAS), runtime V8 |
| Almacenamiento | Google Sheets |
| Autenticación | Google Workspace |
| Hosting | Google Apps Script Web App |
| Control de versiones | Git y GitHub |
| Despliegue | Manual inicialmente; `clasp` opcional |
| Iconos | Heroicons (outline, 24 px), generados con `npm run icons` |
| Pruebas | Node (`node --test`), backend en `vm` con Sheets simulado y UI en jsdom |
| Reportes | Google Sheets y exportaciones CSV/Excel (pendiente) |

### Justificación

El sistema tiene un volumen de datos reducido, pocos usuarios y operaciones administrativas sencillas (crear, consultar,
modificar y aprobar). Apps Script permite una interfaz personalizada, lógica de negocio y conexión directa con Sheets sin
administrar servidores ni APIs independientes. Unas 26.000 filas anuales (50 trabajadores × 10 actividades semanales) son
perfectamente manejables en una hoja bien estructurada.

No se utiliza Firebase, Angular ni infraestructura de backend independiente en la primera versión. Podrán
reconsiderarse si las necesidades futuras lo justifican. **El repositorio original en Angular/Firebase fue eliminado.**

Prioridad: minimizar la complejidad, facilitar el mantenimiento, garantizar la seguridad y reducir costos.

## 3. Arquitectura general

- **Frontend:** HTML/CSS/JS servidos con `HtmlService`. Se organiza en *partials* (`include()`), cada uno con su
  `<script>` o `<style>`.
- **Backend:** funciones de Apps Script que validan la identidad, aplican permisos y reglas de negocio y leen/escriben datos.
- **Almacenamiento:** un archivo de Google Sheets con una hoja por tabla.

La comunicación usa `google.script.run`, pero **con un único punto de entrada**: la función `api(method, payload)`.
Es la única que el navegador puede invocar; resuelve `method` en una tabla de rutas (`ROUTES`) y responde siempre
`{ ok: true, data }` o `{ ok: false, error: { code, message } }`.

- Cada ruta declara si requiere rol administrador (`admin`).
- Los errores esperados usan `AppError` con mensajes seguros; los inesperados se registran en el servidor y se
  devuelven con un mensaje genérico.
- Los trabajadores nunca interactúan con las hojas de cálculo: toda operación pasa por el backend.

### Estructura del repositorio

```
src/                 Código que se sube a Apps Script
  appsscript.json    Manifiesto (V8, zona horaria, acceso web app)
  Code.gs            doGet, include(), ROUTES, api()
  Config.gs          SCHEMA de hojas, prefijos de id y código
  Errors.gs          AppError y validaciones
  Db.gs              Acceso a Sheets (all/find/insert/update/tx, ids, códigos, bloqueo)
  Audit.gs, Auth.gs, Setup.gs
  Employees.gs, Departments.gs, Customers.gs, Fees.gs
  index.html         Shell de la app + includes
  denied.html, worker.html
  styles.html        CSS propio (variables/tokens)
  icons.html         Heroicons generados
  assets.html        Logos incrustados (generado)
  js_*.html          Lógica de pantallas y utilidades del frontend
design/              Tokens de diseño (Tokens Studio + tokens.json)
assets/              Logos y recursos de marca
docs/                Esta guía, ESTILOS.md y las imágenes de diseño (docs/disenos)
tests/               Pruebas de backend y de interfaz
tools/               preview, embed-assets, build-icons, build-tokens
```

## 4. Funcionalidades

### Panel administrativo — **[Estado: en construcción]**

Hecho y con pruebas:

- **Work Force › Employees:** listado con búsqueda y filtro por departamento, panel de detalle, crear/editar, inactivar,
  tarifas asignadas (ver sección 5).
- **Work Force › Departments:** departamentos y roles (acordeón), tarifas por rol.
- **Work Force › Fees:** catálogo de tarifas (ver sección 5).
- **Customers:** vista de tabla o tarjetas ("Change view"), crear/editar, detalle e inactivar.

Pendiente: Invoices, Work Orders, Reports, registro de actividades, períodos, aprobaciones, pagos y exportaciones.

### Portal del trabajador — **[Estado: pendiente]**

Hoy el trabajador autenticado ve una página provisional (`worker.html`). El diseño del portal propio se hará más adelante.
Las funcionalidades previstas siguen siendo las de la guía original: registrar actividades durante la semana (fecha,
proyecto, descripción y horas), consultar el historial, editar/eliminar mientras sea permitido, enviar la semana a
revisión y ver el estado de aprobación.

El sistema facilitará la preparación del payroll de contratistas, pero no realizará transferencias bancarias, cálculo
de impuestos ni contabilidad formal.

## 5. Modelo de datos

Definido en `src/Config.gs` (constante `SCHEMA`). El orden de columnas es el de Sheets.

### Implementado

| Hoja | Columnas (además de las de auditoría) |
|---|---|
| Employees | id, code, name, address, phone_country, phone, email, department_id, role_id, payment_methods, access_role, status |
| Departments | id, name, status |
| Roles | id, department_id, name, status |
| Customers | id, code, name, address, phone_country, phone, notes, status |
| Fees (catálogo, sin precio) | id, code, name, description, type, status |
| EmployeeFees | id, employee_id, fee_id, price, date, deleted_at |
| RoleFees | id, role_id, fee_id, price, date, deleted_at |
| Audit | id, at, user_email, action, entity, entity_id, changes |

Todas las hojas, salvo Audit, incluyen `created_at`, `created_by`, `updated_at`, `updated_by`.

Reglas:

- Cada registro tiene un `id` único (prefijo + UUID corto, por ejemplo `emp_…`). Nunca se usa el número de fila como identificador.
- Códigos legibles autogenerados: `E-001` (empleados), `C-001` (clientes), `F-001` (tarifas).
- Las fechas son texto ISO `yyyy-MM-dd`; las hojas se formatean como texto plano. Solo `price` es numérico.
- Borrado lógico: `status` (active/inactive) y `deleted_at` en las asignaciones.
- Las escrituras se hacen dentro de `LockService` (bloqueo de script).

### Modelo de tarifas

- Las tarifas **se crean únicamente en Work Force › Fees** como un **catálogo de conceptos sin precio**:
  nombre, tipo (`fixed` o `hourly`, por defecto fixed), descripción. El código y la fecha se generan solos.
- En Employees y Departments (roles) solo se **asignan** tarifas del catálogo. **El precio se fija al asignar**
  (por empleado o por rol).
- El precio se edita **en la propia fila** de la tabla; al modificarlo se actualiza la fecha. No existe botón de duplicar.
- El icono de papelera **quita la tarifa del empleado o rol**, no del catálogo.
- Las tablas de tarifas asignadas **no tienen columna de estado**. Si una tarifa se inactiva en el catálogo, **se oculta**
  en Employees y Departments (no se elimina); al reactivarla vuelve a aparecer. No se puede cambiar el tipo de una tarifa ya asignada.
- **Import Fees** (desde empleado o desde rol): copia las tarifas asignadas con su precio; la fecha es el día de la importación.
- Los cambios de precio nunca deben alterar facturas o pagos pasados (ver más abajo).

### Pendiente (según la guía original)

| Tabla | Información |
|---|---|
| Proyectos | Identificador, cliente, nombre y estado |
| Actividades | Identificador, trabajador, fecha, proyecto, descripción y horas |
| Períodos | Semana, trabajador, estado, fecha de envío y aprobación |
| Pagos | Trabajador, período, horas aprobadas, importe y estado |

Cuando se apruebe un período se conservará la tarifa aplicada y el importe calculado, para que cambios posteriores no
alteren resultados históricos. Se distinguirá entre horas registradas, aprobadas y pagadas. Los registros aprobados o
incluidos en un cierre estarán protegidos; toda corrección posterior requerirá un procedimiento controlado y trazable.

## 6. Autenticación y seguridad

Configuración (`appsscript.json`): *Web app*, **Execute as: Me** (`USER_DEPLOYING`), **acceso: dominio** (`DOMAIN`),
con los permisos mínimos (Sheets y correo del usuario).

- **No hay pantalla de login:** Google autentica. La identidad se toma solo de `Session.getActiveUser().getEmail()`;
  nunca de un correo enviado por el frontend. Si no hay identidad verificable, se bloquea el acceso.
- El correo debe corresponder a un **empleado activo** en la hoja Employees. Si no, se muestra una página de acceso
  denegado genérica (`denied.html`).
- **Roles:** `admin` y `worker`. El administrador accede a la app completa; el trabajador ve la página provisional.
- Cada ruta del backend verifica el rol en el servidor. Ocultar botones no es suficiente.
- Todas las entradas se validan en el servidor (`Validate`: texto, correo, teléfono, fechas, precio, paginación).
- En el frontend, el contenido de usuario **nunca se interpreta como HTML**: la plantilla `html\`\`` escapa automáticamente.
- `setup()` es idempotente: crea las hojas y el **primer administrador** (la cuenta que ejecuta el script).
- Las operaciones relevantes quedan en la hoja **Audit**.
- Respaldos periódicos, acceso restringido a los archivos productivos y permisos mínimos.

> **Prueba técnica obligatoria (Fase 1, pendiente de validar en producción):** confirmar con 1 administrador y 2
> trabajadores que `Session.getActiveUser()` devuelve el correo en el Workspace real. Es condición previa para la
> puesta en producción. Si no funciona, se evaluará un mecanismo alternativo antes de seguir.

## 7. Organización del desarrollo y propiedad del sistema

- **Desarrollador externo:** cuenta Google propia, proyecto de Apps Script de pruebas y hoja con datos ficticios.
  Código en Git; sin datos confidenciales ni credenciales en el repositorio.
- **Empresa:** el administrador crea el proyecto *standalone* de Apps Script y el archivo de Sheets productivo en su
  Workspace; el ID de la hoja se guarda en las propiedades del proyecto. Conserva el control de archivos, autorizaciones
  y despliegues. Conviene una cuenta corporativa dedicada para evitar depender de una cuenta personal.

## 8. Interfaz y diseño

- **Diseños:** imágenes en `docs/disenos/` (Employees, Departments, Fees, Customers y sus detalles/edición, Import Fees).
- **CSS propio con tokens de Tailwind.** No se usan clases utilitarias de Tailwind; se usan clases semánticas y
  variables CSS. Todo está en `src/styles.html`.
- **Design tokens:** `design/tokens.json` apunta con referencias (`{color.slate.300}`) a la exportación de Tokens Studio
  (`design/TailwindCSS/Default.json`, paleta Tailwind v4). `npm run tokens` regenera el bloque `:root` de
  `styles.html`. Los colores de marca (`brand`, `accent`) se definen a mano. Ver [ESTILOS.md](ESTILOS.md).
- **Navegación:** barra superior por defecto. El botón circular blanco abre un **panel lateral superpuesto** (con fondo
  oscuro, se cierra con Esc o clic fuera) que no desplaza el contenido. "Work Force" es un desplegable
  (Employees, Departments, Fees); sus opciones son ligeramente más pequeñas que las principales. No existe botón de
  cerrar sesión (Google gestiona la sesión).
- **Componentes propios:** select personalizado (con **buscador** automático si tiene más de 8 opciones, p. ej. el
  selector de tarifas), combobox de prefijo telefónico con lista completa de países, modales accesibles (foco atrapado,
  Esc), avisos (toasts), menús de tres puntos que no se recortan dentro de las tablas, paginación, y "Change view"
  (tabla/tarjetas) en Customers y Fees.
- **Estilo:** radio de 2 px en inputs, botones, chips y modales; filtros (búsqueda + departamento) en una sola línea;
  placeholders genéricos ("Insert a name", "Enter address"); los selects conservan siempre un valor por defecto.
- **Iconos:** Heroicons. **Logos:** archivos en `assets/` incrustados con `npm run assets` (Apps Script no sirve
  archivos estáticos).
- **Accesibilidad:** roles ARIA en combobox/listbox/diálogos, navegación por teclado, etiquetas asociadas.

## 9. Desarrollo local y pruebas

| Comando | Qué hace |
|---|---|
| `npm run preview` | Vista previa en `http://localhost:5173` con el **backend real y un Sheets simulado en memoria**, con datos de demostración. Recarga el navegador para ver cambios. También `/denied` y `/worker`. No requiere desplegar. |
| `npm test` | Pruebas de backend (permisos, validaciones, tarifas, auditoría) y de interfaz (jsdom conectado al backend real). |
| `npm run icons` | Regenera `src/icons.html` desde Heroicons. |
| `npm run assets` | Incrusta los logos de `assets/` en `src/assets.html`. |
| `npm run tokens` | Regenera las variables CSS desde `design/tokens.json`. |

`npm audit` reporta 2 vulnerabilidades altas en `jsdom → parse5`; afectan solo a las pruebas (dependencia de desarrollo).

## 10. Despliegue y mantenimiento

Se publica como Web App (`https://script.google.com/macros/s/ID/exec`). Dos modalidades: **desarrollo** (`/dev`, último
código, solo editores) y **producción** (`/exec`, versión estable). Las actualizaciones se publican editando el
despliegue existente (*Deploy → Manage deployments*) con una nueva versión, de modo que la URL no cambie.

Procedimiento: el desarrollador prueba una versión estable → entrega el código (GitHub o paquete) → el administrador lo
incorpora al proyecto productivo → configura propiedades → autoriza permisos → publica versión → actualiza el
despliegue → pruebas básicas de funcionamiento y seguridad. Los pasos de instalación están en el [README](../README.md).
No se requiere CI/CD inicialmente; `clasp` y GitHub Actions son opcionales.

## 11. Configuración de Google Cloud

Se usa el proyecto predeterminado que Apps Script crea automáticamente. No se configura un proyecto estándar de Google
Cloud salvo necesidad específica. Se solicitan solo los permisos necesarios y se revisan las pantallas de consentimiento
antes de modificar la configuración OAuth.

## 12. Rendimiento y límites

Límite habitual de 6 minutos por ejecución y cuotas por servicio. Prácticas: leer/escribir en bloques, filtrar y
**paginar desde el backend** (tamaño máximo de página 100), no cargar el historial completo, reducir llamadas entre
frontend y backend, usar bloqueos en operaciones concurrentes, archivar datos históricos si hace falta y supervisar
errores y cuotas. El número de usuarios por sí solo no justifica cambiar de base de datos.

## 13. Desarrollo por fases

| Fase | Contenido | Estado |
|---|---|---|
| 1 — Validación técnica | Proyecto de pruebas, autenticación con Workspace, acceso privado a Sheets, despliegue | **Pendiente de validar en el Workspace real** (el código y el modelo de acceso ya existen) |
| 2 — Registro de actividades | Estructura de datos, portal del trabajador, navegación entre semanas, validaciones | Pendiente (portal por diseñar) |
| 3 — Administración y aprobaciones | Panel administrativo, trabajadores y tarifas, aprobación de períodos, protección de aprobados, auditoría | **Parcial:** empleados, departamentos/roles, clientes, catálogo y asignación de tarifas, auditoría y roles. Faltan períodos y aprobaciones |
| 4 — Cálculos y reportes | Importes, consolidado de pagos, reportes, exportaciones, estados de pago | Pendiente |
| 5 — Entrega productiva | Documentación, repositorio, configuración en el Workspace de la empresa, despliegue, validación completa | Pendiente |

## 14. Alcance y criterios de éxito

La primera versión se centra en facilitar el trabajo semanal de los contratistas y la preparación administrativa de sus
pagos. No incluye: pagos bancarios, nómina fiscal o impuestos automáticos, integraciones contables complejas,
aplicaciones móviles nativas ni infraestructura de servidores propia.

El MVP cumple su objetivo cuando los trabajadores registran sus actividades con seguridad durante la semana y el
administrador puede revisar, aprobar, calcular y exportar los importes sin procesos manuales dispersos.

## 15. Conclusión

La arquitectura es **Google Apps Script + Google Sheets + Google Workspace**: un sistema administrativo pequeño, con
interfaz personalizada, almacenamiento centralizado, identificación de usuarios corporativos y automatización de la
revisión y el cálculo de pagos, con pocos componentes y dependencias que mantener.

La decisión más importante antes de salir a producción es validar la autenticación y autorización dentro del Workspace
de la empresa (Fase 1).

**Principio rector:** construir la solución más sencilla que cubra correctamente las necesidades actuales, dejando
abierta la posibilidad de evolucionar cuando existan requisitos reales que lo justifiquen.

## 16. Concurrencia, costos operativos y viabilidad a largo plazo

### Condiciones de carrera

Ya resuelto:

- **Escrituras simultáneas en el servidor:** toda escritura va dentro de `Db.tx`, que toma el bloqueo del script
  (`LockService`, espera hasta 15 s), vuelve a leer los datos, valida duplicados (nombre de tarifa, correo,
  departamento, rol) y asigna el siguiente código dentro del mismo bloqueo. Dos personas no pueden generar el mismo
  `F-001` ni duplicar un nombre.
- **Respuestas tardías en el navegador:** las pantallas comprueban que su contenedor siga en la página antes de
  dibujar, de modo que cambiar de pantalla rápido no produce errores.

Abierto:

- **Pérdida de actualizaciones:** si dos administradores editan el mismo registro, gana el último que guarda. Solución
  prevista: enviar la fecha de última actualización (`updated_at`) al editar y rechazar el guardado si cambió
  (concurrencia optimista). Conviene implementarlo antes de aprobar períodos o pagos.
- **Cola de escrituras:** el bloqueo es único para todo el script. Con 30 a 50 usuarios es suficiente; si una espera
  supera los 15 s, el usuario recibe un error y reintenta.
- **Ediciones manuales en el Sheet:** ningún mecanismo de la app las impide (ver "Endurecimiento ante borrado físico").

### Costos operativos

- **Infraestructura:** Apps Script y Sheets no tienen cargo por uso; vienen con la cuenta de Google. No hay servidor ni
  base de datos que pagar. Si el cliente ya usa Google Workspace (como se prevé), el costo marginal del sistema es
  prácticamente cero. Verificar siempre los precios y cuotas vigentes de Google.
- **Cuentas:** se recomienda una cuenta administradora o de servicio dedicada para no depender de una persona.
- **Costo real: trabajo humano.** Corrección de errores y ajustes, cambios por modificaciones de la plataforma de
  Google, soporte y alta de usuarios, respaldos y revisión de cuotas, y funciones nuevas. Se sugiere acordar un cargo
  de soporte mensual con horas incluidas y cobrar las funcionalidades nuevas por proyecto.

### Viabilidad a largo plazo

- **Volumen:** ~26.000 filas al año con 50 usuarios cabe de sobra (un Sheet admite 10 millones de celdas).
- **Lo primero que se degrada:** cada consulta lee la hoja completa; con decenas de miles de filas por tabla se notará
  la lentitud. Mitigación: archivar por año en otra hoja y paginar.
- **Límites a vigilar:** 6 minutos por ejecución, cuotas diarias (correos, ejecuciones programadas) y cambios de
  comportamiento de la plataforma (por ejemplo, `Session.getActiveUser`).
- **Señales para migrar a una base de datos real:** más de ~100.000 registros por tabla, reportes con cruces complejos,
  muchos usuarios escribiendo a la vez, o necesidad de una API para terceros. La migración sería acotada: todo el
  acceso a datos está en `Db.gs` y la interfaz no cambia.
- **Riesgo operativo:** que la cuenta dueña del proyecto desaparezca; mitigarlo con una cuenta corporativa dedicada.

Para entender el funcionamiento del código en Apps Script, ver [COMO-FUNCIONA.md](COMO-FUNCIONA.md).

## Pendientes conocidos

- Definir los detalles de los *imports* de tarifas.
- Diseñar el portal del trabajador.
- Diseñar Invoices, Work Orders, Reports (y Home, si se necesita).
- Decidir dónde se usan los assets `logoMin` y `footer`.
- Validar `Session.getActiveUser()` con 1 administrador y 2 trabajadores en el Workspace real.
- Opcional: actualizar `jsdom` para eliminar los avisos de `npm audit`.

### Endurecimiento ante borrado físico de datos (diferido)

Decisión actual: **solo el administrador tiene acceso al archivo de Sheets** (no se comparte con trabajadores; la app
corre como "Yo"). Con eso se acepta el riesgo por ahora. Puntos anotados para más adelante:

- **Códigos reutilizables:** `nextCode` calcula el máximo existente + 1. Si se borra el último registro, su código
  (p. ej. `F-024`) se vuelve a asignar. Antes de tener facturas o pagos que referencien códigos, guardar un contador
  en las propiedades del script.
- **Hoja o pestaña faltante:** hoy produce un error genérico; debería indicar qué hoja falta y sugerir ejecutar `setup()`.
- **Respaldo automático:** trigger diario que copie el archivo de Sheets (y conserve las últimas N copias).
- **Auditoría:** si se borran filas de la hoja Audit se pierde el rastro; valorar copiarla a otro archivo o protegerla.
- **Referencias huérfanas:** comprobar cómo se comportan las asignaciones si se borra físicamente una tarifa del
  catálogo, un rol o un empleado.
- **Recuperación:** si se vacía Employees, nadie puede entrar; `setup()` vuelve a crear al administrador (la cuenta que
  lo ejecuta). Si se pierden datos, usar *Archivo → Historial de versiones* de Sheets.
- **Mejoras opcionales:** hojas protegidas, validación al iniciar de que los encabezados coinciden con `SCHEMA`.
