import { Link } from 'react-router-dom'
import { Footprints } from 'lucide-react'
import { EstadoVacio } from '../../components/ui/EstadoVacio'
import { useResumenCarreras } from '../../api/carreras'
import { GraficoBarras } from '../../components/GraficoBarras'
import { fechaCorta, reloj } from '../../lib/formato'
import { distancia } from '../../lib/ritmo'

const km = (m: number) => (m / 1000).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false })
const kmEje = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 1, useGrouping: false })
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

export function TabRunning() {
  const resumen = useResumenCarreras()
  if (resumen.isPending) return <p className="aviso">Cargando tus carreras…</p>
  if (resumen.isError) return <p className="aviso aviso--error" role="alert">No pudimos cargar tus carreras.</p>
  const r = resumen.data

  if (r.total === 0) {
    return (
      <EstadoVacio
        icono={Footprints}
        titulo="Todavía no registraste carreras."
        texto="Cuando termines la primera vas a ver acá tus kilómetros por semana y tus récords."
        accion={{ texto: 'Ir a Correr', a: '/correr' }}
      />
    )
  }

  const { mejor_5k, mejor_10k, mas_larga } = r.records
  const enlace = (id: number, texto: string, fecha: string) => (
    <>
      <Link className="enlace" to={`/correr/${id}`}>{texto}</Link>
      <span className="estadistica__nota">{fechaCorta(fecha)}</span>
    </>
  )

  return (
    <>
      <section aria-label="Tu semana corriendo">
        <dl className="estadisticas estadisticas--grandes estadisticas--dos">
          <div className="estadistica"><dt>Km esta semana</dt><dd className="numero">{km(r.esta_semana.distancia_m)} km</dd></div>
          <div className="estadistica"><dt>Total de carreras</dt><dd className="numero">{r.total}</dd></div>
        </dl>
      </section>

      <section className="tarjeta" aria-labelledby="g-km">
        <h2 id="g-km" className="seccion__titulo">Kilómetros por semana</h2>
        <p className="bloque__ayuda">Últimas 12 semanas (cada semana empieza el lunes).</p>
        <GraficoBarras
          titulo="Kilómetros por semana"
          formato={kmEje}
          datos={r.semanas.map(s => ({ etiqueta: fechaCorta(s.inicio), valor: Math.round(s.distancia_m / 100) / 10, detalle: `Semana del ${fechaCorta(s.inicio)}: ${km(s.distancia_m)} km en ${plural(s.carreras, 'carrera', 'carreras')}` }))}
        />
      </section>

      <section className="tarjeta" aria-labelledby="tit-records-run">
        <h2 id="tit-records-run" className="seccion__titulo">Récords</h2>
        <dl className="estadisticas">
          <div className="estadistica">
            <dt>Mejor 5 km</dt>
            <dd>{mejor_5k ? enlace(mejor_5k.carrera_id, reloj(mejor_5k.segundos), mejor_5k.inicio) : '–'}</dd>
          </div>
          <div className="estadistica">
            <dt>Mejor 10 km</dt>
            <dd>{mejor_10k ? enlace(mejor_10k.carrera_id, reloj(mejor_10k.segundos), mejor_10k.inicio) : '–'}</dd>
          </div>
          <div className="estadistica">
            <dt>Carrera más larga</dt>
            <dd>{mas_larga ? enlace(mas_larga.carrera_id, distancia(mas_larga.distancia_m), mas_larga.inicio) : '–'}</dd>
          </div>
        </dl>
      </section>
    </>
  )
}
