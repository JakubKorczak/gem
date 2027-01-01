import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ASSETS } from './shared/assets'
import { getMarketData, MARKET_QUERY_DEFAULTS, marketQueryKey, parseStoredSnapshot } from './market-client'

function storedSnapshot() {
  const start = 100
  const end = 110
  return JSON.stringify({
    version: 4,
    savedAt: '2026-09-02T10:05:00.000Z',
    market: {
      generatedAt: '2026-09-02T10:00:00.000Z',
      source: 'Test',
      signalMonth: '2026-09',
      signalDate: '2026-08-28',
      signalStartDate: '2025-08-29',
      quality: {
        status: 'verified',
        expectedSignalDate: '2026-08-28',
        expectedSignalStartDate: '2025-08-29',
        calendarVerifiedThroughYear: 2026,
      },
      assets: ASSETS.map((asset) => ({
        ticker: asset.ticker, provider: 'Yahoo Finance',
        currency: 'USD',
        exchange: 'LSE',
        longName: asset.fullName,
        lastPrice: end,
        signalPrice: end,
        signalStartPrice: start,
        return12m: ((end / start) - 1) * 100,
        lastTradingDay: '2026-08-28',
        signalDate: '2026-08-28',
        signalStartDate: '2025-08-29',
        points: [
          { date: '2025-08-29', close: start, normalized: 0 },
          { date: '2026-08-28', close: end, normalized: 10 },
        ],
      })),
    },
  })
}

