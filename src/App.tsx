import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Maximize2, Moon, RefreshCw, SlidersHorizontal, Sun } from 'lucide-react'
import { DEFAULT_TICKERS, INSTRUMENTS, instrument, parseTickers, type Ticker } from './shared/instruments'
import { comparison, PERIODS, seriesColor, type Period } from './comparison'
import { formatPercent } from './format'
import { getHistory, getQuotes } from './quotes-client'
import { MarketQuotes } from './MarketQuotes'
import { Modal } from './Modal'
import { PerformanceChart } from './PerformanceChart'
import Signal from './Signal'

const selectionKey = 'gem-instruments-v1'
const themeKey = 'gem-theme'

function readTickers() {
  try {
    return parseTickers(localStorage.getItem(selectionKey))
  } catch {
    return DEFAULT_TICKERS
  }
}

function persist(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // The selection still works in memory when storage is disabled.
  }
}

function Picker({ current, save, close }: {
  current: Ticker[]; save: (items: Ticker[]) => void; close: () => void
}) {
  const [selected, setSelected] = useState(current)
  return (
    <Modal title="Instrumenty" close={close}>
      <div className="picker">
        {[...new Set(INSTRUMENTS.map(item => item.group))].map(group => (
          <fieldset key={group}>
            <legend>{group}</legend>
            {INSTRUMENTS.filter(item => item.group === group).map(({ ticker, shortTicker, name }) => (
              <label key={ticker}>
                <input type="checkbox" aria-label={shortTicker + ' ' + name} checked={selected.includes(ticker)}
                  onChange={event => setSelected(event.target.checked ? [...selected, ticker] : selected.filter(t => t !== ticker))} />
                <span className="check"><Check size={15} strokeWidth={3} /></span>
                <strong>{shortTicker}</strong><span>{name}</span>
              </label>
            ))}
          </fieldset>
        ))}
      </div>
      <div className="actions">
        <button onClick={() => setSelected(DEFAULT_TICKERS)}>Przywróć domyślne</button>
        <button className="primary" disabled={!selected.length}
          onClick={() => save(INSTRUMENTS.filter(item => selected.includes(item.ticker)).map(item => item.ticker))}>
          Zapisz ({selected.length})
        </button>
      </div>
    </Modal>
  )
}

const shortDate = new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' })
const displayDate = (date: string) => shortDate.format(new Date(date + 'T12:00:00'))

