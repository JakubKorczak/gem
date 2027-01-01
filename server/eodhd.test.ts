import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseHistory } from '../src/shared/history'

const dates = ['2025-12-31', '2026-01-02', '2026-01-05', '2026-12-31']
const identity = { Code: 'CNDX', Exchange: 'LSE', Isin: 'IE00B53SZB19', Currency: 'USD', Type: 'ETF' }
const prices = dates.map((date, index) => ({ date, close: 100 + index, adjusted_close: 90 + index }))

function sources(options: { listing?: object; rows?: object[]; complete?: boolean; failure?: number } = {}) {
  const request = vi.fn(async (input: string | URL) => {
    const url = new URL(input)
    if (url.hostname === 'eodhd.com') {
      if (url.pathname === '/api/exchange-symbol-list/LSE') return Response.json([options.listing ?? identity])
      if (url.pathname !== '/api/eod/CNDX.LSE') return new Response(null, { status: 404 })
      if (options.failure) return new Response(null, { status: options.failure })
      return Response.json(options.rows ?? prices)
    }
    const symbol = url.pathname.split('/').at(-1)
    const gap = symbol === 'CNDX.L' && !options.complete
    return Response.json({ chart: { result: [{
      meta: { symbol, currency: 'USD', exchangeName: 'LSE', dataGranularity: '1d' },
      timestamp: dates.map(d => Date.parse(d) / 1000),
      indicators: {
        quote: [{ close: gap ? [null, null, 102, 103] : [100, 101, 102, 103] }],
        adjclose: [{ adjclose: gap ? [null, null, 92, 93] : [90, 91, 92, 93] }],
      },
    }] } })
  })
  vi.stubGlobal('fetch', request)
  return request
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2027-01-01T10:00:00Z'))
  vi.stubEnv('EODHD_API_TOKEN', 'test-only')
  vi.stubEnv('GEM_EODHD_CHART', 'CNDX.L')
  vi.stubEnv('GEM_EODHD_SIGNAL', 'CNDX.L')
})
afterEach(() => {
  vi.resetModules()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('dodatkowe źródło EODHD', () => {
  it('uzupełnia tylko luki wykresu i pobiera całą skorygowaną serię dla sygnału', async () => {
    const request = sources()
    const { getHistory } = await import('./history')
    const { getMarketData } = await import('./market')
    const [history, data] = await Promise.all([getHistory(['CNDX.L']), getMarketData()])
    const [entry] = parseHistory(history, ['CNDX.L'])
    expect(entry.points).toEqual([
      { date: dates[0], close: 100, provider: 'EODHD' }, { date: dates[1], close: 101, provider: 'EODHD' },
      { date: dates[2], close: 102 }, { date: dates[3], close: 103 },
    ])
    const cndx = data.assets.find(asset => asset.ticker === 'CNDX.L')
    expect(cndx).toMatchObject({ provider: 'EODHD', signalStartPrice: 90, signalPrice: 93 })
    expect(cndx?.points.map(p => p.close)).toEqual([90, 91, 92, 93])
    expect(request.mock.calls.filter(([url]) => String(url).includes('exchange-symbol-list'))).toHaveLength(1)
    vi.stubEnv('GEM_EODHD_SIGNAL', '')
    vi.stubEnv('GEM_EODHD_CHART', '')
    await expect(getMarketData()).rejects.toMatchObject({ code: 'INCOMPLETE_MONTH_END' })
    expect((await getHistory(['CNDX.L']))[0].points).toHaveLength(2)
  })

  it('nie pobiera dodatkowych danych sygnału, jeśli obie ceny są dostępne', async () => {
    const request = sources({ complete: true })
    const { getMarketData } = await import('./market')
    expect((await getMarketData()).assets.every(asset => asset.provider === 'Yahoo Finance')).toBe(true)
    expect(request).toHaveBeenCalledTimes(5)
  })

  it('nie przesuwa granicy okresu, gdy dostępne jest tylko zamknięcie z 2 stycznia', async () => {
    sources({ rows: prices.slice(1) })
    const { getMarketData } = await import('./market')
    await expect(getMarketData()).rejects.toMatchObject({
      code: 'INCOMPLETE_MONTH_END', missing: [{ ticker: 'CNDX.L', date: '2025-12-31' }],
    })
  })

  it('przerywa oczekiwanie na drugie źródło bez publikacji sygnału', async () => {
    const yahoo = sources()
    vi.stubGlobal('fetch', (input: string | URL) =>
      String(input).includes('eodhd.com') ? Promise.reject(new DOMException('timeout', 'TimeoutError')) : yahoo(input))
    const { getMarketData } = await import('./market')
    await expect(getMarketData()).rejects.toMatchObject({ code: 'INCOMPLETE_MONTH_END' })
  })

  it('bez klucza nie próbuje połączenia i nie tworzy sygnału', async () => {
    vi.stubEnv('EODHD_API_TOKEN', '')
    const request = sources()
    const { getMarketData } = await import('./market')
    await expect(getMarketData()).rejects.toMatchObject({ code: 'INCOMPLETE_MONTH_END' })
    expect(request).toHaveBeenCalledTimes(5)
  })

  it('same ceny close wystarczają tylko dla wykresu', async () => {
    sources({ rows: prices.map(({ date, close }) => ({ date, close })) })
    const { getHistory } = await import('./history')
    const { getMarketData } = await import('./market')
    expect((await getHistory(['CNDX.L']))[0].points).toHaveLength(4)
    await expect(getMarketData()).rejects.toMatchObject({ code: 'INCOMPLETE_MONTH_END' })
  })

  it.each([
    { listing: { ...identity, Currency: 'GBP' } }, { listing: { ...identity, Exchange: 'XETRA' } },
    { listing: { ...identity, Isin: 'other' } }, { failure: 429 },
    { rows: [...prices.slice(0, -1), { ...prices[3], close: 107, adjusted_close: 97 }] },
    { rows: [...prices, prices[3]] },
  ])('pomija niepotwierdzone ceny %o', async options => {
    sources(options)
    const { getHistory } = await import('./history')
    const { getMarketData } = await import('./market')
    expect((await getHistory(['CNDX.L']))[0].points).toHaveLength(2)
    await expect(getMarketData()).rejects.toMatchObject({ code: 'INCOMPLETE_MONTH_END' })
  })
})
