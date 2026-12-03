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

/** What one prompt on the main conversation used, live while it runs. */
export type PromptUsage = {
  turnId: string
  startedAt: number
  /** null while the prompt is still running. */
  endedAt: number | null
  /** Model requests the prompt made so far. */
  requests: number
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
  isAborted: boolean
  /** The session's cost estimate when the prompt started, in USD. */
  costStart: number | null
  /** What the prompt added to the cost estimate, once it ends. */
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

declare module 'claude-code' {
  interface PluginState {
    'usage-band': {
      fill: Shaped<Fill | null>
      planLimits: Shaped<Limit[]>
      current: Shaped<PromptUsage | null>
      last: Shaped<PromptUsage | null>
      promptRows: Shaped<PromptRow[]>
      totals: Shaped<Totals>
      costUsd: number | null
      cache: Shaped<Cache | null>
      model: string | null
      controls: Shaped<Controls>
      tick: number
      paneOpen: boolean
    }
  }
}
