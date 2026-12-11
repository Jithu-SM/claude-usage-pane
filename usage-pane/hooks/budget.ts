import type { BudgetAmounts, BudgetMeasure, BudgetPair, BudgetSettings, DayUsage, History } from '../types'
import { compact, dayKey, usd } from './format'

// Daily and weekly budgets, counted from the usage history every session adds to: across all
// projects, or for one. A day is the local date; a week runs Monday to Sunday.

export type BudgetPeriod = 'daily' | 'weekly'

/** One budget as it stands now. */
export type BudgetStatus = {
  /** `all`, or the project folder. */
  scope: string
  period: BudgetPeriod
  measure: BudgetMeasure
  /** The budget, in USD or tokens. */
  limit: number
  /** What the period has used so far. */
  used: number
  /** used / limit as a whole percentage, past 100 once over. */
  percent: number
  /** The first day of the period ("2026-12-07"), which names it. */
  periodKey: string
}

const NO_PAIR: BudgetPair = { daily: null, weekly: null }
export const NO_AMOUNTS: BudgetAmounts = { cost: NO_PAIR, tokens: NO_PAIR }
export const DEFAULT_BUDGETS: BudgetSettings = { measure: 'cost', all: NO_AMOUNTS, projects: {} }

/** The amounts a budget can be set to: no number box, so a choice of steps. */
export const BUDGET_STEPS: Record<BudgetMeasure, Record<BudgetPeriod, readonly number[]>> = {
  cost: { daily: [1, 2, 5, 10, 20, 50], weekly: [5, 10, 25, 50, 100, 250] },
  tokens: {
    daily: [1e6, 5e6, 10e6, 25e6, 50e6, 100e6],
    weekly: [5e6, 25e6, 50e6, 100e6, 250e6, 500e6],
  },
}

/** Where an alert fires, as a share of the budget. */
export const BUDGET_LEVELS = [80, 100] as const

/** Budgets as saved, with anything missing or malformed left unset. */
export function budgetsOf(value: unknown): BudgetSettings {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const amount = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : null)
  const pairOf = (x: unknown): BudgetPair => {
    const o = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>

    return { daily: amount(o.daily), weekly: amount(o.weekly) }
  }
  const amountsOf = (x: unknown): BudgetAmounts => {
    const o = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>

    return { cost: pairOf(o.cost), tokens: pairOf(o.tokens) }
  }
  const projects = typeof v.projects === 'object' && v.projects !== null ? (v.projects as Record<string, unknown>) : {}

  return {
    measure: v.measure === 'tokens' ? 'tokens' : 'cost',
    all: amountsOf(v.all),
    projects: Object.fromEntries(
      Object.entries(projects)
        .map(([project, amounts]) => [project, amountsOf(amounts)] as const)
        .filter(([, amounts]) => hasAny(amounts)),
    ),
  }
}

/** Whether any budget is set, in the measure budgets are counted in. */
export function isAnyBudgetSet(settings: BudgetSettings): boolean {
  return [settings.all, ...Object.values(settings.projects)].some(a => {
    const pair = a[settings.measure]

    return pair.daily !== null || pair.weekly !== null
  })
}

function hasAny(amounts: BudgetAmounts): boolean {
  return [amounts.cost, amounts.tokens].some(p => p.daily !== null || p.weekly !== null)
}

/** The settings with one budget changed: a scope (`all` or a project folder), a period and its amount. */
export function withBudget(
  settings: BudgetSettings,
  scope: string,
  period: BudgetPeriod,
  amount: number | null,
): BudgetSettings {
  const { measure } = settings
  const amounts = scope === 'all' ? settings.all : (settings.projects[scope] ?? NO_AMOUNTS)
  const next: BudgetAmounts = { ...amounts, [measure]: { ...amounts[measure], [period]: amount } }
  if (scope === 'all') return { ...settings, all: next }
  const projects = { ...settings.projects }
  if (hasAny(next)) projects[scope] = next
  else delete projects[scope]

  return { ...settings, projects }
}

