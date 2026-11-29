// Quién empezó la carrera en curso: si en medio de la carrera se cambia de persona, el resumen no se abre con la persona equivocada.
const CLAVE = 'rumbo.carrera.persona'

export function guardarPersonaCarrera(id: number) {
  try { localStorage.setItem(CLAVE, String(id)) } catch { /* sin almacenamiento: no se compara */ }
}

export function personaDeLaCarrera(): number | null {
  try {
    const n = Number(localStorage.getItem(CLAVE))
    return Number.isInteger(n) && n > 0 ? n : null
  } catch { return null }
}
