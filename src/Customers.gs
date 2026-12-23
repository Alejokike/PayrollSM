/** Clientes (Customers). */
const Customers = {
  list(p) {
    const search = String(p.search || '').trim().toLowerCase();
    const pg = Validate.page(p.page, p.pageSize);
    const rows = Db.all('Customers')
      .filter(function (c) {
        return !search || c.name.toLowerCase().indexOf(search) !== -1 || c.code.toLowerCase().indexOf(search) !== -1;
      })
      .sort(function (a, b) { return a.code.localeCompare(b.code); });
    return {
      items: rows.slice((pg.page - 1) * pg.pageSize, pg.page * pg.pageSize).map(function (c) {
        return {
          id: c.id, code: c.code, name: c.name, address: c.address,
          phone: c.phone ? c.phone_country + ' ' + c.phone : '',
          createdAt: c.created_at.slice(0, 10), status: c.status,
        };
      }),
      total: rows.length,
      page: pg.page,
      pageSize: pg.pageSize,
    };
  },

  get(p) {
    const c = Customers.mustFind_(p.id);
    return {
      id: c.id, code: c.code, name: c.name, address: c.address,
      phoneCountry: c.phone_country, phone: c.phone, notes: c.notes,
      createdAt: c.created_at.slice(0, 10), status: c.status,
    };
  },

  create(p, user) {
    const data = Customers.validate_(p);
    return Db.tx(function () {
      Customers.assertNameFree_(data.name, null);
      data.status = 'active';
      const rec = Db.insert('Customers', data, user.email);
      Audit.log(user, 'customer.create', 'Customer', rec.id, { name: data.name });
      return { id: rec.id, code: rec.code };
    });
  },

  update(p, user) {
    const data = Customers.validate_(p);
    return Db.tx(function () {
      const before = Customers.mustFind_(p.id);
      Customers.assertNameFree_(data.name, before.id);
      Db.update('Customers', before.id, data, user.email);
      Audit.log(user, 'customer.update', 'Customer', before.id,
        Audit.diff(before, data, ['name', 'address', 'phone_country', 'phone', 'notes']));
      return { id: before.id };
    });
  },

  setStatus(p, user) {
    const status = Validate.oneOf(p.status, ['active', 'inactive'], 'Status');
    return Db.tx(function () {
      const c = Customers.mustFind_(p.id);
      Db.update('Customers', c.id, { status: status }, user.email);
      Audit.log(user, 'customer.status', 'Customer', c.id, { status: [c.status, status] });
      return { id: c.id };
    });
  },

  validate_(p) {
    const phone = Validate.optionalPhone(p.phoneCountry, p.phone);
    return {
      name: Validate.str(p.name, 'Name', { required: true, max: 150 }),
      address: Validate.str(p.address, 'Address', { required: true, max: 300 }),
      phone_country: phone.country,
      phone: phone.number,
      notes: Validate.str(p.notes, 'Notes', { max: 1000 }),
    };
  },

  mustFind_(id) {
    const c = Db.find('Customers', String(id || ''));
    if (!c) throw new AppError('NOT_FOUND', 'Customer not found.');
    return c;
  },

  assertNameFree_(name, exceptId) {
    const dup = Db.all('Customers').some(function (c) { return c.id !== exceptId && c.name.toLowerCase() === name.toLowerCase(); });
    if (dup) throw new AppError('CONFLICT', 'A customer with that name already exists.');
  },
};
