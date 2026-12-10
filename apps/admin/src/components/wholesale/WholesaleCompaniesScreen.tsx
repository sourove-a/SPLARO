'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { DcModal } from '@/components/dc/DcModal'
import { DcErrorState, DcLoadingState } from '@/components/dc/blocks/DcStates'
import type { DcBlock } from '@/components/dc/blocks/types'
import { useDcConfirm } from '@/components/dc/useDcConfirm'
import { toastFail, toastOk, toastWarn } from '@/lib/admin/feedback'
import {
  PAYMENT_TERMS,
  b2bApi,
  termsLabel,
  type CompanyDetail,
  type CompanyInput,
  type CompanyLocation,
  type ContactRole,
  type CustomerHit,
  type LocationInput,
  type PaymentTerms,
} from '@/lib/api/wholesale-b2b'
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value'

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
  money,
  orderStatusTone,
  paymentTone,
  sentence,
  shortDate,
} from './WsUi'

const LOADING: DcBlock[] = [{ t: 'list', title: '', items: [] } as DcBlock]

type StatusFilter = 'all' | 'ACTIVE' | 'PAUSED'

export function WholesaleCompaniesScreen() {
  const [openId, setOpenId] = useState<string | null>(null)
  if (openId) return <CompanyDetailView id={openId} onBack={() => setOpenId(null)} />
  return <CompanyList onOpen={setOpenId} />
}

// ── List ────────────────────────────────────────────────────────────────

