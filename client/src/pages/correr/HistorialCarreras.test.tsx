import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { CarreraItem } from '../../api/tipos'
import { instalarApi, verApp } from '../../test/utils'

const TODAS: CarreraItem[] = Array.from({ length: 230 }, (_, i) => ({
  id: 1000 - i, inicio: '2026-11-25T10:00:00.000Z', duracion_s: 1500, distancia_m: 5000, ritmo_s_km: 300, titulo: `Salida ${i}`, modo: 'libre',
}))

function api() {
  return instalarApi((metodo, url) => {
    if (metodo === 'GET' && url.pathname === '/api/carreras') {
      const limit = Number(url.searchParams.get('limit') ?? 50)
      const offset = Number(url.searchParams.get('offset') ?? 0)
      if (limit > 200) return new Response(JSON.stringify({ error: 'El límite debe estar entre 1 y 200' }), { status: 400 })
      return { total: TODAS.length, limit, offset, items: TODAS.slice(offset, offset + limit) }
    }
    return undefined
  })
}

describe('historial de carreras', () => {
  it('"Ver más" pagina con offset y acumula más de 4 páginas sin error', async () => {
    const { llamadas } = api()
    verApp('/correr/historial')
    await screen.findByText('Salida 0')
    for (const ultima of [99, 149, 199, 229]) {
      await userEvent.click(screen.getByRole('button', { name: 'Ver más' }))
      expect(await screen.findByText(`Salida ${ultima}`)).toBeInTheDocument()
    }
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByText('Salida 0')).toBeInTheDocument()
    expect(llamadas.some(l => l.ruta.includes('offset=200'))).toBe(true)
    expect(screen.queryByRole('button', { name: 'Ver más' })).not.toBeInTheDocument()
  })
})
