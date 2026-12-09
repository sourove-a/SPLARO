'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type DragEvent } from 'react'
import { DcIcon } from '@/components/dc/DcIcon'
import { DcModal } from '@/components/dc/DcModal'
import { toastFail, toastOk, toastWarn } from '@/lib/admin/feedback'
import type { BulkPreviewRow } from '@/lib/admin/bulk-csv'
import {
  catalogTemplateMatrix,
  chunkCatalogRows,
  dryRunCatalogRows,
  fetchAllProductsForCatalog,
  summarizeCatalogDryRun,
  validateCatalogSheetHeaders,
  type CatalogUpsertRow,
} from '@/lib/admin/product-catalog-sheet'
import { downloadSheet, parseSpreadsheetFile } from '@/lib/admin/sheet-io'
import { isShopifyProductSheet, shopifyToCatalogObjects } from '@/lib/admin/shopify-product-csv'
import { bulkUpsertCatalog } from '@/lib/api/products'

type Stage = 'pick' | 'preview' | 'importing'

const ACCEPT = '.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/**
 * Shopify's "Import products by CSV" dialog: pick a file → preview what will
 * change → import. Runs the same dry run and `POST /admin/products/bulk/catalog`
 * as Bulk & CSV, and also reads a Shopify product export as-is.
 */
