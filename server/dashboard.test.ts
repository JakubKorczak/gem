import { afterEach, describe, expect, it, vi } from 'vitest'
import { dashboardData } from './dashboard'
import { parseGpwHistory, parseYahooHistory } from './history'
import { parseYahooQuote } from './quotes'
import { parseHistory } from '../src/shared/history'
import { parseTickers } from '../src/shared/instruments'
import { parseQuotesResponse } from '../src/shared/quotes'

const gpw = [{
  mode: '1R', isin: 'PL9999999995',
  data: [
    { t: Date.parse('2026-03-26T23:00:00Z') / 1000, c: 120000 },
    { t: Date.parse('2026-03-29T22:00:00Z') / 1000, c: 120100 },
  ],
}]
const yahoo = {
  chart: { result: [{
    meta: {
      symbol: 'WIG.WA', exchangeName: 'WSE', currency: 'PLN', regularMarketPrice: 120100, previousClose: 120000,
      regularMarketTime: 1774879200, dataGranularity: '1d',
    },
    timestamp: [1774879200, 1774965600, 1775052000],
    indicators: { quote: [{ close: [120000, null, 120100] }] },
  }] },
}

afterEach(() => vi.unstubAllGlobals())

describe('wybór instrumentów', () => {
  it('zachowuje dotychczasowe pięć ETF-ów i ich kolejność', () => {
    expect(parseTickers(null)).toEqual(['EIMI.L', 'IWDA.L', 'CNDX.L', 'CBU0.L', 'IB01.L'])
  })

  it.each(['', 'MSFT', 'WIG.WA,WIG.WA', 'WIG.WA,'])('odrzuca nieprawidłowy parametr "%s" przed pobraniem', async value => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    expect((await dashboardData(new URL('https://localhost/api/quotes?symbols=' + value))).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('weryfikuje GPW, walutę i właściwy symbol, odrzuca błędne miniwykresy', () => {
    const quote = parseYahooQuote(yahoo, 'WIG.WA')
    expect(quote).toMatchObject({ price: 120100, trend: [120000, 120100] })
    const payload = { generatedAt: new Date().toISOString(), quotes: [{ ticker: 'WIG.WA', quote }] }
    expect(parseQuotesResponse(payload, ['WIG.WA'])).toEqual(payload)
    expect(() => parseQuotesResponse(payload, ['WIG20.WA'])).toThrow()
    quote.trend = [NaN]
    expect(() => parseQuotesResponse(payload, ['WIG.WA'])).toThrow()
    const bad = structuredClone(yahoo)
    bad.chart.result[0].meta.currency = 'USD'
    expect(() => parseYahooQuote(bad, 'WIG.WA')).toThrow()
  })

  it('zachowuje datę sesji GPW po obu stronach zmiany czasu i sprawdza ISIN', () => {
    expect(parseGpwHistory(gpw, gpw[0].isin)).toEqual([
      { date: '2026-03-27', close: 120000 }, { date: '2026-03-30', close: 120100 },
    ])
    expect(() => parseGpwHistory(gpw, 'PL9999999987')).toThrow()
  })

  it('pomija puste ceny Yahoo i odrzuca niedopasowane serie', () => {
    expect(parseYahooHistory(yahoo, 'WIG.WA').map(point => point.close)).toEqual([120000, 120100])
    expect(() => parseYahooHistory(yahoo, '^GSPC')).toThrow()
    const bad = structuredClone(yahoo)
    bad.chart.result[0].timestamp.reverse()
    expect(() => parseYahooHistory(bad, 'WIG.WA')).toThrow()
  })

  it('izoluje awarię Yahoo i deduplikuje pobieranie historii dla różnych zestawów', async () => {
    const fetch = vi.fn(async (url: string | URL) => String(url).includes('gpwbenchmark.pl')
      ? Response.json(gpw) : new Response(null, { status: 503 }))
    vi.stubGlobal('fetch', fetch)
    const [result] = await Promise.all(['WIG.WA,^GSPC', 'WIG.WA'].map(symbols =>
      dashboardData(new URL('https://localhost/api/quotes?history=1&symbols=' + symbols))))
    const history = parseHistory(result.body, ['WIG.WA', '^GSPC'])
    expect(history[0].points).toHaveLength(2)
    expect(history[1].points).toBeNull()
    expect(fetch.mock.calls.filter(([url]) => String(url).includes('gpwbenchmark.pl'))).toHaveLength(1)
  })
})
