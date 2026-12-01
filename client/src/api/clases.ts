import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, enviar } from './cliente'
import type { RespuestaClases } from './tipos'

export function useClases() {
  return useQuery({ queryKey: ['clases'], queryFn: () => api<RespuestaClases>('/clases'), staleTime: 0 })
}

export interface DatosClase { link: string; titulo: string; minutos: number | null }

function useMutacion<V, R = unknown>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: ['clases'] }) })
}

/** Crea (sin `id`) o edita (con `id`) una clase propia. `categoria_ref` solo hace falta al crear o mover. */
export function useGuardarClasePropia() {
  return useMutacion(({ id, ...datos }: { id?: string; categoria_ref?: string; link?: string; titulo?: string; minutos?: number | null }) =>
    id ? enviar('PATCH', `/clases/mias/clases/${encodeURIComponent(id)}`, datos) : enviar('POST', '/clases/mias/clases', datos))
}

export function useBorrarClasePropia() {
  return useMutacion((id: string) => enviar('DELETE', `/clases/mias/clases/${encodeURIComponent(id)}`))
}

export function useGuardarCategoriaPropia() {
  return useMutacion(({ id, nombre }: { id?: string; nombre: string }) =>
    id ? enviar('PATCH', `/clases/mias/categorias/${encodeURIComponent(id)}`, { nombre }) : enviar('POST', '/clases/mias/categorias', { nombre }))
}

export function useBorrarCategoriaPropia() {
  return useMutacion((id: string) => enviar('DELETE', `/clases/mias/categorias/${encodeURIComponent(id)}`))
}

/** Título público del video, o null si YouTube no lo da. */
export async function tituloDeVideo(id: string): Promise<string | null> {
  const r = await api<{ titulo: string | null }>(`/clases/youtube/${encodeURIComponent(id)}`)
  return r.titulo
}

const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com'])
const ID = /^[A-Za-z0-9_-]{11}$/

/** Misma regla que el servidor: saca el id de 11 caracteres de un link de YouTube, o null. */
export function idDeYoutube(texto: string): string | null {
  let t = texto.trim()
  if (!t) return null
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) t = `https://${t}`
  let u: URL
  try { u = new URL(t) } catch { return null }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  const host = u.hostname.toLowerCase()
  if (!HOSTS.has(host)) return null
  let candidato: string | null | undefined
  if (host === 'youtu.be') candidato = u.pathname.split('/')[1]
  else if (u.pathname === '/watch') candidato = u.searchParams.get('v')
  else {
    const m = /^\/(shorts|embed|live)\/([^/]+)/.exec(u.pathname)
    candidato = m?.[2]
  }
  return candidato && ID.test(candidato) ? candidato : null
}

export const urlBusqueda = (texto: string) => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(texto)
export const miniatura = (id: string) => 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg'

/** Mutaciones del administrador sobre las clases de Rumbo. El servidor ya renueva su caché: basta invalidar ['clases']. */
export function useAdminClases() {
  const qc = useQueryClient()
  const alTerminar = () => qc.invalidateQueries({ queryKey: ['clases'] })
  const base = '/clases/rumbo'
  const idc = encodeURIComponent
  const crearCategoria = useMutation({ mutationFn: (d: { nombre: string; pro: boolean }) => enviar('POST', `${base}/categorias`, d), onSuccess: alTerminar })
  const editarCategoria = useMutation({
    mutationFn: ({ id, cambios }: { id: string; cambios: { nombre?: string; pro?: boolean; orden?: number } }) => enviar('PATCH', `${base}/categorias/${idc(id)}`, cambios),
    onSuccess: alTerminar,
  })
  const borrarCategoria = useMutation({ mutationFn: (id: string) => enviar('DELETE', `${base}/categorias/${idc(id)}`), onSuccess: alTerminar })
  const crearVideo = useMutation({
    mutationFn: (d: { categoria_id: string; link: string; titulo: string; minutos: number | null }) => enviar('POST', `${base}/videos`, d),
    onSuccess: alTerminar,
  })
  const editarVideo = useMutation({
    mutationFn: ({ id, cambios }: { id: string; cambios: { titulo?: string; minutos?: number | null; orden?: number; link?: string } }) => enviar('PATCH', `${base}/videos/${idc(id)}`, cambios),
    onSuccess: alTerminar,
  })
  const borrarVideo = useMutation({ mutationFn: (id: string) => enviar('DELETE', `${base}/videos/${idc(id)}`), onSuccess: alTerminar })

  /**
   * Fija el orden de una lista: un PATCH por elemento, uno tras otro, con orden = su posición nueva (0..n-1).
   * GET no trae el `orden` real, así que se renumera todo; si uno falla a medias, el próximo reordenamiento lo corrige.
   */
  const reordenar = async (tipo: 'categorias' | 'videos', ids: string[]) => {
    const mut = tipo === 'categorias' ? editarCategoria : editarVideo
    try {
      for (let i = 0; i < ids.length; i++) await mut.mutateAsync({ id: ids[i], cambios: { orden: i } })
    } finally { await alTerminar() }
  }
  return { crearCategoria, editarCategoria, borrarCategoria, crearVideo, editarVideo, borrarVideo, reordenar }
}
