import type { SessionTools, TargetTally, ToolTally } from '../types'
import { CHARS_PER_TOKEN, MEDIA_TOKENS } from './contents'

// Tool use over the whole session. The engine reads mods only the messages since the last
// compaction, so each call is counted as it finishes, and a compaction marks what it cleared.

/** Targets kept, heaviest first; a smaller one still counts in its tool's total. */
export const TARGETS_KEPT = 200
/** Labels are cut to this, so the tally stays well inside what a kept value may hold. */
const LABEL_KEPT = 120
/** A kept value may hold 100,000 characters: past this, the lightest targets go. */
const CHARS_KEPT = 80_000

/** One finished call, measured: the tool, what it worked on, and its size in tokens. */
export type CountedCall = { tool: string; label: string; tokens: number }

export function emptyTally(since: number, isSeeded = false): SessionTools {
  return { since, isSeeded, calls: 0, tokens: 0, cleared: 0, compactions: 0, tools: [], targets: [], agents: { calls: 0, tokens: 0 } }
}

/**
 * A finished call's size in tokens: its arguments and the result as the model read it, with an
 * image or a PDF at the set figure the Context tab uses.
 */
export function callTokens(input: unknown, text: string | undefined, result: unknown): number {
  let chars = JSON.stringify(input ?? {}).length + (text?.length ?? 0)
  const kind = typeof result === 'object' && result !== null ? (result as { type?: unknown }).type : undefined
  if (kind === 'image' || kind === 'pdf') chars += MEDIA_TOKENS * CHARS_PER_TOKEN

  return Math.max(1, Math.round(chars / CHARS_PER_TOKEN))
}

const heaviestFirst = <T extends { tokens: number }>(list: readonly T[]): T[] => [...list].sort((a, b) => b.tokens - a.tokens)

/** The tally with a call of the main conversation added. */
export function withCall(t: SessionTools, call: CountedCall): SessionTools {
  const label = call.label.slice(0, LABEL_KEPT)
  const tool = t.tools.find(x => x.tool === call.tool)
  const tools: ToolTally[] =
    tool !== undefined
      ? t.tools.map(x => (x === tool ? { ...x, tokens: x.tokens + call.tokens, count: x.count + 1 } : x))
      : [...t.tools, { tool: call.tool, tokens: call.tokens, count: 1, cleared: 0 }]
  const target = t.targets.find(x => x.tool === call.tool && x.label === label)
  let targets: TargetTally[] =
    target !== undefined
      ? t.targets.map(x => (x === target ? { ...x, tokens: x.tokens + call.tokens, count: x.count + 1 } : x))
      : [...t.targets, { tool: call.tool, label, tokens: call.tokens, count: 1, cleared: 0 }]
  if (targets.length > TARGETS_KEPT) targets = heaviestFirst(targets).slice(0, TARGETS_KEPT)
  let next = { ...t, calls: t.calls + 1, tokens: t.tokens + call.tokens, tools, targets }
  while (next.targets.length > 0 && JSON.stringify(next).length > CHARS_KEPT) {
    next = { ...next, targets: heaviestFirst(next.targets).slice(0, Math.floor(next.targets.length * 0.9)) }
  }

  return next
}

/** The tally with a subagent's call added: it ran in the subagent's own context. */
export function withAgentCall(t: SessionTools, tokens: number): SessionTools {
  return { ...t, agents: { calls: t.agents.calls + 1, tokens: t.agents.tokens + tokens } }
}

/** After a compaction: everything counted so far is cleared, but the calls it `kept`. */
export function compacted(t: SessionTools, kept: readonly CountedCall[]): SessionTools {
  const tools = t.tools.map(x => ({ ...x, cleared: x.tokens }))
  const targets = t.targets.map(x => ({ ...x, cleared: x.tokens }))
  for (const call of kept) {
    const label = call.label.slice(0, LABEL_KEPT)
    const tool = tools.find(x => x.tool === call.tool)
    if (tool !== undefined) tool.cleared = Math.max(0, tool.cleared - call.tokens)
    const target = targets.find(x => x.tool === call.tool && x.label === label)
    if (target !== undefined) target.cleared = Math.max(0, target.cleared - call.tokens)
  }

  return {
    ...t,
    tools,
    targets,
    cleared: tools.reduce((n, x) => n + x.cleared, 0),
    compactions: t.compactions + 1,
  }
}

/** Tools and targets heaviest first, for the view. */
export function rankedTally(t: SessionTools): { tools: ToolTally[]; targets: TargetTally[] } {
  return { tools: heaviestFirst(t.tools), targets: heaviestFirst(t.targets) }
}
