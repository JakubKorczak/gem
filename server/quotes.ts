import { DEFAULT_TICKERS, instrument, type Ticker } from '../src/shared/instruments.js'
import { isPositiveNumber, isRecord } from '../src/shared/quotes.js'
import type { Quote, QuoteEntry, QuotesResponse } from '../src/shared/quotes.js'
import { fetchYahooChart } from './yahoo.js'

const cache = new Map<Ticker, { expires: number; quote: Quote }>()
const pending = new Map<Ticker, Promise<QuoteEntry>>()

function timestamp(value: unknown): string | null {
  if (!isPositiveNumber(value)) return null
  const date = new Date(value * 1000)
  return Number.isFinite(date.getTime()) ? date.toISOString() : null
}

export function parseYahooQuote(payload: unknown, ticker: Ticker, now = Date.now()): Quote {
  const chart = isRecord(payload) && isRecord(payload.chart) ? payload.chart : null
  const result: unknown = Array.isArray(chart?.result) ? chart.result[0] : null
  const meta = isRecord(result) && isRecord(result.meta) ? result.meta : null
  const expected = instrument(ticker)
  if (!meta || chart?.error || meta.symbol !== ticker || meta.currency !== expected.currency || meta.exchangeName !== expected.exchange
    || !isPositiveNumber(meta.regularMarketPrice) || !isPositiveNumber(meta.previousClose)) {
    throw new Error(`Brak poprawnej ceny dla ${ticker}`)
  }
  const quotedAt = timestamp(meta.regularMarketTime)
  if (!quotedAt || Date.parse(quotedAt) > now + 60_000) throw new Error(`Nieprawidłowy czas notowania ${ticker}`)
  const period = isRecord(meta.currentTradingPeriod) && isRecord(meta.currentTradingPeriod.regular)
    ? meta.currentTradingPeriod.regular : null
  const start = timestamp(period?.start)
  const end = timestamp(period?.end)
  const hasSession = start !== null && end !== null && Date.parse(start) < Date.parse(end)
  const indicators = isRecord(result) && isRecord(result.indicators) ? result.indicators : null
  const closes: unknown = Array.isArray(indicators?.quote) ? indicators.quote[0]?.close : null
  const trend = Array.isArray(closes) ? closes.filter(isPositiveNumber) : []
  return {
    ...(trend.length > 1 ? { trend } : {}),
    price: meta.regularMarketPrice,
    // chartPreviousClose is the start of the requested range, not necessarily yesterday.
    previousClose: meta.previousClose,
    quotedAt,
    sessionStart: hasSession ? start : null,
    sessionEnd: hasSession ? end : null,
  }
}

async function getQuote(ticker: Ticker): Promise<QuoteEntry> {
  const cached = cache.get(ticker)
  if (cached && cached.expires > Date.now()) return { ticker, quote: cached.quote }
  const inflight = pending.get(ticker)
  if (inflight) return inflight
  const request = fetchYahooChart(ticker, '1d', '5m').then(payload => {
    const quote = parseYahooQuote(payload, ticker)
    cache.set(ticker, { expires: Date.now() + 60_000, quote })
    return { ticker, quote }
  }).catch(() => ({ ticker, quote: null })).finally(() => pending.delete(ticker))
  pending.set(ticker, request)
  return request
}

export async function getQuotes(tickers = DEFAULT_TICKERS): Promise<QuotesResponse> {
  const quotes = await Promise.all(tickers.map(getQuote))
  return { generatedAt: new Date().toISOString(), quotes }
}
