import { parseTickers } from '../src/shared/instruments.js'
import { getHistory } from './history.js'
import { getQuotes } from './quotes.js'

export async function dashboardData(url: URL) {
  let tickers
  try {
    tickers = parseTickers(url.searchParams.get('symbols'))
  } catch {
    return { status: 400, body: { error: 'Nieprawidłowa lista instrumentów' } }
  }
  const body = url.searchParams.get('history') === '1' ? await getHistory(tickers) : await getQuotes(tickers)
  return { status: 200, body }
}
