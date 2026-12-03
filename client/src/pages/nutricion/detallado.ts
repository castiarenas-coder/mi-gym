// "Modo detallado" (registrar en gramos): una preferencia por persona, guardada solo en este dispositivo.
const clave = (personaId: number) => `rf-nutri-detallado-${personaId}`

export function modoDetallado(personaId: number): boolean {
  try { return localStorage.getItem(clave(personaId)) === '1' } catch { return false }
}

export function guardarModoDetallado(personaId: number, valor: boolean) {
  try {
    if (valor) localStorage.setItem(clave(personaId), '1')
    else localStorage.removeItem(clave(personaId))
  } catch { /* sin almacenamiento: queda en modo simple la próxima vez */ }
}
