import { Link } from 'react-router-dom'
import { Droplets } from 'lucide-react'
import { lunesDe, useNutriPerfil, usePlan, useRegenerarPlan } from '../../api/nutricion'
import type { ComidaPlan, PlanNutri } from '../../api/tipos'
import { BarrasMacros } from '../../components/nutricion/BarrasMacros'
import { FotoAlimento } from '../../components/nutricion/FotoAlimento'
import { CabeceraPagina } from '../../components/ui/CabeceraPagina'
import { fechaLarga, hoyLocal } from '../../lib/formato'
import { AvisoFijo, Faltan, TextoBloqueo, esBloqueo, faltanDe, sinAviso } from './comun'
import { MOMENTOS } from './pasos/comun'

export const nombreMomento = (m: ComidaPlan['momento']) => MOMENTOS.find(o => o.valor === m)?.texto ?? m

function TarjetaComida({ c, semana, fecha }: { c: ComidaPlan; semana: string; fecha: string }) {
  const principales = c.items.filter(i => !i.complemento)
  return (
    <Link to={`/nutricion/comida/${semana}/${fecha}/${c.momento}`} className="tarjeta nutri-comida">
      <FotoAlimento id={c.foto} />
      <span className="nutri-comida__texto">
        <span className="nutri-comida__momento">{nombreMomento(c.momento)}</span>
        <strong className="nutri-comida__nombre">{c.nombre}</strong>
        <span className="nutri-comida__items">
          {principales.slice(0, 3).map(i => <span key={i.alimento_id} className="nutri-comida__item"><span>{i.porcion_texto}</span> {i.nombre}</span>)}
        </span>
      </span>
      <span className="nutri-comida__kcal">{Math.round(c.kcal)} kcal</span>
    </Link>
  )
}

function Hoy({ plan, semana, desactualizado }: { plan: PlanNutri; semana: string; desactualizado: boolean }) {
  const regenerar = useRegenerarPlan()
  const hoy = hoyLocal()
  const dia = plan.dias.find(d => d.fecha === hoy) ?? plan.dias[0]
  if (!dia) return <p className="aviso">Todavía no hay comidas armadas para esta semana.</p>
  return (
    <>
      {desactualizado && (
        <section className="aviso aviso--suave nutri-desactualizado" role="status">
          <p>Tus datos cambiaron. ¿Armamos el plan de nuevo?</p>
          <button type="button" className="boton" disabled={regenerar.isPending} onClick={() => regenerar.mutate(semana)}>Armar mi plan</button>
          {regenerar.isError && <p role="alert">{regenerar.error.message}</p>}
        </section>
      )}
      <section className="tarjeta bloque">
        <h2 className="bloque__titulo">{dia.fecha === hoy ? 'Hoy' : fechaLarga(dia.fecha)}</h2>
        <p className="nutri-meta">{Math.round(dia.kcal)} de {plan.objetivos.kcal} kcal</p>
        <BarrasMacros total={dia} objetivos={plan.objetivos} />
        <p className="nutri-agua"><Droplets size={18} aria-hidden /> Agua: {plan.objetivos.agua_ml} ml</p>
        {dia.aproximado && <p className="bloque__ayuda">Este día quedó aproximado: no pudimos ajustarlo del todo a tus metas.</p>}
      </section>
      <div className="nutri-comidas">
        {dia.comidas.map(c => <TarjetaComida key={c.momento} c={c} semana={semana} fecha={dia.fecha} />)}
      </div>
      <div className="acciones">
        <Link to="/nutricion/semana" className="boton">Ver la semana</Link>
        <Link to="/nutricion/cuestionario" className="boton boton--secundario">Editar mis respuestas</Link>
      </div>
    </>
  )
}

export function Nutricion() {
  const perfil = useNutriPerfil()
  const semana = lunesDe(new Date())
  const p = perfil.data
  const listo = !!p && !p.bloqueado && !sinAviso(p) && p.faltan.length === 0
  const plan = usePlan(semana, listo)

  let cuerpo
  if (perfil.isPending) cuerpo = <p className="aviso">Cargando…</p>
  else if (perfil.isError) cuerpo = <p className="aviso aviso--error" role="alert">{perfil.error.message}</p>
  else if (p!.bloqueado) cuerpo = <TextoBloqueo />
  else if (sinAviso(p!)) {
    cuerpo = (
      <section className="tarjeta bloque">
        <h2 className="bloque__titulo">Armá tu plan de comidas</h2>
        <p className="bloque__ayuda">Respondé unas preguntas y armamos una semana de comidas a tu medida, con porciones caseras.</p>
        <Link to="/nutricion/cuestionario" className="boton">Empezar</Link>
      </section>
    )
  } else if (p!.faltan.length > 0) cuerpo = <Faltan faltan={p!.faltan} />
  else if (plan.isPending) cuerpo = <p className="aviso">Armando tu plan…</p>
  else if (plan.isError) {
    const faltan = faltanDe(plan.error)
    cuerpo = esBloqueo(plan.error) ? <TextoBloqueo /> : faltan ? <Faltan faltan={faltan} /> : <p className="aviso aviso--error" role="alert">{plan.error.message}</p>
  } else cuerpo = <Hoy plan={plan.data} semana={semana} desactualizado={p!.desactualizado} />

  return (
    <div className="pagina nutri-pagina">
      <CabeceraPagina titulo="Nutrición" />
      {cuerpo}
      <AvisoFijo />
    </div>
  )
}
