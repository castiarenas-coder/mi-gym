import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { servidorDePrueba } from './helpers.js';
import { planGuardado, esAdmin } from '../server/plan.js';
import { guardar, leer } from '../server/sync/motor.js';

const SUPA = { url: 'https://abc.supabase.co', anonKey: 'ANON' };
const sinTimers = { setInterval: () => ({}), setTimeout: () => ({}), clearInterval() {}, clearTimeout() {} };
const abiertos = [];
afterEach(() => { while (abiertos.length) abiertos.pop()(); });

function clienteConPlan(plan, es_admin = false) {
  const c = {
    info: { id: 'u-1', email: 'ana@correo.com', plan, consentimiento_en: null, es_admin },
    cuenta: async () => ({ ...c.info }),
    cerrarSesion: async () => { c.info = null; },
    borrarCuenta: async () => { c.info = null; },
  };
  return c;
}

async function servidor(cliente) {
  const backupsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-bk-'));
  const s = await servidorDePrueba({ supabase: SUPA, backupsDir, timers: sinTimers, cliente });
  abiertos.push(() => { s.cerrar(); fs.rmSync(backupsDir, { recursive: true, force: true }); });
  return s;
}

test('planGuardado: null en una base nueva', async () => {
  const s = await servidorDePrueba();
  abiertos.push(s.cerrar);
  assert.equal(planGuardado(s.db), null);
  assert.equal(esAdmin(s.db), false);
});

test('planGuardado: un valor que no es pro/gratis devuelve null', async () => {
  const s = await servidorDePrueba();
  abiertos.push(s.cerrar);
  guardar(s.db, 'plan', 'premium');
  assert.equal(planGuardado(s.db), null);
  guardar(s.db, 'plan', 'gratis');
  assert.equal(planGuardado(s.db), 'gratis');
});

test('sin cuenta: planGuardado null y esAdmin false', async () => {
  const s = await servidorDePrueba();
  abiertos.push(s.cerrar);
  assert.equal(planGuardado(s.db), null);
  assert.equal(esAdmin(s.db), false);
});

test('leer la cuenta guarda plan y admin', async () => {
  const s = await servidor(clienteConPlan('pro', true));
  await s.pedir('/api/cuenta');
  assert.equal(planGuardado(s.db), 'pro');
  assert.equal(esAdmin(s.db), true);
});

test('admin false se guarda como no administrador', async () => {
  const s = await servidor(clienteConPlan('gratis', false));
  await s.pedir('/api/cuenta');
  assert.equal(planGuardado(s.db), 'gratis');
  assert.equal(esAdmin(s.db), false);
  assert.equal(leer(s.db, 'admin'), '0');
});

test('cerrar sesión olvida plan y admin', async () => {
  const s = await servidor(clienteConPlan('pro', true));
  await s.pedir('/api/cuenta');
  assert.equal((await s.pedir('/api/cuenta/salir', { method: 'POST', body: {} })).status, 200);
  assert.equal(planGuardado(s.db), null);
  assert.equal(esAdmin(s.db), false);
});

test('borrar la cuenta olvida plan y admin', async () => {
  const s = await servidor(clienteConPlan('pro', true));
  await s.pedir('/api/cuenta');
  assert.equal((await s.pedir('/api/cuenta', { method: 'DELETE' })).status, 200);
  assert.equal(planGuardado(s.db), null);
  assert.equal(esAdmin(s.db), false);
});

for (const codigo of ['sin_sesion', 'sesion_vencida']) {
  test(`sesión vencida o inexistente olvida plan y admin (${codigo})`, async () => {
    const { ErrorSupabase } = await import('../server/sync/supabase.js');
    const c = clienteConPlan('pro', true);
    const s = await servidor(c);
    await s.pedir('/api/cuenta');
    assert.equal(planGuardado(s.db), 'pro');
    assert.equal(esAdmin(s.db), true);
    c.cuenta = async () => { throw new ErrorSupabase(codigo, codigo); };
    await s.pedir('/api/cuenta');
    assert.equal(planGuardado(s.db), null);
    assert.equal(esAdmin(s.db), false);
  });
}
