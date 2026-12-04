/** 88223 -> "88.2k", 400000 -> "400k", 1000000 -> "1M". */
export function compact(n: number): string {
  const abs = Math.abs(n)
  const [value, unit] =
    abs >= 1_000_000 ? [n / 1_000_000, 'M'] : abs >= 1_000 ? [n / 1_000, 'k'] : [n, '']
  const digits = unit === '' || Math.abs(value) >= 100 ? 0 : 1

  return `${value.toFixed(digits).replace(/\.0$/, '')}${unit}`
}

/** 42_000 -> "42s", 192_000 -> "3m 12s", 12_600_000 -> "3h 30m", 194_400_000 -> "2d 6h". */
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${s % 60}s`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ${m % 60}m`

  return `${Math.floor(h / 24)}d ${h % 24}h`
}

/** "$0.04", "$3.20", "$120" */
export function usd(n: number): string {
  return n >= 100 ? `$${Math.round(n)}` : `$${n.toFixed(2)}`
}

/** "200000" -> "200k", "auto" -> "Auto". */
export function windowLabel(option: string): string {
  const n = Number(option)

  return Number.isFinite(n) && n > 0 ? compact(n) : option.charAt(0).toUpperCase() + option.slice(1)
}

export type Tone = 'warning' | 'error' | undefined

/** Amber from `warnAt`, red from `alertAt`. */
export function toneOf(percent: number, warnAt: number, alertAt: number): Tone {
  return percent >= alertAt ? 'error' : percent >= warnAt ? 'warning' : undefined
}

/** A line bar: `━` filled, `─` empty, and a `┃` tick at `markerAt` percent when it is still ahead. */
export function barParts(percent: number, cells: number, markerAt: number | null = null) {
  const filled =
    percent <= 0 ? 0 : Math.max(1, Math.min(cells, Math.round((percent / 100) * cells)))
  const tick = markerAt === null ? null : Math.min(cells - 1, Math.round((markerAt / 100) * cells))

  if (tick === null || tick < filled) {
    return { filled: '━'.repeat(filled), before: '─'.repeat(cells - filled), tick: '', after: '' }
  }

  return {
    filled: '━'.repeat(filled),
    before: '─'.repeat(tick - filled),
    tick: '┃',
    after: '─'.repeat(cells - tick - 1),
  }
}

export const LIMIT_LABELS: Record<string, string> = {
  five_hour: '5-hour',
  seven_day: 'Weekly',
  spend_limit: 'Spend',
}

export function limitLabel(kind: string): string {
  return LIMIT_LABELS[kind] ?? kind.replace(/_/g, ' ')
}

const SPARKS = '▁▂▃▄▅▆▇█'

/** Token readings as a small bar chart: "▁▂▃▅▇". Empty for fewer than two readings. */
export function sparkline(samples: readonly number[], width = 8): string {
  const recent = samples.slice(-width)
  if (recent.length < 2) return ''
  const low = Math.min(...recent)
  const span = Math.max(...recent) - low

  return recent
    .map(n => SPARKS[span === 0 ? 0 : Math.round(((n - low) / span) * (SPARKS.length - 1))])
    .join('')
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A one-shot cron ("30 14 4 12 *") as "14:30, 4 Dec"; anything else as written. */
export function cronLabel(schedule: string, recurring: boolean): string {
  const fields = schedule.trim().split(/\s+/)
  if (!recurring && fields.length === 5) {
    const [min = NaN, hour = NaN, day = NaN, month = NaN] = fields.map(Number)
    const monthName = MONTHS[month - 1]
    if ([min, hour, day].every(Number.isInteger) && monthName !== undefined) {
      return `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}, ${day} ${monthName}`
    }
  }

  return recurring ? `repeats ${schedule}` : schedule
}

/** The first line of a model-written summary. */
export function firstLine(text: string): string {
  return text.split('\n').find(line => line.trim() !== '')?.trim() ?? ''
}
