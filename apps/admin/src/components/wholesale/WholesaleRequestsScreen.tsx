'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

import { DcModal } from '@/components/dc/DcModal'
import { DcErrorState, DcLoadingState } from '@/components/dc/blocks/DcStates'
import type { DcBlock } from '@/components/dc/blocks/types'
import { DcDatePicker } from '@/components/dc/primitives/DcDatePicker'
import { useDcConfirm } from '@/components/dc/useDcConfirm'
import { formatCount } from '@/components/dc/tokens'
import { downloadCsv } from '@/lib/admin/admin-actions'
import { toastApiSaved, toastFail, toastOk, toastWarn } from '@/lib/admin/feedback'
import { verifyPersisted, verifyStringEquals } from '@/lib/admin/mutation-verify'
import {
  WHOLESALE_STATUSES,
  deleteWholesaleInquiry,
  fetchWholesaleInquiries,
  updateWholesaleInquiry,
  type ApiWholesaleInquiry,
  type WholesaleStatus,
} from '@/lib/api/wholesale'
import { PAYMENT_TERMS, b2bApi, type PaymentTerms } from '@/lib/api/wholesale-b2b'
import { telHref, whatsappHref } from '@/lib/format/bd-phone'
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value'
import { resolveMediaUrl } from '@/lib/media-url'
import { getStorefrontOrigin } from '@/lib/storefront-origin'

import {
  WsBadge,
  WsCard,
  WsEmpty,
  WsField,
  WsMetrics,
  WsScreen,
  WsSearch,
  WsTabs,
  errorText,
  sentence,
  shortDate,
  type WsTone,
} from './WsUi'

const LOADING: DcBlock[] = [{ t: 'list', title: '', items: [] } as DcBlock]

const STATUS_TONE: Record<WholesaleStatus, WsTone> = {
  NEW: 'warn',
  CONTACTED: 'info',
  QUALIFIED: 'info',
  WON: 'ok',
  LOST: 'mute',
}

type Filter = 'all' | WholesaleStatus
type Sort = 'recent' | 'volume' | 'followup'

/**
 * Shopify-style wholesale access requests: buyers apply on /wholesale, staff
 * work the request and approve it into a company with a buyer login.
 */
export function WholesaleRequestsScreen() {
  const [open, setOpen] = useState<ApiWholesaleInquiry | null>(null)
  if (open) return <RequestDetail request={open} onBack={() => setOpen(null)} onChange={setOpen} />
  return <RequestList onOpen={setOpen} />
}

