import { render, screen } from '@testing-library/react'
import { DibujoRecorrido } from './DibujoRecorrido'

describe('DibujoRecorrido', () => {
  it('dibuja una línea por tramo', () => {
    const { container } = render(<DibujoRecorrido tramos={[[[-34.6, -58.4], [-34.61, -58.41], [-34.62, -58.4]], [[-34.63, -58.39], [-34.64, -58.39]]]} />)
    expect(screen.getByRole('img', { name: 'Recorrido de la carrera' })).toBeInTheDocument()
    expect(container.querySelectorAll('polyline')).toHaveLength(2)
  })

  it('sin puntos avisa que no hay recorrido', () => {
    render(<DibujoRecorrido tramos={[]} />)
    expect(screen.getByText('No hay recorrido para dibujar.')).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })
})
