const Audit = {
  /** Registra una acción administrativa. `changes` es un objeto {campo: [antes, después]} o libre. */
  log(user, action, entity, entityId, changes) {
    Db.appendRaw('Audit', {
      id: 'aud_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12),
      at: Db.now(),
      user_email: user.email,
      action: action,
      entity: entity,
      entity_id: entityId,
      changes: changes ? JSON.stringify(changes).slice(0, 5000) : '',
    });
  },

  /** Diferencias entre dos registros para los campos indicados. */
  diff(before, after, fields) {
    const out = {};
    fields.forEach(function (f) {
      if (String(before[f]) !== String(after[f])) out[f] = [before[f], after[f]];
    });
    return out;
  },
};