function RequestList({ onOpen }: { onOpen: (row: ApiWholesaleInquiry) => void }) {
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<Sort>('recent')
  const [page, setPage] = useState(1)
  const debounced = useDebouncedValue(search.trim(), 300)

  useEffect(() => setPage(1), [filter, debounced, sort])

  const leads = useQuery({
    queryKey: ['wholesale-inquiries', filter, debounced, page, sort],
    queryFn: () =>
      fetchWholesaleInquiries({
        ...(filter !== 'all' ? { status: filter } : {}),
        ...(debounced ? { search: debounced } : {}),
        ...(sort !== 'recent' ? { sort } : {}),
        page,
        limit: 25,
      }),
    staleTime: 15_000,
  })
  const rows = leads.data?.inquiries ?? []
  const counts = leads.data?.counts
  const funnel = leads.data?.funnel

  const exportCsv = () => {
    if (rows.length === 0) {
      toastWarn('No wholesale requests to export')
      return
    }
    const total = leads.data?.total ?? rows.length
    if (total > rows.length) toastWarn(`Exporting this page only — ${rows.length} of ${total} matching the filter.`)
    const headers = [
      'Reference',
      'Company',
      'Contact Name',
      'Industry',
      'Email',
      'Phone',
      'Country',
      'Product Interest',
      'Monthly Quantity',
      'Monthly Units',
      'Programme',
      'Follow Up',
      'Message',
      'Status',
      'Created Date',
      'Admin Notes',
    ]
    downloadCsv(`splaro-wholesale-requests-${new Date().toISOString().slice(0, 10)}.csv`, [
      headers,
      ...rows.map((row) => [
        row.referenceCode || '—',
        row.companyName || '—',
        row.fullName,
        row.industry || '—',
        row.email || '—',
        row.phone,
        row.country,
        row.productInterest || '—',
        row.monthlyQuantity || '—',
        row.monthlyUnits ? String(row.monthlyUnits) : '',
        row.tier?.name || '—',
        row.nextFollowUpAt ? row.nextFollowUpAt.slice(0, 10) : '',
        row.message || '',
        row.status,
        new Date(row.createdAt).toISOString().slice(0, 10),
        row.adminNotes || '',
      ]),
    ])
    toastOk(`Exported ${rows.length} request${rows.length === 1 ? '' : 's'}${total > rows.length ? ' on this page' : ''}.`)
  }

  return (
    <WsScreen
      screen="wholesale-leads"
      title="Access requests"
      sources={[leads]}
      onSync={() => void leads.refetch()}
      actions={[{ label: 'Export CSV', icon: 'icon-download', onClick: exportCsv }]}
    >
      <WsMetrics
        items={[
          { label: 'Waiting for reply', value: counts ? counts.NEW : '—' },
          { label: 'Units in pipeline / month', value: funnel ? formatCount(funnel.pipelineUnits) : '—' },
          { label: 'Win rate', value: funnel ? (funnel.winRate == null ? '—' : `${Math.round(funnel.winRate * 100)}%`) : '—' },
          { label: 'Overdue follow-ups', value: funnel ? funnel.overdueFollowUps : '—' },
        ]}
      />
      <section className="ws-card">
        <div className="ws-toolbar">
          <WsTabs<Filter>
            value={filter}
            onChange={setFilter}
            tabs={[
              { id: 'all', label: 'All' },
              ...WHOLESALE_STATUSES.map((s) => ({ id: s as Filter, label: sentence(s), count: counts?.[s] })),
            ]}
          />
        </div>
        <div className="ws-toolbar">
          <WsSearch value={search} onChange={setSearch} placeholder="Search name, company, phone or WS- reference" />
          <select className="ws-select" style={{ width: 180 }} value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
            <option value="recent">Newest first</option>
            <option value="volume">Largest volume</option>
            <option value="followup">Follow-up date</option>
          </select>
        </div>
        {leads.isLoading ? (
          <DcLoadingState blocks={LOADING} />
        ) : leads.isError ? (
          <DcErrorState error={errorText(leads.error, 'Could not load requests')} onRetry={() => void leads.refetch()} />
        ) : rows.length === 0 ? (
          <WsEmpty
            title={debounced || filter !== 'all' ? 'No requests match' : 'No wholesale requests yet'}
            body="Buyers apply from the storefront Wholesale page. Approve a request to turn it into a company with a buyer login."
          />
        ) : (
          <>
            <div className="ws-table-wrap">
              <table className="ws-table">
                <thead>
                  <tr>
                    <th>Buyer</th>
                    <th>Received</th>
                    <th>Country</th>
                    <th>Volume</th>
                    <th>Follow up</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const overdue =
                      row.nextFollowUpAt && row.status !== 'WON' && row.status !== 'LOST'
                        ? new Date(row.nextFollowUpAt).getTime() < Date.now()
                        : false
                    return (
                      <tr
                        key={row.id}
                        className="is-link"
                        tabIndex={0}
                        onClick={() => onOpen(row)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') onOpen(row)
                        }}
                      >
                        <td>
                          <span className="ws-cell-title">{row.companyName || row.fullName}</span>
                          <span className="ws-cell-sub">
                            {[row.referenceCode, row.companyName ? row.fullName : null, row.industry].filter(Boolean).join(' · ')}
                          </span>
                        </td>
                        <td>{shortDate(row.createdAt)}</td>
                        <td>{row.country}</td>
                        <td>
                          {row.monthlyUnits ? `${formatCount(row.monthlyUnits)} pcs` : row.monthlyQuantity || '—'}
                          {row.tier ? <span className="ws-cell-sub">{row.tier.name}</span> : null}
                        </td>
                        <td>
                          {row.nextFollowUpAt ? (
                            <WsBadge tone={overdue ? 'bad' : 'mute'}>{shortDate(row.nextFollowUpAt)}</WsBadge>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          <WsBadge tone={STATUS_TONE[row.status]}>{sentence(row.status)}</WsBadge>
                          {row.companyId ? <span className="ws-cell-sub">Company created</span> : null}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {(leads.data?.pages ?? 1) > 1 ? (
              <div className="ws-card__foot" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="ws-muted">
                  Page {leads.data?.page ?? page} of {leads.data?.pages ?? 1}
                </span>
                <span style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="ws-btn" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                    Previous
                  </button>
                  <button
                    type="button"
                    className="ws-btn"
                    disabled={page >= (leads.data?.pages ?? 1)}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </button>
                </span>
              </div>
            ) : null}
          </>
        )}
      </section>
    </WsScreen>
  )
}

function RequestDetail({
  request,
  onBack,
  onChange,
}: {
  request: ApiWholesaleInquiry
  onBack: () => void
  onChange: (row: ApiWholesaleInquiry) => void
}) {
  const qc = useQueryClient()
  const router = useRouter()
  const { confirm, confirmDialog } = useDcConfirm()
  const [notes, setNotes] = useState(request.adminNotes ?? '')
  const [followUp, setFollowUp] = useState(request.nextFollowUpAt ? request.nextFollowUpAt.slice(0, 10) : '')
  const [units, setUnits] = useState(request.monthlyUnits ? String(request.monthlyUnits) : '')
  const [busy, setBusy] = useState(false)
  const [approving, setApproving] = useState(false)
  const [terms, setTerms] = useState<PaymentTerms>('DUE_ON_RECEIPT')

  const afterWrite = () => {
    void qc.invalidateQueries({ queryKey: ['wholesale-inquiries'] })
    void qc.invalidateQueries({ queryKey: ['b2b'] })
  }

  const setStatus = async (next: WholesaleStatus) => {
    setBusy(true)
    try {
      const updated = await updateWholesaleInquiry(request.id, { status: next })
      if (!verifyPersisted(updated.status === next, 'Status did not persist on server')) return
      afterWrite()
      onChange(updated)
      toastApiSaved(`Marked ${next.toLowerCase()}`)
    } catch (error) {
      toastFail(errorText(error, 'Could not update this request'))
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    setBusy(true)
    try {
      const unitsValue = units.trim() ? Math.floor(Number(units)) : null
      const updated = await updateWholesaleInquiry(request.id, {
        adminNotes: notes,
        nextFollowUpAt: followUp ? new Date(followUp).toISOString() : null,
        monthlyUnits: unitsValue && unitsValue > 0 ? unitsValue : null,
      })
      if (!verifyStringEquals(updated.adminNotes ?? '', notes.trim(), 'Note')) return
      afterWrite()
      onChange(updated)
      toastApiSaved('Request saved')
    } catch (error) {
      toastFail(errorText(error, 'Could not save'))
    } finally {
      setBusy(false)
    }
  }

  const approve = async () => {
    setBusy(true)
    try {
      const result = await b2bApi.approveRequest(request.id, { paymentTerms: terms })
      afterWrite()
      setApproving(false)
      onChange({ ...request, status: 'WON', companyId: result.company.id })
      if (result.contactLinked) {
        toastOk(`${result.company.name} created — buyer linked`)
      } else {
        toastWarn(
          `${result.company.name} created. No storefront account matches ${request.phone} yet — add the buyer under Companies once they sign up.`,
        )
      }
    } catch (error) {
      toastFail(errorText(error, 'Could not approve this request'))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    const ok = await confirm({
      title: `Delete request ${request.referenceCode ?? ''}?`.trim(),
      subtitle: 'The request and its photos are removed. A company created from it stays.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    try {
      await deleteWholesaleInquiry(request.id)
      afterWrite()
      toastApiSaved('Request deleted')
      onBack()
    } catch (error) {
      toastFail(errorText(error, 'Could not delete this request'))
    }
  }

  const dirty =
    notes.trim() !== (request.adminNotes ?? '').trim() ||
    followUp !== (request.nextFollowUpAt ? request.nextFollowUpAt.slice(0, 10) : '') ||
    units !== (request.monthlyUnits ? String(request.monthlyUnits) : '')

  return (
    <WsScreen
      screen="wholesale-leads"
      title={request.companyName || request.fullName}
      sources={[]}
      onSync={() => afterWrite()}
      onBack={onBack}
      actions={[
        ...(request.companyId
          ? [{ label: 'Open company', icon: 'icon-building-2', variant: 'primary' as const, onClick: () => router.push('/dashboard/wholesale-companies') }]
          : [{ label: 'Approve as company', icon: 'icon-check', variant: 'primary' as const, onClick: () => setApproving(true) }]),
        { label: 'Delete request', icon: 'icon-trash-2', onClick: () => void remove() },
      ]}
    >
      <div className="ws-detail-head">
        <WsBadge tone={STATUS_TONE[request.status]}>{sentence(request.status)}</WsBadge>
        {request.referenceCode ? <WsBadge>{request.referenceCode}</WsBadge> : null}
        <span className="ws-muted">Received {shortDate(request.createdAt)}</span>
      </div>
      <div className="ws-layout">
        <div className="ws-stack">
          <WsCard title="Request">
            <dl className="ws-kv">
              <div>
                <dt>Contact</dt>
                <dd>{request.fullName}</dd>
              </div>
              {request.companyName ? (
                <div>
                  <dt>Company</dt>
                  <dd>{request.companyName}</dd>
                </div>
              ) : null}
              <div>
                <dt>Business type</dt>
                <dd>{request.industry}</dd>
              </div>
              <div>
                <dt>Country</dt>
                <dd>{request.country}</dd>
              </div>
              {request.productInterest ? (
                <div>
                  <dt>Interested in</dt>
                  <dd>{request.productInterest}</dd>
                </div>
              ) : null}
              {request.monthlyQuantity ? (
                <div>
                  <dt>Order volume</dt>
                  <dd>{request.monthlyQuantity}</dd>
                </div>
              ) : null}
              {request.tier ? (
                <div>
                  <dt>Programme</dt>
                  <dd>{request.tier.name}</dd>
                </div>
              ) : null}
              {request.targetLaunch ? (
                <div>
                  <dt>Target launch</dt>
                  <dd>{shortDate(request.targetLaunch)}</dd>
                </div>
              ) : null}
            </dl>
            {request.message ? (
              <p className="ws-muted" style={{ margin: '14px 0 0', whiteSpace: 'pre-wrap' }}>
                {request.message}
              </p>
            ) : null}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
              <a className="ws-btn" href={telHref(request.phone)}>
                Call {request.phone}
              </a>
              <a className="ws-btn" href={whatsappHref(request.phone)} target="_blank" rel="noreferrer">
                WhatsApp
              </a>
              {request.email ? (
                <a className="ws-btn" href={`mailto:${request.email}`}>
                  Email
                </a>
              ) : null}
            </div>
          </WsCard>
          {request.imageUrls?.length ? (
            <WsCard title="Reference photos">
              <div className="ws-photos">
                {request.imageUrls.map((url) => (
                  <a key={url} href={resolveMediaUrl(url)} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={resolveMediaUrl(url)} alt="Buyer reference" />
                  </a>
                ))}
              </div>
            </WsCard>
          ) : null}
          {request.products?.length ? (
            <WsCard title="SPLARO products" flush>
              <div className="ws-rows">
                {request.products.map((product) => (
                  <a
                    key={product.id}
                    className="ws-row ws-row--link"
                    href={`${getStorefrontOrigin()}/products/${product.slug}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {product.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className="ws-thumb" src={resolveMediaUrl(product.image)} alt="" />
                    ) : (
                      <span className="ws-thumb" aria-hidden="true" />
                    )}
                    <span className="ws-row__main">{product.name}</span>
                  </a>
                ))}
              </div>
            </WsCard>
          ) : null}
          {request.referenceLinks?.length ? (
            <WsCard title="Links">
              <ul className="ws-linklist">
                {request.referenceLinks.map((url) => (
                  <li key={url}>
                    <a href={url} target="_blank" rel="noreferrer noopener">
                      {url.replace(/^https?:\/\//, '')}
                    </a>
                  </li>
                ))}
              </ul>
            </WsCard>
          ) : null}
        </div>

        <div className="ws-stack">
          <WsCard title="Status">
            <select
              className="ws-select"
              value={request.status}
              disabled={busy}
              onChange={(e) => void setStatus(e.target.value as WholesaleStatus)}
              aria-label="Status"
            >
              {WHOLESALE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {sentence(s)}
                </option>
              ))}
            </select>
          </WsCard>
          <WsCard
            title="Follow up"
            footer={
              dirty ? (
                <button type="button" className="ws-btn ws-btn--primary" disabled={busy} onClick={() => void save()}>
                  Save
                </button>
              ) : undefined
            }
          >
            <div style={{ display: 'grid', gap: 12 }}>
              <WsField label="Next follow-up">
                <DcDatePicker value={followUp} onChange={setFollowUp} ariaLabel="Next follow-up" />
              </WsField>
              <WsField label="Units per month" hint="Used for pipeline totals">
                <input className="ws-input" inputMode="numeric" value={units} onChange={(e) => setUnits(e.target.value.replace(/\D/g, ''))} />
              </WsField>
              <WsField label="Notes">
                <textarea className="ws-textarea" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </WsField>
            </div>
          </WsCard>
        </div>
      </div>

      <DcModal
        open={approving}
        title="Approve as wholesale company"
        subtitle={`Creates ${request.companyName || request.fullName} with a main location. A storefront account with ${request.phone} becomes its buyer.`}
        confirmLabel="Create company"
        busy={busy}
        busyLabel="Creating…"
        width="480px"
        onClose={() => setApproving(false)}
        onConfirm={() => void approve()}
      >
        <WsField label="Payment terms">
          <select className="ws-select" value={terms} onChange={(e) => setTerms(e.target.value as PaymentTerms)}>
            {PAYMENT_TERMS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </WsField>
      </DcModal>
      {confirmDialog}
    </WsScreen>
  )
}
