import { leer as leerEstado, guardar } from '../sync/motor.js';
import { planGuardado, esAdmin } from '../plan.js';

const CLAVE = 'clases_rumbo';
const VIGENCIA_MS = 10 * 60_000;

const ID_YOUTUBE = /^[A-Za-z0-9_-]{11}$/;

const porOrden = (a, b) => (a.orden ?? 0) - (b.orden ?? 0);

function aCategoria(fila) {
  return {
    id: fila.id, nombre: fila.nombre, pro: fila.pro === true, orden: fila.orden,
    videos: (fila.clases_videos ?? [])
      .filter(v => ID_YOUTUBE.test(v.youtube_id ?? ''))
      .map(({ id, titulo, youtube_id, minutos, orden }) => ({ id, titulo, youtube_id, minutos, orden }))
      .sort(porOrden),
  };
}

function leerFoto(db) {
  try {
    const foto = JSON.parse(leerEstado(db, CLAVE));
    return Array.isArray(foto?.categorias) ? foto : null;
  } catch { return null; }
}

/**
 * Caché de las clases de Rumbo (la nube es la fuente): la foto vive en `sync_estado` y se renueva a los 10 minutos,
 * con `refrescar`, o tras `invalidar()`. Si la nube falla se sirve la última foto con `sin_conexion: true`.
 * `ahora()` devuelve Date o milisegundos.
 */
export function crearClasesRumbo({ db, cliente, ahora = () => new Date() }) {
  let invalida = false;

  return {
    invalidar() { invalida = true; },

    async leer({ refrescar = false } = {}) {
      if (!cliente) return { categorias: [], sin_conexion: false };
      const foto = leerFoto(db);
      const edad = foto ? +ahora() - Date.parse(foto.fecha) : NaN;
      const vigente = edad >= 0 && edad <= VIGENCIA_MS; // fecha futura (reloj atrasado) o ilegible: se refresca
      if (foto && vigente && !refrescar && !invalida) return { categorias: foto.categorias, sin_conexion: false };
      try {
        const categorias = (await cliente.clasesPublicas()).map(aCategoria).sort(porOrden);
        guardar(db, CLAVE, JSON.stringify({ fecha: new Date(+ahora()).toISOString(), categorias }));
        invalida = false;
        return { categorias, sin_conexion: false };
      } catch {
        return { categorias: foto?.categorias ?? [], sin_conexion: true };
      }
    },
  };
}

/** Las categorías Pro llegan sin videos (`bloqueada`) salvo con plan Pro o administrador; `cantidad` es siempre el total. */
export function aplicarCandado(categorias, { db }) {
  const abierto = planGuardado(db) === 'pro' || esAdmin(db);
  return categorias.map((c) => {
    const bloqueada = c.pro && !abierto;
    return { ...c, bloqueada, cantidad: c.videos.length, videos: bloqueada ? [] : c.videos };
  });
}
