import type {
  AlertState,
  Background,
  BgAgent,
  ContextContents,
  Fill,
  Limit,
  LimitTrack,
  ModelBreakdown,
  PromptRow,
  PromptUsage,
  SessionTools,
  Totals,
} from '../types'
import { shortPath, toolName } from './contents'
import { rankedTally } from './sessiontools'
import { alertMark, compact, duration, limitLabel, modelLabel, projectName, promptCost, TASK_LABELS, taskUsage, usd } from './format'
import { aboutDuration, forecastOf } from './forecast'
import { agentCount, agentModelName, sumTokens, usedBy } from './models'
import { amountText, type BudgetStatus } from './budget'

/** Everything a report is written from: the pane's own figures at the moment it's saved. */
export type ReportInput = {
  now: number
  /** The project folder (a worktree counts as its repository); null when unknown. */
  project: string | null
  model: string | null
  /** When the session began; null when unknown. */
  sessionStartedAt: number | null
  costUsd: number | null
  /** The cost split by the model that answered. */
  byModel: ModelBreakdown
  /** Each budget set, as it stands. */
  budgets: readonly BudgetStatus[]
  totals: Totals
  /** The finished prompts the mod kept, oldest first, and how many it keeps at most. */
  rows: readonly PromptRow[]
  rowsKept: number
  /** The prompt still running, if any. */
  current: PromptUsage | null
  fill: Fill | null
  limits: readonly Limit[]
  limitTracks: Record<string, LimitTrack>
  agents: readonly BgAgent[]
  background: Background
  contents: ContextContents | null
  /** Tool use over the whole session; absent in a report written before it was counted. */
  sessionTools?: SessionTools | null
  /** The alerts raised this session, newest first. */
  alerts: AlertState['recent']
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY_MS = 24 * 60 * 60 * 1000
const COSTLIEST = 5
const ITEMS_LISTED = 8
const RUNNING = new Set(['running', 'pending', 'waiting'])

const pad = (n: number) => String(n).padStart(2, '0')
const inputOf = (p: PromptUsage) => p.input + p.cacheWrite + p.cached

/** "14:32", local time. */
export function clockTime(ms: number): string {
  const d = new Date(ms)

  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** "9 Dec 2026". */
export function longDate(ms: number): string {
  const d = new Date(ms)

  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/** A time near `now`: "14:32" today, "Mon 09:00" within the week, else "15 Dec 09:00". */
export function whenAt(ms: number, now: number): string {
  const d = new Date(ms)
  const today = new Date(now)
  if (d.toDateString() === today.toDateString()) return clockTime(ms)
  if (Math.abs(ms - now) < 6 * DAY_MS) return `${DAYS[d.getDay()]} ${clockTime(ms)}`

  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${clockTime(ms)}`
}

/** The last folder of a path: the project's name. */
function baseName(path: string | null): string {
  const name = path?.split(/[\\/]/).filter(part => part !== '').at(-1)

  return name ?? 'session'
}

/** "2026-12-09-1432-shop.md": the date and time it was saved, then the project. */
export function reportFileName(now: number, project: string | null): string {
  const d = new Date(now)
  const safe = baseName(project).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|-+$/g, '') || 'session'

  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}-${safe}.md`
}

/**
 * Where reports go: `usage-reports` beside the `projects` folder that holds the session's
 * transcript (`~/.claude/usage-reports`), else `.claude/usage-reports` in the project.
 */
export function reportsDir(transcriptPath: string | null, root: string | null): string {
  const config = configDirOf(transcriptPath)
  if (config !== null) return `${config.path}${config.sep}usage-reports`

  return root !== null && root !== '' ? `${root}/.claude/usage-reports` : '.claude/usage-reports'
}

/**
 * Claude Code's configuration folder, the one above the transcript's `projects` folder, and the
 * separator its path uses; null when the transcript path isn't in one.
 */
export function configDirOf(transcriptPath: string | null): { path: string; sep: string } | null {
  const match = transcriptPath !== null ? [...transcriptPath.matchAll(/[\\/]projects[\\/]/g)].at(-1) : undefined
  if (transcriptPath === null || match?.index === undefined || match.index === 0) return null

  return { path: transcriptPath.slice(0, match.index), sep: match[0].charAt(0) }
}

/** A link that opens a saved file. */
export function fileUrl(path: string): string {
  const slashed = path.replace(/\\/g, '/')
  // Each folder name whole: a # or ? in one would otherwise end the path. A drive letter stays.
  const encoded = slashed
    .split('/')
    .map(part => (/^[A-Za-z]:$/.test(part) ? part : encodeURIComponent(part)))
    .join('/')

  return `file://${slashed.startsWith('/') ? '' : '/'}${encoded}`
}

/** Text that sits safely in a Markdown table cell. */
function cell(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').replace(/\|/g, '\\|')
}

function table(head: readonly string[], align: readonly ('l' | 'r')[], rows: readonly (readonly string[])[]): string[] {
  return [
    `| ${head.join(' | ')} |`,
    `|${align.map(a => (a === 'r' ? '---:' : '---')).join('|')}|`,
    ...rows.map(r => `| ${r.map(cell).join(' | ')} |`),
  ]
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function contextLine(fill: Fill | null): string | null {
  if (fill === null || fill.tokens === null) return null
  const compactAt =
    fill.compactAt !== null && fill.window > 0
      ? `auto-compact at ${Math.round((fill.compactAt / fill.window) * 100)}%`
      : 'auto-compact off'

  return `${compact(fill.tokens)} of ${compact(fill.window)} (${fill.percent ?? 0}%), ${compactAt}`
}

function limitLine(limit: Limit, track: LimitTrack | undefined, now: number): string {
  const parts = [`${limit.percentUsed}%`]
  const resetsAt = limit.resetsAt !== null ? Date.parse(limit.resetsAt) : Number.NaN
  if (Number.isFinite(resetsAt) && resetsAt > now) parts.push(`resets ${whenAt(resetsAt, now)}`)
  if (Number.isFinite(resetsAt) && resetsAt <= now) parts.push(`then it reset ${whenAt(resetsAt, now)}, not read since`)
  const forecast = forecastOf(limit, track, now)
  if (forecast !== null && forecast.fullIn !== null) {
    parts.push(`at this pace it runs out in about ${aboutDuration(forecast.fullIn)}`)
  } else if (forecast !== null && forecast.atReset !== null) {
    parts.push(`on pace for about ${forecast.atReset}% by the reset`)
  }

  return parts.join(', ')
}

function promptCells(p: PromptUsage, index: number, now: number): string[] {
  const input = inputOf(p)
  const delta = p.contextStart !== null && p.contextEnd !== null ? p.contextEnd - p.contextStart : null
  const context =
    p.contextEnd === null
      ? '—'
      : delta !== null
        ? `${delta >= 0 ? '+' : ''}${compact(delta)} → ${compact(p.contextEnd)}`
        : compact(p.contextEnd)

  return [
    String(index + 1),
    whenAt(p.startedAt, now),
    `${p.text ?? '—'}${p.isAborted ? ' (stopped)' : ''}`,
    compact(input),
    input > 0 ? `${Math.round((p.cached / input) * 100)}%` : '—',
    compact(p.output),
    p.requests !== null ? String(p.requests) : '—',
    context,
    p.endedAt !== null ? duration(p.endedAt - p.startedAt) : 'running',
    p.costUsd !== null ? promptCost(p.costUsd) : '—',
  ]
}

function agentRan(a: BgAgent, now: number): string {
  if (RUNNING.has(a.status)) return duration(now - a.startTime)

  return a.endedAt !== null ? duration(a.endedAt - a.startTime) : '—'
}

/** The report, as Markdown: a summary, then each prompt, the background work and the context. */
export function reportText(r: ReportInput): string {
  const { now } = r
  const out: string[] = []
  const prompts = [...r.rows.map(row => row.prompt), ...(r.current !== null ? [r.current] : [])]

  out.push(`# Usage report: ${baseName(r.project)}`, '')
  const facts = [`${longDate(now)}, ${clockTime(now)}`]
  if (r.model !== null) facts.push(modelLabel(r.model))
  if (r.sessionStartedAt !== null) {
    facts.push(`session started ${whenAt(r.sessionStartedAt, now)} (${duration(now - r.sessionStartedAt)} ago)`)
  }
  out.push(facts.join(' · '), '')
  if (r.project !== null) out.push(`Project: \`${shortPath(r.project, [])}\``, '')

  const first = prompts[0]
  // Each prompt's row isn't kept with the conversation: a resumed session lists those since.
  const unlisted = r.totals.prompts - r.rows.length
  if (first === undefined && r.totals.prompts === 0) {
    out.push('No prompts yet in this session.', '')
  } else if (first === undefined) {
    out.push(`The session's ${plural(r.totals.prompts, 'prompt')} came before it was resumed, so none is listed.`, '')
  } else {
    let coverage = `Covers ${plural(prompts.length, 'prompt')} since ${whenAt(first.startedAt, now)}.`
    if (unlisted > 0 && r.rows.length >= r.rowsKept) {
      coverage += ` The session had ${r.totals.prompts}; the list keeps the last ${r.rowsKept}.`
    } else if (unlisted > 0) {
      coverage += ` The session had ${r.totals.prompts}; those before it was resumed aren't listed.`
    }
    out.push(coverage, '')
  }

  // Summary
  const totalIn = r.totals.input + r.totals.cached
  const summary: string[][] = []
  if (r.costUsd !== null) summary.push(['Cost estimate', `~${usd(r.costUsd)} at API prices, not a bill`])
  for (const b of r.budgets) {
    const when = b.period === 'daily' ? 'today' : 'this week'
    const whose = b.scope === 'all' ? 'all projects' : projectName(b.scope)
    summary.push([
      `Budget, ${when} (${whose})`,
      `${amountText(b.used, b.measure)} of ${amountText(b.limit, b.measure)}${b.measure === 'tokens' ? ' tokens' : ''} (${b.percent}%)`,
    ])
  }
  summary.push(['Prompts', String(r.totals.prompts)])
  summary.push([
    'Input',
    totalIn > 0 ? `${compact(totalIn)}, ${Math.round((r.totals.cached / totalIn) * 100)}% from the prompt cache` : '0',
  ])
  summary.push(['Output', compact(r.totals.output)])
  const context = contextLine(r.fill)
  if (context !== null) summary.push(['Context', context])
  for (const limit of r.limits) {
    summary.push([`${limitLabel(limit.kind)} limit`, limitLine(limit, r.limitTracks[limit.kind], now)])
  }
  out.push('## Summary', '', ...table(['', ''], ['l', 'l'], summary), '')

  // Cost by model
  if (r.byModel.rows.some(row => row.model !== null)) {
    const hasCost = r.byModel.totalUsd !== null
    out.push(
      '## Cost by model',
      '',
      ...table(
        ['Model', 'Cost', 'Share', 'Used by', 'Requests', 'In', 'Cached', 'Out'],
        ['l', 'r', 'r', 'l', 'r', 'r', 'r', 'r'],
        r.byModel.rows.map(row => {
          const cost = row.costUsd !== null ? promptCost(row.costUsd) : '—'
          const share = row.share !== null ? `${Math.round(row.share * 100)}%` : '—'
          if (row.model === null) {
            return ['Not split by model', cost, share, "compaction, other mods' model calls, auto mode's checks, earlier runs", '—', '—', '—', '—']
          }
          const t = sumTokens(row.main, row.agent)
          const input = t.input + t.cacheWrite + t.cached

          return [
            row.model,
            cost,
            share,
            usedBy(row),
            String(t.requests),
            compact(input),
            input > 0 ? `${Math.round((t.cached / input) * 100)}%` : '—',
            compact(t.output),
          ]
        }),
      ),
      '',
    )
    if (hasCost) {
      out.push(
        "Each agent's cost is the engine's own figure for it. Each prompt's is how far the session's estimate rose while it ran, less what agents added, and goes to the model that answered.",
        '',
      )
    }
    if (r.byModel.isPriceGuessed) {
      out.push("A model with no known price is in the estimate at another model's rates.", '')
    }
  }

  // The prompts that cost the most
  const costly = prompts
    .filter(p => p.costUsd !== null && p.costUsd > 0)
    .sort((a, b) => (b.costUsd ?? 0) - (a.costUsd ?? 0))
    .slice(0, COSTLIEST)
  if (costly.length > 1) {
    out.push('## Costliest prompts', '')
    costly.forEach((p, i) => {
      out.push(
        `${i + 1}. ${promptCost(p.costUsd ?? 0)} · ${whenAt(p.startedAt, now)} · ${p.text ?? 'a prompt'} · ${compact(inputOf(p))} in, ${compact(p.output)} out`,
      )
    })
    out.push('')
  }

  if (prompts.length > 0) {
    out.push(
      '## Prompts',
      '',
      ...table(
        ['#', 'Started', 'Prompt', 'In', 'Cached', 'Out', 'Requests', 'Context', 'Took', 'Cost'],
        ['r', 'l', 'l', 'r', 'r', 'r', 'r', 'l', 'r', 'r'],
        prompts.map((p, i) => promptCells(p, i, now)),
      ),
      '',
    )
  }

  // Background work
  if (r.agents.length > 0) {
    const tokens = r.agents.reduce((n, a) => n + a.tokens, 0)
    const cost = r.agents.reduce((n, a) => n + (a.costUsd ?? 0), 0)
    const earlier = r.agents.find(a => a.earlier !== undefined)
    out.push(
      '## Agents',
      '',
      ...table(
        ['Agent', 'Type', 'Model', 'Tokens', 'Cost', 'Ran', 'Status'],
        ['l', 'l', 'l', 'r', 'r', 'r', 'l'],
        r.agents
          .filter(a => a.earlier === undefined)
          .map(a => [
            a.description !== '' ? a.description : a.type,
            a.type,
            agentModelName(a) ?? '—',
            compact(a.tokens),
            a.costUsd !== null ? promptCost(a.costUsd) : '—',
            agentRan(a, now),
            a.status,
          ]),
      ),
      '',
      ...(earlier !== undefined
        ? [
            `${plural(earlier.earlier?.count ?? 0, 'earlier agent')}, not listed one by one, used ${compact(earlier.tokens)} tokens${
              (earlier.costUsd ?? 0) > 0 ? `, ${promptCost(earlier.costUsd ?? 0)}` : ''
            }.`,
            '',
          ]
        : []),
      `${plural(agentCount(r.agents), 'agent')} used ${compact(tokens)} tokens${cost > 0 ? `, ${promptCost(cost)}` : ''}.`,
      '',
    )
  }
  if (r.background.tasks.length > 0) {
    out.push(
      '## Background work',
      '',
      ...table(
        ['Task', 'Type', 'Status', 'Ran', 'What it cost'],
        ['l', 'l', 'l', 'r', 'l'],
        r.background.tasks.map(t => [
          t.name ?? (t.description !== '' ? t.description : (t.command ?? t.id)),
          TASK_LABELS[t.type] ?? t.type,
          t.status,
          t.startedAt !== null ? duration((t.endedAt ?? now) - t.startedAt) : '—',
          taskUsage(t).join(' · ') || '—',
        ]),
      ),
      '',
    )
  }

  // What fills the context
  const c = r.contents
  if (c !== null && c.rows.length > 0) {
    const measured =
      c.total !== null && c.window !== null ? `: ${compact(c.total)} of ${compact(c.window)}` : ''
    out.push(
      '## What fills the context',
      '',
      `Measured at ${clockTime(c.at)}${measured}.`,
      '',
      ...table(
        ['', 'Tokens'],
        ['l', 'r'],
        c.rows.map(row => [row.name, compact(row.tokens)]),
      ),
      '',
    )
    if (c.free !== null) out.push(`${compact(c.free)} free.`, '')
    if (c.items.length > 0) {
      out.push(`Largest tool results (${compact(c.toolTokens)} in ${plural(c.calls, 'call')}):`, '')
      for (const item of c.items.slice(0, ITEMS_LISTED)) {
        const times = item.count > 1 ? ` ×${item.count}` : ''
        out.push(`- ${compact(item.tokens)} · ${toolName(item.tool)}${item.label !== '' ? ` ${item.label}` : ''}${times}`)
      }
      out.push('')
    }
  }

  // Tool use over the whole session, what compaction cleared included
  const t = r.sessionTools ?? null
  if (t !== null && (t.calls > 0 || t.agents.calls > 0)) {
    const cleared =
      t.compactions > 0
        ? ` ${t.compactions === 1 ? 'A compaction' : `${t.compactions} compactions`} cleared ${compact(t.cleared)} of it.`
        : ''
    out.push(
      '## Tool use over the whole session',
      '',
      `Since ${clockTime(t.since)}: ${compact(t.tokens)} in ${plural(t.calls, 'call')}.${cleared}`,
      '',
    )
    if (t.isSeeded) out.push(`Counting began at ${clockTime(t.since)}, from what the context held then.`, '')
    const { tools, targets } = rankedTally(t)
    if (tools.length > 0) {
      out.push(
        ...table(
          ['Tool', 'Tokens', 'Calls', 'Cleared'],
          ['l', 'r', 'r', 'r'],
          tools.map(x => [toolName(x.tool), compact(x.tokens), String(x.count), x.cleared > 0 ? compact(x.cleared) : '—']),
        ),
        '',
      )
    }
    if (targets.length > 0) {
      out.push('Largest:', '')
      for (const item of targets.slice(0, ITEMS_LISTED)) {
        const times = item.count > 1 ? ` ×${item.count}` : ''
        const gone = item.cleared >= item.tokens ? ' (cleared)' : ''
        out.push(`- ${compact(item.tokens)} · ${toolName(item.tool)}${item.label !== '' ? ` ${item.label}` : ''}${times}${gone}`)
      }
      out.push('')
    }
    if (t.agents.calls > 0) {
      out.push(`Subagents' own tools read another ${compact(t.agents.tokens)} in ${plural(t.agents.calls, 'call')}.`, '')
    }
    out.push('Sizes are estimates, at about 4 characters per token.', '')
  }

  if (r.alerts.length > 0) {
    out.push('## Recent alerts', '')
    for (const a of r.alerts) out.push(`- ${whenAt(a.at, now)} · ${alertMark(a.tone)} ${a.text}`)
    out.push('')
  }

  out.push(
    '---',
    '',
    "Saved by the usage-pane mod. Token counts come from the model's replies. Costs are estimates at API prices, not a bill: on a subscription, use within your plan isn't charged per token.",
    '',
  )

  return out.join('\n')
}
