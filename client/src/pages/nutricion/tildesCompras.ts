// Lista de compras: lo ya tildado se guarda por persona y semana, solo en este dispositivo.
const clave = (personaId: number, semana: string) => `rf-nutri-compras-${personaId}-${semana}`

export function leerTildes(personaId: number, semana: string): string[] {
  try {
    const crudo = localStorage.getItem(clave(personaId, semana))
    if (!crudo) return []
    const v: unknown = JSON.parse(crudo)
    return Array.isArray(v) && v.every(x => typeof x === 'string') ? v : []
  } catch { return [] }
}

export function guardarTildes(personaId: number, semana: string, ids: string[]) {
  try { localStorage.setItem(clave(personaId, semana), JSON.stringify(ids)) } catch { /* sin almacenamiento: no se recuerdan */ }
}

export function borrarTildes(personaId: number, semana: string) {
  try { localStorage.removeItem(clave(personaId, semana)) } catch { /* nada que borrar */ }
}
