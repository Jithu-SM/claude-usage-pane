/** One row of the context breakdown, as /context names it. */
export type Category = { name: string; tokens: number; isFree: boolean }

/** The live context window. */
export type Fill = {
  /** Tokens in the window after the last response; null before the first. */
  tokens: number | null
  /** The model's context window, in tokens. */
  window: number
  /** tokens / window as a whole percentage; null before the first response. */
  percent: number | null
  /** The token count where auto-compaction runs; null when off or unknown. */
  compactAt: number | null
  /** The window by category, heaviest first (a local estimate). */
  categories: Category[]
}

/** One plan rate-limit window: `five_hour`, `seven_day`, ... */
export type Limit = { kind: string; percentUsed: number; resetsAt: string | null }

/** One plan window's readings, kept to work out the pace it's being used at. */
export type LimitTrack = {
  /** When the window resets, in ms; a reset that moves means a new window. */
  resetsAt: number | null
  /**
   * Each time the share used moved, oldest first: when it moved there, and when this session
   * last read that figure (absent in readings kept before v1.7.2: take it as `at`).
   */
  samples: { at: number; percent: number; seen?: number }[]
  /** The forecast alert has fired for this window. */
  forecastAlerted: boolean
}

/** What one prompt on the main conversation used, live while it runs. */
export type PromptUsage = {
  turnId: string
  /** The prompt's first line, cut short, or "Task notice"; absent for prompts sent before v0.14.0. */
  text?: string | null
  startedAt: number
  /** null while the prompt is still running. */
  endedAt: number | null
  /** Model requests the prompt made so far; null for one rebuilt after a reload, which only its sum shows. */
  requests: number | null
  /** Uncached input tokens. */
  input: number
  /** Input tokens written to the prompt cache. */
  cacheWrite: number
  /** Input tokens the prompt cache served. */
  cached: number
  output: number
  contextStart: number | null
  contextEnd: number | null
  model: string | null
  /** Its tokens by the model that answered (API model id); absent for prompts sent before v0.15.0. */
  models?: Record<string, ModelTokens>
  isAborted: boolean
  /** The session's cost estimate when the prompt started, in USD. */
  costStart: number | null
  /** What the session's agents had cost when the prompt started; absent before v0.15.0. */
  agentCostStart?: number | null
  /** The agents already at work when the prompt started, by id, with what each had cost then. Absent before v1.7.26. */
  agentsAtStart?: Record<string, number>
  /**
   * What the prompt added to the cost estimate, once it ends: its own subagents included, less what
   * agents already at work when it started spent meanwhile.
   */
  costUsd: number | null
}

/** A finished prompt with a row of its own in the transcript (`$.ui.place`). */
export type PromptRow = {
  /** The placed row's id. */
  id: string
  prompt: PromptUsage
  /** The context window when the prompt ended, for its percentage. */
  window: number | null
}

/** Sums over the session's finished prompts. */
export type Totals = { prompts: number; input: number; cached: number; output: number }

/** The main conversation's prompt cache. */
export type Cache = { isWarm: boolean; expiresAt: number | null; ttl: string }

/** The auto-compact settings as the /config menu has them. */
export type Controls = {
  /** null where the menu has no such row. */
  autoCompact: boolean | null
  window: string | null
  windowOptions: string[]
  isWindowLocked: boolean
}

/** A subagent or teammate, as `$.agent.list()` last gave it. Kept after the engine drops it. */
export type BgAgent = {
  id: string
  description: string
  /** Its agent type: `Explore`, `general-purpose`, ... */
  type: string
  /** pending, running, waiting, idle, completed, failed or killed. */
  status: string
  /** Its latest progress summary, else its description. */
  label: string
  startTime: number
  /** When it was first seen finished; null while it runs, or if it was first seen finished. */
  endedAt: number | null
  /** Its latest request's input plus all its output, as the task list shows. */
  tokens: number
  /** Its model's context window; null when unknown. */
  window: number | null
  /** Its last token readings, about five seconds apart. */
  samples: number[]
  costUsd: number | null
  model: string | null
  /** Its tokens by the model that answered each request; absent for agents seen before v0.15.0. */
  models?: Record<string, ModelTokens>
  /**
   * Set on the one entry that stands for the agents trimmed from the list: how many, and how many
   * of them each model answered, and their ids, so the engine's list doesn't add them again. Its
   * tokens, cost and models are theirs together.
   */
  earlier?: { count: number; byModel: Record<string, number>; ids: string[] }
}

