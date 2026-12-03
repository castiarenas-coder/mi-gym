// Catálogo de alimentos y recetas de Nutrición: JSON del repo, cargado y validado en memoria al arrancar.
// Si algo no cierra, lanza un error claro (la app no arranca y las pruebas fallan).
import fs from 'node:fs';

// Número fijo que se sube a mano cada vez que cambian los datos del catálogo.
export const VERSION_CATALOGO = 1;

export const GRUPOS = ['cereales', 'legumbres', 'verduras', 'frutas', 'lacteos', 'carnes', 'huevos', 'aceites', 'frutos_secos', 'azucares', 'bebidas'];
export const MOMENTOS = ['desayuno', 'colacion_manana', 'almuerzo', 'merienda', 'cena', 'colacion_noche'];
export const TAGS = ['vegano', 'vegetariano', 'sin_tacc', 'sin_lactosa'];
export const ALERGENOS = ['gluten', 'leche', 'huevo', 'mani', 'frutos_secos', 'pescado', 'mariscos', 'soja'];
export const CARNES = ['vaca', 'pollo', 'cerdo', 'pescado'];
export const TOLERANCIA_KCAL = 20;
export const ROLES = ['proteina', 'carbo', 'grasa', 'libre'];
export const GONDOLAS = ['verduleria', 'carniceria', 'pescaderia', 'lacteos', 'almacen', 'panaderia', 'bebidas'];
export const UNIDADES_COMPRA = ['g', 'ml', 'u'];

const leer = (nombre) => JSON.parse(fs.readFileSync(new URL(`./${nombre}.json`, import.meta.url), 'utf8'));

// Etiquetas de una receta calculadas desde sus ingredientes: tags = intersección, alergenos y carnes = unión, costo = máximo.
export function etiquetasReceta(receta, alimentos) {
  const items = receta.componentes.map(c => alimentos.get(c.alimento));
  const tags = TAGS.filter(t => items.every(a => a.tags.includes(t)));
  const alergenos = ALERGENOS.filter(al => items.some(a => a.alergenos.includes(al)));
  const carnes = CARNES.filter(c => items.some(a => a.carne === c));
  const costo = Math.max(...items.map(a => a.costo));
  return { tags, alergenos, costo, carnes };
}

// Datos para la lista de compras: góndola, conversión a crudo/comprable y redondeo. Los de despensa solo llevan góndola.
function validarCompra(a, err) {
  const c = a.compra;
  if (!c || typeof c !== 'object') { err(`${a.id}: falta compra`); return; }
  if (!GONDOLAS.includes(c.gondola)) err(`${a.id}: gondola inválida en compra (${c.gondola})`);
  if (c.nombre !== undefined && (typeof c.nombre !== 'string' || !c.nombre.trim())) err(`${a.id}: compra.nombre inválido`);
  if (c.despensa !== undefined && c.despensa !== true) err(`${a.id}: compra.despensa debe ser true`);
  if (c.despensa) {
    for (const k of ['factor', 'unidad', 'paso', 'g_unidad', 'ml_por_g', 'envase']) {
      if (c[k] !== undefined) err(`${a.id}: compra de despensa no admite ${k}`);
    }
    return;
  }
  if (!(Number.isFinite(c.factor) && c.factor >= 0.2 && c.factor <= 3)) err(`${a.id}: compra.factor debe estar entre 0,2 y 3`);
  if (!UNIDADES_COMPRA.includes(c.unidad)) err(`${a.id}: compra.unidad inválida (${c.unidad})`);
  if (!(c.paso > 0)) err(`${a.id}: compra.paso inválido`);
  if (c.unidad === 'u' && !(c.g_unidad > 0)) err(`${a.id}: compra.g_unidad requerido para unidad u`);
  if (c.g_unidad !== undefined && !(c.g_unidad > 0)) err(`${a.id}: compra.g_unidad inválido`);
  if (c.ml_por_g !== undefined && !(c.ml_por_g > 0)) err(`${a.id}: compra.ml_por_g inválido`);
  if (c.envase !== undefined && (typeof c.envase?.texto !== 'string' || !c.envase.texto.trim() || !(c.envase.g > 0))) err(`${a.id}: compra.envase inválido`);
}

