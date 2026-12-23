/**
 * Esquema de las hojas. El orden de las columnas es el orden en Sheets.
 * Cada registro tiene un `id` único (nunca se usa el número de fila como identificador).
 * Las fechas se guardan como texto ISO (yyyy-MM-dd); las hojas se formatean como texto plano.
 */
const AUDIT_COLS = ['created_at', 'created_by', 'updated_at', 'updated_by'];

const SCHEMA = {
  Employees: [
    'id', 'code', 'name', 'address', 'phone_country', 'phone', 'email',
    'department_id', 'role_id', 'payment_methods', 'access_role', 'status',
  ].concat(AUDIT_COLS),
  Departments: ['id', 'name', 'manager_id', 'description', 'status'].concat(AUDIT_COLS),
  Customers: [
    'id', 'code', 'name', 'address', 'phone_country', 'phone', 'notes', 'status',
  ].concat(AUDIT_COLS),
  Roles: ['id', 'department_id', 'name', 'status'].concat(AUDIT_COLS),
  // Catálogo de tarifas: solo el concepto, sin precio (F-001...)
  Fees: ['id', 'code', 'name', 'description', 'type', 'status'].concat(AUDIT_COLS),
  // Asignaciones: aquí se fija el precio. "date" se actualiza al crear y al cambiar el precio.
  EmployeeFees: ['id', 'employee_id', 'fee_id', 'price', 'date', 'deleted_at'].concat(AUDIT_COLS),
  RoleFees: ['id', 'role_id', 'fee_id', 'price', 'date', 'deleted_at'].concat(AUDIT_COLS),
  Audit: ['id', 'at', 'user_email', 'action', 'entity', 'entity_id', 'changes'],
};

const NUMERIC_COLS = { price: true };

const ID_PREFIX = {
  Employees: 'emp', Departments: 'dep', Customers: 'cus', Roles: 'rol', Fees: 'fee',
  EmployeeFees: 'efe', RoleFees: 'rfe', Audit: 'aud',
};

const CODE_PREFIX = { Employees: 'E', Customers: 'C', Fees: 'F' };

const DEFAULT_CURRENCY = 'USD';
const MAX_PAGE_SIZE = 100;
