export const isOld = (e: unknown) => e instanceof Error && /ChunkLoadError|Loading chunk|Failed to load chunk|dynamically imported module|Importing a module script failed/i.test(`${e.name} ${e.message}`)
const KEY = 'samelocks-reloaded'
/** A page from an older version asks for files that are gone. Loads the page again, but only once in five minutes. */
export function reloadOnce(e: unknown): boolean {
  if (!isOld(e)) return false
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 300_000) return false
    sessionStorage.setItem(KEY, String(Date.now()))
  } catch { return false }
  location.reload()
  return true
}
/** While the page loads again, whatever asked for the file just waits. */
export const orReload = (e: unknown): Promise<never> | null => (typeof location !== 'undefined' && reloadOnce(e) ? new Promise<never>(() => {}) : null)
