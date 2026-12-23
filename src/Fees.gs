/**
 * Tarifas.
 *  - Catálogo (Fees): solo el concepto (nombre, tipo, descripción, estado). Sin precio.
 *  - Asignaciones (EmployeeFees, RoleFees): aquí se fija el precio, para un empleado o para un rol.
 * El código (F-001) y las fechas los genera el servidor; nunca vienen del cliente.
 */
const FEE_TYPES = ['fixed', 'hourly'];

const Fees = {
  dto_(f) {
    return {
      id: f.id, code: f.code, name: f.name, description: f.description, type: f.type,
      status: f.status, createdAt: f.created_at.slice(0, 10),
    };
  },

  list(p) {
    const search = String(p.search || '').trim().toLowerCase();
    const pg = Validate.page(p.page, p.pageSize);
    const rows = Db.all('Fees')
      .filter(function (f) {
        return !search || f.name.toLowerCase().indexOf(search) !== -1 || f.code.toLowerCase().indexOf(search) !== -1;
      })
      .sort(function (a, b) { return a.code.localeCompare(b.code); });
    return {
      items: rows.slice((pg.page - 1) * pg.pageSize, pg.page * pg.pageSize).map(Fees.dto_),
      total: rows.length,
      page: pg.page,
      pageSize: pg.pageSize,
    };
  },

  get(p) { return Fees.dto_(Fees.mustFind_(p.id)); },

  create(p, user) {
    const data = Fees.validate_(p);
    return Db.tx(function () {
      Fees.assertNameFree_(data.name, null);
      data.status = 'active';
      const rec = Db.insert('Fees', data, user.email);
      Audit.log(user, 'fee.create', 'Fee', rec.id, { name: data.name, type: data.type });
      return { id: rec.id, code: rec.code };
    });
  },

  update(p, user) {
    const data = Fees.validate_(p);
    return Db.tx(function () {
      const before = Fees.mustFind_(p.id);
      Fees.assertNameFree_(data.name, before.id);
      if (data.type !== before.type && Assignments.isAssigned_(before.id)) {
        throw new AppError('CONFLICT', 'The type cannot change while the fee is assigned to employees or roles.');
      }
      Db.update('Fees', before.id, data, user.email);
      Audit.log(user, 'fee.update', 'Fee', before.id, Audit.diff(before, data, ['name', 'type', 'description']));
      return { id: before.id };
    });
  },

  /** Inactivar una tarifa la inactiva en todos los sitios: el estado vive solo en el catálogo. */
  setStatus(p, user) {
    const status = Validate.oneOf(p.status, ['active', 'inactive'], 'Status');
    return Db.tx(function () {
      const f = Fees.mustFind_(p.id);
      Db.update('Fees', f.id, { status: status }, user.email);
      Audit.log(user, 'fee.status', 'Fee', f.id, { status: [f.status, status] });
      return { id: f.id };
    });
  },

  validate_(p) {
    return {
      name: Validate.str(p.name, 'Name', { required: true, max: 150 }),
      type: Validate.oneOf(p.type || 'fixed', FEE_TYPES, 'Type'),
      description: Validate.str(p.description, 'Description', { max: 500 }),
    };
  },

  mustFind_(id) {
    const f = Db.find('Fees', String(id || ''));
    if (!f) throw new AppError('NOT_FOUND', 'Fee not found.');
    return f;
  },

  assertNameFree_(name, exceptId) {
    const dup = Db.all('Fees').some(function (f) { return f.id !== exceptId && f.name.toLowerCase() === name.toLowerCase(); });
    if (dup) throw new AppError('CONFLICT', 'A fee with that name already exists.');
  },
};

