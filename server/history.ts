import { checkedPoints, type Close, type HistoryEntry } from '../src/shared/history.js'
import { instrument, type Ticker } from '../src/shared/instruments.js'
import { isPositiveNumber, isRecord } from '../src/shared/quotes.js'
import { ASSETS } from '../src/shared/assets.js'
import { isLseTradingDay, lseDateKey } from '../src/calendar.js'
import { alternative, enabled } from './eodhd.js'
import { fetchYahooChart } from './yahoo.js'

const cache = new Map<string, { expires: number; points: Close[] }>()
const pending = new Map<string, Promise<HistoryEntry>>()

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

export function parseYahooHistory(payload: unknown, ticker: Ticker, field: 'close' | 'adjusted' = 'close') {
  const expected = instrument(ticker)
  const chart = isRecord(payload) && isRecord(payload.chart) ? payload.chart : null
  const result: unknown = Array.isArray(chart?.result) ? chart.result[0] : null
  if (!isRecord(result) || chart?.error || !isRecord(result.meta) || result.meta.symbol !== ticker
    || result.meta.currency !== expected.currency || result.meta.exchangeName !== expected.exchange
    || result.meta.dataGranularity !== '1d' || !isRecord(result.indicators)) throw new Error('Niepoprawna seria')
  const times = result.timestamp
  const prices = field === 'adjusted' ? result.indicators.adjclose : result.indicators.quote
  const closes: unknown = Array.isArray(prices) ? prices[0]?.[field === 'adjusted' ? 'adjclose' : 'close'] : null
  if (!Array.isArray(times) || !Array.isArray(closes) || times.length !== closes.length) throw new Error('Brak cen')
  return checkedPoints(times.flatMap((time: unknown, index) => {
    if (!isPositiveNumber(time) || time > Date.now() / 1000 + 60) throw new Error('Nieprawidłowa data')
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
  const asset = ASSETS.find(a => a.ticker === ticker)
  const points = parseYahooHistory(await fetchYahooChart(ticker, asset ? '2y' : '1y', '1d'), ticker)
  if (!asset) return points

  // Yahoo's rolling 1y can omit the exact base around non-trading days.
  const today = lseDateKey()
  const last = points.at(-1)!.date
  const start = new Date(last)
  start.setUTCFullYear(start.getUTCFullYear() - 1)
  if (start.getUTCMonth() !== new Date(last).getUTCMonth()) start.setUTCDate(0)
  const from = start.toISOString().slice(0, 10)
  const window = points.filter(p => p.date >= from)
  if (!enabled(ticker, 'chart')) return checkedPoints(window)
  const known = new Set(window.map(p => p.date))
  const missing = new Set<string>()
  const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10)
  for (const day = start; day.getTime() < Date.parse(today); day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10)
    if (!known.has(date) && isLseTradingDay(day)) missing.add(date)
  }
  if (!missing.size) return checkedPoints(window)
  const extra = await alternative(asset.ticker, 'chart', from, yesterday, window)
  const additions = extra?.filter(p => missing.has(p.date)).map(p => ({ ...p, provider: 'EODHD' })) ?? []
  return checkedPoints([...window, ...additions].sort((a, b) => a.date.localeCompare(b.date)))
}

function historyFor(ticker: Ticker): Promise<HistoryEntry> {
  const key = ticker + ':' + enabled(ticker, 'chart')
  const stored = cache.get(key)
  if (stored && stored.expires > Date.now()) return Promise.resolve({ ticker, points: stored.points })
  const inflight = pending.get(key)
  if (inflight) return inflight
  const request = fetchHistory(ticker).then(points => {
    cache.set(key, { expires: Date.now() + 900_000, points })
    return { ticker, points }
  }).catch(() => ({ ticker, points: null })).finally(() => pending.delete(key))
  pending.set(key, request)
  return request
}

export function getHistory(tickers: Ticker[]) {
  return Promise.all(tickers.map(historyFor))
}