/** A background shell, monitor or workflow, tracked from the tool call that started it. */
export type BgTask = {
  id: string
  /** shell, monitor, workflow, remote_agent, ... */
  type: string
  /** running, completed, failed, killed, or what its notice said. */
  status: string
  description: string
  command: string | null
  name: string | null
  startedAt: number | null
  endedAt: number | null
  /** When a monitor stops by itself; null when it doesn't. */
  expiresAt: number | null
  /** A shell's output file, and its size in bytes when last checked. */
  outputPath: string | null
  outputBytes: number | null
  /** Notices it sent into the conversation, and their length in characters. */
  notices: number
  noticeChars: number
  /** Tokens a workflow's own agents used (input, cache and output). */
  agentTokens: number
  /** The replies Claude wrote to handle its notices. */
  handled: Handled
}

/** What the replies to a task's notices used: its share when one reply handled several. */
export type Handled = { replies: number; input: number; output: number; costUsd: number }

/** A scheduled wake-up of this session (CronCreate, ScheduleWakeup, /loop). */
export type Wakeup = {
  id: string
  /** "every weekday at 9:00", or the cron expression. */
  schedule: string
  recurring: boolean
  prompt: string
  /** The next fire time, when known. */
  at: number | null
}

export type Background = { tasks: BgTask[]; wakeups: Wakeup[] }

/** When to raise a usage alert; saved across sessions. null turns that alert off. */
export type AlertSettings = {
  /** Context fill, in percent. */
  context: number | null
  /** A plan limit's share used, in percent. */
  limit: number | null
  /** One prompt's cost estimate, in USD. */
  promptCost: number | null
  /** Minutes before a plan limit runs out, at the current pace. */
  forecast: number | null
  /** Play a chime with each alert. */
  sound: boolean
  /** Also raise a system notification. */
  notify: boolean
  /** Remind when a plan limit resets, if it passed this share (in percent); null: never. */
  limitReset: number | null
  /** Remind before the prompt cache expires: never, only once you've left the session, or always. */
  cacheReminder: CacheReminder
  /** Send reminders as system notifications, not only in the session. */
  remindNotify: boolean
  /** A heads-up before a big prompt, or a question at Enter. */
  bigPrompt: BigPromptMode
  /** Where a prompt counts as big: its share of the context window, in percent. */
  bigPromptShare: 5 | 10 | 20
}

export type CacheReminder = 'off' | 'away' | 'always'

export type BigPromptMode = 'off' | 'warn' | 'ask'

export type RaisedAlert = { text: string; tone: 'warning' | 'error' | 'reminder'; at: number }

/** The last usage report saved this session. */
export type SavedReport = { path: string; at: number }

/** Where a bar turns amber, then red, in percent. */
export type WarnLevels = { amber: number; red: number }

/** What shows outside the pane, and where the bars warn; saved for every session. */
export type DisplaySettings = {
  /** The usage line under each prompt's reply and under each finished task's notice. */
  transcriptLines: boolean
  /** The Usage chip beside the message box. */
  chip: boolean
  /** The context bar's levels; null: just before auto-compact (15 and 5 points ahead of it). */
  contextWarn: WarnLevels | null
  /** The plan limit bars' levels. */
  limitWarn: WarnLevels
  /** Last week's recap in one line, on the first session of each week. */
  weeklyRecap: boolean
  /** Context and the 5-hour limit in the terminal's status line. */
  statusLine: boolean
}

