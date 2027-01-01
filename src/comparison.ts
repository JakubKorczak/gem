import type { HistoryEntry } from './shared/history'
import { INSTRUMENTS, type Ticker } from './shared/instruments'
import type { QuoteEntry } from './shared/quotes'

export const PERIODS = ['1T', '1M', '3M', '6M', '1R'] as const
export type Period = typeof PERIODS[number]

export function seriesColor(ticker: Ticker, dark: boolean) {
  const index = INSTRUMENTS.findIndex(item => item.ticker === ticker)
  const palette = dark
    ? ['#c0f464', '#69a5ff', '#bd8bff', '#ffab60', '#43d8cd', '#fc789a', '#f7d452', '#5bcaff', '#f08cfa', '#70dd90', '#fc705b', '#a8acff']
    : ['#618606', '#2367db', '#9344d5', '#cd6109', '#008b82', '#cf3560', '#a67d00', '#0881bb', '#bc37bb', '#198549', '#d03e27', '#5e5bbd']
  return palette[index]
}

export type Series = { ticker: Ticker; values: Map<string, number> }

function cutoff(end: string, period: Period) {
  const date = new Date(end)
  if (period === '1T') date.setUTCDate(date.getUTCDate() - 7)
  else {
    const day = date.getUTCDate()
    date.setUTCMonth(date.getUTCMonth() - (period === '1R' ? 12 : Number(period[0])), 1)
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0))
    date.setUTCDate(Math.min(day, last.getUTCDate()))
  }
  return date.toISOString().slice(0, 10)
}

export function comparison(history: HistoryEntry[], quotes: QuoteEntry[], period: Period) {
  const prices = history.flatMap(({ ticker, points }) => {
    if (!points) return []
    const values = new Map(points.map(point => [point.date, point.close]))
    const quote = quotes.find(entry => entry.ticker === ticker)?.quote
    if (quote) {
      const date = new Date(quote.quotedAt).toISOString().slice(0, 10)
      if (date > points.at(-1)!.date) values.set(date, quote.price)
    }
    return [{ ticker, values }]
  })
  const dates = [...new Set(prices.flatMap(item => [...item.values.keys()]))].sort()
  if (!dates.length) return { labels: [], series: [] }
  const from = cutoff(dates.at(-1)!, period)
  const available = prices.filter(item => dates.filter(date => date >= from && item.values.has(date)).length >= 2)
  const start = dates.find(date => date >= from && available.every(item => item.values.has(date)))
  if (!start) return { labels: [], series: [] }
  const labels = dates.filter(date => date >= start && available.some(item => item.values.has(date)))
  const series = available.flatMap(({ ticker, values }) => {
    const base = values.get(start)!
    const normalized = new Map<string, number>()
    for (const [date, close] of values) {
      if (date >= start) normalized.set(date, (close / base - 1) * 100)
    }
    return normalized.size > 1 ? [{ ticker, values: normalized }] : []
  })
  return { labels, series }
}
