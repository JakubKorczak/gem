import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PRESETS, matchesPreset, readPreferences, savePeriod, saveTickers, saveHidden } from './preferences'
import { DEFAULT_TICKERS } from './shared/instruments'

const beta = ['ETFBM40TR.WA', 'ETFBW20TR.WA', 'ETFBNDXPL.WA', 'ETFBSPXPL.WA', 'ETFBS80TR.WA', 'ETFBCASH.WA', 'ETFBTBSP.WA']

describe('lokalny wybór instrumentów', () => {
  const values = new Map<string, string>()
  beforeEach(() => {
    values.clear()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('zaczyna od pięciu ETF-ów GEM i oferuje drugi zestaw siedmiu ETF-ów GPW', () => {
    expect(readPreferences()).toEqual({ tickers: DEFAULT_TICKERS, period: '1R', hidden: [] })
    expect(PRESETS.map(preset => preset.tickers)).toEqual([DEFAULT_TICKERS, beta])
    expect(matchesPreset([...DEFAULT_TICKERS].reverse(), DEFAULT_TICKERS)).toBe(true)
    expect(matchesPreset([...DEFAULT_TICKERS, 'WIG.WA'], DEFAULT_TICKERS)).toBe(false)
  })

  it('odczytuje poprzedni zapis, własny wybór, zakres i ukryte linie', () => {
    values.set('gem-instruments-v1', 'IWDA.L,WIG.WA')
    expect(readPreferences().tickers).toEqual(['IWDA.L', 'WIG.WA'])
    saveTickers(['ETFBTBSP.WA', 'WIG20.WA'])
    savePeriod('3M')
    saveHidden(['WIG20.WA'])
    expect(readPreferences()).toEqual({ tickers: ['ETFBTBSP.WA', 'WIG20.WA'], period: '3M', hidden: ['WIG20.WA'] })
    saveTickers(PRESETS[1].tickers)
    expect(readPreferences()).toEqual({ tickers: beta, period: '3M', hidden: [] })
  })

  it('ignoruje uszkodzone ustawienia oraz obsługuje wyłączoną pamięć', () => {
    values.set('gem-instruments-v1', 'BAD')
    values.set('gem-period-v1', '99R')
    values.set('gem-hidden-v1', 'WIG.WA')
    expect(readPreferences()).toEqual({ tickers: DEFAULT_TICKERS, period: '1R', hidden: [] })
    vi.stubGlobal('localStorage', undefined)
    expect(() => saveTickers(PRESETS[1].tickers)).not.toThrow()
    expect(readPreferences().tickers).toEqual(DEFAULT_TICKERS)
  })
})
