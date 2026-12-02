import type { Perfil } from '../../../api/tipos'
import { PreguntaEmbarazo } from './Paso0Aviso'
import type { PropsPaso } from './comun'

export interface Cuerpo { altura: string; edad: string; sexo: string; actividad: string; peso: string }

export const ACTIVIDADES: { valor: NonNullable<Perfil['actividad']>; texto: string }[] = [
  { valor: 'sedentario', texto: 'Sedentario (casi sin ejercicio)' },
  { valor: 'ligero', texto: 'Ligero (1 a 3 días por semana)' },
  { valor: 'moderado', texto: 'Moderado (3 a 5 días por semana)' },
  { valor: 'intenso', texto: 'Intenso (6 a 7 días por semana)' },
  { valor: 'muy_intenso', texto: 'Muy intenso (doble turno o trabajo físico)' },
]

interface Props extends PropsPaso {
  cuerpo: Cuerpo
  cambiarCuerpo: (parcial: Partial<Cuerpo>) => void
  /** Si el sexo recién se supo acá, la pregunta de embarazo no se hizo en el primer paso. */
  preguntarEmbarazo: boolean
  /** El perfil tiene fecha de nacimiento: la edad sale de ahí, y si se cambia, la fecha se borra. */
  conFechaNacimiento?: boolean
}

export function Paso2Cuerpo({ datos, cambiar, cuerpo, cambiarCuerpo, preguntarEmbarazo, conFechaNacimiento = false }: Props) {
  return (
    <>
      <h2 className="seccion__titulo">Tus datos</h2>
      <p className="nutri-ayuda">Lo que falte lo guardamos en tu perfil, así la calculadora de Progreso queda al día.</p>
      <div className="grilla-campos">
        <label className="campo">
          <span className="campo__etiqueta">Altura (cm)</span>
          <input className="control" inputMode="decimal" value={cuerpo.altura} onChange={ev => cambiarCuerpo({ altura: ev.target.value })} />
        </label>
        <label className="campo">
          <span className="campo__etiqueta">Edad (años)</span>
          <input className="control" inputMode="numeric" value={cuerpo.edad} onChange={ev => cambiarCuerpo({ edad: ev.target.value })} />
        </label>
        <label className="campo">
          <span className="campo__etiqueta">Peso (kg)</span>
          <input className="control" inputMode="decimal" value={cuerpo.peso} onChange={ev => cambiarCuerpo({ peso: ev.target.value })} />
        </label>
        <label className="campo">
          <span className="campo__etiqueta">Sexo</span>
          <select className="control" value={cuerpo.sexo} onChange={ev => cambiarCuerpo({ sexo: ev.target.value })}>
            <option value="">Elegí una opción</option>
            <option value="hombre">Hombre</option>
            <option value="mujer">Mujer</option>
          </select>
        </label>
      </div>
      <label className="campo">
        <span className="campo__etiqueta">Actividad física</span>
        <select className="control" value={cuerpo.actividad} onChange={ev => cambiarCuerpo({ actividad: ev.target.value })}>
          <option value="">Elegí una opción</option>
          {ACTIVIDADES.map(a => <option key={a.valor} value={a.valor}>{a.texto}</option>)}
        </select>
      </label>
      {conFechaNacimiento && <p className="nutri-ayuda">Tu edad sale de tu fecha de nacimiento. Si la cambiás, guardamos la edad nueva y se borra esa fecha.</p>}
      {preguntarEmbarazo && cuerpo.sexo === 'mujer' && <PreguntaEmbarazo datos={datos} cambiar={cambiar} />}
    </>
  )
}
