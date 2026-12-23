const Employees = {
  list(p) {
    const search = String(p.search || '').trim().toLowerCase();
    const depId = String(p.departmentId || '');
    const statusFilter = p.status === 'active' || p.status === 'inactive' ? p.status : null;
    const deps = Employees.nameMap_('Departments');
    const roles = Employees.nameMap_('Roles');

    const base = Db.all('Employees').filter(function (e) {
      if (depId && e.department_id !== depId) return false;
      if (!search) return true;
      return e.name.toLowerCase().indexOf(search) !== -1 || e.email.indexOf(search) !== -1;
    });
    const items = base
      .filter(function (e) { return !statusFilter || e.status === statusFilter; })
      .map(function (e) {
        return {
          id: e.id,
          code: e.code,
          name: e.name,
          email: e.email,
          department: deps[e.department_id] || '',
          role: roles[e.role_id] || '',
          status: e.status,
        };
      })
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
    return {
      items: items,
      counts: {
        all: base.length,
        active: base.filter(function (e) { return e.status === 'active'; }).length,
        inactive: base.filter(function (e) { return e.status === 'inactive'; }).length,
      },
    };
  },

  get(p) {
    const e = Employees.mustFind_(p.id);
    const deps = Employees.nameMap_('Departments');
    const roles = Employees.nameMap_('Roles');
    return {
      id: e.id,
      code: e.code,
      name: e.name,
      address: e.address,
      phoneCountry: e.phone_country,
      phone: e.phone,
      email: e.email,
      departmentId: e.department_id,
      roleId: e.role_id,
      department: deps[e.department_id] || '',
      role: roles[e.role_id] || '',
      paymentMethods: e.payment_methods,
      accessRole: e.access_role,
      status: e.status,
      createdAt: e.created_at.slice(0, 10),
    };
  },

  create(p, user) {
    const data = Employees.validate_(p);
    return Db.tx(function () {
      Employees.assertEmailFree_(data.email, null);
      Employees.assertRoleInDepartment_(data.department_id, data.role_id);
      data.status = 'active';
      const rec = Db.insert('Employees', data, user.email);
      Audit.log(user, 'employee.create', 'Employee', rec.id, { name: data.name, email: data.email, access_role: data.access_role });
      return { id: rec.id };
    });
  },

  update(p, user) {
    const data = Employees.validate_(p);
    return Db.tx(function () {
      const before = Employees.mustFind_(p.id);
      Employees.assertEmailFree_(data.email, before.id);
      Employees.assertRoleInDepartment_(data.department_id, data.role_id);
      if (before.id === user.id && data.access_role !== 'admin') {
        throw new AppError('CONFLICT', 'You cannot remove your own administrator access.');
      }
      Db.update('Employees', before.id, data, user.email);
      const fields = ['name', 'address', 'phone_country', 'phone', 'email', 'department_id', 'role_id', 'payment_methods', 'access_role'];
      Audit.log(user, 'employee.update', 'Employee', before.id, Audit.diff(before, data, fields));
      return { id: before.id };
    });
  },

  setStatus(p, user) {
    const status = Validate.oneOf(p.status, ['active', 'inactive'], 'Status');
    return Db.tx(function () {
      const emp = Employees.mustFind_(p.id);
      if (emp.id === user.id && status === 'inactive') {
        throw new AppError('CONFLICT', 'You cannot inactivate your own account.');
      }
      Db.update('Employees', emp.id, { status: status }, user.email);
      Audit.log(user, 'employee.status', 'Employee', emp.id, { status: [emp.status, status] });
      return { id: emp.id };
    });
  },

  /** Listado mínimo para el selector "From Employee" de Import Fees. */
  options() {
    return Db.all('Employees')
      .map(function (e) { return { id: e.id, name: e.name, status: e.status }; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
  },

  validate_(p) {
    const phone = Validate.phone(p.phoneCountry, p.phone);
    return {
      name: Validate.str(p.name, 'Name', { required: true, max: 120 }),
      address: Validate.str(p.address, 'Address', { required: true, max: 300 }),
      phone_country: phone.country,
      phone: phone.number,
      email: Validate.email(p.email),
      department_id: Validate.str(p.departmentId, 'Department', { max: 40 }),
      role_id: Validate.str(p.roleId, 'Role', { max: 40 }),
      payment_methods: Validate.str(p.paymentMethods, 'Payment methods', { max: 500 }),
      access_role: Validate.oneOf(p.accessRole || 'worker', ['worker', 'admin'], 'Access role'),
    };
  },

  mustFind_(id) {
    const e = Db.find('Employees', String(id || ''));
    if (!e) throw new AppError('NOT_FOUND', 'Employee not found.');
    return e;
  },

  assertEmailFree_(email, exceptId) {
    const dup = Db.all('Employees').some(function (e) { return e.id !== exceptId && e.email === email; });
    if (dup) throw new AppError('CONFLICT', 'An employee with that email already exists.');
  },

  assertRoleInDepartment_(depId, roleId) {
    if (!depId && !roleId) return;
    const dep = depId && Db.find('Departments', depId);
    if (!dep || dep.status !== 'active') throw new AppError('VALIDATION', 'Department is not valid.');
    if (!roleId) return;
    const role = Db.find('Roles', roleId);
    if (!role || role.department_id !== depId || role.status !== 'active') {
      throw new AppError('VALIDATION', 'Role does not belong to the selected department.');
    }
  },

  nameMap_(table) {
    const m = {};
    Db.all(table).forEach(function (r) { m[r.id] = r.name; });
    return m;
  },
};
