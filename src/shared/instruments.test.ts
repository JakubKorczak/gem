import { describe, expect, it } from 'vitest'
import { DEFAULT_TICKERS, INSTRUMENTS, instrument, parseTickers } from './instruments'
import { seriesColor } from '../comparison'

describe('BETA ETF z GPW', () => {
  const symbols = ['ETFBM40TR', 'ETFBW20TR', 'ETFBNDXPL', 'ETFBSPXPL', 'ETFBS80TR', 'ETFBCASH', 'ETFBTBSP']

  it('udostępnia siedem ETF-ów w PLN niezależnie od domyślnego koszyka GEM', () => {
    const tickers = parseTickers(symbols.map(symbol => symbol + '.WA').join(','))
    tickers.forEach((ticker, index) => {
      expect(instrument(ticker)).toMatchObject({
        shortTicker: symbols[index], exchange: 'WSE', currency: 'PLN', unit: 'PLN',
      })
      expect(instrument(ticker)).not.toHaveProperty('gpwIsin')
      expect(DEFAULT_TICKERS).not.toContain(ticker)
    })
  })

  it.each([true, false])('rozróżnia kolory wszystkich serii przy dark=%s', dark => {
    const colors = INSTRUMENTS.map(item => seriesColor(item.ticker, dark))
    expect(colors.every(color => /^#[0-9a-f]{6}$/i.test(color))).toBe(true)
    expect(new Set(colors).size).toBe(INSTRUMENTS.length)
  })
})
