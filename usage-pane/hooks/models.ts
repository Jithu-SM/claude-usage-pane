import type {
  BgAgent,
  MainModels,
  ModelBreakdown,
  ModelRow,
  ModelSpend,
  ModelTokens,
  PromptUsage,
} from '../types'
import { modelLabel } from './format'

// The session's cost by model. Dollars are the engine's own estimate (what /cost totals),
// never priced here: each agent's cost is the engine's figure for it, and each prompt's
// rise in the estimate, less what agents added meanwhile, goes to the model that answered.
// What neither covers stays in one "not split" row, so the rows add up to the session total.

export const NO_TOKENS: ModelTokens = { input: 0, cacheWrite: 0, cached: 0, output: 0, requests: 0 }
export const NO_MAIN_MODELS: MainModels = { models: {}, costMark: null }

/** Below this a remainder is rounding, not spend. */
const CENT = 0.005

/** One API response's counts, as a turn step or an agent's usage reports them. */
type Counts = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
  model: string
}

export function sumTokens(a: ModelTokens, b: ModelTokens): ModelTokens {
  return {
    input: a.input + b.input,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    cached: a.cached + b.cached,
    output: a.output + b.output,
    requests: a.requests + b.requests,
  }
}

/** Every token, read fresh, written to the cache, read from it, or written out. */
export function tokensOf(t: ModelTokens): number {
  return t.input + t.cacheWrite + t.cached + t.output
}

/** Adds one response's counts under the model that answered it. */
export function addCounts(
  models: Readonly<Record<string, ModelTokens>> | undefined,
  u: Counts,
): Record<string, ModelTokens> {
  const was = models?.[u.model] ?? NO_TOKENS

  return {
    ...models,
    [u.model]: {
      input: was.input + u.input_tokens,
      cacheWrite: was.cacheWrite + u.cache_creation_input_tokens,
      cached: was.cached + u.cache_read_input_tokens,
      output: was.output + u.output_tokens,
      requests: was.requests + 1,
    },
  }
}

/** An agent's requests, by the model that answered each. */
export function modelsOfUsage(usage: readonly Counts[] | undefined): Record<string, ModelTokens> {
  let models: Record<string, ModelTokens> = {}
  for (const u of usage ?? []) models = addCounts(models, u)

  return models
}

/**
 * How heavily a model's tokens weigh when one figure is split between models: in units of
 * a fresh input token. Every Claude model prices a cache write at 1.25 of those, a cache
 * read at a tenth and an output token at five.
 */
export function weightOf(t: ModelTokens): number {
  return t.input + t.cacheWrite * 1.25 + t.cached * 0.1 + t.output * 5
}

/** Splits `usd` between the models by their tokens' weight; all of it to one model alone. */
export function splitCost(models: Readonly<Record<string, ModelTokens>>, usd: number): Record<string, number> {
  const ids = Object.keys(models)
  const only = ids.length === 1 ? ids[0] : undefined
  if (only !== undefined) return { [only]: usd }
  const weights = ids.map(id => weightOf(models[id] ?? NO_TOKENS))
  const total = weights.reduce((n, w) => n + w, 0)

  return Object.fromEntries(ids.map((id, i) => [id, total > 0 ? (usd * (weights[i] ?? 0)) / total : usd / ids.length]))
}

/** A prompt's tokens by model; one from before v0.15.0 knows only its last model. */
export function promptModels(p: PromptUsage): Record<string, ModelTokens> {
  if (p.models !== undefined && Object.keys(p.models).length > 0) return p.models
  if (p.model === null) return {}

  return {
    [p.model]: { input: p.input, cacheWrite: p.cacheWrite, cached: p.cached, output: p.output, requests: p.requests ?? 0 },
  }
}

/** The id of the entry that stands for agents trimmed from the list. */
export const EARLIER_AGENTS = 'earlier-agents'

/** How many agents the list stands for: those listed, and those folded into the earlier entry. */
export function agentCount(agents: readonly BgAgent[]): number {
  return agents.reduce((n, a) => n + (a.earlier?.count ?? 1), 0)
}