function CompanyList({ onOpen }: { onOpen: (id: string) => void }) {
  const qc = useQueryClient()
  const [status, setStatus] = useState<StatusFilter>('all')
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const debounced = useDebouncedValue(search.trim(), 300)

  const overview = useQuery({ queryKey: ['b2b', 'overview'], queryFn: b2bApi.overview, staleTime: 30_000 })
  const list = useQuery({
    queryKey: ['b2b', 'companies', status, debounced],
    queryFn: () =>
      b2bApi.companies({
        ...(status !== 'all' ? { status } : {}),
        ...(debounced ? { search: debounced } : {}),
      }),
    staleTime: 15_000,
  })
  const rows = list.data?.companies ?? []
  const o = overview.data

  return (
    <WsScreen
      screen="wholesale-companies"
      title="Companies"
      sources={[list, overview]}
      onSync={() => {
        void list.refetch()
        void overview.refetch()
      }}
      actions={[{ label: 'Add company', icon: 'icon-plus', variant: 'primary', onClick: () => setCreating(true) }]}
    >
      <WsMetrics
        items={[
          { label: 'Active companies', value: o ? o.activeCompanies : '—' },
          { label: 'Wholesale orders · 30 days', value: o ? o.orders30d : '—' },
          { label: 'Wholesale sales · 30 days', value: o ? money(o.revenue30d) : '—' },
          { label: 'Overdue payments', value: o ? o.overdueOrders : '—' },
        ]}
      />

      <section className="ws-card">
        <div className="ws-toolbar">
          <WsTabs<StatusFilter>
            value={status}
            onChange={setStatus}
            tabs={[
              { id: 'all', label: 'All' },
              { id: 'ACTIVE', label: 'Active', count: o?.activeCompanies },
              { id: 'PAUSED', label: 'Paused', count: o?.pausedCompanies },
            ]}
          />
          <WsSearch value={search} onChange={setSearch} placeholder="Search companies, buyers or phone" />
        </div>
        {list.isLoading ? (
          <DcLoadingState blocks={LOADING} />
        ) : list.isError ? (
          <DcErrorState error={errorText(list.error, 'Could not load this page')} onRetry={() => void list.refetch()} />
        ) : rows.length === 0 ? (
          <WsEmpty
            title={debounced || status !== 'all' ? 'No companies match' : 'Add your first wholesale company'}
            body="A company is a business that buys from you wholesale. Give it locations, buyers, payment terms and a catalog."
            action={
              <button type="button" className="ws-btn ws-btn--primary" onClick={() => setCreating(true)}>
                Add company
              </button>
            }
          />
        ) : (
          <div className="ws-table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Locations</th>
                  <th>Payment terms</th>
                  <th className="is-num">Orders</th>
                  <th className="is-num">Total spent</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    className="is-link"
                    tabIndex={0}
                    onClick={() => onOpen(row.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') onOpen(row.id)
                    }}
                  >
                    <td>
                      <span className="ws-cell-title">{row.name}</span>
                      <span className="ws-cell-sub">
                        {row.mainContact ? `${row.mainContact.name} · ${row.mainContact.phone}` : 'No buyer yet'}
                      </span>
                    </td>
                    <td>{row.locationCount}</td>
                    <td>
                      {termsLabel(row.paymentTerms)}
                      {row.depositPercent > 0 ? (
                        <span className="ws-cell-sub">{row.depositPercent}% deposit</span>
                      ) : null}
                    </td>
                    <td className="is-num">{row.orderCount}</td>
                    <td className="is-num">{money(row.totalSpent)}</td>
                    <td>
                      <WsBadge tone={row.status === 'ACTIVE' ? 'ok' : 'warn'}>{sentence(row.status)}</WsBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <CompanyCreateModal
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(id) => {
          setCreating(false)
          void qc.invalidateQueries({ queryKey: ['b2b'] })
          onOpen(id)
        }}
      />
    </WsScreen>
  )
}

// ── Create ──────────────────────────────────────────────────────────────

interface LocationDraft {
  name: string
  recipient: string
  phone: string
  addressLine: string
  city: string
  district: string
  division: string
  postalCode: string
  country: string
  taxId: string
  taxExempt: boolean
  paymentTerms: '' | PaymentTerms
  depositPercent: string
  catalogIds: string[]
}

const EMPTY_LOCATION: LocationDraft = {
  name: 'Main location',
  recipient: '',
  phone: '',
  addressLine: '',
  city: '',
  district: '',
  division: '',
  postalCode: '',
  country: 'Bangladesh',
  taxId: '',
  taxExempt: false,
  paymentTerms: '',
  depositPercent: '',
  catalogIds: [],
}

function toLocationDraft(location: CompanyLocation): LocationDraft {
  return {
    name: location.name,
    recipient: location.recipient ?? '',
    phone: location.phone ?? '',
    addressLine: location.addressLine ?? '',
    city: location.city ?? '',
    district: location.district ?? '',
    division: location.division ?? '',
    postalCode: location.postalCode ?? '',
    country: location.country || 'Bangladesh',
    taxId: location.taxId ?? '',
    taxExempt: location.taxExempt,
    paymentTerms: location.paymentTerms ?? '',
    depositPercent: location.depositPercent == null ? '' : String(location.depositPercent),
    catalogIds: location.catalogs.map((c) => c.id),
  }
}

function locationInput(draft: LocationDraft, withCatalogs: boolean): LocationInput {
  return {
    name: draft.name.trim(),
    recipient: draft.recipient.trim() || null,
    phone: draft.phone.trim() || null,
    addressLine: draft.addressLine.trim() || null,
    city: draft.city.trim() || null,
    district: draft.district.trim() || null,
    division: draft.division.trim() || null,
    postalCode: draft.postalCode.trim() || null,
    country: draft.country.trim() || 'Bangladesh',
    taxId: draft.taxId.trim() || null,
    taxExempt: draft.taxExempt,
    paymentTerms: draft.paymentTerms || null,
    depositPercent: draft.depositPercent.trim() ? Number(draft.depositPercent) : null,
    ...(withCatalogs ? { catalogIds: draft.catalogIds } : {}),
  }
}

function LocationFields({
  draft,
  set,
  showTerms,
}: {
  draft: LocationDraft
  set: (patch: Partial<LocationDraft>) => void
  showTerms: boolean
}) {
  return (
    <div className="ws-grid">
      <WsField label="Location name">
        <input className="ws-input" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
      </WsField>
      <WsField label="Recipient">
        <input
          className="ws-input"
          value={draft.recipient}
          onChange={(e) => set({ recipient: e.target.value })}
          placeholder="Who receives deliveries"
        />
      </WsField>
      <WsField label="Phone">
        <input className="ws-input" value={draft.phone} onChange={(e) => set({ phone: e.target.value })} />
      </WsField>
      <WsField label="Country">
        <input className="ws-input" value={draft.country} onChange={(e) => set({ country: e.target.value })} />
      </WsField>
      <WsField label="Address" wide>
        <input
          className="ws-input"
          value={draft.addressLine}
          onChange={(e) => set({ addressLine: e.target.value })}
        />
      </WsField>
      <WsField label="City / area">
        <input className="ws-input" value={draft.city} onChange={(e) => set({ city: e.target.value })} />
      </WsField>
      <WsField label="District">
        <input className="ws-input" value={draft.district} onChange={(e) => set({ district: e.target.value })} />
      </WsField>
      <WsField label="Division">
        <input className="ws-input" value={draft.division} onChange={(e) => set({ division: e.target.value })} />
      </WsField>
      <WsField label="Postal code">
        <input
          className="ws-input"
          value={draft.postalCode}
          onChange={(e) => set({ postalCode: e.target.value })}
        />
      </WsField>
      <WsField label="Tax ID (BIN / VAT)">
        <input className="ws-input" value={draft.taxId} onChange={(e) => set({ taxId: e.target.value })} />
      </WsField>
      <div className="ws-field" style={{ justifyContent: 'flex-end' }}>
        <label className="ws-check">
          <input
            type="checkbox"
            checked={draft.taxExempt}
            onChange={(e) => set({ taxExempt: e.target.checked })}
          />
          Tax exempt
        </label>
      </div>
      {showTerms ? (
        <>
          <WsField label="Payment terms" hint="Leave on company default to inherit">
            <select
              className="ws-select"
              value={draft.paymentTerms}
              onChange={(e) => set({ paymentTerms: e.target.value as LocationDraft['paymentTerms'] })}
            >
              <option value="">Company default</option>
              {PAYMENT_TERMS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </WsField>
          <WsField label="Deposit %" hint="Blank = company default">
            <input
              className="ws-input"
              inputMode="numeric"
              value={draft.depositPercent}
              onChange={(e) => set({ depositPercent: e.target.value.replace(/[^\d]/g, '').slice(0, 3) })}
            />
          </WsField>
        </>
      ) : null}
    </div>
  )
}

function CompanyCreateModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: (id: string) => void
}) {
  const [name, setName] = useState('')
  const [externalId, setExternalId] = useState('')
  const [terms, setTerms] = useState<PaymentTerms>('DUE_ON_RECEIPT')
  const [deposit, setDeposit] = useState('')
  const [location, setLocation] = useState<LocationDraft>(EMPTY_LOCATION)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setName('')
    setExternalId('')
    setTerms('DUE_ON_RECEIPT')
    setDeposit('')
    setLocation(EMPTY_LOCATION)
  }, [open])

  const submit = async () => {
    if (!name.trim()) {
      toastWarn('Company name is required')
      return
    }
    setBusy(true)
    try {
      const input: CompanyInput = {
        name: name.trim(),
        externalId: externalId.trim() || null,
        paymentTerms: terms,
        depositPercent: Number(deposit) || 0,
        location: locationInput({ ...location, paymentTerms: '', depositPercent: '' }, false),
      }
      const created = await b2bApi.createCompany(input)
      toastOk(`${name.trim()} added`)
      onCreated(created.id)
    } catch (error) {
      toastFail(errorText(error, 'Could not add the company'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <DcModal
      open={open}
      title="Add company"
      confirmLabel="Save company"
      busy={busy}
      busyLabel="Saving…"
      width="720px"
      onClose={onClose}
      onConfirm={() => void submit()}
    >
      <div style={{ display: 'grid', gap: 16 }}>
        <div className="ws-grid">
          <WsField label="Company name">
            <input className="ws-input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </WsField>
          <WsField label="Company ID" hint="Optional, from your own books">
            <input className="ws-input" value={externalId} onChange={(e) => setExternalId(e.target.value)} />
          </WsField>
          <WsField label="Payment terms">
            <select className="ws-select" value={terms} onChange={(e) => setTerms(e.target.value as PaymentTerms)}>
              {PAYMENT_TERMS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </WsField>
          <WsField label="Deposit %" hint="Collected up front on each order">
            <input
              className="ws-input"
              inputMode="numeric"
              value={deposit}
              onChange={(e) => setDeposit(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
              placeholder="0"
            />
          </WsField>
        </div>
        <p className="ws-field__label" style={{ margin: 0 }}>
          First location
        </p>
        <LocationFields draft={location} set={(patch) => setLocation((d) => ({ ...d, ...patch }))} showTerms={false} />
      </div>
    </DcModal>
  )
}

// ── Detail ──────────────────────────────────────────────────────────────

function CompanyDetailView({ id, onBack }: { id: string; onBack: () => void }) {
  const qc = useQueryClient()
  const { confirm, confirmDialog } = useDcConfirm()
  const detail = useQuery({ queryKey: ['b2b', 'company', id], queryFn: () => b2bApi.company(id) })
  const catalogs = useQuery({ queryKey: ['b2b', 'catalogs'], queryFn: b2bApi.catalogs, staleTime: 30_000 })
  const [editingLocation, setEditingLocation] = useState<CompanyLocation | 'new' | null>(null)
  const [addingContact, setAddingContact] = useState(false)
  const [editingDetails, setEditingDetails] = useState(false)
  const [terms, setTerms] = useState<PaymentTerms>('DUE_ON_RECEIPT')
  const [deposit, setDeposit] = useState('0')
  const [busy, setBusy] = useState(false)
  const company = detail.data

  useEffect(() => {
    if (!company) return
    setTerms(company.paymentTerms)
    setDeposit(String(company.depositPercent))
  }, [company])

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['b2b'] })
  }

  const run = async (work: () => Promise<unknown>, ok: string, fail: string) => {
    setBusy(true)
    try {
      await work()
      toastOk(ok)
      refresh()
      return true
    } catch (error) {
      toastFail(errorText(error, fail))
      return false
    } finally {
      setBusy(false)
    }
  }

  if (detail.isLoading || !company) {
    return (
      <WsScreen screen="wholesale-companies" title="Company" sources={[detail]} onSync={() => void detail.refetch()} onBack={onBack}>
        {detail.isError ? (
          <DcErrorState error={errorText(detail.error, 'Could not load this page')} onRetry={() => void detail.refetch()} />
        ) : (
          <DcLoadingState blocks={LOADING} />
        )}
      </WsScreen>
    )
  }

  const termsDirty = terms !== company.paymentTerms || Number(deposit || 0) !== company.depositPercent
  const locationName = (locationId: string | null) =>
    locationId ? company.locations.find((l) => l.id === locationId)?.name ?? 'Location' : 'All locations'

  return (
    <WsScreen
      screen="wholesale-companies"
      title={company.name}
      sources={[detail]}
      onSync={() => void detail.refetch()}
      onBack={onBack}
      actions={[
        {
          label: company.status === 'ACTIVE' ? 'Pause ordering' : 'Resume ordering',
          icon: company.status === 'ACTIVE' ? 'icon-pause' : 'icon-play',
          onClick: () =>
            void run(
              () => b2bApi.updateCompany(id, { status: company.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE' }),
              company.status === 'ACTIVE' ? 'Ordering paused' : 'Ordering resumed',
              'Could not change the status',
            ),
        },
        {
          label: 'Delete company',
          icon: 'icon-trash-2',
          onClick: async () => {
            const ok = await confirm({
              title: `Delete ${company.name}?`,
              subtitle: 'Its locations, buyers links and draft orders are removed. Companies with orders cannot be deleted — pause them instead.',
              confirmLabel: 'Delete',
              danger: true,
            })
            if (!ok) return
            if (await run(() => b2bApi.deleteCompany(id), 'Company deleted', 'Could not delete the company')) onBack()
          },
        },
      ]}
    >
      <div className="ws-detail-head">
        <WsBadge tone={company.status === 'ACTIVE' ? 'ok' : 'warn'}>
          {company.status === 'ACTIVE' ? 'Ordering approved' : 'Ordering paused'}
        </WsBadge>
        {company.externalId ? <WsBadge>ID {company.externalId}</WsBadge> : null}
        {company.inquiries[0]?.referenceCode ? <WsBadge tone="info">From request {company.inquiries[0].referenceCode}</WsBadge> : null}
      </div>

      <div className="ws-layout">
        <div className="ws-stack">
          <WsCard
            title="Locations"
            flush
            actions={
              <button type="button" className="ws-btn" onClick={() => setEditingLocation('new')}>
                Add location
              </button>
            }
          >
            <div className="ws-rows">
              {company.locations.map((location) => (
                <div key={location.id} className="ws-row">
                  <div className="ws-row__main">
                    <span className="ws-cell-title">{location.name}</span>
                    <span className="ws-cell-sub">
                      {[location.recipient, location.phone, location.addressLine, location.city, location.district, location.country]
                        .filter(Boolean)
                        .join(', ') || 'No address yet'}
                    </span>
                    <div className="ws-chips">
                      <WsBadge>{termsLabel(location.paymentTerms ?? company.paymentTerms)}</WsBadge>
                      {location.taxExempt ? <WsBadge tone="info">Tax exempt</WsBadge> : null}
                      {location.taxId ? <WsBadge>Tax ID {location.taxId}</WsBadge> : null}
                      {location.catalogs.length ? (
                        location.catalogs.map((c) => (
                          <WsBadge key={c.id} tone={c.status === 'ACTIVE' ? 'ok' : 'mute'}>
                            {c.title}
                          </WsBadge>
                        ))
                      ) : (
                        <WsBadge tone="warn">No catalog — retail prices</WsBadge>
                      )}
                    </div>
                  </div>
                  <button type="button" className="ws-btn ws-btn--plain" onClick={() => setEditingLocation(location)}>
                    Edit
                  </button>
                </div>
              ))}
            </div>
          </WsCard>

          <WsCard
            title="Customers"
            flush
            actions={
              <button type="button" className="ws-btn" onClick={() => setAddingContact(true)}>
                Add customer
              </button>
            }
          >
            {company.contacts.length === 0 ? (
              <p className="ws-muted" style={{ padding: '0 16px 16px', margin: 0 }}>
                No buyers yet. Add a customer so they can see wholesale prices and send orders from the storefront.
              </p>
            ) : (
              <div className="ws-rows">
                {company.contacts.map((contact) => (
                  <div key={contact.id} className="ws-row">
                    <div className="ws-row__main">
                      <span className="ws-cell-title">
                        {`${contact.customer.firstName} ${contact.customer.lastName}`.trim()}
                      </span>
                      <span className="ws-cell-sub">
                        {[contact.customer.phone, contact.customer.email].filter(Boolean).join(' · ')}
                      </span>
                      <div className="ws-chips">
                        {contact.isMain ? <WsBadge tone="info">Main contact</WsBadge> : null}
                        <WsBadge>{contact.role === 'ADMIN' ? 'Location admin' : 'Ordering only'}</WsBadge>
                        <WsBadge>{locationName(contact.locationId)}</WsBadge>
                      </div>
                    </div>
                    <select
                      className="ws-select"
                      style={{ width: 150 }}
                      value={contact.role}
                      aria-label="Role"
                      disabled={busy}
                      onChange={(e) =>
                        void run(
                          () => b2bApi.updateContact(contact.id, { role: e.target.value as ContactRole }),
                          'Role updated',
                          'Could not change the role',
                        )
                      }
                    >
                      <option value="ADMIN">Location admin</option>
                      <option value="ORDERING">Ordering only</option>
                    </select>
                    {!contact.isMain ? (
                      <button
                        type="button"
                        className="ws-btn ws-btn--plain"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            () => b2bApi.updateContact(contact.id, { isMain: true }),
                            'Main contact changed',
                            'Could not change the main contact',
                          )
                        }
                      >
                        Make main
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="ws-btn ws-btn--plain ws-btn--danger"
                      disabled={busy}
                      onClick={async () => {
                        const ok = await confirm({
                          title: 'Remove this buyer from the company?',
                          subtitle: 'The customer account stays; it just stops seeing wholesale prices.',
                          confirmLabel: 'Remove',
                          danger: true,
                        })
                        if (ok) void run(() => b2bApi.removeContact(contact.id), 'Buyer removed', 'Could not remove the buyer')
                      }}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </WsCard>

          <CompanyOrdersCard company={company} />
        </div>

        <div className="ws-stack">
          <WsCard
            title="Company"
            actions={
              <button type="button" className="ws-btn ws-btn--plain" onClick={() => setEditingDetails(true)}>
                Edit
              </button>
            }
          >
            <dl className="ws-kv">
              <div>
                <dt>Orders</dt>
                <dd>{company.orderCount}</dd>
              </div>
              <div>
                <dt>Total spent</dt>
                <dd>{money(company.totalSpent)}</dd>
              </div>
              <div>
                <dt>Customer since</dt>
                <dd>{shortDate(company.createdAt)}</dd>
              </div>
            </dl>
            {company.note ? (
              <p className="ws-muted" style={{ margin: '12px 0 0', whiteSpace: 'pre-wrap' }}>
                {company.note}
              </p>
            ) : null}
          </WsCard>

          <WsCard
            title="Payment terms"
            footer={
              termsDirty ? (
                <button
                  type="button"
                  className="ws-btn ws-btn--primary"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => b2bApi.updateCompany(id, { paymentTerms: terms, depositPercent: Number(deposit) || 0 }),
                      'Payment terms saved',
                      'Could not save payment terms',
                    )
                  }
                >
                  Save
                </button>
              ) : undefined
            }
          >
            <div style={{ display: 'grid', gap: 12 }}>
              <WsField label="Default terms" hint="Locations can override">
                <select className="ws-select" value={terms} onChange={(e) => setTerms(e.target.value as PaymentTerms)}>
                  {PAYMENT_TERMS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </WsField>
              <WsField label="Deposit %" hint="Collected before the order ships">
                <input
                  className="ws-input"
                  inputMode="numeric"
                  value={deposit}
                  onChange={(e) => setDeposit(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
                />
              </WsField>
            </div>
          </WsCard>
        </div>
      </div>

      <LocationModal
        companyId={id}
        location={editingLocation}
        catalogs={catalogs.data?.catalogs ?? []}
        canDelete={company.locations.length > 1}
        onClose={() => setEditingLocation(null)}
        onSaved={() => {
          setEditingLocation(null)
          refresh()
        }}
      />
      <ContactModal
        open={addingContact}
        company={company}
        onClose={() => setAddingContact(false)}
        onSaved={() => {
          setAddingContact(false)
          refresh()
        }}
      />
      <DetailsModal
        open={editingDetails}
        company={company}
        onClose={() => setEditingDetails(false)}
        onSaved={() => {
          setEditingDetails(false)
          refresh()
        }}
      />
      {confirmDialog}
    </WsScreen>
  )
}

function CompanyOrdersCard({ company }: { company: CompanyDetail }) {
  return (
    <WsCard title="Orders and drafts" flush>
      {company.orders.length === 0 && company.drafts.length === 0 ? (
        <p className="ws-muted" style={{ padding: '0 16px 16px', margin: 0 }}>
          No wholesale orders yet. Create a draft order from Wholesale → Orders.
        </p>
      ) : (
        <div className="ws-table-wrap">
          <table className="ws-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Date</th>
                <th>Status</th>
                <th>Payment</th>
                <th className="is-num">Total</th>
              </tr>
            </thead>
            <tbody>
              {company.orders.map((order) => {
                const overdue =
                  Boolean(order.paymentDueAt) &&
                  new Date(order.paymentDueAt!).getTime() < Date.now() &&
                  (order.paymentStatus === 'UNPAID' || order.paymentStatus === 'PENDING')
                return (
                  <tr key={order.id}>
                    <td>
                      <span className="ws-cell-title">{order.invoiceNumber}</span>
                      <span className="ws-cell-sub">{termsLabel(order.paymentTerms)}</span>
                    </td>
                    <td>{shortDate(order.createdAt)}</td>
                    <td>
                      <WsBadge tone={orderStatusTone(order.status)}>{sentence(order.status)}</WsBadge>
                    </td>
                    <td>
                      <WsBadge tone={paymentTone(order.paymentStatus, overdue)}>
                        {overdue ? 'Overdue' : sentence(order.paymentStatus)}
                      </WsBadge>
                      {order.paymentDueAt ? <span className="ws-cell-sub">Due {shortDate(order.paymentDueAt)}</span> : null}
                    </td>
                    <td className="is-num">{money(order.total)}</td>
                  </tr>
                )
              })}
              {company.drafts.map((draft) => (
                <tr key={draft.id}>
                  <td>
                    <span className="ws-cell-title">{draft.code}</span>
                    <span className="ws-cell-sub">Draft order</span>
                  </td>
                  <td>{shortDate(draft.createdAt)}</td>
                  <td>
                    <WsBadge tone={draft.status === 'REQUESTED' ? 'warn' : draft.status === 'COMPLETED' ? 'ok' : 'mute'}>
                      {sentence(draft.status)}
                    </WsBadge>
                  </td>
                  <td>—</td>
                  <td className="is-num">{money(draft.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </WsCard>
  )
}

function LocationModal({
  companyId,
  location,
  catalogs,
  canDelete,
  onClose,
  onSaved,
}: {
  companyId: string
  location: CompanyLocation | 'new' | null
  catalogs: Array<{ id: string; title: string; status: string }>
  canDelete: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const [draft, setDraft] = useState<LocationDraft>(EMPTY_LOCATION)
  const [busy, setBusy] = useState(false)
  const { confirm, confirmDialog } = useDcConfirm()

  useEffect(() => {
    if (location === 'new') setDraft({ ...EMPTY_LOCATION, name: '' })
    else if (location) setDraft(toLocationDraft(location))
  }, [location])

  const save = async () => {
    if (!draft.name.trim()) {
      toastWarn('Location name is required')
      return
    }
    setBusy(true)
    try {
      if (location === 'new') await b2bApi.createLocation(companyId, locationInput(draft, true))
      else if (location) await b2bApi.updateLocation(location.id, locationInput(draft, true))
      toastOk(location === 'new' ? 'Location added' : 'Location saved')
      onSaved()
    } catch (error) {
      toastFail(errorText(error, 'Could not save the location'))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!location || location === 'new') return
    const ok = await confirm({
      title: `Delete ${location.name}?`,
      subtitle: 'Buyers assigned to it will be able to order for any location.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    try {
      await b2bApi.deleteLocation(location.id)
      toastOk('Location deleted')
      onSaved()
    } catch (error) {
      toastFail(errorText(error, 'Could not delete the location'))
    } finally {
      setBusy(false)
    }
  }

  const toggleCatalog = (id: string) =>
    setDraft((d) => ({
      ...d,
      catalogIds: d.catalogIds.includes(id) ? d.catalogIds.filter((c) => c !== id) : [...d.catalogIds, id],
    }))

  return (
    <>
      <DcModal
        open={location !== null}
        title={location === 'new' ? 'Add location' : 'Edit location'}
        confirmLabel="Save location"
        busy={busy}
        busyLabel="Saving…"
        width="720px"
        onClose={onClose}
        onConfirm={() => void save()}
      >
        <div style={{ display: 'grid', gap: 16 }}>
          <LocationFields draft={draft} set={(patch) => setDraft((d) => ({ ...d, ...patch }))} showTerms />
          <div className="ws-field">
            <span className="ws-field__label">Catalogs</span>
            {catalogs.length === 0 ? (
              <span className="ws-field__hint">No catalogs yet — create one under Wholesale → Catalogs.</span>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
                {catalogs.map((catalog) => (
                  <label key={catalog.id} className="ws-check">
                    <input
                      type="checkbox"
                      checked={draft.catalogIds.includes(catalog.id)}
                      onChange={() => toggleCatalog(catalog.id)}
                    />
                    {catalog.title}
                    {catalog.status !== 'ACTIVE' ? <WsBadge>{sentence(catalog.status)}</WsBadge> : null}
                  </label>
                ))}
              </div>
            )}
          </div>
          {location !== 'new' && canDelete ? (
            <div>
              <button type="button" className="ws-btn ws-btn--plain ws-btn--danger" onClick={() => void remove()}>
                Delete location
              </button>
            </div>
          ) : null}
        </div>
      </DcModal>
      {confirmDialog}
    </>
  )
}

function ContactModal({
  open,
  company,
  onClose,
  onSaved,
}: {
  open: boolean
  company: CompanyDetail
  onClose: () => void
  onSaved: () => void
}) {
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<CustomerHit | null>(null)
  const [role, setRole] = useState<ContactRole>('ORDERING')
  const [locationId, setLocationId] = useState('')
  const [busy, setBusy] = useState(false)
  const debounced = useDebouncedValue(query.trim(), 300)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setPicked(null)
    setRole('ORDERING')
    setLocationId('')
  }, [open])

  const hits = useQuery({
    queryKey: ['b2b', 'customer-search', debounced],
    queryFn: () => b2bApi.customerSearch(debounced),
    enabled: open && debounced.length >= 2,
  })

  const save = async () => {
    if (!picked) {
      toastWarn('Pick a customer first')
      return
    }
    setBusy(true)
    try {
      await b2bApi.addContact(company.id, { customerId: picked.id, role, locationId: locationId || null })
      toastOk(`${picked.name} can now order for ${company.name}`)
      onSaved()
    } catch (error) {
      toastFail(errorText(error, 'Could not add the customer'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <DcModal
      open={open}
      title="Add customer to company"
      subtitle="The customer signs in on the storefront and sees this company's wholesale prices."
      confirmLabel="Add customer"
      busy={busy}
      busyLabel="Adding…"
      disabled={!picked}
      width="560px"
      onClose={onClose}
      onConfirm={() => void save()}
    >
      <div style={{ display: 'grid', gap: 14 }}>
        <WsSearch value={query} onChange={setQuery} placeholder="Search customers by name, phone or email" />
        {debounced.length >= 2 ? (
          <div className="ws-pick">
            {hits.isLoading ? (
              <p className="ws-muted" style={{ padding: 10, margin: 0 }}>
                Searching…
              </p>
            ) : (hits.data?.customers ?? []).length === 0 ? (
              <p className="ws-muted" style={{ padding: 10, margin: 0 }}>
                No customers match. The buyer needs a storefront account first.
              </p>
            ) : (
              hits.data?.customers.map((customer) => (
                <button
                  key={customer.id}
                  type="button"
                  className="ws-pick__item"
                  disabled={Boolean(customer.company)}
                  onClick={() => setPicked(customer)}
                  style={picked?.id === customer.id ? { background: 'var(--surface-2)' } : undefined}
                >
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="ws-cell-title">{customer.name}</span>
                    <span className="ws-cell-sub">
                      {[customer.phone, customer.email].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {customer.company ? (
                    <WsBadge>{customer.company.name}</WsBadge>
                  ) : picked?.id === customer.id ? (
                    <WsBadge tone="ok">Selected</WsBadge>
                  ) : null}
                </button>
              ))
            )}
          </div>
        ) : null}
        <div className="ws-grid">
          <WsField label="Role">
            <select className="ws-select" value={role} onChange={(e) => setRole(e.target.value as ContactRole)}>
              <option value="ORDERING">Ordering only</option>
              <option value="ADMIN">Location admin</option>
            </select>
          </WsField>
          <WsField label="Orders for">
            <select className="ws-select" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              <option value="">All locations</option>
              {company.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </WsField>
        </div>
      </div>
    </DcModal>
  )
}

function DetailsModal({
  open,
  company,
  onClose,
  onSaved,
}: {
  open: boolean
  company: CompanyDetail
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(company.name)
  const [externalId, setExternalId] = useState(company.externalId ?? '')
  const [note, setNote] = useState(company.note ?? '')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(company.name)
    setExternalId(company.externalId ?? '')
    setNote(company.note ?? '')
  }, [open, company])

  const save = async () => {
    setBusy(true)
    try {
      await b2bApi.updateCompany(company.id, {
        name: name.trim(),
        externalId: externalId.trim() || null,
        note: note.trim() || null,
      })
      toastOk('Company saved')
      onSaved()
    } catch (error) {
      toastFail(errorText(error, 'Could not save the company'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <DcModal
      open={open}
      title="Edit company"
      confirmLabel="Save"
      busy={busy}
      busyLabel="Saving…"
      width="560px"
      onClose={onClose}
      onConfirm={() => void save()}
    >
      <div className="ws-grid">
        <WsField label="Company name">
          <input className="ws-input" value={name} onChange={(e) => setName(e.target.value)} />
        </WsField>
        <WsField label="Company ID">
          <input className="ws-input" value={externalId} onChange={(e) => setExternalId(e.target.value)} />
        </WsField>
        <WsField label="Note" wide>
          <textarea className="ws-textarea" value={note} onChange={(e) => setNote(e.target.value)} />
        </WsField>
      </div>
    </DcModal>
  )
}
