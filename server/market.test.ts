import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const DAY_MS = 24 * 60 * 60 * 1000

function yahooPayload() {
  const start = Date.UTC(2024, 7, 1)
  const end = Date.UTC(2026, 7, 24)
  const timestamps: number[] = []
  const closes: number[] = []

  for (let time = start, index = 0; time <= end; time += DAY_MS, index += 1) {
    timestamps.push(time / 1000)
    closes.push(100 + index * 0.1)
  }

  return {
    chart: {
      result: [{
        meta: { currency: 'USD', exchangeName: 'LSE', longName: 'Test ETF' },
        timestamp: timestamps,
        indicators: { adjclose: [{ adjclose: closes }] },
      }],
    },
  }
}

function yahooPayloadWithMonthEndHoliday(missingDate?: string) {
  const start = Date.UTC(2024, 7, 1)
  const end = Date.UTC(2026, 7, 31)
  const timestamps: number[] = []
  const closes: number[] = []

  for (let time = start, index = 0; time <= end; time += DAY_MS) {
    const date = new Date(time)
    const isoDate = date.toISOString().slice(0, 10)
    const isWeekend = date.getUTCDay() === 0 || date.getUTCDay() === 6
    const isMonthEndHoliday = isoDate === '2026-08-31'

    if (!isWeekend && !isMonthEndHoliday && isoDate !== missingDate) {
      timestamps.push(time / 1000)
      closes.push(100 + index * 0.1)
      index += 1
    }
  }

  return {
    chart: {
      result: [{
        meta: { currency: 'USD', exchangeName: 'LSE', longName: 'Test ETF' },
        timestamp: timestamps,
        indicators: { adjclose: [{ adjclose: closes }] },
      }],
    },
  }
}

function yahooPayloadForDates(dates: string[]) {
  return {
    chart: {
      result: [{
        meta: { currency: 'USD', exchangeName: 'LSE', longName: 'Test ETF' },
        timestamp: dates.map((date) => Date.parse(`${date}T12:00:00Z`) / 1000),
        indicators: { adjclose: [{ adjclose: dates.map((_date, index) => 100 + index * 10) }] },
      }],
    },
  }
}