/** Folds trimmed agents into the entry for earlier ones, so their count, tokens and cost stay. */
export function foldEarlier(earlier: BgAgent | undefined, dropped: readonly BgAgent[]): BgAgent {
  let models: Record<string, ModelTokens> = { ...(earlier?.models ?? {}) }
  const byModel: Record<string, number> = { ...(earlier?.earlier?.byModel ?? {}) }
  const ids = [...(earlier?.earlier?.ids ?? [])]
  let count = earlier?.earlier?.count ?? 0
  let tokens = earlier?.tokens ?? 0
  let costUsd = earlier?.costUsd ?? null
  let startTime = earlier?.startTime ?? Number.POSITIVE_INFINITY
  let endedAt = earlier?.endedAt ?? null
  for (const a of dropped) {
    count += a.earlier?.count ?? 1
    ids.push(...(a.earlier?.ids ?? [a.id]))
    tokens += a.tokens
    if (a.costUsd !== null) costUsd = (costUsd ?? 0) + a.costUsd
    startTime = Math.min(startTime, a.startTime)
    if (a.endedAt !== null) endedAt = Math.max(endedAt ?? 0, a.endedAt)
    for (const [id, used] of Object.entries(a.models ?? {})) {
      models = { ...models, [id]: sumTokens(models[id] ?? NO_TOKENS, used) }
      byModel[id] = (byModel[id] ?? 0) + (a.earlier?.byModel[id] ?? 1)
    }
  }

  return {
    id: EARLIER_AGENTS,
    description: `${count} earlier ${count === 1 ? 'agent' : 'agents'}`,
    type: 'earlier',
    status: 'completed',
    label: '',
    startTime: Number.isFinite(startTime) ? startTime : 0,
    endedAt,
    tokens,
    window: null,
    samples: [],
    costUsd,
    model: null,
    models,
    earlier: { count, byModel, ids },
  }
}

/** What the session's agents have cost, all together. */
export function agentCostOf(agents: readonly BgAgent[]): number {
  return agents.reduce((n, a) => n + (a.costUsd ?? 0), 0)
}

/**
 * What a prompt cost the main conversation: the rise in the session's estimate while it ran,
 * less what agents added in that time. null when either isn't known.
 */
export function mainCostOf(
  costRise: number | null,
  agentCostStart: number | null | undefined,
  agentCostNow: number,
): number | null {
  if (costRise === null || agentCostStart === null || agentCostStart === undefined) return null

  return Math.max(0, costRise - Math.max(0, agentCostNow - agentCostStart))
}

/**
 * Adds a finished prompt to the main conversation's spend. `costNow` is the session's
 * estimate as it ended: lower than the last one counted means it started over (/clear).
 */
export function addPrompt(
  ledger: MainModels,
  prompt: PromptUsage,
  mainCost: number | null,
  costNow: number | null,
): MainModels {
  const isRestarted = costNow !== null && ledger.costMark !== null && costNow < ledger.costMark - 1e-6
  const models: Record<string, ModelSpend> = isRestarted ? {} : { ...ledger.models }
  const used = promptModels(prompt)
  const costs = mainCost !== null ? splitCost(used, mainCost) : {}
  for (const [id, t] of Object.entries(used)) {
    const was = models[id] ?? { ...NO_TOKENS, costUsd: 0 }
    models[id] = { ...sumTokens(was, t), costUsd: was.costUsd + (costs[id] ?? 0) }
  }

  return { models, costMark: costNow ?? ledger.costMark }
}

/** "Haiku 4.5", or a model alias capitalised ("Haiku"); null when unknown. */
export function modelName(model: string): string {
  const label = modelLabel(model)

  return label === model && !model.startsWith('claude-') ? `${model.charAt(0).toUpperCase()}${model.slice(1)}` : label
}

/** The model an agent ran on, by what answered its requests, else what it was started on. */
export function agentModelName(agent: Pick<BgAgent, 'model' | 'models'>): string | null {
  const names = [...new Set(Object.keys(agent.models ?? {}).map(modelName))]
  if (names.length > 0) return names.join(' + ')

  return agent.model !== null ? modelName(agent.model) : null
}

export type BreakdownInput = {
  main: MainModels
  /** The prompt still running: its tokens so far, and its cost so far. */
  current: PromptUsage | null
  agents: readonly BgAgent[]
  /** The session's cost estimate now; null where the host keeps none. */
  costUsd: number | null
  isPriceGuessed: boolean
}

