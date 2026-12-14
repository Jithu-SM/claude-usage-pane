import type { DayUsage, History, HistoryMetric, ModelHistory } from '../types'
import { compact, dayKey, projectName, usd } from './format'
import { modelName } from './models'

// The weekly recap: last week against the week before, from the usage history every session
// adds to. A week runs Monday to Sunday by the local date, as the weekly budgets do.

/** The project or model that used the most, and its share of the week. */
export type RecapLeader = { name: string; percent: number }

export type WeeklyRecap = {
  /** "7–13 Dec" */
  label: string
  /** Every project's use over last week. */
  week: DayUsage
  /** The same over the week before. */
  before: DayUsage
  /** What the leaders are ranked by: the History tab's choice, or tokens where nothing cost. */
  metric: HistoryMetric
  project: RecapLeader | null
  /** null for a week with no use by model (before v0.16.0). */
  model: RecapLeader | null
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const NONE: DayUsage = { input: 0, cached: 0, output: 0, costUsd: 0, prompts: 0 }

/** The seven local dates of a week, Monday first: this week, or `weeksBack` weeks before it. */
export function weekKeys(now: number, weeksBack: number): string[] {
  const d = new Date(now)
  const back = ((d.getDay() + 6) % 7) + 7 * weeksBack

  return Array.from({ length: 7 }, (_, i) =>
    dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - back + i, 12).getTime()),
  )
}

/** "7–13 Dec", or "28 Dec – 3 Jan" across two months. */
export function weekLabel(keys: readonly string[]): string {
  const parts = (key: string | undefined) => {
    const [, month, day] = (key ?? '').split('-').map(Number)

    return { day: day ?? 0, month: MONTHS[(month ?? 1) - 1] ?? '' }
  }
  const first = parts(keys[0])
  const last = parts(keys.at(-1))

  return first.month === last.month
    ? `${first.day}–${last.day} ${last.month}`
    : `${first.day} ${first.month} – ${last.day} ${last.month}`
}

function add(a: DayUsage, b: DayUsage): DayUsage {
  return {
    input: a.input + b.input,
    cached: a.cached + b.cached,
    output: a.output + b.output,
    costUsd: a.costUsd + b.costUsd,
    prompts: a.prompts + b.prompts,
  }
}

export function tokensIn(u: DayUsage): number {
  return u.input + u.cached + u.output
}

function measureOf(u: DayUsage, metric: HistoryMetric): number {
  return metric === 'cost' ? u.costUsd : tokensIn(u)
}

/** Each project's use over the given days. */
function byProject(history: History, keys: readonly string[]): Map<string, DayUsage> {
  const sums = new Map<string, DayUsage>()
  for (const key of keys) {
    for (const [project, u] of Object.entries(history[key] ?? {})) sums.set(project, add(sums.get(project) ?? NONE, u))
  }

  return sums
}

/** Each model's use over the given days, across every project: one model with and without a date is one. */
function byModel(history: ModelHistory, keys: readonly string[]): Map<string, DayUsage> {
  const sums = new Map<string, DayUsage>()
  for (const key of keys) {
    for (const models of Object.values(history[key] ?? {})) {
      for (const [id, u] of Object.entries(models)) {
        const name = modelName(id)
        sums.set(name, add(sums.get(name) ?? NONE, u))
      }
    }
  }

  return sums
}

/** The entry that used the most, and its share of them all; ties go to the one with more tokens. */
function leaderOf(
  sums: ReadonlyMap<string, DayUsage>,
  metric: HistoryMetric,
  nameOf: (key: string) => string,
): RecapLeader | null {
  const entries = [...sums.entries()].filter(([, u]) => measureOf(u, metric) > 0)
  const total = entries.reduce((sum, [, u]) => sum + measureOf(u, metric), 0)
  const top = entries.sort(
    (a, b) => measureOf(b[1], metric) - measureOf(a[1], metric) || tokensIn(b[1]) - tokensIn(a[1]),
  )[0]
  if (top === undefined || total <= 0) return null

  return { name: nameOf(top[0]), percent: Math.round((measureOf(top[1], metric) / total) * 100) }
}

/** Last week's recap; null when nothing was used last week. */
export function recapOf(
  history: History,
  models: ModelHistory,
  now: number,
  metric: HistoryMetric,
): WeeklyRecap | null {
  const keys = weekKeys(now, 1)
  const projects = byProject(history, keys)
  const week = [...projects.values()].reduce(add, NONE)
  if (tokensIn(week) === 0 && week.costUsd <= 0) return null
  const before = [...byProject(history, weekKeys(now, 2)).values()].reduce(add, NONE)
  // A week with no cost recorded is ranked by its tokens.
  const by: HistoryMetric = metric === 'cost' && week.costUsd <= 0 ? 'tokens' : metric
  const paths = [...projects.keys()]

  return {
    label: weekLabel(keys),
    week,
    before,
    metric: by,
    project: leaderOf(projects, by, p => projectName(p, paths)),
    model: leaderOf(byModel(models, keys), by, m => m),
  }
}

/** Whether anything was used before this week began: then the first recap has already come. */
export function hasUseBefore(history: History, now: number): boolean {
  const start = weekKeys(now, 0)[0] ?? ''

  return Object.entries(history).some(
    ([day, projects]) => day < start && Object.values(projects).some(u => tokensIn(u) > 0 || u.costUsd > 0),
  )
}

/** "up 24%", "down 8%", "up 12×" or "about the same"; null with nothing to compare with. */
export function changeText(value: number, before: number): string | null {
  if (before <= 0) return null
  const percent = Math.round(((value - before) / before) * 100)
  if (percent === 0) return 'about the same'
  if (percent >= 1000) return `up ${Math.round(value / before)}×`

  return percent > 0 ? `up ${percent}%` : `down ${-percent}%`
}

/** Whether a week has any cost recorded. */
export function hasCost(u: DayUsage): boolean {
  return u.costUsd >= 0.005
}

/**
 * The one line for the first session of a week:
 * "Last week (7–13 Dec): 4.2M tokens, up 24% · ~$38.10, up 12% · busiest: shop · mostly Opus 5.5".
 */
export function recapLine(r: WeeklyRecap): string {
  const figure = (text: string, value: number, before: number) => {
    const change = changeText(value, before)

    return change === null ? text : `${text}, ${change}`
  }
  const isFirst = tokensIn(r.before) === 0 && r.before.costUsd <= 0
  const parts = [
    figure(`${compact(tokensIn(r.week))} tokens`, tokensIn(r.week), tokensIn(r.before)),
    ...(hasCost(r.week) ? [figure(`~${usd(r.week.costUsd)}`, r.week.costUsd, r.before.costUsd)] : []),
    ...(isFirst ? ['nothing the week before'] : []),
    ...(r.project !== null ? [`busiest: ${r.project.name}`] : []),
    ...(r.model !== null ? [`mostly ${r.model.name}`] : []),
  ]

  return `Last week (${r.label}): ${parts.join(' · ')}`
}
