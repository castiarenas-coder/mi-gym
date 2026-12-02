import type { PropsPaso } from './comun'

const TIEMPOS: { valor: 10 | 30 | null; texto: string }[] = [
  { valor: 10, texto: 'Casi nada (hasta 10 min)' },
  { valor: 30, texto: 'Un rato (hasta 30 min)' },
  { valor: null, texto: 'Me gusta cocinar (sin tope)' },
]
const PRESUPUESTOS: { valor: 1 | 2 | 3; texto: string }[] = [
  { valor: 1, texto: 'Ajustado' },
  { valor: 2, texto: 'Medio' },
  { valor: 3, texto: 'Sin drama' },
]

export function Paso6Tiempo({ datos, cambiar }: PropsPaso) {
  return (
    <>
      <h2 className="seccion__titulo">Tiempo y presupuesto</h2>
      <div className="campo">
        <span className="campo__etiqueta">Tiempo para cocinar</span>
        <div className="chips" role="group" aria-label="Tiempo para cocinar">
          {TIEMPOS.map(t => (
            <button key={String(t.valor)} type="button" className={`chip${datos.tiempo === t.valor ? ' chip--activo' : ''}`} aria-pressed={datos.tiempo === t.valor} onClick={() => cambiar({ tiempo: t.valor })}>{t.texto}</button>
          ))}
        </div>
      </div>
      <div className="campo">
        <span className="campo__etiqueta">Presupuesto</span>
        <div className="chips" role="group" aria-label="Presupuesto">
          {PRESUPUESTOS.map(p => (
            <button key={p.valor} type="button" className={`chip${datos.presupuesto === p.valor ? ' chip--activo' : ''}`} aria-pressed={datos.presupuesto === p.valor} onClick={() => cambiar({ presupuesto: p.valor })}>{p.texto}</button>
          ))}
        </div>
      </div>
    </>
  )
}
