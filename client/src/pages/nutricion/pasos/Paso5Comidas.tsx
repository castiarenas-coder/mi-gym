import type { MomentoComida } from '../../../api/tipos'
import { MOMENTOS, momentosValidos, type PropsPaso } from './comun'

export function Paso5Comidas({ datos, cambiar }: PropsPaso) {
  const elegidos = datos.momentos ?? []
  const alternarMomento = (m: MomentoComida) => {
    const nuevo = elegidos.includes(m) ? elegidos.filter(x => x !== m) : [...elegidos, m]
    cambiar({ momentos: MOMENTOS.map(o => o.valor).filter(v => nuevo.includes(v)) })
  }
  return (
    <>
      <h2 className="seccion__titulo">Comidas por día</h2>
      <p className="nutri-ayuda">Elegí de 3 a 6 comidas, con al menos dos entre desayuno, almuerzo y cena.</p>
      <div className="nutri-lista">
        {MOMENTOS.map(m => (
          <label key={m.valor} className={`nutri-opcion${elegidos.includes(m.valor) ? ' nutri-opcion--on' : ''}`}>
            <input type="checkbox" checked={elegidos.includes(m.valor)} onChange={() => alternarMomento(m.valor)} />
            <span>{m.texto}</span>
          </label>
        ))}
      </div>
      {!momentosValidos(elegidos) && <p className="aviso aviso--suave">Elegí entre 3 y 6 comidas, con al menos dos entre desayuno, almuerzo y cena.</p>}
    </>
  )
}