beforeEach(() => {
  vi.stubEnv('TWELVE_DATA_API_KEY', '')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('getMarketData', () => {
  it('uses the alternate Yahoo host when the primary host returns text instead of JSON', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-25T12:00:00Z'))
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes('query2.finance.yahoo.com')) {
        return new Response('A server error has occurred', {
          status: 200,
          headers: { 'Content-Type': 'text/plain' },
        })
      }

      return Response.json(yahooPayload())
    })
    vi.stubGlobal('fetch', fetchMock)

    const { getMarketData } = await import('./market')
    const result = await getMarketData()

    expect(result.assets).toHaveLength(5)
    expect(fetchMock).toHaveBeenCalledTimes(10)
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('query1.finance.yahoo.com'))).toHaveLength(5)
  })

  it('anchors the 12-month window to calendar month-end when the final session is earlier', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-02T12:00:00Z'))
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(yahooPayloadWithMonthEndHoliday())))

    const { getMarketData } = await import('./market')
    const result = await getMarketData()

    expect(result.signalDate).toBe('2026-08-28')
    expect(result.signalStartDate).toBe('2025-08-29')
    expect(result.assets.every((asset) => asset.signalStartDate === '2025-08-29')).toBe(true)
  })

  it('rejects the signal when a single asset is missing the expected final session', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-02T12:00:00Z'))
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
      const missingDate = String(input).includes('CNDX.L') ? '2026-08-28' : undefined
      return Response.json(yahooPayloadWithMonthEndHoliday(missingDate))
    }))

    const { getMarketData } = await import('./market')
    await expect(getMarketData()).rejects.toMatchObject({ code: 'INCOMPLETE_MONTH_END' })
  })

  it('uses the previous February month-end for a leap-day signal', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2024-03-01T12:00:00Z'))
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(yahooPayloadForDates([
      '2023-02-28',
      '2023-03-01',
      '2024-02-29',
    ]))))

    const { getMarketData } = await import('./market')
    const result = await getMarketData()

    expect(result.signalStartDate).toBe('2023-02-28')
    expect(result.signalDate).toBe('2024-02-29')
  })

  it('keeps both upstream attempts within the configured Vercel function limit', async () => {
    const { YAHOO_MAX_UPSTREAM_WAIT_MS } = await import('./market')
    const { default: config } = await import('../vercel.json')
    const { TWELVE_DATA_TIMEOUT_MS } = await import('./twelve-data')
    expect(YAHOO_MAX_UPSTREAM_WAIT_MS + TWELVE_DATA_TIMEOUT_MS)
      .toBeLessThan(config.functions['api/market.ts'].maxDuration * 1000)
  })

  it('rejects unexpected exchange metadata instead of fabricating LSE data', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-02T12:00:00Z'))
    const payload = yahooPayloadWithMonthEndHoliday()
    payload.chart.result[0].meta.exchangeName = 'GER'
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(payload)))

    const { getMarketData } = await import('./market')
    await expect(getMarketData()).rejects.toMatchObject({ code: 'INVALID_UPSTREAM_DATA' })
  })

  it('returns quality metadata for the exact verified signal period', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-02T12:00:00Z'))
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(yahooPayloadWithMonthEndHoliday())))

    const { getMarketData } = await import('./market')
    const result = await getMarketData()

    expect(result.signalMonth).toBe('2026-09')
    expect(result.quality).toEqual({
      status: 'verified',
      expectedSignalDate: '2026-08-28',
      expectedSignalStartDate: '2025-08-29',
      calendarVerifiedThroughYear: 2026,
    })
  })

  it('refuses to publish a signal for an unverified future LSE calendar', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-02-02T12:00:00Z'))
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const { getMarketData } = await import('./market')
    await expect(getMarketData()).rejects.toMatchObject({ code: 'UNVERIFIED_CALENDAR' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

function decemberFallback(fetchBackup: () => Response) {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-01T10:00:00Z'))
  vi.stubEnv('TWELVE_DATA_API_KEY', 'unit-test-key')
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input))
    if (url.hostname === 'api.twelvedata.com') return fetchBackup()
    const payload = yahooPayloadForDates(['2025-11-28', '2026-11-27', '2026-11-30', '2026-12-01'])
    if (url.pathname.endsWith('/EIMI.L')) {
      const closes: Array<number | null> = payload.chart.result[0].indicators.adjclose[0].adjclose
      closes[2] = null
    }
    return Response.json(payload)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const backupData = {
  status: 'ok',
  meta: { symbol: 'EIMI', interval: '1day', mic_code: 'XLON', currency: 'USD' },
  values: [
    { datetime: '2025-11-28', close: '40' },
    { datetime: '2026-11-27', close: '47.54' },
    { datetime: '2026-11-30', close: '48.89' },
  ],
}

describe('Twelve Data fallback for the December signal', () => {
  it('uses a single adjusted series for the ETF with a missing Yahoo close', async () => {
    const fetchMock = decemberFallback(() => Response.json(backupData))
    const { getMarketData } = await import('./market')
    const result = await getMarketData()
    expect(result.assets[0]).toMatchObject({ ticker: 'EIMI.L', signalPrice: 48.89, signalStartPrice: 40 })
    expect(result.assets[0].return12m).toBeCloseTo(22.225)
    expect(result.assets[1].signalPrice).toBe(120)
    expect(result.source).toContain('Twelve Data')
    expect(result.source).toContain('EIMI.L')
    expect(result.signalMonth).toBe('2026-12')
    const calls = fetchMock.mock.calls.map(([url]) => new URL(String(url)))
    const backupCalls = calls.filter((url) => url.hostname === 'api.twelvedata.com')
    expect(backupCalls).toHaveLength(1)
    expect(Object.fromEntries(backupCalls[0].searchParams)).toMatchObject({
      symbol: 'EIMI', mic_code: 'XLON', interval: '1day', adjust: 'all', start_date: '2025-11-28',
    })
    expect(backupCalls[0].searchParams.has('apikey')).toBe(false)
    await getMarketData()
    expect(fetchMock).toHaveBeenCalledTimes(6)
  })

  it.each([
    { meta: { ...backupData.meta, mic_code: 'XAMS' } },
    { meta: { ...backupData.meta, currency: 'GBP' } },
    { meta: { ...backupData.meta, symbol: 'IWDA' } },
    { meta: { ...backupData.meta, interval: '1week' } },
    { values: [backupData.values[0], backupData.values[0], backupData.values[2]] },
    { values: [...backupData.values.slice(0, 2), { datetime: '2026-11-30', close: null }] },
    { values: backupData.values.slice(0, 2) },
    { values: backupData.values.slice(1) },
    { status: 'error', code: 429 },
  ])('blocks publication when backup data cannot verify the ETF', async (change) => {
    decemberFallback(() => Response.json({ ...backupData, ...change }))
    const { getMarketData } = await import('./market')
    await expect(getMarketData()).rejects.toThrow()
  })
})
