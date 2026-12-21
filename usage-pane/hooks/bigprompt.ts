import type { Fill } from '../types'
import { compact } from './format'

// A heads-up before a big prompt: what it adds to the context, as a share of the window, and how
// close that takes the conversation to auto-compact. Mods get no token counter, so the size is
// an estimate from the characters.

/** Characters per token, a little under the usual 4 so the estimate errs high for code. */
export const CHARS_PER_TOKEN = 3.5

export function tokensOfChars(chars: number): number {
  return Math.ceil(chars / CHARS_PER_TOKEN)
}

/**
 * A paste too long to show, held in the terminal's prompt box as `[Pasted text #1 +245 lines]`.
 * Mods see only the placeholder: what it stands for is read when the prompt is sent.
 */
const COLLAPSED_PASTE = /\[Pasted text #\d+(?: \+\d+ lines?)?\]/g

/** The draft's own characters, a collapsed paste's placeholder left out. */
export function draftChars(text: string): number {
  return text.replace(COLLAPSED_PASTE, '').length
}

/** Files Claude reads as images or documents, not text: their size says nothing of their tokens. */
const NOT_TEXT = /\.(png|jpe?g|gif|webp|bmp|ico|tiff?|heic|pdf|zip|gz|tar|mp[34]|mov|wav)$/i

/** The paths a prompt names after an `@`, a line range or trailing punctuation left off. */
export function mentionsIn(text: string): string[] {
  const paths = new Set<string>()
  for (const m of text.matchAll(/(?:^|\s)@(?:"([^"]+)"|([^\s"]+))/g)) {
    const raw = (m[1] ?? m[2] ?? '').replace(/#L?\d+(?:-L?\d+)?$/, '').replace(/[,;:!?)\]]+$/, '')
    if (raw !== '' && !NOT_TEXT.test(raw)) paths.add(raw)
  }

  return [...paths]
}

/** A big prompt as it stands against the context. */
export type BigPrompt = {
  tokens: number
  /** Its share of the context window, in percent. */
  share: number
  /** The context now and with the prompt, in percent; null before the first reply. */
  before: number | null
  after: number | null
  /** Where auto-compact runs, in percent; null when it's off. */
  compactPercent: number | null
  /** Red where it reaches auto-compact or fills the window. */
  tone: 'warning' | 'error'
}

/** The prompt measured against the context; null when it's under `minShare` percent of the window. */
export function bigPromptOf(tokens: number, fill: Fill | null, minShare: number): BigPrompt | null {
  if (fill === null || fill.window <= 0 || tokens <= 0) return null
  const share = (tokens / fill.window) * 100
  if (share < minShare) return null
  const after = fill.tokens !== null ? Math.round(((fill.tokens + tokens) / fill.window) * 100) : null
  const compactPercent = fill.compactAt !== null ? Math.round((fill.compactAt / fill.window) * 100) : null
  const reaches = after !== null && (after >= 100 || (compactPercent !== null && after >= compactPercent))

  return {
    tokens,
    share: Math.round(share),
    before: fill.tokens !== null ? fill.percent : null,
    after,
    compactPercent,
    tone: reaches ? 'error' : 'warning',
  }
}

/** What it means for auto-compact and the window, or nothing when it's still far off. */
function closeness(b: BigPrompt): string {
  if (b.after === null) return ''
  if (b.after >= 100) return " That's more than the context window holds."
  if (b.compactPercent === null) return ''
  if (b.after >= b.compactPercent) return ` That passes auto-compact (${b.compactPercent}%).`
  if (b.after >= b.compactPercent - 10) return ` Auto-compact is close (${b.compactPercent}%).`

  return ''
}

/** "This prompt adds ~45k tokens, 11% of the context: 70% → 81%. Auto-compact is close (92%)." */
export function draftWarning(b: BigPrompt): string {
  const move = b.before !== null && b.after !== null ? `: ${b.before}% → ${b.after}%` : ''

  return `This prompt adds ~${compact(b.tokens)} tokens, ${b.share}% of the context${move}.${closeness(b)}`
}

/** "That prompt added ~45k tokens, 11% of the context (about 81% now). Auto-compact is close (92%)." */
export function sentWarning(b: BigPrompt): string {
  const now = b.after !== null ? ` (about ${Math.min(b.after, 100)}% now)` : ''

  return `That prompt added ~${compact(b.tokens)} tokens, ${b.share}% of the context${now}.${closeness(b)}`
}

/** The question Ask first puts before a big prompt goes. */
export function askText(b: BigPrompt): string {
  return `${draftWarning(b)} Send it?`
}
