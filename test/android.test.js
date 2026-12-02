import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { armarStage, writeBuildId } from '../scripts/android-stage.js';
import { pickApks, nombreApk } from '../scripts/android-build.js';

function raizFalsa() {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'migym-apk-'));
  const w = (rel, txt) => { fs.mkdirSync(path.dirname(path.join(raiz, rel)), { recursive: true }); fs.writeFileSync(path.join(raiz, rel), txt); };
  w('server/index.js', 'x'); w('client/dist/index.html', '<html>'); w('dist-catalogo/catalogo.json', '[]'); w('dist-catalogo/img/a/0.webp', 'img');
  w('dist-alimentos/img/arroz.webp', 'foto'); w('dist-alimentos/creditos.json', '[]');
  w('package.json', '{"version":"1.2.3"}'); w('package-lock.json', '{}');
  return raiz;
}

test('armarStage junta servidor, app compilada, catálogo y dependencias, y marca el armado', () => {
  const raiz = raizFalsa();
  const stage = path.join(raiz, 'stage');
  let instaladoEn = null;
  const r = armarStage({ raiz, stageDir: stage, instalarDeps: dir => { instaladoEn = dir; fs.mkdirSync(path.join(dir, 'node_modules')); } });
  assert.equal(instaladoEn, stage);
  for (const f of ['server/index.js', 'client/dist/index.html', 'catalogo/catalogo.json', 'catalogo/img/a/0.webp', 'alimentos/img/arroz.webp', 'alimentos/creditos.json', 'package.json', 'node_modules']) {
    assert.ok(fs.existsSync(path.join(stage, f)), f);
  }
  assert.equal(fs.readFileSync(path.join(stage, 'build-id.txt'), 'utf8'), r.buildId);
  fs.rmSync(raiz, { recursive: true, force: true });
});

test('armarStage rearma desde cero y avisa si falta la app compilada o el catálogo', () => {
  const raiz = raizFalsa();
  const stage = path.join(raiz, 'stage');
  fs.mkdirSync(stage); fs.writeFileSync(path.join(stage, 'viejo.txt'), 'x');
  armarStage({ raiz, stageDir: stage, instalarDeps: () => {} });
  assert.equal(fs.existsSync(path.join(stage, 'viejo.txt')), false);
  fs.rmSync(path.join(raiz, 'client', 'dist'), { recursive: true });
  assert.throws(() => armarStage({ raiz, stageDir: stage, instalarDeps: () => {} }), /npm run build/);
  fs.rmSync(path.join(raiz, 'dist-catalogo'), { recursive: true });
  fs.mkdirSync(path.join(raiz, 'client', 'dist'), { recursive: true }); fs.writeFileSync(path.join(raiz, 'client', 'dist', 'index.html'), 'x');
  assert.throws(() => armarStage({ raiz, stageDir: stage, instalarDeps: () => {} }), /preparar-catalogo/);
  fs.mkdirSync(path.join(raiz, 'dist-catalogo'), { recursive: true }); fs.writeFileSync(path.join(raiz, 'dist-catalogo', 'catalogo.json'), '[]');
  fs.rmSync(path.join(raiz, 'dist-alimentos'), { recursive: true });
  assert.throws(() => armarStage({ raiz, stageDir: stage, instalarDeps: () => {} }), /importar-fotos-alimentos/);
  fs.rmSync(raiz, { recursive: true, force: true });
});

test('writeBuildId escribe un id distinto en cada armado', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'migym-id-'));
  const a = writeBuildId(dir); const b = writeBuildId(dir);
  assert.notEqual(a, b);
  assert.equal(fs.readFileSync(path.join(dir, 'build-id.txt'), 'utf8'), b);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('nombreApk lleva la versión y el ABI', () => {
  assert.equal(nombreApk('0.2.0', 'arm64'), 'Rumbo-Fit-0.2.0-arm64.apk');
});

test('pickApks elige los APK firmados de arm64 y arm32 y falla si falta uno', () => {
  const files = ['app-arm64-v8a-release.apk', 'app-armeabi-v7a-release.apk', 'output-metadata.json'];
  assert.deepEqual(pickApks(files, '0.2.0'), [
    { from: 'app-arm64-v8a-release.apk', to: 'Rumbo-Fit-0.2.0-arm64.apk' },
    { from: 'app-armeabi-v7a-release.apk', to: 'Rumbo-Fit-0.2.0-arm32.apk' },
  ]);
  assert.throws(() => pickApks(['app-arm64-v8a-release-unsigned.apk'], '0.2.0'), /keystore\.properties/);
});

// --- Carrera (Task 7): chequeos estáticos del código nativo. Se quitan los comentarios antes de buscar,
// así un comentario no alcanza para que pasen; las constantes se comparan por valor numérico.
const ANDROID_MAIN = path.join(import.meta.dirname, '..', 'android', 'app', 'src', 'main');
const KT = path.join(ANDROID_MAIN, 'java', 'io', 'github', 'castiarenas', 'migym');

/** Quita comentarios `//` y `/* *\/` de Kotlin respetando strings ("…", """…""" y caracteres '…'). */
function sinComentariosKotlin(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    if (src.startsWith('"""', i)) {
      const fin = src.indexOf('"""', i + 3);
      const j = fin < 0 ? src.length : fin + 3;
      out += src.slice(i, j); i = j;
    } else if (src[i] === '"' || src[i] === "'") {
      const q = src[i];
      let j = i + 1;
      while (j < src.length && src[j] !== q && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      out += src.slice(i, j + 1); i = j + 1;
    } else if (src.startsWith('//', i)) {
      const fin = src.indexOf('\n', i);
      i = fin < 0 ? src.length : fin;
    } else if (src.startsWith('/*', i)) {
      let prof = 1; let j = i + 2;
      while (j < src.length && prof > 0) {
        if (src.startsWith('/*', j)) { prof++; j += 2; } else if (src.startsWith('*/', j)) { prof--; j += 2; } else j++;
      }
      out += ' '; i = j;
    } else { out += src[i]; i++; }
  }
  return out;
}

