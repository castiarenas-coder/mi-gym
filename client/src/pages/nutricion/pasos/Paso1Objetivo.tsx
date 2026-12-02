import type { ObjetivoNutri } from '../../../api/tipos'
import type { PropsPaso } from './comun'

const OBJETIVOS: { valor: ObjetivoNutri; texto: string }[] = [
  { valor: 'bajar_grasa', texto: 'Bajar grasa' },
  { valor: 'mantener', texto: 'Mantener' },
  { valor: 'ganar_musculo', texto: 'Ganar músculo' },
  { valor: 'comer_sano', texto: 'Comer más sano' },
]
const RITMOS: { valor: 0.25 | 0.5; texto: string }[] = [
  { valor: 0.25, texto: 'Tranqui (0,25 kg por semana)' },
  { valor: 0.5, texto: 'Moderado (0,5 kg por semana)' },
]

export const necesitaRitmo = (o: ObjetivoNutri | undefined) => o === 'bajar_grasa' || o === 'ganar_musculo'

export function Paso1Objetivo({ datos, cambiar }: PropsPaso) {
  return (
    <>
      <h2 className="seccion__titulo">Objetivo</h2>
      <div className="chips" role="group" aria-label="¿Qué buscás?">
        {OBJETIVOS.map(o => (
          <button key={o.valor} type="button" className={`chip${datos.objetivo === o.valor ? ' chip--activo' : ''}`} aria-pressed={datos.objetivo === o.valor}
            onClick={() => cambiar({ objetivo: o.valor, ritmo: necesitaRitmo(o.valor) ? (datos.ritmo || 0.25) : 0 })}>{o.texto}</button>
        ))}
      </div>
      {datos.objetivo === 'comer_sano' && <p className="nutri-ayuda">Usamos tus calorías de mantenimiento.</p>}
      {necesitaRitmo(datos.objetivo) && (
        <div className="chips" role="group" aria-label="Ritmo">
          {RITMOS.map(r => (
            <button key={r.valor} type="button" className={`chip${datos.ritmo === r.valor ? ' chip--activo' : ''}`} aria-pressed={datos.ritmo === r.valor} onClick={() => cambiar({ ritmo: r.valor })}>{r.texto}</button>
          ))}
        </div>
      )}
      <label className="campo">
        <span className="campo__etiqueta">Peso objetivo en kg (opcional, solo para ver tu avance)</span>
        <input className="control" inputMode="decimal" defaultValue={datos.peso_objetivo ?? ''}
          onChange={ev => {
            const t = ev.target.value.trim()
            const n = Number(t.replace(',', '.'))
            cambiar({ peso_objetivo: t !== '' && Number.isFinite(n) && n > 0 ? n : null })
          }} />
      </label>
    </>
  )
}
