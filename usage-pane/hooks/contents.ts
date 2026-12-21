import type { SessionContextBreakdown } from 'claude-code'

import type { ContextContents, ContextItem, ContextRow, ToolShare } from '../types'

/** One block of a message: `type` names its kind, the rest is that kind's fields. */
type Block = { type: string; [field: string]: unknown }

/** One message of the live conversation, as `$.session.messages({ as: 'api' })` gives it. */
export type Message = { role: string; content: readonly Block[] }

/** The tools whose label is a file path, which keeps its end when cut. */
export const PATH_TOOLS = new Set(['Read', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit'])

export const CHARS_PER_TOKEN = 4
/** What an image or a document in a tool result is reckoned at, in tokens. */
export const MEDIA_TOKENS = 1_600
/** Targets kept, heaviest first. */
const ITEMS_KEPT = 12
const LABEL_MAX = 160
/** /context rows that aren't content: room left and the compaction reserve. */
const NOT_CONTENT = new Set(['free_space', 'autocompact_buffer', 'compact_buffer'])
const HOME = /^\/(?:Users|home)\/[^/]+(?=\/|$)/
/** A Windows home folder, either slash: C:\Users\me. */
const WINDOWS_HOME = /^[A-Za-z]:[\\/]Users[\\/][^\\/]+(?=[\\/]|$)/i

/** A Windows path, by its drive or a network share's double backslash. */
function isWindowsPath(path: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\')
}

/** An MCP server known only by an id. */
const ID_LIKE = /^[0-9a-f]{8}-[0-9a-f-]{12,}$/i
/** Where a call's input names what it works on, most telling first. */
const LABEL_KEYS = ['file_path', 'notebook_path', 'path', 'url', 'query', 'pattern', 'command', 'description', 'skill', 'name', 'prompt']

function textOf(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

/** A command's first line, spaces collapsed, with " …" when more lines follow. */
export function oneLine(text: string): string {
  const lines = text
    .split('\n')
    .map(l => l.trim())
    .filter(l => l !== '')
  const first = (lines[0] ?? '').replace(/\s+/g, ' ')

  return lines.length > 1 ? `${first} …` : first
}

/** A path inside one of `bases`, relative to it; any other with the home folder as ~. */
export function shortPath(path: string, bases: readonly string[]): string {
  for (const base of bases) {
    if (base === '') continue
    if (isWindowsPath(base)) {
      // Windows takes either slash, and any case.
      const root = base.replace(/[\\/]+$/, '')
      const same = (a: string) => a.replace(/\\/g, '/').toLowerCase()
      const next = path.charAt(root.length)
      if ((next === '\\' || next === '/') && same(path.slice(0, root.length)) === same(root)) {
        return path.slice(root.length + 1)
      }
    } else if (path.startsWith(`${base}/`)) {
      return path.slice(base.length + 1)
    }
  }

  return isWindowsPath(path) ? path.replace(WINDOWS_HOME, '~') : path.replace(HOME, '~')
}

function shortUrl(url: string): string {
  return url
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/^www\./, '')
    .replace(/[?#].*$/, '')
    .replace(/\/$/, '')
}

/** What a call works on: `label` to show, `key` to group repeat calls under. */
export function targetOf(
  tool: string,
  input: unknown,
  bases: readonly string[],
): { key: string; label: string } {
  const args = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
  let label: string | null = null
  switch (tool) {
    case 'Read':
    case 'Edit':
    case 'MultiEdit':
    case 'Write':
    case 'NotebookEdit': {
      const path = textOf(args.file_path) ?? textOf(args.notebook_path)
      label = path !== null ? shortPath(path, bases) : null
      break
    }
    case 'Bash': {
      const command = textOf(args.command)
      label = command !== null ? oneLine(command) : null
      break
    }
    case 'Grep':
    case 'Glob': {
      const pattern = textOf(args.pattern)
      const where = textOf(args.path)
      label = pattern !== null ? `${pattern}${where !== null ? ` in ${shortPath(where, bases)}` : ''}` : null
      break
    }
    case 'WebFetch': {
      const url = textOf(args.url)
      label = url !== null ? shortUrl(url) : null
      break
    }
    case 'Agent':
    case 'Task':
      label = textOf(args.description) ?? textOf(args.subagent_type)
      break
  }
  for (const key of LABEL_KEYS) {
    if (label !== null) break
    const value = textOf(args[key])
    if (value === null) continue
    label = key.endsWith('path') ? shortPath(value, bases) : key === 'url' ? shortUrl(value) : oneLine(value)
  }
  for (const value of Object.values(args)) {
    if (label !== null) break
    const text = textOf(value)
    if (text !== null) label = oneLine(text)
  }
  const shown = (label ?? '').slice(0, LABEL_MAX)

  return { key: `${tool}\u0000${shown}`, label: shown }
}

/** A tool's name to show: an MCP tool by its own name, with its server's unless that's an id. */
export function toolName(tool: string): string {
  const parts = tool.split('__')
  if (parts[0] !== 'mcp' || parts.length < 3) return tool
  const server = parts[1] ?? ''
  const name = parts.slice(2).join('__')

  return server === '' || ID_LIKE.test(server) ? name : `${server} ${name}`
}

/** A label cut to `width` characters: a path keeps its end (from a folder if it can), anything else its start. */
export function fitLabel(label: string, width: number, isPath: boolean): string {
  if (label.length <= width) return label
  if (width <= 1) return '…'
  if (!isPath) return `${label.slice(0, width - 1)}…`
  let tail = label.slice(label.length - (width - 1))
  const slash = tail.indexOf('/')
  if (slash >= 0 && tail.length - slash > 8) tail = tail.slice(slash)

  return `…${tail}`
}

/** How much a tool result holds, in characters; images and documents at a set figure. */
function charsOf(content: unknown): number {
  if (typeof content === 'string') return content.length
  if (!Array.isArray(content)) return content == null ? 0 : JSON.stringify(content).length
  let chars = 0
  for (const item of content as readonly Block[]) {
    if (item.type === 'text') chars += typeof item.text === 'string' ? item.text.length : 0
    else if (item.type === 'image' || item.type === 'document') chars += MEDIA_TOKENS * CHARS_PER_TOKEN
    else chars += JSON.stringify(item).length
  }

  return chars
}

/** The /context categories, Messages split by kind where the engine itemizes it; heaviest first. */
export function rowsOf(breakdown: SessionContextBreakdown | null): ContextRow[] {
  if (breakdown === null) return []
  const rows: ContextRow[] = []
  const m = breakdown.messageBreakdown
  for (const c of breakdown.categories) {
    if (c.isDeferred || (c.id !== undefined && NOT_CONTENT.has(c.id))) continue
    if (c.id === 'messages' && m !== undefined) {
      rows.push(
        { name: 'Tool use', tokens: m.toolCallTokens + m.toolResultTokens },
        { name: "Claude's replies", tokens: m.assistantMessageTokens },
        { name: 'Your messages', tokens: m.userMessageTokens },
        { name: 'Attachments', tokens: m.attachmentTokens },
        { name: 'Memory and env', tokens: m.redirectedContextTokens },
        { name: 'Other messages', tokens: m.unattributedTokens },
      )
    } else {
      rows.push({ name: c.name, tokens: c.tokens })
    }
  }

  return rows
    .map(r => ({ ...r, tokens: Math.round(r.tokens) }))
    .filter(r => r.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens)
}

/** One tool call in the conversation: what it worked on, and how much it and its result hold. */
export type CallSize = { tool: string; key: string; label: string; chars: number }

/** Each tool call in the conversation with its result, in order. */
export function callsOf(messages: readonly Message[], bases: readonly string[]): CallSize[] {
  const byId = new Map<string, CallSize>()
  const calls: CallSize[] = []
  for (const message of messages) {
    for (const block of message.content) {
      if (block.type === 'tool_use' && typeof block.id === 'string' && typeof block.name === 'string') {
        const call = { tool: block.name, ...targetOf(block.name, block.input, bases), chars: JSON.stringify(block.input ?? {}).length }
        byId.set(block.id, call)
        calls.push(call)
      } else if (block.type === 'tool_result' && typeof block.tool_use_id === 'string') {
        const call = byId.get(block.tool_use_id)
        if (call !== undefined) call.chars += charsOf(block.content)
      }
    }
  }

  return calls
}

/**
 * What fills the context: each tool call and its result in the live conversation, grouped by
 * what it worked on (a file read three times is one item), heaviest first.
 *
 * Sizes are estimated from the text; where the engine itemizes its own /context estimate by
 * tool, each tool's calls are scaled to it so the two agree.
 */
export function contentsOf(
  messages: readonly Message[],
  breakdown: SessionContextBreakdown | null,
  bases: readonly string[],
  at: number,
): ContextContents {
  const calls = callsOf(messages, bases)

  const estimated = new Map<string, number>()
  for (const call of calls) estimated.set(call.tool, (estimated.get(call.tool) ?? 0) + call.chars / CHARS_PER_TOKEN)
  const engine = new Map(
    (breakdown?.messageBreakdown?.toolCallsByType ?? []).map(t => [t.name, t.callTokens + t.resultTokens] as const),
  )
  const scaleOf = (tool: string) => {
    const theirs = engine.get(tool) ?? 0
    const ours = estimated.get(tool) ?? 0

    return theirs > 0 && ours > 0 ? Math.min(4, Math.max(0.25, theirs / ours)) : 1
  }

  const items = new Map<string, ContextItem>()
  const tools = new Map<string, ToolShare>()
  let toolTokens = 0
  for (const call of calls) {
    const tokens = (call.chars / CHARS_PER_TOKEN) * scaleOf(call.tool)
    toolTokens += tokens
    const item = items.get(call.key) ?? { tool: call.tool, label: call.label, tokens: 0, count: 0 }
    items.set(call.key, { ...item, tokens: item.tokens + tokens, count: item.count + 1 })
    const share = tools.get(call.tool) ?? { tool: call.tool, tokens: 0, count: 0 }
    tools.set(call.tool, { ...share, tokens: share.tokens + tokens, count: share.count + 1 })
  }

  const heaviest = <T extends { tokens: number }>(list: Iterable<T>): T[] =>
    [...list].map(x => ({ ...x, tokens: Math.round(x.tokens) })).sort((a, b) => b.tokens - a.tokens)
  const free = breakdown?.categories.find(c => c.id === 'free_space')

  return {
    at,
    total: breakdown?.totalTokens ?? null,
    window: breakdown?.rawMaxTokens ?? null,
    free: free !== undefined ? free.tokens : null,
    rows: rowsOf(breakdown),
    toolTokens: Math.round(toolTokens),
    calls: calls.length,
    tools: heaviest(tools.values()),
    items: heaviest(items.values()).slice(0, ITEMS_KEPT),
  }
}