type Tally = { main: ModelTokens; agent: ModelTokens; agentIds: Set<string>
  /** Agents of the earlier entry this model answered. */
  earlierAgents: number; costUsd: number }

/** The session's cost by model, costliest first, and what the estimate doesn't split. */
export function modelBreakdown(input: BreakdownInput): ModelBreakdown {
  const { costUsd } = input
  const tallies = new Map<string, Tally>()
  // The same model with and without a date in its id is one row.
  const tally = (id: string): Tally => {
    const name = modelName(id)
    const found = tallies.get(name)
    if (found !== undefined) return found
    const fresh: Tally = { main: NO_TOKENS, agent: NO_TOKENS, agentIds: new Set(), earlierAgents: 0, costUsd: 0 }
    tallies.set(name, fresh)

    return fresh
  }

  for (const [id, spend] of Object.entries(input.main.models)) {
    const t = tally(id)
    t.main = sumTokens(t.main, spend)
    t.costUsd += spend.costUsd
  }

  const agentCostNow = agentCostOf(input.agents)
  if (input.current !== null) {
    const used = promptModels(input.current)
    const start = input.current.costStart
    const rise = costUsd !== null && start !== null ? Math.max(0, costUsd - start) : null
    const cost = mainCostOf(rise, input.current.agentCostStart, agentCostNow)
    const costs = cost !== null ? splitCost(used, cost) : {}
    for (const [id, tokens] of Object.entries(used)) {
      const t = tally(id)
      t.main = sumTokens(t.main, tokens)
      t.costUsd += costs[id] ?? 0
    }
  }

  for (const agent of input.agents) {
    const used = agent.models ?? {}
    const costs = agent.costUsd !== null ? splitCost(used, agent.costUsd) : {}
    for (const [id, tokens] of Object.entries(used)) {
      const t = tally(id)
      t.agent = sumTokens(t.agent, tokens)
      if (agent.earlier !== undefined) t.earlierAgents += agent.earlier.byModel[id] ?? 0
      else t.agentIds.add(agent.id)
      t.costUsd += costs[id] ?? 0
    }
  }

  const rows: ModelRow[] = [...tallies.entries()]
    .filter(([, t]) => tokensOf(t.main) + tokensOf(t.agent) > 0 || t.costUsd > 0)
    .map(([name, t]) => ({
      model: name,
      costUsd: costUsd !== null ? t.costUsd : null,
      share: null,
      main: t.main,
      agent: t.agent,
      agents: t.agentIds.size + t.earlierAgents,
    }))
  rows.sort((a, b) =>
    costUsd !== null && Math.abs((b.costUsd ?? 0) - (a.costUsd ?? 0)) > 1e-9
      ? (b.costUsd ?? 0) - (a.costUsd ?? 0)
      : weightOf(sumTokens(b.main, b.agent)) - weightOf(sumTokens(a.main, a.agent)),
  )

  if (costUsd === null) return { rows, totalUsd: null, isPriceGuessed: input.isPriceGuessed }

  const split = rows.reduce((n, r) => n + (r.costUsd ?? 0), 0)
  const rest = costUsd - split
  if (rest >= CENT) {
    rows.push({ model: null, costUsd: rest, share: null, main: NO_TOKENS, agent: NO_TOKENS, agents: 0 })
  }
  // Agents kept from before a /clear can put the rows past the session's total.
  const whole = Math.max(costUsd, split)

  return {
    rows: rows.map(r => ({ ...r, share: whole > 0 ? (r.costUsd ?? 0) / whole : 0 })),
    totalUsd: costUsd,
    isPriceGuessed: input.isPriceGuessed,
  }
}

/** Where a row's tokens came from: "main + 2 agents", "main", "3 agents". */
export function usedBy(row: ModelRow): string {
  const agents = row.agents > 0 ? `${row.agents} ${row.agents === 1 ? 'agent' : 'agents'}` : ''
  const main = tokensOf(row.main) > 0 ? 'main' : ''
  if (main !== '' && agents !== '') return `${main} + ${agents}`

  return main !== '' ? 'main conversation' : agents
}
