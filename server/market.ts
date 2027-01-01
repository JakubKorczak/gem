import { parseMarketResponse } from '../src/shared/market-schema.js'
import { isPositiveNumber, isRecord } from '../src/shared/quotes.js'
import { ASSETS } from '../src/shared/assets.js'
import { LSE_CALENDAR_VERIFIED_THROUGH_YEAR, signalPeriod } from '../src/calendar.js'
import type { MarketResponse, PricePoint } from '../src/types.js'

import { alternative, enabled } from './eodhd.js'
import { fetchYahooChart } from './yahoo.js'
import { MarketDataError } from './market-error.js'
export { MarketDataError } from './market-error.js'
export { YAHOO_MAX_UPSTREAM_WAIT_MS } from './yahoo.js'

const cache = new Map<string, { expires: number; data: MarketResponse }>()

function normalizePoints(timestamps: unknown, closes: unknown): PricePoint[] {
  if (!Array.isArray(timestamps) || !Array.isArray(closes) || !timestamps.length || timestamps.length !== closes.length) {
    throw new MarketDataError('INVALID_UPSTREAM_DATA', 'Niespójna liczba dat i cen w źródle danych')
  }
  const points: PricePoint[] = []
  let previous = ''
  for (const [index, time] of timestamps.entries()) {
    const close: unknown = closes[index]
    if (!isPositiveNumber(time) || time > Date.now() / 1000 + 60 || (close !== null && !isPositiveNumber(close))) {
      throw new MarketDataError('INVALID_UPSTREAM_DATA', 'Nieprawidłowa data lub cena zamknięcia')
    }
    const date = new Date(time * 1000).toISOString().slice(0, 10)
    if (date <= previous) throw new MarketDataError('INVALID_UPSTREAM_DATA', 'Nieuporządkowane daty notowań')
    previous = date
    if (close !== null) points.push({ date, close, normalized: 0 })
  }
  return points
}

type AssetHistory = {
  provider: 'Yahoo Finance' | 'EODHD'
  ticker: (typeof ASSETS)[number]['ticker']
  currency: string
  exchange: string
  longName: string
  points: PricePoint[]
}

function pointAt(history: AssetHistory, isoDate: string) {
  return history.points.find((point) => point.date === isoDate)
}

async function fetchAssetHistory(ticker: (typeof ASSETS)[number]['ticker']): Promise<AssetHistory> {
  const payload = await fetchYahooChart(ticker)
  const chart = isRecord(payload) && isRecord(payload.chart) ? payload.chart : null
  const result: unknown = Array.isArray(chart?.result) ? chart.result[0] : null
  if (chart?.error || !isRecord(result) || !isRecord(result.meta) || result.meta.symbol !== ticker
    || result.meta.currency !== 'USD' || result.meta.exchangeName !== 'LSE' || result.meta.dataGranularity !== '1d'
    || !isRecord(result.indicators) || !Array.isArray(result.indicators.adjclose)) {
    throw new MarketDataError('INVALID_UPSTREAM_DATA', `Nieprawidłowe dane dla ${ticker}`)
  }
  return {
    ticker,
    provider: 'Yahoo Finance',
    currency: result.meta.currency,
    exchange: result.meta.exchangeName,
    longName: typeof result.meta.longName === 'string' ? result.meta.longName : ticker,
    points: normalizePoints(result.timestamp, result.indicators.adjclose[0]?.adjclose),
  }
}

function buildAsset(history: AssetHistory, signalStartDate: string, signalDate: string) {
  const signalStart = pointAt(history, signalStartDate)
  const signalEnd = pointAt(history, signalDate)
  if (!signalStart || !signalEnd) {
    throw new MarketDataError(
      'INCOMPLETE_MONTH_END',
      `Brak oczekiwanego notowania dla ${history.ticker}: ${!signalStart ? signalStartDate : signalDate}`,
    )
  }

  const points = history.points
    .filter((point) => point.date >= signalStart.date && point.date <= signalEnd.date)
    .map((point) => ({ ...point, normalized: ((point.close / signalStart.close) - 1) * 100 }))
  const last = history.points.at(-1)!

  return {
    ticker: history.ticker,
    provider: history.provider,
    currency: history.currency,
    exchange: history.exchange,
    longName: history.longName,
    lastPrice: last.close,
    signalPrice: signalEnd.close,
    signalStartPrice: signalStart.close,
    return12m: ((signalEnd.close / signalStart.close) - 1) * 100,
    lastTradingDay: last.date,
    signalDate: signalEnd.date,
    signalStartDate: signalStart.date,
    points,
  }
}

export async function getMarketData(): Promise<MarketResponse> {
  const period = signalPeriod()
  if (!period.calendarVerified) {
    throw new MarketDataError(
      'UNVERIFIED_CALENDAR',
      `Kalendarz LSE nie został jeszcze zweryfikowany dla sygnału ${period.signalMonth}`,
    )
  }

  const key = period.signalMonth + ':' + ASSETS.filter(a => enabled(a.ticker, 'signal')).map(a => a.ticker).join()
  const cached = cache.get(key)
  if (cached && cached.expires > Date.now()) return cached.data

  const results = await Promise.allSettled(ASSETS.map(async ({ ticker }): Promise<AssetHistory> => {
    const history = await fetchAssetHistory(ticker)
    const { signalStartDate, signalDate } = period
    if (pointAt(history, signalStartDate) && pointAt(history, signalDate)) return history
    const replacement = await alternative(ticker, 'signal', signalStartDate, signalDate, history.points)
    if (!replacement) return history
    return {
      ...history, provider: 'EODHD',
      points: replacement.map(point => ({ ...point, normalized: 0 })),
    }
  }))
  // A fast network error must not mask a confirmed data problem on another ETF.
  const histories: AssetHistory[] = []
  let unavailable: MarketDataError | undefined
  for (const result of results) {
    if (result.status === 'fulfilled') histories.push(result.value)
    else if (result.reason instanceof MarketDataError && result.reason.code === 'UPSTREAM_UNAVAILABLE') {
      unavailable = result.reason
    } else throw result.reason
  }
  const missing = histories.flatMap(history => [period.signalStartDate, period.signalDate]
    .filter(date => !pointAt(history, date))
    .map(date => ({ ticker: history.ticker, date })))
  if (missing.length) {
    const dates = missing.map(({ ticker, date }) => ticker + ' (' + date + ')').join(', ')
    throw new MarketDataError('INCOMPLETE_MONTH_END', 'Brakuje skorygowanych cen zamknięcia dla ' + dates, missing)
  }
  if (unavailable) throw unavailable
  const assets = histories.map((history) => buildAsset(history, period.signalStartDate, period.signalDate))
  const data: MarketResponse = {
    generatedAt: new Date().toISOString(),
    source: [...new Set(assets.map(asset => asset.provider))].join(', ') + ' — notowania LSE, ceny skorygowane',
    signalMonth: period.signalMonth,
    signalDate: period.signalDate,
    signalStartDate: period.signalStartDate,
    quality: {
      status: 'verified',
      expectedSignalDate: period.signalDate,
      expectedSignalStartDate: period.signalStartDate,
      calendarVerifiedThroughYear: LSE_CALENDAR_VERIFIED_THROUGH_YEAR,
    },
    assets,
  }

  try {
    parseMarketResponse(data)
  } catch {
    throw new MarketDataError('INVALID_UPSTREAM_DATA', 'Niespójne dane sygnału GEM')
  }
  cache.set(key, { expires: Date.now() + 15 * 60 * 1000, data })
  return data
}
