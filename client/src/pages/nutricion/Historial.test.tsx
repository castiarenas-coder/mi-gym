import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { DiaHistorial, SemanaHistorial } from '../../api/tipos'
import { BarrasCalorias } from '../../components/nutricion/BarrasCalorias'
import { sumarDias } from '../../api/nutricion'
import { instalarApi, verApp } from '../../test/utils'

const dia = (fecha: string, kcal: number, anotado = kcal > 0): DiaHistorial =>
  ({ fecha, kcal, prot: anotado ? 100 : 0, carb: 0, grasa: 0, ml: 0, anotado, futuro: false })

function semana(lunes: string, dias: number[], extra: Partial<SemanaHistorial> = {}): SemanaHistorial {
  return {
    semana: lunes,
    meta: { kcal: 2000, prot: 120 },
    dias: dias.map((k, i) => dia(sumarDias(lunes, i), k)),
    dias_anotados: 5, dias_pasados: 7,
    promedio: { kcal: 1850, prot: 110 },
    ...extra,
  }
}

const SEMANAS: SemanaHistorial[] = [
  semana('2026-12-01', [1800, 1900, 0, 1850, 1900, 0, 1800]),
  semana('2026-11-24', [2000, 2000, 2000, 0, 0, 0, 0], { dias_anotados: 3, dias_pasados: 7, promedio: { kcal: 2000, prot: 118 } }),
]

function api(semanas: SemanaHistorial[] = SEMANAS) {
  return instalarApi((_m, url) => (url.pathname === '/api/nutricion/historial' ? { semanas } : undefined))
}

describe('Nutrición: historial semanal', () => {
  it('lista las semanas de la más nueva a la más vieja', async () => {
    api()
    verApp('/nutricion/historial')
    const a = await screen.findByText('1 al 7 dic')
    const b = screen.getByText('24 al 30 nov')
    expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('muestra días anotados, promedio de calorías con meta y proteína', async () => {
    api()
    verApp('/nutricion/historial')
    expect(await screen.findByText('5 de 7 días anotados')).toBeInTheDocument()
    expect(screen.getByText('1.850 kcal promedio · meta 2.000')).toBeInTheDocument()
    expect(screen.getByText('Proteína 110 g promedio · meta 120 g')).toBeInTheDocument()
  })

  it('usa "cerca" dentro del 10 % de la meta y "aviso" fuera', async () => {
    api([
      semana('2026-12-01', [0], { promedio: { kcal: 1850, prot: 110 } }),
      semana('2026-11-24', [0], { promedio: { kcal: 1700, prot: 110 } }),
    ])
    verApp('/nutricion/historial')
    expect(await screen.findByText('1.850 kcal promedio · meta 2.000')).toHaveClass('nutri-historial__dato--bien')
    expect(screen.getByText('1.700 kcal promedio · meta 2.000')).toHaveClass('nutri-historial__dato--aviso')
  })

  it('sin meta no muestra "meta" ni color', async () => {
    api([semana('2026-12-01', [1800], { meta: null })])
    verApp('/nutricion/historial')
    const t = await screen.findByText('1.850 kcal promedio')
    expect(t).not.toHaveClass('nutri-historial__dato--bien')
    expect(t).not.toHaveClass('nutri-historial__dato--aviso')
    expect(screen.queryByText(/meta/)).toBeNull()
  })

  it('sin promedio dice "Sin días anotados"', async () => {
    api([semana('2026-12-01', [0], { promedio: null, dias_anotados: 0 }), semana('2026-11-24', [1800])])
    verApp('/nutricion/historial')
    expect(await screen.findByText('Sin días anotados')).toBeInTheDocument()
  })

  it('sin ningún día anotado dice que todavía no anotó comidas y deja la descarga', async () => {
    api([semana('2026-12-01', [0, 0], { promedio: null, dias_anotados: 0 }), semana('2026-11-24', [0], { promedio: null, dias_anotados: 0 })])
    verApp('/nutricion/historial')
    expect(await screen.findByText('Todavía no anotaste comidas.')).toBeInTheDocument()
    expect(screen.queryByText('Sin días anotados')).toBeNull()
    expect(screen.getByRole('link', { name: 'Descargar mi registro (CSV)' })).toBeInTheDocument()
  })

  it('con al menos una semana con días anotados no muestra ese texto', async () => {
    api()
    verApp('/nutricion/historial')
    await screen.findByText('1 al 7 dic')
    expect(screen.queryByText('Todavía no anotaste comidas.')).toBeNull()
  })

  it('al tocar una semana se abre el gráfico de calorías', async () => {
    api()
    verApp('/nutricion/historial')
    const boton = (await screen.findByText('1 al 7 dic')).closest('button')!
    expect(boton).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('img', { name: /Calorías por día/ })).toBeNull()
    await userEvent.click(boton)
    expect(boton).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('img', { name: /Calorías por día/ })).toBeInTheDocument()
  })

  it('el enlace de descarga apunta al CSV de la persona', async () => {
    api()
    verApp('/nutricion/historial')
    const a = await screen.findByRole('link', { name: 'Descargar mi registro (CSV)' })
    expect(a).toHaveAttribute('href', '/api/nutricion/registro/exportar?persona=1')
    expect(a).toHaveAttribute('download')
  })
})

describe('BarrasCalorias', () => {
  it('un día sin anotar es un hueco y la meta se dibuja como línea', () => {
    const dias = [dia('2026-12-01', 1800), dia('2026-12-02', 0, false), dia('2026-12-03', 1900)]
    const { container } = render(<BarrasCalorias dias={dias} meta={2000} />)
    expect(container.querySelectorAll('rect.grafico__relleno')).toHaveLength(2)
    expect(container.querySelector('line.grafico__referencia')).not.toBeNull()
    expect(screen.getByRole('img', { name: /Calorías por día, semana del/ })).toBeInTheDocument()
  })

  it('sin meta no hay línea de referencia', () => {
    const { container } = render(<BarrasCalorias dias={[dia('2026-12-01', 1800)]} meta={null} />)
    expect(container.querySelector('.grafico__referencia')).toBeNull()
  })
})
