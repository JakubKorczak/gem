import type { HistoryEntry } from './shared/history'
import type { Ticker } from './shared/instruments'
import type { QuoteEntry } from './shared/quotes'

export const PERIODS = ['1T', '1M', '3M', '6M', '1R'] as const
export type Period = typeof PERIODS[number]

const colors: Record<Ticker, [dark: string, light: string]> = {
  'EIMI.L': ['#c0f464', '#618606'],
  'IWDA.L': ['#69a5ff', '#2367db'],
  'CNDX.L': ['#bd8bff', '#9344d5'],
  'CBU0.L': ['#ffab60', '#cd6109'],
  'IB01.L': ['#43d8cd', '#008b82'],
  'ETFBM40TR.WA': ['#ff926e', '#d55531'],
  'ETFBW20TR.WA': ['#9985ff', '#7553dc'],
  'ETFBNDXPL.WA': ['#4895ef', '#115f9d'],
  'ETFBSPXPL.WA': ['#f077c1', '#b74792'],
  'ETFBS80TR.WA': ['#44bfd2', '#007589'],
  'ETFBCASH.WA': ['#eab445', '#946100'],
  'ETFBTBSP.WA': ['#32d79a', '#00764a'],
  'WIG.WA': ['#fc789a', '#cf3560'],
  'WIG20.WA': ['#f7d452', '#a67d00'],
  'MWIG40.WA': ['#5bcaff', '#0881bb'],
  'SWIG80.WA': ['#f08cfa', '#bc37bb'],
  '^GSPC': ['#70dd90', '#198549'],
  '^NDX': ['#fc705b', '#d03e27'],
  '^GDAXI': ['#a8acff', '#5e5bbd'],
}

export function seriesColor(ticker: Ticker, dark: boolean) {
  return colors[ticker][dark ? 0 : 1]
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
