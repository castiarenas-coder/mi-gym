interface Props {
  /** kcal registradas en el día. */
  kcal: number
  meta: number
  /** false en un día pasado: el texto dice "de ese día" en vez de "de hoy". */
  esHoy?: boolean
}

const R = 42
const LARGO = 2 * Math.PI * R

/** Anillo de kcal consumidas contra la meta del día (SVG propio). Pasarse de la meta usa el color de aviso. */
export function AnilloDia({ kcal, meta, esHoy = true }: Props) {
  const consumido = Math.round(kcal)
  const pasa = meta > 0 && consumido > meta
  const pct = meta > 0 ? Math.min(1, kcal / meta) : 0
  return (
    <div className="nutri-anillo">
      <svg className="nutri-anillo__svg" viewBox="0 0 100 100" role="img" aria-label={`${consumido} de ${meta} kcal`}>
        <circle cx="50" cy="50" r={R} fill="none" stroke="var(--superficie-2)" strokeWidth="9" />
        <circle
          cx="50" cy="50" r={R} fill="none" strokeWidth="9" strokeLinecap="round"
          stroke={pasa ? 'var(--aviso)' : 'var(--acento)'}
          strokeDasharray={`${pct * LARGO} ${LARGO}`} transform="rotate(-90 50 50)"
        />
      </svg>
      <div className="nutri-anillo__texto">
        <p className="nutri-meta">{`${consumido} de ${meta} kcal`}</p>
        {pasa && <p className="nutri-pasaste">{`Pasaste tu meta de ${esHoy ? 'hoy' : 'ese día'} por ${consumido - meta} kcal`}</p>}
      </div>
    </div>
  )
}
