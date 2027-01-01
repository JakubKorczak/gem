import { formatDate } from './format'
import { rebalanceSchedule } from './calendar'
import type { AssetTicker } from './shared/assets'
import { instrument } from './shared/instruments'

export function decisionText(selected: AssetTicker | null, holding: AssetTicker | '', now: Date) {
  if (!selected) return { action: 'Brak aktualnego sygnału', condition: '' }
  const schedule = rebalanceSchedule(now)
  if (schedule.isBeforeDecisionDay) return { action: 'Poczekaj do ' + formatDate(schedule.next), condition: '' }
  const target = instrument(selected).shortTicker
  if (selected === holding) return { action: 'Zostaw ' + target, condition: '' }
  if (!holding) return { action: 'Kup ' + target, condition: 'Jeśli nie masz pozycji' }
  return {
    action: 'Sprzedaj ' + instrument(holding).shortTicker + ' i kup ' + target,
    condition: schedule.isAfterDecisionDay ? 'Jeśli nadal masz ' + instrument(holding).shortTicker : '',
  }
}
