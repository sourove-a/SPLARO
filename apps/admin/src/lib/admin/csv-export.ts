/**
 * Export helpers for the admin's CSV buttons.
 *
 * Several screens exported `rows` — whatever the list query happened to hold —
 * and then reported that count as if it were the whole set. The list query caps
 * at 100 or 200, so "Exported 100 inventory records" was true about the file
 * and false about the inventory. These walk the pages instead, and say what
 * the file actually covers.
 */

/** The API refuses anything above 100, so that is the step. */
export const EXPORT_PAGE_SIZE = 100

/** A guard, not a limit: stops a broken `total` from looping forever. */
const MAX_PAGES = 200

export interface ExportPage<T> {
  items: T[]
  total: number
}

/**
 * Walk a paginated endpoint until it runs out.
 *
 * `onPage` reports progress so a long export can say where it is rather than
 * freezing the button.
 */
export async function collectAllPages<T>(
  fetchPage: (page: number, limit: number) => Promise<ExportPage<T>>,
  onPage?: (collected: number, total: number) => void,
): Promise<T[]> {
  const collected: T[] = []
  let total = 0

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const batch = await fetchPage(page, EXPORT_PAGE_SIZE)
    total = batch.total || total
    collected.push(...batch.items)
    onPage?.(collected.length, total)
    // A short page means the end, whatever the total claims.
    if (batch.items.length < EXPORT_PAGE_SIZE) break
    if (total > 0 && collected.length >= total) break
  }

  return collected
}

/**
 * What the file covers, in the operator's terms.
 *
 * `filtered` is true when the screen's filters narrowed the set, so a count
 * smaller than the catalog is expected rather than a truncated export.
 */
export function exportedMessage(
  noun: string,
  exported: number,
  opts: { total?: number | undefined; filtered?: boolean | undefined } = {},
): string {
  const plural = exported === 1 ? noun : `${noun}s`
  const { total, filtered } = opts

  if (filtered && total !== undefined && exported < total) {
    return `Exported ${exported} of ${total} ${plural} — current filter only.`
  }
  if (total !== undefined && exported < total) {
    return `Exported ${exported} of ${total} ${plural}.`
  }
  return `Exported all ${exported} ${plural}.`
}
