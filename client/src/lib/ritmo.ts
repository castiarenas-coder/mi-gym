/** Ritmo como '5:07 /km'; sin dato, '–'. */
export function ritmo(sPorKm: number | null): string {
  if (sPorKm === null || !Number.isFinite(sPorKm)) return '–'
  const total = Math.round(sPorKm)
  const s = total % 60
  return `${Math.floor(total / 60)}:${String(s).padStart(2, '0')} /km`
}

/** '850 m' por debajo del kilómetro; desde ahí, kilómetros con dos decimales y coma ('2,35 km'). */
export function distancia(m: number): string {
  const redondo = Math.round(m)
  if (redondo < 1000) return `${redondo} m`
  return `${(m / 1000).toFixed(2).replace('.', ',')} km`
}

/** Segundos por kilómetro, o null si la distancia es demasiado corta (menos de 100 m) para dar un ritmo fiable. */
export function ritmoDe(duracion_s: number, distancia_m: number): number | null {
  if (!(distancia_m >= 100) || !(duracion_s > 0)) return null
  return Math.round((duracion_s / distancia_m) * 1000)
}
