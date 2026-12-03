// Genera docs/nutricion/catalogo-revision.csv: la planilla para revisar a mano el catálogo de Nutrición
// (valores, etiquetas y foto propuesta) antes de bajar las fotos. Separador ";" y UTF-8 con BOM, para Excel.
// Uso: node scripts/planilla-nutricion.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cargarCatalogo, etiquetasReceta } from '../server/nutricion/catalogo.js';

const SALIDA = fileURLToPath(new URL('../docs/nutricion/catalogo-revision.csv', import.meta.url));
const COLUMNAS = ['id', 'nombre', 'grupo', 'porcion', 'g', 'kcal', 'prot', 'carb', 'grasa', 'tags', 'alergenos', 'fdc_id', 'revisar', 'foto_commons',
  'compra_gondola', 'compra_despensa', 'compra_factor', 'compra_unidad', 'compra_paso', 'compra_g_unidad', 'compra_ml_por_g', 'compra_nombre', 'compra_envase'];

// Excel con configuración regional argentina espera la coma decimal.
const num = (n) => String(n).replace('.', ',');
const celda = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[;"\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
const fila = (valores) => valores.map(celda).join(';');
const linkCommons = (archivo) => (archivo ? `https://commons.wikimedia.org/wiki/${encodeURI(archivo.replaceAll(' ', '_'))}` : '');

const opcional = (n) => (n === undefined ? '' : num(n));
const columnasCompra = (c) => [
  c.gondola, c.despensa ? 'si' : '', opcional(c.factor), c.unidad ?? '', opcional(c.paso), opcional(c.g_unidad), opcional(c.ml_por_g),
  c.nombre ?? '', c.envase ? `${c.envase.texto} (${c.envase.g})` : '',
];

export function armarPlanilla({ alimentos, recetas, fotos } = {}) {
  const cat = cargarCatalogo({ alimentos, recetas, fotos });
  const fotosMapa = fotos ?? JSON.parse(fs.readFileSync(new URL('../server/nutricion/fotos.json', import.meta.url), 'utf8'));
  const lineas = [fila(COLUMNAS)];
  for (const a of cat.alimentos.values()) {
    lineas.push(fila([
      a.id, a.nombre, a.grupo, a.porcion.texto, a.porcion.g,
      num(a.por100.kcal), num(a.por100.prot), num(a.por100.carb), num(a.por100.grasa),
      a.tags.join(','), a.alergenos.join(','), a.fdc_id ?? '', a.revisar ? 'si' : '',
      linkCommons(fotosMapa[a.foto]?.archivo),
      ...columnasCompra(a.compra),
    ]));
  }
  lineas.push('', fila(['receta', 'id', 'nombre', 'momentos', 'ingredientes']));
  for (const r of cat.recetas.values()) {
    const ingredientes = r.componentes.map(c => `${cat.alimentos.get(c.alimento).nombre} ${c.g_base} g`).join(', ');
    lineas.push(fila(['receta', r.id, r.nombre, r.momentos.join(','), ingredientes]));
  }
  return '﻿' + lineas.join('\r\n') + '\r\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  fs.mkdirSync(path.dirname(SALIDA), { recursive: true });
  fs.writeFileSync(SALIDA, armarPlanilla(), 'utf8');
  console.log(`Planilla escrita en ${SALIDA}`);
}
