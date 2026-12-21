import type { Limit, LimitTrack } from '../types'
import { limitLabel } from './format'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Readings this far apart, rising 2 points or more, already give a 5-hour pace. */
const MIN_SPAN = 10 * MINUTE
/** A 5-hour window must have run this long before its average counts as a pace. */
const MIN_WINDOW_RUN = 15 * MINUTE

/** The weekly limit, for all models or one (`seven_day`, `seven_day_opus`). */
export const isWeekly = (kind: string) => kind === 'seven_day' || kind.startsWith('seven_day_')

/** How long a plan window runs, where it's known: it opened this long before it resets. */
function windowOf(kind: string): number | undefined {
  return kind === 'five_hour' ? 5 * HOUR : isWeekly(kind) ? 7 * DAY : undefined
}
/** A reset time that moves further than this means a new window. */
const RESET_DRIFT = 10 * MINUTE
const SAMPLES_KEPT = 100

/** How far back "this pace" looks: an hour, or a day for a weekly limit. */
const lookbackOf = (kind: string) => (isWeekly(kind) ? DAY : HOUR)

function timeOf(iso: string | null): number | null {
  const t = iso === null ? Number.NaN : Date.parse(iso)

  return Number.isFinite(t) ? t : null
}

/** When this session last read a sample's figure. */
const seenAt = (s: LimitTrack['samples'][number]) => s.seen ?? s.at

/**
 * Adds a limit reading to its window's track: a new sample only when the figure moved, else
 * the time the last one was seen again. It keeps only the readings the pace looks at (those
 * inside the look back, and the last one before it). A figure that drops, or a reset time
 * that moves, starts a new window.
 */
export function trackReading(track: LimitTrack | undefined, limit: Limit, now: number): LimitTrack {
  const resetsAt = timeOf(limit.resetsAt)
  const last = track?.samples.at(-1)
  const isNewWindow =
    track === undefined ||
    last === undefined ||
    limit.percentUsed < last.percent ||
    (resetsAt !== null && track.resetsAt !== null && Math.abs(resetsAt - track.resetsAt) > RESET_DRIFT)
  const base: LimitTrack = isNewWindow
    ? { resetsAt, samples: [], forecastAlerted: false }
    : { ...track, resetsAt: resetsAt ?? track.resetsAt }
  const previous = base.samples.at(-1)
  const samples =
    previous?.percent === limit.percentUsed
      ? [...base.samples.slice(0, -1), { ...previous, seen: now }]
      : [...base.samples, { at: now, percent: limit.percentUsed, seen: now }]

  const from = now - lookbackOf(limit.kind)
  const firstInside = samples.findIndex(s => s.at >= from)
  const kept = firstInside === -1 ? samples.slice(-1) : samples.slice(Math.max(0, firstInside - 1))

  return { ...base, samples: kept.slice(-SAMPLES_KEPT) }
}

/**
 * Percentage points per millisecond "at this pace".
 *
 * The 5-hour limit: the rise over the last hour once enough of it was watched (or a quick rise
 * of 2 points), else the average since the window opened.
 *
 * A weekly limit: use comes in bursts, with nights and days off between, so a busy hour says
 * little about the week. Its pace is the rise over the last full day, where this session watched
 * one, else the average since the week opened, once it has run a day.
 *
 * A session reads the figures only with its own replies. After a gap (it sat idle while another
 * session used the limit), the rise it missed could have come any time since its last reading,
 * so the pace runs from that reading rather than packing the rise into the look back.
 */
function paceOf(limit: Limit, track: LimitTrack | undefined, now: number): number | null {
  const weekly = isWeekly(limit.kind)
  const samples = track?.samples ?? []
  const first = samples[0]
  const latest = samples.at(-1)
  const lookback = lookbackOf(limit.kind)
  if (first !== undefined && latest !== undefined) {
    const from = now - lookback
    const before = samples.filter(s => s.at <= from).at(-1)
    // What the figure stood at when the look back began, where a reading since confirms it;
    // else the last reading before then, or the first this session saw.
    const anchor =
      before === undefined
        ? first
        : seenAt(before) >= from
          ? { at: from, percent: before.percent }
          : { at: seenAt(before), percent: before.percent }
    const span = now - anchor.at
    const rise = Math.max(0, latest.percent - anchor.percent)
    if (weekly ? before !== undefined : span >= lookback / 2 || (span >= MIN_SPAN && rise >= 2)) {
      return rise / span
    }
  }

  const windowMs = windowOf(limit.kind)
  const resetsAt = timeOf(limit.resetsAt)
  if (windowMs === undefined || resetsAt === null) return null
  const run = now - (resetsAt - windowMs)
  if (run < (weekly ? DAY : MIN_WINDOW_RUN) || run > windowMs) return null

  return limit.percentUsed / run
}

export type Forecast = {
  /** How long until the limit is used up at this pace, when that comes before it resets. */
  fullIn: number | null
  /** How long until the window resets; null when unknown. */
  resetsIn: number | null
  /** Where usage will stand at the reset, when it won't run out first. */
  atReset: number | null
}

/** The window a reading belongs to has reset since: its figure is out of date until the next reading. */
export function hasReset(limit: Limit, now: number): boolean {
  const resetsAt = timeOf(limit.resetsAt)

  return resetsAt !== null && resetsAt <= now
}

/**
 * Where a plan limit is heading at this pace; null with no pace yet, once it is used up, or once
 * its window has reset.
 */
export function forecastOf(limit: Limit, track: LimitTrack | undefined, now: number): Forecast | null {
  const percent = limit.percentUsed
  if (percent >= 100 || hasReset(limit, now)) return null
  const pace = paceOf(limit, track, now)
  if (pace === null) return null
  const resetsAt = timeOf(limit.resetsAt)
  const resetsIn = resetsAt !== null && resetsAt > now ? resetsAt - now : null
  const untilFull = pace > 0 ? (100 - percent) / pace : null
  const fills = untilFull !== null && (resetsIn === null || untilFull < resetsIn)

  return {
    fullIn: fills ? untilFull : null,
    resetsIn,
    atReset: !fills && resetsIn !== null ? Math.min(99, Math.round(percent + pace * resetsIn)) : null,
  }
}

/** A forecast's time, rounded as a person would say it: "20m", "1h 20m", "2d 5h". */
export function aboutDuration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / MINUTE))
  if (minutes < 60) return `${minutes}m`
  // Rounded first, so 23h 58m is "1d" rather than "24h".
  const fives = Math.round(minutes / 5) * 5
  if (fives < 24 * 60) {
    const hours = Math.floor(fives / 60)
    const rest = fives % 60

    return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`
  }
  const allHours = Math.round(minutes / 60)
  const days = Math.floor(allHours / 24)
  const hours = allHours % 24

  return hours === 0 ? `${days}d` : `${days}d ${hours}h`
}

/** "At this pace you'll hit the 5-hour limit in about 1h 20m", or where it will stand at the reset. */
export function forecastText(kind: string, forecast: Forecast): string | null {
  const name = limitLabel(kind).toLowerCase()
  if (forecast.fullIn !== null) {
    return `At this pace you'll hit the ${name} limit in about ${aboutDuration(forecast.fullIn)}`
  }
  if (forecast.atReset !== null) return `At this pace you'll stay under it: about ${forecast.atReset}% by the reset`

  return null
}

/** Red when the limit runs out within half an hour, amber before that. */
export function forecastTone(forecast: Forecast): 'warning' | 'error' | undefined {
  if (forecast.fullIn === null) return undefined

  return forecast.fullIn <= 30 * MINUTE ? 'error' : 'warning'
}
