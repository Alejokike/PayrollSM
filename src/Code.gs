/** Puntos de entrada: la web app (doGet) y la única función que el frontend puede invocar (api). */

function doGet() {
  let user;
  try {
    user = Auth.current();
  } catch (e) {
    if (!(e instanceof AppError)) console.error(e);
    // Mensaje genérico: no revela si un correo está registrado o no.
    return page_('denied', { message: e instanceof AppError ? e.message : 'The application is not available right now.' });
  }
  if (user.accessRole !== 'admin') return page_('worker', { name: user.name });
  return page_('index', {});
}

function page_(file, vars) {
  const t = HtmlService.createTemplateFromFile(file);
  Object.keys(vars).forEach(function (k) { t[k] = vars[k]; });
  return t.evaluate()
    .setTitle('Payroll')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Incluye un archivo HTML parcial dentro de una plantilla: <?!= include('styles') ?> */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/**
 * Whitelist de operaciones. Cada ruta declara si exige administrador.
 * El frontend solo puede llamar a lo que aparece aquí.
 *
 * IMPORTANTE: se construye de forma perezosa. Apps Script ejecuta los archivos en orden alfabético y
 * este (Code.gs) va antes que Employees.gs, Fees.gs, etc.; si se referenciaran al cargar, daría
 * "ReferenceError: Employees is not defined".
 */
let ROUTES_CACHE = null;
function routes_() {
  if (ROUTES_CACHE) return ROUTES_CACHE;
  ROUTES_CACHE = {
    'me': { admin: false, run: function (p, u) { return { name: u.name, email: u.email, accessRole: u.accessRole }; } },

    'employees.list': { admin: true, run: Employees.list },
    'employees.get': { admin: true, run: Employees.get },
    'employees.create': { admin: true, run: Employees.create },
    'employees.update': { admin: true, run: Employees.update },
    'employees.setStatus': { admin: true, run: Employees.setStatus },
    'employees.options': { admin: true, run: Employees.options },

    'customers.list': { admin: true, run: Customers.list },
    'customers.get': { admin: true, run: Customers.get },
    'customers.create': { admin: true, run: Customers.create },
    'customers.update': { admin: true, run: Customers.update },
    'customers.setStatus': { admin: true, run: Customers.setStatus },

    'departments.list': { admin: true, run: Departments.list },
    'departments.get': { admin: true, run: Departments.get },
    'departments.create': { admin: true, run: Departments.create },
    'departments.update': { admin: true, run: Departments.update },
    'departments.setStatus': { admin: true, run: Departments.setStatus },
    'departments.options': { admin: true, run: Departments.options },
    'roles.create': { admin: true, run: Departments.createRole },
    'roles.update': { admin: true, run: Departments.updateRole },
    'roles.setStatus': { admin: true, run: Departments.setRoleStatus },

    // Catálogo de tarifas
    'fees.list': { admin: true, run: Fees.list },
    'fees.get': { admin: true, run: Fees.get },
    'fees.create': { admin: true, run: Fees.create },
    'fees.update': { admin: true, run: Fees.update },
    'fees.setStatus': { admin: true, run: Fees.setStatus },

    // Tarifas asignadas (con precio) a empleados y a roles
    'employeeFees.list': { admin: true, run: EmployeeFees.list },
    'employeeFees.options': { admin: true, run: EmployeeFees.options },
    'employeeFees.add': { admin: true, run: EmployeeFees.add },
    'employeeFees.setPrice': { admin: true, run: EmployeeFees.setPrice },
    'employeeFees.remove': { admin: true, run: EmployeeFees.remove },
    'employeeFees.importFromEmployee': { admin: true, run: EmployeeFees.importFromEmployee },
    'employeeFees.importFromRole': { admin: true, run: EmployeeFees.importFromRole },
    'roleFees.options': { admin: true, run: RoleFees.options },
    'roleFees.add': { admin: true, run: RoleFees.add },
    'roleFees.setPrice': { admin: true, run: RoleFees.setPrice },
    'roleFees.remove': { admin: true, run: RoleFees.remove },
  };
  return ROUTES_CACHE;
}

/** Devuelve siempre {ok:true,data} o {ok:false,error:{code,message}}. Nunca expone errores internos. */
function api(method, payload) {
  try {
    const user = Auth.current();
    const route = Object.prototype.hasOwnProperty.call(routes_(), method) ? routes_()[method] : null;
    if (!route) throw new AppError('NOT_FOUND', 'Unknown operation.');
    if (route.admin) Auth.requireAdmin(user);
    const p = payload && typeof payload === 'object' ? payload : {};
    return { ok: true, data: route.run(p, user) };
  } catch (e) {
    if (e instanceof AppError) return { ok: false, error: { code: e.code, message: e.message } };
    console.error(method, e && e.stack ? e.stack : e);
    return { ok: false, error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } };
  }
}