export function DcProductImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const inputRef = useRef<HTMLInputElement>(null)
  const [stage, setStage] = useState<Stage>('pick')
  const [file, setFile] = useState<File | null>(null)
  const [overwrite, setOverwrite] = useState(true)
  const [dragging, setDragging] = useState(false)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rows, setRows] = useState<BulkPreviewRow[]>([])
  const [fromShopify, setFromShopify] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)

  const reset = () => {
    setStage('pick')
    setFile(null)
    setError(null)
    setRows([])
    setFromShopify(false)
    setProgress(null)
  }

  const close = () => {
    if (stage === 'importing') return
    reset()
    onClose()
  }

  const choose = (next: File | undefined | null) => {
    if (!next) return
    setFile(next)
    setError(null)
  }

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    choose(event.dataTransfer.files?.[0])
  }

  /** Rows the import will send: updates drop out when overwrite is off. */
  const willWrite = rows.filter(
    (r) => r.status === 'ok' && (overwrite || !r.value.startsWith('update')),
  )
  const summary = rows.length ? summarizeCatalogDryRun(rows) : null
  const skippedUpdates = overwrite ? 0 : (summary?.updates ?? 0)

  const preview = async () => {
    if (!file) return
    setReading(true)
    setError(null)
    try {
      const parsed = await parseSpreadsheetFile(file)
      let objects = parsed.objects
      const shopify = isShopifyProductSheet(objects)
      if (shopify) objects = shopifyToCatalogObjects(objects).objects
      const headerError = validateCatalogSheetHeaders(objects)
      if (headerError) {
        setError(headerError)
        return
      }
      const all = await fetchAllProductsForCatalog()
      const res = dryRunCatalogRows(objects, all)
      setRows(res.rows)
      setFromShopify(shopify)
      setStage('preview')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read the file')
    } finally {
      setReading(false)
    }
  }

  const runImport = async () => {
    const payloads = willWrite.map((r) => r.payload as unknown as CatalogUpsertRow)
    if (!payloads.length) return
    setStage('importing')
    setProgress({ done: 0, total: payloads.length })
    let created = 0
    let updated = 0
    let failed = 0
    try {
      let done = 0
      for (const chunk of chunkCatalogRows(payloads)) {
        const res = await bulkUpsertCatalog(chunk)
        created += res.created
        updated += res.updated
        failed += res.failed
        done += chunk.length
        setProgress({ done, total: payloads.length })
      }
    } catch (e) {
      toastFail(e instanceof Error ? e.message : 'Import failed', 'product-import')
      setStage('preview')
      setProgress(null)
      return
    }
    void qc.invalidateQueries({ queryKey: ['products'] })
    void qc.invalidateQueries({ queryKey: ['product-stats'] })
    if (created + updated === 0) {
      toastFail(`Nothing was imported — all ${failed} row${failed === 1 ? '' : 's'} were rejected.`, 'product-import')
      setStage('preview')
      setProgress(null)
      return
    }
    const line = `Imported: ${created} new, ${updated} updated`
    if (failed > 0) toastWarn(`${line} · ${failed} failed — check them in Bulk & CSV.`, 'product-import')
    else toastOk(line, 'product-import')
    reset()
    onClose()
  }

  const rejects = rows.filter((r) => r.status === 'reject')

  return (
    <DcModal
      open={open}
      title="Import products by CSV"
      width="min(620px, 100%)"
      confirmLabel={
        stage === 'pick'
          ? 'Upload and preview'
          : `Import ${willWrite.length} row${willWrite.length === 1 ? '' : 's'}`
      }
      busy={reading || stage === 'importing'}
      busyLabel={
        stage === 'importing' && progress ? `Importing ${progress.done} of ${progress.total}…` : 'Reading file…'
      }
      disabled={stage === 'pick' ? !file : willWrite.length === 0}
      disabledLabel={stage === 'pick' ? 'Add a file first' : 'Nothing to import'}
      onClose={close}
      onConfirm={() => void (stage === 'pick' ? preview() : runImport())}
    >
      {stage === 'pick' ? (
        <div className="dc-import">
          <div
            className={`dc-import__drop${dragging ? ' is-over' : ''}${file ? ' has-file' : ''}`}
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            {file ? (
              <>
                <DcIcon name="icon-file-text" size={20} />
                <span className="dc-import__file">{file.name}</span>
                <button type="button" className="dc-btn" onClick={() => setFile(null)}>
                  Replace file
                </button>
              </>
            ) : (
              <>
                <button type="button" className="dc-btn" onClick={() => inputRef.current?.click()}>
                  Add file
                </button>
                <span className="dc-import__hint">or drop a CSV or Excel file here</span>
              </>
            )}
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPT}
              hidden
              onChange={(e) => {
                choose(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </div>

          <label className="dc-import__check">
            <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
            <span>
              Overwrite products with matching SKUs
              <small>Existing products with the same SKU get the file’s values. Untick to only add new products.</small>
            </span>
          </label>

          {error ? <p className="dc-import__error">{error}</p> : null}

          <p className="dc-import__foot">
            Use the{' '}
            <button
              type="button"
              className="dc-import__link"
              onClick={() => downloadSheet('splaro-catalog-template', catalogTemplateMatrix(), 'csv')}
            >
              sample CSV template
            </button>{' '}
            — one row per size and colour. A product export from Shopify works as it is.
          </p>
        </div>
      ) : (
        <div className="dc-import">
          <p className="dc-import__file-line">
            <DcIcon name="icon-file-text" size={16} />
            {file?.name}
            {fromShopify ? <span className="settings-badge">Shopify export</span> : null}
          </p>
          {summary ? (
            <div className="dc-import__stats">
              <span><strong>{summary.creates}</strong> new</span>
              <span><strong>{overwrite ? summary.updates : 0}</strong> updates</span>
              {skippedUpdates ? <span><strong>{skippedUpdates}</strong> skipped (already exist)</span> : null}
              <span className={rejects.length ? 'is-bad' : ''}><strong>{rejects.length}</strong> with problems</span>
            </div>
          ) : null}
          {summary?.draftWarnings ? (
            <p className="dc-import__note">
              {summary.draftWarnings} product{summary.draftWarnings === 1 ? '' : 's'} will stay as draft until a category is set.
            </p>
          ) : null}

          <div className="dc-import__table-wrap">
            <table className="dc-import__table">
              <thead>
                <tr>
                  <th>Row</th>
                  <th>Product</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {[...rejects, ...rows.filter((r) => r.status === 'ok')].slice(0, 50).map((r) => (
                  <tr key={`${r.line}-${r.key}`}>
                    <td>{r.line}</td>
                    <td>
                      <span className="dc-import__name">{r.label || r.key}</span>
                      {r.label && r.key !== r.label ? <span className="dc-import__sku">{r.key}</span> : null}
                    </td>
                    <td>
                      {r.status === 'reject' ? (
                        <span className="settings-badge settings-badge--critical" title={r.reason}>
                          {r.reason}
                        </span>
                      ) : r.value.startsWith('update') ? (
                        <span className={`settings-badge${overwrite ? ' settings-badge--warning' : ''}`}>
                          {overwrite ? 'Update' : 'Skip'}
                        </span>
                      ) : (
                        <span className="settings-badge settings-badge--success">New</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 50 ? <p className="dc-import__note">Showing 50 of {rows.length} rows.</p> : null}
          <button type="button" className="dc-import__link" onClick={reset} disabled={stage === 'importing'}>
            Choose a different file
          </button>
        </div>
      )}
    </DcModal>
  )
}
