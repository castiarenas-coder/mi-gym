import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { licenciaPermitida, creditoDe, importarFotos } from '../scripts/importar-fotos-alimentos.js';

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

test('creditoDe nunca deja marcado en el autor ni vínculos que no sean https', () => {
  for (const artist of ['<script>alert(1)</script>Ana', '&lt;script&gt;alert(1)&lt;/script&gt;Ana', '&lt;b&gt;Ana']) {
    const a = creditoDe('x', { ...ext('CC0'), Artist: { value: artist } }, 'File:X.jpg').autor;
    assert.doesNotMatch(a, /[<>]/, artist);
  }
  assert.equal(creditoDe('x', ext('CC0', 'javascript:alert(1)'), 'File:X.jpg').licencia_url, null);
  assert.equal(creditoDe('x', ext('CC0', 'https://ok.example/'), 'File:X.jpg').licencia_url, 'https://ok.example/');
  assert.ok(creditoDe('x', ext('CC0'), 'File:X.jpg').original_url.startsWith('https://'));
});

test('una corrida con una foto que falla no deja creditos.json', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'migym-fotos-'));
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } }).png().toBuffer();
  const pagina = (title, lic) => ({ title, imageinfo: [{ thumburl: 'https://x/t.png', extmetadata: ext(lic, 'https://l/') }] });
  const pedir = async (url, tipo) => (tipo === 'json'
    ? { query: { pages: { 1: pagina('File:Bien.jpg', 'CC0'), 2: pagina('File:Mal.jpg', 'CC BY-NC 2.0') } } }
    : png);
  const fotos = { bien: { archivo: 'File:Bien.jpg' }, mal: { archivo: 'File:Mal.jpg' } };
  const destino = path.join(dir, 'dist');
  const r = await importarFotos({ fotos, destino, cache: path.join(dir, 'cache'), pedir, pausa: 0 });
  assert.deepEqual(r.fallas.map(f => f.id), ['mal']);
  assert.equal(fs.existsSync(path.join(destino, 'creditos.json')), false);
  // Con todo en orden sí se escribe.
  const ok = await importarFotos({ fotos: { bien: fotos.bien }, destino, cache: path.join(dir, 'cache'), pedir, pausa: 0 });
  assert.equal(ok.fallas.length, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(destino, 'creditos.json'), 'utf8')).length, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});
