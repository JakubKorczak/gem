import type { PricePoint } from '../src/types.js'
import { MarketDataError } from './market-error.js'

export const TWELVE_DATA_TIMEOUT_MS = 8_000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function fetchTwelveDataHistory(symbol: string, startDate: string, endDate: string, apiKey: string): Promise<PricePoint[]> {
  const url = new URL('https://api.twelvedata.com/time_series')
  url.search = new URLSearchParams({
    symbol, mic_code: 'XLON', interval: '1day', adjust: 'all', order: 'asc',
    start_date: startDate, end_date: endDate,
  }).toString()
  let body: unknown
  try {
    const response = await fetch(url, {
      headers: { Authorization: `apikey ${apiKey}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(TWELVE_DATA_TIMEOUT_MS),
    })
    if (!response.ok) throw new Error()
    body = await response.json()
  } catch {
    throw new MarketDataError('UPSTREAM_UNAVAILABLE', `Nie udało się pobrać historii ${symbol} z Twelve Data`)
  }
  if (!isRecord(body) || body.status !== 'ok') {
    throw new MarketDataError('UPSTREAM_UNAVAILABLE', `Twelve Data nie udostępniło historii ${symbol}`)
  }
  const meta = body.meta
  if (!isRecord(meta) || meta.symbol !== symbol || meta.mic_code !== 'XLON' || meta.currency !== 'USD'
      || meta.interval !== '1day' || !Array.isArray(body.values)) {
    throw new MarketDataError('INVALID_UPSTREAM_DATA', `Niepoprawne metadane Twelve Data dla ${symbol}`)
  }

  let previousDate = ''
  return body.values.map((row: unknown) => {
    const date = isRecord(row) ? row.datetime : undefined
    const rawClose = isRecord(row) ? row.close : undefined
    const close = typeof rawClose === 'string' || typeof rawClose === 'number' ? Number(rawClose) : NaN
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)
        || date <= previousDate || date < startDate || date > endDate
        || !Number.isFinite(close) || close <= 0) {
      throw new MarketDataError('INVALID_UPSTREAM_DATA', `Niepoprawne notowanie Twelve Data dla ${symbol}`)
    }
    previousDate = date
    return { date, close, normalized: 0 }
  })
}
