/** Una clase se guarda como sesión "Clase: <nombre>" sin series. */
export function esSesionDeClase(s: { titulo: string | null; series_hechas?: number }): boolean {
  return (s.titulo ?? '').startsWith('Clase: ') && (s.series_hechas ?? 0) === 0
}
