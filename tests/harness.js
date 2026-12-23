// Carga los .gs en un contexto de Node con servicios de Google simulados (en memoria).
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const SRC = path.join(__dirname, '..', 'src');
// Mismo orden que Apps Script: alfabético (sin distinguir mayúsculas). Así se detectan referencias entre
// archivos que se evalúan al cargar y que fallarían en producción (p. ej. "Employees is not defined").
const FILES = fs.readdirSync(path.join(__dirname, '..', 'src')).filter((f) => f.endsWith('.gs'))
  .map((f) => f.slice(0, -3)).sort((x, y) => x.toLowerCase().localeCompare(y.toLowerCase()));

function fakeSheet(name) {
  const rows = [];
  return {
    name,
    getLastRow: () => rows.length,
    getMaxRows: () => 1000,
    getRange(r, c, nr, nc) {
      return {
        getValues: () => Array.from({ length: nr }, (_, i) =>
          Array.from({ length: nc }, (_, j) => (rows[r - 1 + i] || [])[c - 1 + j] ?? '')),
        setValues(vals) {
          vals.forEach((row, i) => {
            rows[r - 1 + i] = rows[r - 1 + i] || [];
            row.forEach((v, j) => { rows[r - 1 + i][c - 1 + j] = v; });
          });
          return this;
        },
        setNumberFormat() { return this; },
        setFontWeight() { return this; },
      };
    },
    setFrozenRows() {},
    _rows: rows,
  };
}

function createEnv(opts = {}) {
  const sheets = {};
  const props = { SPREADSHEET_ID: 'fake' };
  const state = { activeEmail: opts.activeEmail ?? 'admin@corp.com', effectiveEmail: 'admin@corp.com', locked: 0, logs: [] };
  const ss = {
    getSheetByName: (n) => sheets[n] || null,
    insertSheet: (n) => (sheets[n] = fakeSheet(n)),
    getSheets: () => Object.values(sheets),
    deleteSheet() {},
  };
  const ctx = {
    console: { log() {}, error: (...a) => state.logs.push(a.join(' ')) },
    SpreadsheetApp: { openById: () => ss },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null }) },
    LockService: { getScriptLock: () => ({ waitLock: () => { state.locked++; }, releaseLock: () => { state.locked--; } }) },
    Session: {
      getActiveUser: () => ({ getEmail: () => state.activeEmail }),
      getEffectiveUser: () => ({ getEmail: () => state.effectiveEmail }),
      getScriptTimeZone: () => 'UTC',
    },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: (d, tz, fmt) => {
        const iso = d.toISOString();
        return fmt.startsWith('yyyy-MM-dd\'T') ? iso.slice(0, 19) + 'Z' : iso.slice(0, 10);
      },
    },
    HtmlService: {},
  };
  vm.createContext(ctx);
  // Los `const`/`class` de nivel superior no cuelgan del contexto: se exportan al final.
  const code = FILES.map((f) => fs.readFileSync(path.join(SRC, f + '.gs'), 'utf8')).join('\n;\n') +
    '\n;this.__x = { Db, Auth, Employees, Departments, Fees, EmployeeFees, RoleFees, Validate, AppError, SCHEMA, ROUTES: routes_(), api, setup };';
  vm.runInContext(code, ctx);
  return { ...ctx.__x, state, sheets };
}

module.exports = { createEnv };
