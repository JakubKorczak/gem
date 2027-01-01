import { ASSETS, type AssetTicker } from '../src/shared/assets.js'
import { lastTradingDay } from '../src/calendar.js'
import { fetchEodHistory, verifyOverlap } from '../server/eodhd.js'
import { parseYahooHistory } from '../server/history.js'
import { fetchYahooChart } from '../server/yahoo.js'
import { checkedPoints, type Close } from '../src/shared/history.js'

// Diagnostic only. Never publish a signal, change settings or print request URLs.
const start = '2025-12-31'
const end = '2026-12-31'
const checks = [start, '2026-01-02', '2026-01-05',
  ...Array.from({ length: 12 }, (_, m) => lastTradingDay(2026, m).toISOString().slice(0, 10))]

function consistent(primary: Close[], secondary: Close[]) {
  try {
    verifyOverlap(primary, secondary)
    return true
  } catch {
    return false
  }
}

async function verify(ticker: AssetTicker) {
  const payload = await fetchYahooChart(ticker)
  const yahoo = parseYahooHistory(payload, ticker)
  const adjusted = parseYahooHistory(payload, ticker, 'adjusted')
  const rows = await fetchEodHistory(ticker, start, end)
  const adjustedRows = rows.flatMap(r => r.adjusted_close == null ? [] : [{ date: r.date, close: r.adjusted_close }])
  const secondary = adjustedRows.length < 2 ? [] : checkedPoints(adjustedRows)
  const chartMatch = consistent(yahoo, rows)
  const signalMatch = consistent(adjusted, secondary)
  console.log(ticker, { chartMatch, signalMatch })
  console.table(checks.map(date => ({
    date,
    yahoo: yahoo.find(p => p.date === date)?.close,
    eodhd: rows.find(p => p.date === date)?.close,
    yahooAdjusted: adjusted.find(p => p.date === date)?.close,
    eodhdAdjusted: secondary.find(p => p.date === date)?.close,
  })))
  if (!chartMatch || !signalMatch || checks.some(date => !secondary.some(p => p.date === date))) process.exitCode = 1
}

const requested = process.argv.slice(2)
const selected = ASSETS.filter(asset => !requested.length || requested.includes(asset.ticker))
if (!process.env.EODHD_API_TOKEN || requested.some(symbol => !selected.some(a => a.ticker === symbol))) {
  console.error('Wymagany EODHD_API_TOKEN oraz poprawny symbol z zestawu GEM, np. CNDX.L.')
  process.exitCode = 1
} else {
  for (const asset of selected) {
    try {
      await verify(asset.ticker)
    } catch {
      console.error(asset.ticker, 'Nie udało się potwierdzić instrumentu lub pobrać historii.')
      process.exitCode = 1
    }
  }
}
