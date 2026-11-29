interface Props {
  /** Un arreglo de [lat, lon] por tramo. */
  tramos: [number, number][][]
  titulo?: string
}

const W = 320
const H = 240
const MARGEN = 16
const R = Math.PI / 180

/** Recorrido en SVG sin mapa: proyección plana x = lon·cos(lat0), y = -lat, escalada al cuadro conservando la proporción. */
export function DibujoRecorrido({ tramos, titulo = 'Recorrido de la carrera' }: Props) {
  const validos = tramos.filter(t => t.length > 0)
  if (validos.length === 0) return <p className="aviso">No hay recorrido para dibujar.</p>

  const todos = validos.flat()
  const lat0 = todos.reduce((s, p) => s + p[0], 0) / todos.length
  const k = Math.cos(lat0 * R)
  const proyectar = ([lat, lon]: [number, number]) => ({ x: lon * k, y: -lat })
  const pr = validos.map(t => t.map(proyectar))
  const xs = pr.flat().map(p => p.x)
  const ys = pr.flat().map(p => p.y)
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  const ancho = Math.max(...xs) - minX
  const alto = Math.max(...ys) - minY
  const escala = Math.min((W - 2 * MARGEN) / (ancho || 1), (H - 2 * MARGEN) / (alto || 1))
  const dx = (W - ancho * escala) / 2
  const dy = (H - alto * escala) / 2
  const aPantalla = (p: { x: number; y: number }) => ({ x: dx + (p.x - minX) * escala, y: dy + (p.y - minY) * escala })
  const lineas = pr.map(t => t.map(aPantalla))
  const salida = lineas[0][0]
  const llegada = lineas[lineas.length - 1].at(-1)!

  return (
    <figure className="recorrido">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={titulo} className="recorrido__svg">
        {lineas.map((t, i) => (
          <polyline key={i} points={t.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} className="recorrido__linea" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        ))}
        <circle cx={salida.x} cy={salida.y} r={6} className="recorrido__salida" />
        <rect x={llegada.x - 6} y={llegada.y - 6} width={12} height={12} className="recorrido__llegada" />
      </svg>
      <figcaption className="recorrido__leyenda">
        <span><span className="recorrido__marca recorrido__marca--salida" aria-hidden />Salida</span>
        <span><span className="recorrido__marca recorrido__marca--llegada" aria-hidden />Llegada</span>
      </figcaption>
    </figure>
  )
}
