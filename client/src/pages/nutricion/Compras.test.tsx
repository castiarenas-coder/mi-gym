import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ListaCompras } from '../../api/tipos'
import { lunesDe, sumarDias } from '../../api/nutricion'
import { hoyLocal } from '../../lib/formato'
import { instalarApi, verApp } from '../../test/utils'

const SEMANA = lunesDe(new Date())
const CLAVE = `rf-nutri-compras-1-${SEMANA}`

const LISTA: ListaCompras = {
  semana: SEMANA, desde: SEMANA, dias: 7,
  gondolas: [
    { gondola: 'almacen', titulo: 'Almacén', items: [
      { alimento_id: 'arroz-blanco', nombre: 'Arroz', cantidad_texto: '1 paquete de 1 kg', gramos_plan: 800 },
      { alimento_id: 'fideos', nombre: 'Fideos', cantidad_texto: '500 g', gramos_plan: 500 },
    ] },
    { gondola: 'carniceria', titulo: 'Carnicería', items: [
      { alimento_id: 'pollo', nombre: 'Pollo', cantidad_texto: '400 g', detalle_texto: '(en crudo)', gramos_plan: 400 },
    ] },
  ],
  despensa: [{ alimento_id: 'sal', nombre: 'Sal' }],
}

function api(respuesta: unknown = LISTA) {
  return instalarApi((_m, url) => (url.pathname === '/api/nutricion/compras' ? respuesta : undefined))
}
const pedidos = (l: { ruta: string }[]) => l.filter(x => x.ruta.startsWith('/api/nutricion/compras')).map(x => x.ruta)

describe('Nutrición: lista de compras', () => {
  beforeEach(() => localStorage.clear())

  it('la semana actual pide desde hoy y "Toda la semana" pide desde el lunes', async () => {
    const { llamadas } = api()
    verApp('/nutricion/compras')
    await screen.findByText('Almacén')
    expect(pedidos(llamadas)).toContain(`/api/nutricion/compras?semana=${SEMANA}&desde=${hoyLocal()}`)
    await userEvent.click(screen.getByRole('button', { name: 'Toda la semana' }))
    await waitFor(() => expect(pedidos(llamadas)).toContain(`/api/nutricion/compras?semana=${SEMANA}&desde=${SEMANA}`))
  })

  it('si pasa la medianoche con la página abierta, "Desde hoy" pide desde el día nuevo', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const antes = new Date(); antes.setHours(23, 59, 0, 0)
      vi.setSystemTime(antes)
      const hoy = hoyLocal()
      const { llamadas } = api()
      verApp('/nutricion/compras')
      await screen.findByText('Almacén')
      expect(pedidos(llamadas).some(r => r.endsWith(`desde=${hoy}`))).toBe(true)
      vi.setSystemTime(new Date(antes.getTime() + 2 * 60000))
      const manana = sumarDias(hoy, 1)
      expect(hoyLocal()).toBe(manana)
      act(() => { window.dispatchEvent(new Event('focus')) })
      await waitFor(() => expect(pedidos(llamadas).some(r => r.endsWith(`desde=${manana}`))).toBe(true))
    } finally { vi.useRealTimers() }
  })

  it('con otra semana no hay interruptor y se pide desde esa semana', async () => {
    const otra = sumarDias(SEMANA, 7)
    const { llamadas } = api({ ...LISTA, semana: otra, desde: otra })
    verApp(`/nutricion/compras?semana=${otra}`)
    await screen.findByText('Almacén')
    expect(pedidos(llamadas)).toEqual([`/api/nutricion/compras?semana=${otra}&desde=${otra}`])
    expect(screen.queryByRole('button', { name: 'Toda la semana' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Desde hoy' })).toBeNull()
  })

  it('muestra góndolas, cantidades, detalle y "Seguro ya tenés"', async () => {
    api()
    verApp('/nutricion/compras')
    expect(await screen.findByText('Carnicería')).toBeInTheDocument()
    expect(screen.getByText('1 paquete de 1 kg')).toBeInTheDocument()
    expect(screen.getByText(/400 g/)).toBeInTheDocument()
    expect(screen.getByText(/\(en crudo\)/)).toBeInTheDocument()
    const despensa = screen.getByText('Seguro ya tenés').closest('section')!
    expect(within(despensa).getByText('Sal')).toBeInTheDocument()
    expect(screen.getByText('Cantidades aproximadas para tu plan. Revisá lo que ya tenés.')).toBeInTheDocument()
  })

  it('tildar guarda el id, baja el item al final con tachado y persiste al volver a montar', async () => {
    api()
    const { unmount } = verApp('/nutricion/compras')
    await userEvent.click(await screen.findByRole('checkbox', { name: /Arroz/ }))
    expect(JSON.parse(localStorage.getItem(CLAVE)!)).toEqual(['arroz-blanco'])
    const seccion = screen.getByText('Almacén').closest('section')!
    const filas = within(seccion).getAllByRole('listitem')
    expect(filas[filas.length - 1]).toHaveClass('nutri-compra--tildada')
    expect(filas[filas.length - 1]).toHaveTextContent('Arroz')
    unmount()
    verApp('/nutricion/compras')
    expect(await screen.findByRole('checkbox', { name: /Arroz/ })).toBeChecked()
  })

  it('"Destildar todo" borra la clave', async () => {
    localStorage.setItem(CLAVE, JSON.stringify(['arroz-blanco', 'pollo']))
    api()
    verApp('/nutricion/compras')
    expect(await screen.findByRole('checkbox', { name: /Pollo/ })).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Destildar todo' }))
    expect(localStorage.getItem(CLAVE)).toBeNull()
    expect(screen.getByRole('checkbox', { name: /Pollo/ })).not.toBeChecked()
  })

  it('un JSON roto o ids que no están en la lista no rompen nada', async () => {
    localStorage.setItem(CLAVE, '{roto')
    api()
    const { unmount } = verApp('/nutricion/compras')
    expect(await screen.findByRole('checkbox', { name: /Arroz/ })).not.toBeChecked()
    unmount()
    localStorage.setItem(CLAVE, JSON.stringify(['no-esta']))
    verApp('/nutricion/compras')
    expect(await screen.findByRole('checkbox', { name: /Arroz/ })).not.toBeChecked()
    expect(screen.getAllByRole('checkbox').every(c => !(c as HTMLInputElement).checked)).toBe(true)
  })

  it('un 404 muestra el aviso con enlace a Hoy', async () => {
    instalarApi((_m, url) => url.pathname === '/api/nutricion/compras'
      ? new Response(JSON.stringify({ error: 'Todavía no armaste el plan de esa semana' }), { status: 404, headers: { 'Content-Type': 'application/json' } })
      : undefined)
    verApp('/nutricion/compras')
    expect(await screen.findByText(/Todavía no armaste el plan de esta semana/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ir a Hoy' })).toHaveAttribute('href', '/nutricion')
  })

  it('otro error muestra su mensaje', async () => {
    instalarApi((_m, url) => url.pathname === '/api/nutricion/compras'
      ? new Response(JSON.stringify({ error: 'Se rompió todo' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
      : undefined)
    verApp('/nutricion/compras')
    expect(await screen.findByRole('alert')).toHaveTextContent('Se rompió todo')
  })
})
