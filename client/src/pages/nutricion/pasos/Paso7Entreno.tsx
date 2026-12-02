import type { HuecoEntreno } from '../../../api/tipos'
import { alternar, type PropsPaso } from './comun'

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
const HUECOS: { valor: HuecoEntreno; texto: string }[] = [
  { valor: 'manana', texto: 'Mañana' }, { valor: 'mediodia', texto: 'Mediodía' }, { valor: 'tarde', texto: 'Tarde' }, { valor: 'noche', texto: 'Noche' },
]

export function Paso7Entreno({ datos, cambiar }: PropsPaso) {
  const dias = datos.entreno?.dias ?? []
  const momento = datos.entreno?.momento ?? null
  return (
    <>
      <h2 className="seccion__titulo">Entrenamiento</h2>
      <p className="nutri-ayuda">Los días vienen de tus entrenamientos de los últimos 30 días. Cambialos si hace falta.</p>
      <div className="campo">
        <span className="campo__etiqueta">Días que entrenás</span>
        <div className="chips" role="group" aria-label="Días que entrenás">
          {DIAS.map((d, i) => (
            <button key={d} type="button" className={`chip${dias.includes(i) ? ' chip--activo' : ''}`} aria-pressed={dias.includes(i)}
              onClick={() => cambiar({ entreno: { dias: alternar(dias, i).sort((a, b) => a - b), momento } })}>{d}</button>
          ))}
        </div>
      </div>
      {dias.length > 0 && (
        <div className="campo">
          <span className="campo__etiqueta">¿En qué momento?</span>
          <div className="chips" role="group" aria-label="Momento del entrenamiento">
            {HUECOS.map(h => (
              <button key={h.valor} type="button" className={`chip${momento === h.valor ? ' chip--activo' : ''}`} aria-pressed={momento === h.valor} onClick={() => cambiar({ entreno: { dias, momento: h.valor } })}>{h.texto}</button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}
