import { checkedPoints, type Close, type HistoryEntry } from '../src/shared/history.js'
import { instrument, type Ticker } from '../src/shared/instruments.js'
import { isPositiveNumber, isRecord } from '../src/shared/quotes.js'
import { fetchYahooChart } from './yahoo.js'

const cache = new Map<Ticker, { expires: number; points: Close[] }>()
const pending = new Map<Ticker, Promise<HistoryEntry>>()

export function parseGpwHistory(payload: unknown, isin: string) {
  const item: unknown = Array.isArray(payload) ? payload[0] : null
  if (!isRecord(item) || item.isin !== isin || item.mode !== '1R' || !Array.isArray(item.data)) {
    throw new Error('Brak danych GPW')
  }
  const warsaw = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' })
  return checkedPoints(item.data.map((point: unknown) => {
    if (!isRecord(point) || !isPositiveNumber(point.t)) throw new Error('Brak daty GPW')
    return { date: warsaw.format(point.t * 1000), close: point.c }
  }))
}

export function parseYahooHistory(payload: unknown, ticker: Ticker) {
  const expected = instrument(ticker)
  const chart = isRecord(payload) && isRecord(payload.chart) ? payload.chart : null
  const result: unknown = Array.isArray(chart?.result) ? chart.result[0] : null
  if (!isRecord(result) || chart?.error || !isRecord(result.meta) || result.meta.symbol !== ticker
    || result.meta.currency !== expected.currency || result.meta.exchangeName !== expected.exchange
    || result.meta.dataGranularity !== '1d' || !isRecord(result.indicators)) throw new Error('Niepoprawna seria')
  const times = result.timestamp
  const closes: unknown = Array.isArray(result.indicators.quote) ? result.indicators.quote[0]?.close : null
  if (!Array.isArray(times) || !Array.isArray(closes) || times.length !== closes.length) throw new Error('Brak cen')
  return checkedPoints(times.flatMap((time: unknown, index) => {
    if (!isPositiveNumber(time)) throw new Error('Brak daty')
    const date = new Date(time * 1000).toISOString().slice(0, 10)
    return closes[index] === null ? [] : [{ date, close: closes[index] }]
  }))
}

async function fetchHistory(ticker: Ticker) {
  const item = instrument(ticker)
  if ('gpwIsin' in item) {
    const url = new URL('https://gpwbenchmark.pl/chart-json.php')
    url.searchParams.set('req', JSON.stringify([{ isin: item.gpwIsin, mode: '1R' }]))
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    if (!response.ok) throw new Error('Brak odpowiedzi GPW')
    return parseGpwHistory(await response.json(), item.gpwIsin)
  }
  return parseYahooHistory(await fetchYahooChart(ticker, '1y', '1d'), ticker)
}

function historyFor(ticker: Ticker): Promise<HistoryEntry> {
  const stored = cache.get(ticker)
  if (stored && stored.expires > Date.now()) return Promise.resolve({ ticker, points: stored.points })
  const inflight = pending.get(ticker)
  if (inflight) return inflight
  const request = fetchHistory(ticker).then(points => {
    cache.set(ticker, { expires: Date.now() + 900_000, points })
    return { ticker, points }
  }).catch(() => ({ ticker, points: null })).finally(() => pending.delete(ticker))
  pending.set(ticker, request)
  return request
}

export function getHistory(tickers: Ticker[]) {
  return Promise.all(tickers.map(historyFor))
}