/** Lógica común de las asignaciones de tarifas a empleados ('employee') y a roles ('role'). */
const Assignments = {
  CFG: {
    employee: { table: 'EmployeeFees', owner: 'employee_id' },
    role: { table: 'RoleFees', owner: 'role_id' },
  },

  dto_(row, fee) {
    return {
      id: row.id, feeId: fee.id, code: fee.code, name: fee.name, type: fee.type,
      price: row.price, date: row.date,
    };
  },

  /**
   * Asignaciones vigentes (no retiradas) de un dueño, unidas a su tarifa del catálogo.
   * Si la tarifa está inactiva en el catálogo, la asignación se OCULTA (no se borra): al reactivarla vuelve con su precio.
   */
  rows_(kind, ownerId) {
    const cfg = Assignments.CFG[kind];
    const out = [];
    Db.all(cfg.table).forEach(function (r) {
      if (r[cfg.owner] !== ownerId || r.deleted_at) return;
      const fee = Db.find('Fees', r.fee_id);
      if (fee && fee.status === 'active') out.push(Assignments.dto_(r, fee));
    });
    return out.sort(function (a, b) { return a.code.localeCompare(b.code); });
  },

  isAssigned_(feeId) {
    return ['EmployeeFees', 'RoleFees'].some(function (t) {
      return Db.all(t).some(function (r) { return r.fee_id === feeId && !r.deleted_at; });
    });
  },

  list(kind, ownerId, p) {
    const search = String(p.search || '').trim().toLowerCase();
    const pg = Validate.page(p.page, p.pageSize);
    const rows = Assignments.rows_(kind, ownerId).filter(function (r) {
      return !search || r.name.toLowerCase().indexOf(search) !== -1 || r.code.toLowerCase().indexOf(search) !== -1;
    });
    return { items: rows.slice((pg.page - 1) * pg.pageSize, pg.page * pg.pageSize), total: rows.length, page: pg.page, pageSize: pg.pageSize };
  },

  /** Tarifas activas del catálogo que ese dueño todavía no tiene (para el selector de "Add fee"). */
  options(kind, ownerId) {
    const taken = {};
    Assignments.rows_(kind, ownerId).forEach(function (r) { taken[r.feeId] = true; });
    return Db.all('Fees')
      .filter(function (f) { return f.status === 'active' && !taken[f.id]; })
      .map(function (f) { return { id: f.id, code: f.code, name: f.name, type: f.type }; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
  },

  add(kind, ownerId, p, user) {
    const cfg = Assignments.CFG[kind];
    const price = Validate.price(p.price);
    return Db.tx(function () {
      const fee = Fees.mustFind_(p.feeId);
      if (fee.status !== 'active') throw new AppError('CONFLICT', 'That fee is inactive.');
      if (Assignments.rows_(kind, ownerId).some(function (r) { return r.feeId === fee.id; })) {
        throw new AppError('CONFLICT', 'That fee is already assigned.');
      }
      const data = { fee_id: fee.id, price: price, date: Db.today() };
      data[cfg.owner] = ownerId;
      const rec = Db.insert(cfg.table, data, user.email);
      Audit.log(user, 'assignment.add', cfg.table, rec.id, { owner: ownerId, fee: fee.code, price: price });
      return { id: rec.id };
    });
  },

  /** Cambiar el precio actualiza la fecha de la asignación (si el precio realmente cambia). */
  setPrice(kind, p, user) {
    const cfg = Assignments.CFG[kind];
    const price = Validate.price(p.price);
    return Db.tx(function () {
      const row = Assignments.mustFindRow_(kind, p.id);
      if (row.price !== price) {
        Db.update(cfg.table, row.id, { price: price, date: Db.today() }, user.email);
        Audit.log(user, 'assignment.price', cfg.table, row.id, { price: [row.price, price] });
      }
      return { id: row.id };
    });
  },

  /** Retira la tarifa del empleado o rol; no toca el catálogo. */
  remove(kind, p, user) {
    const cfg = Assignments.CFG[kind];
    return Db.tx(function () {
      const row = Assignments.mustFindRow_(kind, p.id);
      Db.update(cfg.table, row.id, { deleted_at: Db.now() }, user.email);
      Audit.log(user, 'assignment.remove', cfg.table, row.id, { fee: row.fee_id });
      return { id: row.id };
    });
  },

  mustFindRow_(kind, id) {
    const row = Db.find(Assignments.CFG[kind].table, String(id || ''));
    if (!row || row.deleted_at) throw new AppError('NOT_FOUND', 'Fee assignment not found.');
    return row;
  },

  /** Copia asignaciones activas a un empleado, con el precio de origen y la fecha de hoy. Omite las ya asignadas. */
  copyToEmployee_(employeeId, sources, user) {
    const have = {};
    Assignments.rows_('employee', employeeId).forEach(function (r) { have[r.feeId] = true; });
    let created = 0;
    let skipped = 0;
    sources.forEach(function (s) {
      if (have[s.feeId]) { skipped++; return; }
      have[s.feeId] = true;
      Db.insert('EmployeeFees', { employee_id: employeeId, fee_id: s.feeId, price: s.price, date: Db.today() }, user.email);
      created++;
    });
    return { created: created, skipped: skipped };
  },
};

const EmployeeFees = {
  list(p) { return Assignments.list('employee', Employees.mustFind_(p.employeeId).id, p); },
  options(p) { return Assignments.options('employee', Employees.mustFind_(p.employeeId).id); },
  add(p, user) { return Assignments.add('employee', Employees.mustFind_(p.employeeId).id, p, user); },
  setPrice(p, user) { return Assignments.setPrice('employee', p, user); },
  remove(p, user) { return Assignments.remove('employee', p, user); },

  importFromEmployee(p, user) {
    return Db.tx(function () {
      const target = Employees.mustFind_(p.targetEmployeeId);
      const source = Employees.mustFind_(p.sourceEmployeeId);
      if (source.id === target.id) throw new AppError('VALIDATION', 'Choose a different employee.');
      const res = Assignments.copyToEmployee_(target.id, Assignments.rows_('employee', source.id), user);
      Audit.log(user, 'fee.import', 'Employee', target.id, { from: 'employee:' + source.id, created: res.created, skipped: res.skipped });
      return res;
    });
  },

  importFromRole(p, user) {
    return Db.tx(function () {
      const target = Employees.mustFind_(p.targetEmployeeId);
      const role = Departments.mustFindRole_(p.roleId);
      if (p.departmentId && role.department_id !== p.departmentId) {
        throw new AppError('VALIDATION', 'Role does not belong to the selected department.');
      }
      const res = Assignments.copyToEmployee_(target.id, Assignments.rows_('role', role.id), user);
      Audit.log(user, 'fee.import', 'Employee', target.id, { from: 'role:' + role.id, created: res.created, skipped: res.skipped });
      return res;
    });
  },
};

const RoleFees = {
  options(p) { return Assignments.options('role', Departments.mustFindRole_(p.roleId).id); },
  add(p, user) { return Assignments.add('role', Departments.mustFindRole_(p.roleId).id, p, user); },
  setPrice(p, user) { return Assignments.setPrice('role', p, user); },
  remove(p, user) { return Assignments.remove('role', p, user); },
};
