import { test } from 'node:test';
import assert from 'node:assert/strict';
import { licenciaPermitida, creditoDe } from '../scripts/importar-fotos-alimentos.js';

const ext = (nombre, url = 'https://creativecommons.org/licenses/x/') => ({ LicenseShortName: { value: nombre }, LicenseUrl: { value: url } });

test('licenciaPermitida acepta CC0, dominio público, CC BY y CC BY-SA en cualquier versión', () => {
  for (const n of ['CC BY-SA 4.0', 'CC BY-SA 2.0', 'CC-BY-SA-3.0', 'CC BY 2.0', 'CC BY 4.0', 'CC0', 'CC0 1.0', 'Public domain', 'PD-old']) {
    const r = licenciaPermitida(ext(n));
    assert.equal(r.ok, true, n);
    assert.equal(r.licencia, n);
  }
  assert.equal(licenciaPermitida(ext('CC BY-SA 4.0', 'https://u/')).url, 'https://u/');
});

test('licenciaPermitida rechaza NC, ND, uso legítimo y lo que no tiene licencia', () => {
  for (const n of ['CC BY-NC 2.0', 'CC BY-NC-SA 4.0', 'CC BY-ND 2.0', 'Fair use', 'All rights reserved', '']) {
    assert.equal(licenciaPermitida(ext(n)).ok, false, n);
  }
  assert.equal(licenciaPermitida(undefined).ok, false);
  assert.equal(licenciaPermitida({}).ok, false);
});

test('creditoDe limpia el HTML del autor y arma el vínculo al original', () => {
  const c = creditoDe('arroz-blanco', {
    ...ext('CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0'),
    Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:Ana" title="User:Ana">Ana &amp; Co</a><br>(<i>cocinera</i>)' },
  }, 'File:A bowl of rice.jpg');
  assert.deepEqual(c, {
    id: 'arroz-blanco',
    autor: 'Ana & Co (cocinera)',
    licencia: 'CC BY-SA 4.0',
    licencia_url: 'https://creativecommons.org/licenses/by-sa/4.0',
    original_url: 'https://commons.wikimedia.org/wiki/File:A_bowl_of_rice.jpg',
    nota: 'redimensionada',
  });
  assert.equal(creditoDe('x', ext('CC0'), 'File:X.jpg').autor, 'Desconocido');
});
