import { leer } from './sync/motor.js';

/** Último plan de la cuenta que dijo la nube ('pro' | 'gratis'); null si no hay cuenta o no se conoce. */
export function planGuardado(db) {
  const plan = leer(db, 'plan');
  return plan === 'pro' || plan === 'gratis' ? plan : null;
}

/** Si la última cuenta leída es de administrador (sync_estado 'admin' === '1'). */
export function esAdmin(db) {
  return leer(db, 'admin') === '1';
}

/** Olvida el plan y el permiso de administrador guardados (al cerrar sesión o borrar la cuenta). */
export function olvidarPlan(db) {
  db.prepare("DELETE FROM sync_estado WHERE clave IN ('plan', 'admin')").run();
}