/** Which alerts have fired this session; each re-arms once its figure drops back. */
export type AlertState = {
  contextFired: boolean
  /** The plan limits (five_hour, seven_day, ...) already alerted. */
  limitsFired: string[]
  recent: RaisedAlert[]
  /** How many alerts were raised this session; the list keeps the last few. Absent before v1.7.17. */
  raised?: number
}

/** One project's usage on one day: tokens read fresh, read from cache and written, and cost. */
export type DayUsage = { input: number; cached: number; output: number; costUsd: number; prompts: number }

/** Usage kept across sessions: local date (YYYY-MM-DD) → project folder → usage. */
export type History = Record<string, Record<string, DayUsage>>

/** This session's usage not yet written to the shared history. */
export type HistoryPending = DayUsage & {
  /** The session's cost estimate when its cost was last counted; null before a reading. */
  costMark: number | null
  /** When the history was last written or read. */
  syncedAt: number
}

/** What the history chart's bars measure. */
export type HistoryMetric = 'tokens' | 'cost'

/** What budgets are counted in: the cost estimate, or tokens (input, cached and output). */
export type BudgetMeasure = 'cost' | 'tokens'

/** A day's and a week's budget, in USD or tokens; null: none. */
export type BudgetPair = { daily: number | null; weekly: number | null }

/** One scope's budgets, kept for each measure so switching back restores them. */
export type BudgetAmounts = { cost: BudgetPair; tokens: BudgetPair }

/** Daily and weekly budgets, saved for every session. */
export type BudgetSettings = {
  measure: BudgetMeasure
  /** Across every project. */
  all: BudgetAmounts
  /** Each project's own, by project folder. */
  projects: Record<string, BudgetAmounts>
}

/** What the history chart's bars are split by: each project, or each model. */
export type HistorySplit = 'project' | 'model'

/**
 * Usage by model kept across sessions: local date (YYYY-MM-DD) → project folder → model id
 * (as the API names it) → usage, its `prompts` always 0. Kept apart from History, which an
 * older version of the mod rewrites whole.
 */
export type ModelHistory = Record<string, Record<string, Record<string, DayUsage>>>

/** This session's usage by model not yet written to the shared model history. */
export type ModelsPending = {
  /** Model id → usage. */
  models: Record<string, DayUsage>
  /** Each agent's cost as last counted, so each rise in it is counted once. */
  agentCosts: Record<string, number>
}

/** Tokens one model handled, and how many requests it answered. */
export type ModelTokens = { input: number; cacheWrite: number; cached: number; output: number; requests: number }

/** The main conversation's spend on one model: its tokens and its share of the cost estimate. */
export type ModelSpend = ModelTokens & { costUsd: number }

/** The main conversation's spend by model (API model id), over its finished prompts. */
export type MainModels = {
  models: Record<string, ModelSpend>
  /** The session's cost estimate when last counted; a lower one means it started over. */
  costMark: number | null
}

/** One row of the cost by model: a model, or the part the estimate doesn't split. */
export type ModelRow = {
  /** The model's name as shown ("Opus 5.5"); null for the part not split by model. */
  model: string | null
  /** Its cost estimate in USD; null when the session has no estimate. */
  costUsd: number | null
  /** Its share of the session's cost, 0 to 1; null without an estimate. */
  share: number | null
  /** Tokens it handled for the main conversation, and for agents. */
  main: ModelTokens
  agent: ModelTokens
  /** How many agents it answered for. */
  agents: number
}

/** The session's cost split by model, costliest first. */
export type ModelBreakdown = {
  rows: ModelRow[]
  /** The session's cost estimate; null when there is none. */
  totalUsd: number | null
  /** The estimate includes a model with no known price, charged at another model's rates. */
  isPriceGuessed: boolean
}

/** The pane's tabs: live figures, what fills the context, the 7-day history, and settings. */
export type PaneTab = 'now' | 'context' | 'history' | 'settings'

/** One row of what fills the context: a /context category, or a kind of message. */
export type ContextRow = { name: string; tokens: number }

