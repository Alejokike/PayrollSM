/**
 * Se ejecuta UNA vez desde el editor de Apps Script, con la cuenta administradora:
 *   1. Crear una hoja de cálculo vacía (privada) y copiar su ID.
 *   2. Configuración del proyecto > Propiedades del script > SPREADSHEET_ID = <ID>
 *   3. Ejecutar setup(): crea las hojas con sus encabezados y registra a quien
 *      ejecuta como primer administrador (si todavía no hay empleados).
 * Es idempotente: se puede volver a ejecutar sin perder datos.
 */
function setup() {
  const ss = Db.spreadsheet();
  Object.keys(SCHEMA).forEach(function (table) {
    const cols = SCHEMA[table];
    let sh = ss.getSheetByName(table);
    if (!sh) sh = ss.insertSheet(table);
    const header = sh.getRange(1, 1, 1, cols.length);
    const current = header.getValues()[0];
    if (sh.getLastRow() > 1 && current.join('|') !== cols.join('|')) {
      throw new Error('Sheet "' + table + '" has data and a different header. Migrate it manually.');
    }
    // Texto plano: evita que Sheets convierta fechas/teléfonos y neutraliza fórmulas inyectadas.
    sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@');
    header.setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
  });
  const blank = ss.getSheetByName('Sheet1') || ss.getSheetByName('Hoja 1');
  if (blank && ss.getSheets().length > 1 && blank.getLastRow() === 0) ss.deleteSheet(blank);

  Db.resetCache();
  if (Db.all('Employees').length === 0) {
    const email = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
    if (!email) throw new Error('Could not determine the administrator email.');
    Db.tx(function () {
      const rec = Db.insert('Employees', {
        name: email.split('@')[0], address: '-', phone_country: '+1', phone: '0000',
        email: email, department_id: '', role_id: '', payment_methods: '',
        access_role: 'admin', status: 'active',
      }, email);
      Audit.log({ email: email }, 'setup.firstAdmin', 'Employee', rec.id, { email: email });
    });
    console.log('First administrator created: ' + email);
  }
  console.log('Setup OK');
}
