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
    autor: 'Ana & Co',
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

test('creditoDe toma solo el autor de los Artist reales con texto de más', () => {
  const autor = (html) => creditoDe('x', { ...ext('CC0'), Artist: { value: html } }, 'File:X.jpg').autor;
  const huevos = `<table style="margin: 1.5em auto;" cellspacing="10">

<tbody><tr>
<td align="center"><span typeof="mw:File"><a href="//commons.wikimedia.org/wiki/File:Flag-globe-2.gif"><img src="https://thumb.wikimedia.org/x.gif" width="80"></a></span>
<p><b>Kolforn</b> <small>(<a href="//commons.wikimedia.org/wiki/User:Kolforn" title="User:Kolforn">Kolforn</a>)</small><br>
<i>I'd appreciate if you could mail me <b>(Kolforn@gmail.com)</b> if you want to use this picture out of the Wikimedia project scope.</i>
</p>
</td></tr></tbody></table>
<div class="responsive-license-cc"><div class="rlicense-declaration">This file is licensed under the Creative Commons license.</div></div>`;
  assert.equal(autor(huevos), 'Kolforn');
  assert.equal(autor('<a rel="nofollow" href="https://www.flickr.com/people/34128007@N04">Prayitno / Thank you for (12 millions +) view</a> from Los Angeles, USA'), 'Prayitno');
  assert.equal(autor(`<ul><li>Agency of the United States Department of Agriculture</li>
<li>Edited Version by: <a href="//commons.wikimedia.org/wiki/User:Arad">Arad</a></li></ul>`), 'Agency of the United States Department of Agriculture');
});

test('creditoDe quita correos y limita el autor a 80 caracteres en un límite de palabra', () => {
  const autor = (html) => creditoDe('x', { ...ext('CC0'), Artist: { value: html } }, 'File:X.jpg').autor;
  assert.doesNotMatch(autor('Ana (ana@correo.com)'), /@/);
  const largo = autor('Palabra '.repeat(30));
  assert.ok(largo.length <= 80 && largo.endsWith('…'), largo);
  assert.doesNotMatch(largo, /Palabr…/);
});

test('creditoDe sube a https la licencia de creativecommons.org que viene con http', () => {
  assert.equal(creditoDe('x', ext('CC BY-SA 3.0', 'http://creativecommons.org/licenses/by-sa/3.0'), 'File:X.jpg').licencia_url, 'https://creativecommons.org/licenses/by-sa/3.0');
  assert.equal(creditoDe('x', ext('CC0', 'http://evil.example/'), 'File:X.jpg').licencia_url, null);
});

test('cambiar el archivo de Commons de un id baja la imagen nueva (la caché depende del archivo)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'migym-fotos-'));
  const blanco = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } }).png().toBuffer();
  const negro = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } }).png().toBuffer();
  const imagenes = { 'https://x/a.png': blanco, 'https://x/b.png': negro };
  const bajadas = [];
  const pedir = async (url, tipo) => {
    if (tipo === 'json') {
      const pag = (title, thumburl) => ({ title, imageinfo: [{ thumburl, extmetadata: ext('CC0', 'https://l/') }] });
      return { query: { pages: { 1: pag('File:A.jpg', 'https://x/a.png'), 2: pag('File:B.jpg', 'https://x/b.png') } } };
    }
    bajadas.push(url);
    return imagenes[url];
  };
  const cache = path.join(dir, 'cache');
  const destino = path.join(dir, 'dist');
  const color = async () => (await sharp(fs.readFileSync(path.join(destino, 'img', 'pan.webp'))).raw().toBuffer())[0];
  await importarFotos({ fotos: { pan: { archivo: 'File:A.jpg' } }, destino, cache, pedir, pausa: 0 });
  assert.ok((await color()) > 200);
  // Misma foto de nuevo: sale de la caché.
  await importarFotos({ fotos: { pan: { archivo: 'File:A.jpg' } }, destino, cache, pedir, pausa: 0 });
  assert.deepEqual(bajadas, ['https://x/a.png']);
  // Otro archivo para el mismo id: se baja la imagen nueva, no la vieja con créditos nuevos.
  const r = await importarFotos({ fotos: { pan: { archivo: 'File:B.jpg' } }, destino, cache, pedir, pausa: 0 });
  assert.deepEqual(bajadas, ['https://x/a.png', 'https://x/b.png']);
  assert.ok((await color()) < 50);
  assert.equal(r.creditos[0].original_url, 'https://commons.wikimedia.org/wiki/File:B.jpg');
  fs.rmSync(dir, { recursive: true, force: true });
});
