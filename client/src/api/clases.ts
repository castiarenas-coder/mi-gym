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
