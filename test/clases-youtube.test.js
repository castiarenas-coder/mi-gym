import { test } from 'node:test';
import assert from 'node:assert/strict';
import { idDeYoutube, tituloDeYoutube, MENSAJE_LINK } from '../server/clases/youtube.js';

const ID = 'dQw4w9WgXcQ';

test('idDeYoutube reconoce los formatos de link de YouTube', () => {
  const casos = [
    `https://www.youtube.com/watch?v=${ID}`,
    `youtube.com/watch?feature=share&v=${ID}&t=30`,
    `https://youtu.be/${ID}?si=abc`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube.com/live/${ID}?feature=x`,
    `  https://youtu.be/${ID}  `,
  ];
  for (const c of casos) assert.equal(idDeYoutube(c), ID, c);
});

test('idDeYoutube devuelve null para lo que no es un video de YouTube', () => {
  const casos = [
    'https://www.youtube.com/playlist?list=PL123',
    'https://vimeo.com/123',
    'hola',
    '',
    'https://youtu.be/corto',
    'https://evil.com/watch?v=dQw4w9WgXcQ',
  ];
  for (const c of casos) assert.equal(idDeYoutube(c), null, c);
});

test('MENSAJE_LINK es el texto de error acordado', () => {
  assert.equal(MENSAJE_LINK, 'Ese link no es de un video de YouTube');
});

test('tituloDeYoutube devuelve el título con respuesta 200', async () => {
  let pedida = null;
  const fetchFn = async (url) => { pedida = url; return { status: 200, json: async () => ({ title: 'Clase de prueba' }) }; };
  assert.equal(await tituloDeYoutube(ID, { fetchFn }), 'Clase de prueba');
  assert.equal(pedida, `https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${ID}`);
});

test('tituloDeYoutube recorta el título a 100 caracteres', async () => {
  const largo = 'a'.repeat(150);
  const fetchFn = async () => ({ status: 200, json: async () => ({ title: largo }) });
  assert.equal((await tituloDeYoutube(ID, { fetchFn })).length, 100);
});

test('tituloDeYoutube devuelve null ante 404', async () => {
  const fetchFn = async () => ({ status: 404, json: async () => ({}) });
  assert.equal(await tituloDeYoutube(ID, { fetchFn }), null);
});

test('tituloDeYoutube devuelve null si fetch rechaza', async () => {
  const fetchFn = async () => { throw new Error('red caída'); };
  assert.equal(await tituloDeYoutube(ID, { fetchFn }), null);
});

test('tituloDeYoutube devuelve null si no responde a tiempo', async () => {
  const fetchFn = () => new Promise(() => {});
  assert.equal(await tituloDeYoutube(ID, { fetchFn, timeoutMs: 50 }), null);
});
