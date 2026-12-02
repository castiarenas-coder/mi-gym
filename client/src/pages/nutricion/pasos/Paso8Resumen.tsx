import type { AlimentoCatalogo } from '../../../api/tipos'
import { MOMENTOS, type PropsPaso } from './comun'
import type { Cuerpo } from './Paso2Cuerpo'

const OBJETIVO: Record<string, string> = { bajar_grasa: 'Bajar grasa', mantener: 'Mantener', ganar_musculo: 'Ganar músculo', comer_sano: 'Comer más sano' }
const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
const HUECO: Record<string, string> = { manana: 'a la mañana', mediodia: 'al mediodía', tarde: 'a la tarde', noche: 'a la noche' }
const TIEMPO = (t: number | null | undefined) => (t === 10 ? 'casi nada' : t === 30 ? 'un rato' : 'me gusta cocinar')
const PRESUPUESTO: Record<number, string> = { 1: 'ajustado', 2: 'medio', 3: 'sin drama' }

interface Props extends PropsPaso { cuerpo: Cuerpo; catalogo: AlimentoCatalogo[]; aguaSugerida: number | null; aguaEditada: boolean; editarAgua: (v: number | null) => void }

const RESTRICCION: Record<string, string> = { vegetariano: 'vegetariano', vegano: 'vegano', sin_tacc: 'sin TACC', sin_lactosa: 'sin lactosa' }
const ALERGIA: Record<string, string> = { gluten: 'gluten', leche: 'leche', huevo: 'huevo', mani: 'maní', frutos_secos: 'frutos secos', pescado: 'pescado', mariscos: 'mariscos', soja: 'soja' }
const CARNE: Record<string, string> = { cerdo: 'cerdo', pescado: 'pescado', vaca: 'vaca', pollo: 'pollo' }

export function Paso8Resumen({ datos, cuerpo, catalogo, aguaSugerida, aguaEditada, editarAgua }: Props) {
  const filas: [string, string][] = [
    ['Objetivo', OBJETIVO[datos.objetivo ?? ''] ?? '—'],
    ['Cuerpo', `${cuerpo.altura} cm, ${cuerpo.peso} kg`],
    ['Restricciones', [...(datos.restricciones ?? []).map(x => RESTRICCION[x] ?? x), ...(datos.alergias ?? []).map(a => `alergia: ${ALERGIA[a] ?? a}`), ...(datos.no_como ?? []).map(c => `no como ${CARNE[c] ?? c}`)].join(', ') || 'ninguna'],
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
        <input type="number" className="control" min={500} max={8000} step={50} value={aguaEditada ? (datos.agua_ml ?? '') : (aguaSugerida ?? '')}
          onChange={ev => editarAgua(ev.target.value === '' ? null : Number(ev.target.value))} />
      </label>
      <dl className="nutri-resumen">
        {filas.map(([k, v]) => (
          <div key={k} className="nutri-resumen__fila"><dt>{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
    </>
  )
}
