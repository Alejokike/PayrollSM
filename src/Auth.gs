/**
 * Identidad y autorización. La identidad sale SIEMPRE de Session (servidor);
 * jamás de un valor enviado por el frontend. Sin identidad verificable, se bloquea.
 */
const Auth = {
  /** Devuelve el usuario registrado y activo, o lanza AppError. */
  current() {
    const email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
    if (!email) throw new AppError('UNAUTHENTICATED', 'Your identity could not be verified.');
    const emp = Db.all('Employees').find(function (e) { return e.email === email; });
    if (!emp || emp.status !== 'active') {
      throw new AppError('FORBIDDEN', 'You do not have access to this application.');
    }
    return { id: emp.id, email: email, name: emp.name, accessRole: emp.access_role };
  },

  requireAdmin(user) {
    if (user.accessRole !== 'admin') throw new AppError('FORBIDDEN', 'Administrator access required.');
  },
};
