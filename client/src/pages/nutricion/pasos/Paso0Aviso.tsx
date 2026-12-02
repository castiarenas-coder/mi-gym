import { AVISO, type PropsPaso } from './comun'

interface Props extends PropsPaso {
  /** Se pregunta por embarazo solo si el perfil dice mujer. */
  preguntaEmbarazo: boolean
}

function SiNo({ nombre, valor, alCambiar }: { nombre: string; valor: boolean | undefined; alCambiar: (v: boolean) => void }) {
  return (
    <div className="chips">
      {[{ v: true, t: 'Sí' }, { v: false, t: 'No' }].map(o => (
        <label key={o.t} className={`chip${valor === o.v ? ' chip--activo' : ''}`}>
          <input type="radio" name={nombre} className="nutri-oculto" checked={valor === o.v} onChange={() => alCambiar(o.v)} />
          {o.t}
        </label>
      ))}
    </div>
  )
}

export function PreguntaEmbarazo({ datos, cambiar }: PropsPaso) {
  const texto = '¿Estás embarazada o dando la teta?'
  return (
    <fieldset className="nutri-pregunta" aria-label={texto}>
      <legend className="campo__etiqueta">{texto}</legend>
      <SiNo nombre="embarazo" valor={datos.embarazo} alCambiar={v => cambiar({ embarazo: v })} />
    </fieldset>
  )
}

export function Paso0Aviso({ datos, cambiar, preguntaEmbarazo }: Props) {
  const texto = '¿Tenés diabetes, una enfermedad renal o un trastorno de la conducta alimentaria, actual o pasado?'
  return (
    <>
      <h2 className="seccion__titulo">Aviso y seguridad</h2>
      <p className="aviso">{AVISO}</p>
      <label className="nutri-fila">
        <input type="checkbox" checked={!!datos.aviso_aceptado} onChange={ev => cambiar({ aviso_aceptado: ev.target.checked ? (datos.aviso_aceptado ?? new Date().toISOString()) : null })} />
        <span>Entiendo</span>
      </label>
      {preguntaEmbarazo && <PreguntaEmbarazo datos={datos} cambiar={cambiar} />}
      <fieldset className="nutri-pregunta" aria-label={texto}>
        <legend className="campo__etiqueta">{texto}</legend>
        <SiNo nombre="condicion" valor={datos.condicion} alCambiar={v => cambiar({ condicion: v })} />
      </fieldset>
    </>
  )
}
