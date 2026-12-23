// Prueba de extremo a extremo: la interfaz real (jsdom) conectada al backend real (vm) con Sheets simulado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { createEnv } = require('./harness');

const SRC = path.join(__dirname, '..', 'src');
const read = (f) => fs.readFileSync(path.join(SRC, f + '.html'), 'utf8');

function buildPage() {
  return read('index').replace(/<\?!= include\('(\w+)'\) \?>/g, (_, n) => read(n))
    .replace(/<link[^>]+fonts\.googleapis[^>]+>/g, '');
}

async function openApp(env, hash) {
  const dom = new JSDOM(buildPage(), {
    runScripts: 'dangerously',
    url: 'https://script.google.com/macros/s/X/exec' + (hash || ''),
    beforeParse(window) {
      window.google = { script: { run: {
        withSuccessHandler(s) {
          return { withFailureHandler(f) {
            return new Proxy({}, { get: (_, name) => (...args) => setTimeout(() => {
              try { s(JSON.parse(JSON.stringify(env[name](...args)))); } catch (e) { f(e); }
            }, 0) });
          } };
        },
      } } };
    },
  });
  const { window } = dom;
  const $ = (sel) => window.document.querySelector(sel);
  const $$ = (sel) => [...window.document.querySelectorAll(sel)];
  const waitFor = async (fn, what) => {
    for (let i = 0; i < 100; i++) {
      const v = fn();
      if (v) return v;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error('Timeout waiting for ' + what + '\n' + window.document.body.textContent.replace(/\s+/g, ' ').slice(0, 600));
  };
  const setVal = (sel, v) => { const el = $(sel); assert.ok(el, 'missing ' + sel); el.value = v; el.dispatchEvent(new window.Event('input', { bubbles: true })); el.dispatchEvent(new window.Event('change', { bubbles: true })); };
  const submit = (sel) => $(sel).requestSubmit();
  const clickText = (sel, text) => { const el = $$(sel).find((e) => e.textContent.trim() === text); assert.ok(el, 'missing ' + sel + ' "' + text + '"'); el.click(); };
  await waitFor(() => $('#main'), 'app shell');
  return { window, $, $$, waitFor, setVal, submit, clickText };
}

function seed() {
  const env = createEnv();
  env.setup();
  const ok = (r) => { assert.ok(r.ok, JSON.stringify(r)); return JSON.parse(JSON.stringify(r.data)); };
  const dep = ok(env.api('departments.create', { name: 'Social Media' })).id;
  const role = ok(env.api('roles.create', { departmentId: dep, name: 'Community Manager' })).id;
  const design = ok(env.api('fees.create', { name: 'Design', type: 'hourly', description: '' })).id;   // F-001
  const content = ok(env.api('fees.create', { name: 'Content creation', type: 'fixed', description: '' })).id; // F-002
  ok(env.api('roleFees.add', { roleId: role, feeId: design, price: 8 }));
  return { env, dep, role, design, content };
}

test('UI: departamentos muestran roles y tarifas asignadas con precio', async () => {
  const { env } = seed();
  const ui = await openApp(env, '#/departments');
  await ui.waitFor(() => ui.$('#dep-list .list-main'), 'department list');
  assert.match(ui.$('#dep-list').textContent, /Social Media[\s\S]*1 Role[\s\S]*0 Employees/);
  ui.$('#dep-list .list-main').click();
  const toggle = await ui.waitFor(() => ui.$('[data-action=role-toggle]'), 'role accordion');
  toggle.click();
  const row = await ui.waitFor(() => ui.$('#main .acc tbody tr td')?.textContent === 'F-001' && ui.$('#main .acc tbody tr'), 'fee row');
  assert.match(row.textContent, /Design.*8 \$\/h/);
  assert.doesNotMatch(ui.$('#main .acc thead').textContent, /Status/);
});

test('UI: departamento con encargado y descripción, vista de detalles y edición', async () => {
  const { env } = seed();
  const ui = await openApp(env, '#/departments');
  await ui.waitFor(() => ui.$('#dep-list .list-main'), 'department list');
  ui.clickText('button', 'Create Department');
  await ui.waitFor(() => ui.$('form[data-submit=dep-form]'), 'department form');
  assert.match(ui.$('.dialog').textContent, /Add Department/);
  assert.ok(ui.$('#f-managerId') && ui.$('#f-description'), 'manager and description fields');
  const me = env.api('employees.options', {}).data[0];
  ui.setVal('#f-name', 'Design');
  ui.setVal('#f-managerId', me.id);
  ui.setVal('#f-description', 'Brand and visuals');
  ui.submit('form[data-submit=dep-form]');
  await ui.waitFor(() => !ui.$('.dialog') && ui.$('#dep-detail .panel-title')?.textContent === 'Design', 'department created');

  const item = [...ui.$$('#dep-list .list-item')].find((li) => /Design/.test(li.textContent));
  item.querySelector('[data-menu-toggle]').click();
  item.querySelector('[data-action=dep-details]').click();
  await ui.waitFor(() => ui.$('.dialog .detail-list'), 'details modal');
  const t = ui.$('.dialog').textContent;
  assert.match(t, /Manager/); assert.match(t, new RegExp(me.name)); assert.match(t, /Brand and visuals/);
  assert.match(t, /Created at/); assert.match(t, /Active/);
  assert.ok(ui.$('.dialog .btn-danger'), 'inactivate button'); assert.ok(ui.$('.dialog [data-action=dep-edit]'), 'edit button');

  ui.$('.dialog [data-action=dep-edit]').click();
  await ui.waitFor(() => ui.$('form[data-submit=dep-form]'), 'edit form');
  assert.equal(ui.$('#f-name').value, 'Design');
  assert.equal(ui.$('#f-description').value, 'Brand and visuals');
  ui.setVal('#f-description', 'Updated');
  ui.submit('form[data-submit=dep-form]');
  await ui.waitFor(() => !ui.$('.dialog'), 'edit saved');
  assert.equal(env.api('departments.get', { id: env.api('departments.list', {}).data.items.find((x) => x.name === 'Design').id }).data.description, 'Updated');
});

test('UI: crear empleado, asignar tarifa del catÃ¡logo, importar desde rol, editar precio en la fila y quitar', async () => {
  const { env, dep, role } = seed();
  const ui = await openApp(env, '#/employees');
  await ui.waitFor(() => ui.$('#emp-list .list-main'), 'employee list'); // el admin inicial
  ui.clickText('button', 'Create Employee');
  await ui.waitFor(() => ui.$('form[data-submit=emp-form]'), 'employee form');

  // validaciÃ³n del servidor visible en el modal
  ui.setVal('#f-name', 'Selena Quintanilla');
  ui.setVal('#f-address', 'Av. Country Road');
  ui.setVal('[name=phone]', '586955422');
  ui.setVal('#f-email', 'no-es-correo');
  ui.submit('form[data-submit=emp-form]');
  await ui.waitFor(() => !ui.$('#modal-error').classList.contains('hidden'), 'validation error');
  assert.match(ui.$('#modal-error').textContent, /Email is not valid/);

  ui.setVal('#f-email', 'selena@corp.com');
  ui.setVal('#f-departmentId', dep);
  assert.equal([...ui.$('#f-roleId').options].some((o) => o.value === role), true, 'role select follows department');
  ui.setVal('#f-roleId', role);
  ui.submit('form[data-submit=emp-form]');
  await ui.waitFor(() => !ui.$('.dialog') && ui.$('#emp-detail .panel-title')?.textContent === 'Selena Quintanilla', 'employee created and selected');
  assert.match(ui.$('#emp-list').textContent, /Social Media - Community Manager/);

  // asignar una tarifa del catÃ¡logo fijando su precio (la tarifa no se crea aquÃ­)
  ui.clickText('button', 'Add fee');
  await ui.waitFor(() => ui.$('form[data-submit=afee-add]'), 'assign form');
  assert.equal(ui.$('form[data-submit=afee-add] [name=name]'), null, 'no se crean tarifas desde empleados');
  ui.setVal('#f-feeId', env.api('fees.list', {}).data.items.find((f) => f.name === 'Content creation').id);
  assert.match(ui.$('label[for=f-price]').textContent, /Price \(\$\)/);
  ui.setVal('#f-price', '5');
  ui.submit('form[data-submit=afee-add]');
  const row = await ui.waitFor(() => ui.$('#fee-table tbody tr td')?.textContent === 'F-002' && ui.$('#fee-table tbody tr'), 'fee row');
  assert.match(row.textContent, /Content creation.*5 \$/);
  assert.doesNotMatch(ui.$('#fee-table thead').textContent, /Status/);

  // importar desde rol (la tarifa "Design" a 8 $/h)
  ui.clickText('button', 'Import');
  await ui.waitFor(() => ui.$('[data-action=imp-mode]'), 'import dialog');
  ui.$('[data-action=imp-mode][data-id=role]').click();
  ui.$('#imp-next').click();
  await ui.waitFor(() => ui.$('form[data-submit=imp-run]'), 'import step 2');
  ui.setVal('#f-departmentId', dep);
  ui.setVal('#f-roleId', role);
  ui.submit('form[data-submit=imp-run]');
  await ui.waitFor(() => ui.$$('#fee-table tbody tr').length === 2, 'imported fee');
  assert.match(ui.$('#toast-root').textContent, /1 fee\(s\) imported/);

  // editar el precio directamente en la fila (Enter guarda)
  const designRow = () => ui.$$('#fee-table tbody tr').find((r) => /Design/.test(r.textContent));
  designRow().querySelector('[data-action=afee-edit]').click();
  const input = await ui.waitFor(() => ui.$('#fee-table .inline-price'), 'inline price input');
  assert.equal(input.value, '8');
  input.value = '12.5';
  input.dispatchEvent(new ui.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await ui.waitFor(() => !ui.$('#fee-table .inline-price') && /12\.50 \$\/h/.test(designRow().textContent), 'price saved');

  // Escape cancela sin guardar
  designRow().querySelector('[data-action=afee-edit]').click();
  const input2 = await ui.waitFor(() => ui.$('#fee-table .inline-price'), 'inline input again');
  input2.value = '99';
  input2.dispatchEvent(new ui.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await ui.waitFor(() => !ui.$('#fee-table .inline-price'), 'cancelled');
  assert.match(designRow().textContent, /12\.50 \$\/h/);

  // quitar de la persona (la tarifa sigue en el catÃ¡logo)
  designRow().querySelector('[data-action=afee-del]').click();
  await ui.waitFor(() => ui.$('[data-action=confirm-yes]'), 'confirm remove');
  ui.$('[data-action=confirm-yes]').click();
  await ui.waitFor(() => ui.$$('#fee-table tbody tr').length === 1, 'fee removed');
  assert.equal(env.api('fees.list', {}).data.items.length, 2);
});

test('UI: pantalla Fees â€” crear con tipo, inactivar oculta la tarifa asignada y vista de tarjetas', async () => {
  const { env, dep, role, content } = seed();
  const emp = JSON.parse(JSON.stringify(env.api('employees.create', { name: 'Ana', address: 'x', phoneCountry: '+1', phone: '12345678', email: 'ana@corp.com', departmentId: dep, roleId: role }).data));
  assert.ok(env.api('employeeFees.add', { employeeId: emp.id, feeId: content, price: 5 }).ok);

  const ui = await openApp(env, '#/fees');
  await ui.waitFor(() => ui.$$('#fc-table tbody tr').length === 2, 'fees table');
  ui.clickText('button', 'Create');
  await ui.waitFor(() => ui.$('form[data-submit=fc-form]'), 'fee form');
  assert.equal(ui.$('#f-type').value, 'fixed', 'tipo por defecto: Fixed');
  assert.equal(ui.$('form[data-submit=fc-form] [name=price]'), null, 'el catÃ¡logo no tiene precio');
  ui.setVal('#f-name', 'Photo retouching');
  ui.setVal('#f-type', 'hourly');
  ui.submit('form[data-submit=fc-form]');
  await ui.waitFor(() => ui.$$('#fc-table tbody tr').length === 3, 'fee created');
  assert.match(ui.$('#fc-table').textContent, /F-003[\s\S]*Photo retouching[\s\S]*Hourly/);

  // inactivar "Content creation" desde el detalle
  ui.$$('#fc-table [data-action=fc-details]').find((b) => b.textContent === 'Content creation').click();
  await ui.waitFor(() => ui.$('[data-action=fc-toggle]'), 'details');
  ui.$('[data-action=fc-toggle]').click();
  await ui.waitFor(() => ui.$('[data-action=confirm-yes]'), 'confirm inactivate');
  ui.$('[data-action=confirm-yes]').click();
  await ui.waitFor(() => /Inactive/.test(ui.$('#fc-table tbody').textContent), 'inactivated');
  const list = env.api('employeeFees.list', { employeeId: emp.id }).data;
  assert.equal(list.items.length, 0, 'la tarifa inactiva se oculta en el empleado');

  // vista de tarjetas
  ui.setVal('#fc-view', 'cards');
  await ui.waitFor(() => ui.$$('#fc-table .cus-card').length === 3, 'cards view');
  assert.equal(ui.$('#fc-table table'), null);
});

test('UI: el contenido de usuario nunca se interpreta como HTML', async () => {
  const { env } = seed();
  const evil = '<img src=x onerror="window.__pwned=1">';
  const r = env.api('employees.create', { name: evil, address: '<b>x</b>', phoneCountry: '+1', phone: '12345678', email: 'evil@corp.com' });
  assert.ok(r.ok, JSON.stringify(r));
  const ui = await openApp(env, '#/employees');
  await ui.waitFor(() => ui.$$('#emp-list .list-main').length === 2, 'two employees');
  assert.equal(ui.$('#emp-list img'), null);
  assert.ok(ui.$('#emp-list').textContent.includes(evil));
  assert.equal(ui.window.__pwned, undefined);
});

test('UI: sin identidad la app muestra el error y no datos', async () => {
  const { env } = seed();
  env.state.activeEmail = '';
  const dom = await openApp(env, '#/employees').catch((e) => e);
  assert.ok(dom instanceof Error, 'la app no debe renderizar el shell');
});

test('UI: customers â€” crear con notas, ver detalle, editar e inactivar', async () => {
  const { env } = seed();
  const ui = await openApp(env, '#/customers');
  await ui.waitFor(() => ui.$('#cus-table'), 'customers table');
  ui.clickText('button', 'Create');
  await ui.waitFor(() => ui.$('form[data-submit=cus-form]'), 'customer form');
  ui.setVal('#f-name', 'C - Town');
  ui.setVal('#f-address', 'Av. Country Road');
  ui.setVal('#f-notes', 'Main Contact: James\nWorking Hours: 9-5');
  ui.setVal('[name=phone]', '');
  ui.submit('form[data-submit=cus-form]');
  const row = await ui.waitFor(() => ui.$('#cus-table tbody tr td')?.textContent === 'C-001' && ui.$('#cus-table tbody tr'), 'customer row');
  assert.match(row.textContent, /C - Town.*-.*Active/);

  ui.$('[data-action=cus-details]').click();
  await ui.waitFor(() => ui.$('.detail-list'), 'details');
  assert.match(ui.$('.detail-list').textContent, /Main Contact: James/);
  ui.$('[data-action=cus-edit]').click();
  await ui.waitFor(() => ui.$('form[data-submit=cus-form] [name=id]')?.value, 'edit form');
  ui.setVal('#f-name', 'C - Town Market');
  ui.submit('form[data-submit=cus-form]');
  await ui.waitFor(() => /C - Town Market/.test(ui.$('#cus-table').textContent), 'renamed');

  ui.$('[data-action=cus-toggle]').click();
  await ui.waitFor(() => ui.$('[data-action=confirm-yes]'), 'confirm');
  ui.$('[data-action=confirm-yes]').click();
  await ui.waitFor(() => /Inactive/.test(ui.$('#cus-table tbody').textContent), 'inactivated');
});

test('UI: el navbar expandido se superpone y se cierra con Escape', async () => {
  const { env } = seed();
  const ui = await openApp(env, '#/employees');
  const shell = ui.$('.shell');
  assert.equal(shell.classList.contains('is-expanded'), false);
  ui.$('.topbar [data-action=nav-toggle]').click();
  assert.equal(shell.classList.contains('is-expanded'), true);
  assert.ok(ui.$('.nav-backdrop'));
  ui.window.document.dispatchEvent(new ui.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(shell.classList.contains('is-expanded'), false);
});

test('UI: el combobox de paÃ­ses filtra por nombre, selecciona con clic y con teclado', async () => {
  const { env } = seed();
  const ui = await openApp(env, '#/customers');
  ui.clickText('button', 'Create');
  const input = await ui.waitFor(() => ui.$('[data-combo] input'), 'country combobox');
  assert.equal(input.value, '+1'); // valor por defecto: nunca se envÃ­a vacÃ­o
  input.focus();
  await ui.waitFor(() => ui.$$('.combo-list [role=option]').length > 150, 'full list on focus');
  const type = (v) => { input.value = v; input.dispatchEvent(new ui.window.Event('input', { bubbles: true })); };
  const key = (k) => input.dispatchEvent(new ui.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

  type('ven');
  const opts = ui.$$('.combo-list [role=option]');
  assert.equal(opts[0].textContent, '+58Venezuela'); // los que empiezan por lo escrito van primero
  opts[0].dispatchEvent(new ui.window.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  assert.equal(input.value, '+58');
  assert.ok(ui.$('.combo-list').classList.contains('hidden'));

  type('fin');
  key('Enter');
  assert.equal(input.value, '+358');

  // Escape cierra la lista sin cerrar el modal
  type('');
  key('Escape');
  assert.ok(ui.$('.combo-list').classList.contains('hidden'));
  assert.ok(ui.$('.dialog'), 'el modal sigue abierto');
});

test('UI: Work Force es un desplegable que se abre solo en sus pÃ¡ginas y se puede plegar', async () => {
  const { env } = seed();
  let ui = await openApp(env, '#/customers');
  const links = () => ui.$$('.topbar nav a').map((a) => a.textContent);
  assert.deepEqual(links(), ['Customers'], 'cerrado fuera de Work Force');
  ui.$('.topbar [data-action=wf-toggle]').click();
  assert.deepEqual(links(), ['Employees', 'Departments', 'Fees', 'Customers']);
  assert.equal(ui.$('.topbar [data-action=wf-toggle]').getAttribute('aria-expanded'), 'true');
  ui.$('.topbar [data-action=wf-toggle]').click();
  assert.deepEqual(links(), ['Customers']);

  ui = await openApp(env, '#/departments');
  assert.deepEqual(links(), ['Employees', 'Departments', 'Fees', 'Customers'], 'abierto dentro de Work Force');
  assert.equal(ui.$('.sidebar .nav-sub a[aria-current=page]').textContent, 'Departments');
});

test('UI: los select usan la lista propia (clic, teclado) y mantienen el valor del select oculto', async () => {
  const { env } = seed();
  const ui = await openApp(env, '#/customers');
  const btn = await ui.waitFor(() => ui.$('#cus-view')?.closest('.dd')?.querySelector('.dd-btn'), 'enhanced select');
  const native = ui.$('#cus-view');
  assert.equal(btn.textContent, 'Table');
  assert.equal(btn.getAttribute('aria-expanded'), 'false');

  btn.click();
  const list = ui.$('#cus-view-list');
  assert.equal(list.classList.contains('hidden'), false);
  assert.deepEqual([...list.children].map((li) => li.textContent), ['Table', 'Cards']);
  [...list.children][1].dispatchEvent(new ui.window.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  assert.equal(native.value, 'cards');
  assert.equal(btn.textContent, 'Cards');
  assert.ok(list.classList.contains('hidden'));

  // teclado: abrir con flecha, mover, Enter elige; Escape cierra sin cerrar nada mÃ¡s
  const key = (k) => btn.dispatchEvent(new ui.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  key('ArrowDown'); key('ArrowUp'); key('Enter');
  assert.equal(native.value, 'table');
  key('ArrowDown'); key('Escape');
  assert.ok(list.classList.contains('hidden'));
});

test('UI: Customers cambia entre vista de tabla y de tarjetas', async () => {
  const { env } = seed();
  for (let i = 1; i <= 14; i++) {
    const r = env.api('customers.create', { name: 'Cliente ' + i, address: 'Calle ' + i, phoneCountry: '+1', phone: '30555501' + String(i).padStart(2, '0') });
    assert.ok(r.ok, JSON.stringify(r));
  }
  const ui = await openApp(env, '#/customers');
  await ui.waitFor(() => ui.$$('#cus-table tbody tr').length === 10, 'table page of 10');
  const select = ui.$('#cus-view');
  select.value = 'cards';
  select.dispatchEvent(new ui.window.Event('change', { bubbles: true }));
  await ui.waitFor(() => ui.$$('#cus-table .cus-card').length === 12, 'cards page of 12');
  assert.equal(ui.$('#cus-table table'), null);
  assert.match(ui.$('#cus-table .cus-card').textContent, /Cliente 1.*C-001|C-001/);
  assert.match(ui.$('#cus-table .pager').textContent, /1 - 12 of 14/);

  ui.$('[data-action=cus-page][data-id=next]').click();
  await ui.waitFor(() => ui.$$('#cus-table .cus-card').length === 2, 'second page of cards');

  // el menÃº de la tarjeta abre el detalle
  ui.$('#cus-table [data-action=cus-details]').click();
  await ui.waitFor(() => ui.$('.detail-list'), 'details from card');
});

test('UI: el select de tarifas tiene buscador cuando hay muchas opciones', async () => {
  const { env } = seed();
  ['Photo retouching', 'Photo shoot', 'Reel editing', 'Logo design', 'Flyer design', 'Copywriting', 'SEO audit', 'Email campaign'].forEach((name) => {
    assert.ok(env.api('fees.create', { name, type: 'fixed', description: '' }).ok);
  });
  const ui = await openApp(env, '#/employees');
  const first = await ui.waitFor(() => ui.$('#emp-list .list-main'), 'employee list');
  first.click();
  await ui.waitFor(() => ui.$('#emp-detail .panel-title'), 'selected');
  ui.clickText('button', 'Add fee');
  const btn = await ui.waitFor(() => ui.$('#f-feeId')?.closest('.dd')?.querySelector('.dd-btn'), 'fee select');
  btn.click();
  const search = await ui.waitFor(() => ui.$('#f-feeId-list .dd-search-input'), 'search box');
  const names = () => ui.$$('#f-feeId-list li[role=option]').map((li) => li.textContent);
  assert.ok(names().length > 8);
  const type = (v) => { search.value = v; search.dispatchEvent(new ui.window.Event('input', { bubbles: true })); };
  type('photo');
  assert.deepEqual(names().map((n) => n.split(' · ')[0]), ['Photo retouching', 'Photo shoot']);
  type('zzz');
  assert.match(ui.$('#f-feeId-list').textContent, /No results/);
  type('shoot');
  search.dispatchEvent(new ui.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.match(ui.$('#f-feeId').selectedOptions[0].text, /Photo shoot/);
  assert.match(btn.textContent, /Photo shoot/);
});
test('UI: los enlaces internos cambian la ruta por código (sin navegar la ventana, que dentro del iframe de Apps Script dejaba la página en blanco)', async () => {
  const { env } = seed();
  const ui = await openApp(env, '#/employees');
  assert.equal(ui.$('base'), null, 'sin <base target="_top">');
  const link = ui.$$('.topbar nav a').find((a) => a.textContent === 'Departments'); // Work Force ya está abierto en /employees
  const ev = new ui.window.MouseEvent('click', { bubbles: true, cancelable: true });
  link.dispatchEvent(ev);
  assert.equal(ev.defaultPrevented, true);
  assert.equal(ui.window.location.hash, '#/departments');
  await ui.waitFor(() => ui.$('#dep-list'), 'departments page');
  // clic con Ctrl conserva el comportamiento normal del navegador (abrir en otra pestaña)
  const ev2 = new ui.window.MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
  ui.$$('.topbar nav a').find((a) => a.textContent === 'Fees').dispatchEvent(ev2);
  assert.equal(ev2.defaultPrevented, false);
});
test('UI: cambiar de pantalla antes de que respondan los datos no provoca errores', async () => {
  const { env } = seed();
  for (const from of ['#/employees', '#/departments']) {
    const ui = await openApp(env, from);
    ui.window.location.hash = '#/fees';
    ui.window.eval('App.route()'); // navegación inmediata: las respuestas de la pantalla anterior llegan después
    await ui.waitFor(() => ui.$('#fc-table tbody'), 'fees page');
    await new Promise((r) => setTimeout(r, 100));
    assert.doesNotMatch(ui.$('#toast-root').textContent, /Cannot set|null|undefined/);
  }
});