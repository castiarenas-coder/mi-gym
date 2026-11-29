import { render, screen } from '@testing-library/react'
import { DibujoRecorrido } from './DibujoRecorrido'

describe('DibujoRecorrido', () => {
  it('dibuja una línea por tramo', () => {
    const { container } = render(<DibujoRecorrido tramos={[[[-34.6, -58.4], [-34.61, -58.41], [-34.62, -58.4]], [[-34.63, -58.39], [-34.64, -58.39]]]} />)
    expect(screen.getByRole('img', { name: 'Recorrido de la carrera' })).toBeInTheDocument()
    expect(container.querySelectorAll('polyline')).toHaveLength(2)
  })

  it('salida y llegada se distinguen sin color: círculo y cuadrado, con leyenda', () => {
    const { container } = render(<DibujoRecorrido tramos={[[[-34.6, -58.4], [-34.61, -58.41]]]} />)
    expect(container.querySelector('circle.recorrido__salida')).not.toBeNull()
    expect(container.querySelector('rect.recorrido__llegada')).not.toBeNull()
    expect(screen.getByText('Salida')).toBeInTheDocument()
    expect(screen.getByText('Llegada')).toBeInTheDocument()
  })

  it('sin puntos avisa que no hay recorrido', () => {
    render(<DibujoRecorrido tramos={[]} />)
    expect(screen.getByText('No hay recorrido para dibujar.')).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })
})
