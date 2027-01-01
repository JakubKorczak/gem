import { describe, expect, it } from 'vitest'
import { decisionText } from './decision'

describe('decyzja nad wykresem', () => {
  const day = new Date('2026-09-01T10:00:00Z')
  it('pokazuje zakup warunkowo przy braku ustawionej pozycji', () => {
    expect(decisionText('IWDA.L', '', day)).toEqual({ action: 'Kup IWDA', condition: 'Jeśli nie masz pozycji' })
  })
  it('pokazuje utrzymanie albo obie strony zamiany', () => {
    expect(decisionText('IWDA.L', 'IWDA.L', day).action).toBe('Zostaw IWDA')
    expect(decisionText('IB01.L', 'EIMI.L', day).action).toBe('Sprzedaj EIMI i kup IB01')
    expect(decisionText('IB01.L', 'EIMI.L', new Date('2026-09-02T10:00:00Z')).condition).toBe('Jeśli nadal masz EIMI')
  })
  it('nie sugeruje transakcji przed terminem ani bez aktywnego sygnału', () => {
    expect(decisionText('IWDA.L', '', new Date('2026-08-01T12:00:00Z')).action).toBe('Poczekaj do 3 sierpnia 2026')
    expect(decisionText(null, 'IWDA.L', day).action).toBe('Brak aktualnego sygnału')
  })
})
