/**
 * Acceso a Google Sheets como tablas. Lecturas y escrituras por bloques.
 * Todas las escrituras deben hacerse dentro de Db.tx() (LockService).
 */
const Db = (function () {
  let cache = {};

  function spreadsheet_() {
    const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
    if (!id) throw new Error('SPREADSHEET_ID is not configured. Run setup() first.');
    return SpreadsheetApp.openById(id);
  }

  function sheet_(table) {
    const s = spreadsheet_().getSheetByName(table);
    if (!s) throw new Error('Missing sheet: ' + table);
    return s;
  }

  function cell_(col, v) {
    if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    if (NUMERIC_COLS[col]) return v === '' || v === null ? 0 : Number(v);
    return v === null || v === undefined ? '' : String(v);
  }

  function parse_(table, row) {
    const o = {};
    SCHEMA[table].forEach(function (col, i) { o[col] = cell_(col, row[i]); });
    return o;
  }

  function toRow_(table, obj) {
    return SCHEMA[table].map(function (col) {
      const v = obj[col];
      return v === undefined || v === null ? '' : v;
    });
  }

  function all(table) {
    if (!cache[table]) {
      const s = sheet_(table);
      const last = s.getLastRow();
      cache[table] = last < 2
        ? []
        : s.getRange(2, 1, last - 1, SCHEMA[table].length).getValues()
            .map(function (r) { return parse_(table, r); })
            .filter(function (r) { return r.id; });
    }
    return cache[table];
  }

  function find(table, id) {
    return all(table).find(function (r) { return r.id === id; }) || null;
  }

  function nextCode(table) {
    const prefix = CODE_PREFIX[table];
    let max = 0;
    all(table).forEach(function (r) {
      const n = parseInt(String(r.code).split('-')[1], 10);
      if (n > max) max = n;
    });
    return prefix + '-' + ('000' + (max + 1)).slice(-3);
  }

  function now_() {
    return Utilities.formatDate(new Date(), 'UTC', "yyyy-MM-dd'T'HH:mm:ss'Z'");
  }

  /** Inserta un registro. `actor` es el correo de quien lo crea. */
  function insert(table, data, actor) {
    const rec = Object.assign({}, data);
    rec.id = ID_PREFIX[table] + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    if (CODE_PREFIX[table]) rec.code = nextCode(table);
    rec.created_at = rec.updated_at = now_();
    rec.created_by = rec.updated_by = actor;
    const s = sheet_(table);
    s.getRange(s.getLastRow() + 1, 1, 1, SCHEMA[table].length).setValues([toRow_(table, rec)]);
    delete cache[table];
    return rec;
  }

  /** Actualiza campos de un registro por id. Devuelve el registro actualizado. */
  function update(table, id, patch, actor) {
    const s = sheet_(table);
    const last = s.getLastRow();
    const ids = last < 2 ? [] : s.getRange(2, 1, last - 1, 1).getValues();
    let rowNum = -1;
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === id) { rowNum = i + 2; break; }
    }
    if (rowNum === -1) throw new AppError('NOT_FOUND', 'Record not found.');
    const current = find(table, id) || parse_(table, s.getRange(rowNum, 1, 1, SCHEMA[table].length).getValues()[0]);
    const rec = Object.assign({}, current, patch);
    rec.id = id;
    rec.updated_at = now_();
    rec.updated_by = actor;
    s.getRange(rowNum, 1, 1, SCHEMA[table].length).setValues([toRow_(table, rec)]);
    delete cache[table];
    return rec;
  }

  function appendRaw(table, rec) {
    const s = sheet_(table);
    s.getRange(s.getLastRow() + 1, 1, 1, SCHEMA[table].length).setValues([toRow_(table, rec)]);
    delete cache[table];
  }

  /** Ejecuta `fn` con el bloqueo del script para evitar escrituras concurrentes. */
  function tx(fn) {
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      cache = {};
      return fn();
    } finally {
      lock.releaseLock();
    }
  }

  function today() {
    return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }

  return {
    all: all, find: find, insert: insert, update: update, appendRaw: appendRaw,
    tx: tx, today: today, now: now_,
    resetCache: function () { cache = {}; },
    spreadsheet: spreadsheet_,
  };
})();
