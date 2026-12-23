# Payroll — registro de horas y pagos (Apps Script + Google Sheets)

Web app de Google Apps Script. Backend en `src/*.gs`, interfaz en `src/*.html`, datos en un Google Sheet privado.
Diseños de referencia en `docs/disenos/`.

## Estructura

| Ruta | Contenido |
|---|---|
| `src/Code.gs` | `doGet`, whitelist de rutas (`ROUTES`) y `api()`, la única función que llama el frontend |
| `src/Auth.gs` | Identidad (`Session`) y autorización por rol. Sin identidad verificable → bloqueo |
| `src/Db.gs` | Sheets como tablas, lecturas por bloque, IDs únicos, `LockService` |
| `src/Employees.gs`, `Departments.gs`, `Fees.gs` | Lógica de negocio y validaciones |
| `src/Audit.gs` | Registro de operaciones administrativas |
| `src/Setup.gs` | `setup()`: crea las hojas y el primer administrador |
| `src/index.html`, `js_*.html`, `styles.html` | Interfaz (HTML/CSS/JS sin dependencias; tokens de Tailwind como variables CSS) |
| `tests/` | Pruebas Node: backend con Sheets simulado y UI con jsdom |

## Pruebas locales

```
npm install
npm test
```

## Instalación (la hace el administrador, en su Workspace)

1. Crear una hoja de cálculo vacía, **sin compartirla**. Copiar su ID (la parte larga de la URL).
2. En script.google.com crear un proyecto **standalone** y copiar el contenido de `src/` (cada `.gs` y `.html`, y `appsscript.json` desde *Configuración del proyecto → Mostrar `appsscript.json`*). Con `clasp` es opcional: `clasp create --type standalone --rootDir src`.
3. *Configuración del proyecto → Propiedades del script*: agregar `SPREADSHEET_ID` con el ID del paso 1.
4. En el editor, ejecutar `setup()` y autorizar los permisos. Crea las hojas y registra a quien ejecuta como primer administrador.
5. *Implementar → Nueva implementación → Aplicación web*: ejecutar como **Yo**, acceso **Cualquier usuario de <dominio>**.
6. Abrir la URL `/exec` con la cuenta administradora. Probar con una segunda cuenta registrada como trabajador y con una no registrada (debe ver "Access denied").
7. Actualizaciones: *Implementar → Administrar implementaciones → editar → Nueva versión* (la URL no cambia).

## Antes de dar por buena la arquitectura

`Session.getActiveUser().getEmail()` debe devolver el correo de cada usuario del dominio con esta configuración de despliegue. Verificarlo en producción con 1 admin y 2 trabajadores (Fase 1 de la guía). Si devuelve vacío, la app bloquea el acceso.
