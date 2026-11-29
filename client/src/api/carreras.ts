import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, enviar } from './cliente'
import type { CarreraDetalle, ConfigCarrera, ListaCarreras, ModoCarrera, ObjetivoCarrera, PlanCarrera, ResumenCarreras } from './tipos'

export function useCarreras(limit: number) {
  return useQuery({ queryKey: ['carreras', 'lista', limit], queryFn: () => api<ListaCarreras>(`/carreras?limit=${limit}`) })
}

/** Historial paginado con offset: cada página trae `tam` carreras y se acumulan. */
export function useCarrerasPaginadas(tam: number) {
  return useInfiniteQuery({
    queryKey: ['carreras', 'lista', 'paginas', tam],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api<ListaCarreras>(`/carreras?limit=${tam}&offset=${pageParam}`),
    getNextPageParam: (ultima, todas) => {
      const cargadas = todas.reduce((n, p) => n + p.items.length, 0)
      return ultima.items.length >= tam && cargadas < ultima.total ? cargadas : undefined
    },
  })
}

export function useCarrera(id: string | undefined) {
  return useQuery({ queryKey: ['carreras', id], queryFn: () => api<CarreraDetalle>(`/carreras/${id}`), enabled: id !== undefined })
}

export function useResumenCarreras() {
  return useQuery({ queryKey: ['carreras', 'resumen'], queryFn: () => api<ResumenCarreras>('/carreras/resumen'), staleTime: 0 })
}

export function usePlanes() {
  return useQuery({ queryKey: ['carreras', 'planes'], queryFn: () => api<PlanCarrera[]>('/carreras/planes'), staleTime: 0 })
}

export interface PedidoCarrera { modo: ModoCarrera; objetivo?: ObjetivoCarrera; plan_id?: string; plan_dia?: number }

/** Pide al servidor la configuración de una carrera nueva (no guarda nada hasta que termina). */
export function useIniciarCarrera() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (p: PedidoCarrera) => enviar<ConfigCarrera>('POST', '/carreras/iniciar', p),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['carreras'] }),
  })
}

/** Importa las carreras que el servicio nativo dejó en archivos. */
export function useImportarCarreras() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => enviar<{ importadas: { uid: string; id: number }[]; descartadas: string[] }>('POST', '/carreras/importar'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['carreras'] }),
  })
}

export function useGuardarNotaCarrera() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, nota }: { id: number | string; nota: string | null }) => enviar<CarreraDetalle>('PATCH', `/carreras/${id}`, { nota }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['carreras'] }),
  })
}

export function useBorrarCarrera() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number | string) => enviar<{ ok: true }>('DELETE', `/carreras/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['carreras'] }),
  })
}
