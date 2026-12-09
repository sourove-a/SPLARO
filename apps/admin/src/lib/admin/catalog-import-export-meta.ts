const CATALOG_IMPORT_CHUNK_SIZE = 200

export const BULK_CSV_WORKSPACE_LABEL = 'Bulk & CSV'
export const BULK_CSV_OPEN_LABEL = 'Open Bulk & CSV'

export function formatCatalogProductsSyncLabel(total: number): string {
  return `${total.toLocaleString()} product${total === 1 ? '' : 's'}`
}

export function formatCatalogPublishedSub(published: number): string {
  return `${published.toLocaleString()} live on store`
}

export function formatCatalogBulkIntro(modeLabel: string, isCatalog: boolean): string {
  if (isCatalog) {
    return `Download the template, fill one row per size and colour, then drop the file here. You see every change before anything is saved. Large files are saved ${CATALOG_IMPORT_CHUNK_SIZE} rows at a time.`
  }
  return `Drop a ${modeLabel.toLowerCase()} file here. You see every change before anything is saved.`
}

export function formatCatalogBulkTemplateSubtitle(columns: string): string {
  return `${columns.slice(0, 72)}${columns.length > 72 ? '…' : ''} · saved ${CATALOG_IMPORT_CHUNK_SIZE} rows at a time`
}
