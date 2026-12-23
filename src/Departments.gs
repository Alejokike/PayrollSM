/** Departamentos, roles y las tarifas asignadas a cada rol. */
const Departments = {
  list(p) {
    const search = String(p.search || '').trim().toLowerCase();
    const statusFilter = p.status === 'active' || p.status === 'inactive' ? p.status : null;
    const roles = Db.all('Roles');
    const emps = Db.all('Employees');

    const base = Db.all('Departments').filter(function (d) {
      return !search || d.name.toLowerCase().indexOf(search) !== -1;
    });
    const items = base
      .filter(function (d) { return !statusFilter || d.status === statusFilter; })
      .map(function (d) {
        return {
          id: d.id,
          name: d.name,
          status: d.status,
          rolesCount: roles.filter(function (r) { return r.department_id === d.id && r.status === 'active'; }).length,
          employeesCount: emps.filter(function (e) { return e.department_id === d.id && e.status === 'active'; }).length,
        };
      })
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
    return {
      items: items,
      counts: {
        all: base.length,
        active: base.filter(function (d) { return d.status === 'active'; }).length,
        inactive: base.filter(function (d) { return d.status === 'inactive'; }).length,
      },
    };
  },

  /** Departamento con sus roles y las plantillas de tarifas de cada rol. */
  get(p) {
    const dep = Departments.mustFind_(p.id);
    const roles = Db.all('Roles')
      .filter(function (r) { return r.department_id === dep.id; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); })
      .map(function (r) {
        return {
          id: r.id,
          name: r.name,
          status: r.status,
          fees: Assignments.rows_('role', r.id),
        };
      });
    const manager = dep.manager_id ? Db.find('Employees', dep.manager_id) : null;
    return {
      id: dep.id,
      name: dep.name,
      status: dep.status,
      managerId: manager ? manager.id : '',
      manager: manager ? manager.name : '',
      description: dep.description,
      createdAt: dep.created_at.slice(0, 10),
      roles: roles,
    };
  },

  create(p, user) {
    return Db.tx(function () {
      const v = Departments.validate_(p, null);
      Departments.assertUniqueName_(v.name, null);
      const rec = Db.insert('Departments', Object.assign({ status: 'active' }, v), user.email);
      Audit.log(user, 'department.create', 'Department', rec.id, { name: v.name });
      return { id: rec.id };
    });
  },

  update(p, user) {
    return Db.tx(function () {
      const before = Departments.mustFind_(p.id);
      const v = Departments.validate_(p, before);
      Departments.assertUniqueName_(v.name, before.id);
      Db.update('Departments', before.id, v, user.email);
      const changes = {};
      Object.keys(v).forEach(function (k) { if (v[k] !== before[k]) changes[k] = [before[k], v[k]]; });
      Audit.log(user, 'department.update', 'Department', before.id, changes);
      return { id: before.id };
    });
  },

  /** Valida los campos editables. El encargado debe ser un empleado activo (o el que ya tenía). */
  validate_(p, before) {
    const managerId = Validate.str(p.managerId, 'Manager', { max: 40 });
    if (managerId && !(before && before.manager_id === managerId)) {
      const m = Db.find('Employees', managerId);
      if (!m || m.status !== 'active') throw new AppError('VALIDATION', 'The manager must be an active employee.');
    }
    return {
      name: Validate.str(p.name, 'Name', { required: true, max: 80 }),
      manager_id: managerId,
      description: Validate.str(p.description, 'Description', { max: 500 }),
    };
  },

  setStatus(p, user) {
    const status = Validate.oneOf(p.status, ['active', 'inactive'], 'Status');
    return Db.tx(function () {
      const dep = Departments.mustFind_(p.id);
      if (status === 'inactive') {
        const used = Db.all('Employees').some(function (e) { return e.department_id === dep.id && e.status === 'active'; });
        if (used) throw new AppError('CONFLICT', 'This department still has active employees.');
      }
      Db.update('Departments', dep.id, { status: status }, user.email);
      Audit.log(user, 'department.status', 'Department', dep.id, { status: [dep.status, status] });
      return { id: dep.id };
    });
  },

  createRole(p, user) {
    const name = Validate.str(p.name, 'Role name', { required: true, max: 80 });
    return Db.tx(function () {
      const dep = Departments.mustFind_(p.departmentId);
      Departments.assertUniqueRole_(dep.id, name, null);
      const rec = Db.insert('Roles', { department_id: dep.id, name: name, status: 'active' }, user.email);
      Audit.log(user, 'role.create', 'Role', rec.id, { name: name, department: dep.name });
      return { id: rec.id };
    });
  },

  updateRole(p, user) {
    const name = Validate.str(p.name, 'Role name', { required: true, max: 80 });
    return Db.tx(function () {
      const role = Departments.mustFindRole_(p.id);
      Departments.assertUniqueRole_(role.department_id, name, role.id);
      Db.update('Roles', role.id, { name: name }, user.email);
      Audit.log(user, 'role.update', 'Role', role.id, { name: [role.name, name] });
      return { id: role.id };
    });
  },

  setRoleStatus(p, user) {
    const status = Validate.oneOf(p.status, ['active', 'inactive'], 'Status');
    return Db.tx(function () {
      const role = Departments.mustFindRole_(p.id);
      if (status === 'inactive') {
        const used = Db.all('Employees').some(function (e) { return e.role_id === role.id && e.status === 'active'; });
        if (used) throw new AppError('CONFLICT', 'This role still has active employees.');
      }
      Db.update('Roles', role.id, { status: status }, user.email);
      Audit.log(user, 'role.status', 'Role', role.id, { status: [role.status, status] });
      return { id: role.id };
    });
  },

  /** Catálogo plano para los selects de formularios. */
  options() {
    const deps = Db.all('Departments').filter(function (d) { return d.status === 'active'; });
    const roles = Db.all('Roles').filter(function (r) { return r.status === 'active'; });
    return {
      departments: deps.map(function (d) { return { id: d.id, name: d.name }; })
        .sort(function (a, b) { return a.name.localeCompare(b.name); }),
      roles: roles.map(function (r) { return { id: r.id, departmentId: r.department_id, name: r.name }; })
        .sort(function (a, b) { return a.name.localeCompare(b.name); }),
    };
  },

  mustFind_(id) {
    const d = Db.find('Departments', String(id || ''));
    if (!d) throw new AppError('NOT_FOUND', 'Department not found.');
    return d;
  },

  mustFindRole_(id) {
    const r = Db.find('Roles', String(id || ''));
    if (!r) throw new AppError('NOT_FOUND', 'Role not found.');
    return r;
  },

  assertUniqueName_(name, exceptId) {
    const dup = Db.all('Departments').some(function (d) {
      return d.id !== exceptId && d.name.toLowerCase() === name.toLowerCase();
    });
    if (dup) throw new AppError('CONFLICT', 'A department with that name already exists.');
  },

  assertUniqueRole_(depId, name, exceptId) {
    const dup = Db.all('Roles').some(function (r) {
      return r.id !== exceptId && r.department_id === depId && r.name.toLowerCase() === name.toLowerCase();
    });
    if (dup) throw new AppError('CONFLICT', 'That role already exists in this department.');
  },
};
