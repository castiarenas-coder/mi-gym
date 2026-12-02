import { Link } from 'react-router-dom'
import { ErrorApi } from '../../api/cliente'
import { useRegenerarPlan } from '../../api/nutricion'
import type { PerfilNutri } from '../../api/tipos'
import { AVISO, BLOQUEO } from './pasos/comun'

export const AvisoFijo = () => <p className="aviso nutri-aviso">{AVISO}</p>

export const TextoBloqueo = () => (
  <section className="tarjeta bloque" role="status">
    <p className="nutri-bloqueo">{BLOQUEO}</p>
  </section>
)

const FALTA: Record<string, string> = {
  altura: 'La altura', edad: 'La edad', sexo: 'El sexo', actividad: 'La actividad física', peso: 'El peso',
  momentos: 'Las comidas que hacés en el día', cuestionario: 'Las respuestas del cuestionario',
}

export function Faltan({ faltan }: { faltan: string[] }) {
  return (
    <section className="tarjeta bloque">
      <h2 className="bloque__titulo">Nos faltan unos datos</h2>
      <p className="bloque__ayuda">Para armar tu plan necesitamos completar:</p>
      <ul className="nutri-faltan">{faltan.map(f => <li key={f}>{FALTA[f] ?? f}</li>)}</ul>
      <Link to="/nutricion/cuestionario" className="boton">Editar mis respuestas</Link>
    </section>
  )
}

/** ¿El error de un plan es el bloqueo (409)? */
export const esBloqueo = (e: unknown) => e instanceof ErrorApi && e.estado === 409
/** Si el servidor dijo qué falta (400), la lista. */
export const faltanDe = (e: unknown): string[] | null =>
  e instanceof ErrorApi && e.estado === 400 && Array.isArray(e.cuerpo?.faltan) ? (e.cuerpo!.faltan as string[]) : null

/** Todavía no hizo el cuestionario (o no aceptó el aviso). */
export const sinAviso = (p: PerfilNutri) => !p.datos.aviso_aceptado || p.faltan.includes('cuestionario')

/** Aviso de datos cambiados con el botón que arma el plan de nuevo. */
export function BannerDesactualizado({ semana }: { semana: string }) {
  const regenerar = useRegenerarPlan()
  return (
    <section className="aviso aviso--suave nutri-desactualizado" role="status">
      <p>Tus datos cambiaron. ¿Armamos el plan de nuevo?</p>
      <button type="button" className="boton" disabled={regenerar.isPending} onClick={() => regenerar.mutate(semana)}>Armar mi plan</button>
      {regenerar.isError && <p role="alert">{regenerar.error.message}</p>}
    </section>
  )
}