const sinComentariosXml = src => src.replace(/<!--[\s\S]*?-->/g, '');
const leerKt = nombre => sinComentariosKotlin(fs.readFileSync(path.join(KT, nombre), 'utf8'));

test('sinComentariosKotlin quita comentarios pero no toca los strings', () => {
  const src = 'val a = 1 // START_NOT_STICKY\n/* "datos/carreras" /* anidado */ */ val b = "http://x/*y*/" // fin\nval c = \'"\'';
  const r = sinComentariosKotlin(src);
  assert.doesNotMatch(r, /START_NOT_STICKY|datos\/carreras|anidado|fin/);
  assert.match(r, /val b = "http:\/\/x\/\*y\*\/"/);
  assert.match(r, /val c = '"'/);
});

test('el manifiesto declara los permisos de ubicación y el servicio de tipo location', () => {
  const xml = sinComentariosXml(fs.readFileSync(path.join(ANDROID_MAIN, 'AndroidManifest.xml'), 'utf8'));
  for (const p of ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_LOCATION', 'POST_NOTIFICATIONS', 'WAKE_LOCK']) {
    assert.match(xml, new RegExp(`<uses-permission\\s+android:name="android\\.permission\\.${p}"\\s*/>`), p);
  }
  const servicio = xml.match(/<service\b[^>]*android:name="\.ServicioCarrera"[^>]*>/);
  assert.ok(servicio, 'falta el <service> ServicioCarrera');
  assert.match(servicio[0], /android:foregroundServiceType="location"/);
  assert.match(servicio[0], /android:exported="false"/);
});

test('RegistroCarrera usa las mismas constantes que el servidor', async () => {
  const js = await import('../server/carreras/recorrido.js');
  const kt = leerKt('RegistroCarrera.kt');
  const valor = nombre => {
    const m = kt.match(new RegExp(`\\bconst\\s+val\\s+${nombre}\\s*(?::\\s*\\w+\\s*)?=\\s*(-?[0-9][0-9_]*(?:\\.[0-9]+)?)\\b`));
    assert.ok(m, `falta const val ${nombre}`);
    return parseFloat(m[1].replaceAll('_', ''));
  };
  for (const nombre of ['RADIO_TIERRA_M', 'PRECISION_MAX_M', 'VELOCIDAD_MAX_KMH', 'SALTOS_PARA_REINICIAR']) {
    assert.equal(typeof js[nombre], 'number', nombre);
    assert.equal(valor(nombre), js[nombre], nombre);
  }
  assert.equal(valor('VENTANA_RITMO_S'), 30);
});

test('el servicio no se reinicia solo y escribe en datos/carreras', () => {
  const servicio = leerKt('ServicioCarrera.kt');
  assert.match(servicio, /\bSTART_NOT_STICKY\b/);
  assert.doesNotMatch(servicio, /\bSTART_(?:REDELIVER_INTENT|STICKY)\b/);
  const archivo = leerKt('ArchivoCarrera.kt');
  for (const s of ['"datos/carreras"', '"en-curso-', '"carrera-']) assert.ok(archivo.includes(s), s);
});

test('MainActivity expone el puente RumboNativo solo al origen de la app y antes de cargarla', () => {
  const main = leerKt('MainActivity.kt');
  const puente = main.search(/addJavascriptInterface\(\s*PuenteCarrera\(/);
  assert.ok(puente >= 0, 'falta addJavascriptInterface(PuenteCarrera(...), ...)');
  // El objeto crudo (visible en todos los frames, también los iframes de YouTube) exige la clave;
  // window.RumboNativo lo arma un script de inicio de documento que solo corre en el origen de la app.
  assert.match(main, /addJavascriptInterface\(\s*PuenteCarrera\([^)]*\)[^,;]*,\s*"RumboNativoPuente"\s*\)/);
  assert.doesNotMatch(main, /addJavascriptInterface\([^;]*"RumboNativo"\s*\)/);
  const inicio = main.search(/addDocumentStartJavaScript\(/);
  assert.ok(inicio >= 0, 'falta WebViewCompat.addDocumentStartJavaScript');
  assert.match(main, /setOf\(\s*"http:\/\/127\.0\.0\.1:\$\{NodeRunner\.port\}"\s*\)/);
  const carga = main.search(/\.loadUrl\(/);
  assert.ok(puente < carga && inicio < carga, 'el puente y el script tienen que ir antes de loadUrl');
});

test('PuenteCarrera exige la clave en cada método y no tira excepciones al JS', () => {
  const kt = leerKt('PuenteCarrera.kt');
  const metodos = kt.match(/@JavascriptInterface\s+fun\s+\w+\([^)]*\)/g) ?? [];
  assert.equal(metodos.length, 10);
  for (const m of metodos) assert.match(m, /\(\s*clave:\s*String\?/, m);
  assert.doesNotMatch(kt, /\bthrow\b/);
});

test('NodeRunner pasa MI_GYM_IMG_ALIMENTOS apuntando a las fotos de alimentos empaquetadas', () => {
  const kt = leerKt('NodeRunner.kt');
  assert.ok(kt.includes('"MI_GYM_IMG_ALIMENTOS=${File(alimentos, "img").absolutePath}"'));
  assert.ok(kt.includes('val alimentos = File(project, "alimentos")'));
});