export default function App() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme !== 'light')
  const [tickers, setTickers] = useState(readTickers)
  const [hidden, setHidden] = useState<Ticker[]>([])
  const [period, setPeriod] = useState<Period>('1R')
  const [modal, setModal] = useState<'picker' | 'signal' | 'chart' | null>(null)
  const close = () => setModal(null)
  const [now, setNow] = useState(() => new Date())
  const [online, setOnline] = useState(navigator.onLine)
  const quotes = useQuery({
    queryKey: ['quotes', tickers], queryFn: context => getQuotes(context, tickers),
    staleTime: 60_000, refetchInterval: 60_000,
  })
  const history = useQuery({
    queryKey: ['history', tickers], queryFn: context => getHistory(context, tickers),
    refetchInterval: 900_000,
  })

  useEffect(() => {
    const update = () => { setNow(new Date()); setOnline(navigator.onLine) }
    const timer = window.setInterval(update, 20_000)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    window.addEventListener('focus', update)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
      window.removeEventListener('focus', update)
    }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0e1014' : '#f5f6f8')
  }, [dark])

  const { labels, series } = useMemo(() => comparison(history.data ?? [], quotes.data?.quotes ?? [], period),
    [history.data, quotes.data, period])
  const visible = series.filter(item => !hidden.includes(item.ticker))
  const shown = visible.length ? visible : series
  const toggle = (ticker: Ticker) => {
    const excluded = visible.length ? hidden : []
    setHidden(excluded.includes(ticker) ? excluded.filter(item => item !== ticker) : [...excluded, ticker])
  }
  const loading = history.isPending && online
  const fetching = history.isFetching || quotes.isFetching
  const client = useQueryClient()
  const refresh = () => {
    void quotes.refetch()
    void history.refetch()
    void client.refetchQueries({ queryKey: ['market'], type: 'active' })
  }
  const chart = (
    <>
      <div className="chart-head">
        <div>
          {modal !== 'chart' && <h1>Porównanie</h1>}
          {labels.length > 0 && <span className="dates">{displayDate(labels[0])} – {displayDate(labels.at(-1)!)}</span>}
        </div>
        <div className="periods" role="group" aria-label="Zakres wykresu">
          {PERIODS.map(key => <button key={key} aria-pressed={key === period} onClick={() => setPeriod(key)}>{key}</button>)}
        </div>
        {modal !== 'chart' && <button className="icon expand" aria-label="Powiększ wykres" onClick={() => setModal('chart')}><Maximize2 /></button>}
      </div>
      <div className="chart-wrap">
        {shown.length ? <PerformanceChart series={shown} labels={labels} period={period} dark={dark} />
          : <div className="state">{loading ? 'Pobieranie wykresu…' : online ? 'Brak historii dla tego okresu' : 'Brak połączenia'}
            {!loading && online && <button onClick={refresh} disabled={fetching}>Spróbuj ponownie</button>}
          </div>}
      </div>
      <div className="legend" role="group" aria-label="Widoczność na wykresie">
        {tickers.map(ticker => {
          const values = series.find(item => item.ticker === ticker)?.values
          const active = shown.some(item => item.ticker === ticker)
          const last = values ? [...values.values()].at(-1) : undefined
          return (
            <button key={ticker} aria-pressed={active} disabled={!values || (active && shown.length === 1)}
              onClick={() => toggle(ticker)}>
              <span><i style={{ background: seriesColor(ticker, dark) }} />{instrument(ticker).shortTicker}</span>
              <strong>{last === undefined ? loading ? '…' : 'Brak danych' : formatPercent(last)}</strong>
            </button>
          )
        })}
      </div>
      {(history.isRefetchError || !online) && shown.length > 0 && <small className="warning">Wykres z pamięci</small>}
    </>
  )
  return (
    <>
      <header>
        <div className="container topbar">
          <div className="brand">
            <svg viewBox="0 0 36 32" width="36" height="32" fill="currentColor" aria-hidden="true">
              <path d="M0 27 7 15h7L7 27zm10 0L22 6h7L17 27zm10 0 9-16 4 7-5 9z" />
            </svg>
            GEM Kompas
          </div>
          <div className="tools">
            <button className="icon" aria-label="Odśwież dane" title="Odśwież dane" onClick={refresh} disabled={!online || fetching}>
              <RefreshCw className={fetching ? 'spin' : ''} />
            </button>
            <button className="icon" aria-label={dark ? 'Włącz jasny motyw' : 'Włącz ciemny motyw'}
              onClick={() => { persist(themeKey, dark ? 'light' : 'dark'); setDark(!dark) }}>
              {dark ? <Sun /> : <Moon />}
            </button>
          </div>
        </div>
      </header>
      <main className="container">
        <Signal open={modal === 'signal'} show={() => setModal('signal')} close={close} now={now} online={online} dark={dark} />
        <section className="panel comparison">{chart}</section>
        <section aria-labelledby="quotes">
          <div className="section-head">
            <h2 id="quotes">Notowania</h2>
            <button className="primary" onClick={() => setModal('picker')}><SlidersHorizontal /> Instrumenty</button>
          </div>
          <MarketQuotes tickers={tickers} data={quotes.data} online={online} now={now}
            failed={quotes.isError} pending={quotes.isPending} dark={dark} />
        </section>
        <footer>
          <span>{online ? 'Dane opóźnione' : 'Offline'} · Yahoo Finance{tickers.some(t => instrument(t).exchange === 'WSE') && ' i GPW Benchmark'}</span>
        </footer>
      </main>
      {modal === 'picker' && <Picker current={tickers} close={close} save={items => {
        setTickers(items)
        setHidden([])
        persist(selectionKey, items.join())
        close()
      }} />}
      {modal === 'chart' && <Modal wide title="Porównanie" close={close}>{chart}</Modal>}
    </>
  )
}
