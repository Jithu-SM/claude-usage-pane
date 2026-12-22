import { atom, read, update } from 'claude-code'
import type {
  AgentInfo,
  BuiltinToolResults,
  Color,
  EngineInterface,
  PaneCloseInput,
  PromptSubmitInput,
  PromptSubmitResult,
  Register,
  SessionMessage,
  SessionUsage,
  ToolCallInput,
  ToolCallResult,
  TurnUsage,
  UiNotifyResult,
} from 'claude-code'

import type {
  AlertSettings,
  AlertState,
  Background,
  BgAgent,
  BudgetSettings,
  BgTask,
  Cache,
  Category,
  ContextContents,
  ContextView,
  Controls,
  DayUsage,
  DisplaySettings,
  Fill,
  Handled,
  History,
  HistoryMetric,
  HistoryPending,
  HistorySplit,
  MainModels,
  ModelHistory,
  ModelsPending,
  PaneTab,
  SettingsSection,
  Limit,
  LimitTrack,
  PromptRow,
  PromptUsage,
  SavedReport,
  SessionTools,
  WarnLevels,
  Wakeup,
} from '../types'
import {
  alertMark,
  barParts,
  compact,
  compactPercentOf,
  contextToneOf,
  cronLabel,
  dayKey,
  dayTime,
  duration,
  firstLine,
  lastDays,
  limitLabel,
  modelLabel,
  projectName,
  projectOf,
  promptCost,
  sparkline,
  snippet,
  stackCells,
  TASK_LABELS,
  taskUsage,
  toneOf,
  usd,
  windowLabel,
  type Tone,
} from './format'
import { CHARS_PER_TOKEN, PATH_TOOLS, callsOf, contentsOf, fitLabel, shortPath, targetOf, toolName } from './contents'
import { callTokens, compacted, emptyTally, rankedTally, withAgentCall, withCall } from './sessiontools'
import { notSentReason, systemNotifyCommand, type Platform } from './notify'
import { aboutDuration, forecastOf, forecastText, forecastTone, hasReset, trackReading } from './forecast'
import {
  amountText,
  BUDGET_STEPS,
  budgetAlertKey,
  budgetName,
  budgetsOf,
  budgetStatuses,
  currentAlertKeys,
  DEFAULT_BUDGETS,
  isAnyBudgetSet,
  levelsReached,
  NO_AMOUNTS,
  withBudget,
  type BudgetPeriod,
  type BudgetStatus,
} from './budget'
import { changeText, hasCost, hasUseBefore, recapLine, recapOf, tokensIn, weekKeys, weekLabel } from './recap'
import { ownLine, withCommandOutput, type StatusInput } from './statusline'
import { csvText, exportFileName, historyRows } from './csv'
import {
  askText,
  bigPromptOf,
  draftChars,
  draftWarning,
  mentionsIn,
  sentWarning,
  tokensOfChars,
  type BigPrompt,
} from './bigprompt'
import { clockTime, configDirOf, fileUrl, reportFileName, reportsDir, reportText } from './report'
import {
  CARRIED_KEYS,
  CARRIED_MARK,
  CARRY_VERSION,
  marketplaceOf,
  marketplaceOfStoreFile,
  MERGED_KEYS,
  mergeSum,
  OLD_NAME,
  PROBE_KEY,
  shouldCarryOver,
  storeFileOf,
} from './handover'
import {
  addCounts,
  addPrompt,
  agentCostOf,
  agentCount,
  agentModelName,
  EARLIER_AGENTS,
  foldEarlier,
  mainCostOf,
  modelBreakdown,
  modelName,
  modelsOfUsage,
  NO_MAIN_MODELS,
  promptModels,
  splitCost,
  sumTokens,
  tokensOf as modelTokensOf,
  usedBy,
} from './models'

/** A built-in tool's structured result, as this build declares it. */
type ToolOut<N extends keyof BuiltinToolResults> = BuiltinToolResults[N] | undefined

/**
 * A tool's record, or undefined when the call was refused or failed: a failed call's result is
 * its error text, not the record.
 */
function recordOf<N extends keyof BuiltinToolResults>(result: { result?: unknown; isError?: boolean }): ToolOut<N> {
  const out = result.result

  return result.isError !== true && typeof out === 'object' && out !== null ? (out as BuiltinToolResults[N]) : undefined
}

const PANE = 'usage'
const TICK_MS = 5_000
/** Transcript rows kept for drawing; older ones scroll far out of view. */
const MAX_ROWS = 300

const fillAtom = atom({ plugin: 'usage-pane', key: 'fill' } as const, null, { shape: 'fill-1' })
const limitsAtom = atom({ plugin: 'usage-pane', key: 'planLimits' } as const, [], { shape: 'limits-1' })
const limitTracksAtom = atom({ plugin: 'usage-pane', key: 'limitTracks' } as const, {}, { shape: 'limit-tracks-1' })
const currentAtom = atom({ plugin: 'usage-pane', key: 'current' } as const, null, { shape: 'prompt-2' })
const lastAtom = atom({ plugin: 'usage-pane', key: 'last' } as const, null, { shape: 'prompt-2' })
const rowsAtom = atom({ plugin: 'usage-pane', key: 'promptRows' } as const, [], { shape: 'rows-1' })
const totalsAtom = atom(
  { plugin: 'usage-pane', key: 'totals' } as const,
  { prompts: 0, input: 0, cached: 0, output: 0 },
  { shape: 'totals-1' },
)
const costAtom = atom({ plugin: 'usage-pane', key: 'costUsd' } as const, null)
/** The cost estimate includes a model with no known price. */
const costGuessedAtom = atom({ plugin: 'usage-pane', key: 'costGuessed' } as const, false)
const mainModelsAtom = atom({ plugin: 'usage-pane', key: 'mainModels' } as const, NO_MAIN_MODELS as MainModels, {
  shape: 'main-models-1',
})
const cacheAtom = atom({ plugin: 'usage-pane', key: 'cache' } as const, null, { shape: 'cache-1' })
const modelAtom = atom({ plugin: 'usage-pane', key: 'model' } as const, null)
const controlsAtom = atom(
  { plugin: 'usage-pane', key: 'controls' } as const,
  { autoCompact: null, window: null, windowOptions: [], isWindowLocked: false },
  { shape: 'controls-1' },
)
const tickAtom = atom({ plugin: 'usage-pane', key: 'tick' } as const, 0)
const agentsAtom = atom({ plugin: 'usage-pane', key: 'agents' } as const, [], { shape: 'agents-1' })
const DEFAULT_ALERTS: AlertSettings = {
  context: 80,
  limit: 90,
  promptCost: 1,
  forecast: 60,
  sound: true,
  notify: false,
  limitReset: 90,
  cacheReminder: 'away',
  remindNotify: true,
  bigPrompt: 'warn',
  bigPromptShare: 10,
}
const alertSettingsAtom = atom({ plugin: 'usage-pane', key: 'alertSettings' } as const, DEFAULT_ALERTS, {
  shape: 'alert-settings-4',
})
/** Tool use over the whole session, kept with the conversation. */
const sessionToolsAtom = atom({ plugin: 'usage-pane', key: 'sessionTools' } as const, null as SessionTools | null, {
  shape: 'session-tools-1',
})
/** What the Context tab shows. */
const contextViewAtom = atom({ plugin: 'usage-pane', key: 'contextView' } as const, 'now' as ContextView)
/** The prompt box's draft, estimated in tokens; null while it's small or empty. */
const draftAtom = atom({ plugin: 'usage-pane', key: 'draftTokens' } as const, null as number | null)
const alertStateAtom = atom(
  { plugin: 'usage-pane', key: 'alertState' } as const,
  { contextFired: false, limitsFired: [], recent: [] },
  { shape: 'alert-state-1' },
)
const lastReportAtom = atom({ plugin: 'usage-pane', key: 'lastReport' } as const, null as SavedReport | null, {
  shape: 'last-report-1',
})
const lastExportAtom = atom({ plugin: 'usage-pane', key: 'lastExport' } as const, null as SavedReport | null, {
  shape: 'last-export-1',
})
const DEFAULT_DISPLAY: DisplaySettings = {
  transcriptLines: true,
  chip: true,
  contextWarn: null,
  limitWarn: { amber: 75, red: 90 },
  weeklyRecap: true,
  statusLine: true,
}
const displayAtom = atom({ plugin: 'usage-pane', key: 'display' } as const, DEFAULT_DISPLAY, {
  shape: 'display-3',
})
/** The levels you can pick for each bar: where it turns amber, then red. */
const CONTEXT_WARNS: readonly (WarnLevels | null)[] = [
  null,
  { amber: 50, red: 70 },
  { amber: 60, red: 80 },
  { amber: 70, red: 85 },
  { amber: 80, red: 90 },
  { amber: 85, red: 95 },
]
const LIMIT_WARNS: readonly WarnLevels[] = [
  { amber: 50, red: 75 },
  { amber: 60, red: 80 },
  { amber: 75, red: 90 },
  { amber: 80, red: 95 },
  { amber: 90, red: 98 },
]
const backgroundAtom = atom(
  { plugin: 'usage-pane', key: 'background' } as const,
  { tasks: [], wakeups: [] },
  { shape: 'background-3' },
)
const paneOpenAtom = atom({ plugin: 'usage-pane', key: 'paneOpen' } as const, false)
const paneClosedAtom = atom({ plugin: 'usage-pane', key: 'paneClosed' } as const, false)
const settingsSectionAtom = atom({ plugin: 'usage-pane', key: 'settingsSection' } as const, 'alerts' as SettingsSection)
const sessionDetailsAtom = atom({ plugin: 'usage-pane', key: 'sessionDetails' } as const, false)
const paneTabAtom = atom({ plugin: 'usage-pane', key: 'paneTab' } as const, 'now')
const contentsAtom = atom({ plugin: 'usage-pane', key: 'contents' } as const, null as ContextContents | null, {
  shape: 'context-contents-1',
})
/** While the Context tab is on screen, what it shows is measured again once it's this old. */
const CONTENTS_STALE_MS = 10_000
/** The heaviest items the Context tab lists. */
const ITEMS_SHOWN = 8
const TABS: { id: PaneTab; label: string; hotkey: string }[] = [
  { id: 'now', label: 'Now', hotkey: '1' },
  { id: 'context', label: 'Context', hotkey: '2' },
  { id: 'history', label: 'History', hotkey: '3' },
  { id: 'settings', label: 'Settings', hotkey: '4' },
]
const EMPTY_DAY: DayUsage = { input: 0, cached: 0, output: 0, costUsd: 0, prompts: 0 }
const historyAtom = atom({ plugin: 'usage-pane', key: 'history' } as const, {}, { shape: 'history-1' })
const historyPendingAtom = atom(
  { plugin: 'usage-pane', key: 'historyPending' } as const,
  { ...EMPTY_DAY, costMark: null, syncedAt: 0 },
  { shape: 'history-pending-1' },
)
const historyMetricAtom = atom({ plugin: 'usage-pane', key: 'historyMetric' } as const, 'tokens')
const historySplitAtom = atom({ plugin: 'usage-pane', key: 'historySplit' } as const, 'project')
const modelHistoryAtom = atom({ plugin: 'usage-pane', key: 'modelHistory' } as const, {} as ModelHistory, {
  shape: 'model-history-1',
})
const NO_MODELS_PENDING: ModelsPending = { models: {}, agentCosts: {} }
const modelsPendingAtom = atom({ plugin: 'usage-pane', key: 'modelsPending' } as const, NO_MODELS_PENDING, {
  shape: 'models-pending-1',
})
const budgetsAtom = atom({ plugin: 'usage-pane', key: 'budgets' } as const, DEFAULT_BUDGETS as BudgetSettings, {
  shape: 'budgets-1',
})
/** The `$.store` key of the budget alerts already raised this day and week, by any session. */
const BUDGET_ALERTS_KEY = 'budgetAlerts'
/** The `$.store` key of the plan-limit and forecast alerts already raised, by any session, per window. */
const LIMIT_ALERTS_KEY = 'limitAlerts'
/** The `$.store` key every session adds its usage to. */
const HISTORY_KEY = 'history'
/** The `$.store` key every session adds its usage by model to (from v0.16.0). */
const MODELS_KEY = 'historyModels'
const HISTORY_DAYS_KEPT = 60
/** How often a session writes what it used between prompts, and reads what others wrote. */
const HISTORY_SYNC_MS = 60_000
/** Projects drawn in their own colour; the rest share one. */
const PROJECT_COLORS: Color[] = ['claude', 'suggestion', 'planMode', 'merged']
/** Each model's bar in the cost by model, costliest first: the projects' colours. */
const MODEL_COLORS = PROJECT_COLORS

async function openPane($: EngineInterface): Promise<void> {
  const { isPlaced } = await $.ui.open({ id: PANE, title: 'Usage' })
  await update($, paneOpenAtom, () => isPlaced)
  await update($, paneClosedAtom, () => false)
}

/** Open the pane, or close it when it's already on screen. */
async function togglePane($: EngineInterface): Promise<void> {
  const pane = (await $.ui.panes()).find(p => p.id === PANE)
  if (pane?.isPlaced && pane.isShown) {
    await $.ui.close({ id: PANE })
    await update($, paneOpenAtom, () => false)
    await update($, paneClosedAtom, () => true)
  } else {
    await openPane($)
    await quietly(() => refreshContentsIfShown($))
  }
}

/** Shows a tab; the Context tab measures what fills the context as it opens. */
async function showTab($: EngineInterface, tab: PaneTab): Promise<void> {
  await update($, paneTabAtom, () => tab)
  if (tab === 'context') await quietly(() => refreshContents($))
  if (tab === 'settings') await quietly(() => loadSettings($))
}

/**
 * Saves a change to settings kept for every session, applied to what's stored now so a change
 * another session saved meanwhile stays. Resolves what was saved; null when the store couldn't
 * take it, and the change holds for this session alone.
 */
async function storeSetting<T>(
  $: EngineInterface,
  key: string,
  parse: (value: unknown) => T,
  change: (value: T) => T,
): Promise<T | null> {
  try {
    for (let attempt = 0; attempt < 10; attempt++) {
      const held = await $.store.get(key, { isVersioned: true })
      const next = change(parse(held.value))
      if ((await $.store.set(key, next, { ifVersion: held.version })).isSet) return next
    }
  } catch {
    // The store can't be reached.
  }

  return null
}

/** Takes up settings another session saved: alerts, display and budgets. */
async function loadSettings($: EngineInterface): Promise<void> {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  const alerts = alertSettingsOf(await $.store.get('alerts'))
  if (!same(alerts, await read($, alertSettingsAtom))) {
    await update($, alertSettingsAtom, () => alerts)
    await quietly(() => armLimitReminders($))
    await quietly(() => armCacheReminder($))
  }
  const display = displaySettingsOf(await $.store.get('display'))
  if (!same(display, await read($, displayAtom))) await update($, displayAtom, () => display)
  const budgets = budgetsOf(await $.store.get('budgets'))
  if (!same(budgets, await read($, budgetsAtom))) await update($, budgetsAtom, () => budgets)
}

async function orNull<T>(work: () => Promise<T>): Promise<T | null> {
  try {
    return await work()
  } catch {
    return null
  }
}

/** The folders paths are shown relative to: the session's directory and its project root. */
async function basesOf($: EngineInterface): Promise<string[]> {
  return [await orNull(() => $.session.cwd()), await orNull(() => $.session.root())].filter(
    (b): b is string => typeof b === 'string' && b !== '',
  )
}

// ---------------------------------------------------------------------------
// Tool use over the whole session

/** The keys a tool call carries beside the tool's own arguments. */
const NOT_ARGS = new Set(['tool', 'tool_use_id', 'agentId', 'consent', 'requestMeta'])

function argsOf(e: ToolCallInput): Record<string, unknown> {
  return Object.fromEntries(Object.entries(e).filter(([key]) => !NOT_ARGS.has(key)))
}

/** Adds a finished call to the session's tally: the main conversation's, or the subagents' line. */
async function countToolCall($: EngineInterface, e: ToolCallInput, result: ToolCallResult): Promise<void> {
  const args = argsOf(e)
  const tokens = callTokens(args, result.deny ?? result.text, result.result)
  const now = await $.clock.now()
  if (e.agentId !== undefined) {
    await update($, sessionToolsAtom, t => withAgentCall(t ?? emptyTally(now), tokens), { lasts: 'transcript' })

    return
  }
  const { label } = targetOf(e.tool, args, await basesOf($))
  await update($, sessionToolsAtom, t => withCall(t ?? emptyTally(now), { tool: e.tool, label, tokens }), {
    lasts: 'transcript',
  })
}

/** A session with no tally yet starts one, from the calls already in the context. */
async function seedSessionTools($: EngineInterface): Promise<void> {
  if ((await read($, sessionToolsAtom)) !== null) return
  const calls = callsOf(await $.session.messages({ as: 'api' }), await basesOf($))
  const now = await $.clock.now()
  const seeded = calls.reduce(
    (t, c) => withCall(t, { tool: c.tool, label: c.label, tokens: Math.max(1, Math.round(c.chars / CHARS_PER_TOKEN)) }),
    emptyTally(now, calls.length > 0),
  )
  await update($, sessionToolsAtom, t => t ?? seeded, { lasts: 'transcript' })
}

/** After a compaction of the main conversation: what it cleared, less the calls it kept. */
async function markCompacted($: EngineInterface, kept: readonly SessionMessage[]): Promise<void> {
  const bases = await basesOf($)
  const calls = kept.flatMap(m =>
    (m.toolUses ?? []).map(u => ({
      tool: u.tool,
      label: targetOf(u.tool, u.input, bases).label,
      tokens: callTokens(u.input, u.text, u.result),
    })),
  )
  await update($, sessionToolsAtom, t => (t === null ? t : compacted(t, calls)), { lasts: 'transcript' })
}

async function showSettingsSection($: EngineInterface, section: SettingsSection): Promise<void> {
  await update($, settingsSectionAtom, () => section)
}

async function flipSessionDetails($: EngineInterface): Promise<void> {
  await update($, sessionDetailsAtom, shown => !shown)
}

async function showContextView($: EngineInterface, view: ContextView): Promise<void> {
  await update($, contextViewAtom, () => view)
  if (view === 'now') await quietly(() => refreshContents($))
}

/** The reading in progress, so that two never run at once. */
let contentsRun: Promise<void> | null = null

/** Measures what fills the context, from the live conversation and the /context estimate. */
async function refreshContents($: EngineInterface): Promise<void> {
  if (contentsRun !== null) return contentsRun
  contentsRun = (async () => {
    const usage = await $.session.usage({ breakdown: 'summary' })
    const messages = await $.session.messages({ as: 'api' })
    const bases = await basesOf($)
    const now = await $.clock.now()
    const contents = contentsOf(messages, usage.context.breakdown ?? null, bases, now)
    await update($, contentsAtom, () => contents)
  })().finally(() => {
    contentsRun = null
  })

  return contentsRun
}

/**
 * Saves a usage report of the session as Markdown, beside the session's transcripts folder
 * (`~/.claude/usage-reports`); each save is a new file. Resolves to its path.
 */
async function saveReport($: EngineInterface): Promise<string> {
  await quietly(() => refreshAll($))
  await quietly(() => refreshContents($))
  const now = await $.clock.now()
  const info = await orNull(() => $.session.info())
  const root = await orNull(() => $.session.root())
  const usage = await orNull(() => $.session.usage())
  const project = root !== null && root !== '' ? projectOf(root) : null
  const text = reportText({
    now,
    project,
    model: await read($, modelAtom),
    sessionStartedAt: usage !== null && usage.startedAt > 0 ? usage.startedAt : null,
    costUsd: await read($, costAtom),
    byModel: await modelsNow($),
    budgets: (await budgetsNow($)).statuses,
    totals: await read($, totalsAtom),
    rows: await read($, rowsAtom),
    rowsKept: MAX_ROWS,
    current: await read($, currentAtom),
    fill: await read($, fillAtom),
    limits: await read($, limitsAtom),
    limitTracks: await read($, limitTracksAtom),
    agents: await read($, agentsAtom),
    background: await read($, backgroundAtom),
    contents: await read($, contentsAtom),
    sessionTools: await read($, sessionToolsAtom),
    alerts: (await read($, alertStateAtom)).recent,
  })
  const dir = reportsDir(info?.transcriptPath || null, root)
  const name = reportFileName(now, project)
  // Two saves in the same minute: the second gets -2, and so on; nothing is overwritten.
  for (let n = 1; n <= 20; n += 1) {
    const path = `${dir}/${n === 1 ? name : name.replace(/\.md$/, `-${n}.md`)}`
    const answer = await $.fs.write(path, text, { ifVersion: 0 })
    if (answer.isSet) {
      await update($, lastReportAtom, () => ({ path, at: now }))

      return path
    }
  }
  throw new Error('a report with that name already exists')
}

/**
 * Saves the whole usage history, every session's and every day kept, as CSV beside the usage
 * reports; each export is a new file. Resolves to its path, or null with no history to export.
 */
async function exportHistory($: EngineInterface): Promise<string | null> {
  // This session's latest usage written first, and what other sessions wrote read.
  await syncHistory($, true)
  const rows = historyRows(await read($, historyAtom), await read($, modelHistoryAtom))
  if (rows.length === 0) return null
  const now = await $.clock.now()
  const info = await orNull(() => $.session.info())
  const root = await orNull(() => $.session.root())
  const dir = reportsDir(info?.transcriptPath || null, root)
  const text = csvText(rows)
  for (let n = 1; n <= 20; n += 1) {
    const path = `${dir}/${exportFileName(dayKey(now), n)}`
    const answer = await $.fs.write(path, text, { ifVersion: 0 })
    if (answer.isSet) {
      await update($, lastExportAtom, () => ({ path, at: now }))

      return path
    }
  }
  throw new Error("today's exports already go up to -20")
}

/** Says where the history went, or why it didn't. */
async function exportMessage($: EngineInterface): Promise<string> {
  try {
    const path = await exportHistory($)

    return path === null ? 'No usage history to export yet' : `Usage history saved to ${shortPath(path, [])}`
  } catch (error) {
    return `Couldn't export the usage history: ${String(error)}`
  }
}

