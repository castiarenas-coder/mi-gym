import { afterEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { ErrorApi, api } from './cliente'
import { fotoAlimento, lunesDe, usePlan } from './nutricion'

describe('lunesDe', () => {
  it('un domingo devuelve el lunes anterior', () => {
    expect(lunesDe(new Date(2026, 11, 6))).toBe('2026-11-30')
  })
  it('un lunes devuelve el mismo día y un miércoles el de esa semana', () => {
    expect(lunesDe(new Date(2026, 11, 7))).toBe('2026-12-07')
    expect(lunesDe(new Date(2026, 11, 2))).toBe('2026-11-30')
  })
  it('usa la hora local (domingo 23:30)', () => {
    expect(lunesDe(new Date(2026, 11, 6, 23, 30))).toBe('2026-11-30')
  })
})

describe('fotoAlimento', () => {
  it('arma la ruta de la imagen', () => expect(fotoAlimento('arroz-blanco')).toBe('/img-alimentos/arroz-blanco.webp'))
})

describe('errores con cuerpo', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('ErrorApi conserva el cuerpo (motivo, faltan)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Faltan datos', faltan: ['altura'] }), { status: 400 })))
    const e = (await api('/nutricion/planes').catch(x => x)) as ErrorApi
    expect(e).toBeInstanceOf(ErrorApi)
    expect(e.cuerpo).toEqual({ error: 'Faltan datos', faltan: ['altura'] })
  })
})

describe('usePlan', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('hace POST /planes con la semana y sin regenerar', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ semana: '2026-11-30', dias: [] }), { status: 201 }))
    vi.stubGlobal('fetch', f)
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { result } = renderHook(() => usePlan('2026-11-30'), { wrapper: ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/nutricion/planes')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({ semana: '2026-11-30' })
  })
  it('el plan no se vuelve a pedir solo: staleTime infinito y sin refetch al volver a la ventana', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ semana: '2026-11-30', dias: [] }), { status: 201 })))
    const qc = new QueryClient()
    const { result } = renderHook(() => usePlan('2026-11-30'), { wrapper: ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    const o = qc.getQueryCache().find({ queryKey: ['nutricion', 'plan', '2026-11-30'] })!.options as { staleTime?: number; refetchOnWindowFocus?: boolean }
    expect(o.staleTime).toBe(Infinity)
    expect(o.refetchOnWindowFocus).toBe(false)
  })
})