/** Tool calls and results to one target (a file, a command, a search), grouped. */
export type ContextItem = {
  /** The tool, as the call names it (`Read`, `mcp__server__tool`). */
  tool: string
  /** What it was called on: a path, a command, a search. */
  label: string
  /** Estimated tokens of the calls and their results together. */
  tokens: number
  /** How many calls it groups. */
  count: number
}

/** One tool's share of the context, all its calls together. */
export type ToolShare = { tool: string; tokens: number; count: number }

/** What the context holds, measured from the live conversation. */
export type ContextContents = {
  /** When it was measured. */
  at: number
  /** Tokens in the context and the window they're measured against, as /context counts them. */
  total: number | null
  window: number | null
  /** Room left before the window is full. */
  free: number | null
  /** The /context categories, with Messages split by kind; heaviest first. */
  rows: ContextRow[]
  /** Every tool call and result in the context. */
  toolTokens: number
  calls: number
  tools: ToolShare[]
  /** The heaviest targets first. */
  items: ContextItem[]
}

/** One tool's calls over the whole session. */
export type ToolTally = {
  tool: string
  /** Estimated tokens of its calls and their results. */
  tokens: number
  count: number
  /** How much of `tokens` a compaction has cleared from the context. */
  cleared: number
}

/** Calls to one target (a file, a command, a search) over the whole session. */
export type TargetTally = ToolTally & { label: string }

/** Tool use over the whole session, counted as each call finishes and kept with the conversation. */
export type SessionTools = {
  /** When counting began. */
  since: number
  /** Counting began mid-session, from what the context held then. */
  isSeeded: boolean
  /** The main conversation's calls. */
  calls: number
  tokens: number
  /** Tokens compactions have cleared from the context, and how many there were. */
  cleared: number
  compactions: number
  tools: ToolTally[]
  /** The heaviest targets. */
  targets: TargetTally[]
  /** Subagents' own calls, which ran in their own contexts. */
  agents: { calls: number; tokens: number }
}

/** What the Context tab shows: the context now, or tool use over the whole session. */
export type ContextView = 'now' | 'session'

/** The part of the Settings tab on screen. */
export type SettingsSection = 'alerts' | 'reminders' | 'budgets' | 'display'

declare module 'claude-code' {
  interface PluginState {
    'usage-pane': {
      history: Shaped<History>
      historyPending: Shaped<HistoryPending>
      historyMetric: HistoryMetric
      historySplit: HistorySplit
      budgets: Shaped<BudgetSettings>
      modelHistory: Shaped<ModelHistory>
      modelsPending: Shaped<ModelsPending>
      paneTab: PaneTab
      contents: Shaped<ContextContents | null>
      fill: Shaped<Fill | null>
      planLimits: Shaped<Limit[]>
      limitTracks: Shaped<Record<string, LimitTrack>>
      current: Shaped<PromptUsage | null>
      last: Shaped<PromptUsage | null>
      promptRows: Shaped<PromptRow[]>
      agents: Shaped<BgAgent[]>
      background: Shaped<Background>
      alertSettings: Shaped<AlertSettings>
      alertState: Shaped<AlertState>
      display: Shaped<DisplaySettings>
      lastReport: Shaped<SavedReport | null>
      lastExport: Shaped<SavedReport | null>
      draftTokens: number | null
      sessionTools: Shaped<SessionTools | null>
      contextView: ContextView
      settingsSection: SettingsSection
      /** Whether the This session card shows its details: requests, totals, cost by model. */
      sessionDetails: boolean
      totals: Shaped<Totals>
      costUsd: number | null
      costGuessed: boolean
      mainModels: Shaped<MainModels>
      cache: Shaped<Cache | null>
      model: string | null
      controls: Shaped<Controls>
      tick: number
      paneOpen: boolean
      /** Closed by the person (or the chip, menu or command for them): a reload leaves it closed. */
      paneClosed: boolean
    }
  }
}
