import { isPositiveNumber, isRecord } from './quotes.js'
import type { Ticker } from './instruments.js'

export type Close = { date: string; close: number; provider?: 'EODHD' }
export type HistoryEntry = { ticker: Ticker; points: Close[] | null }

export function checkedPoints(points: unknown): Close[] {
  let previous = ''
  if (!Array.isArray(points) || points.length < 2) throw new Error('Brak historii cen')
  return points.map((point: unknown) => {
    if (!isRecord(point) || !isPositiveNumber(point.close) || typeof point.date !== 'string'
      || !/^\d{4}-\d{2}-\d{2}$/.test(point.date) || point.date <= previous
      || new Date(point.date).toISOString().slice(0, 10) !== point.date) {
      throw new Error('Nieprawidłowa historia cen')
    }
    previous = point.date
    if (point.provider !== undefined && point.provider !== 'EODHD') throw new Error('Nieznane źródło ceny')
    return { date: point.date, close: point.close, ...(point.provider === 'EODHD' ? { provider: 'EODHD' as const } : {}) }
  })
}

export function parseHistory(value: unknown, tickers: Ticker[]): HistoryEntry[] {
  if (!Array.isArray(value) || value.length !== tickers.length) throw new Error('Brak historii cen')
  return tickers.map(ticker => {
    const entry: unknown = value.find(item => isRecord(item) && item.ticker === ticker)
    if (!isRecord(entry)) throw new Error('Brak historii cen')
    return { ticker, points: entry.points === null ? null : checkedPoints(entry.points) }
  })
}
