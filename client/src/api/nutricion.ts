import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, enviar } from './cliente'
import type { AlimentoCatalogo, AlimentoPropio, CreditoFoto, DatosNutri, DatosPropio, ListaCompras, SemanaHistorial, NuevoRegistro, OpcionCambio, PerfilNutri, PlanNutri, RecetaDetalle, Registro, RegistroDia } from './tipos'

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

/** La lista de compras y el historial (metas) salen del plan y del perfil: si ellos cambian, hay que pedirlos de nuevo. */
const refrescarDerivados = (qc: QueryClient) => Promise.all([qc.invalidateQueries({ queryKey: ['nutricion', 'compras'] }), qc.invalidateQueries({ queryKey: ['nutricion', 'historial'] })])

/** Guarda el cuestionario completo (reemplaza todo) y refresca el perfil, los planes y lo que sale de ellos. */
export function useGuardarNutriPerfil() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (datos: DatosNutri) => enviar<PerfilNutri>('PUT', '/nutricion/perfil', datos),
    onSuccess: perfil => {
      qc.setQueryData(['nutricion', 'perfil'], perfil)
      return Promise.all([qc.invalidateQueries({ queryKey: ['nutricion', 'plan'] }), qc.invalidateQueries({ queryKey: ['perfil'] }), refrescarDerivados(qc)])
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
      return Promise.all([qc.invalidateQueries({ queryKey: ['nutricion', 'perfil'] }), refrescarDerivados(qc)])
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
      return Promise.all([qc.invalidateQueries({ queryKey: ['nutricion', 'perfil'] }), refrescarDerivados(qc)])
    },
  })
}

export function useReceta(id: string | undefined) {
  return useQuery({ queryKey: ['nutricion', 'receta', id], queryFn: () => api<RecetaDetalle>(`/nutricion/recetas/${encodeURIComponent(id!)}`), enabled: !!id, staleTime: 10 * 60_000 })
}

export function useCreditos() {
  return useQuery({ queryKey: ['nutricion', 'creditos'], queryFn: () => api<CreditoFoto[]>('/nutricion/creditos'), staleTime: 10 * 60_000 })
}

/** Suma `n` días (hora local) a una fecha 'AAAA-MM-DD'. */
export function sumarDias(fecha: string, n: number): string {
  const [a, m, d] = fecha.split('-').map(Number)
  const f = new Date(a, m - 1, d + n)
  return `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}`
}

// ---- Registro de comidas ----
export function useRegistro(fecha: string) {
  return useQuery({
    queryKey: ['nutricion', 'registro', fecha],
    queryFn: () => api<RegistroDia>(`/nutricion/registro?fecha=${encodeURIComponent(fecha)}`),
  })
}

const refrescarRegistro = (qc: QueryClient) => Promise.all([qc.invalidateQueries({ queryKey: ['nutricion', 'registro'] }), qc.invalidateQueries({ queryKey: ['nutricion', 'historial'] })])

export function useRegistrar() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (cuerpo: NuevoRegistro) => enviar<Registro>('POST', '/nutricion/registro', cuerpo),
    onSuccess: () => refrescarRegistro(qc),
  })
}

export function useBorrarRegistro() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (uid: string) => enviar<void>('DELETE', `/nutricion/registro/${encodeURIComponent(uid)}`),
    onSuccess: () => refrescarRegistro(qc),
  })
}

/** Opciones para cambiar una comida del plan (hasta 3 recetas equivalentes). */
export function useCambios(semana: string, fecha: string, momento: string, habilitado: boolean) {
  return useQuery({
    queryKey: ['nutricion', 'cambios', semana, fecha, momento],
    queryFn: () => api<{ opciones: OpcionCambio[] }>(`/nutricion/cambios?semana=${semana}&fecha=${fecha}&momento=${momento}`),
    enabled: habilitado,
    retry: false,
  })
}

// ---- Alimentos libres ("Mis alimentos") ----
export function usePropios() {
  return useQuery({ queryKey: ['nutricion', 'propios'], queryFn: () => api<AlimentoPropio[]>('/nutricion/propios') })
}

export function useGuardarPropio() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ uid, ...datos }: Partial<DatosPropio> & { uid?: string }) =>
      uid ? enviar<AlimentoPropio>('PATCH', `/nutricion/propios/${encodeURIComponent(uid)}`, datos) : enviar<AlimentoPropio>('POST', '/nutricion/propios', datos),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['nutricion', 'propios'] }),
  })
}

export function useBorrarPropio() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (uid: string) => enviar<void>('DELETE', `/nutricion/propios/${encodeURIComponent(uid)}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['nutricion', 'propios'] }),
  })
}

/** Lista de compras de la semana (opcionalmente solo desde `desde`). 404 si todavía no hay plan; 409/400 como /cambios. */
export function useCompras(semana: string, desde: string) {
  return useQuery({
    queryKey: ['nutricion', 'compras', semana, desde],
    queryFn: () => api<ListaCompras>(`/nutricion/compras?semana=${semana}&desde=${desde}`),
    retry: false,
  })
}

/** Resumen por semana (la más nueva primero) de lo que se anotó. */
export function useHistorial(semanas = 8) {
  return useQuery({
    queryKey: ['nutricion', 'historial', semanas],
    queryFn: () => api<{ semanas: SemanaHistorial[] }>(`/nutricion/historial?semanas=${semanas}`),
  })
}

/** Descarga del registro completo en CSV (el servidor lo manda como adjunto). */
export const urlExportarRegistro = (personaId: number) => `/api/nutricion/registro/exportar?persona=${personaId}`
