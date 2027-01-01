import { useId, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { formatPercent } from './format'
import { quoteStatus, type QuoteStatus } from './quotes-client'
import { instrument, type Ticker } from './shared/instruments'
import type { QuotesResponse } from './shared/quotes'
import { Modal } from './Modal'
import { seriesColor } from './comparison'

const shortNames: Partial<Record<Ticker, string>> = {
  'IB01.L': 'Obligacje USA 0–1',
  'CBU0.L': 'Obligacje USA 7–10',
}

const STATUS_LABELS: Record<QuoteStatus, string> = {
  trading: 'Sesja trwa · dane opóźnione',
  closed: 'Poza sesją · ostatnia cena',
  stale: 'Starsze notowanie',
  offline: 'Offline · zapisane notowanie',
  unknown: 'Status sesji niedostępny',
}

const price = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const quoteTime = new Intl.DateTimeFormat('pl-PL', {
  timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
})

function Sparkline({ values }: { values: number[] }) {
  const id = useId()
  const low = Math.min(...values)
  const range = Math.max(...values) - low
  const line = values.map((value, i) => {
    const x = i / (values.length - 1) * 200
    const y = range ? 51 - (value - low) / range * 46 : 27
    return x.toFixed(1) + ',' + y.toFixed(1)
  }).join(' ')
  return (
    <svg className="spark" viewBox="0 0 200 60" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
        <stop stopColor="currentColor" stopOpacity=".22" /><stop offset="1" stopColor="currentColor" stopOpacity="0" />
      </linearGradient></defs>
      <polygon points={'0,60 ' + line + ' 200,60'} fill={'url(#' + id + ')'} />
      <polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

type Props = {
  tickers: Ticker[]; data?: QuotesResponse; now: Date; online: boolean; failed: boolean; pending: boolean; dark: boolean
}

export function MarketQuotes({ tickers, data, now, online, failed, pending, dark }: Props) {
  const [detail, setDetail] = useState<Ticker | null>(null)
  const longSymbols = tickers.some(ticker => instrument(ticker).shortTicker.length > 7)
  return (
    <div className={longSymbols ? 'quotes-grid long-symbols' : 'quotes-grid'}>
      {tickers.map(ticker => {
        const item = instrument(ticker)
        const quote = data?.quotes.find(entry => entry.ticker === ticker)?.quote
        const status = quote && data ? quoteStatus(quote, data.generatedAt, now, online, failed, ticker) : null
        const warning = status === 'stale' || status === 'offline' || status === 'unknown'
        const change = quote ? quote.price - quote.previousClose : 0
        const direction = change > 0 ? 'up' : change < 0 ? 'down' : 'flat'
        const Icon = change > 0 ? ArrowUpRight : change < 0 ? ArrowDownRight : Minus
        const trend = quote?.trend && quote.trend.length > 1 && <Sparkline values={quote.trend} />
        const time = quote && <time dateTime={quote.quotedAt}>{quoteTime.format(new Date(quote.quotedAt))}</time>
        const value = quote && <strong className="price">{price.format(quote.price)} <small>{item.unit}</small></strong>
        const percent = quote && <span className="change"><Icon size={15} />{formatPercent(change / quote.previousClose * 100)}</span>
        return (
          <article key={ticker} className={direction}>
            <button className="quote panel" onClick={() => setDetail(ticker)} disabled={!quote}>
              <span className="symbol"><i style={{ background: seriesColor(ticker, dark) }} />{item.shortTicker}</span>
              <span className="name">{shortNames[ticker] ?? item.name}</span>
              {value}{percent}{trend}
              <span className={'time' + (warning ? ' warning' : '')}>
                {status ? <>{warning && STATUS_LABELS[status] + ' · '}{time}</>
                  : !online ? 'Offline' : pending ? 'Pobieranie…' : 'Brak notowania'}
              </span>
            </button>
            {detail === ticker && quote && status && <Modal title={item.shortTicker} close={() => setDetail(null)}>
              <div className="detail">
                <p>{item.name} · {item.exchange === 'WSE' ? 'GPW' : item.exchange} · {item.currency}</p>
                <div>{value} {percent}</div>
                {trend}
                <p>{STATUS_LABELS[status]}</p>
                <p>{time} · {new Date(quote.quotedAt).getUTCFullYear()} · czas polski</p>
                <dl>
                  <dt>Poprzednie zamknięcie</dt><dd>{price.format(quote.previousClose)} {item.unit}</dd>
                  <dt>Zmiana dzienna</dt><dd>{change > 0 ? '+' : ''}{price.format(change)} {item.unit}</dd>
                </dl>
              </div>
            </Modal>}
          </article>
        )
      })}
    </div>
  )
}
