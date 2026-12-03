import { useState } from 'react'
import { useGuardarPropio } from '../../api/nutricion'
import type { AlimentoPropio } from '../../api/tipos'

interface Valores { nombre: string; kcal: string; porcion_texto: string; porcion_g: string; prot: string; carb: string; grasa: string }

const texto = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n))
const aNumero = (s: string) => (s.trim() === '' ? null : Number(s.trim().replace(',', '.')))
const rango = (n: number | null, min: number, max: number) => n !== null && Number.isFinite(n) && n >= min && n <= max

/** Mismos límites que el servidor: devuelve el primer error en español, o null si está bien. */
export function validarPropio(v: Valores): string | null {
  const nombre = v.nombre.trim()
  if (!nombre || nombre.length > 60) return 'El nombre debe tener entre 1 y 60 caracteres'
  if (!rango(aNumero(v.kcal), 1, 3000)) return 'Las kcal por porción deben estar entre 1 y 3000'
  if (v.porcion_texto.trim().length > 40) return 'La porción puede tener hasta 40 caracteres'
  if (v.porcion_g.trim() !== '' && !rango(aNumero(v.porcion_g), 1, 2000)) return 'Los gramos por porción deben estar entre 1 y 2000'
  const macros: [keyof Valores, string][] = [['prot', 'Las proteínas'], ['carb', 'Los carbohidratos'], ['grasa', 'Las grasas']]
  for (const [k, nombreMacro] of macros) if (v[k].trim() !== '' && !rango(aNumero(v[k]), 0, 300)) return `${nombreMacro} deben estar entre 0 y 300`
  return null
}

interface Props {
  inicial?: AlimentoPropio
  onGuardado: (p: AlimentoPropio) => void
  onCancelar: () => void
}

/** Alta y edición de un alimento libre (valores por porción). */
export function FormPropio({ inicial, onGuardado, onCancelar }: Props) {
  const guardar = useGuardarPropio()
  const [v, setV] = useState<Valores>({
    nombre: inicial?.nombre ?? '', kcal: texto(inicial?.kcal), porcion_texto: inicial?.porcion_texto ?? '', porcion_g: texto(inicial?.porcion_g),
    prot: texto(inicial?.prot), carb: texto(inicial?.carb), grasa: texto(inicial?.grasa),
  })
  const [error, setError] = useState<string | null>(null)
  const poner = (k: keyof Valores) => (ev: React.ChangeEvent<HTMLInputElement>) => setV(a => ({ ...a, [k]: ev.target.value }))

  const enviar = (ev: React.FormEvent) => {
    ev.preventDefault()
    const e = validarPropio(v)
    setError(e)
    if (e) return
    // `null` explícito: al editar, vaciar un campo opcional lo borra (el servidor mezcla con lo guardado).
    guardar.mutate(
      {
        uid: inicial?.uid, nombre: v.nombre.trim(), kcal: aNumero(v.kcal)!, porcion_texto: v.porcion_texto.trim() || null, porcion_g: aNumero(v.porcion_g),
        prot: aNumero(v.prot) ?? 0, carb: aNumero(v.carb) ?? 0, grasa: aNumero(v.grasa) ?? 0,
      },
      { onSuccess: onGuardado },
    )
  }

  const mensaje = error ?? (guardar.isError ? guardar.error.message : null)
  return (
    <form className="tarjeta bloque nutri-form" onSubmit={enviar} noValidate>
      <h2 className="bloque__titulo">{inicial ? 'Editar alimento' : 'Alimento nuevo'}</h2>
      <p className="bloque__ayuda">Cargá los valores de una porción, como figuran en el envase o en tu receta.</p>
      <label className="campo"><span className="campo__etiqueta">Nombre</span><input className="control" value={v.nombre} maxLength={60} onChange={poner('nombre')} /></label>
      <label className="campo"><span className="campo__etiqueta">Kcal por porción</span><input className="control" inputMode="decimal" value={v.kcal} onChange={poner('kcal')} /></label>
      <label className="campo"><span className="campo__etiqueta">Porción (texto, opcional)</span><input className="control" value={v.porcion_texto} maxLength={40} placeholder="1 rebanada" onChange={poner('porcion_texto')} /></label>
      <label className="campo"><span className="campo__etiqueta">Gramos por porción (opcional)</span><input className="control" inputMode="decimal" value={v.porcion_g} onChange={poner('porcion_g')} /></label>
      <label className="campo"><span className="campo__etiqueta">Proteínas (g, opcional)</span><input className="control" inputMode="decimal" value={v.prot} onChange={poner('prot')} /></label>
      <label className="campo"><span className="campo__etiqueta">Carbohidratos (g, opcional)</span><input className="control" inputMode="decimal" value={v.carb} onChange={poner('carb')} /></label>
      <label className="campo"><span className="campo__etiqueta">Grasas (g, opcional)</span><input className="control" inputMode="decimal" value={v.grasa} onChange={poner('grasa')} /></label>
      {mensaje && <p className="aviso aviso--error" role="alert">{mensaje}</p>}
      <div className="acciones">
        <button type="submit" className="boton" disabled={guardar.isPending}>Guardar alimento</button>
        <button type="button" className="boton boton--secundario" disabled={guardar.isPending} onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  )
}
