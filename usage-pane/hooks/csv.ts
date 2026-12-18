import type { DayUsage, History, ModelHistory } from '../types'
import { projectName } from './format'
import { modelName } from './models'

// The usage history as CSV, for a spreadsheet or expense tracking: one row per day, project and
// model, every day kept. Each day and project also gets a "Not split" row for what its total has
// beyond what was counted by model, so any column adds up to the History tab's totals.

export const CSV_HEADER = [
  'date',
  'project',
  'project_path',
  'model',
  'input_tokens',
  'cached_tokens',
  'output_tokens',
  'total_tokens',
  'cost_usd_estimate',
] as const

/** The model a day and project's leftover goes under. */
export const NOT_SPLIT = 'Not split'

export type CsvRow = { date: string; project: string; path: string; model: string; usage: DayUsage }

const NONE: DayUsage = { input: 0, cached: 0, output: 0, costUsd: 0, prompts: 0 }

function add(a: DayUsage, b: DayUsage): DayUsage {
  return {
    input: a.input + b.input,
    cached: a.cached + b.cached,
    output: a.output + b.output,
    costUsd: a.costUsd + b.costUsd,
    prompts: a.prompts + b.prompts,
  }
}

function isEmpty(u: DayUsage): boolean {
  return u.input + u.cached + u.output === 0 && u.costUsd < 1e-9
}

/** Every row, oldest day first; within a day by project folder, then by model with "Not split" last. */
export function historyRows(history: History, models: ModelHistory): CsvRow[] {
  const days = [...new Set([...Object.keys(history), ...Object.keys(models)])].sort()
  const paths = [
    ...new Set(days.flatMap(day => [...Object.keys(history[day] ?? {}), ...Object.keys(models[day] ?? {})])),
  ]
  const rows: CsvRow[] = []
  for (const date of days) {
    const projects = [...new Set([...Object.keys(history[date] ?? {}), ...Object.keys(models[date] ?? {})])].sort()
    for (const path of projects) {
      const project = projectName(path, paths)
      // The same model with and without a date in its id is one.
      const named = new Map<string, DayUsage>()
      for (const [id, u] of Object.entries(models[date]?.[path] ?? {})) {
        named.set(modelName(id), add(named.get(modelName(id)) ?? NONE, u))
      }
      const split = [...named.entries()].filter(([, u]) => !isEmpty(u)).sort(([a], [b]) => a.localeCompare(b))
      for (const [model, usage] of split) rows.push({ date, project, path, model, usage })

      const total = history[date]?.[path] ?? NONE
      const counted = split.reduce((sum, [, u]) => add(sum, u), NONE)
      const rest: DayUsage = {
        input: Math.max(0, total.input - counted.input),
        cached: Math.max(0, total.cached - counted.cached),
        output: Math.max(0, total.output - counted.output),
        costUsd: Math.max(0, total.costUsd - counted.costUsd),
        prompts: 0,
      }
      if (!isEmpty(rest)) rows.push({ date, project, path, model: NOT_SPLIT, usage: rest })
    }
  }

  return rows
}

/**
 * A text field as CSV writes it: quoted where it holds a comma, quote or line break, and kept
 * from being read as a formula where it starts like one.
 */
export function csvField(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text

  return /[",\r\n]/.test(safe) || /^\s|\s$/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

const BOM = '\uFEFF'
const EOL = '\r\n'

/** The whole file: a byte-order mark so spreadsheets read it as UTF-8, a header, then the rows. */
export function csvText(rows: readonly CsvRow[]): string {
  const lines = rows.map(r => {
    const tokens = r.usage.input + r.usage.cached + r.usage.output

    return [
      r.date,
      csvField(r.project),
      csvField(r.path),
      csvField(r.model),
      String(Math.round(r.usage.input)),
      String(Math.round(r.usage.cached)),
      String(Math.round(r.usage.output)),
      String(Math.round(tokens)),
      r.usage.costUsd.toFixed(4),
    ].join(',')
  })

  return `${BOM}${[CSV_HEADER.join(','), ...lines].join(EOL)}${EOL}`
}

/** "usage-history-2026-12-18.csv", or "-2" and on for another export the same day. */
export function exportFileName(day: string, n: number): string {
  return `usage-history-${day}${n > 1 ? `-${n}` : ''}.csv`
}
