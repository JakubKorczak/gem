import { ASSETS } from '../src/shared/assets.js'
import { enabled } from './eodhd.js'
import { getMarketData, MarketDataError } from './market.js'

export async function marketResponse() {
  try {
    return { status: 200, body: await getMarketData() }
  } catch (error) {
    const body = error instanceof MarketDataError
      ? { error: error.message, code: error.code, missing: error.missing }
      : { error: 'Nie udało się zweryfikować danych', code: 'INVALID_UPSTREAM_DATA' }
    const eodhdTickers = ASSETS.filter(asset => enabled(asset.ticker, 'signal')).map(asset => asset.ticker)
    return { status: 502, body: { ...body, eodhdTickers } }
  }
}
