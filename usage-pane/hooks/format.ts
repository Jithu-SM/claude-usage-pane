import type { BgTask, Fill, WarnLevels } from '../types'

const UNITS: readonly [number, string][] = [
  [1_000_000, 'M'],
  [1_000, 'k'],
  [1, ''],
]

/** 88223 -> "88.2k", 400000 -> "400k", 999600 -> "1M". */
export function compact(n: number): string {
  const abs = Math.abs(n)
  let at = abs >= 1_000_000 ? 0 : abs >= 1_000 ? 1 : 2
  const shown = (index: number) => {
    const [size, unit] = UNITS[index] ?? [1, '']
    const value = n / size

    return value.toFixed(unit === '' || Math.abs(value) >= 100 ? 0 : 1)
  }
  let text = shown(at)
  // Rounded up to 1000 of a unit, it's one of the next: "1M", not "1000k".
  if (at > 0 && Math.abs(Number(text)) >= 1000) {
    at = at - 1
    text = shown(at)
  }

  return `${text.replace(/\.0$/, '')}${UNITS[at]?.[1] ?? ''}`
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

/** Where auto-compact runs, as a share of the window; null when it's off or the window isn't known. */
export function compactPercentOf(fill: Pick<Fill, 'compactAt' | 'window'>): number | null {
  return fill.compactAt !== null && fill.window > 0 ? Math.round((fill.compactAt / fill.window) * 100) : null
}

/** "$0.04", "$3.20", "$120" */
export function usd(n: number): string {
  return Math.round(n * 100) >= 10_000 ? `$${Math.round(n)}` : `$${n.toFixed(2)}`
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

/**
 * The context bar's tone: at your levels when set, else 15 and 5 points before auto-compact, or
 * 75% and 90% while auto-compact is off.
 */
export function contextToneOf(percent: number, compactPercent: number | null, levels: WarnLevels | null): Tone {
  if (levels !== null) return toneOf(percent, levels.amber, levels.red)

  return compactPercent !== null ? toneOf(percent, compactPercent - 15, compactPercent - 5) : toneOf(percent, 75, 90)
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

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const pad2 = (n: number) => String(n).padStart(2, '0')

/** A moment's local date: "2026-12-04". */
export function dayKey(ms: number): string {
  const d = new Date(ms)

  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/** The `count` local dates ending today, oldest first, labelled "Thu 28" and "Today". */
/** "Mon 09:00": a time within the coming week, by its day. */
export function dayTime(ms: number): string {
  const d = new Date(ms)

  return `${DAYS[d.getDay()]} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function lastDays(now: number, count: number): { key: string; label: string }[] {
  const today = new Date(now)

  return Array.from({ length: count }, (_, i) => {
    const offset = count - 1 - i
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset, 12)

    return { key: dayKey(d.getTime()), label: offset === 0 ? 'Today' : `${DAYS[d.getDay()]} ${d.getDate()}` }
  })
}

/** A session's folder as its project: a worktree under `.claude/worktrees/` counts as its repository. */
export function projectOf(root: string): string {
  const path = root.replace(/\\/g, '/').replace(/\/+$/, '')

  return path.replace(/\/\.claude\/worktrees\/[^/]+$/, '') || root
}

/** A project folder's last part, or its last two where another project shares the name. */
export function projectName(project: string, others: readonly string[] = []): string {
  const lastOf = (path: string) => path.split(/[\\/]/).filter(p => p !== '')
  const parts = lastOf(project)
  const name = parts.at(-1) ?? 'Unknown'
  const isShared = others.some(o => o !== project && lastOf(o).at(-1) === name)

  return isShared && parts.length > 1 ? `${parts.at(-2)}/${name}` : name
}

/**
 * Stacked bar cells: each value's share of `width` at `max`, rounded on the running total so the
 * segments add up. A non-empty row always gets at least one cell.
 */
export function stackCells(values: readonly number[], max: number, width: number): number[] {
  if (max <= 0) return values.map(() => 0)
  let sum = 0
  let end = 0
  const cells = values.map(v => {
    sum += Math.max(0, v)
    const next = Math.min(width, Math.round((sum / max) * width))
    const n = next - end
    end = next

    return n
  })
  if (end === 0 && sum > 0) cells[values.indexOf(Math.max(...values))] = 1

  return cells
}

/** The mark an alert is shown with: ⛔ over a level, ⏰ a reminder, ⚠ a warning. */
export function alertMark(tone: 'warning' | 'error' | 'reminder'): string {
  return tone === 'error' ? '⛔' : tone === 'reminder' ? '⏰' : '⚠'
}

/** "claude-opus-5-5" -> "Opus 5.5"; a name in any other form as it is. */
export function modelLabel(model: string): string {
  // A minor version is one or two digits: eight are the date ("claude-opus-4-20250514").
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(\[[^\]]+\])?$/.exec(model)
  const family = m?.[1]
  if (m === null || family === undefined) return model
  const version = m[3] !== undefined ? `${m[2]}.${m[3]}` : m[2]

  return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${version}${m[4] !== undefined ? ` ${m[4]}` : ''}`
}

/** The first line of a model-written summary. */
export function firstLine(text: string): string {
  return text.split('\n').find(line => line.trim() !== '')?.trim() ?? ''
}

/** A cost estimate as the pane writes it: "~$0.08", or "<$0.01" for less. */
export function promptCost(costUsd: number): string {
  return costUsd < 0.005 ? '<$0.01' : `~${usd(costUsd)}`
}

export const TASK_LABELS: Record<string, string> = {
  shell: 'Shell',
  monitor: 'Monitor',
  workflow: 'Workflow',
  remote_agent: 'Remote agent',
}

/** What a background task cost the conversation, part by part. */
export function taskUsage(t: BgTask): string[] {
  const h = t.handled

  return [
    t.agentTokens > 0 ? `agents used ${compact(t.agentTokens)} tokens` : '',
    t.outputBytes !== null && t.outputBytes > 0 ? `output ≈${compact(Math.round(t.outputBytes / 4))} tokens` : '',
    t.notices > 1 ? `${t.notices} notices ≈${compact(Math.round(t.noticeChars / 4))}` : '',
    h.replies > 0
      ? `${h.replies === 1 ? 'reply' : `${h.replies} replies`} ${compact(h.input)} in / ${compact(h.output)} out`
      : '',
    h.costUsd > 0 ? promptCost(h.costUsd) : '',
  ].filter(part => part !== '')
}

/** A prompt's first line, spaces collapsed, cut to `max` characters; null when it has none. */
export function snippet(text: string, max = 80): string | null {
  const line = firstLine(text).replace(/\s+/g, ' ')
  if (line === '') return null

  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line
}
