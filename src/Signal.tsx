import { useState } from 'react'
import { ChevronRight, Compass } from 'lucide-react'
import { decisionText } from './decision'
import { useQuery } from '@tanstack/react-query'
import { PerformanceChart } from './PerformanceChart'
import { Modal } from './Modal'
import { seriesColor } from './comparison'
import { instrument } from './shared/instruments'
import { ASSETS } from './shared/assets'
import type { AssetTicker } from './shared/assets'
import { lseDateKey, rebalanceSchedule, LSE_CALENDAR_VERIFIED_THROUGH_YEAR } from './calendar'
import { APP_GUIDE_SECTIONS } from './app-guide'
import { formatDate, formatDateTime, formatPercentagePoints, formatPercent, formatSignalMonth } from './format'
import { getMarketData, marketQueryKey } from './market-client'
import { calculateGemSignal } from './strategy'

const HOLDING_STORAGE_KEY = 'gem-current-holding-v2'

type Props = { open: boolean; show: () => void; close: () => void; now: Date; online: boolean; dark: boolean }

export default function Signal({ open, show, close, now, online, dark }: Props) {
  const today = lseDateKey(now)
  const verified = Number(today.slice(0, 4)) <= LSE_CALENDAR_VERIFIED_THROUGH_YEAR
  const market = useQuery({
    queryKey: marketQueryKey(today), queryFn: getMarketData, networkMode: 'always',
    retry: verified ? 1 : false,
  })
  const [currentHolding, setCurrentHolding] = useState<AssetTicker | ''>(() => {
    try {
      const stored = localStorage.getItem(HOLDING_STORAGE_KEY)
      return ASSETS.some((asset) => asset.ticker === stored) ? stored as AssetTicker : ''
    } catch {
      return ''
    }
  })

  const schedule = rebalanceSchedule(now)
  const data = market.isError ? undefined : market.data
  const signal = data && calculateGemSignal(data.assets, data.isActionable ? currentHolding : '')
  const selected = signal?.selected
  const selectedMeta = ASSETS.find(asset => asset.ticker === selected?.ticker)
  const decision = decisionText(data?.isActionable && selected ? selected.ticker : null, currentHolding, now)
  const cached = data && (!online || data.dataMode !== 'live')
  const summary = (
    <button className="decision panel" onClick={show} aria-haspopup="dialog">
      <Compass aria-hidden="true" />
      <span>
        <span className="decision-label">
          Decyzja GEM{data?.isActionable && ' · ' + formatSignalMonth(data.signalDate)}
          {cached && (data.isActionable ? ' · z pamięci' : ' · stary zapis')}
        </span>
        <strong aria-live="polite">{market.isPending ? 'Sprawdzanie…' : decision.action}</strong>
        {decision.condition && <small>{decision.condition}</small>}
      </span>
      <ChevronRight aria-hidden="true" />
    </button>
  )
  if (!open) return summary
  const updateHolding = (ticker: AssetTicker | '') => {
    setCurrentHolding(ticker)
    try {
      if (ticker) localStorage.setItem(HOLDING_STORAGE_KEY, ticker)
      else localStorage.removeItem(HOLDING_STORAGE_KEY)
    } catch {
      // W trybie prywatnym wybór może działać tylko do końca bieżącej sesji.
    }
  }

  let content
  if (!data || !signal || !selected || !selectedMeta) {
    content = <div className="state">
      {market.isPending ? 'Sprawdzanie sygnału…' : market.error?.message ?? 'Brak sygnału'}
      {!market.isPending && <button onClick={() => market.refetch()} disabled={!online || market.isFetching}>Spróbuj ponownie</button>}
    </div>
  } else {
    const signalMonth = formatSignalMonth(data.signalDate)
    const equityMeta = ASSETS.find((asset) => asset.ticker === signal.equityWinner.ticker)!
    const defensiveMeta = ASSETS.find((asset) => asset.ticker === signal.defensiveWinner.ticker)!
    const candidateMeta = ASSETS.find((asset) => asset.ticker === signal.candidate.ticker)!
    const actionLabel = decision.condition ? decision.action + ' · ' + decision.condition.toLocaleLowerCase('pl-PL') : decision.action
    const actionDetail = !data.isActionable
      ? 'Zapis ma charakter informacyjny i nie może być podstawą transakcji.'
      : schedule.isBeforeDecisionDay
      ? 'Wykonaj zmianę dopiero w planowanym dniu decyzji.'
      : schedule.isDecisionDay
        ? 'Najpierw potwierdź ceny u brokera.'
        : `Sygnał obowiązuje do kolejnej decyzji (${formatDate(schedule.next)}). Przed zleceniem potwierdź ceny u brokera.`

    const series = data.assets.map(asset => ({
      ticker: asset.ticker, values: new Map(asset.points.map(point => [point.date, point.normalized])),
    }))
    content = <>
      {data.blockedReason && <div className="state" role="status">
        {data.blockedReason}
        <button onClick={() => market.refetch()} disabled={!online || market.isFetching}>Spróbuj ponownie</button>
      </div>}
      <p>{signalMonth} · {formatDate(data.signalDate)}</p>
      {(!online || data.dataMode !== 'live') && <p className="warning">
        {data.isActionable ? 'Aktualny zapisany sygnał' : 'Zapis archiwalny · bez decyzji'} · {formatDateTime(data.snapshotSavedAt)}
      </p>}
      <h3>{selectedMeta.shortTicker} · {selectedMeta.name}</h3>
      <p>{selectedMeta.fullName}</p>
      <p>{signal.forcedRiskOff ? 'Tryb ochronny · bufor pominięty' : signal.switchBuffered
        ? 'Bufor 3 p.p. · bez zmiany' : signal.riskOn ? 'Tryb akcyjny' : 'Tryb ochronny'} · {formatPercent(selected.return12m)}</p>
      <div className="action"><strong>{actionLabel}</strong><p>{actionDetail}</p></div>
      <details>
        <summary>Wyniki GEM · 12 miesięcy</summary>
        <p>{formatDate(data.signalStartDate)} – {formatDate(data.signalDate)}</p>
        <div className="chart-wrap">
          <PerformanceChart labels={[...new Set(series.flatMap(item => [...item.values.keys()]))].sort()} series={series} dark={dark} />
        </div>
        <dl>
          {[...data.assets].sort((a, b) => b.return12m - a.return12m).map(asset => (
            <div className="pair" key={asset.ticker}>
              <dt><i style={{ background: seriesColor(asset.ticker, dark) }} /> {instrument(asset.ticker).shortTicker} · {asset.signalPrice.toLocaleString('pl-PL')} USD · {asset.provider}</dt>
              <dd>{formatPercent(asset.return12m)}</dd>
            </div>
          ))}
        </dl>
        <p>{equityMeta.shortTicker} prowadzi wśród akcji o {formatPercentagePoints(signal.equityMargin)}. Różnica względem IB01 wynosi {formatPercentagePoints(signal.absoluteMargin)}.</p>
        <p>{signal.switchBuffered
          ? `${candidateMeta.shortTicker} ma przewagę ${formatPercentagePoints(signal.switchAdvantage ?? 0)}, poniżej progu ${signal.switchBuffer} p.p.`
          : !signal.riskOn && `W trybie ochronnym prowadzi ${defensiveMeta.shortTicker} o ${formatPercentagePoints(signal.defensiveMargin)}.`}</p>
      </details>
    </>
  }

  return (
    <>
    {summary}
    <Modal title="Decyzja GEM" close={close}>
      <div className="signal">
        {content}
        <label>Obecna pozycja
          <select value={currentHolding} onChange={event => updateHolding(event.target.value as AssetTicker | '')}>
            <option value="">Nie ustawiono</option>
            {ASSETS.map(asset => <option key={asset.ticker} value={asset.ticker}>{asset.shortTicker} — {asset.name}</option>)}
          </select>
        </label>
        <details>
          <summary>Jak działa GEM Kompas?</summary>
          {APP_GUIDE_SECTIONS.map(section => <article key={section.title}><strong>{section.title}</strong><p>{section.body}</p></article>)}
        </details>
      </div>
    </Modal>
    </>
  )
}
