import { useState } from 'react'
import { ExternalLink, Globe, Wifi } from 'lucide-react'
import { AdminButton } from '@/components/ui/AdminButton'
import {
  CharCount,
  Field,
  FieldGrid,
  SaveBar,
  SearchListingPreview,
  SectionCard,
  SectionPageHeader,
  SettingsBadge,
  type SectionProps,
} from './shared'

const DEFAULT_DESCRIPTION = 'Premium streetwear brand from Bangladesh.'

/** "https://www.splaro.co/" → "www.splaro.co" — the field stores a bare host. */
function bareDomain(value: string): string {
  return value
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/\/.*$/, '')
    .toLowerCase()
}

/**
 * Search Console hands out a whole tag:
 *   <meta name="google-site-verification" content="abc123" />
 * Accept that as well as the bare token, and keep only the token.
 */
function verificationToken(value: string): string {
  const match = value.match(/content\s*=\s*["']([^"']+)["']/i)
  return (match?.[1] ?? value).trim()
}

export function DomainSection({ draft, setDraft, save, saving, apiOnline }: SectionProps) {
  const descriptionEmpty = !draft.store.description?.trim()
  const domain = bareDomain(draft.store.domain ?? '')
  const [editingDomain, setEditingDomain] = useState(!domain)
  const verification = draft.seo.googleSiteVerification?.trim() ?? ''

  const saveDomain = () => {
    const store = { ...draft.store, domain: bareDomain(draft.store.domain ?? '') }
    setDraft((p) => ({ ...p, store }))
    save({ store }, 'Domain', () => setEditingDomain(!store.domain))
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <SectionPageHeader
        icon={<Wifi size={22} />}
        title="Domain & SEO"
        subtitle="Your web address and how your store shows up in Google."
      />

      <SectionCard
        title="Domains"
        lead="The address customers use to reach your store. It is also used for links in Google, your sitemap, emails and invoices."
      >
        {editingDomain ? (
          <FieldGrid cols={1}>
            <Field label="Primary domain">
              <div className="settings-prefix-input">
                <span className="settings-prefix-input__prefix">https://</span>
                <input
                  className="settings-input"
                  placeholder="splaro.co"
                  autoComplete="off"
                  spellCheck={false}
                  value={draft.store.domain}
                  onChange={(e) => setDraft((p) => ({ ...p, store: { ...p.store, domain: e.target.value } }))}
                />
              </div>
            </Field>
          </FieldGrid>
        ) : (
          <div className="settings-domain-row">
            <span className="settings-domain-row__icon" aria-hidden>
              <Globe size={16} />
            </span>
            <span className="settings-domain-row__copy">
              <span className="settings-domain-row__name">{domain}</span>
              <span className="settings-domain-row__meta">Used for every link to your store</span>
            </span>
            <span className="settings-domain-row__actions">
              <SettingsBadge>Primary</SettingsBadge>
              <AdminButton size="sm" variant="ghost" onClick={() => setEditingDomain(true)}>
                Change
              </AdminButton>
              <a
                className="dc-icon-btn"
                href={`https://${domain}`}
                target="_blank"
                rel="noreferrer"
                title={`Open ${domain}`}
                aria-label={`Open ${domain} in a new tab`}
              >
                <ExternalLink size={15} />
              </a>
            </span>
          </div>
        )}
        {editingDomain ? (
          <SaveBar label="Save domain" saving={saving} disabled={!apiOnline} onClick={saveDomain} />
        ) : null}
      </SectionCard>

      <SectionCard
        title="Search engine listing"
        lead="How your homepage, and any page without its own SEO, appears in Google. Products, collections and legal pages keep their own."
      >
        <SearchListingPreview
          siteName={draft.store.name}
          domain={domain}
          title={draft.seo.metaTitle}
          description={draft.seo.metaDescription}
        />
        <FieldGrid cols={1}>
          <Field label="Page title">
            <input
              className="settings-input"
              maxLength={70}
              placeholder="SPLARO | Premium Fashion for Men, Women & Kids"
              value={draft.seo.metaTitle}
              onChange={(e) => setDraft((p) => ({ ...p, seo: { ...p.seo, metaTitle: e.target.value } }))}
            />
            <CharCount value={draft.seo.metaTitle} ideal={[50, 60]} max={70} />
          </Field>
          <Field label="Meta description">
            <textarea
              className="settings-input min-h-[88px] resize-none"
              maxLength={180}
              placeholder="Shop premium apparel, footwear and accessories for men, women and kids in Bangladesh."
              value={draft.seo.metaDescription}
              onChange={(e) =>
                setDraft((p) => ({ ...p, seo: { ...p.seo, metaDescription: e.target.value } }))
              }
            />
            <CharCount value={draft.seo.metaDescription} ideal={[150, 160]} max={180} />
          </Field>
        </FieldGrid>
        <SaveBar
          label="Save default meta"
          saving={saving}
          disabled={!apiOnline}
          onClick={() => save({ seo: draft.seo }, 'Default meta')}
        />
      </SectionCard>

      <SectionCard
        title="Store details"
        lead="Your brand name and short description, used in page titles, emails and invoices. Same as General → Short description."
      >
        <FieldGrid cols={1}>
          <Field label="Store name">
            <input
              className="settings-input"
              placeholder="SPLARO"
              value={draft.store.name}
              onChange={(e) => setDraft((p) => ({ ...p, store: { ...p.store, name: e.target.value } }))}
            />
          </Field>
          <Field label="Store description">
            <textarea
              className="settings-input min-h-[80px] resize-none"
              placeholder={DEFAULT_DESCRIPTION}
              value={draft.store.description}
              onChange={(e) => setDraft((p) => ({ ...p, store: { ...p.store, description: e.target.value } }))}
            />
            {descriptionEmpty ? (
              <div style={{ marginTop: '0.55rem' }}>
                <AdminButton
                  size="sm"
                  variant="ghost"
                  disabled={!apiOnline || saving}
                  onClick={() => {
                    const store = { ...draft.store, description: DEFAULT_DESCRIPTION }
                    setDraft((p) => ({ ...p, store }))
                    save({ store }, 'Store identity')
                  }}
                >
                  Fill recommended description
                </AdminButton>
              </div>
            ) : null}
          </Field>
        </FieldGrid>
        <SaveBar
          label="Save store identity"
          saving={saving}
          disabled={!apiOnline}
          onClick={() => save({ store: draft.store }, 'Store identity')}
        />
      </SectionCard>

      <SectionCard
        title="Google Search Console"
        aside={
          verification ? (
            <SettingsBadge tone="success">Tag added</SettingsBadge>
          ) : (
            <SettingsBadge>Not added</SettingsBadge>
          )
        }
        lead="Prove to Google that you own this store so you can see searches and fix indexing issues."
      >
        <ol className="settings-steps">
          <li>Open Search Console, add your store address as a URL-prefix property.</li>
          <li>Choose the HTML tag method and copy the tag Google shows you.</li>
          <li>Paste it below and save, then click Verify in Search Console.</li>
        </ol>
        <FieldGrid cols={1}>
          <Field label="Verification tag">
            <input
              className="settings-input"
              autoComplete="off"
              spellCheck={false}
              placeholder="Paste the tag or just the code from Google"
              value={draft.seo.googleSiteVerification}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  seo: { ...p.seo, googleSiteVerification: verificationToken(e.target.value) },
                }))
              }
            />
          </Field>
        </FieldGrid>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <a
            className="dc-btn"
            href="https://search.google.com/search-console"
            target="_blank"
            rel="noreferrer"
            style={{ marginTop: '1.25rem' }}
          >
            Open Search Console
            <ExternalLink size={14} />
          </a>
          <div style={{ marginLeft: 'auto' }}>
            <SaveBar
              label="Save verification"
              saving={saving}
              disabled={!apiOnline}
              onClick={() => save({ seo: draft.seo }, 'Search Console verification')}
            />
          </div>
        </div>
      </SectionCard>
    </div>
  )
}
