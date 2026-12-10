// Until v1.0.0 this mod was called usage-band. Claude Code keeps each mod's saved data in a
// file named after it (`<config>/plugins/store/<name>_<marketplace>-<id>.json`), so the
// renamed mod starts with none: on its first start it brings the old file's over.

/** The mod's name before v1.0.0. */
export const OLD_NAME = 'usage-band'

/** What the old mod saved that this one reads: the history, the settings and the chart choices. */
export const CARRIED_KEYS = ['history', 'historyModels', 'alerts', 'display', 'historyMetric', 'historySplit'] as const

/** The store key marking that the old mod's data was looked for, found or not. */
export const CARRIED_MARK = 'carriedOver'

/**
 * Which marketplace a mod was installed from, by its folder (`…/plugins/cache/<marketplace>/…`);
 * `inline` for one loaded from a folder of its own, as while developing.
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
