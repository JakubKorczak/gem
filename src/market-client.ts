import { ASSETS } from './shared/assets'
import { isRecord } from './shared/quotes'
import { formatDate } from './format'
import { parseMarketResponse } from './shared/market-schema'
import { signalPeriod } from './calendar'
import type { MarketResponse } from './types'

const SNAPSHOT_VERSION = 4
const SNAPSHOT_STORAGE_KEY = 'gem-last-market-signal-v4'
const LEGACY_SNAPSHOT_STORAGE_KEYS = ['gem-last-market-signal-v3', 'gem-last-market-signal-v2', 'gem-last-market-signal-v1']

export const MARKET_QUERY_DEFAULTS = {
  staleTime: 15 * 60 * 1000,
  retry: 1,
  refetchOnWindowFocus: 'always',
  refetchOnReconnect: 'always',
} as const

export function marketQueryKey(lseDay: string) {
  return ['market', lseDay.slice(0, 7)] as const
}

export type MarketDataMode = 'live' | 'cached-current' | 'stale'

export type ClientMarketData = MarketResponse & {
  dataMode: MarketDataMode
  isActionable: boolean
  isOfflineSnapshot: boolean
  snapshotSavedAt: string
  blockedReason?: string
}

type StoredSnapshot = {
  version: typeof SNAPSHOT_VERSION
  savedAt: string
  market: MarketResponse
  blockedReason?: string
}

function isStoredSnapshot(value: unknown): value is StoredSnapshot {
  return typeof value === 'object' && value !== null
    && 'version' in value && value.version === SNAPSHOT_VERSION
    && 'savedAt' in value && typeof value.savedAt === 'string'
    && !Number.isNaN(Date.parse(value.savedAt))
    && (!('blockedReason' in value) || (typeof value.blockedReason === 'string' && value.blockedReason.length > 0))
    && 'market' in value
}

export function parseStoredSnapshot(raw: string): StoredSnapshot {
  const value: unknown = JSON.parse(raw)
  if (!isStoredSnapshot(value)) throw new Error('Nieobsługiwana wersja zapisanego sygnału')
  return { ...value, market: parseMarketResponse(value.market) }
}

function saveSnapshot(snapshot: StoredSnapshot) {
  try {
    localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(snapshot))
    LEGACY_SNAPSHOT_STORAGE_KEYS.forEach((key) => localStorage.removeItem(key))
  } catch {
    // When the updated snapshot no longer fits, do not leave the prior one actionable.
    if (snapshot.blockedReason) {
      try { localStorage.removeItem(SNAPSHOT_STORAGE_KEY) } catch { /* Storage is disabled. */ }
    }
  }
}

function readSnapshot(): StoredSnapshot | null {
  try {
    const current = localStorage.getItem(SNAPSHOT_STORAGE_KEY)
    if (current) return parseStoredSnapshot(current)

    const legacy = localStorage.getItem('gem-last-market-signal-v3')
    if (legacy) {
      const old = JSON.parse(legacy)
      if (old.version === 3 && Array.isArray(old.market?.assets)) {
        const snapshot = parseStoredSnapshot(JSON.stringify({
          ...old, version: SNAPSHOT_VERSION, blockedReason: 'Zapis wymaga ponownego potwierdzenia przez serwer.',
          market: { ...old.market, assets: old.market.assets.map((asset: object) => ({ ...asset, provider: 'Yahoo Finance' })) },
        }))
        saveSnapshot(snapshot)
        return snapshot
      }
    }
    return null
  } catch {
    try {
      localStorage.removeItem(SNAPSHOT_STORAGE_KEY)
      LEGACY_SNAPSHOT_STORAGE_KEYS.forEach((key) => localStorage.removeItem(key))
    } catch {
      // Pamięć przeglądarki może być całkowicie niedostępna.
    }
    return null
  }
}

function snapshotMode(market: MarketResponse, preferred: Exclude<MarketDataMode, 'stale'>): MarketDataMode {
  const expected = signalPeriod()
  const isCurrent = expected.calendarVerified
    && market.signalMonth === expected.signalMonth
    && market.signalDate === expected.signalDate
    && market.signalStartDate === expected.signalStartDate
    && market.quality.expectedSignalDate === expected.signalDate
    && market.quality.expectedSignalStartDate === expected.signalStartDate
  return isCurrent ? preferred : 'stale'
}

function withClientState(snapshot: StoredSnapshot, dataMode: MarketDataMode): ClientMarketData {
  return {
    ...snapshot.market,
    dataMode,
    isActionable: dataMode !== 'stale',
    isOfflineSnapshot: dataMode !== 'live',
    snapshotSavedAt: snapshot.savedAt,
    blockedReason: snapshot.blockedReason,
  }
}

function errorMessage(value: unknown) {
  if (!isRecord(value)) return 'Nieprawidłowa odpowiedź serwera notowań.'
  if (value.code === 'INCOMPLETE_MONTH_END' && Array.isArray(value.missing)) {
    const missing = value.missing.flatMap((item: unknown) => {
      if (!isRecord(item) || typeof item.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)
        || !Number.isFinite(Date.parse(item.date))) return []
      const asset = ASSETS.find(asset => asset.ticker === item.ticker)
      return asset ? [asset.shortTicker + ' z ' + formatDate(item.date)] : []
    })
    if (missing.length === 1) return 'Brakuje skorygowanej ceny zamknięcia dla ' + missing[0] + ' r.'
    if (missing.length > 1) return 'Brak skorygowanych cen zamknięcia dla ' + missing.join(', ') + '.'
  }
  return typeof value.error === 'string' && value.error ? value.error : 'Nie udało się potwierdzić danych GEM.'
}

function fallback(message: string, block = false, allowed?: string[]): ClientMarketData {
  const snapshot = readSnapshot()
  if (!snapshot) throw new Error(message)
  if (allowed && snapshot.market.assets.some(a => a.provider === 'EODHD' && !allowed.includes(a.ticker))) {
    block = true
    message = 'Zapis korzysta z wyłączonego źródła i wymaga ponownej weryfikacji.'
  }
  if (block) {
    snapshot.blockedReason = message
    saveSnapshot(snapshot)
  }
  return withClientState(snapshot, snapshot.blockedReason ? 'stale' : snapshotMode(snapshot.market, 'cached-current'))
}

export async function getMarketData(): Promise<ClientMarketData> {
  let response: Response
  try {
    response = await fetch('/api/market', { cache: 'no-store', signal: AbortSignal.timeout(18_000) })
  } catch {
    return fallback('Nie udało się połączyć z serwerem notowań.')
  }

  // A previous service worker can return cached HTTP data even after a quality error.
  if (response.headers.get('X-GEM-Cache') === 'true') {
    return fallback('Odśwież aplikację, aby zweryfikować sygnał.', true)
  }
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const temporary = isRecord(body) && body.code === 'UPSTREAM_UNAVAILABLE'
    const allowed = temporary && Array.isArray(body.eodhdTickers) ? body.eodhdTickers : []
    return fallback(errorMessage(body), !temporary, temporary ? allowed : undefined)
  }

  let market: MarketResponse
  try {
    market = parseMarketResponse(body)
  } catch {
    return fallback('Serwer zwrócił niespójne dane sygnału.', true)
  }
  if (snapshotMode(market, 'live') !== 'live') {
    return fallback('Dane nie odpowiadają bieżącemu okresowi sygnału.', true)
  }
  const snapshot = { version: SNAPSHOT_VERSION, savedAt: new Date().toISOString(), market } as const
  saveSnapshot(snapshot)
  return withClientState(snapshot, 'live')
}