/** The session's cost by model, from the pane's figures now. */
async function modelsNow($: EngineInterface) {
  return modelBreakdown({
    main: await read($, mainModelsAtom),
    current: await read($, currentAtom),
    agents: await read($, agentsAtom),
    costUsd: await read($, costAtom),
    isPriceGuessed: await read($, costGuessedAtom),
  })
}

/**
 * Brings over what the mod saved as usage-band, before v1.0.0: the history, added to what this
 * mod saved, and the settings and chart choices where it has none. Looks once; a failed look
 * tries again at the next start.
 */
async function carryOver($: EngineInterface): Promise<void> {
  const held = await $.store.get(CARRIED_MARK, { isVersioned: true })
  if (!shouldCarryOver(held.value)) return
  // Claimed first, so two sessions starting together don't both add the old history.
  const now = await $.clock.now()
  const was = typeof held.value === 'object' && held.value !== null ? (held.value as Record<string, unknown>) : {}
  if (typeof was.claimedAt === 'number' && now - was.claimedAt < CARRY_CLAIM_MS) return
  if (!(await $.store.set(CARRIED_MARK, { ...was, claimedAt: now }, { ifVersion: held.version })).isSet) return
  // Should it not finish, the claim is taken back and the next start looks again.
  const release = () =>
    (held.value === undefined ? $.store.delete(CARRIED_MARK) : $.store.set(CARRIED_MARK, was)).catch(() => undefined)
  try {
    if (!(await carryOverFiles($))) await release()
  } catch (error) {
    await release()
    throw error
  }
}

/** How long a session's claim on the carry-over holds, should it stop partway. */
const CARRY_CLAIM_MS = 10 * 60_000

/** Brings the old files over and marks it done; false when it couldn't look yet. */
async function carryOverFiles($: EngineInterface): Promise<boolean> {
  const info = await orNull(() => $.session.info())
  const config = configDirOf(info?.transcriptPath || null)
  if (config === null) return false
  const folder = `${config.path}${config.sep}plugins${config.sep}store`
  let file: string | null = null
  if (await $.fs.exists(folder)) {
    const marketplace = (await ownMarketplace($, folder, config.sep)) ?? marketplaceOf($.plugin.root)
    file = storeFileOf(await $.fs.list(folder), OLD_NAME, marketplace)
  }
  const carried: string[] = []
  if (file !== null) {
    const old: unknown = JSON.parse(await $.fs.read(`${folder}${config.sep}${file}`))
    const saved = typeof old === 'object' && old !== null ? (old as Record<string, unknown>) : {}
    for (const key of CARRIED_KEYS) {
      const value = saved[key]
      if (value === undefined) continue
      if (MERGED_KEYS.has(key)) {
        // Added to what this mod saved since it started: another session may be writing it too.
        for (let attempt = 0; attempt < 5; attempt++) {
          const held = await $.store.get(key, { isVersioned: true })
          const merged = held.value === undefined ? value : mergeSum(held.value, value)
          if ((await $.store.set(key, merged, { ifVersion: held.version })).isSet) {
            carried.push(key)
            break
          }
        }
      } else if ((await $.store.set(key, value, { ifVersion: 0 })).isSet) {
        // A setting only where none is saved, so a session that started first keeps its own.
        carried.push(key)
      }
    }
  }
  await $.store.set(CARRIED_MARK, { from: file, at: await $.clock.now(), version: CARRY_VERSION })
  if (carried.length > 0) $.ui.toast(`Brought over your usage history and settings from ${OLD_NAME}`)

  return true
}

/**
 * The marketplace this mod's own store file names: a value saved for a moment shows which file
 * that is. null when no file holds it.
 */
async function ownMarketplace($: EngineInterface, folder: string, sep: string): Promise<string | null> {
  const probe = `${await $.clock.now()}-${Math.random().toString(36).slice(2)}`
  await $.store.set(PROBE_KEY, probe)
  try {
    for (const entry of await $.fs.list(folder)) {
      const marketplace = marketplaceOfStoreFile(entry.name, $.plugin.name)
      if (entry.kind !== 'file' || marketplace === null) continue
      const saved: unknown = JSON.parse(await $.fs.read(`${folder}${sep}${entry.name}`))
      if (typeof saved === 'object' && saved !== null && (saved as Record<string, unknown>)[PROBE_KEY] === probe) {
        return marketplace
      }
    }

    return null
  } finally {
    await $.store.delete(PROBE_KEY)
  }
}

/** Measures again when the Context tab is on screen and what it shows is `staleMs` old. */
async function refreshContentsIfShown($: EngineInterface, staleMs = 0): Promise<void> {
  if (!(await read($, paneOpenAtom)) || (await read($, paneTabAtom)) !== 'context') return
  const contents = await read($, contentsAtom)
  if (contents !== null && (await $.clock.now()) - contents.at < staleMs) return
  await refreshContents($)
}

function contextColor(fill: Fill | null, levels: WarnLevels | null): Color {
  if (fill === null || fill.percent === null) return 'claude'
  return contextToneOf(fill.percent, compactPercentOf(fill), levels) ?? 'claude'
}

// ---------------------------------------------------------------------------
// Reading the engine's figures

function limitsOf(usage: Pick<SessionUsage, 'rateLimits'>): Limit[] {
  return usage.rateLimits.map(l => ({
    kind: l.kind,
    percentUsed: l.percentUsed,
    resetsAt: l.resetsAt ?? null,
  }))
}

function cacheOf(usage: Pick<SessionUsage, 'promptCache'>): Cache | null {
  const c = usage.promptCache

  return c ? { isWarm: c.isWarm, expiresAt: c.expiresAt ?? null, ttl: c.ttl } : null
}

const BUFFERS = new Set(['autocompact_buffer', 'compact_buffer'])

/** Everything at once, with the /context breakdown estimated locally (no API call). */
async function refreshAll($: EngineInterface): Promise<Fill> {
  const usage = await $.session.usage({ breakdown: 'summary' })
  const b = usage.context.breakdown
  const categories: Category[] = (b?.categories ?? [])
    .filter(c => !c.isDeferred && !(c.id !== undefined && BUFFERS.has(c.id)) && c.tokens > 0)
    .map(c => ({ name: c.name, tokens: c.tokens, isFree: c.id === 'free_space' }))
    .sort((x, y) => y.tokens - x.tokens)
  const fill: Fill = {
    tokens: usage.context.tokens ?? null,
    window: usage.context.window,
    percent: usage.context.percent ?? null,
    compactAt:
      b?.isAutoCompactEnabled && b.autoCompactThreshold ? b.autoCompactThreshold : null,
    categories,
  }

  await update($, fillAtom, () => fill)
  const limits = limitsOf(usage)
  if (limits.length > 0) await setLimits($, limits)
  await update($, costAtom, () => usage.cost?.usd ?? null)
  await update($, costGuessedAtom, () => usage.cost?.hasUnknownPrice === true)
  await update($, cacheAtom, () => cacheOf(usage))
  // Read again each time: /model changes it without a new session.
  await quietly(async () => {
    const model = await $.session.model()
    await update($, modelAtom, () => model)
  })

  return fill
}

async function refreshControls($: EngineInterface): Promise<void> {
  const rows = await $.config.list()
  const auto = rows.find(r => r.key === 'autoCompact')
  const win = rows.find(r => r.key === 'autoCompactWindow')
  const controls: Controls = {
    autoCompact: auto && typeof auto.value === 'boolean' ? auto.value : null,
    window: win ? String(win.value) : null,
    windowOptions: win?.options ? [...win.options] : [],
    isWindowLocked: win?.isLocked ?? false,
  }

  await update($, controlsAtom, () => controls)
}

async function quietly(work: () => Promise<unknown>): Promise<void> {
  try {
    await work()
  } catch {
    // A figure the engine could not give now arrives with the next measurement.
  }
}

function addUsage(p: PromptUsage, u: TurnUsage): PromptUsage {
  return {
    ...p,
    input: p.input + u.input_tokens,
    cacheWrite: p.cacheWrite + u.cache_creation_input_tokens,
    cached: p.cached + u.cache_read_input_tokens,
    output: p.output + u.output_tokens,
    model: u.model,
    models: addCounts(p.models, u),
  }
}

function inputOf(p: PromptUsage): number {
  return p.input + p.cacheWrite + p.cached
}

function emptyPrompt(
  turnId: string,
  startedAt: number,
  contextStart: number | null,
  costStart: number | null = null,
  text: string | null = null,
): PromptUsage {
  return {
    turnId,
    text,
    startedAt,
    endedAt: null,
    requests: 0,
    input: 0,
    cacheWrite: 0,
    cached: 0,
    output: 0,
    contextStart,
    contextEnd: null,
    model: null,
    isAborted: false,
    costStart,
    costUsd: null,
  }
}

/** A placed row's id: 1 to 64 of letters, digits, `_` and `-`. */
function rowIdOf(turnId: string): string {
  return `p-${turnId.replace(/[^A-Za-z0-9_-]/g, '-')}`.slice(0, 64)
}

/** "~$0.08", or "<$0.01" for a prompt that barely moved the estimate. */
// ---------------------------------------------------------------------------
// Background work: subagents live from $.agent.list(), the rest from each reply's end

const FINISHED = new Set(['completed', 'failed', 'killed'])
const AGENTS_KEPT = 50

function isFinished(agent: Pick<BgAgent, 'status'>): boolean {
  return FINISHED.has(agent.status)
}

/** What the agents at work when a prompt started have spent since; one folded away counts nothing more. */
function earlierAgentsRise(atStart: Readonly<Record<string, number>> | undefined, agents: readonly BgAgent[]): number {
  if (atStart === undefined) return 0
  let rise = 0
  for (const [id, was] of Object.entries(atStart)) {
    const now = agents.find(a => a.id === id)?.costUsd ?? was
    rise += Math.max(0, now - was)
  }

  return rise
}

/** At work, or about to be: an idle teammate, waiting for a message, isn't counted as running. */
const AT_WORK = new Set(['pending', 'running', 'waiting'])

function bgAgentOf(info: AgentInfo, old: BgAgent | undefined, now: number): BgAgent {
  const status = info.status
  const endedAt = FINISHED.has(status)
    ? (old?.endedAt ?? (old !== undefined && !isFinished(old) ? now : null))
    : null

  return {
    id: info.id,
    description: info.description,
    type: info.type,
    status,
    label: info.label,
    startTime: info.startTime,
    endedAt,
    tokens: info.tokenCount,
    window: info.contextWindowSize ?? null,
    samples: [...info.tokenSamples],
    costUsd: info.cost?.usd ?? null,
    model: info.model ?? null,
    models: modelsOfUsage(info.usage),
  }
}

/**
 * Reads the session's agents and keeps the ones the engine has since dropped. The engine drops a
 * teammate as it ends, so one dropped before it was seen to finish is taken as ended then.
 */
async function refreshAgents($: EngineInterface): Promise<void> {
  const list = await $.agent.list()
  const now = await $.clock.now()
  await update($, agentsAtom, previous => {
    const byId = new Map(previous.map(a => [a.id, a]))
    const folded = new Set(byId.get(EARLIER_AGENTS)?.earlier?.ids ?? [])
    let isChanged = false
    for (const info of list) {
      if (folded.has(info.id)) continue
      const old = byId.get(info.id)
      const fresh = bgAgentOf(info, old, now)
      if (old === undefined || JSON.stringify(old) !== JSON.stringify(fresh)) {
        byId.set(info.id, fresh)
        isChanged = true
      }
    }
    const listed = new Set(list.map(info => info.id))
    for (const a of byId.values()) {
      if (!listed.has(a.id) && !isFinished(a)) {
        byId.set(a.id, { ...a, status: 'completed', endedAt: now })
        isChanged = true
      }
    }
    if (!isChanged) return previous

    // Past the list's length, the oldest finished agents fold into one entry: still counted, and costed.
    const earlier = byId.get(EARLIER_AGENTS)
    const listedNow = [...byId.values()].filter(a => a.id !== EARLIER_AGENTS).sort((a, b) => b.startTime - a.startTime)
    const room = Math.max(0, AGENTS_KEPT - listedNow.filter(a => !isFinished(a)).length)
    const kept: BgAgent[] = []
    const dropped: BgAgent[] = []
    let finishedKept = 0
    for (const a of listedNow) {
      if (!isFinished(a)) kept.push(a)
      else if (finishedKept < room) {
        kept.push(a)
        finishedKept += 1
      } else dropped.push(a)
    }
    const rest = dropped.length > 0 ? foldEarlier(earlier, dropped) : earlier

    return rest !== undefined ? [...kept, rest] : kept
  })
  await countAgentCosts($, list)
}

/** Adds each rise in an agent's cost to its models' usage for the history. */
async function countAgentCosts($: EngineInterface, list: readonly AgentInfo[]): Promise<void> {
  await update($, modelsPendingAtom, p => {
    let models = p.models
    let agentCosts = p.agentCosts
    for (const info of list) {
      const cost = info.cost?.usd ?? 0
      const counted = agentCosts[info.id] ?? 0
      if (Math.abs(cost - counted) < 1e-9) continue
      // A lower figure means its count started over (/clear): all of it is new.
      const rise = cost > counted ? cost - counted : cost
      const shares = splitCost(modelsOfUsage(info.usage), rise)
      // With no request answered yet there's no model to give it to: it waits for one.
      if (Object.keys(shares).length === 0) continue
      models = addModelDays(models, costDays(shares))
      agentCosts = { ...agentCosts, [info.id]: cost }
    }

    return models === p.models && agentCosts === p.agentCosts ? p : { models, agentCosts }
  })
}

/** Dollars by model as usage with nothing but cost. */
function costDays(costs: Readonly<Record<string, number>>): Record<string, DayUsage> {
  return Object.fromEntries(Object.entries(costs).map(([id, costUsd]) => [id, { ...EMPTY_DAY, costUsd }]))
}

function runningCount(agents: readonly BgAgent[], background: Background): number {
  return agents.filter(a => AT_WORK.has(a.status)).length + background.tasks.filter(isTaskRunning).length
}

// Shells, monitors, workflows and wake-ups are tracked from the tool calls that start
// and stop them and from their notices, so no single event has to reach this mod.

const TASKS_KEPT = 12
/** The one pending ScheduleWakeup (/loop) of the session. */
const LOOP_WAKEUP = 'loop-wakeup'
const ENDED = new Set(['completed', 'failed', 'killed', 'stopped', 'timed out', 'error'])

function isTaskRunning(task: Pick<BgTask, 'status'>): boolean {
  return task.status === 'running' || task.status === 'pending'
}

/** Epoch milliseconds, whether given in seconds or milliseconds. */
function msOf(time: number): number {
  return time < 1e12 ? time * 1000 : time
}

type TaskUsageKey = 'outputPath' | 'outputBytes' | 'notices' | 'noticeChars' | 'agentTokens' | 'handled'
/** A task as a tool call or the end-of-reply list first describes it: no usage yet. */
type NewTask = Omit<BgTask, TaskUsageKey> & { outputPath?: string | null }

const NO_HANDLING: Handled = { replies: 0, input: 0, output: 0, costUsd: 0 }

function taskOf(task: NewTask): BgTask {
  return {
    outputBytes: null,
    notices: 0,
    noticeChars: 0,
    agentTokens: 0,
    handled: NO_HANDLING,
    ...task,
    outputPath: task.outputPath ?? null,
  }
}

async function trackTask($: EngineInterface, task: NewTask): Promise<void> {
  await update($, backgroundAtom, b => {
    const old = b.tasks.find(t => t.id === task.id)
    const fresh = old !== undefined ? { ...old, ...task, outputPath: task.outputPath ?? old.outputPath } : taskOf(task)

    return { ...b, tasks: [fresh, ...b.tasks.filter(t => t.id !== task.id)].slice(0, TASKS_KEPT) }
  })
}

async function patchTask($: EngineInterface, id: string, change: (task: BgTask) => BgTask): Promise<void> {
  await update($, backgroundAtom, b =>
    b.tasks.some(t => t.id === id) ? { ...b, tasks: b.tasks.map(t => (t.id === id ? change(t) : t)) } : b,
  )
}

/** Reads a shell's output size; the file grows while the shell runs. */
async function refreshOutput($: EngineInterface, task: BgTask): Promise<void> {
  if (task.outputPath === null) return
  const { size } = await $.fs.stat(task.outputPath)
  if (size !== task.outputBytes) await patchTask($, task.id, t => ({ ...t, outputBytes: size }))
}

/** Marks a running task ended; a task already ended, or unknown, is left alone. */
async function endTask($: EngineInterface, id: string, status: string): Promise<void> {
  const now = await $.clock.now()
  await update($, backgroundAtom, b =>
    b.tasks.some(t => t.id === id && isTaskRunning(t))
      ? {
          ...b,
          tasks: b.tasks.map(t => (t.id === id && isTaskRunning(t) ? { ...t, status, endedAt: now } : t)),
        }
      : b,
  )
  const task = (await read($, backgroundAtom)).tasks.find(t => t.id === id)
  if (task !== undefined) await quietly(() => refreshOutput($, task))
}

async function trackWakeup($: EngineInterface, wakeup: Wakeup): Promise<void> {
  await update($, backgroundAtom, b => ({
    ...b,
    wakeups: [...b.wakeups.filter(w => w.id !== wakeup.id), wakeup],
  }))
}

async function dropWakeups($: EngineInterface, drop: (w: Wakeup) => boolean): Promise<void> {
  await update($, backgroundAtom, b =>
    b.wakeups.some(drop) ? { ...b, wakeups: b.wakeups.filter(w => !drop(w)) } : b,
  )
}

/** Ends monitors past their timeout and drops one-shot wake-ups that have fired. */
async function tidyBackground($: EngineInterface, now: number): Promise<void> {
  await update($, backgroundAtom, b => {
    const isExpired = (t: BgTask) => isTaskRunning(t) && t.expiresAt !== null && t.expiresAt < now
    const isPast = (w: Wakeup) => !w.recurring && w.at !== null && w.at < now - 60_000
    if (!b.tasks.some(isExpired) && !b.wakeups.some(isPast)) return b

    return {
      tasks: b.tasks.map(t => (isExpired(t) ? { ...t, status: 'timed out', endedAt: t.expiresAt } : t)),
      wakeups: b.wakeups.filter(w => !isPast(w)),
    }
  })
}

type Notice = { id: string; ended: string | null; chars: number }

/** Each task notice in a prompt's text: its task id, how it ended (null while it runs on), and its length. */
function noticesIn(text: string): Notice[] {
  const blocks = text.match(/<task-notification>[\s\S]*?<\/task-notification>/g) ?? [text]

  return blocks.flatMap(block => {
    const id = /<task-id>\s*([^<\s]+)\s*<\/task-id>/.exec(block)?.[1]
    if (id === undefined) return []
    const status = /<status>\s*([^<]+?)\s*<\/status>/.exec(block)?.[1]?.toLowerCase()

    return [{ id, ended: status !== undefined && ENDED.has(status) ? status : null, chars: block.length }]
  })
}

/** What a background task used, as short phrases; empty before it has used anything. */
/** "in 4m", "every weekday at 9:00 · next in 2h", or the schedule as written. */
function wakeupWhen(w: Wakeup, now: number): string {
  const next = typeof w.at === 'number' && w.at > now ? duration(w.at - now) : null
  // A wake-up saved before v1.7.4 from a failed call can lack its schedule.
  const written = typeof w.schedule === 'string' ? w.schedule : ''
  if (!w.recurring) return next !== null ? `in ${next}` : cronLabel(written, false)
  const isCron = /^\S+(\s+\S+){4}$/.test(written) && /^[\d*\/,\-\s]+$/.test(written)
  const schedule = isCron ? cronLabel(written, true) : written

  return next !== null ? `${schedule} · next in ${next}` : schedule
}

const STATUS_MARKS: Record<string, { mark: string; color?: Color }> = {
  running: { mark: '●', color: 'claude' },
  pending: { mark: '○', color: 'claude' },
  waiting: { mark: '◐', color: 'warning' },
  idle: { mark: '○' },
  completed: { mark: '✓', color: 'success' },
  failed: { mark: '✗', color: 'error' },
  killed: { mark: '■', color: 'warning' },
}

// ---------------------------------------------------------------------------

/** Agent loops $.agent.list() names (subagents), and ones it doesn't (a workflow's). */
const listedAgents = new Set<string>()
const unlistedAgents = new Set<string>()

async function isListedAgent($: EngineInterface, id: string): Promise<boolean> {
  if (listedAgents.has(id)) return true
  if (unlistedAgents.has(id)) return false
  for (const agent of await $.agent.list()) listedAgents.add(agent.id)
  if (listedAgents.has(id)) return true
  unlistedAgents.add(id)

  return false
}

/**
 * Compactions running now. The engine's summarizer runs in a loop no list names, as a workflow's
 * agents do: a loop first seen while one runs is taken as the summarizer's, unless it steps again
 * after the compaction ends.
 */
let compactions = 0
const workflowLoops = new Set<string>()
const compactionLoops = new Set<string>()

/** A step of an agent loop no list names, while a workflow runs: that workflow's agents. */
async function addWorkflowTokens($: EngineInterface, agentId: string, usage: TurnUsage): Promise<void> {
  const workflow = (await read($, backgroundAtom)).tasks.find(t => t.type === 'workflow' && isTaskRunning(t))
  if (workflow === undefined || (await isListedAgent($, agentId))) return
  if (!workflowLoops.has(agentId)) {
    if (compactions > 0) {
      compactionLoops.add(agentId)

      return
    }
    // First seen during a compaction, but still at work after it: a workflow's agent after all.
    compactionLoops.delete(agentId)
    workflowLoops.add(agentId)
  }
  const tokens =
    usage.input_tokens + usage.cache_creation_input_tokens + usage.cache_read_input_tokens + usage.output_tokens
  await patchTask($, workflow.id, t => ({ ...t, agentTokens: t.agentTokens + tokens }))
}

// ---------------------------------------------------------------------------
// Alerts: a toast, a chime and, if chosen, a system notification

const ALERT_SOUND = 'sounds/alert.wav'
const ALERTS_KEPT = 5
/** An alert re-arms once its figure drops this many points under the threshold. */
const REARM_POINTS = 5