/** The Monday that starts a moment's week, as a local date. */
export function weekStartKey(now: number): string {
  const d = new Date(now)
  const back = (d.getDay() + 6) % 7

  return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, 12).getTime())
}

/** The local dates of a period so far, its first day first. */
export function periodDays(now: number, period: BudgetPeriod): string[] {
  const d = new Date(now)
  const count = period === 'daily' ? 1 : ((d.getDay() + 6) % 7) + 1

  return Array.from({ length: count }, (_, i) =>
    dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (count - 1 - i), 12).getTime()),
  )
}

/** A day's usage in a measure: its cost, or its tokens read fresh, read from cache and written out. */
export function measureOf(u: DayUsage, measure: BudgetMeasure): number {
  return measure === 'cost' ? u.costUsd : u.input + u.cached + u.output
}

/** This session's usage not yet in the history, and the project it's for. */
export type LiveUsage = { project: string | null; usage: DayUsage }

/** What a scope used over some days: the saved history, plus today's usage not yet saved. */
export function usedIn(
  history: History,
  days: readonly string[],
  scope: string,
  measure: BudgetMeasure,
  live: LiveUsage,
  today: string,
): number {
  let used = 0
  for (const day of days) {
    for (const [project, u] of Object.entries(history[day] ?? {})) {
      if (scope === 'all' || scope === project) used += measureOf(u, measure)
    }
  }
  if (days.includes(today) && (scope === 'all' || scope === live.project)) used += measureOf(live.usage, measure)

  return used
}

/** Every budget set for the session's project and across all projects, as each stands now. */
export function budgetStatuses(
  settings: BudgetSettings,
  history: History,
  live: LiveUsage,
  project: string | null,
  now: number,
): BudgetStatus[] {
  const { measure } = settings
  const today = dayKey(now)
  const scopes: [string, BudgetPair][] = [['all', settings.all[measure]]]
  const own = project !== null ? settings.projects[project] : undefined
  if (project !== null && own !== undefined) scopes.push([project, own[measure]])
  const statuses: BudgetStatus[] = []
  for (const [scope, pair] of scopes) {
    for (const period of ['daily', 'weekly'] as const) {
      const limit = pair[period]
      if (limit === null) continue
      const days = periodDays(now, period)
      const used = usedIn(history, days, scope, measure, live, today)
      statuses.push({
        scope,
        period,
        measure,
        limit,
        used,
        percent: Math.round((used / limit) * 100),
        periodKey: days[0] ?? today,
      })
    }
  }

  return statuses
}

/** An amount in its measure: "$5", "$4.02", "25M". */
export function amountText(n: number, measure: BudgetMeasure): string {
  return measure === 'cost' ? usd(n).replace(/\.00$/, '') : compact(n)
}

/** "today's $10 budget", "this week's $50 budget for shop". */
export function budgetName(s: BudgetStatus, projectLabel: string | null): string {
  const when = s.period === 'daily' ? "today's" : "this week's"
  const what = s.measure === 'cost' ? `${amountText(s.limit, s.measure)} budget` : `${amountText(s.limit, s.measure)} token budget`

  return `${when} ${what}${s.scope !== 'all' && projectLabel !== null ? ` for ${projectLabel}` : ''}`
}

/** The key an alert is remembered by, across sessions: the period, the budget and the level. */
export function budgetAlertKey(s: BudgetStatus, level: number): string {
  return [s.periodKey, s.scope, s.period, s.measure, s.limit, level].join('|')
}

/** The levels a budget has reached, highest last. */
export function levelsReached(s: BudgetStatus): number[] {
  return BUDGET_LEVELS.filter(level => s.percent >= level)
}

/** Remembered alert keys still in a current period: today's, or this week's. */
export function currentAlertKeys(keys: unknown, now: number): string[] {
  if (!Array.isArray(keys)) return []
  const current = new Set([dayKey(now), weekStartKey(now)])

  return keys.filter((k): k is string => typeof k === 'string' && current.has(k.split('|')[0] ?? ''))
}
