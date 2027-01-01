import type { MarketErrorCode, MissingPrice } from '../src/types.js'

export class MarketDataError extends Error {
  constructor(public readonly code: MarketErrorCode, message: string, public readonly missing?: MissingPrice[]) {
    super(message)
    this.name = 'MarketDataError'
  }
}