/** Settings as saved, with anything missing or malformed set to its default. */
function alertSettingsOf(value: unknown): AlertSettings {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const level = (x: unknown, fallback: number | null) =>
    x === null ? null : typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : fallback

  return {
    context: level(v.context, DEFAULT_ALERTS.context),
    limit: level(v.limit, DEFAULT_ALERTS.limit),
    promptCost: level(v.promptCost, DEFAULT_ALERTS.promptCost),
    forecast: level(v.forecast, DEFAULT_ALERTS.forecast),
    sound: typeof v.sound === 'boolean' ? v.sound : DEFAULT_ALERTS.sound,
    notify: typeof v.notify === 'boolean' ? v.notify : DEFAULT_ALERTS.notify,
    limitReset: level(v.limitReset, DEFAULT_ALERTS.limitReset),
    cacheReminder:
      v.cacheReminder === 'off' || v.cacheReminder === 'away' || v.cacheReminder === 'always'
        ? v.cacheReminder
        : DEFAULT_ALERTS.cacheReminder,
    remindNotify: typeof v.remindNotify === 'boolean' ? v.remindNotify : DEFAULT_ALERTS.remindNotify,
    bigPrompt:
      v.bigPrompt === 'off' || v.bigPrompt === 'warn' || v.bigPrompt === 'ask' ? v.bigPrompt : DEFAULT_ALERTS.bigPrompt,
    bigPromptShare:
      v.bigPromptShare === 5 || v.bigPromptShare === 10 || v.bigPromptShare === 20
        ? v.bigPromptShare
        : DEFAULT_ALERTS.bigPromptShare,
  }
}

// ---------------------------------------------------------------------------
// A heads-up before a big prompt

/** The size of each file the draft names after an `@`, by its path. */
const mentionSizes = new Map<string, number>()
/** Counts measurements, so a slow one never overwrites a newer one. */
let draftSeq = 0
/** Drafts under this many tokens aren't kept: no row is drawn for them. */
const DRAFT_FLOOR = 1_000
/** Prompts the person sent: at the terminal, through Remote Control, or from an app. */
const PERSON = new Set(['composer', 'bridge', 'sdk'])
const SEND = 'Send'
const DONT_SEND = "Don't send"

/** What the files a prompt names after an `@` hold, in characters, read from their size on disk. */
async function mentionChars($: EngineInterface, text: string): Promise<number> {
  const paths = mentionsIn(text)
  if (paths.length === 0) return 0
  // `@` paths are read from the session's directory.
  const cwd = (await orNull(() => $.session.cwd())) ?? ''
  let chars = 0
  for (const path of paths) {
    const full = /^([/\\]|[A-Za-z]:[/\\])/.test(path) || cwd === '' ? path : `${cwd}/${path}`
    let size = mentionSizes.get(full)
    if (size === undefined) {
      const stat = await orNull(() => $.fs.stat(full))
      size = stat !== null && stat.kind === 'file' ? stat.size : 0
      mentionSizes.set(full, size)
    }
    chars += size
  }

  return chars
}

/** Measures the draft as the prompt box now holds it, for the row above the box. */
async function measureDraft($: EngineInterface, text: string): Promise<void> {
  const seq = ++draftSeq
  const tokens = text === '' ? 0 : tokensOfChars(draftChars(text) + (await mentionChars($, text)))
  if (seq !== draftSeq) return
  const kept = tokens >= DRAFT_FLOOR ? tokens : null
  if ((await read($, draftAtom)) !== kept) await update($, draftAtom, () => kept)
}

/**
 * At Enter, where every paste can be measured: a big prompt the person sent waits for Send or
 * Don't send under Ask first. Under Warn the heads-up comes as it's sent, but where the row
 * above the terminal's prompt box already showed it.
 */
async function bigPromptAtSubmit(
  $: EngineInterface,
  e: PromptSubmitInput,
  next: (e: PromptSubmitInput) => Promise<PromptSubmitResult>,
): Promise<PromptSubmitResult> {
  if (!PERSON.has(e.origin.kind) || e.command !== undefined || e.isMeta === true) return next(e)
  const settings = await read($, alertSettingsAtom)
  if (settings.bigPrompt === 'off') return next(e)
  let b: BigPrompt | null = null
  let drafted: number | null = null
  try {
    const fill = await read($, fillAtom)
    const tokens = tokensOfChars(e.text.length + (await mentionChars($, e.text)))
    b = bigPromptOf(tokens, fill, settings.bigPromptShare)
    const row = await read($, draftAtom)
    if (row !== null && bigPromptOf(row, fill, settings.bigPromptShare) !== null) drafted = row
  } catch {
    b = null
  }
  // Sent: the next prompt measures its files again, as they are then.
  mentionSizes.clear()
  await quietly(() => update($, draftAtom, () => null))
  if (b === null) return next(e)
  const surfaces = (await orNull(() => $.session.surfaces())) ?? []

  // With no one to ask (a -p run), the prompt goes.
  if (settings.bigPrompt === 'ask' && surfaces.length > 0) {
    let answer: string
    try {
      answer = await $.ui.ask(askText(b), [SEND, DONT_SEND])
    } catch {
      // Dismissed: as Don't send.
      answer = DONT_SEND
    }
    if (answer !== SEND) {
      const copied = await orNull(() => $.ui.copy({ text: e.text }))

      return { drop: copied?.isCopied === true ? 'Not sent. The prompt is on your clipboard.' : 'Not sent.' }
    }

    return next(e)
  }

  const result = await next(e)
  // A collapsed paste the row couldn't count makes the prompt bigger than the row said.
  const isShown = surfaces.includes('terminal') && drafted !== null && drafted >= b.tokens * 0.9
  if (!isShown && result.drop === undefined) {
    const warned = b
    await quietly(() => raiseAlert($, sentWarning(warned), warned.tone))
  }

  return result
}

async function raiseAlert($: EngineInterface, text: string, tone: 'warning' | 'error'): Promise<void> {
  const settings = await read($, alertSettingsAtom)
  const at = await $.clock.now()
  $.ui.toast(`${tone === 'error' ? '⛔' : '⚠'} ${text}`, { timeoutMs: 8000 })
  if (settings.sound) void $.audio.play({ asset: ALERT_SOUND }).catch(() => undefined)
  if (settings.notify) void notifyNow($, text).catch(() => undefined)
  await update($, alertStateAtom, s => ({
    ...s,
    recent: [{ text, tone, at }, ...s.recent].slice(0, ALERTS_KEPT),
    raised: (s.raised ?? s.recent.length) + 1,
  }))
}

async function checkContext($: EngineInterface, fill: Fill): Promise<void> {
  const threshold = (await read($, alertSettingsAtom)).context
  const percent = fill.percent
  if (threshold === null || percent === null) return
  // Decided inside the write, so two checks at once can't both find it unfired.
  let isNew = false
  await update($, alertStateAtom, s => {
    isNew = false
    if (!s.contextFired && percent >= threshold) {
      isNew = true

      return { ...s, contextFired: true }
    }

    return s.contextFired && percent < threshold - REARM_POINTS ? { ...s, contextFired: false } : s
  })

  if (isNew) {
    const compactPercent = compactPercentOf(fill)
    const tail =
      compactPercent !== null ? ` · auto-compact at ${compactPercent}%` : ' · auto-compact is off, consider /compact'
    await raiseAlert($, `Context ${percent}% full${tail}`, percent >= 90 ? 'error' : 'warning')
  }
}

/**
 * Claims a plan-limit or forecast alert for one window, across sessions: true for the first
 * session to claim it, false where another already raised it. Its key is `alert|kind|window|level`.
 */
async function claimLimitAlert($: EngineInterface, key: string): Promise<boolean> {
  try {
    const now = await $.clock.now()
    for (let attempt = 0; attempt < 5; attempt++) {
      const held = await $.store.get(LIMIT_ALERTS_KEY, { isVersioned: true })
      const list = Array.isArray(held.value) ? held.value.filter((k): k is string => typeof k === 'string') : []
      if (list.includes(key)) return false
      // Windows more than 8 days past can't come round again.
      const kept = list.filter(k => Number(k.split('|')[2]) > now - 8 * 24 * 60 * 60_000)
      const { isSet } = await $.store.set(LIMIT_ALERTS_KEY, [...kept, key], { ifVersion: held.version })
      if (isSet) return true
    }

    return false
  } catch {
    // No store to share it through: this session says it.
    return true
  }
}

/** The window a limit's alert belongs to, by when it resets, to the minute; null when that isn't known. */
function windowKey(l: Limit): number | null {
  const at = l.resetsAt !== null ? Date.parse(l.resetsAt) : Number.NaN

  return Number.isFinite(at) ? Math.round(at / 60_000) * 60_000 : null
}

async function checkLimits($: EngineInterface, limits: readonly Limit[]): Promise<void> {
  const threshold = (await read($, alertSettingsAtom)).limit
  if (threshold === null || limits.length === 0) return
  // Decided inside the write, so two checks at once can't both find a limit unalerted.
  let crossed: Limit[] = []
  await update($, alertStateAtom, state => {
    const fired = new Set(state.limitsFired)
    crossed = []
    for (const l of limits) {
      if (!fired.has(l.kind) && l.percentUsed >= threshold) {
        fired.add(l.kind)
        crossed.push(l)
      } else if (fired.has(l.kind) && l.percentUsed < threshold - REARM_POINTS) {
        fired.delete(l.kind)
      }
    }
    const limitsFired = [...fired].sort()

    return limitsFired.join() !== [...state.limitsFired].sort().join() ? { ...state, limitsFired } : state
  })

  const now = await $.clock.now()
  const tracks = await read($, limitTracksAtom)
  for (const l of crossed) {
    // Raised once per window, by whichever session reads it first.
    const window = windowKey(l)
    if (window !== null && !(await claimLimitAlert($, `limit|${l.kind}|${window}|${threshold}`))) continue
    const resetsIn = l.resetsAt !== null ? Date.parse(l.resetsAt) - now : Number.NaN
    const forecast = forecastOf(l, tracks[l.kind], now)
    const tail = [
      Number.isFinite(resetsIn) && resetsIn > 0 ? ` · resets in ${duration(resetsIn)}` : '',
      forecast?.fullIn != null ? ` · at this pace it runs out in about ${aboutDuration(forecast.fullIn)}` : '',
    ].join('')
    await raiseAlert($, `${limitLabel(l.kind)} limit ${l.percentUsed}% used${tail}`, l.percentUsed >= 95 ? 'error' : 'warning')
  }
}

/** Saves the plan limits and adds each reading to its window's track. */
async function setLimits($: EngineInterface, limits: readonly Limit[]): Promise<void> {
  const now = await $.clock.now()
  await update($, limitsAtom, () => [...limits])
  await update($, limitTracksAtom, tracks => {
    const next: Record<string, LimitTrack> = { ...tracks }
    for (const l of limits) next[l.kind] = trackReading(tracks[l.kind], l, now)

    return next
  })
  await quietly(() => armLimitReminders($))
}

/**
 * Alerts once per window when, at this pace, a limit runs out within the set time. A limit
 * already past the plan limit alert's level is left to that alert, which carries the forecast.
 * A new window re-arms it, as a change to its setting does; a pace that eases and picks up
 * again within the window doesn't.
 */
async function checkForecast($: EngineInterface, limits: readonly Limit[]): Promise<void> {
  const settings = await read($, alertSettingsAtom)
  const within = settings.forecast
  if (within === null || limits.length === 0) return
  const now = await $.clock.now()
  const tracks = await read($, limitTracksAtom)
  for (const l of limits) {
    const track = tracks[l.kind]
    if (track === undefined) continue
    const forecast = forecastOf(l, track, now)
    const fullIn = forecast?.fullIn ?? null
    const isCovered = settings.limit !== null && l.percentUsed >= settings.limit
    const isDue = forecast !== null && fullIn !== null && fullIn <= within * 60_000 && !isCovered
    // Decided inside the write, so two checks at once can't both find it unalerted.
    let isNew = false
    await update($, limitTracksAtom, t => {
      isNew = false
      const held = t[l.kind] ?? track
      if (held.forecastAlerted || !isDue) return t
      isNew = true

      return { ...t, [l.kind]: { ...held, forecastAlerted: true } }
    })
    const window = windowKey(l)
    if (isNew && window !== null && !(await claimLimitAlert($, `forecast|${l.kind}|${window}|${within}`))) continue
    if (isNew && forecast !== null) {
      const resetsIn = forecast.resetsIn !== null ? ` · resets in ${aboutDuration(forecast.resetsIn)}` : ''
      await raiseAlert($, `${forecastText(l.kind, forecast) ?? ''}${resetsIn}`, forecastTone(forecast) ?? 'warning')
    }
  }
}

async function checkPromptCost($: EngineInterface, done: PromptUsage): Promise<void> {
  const threshold = (await read($, alertSettingsAtom)).promptCost
  const cost = done.costUsd
  if (threshold === null || cost === null || cost < threshold) return
  await raiseAlert(
    $,
    `That prompt cost ${promptCost(cost)} · ${compact(inputOf(done))} in / ${compact(done.output)} out`,
    cost >= threshold * 3 ? 'error' : 'warning',
  )
}

/** Saves a change to the alert settings, re-arming the alerts whose threshold moved. */
async function saveAlerts($: EngineInterface, change: Partial<AlertSettings>): Promise<void> {
  const merge = (s: AlertSettings): AlertSettings => ({ ...s, ...change })
  const saved = await storeSetting($, 'alerts', alertSettingsOf, merge)
  const settings = saved ?? merge(await read($, alertSettingsAtom))
  await update($, alertSettingsAtom, () => settings)
  await update($, alertStateAtom, s => ({
    ...s,
    contextFired: 'context' in change ? false : s.contextFired,
    limitsFired: 'limit' in change ? [] : s.limitsFired,
  }))
  if ('forecast' in change) {
    await update($, limitTracksAtom, tracks =>
      Object.fromEntries(Object.entries(tracks).map(([kind, t]) => [kind, { ...t, forecastAlerted: false }])),
    )
  }
  await quietly(() => armLimitReminders($))
  await quietly(() => armCacheReminder($))
}

function warnLevelsOf(value: unknown): WarnLevels | null {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const level = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 && x <= 100 ? x : null)
  const amber = level(v.amber)
  const red = level(v.red)

  return amber !== null && red !== null && amber < red ? { amber, red } : null
}

function displaySettingsOf(value: unknown): DisplaySettings {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>

  return {
    transcriptLines: typeof v.transcriptLines === 'boolean' ? v.transcriptLines : DEFAULT_DISPLAY.transcriptLines,
    chip: typeof v.chip === 'boolean' ? v.chip : DEFAULT_DISPLAY.chip,
    contextWarn: v.contextWarn === null ? null : (warnLevelsOf(v.contextWarn) ?? DEFAULT_DISPLAY.contextWarn),
    limitWarn: warnLevelsOf(v.limitWarn) ?? DEFAULT_DISPLAY.limitWarn,
    weeklyRecap: typeof v.weeklyRecap === 'boolean' ? v.weeklyRecap : DEFAULT_DISPLAY.weeklyRecap,
    statusLine: typeof v.statusLine === 'boolean' ? v.statusLine : DEFAULT_DISPLAY.statusLine,
  }
}

/** Saves a change to what shows and where the bars warn, for this and every later session. */
async function saveDisplay($: EngineInterface, change: Partial<DisplaySettings>): Promise<void> {
  const merge = (s: DisplaySettings): DisplaySettings => ({ ...s, ...change })
  const saved = await storeSetting($, 'display', displaySettingsOf, merge)
  const settings = saved ?? merge(await read($, displayAtom))
  await update($, displayAtom, () => settings)
}

/** A pair of levels as a Select's value and label. */
const warnValue = (w: WarnLevels | null) => (w === null ? 'auto' : `${w.amber}-${w.red}`)
const warnLabel = (w: WarnLevels | null) =>
  w === null ? 'Near auto-compact' : `Amber at ${w.amber}%, red at ${w.red}%`

// ---------------------------------------------------------------------------
// Usage history, kept across sessions in `$.store`

function dayUsageOf(value: unknown): DayUsage {
  const o = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const n = (key: keyof DayUsage) => {
    const v = o[key]

    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0
  }

  return { input: n('input'), cached: n('cached'), output: n('output'), costUsd: n('costUsd'), prompts: n('prompts') }
}

/** The stored history, whatever an earlier version or a hand edit left there. */
function historyOf(value: unknown): History {
  const days = (value as { days?: unknown } | null | undefined)?.days
  if (typeof days !== 'object' || days === null) return {}
  const history: History = {}
  for (const [day, projects] of Object.entries(days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || typeof projects !== 'object' || projects === null) continue
    history[day] = Object.fromEntries(Object.entries(projects).map(([p, u]) => [p, dayUsageOf(u)]))
  }

  return history
}

/** The stored usage by model, whatever a hand edit left there. */
function modelHistoryOf(value: unknown): ModelHistory {
  const days = (value as { days?: unknown } | null | undefined)?.days
  if (typeof days !== 'object' || days === null) return {}
  const history: ModelHistory = {}
  for (const [day, projects] of Object.entries(days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || typeof projects !== 'object' || projects === null) continue
    const row: Record<string, Record<string, DayUsage>> = {}
    for (const [project, models] of Object.entries(projects)) {
      if (typeof models !== 'object' || models === null) continue
      row[project] = Object.fromEntries(
        Object.entries(models).map(([model, u]) => [model, { ...dayUsageOf(u), prompts: 0 }]),
      )
    }
    history[day] = row
  }

  return history
}

/** Two sets of usage by model added (or taken away), without the models left with none. */
function addModelDays(
  a: Readonly<Record<string, DayUsage>>,
  b: Readonly<Record<string, DayUsage>>,
  sign = 1,
): Record<string, DayUsage> {
  const sum: Record<string, DayUsage> = { ...a }
  for (const [model, u] of Object.entries(b)) {
    const next = addDay(sum[model] ?? EMPTY_DAY, u, sign)
    if (isEmptyDay(next)) delete sum[model]
    else sum[model] = next
  }

  return sum
}

function addDay(a: DayUsage, b: DayUsage, sign = 1): DayUsage {
  return {
    input: a.input + sign * b.input,
    cached: a.cached + sign * b.cached,
    output: a.output + sign * b.output,
    costUsd: Math.max(0, a.costUsd + sign * b.costUsd),
    prompts: a.prompts + sign * b.prompts,
  }
}

function isEmptyDay(d: DayUsage): boolean {
  return d.input + d.cached + d.output + d.prompts === 0 && d.costUsd < 1e-9
}

function tokensOf(d: DayUsage): number {
  return d.input + d.cached + d.output
}

/** Drops days older than the ones kept. */
function pruneHistory<T>(history: Record<string, T>, now: number): Record<string, T> {
  const oldest = dayKey(now - HISTORY_DAYS_KEPT * 86_400_000)

  return Object.fromEntries(Object.entries(history).filter(([day]) => day >= oldest))
}

/** Adds what the session's cost estimate rose by since it was last counted. */
async function countCost($: EngineInterface): Promise<void> {
  const cost = await read($, costAtom)
  const pending = await read($, historyPendingAtom)
  if (cost === null || cost === pending.costMark) return
  await update($, historyPendingAtom, p => {
    if (p.costMark === null) return { ...p, costMark: cost }
    if (cost >= p.costMark) return { ...p, costUsd: p.costUsd + cost - p.costMark, costMark: cost }
    // Far lower, the conversation started over without its end reaching here: all of it is new.
    if (cost < p.costMark / 2) return { ...p, costUsd: p.costUsd + cost, costMark: cost }

    // A little lower is a reading that landed late: nothing to add, and the mark stays.
    return p
  })
}

/** Writes one session's usage at a time, so two writes never take the same figures. */
let historyWrites: Promise<void> = Promise.resolve()

/**
 * Adds this session's uncounted usage to today's row for its project, merging with what other
 * sessions wrote: a write that finds the history changed under it reads it again and retries.
 * With `alsoRead`, reads the history even when there is nothing to add.
 */
function syncHistory($: EngineInterface, alsoRead = false): Promise<void> {
  historyWrites = historyWrites
    .then(async () => {
      await quietly(() => writeHistory($, alsoRead))
      await quietly(() => writeModelHistory($, alsoRead))
    })
    .catch(() => undefined)

  return historyWrites
}

/** The same for usage by model, under a key of its own that no older version rewrites. */
async function writeModelHistory($: EngineInterface, alsoRead: boolean): Promise<void> {
  const now = await $.clock.now()
  const taken = (await read($, modelsPendingAtom)).models

  if (Object.keys(taken).length === 0) {
    if (!alsoRead) return
    const history = pruneHistory(modelHistoryOf(await $.store.get(MODELS_KEY)), now)
    await update($, modelHistoryAtom, () => history)

    return
  }

  const project = projectOf(await $.session.root())
  const day = dayKey(now)
  for (let attempt = 0; attempt < 5; attempt++) {
    const held = await $.store.get(MODELS_KEY, { isVersioned: true })
    const history = pruneHistory(modelHistoryOf(held.value), now)
    const row = history[day] ?? {}
    const next: ModelHistory = { ...history, [day]: { ...row, [project]: addModelDays(row[project] ?? {}, taken) } }
    const { isSet } = await $.store.set(MODELS_KEY, { days: next }, { ifVersion: held.version })
    if (isSet) {
      // Usage counted while this write ran stays pending for the next one.
      await update($, modelsPendingAtom, p => ({ ...p, models: addModelDays(p.models, taken, -1) }))
      await update($, modelHistoryAtom, () => next)

      return
    }
  }
}

async function writeHistory($: EngineInterface, alsoRead: boolean): Promise<void> {
  await countCost($)
  const now = await $.clock.now()
  const pending = await read($, historyPendingAtom)
  const taken: DayUsage = {
    input: pending.input,
    cached: pending.cached,
    output: pending.output,
    costUsd: pending.costUsd,
    prompts: pending.prompts,
  }

  if (isEmptyDay(taken)) {
    if (!alsoRead) return
    const history = pruneHistory(historyOf(await $.store.get(HISTORY_KEY)), now)
    await update($, historyAtom, () => history)
    await update($, historyPendingAtom, p => ({ ...p, syncedAt: now }))

    return
  }

  const project = projectOf(await $.session.root())
  const day = dayKey(now)
  for (let attempt = 0; attempt < 5; attempt++) {
    const held = await $.store.get(HISTORY_KEY, { isVersioned: true })
    const history = pruneHistory(historyOf(held.value), now)
    const row = history[day] ?? {}
    const next: History = { ...history, [day]: { ...row, [project]: addDay(row[project] ?? EMPTY_DAY, taken) } }
    const { isSet } = await $.store.set(HISTORY_KEY, { days: next }, { ifVersion: held.version })
    if (isSet) {
      // Usage counted while this write ran stays pending for the next one.
      await update($, historyPendingAtom, p => ({ ...p, ...addDay(p, taken, -1), syncedAt: now }))
      await update($, historyAtom, () => next)

      return
    }
  }
  // Still busy: the figures stay pending and go with the next write.
}

