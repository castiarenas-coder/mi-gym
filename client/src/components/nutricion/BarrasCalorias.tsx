import type { DiaHistorial } from '../../api/tipos'
import { fechaCorta, miles } from '../../lib/formato'
import { escala } from '../../lib/graficos'

const W = 640
const H = 220
const M = { arriba: 14, derecha: 12, abajo: 30, izquierda: 48 }
const LETRAS = ['L', 'M', 'M', 'J', 'V', 'S', 'D']

/** Calorías de una semana: un día sin anotar o futuro es un hueco (no un cero) y la meta, una línea punteada. */
export function BarrasCalorias({ dias, meta }: { dias: DiaHistorial[]; meta: number | null }) {
  const anotadas = dias.filter(d => d.anotado && !d.futuro)
  const e = escala([...anotadas.map(d => d.kcal), meta ?? 0], 4, { desdeCero: true })
  const ancho = W - M.izquierda - M.derecha
  const alto = H - M.arriba - M.abajo
  const paso = ancho / Math.max(dias.length, 1)
  const barra = Math.min(40, paso * 0.62)
  const y = (v: number) => M.arriba + alto - (v / e.max) * alto
  const desde = dias.length > 0 ? fechaCorta(dias[0].fecha) : ''

  return (
    <figure className="grafico">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Calorías por día, semana del ${desde}`} className="grafico__svg">
        {e.ticks.map(t => (
          <g key={t}>
            <line x1={M.izquierda} x2={W - M.derecha} y1={y(t)} y2={y(t)} className="grafico__guia" />
            <text x={M.izquierda - 8} y={y(t) + 4} textAnchor="end" className="grafico__texto">{miles(t)}</text>
          </g>
        ))}
        {dias.map((d, i) => {
          const cx = M.izquierda + paso * i + paso / 2
          const alta = Math.max(d.kcal > 0 ? 3 : 0, M.arriba + alto - y(d.kcal))
          return (
            <g key={d.fecha}>
              {d.anotado && !d.futuro && (
                <rect x={cx - barra / 2} y={M.arriba + alto - alta} width={barra} height={alta} rx={4} className="grafico__relleno">
                  <title>{`${fechaCorta(d.fecha)}: ${miles(d.kcal)} kcal`}</title>
                </rect>
              )}
              <text x={cx} y={H - 10} textAnchor="middle" className="grafico__texto">{LETRAS[i % 7]}</text>
            </g>
          )
        })}
        {meta !== null && (
          <line x1={M.izquierda} x2={W - M.derecha} y1={y(meta)} y2={y(meta)} strokeDasharray="6 5" className="grafico__referencia" />
        )}
      </svg>
    </figure>
  )
}
