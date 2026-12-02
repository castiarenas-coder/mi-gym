import type { ObjetivosNutri } from '../../api/tipos'

interface Props {
  /** Lo que suma el plan del día. */
  total: { prot: number; carb: number; grasa: number }
  objetivos: ObjetivosNutri
}

const FILAS = [
  { clave: 'prot', nombre: 'Proteína', color: 'var(--acento)' },
  { clave: 'carb', nombre: 'Carbohidratos', color: 'var(--record)' },
  { clave: 'grasa', nombre: 'Grasas', color: 'var(--aviso)' },
] as const

/** Una barra por macro (SVG propio): lo que suma el día contra la meta. */
export function BarrasMacros({ total, objetivos }: Props) {
  return (
    <div className="nutri-macros">
      {FILAS.map(f => {
        const meta = objetivos[f.clave]
        const valor = Math.round(total[f.clave])
        const pct = meta > 0 ? Math.min(100, (total[f.clave] / meta) * 100) : 0
        return (
          <div className="nutri-macro" key={f.clave}>
            <span className="nutri-macro__nombre">{f.nombre}</span>
            <svg className="nutri-macro__barra" viewBox="0 0 100 8" preserveAspectRatio="none" role="img" aria-label={`${f.nombre}: ${valor} de ${meta} g`}>
              <rect x="0" y="0" width="100" height="8" rx="4" fill="var(--superficie-2)" />
              <rect x="0" y="0" width={pct} height="8" rx="4" fill={f.color} />
            </svg>
            <span className="nutri-macro__valor">{valor} / {meta} g</span>
          </div>
        )
      })}
    </div>
  )
}
