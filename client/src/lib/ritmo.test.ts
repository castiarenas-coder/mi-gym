import { distancia, ritmo, ritmoDe } from './ritmo'

describe('ritmo', () => {
  it('da minutos y segundos por kilómetro', () => {
    expect(ritmo(307)).toBe('5:07 /km')
    expect(ritmo(null)).toBe('–')
  })
  it('distancia usa metros por debajo del kilómetro y coma decimal', () => {
    expect(distancia(850)).toBe('850 m')
    expect(distancia(2349)).toBe('2,35 km')
  })
  it('redondea antes de comparar: 999,6 m ya es 1,00 km', () => {
    expect(distancia(999.4)).toBe('999 m')
    expect(distancia(999.6)).toBe('1,00 km')
  })
  it('ritmoDe calcula segundos por km o null si no hay recorrido suficiente', () => {
    expect(ritmoDe(1500, 5000)).toBe(300)
    expect(ritmoDe(60, 50)).toBeNull()
  })
})