async function setHistoryMetric($: EngineInterface, metric: HistoryMetric): Promise<void> {
  await update($, historyMetricAtom, () => metric)
  await quietly(() => $.store.set('historyMetric', metric))
}

async function setHistorySplit($: EngineInterface, split: HistorySplit): Promise<void> {
  await update($, historySplitAtom, () => split)
  await quietly(() => $.store.set('historySplit', split))
}

/** The `$.store` key of the week whose recap a session has shown, by its Monday. */
const RECAP_KEY = 'recapWeek'

/**
 * Last week's recap in one line, on the first session of a new week: a session claims the week
 * in the store before showing it, so sessions started together show it once.
 */
async function showWeeklyRecap($: EngineInterface): Promise<void> {
  if (!(await read($, displayAtom)).weeklyRecap) return
  const now = await $.clock.now()
  const week = weekKeys(now, 0)[0] ?? ''
  for (let attempt = 0; attempt < 5; attempt++) {
    const held = await $.store.get(RECAP_KEY, { isVersioned: true })
    if (held.value === week) return
    const { isSet } = await $.store.set(RECAP_KEY, week, { ifVersion: held.version })
    if (!isSet) continue
    const recap = recapOf(
      await read($, historyAtom),
      await read($, modelHistoryAtom),
      now,
      await read($, historyMetricAtom),
    )
    if (recap !== null) $.ui.toast(recapLine(recap), { timeoutMs: 15_000 })

    return
  }
}

/** What this session used since its last history write, its cost rise since then included. */
function unsavedOf(pending: HistoryPending, costUsd: number | null): DayUsage {
  const costRise =
    costUsd !== null && pending.costMark !== null && costUsd >= pending.costMark ? costUsd - pending.costMark : 0

  return {
    input: pending.input,
    cached: pending.cached,
    output: pending.output,
    costUsd: pending.costUsd + costRise,
    prompts: pending.prompts,
  }
}

/** Each budget as it stands now, this session's unsaved usage included. */
async function budgetsNow($: EngineInterface): Promise<{ statuses: BudgetStatus[]; project: string | null }> {
  const settings = await read($, budgetsAtom)
  const root = await orNull(() => $.session.root())
  const project = root !== null && root !== '' ? projectOf(root) : null
  const usage = unsavedOf(await read($, historyPendingAtom), await read($, costAtom))
  const statuses = budgetStatuses(settings, await read($, historyAtom), { project, usage }, project, await $.clock.now())

  return { statuses, project }
}

/** "You've used 84% of today's $10 budget ($8.40)", or that it's reached or over. */
function budgetAlertText(s: BudgetStatus, project: string | null): string {
  const name = budgetName(s, project !== null ? projectName(project) : null)
  const used = amountText(s.used, s.measure)
  if (s.percent < 100) return `You've used ${s.percent}% of ${name} (${used})`

  return s.used > s.limit ? `You're over ${name} (${used})` : `You've reached ${name} (${used})`
}

/**
 * Alerts once at 80% and once at 100% of each budget per day or week, whichever session gets
 * there first: the alerts raised are kept in the store, and a session claims one before raising it.
 */
async function checkBudgets($: EngineInterface): Promise<void> {
  const { statuses, project } = await budgetsNow($)
  const due = statuses.flatMap(s => levelsReached(s).map(level => ({ s, level, key: budgetAlertKey(s, level) })))
  if (due.length === 0) return
  const now = await $.clock.now()
  for (let attempt = 0; attempt < 5; attempt++) {
    const held = await $.store.get(BUDGET_ALERTS_KEY, { isVersioned: true })
    const raised = currentAlertKeys(held.value, now)
    const fresh = due.filter(d => !raised.includes(d.key))
    if (fresh.length === 0) return
    const { isSet } = await $.store.set(BUDGET_ALERTS_KEY, [...raised, ...fresh.map(d => d.key)], {
      ifVersion: held.version,
    })
    if (!isSet) continue
    // A budget that passed both levels at once says the higher alone.
    for (const d of fresh) {
      if (fresh.some(other => other.s === d.s && other.level > d.level)) continue
      await raiseAlert($, budgetAlertText(d.s, project), d.level >= 100 ? 'error' : 'warning')
    }

    return
  }
}

// ---------------------------------------------------------------------------
// Reminders: when a plan limit you pushed hard resets, and before the prompt cache expires.
// In the app they're booked as notifications ahead of time, which the app raises on time; a
// timer in the session shows them here too, and stands in where they can't be booked.

const NOTIFY_TITLE = 'Claude usage'
const MINUTE_MS = 60_000
/** Below this many tokens in the context, the cache isn't worth a reminder. */
const CACHE_REMIND_MIN_TOKENS = 20_000
/** Each session's cache is its own: so is its reminder's key, so one session's doesn't replace another's. */
const CACHE_NOTICE_KEY = 'cache-expiry'
/** The furthest ahead an app takes a booked notification: 7 days, less a margin. */
const BOOK_AHEAD_MS = 7 * 24 * 60 * MINUTE_MS - MINUTE_MS
/** The `$.store` key of the limit resets already reminded about, by any session. */
const RESETS_REMINDED_KEY = 'resetsReminded'

type ClockTimer = ReturnType<EngineInterface['clock']['after']>
/** Each limit's reminder as booked: what for, whether the app holds a notification, and the timer. */
const limitReminders = new Map<string, { booked: string; isBooked: boolean; timer: ClockTimer }>()
/** The cache reminder as booked, for which expiry and how. */
let cacheReminder: { booked: string; isBooked: boolean; timer: ClockTimer; key: string } | null = null

/**
 * Whether notifications can be booked ahead: an app draws the session. A terminal raises a
 * booked notification at once, so there the session's timer sends it when it's due.
 */
async function canBook($: EngineInterface): Promise<boolean> {
  const surfaces = await $.session.surfaces()

  return surfaces.length > 0 && !surfaces.includes('terminal')
}

type Sent = { isSent: true; via: string } | { isSent: false; reason: string }

/**
 * Sends a notification now: through Claude Code's own channel, and where that can't show it
 * (the Claude desktop app takes none from a mod; a terminal bell shows no text) through the
 * system's own notifier. A channel turned off in Claude Code's settings, or held back by a hook,
 * stays so.
 */
async function notifyNow($: EngineInterface, text: string): Promise<Sent> {
  let sent: UiNotifyResult | null = null
  try {
    sent = await $.ui.notify(text, { title: NOTIFY_TITLE })
  } catch {
    sent = null
  }
  if (sent?.isSent === true && sent.channel !== 'terminal_bell') {
    return { isSent: true, via: sent.channel === 'client' ? 'the Claude app' : 'the terminal' }
  }
  if (sent?.isSent === false && (sent.reason === 'disabled' || sent.reason === 'refused')) {
    return { isSent: false, reason: sent.reason }
  }
  const system = await systemNotify($, text)
  if (system.isSent || sent?.isSent !== true) return system

  return { isSent: true, via: 'the terminal bell' }
}

/** Raises a notification with the system's own notifier: macOS, Windows (and WSL) or Linux. */
async function systemNotify($: EngineInterface, text: string): Promise<Sent> {
  const info = await orNull(() => $.session.info())
  // On a hosted server it would show on a machine that isn't yours.
  if (info?.isHosted === true) return { isSent: false, reason: 'hosted' }
  const platform: Platform = info?.platform ?? 'unknown'
  const command = systemNotifyCommand(platform, NOTIFY_TITLE, text)
  if (command === null) return { isSent: false, reason: 'none' }
  try {
    const result = await $.process.run(command.argv, { timeoutMs: 15_000 })
    if (result.exitCode === 0) return { isSent: true, via: command.system }

    return { isSent: false, reason: firstLine(result.stderr) || `the notifier stopped with code ${result.exitCode}` }
  } catch {
    return { isSent: false, reason: 'missing' }
  }
}

/** Books a notification with the app for `at`: whether an app took it to raise then. */
async function bookNotify(
  $: EngineInterface,
  text: string,
  options: { key: string; at: number; untilBack?: boolean },
): Promise<boolean> {
  try {
    const sent = await $.ui.notify(text, { title: NOTIFY_TITLE, ...options })

    return sent.isSent && sent.channel === 'client'
  } catch {
    return false
  }
}

/** A reminder in the session: a pop-up, the alert sound, a line in the recent alerts, and a notification when asked. */
async function remind($: EngineInterface, text: string, notify: boolean): Promise<void> {
  const settings = await read($, alertSettingsAtom)
  const at = await $.clock.now()
  $.ui.toast(`${alertMark('reminder')} ${text}`, { timeoutMs: 10_000 })
  if (settings.sound) void $.audio.play({ asset: ALERT_SOUND }).catch(() => undefined)
  if (notify) void notifyNow($, text).catch(() => undefined)
  await update($, alertStateAtom, s => ({
    ...s,
    recent: [{ text, tone: 'reminder' as const, at }, ...s.recent].slice(0, ALERTS_KEPT),
    raised: (s.raised ?? s.recent.length) + 1,
  }))
}

/** The highest share a limit reached in the window that ends at `resetsAt`. */
function peakOf(limit: Limit, track: LimitTrack | undefined, resetsAt: number): number {
  const samples = track !== undefined && track.resetsAt === resetsAt ? track.samples.map(s => s.percent) : []

  return Math.max(limit.percentUsed, ...samples)
}

/**
 * Books a reminder for each plan limit that passed the set level, at the time it resets:
 * a notification the app holds, and a timer here. A later reading moves or drops it.
 */
async function armLimitReminders($: EngineInterface): Promise<void> {
  const settings = await read($, alertSettingsAtom)
  const limits = await read($, limitsAtom)
  const tracks = await read($, limitTracksAtom)
  const now = await $.clock.now()
  const canNotify = settings.remindNotify && (await canBook($))
  const kinds = new Set(limits.map(l => l.kind))

  for (const [kind, was] of limitReminders) {
    if (kinds.has(kind)) continue
    was.timer.cancel()
    if (was.isBooked) await $.ui.cancelNotify(`limit-reset-${kind}`).catch(() => undefined)
    limitReminders.delete(kind)
  }

  for (const l of limits) {
    const key = `limit-reset-${l.kind}`
    const resetsAt = l.resetsAt !== null ? Date.parse(l.resetsAt) : Number.NaN
    const peak = Number.isFinite(resetsAt) ? peakOf(l, tracks[l.kind], resetsAt) : 0
    const isWanted =
      settings.limitReset !== null && Number.isFinite(resetsAt) && resetsAt > now && peak >= settings.limitReset
    const tryBook = isWanted && canNotify && resetsAt - now <= BOOK_AHEAD_MS
    const booked = `${resetsAt}|${peak}|${tryBook}`
    const was = limitReminders.get(l.kind)
    if (isWanted && was?.booked === booked) continue
    was?.timer.cancel()
    if (was?.isBooked) await $.ui.cancelNotify(key).catch(() => undefined)
    limitReminders.delete(l.kind)
    if (!isWanted) continue

    const text = `Your ${limitLabel(l.kind).toLowerCase()} limit has reset. It had reached ${peak}%.`
    // Sent again under its key, a booked notification replaces the one before: one per reset, however many
    // sessions book it. Where no app takes it, the timer sends it when it's due.
    const isBooked = tryBook && (await bookNotify($, text, { key, at: resetsAt }))
    // "As notifications" is read when it's due: turned off since, the reminder only pops up.
    const timer = $.clock.after(resetsAt - now, () => {
      void quietly(async () =>
        limitHasReset($, l.kind, resetsAt, text, !isBooked && (await read($, alertSettingsAtom)).remindNotify),
      )
    })
    limitReminders.set(l.kind, { booked, isBooked, timer })
  }
}

/** A limit's reset is due: the first session to claim it says so, once. */
async function limitHasReset(
  $: EngineInterface,
  kind: string,
  resetsAt: number,
  text: string,
  notify: boolean,
): Promise<void> {
  limitReminders.delete(kind)
  const claim = `${kind}|${resetsAt}`
  const now = await $.clock.now()
  for (let attempt = 0; attempt < 5; attempt++) {
    const held = await $.store.get(RESETS_REMINDED_KEY, { isVersioned: true })
    const list = Array.isArray(held.value) ? held.value.filter((k): k is string => typeof k === 'string') : []
    if (list.includes(claim)) return
    // Resets more than 8 days old can't come round again.
    const kept = list.filter(k => Number(k.split('|')[1]) > now - 8 * 24 * 60 * MINUTE_MS)
    const { isSet } = await $.store.set(RESETS_REMINDED_KEY, [...kept, claim], { ifVersion: held.version })
    if (isSet) {
      await remind($, text, notify)

      return
    }
  }
}

/** Takes back the cache reminder, booked notification and timer. */
async function cancelCacheReminder($: EngineInterface): Promise<void> {
  const was = cacheReminder
  cacheReminder = null
  if (was === null) return
  was.timer.cancel()
  if (was.isBooked) await $.ui.cancelNotify(was.key).catch(() => undefined)
}

/**
 * Books the reminder before the prompt cache expires: a minute ahead of a 5-minute cache, five
 * ahead of a 1-hour one. Only while nothing runs and the context is big enough to matter; each
 * request moves the expiry, so each moves the reminder.
 */
async function armCacheReminder($: EngineInterface): Promise<void> {
  const settings = await read($, alertSettingsAtom)
  const cache = await read($, cacheAtom)
  const tokens = (await read($, fillAtom))?.tokens ?? 0
  const isRunning = (await read($, currentAtom)) !== null
  const now = await $.clock.now()
  const expiresAt = cache?.isWarm ? (cache.expiresAt ?? null) : null
  const lead = cache?.ttl === '1h' ? 5 * MINUTE_MS : MINUTE_MS
  const dueAt = expiresAt !== null ? expiresAt - lead : Number.NaN
  const mode = settings.cacheReminder
  const isWanted = mode !== 'off' && !isRunning && tokens >= CACHE_REMIND_MIN_TOKENS && dueAt > now
  if (!isWanted) {
    await cancelCacheReminder($)

    return
  }
  const tryBook = settings.remindNotify && (await canBook($))
  const booked = `${expiresAt}|${mode}|${tryBook}|${compact(tokens)}`
  if (cacheReminder?.booked === booked) return
  await cancelCacheReminder($)

  const text = `The prompt cache expires in ${lead === MINUTE_MS ? '1 minute' : '5 minutes'}. Reply before then to keep ${compact(tokens)} tokens cached.`
  const session = await orNull(() => $.session.id())
  const key = session !== null && session !== '' ? `${CACHE_NOTICE_KEY}-${session}` : CACHE_NOTICE_KEY
  // "When I've left": an app that takes it drops it if you're back in the session before it's due.
  const isBooked =
    tryBook && (await bookNotify($, text, { key, at: dueAt, untilBack: mode === 'away' }))
  const timer = $.clock.after(dueAt - now, () => {
    void quietly(() => cacheIsDue($, booked, text))
  })
  cacheReminder = { booked, isBooked, timer, key }
}

/** The cache reminder is due: said here when it's set to Always, sent where no notification was booked. */
async function cacheIsDue($: EngineInterface, booked: string, text: string): Promise<void> {
  if (cacheReminder?.booked !== booked) return
  const { isBooked } = cacheReminder
  cacheReminder = null
  const settings = await read($, alertSettingsAtom)
  const notify = !isBooked && settings.remindNotify
  // "When I've left" with no app to hold it: the notification alone, no pop-up in the session.
  if (settings.cacheReminder === 'always') {
    await remind($, text, notify)
  } else if (notify) {
    const sent = await notifyNow($, text)
    // Nothing could send it: a pop-up, so it isn't lost. Notifications turned off stay off.
    if (!sent.isSent && sent.reason !== 'disabled' && sent.reason !== 'refused') await remind($, text, false)
  } else if (!isBooked) {
    // "As notifications" is off: reminders are pop-ups in the session, this one too.
    await remind($, text, false)
  }
}

/** Sends a notification now, to check this computer shows them. */
async function testNotification($: EngineInterface): Promise<void> {
  const sent = await notifyNow($, 'Test notification: usage reminders reach you like this')
  const platform: Platform = (await orNull(() => $.session.info()))?.platform ?? 'unknown'
  $.ui.toast(
    sent.isSent
      ? `Sent a test notification through ${sent.via}`
      : `Couldn't send a notification: ${notSentReason(sent.reason, platform)}`,
  )
}

/** Saves a change to the budgets, for this and every later session, and checks them at once. */
async function saveBudgets($: EngineInterface, change: (b: BudgetSettings) => BudgetSettings): Promise<void> {
  const saved = await storeSetting($, 'budgets', budgetsOf, change)
  const settings = saved ?? change(await read($, budgetsAtom))
  await update($, budgetsAtom, () => settings)
  await quietly(() => checkBudgets($))
}

