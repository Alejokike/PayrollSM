/** Error de negocio: su mensaje es seguro de mostrar al usuario. */
class AppError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AppError';
    this.code = code;
  }
}

const Validate = {
  str(value, label, opts) {
    const o = opts || {};
    const v = value === undefined || value === null ? '' : String(value).trim();
    if (!v) {
      if (o.required) throw new AppError('VALIDATION', label + ' is required.');
      return '';
    }
    if (v.length > (o.max || 200)) {
      throw new AppError('VALIDATION', label + ' is too long (max ' + (o.max || 200) + ').');
    }
    return v;
  },

  email(value) {
    const v = Validate.str(value, 'Email', { required: true, max: 120 }).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new AppError('VALIDATION', 'Email is not valid.');
    return v;
  },

  phone(country, number) {
    const c = Validate.str(country, 'Country code', { required: true, max: 6 });
    if (!/^\+\d{1,4}$/.test(c)) throw new AppError('VALIDATION', 'Country code is not valid.');
    const n = Validate.str(number, 'Phone number', { required: true, max: 20 });
    if (!/^\d{4,15}$/.test(n)) throw new AppError('VALIDATION', 'Phone number must have 4 to 15 digits.');
    return { country: c, number: n };
  },

  /** Teléfono opcional: si falta el número, se guarda vacío; si lo hay, se valida completo. */
  optionalPhone(country, number) {
    if (!String(number === undefined || number === null ? '' : number).trim()) return { country: '', number: '' };
    return Validate.phone(country, number);
  },

  oneOf(value, allowed, label) {
    if (allowed.indexOf(value) === -1) throw new AppError('VALIDATION', label + ' is not valid.');
    return value;
  },

  date(value, label) {
    const v = Validate.str(value, label, { required: true, max: 10 });
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    const d = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (!d || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) {
      throw new AppError('VALIDATION', label + ' is not a valid date.');
    }
    return v;
  },

  price(value) {
    const n = typeof value === 'number' ? value : Number(String(value === undefined ? '' : value).replace(',', '.'));
    if (!isFinite(n) || n <= 0 || n > 100000) {
      throw new AppError('VALIDATION', 'Price must be greater than 0.');
    }
    return Math.round(n * 100) / 100;
  },

  page(value, size) {
    const page = Math.max(1, parseInt(value, 10) || 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, parseInt(size, 10) || 10));
    return { page: page, pageSize: pageSize };
  },
};
