import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Tooltip } from 'chart.js'
import { Line } from 'react-chartjs-2'
import { instrument } from './shared/instruments'
import { seriesColor, type Period, type Series } from './comparison'
import { formatDate, formatPercent } from './format'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip)

type Props = {
  labels: string[]
  series: Series[]
  dark: boolean
  period?: Period
}

const font = { family: 'DM Sans Variable, sans-serif', size: 12 }
export function PerformanceChart({ labels, series, dark, period = '1R' }: Props) {
  const tickColor = dark ? '#9a9fa9' : '#606979'
  const short = period === '1T' || period === '1M' || period === '3M'
  const months = period === '1R' ? 12 : 6
  const date = new Intl.DateTimeFormat('pl-PL', short ? { day: 'numeric', month: 'short' } : { month: 'short' })
  const datasets = series.map(({ ticker, values }) => {
    const color = seriesColor(ticker, dark)
    const last = [...values.keys()].at(-1)
    return {
      label: instrument(ticker).shortTicker,
      data: labels.map(label => values.get(label) ?? null),
      borderColor: color,
      backgroundColor: color,
      borderWidth: 2,
      pointRadius: labels.map(label => label === last ? 3 : 0),
      pointHoverRadius: 4,
      pointBorderWidth: 0,
      tension: .12,
      spanGaps: true,
    }
  })
  return (
    <Line
      aria-label="Zmiana procentowa od początku okresu"
      data={{ labels, datasets }}
      options={{
        responsive: true, maintainAspectRatio: false, animation: false,
        layout: { padding: { right: 6, top: 4 } },
        interaction: { intersect: false, mode: 'index' },
        plugins: {
          tooltip: {
            backgroundColor: '#222732', titleColor: '#fff', bodyColor: '#fff',
            padding: 12, usePointStyle: true, boxHeight: 8, boxWidth: 8, bodySpacing: 6,
            itemSort: (a, b) => (b.parsed.y ?? 0) - (a.parsed.y ?? 0),
            callbacks: {
              title: items => formatDate(items[0].label),
              label: item => ' ' + item.dataset.label + '  ' + formatPercent(item.parsed.y ?? 0),
            },
          },
        },
        scales: {
          x: {
            grid: { display: false }, border: { display: false },
            afterBuildTicks: axis => {
              if (!short) {
                axis.ticks = axis.ticks
                  .filter(({ value }) => value === 0 || labels[value].slice(0, 7) !== labels[value - 1].slice(0, 7))
                  .slice(-months)
              }
            },
            ticks: {
              color: tickColor, font, maxTicksLimit: months,
              maxRotation: 0, padding: 8, autoSkipPadding: 18,
              callback: value => date.format(new Date(labels[Number(value)] + 'T12:00:00')),
            },
          },
          y: {
            position: 'right', border: { display: false, dash: [4, 5] },
            grid: { color: context => context.tick.value === 0
              ? dark ? '#49505a' : '#c3cad4' : dark ? '#30353e' : '#e1e4eb', drawTicks: false },
            ticks: {
              font, color: tickColor, maxTicksLimit: 7, padding: 8,
              callback: value => Number(value).toLocaleString('pl-PL', { maximumFractionDigits: 4 }) + '%',
            },
          },
        },
      }}
    />
  )
}
