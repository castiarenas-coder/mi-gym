import { useState } from 'react'
import { Utensils } from 'lucide-react'
import { fotoAlimento } from '../../api/nutricion'
import type { CreditoFoto } from '../../api/tipos'
import { NOMBRE_GRUPO } from '../../pages/nutricion/pasos/comun'

interface Props {
  /** Id de la foto (null si el alimento o la receta no tiene). */
  id: string | null | undefined
  /** Grupo del alimento: da la inicial del ícono. Sin grupo (recetas) se usa un plato genérico. */
  grupo?: string
  /** Crédito de la foto: solo se muestra en las fotos grandes. */
  credito?: CreditoFoto
  grande?: boolean
}

/** Foto de un alimento o receta. Si no hay foto o no carga, muestra el ícono del grupo y nunca una imagen rota. */
/** Se vuelve a montar al cambiar la foto: una imagen rota no arrastra su estado a la siguiente. */
export function FotoAlimento(props: Props) {
  return <FotoInterna key={props.id ?? ''} {...props} />
}

function FotoInterna({ id, grupo, credito, grande = false }: Props) {
  const [rota, setRota] = useState(false)
  const clase = grande ? 'nutri-foto nutri-foto--grande' : 'nutri-foto'
  const foto = !id || rota
    ? (
      <span className={`${clase} nutri-foto--icono`} aria-hidden>
        {grupo && NOMBRE_GRUPO[grupo] ? NOMBRE_GRUPO[grupo][0] : <Utensils size={grande ? 40 : 20} />}
      </span>
    )
    : <img className={clase} src={fotoAlimento(id)} alt="" loading="lazy" onError={() => setRota(true)} />
  if (!grande) return foto
  return (
    <figure className="nutri-figura">
      {foto}
      {credito && !rota && id && <figcaption className="nutri-credito">{`Foto: ${credito.autor}, ${credito.licencia}${credito.nota ? ` · ${credito.nota}` : ''}`}</figcaption>}
    </figure>
  )
}
