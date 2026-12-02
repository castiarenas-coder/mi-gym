import { Link, useParams } from 'react-router-dom'
import { lunesDe, useCreditos, usePlan, useReceta } from '../../api/nutricion'
import { FotoAlimento } from '../../components/nutricion/FotoAlimento'
import { CabeceraPagina } from '../../components/ui/CabeceraPagina'
import { fechaLarga } from '../../lib/formato'
import { AvisoFijo, Faltan, TextoBloqueo, esBloqueo, faltanDe } from './comun'
import { MOMENTOS } from './pasos/comun'
import { nombreMomento } from './Nutricion'

function diaDeSemana(lunes: string, i: number) {
  const [a, m, d] = lunes.split('-').map(Number)
  const f = new Date(a, m - 1, d + i)
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
}

export function Comida() {
  const { semana = '', fecha = '', momento = '' } = useParams()
  // Solo se ve la semana actual: con un enlace raro no se llama a la API (un POST armaría un plan de otra semana).
  const actual = lunesDe(new Date())
  const valido = semana === actual && MOMENTOS.some(m => m.valor === momento) && Array.from({ length: 7 }, (_, i) => diaDeSemana(actual, i)).includes(fecha)
  const plan = usePlan(semana, valido)
  const creditos = useCreditos()
  const comida = plan.data?.dias.find(d => d.fecha === fecha)?.comidas.find(c => c.momento === momento)
  // Sin receta en el catálogo (404) se muestra igual, solo sin pasos.
  const receta = useReceta(comida?.receta_id)
  const credito = comida?.foto ? creditos.data?.find(c => c.id === comida.foto) : undefined

  let cuerpo
  if (!valido) cuerpo = <p className="aviso">No encontramos esa comida. <Link to="/nutricion">Volver a Nutrición</Link></p>
  else if (plan.isPending) cuerpo = <p className="aviso">Cargando…</p>
  else if (plan.isError) cuerpo = esBloqueo(plan.error) ? <TextoBloqueo /> : faltanDe(plan.error) ? <Faltan faltan={faltanDe(plan.error)!} /> : <p className="aviso aviso--error" role="alert">{plan.error.message}</p>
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
                {/* Si la porción casera ya está en gramos ("50 g"), no se repite. */}
                {i.porcion_texto.trim() !== `${Math.round(i.g)} g` && <span className="bloque__ayuda">{Math.round(i.g)} g</span>}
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
