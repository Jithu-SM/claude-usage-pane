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
