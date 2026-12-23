// Vista previa local SIN desplegar: sirve la interfaz real de src/ y conecta google.script.run
// al backend real (src/*.gs) con un Google Sheets simulado en memoria y datos de demostración.
// Uso: npm run preview  →  http://localhost:5173   (recarga el navegador para ver cambios en src/)
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createEnv } = require('../tests/harness');

const SRC = path.join(__dirname, '..', 'src');
const PORT = Number(process.env.PORT) || 5173;
const read = (f) => fs.readFileSync(path.join(SRC, f + '.html'), 'utf8');
const include = (t) => t.replace(/<\?!= include\('(\w+)'\) \?>/g, (_, n) => read(n));

const SHIM = `<script>
window.google = { script: { run: { withSuccessHandler(s) { return { withFailureHandler(f) {
  return new Proxy({}, { get: (_, fn) => (...args) => fetch('/__rpc', { method: 'POST', body: JSON.stringify({ fn, args }) })
    .then((r) => r.json()).then(s, () => f(new Error('network'))) });
} }; } } } };
</script>`;

function seed(env) {
  env.setup();
  const must = (r) => { if (!r.ok) throw new Error(JSON.stringify(r)); return r.data; };
  const api = (m, p) => must(env.api(m, p));

  // Departamentos, roles y plantillas de tarifas por rol
  const org = {
    'Social Media': ['Community Manager', 'Media Lead II', 'Content Creator'],
    'Design': ['Art Director', 'Graphic Designer'],
    'Video & Photo': ['Videographer', 'Photographer', 'Video Editor'],
    'Web & IT': ['Web Developer'],
    'Administration': ['Accountant'],
  };
  const deps = {};
  const roles = {};
  for (const [d, rs] of Object.entries(org)) {
    deps[d] = api('departments.create', { name: d }).id;
    for (const r of rs) roles[r] = api('roles.create', { departmentId: deps[d], name: r }).id;
  }
  // Catálogo de tarifas (sin precio) y asignación por rol (el precio se fija al asignar)
  const catalog = {};
  [['Community management (daily)', 'fixed'], ['Social media reporting', 'fixed'], ['Campaign strategy and planning', 'hourly'],
   ['Content calendar and approvals', 'hourly'], ['Team coordination', 'hourly'], ['Short-form video scripts', 'fixed'],
   ['Copywriting for ads', 'hourly'], ['Flyers and in-store signage', 'fixed'], ['Social media post design', 'fixed'],
   ['Brand identity and art direction', 'hourly'], ['On-site video shoot', 'hourly'], ['Reel and short video editing', 'fixed'],
   ['Product photography', 'hourly'], ['Landing page development', 'hourly'], ['Bookkeeping and invoicing support', 'hourly'],
   ['Influencer outreach', 'fixed'], ['Brand voice guidelines', 'fixed'], ['Competitor analysis', 'fixed'],
   ['Paid media setup (Meta Ads)', 'fixed'], ['Monthly performance report', 'fixed'], ['Crisis communication plan', 'fixed'],
   ['Client workshop facilitation', 'hourly'], ['Promo calendar - holidays', 'fixed'], ['Store opening campaign', 'fixed'],
  ].forEach(([name, type]) => { catalog[name] = api('fees.create', { name, type, description: '' }).id; });
  const tpl = (role, name, price) => api('roleFees.add', { roleId: roles[role], feeId: catalog[name], price });
  tpl('Community Manager', 'Community management (daily)', 18);
  tpl('Community Manager', 'Social media reporting', 22);
  tpl('Media Lead II', 'Campaign strategy and planning', 38);
  tpl('Media Lead II', 'Content calendar and approvals', 30);
  tpl('Media Lead II', 'Team coordination', 28);
  tpl('Content Creator', 'Short-form video scripts', 20);
  tpl('Content Creator', 'Copywriting for ads', 24);
  tpl('Graphic Designer', 'Flyers and in-store signage', 26);
  tpl('Graphic Designer', 'Social media post design', 22);
  tpl('Art Director', 'Brand identity and art direction', 45);
  tpl('Videographer', 'On-site video shoot', 40);
  tpl('Video Editor', 'Reel and short video editing', 32);
  tpl('Photographer', 'Product photography', 35);
  tpl('Web Developer', 'Landing page development', 48);
  tpl('Accountant', 'Bookkeeping and invoicing support', 30);

  // Empleados: nombre, departamento, rol, dirección, código de país, teléfono, método de pago
  const people = [
    ['Selena Quintanilla', 'Social Media', 'Media Lead II', '1420 Brickell Ave, Miami, FL 33131', '+1', '3055550142', 'Zelle: selena.quintanilla@gmail.com'],
    ['Marina Loaiza', 'Administration', 'Accountant', '88 Lexington Ave, New York, NY 10016', '+1', '2125550187', 'ACH: Chase ending 4821'],
    ['Andrés Felipe Rojas', 'Social Media', 'Community Manager', 'Calle 85 #14-20, Bogotá', '+57', '3105550163', 'Zelle: andres.rojas@outlook.com'],
    ['Valentina Cruz', 'Design', 'Graphic Designer', 'Av. Libertador 1250, Caracas', '+58', '4125550119', 'PayPal: valentina.cruz.design@gmail.com'],
    ['Diego Salazar', 'Video & Photo', 'Videographer', '2400 NW 7th St, Miami, FL 33125', '+1', '7865550178', 'Zelle: 786-555-0178'],
    ['Camila Herrera', 'Social Media', 'Content Creator', 'Av. Reforma 222, Ciudad de México', '+52', '5555550134', 'Wise: camila.herrera@proton.me'],
    ['Lucía Fernández', 'Design', 'Art Director', 'Paseo de la Castellana 95, Madrid', '+34', '612555019', 'Wise: lucia.fernandez@gmail.com'],
    ['Tomás Aguirre', 'Web & IT', 'Web Developer', 'Av. Corrientes 1530, Buenos Aires', '+54', '1155550126', 'Wise: tomas.aguirre.dev@gmail.com'],
    ['Paola Mendoza', 'Video & Photo', 'Photographer', '1100 Ponce de Leon Blvd, Coral Gables, FL 33134', '+1', '3055550193', 'Zelle: paola.mendoza.photo@gmail.com'],
    ['Ricardo Barrios', 'Video & Photo', 'Video Editor', 'Av. Larco 345, Lima', '+51', '987555014', 'PayPal: ricardo.barrios.edit@gmail.com'],
  ];
  const ids = {};
  people.forEach(([name, dep, role, addr, cc, phone, pay]) => {
    const parts = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(' ');
    const email = parts[0] + '.' + parts[parts.length - 1] + '@corp.com';
    ids[name] = api('employees.create', {
      name, address: addr, phoneCountry: cc, phone, email,
      departmentId: deps[dep], roleId: roles[role], paymentMethods: pay, accessRole: 'worker',
    }).id;
  });
  api('employees.setStatus', { id: ids['Ricardo Barrios'], status: 'inactive' });

  // Tarifas asignadas: la primera empleada con historial largo (para ver la paginación); otras copiadas desde su rol
  const sel = ids['Selena Quintanilla'];
  [['Campaign strategy and planning', 38], ['Content calendar and approvals', 30], ['Team coordination', 28],
   ['Social media reporting', 22], ['Community management (daily)', 18], ['Influencer outreach', 25],
   ['Brand voice guidelines', 35], ['Competitor analysis', 32], ['Paid media setup (Meta Ads)', 36],
   ['Monthly performance report', 28], ['Crisis communication plan', 40], ['Client workshop facilitation', 45],
   ['Promo calendar - holidays', 30], ['Store opening campaign', 42],
  ].forEach(([name, price]) => api('employeeFees.add', { employeeId: sel, feeId: catalog[name], price }));
  [['Andrés Felipe Rojas', 'Community Manager'], ['Valentina Cruz', 'Graphic Designer'], ['Diego Salazar', 'Videographer'],
   ['Camila Herrera', 'Content Creator'], ['Lucía Fernández', 'Art Director'],
  ].forEach(([name, role]) => api('employeeFees.importFromRole', { targetEmployeeId: ids[name], roleId: roles[role] }));

  // Clientes
  [['La Colombiana Supermarket', '2301 SW 8th St, Miami, FL 33135', '3055550101', 'Main Contact: Carlos Mejía (owner)\nWorking Hours: 8:00 A.M - 6:00 P.M.'],
   ['Sabor Latino Market', '9810 Flagler St, Miami, FL 33174', '3055550102', 'Main Contact: Rosa Delgado\nWorking Hours: 9:00 A.M - 7:00 P.M.'],
   ['El Mercadito del Barrio', '4512 Roosevelt Blvd, Philadelphia, PA 19124', '2675550103', 'Main Contact: Jorge Ramírez\nPrefers WhatsApp for approvals.'],
   ['Tropical Fresh Grocers', '715 Flatbush Ave, Brooklyn, NY 11226', '7185550104', 'Main Contact: Denise Allen\nWorking Hours: 7:00 A.M - 5:00 P.M.'],
   ['Casa Venezuela Foods', '1901 W Flagler St, Miami, FL 33135', '7865550105', 'Main Contact: María Gabriela Pino'],
   ['Supermercado Los Andes', '3755 Broadway, Queens, NY 11103', '3475550106', 'Main Contact: Luis Cevallos\nWorking Hours: 9:00 A.M - 8:00 P.M.'],
   ['Frutas y Verduras Doña Elena', '1280 Sunset Blvd, Houston, TX 77005', '7135550107', ''],
   ['Mi Tierra Bakery & Market', '602 S Main St, Orlando, FL 32801', '4075550108', 'Main Contact: Elena Vargas\nNew account since 2026.'],
   ['Latino Plaza Superstore', '4100 N Central Expy, Dallas, TX 75204', '2145550109', 'Main Contact: Héctor Núñez'],
   ['Panamericana Mini Market', '25 Hanover St, Boston, MA 02108', '6175550110', 'Working Hours: 10:00 A.M - 6:00 P.M.'],
   ['El Gran Chaparral', '7340 Bird Rd, Miami, FL 33155', '3055550111', 'Main Contact: Ana Lucía Torres'],
   ['Dulce Vida Candy & Gifts', '1710 Hollywood Blvd, Hollywood, FL 33020', '9545550112', ''],
   ['Mercado Central Express', '3300 Biscayne Blvd, Miami, FL 33137', '3055550113', 'Main Contact: Julián Ospina'],
  ].forEach(([name, address, phone, notes], i) => {
    const c = api('customers.create', { name, address, phoneCountry: '+1', phone, notes });
    if (i === 9) api('customers.setStatus', { id: c.id, status: 'inactive' });
  });
}

const env = createEnv();
seed(env);
env.state.activeEmail = 'admin@corp.com';

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/__rpc') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const { fn, args } = JSON.parse(body);
        if (fn !== 'api') throw new Error('only api() is callable');
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(env.api(...args)));
      } catch (e) { res.statusCode = 500; res.end('{}'); }
    });
    return;
  }
  const page = { '/': 'index', '/denied': 'denied', '/worker': 'worker' }[url.pathname];
  if (!page) { res.statusCode = 404; res.end('Not found'); return; }
  let t = include(read(page)).replace('<?= message ?>', 'You do not have access to this application.').replace('<?= name ?>', 'Selena');
  if (page === 'index') t = t.replace('<head>', '<head>' + SHIM);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(t);
}).listen(PORT, () => console.log('Vista previa: http://localhost:' + PORT + '   (también /denied y /worker)'));
