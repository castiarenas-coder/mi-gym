import { useState } from 'react'
import { Link } from 'react-router-dom'
import { lunesDe, useNutriPerfil, usePlan, useRegenerarPlan } from '../../api/nutricion'
import { ConfirmarDialogo } from '../../components/ConfirmarDialogo'
import { CabeceraPagina } from '../../components/ui/CabeceraPagina'
import { fechaLarga } from '../../lib/formato'
import { AvisoFijo, BannerDesactualizado, ChipsComida, Faltan, TextoBloqueo, esBloqueo, faltanDe, sinAviso } from './comun'
import { nombreMomento } from './Nutricion'

const FLEXIBILIZADO: Record<string, string> = { presupuesto: 'el presupuesto', tiempo: 'el tiempo de preparación', disponibles: 'los alimentos que tenés' }

export function Semana() {
  const semana = lunesDe(new Date())
  const perfil = useNutriPerfil()
  const p = perfil.data
  const listo = !!p && !p.bloqueado && !sinAviso(p) && p.faltan.length === 0
  const plan = usePlan(semana, listo)
  const regenerar = useRegenerarPlan()
  const [confirmando, setConfirmando] = useState(false)

  let cuerpo
  if (perfil.isPending) cuerpo = <p className="aviso">Cargando…</p>
  else if (perfil.isError) cuerpo = <p className="aviso aviso--error" role="alert">{perfil.error.message}</p>
  else if (p!.bloqueado) cuerpo = <TextoBloqueo />
  else if (sinAviso(p!)) cuerpo = <p className="aviso">Primero respondé el cuestionario. <Link to="/nutricion/cuestionario">Empezar</Link></p>
  else if (p!.faltan.length > 0) cuerpo = <Faltan faltan={p!.faltan} />
  else if (plan.isPending) cuerpo = <p className="aviso">Armando tu plan…</p>
  else if (plan.isError) {
    const faltan = faltanDe(plan.error)
    cuerpo = esBloqueo(plan.error) ? <TextoBloqueo /> : faltan ? <Faltan faltan={faltan} /> : <p className="aviso aviso--error" role="alert">{plan.error.message}</p>
  } else {
    const d = plan.data
    cuerpo = (
      <>
        {p!.desactualizado && <BannerDesactualizado semana={semana} />}
        {d.aflojado.length > 0 && (
          <p className="aviso aviso--suave">Para poder armar el plan relajamos un poco {d.aflojado.map(a => FLEXIBILIZADO[a] ?? a).join(' y ')}.</p>
        )}
        {(d.avisos ?? []).map(a => <p key={a} className="aviso aviso--suave">{a}</p>)}
        <div className="nutri-semana">
          {d.dias.map(dia => (
            <section key={dia.fecha} className="tarjeta bloque nutri-dia" aria-label={fechaLarga(dia.fecha)}>
              <header className="nutri-dia__cabeza">
                <h2 className="bloque__titulo">{fechaLarga(dia.fecha)}</h2>
                <strong>{Math.round(dia.kcal)} kcal</strong>
              </header>
              <p className="bloque__ayuda">
                P {Math.round(dia.prot)} g · C {Math.round(dia.carb)} g · G {Math.round(dia.grasa)} g
                {dia.entrena && ' · Día de entrenamiento'}
              </p>
              {dia.aproximado && <p className="aviso aviso--suave">Aproximado: este día no pudo ajustarse del todo a tus metas.</p>}
              {(dia.avisos ?? []).map(a => <p key={a} className="aviso aviso--suave">{a}</p>)}
              <ul className="nutri-dia__comidas">
                {dia.comidas.map(c => (
                  <li key={c.momento}>
                    <Link to={`/nutricion/comida/${d.semana}/${dia.fecha}/${c.momento}`} className="nutri-dia__enlace">
                      <span className="nutri-comida__momento">{nombreMomento(c.momento)}</span>
                      <strong>{c.nombre}</strong>
                    </Link>
                    <ChipsComida c={c} />
                    <span className="nutri-comida__items">
                      {c.items.map(i => (
                        <span key={i.alimento_id} className="nutri-comida__item">
                          {i.nombre} {Math.round(i.g)} g{i.complemento && <> <span className="nutri-complemento">+ complemento</span></>}
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <div className="acciones">
          <Link to="/nutricion/compras" className="boton">Lista de compras</Link>
          <button type="button" className="boton boton--secundario" onClick={() => setConfirmando(true)}>Armar otra versión</button>
        </div>
        {regenerar.isError && <p className="aviso aviso--error" role="alert">{regenerar.error.message}</p>}
      </>
    )
  }

  return (
    <div className="pagina nutri-pagina">
      <CabeceraPagina titulo="Tu semana" accion={<Link to="/nutricion" className="boton boton--secundario">Hoy</Link>} />
      {cuerpo}
      <AvisoFijo />
      {confirmando && (
        <ConfirmarDialogo
          titulo="¿Armar otra versión?"
          mensaje="Se reemplaza el plan de esta semana"
          confirmar="Armar otra versión"
          ocupado={regenerar.isPending}
          onCancelar={() => setConfirmando(false)}
          onConfirmar={() => regenerar.mutate(semana, { onSettled: () => setConfirmando(false) })}
        />
      )}
    </div>
  )
}
