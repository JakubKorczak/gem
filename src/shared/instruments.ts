import { ASSETS } from './assets.js'

const polish = [
  { ticker: 'WIG.WA', shortTicker: 'WIG', name: 'Szeroki rynek GPW', gpwIsin: 'PL9999999995' },
  { ticker: 'WIG20.WA', shortTicker: 'WIG20', name: 'Duże spółki GPW', gpwIsin: 'PL9999999987' },
  { ticker: 'MWIG40.WA', shortTicker: 'mWIG40', name: 'Średnie spółki GPW', gpwIsin: 'PL9999999912' },
  { ticker: 'SWIG80.WA', shortTicker: 'sWIG80', name: 'Małe spółki GPW', gpwIsin: 'PL9999999979' },
] as const

const globalIndices = [
  { ticker: '^GSPC', shortTicker: 'S&P 500', name: 'USA', exchange: 'SNP', currency: 'USD' },
  { ticker: '^NDX', shortTicker: 'NDX', name: 'Nasdaq 100', exchange: 'NIM', currency: 'USD' },
  { ticker: '^GDAXI', shortTicker: 'DAX', name: 'Niemcy', exchange: 'GER', currency: 'EUR' },
] as const

export const INSTRUMENTS = [
  ...ASSETS.map(({ ticker, shortTicker, name }) => ({
    ticker, shortTicker, name, exchange: 'LSE', currency: 'USD', unit: 'USD', group: 'ETF-y GEM',
  })),
  ...polish.map(index => ({ ...index, exchange: 'WSE', currency: 'PLN', unit: 'pkt', group: 'Polska' })),
  ...globalIndices.map(index => ({ ...index, unit: 'pkt', group: 'Świat' })),
]

export type Instrument = typeof INSTRUMENTS[number]
export type Ticker = Instrument['ticker']
export const DEFAULT_TICKERS: Ticker[] = ASSETS.map(asset => asset.ticker)

export function instrument(ticker: Ticker) {
  return INSTRUMENTS.find(item => item.ticker === ticker)!
}

export function parseTickers(value: string | null): Ticker[] {
  if (value === null) return DEFAULT_TICKERS
  const items = value.split(',')
  if (new Set(items).size !== items.length || items.some(key => !INSTRUMENTS.some(item => item.ticker === key))) {
    throw new Error('Nieprawidłowa lista instrumentów')
  }
  return items as Ticker[]
}