export const register: Register = on => {
  /** The main-loop reply that is handling task notices, and whose. */
  let handling: { turnId: string; ids: string[] } | null = null
  on('session.start', async ($, e, next) => {
    const result = await next(e)

    await quietly(() =>
      $.command.register({
        name: 'usage-pane',
        description: 'Open the usage pane: context, prompt tokens, plan limits, auto-compact',
      }),
    )
    await quietly(() =>
      $.command.register({
        name: 'usage-report',
        description: "Save a report of this session's prompts, agents, context and cost to a Markdown file",
      }),
    )
    await quietly(() =>
      $.command.register({
        name: 'usage-export',
        description: 'Save your usage history (60 days, by project and model) to a CSV file for a spreadsheet',
      }),
    )
    // Opened as the session starts; after a reload, only if it wasn't closed.
    void (async () => {
      if (!(await read($, paneClosedAtom))) await openPane($)
    })().catch(() => undefined)

    await quietly(() => carryOver($))
    await quietly(async () => {
      const saved = alertSettingsOf(await $.store.get('alerts'))
      await update($, alertSettingsAtom, () => saved)
    })
    await quietly(async () => {
      const saved = displaySettingsOf(await $.store.get('display'))
      await update($, displayAtom, () => saved)
    })
    await quietly(async () => {
      const saved = budgetsOf(await $.store.get('budgets'))
      await update($, budgetsAtom, () => saved)
    })
    await quietly(() => refreshAll($))
    await quietly(() => seedSessionTools($))
    // A reload starts its timers over: book again what the module held.
    await quietly(() => armCacheReminder($))
    await quietly(async () => {
      // Count cost from here: a resumed session's earlier cost is already in the history.
      const cost = await read($, costAtom)
      await update($, historyPendingAtom, p => (p.costMark === null ? { ...p, costMark: cost } : p))
      const metric = await $.store.get('historyMetric')
      if (metric === 'tokens' || metric === 'cost') await update($, historyMetricAtom, () => metric)
      const split = await $.store.get('historySplit')
      if (split === 'project' || split === 'model') await update($, historySplitAtom, () => split)
    })
    // The history read first, so a new week's recap has last week in it.
    void syncHistory($, true).then(() => quietly(() => showWeeklyRecap($)))
    await quietly(() => refreshControls($))

    // Agents seen first here ran before this version counted them: the history has their cost.
    await quietly(async () => {
      const list = await $.agent.list()
      await update($, modelsPendingAtom, p => {
        const unseen = list.filter(info => p.agentCosts[info.id] === undefined)
        if (unseen.length === 0) return p

        return {
          ...p,
          agentCosts: { ...p.agentCosts, ...Object.fromEntries(unseen.map(info => [info.id, info.cost?.usd ?? 0])) },
        }
      })
    })
    await quietly(() => refreshAgents($))

    $.clock.every(TICK_MS, () => {
      void (async () => {
        const now = await $.clock.now()
        await update($, tickAtom, () => now)
        // The pane can be drawn after it was opened (a surface attaches, the terminal widens),
        // or hidden: whether it's on screen decides what's kept fresh for it.
        await quietly(async () => {
          const pane = (await $.ui.panes()).find(p => p.id === PANE)
          const isOpen = pane?.isPlaced === true && pane.isShown
          if (isOpen !== (await read($, paneOpenAtom))) await update($, paneOpenAtom, () => isOpen)
        })
        const agents = await read($, agentsAtom)
        if (agents.some(a => !isFinished(a))) await refreshAgents($)
        const background = await read($, backgroundAtom)
        if (background.tasks.some(isTaskRunning) || background.wakeups.length > 0) {
          await tidyBackground($, now)
        }
        for (const task of background.tasks.filter(t => isTaskRunning(t) && t.outputPath !== null)) {
          await quietly(() => refreshOutput($, task))
        }
        await quietly(() => refreshContentsIfShown($, CONTENTS_STALE_MS))
        // Usage between prompts (background agents), and what other sessions added.
        if (now - (await read($, historyPendingAtom)).syncedAt >= HISTORY_SYNC_MS) {
          // Budgets count every session's usage: read what the others wrote while any is set.
          const hasBudget = isAnyBudgetSet(await read($, budgetsAtom))
          await syncHistory($, hasBudget || (await read($, paneOpenAtom)))
          if (hasBudget) await quietly(() => checkBudgets($))
        }
      })().catch(() => undefined)
    })

    return result
  })

  on('command.run', { command: 'usage-pane' }, async $ => {
    await openPane($)

    return { text: 'Usage pane opened.' }
  })

  on('command.run', { command: 'usage-report' }, async $ => {
    try {
      const path = await saveReport($)

      return { text: `Saved the usage report to ${shortPath(path, [])}` }
    } catch (error) {
      return { text: `Couldn't save the usage report: ${String(error)}` }
    }
  })

  on('command.run', { command: 'usage-export' }, async $ => ({ text: await exportMessage($) }))

  // -------------------------------------------------------------------------
  // Other ways in: a chip beside the message box, and a right-click menu row.

  on('ui.message', async ($, e, next) => {
    const data = e.data as { toggle?: boolean } | null
    if (e.element === 'usage-chip' && data !== null && data.toggle === true) {
      await togglePane($)
    }

    return next(e)
  })

  on('ui.close', async ($, e, next) => {
    const result = await next(e)
    if (e.id === PANE) {
      await update($, paneOpenAtom, () => false)
      // Closed on purpose, not by the engine unloading: a reload doesn't bring it back.
      const origin = e.origin as PaneCloseInput['origin'] | undefined
      if (origin?.kind !== 'unload') await update($, paneClosedAtom, () => true)
    }

    return result
  })

  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    if (e.props.maxColumns < 14 || (e.surface !== 'desktop' && e.surface !== 'terminal')) {
      return next(e)
    }
    const display = await read($, displayAtom)
    if (!display.chip) return next(e)

    const fill = await read($, fillAtom)
    const isOpen = await read($, paneOpenAtom)
    const running = runningCount(await read($, agentsAtom), await read($, backgroundAtom))
    const { Client } = $.ui.resolve(e)

    return (
      <Client
        key="usage-chip"
        module="./chip.tsx"
        props={{ percent: fill?.percent ?? null, color: contextColor(fill, display.contextWarn), isOpen, running }}
      />
    )
  })

  // The terminal's status line: the context and the 5-hour limit, for people who never open the
  // pane. Added to the output of a status line command where there is one, else a row of its own.
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.maxRows < 1) return next(e)
    const display = await read($, displayAtom)
    if (!display.statusLine) return next(e)
    // Read so the countdown to the 5-hour reset keeps time.
    await read($, tickAtom)
    const input: StatusInput = {
      fill: await read($, fillAtom),
      limits: await read($, limitsAtom),
      contextWarn: display.contextWarn,
      limitWarn: display.limitWarn,
      now: await $.clock.now(),
    }
    const { text, columns, maxRows } = e.props
    if (text !== null) {
      const added = withCommandOutput(text, input, columns, maxRows)

      return next(added !== null ? { ...e, props: { ...e.props, text: added } } : e)
    }
    const parts = ownLine(input, columns)
    if (parts === null) return next(e)
    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box key="usage-status" flexDirection="column">
        <Text key="usage-status-line" wrap="truncate-end">
          {parts.flatMap((p, i) => [
            ...(i > 0 ? [<Text key={`sep-${i}`} dimColor>{' · '}</Text>] : []),
            <Text key={`part-${i}`} color={p.tone} dimColor={p.tone === undefined}>
              {p.label !== '' ? <Text dimColor>{p.label}</Text> : null}
              {p.figure}
            </Text>,
          ])}
        </Text>
        {await next(e)}
      </Box>
    )
  })

  on('ui.render', { component: 'ContextMenu' }, async ($, e) => {
    const { Button, Text } = $.ui.resolve(e)
    const fill = await read($, fillAtom)
    const limits = await read($, limitsAtom)
    const isOpen = await read($, paneOpenAtom)
    const summary = [
      fill?.percent != null ? `Context ${fill.percent}%` : null,
      ...limits.map(l => `${limitLabel(l.kind)} ${l.percentUsed}%`),
    ]
      .filter(part => part !== null)
      .join(' · ')

    return (
      <Button key="usage-pane" onPress={() => togglePane($)}>
        {isOpen ? 'Close Usage pane' : 'Open Usage pane'}
        {summary !== '' ? <Text dimColor>{summary}</Text> : null}
      </Button>
    )
  })

  on('session.measure', async ($, e, next) => {
    await update($, fillAtom, previous => ({
      tokens: e.context.tokens ?? null,
      window: e.context.window,
      percent: e.context.percent ?? null,
      compactAt: previous?.compactAt ?? null,
      categories: previous?.categories ?? [],
    }))
    if (e.rateLimits.length > 0) await setLimits($, limitsOf(e))
    if (e.cost) {
      await update($, costAtom, () => e.cost?.usd ?? null)
      await update($, costGuessedAtom, () => e.cost?.hasUnknownPrice === true)
    }
    await update($, cacheAtom, () => cacheOf(e))
    await quietly(() => armCacheReminder($))

    const fill = await read($, fillAtom)
    if (fill !== null) await quietly(() => checkContext($, fill))
    if (e.rateLimits.length > 0) {
      await quietly(() => checkLimits($, limitsOf(e)))
      await quietly(() => checkForecast($, limitsOf(e)))
    }

    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) {
      void quietly(() => refreshAgents($))

      return next(e)
    }

    // Settings another session saved since: its budgets and alert levels apply to this prompt.
    await quietly(() => loadSettings($))
    let contextStart: number | null = null
    await quietly(async () => {
      const usage = await $.session.usage()
      contextStart = usage.context.tokens ?? null
      // The live figure: what agents added since the last measurement isn't this prompt's.
      if (usage.cost) await update($, costAtom, () => usage.cost?.usd ?? null)
      // After a /clear or a resume, the cost counts on from here, before this prompt adds to it.
      const cost = usage.cost?.usd ?? null
      await update($, historyPendingAtom, p => (p.costMark === null && cost !== null ? { ...p, costMark: cost } : p))
    })
    const costStart = await read($, costAtom)
    await quietly(() => refreshAgents($))
    const agentsNow = await read($, agentsAtom)
    const agentCostStart = agentCostOf(agentsNow)
    const agentsAtStart = Object.fromEntries(
      agentsNow.filter(a => !isFinished(a) && a.earlier === undefined).map(a => [a.id, a.costUsd ?? 0]),
    )
    const notices = noticesIn(e.text)
    const text = notices.length > 0 ? (notices.length === 1 ? 'Task notice' : `${notices.length} task notices`) : snippet(e.text)
    const prompt: PromptUsage = {
      ...emptyPrompt(e.turnId, await $.clock.now(), contextStart, costStart, text),
      agentCostStart,
      agentsAtStart,
    }
    await update($, currentAtom, () => prompt)
    // A prompt reads the cache: no reminder while it runs.
    await quietly(() => cancelCacheReminder($))

    handling = notices.length > 0 ? { turnId: e.turnId, ids: [...new Set(notices.map(n => n.id))] } : null
    for (const notice of notices) {
      if (notice.ended !== null) await quietly(() => endTask($, notice.id, notice.ended ?? 'completed'))
    }

    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    const response = yield* next(e)

    if (response.usage) {
      const u = response.usage
      await update($, historyPendingAtom, p => ({
        ...p,
        input: p.input + u.input_tokens + u.cache_creation_input_tokens,
        cached: p.cached + u.cache_read_input_tokens,
        output: p.output + u.output_tokens,
      }))
      const used: DayUsage = {
        input: u.input_tokens + u.cache_creation_input_tokens,
        cached: u.cache_read_input_tokens,
        output: u.output_tokens,
        costUsd: 0,
        prompts: 0,
      }
      await update($, modelsPendingAtom, p => ({ ...p, models: addModelDays(p.models, { [u.model]: used }) }))
    }

    if (e.agentId === undefined && response.usage) {
      const usage = response.usage
      await update($, currentAtom, p =>
        p !== null && p.turnId === e.turnId
          ? addUsage({ ...p, requests: (p.requests ?? 0) + 1 }, usage)
          : p,
      )
    } else if (e.agentId !== undefined && response.usage) {
      const agentId = e.agentId
      const usage = response.usage
      await quietly(() => addWorkflowTokens($, agentId, usage))
    }

    return response
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    await quietly(() => refreshAgents($))
    if (e.agentId !== undefined) return result

    const now = await $.clock.now()
    let contextEnd: number | null = null
    await quietly(async () => {
      const fill = await refreshAll($)
      contextEnd = fill.tokens
      await checkContext($, fill)
      await checkLimits($, await read($, limitsAtom))
      await checkForecast($, await read($, limitsAtom))
    })
    await quietly(() => refreshContentsIfShown($))

    const running = await read($, currentAtom)
    let finished: PromptUsage | null =
      running !== null && running.turnId === e.turnId ? running : null
    if (finished === null && e.usage) {
      // Loaded mid-prompt: only the turn's own sum is known, not how many requests made it.
      finished = { ...addUsage(emptyPrompt(e.turnId, now - e.durationMs, null), e.usage), requests: null }
    }

    if (finished !== null) {
      const costEnd = await read($, costAtom)
      const agentsEnd = await read($, agentsAtom)
      const rise = finished.costStart !== null && costEnd !== null ? Math.max(0, costEnd - finished.costStart) : null
      // Agents an earlier prompt started went on spending while this one ran: that isn't this prompt's.
      // Its own subagents are.
      const costUsd = rise !== null ? Math.max(0, rise - earlierAgentsRise(finished.agentsAtStart, agentsEnd)) : null
      const done: PromptUsage = {
        ...finished,
        endedAt: now,
        contextEnd,
        isAborted: e.isAborted,
        costUsd,
      }
      // The session's figures stay with the conversation: a resume or a fork brings them back,
      // and /clear starts them over.
      await update($, lastAtom, () => done, { lasts: 'transcript' })
      // Its part of the cost by model: what it added, less what agents added meanwhile.
      const mainCost = mainCostOf(rise, finished.agentCostStart, agentCostOf(agentsEnd))
      await update($, mainModelsAtom, m => addPrompt(m, done, mainCost, costEnd), { lasts: 'transcript' })
      if (mainCost !== null && mainCost > 0) {
        const shares = costDays(splitCost(promptModels(done), mainCost))
        await update($, modelsPendingAtom, p => ({ ...p, models: addModelDays(p.models, shares) }))
      }
      await quietly(() => checkPromptCost($, done))
      if (handling !== null && handling.turnId === done.turnId) {
        const share = 1 / handling.ids.length
        for (const id of handling.ids) {
          await patchTask($, id, t => ({
            ...t,
            handled: {
              replies: t.handled.replies + 1,
              input: t.handled.input + Math.round(inputOf(done) * share),
              output: t.handled.output + Math.round(done.output * share),
              costUsd: t.handled.costUsd + (done.costUsd ?? 0) * share,
            },
          }))
        }
        handling = null
      }
      await update($, totalsAtom, t => ({
        prompts: t.prompts + 1,
        input: t.input + done.input + done.cacheWrite,
        cached: t.cached + done.cached,
        output: t.output + done.output,
      }), { lasts: 'transcript' })

      // A line under the reply in the transcript, for prompts that reached the model.
      if ((done.requests ?? 0) > 0 || inputOf(done) > 0) {
        const id = rowIdOf(done.turnId)
        const window = (await read($, fillAtom))?.window ?? null
        await update($, rowsAtom, rows =>
          [...rows.filter(r => r.id !== id), { id, prompt: done, window }].slice(-MAX_ROWS),
        )
        await quietly(() => $.ui.place({ id }))
        await update($, historyPendingAtom, p => ({ ...p, prompts: p.prompts + 1 }))
      }
    }
    // The next prompt may have started already: only this one's figures are cleared.
    await update($, currentAtom, p => (p !== null && p.turnId === e.turnId ? null : p))
    await quietly(() => armCacheReminder($))
    await syncHistory($)
    await quietly(() => checkBudgets($))

    return result
  })

  // When the end-of-reply event reaches this mod, its list of in-flight work is the
  // engine's own: it corrects anything the tool calls and notices missed.
  on('classic.Stop', async ($, e, next) => {
    const result = await next(e)
    await quietly(async () => {
      const now = await $.clock.now()
      // A list the event leaves out says nothing: what's tracked stays as it is.
      const hasTasks = Array.isArray(e.background_tasks)
      const hasCrons = Array.isArray(e.session_crons)
      if (!hasTasks && !hasCrons) return
      const inFlight = (e.background_tasks ?? []).filter(t => t.type !== 'subagent')
      const ids = new Set(inFlight.map(t => t.id))
      await update($, backgroundAtom, b => {
        const known = new Set(b.tasks.map(t => t.id))
        const added: BgTask[] = inFlight
          .filter(t => !known.has(t.id))
          .map(t => taskOf({
            id: t.id,
            type: t.type,
            status: 'running',
            description: t.description,
            command: t.command ?? null,
            name: t.name ?? null,
            startedAt: null,
            endedAt: null,
            expiresAt: null,
          }))
        const tasks = hasTasks
          ? b.tasks.map(t => (isTaskRunning(t) && !ids.has(t.id) ? { ...t, status: 'completed', endedAt: now } : t))
          : b.tasks
        const claimed = new Set<string>()
        const crons = e.session_crons ?? []
        const wakeups: Wakeup[] = crons.map(c => {
          const free = (w: Wakeup) => !claimed.has(w.id)
          const old =
            b.wakeups.find(w => free(w) && w.id === c.id) ??
            b.wakeups.find(w => free(w) && w.prompt === c.prompt) ??
            // A ScheduleWakeup (/loop) is listed under an id and prompt of the engine's own:
            // the one-shot entry no other wake-up claims is it.
            (c.recurring || crons.some(o => o.id !== c.id && !o.recurring && !b.wakeups.some(w => w.id === o.id))
              ? undefined
              : b.wakeups.find(w => free(w) && w.id === LOOP_WAKEUP))
          if (old !== undefined) claimed.add(old.id)

          return {
            // The loop's own id stays, so stopping or replacing it finds it.
            id: old?.id === LOOP_WAKEUP ? LOOP_WAKEUP : c.id,
            schedule: old?.schedule ?? c.schedule,
            recurring: c.recurring,
            prompt: old?.prompt ?? c.prompt,
            at: old?.at ?? null,
          }
        })

        return { tasks: [...added, ...tasks].slice(0, TASKS_KEPT), wakeups: hasCrons ? wakeups : b.wakeups }
      })
    })

    return result
  })

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const result = await next(e)
    const out = recordOf<'Bash'>(result)
    const id = out?.backgroundTaskId
    if (id !== undefined) {
      await quietly(async () =>
        trackTask($, {
          id,
          type: 'shell',
          status: 'running',
          description: e.description ?? '',
          command: e.command,
          name: null,
          startedAt: await $.clock.now(),
          endedAt: null,
          expiresAt: null,
          outputPath: out?.backgroundOutputPath ?? null,
        }),
      )
    }

    return result
  })

  on('tool.call', { tool: 'Monitor' }, async ($, e, next) => {
    const result = await next(e)
    const out = recordOf<'Monitor'>(result)
    if (out?.taskId) {
      await quietly(async () => {
        const now = await $.clock.now()
        await trackTask($, {
          id: out.taskId,
          type: 'monitor',
          status: 'running',
          description: e.description,
          command: e.command ?? e.ws?.url ?? null,
          name: null,
          startedAt: now,
          endedAt: null,
          expiresAt: out.persistent ? null : now + out.timeoutMs,
        })
      })
    }

    return result
  })

  on('tool.call', { tool: 'Workflow' }, async ($, e, next) => {
    const result = await next(e)
    const out = recordOf<'Workflow'>(result)
    if (out?.taskId) {
      await quietly(async () =>
        trackTask($, {
          id: out.taskId,
          type: out.taskType === 'remote_agent' ? 'remote_agent' : 'workflow',
          status: 'running',
          description: e.description ?? e.title ?? out.summary ?? '',
          command: null,
          name: out.workflowName ?? e.name ?? null,
          startedAt: await $.clock.now(),
          endedAt: null,
          expiresAt: null,
        }),
      )
    }

    return result
  })

  on('tool.call', { tool: 'TaskStop' }, async ($, e, next) => {
    const result = await next(e)
    const out = recordOf<'TaskStop'>(result)
    const id = out?.task_id ?? e.task_id ?? e.shell_id
    if (out !== undefined && id !== undefined) {
      await quietly(() => endTask($, id, 'killed'))
    }

    return result
  })

  on('tool.call', { tool: 'CronCreate' }, async ($, e, next) => {
    const result = await next(e)
    const out = recordOf<'CronCreate'>(result)
    if (out !== undefined) {
      await quietly(() =>
        trackWakeup($, {
          id: out.id,
          schedule: out.humanSchedule,
          recurring: out.recurring,
          prompt: e.prompt,
          at: out.nextFireAt !== undefined ? msOf(out.nextFireAt) : null,
        }),
      )
    }

    return result
  })

  on('tool.call', { tool: 'CronDelete' }, async ($, e, next) => {
    const result = await next(e)
    const out = recordOf<'CronDelete'>(result)
    if (out !== undefined) {
      await quietly(() =>
        dropWakeups($, w => w.id === out.id || (out.endedLoopWakeup === true && w.id === LOOP_WAKEUP)),
      )
    }

    return result
  })

  on('tool.call', { tool: 'ScheduleWakeup' }, async ($, e, next) => {
    const result = await next(e)
    const out = recordOf<'ScheduleWakeup'>(result)
    if (out !== undefined) {
      await quietly(() =>
        e.stop === true || out.stopped === true
          ? dropWakeups($, w => w.id === LOOP_WAKEUP)
          : trackWakeup($, {
              id: LOOP_WAKEUP,
              schedule: 'once',
              recurring: false,
              prompt: e.reason ?? e.prompt ?? '',
              at: msOf(out.scheduledFor),
            }),
      )
    }

    return result
  })

  // A task's "finished" notice ends it; a fired wake-up is dropped.
  on('prompt.submit', async ($, e, next) => {
    if (e.origin.kind === 'task-notification') {
      for (const notice of noticesIn(e.text)) {
        await quietly(() =>
          patchTask($, notice.id, t => ({ ...t, notices: t.notices + 1, noticeChars: t.noticeChars + notice.chars })),
        )
        if (notice.ended !== null) {
          const ended = notice.ended
          await quietly(() => endTask($, notice.id, ended))
        }
      }
    } else if (e.origin.kind === 'scheduled-trigger') {
      await quietly(async () => {
        const now = await $.clock.now()
        await dropWakeups($, w => w.id === LOOP_WAKEUP || (!w.recurring && w.at !== null && w.at <= now + 60_000))
      })
    }

    return bigPromptAtSubmit($, e, next)
  })

  // Every call, counted as it finishes for the whole-session view: compaction later clears
  // it from what the engine lets mods read.
  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    // A mod's own call (this one's "Ask first" question, or another mod's) isn't in the conversation.
    if (next.origin.plugin === 'engine') await quietly(() => countToolCall($, e, result))

    return result
  })

  // A big prompt: a row above the terminal's prompt box while it's drafted, for what can be
  // measured there (typed text, short pastes, @ files). A long paste shows only as a placeholder,
  // and the desktop app's box is its own, so those are measured as the prompt is sent.
  on('prompt.edit', async ($, e, next) => {
    const result = await next(e)
    await quietly(async () => {
      if ((await read($, alertSettingsAtom)).bigPrompt === 'off') return
      void measureDraft($, result.text).catch(() => undefined)
    })

    return result
  })

  on('prompt.change', async ($, e, next) => {
    const result = await next(e)
    if (e.text === '') mentionSizes.clear()
    await quietly(async () => {
      if (e.text === '' || (await read($, alertSettingsAtom)).bigPrompt !== 'off') {
        void measureDraft($, e.text).catch(() => undefined)
      }
    })

    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const settings = await read($, alertSettingsAtom)
    const tokens = await read($, draftAtom)
    if (settings.bigPrompt === 'off' || tokens === null) return next(e)
    const b = bigPromptOf(tokens, await read($, fillAtom), settings.bigPromptShare)
    if (b === null) return next(e)
    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box key="big-prompt" flexDirection="row" gap={1}>
        <Text color={b.tone}>⚠</Text>
        <Text wrap="wrap">{draftWarning(b)}</Text>
      </Box>
    )
  })

  on('session.compact', async ($, e, next) => {
    compactions += 1
    let result: Awaited<ReturnType<typeof next>>
    try {
      result = await next(e)
    } finally {
      compactions -= 1
    }
    const kept = result.messages
    if (e.agentId === undefined && e.trigger !== 'precompute' && kept !== undefined) {
      await quietly(() => markCompacted($, kept))
    }
    await quietly(() => refreshAll($))

    return result
  })

  // The last of the session's usage goes into the history before it closes.
  on('session.end', async ($, e, next) => {
    await quietly(async () => {
      await refreshAll($)
      await syncHistory($)
    })
    // The process goes on with another conversation: its cost counts from its first reading.
    if (e.reason === 'clear' || e.reason === 'resume') {
      await quietly(() => update($, historyPendingAtom, p => ({ ...p, costMark: null })))
    }

    return next(e)
  })

  // A conversation resumed here: what it cost before is in the history already.
  on('session.load', async ($, e, next) => {
    const result = await next(e)
    if (result.id !== undefined && e.id !== undefined && e.messages === undefined) {
      await quietly(async () => {
        await refreshAll($)
        const cost = await read($, costAtom)
        await update($, historyPendingAtom, p => ({ ...p, costMark: cost }))
      })
    }

    return result
  })

  on('config.set', async ($, e, next) => {
    const result = await next(e)
    if (e.key === 'autoCompact' || e.key === 'autoCompactWindow') {
      await quietly(() => refreshControls($))
      await quietly(() => refreshAll($))
    } else if (e.key === 'model') {
      await quietly(() => refreshAll($))
    }

    return result
  })

  // -------------------------------------------------------------------------
  // Each prompt's usage, as a line under its reply in the transcript.

  on('ui.render', { component: 'Placed' }, async ($, e, next) => {
    if (e.props.plugin !== 'usage-pane') return next(e)
    if (!(await read($, displayAtom)).transcriptLines) return next(e)
    const rows: readonly PromptRow[] = await read($, rowsAtom)
    const row = rows.find(r => r.id === e.props.id)
    if (row === undefined) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const p = row.prompt
    const input = inputOf(p)
    const cachedPercent = input > 0 ? Math.round((p.cached / input) * 100) : null
    const delta =
      p.contextStart !== null && p.contextEnd !== null ? p.contextEnd - p.contextStart : null
    const contextPercent =
      p.contextEnd !== null && row.window !== null && row.window > 0
        ? Math.round((p.contextEnd / row.window) * 100)
        : null

    const sep = <Text dimColor>{' · '}</Text>
    const figure = (value: string, label: string, color?: Color) => (
      <Text>
        <Text color={color}>{value}</Text>
        <Text dimColor>{` ${label}`}</Text>
      </Text>
    )

    return (
      <Box key={`prompt-usage-${row.id}`} flexDirection="row" paddingLeft={2}>
        <Text size="footnote" tabular wrap="wrap">
          <Text dimColor>{'↳ '}</Text>
          {p.isAborted ? (
            <Text>
              <Text color="warning">stopped</Text>
              {sep}
            </Text>
          ) : null}
          {figure(compact(input), 'in')}
          {cachedPercent !== null ? (
            <Text>
              {sep}
              {figure(`${cachedPercent}%`, 'cached')}
            </Text>
          ) : null}
          {sep}
          {figure(compact(p.output), 'out', 'claude')}
          {p.requests !== null ? (
            <Text>
              {sep}
              {figure(String(p.requests), p.requests === 1 ? 'request' : 'requests')}
            </Text>
          ) : null}
          {p.contextEnd !== null ? (
            <Text>
              {sep}
              <Text dimColor>{'context '}</Text>
              {delta !== null ? (
                <Text>
                  <Text>{`${delta >= 0 ? '+' : ''}${compact(delta)}`}</Text>
                  <Text dimColor>{' → '}</Text>
                </Text>
              ) : null}
              <Text>{compact(p.contextEnd)}</Text>
              {contextPercent !== null ? <Text dimColor>{` (${contextPercent}%)`}</Text> : null}
            </Text>
          ) : null}
          {p.endedAt !== null ? (
            <Text>
              {sep}
              <Text dimColor>{duration(p.endedAt - p.startedAt)}</Text>
            </Text>
          ) : null}
          {p.costUsd !== null ? (
            <Text>
              {sep}
              <Text dimColor>{promptCost(p.costUsd)}</Text>
            </Text>
          ) : null}
        </Text>
      </Box>
    )
  })

  // -------------------------------------------------------------------------
  // A finished subagent's notification row: what it used.

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const id = e.props.task?.id
    if (id === undefined) return next(e)
    const ended = e.props.task?.status?.toLowerCase()
    if (ended !== undefined && ENDED.has(ended)) void quietly(() => endTask($, id, ended))
    if (!(await read($, displayAtom)).transcriptLines) return next(e)
    const agent = (await read($, agentsAtom)).find(a => a.id === id)
    const task = (await read($, backgroundAtom)).tasks.find(t => t.id === id)
    let line: string | null = null
    if (agent !== undefined && agent.tokens > 0) {
      const cost = agent.costUsd !== null && agent.costUsd > 0 ? ` · ${promptCost(agent.costUsd)}` : ''
      line = `${agent.type} · ${compact(agent.tokens)} tokens${cost}`
    } else if (task !== undefined && taskUsage(task).length > 0) {
      line = [TASK_LABELS[task.type] ?? task.type, ...taskUsage(task)].join(' · ')
    }
    if (line === null) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const row = await next(e)

    return (
      <Box flexDirection="column">
        {row}
        <Box key={`task-usage-${id}`} paddingLeft={2}>
          <Text size="footnote" tabular dimColor wrap="wrap">
            {`↳ ${line}`}
          </Text>
        </Box>
      </Box>
    )
  })

  // -------------------------------------------------------------------------
  // Each task in the agent list: its tokens and estimated cost beside its words.

  on('ui.render', { component: 'AgentRow' }, async ($, e, next) => {
    const tokens = e.props.tokenCount
    if (!tokens) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const row = await next(e)
    const cost = e.props.cost && e.props.cost.usd > 0 ? ` · ~${usd(e.props.cost.usd)}` : ''

    return (
      <Box flexDirection="row" gap={1}>
        {row}
        <Text dimColor>{`${compact(tokens)} tokens${cost}`}</Text>
      </Box>
    )
  })

  // -------------------------------------------------------------------------
  // The pane

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Select, Markdown } = $.ui.resolve(e)
    await read($, tickAtom)
    const now = await $.clock.now()

    const fill = await read($, fillAtom)
    const limits = await read($, limitsAtom)
    const limitTracks = await read($, limitTracksAtom)
    const current = await read($, currentAtom)
    const last = await read($, lastAtom)
    const totals = await read($, totalsAtom)
    const costUsd = await read($, costAtom)
    const cache = await read($, cacheAtom)
    const model = await read($, modelAtom)
    const controls = await read($, controlsAtom)
    const agents = await read($, agentsAtom)
    const background = await read($, backgroundAtom)
    const running = runningCount(agents, background)
    const alertSettings = await read($, alertSettingsAtom)
    const alertState = await read($, alertStateAtom)
    const tab = await read($, paneTabAtom)
    const contents = await read($, contentsAtom)
    const contextView = await read($, contextViewAtom)
    const settingsSection = await read($, settingsSectionAtom)
    const sessionDetails = await read($, sessionDetailsAtom)
    const sessionTools = contextView === 'session' ? await read($, sessionToolsAtom) : null
    const lastReport = await read($, lastReportAtom)
    const lastExport = await read($, lastExportAtom)
    const byModel = modelBreakdown({
      main: await read($, mainModelsAtom),
      current,
      agents,
      costUsd,
      isPriceGuessed: await read($, costGuessedAtom),
    })
    // Screen reader mode can change at any time: read it on each draw.
    let isScreenReader = false
    try {
      isScreenReader = (await $.session.info()).isScreenReader === true
    } catch {
      isScreenReader = false
    }

    const percent = fill?.percent ?? 0
    const compactPercent = fill !== null ? compactPercentOf(fill) : null
    const display = await read($, displayAtom)
    const contextTone: Tone = contextToneOf(percent, compactPercent, display.contextWarn)
    const accent: Color = contextTone ?? 'claude'
    // A figure from a window that has since reset is out of date: no warning colour for it.
    const limitTones = limits.map(l =>
      hasReset(l, now) ? undefined : toneOf(l.percentUsed, display.limitWarn.amber, display.limitWarn.red),
    )
    const forecasts = limits.map(l => forecastOf(l, limitTracks[l.kind], now))

    // Bars are drawn with line characters, which a screen reader can't use: the figure beside
    // each bar says the same in words.
    const bar = (p: number, cells: number, color: Color, markerAt: number | null = null) => {
      if (isScreenReader) return null
      const parts = barParts(p, cells, markerAt)

      return (
        <Text mono>
          <Text color={color}>{parts.filled}</Text>
          <Text dimColor>{parts.before}</Text>
          <Text color="warning">{parts.tick}</Text>
          <Text dimColor>{parts.after}</Text>
        </Text>
      )
    }

    const heading = (text: string, aside?: string, asideColor?: Color) => (
      <Box flexDirection="row" justifyContent="space-between" gap={2}>
        <Text weight="semibold">{text}</Text>
        {aside !== undefined ? (
          <Text size="caption" tabular color={asideColor} dimColor={asideColor === undefined}>
            {aside}
          </Text>
        ) : null}
      </Box>
    )

    const row = (label: string, value: string, note?: string, valueColor?: Color) => (
      <Box flexDirection="row" gap={1}>
        <Text mono dimColor>
          {label.padEnd(9)}
        </Text>
        <Text bold tabular color={valueColor}>
          {value}
        </Text>
        {note !== undefined ? (
          <Text dimColor tabular wrap="truncate-end">
            {note}
          </Text>
        ) : null}
      </Box>
    )

    // App surfaces draw each block as a card; the terminal keeps plain sections, where a border
    // would cost four of its few columns.
    const isCard = e.surface !== 'terminal'
    const cardProps = isCard ? ({ borderStyle: 'round', borderDimColor: true, paddingX: 1 } as const) : {}

    // A choice among a few, as a row of buttons: the one in force stands out.
    const choice = (
      key: string,
      options: readonly { value: string; label: string }[],
      value: string,
      pick: (value: string) => unknown,
    ) => (
      <Box key={key} flexDirection="row" gap={1} flexWrap="wrap">
        {options.map(o => (
          <Button
            key={`${key}-${o.value}`}
            label={isScreenReader && o.value === value ? `${o.label}, selected` : o.label}
            variant={o.value === value ? 'secondary' : undefined}
            plain={o.value === value ? undefined : true}
            dimColor={o.value !== value}
            onPress={() => pick(o.value)}
          />
        ))}
      </Box>
    )

    // An on or off setting: one press flips it.
    const toggle = (key: string, label: string, isOn: boolean, flip: (isOn: boolean) => unknown) => (
      <Button
        key={key}
        label={isScreenReader ? `${label}: ${isOn ? 'on' : 'off'}` : `${isOn ? '●' : '○'} ${label}`}
        plain
        dimColor={!isOn}
        onPress={() => flip(!isOn)}
      />
    )

    const cells = Math.max(10, Math.min(40, e.props.bodyColumns - 2 - (isCard ? 4 : 0)))
    const prompt = current ?? last
    const isRunning = current !== null

    const promptAside =
      prompt === null
        ? undefined
        : isRunning
          ? `running · ${duration(now - prompt.startedAt)}`
          : `${duration((prompt.endedAt ?? now) - prompt.startedAt)}${prompt.isAborted ? ' · stopped' : ''}`

    const contextNow = isRunning ? (fill?.tokens ?? null) : (prompt?.contextEnd ?? null)
    const contextDelta =
      prompt !== null && prompt.contextStart !== null && contextNow !== null
        ? contextNow - prompt.contextStart
        : null

    const totalIn = totals.input + totals.cached
    const cacheLeft = cache !== null && cache.expiresAt !== null ? cache.expiresAt - now : null
    // Warm as last measured, until the time it expires passes with no reply since.
    const isCacheWarm = cache !== null && cache.isWarm && (cacheLeft === null || cacheLeft > 0)

    const history = await read($, historyAtom)
    const historyPending = await read($, historyPendingAtom)
    const budgets = await read($, budgetsAtom)
    const historyMetric = await read($, historyMetricAtom)
    const historySplit = await read($, historySplitAtom)
    const modelHistory = await read($, modelHistoryAtom)
    const modelsPending = await read($, modelsPendingAtom)
    let project: string | null = null
    try {
      project = projectOf(await $.session.root())
    } catch {
      project = null
    }

    // The one thing that most needs you now, or that all is well: the line under the tabs.
    const budgetNow = budgetStatuses(budgets, history, { project, usage: unsavedOf(historyPending, costUsd) }, project, now)
    const resetIn = (l: Limit) => {
      const ms = l.resetsAt !== null ? Date.parse(l.resetsAt) - now : Number.NaN

      return Number.isFinite(ms) && ms > 0 ? ` · resets in ${aboutDuration(ms)}` : ''
    }
    type Status = { tone: Tone | 'success'; text: string; canCompact: boolean }
    const status = ((): Status => {
      const runsOut = limits
        .map((l, i) => ({ l, f: forecasts[i] ?? null }))
        .filter(x => x.f !== null && x.f.fullIn !== null && !hasReset(x.l, now))
        .sort((a, b) => (a.f?.fullIn ?? 0) - (b.f?.fullIn ?? 0))[0]
      if (runsOut !== undefined && runsOut.f !== null && runsOut.f.fullIn !== null) {
        const name = limitLabel(runsOut.l.kind).toLowerCase()

        return {
          tone: forecastTone(runsOut.f) ?? 'warning',
          text: `At this pace the ${name} limit runs out in about ${aboutDuration(runsOut.f.fullIn)}`,
          canCompact: false,
        }
      }
      if (fill?.tokens != null && contextTone !== undefined) {
        return {
          tone: contextTone,
          text:
            compactPercent !== null
              ? `Context ${percent}%, near auto-compact at ${compactPercent}%`
              : `Context ${percent}%, and auto-compact is off`,
          canCompact: current === null,
        }
      }
      const budget = budgetNow.filter(b => b.percent >= 80).sort((a, b) => b.percent - a.percent)[0]
      if (budget !== undefined) {
        const which = `${budget.scope === 'all' ? '' : "this project's "}${budget.period === 'daily' ? 'daily' : 'weekly'} budget`

        return {
          tone: budget.percent >= 100 ? 'error' : 'warning',
          text:
            budget.percent >= 100
              ? `Over your ${which}: ${amountText(budget.used, budget.measure)} of ${amountText(budget.limit, budget.measure)}`
              : `${budget.percent}% of your ${which} used`,
          canCompact: false,
        }
      }
      const high = limits
        .map((l, i) => ({ l, tone: limitTones[i] }))
        .filter(x => x.tone !== undefined)
        .sort((a, b) => b.l.percentUsed - a.l.percentUsed)[0]
      if (high !== undefined) {
        return { tone: high.tone, text: `${limitLabel(high.l.kind)} limit at ${high.l.percentUsed}%${resetIn(high.l)}`, canCompact: false }
      }
      const cacheMs = cache?.isWarm && cache.expiresAt !== null && cache.expiresAt !== undefined ? cache.expiresAt - now : null
      if (current === null && cacheMs !== null && cacheMs > 0 && cacheMs <= 2 * 60_000 && (fill?.tokens ?? 0) >= 20_000) {
        return { tone: undefined, text: `The cache expires in ${duration(cacheMs)}: reply before then to keep it`, canCompact: false }
      }
      if (fill?.tokens == null && limits.length === 0) {
        return { tone: undefined, text: 'Figures fill in with your first reply', canCompact: false }
      }
      const pace = limits
        .map((l, i) => ({ l, f: forecasts[i] ?? null }))
        .find(x => x.f !== null && x.f.atReset !== null && !hasReset(x.l, now))
      const detail =
        pace !== undefined && pace.f !== null && pace.f.atReset !== null
          ? `${limitLabel(pace.l.kind)} limit on pace for about ${pace.f.atReset}% by its reset`
          : fill?.percent != null
            ? `context ${percent}%`
            : ''

      return { tone: 'success', text: detail !== '' ? `All clear · ${detail}` : 'All clear', canCompact: false }
    })()
    const statusMark = status.tone === 'error' ? '⛔' : status.tone === 'warning' ? '⚠' : status.tone === 'success' ? '✓' : '·'
    const statusText = isScreenReader ? status.text : `${statusMark} ${status.text}`

    // A glance for the desktop's minimized widget
    if (e.props.placement === 'widget') {
      return (
        <Box flexDirection="column">
          <Text key="status" color={status.tone} dimColor={status.tone === undefined} wrap="wrap">
            {statusText}
          </Text>
          <Text tabular>
            <Text dimColor>Context </Text>
            <Text bold color={accent}>{fill?.tokens == null ? '—' : `${percent}%`}</Text>
          </Text>
          {current !== null ? (
            <Text tabular dimColor>
              {`Running · ${compact(inputOf(current))} in · ${compact(current.output)} out`}
            </Text>
          ) : null}
          {running > 0 ? (
            <Text tabular color="claude">
              {`${running} running in background`}
            </Text>
          ) : null}
          {limits.map((l, i) => {
            const forecast = forecasts[i] ?? null

            return (
              <Text key={l.kind} tabular>
                <Text dimColor>{`${limitLabel(l.kind)} ${hasReset(l, now) ? 'reset' : `${l.percentUsed}%`}`}</Text>
                {forecast !== null && forecast.fullIn !== null ? (
                  <Text color={forecastTone(forecast)}>{` · runs out in ~${aboutDuration(forecast.fullIn)}`}</Text>
                ) : null}
              </Text>
            )
          })}
        </Box>
      )
    }

    const setConfig = async (key: string, value: string | boolean) => {
      try {
        const answer = await $.config.set({ key, value })
        if ('deny' in answer && answer.deny) $.ui.toast(answer.deny)
      } catch (error) {
        $.ui.toast(`Couldn't change ${key}: ${String(error)}`)
      }
      await quietly(() => refreshControls($))
      await quietly(() => refreshAll($))
    }

    const compactNow = async () => {
      $.ui.toast('Compacting the conversation…')
      try {
        const answer = await $.session.compact()
        if ('skip' in answer) $.ui.toast(answer.skip)
      } catch (error) {
        $.ui.toast(`Couldn't compact: ${String(error)}`)
      }
      await quietly(() => refreshAll($))
      await quietly(() => refreshContents($))
    }

    const saveReportNow = async () => {
      try {
        const path = await saveReport($)
        $.ui.toast(`Usage report saved to ${shortPath(path, [])}`)
      } catch (error) {
        $.ui.toast(`Couldn't save the usage report: ${String(error)}`)
      }
    }

    const backgroundSection = () => {
      const listed = agents.filter(a => a.earlier === undefined)
      const active = listed.filter(a => !isFinished(a))
      const recent = listed.filter(a => isFinished(a)).slice(0, Math.max(0, 4 - active.length))
      const shown = [...active, ...recent]
      const allAgents = agentCount(agents)
      const hidden = allAgents - shown.length
      const agentCost = agents.reduce((n, a) => n + (a.costUsd ?? 0), 0)
      const isEmpty =
        agents.length === 0 && background.tasks.length === 0 && background.wakeups.length === 0

      if (isEmpty) return null

      return (
        <Box key="background" flexDirection="column" {...cardProps}>
          {heading(
            'Background',
            running > 0 ? `${running} running` : undefined,
            running > 0 ? 'claude' : undefined,
          )}
          {shown.map(a => {
            const status = STATUS_MARKS[a.status] ?? { mark: '•' }
            const done = isFinished(a)
            const took =
              !done ? duration(now - a.startTime) : a.endedAt !== null ? duration(a.endedAt - a.startTime) : ''
            const share =
              a.window !== null && a.window > 0 ? ` (${Math.round((a.tokens / a.window) * 100)}%)` : ''
            const cost = a.costUsd !== null && a.costUsd > 0 ? ` · ${promptCost(a.costUsd)}` : ''
            const kind = [a.type, agentModelName(a)].filter(part => part !== null && part !== '').join(' · ')
            const spark = done || isScreenReader ? '' : sparkline(a.samples)
            const doing = firstLine(a.label)

            return (
              <Box key={`agent-${a.id}`} flexDirection="column">
                <Box flexDirection="row" justifyContent="space-between" gap={1}>
                  <Text wrap="truncate-end">
                    <Text color={status.color} dimColor={status.color === undefined}>
                      {isScreenReader ? `${a.status}: ` : `${status.mark} `}
                    </Text>
                    <Text dimColor={done}>{a.description}</Text>
                  </Text>
                  {took !== '' ? (
                    <Text size="footnote" tabular dimColor>
                      {took}
                    </Text>
                  ) : null}
                </Box>
                <Text size="footnote" tabular wrap="truncate-end">
                  <Text dimColor>{`  ${kind} · ${compact(a.tokens)}${share}${cost}`}</Text>
                  {spark !== '' ? <Text color="claude">{`  ${spark}`}</Text> : null}
                </Text>
                {!done && doing !== '' && doing !== a.description ? (
                  <Text size="footnote" dimColor italic wrap="truncate-end">
                    {`  ${doing}`}
                  </Text>
                ) : null}
              </Box>
            )
          })}
          {hidden > 0 ? (
            <Text size="footnote" dimColor>
              {`  + ${hidden} earlier`}
            </Text>
          ) : null}
          {background.tasks.slice(0, 6).map(t => {
            const live = isTaskRunning(t)
            const status = live ? { mark: '▸', color: 'claude' as Color } : (STATUS_MARKS[t.status] ?? { mark: '•' })
            const took =
              t.startedAt === null
                ? ''
                : live
                  ? duration(now - t.startedAt)
                  : t.endedAt !== null
                    ? duration(t.endedAt - t.startedAt)
                    : ''
            const what = t.name ?? (t.description !== '' ? t.description : (t.command ?? t.id))
            // A screen reader hears the status as a word before the task, as an agent's is.
            const word = live ? 'running' : t.status
            const state = isScreenReader ? [took] : live ? ['running', took] : [t.status === 'completed' ? '' : t.status, took]

            const used = taskUsage(t)

            return (
              <Box key={`task-${t.id}`} flexDirection="column">
                <Box flexDirection="row" justifyContent="space-between" gap={1}>
                  <Text wrap="truncate-end">
                    <Text color={status.color} dimColor={status.color === undefined}>
                      {isScreenReader ? `${word}: ` : `${status.mark} `}
                    </Text>
                    <Text dimColor>{`${TASK_LABELS[t.type] ?? t.type} `}</Text>
                    <Text dimColor={!live}>{what}</Text>
                  </Text>
                  <Text size="footnote" tabular dimColor>
                    {state.filter(part => part !== '').join(' · ')}
                  </Text>
                </Box>
                {used.length > 0 ? (
                  <Text size="footnote" tabular dimColor wrap="wrap">
                    {`  ${used.join(' · ')}`}
                  </Text>
                ) : null}
              </Box>
            )
          })}
          {background.wakeups.map(w => (
            <Text key={`wake-${w.id}`} wrap="truncate-end">
              <Text color="suggestion">{isScreenReader ? 'scheduled: ' : '◷ '}</Text>
              <Text dimColor>{`${wakeupWhen(w, now)} · `}</Text>
              <Text>{firstLine(w.prompt) || 'wake-up'}</Text>
            </Text>
          ))}
          {allAgents > 0 ? (
            <Text size="footnote" tabular dimColor>
              {`${allAgents} ${allAgents === 1 ? 'agent' : 'agents'} this session${
                agentCost > 0 ? ` · ${promptCost(agentCost)}` : ''
              }`}
            </Text>
          ) : null}
        </Box>
      )
    }

    const historySection = () => {
      const days = lastDays(now, 7)
      const today = dayKey(now)
      // What this session used since its last write, so today's bar is live.
      const unsaved = unsavedOf(historyPending, costUsd)
      const dayRows = days.map(d => {
        const saved = history[d.key] ?? {}
        const row =
          d.key === today && project !== null && !isEmptyDay(unsaved)
            ? { ...saved, [project]: addDay(saved[project] ?? EMPTY_DAY, unsaved) }
            : saved

        return { ...d, row, total: Object.values(row).reduce((sum, u) => addDay(sum, u), EMPTY_DAY) }
      })

      const measure = (u: DayUsage) => (historyMetric === 'cost' ? u.costUsd : tokensOf(u))
      const figure = (u: DayUsage) => (historyMetric === 'cost' ? `~${usd(u.costUsd)}` : compact(tokensOf(u)))
      const sumOf = (usages: readonly DayUsage[]) => usages.reduce((sum, u) => addDay(sum, u), EMPTY_DAY)
      const rank = (entries: [string, DayUsage][]) =>
        entries
          .filter(([, u]) => !isEmptyDay(u))
          .sort((a, b) => measure(b[1]) - measure(a[1]) || tokensOf(b[1]) - tokensOf(a[1]))
      /** One colour in the bars: a project or model, those past the first four together, or the rest. */
      type Group = {
        key: string
        name: string
        color: Color
        usage: DayUsage
        /** Its part of each day, in the order of `dayRows`. */
        days: DayUsage[]
        isHere: boolean
        isUnsplit: boolean
      }

      const byProject = new Map<string, DayUsage>()
      for (const d of dayRows) {
        for (const [p, u] of Object.entries(d.row)) byProject.set(p, addDay(byProject.get(p) ?? EMPTY_DAY, u))
      }
      const ranked = rank([...byProject.entries()])
      const week = sumOf(ranked.map(([, u]) => u))

      const projectGroups = (): Group[] => {
        const paths = ranked.map(([p]) => p)
        const top = ranked.slice(0, PROJECT_COLORS.length)
        const rest = ranked.slice(PROJECT_COLORS.length)
        const groupOf = (key: string, name: string, color: Color, projects: string[]): Group => {
          const days = dayRows.map(d => sumOf(projects.map(p => d.row[p] ?? EMPTY_DAY)))

          return {
            key,
            name,
            color,
            usage: sumOf(days),
            days,
            isHere: project !== null && projects.includes(project),
            isUnsplit: false,
          }
        }

        return [
          ...top.map(([p], i) => groupOf(p, projectName(p, paths), PROJECT_COLORS[i] ?? 'inactive', [p])),
          ...(rest.length > 0
            ? [
                groupOf(
                  'others',
                  rest.length === 1 ? projectName(rest[0]?.[0] ?? '', paths) : `${rest.length} other projects`,
                  'inactive',
                  rest.map(([p]) => p),
                ),
              ]
            : []),
        ]
      }

      // Each day by model, across every project: what was saved, and today what this session
      // hasn't written yet. The same model with and without a date in its id is one.
      const modelGroups = (): Group[] => {
        const dayModels = dayRows.map(d => {
          let models: Record<string, DayUsage> = {}
          for (const row of Object.values(modelHistory[d.key] ?? {})) models = addModelDays(models, row)
          if (d.key === today) models = addModelDays(models, modelsPending.models)
          const named: Record<string, DayUsage> = {}
          for (const [id, u] of Object.entries(models)) named[modelName(id)] = addDay(named[modelName(id)] ?? EMPTY_DAY, u)

          return named
        })
        const byModel = new Map<string, DayUsage>()
        for (const row of dayModels) {
          for (const [m, u] of Object.entries(row)) byModel.set(m, addDay(byModel.get(m) ?? EMPTY_DAY, u))
        }
        const models = rank([...byModel.entries()])
        const top = models.slice(0, MODEL_COLORS.length)
        const rest = models.slice(MODEL_COLORS.length)
        const groupOf = (key: string, name: string, color: Color, names: string[]): Group => {
          const days = dayModels.map(row => sumOf(names.map(m => row[m] ?? EMPTY_DAY)))

          return { key, name, color, usage: sumOf(days), days, isHere: false, isUnsplit: false }
        }
        // What a day's total has beyond its models: days before v0.16.0, compaction, side calls.
        const unsplitDays = dayRows.map((d, i) => {
          const counted = sumOf(Object.values(dayModels[i] ?? {}))

          return {
            input: Math.max(0, d.total.input - counted.input),
            cached: Math.max(0, d.total.cached - counted.cached),
            output: Math.max(0, d.total.output - counted.output),
            costUsd: Math.max(0, d.total.costUsd - counted.costUsd),
            prompts: 0,
          }
        })
        const unsplit = sumOf(unsplitDays)

        return [
          ...top.map(([m], i) => groupOf(`model-${m}`, m, MODEL_COLORS[i] ?? 'inactive', [m])),
          ...(rest.length > 0
            ? [
                groupOf(
                  'other-models',
                  rest.length === 1 ? (rest[0]?.[0] ?? '') : `${rest.length} other models`,
                  'inactive',
                  rest.map(([m]) => m),
                ),
              ]
            : []),
          ...(measure(unsplit) > 0
            ? [
                {
                  key: 'not-split',
                  name: 'Not split',
                  color: 'inactive' as Color,
                  usage: unsplit,
                  days: unsplitDays,
                  isHere: false,
                  isUnsplit: true,
                },
              ]
            : []),
        ]
      }
      const groups = historySplit === 'model' ? modelGroups() : projectGroups()
      const max = Math.max(0, ...dayRows.map(d => measure(d.total)))
      // As wide as the widest day's figure ("~$12.34" is 7), so the bars start in one column.
      const valueWidth = Math.max(6, ...dayRows.map(d => (isEmptyDay(d.total) ? 1 : figure(d.total).length)))
      const barWidth = Math.max(6, cells - 6 - valueWidth - 2)

      return (
        <Box key="history" flexDirection="column" gap={1} {...cardProps}>
          {heading(
            'Last 7 days',
            isEmptyDay(week)
              ? undefined
              : `${compact(tokensOf(week))} · ~${usd(week.costUsd)} · ${week.prompts} ${week.prompts === 1 ? 'prompt' : 'prompts'}`,
          )}
          {isEmptyDay(week) ? (
            <Text dimColor italic>
              Builds up as you work: every session and project, day by day
            </Text>
          ) : (
            <Box flexDirection="column" gap={1}>
              <Box key="history-pickers" flexDirection="row" gap={2} flexWrap="wrap">
                {choice(
                  'history-metric',
                  [
                    { value: 'tokens', label: 'Tokens' },
                    { value: 'cost', label: 'Cost' },
                  ],
                  historyMetric,
                  value => setHistoryMetric($, value === 'cost' ? 'cost' : 'tokens'),
                )}
                {choice(
                  'history-split',
                  [
                    { value: 'project', label: 'Projects' },
                    { value: 'model', label: 'Models' },
                  ],
                  historySplit,
                  value => setHistorySplit($, value === 'model' ? 'model' : 'project'),
                )}
              </Box>
              <Box key="days" flexDirection="column">
                {dayRows.map((d, index) => {
                  const values = groups.map(g => measure(g.days[index] ?? EMPTY_DAY))
                  const segments = stackCells(values, max, barWidth)
                  const isToday = d.key === today
                  const isEmpty = isEmptyDay(d.total)

                  return (
                    <Box key={`day-${d.key}`} flexDirection="row" gap={1}>
                      <Text mono dimColor={!isToday} bold={isToday}>
                        {d.label.padEnd(6)}
                      </Text>
                      <Text mono tabular dimColor={isEmpty}>
                        {(isEmpty ? '—' : figure(d.total)).padStart(valueWidth)}
                      </Text>
                      {isScreenReader ? null : (
                        <Text mono>
                          {groups.map((g, i) => (
                            <Text key={g.key} color={g.color} dimColor={g.isUnsplit}>
                              {(g.isUnsplit ? '░' : '█').repeat(segments[i] ?? 0)}
                            </Text>
                          ))}
                        </Text>
                      )}
                    </Box>
                  )
                })}
              </Box>
              <Box key={historySplit === 'model' ? 'models' : 'projects'} flexDirection="column">
                {groups.map(g => {
                  const share = measure(week) > 0 ? (measure(g.usage) / measure(week)) * 100 : 0
                  const shareLabel = share > 0 && share < 1 ? '<1%' : `${Math.round(share)}%`

                  return (
                    <Box key={`${historySplit}-${g.key}`} flexDirection="row" gap={1}>
                      {isScreenReader ? null : (
                        <Text color={g.color} dimColor={g.isUnsplit}>
                          {g.isUnsplit ? '░' : '■'}
                        </Text>
                      )}
                      <Text bold={g.isHere} dimColor={g.isUnsplit} wrap="truncate-end">
                        {g.name}
                      </Text>
                      <Text tabular dimColor wrap="truncate-end">
                        {`${shareLabel} · ${compact(tokensOf(g.usage))} · ~${usd(g.usage.costUsd)}`}
                      </Text>
                    </Box>
                  )
                })}
                {groups.some(g => g.isUnsplit) ? (
                  <Text size="footnote" dimColor italic wrap="wrap">
                    Not split: days before v0.16.0, plus compaction and other spend not tied to one model.
                  </Text>
                ) : null}
              </Box>
            </Box>
          )}
        </Box>
      )
    }

    // Last week against the week before, Monday to Sunday.
    const recapSection = () => {
      const recap = recapOf(history, modelHistory, now, historyMetric)
      if (recap === null) {
        // Before any use there's nothing to say; the chart above says it builds up.
        if (Object.keys(history).length === 0) return null

        return (
          <Box key="recap" flexDirection="column" {...cardProps}>
            {heading('Last week', weekLabel(weekKeys(now, 1)))}
            <Text dimColor italic wrap="wrap">
              {hasUseBefore(history, now) ? 'Nothing used last week' : 'Your first recap comes next Monday'}
            </Text>
          </Box>
        )
      }
      const versus = (value: number, before: number, text: string) => {
        const change = changeText(value, before)

        return change === null ? 'nothing the week before' : `${change} on ${text}`
      }
      const share = (percent: number) => `${percent}% of the ${recap.metric === 'cost' ? 'cost' : 'tokens'}`

      return (
        <Box key="recap" flexDirection="column" {...cardProps}>
          {heading('Last week', recap.label)}
          {row(
            'Tokens',
            compact(tokensIn(recap.week)),
            versus(tokensIn(recap.week), tokensIn(recap.before), compact(tokensIn(recap.before))),
          )}
          {row(
            'Cost',
            hasCost(recap.week) ? `~${usd(recap.week.costUsd)}` : '—',
            hasCost(recap.week) ? versus(recap.week.costUsd, recap.before.costUsd, `~${usd(recap.before.costUsd)}`) : undefined,
          )}
          {row('Prompts', String(recap.week.prompts), versus(recap.week.prompts, recap.before.prompts, String(recap.before.prompts)))}
          {recap.project !== null ? row('Busiest', recap.project.name, share(recap.project.percent)) : null}
          {recap.model !== null ? row('Top model', recap.model.name, share(recap.model.percent)) : null}
        </Box>
      )
    }

    // Every day kept, by project and model, as a file for a spreadsheet.
    const exportSection = () =>
      Object.keys(history).length === 0 && Object.keys(modelHistory).length === 0 ? null : (
        <Box key="export" flexDirection="column">
          <Box>
            <Button
              key="export-csv"
              label="Export as CSV"
              variant="secondary"
              onPress={async () => $.ui.toast(await exportMessage($))}
            />
          </Box>
          <Text size="footnote" dimColor wrap="wrap">
            All 60 days, one row per day, project and model.
          </Text>
          {/* A file: link opens on every surface in Markdown, where a Link takes only https. */}
          {lastExport !== null ? (
            <Markdown
              key="open-export"
              dimColor
              text={`[Open the ${clockTime(lastExport.at)} CSV](${fileUrl(lastExport.path)})`}
            />
          ) : null}
        </Box>
      )

    const levelOptions = (values: readonly number[], label: (n: number) => string) => [
      { value: 'off', label: 'Off' },
      ...values.map(n => ({ value: String(n), label: label(n) })),
    ]
    const levelOf = (value: string) => (value === 'off' ? null : Number(value))
    const onOff = [
      { value: 'on', label: 'On' },
      { value: 'off', label: 'Off' },
    ]

    const alertsSection = () => (
      <Box key="alerts" flexDirection="column">
        <Select
          key="alert-context"
          label="Context fills past"
          value={alertSettings.context === null ? 'off' : String(alertSettings.context)}
          options={levelOptions([70, 80, 90], n => `${n}%`)}
          onSelect={value => saveAlerts($, { context: levelOf(value) })}
        />
        <Select
          key="alert-limit"
          label="Plan limit passes"
          value={alertSettings.limit === null ? 'off' : String(alertSettings.limit)}
          options={levelOptions([75, 90, 95], n => `${n}%`)}
          onSelect={value => saveAlerts($, { limit: levelOf(value) })}
        />
        <Select
          key="alert-forecast"
          label="A limit runs out within"
          value={alertSettings.forecast === null ? 'off' : String(alertSettings.forecast)}
          options={levelOptions([30, 60, 120], n => (n < 60 ? `${n} min` : `${n / 60} hour${n > 60 ? 's' : ''}`))}
          onSelect={value => saveAlerts($, { forecast: levelOf(value) })}
        />
        <Select
          key="alert-cost"
          label="A prompt costs over"
          value={alertSettings.promptCost === null ? 'off' : String(alertSettings.promptCost)}
          options={levelOptions([0.5, 1, 2, 5], n => usd(n))}
          onSelect={value => saveAlerts($, { promptCost: levelOf(value) })}
        />
        <Select
          key="alert-big-prompt"
          label="Big prompts"
          value={alertSettings.bigPrompt}
          options={[
            { value: 'warn', label: 'Warn' },
            { value: 'ask', label: 'Ask first' },
            { value: 'off', label: 'Off' },
          ]}
          onSelect={value => saveAlerts($, { bigPrompt: value === 'ask' ? 'ask' : value === 'off' ? 'off' : 'warn' })}
        />
        {alertSettings.bigPrompt !== 'off' ? (
          <Select
            key="alert-big-share"
            label="Warn from"
            value={String(alertSettings.bigPromptShare)}
            options={[5, 10, 20].map(n => ({ value: String(n), label: `${n}% of the context` }))}
            onSelect={value => saveAlerts($, { bigPromptShare: value === '5' ? 5 : value === '20' ? 20 : 10 })}
          />
        ) : null}
        {alertSettings.bigPrompt !== 'off' ? (
          <Text size="footnote" dimColor wrap="wrap">
            {alertSettings.bigPrompt === 'ask'
              ? "A big prompt waits at Enter for Send or Don't send. Don't send copies it to your clipboard."
              : 'The terminal warns as you type; the desktop app as you send.'}
          </Text>
        ) : null}
        <Box flexDirection="row" gap={2} flexWrap="wrap" marginTop={1}>
          {toggle('alert-sound', 'Sound', alertSettings.sound, isOn => saveAlerts($, { sound: isOn }))}
          {toggle('alert-notify', 'System notification', alertSettings.notify, isOn => saveAlerts($, { notify: isOn }))}
        </Box>
        {alertState.recent.length > 0 ? (
          <Box key="recent-alerts" flexDirection="column" marginTop={1}>
            {heading('Recent', `${alertState.raised ?? alertState.recent.length} this session`)}
            {alertState.recent.slice(0, 3).map(a => (
              <Text key={`alert-${a.at}`} size="footnote" wrap="truncate-end">
                <Text color={a.tone === 'reminder' ? 'suggestion' : a.tone}>{`${alertMark(a.tone)} `}</Text>
                <Text dimColor>{`${a.text} · ${duration(now - a.at)} ago`}</Text>
              </Text>
            ))}
          </Box>
        ) : null}
        <Box marginTop={1}>
          <Button
            key="alert-test"
            label="Test alert"
            variant="secondary"
            onPress={() => raiseAlert($, 'Test alert: this is how usage alerts look and sound', 'warning')}
          />
        </Box>
      </Box>
    )

    // Reminders when a plan limit resets and before the prompt cache expires.
    const remindersSection = () => (
      <Box key="reminders" flexDirection="column">
        <Select
          key="remind-limit"
          label="Plan limit resets"
          value={alertSettings.limitReset === null ? 'off' : String(alertSettings.limitReset)}
          options={levelOptions([75, 90, 100], n => (n === 100 ? 'After hitting 100%' : `After passing ${n}%`))}
          onSelect={value => saveAlerts($, { limitReset: levelOf(value) })}
        />
        <Select
          key="remind-cache"
          label="Cache about to expire"
          value={alertSettings.cacheReminder}
          options={[
            { value: 'off', label: 'Off' },
            { value: 'away', label: "When I've left" },
            { value: 'always', label: 'Always' },
          ]}
          onSelect={value =>
            saveAlerts($, { cacheReminder: value === 'off' || value === 'always' ? value : 'away' })
          }
        />
        {toggle('remind-notify', 'As notifications', alertSettings.remindNotify, isOn => saveAlerts($, { remindNotify: isOn }))}
        <Text size="footnote" dimColor wrap="wrap">
          A session needs to be open when a reminder is due.
        </Text>
        <Box marginTop={1}>
          <Button key="remind-test" label="Test notification" variant="secondary" onPress={() => testNotification($)} />
        </Box>
      </Box>
    )

    // Daily and weekly budgets, across all projects and for this one, in cost or tokens.
    const budgetSection = () => {
      const steps = BUDGET_STEPS[budgets.measure]
      const pick = (scope: string, period: BudgetPeriod) => {
        const amounts = scope === 'all' ? budgets.all : (budgets.projects[scope] ?? NO_AMOUNTS)
        const value = amounts[budgets.measure][period]

        return (
          <Select
            key={`budget-${scope === 'all' ? 'all' : 'project'}-${period}`}
            label={period === 'daily' ? 'Daily' : 'Weekly'}
            value={value === null ? 'off' : String(value)}
            options={levelOptions(steps[period], n => amountText(n, budgets.measure))}
            onSelect={choice => saveBudgets($, b => withBudget(b, scope, period, levelOf(choice)))}
          />
        )
      }

      return (
        <Box key="budget-settings" flexDirection="column" gap={1}>
          <Select
            key="budget-measure"
            label="Budget in"
            value={budgets.measure}
            options={[
              { value: 'cost', label: 'Cost' },
              { value: 'tokens', label: 'Tokens' },
            ]}
            onSelect={choice => saveBudgets($, b => ({ ...b, measure: choice === 'tokens' ? 'tokens' : 'cost' }))}
          />
          <Box flexDirection="column">
            <Text size="footnote" weight="semibold" dimColor>
              All projects
            </Text>
            {pick('all', 'daily')}
            {pick('all', 'weekly')}
          </Box>
          {project !== null ? (
            <Box flexDirection="column">
              <Text size="footnote" weight="semibold" dimColor wrap="truncate-end">
                {`${projectName(project)} (this project)`}
              </Text>
              {pick(project, 'daily')}
              {pick(project, 'weekly')}
            </Box>
          ) : null}
          <Text size="footnote" dimColor wrap="wrap">
            Alerts at 80% and 100%. Weeks run Monday to Sunday.
          </Text>
        </Box>
      )
    }

    // What shows outside the pane, and where the bars turn amber and red.
    const displaySection = () => (
      <Box key="display" flexDirection="column" gap={1}>
        <Box flexDirection="column">
          {toggle('show-lines', 'Usage lines in the transcript', display.transcriptLines, isOn => saveDisplay($, { transcriptLines: isOn }))}
          {toggle('show-chip', 'Usage chip by the message box', display.chip, isOn => saveDisplay($, { chip: isOn }))}
          {toggle('show-status-line', "Terminal's status line", display.statusLine, isOn => saveDisplay($, { statusLine: isOn }))}
          {toggle('show-recap', 'Weekly recap line', display.weeklyRecap, isOn => saveDisplay($, { weeklyRecap: isOn }))}
          {display.chip ? null : (
            <Text size="footnote" dimColor wrap="wrap">
              Open the pane with /usage-pane, or from the right-click menu in the desktop app.
            </Text>
          )}
          {display.weeklyRecap ? null : (
            <Text size="footnote" dimColor wrap="wrap">
              The History tab still has last week in full.
            </Text>
          )}
        </Box>
        <Box flexDirection="column">
          <Select
            key="warn-context"
            label="Context bar warns"
            value={warnValue(display.contextWarn)}
            options={CONTEXT_WARNS.map(w => ({ value: warnValue(w), label: warnLabel(w) }))}
            onSelect={value =>
              saveDisplay($, { contextWarn: CONTEXT_WARNS.find(w => warnValue(w) === value) ?? null })
            }
          />
          {display.contextWarn === null ? (
            <Text size="footnote" dimColor wrap="wrap">
              {compactPercent !== null
                ? `Now amber at ${compactPercent - 15}% and red at ${compactPercent - 5}%, as auto-compact is at ${compactPercent}%.`
                : 'Auto-compact is off, so amber at 75% and red at 90%.'}
            </Text>
          ) : null}
          <Select
            key="warn-limits"
            label="Plan limit bars warn"
            value={warnValue(display.limitWarn)}
            options={LIMIT_WARNS.map(w => ({ value: warnValue(w), label: warnLabel(w) }))}
            onSelect={value =>
              saveDisplay($, { limitWarn: LIMIT_WARNS.find(w => warnValue(w) === value) ?? DEFAULT_DISPLAY.limitWarn })
            }
          />
        </Box>
      </Box>
    )

    const compactPercentText =
      compactPercent !== null ? ` · compacts at ${compactPercent}%` : null

    const statusLine = (
      <Box key="status" flexDirection="row" justifyContent="space-between" gap={1}>
        <Text color={status.tone} dimColor={status.tone === undefined} wrap="wrap">
          {statusText}
        </Text>
        {status.canCompact ? (
          <Button key="compact-now-context" label="Compact now" variant="secondary" onPress={() => compactNow()} />
        ) : null}
      </Box>
    )

    const contextBlock = (
      <Box key="context" flexDirection="column" {...cardProps}>
        {heading('Context', fill?.tokens == null ? '—' : `${percent}%`, accent)}
        {fill?.tokens == null ? null : bar(percent, cells, accent, compactPercent)}
        <Box flexDirection="row" justifyContent="space-between" gap={1}>
          <Text size="footnote" tabular wrap="wrap">
            {fill?.tokens == null ? (
              <Text dimColor>{`Measured with your first reply${fill ? ` · ${compact(fill.window)} window` : ''}`}</Text>
            ) : (
              <Text>
                <Text bold>{compact(fill.tokens)}</Text>
                <Text dimColor>{` of ${compact(fill.window)}`}</Text>
              </Text>
            )}
            {compactPercentText !== null ? (
              <Text dimColor>{compactPercentText}</Text>
            ) : controls.autoCompact === false ? (
              <Text color="warning">{' · ⚠ auto-compact off'}</Text>
            ) : null}
          </Text>
          {fill !== null ? (
            <Button key="whats-filling" label="What's in it" plain dimColor onPress={() => showTab($, 'context')} />
          ) : null}
        </Box>
      </Box>
    )

    // When a limit resets: within the day as a countdown, further off as a day and time.
    const resetText = (l: Limit) => {
      const resetsIn = l.resetsAt !== null ? Date.parse(l.resetsAt) - now : Number.NaN
      if (Number.isFinite(resetsIn) && resetsIn > 0) {
        return resetsIn < 20 * 3_600_000 ? `resets in ${duration(resetsIn)}` : `resets ${dayTime(now + resetsIn)}`
      }

      return hasReset(l, now) ? `reset at ${clockTime(now + resetsIn)} · updates with your next reply` : null
    }

    // Budgets far from their limit say so in a line; from half used, each gets its bar.
    const isBudgetQuiet = budgetNow.length > 0 && budgetNow.every(b => b.percent < 50)
    const budgetQuiet = (key: string, isOwnCard: boolean) => (
      <Box key={key} flexDirection="column" marginTop={isOwnCard ? 0 : 1} {...(isOwnCard ? cardProps : {})}>
        <Text size="footnote" tabular dimColor wrap="wrap">
          {`Budget · ${budgetNow
            .map(
              b =>
                `${amountText(b.used, b.measure)} of ${amountText(b.limit, b.measure)} ${b.period === 'daily' ? 'today' : 'this week'}${
                  b.scope === 'all' || project === null ? '' : ` in ${projectName(project)}`
                }`,
            )
            .join(' · ')}`}
        </Text>
      </Box>
    )

    const limitsBlock =
      limits.length > 0 ? (
        <Box key="limits" flexDirection="column" {...cardProps}>
          {heading('Plan limits')}
          {limits.map((l, i) => {
            const tone = limitTones[i]
            const forecast = forecasts[i] ?? null
            const resets = resetText(l)
            const onPace =
              forecast !== null && forecast.atReset !== null ? `on pace for about ${forecast.atReset}%` : null

            return (
              <Box key={l.kind} flexDirection="column">
                <Box flexDirection="row" gap={1}>
                  <Text mono dimColor>
                    {limitLabel(l.kind).padEnd(7)}
                  </Text>
                  {bar(l.percentUsed, Math.max(6, cells - 14), tone ?? 'suggestion')}
                  <Text bold tabular color={tone}>{`${l.percentUsed}%`}</Text>
                </Box>
                <Box marginLeft={8} flexDirection="column">
                  {forecast !== null && forecast.fullIn !== null ? (
                    <Text size="footnote" wrap="wrap" color={forecastTone(forecast)}>
                      {`⚠ At this pace it runs out in about ${aboutDuration(forecast.fullIn)}`}
                    </Text>
                  ) : null}
                  {resets !== null || onPace !== null ? (
                    <Text size="footnote" tabular dimColor wrap="wrap">
                      {[resets, onPace].filter(part => part !== null).join(' · ')}
                    </Text>
                  ) : null}
                </Box>
              </Box>
            )
          })}
          {isBudgetQuiet ? budgetQuiet('budget', false) : null}
        </Box>
      ) : isBudgetQuiet ? (
        budgetQuiet('budget', true)
      ) : null

    // Each budget set for this project and across all projects, once one is half used.
    const budgetBlock = (() => {
      const statuses = budgetNow
      if (statuses.length === 0 || isBudgetQuiet) return null
      const groups = [
        { key: 'all', label: 'All projects', rows: statuses.filter(s => s.scope === 'all') },
        {
          key: 'project',
          label: project !== null ? `${projectName(project)} (this project)` : '',
          rows: statuses.filter(s => s.scope !== 'all'),
        },
      ].filter(g => g.rows.length > 0)
      const isLabelled = groups.length > 1 || groups[0]?.key === 'project'

      return (
        <Box key="budget" flexDirection="column" {...cardProps}>
          {heading('Budget', budgets.measure === 'tokens' ? 'in tokens' : undefined)}
          {groups.map(g => (
            <Box key={`budget-${g.key}`} flexDirection="column">
              {isLabelled ? (
                <Text size="footnote" weight="semibold" dimColor wrap="truncate-end">
                  {g.label}
                </Text>
              ) : null}
              {g.rows.map(s => {
                const tone = toneOf(s.percent, 80, 100)
                const left = s.limit - s.used
                const detail = [
                  `${amountText(s.used, s.measure)} of ${amountText(s.limit, s.measure)}`,
                  left >= 0 ? `${amountText(left, s.measure)} left` : `${amountText(-left, s.measure)} over`,
                  s.period === 'weekly' ? 'resets Mon' : null,
                ]
                  .filter(part => part !== null)
                  .join(' · ')

                return (
                  <Box key={`budget-${g.key}-${s.period}`} flexDirection="column">
                    <Box flexDirection="row" gap={1}>
                      <Text mono dimColor>
                        {(s.period === 'daily' ? 'Today' : 'This week').padEnd(9)}
                      </Text>
                      {bar(Math.min(100, s.percent), Math.max(6, cells - 16), tone ?? 'suggestion')}
                      <Text bold tabular color={tone}>{`${s.percent}%`}</Text>
                    </Box>
                    <Box marginLeft={10}>
                      <Text size="footnote" tabular dimColor={tone === undefined} color={tone} wrap="wrap">
                        {detail}
                      </Text>
                    </Box>
                  </Box>
                )
              })}
            </Box>
          ))}
        </Box>
      )
    })()

    const promptLine = (
      <Box key="prompt" flexDirection="column">
        {prompt === null ? (
          <Text size="footnote" dimColor italic>
            Your prompts' usage shows here once you send one
          </Text>
        ) : (
          <Box flexDirection="column">
            <Box flexDirection="row" justifyContent="space-between" gap={1} marginTop={1}>
              <Text size="footnote" weight="semibold" color={isRunning ? 'claude' : undefined}>
                {isRunning ? 'This prompt' : 'Last prompt'}
              </Text>
              <Text size="footnote" tabular dimColor>
                {[prompt.costUsd !== null ? promptCost(prompt.costUsd) : null, promptAside ?? null]
                  .filter(part => part !== null)
                  .join(' · ')}
              </Text>
            </Box>
            <Text size="footnote" tabular dimColor wrap="wrap">
              {[
                `read ${compact(inputOf(prompt))}${
                  inputOf(prompt) > 0 ? ` (${Math.round((prompt.cached / inputOf(prompt)) * 100)}% cached)` : ''
                }`,
                `wrote ${compact(prompt.output)}`,
                contextDelta !== null ? `context ${contextDelta >= 0 ? '+' : ''}${compact(contextDelta)}` : null,
              ]
                .filter(part => part !== null)
                .join(' · ')}
            </Text>
          </Box>
        )}
      </Box>
    )

    // The session's cost by model: one line when a single model did it all, else a row each.
    const modelsBlock = (() => {
      const rows = byModel.rows
      const only = rows.length === 1 ? rows[0] : undefined
      const guessed = byModel.isPriceGuessed ? (
        <Text key="price-guessed" size="footnote" dimColor italic wrap="wrap">
          A model with no known price is estimated at another model's rates.
        </Text>
      ) : null
      if (rows.length === 0) return null
      if (only !== undefined && only.model !== null) {
        return (
          <Box key="by-model" flexDirection="column">
            <Text size="footnote" tabular dimColor wrap="wrap">
              {`All on ${only.model} · ${usedBy(only)}`}
            </Text>
            {guessed}
          </Box>
        )
      }
      const tokenTotal = rows.reduce((n, r) => n + modelTokensOf(sumTokens(r.main, r.agent)), 0)
      const nameWidth = Math.min(12, Math.max(...rows.map(r => (r.model ?? 'Not split').length)))

      return (
        <Box key="by-model" flexDirection="column" marginTop={1}>
          <Text size="footnote" weight="semibold" dimColor>
            By model
          </Text>
          {rows.map((r, i) => {
            const name = r.model ?? 'Not split'
            const tokens = modelTokensOf(sumTokens(r.main, r.agent))
            const share = r.share ?? (tokenTotal > 0 ? tokens / tokenTotal : 0)
            const percent = Math.round(share * 100)
            const figure = r.costUsd !== null ? promptCost(r.costUsd) : `${compact(tokens)} tokens`
            const note =
              r.model === null
                ? 'compaction, side calls, earlier runs'
                : `${usedBy(r)}${r.costUsd !== null ? ` · ${compact(tokens)} tokens` : ''}`

            return (
              <Box key={`model-${name.replace(/[^A-Za-z0-9]/g, '-')}`} flexDirection="column">
                <Box flexDirection="row" gap={1}>
                  <Text mono dimColor>
                    {(name.length > nameWidth ? `${name.slice(0, nameWidth - 1)}…` : name).padEnd(nameWidth)}
                  </Text>
                  {bar(percent, 10, r.model === null ? 'inactive' : (MODEL_COLORS[i % MODEL_COLORS.length] ?? 'claude'))}
                  <Text bold tabular>
                    {figure}
                  </Text>
                  <Text dimColor tabular>{`${percent}%`}</Text>
                </Box>
                <Text size="footnote" tabular dimColor wrap="truncate-end">
                  {`  ${note}`}
                </Text>
              </Box>
            )
          })}
          {guessed}
        </Box>
      )
    })()

    // The session in a few words; its totals and the cost by model behind Details.
    const sessionBlock = (
      <Box key="session" flexDirection="column" {...cardProps}>
        {heading('This session', costUsd !== null ? `~${usd(costUsd)}` : undefined)}
        {promptLine}
        <Text size="footnote" tabular dimColor wrap="wrap">
          {[
            totals.prompts > 0 || prompt !== null ? `${totals.prompts} ${totals.prompts === 1 ? 'prompt' : 'prompts'}` : null,
            model !== null ? modelLabel(model) : null,
            cache === null
              ? null
              : isCacheWarm
                ? cacheLeft !== null && cacheLeft > 0
                  ? `cache warm for ${duration(cacheLeft)}`
                  : 'cache warm'
                : 'cache cold',
          ]
            .filter(part => part !== null)
            .join(' · ')}
        </Text>
        {sessionDetails ? (
          <Box key="session-more" flexDirection="column" marginTop={1}>
            <Text size="footnote" tabular dimColor wrap="wrap">
              {[
                `Read ${compact(totalIn)} · wrote ${compact(totals.output)} in all`,
                prompt !== null && prompt.requests !== null
                  ? `${prompt.requests} ${prompt.requests === 1 ? 'request' : 'requests'} in the ${isRunning ? 'running' : 'last'} prompt`
                  : null,
              ]
                .filter(part => part !== null)
                .join(' · ')}
            </Text>
            {modelsBlock}
          </Box>
        ) : null}
        <Box flexDirection="row" gap={1} marginTop={1}>
          <Button
            key="session-details"
            label={sessionDetails ? 'Hide details' : 'Details'}
            variant="secondary"
            onPress={() => flipSessionDetails($)}
          />
          <Button key="save-report" label="Save report" variant="secondary" onPress={() => saveReportNow()} />
        </Box>
        {/* A file: link opens on every surface in Markdown, where a Link takes only https. */}
        {lastReport !== null ? (
          <Markdown
            key="open-report"
            dimColor
            text={`[Open the ${clockTime(lastReport.at)} report](${fileUrl(lastReport.path)})`}
          />
        ) : null}
      </Box>
    )

    // The Context tab: the /context categories, then the tool calls and results that fill the
    // conversation, heaviest first, so it's clear what compacting would clear.
    const contextViewSelect = choice(
      'context-view',
      [
        { value: 'now', label: 'In context now' },
        { value: 'session', label: 'Whole session' },
      ],
      contextView,
      value => showContextView($, value === 'session' ? 'session' : 'now'),
    )

    const sessionSection = () => {
      const t = sessionTools
      if (t === null || (t.calls === 0 && t.agents.calls === 0)) {
        return (
          <Box key="session-tools" flexDirection="column" {...cardProps}>
            {heading('Whole session')}
            <Text dimColor italic wrap="wrap">
              No tool calls yet this session
            </Text>
          </Box>
        )
      }
      const { tools, targets } = rankedTally(t)
      const named = tools.slice(0, 4)
      const others = tools.slice(4)
      const othersTokens = others.reduce((n, x) => n + x.tokens, 0)
      const byTool = [
        ...named.map(x => `${toolName(x.tool)} ${compact(x.tokens)}`),
        ...(others.length > 0 ? [`${others.length} more ${compact(othersTokens)}`] : []),
      ].join(' · ')
      const notes = [
        t.compactions > 0
          ? `${t.compactions === 1 ? 'A compaction' : `${t.compactions} compactions`} cleared ${compact(t.cleared)} of this. Dimmed entries are no longer in the context.`
          : t.calls > 0
            ? 'Nothing has been compacted yet, so all of this is still in the context.'
            : null,
        t.isSeeded ? `Counting began at ${clockTime(t.since)}, from what the context held then.` : null,
        t.agents.calls > 0
          ? `Subagents' own tools read another ${compact(t.agents.tokens)} in ${t.agents.calls} ${t.agents.calls === 1 ? 'call' : 'calls'}, outside this conversation.`
          : null,
        'Sizes are estimates, at about 4 characters per token.',
      ].filter((n): n is string => n !== null)

      return (
        <Box key="session-tools" flexDirection="column" gap={1} {...cardProps}>
          <Box key="session-calls" flexDirection="column">
            {heading(
              'Whole session',
              `${compact(t.tokens)} · ${t.calls} ${t.calls === 1 ? 'call' : 'calls'} · since ${clockTime(t.since)}`,
            )}
            {t.calls === 0 ? (
              <Text dimColor italic wrap="wrap">
                No tool calls in this conversation yet
              </Text>
            ) : (
              <Box flexDirection="column">
                <Text size="footnote" tabular dimColor wrap="wrap">
                  {byTool}
                </Text>
                <Box key="session-items" flexDirection="column" marginTop={1}>
                  {targets.slice(0, ITEMS_SHOWN).map((item, i) => {
                    const name = toolName(item.tool)
                    const isCleared = item.cleared >= item.tokens
                    const times =
                      item.count > 1 ? (isScreenReader ? ` · ${item.count} times` : ` ×${item.count}`) : ''
                    const gone = isCleared && isScreenReader ? ' · cleared' : ''
                    const room = Math.max(8, cells - 7 - name.length - times.length - gone.length)
                    const label = fitLabel(item.label, room, PATH_TOOLS.has(item.tool))

                    return (
                      <Box key={`session-item-${i}`} flexDirection="row" gap={1}>
                        <Text mono tabular bold={!isCleared} dimColor={isCleared}>
                          {compact(item.tokens).padStart(5)}
                        </Text>
                        <Text wrap="truncate-end" dimColor={isCleared}>
                          <Text dimColor>{name}</Text>
                          {label !== '' ? <Text>{` ${label}`}</Text> : null}
                          {times !== '' ? <Text dimColor>{times}</Text> : null}
                          {gone !== '' ? <Text dimColor>{gone}</Text> : null}
                        </Text>
                      </Box>
                    )
                  })}
                </Box>
              </Box>
            )}
          </Box>
          <Box key="session-notes" flexDirection="column">
            {notes.map((note, i) => (
              <Text key={`session-note-${i}`} size="footnote" dimColor wrap="wrap">
                {note}
              </Text>
            ))}
          </Box>
        </Box>
      )
    }

    const contentsSection = () => {
      if (contents === null) {
        return (
          <Box key="contents" flexDirection="column" {...cardProps}>
            {heading('What fills the context')}
            <Text dimColor italic>
              Measuring…
            </Text>
          </Box>
        )
      }
      // Each row's share of what's in use, so the rows compare at a glance however full it is.
      const inUse = contents.total ?? contents.rows.reduce((n, r) => n + r.tokens, 0)
      const nameWidth = Math.min(16, Math.max(8, ...contents.rows.map(r => r.name.length)))
      // These rows count against the compaction window, which can be smaller than the model's:
      // where auto-compact falls is given as a share of the same window.
      const contentsCompactText =
        fill !== null && fill.compactAt !== null && contents.window !== null && contents.window > 0
          ? ` · compacts at ${Math.round((fill.compactAt / contents.window) * 100)}%`
          : compactPercentText
      const toolShare =
        contents.total !== null && contents.total > 0 ? Math.round((contents.toolTokens / contents.total) * 100) : null
      const named = contents.tools.slice(0, 4)
      const others = contents.tools.slice(4)
      const othersTokens = others.reduce((n, t) => n + t.tokens, 0)
      const byTool = [
        ...named.map(t => `${toolName(t.tool)} ${compact(t.tokens)}`),
        ...(others.length > 0 ? [`${others.length} more ${compact(othersTokens)}`] : []),
      ].join(' · ')

      return (
        <Box key="contents" flexDirection="column" gap={1} {...cardProps}>
          <Box key="rows" flexDirection="column">
            {heading(
              'What fills the context',
              contents.total !== null && contents.window !== null
                ? `${compact(contents.total)} of ${compact(contents.window)}`
                : undefined,
            )}
            {contents.rows.map(r => (
              <Box key={`row-${r.name}`} flexDirection="row" gap={1}>
                <Text mono dimColor wrap="truncate-end">
                  {r.name.slice(0, nameWidth).padEnd(nameWidth)}
                </Text>
                <Text mono tabular>
                  {compact(r.tokens).padStart(5)}
                </Text>
                {bar(
                  inUse > 0 ? (r.tokens / inUse) * 100 : 0,
                  Math.max(4, cells - nameWidth - 7),
                  r.name === 'Tool use' ? 'claude' : 'subtle',
                )}
              </Box>
            ))}
            {contents.free !== null ? (
              <Text size="footnote" tabular dimColor wrap="wrap">
                {`${compact(contents.free)} free${contentsCompactText ?? ''}`}
              </Text>
            ) : null}
          </Box>
          <Box key="tool-results" flexDirection="column">
            {heading(
              'Largest tool results',
              contents.calls > 0
                ? `${compact(contents.toolTokens)} · ${contents.calls} ${contents.calls === 1 ? 'call' : 'calls'}`
                : undefined,
            )}
            {contents.calls === 0 ? (
              <Text dimColor italic wrap="wrap">
                No file reads or command output in the context yet
              </Text>
            ) : (
              <Box flexDirection="column">
                <Text size="footnote" tabular dimColor wrap="wrap">
                  {byTool}
                </Text>
                <Box key="items" flexDirection="column" marginTop={1}>
                  {contents.items.slice(0, ITEMS_SHOWN).map((item, i) => {
                    const name = toolName(item.tool)
                    const times =
                      item.count > 1 ? (isScreenReader ? ` · ${item.count} times` : ` ×${item.count}`) : ''
                    const room = Math.max(8, cells - 7 - name.length - times.length)
                    const label = fitLabel(item.label, room, PATH_TOOLS.has(item.tool))

                    return (
                      <Box key={`item-${i}`} flexDirection="row" gap={1}>
                        <Text mono tabular bold>
                          {compact(item.tokens).padStart(5)}
                        </Text>
                        <Text wrap="truncate-end">
                          <Text dimColor>{name}</Text>
                          {label !== '' ? <Text>{` ${label}`}</Text> : null}
                          {times !== '' ? <Text dimColor>{times}</Text> : null}
                        </Text>
                      </Box>
                    )
                  })}
                </Box>
              </Box>
            )}
          </Box>
          {contents.calls > 0 && !isRunning ? (
            <Box key="compact-hint" flexDirection="column" gap={1}>
              <Text size="footnote" dimColor wrap="wrap">
                {`${toolShare !== null ? `Tool use is ${toolShare}% of the context. ` : ''}Compacting swaps the conversation for a short summary, which clears these.`}
              </Text>
            </Box>
          ) : null}
        </Box>
      )
    }

    const tabBar = (
      <Box key="tabs" flexDirection="row" gap={1}>
        {TABS.map(t => (
          <Button
            key={`tab-${t.id}`}
            label={isScreenReader && t.id === tab ? `${t.label}, selected` : t.label}
            hotkey={t.hotkey}
            variant={t.id === tab ? 'primary' : undefined}
            plain={t.id === tab ? undefined : true}
            dimColor={t.id !== tab}
            onPress={() => showTab($, t.id)}
          />
        ))}
      </Box>
    )

    return (
      <Box flexDirection="column" gap={1}>
        {tabBar}
        {statusLine}
        {tab === 'context' ? (
          <Box key="tab-context" flexDirection="column" gap={1}>
            {contextViewSelect}
            {contextView === 'session' ? sessionSection() : contentsSection()}
          <Box key="controls" flexDirection="column" gap={1} {...cardProps}>
            {heading('Compaction')}
            {controls.autoCompact !== null ? (
              <Box flexDirection="row" gap={1}>
                <Text>Auto-compact</Text>
                <Button
                  key="auto-on"
                  label={controls.autoCompact ? '● On' : 'On'}
                  variant={controls.autoCompact ? 'primary' : 'secondary'}
                  onPress={() => setConfig('autoCompact', true)}
                />
                <Button
                  key="auto-off"
                  label={controls.autoCompact ? 'Off' : '● Off'}
                  variant={controls.autoCompact ? 'secondary' : 'primary'}
                  onPress={() => setConfig('autoCompact', false)}
                />
              </Box>
            ) : (
              <Text dimColor>Auto-compact isn't in this session's settings.</Text>
            )}
            {controls.window !== null && controls.windowOptions.length > 0 ? (
              controls.isWindowLocked ? (
                row('Window', windowLabel(controls.window), 'locked by your settings')
              ) : (
                <Select
                  key="window"
                  label="Compact window"
                  value={controls.window}
                  options={controls.windowOptions.map(o => ({ value: o, label: windowLabel(o) }))}
                  onSelect={value => setConfig('autoCompactWindow', value)}
                />
              )
            ) : null}
            <Button
              key="compact-now"
              label={isRunning ? 'Compact now (after this prompt)' : 'Compact now'}
              dimColor={isRunning}
              onPress={() => (isRunning ? $.ui.toast('Wait for the prompt to finish') : compactNow())}
            />
          </Box>
          </Box>
        ) : tab === 'history' ? (
          <Box key="tab-history" flexDirection="column" gap={1}>
            {historySection()}
            {recapSection()}
            {exportSection()}
          </Box>
        ) : tab === 'settings' ? (
          <Box key="tab-settings" flexDirection="column" gap={1}>
            {choice(
              'settings-section',
              [
                { value: 'alerts', label: 'Alerts' },
                { value: 'reminders', label: 'Reminders' },
                { value: 'budgets', label: 'Budgets' },
                { value: 'display', label: 'Display' },
              ],
              settingsSection,
              value =>
                showSettingsSection(
                  $,
                  value === 'reminders' || value === 'budgets' || value === 'display' ? value : 'alerts',
                ),
            )}
            {settingsSection === 'reminders'
              ? remindersSection()
              : settingsSection === 'budgets'
                ? budgetSection()
                : settingsSection === 'display'
                  ? displaySection()
                  : alertsSection()}
          </Box>
        ) : (
          <Box key="tab-now" flexDirection="column" gap={1}>
            {contextBlock}
            {limitsBlock}
            {budgetBlock}
            {backgroundSection()}
            {sessionBlock}
          </Box>
        )}
      </Box>
    )
  })
}