describe('snapshot danych rynkowych', () => {
  const values = new Map<string, string>()

  beforeEach(() => {
    values.clear()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('accepts the current version with a complete market payload', () => {
    expect(parseStoredSnapshot(storedSnapshot()).version).toBe(4)
  })

  it('zmienia klucz zapytania wraz z londyńskim miesiącem i zawsze odświeża po wznowieniu', () => {
    expect(marketQueryKey('2026-08-31')).toEqual(['market', '2026-08'])
    expect(marketQueryKey('2026-09-01')).toEqual(['market', '2026-09'])
    expect(MARKET_QUERY_DEFAULTS.refetchOnWindowFocus).toBe('always')
    expect(MARKET_QUERY_DEFAULTS.refetchOnReconnect).toBe('always')
  })

  it('rejects a snapshot without an explicit current version', () => {
    const snapshot = JSON.parse(storedSnapshot()) as { version: number }
    snapshot.version = 2
    expect(() => parseStoredSnapshot(JSON.stringify(snapshot))).toThrow('wersja')
  })

  it('returns the last validated snapshot when the API becomes unavailable', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-02T10:00:00Z'))
    const market = (JSON.parse(storedSnapshot()) as { market: unknown }).market
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(market)))

    const online = await getMarketData()
    expect(online.isOfflineSnapshot).toBe(false)

    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    const offline = await getMarketData()
    expect(offline.isOfflineSnapshot).toBe(true)
    expect(offline.dataMode).toBe('cached-current')
    expect(offline.isActionable).toBe(true)
    expect(offline.signalDate).toBe(online.signalDate)
    vi.useRealTimers()
  })

  it('marks a snapshot from a previous month as stale and non-actionable', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-02T10:00:00Z'))
    values.set('gem-last-market-signal-v4', storedSnapshot())
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))

    const stale = await getMarketData()

    expect(stale.dataMode).toBe('stale')
    expect(stale.isActionable).toBe(false)
    vi.useRealTimers()
  })

  it('rejects transaction guidance when the month matches but exact LSE dates do not', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-02T10:00:00Z'))
    const snapshot = JSON.parse(storedSnapshot()) as {
      market: {
        signalDate: string
        signalStartDate: string
        quality: { expectedSignalDate: string; expectedSignalStartDate: string }
        assets: Array<{
          signalDate: string
          signalStartDate: string
          lastTradingDay: string
          points: Array<{ date: string }>
        }>
      }
    }
    snapshot.market.signalDate = '2026-08-27'
    snapshot.market.signalStartDate = '2025-08-28'
    snapshot.market.quality.expectedSignalDate = '2026-08-27'
    snapshot.market.quality.expectedSignalStartDate = '2025-08-28'
    snapshot.market.assets.forEach((asset) => {
      asset.signalDate = '2026-08-27'
      asset.signalStartDate = '2025-08-28'
      asset.lastTradingDay = '2026-08-27'
      asset.points[0].date = '2025-08-28'
      asset.points[1].date = '2026-08-27'
    })
    values.set('gem-last-market-signal-v4', JSON.stringify(snapshot))
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))

    const stale = await getMarketData()

    expect(stale.signalMonth).toBe('2026-09')
    expect(stale.dataMode).toBe('stale')
    expect(stale.isActionable).toBe(false)
    vi.useRealTimers()
  })

  it.each(['INCOMPLETE_MONTH_END', 'INVALID_UPSTREAM_DATA', 'UNVERIFIED_CALENDAR', 'bad body'])(
    'blocks a current snapshot after %s, including offline restart, until fresh valid data arrive', async code => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-09-02T10:00:00Z'))
      const { market } = JSON.parse(storedSnapshot())
      values.set('gem-last-market-signal-v4', storedSnapshot())
      vi.stubGlobal('fetch', vi.fn(async () => code === 'bad body' ? Response.json({}) :
        Response.json({ code, error: 'Błąd danych' }, { status: 502 })))
      expect((await getMarketData()).isActionable).toBe(false)
      vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
      vi.resetModules()
      const client = await import('./market-client')
      expect(await client.getMarketData()).toMatchObject({ isActionable: false, dataMode: 'stale' })
      vi.stubGlobal('fetch', vi.fn(async () => Response.json(market)))
      expect((await client.getMarketData()).isActionable).toBe(true)
      vi.useRealTimers()
    })

  it('blocks archived v3 snapshots but retains their history', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-02T10:00:00Z'))
    const snapshot = JSON.parse(storedSnapshot())
    snapshot.version = 3
    for (const asset of snapshot.market.assets) delete asset.provider
    values.set('gem-last-market-signal-v3', JSON.stringify(snapshot))
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    expect(await getMarketData()).toMatchObject({ dataMode: 'stale', isActionable: false, signalMonth: '2026-09' })
    expect(values.has('gem-last-market-signal-v3')).toBe(false)
  })

  it('distinguishes a temporary failure from disabling a source used by the snapshot', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-02T10:00:00Z'))
    const snapshot = JSON.parse(storedSnapshot())
    snapshot.market.assets[0].provider = 'EODHD'
    values.set('gem-last-market-signal-v4', JSON.stringify(snapshot))
    const eodhdTickers = ['EIMI.L']
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 'UPSTREAM_UNAVAILABLE', eodhdTickers }, { status: 502 })))
    expect((await getMarketData()).isActionable).toBe(true)
    eodhdTickers.pop()
    expect((await getMarketData()).isActionable).toBe(false)
  })

  it('names the ETF and the required date if there is no local snapshot', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      code: 'INCOMPLETE_MONTH_END', missing: [{ ticker: 'CNDX.L', date: '2025-12-31' }],
    }, { status: 502 })))
    await expect(getMarketData()).rejects.toThrow('CNDX z 31 grudnia 2025 r.')
  })

  it('recovers from an API failure when the network response returns', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-02T10:00:00Z'))
    values.set('gem-last-market-signal-v4', storedSnapshot())
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    expect((await getMarketData()).dataMode).toBe('cached-current')

    const market = (JSON.parse(storedSnapshot()) as { market: unknown }).market
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(market)))
    const recovered = await getMarketData()

    expect(recovered.dataMode).toBe('live')
    expect(recovered.isActionable).toBe(true)
    vi.useRealTimers()
  })
})
