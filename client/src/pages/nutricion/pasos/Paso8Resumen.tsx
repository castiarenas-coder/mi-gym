import type { AlimentoCatalogo } from '../../../api/tipos'
import { MOMENTOS, type PropsPaso } from './comun'
import type { Cuerpo } from './Paso2Cuerpo'

const OBJETIVO: Record<string, string> = { bajar_grasa: 'Bajar grasa', mantener: 'Mantener', ganar_musculo: 'Ganar músculo', comer_sano: 'Comer más sano' }
const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
const HUECO: Record<string, string> = { manana: 'a la mañana', mediodia: 'al mediodía', tarde: 'a la tarde', noche: 'a la noche' }
const TIEMPO = (t: number | null | undefined) => (t === 10 ? 'casi nada' : t === 30 ? 'un rato' : 'me gusta cocinar')
const PRESUPUESTO: Record<number, string> = { 1: 'ajustado', 2: 'medio', 3: 'sin drama' }

interface Props extends PropsPaso { cuerpo: Cuerpo; catalogo: AlimentoCatalogo[] }

export function Paso8Resumen({ datos, cambiar, cuerpo, catalogo }: Props) {
  const filas: [string, string][] = [
    ['Objetivo', OBJETIVO[datos.objetivo ?? ''] ?? '—'],
    ['Cuerpo', `${cuerpo.altura} cm, ${cuerpo.peso} kg`],
    ['Restricciones', [...(datos.restricciones ?? []), ...(datos.alergias ?? []).map(a => `alergia: ${a}`), ...(datos.no_como ?? []).map(c => `sin ${c}`)].join(', ') || 'ninguna'],
    ['Alimentos', `${(datos.disponibles ?? []).filter(id => catalogo.some(a => a.id === id)).length} tildados`],
    ['Comidas', (datos.momentos ?? []).map(m => MOMENTOS.find(o => o.valor === m)?.texto.toLowerCase()).join(', ')],
    ['Cocina', `${TIEMPO(datos.tiempo)}, presupuesto ${PRESUPUESTO[datos.presupuesto ?? 2]}`],
    ['Entrenamiento', datos.entreno?.dias.length ? `${datos.entreno.dias.map(d => DIAS[d]).join(', ')}${datos.entreno.momento ? ` ${HUECO[datos.entreno.momento]}` : ''}` : 'sin días'],
  ]
  return (
    <>
      <h2 className="seccion__titulo">Agua y resumen</h2>
      <label className="campo">
        <span className="campo__etiqueta">Agua por día (ml). Sugerido: 35 ml por kg</span>
        <input type="number" className="control" min={500} max={8000} step={50} value={datos.agua_ml ?? ''}
          onChange={ev => cambiar({ agua_ml: ev.target.value === '' ? null : Number(ev.target.value) })} />
      </label>
      <dl className="nutri-resumen">
        {filas.map(([k, v]) => (
          <div key={k} className="nutri-resumen__fila"><dt>{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
    </>
  )
}
