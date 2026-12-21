import type { Fill, Limit, WarnLevels } from '../types'
import { contextToneOf, duration, toneOf, type Tone } from './format'

// The terminal's status line: the context and the 5-hour limit, for people who never open the
// pane. The weekly limit joins once it reaches its amber level.

/** One figure on the line: "Context 42%", "5h limit 31%", "resets in 2h 10m". */
export type StatusPart = { label: string; figure: string; tone: Tone }

/** Longest first: each a shorter way to say the same. */
export const STATUS_FORMS = ['long', 'medium', 'short'] as const
export type StatusForm = (typeof STATUS_FORMS)[number]

export type StatusInput = {
  fill: Fill | null
  limits: readonly Limit[]
  contextWarn: WarnLevels | null
  limitWarn: WarnLevels
  now: number
}

/** The line's figures in one form; none before the first reply gives the context a figure. */
export function statusParts(input: StatusInput, form: StatusForm): StatusPart[] {
  const { fill, limits, contextWarn, limitWarn, now } = input
  if (fill === null || fill.percent === null) return []
  const compactPercent = fill.compactAt !== null ? Math.round((fill.compactAt / fill.window) * 100) : null
  const parts: StatusPart[] = [
    {
      label: form === 'long' ? 'Context ' : form === 'medium' ? 'ctx ' : '',
      figure: `${fill.percent}%`,
      tone: contextToneOf(fill.percent, compactPercent, contextWarn),
    },
  ]

  const fiveHour = limits.find(l => l.kind === 'five_hour')
  const resetsAt = fiveHour?.resetsAt != null ? Date.parse(fiveHour.resetsAt) : NaN
  if (fiveHour !== undefined && Number.isFinite(resetsAt) && resetsAt <= now) {
    // The window has reset since the reading: its figure is out of date until the next reply.
    parts.push({ label: form === 'long' ? '5h limit ' : '5h ', figure: 'reset', tone: undefined })
  } else if (fiveHour !== undefined) {
    const percent = Math.round(fiveHour.percentUsed)
    parts.push({
      label: form === 'long' ? '5h limit ' : '5h ',
      figure: `${percent}%`,
      tone: toneOf(percent, limitWarn.amber, limitWarn.red),
    })
    if (form !== 'short' && Number.isFinite(resetsAt) && resetsAt > now) {
      parts.push({ label: form === 'long' ? 'resets in ' : '', figure: duration(resetsAt - now), tone: undefined })
    }
  }

  const week = limits.find(l => l.kind === 'seven_day')
  const weekResetsAt = week?.resetsAt != null ? Date.parse(week.resetsAt) : NaN
  if (week !== undefined && !(Number.isFinite(weekResetsAt) && weekResetsAt <= now)) {
    const percent = Math.round(week.percentUsed)
    const tone = toneOf(percent, limitWarn.amber, limitWarn.red)
    if (tone !== undefined) parts.push({ label: form === 'long' ? 'week ' : 'wk ', figure: `${percent}%`, tone })
  }

  return parts
}

/** The line as plain text. */
export function partsText(parts: readonly StatusPart[]): string {
  return parts.map(p => `${p.label}${p.figure}`).join(' · ')
}

/** SGR colours a terminal knows for a figure past its warning level. */
const SGR: Record<'warning' | 'error', string> = { warning: '\u001b[33m', error: '\u001b[31m' }
const SGR_RESET = '\u001b[39m'

/** The line with a figure past its warning level in yellow or red, for adding to a command's output. */
export function partsAnsi(parts: readonly StatusPart[]): string {
  return parts
    .map(p => `${p.label}${p.tone !== undefined ? `${SGR[p.tone]}${p.figure}${SGR_RESET}` : p.figure}`)
    .join(' · ')
}

/** How many columns a line of a command's output takes, its escape sequences left out. */
export function visibleWidth(line: string): number {
  // OSC (a link) up to its terminator, then CSI (SGR styles and the like).
  const plain = line.replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '').replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')

  return [...plain].length
}

/** Room left at the end of a row, the footer's padding among its columns. */
const MARGIN = 2

/** The longest form whose line fits in `room` columns; null where none does. */
export function fittingForm(
  input: StatusInput,
  forms: readonly StatusForm[],
  room: number,
): StatusPart[] | null {
  for (const form of forms) {
    const parts = statusParts(input, form)
    if (parts.length > 0 && partsText(parts).length <= room) return parts
  }

  return null
}

/** The line on a row of its own: the longest form that fits; null when even the shortest doesn't. */
export function ownLine(input: StatusInput, columns: number): StatusPart[] | null {
  return fittingForm(input, STATUS_FORMS, columns - MARGIN)
}

/**
 * A status line command's output with the line added: at the end of its last row where it fits
 * there, else on a row of its own under it where a row is spare; null to leave the output as it is.
 */
export function withCommandOutput(text: string, input: StatusInput, columns: number, maxRows: number): string | null {
  const rows = text.replace(/\n+$/, '').split('\n')
  // Output taller than the rows it has is shown whole only while it's passed on unchanged:
  // rewritten, it's cut to them, and the command's last rows would go.
  if (rows.length > maxRows) return null
  const last = rows.at(-1) ?? ''
  const separator = ' · '
  const after = fittingForm(input, ['medium', 'short'], columns - MARGIN - visibleWidth(last) - separator.length)
  if (after !== null) return `${rows.join('\n')}${separator}${partsAnsi(after)}`
  if (rows.length >= maxRows) return null
  const below = fittingForm(input, STATUS_FORMS, columns - MARGIN)

  return below !== null ? `${rows.join('\n')}\n${partsAnsi(below)}` : null
}
