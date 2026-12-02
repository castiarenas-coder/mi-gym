import { Link, useParams } from 'react-router-dom'
import { useCreditos, usePlan, useReceta } from '../../api/nutricion'
import { FotoAlimento } from '../../components/nutricion/FotoAlimento'
import { CabeceraPagina } from '../../components/ui/CabeceraPagina'
import { fechaLarga } from '../../lib/formato'
import { AvisoFijo, TextoBloqueo, esBloqueo } from './comun'
import { nombreMomento } from './Nutricion'

export function Comida() {
  const { semana = '', fecha = '', momento = '' } = useParams()
  const plan = usePlan(semana)
  const creditos = useCreditos()
  const comida = plan.data?.dias.find(d => d.fecha === fecha)?.comidas.find(c => c.momento === momento)
  // Sin receta en el catálogo (404) se muestra igual, solo sin pasos.
  const receta = useReceta(comida?.receta_id)
  const credito = comida?.foto ? creditos.data?.find(c => c.id === comida.foto) : undefined

  let cuerpo
  if (plan.isPending) cuerpo = <p className="aviso">Cargando…</p>
  else if (plan.isError) cuerpo = esBloqueo(plan.error) ? <TextoBloqueo /> : <p className="aviso aviso--error" role="alert">{plan.error.message}</p>
  else if (!comida) cuerpo = <p className="aviso">No encontramos esa comida. <Link to="/nutricion">Volver a Nutrición</Link></p>
  else {
    cuerpo = (
      <>
        <FotoAlimento id={comida.foto} credito={credito} grande />
        <p className="bloque__ayuda">{nombreMomento(comida.momento)} · {fechaLarga(fecha)}</p>
        <section className="tarjeta bloque">
          <h2 className="bloque__titulo">Ingredientes</h2>
          <ul className="nutri-ingredientes">
            {comida.items.map(i => (
              <li key={i.alimento_id}>
                <span className="nutri-ingrediente__nombre">{i.nombre}</span>
                <span>{i.porcion_texto}</span>
                <span className="bloque__ayuda">{Math.round(i.g)} g</span>
                {i.complemento && <span className="nutri-complemento">+ complemento</span>}
              </li>
            ))}
          </ul>
        </section>
        <section className="tarjeta bloque">
          <h2 className="bloque__titulo">Lo que aporta</h2>
          <p className="nutri-meta">{Math.round(comida.kcal)} kcal</p>
          <p className="bloque__ayuda">Proteína {Math.round(comida.prot)} g · Carbohidratos {Math.round(comida.carb)} g · Grasas {Math.round(comida.grasa)} g</p>
        </section>
        {receta.data && receta.data.pasos.length > 0 && (
          <section className="tarjeta bloque">
            <h2 className="bloque__titulo">Cómo se hace</h2>
            <ol className="nutri-pasos">{receta.data.pasos.map((p, k) => <li key={k}>{p}</li>)}</ol>
          </section>
        )}
      </>
    )
  }

  return (
    <div className="pagina nutri-pagina">
      <CabeceraPagina titulo={comida?.nombre ?? 'Comida'} accion={<Link to="/nutricion" className="boton boton--secundario">Volver</Link>} />
      {cuerpo}
      <AvisoFijo />
    </div>
  )
}
