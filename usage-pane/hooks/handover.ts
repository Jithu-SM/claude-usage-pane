// Until v1.0.0 this mod was called usage-band. Claude Code keeps each mod's saved data in a
// file named after it (`<config>/plugins/store/<name>_<marketplace>-<id>.json`), so the
// renamed mod starts with none: on its first start it brings the old file's over.

/** The mod's name before v1.0.0. */
export const OLD_NAME = 'usage-band'

/** What the old mod saved that this one reads: the history, the settings and the chart choices. */
export const CARRIED_KEYS = ['history', 'historyModels', 'alerts', 'display', 'historyMetric', 'historySplit'] as const

/** Saved keys that grow by day: merged with what this mod saved, adding up, not only filled in. */
export const MERGED_KEYS: ReadonlySet<string> = new Set(['history', 'historyModels'])

/** The store key marking that the old mod's data was looked for, found or not. */
export const CARRIED_MARK = 'carriedOver'

/** The look that `carriedOver` records; 1.0.0 recorded none, and could miss the old file. */
export const CARRY_VERSION = 2

/** A store key held for a moment, to tell which store file is this mod's own. */
export const PROBE_KEY = 'storeProbe'

/**
 * Whether to look for the old mod's data: never looked, or looked with 1.0.0, which found
 * nothing where the mod's folder doesn't name its marketplace (a marketplace in a local folder).
 */
export function shouldCarryOver(mark: unknown): boolean {
  if (typeof mark !== 'object' || mark === null) return true
  const { from, version } = mark as { from?: unknown; version?: unknown }

  return typeof version !== 'number' && (from === null || from === undefined)
}

/** The marketplace a store file of `name` belongs to (`<name>_<marketplace>-<id>.json`); null for another's. */
export function marketplaceOfStoreFile(file: string, name: string): string | null {
  const match = /^(.+)-[0-9a-f]+\.json$/.exec(file)
  const rest = match?.[1]
  if (rest === undefined || !rest.startsWith(`${name}_`)) return null
  const marketplace = rest.slice(name.length + 1)

  return marketplace !== '' ? marketplace : null
}

/** Two saved values added together: objects key by key, numbers summed, anything else kept as `a` has it. */
export function mergeSum(a: unknown, b: unknown): unknown {
  if (a === undefined) return b
  if (typeof a === 'number' && typeof b === 'number') return a + b
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null || Array.isArray(a) || Array.isArray(b)) {
    return a
  }
  const sum: Record<string, unknown> = { ...(a as Record<string, unknown>) }
  for (const [key, value] of Object.entries(b as Record<string, unknown>)) sum[key] = mergeSum(sum[key], value)

  return sum
}

/**
 * Which marketplace a mod was installed from, by its folder (`…/plugins/cache/<marketplace>/…`);
 * `inline` for one loaded from a folder of its own. Only a guess: a marketplace in a local folder
 * loads its mods from there, so the folder doesn't name it. The store file says it surely.
 */
export function marketplaceOf(root: string): string {
  const match = /[\\/]plugins[\\/]cache[\\/]([^\\/]+)[\\/]/.exec(root)

  return match?.[1] ?? 'inline'
}

/** The newest store file of `name` from `marketplace` among a folder's entries; null when none. */
export function storeFileOf(
  entries: readonly { name: string; kind: string; mtimeMs: number }[],
  name: string,
  marketplace: string,
): string | null {
  const prefix = `${name}_${marketplace}-`
  const files = entries
    .filter(e => e.kind === 'file' && e.name.startsWith(prefix) && /^[0-9a-f]+\.json$/.test(e.name.slice(prefix.length)))
    .sort((a, b) => b.mtimeMs - a.mtimeMs)

  return files[0]?.name ?? null
}
