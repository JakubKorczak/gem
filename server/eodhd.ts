import { ASSETS, type AssetTicker } from '../src/shared/assets.js'
import { isLseTradingDay, LSE_CALENDAR_VERIFIED_THROUGH_YEAR } from '../src/calendar.js'
import { checkedPoints, type Close } from '../src/shared/history.js'
import { isRecord } from '../src/shared/quotes.js'

type Use = 'chart' | 'signal'
type Row = { date: string; close: number; adjusted_close?: number }
const pending = new Map<string, Promise<unknown>>()

// Each list contains only listings approved for this specific use, e.g. CNDX.L.
export function enabled(ticker: string, use: Use) {
  const list = use === 'chart' ? process.env.GEM_EODHD_CHART : process.env.GEM_EODHD_SIGNAL
  return Boolean(process.env.EODHD_API_TOKEN && ASSETS.some(asset => asset.ticker === ticker)
    && list?.split(',').some(symbol => symbol.trim() === ticker))
}

function request(path: string) {
  const token = process.env.EODHD_API_TOKEN
  if (!token) throw new Error('Brak klucza EODHD')
  const existing = pending.get(path)
  if (existing) return existing
  const url = new URL('https://eodhd.com/api/' + path)
  url.searchParams.set('fmt', 'json')
  url.searchParams.set('api_token', token)
  const promise = fetch(url, { signal: AbortSignal.timeout(2500), redirect: 'error' })
    .then(async response => {
      if (!response.ok) throw new Error('EODHD HTTP ' + response.status)
      return await response.json() as unknown
    }).finally(() => pending.delete(path))
  pending.set(path, promise)
  return promise
}

export async function fetchEodHistory(ticker: AssetTicker, from: string, to: string): Promise<Row[]> {
  const asset = ASSETS.find(a => a.ticker === ticker)!
  const listings = await request('exchange-symbol-list/LSE?type=etf')
  if (!Array.isArray(listings)) throw new Error('Nieprawidłowy wykaz ETF')
  const matches = listings.filter(row => isRecord(row) && row.Code === asset.shortTicker)
  const listing = matches[0]
  if (matches.length !== 1 || listing.Exchange !== 'LSE' || listing.Currency !== 'USD'
    || listing.Isin !== asset.isin || listing.Type !== 'ETF') throw new Error('Niepotwierdzone notowanie ETF')
  const rows = await request(`eod/${asset.shortTicker}.LSE?from=${from}&to=${to}&period=d&order=a`)
  if (!Array.isArray(rows)) throw new Error('Brak danych dziennych')
  const points = checkedPoints(rows)
  return points.map(({ date, close }, index) => {
    if (date < from || date > to || !isLseTradingDay(new Date(date))) throw new Error('Nieprawidłowa sesja LSE')
    return { date, close, adjusted_close: rows[index].adjusted_close }
  })
}

// Allow only floating point representation differences on common dates.
export function verifyOverlap(primary: Close[], secondary: Close[]) {
  const prices = new Map(primary.map(p => [p.date, p.close]))
  let count = 0
  for (const point of secondary) {
    const price = prices.get(point.date)
    if (price === undefined) continue
    if (Math.abs(point.close - price) > price * 1e-6) throw new Error('Konflikt cen z Yahoo')
    count++
  }
  if (count < 2) throw new Error('Brak dwóch wspólnych sesji kontrolnych')
}

export async function alternative(ticker: AssetTicker, use: Use, from: string, to: string, primary: Close[]) {
  if (!enabled(ticker, use) || Number(to.slice(0, 4)) > LSE_CALENDAR_VERIFIED_THROUGH_YEAR) return null
  const started = Date.now()
  let accepted = false
  try {
    const rows = await fetchEodHistory(ticker, from, to)
    const points = checkedPoints(rows.map(row => ({
      date: row.date, close: use === 'signal' ? row.adjusted_close : row.close,
    })))
    verifyOverlap(primary, points)
    if (use === 'signal' && (points[0].date !== from || points.at(-1)?.date !== to)) return null
    accepted = true
    return points
  } catch {
    // Never log upstream errors that could include the API token.
    return null
  } finally {
    console.info('EODHD', { ticker, use, from, to, accepted, elapsedMs: Date.now() - started })
  }
}
