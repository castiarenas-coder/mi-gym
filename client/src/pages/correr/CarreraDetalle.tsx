import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Trash2, Trophy } from 'lucide-react'
import { useBorrarCarrera, useCarrera, useGuardarNotaCarrera } from '../../api/carreras'
import type { CarreraDetalle as Detalle, RecordCarrera } from '../../api/tipos'
import { ConfirmarDialogo } from '../../components/ConfirmarDialogo'
import { DibujoRecorrido } from '../../components/DibujoRecorrido'
import { GraficoBarras } from '../../components/GraficoBarras'
import { CabeceraPagina } from '../../components/ui/CabeceraPagina'
import { fechaLarga, hora, reloj } from '../../lib/formato'
import { distancia, ritmo, ritmoDe } from '../../lib/ritmo'

function textoRecord(r: RecordCarrera): { principal: string; antes: string | null } {
  if (r.tipo === 'larga') {
    return { principal: `¡Récord! Tu carrera más larga: ${distancia(r.valor)}`, antes: r.anterior === null ? null : `Antes: ${distancia(r.anterior)}` }
  }
  return { principal: `¡Récord! Mejor ${r.tipo === '5k' ? '5' : '10'} km: ${reloj(r.valor)}`, antes: r.anterior === null ? null : `Antes: ${reloj(r.anterior)}` }
}

function Contenido({ c }: { c: Detalle }) {
  const navigate = useNavigate()
  const guardar = useGuardarNotaCarrera()
  const borrar = useBorrarCarrera()
  const [nota, setNota] = useState(c.nota ?? '')
  const [confirmando, setConfirmando] = useState(false)

  const datos = c.parciales.flatMap(p => {
    const v = ritmoDe(p.duracion_s, p.distancia_m)
    if (v === null) return []
    const parcial = p.distancia_m < 1000 ? ` (${Math.round(p.distancia_m)} m)` : ''
    return [{ etiqueta: String(p.km), valor: v, detalle: `Kilómetro ${p.km}${parcial}: ${ritmo(v)}` }]
  })

  return (
    <div className="pagina">
      <Link to="/correr" className="volver">Volver a Correr</Link>
      <div>
        <CabeceraPagina titulo={c.titulo} />
        <p className="bloque__ayuda">{fechaLarga(c.inicio)} · {hora(c.inicio)}</p>
      </div>

      <section className="tarjeta resumen-carrera" aria-label="Resumen de la carrera">
        <div className="resumen-carrera__dato"><span className="resumen-carrera__etiqueta">Tiempo</span><span className="numero resumen-carrera__valor">{reloj(c.duracion_s)}</span></div>
        <div className="resumen-carrera__dato"><span className="resumen-carrera__etiqueta">Distancia</span><span className="numero resumen-carrera__valor">{distancia(c.distancia_m)}</span></div>
        <div className="resumen-carrera__dato"><span className="resumen-carrera__etiqueta">Ritmo promedio</span><span className="numero resumen-carrera__valor">{ritmo(c.ritmo_s_km)}</span></div>
      </section>

      {c.records.length > 0 && (
        <ul className="records-carrera">
          {c.records.map(r => {
            const t = textoRecord(r)
            return (
              <li key={r.tipo} className="records-carrera__item">
                <Trophy size={20} aria-hidden />
                <strong>{t.principal}</strong>
                {t.antes && <span className="records-carrera__antes">{t.antes}</span>}
              </li>
            )
          })}
        </ul>
      )}

      <section className="tarjeta" aria-label="Recorrido">
        <DibujoRecorrido tramos={c.recorrido} />
      </section>

      <section className="tarjeta" aria-label="Ritmo por kilómetro">
        <h2>Ritmo por kilómetro</h2>
        <GraficoBarras titulo="Ritmo por kilómetro" unidad="kilómetros" formato={ritmo} datos={datos} vacio="La carrera fue muy corta para mostrar el ritmo por kilómetro." />
      </section>

      <section className="tarjeta nota-carrera">
        <label className="campo">
          <span className="campo__etiqueta">Nota</span>
          <textarea className="control control--area" maxLength={500} value={nota} onChange={ev => setNota(ev.target.value)} placeholder="¿Cómo te sentiste?" />
        </label>
        {guardar.isError && <p className="aviso aviso--error" role="alert">No pudimos guardar la nota.</p>}
        <button
          type="button"
          className="boton boton--secundario"
          disabled={guardar.isPending || nota.trim() === (c.nota ?? '')}
          onClick={() => guardar.mutate({ id: c.id, nota: nota.trim() === '' ? null : nota.trim() })}
        >
          Guardar nota
        </button>
      </section>

      <button type="button" className="boton boton--peligro" onClick={() => setConfirmando(true)}>
        <Trash2 size={18} aria-hidden /> Borrar carrera
      </button>
      {confirmando && (
        <ConfirmarDialogo
          titulo="¿Borrar esta carrera?"
          mensaje="Se borra la carrera con su recorrido. Tus récords se recalculan. No se puede deshacer."
          confirmar="Borrar"
          ocupado={borrar.isPending}
          onCancelar={() => setConfirmando(false)}
          onConfirmar={() => borrar.mutate(c.id, { onSuccess: () => navigate('/correr/historial') })}
        />
      )}
    </div>
  )
}

export function CarreraDetalle() {
  const { id } = useParams()
  const carrera = useCarrera(id)

  if (carrera.isPending) return <div className="pagina"><p className="aviso">Cargando…</p></div>
  if (carrera.isError) {
    return (
      <div className="pagina">
        <Link to="/correr" className="volver">Volver a Correr</Link>
        <p className="aviso aviso--error" role="alert">No encontramos esa carrera.</p>
      </div>
    )
  }
  return <Contenido key={carrera.data.id} c={carrera.data} />
}
