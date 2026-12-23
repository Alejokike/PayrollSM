const test = require('node:test');
const assert = require('node:assert/strict');
const { createEnv } = require('./harness');

function boot(email) {
  const env = createEnv();
  env.setup();
  env.state.activeEmail = email === undefined ? 'admin@corp.com' : email;
  return env;
}

const call = (env, m, p) => env.api(m, p);
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r)); return JSON.parse(JSON.stringify(r.data)); };
const fail = (r, code) => { assert.equal(r.ok, false); assert.equal(r.error.code, code, JSON.stringify(r)); };

function seedOrg(env) {
  const dep = ok(call(env, 'departments.create', { name: 'Social Media' })).id;
  const role = ok(call(env, 'roles.create', { departmentId: dep, name: 'Community Manager' })).id;
  return { dep, role };
}

const empPayload = (o) => Object.assign({
  name: 'Selena Quintanilla', address: 'Av. Country Road', phoneCountry: '+1', phone: '586955422',
  email: 'selena@corp.com', paymentMethods: 'Zelle: selena@corp.com', accessRole: 'worker',
}, o);

test('setup crea hojas, primer admin, y es idempotente', () => {
  const env = createEnv();
  env.setup();
  env.setup();
  assert.deepEqual(Object.keys(env.sheets).sort(), Object.keys(env.SCHEMA).sort());
  env.state.activeEmail = 'admin@corp.com';
  assert.equal(ok(call(env, 'employees.list', {})).items.length, 1);
});

test('sin identidad se bloquea todo', () => {
  const env = boot('');
  fail(call(env, 'employees.list', {}), 'UNAUTHENTICATED');
  fail(call(env, 'me', {}), 'UNAUTHENTICATED');
});

test('usuario no registrado o inactivo es rechazado', () => {
  const env = boot();
  ok(call(env, 'employees.create', empPayload({})));
  env.state.activeEmail = 'nadie@corp.com';
  fail(call(env, 'employees.list', {}), 'FORBIDDEN');
  const list = (env.state.activeEmail = 'admin@corp.com', ok(call(env, 'employees.list', {})));
  const id = list.items.find((e) => e.email === 'selena@corp.com').id;
  ok(call(env, 'employees.setStatus', { id, status: 'inactive' }));
  env.state.activeEmail = 'selena@corp.com';
  fail(call(env, 'me', {}), 'FORBIDDEN');
});

test('un trabajador no puede usar ninguna ruta de administración', () => {
  const env = boot();
  ok(call(env, 'employees.create', empPayload({})));
  env.state.activeEmail = 'selena@corp.com';
  assert.equal(ok(call(env, 'me', {})).accessRole, 'worker');
  Object.entries(env.ROUTES).filter(([, r]) => r.admin).forEach(([name]) => fail(call(env, name, {}), 'FORBIDDEN'));
});

test('rutas inexistentes o heredadas del prototipo no se ejecutan', () => {
  const env = boot();
  fail(call(env, 'constructor', {}), 'NOT_FOUND');
  fail(call(env, '__proto__', {}), 'NOT_FOUND');
  fail(call(env, 'nope', {}), 'NOT_FOUND');
});

test('empleados: crear, validar, correo único, rol dentro del departamento', () => {
  const env = boot();
  const { dep, role } = seedOrg(env);
  const id = ok(call(env, 'employees.create', empPayload({ departmentId: dep, roleId: role }))).id;
  const got = ok(call(env, 'employees.get', { id }));
  assert.equal(got.code, 'E-002');
  assert.equal(got.department, 'Social Media');
  assert.equal(got.role, 'Community Manager');
  fail(call(env, 'employees.create', empPayload({})), 'CONFLICT');
  fail(call(env, 'employees.create', empPayload({ email: 'x' })), 'VALIDATION');
  fail(call(env, 'employees.create', empPayload({ email: 'b@corp.com', phone: 'abc' })), 'VALIDATION');
  fail(call(env, 'employees.create', empPayload({ email: 'c@corp.com', name: '' })), 'VALIDATION');
  const dep2 = ok(call(env, 'departments.create', { name: 'IT' })).id;
  fail(call(env, 'employees.create', empPayload({ email: 'd@corp.com', departmentId: dep2, roleId: role })), 'VALIDATION');
});

