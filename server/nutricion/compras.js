// Lista de compras de la semana: suma lo que pide el plan y lo convierte a lo que se compra (crudo, paso mínimo, envase).
import { normalizar } from '../normalizar.js';
import { GONDOLAS } from './catalogo.js';

export const TITULOS_GONDOLA = {
  verduleria: 'Verdulería',
  carniceria: 'Carnicería',
  pescaderia: 'Pescadería',
  lacteos: 'Lácteos y huevos',
  almacen: 'Almacén',
  panaderia: 'Panadería',
  bebidas: 'Bebidas',
};

// Alimento que el plan guardó pero ya no está en el catálogo: se compra por peso en el almacén.
const COMPRA_SIN_CATALOGO = { gondola: 'almacen', factor: 1, unidad: 'g', paso: 50 };

// Redondea ruidos de coma flotante (900 × 0,4 = 360,00000000000006) antes de pasar por ceil.
const limpio = n => Math.round(n * 1e6) / 1e6;

// Cantidad grande en kg o L con una cifra decimal, hacia arriba, coma decimal y sin ",0".
function conMagnitud(q, chica, grande) {
  if (q < 1000) return `${q} ${chica}`;
  return `${String(Math.ceil(limpio(q / 100)) / 10).replace('.', ',')} ${grande}`;
}

export function cantidadCompra(gramosPlan, alimento) {
  const c = alimento.compra;
  const x = limpio(gramosPlan * c.factor);
  let cantidad_texto, detalle_texto, enMagnitud;
  if (c.unidad === 'u') {
    const n = Math.max(1, Math.ceil(limpio(x / c.g_unidad)));
    cantidad_texto = String(n);
    enMagnitud = n * c.g_unidad;
    if (c.gondola === 'verduleria') detalle_texto = `~${Math.round(enMagnitud / 10) * 10} g`;
  } else if (c.unidad === 'ml') {
    const q = Math.max(c.paso, Math.ceil(limpio(x * (c.ml_por_g ?? 1) / c.paso)) * c.paso);
    cantidad_texto = conMagnitud(q, 'ml', 'L');
    enMagnitud = q;
  } else {
    const q = Math.max(c.paso, Math.ceil(limpio(x / c.paso)) * c.paso);
    cantidad_texto = conMagnitud(q, 'g', 'kg');
    if (/\(cocid/.test(alimento.nombre ?? '')) cantidad_texto += ' (en crudo)';
    enMagnitud = q;
  }
  if (c.envase) {
    const k = Math.ceil(limpio(enMagnitud / c.envase.g));
    detalle_texto = k === 1 ? `1 ${c.envase.texto}` : `${k} × ${c.envase.texto}`;
  }
  return detalle_texto === undefined ? { cantidad_texto } : { cantidad_texto, detalle_texto };
}

const porNombre = (a, b) => normalizar(a.nombre).localeCompare(normalizar(b.nombre));

/** `dias` es el arreglo `dias` del contenido del plan; `catalogo` un Map id → alimento. */
export function listaCompras(dias, catalogo, desde) {
  const vigentes = dias.filter(d => d.fecha >= desde);
  const suma = new Map();
  for (const d of vigentes) {
    for (const c of d.comidas) {
      for (const it of c.items) {
        const previo = suma.get(it.alimento_id);
        if (previo) previo.g += it.g;
        else suma.set(it.alimento_id, { g: it.g, nombre: it.nombre });
      }
    }
  }
  const porGondola = new Map(GONDOLAS.map(g => [g, []]));
  const despensa = [];
  for (const [alimento_id, { g, nombre: nombreItem }] of suma) {
    const a = catalogo.get(alimento_id);
    if (a?.compra.despensa) {
      despensa.push({ alimento_id, nombre: a.compra.nombre ?? a.nombre });
      continue;
    }
    const alimento = a ?? { id: alimento_id, nombre: nombreItem ?? alimento_id, compra: COMPRA_SIN_CATALOGO };
    porGondola.get(alimento.compra.gondola).push({
      alimento_id, nombre: alimento.compra.nombre ?? alimento.nombre,
      ...cantidadCompra(g, alimento), gramos_plan: Math.round(g),
    });
  }
  return {
    dias: vigentes.length,
    gondolas: GONDOLAS.filter(g => porGondola.get(g).length)
      .map(g => ({ gondola: g, titulo: TITULOS_GONDOLA[g], items: porGondola.get(g).sort(porNombre) })),
    despensa: despensa.sort(porNombre),
  };
}