function validar({ alimentos, recetas, fotos }) {
  const errores = [];
  const err = (m) => errores.push(m);
  const ids = new Map();

  for (const a of alimentos) {
    if (!a.id || typeof a.id !== 'string') { err(`alimento sin id: ${JSON.stringify(a).slice(0, 60)}`); continue; }
    if (ids.has(a.id)) err(`id repetido: ${a.id}`);
    ids.set(a.id, a);
    if (!GRUPOS.includes(a.grupo)) err(`${a.id}: grupo inválido (${a.grupo})`);
    if (!(a.porcion?.g > 0) || !a.porcion?.texto) err(`${a.id}: porción inválida`);
    if (!(a.paso_g > 0)) err(`${a.id}: paso_g inválido`);
    const p = a.por100 ?? {};
    for (const k of ['kcal', 'prot', 'carb', 'grasa', 'fibra']) {
      if (!Number.isFinite(p[k]) || p[k] < 0) err(`${a.id}: por100.${k} inválido`);
    }
    const calc = 4 * p.prot + 4 * p.carb + 9 * p.grasa;
    // ±15 %, con 20 kcal de holgura absoluta: en verduras, limón o infusiones la cuenta 4/4/9 sobrestima (solo bajo 60 kcal por 100 g)
    // (la fibra y los ácidos orgánicos aportan menos), y ahí el 15 % cae por debajo del ruido de redondeo.
    if (Math.abs(p.kcal - calc) > 0.15 * calc && (p.kcal >= 60 || Math.abs(p.kcal - calc) > TOLERANCIA_KCAL)) {
      err(`${a.id}: kcal ${p.kcal} no cierra con 4/4/9 (${calc.toFixed(0)})`);
    }
    if (![1, 2, 3].includes(a.costo)) err(`${a.id}: costo inválido`);
    if (!Array.isArray(a.tags) || a.tags.some(t => !TAGS.includes(t))) err(`${a.id}: tags inválidos`);
    if (!Array.isArray(a.alergenos) || a.alergenos.some(t => !ALERGENOS.includes(t))) err(`${a.id}: alérgenos inválidos`);
    else if (Array.isArray(a.tags)) {
      const t = a.tags; const al = a.alergenos;
      if (al.includes('gluten') && t.includes('sin_tacc')) err(`${a.id}: tiene gluten pero está marcado sin_tacc`);
      if (al.includes('leche') && (t.includes('sin_lactosa') || t.includes('vegano'))) err(`${a.id}: tiene leche pero está marcado sin_lactosa o vegano`);
      if (a.carne && (t.includes('vegetariano') || t.includes('vegano'))) err(`${a.id}: tiene carne pero está marcado vegetariano o vegano`);
      if (t.includes('vegano') && !(t.includes('vegetariano') && t.includes('sin_lactosa'))) err(`${a.id}: vegano exige vegetariano y sin_lactosa`);
      if (t.includes('vegetariano') && !t.includes('vegano') && a.id !== 'miel' && !al.includes('leche') && !al.includes('huevo')) err(`${a.id}: vegetariano no vegano sin leche ni huevo entre los alérgenos`);
    }
    if (a.carne !== null && !CARNES.includes(a.carne)) err(`${a.id}: carne inválida`);
    if (typeof a.basico !== 'boolean') err(`${a.id}: basico debe ser booleano`);
    if (a.complemento !== undefined && typeof a.complemento !== 'boolean') err(`${a.id}: complemento debe ser booleano`);
    if (a.fuente === 'usda') {
      if (!Number.isInteger(a.fdc_id)) err(`${a.id}: fuente usda sin fdc_id entero`);
    } else if (a.fuente !== 'rotulo') err(`${a.id}: fuente inválida (${a.fuente})`);
    if (a.foto && !fotos[a.foto]) err(`${a.id}: foto ${a.foto} no está en fotos.json`);
    validarCompra(a, err);
  }

  const idsRecetas = new Set();
  for (const r of recetas) {
    if (!r.id) { err('receta sin id'); continue; }
    if (idsRecetas.has(r.id)) err(`id repetido: ${r.id}`);
    idsRecetas.add(r.id);
    if (!Array.isArray(r.momentos) || !r.momentos.length || r.momentos.some(m => !MOMENTOS.includes(m))) err(`${r.id}: momentos inválidos`);
    if (!(r.minutos > 0)) err(`${r.id}: minutos inválidos`);
    if (!Array.isArray(r.pasos) || !r.pasos.length) err(`${r.id}: sin pasos`);
    if (!Array.isArray(r.componentes) || !r.componentes.length) { err(`${r.id}: sin componentes`); continue; }
    let roto = false;
    for (const c of r.componentes) {
      if (!ids.has(c.alimento)) { err(`${r.id}: el alimento ${c.alimento} no existe`); roto = true; continue; }
      if (!ROLES.includes(c.rol)) err(`${r.id}/${c.alimento}: rol inválido`);
      if (!(c.min_g > 0 && c.min_g <= c.g_base && c.g_base <= c.max_g)) err(`${r.id}/${c.alimento}: rango min_g <= g_base <= max_g inválido`);
    }
    if (r.foto && !fotos[r.foto]) err(`${r.id}: foto ${r.foto} no está en fotos.json`);
    if (!roto) {
      const costo = etiquetasReceta(r, ids).costo;
      if (r.costo !== costo) err(`${r.id}: costo ${r.costo} no coincide con el de sus ingredientes (${costo})`);
    }
  }
  if (errores.length) throw new Error(`Catálogo de nutrición inválido:\n- ${errores.join('\n- ')}`);
  return { ids };
}

export function cargarCatalogo({ alimentos, recetas, fotos } = {}) {
  const datos = {
    alimentos: alimentos ?? leer('alimentos'),
    recetas: recetas ?? leer('recetas'),
    fotos: fotos ?? leer('fotos'),
  };
  const { ids } = validar(datos);
  return {
    alimentos: ids,
    recetas: new Map(datos.recetas.map(r => [r.id, r])),
    version: VERSION_CATALOGO,
  };
}
