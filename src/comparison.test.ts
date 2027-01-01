import { describe, expect, it } from 'vitest'
import { comparison } from './comparison'
import type { HistoryEntry } from './shared/history'
import { quoteStatus } from './quotes-client'

const history: HistoryEntry[] = [
  { ticker: 'IWDA.L', points: [
    { date: '2026-02-26', close: 100 }, { date: '2026-02-27', close: 110 },
    { date: '2026-03-30', close: 121 }, { date: '2026-03-31', close: 132 },
  ] },
  { ticker: 'WIG.WA', points: [
    { date: '2026-02-27', close: 2000 }, { date: '2026-03-31', close: 2200 },
  ] },
  { ticker: 'WIG20.WA', points: null },
]

describe('porównanie rynków', () => {
  it('nie skraca roku EIMI przez brakujące zamknięcie CNDX ani nowszą sesję innego rynku', () => {
    const eimi: HistoryEntry = { ticker: 'EIMI.L', points: [
      { date: '2025-12-31', close: 45.12 }, { date: '2026-01-05', close: 46.56 },
      { date: '2026-12-31', close: 47.45 },
    ] }
    const cndx: HistoryEntry = { ticker: 'CNDX.L', points: [
      { date: '2026-01-05', close: 1462.6 }, { date: '2026-12-31', close: 1576.6 },
    ] }
    const newer: HistoryEntry = { ticker: '^NDX', points: [
      { date: '2026-01-06', close: 100 }, { date: '2027-01-04', close: 105 },
    ] }
    for (const list of [[eimi, cndx], [cndx, eimi], [eimi], [newer, eimi, cndx]]) {
      const { series } = comparison(list, [], '1R')
      expect(series.find(s => s.ticker === 'EIMI.L')?.values.get('2026-12-31')).toBeCloseTo(5.16)
    }
    const { series } = comparison([eimi, cndx], [], '1R')
    expect(series[1].values.has('2025-12-31')).toBe(false)
    expect(series[1].values.get('2026-12-31')).toBeCloseTo(7.79)
    expect(series[1]).toMatchObject({ start: '2026-01-05', expectedStart: '2025-12-31' })
  })

  it('liczy zmiany niezależnie, bez podstawiania cen za brakujące sesje', () => {
    const { labels, series } = comparison(history, [], '1R')
    expect(labels).toEqual(['2026-02-26', '2026-02-27', '2026-03-30', '2026-03-31'])
    expect(series).toHaveLength(2)
    expect(series[0].values.get('2026-03-31')).toBeCloseTo(32)
    expect(series[1].values.get('2026-03-31')).toBeCloseTo(10)
    expect(series[1].values.has('2026-03-30')).toBe(false)
  })

  it('uwzględnia ostatni dzień lutego i nie wstawia sztucznej sesji w weekend', () => {
    const points = [
      { date: '2024-02-28', close: 99 }, { date: '2024-02-29', close: 100 }, { date: '2024-03-29', close: 110 },
    ]
    const { series } = comparison([{ ticker: 'IWDA.L', points }], [], '1M')
    expect(series[0].start).toBe('2024-02-29')
    expect(comparison(history, [], '1M').series[0]).toMatchObject({ expectedStart: '2026-02-28', start: '2026-03-30' })
  })

  it('ogranicza zakres i pomija serie z tylko jednym punktem w okresie', () => {
    expect(comparison(history, [], '1T').series.map(item => item.ticker)).toEqual(['IWDA.L'])
    expect(comparison(history, [], '1M').labels).toEqual(['2026-03-30', '2026-03-31'])
  })

  it('uzupełnia ostatni dzień nowszym notowaniem bez modyfikacji historii', () => {
    const { series } = comparison(history, [{ ticker: 'WIG.WA', quote: {
      price: 2400, previousClose: 2200, quotedAt: '2026-04-01T14:00:00Z', sessionStart: null, sessionEnd: null,
    } }], '1R')
    expect(series[1].values.get('2026-04-01')).toBeCloseTo(20)
    expect(history[1].points).toHaveLength(2)
  })

  it('nie stosuje kalendarza LSE do indeksu GPW', () => {
    const now = '2027-01-01T11:00:00Z'
    const quote = { price: 1200, previousClose: 1190, quotedAt: '2026-12-30T16:15:00Z',
      sessionStart: '2026-12-30T08:00:00Z', sessionEnd: '2026-12-30T16:05:00Z' }
    expect(quoteStatus(quote, now, new Date(now), true, false, 'WIG.WA')).toBe('closed')
    expect(quoteStatus(quote, now, new Date(now), true, false, 'IWDA.L')).toBe('stale')
  })
})
