import { PERIODS, type Period } from './comparison'
import { BETA_TICKERS, DEFAULT_TICKERS, parseTickers, type Ticker } from './shared/instruments'

export const PRESETS = [
  { label: 'GEM · USD', tickers: DEFAULT_TICKERS },
  { label: 'BETA ETF · PLN', tickers: BETA_TICKERS },
]

export function matchesPreset(selected: Ticker[], preset: Ticker[]) {
  return selected.length === preset.length && preset.every(ticker => selected.includes(ticker))
}

const selectionKey = 'gem-instruments-v1'
const periodKey = 'gem-period-v1'
const hiddenKey = 'gem-hidden-v1'

function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function persist(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // When storage is disabled the current session still uses the selected values.
  }
}

export function readPreferences() {
  let tickers: Ticker[]
  try {
    tickers = parseTickers(read(selectionKey))
  } catch {
    tickers = DEFAULT_TICKERS
  }
  const savedPeriod = read(periodKey)
  const period = PERIODS.find(item => item === savedPeriod) ?? '1R'
  const excluded = read(hiddenKey)?.split(',')
  const hidden = tickers.filter(ticker => excluded?.includes(ticker))
  return { tickers, period, hidden: hidden.length < tickers.length ? hidden : [] }
}

export function savePeriod(period: Period) {
  persist(periodKey, period)
}

export function saveHidden(hidden: Ticker[]) {
  persist(hiddenKey, hidden.join())
}

export function saveTickers(tickers: Ticker[]) {
  persist(selectionKey, tickers.join())
  saveHidden([])
}