test('empleados: filtros y contadores', () => {
  const env = boot();
  const { dep, role } = seedOrg(env);
  ok(call(env, 'employees.create', empPayload({ departmentId: dep, roleId: role })));
  const b = ok(call(env, 'employees.create', empPayload({ email: 'b@corp.com', name: 'Beto' }))).id;
  ok(call(env, 'employees.setStatus', { id: b, status: 'inactive' }));
  const all = ok(call(env, 'employees.list', {}));
  assert.deepEqual(all.counts, { all: 3, active: 2, inactive: 1 });
  assert.equal(ok(call(env, 'employees.list', { departmentId: dep })).items.length, 1);
  assert.equal(ok(call(env, 'employees.list', { search: 'bet' })).items.length, 1);
  assert.equal(ok(call(env, 'employees.list', { status: 'inactive' })).items[0].name, 'Beto');
});

test('el admin no puede inactivarse ni quitarse el acceso', () => {
  const env = boot();
  const me = ok(call(env, 'employees.list', {})).items[0];
  fail(call(env, 'employees.setStatus', { id: me.id, status: 'inactive' }), 'CONFLICT');
  fail(call(env, 'employees.update', empPayload({ id: me.id, email: me.email, accessRole: 'worker' })), 'CONFLICT');
});

test('catálogo de tarifas: sin precio ni fecha del cliente, código automático, nombre único, tipo', () => {
  const env = boot();
  const f1 = ok(call(env, 'fees.create', { name: 'Meeting', type: 'hourly', description: 'Client meeting' }));
  assert.equal(f1.code, 'F-001');
  const f2 = ok(call(env, 'fees.create', { name: 'Setup fee' })); // tipo por defecto: fixed
  assert.equal(f2.code, 'F-002');
  const got = ok(call(env, 'fees.get', { id: f2.id }));
  assert.equal(got.type, 'fixed');
  assert.equal(got.status, 'active');
  assert.match(got.createdAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal('price' in got, false, 'el catálogo no tiene precio');
  fail(call(env, 'fees.create', { name: 'meeting' }), 'CONFLICT');
  fail(call(env, 'fees.create', { name: '' }), 'VALIDATION');
  fail(call(env, 'fees.create', { name: 'X', type: 'weekly' }), 'VALIDATION');
  // un precio o una fecha enviados por el cliente se ignoran
  const f3 = ok(call(env, 'fees.create', { name: 'Sneaky', price: 99, createdAt: '2000-01-01', code: 'F-999' }));
  assert.equal(f3.code, 'F-003');
  assert.equal(ok(call(env, 'fees.get', { id: f3.id })).createdAt === '2000-01-01', false);

  for (let i = 0; i < 10; i++) ok(call(env, 'fees.create', { name: 'Fee ' + i }));
  const p2 = ok(call(env, 'fees.list', { page: 2, pageSize: 10 }));
  assert.equal(p2.total, 13);
  assert.equal(p2.items.length, 3);
  assert.equal(ok(call(env, 'fees.list', { search: 'meet' })).items[0].name, 'Meeting');
  ok(call(env, 'fees.update', { id: f1.id, name: 'Meeting', type: 'hourly', description: 'Updated' }));
  assert.equal(ok(call(env, 'fees.get', { id: f1.id })).description, 'Updated');
});

test('asignar tarifas a un empleado: el precio se fija al asignar, se edita con fecha nueva y se retira sin tocar el catálogo', () => {
  const env = boot();
  const e = ok(call(env, 'employees.create', empPayload({}))).id;
  const meeting = ok(call(env, 'fees.create', { name: 'Meeting', type: 'hourly' })).id;
  const setup = ok(call(env, 'fees.create', { name: 'Setup', type: 'fixed' })).id;

  const opts = ok(call(env, 'employeeFees.options', { employeeId: e }));
  assert.deepEqual(opts.map((o) => o.name), ['Meeting', 'Setup']);

  const a = ok(call(env, 'employeeFees.add', { employeeId: e, feeId: meeting, price: '25,5' }));
  fail(call(env, 'employeeFees.add', { employeeId: e, feeId: meeting, price: 30 }), 'CONFLICT'); // ya asignada
  fail(call(env, 'employeeFees.add', { employeeId: e, feeId: setup, price: 0 }), 'VALIDATION');
  fail(call(env, 'employeeFees.add', { employeeId: e, feeId: 'nope', price: 5 }), 'NOT_FOUND');
  ok(call(env, 'employeeFees.add', { employeeId: e, feeId: setup, price: 100 }));
  assert.deepEqual(ok(call(env, 'employeeFees.options', { employeeId: e })), []);

  let list = ok(call(env, 'employeeFees.list', { employeeId: e }));
  assert.equal(list.total, 2);
  assert.deepEqual(list.items.map((i) => [i.code, i.name, i.type, i.price]), [['F-001', 'Meeting', 'hourly', 25.5], ['F-002', 'Setup', 'fixed', 100]]);
  assert.match(list.items[0].date, /^\d{4}-\d{2}-\d{2}$/);

  // editar precio: cambia el valor y la fecha pasa a hoy
  env.sheets.EmployeeFees._rows[1][4] = '2020-01-01'; // simula una asignación antigua (columna "date")
  env.Db.resetCache();
  assert.equal(ok(call(env, 'employeeFees.list', { employeeId: e })).items[0].date, '2020-01-01');
  ok(call(env, 'employeeFees.setPrice', { id: a.id, price: 30 }));
  list = ok(call(env, 'employeeFees.list', { employeeId: e }));
  assert.equal(list.items[0].price, 30);
  assert.notEqual(list.items[0].date, '2020-01-01');
  // mismo precio: no cambia la fecha
  env.sheets.EmployeeFees._rows[1][4] = '2020-01-01';
  env.Db.resetCache();
  ok(call(env, 'employeeFees.setPrice', { id: a.id, price: 30 }));
  assert.equal(ok(call(env, 'employeeFees.list', { employeeId: e })).items[0].date, '2020-01-01');
  fail(call(env, 'employeeFees.setPrice', { id: a.id, price: -2 }), 'VALIDATION');

  // inactivar en el catálogo inactiva en todos los sitios, y ya no se ofrece para asignar
  ok(call(env, 'fees.setStatus', { id: meeting, status: 'inactive' }));
  list = ok(call(env, 'employeeFees.list', { employeeId: e }));
  assert.deepEqual(list.items.map((i) => i.name), ['Setup'], 'la tarifa inactiva se oculta, no se borra');
  assert.equal('status' in list.items[0], false);
  const e2 = ok(call(env, 'employees.create', empPayload({ email: 'b@corp.com' }))).id;
  assert.deepEqual(ok(call(env, 'employeeFees.options', { employeeId: e2 })).map((o) => o.name), ['Setup']);
  fail(call(env, 'employeeFees.add', { employeeId: e2, feeId: meeting, price: 5 }), 'CONFLICT');

  // no se puede cambiar el tipo mientras esté asignada
  fail(call(env, 'fees.update', { id: setup, name: 'Setup', type: 'hourly' }), 'CONFLICT');

  // al reactivarla vuelve, con el precio que tenía
  ok(call(env, 'fees.setStatus', { id: meeting, status: 'active' }));
  list = ok(call(env, 'employeeFees.list', { employeeId: e }));
  assert.deepEqual(list.items.map((i) => [i.name, i.price]), [['Meeting', 30], ['Setup', 100]]);

  // retirar: sale del empleado, sigue en el catálogo, y se puede volver a asignar
  ok(call(env, 'employeeFees.remove', { id: a.id }));
  assert.equal(ok(call(env, 'employeeFees.list', { employeeId: e })).total, 1);
  assert.equal(ok(call(env, 'fees.get', { id: meeting })).name, 'Meeting');
  fail(call(env, 'employeeFees.setPrice', { id: a.id, price: 9 }), 'NOT_FOUND');
});

test('importar tarifas desde empleado y desde rol: copia precio, usa la fecha de hoy y omite las ya asignadas', () => {
  const env = boot();
  const { dep, role } = seedOrg(env);
  const a = ok(call(env, 'employees.create', empPayload({ departmentId: dep, roleId: role }))).id;
  const b = ok(call(env, 'employees.create', empPayload({ email: 'b@corp.com' }))).id;
  const f1 = ok(call(env, 'fees.create', { name: 'Content', type: 'hourly' })).id;
  const f2 = ok(call(env, 'fees.create', { name: 'Old', type: 'hourly' })).id;
  ok(call(env, 'employeeFees.add', { employeeId: a, feeId: f1, price: 5 }));
  ok(call(env, 'employeeFees.add', { employeeId: a, feeId: f2, price: 4 }));
  ok(call(env, 'fees.setStatus', { id: f2, status: 'inactive' }));
  assert.deepEqual(ok(call(env, 'employeeFees.importFromEmployee', { targetEmployeeId: b, sourceEmployeeId: a })), { created: 1, skipped: 0 }); // la tarifa inactiva está oculta y no se copia
  assert.deepEqual(ok(call(env, 'employeeFees.importFromEmployee', { targetEmployeeId: b, sourceEmployeeId: a })), { created: 0, skipped: 1 });
  assert.equal(ok(call(env, 'employeeFees.list', { employeeId: b })).items[0].price, 5);
  fail(call(env, 'employeeFees.importFromEmployee', { targetEmployeeId: a, sourceEmployeeId: a }), 'VALIDATION');

  const design = ok(call(env, 'fees.create', { name: 'Design', type: 'hourly' })).id;
  ok(call(env, 'roleFees.add', { roleId: role, feeId: design, price: 8 }));
  const c = ok(call(env, 'employees.create', empPayload({ email: 'c@corp.com' }))).id;
  assert.deepEqual(ok(call(env, 'employeeFees.importFromRole', { targetEmployeeId: c, departmentId: dep, roleId: role })), { created: 1, skipped: 0 });
  const got = ok(call(env, 'employeeFees.list', { employeeId: c })).items[0];
  assert.deepEqual([got.name, got.price], ['Design', 8]);
  const dep2 = ok(call(env, 'departments.create', { name: 'IT' })).id;
  fail(call(env, 'employeeFees.importFromRole', { targetEmployeeId: c, departmentId: dep2, roleId: role }), 'VALIDATION');
});

test('departamentos: detalle con roles y sus tarifas, y reglas de inactivación', () => {
  const env = boot();
  const { dep, role } = seedOrg(env);
  const fee = ok(call(env, 'fees.create', { name: 'Design', type: 'hourly' })).id;
  const asg = ok(call(env, 'roleFees.add', { roleId: role, feeId: fee, price: 8 }));
  fail(call(env, 'roleFees.add', { roleId: role, feeId: fee, price: 9 }), 'CONFLICT');
  ok(call(env, 'roleFees.setPrice', { id: asg.id, price: 9 }));
  const d = ok(call(env, 'departments.get', { id: dep }));
  assert.deepEqual([d.roles[0].fees[0].name, d.roles[0].fees[0].price, d.roles[0].fees[0].type], ['Design', 9, 'hourly']);
  assert.deepEqual(ok(call(env, 'roleFees.options', { roleId: role })), []);
  fail(call(env, 'departments.create', { name: 'social media' }), 'CONFLICT');
  fail(call(env, 'roles.create', { departmentId: dep, name: 'community manager' }), 'CONFLICT');
  ok(call(env, 'employees.create', empPayload({ departmentId: dep, roleId: role })));
  fail(call(env, 'departments.setStatus', { id: dep, status: 'inactive' }), 'CONFLICT');
  fail(call(env, 'roles.setStatus', { id: role, status: 'inactive' }), 'CONFLICT');
  assert.deepEqual(ok(call(env, 'departments.list', {})).items[0], { id: dep, name: 'Social Media', status: 'active', rolesCount: 1, employeesCount: 1 });
  ok(call(env, 'roleFees.remove', { id: asg.id }));
  assert.equal(ok(call(env, 'departments.get', { id: dep })).roles[0].fees.length, 0);
});

test('departamentos: encargado, descripción y detalle', () => {
  const env = boot();
  const mgr = ok(call(env, 'employees.create', empPayload({ email: 'boss@corp.com' }))).id;
  const id = ok(call(env, 'departments.create', { name: 'Marketing', managerId: mgr, description: 'Campaigns' })).id;
  const d = ok(call(env, 'departments.get', { id }));
  assert.deepEqual([d.managerId, d.manager, d.description], [mgr, 'Selena Quintanilla', 'Campaigns']);
  assert.match(d.createdAt, /^\d{4}-\d{2}-\d{2}$/);

  fail(call(env, 'departments.create', { name: 'Ops', managerId: 'emp_inexistente' }), 'VALIDATION');
  // editar: cambiar descripción y quitar encargado
  ok(call(env, 'departments.update', { id, name: 'Marketing', managerId: '', description: 'New' }));
  const e = ok(call(env, 'departments.get', { id }));
  assert.deepEqual([e.managerId, e.manager, e.description], ['', '', 'New']);
  // un empleado inactivo no puede asignarse como encargado nuevo
  ok(call(env, 'employees.setStatus', { id: mgr, status: 'inactive' }));
  fail(call(env, 'departments.update', { id, name: 'Marketing', managerId: mgr }), 'VALIDATION');
});

test('auditoría registra las acciones y errores internos no se filtran', () => {
  const env = boot();
  ok(call(env, 'employees.create', empPayload({})));
  const audit = env.sheets.Audit._rows;
  assert.ok(audit.length >= 3);
  assert.equal(audit[audit.length - 1][3], 'employee.create');
  assert.equal(audit[audit.length - 1][2], 'admin@corp.com');
  fail(call(env, 'employeeFees.list', { employeeId: 'x' }), 'NOT_FOUND');
  env.sheets.Employees = null;
  env.Db.resetCache(); // en Apps Script cada ejecución empieza sin caché
  const r2 = call(env, 'employees.list', {});
  assert.equal(r2.ok, false);
  assert.equal(r2.error.code, 'INTERNAL');
  assert.ok(!/Missing sheet/.test(r2.error.message));
});

test('customers: crear, teléfono opcional, nombre único, paginación, estado y permisos', () => {
  const env = boot();
  const c1 = ok(call(env, 'customers.create', { name: 'C - Town', address: 'Av. 1', phoneCountry: '+1', phone: '586955422', notes: 'Main Contact: James' }));
  assert.equal(c1.code, 'C-001');
  ok(call(env, 'customers.create', { name: 'Sin teléfono', address: 'Av. 2', phoneCountry: '', phone: '' }));
  fail(call(env, 'customers.create', { name: 'c - town', address: 'x' }), 'CONFLICT');
  fail(call(env, 'customers.create', { name: 'Otro', address: 'x', phoneCountry: '+1', phone: 'abc' }), 'VALIDATION');
  fail(call(env, 'customers.create', { name: '', address: 'x' }), 'VALIDATION');
  for (let i = 0; i < 10; i++) ok(call(env, 'customers.create', { name: 'N' + i, address: 'x' }));
  const p2 = ok(call(env, 'customers.list', { page: 2, pageSize: 10 }));
  assert.equal(p2.total, 12);
  assert.equal(p2.items.length, 2);
  assert.equal(ok(call(env, 'customers.list', { search: 'town' })).items[0].phone, '+1 586955422');
  ok(call(env, 'customers.update', { id: c1.id, name: 'C - Town', address: 'Av. 1', phoneCountry: '', phone: '', notes: '' }));
  assert.equal(ok(call(env, 'customers.get', { id: c1.id })).phone, '');
  ok(call(env, 'customers.setStatus', { id: c1.id, status: 'inactive' }));
  assert.equal(ok(call(env, 'customers.get', { id: c1.id })).status, 'inactive');
  env.state.activeEmail = 'admin@corp.com';
  ok(call(env, 'employees.create', empPayload({})));
  env.state.activeEmail = 'selena@corp.com';
  fail(call(env, 'customers.list', {}), 'FORBIDDEN');
});
