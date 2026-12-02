import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, enviar } from './cliente'
import type { AlimentoCatalogo, CreditoFoto, DatosNutri, PerfilNutri, PlanNutri, RecetaDetalle } from './tipos'

const dos = (n: number) => String(n).padStart(2, '0')

/** Lunes de la semana de `fecha` (hora local) como 'AAAA-MM-DD': la clave de un plan. */
export function lunesDe(fecha: Date): string {
  const l = new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate())
  l.setDate(l.getDate() - ((l.getDay() + 6) % 7))
  return `${l.getFullYear()}-${dos(l.getMonth() + 1)}-${dos(l.getDate())}`
}

/** Ruta de la foto de un alimento o receta (puede no existir: la pantalla cae al ícono del grupo). */
export const fotoAlimento = (id: string) => `/img-alimentos/${id}.webp`

export function useNutriPerfil() {
  return useQuery({ queryKey: ['nutricion', 'perfil'], queryFn: () => api<PerfilNutri>('/nutricion/perfil') })
}

/** Guarda el cuestionario completo (reemplaza todo) y refresca el perfil y los planes. */
export function useGuardarNutriPerfil() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (datos: DatosNutri) => enviar<PerfilNutri>('PUT', '/nutricion/perfil', datos),
    onSuccess: perfil => {
      qc.setQueryData(['nutricion', 'perfil'], perfil)
      return Promise.all([qc.invalidateQueries({ queryKey: ['nutricion', 'plan'] }), qc.invalidateQueries({ queryKey: ['perfil'] })])
    },
  })
}

export function useCatalogoNutri(grupo?: string, q?: string) {
  return useQuery({
    queryKey: ['nutricion', 'catalogo', grupo ?? null, q ?? ''],
    queryFn: () => {
      const p = new URLSearchParams()
      if (grupo) p.set('grupo', grupo)
      if (q?.trim()) p.set('q', q.trim())
      const qs = p.toString()
      return api<AlimentoCatalogo[]>(`/nutricion/catalogo${qs ? `?${qs}` : ''}`)
    },
    staleTime: 10 * 60_000,
  })
}

/** Trae el plan de la semana; si no existe lo arma (POST sin `regenerar` devuelve el existente). 409 y 400 llegan como ErrorApi con `cuerpo`. */
export function usePlan(semana: string, habilitado = true) {
  return useQuery({
    queryKey: ['nutricion', 'plan', semana],
    queryFn: () => enviar<PlanNutri>('POST', '/nutricion/planes', { semana }),
    enabled: habilitado,
    retry: false,
    // Un plan no cambia solo: las mutaciones lo invalidan. Evita rearmarlo al volver a la ventana.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
}

/**
 * "Armar mi plan" al final del cuestionario: POST con regenerar, así un plan que ya existía esta semana se
 * rearma con las respuestas nuevas (sin plan previo, el servidor lo arma igual).
 */
export function useArmarPlan() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (semana: string) => enviar<PlanNutri>('POST', '/nutricion/planes', { semana, regenerar: true }),
    onSuccess: (plan, semana) => {
      qc.setQueryData(['nutricion', 'plan', semana], plan)
      return qc.invalidateQueries({ queryKey: ['nutricion', 'perfil'] })
    },
  })
}

/** "Armar otra versión": semilla + 1 en el servidor, reemplaza el plan de la semana. */
export function useRegenerarPlan() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (semana: string) => enviar<PlanNutri>('POST', '/nutricion/planes', { semana, regenerar: true }),
    onSuccess: (plan, semana) => {
      qc.setQueryData(['nutricion', 'plan', semana], plan)
      return qc.invalidateQueries({ queryKey: ['nutricion', 'perfil'] })
    },
  })
}

export function useReceta(id: string | undefined) {
  return useQuery({ queryKey: ['nutricion', 'receta', id], queryFn: () => api<RecetaDetalle>(`/nutricion/recetas/${encodeURIComponent(id!)}`), enabled: !!id, staleTime: 10 * 60_000 })
}

export function useCreditos() {
  return useQuery({ queryKey: ['nutricion', 'creditos'], queryFn: () => api<CreditoFoto[]>('/nutricion/creditos'), staleTime: 10 * 60_000 })
}
