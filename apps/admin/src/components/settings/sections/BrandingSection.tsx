import { useRef, useState } from 'react'
import { ImageIcon, Palette } from 'lucide-react'
import { AdminButton } from '@/components/ui/AdminButton'
import { uploadAdminImage } from '@/lib/api/upload'
import { toastFail } from '@/lib/admin/feedback'
import type { AdminSettingsData } from '@/lib/api/settings'
import { SectionCard, SectionPageHeader, FieldGrid, Field, SaveBar, type SectionProps } from './shared'
import { SocialLinksCard } from './ContactSection'

const DEFAULT_FOOTER = {
  storeLabel: 'Store',
  footerTagline: 'Crafted for those who dare to be different.',
  footerCopyright: '© {year} SPLARO. All rights reserved.',
}

const DEFAULT_LOGO = '/images/logo/splaro-logo-black-premium.webp'
const SLOGAN_MAX = 80

type ImageKey = 'logo' | 'favicon' | 'storeImage'

/** Logo and favicon live on both `branding` and `store`; the store image only on `branding`. */
function withImage(d: AdminSettingsData, key: ImageKey, url: string) {
  const branding = { ...d.branding, [key]: url }
  const store = key === 'storeImage' ? d.store : { ...d.store, [key]: url }
  return { branding, store }
}

/**
 * Shopify Brand → image slot: thumbnail, Upload / Replace / Remove, and the
 * path underneath for anyone who pastes a URL. Upload and Remove save straight
 * away (the server confirms through `save`); a typed path waits for Save.
 */
function BrandImageField({
  label,
  hint,
  imageKey,
  square,
  draft,
  setDraft,
  save,
  saving,
  apiOnline,
}: SectionProps & { label: string; hint: string; imageKey: ImageKey; square?: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const value = draft.branding[imageKey] || (imageKey === 'storeImage' ? '' : draft.store[imageKey]) || ''
  const busy = uploading || saving

  const apply = (url: string) => {
    const next = withImage(draft, imageKey, url)
    setDraft((p) => ({ ...p, ...withImage(p, imageKey, url) }))
    save(imageKey === 'storeImage' ? { branding: next.branding } : next, label)
  }

  const onFile = async (file: File | undefined) => {
    if (!file) return
    setUploading(true)
    try {
      const uploaded = await uploadAdminImage(file, 'brands', { pipeline: false })
      apply(uploaded.url)
    } catch (err) {
      toastFail(err instanceof Error ? err.message : `${label} upload failed`)
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="settings-brand-image">
      <div className={`settings-brand-image__thumb${square ? ' is-square' : ''}`}>
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt={`${label} preview`} />
        ) : (
          <ImageIcon size={20} strokeWidth={1.6} aria-label="No image" />
        )}
      </div>
      <div className="settings-brand-image__body">
        <div className="settings-brand-image__head">
          <span className="settings-field__label" title={hint}>
            {label}
          </span>
          <div className="settings-brand-image__actions">
            <AdminButton
              size="sm"
              variant="ghost"
              disabled={!apiOnline || busy}
              onClick={() => fileRef.current?.click()}
            >
              {uploading ? 'Uploading…' : value ? 'Replace' : 'Upload'}
            </AdminButton>
            {value ? (
              <AdminButton size="sm" variant="ghost" disabled={!apiOnline || busy} onClick={() => apply('')}>
                Remove
              </AdminButton>
            ) : null}
          </div>
        </div>
        <input
          className="settings-input"
          aria-label={`${label} URL`}
          placeholder={imageKey === 'storeImage' ? 'https://… or /images/…' : DEFAULT_LOGO}
          value={value}
          onChange={(e) => {
            const url = e.target.value
            setDraft((p) => ({ ...p, ...withImage(p, imageKey, url) }))
          }}
        />
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => void onFile(e.target.files?.[0])}
      />
    </div>
  )
}

export function BrandingSection(props: SectionProps) {
  const { draft, setDraft, save, saving, apiOnline } = props
  const footerSparse =
    !draft.branding.footerTagline?.trim() ||
    !draft.branding.footerCopyright?.trim() ||
    !draft.branding.storeLabel?.trim()
  const noLogo = !draft.branding.logo && !draft.store.logo
  const slogan = draft.branding.footerTagline ?? ''

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <SectionPageHeader
        icon={<Palette size={22} />}
        title="Branding"
        subtitle="Logo, favicon, store image, and footer copy shown on every storefront page."
        badge="Visual"
      />

      <SectionCard title="Logo">
        <div className="settings-brand-images">
          <BrandImageField
            {...props}
            label="Default logo"
            hint="Header and footer. A small WebP (~10KB) loads fastest."
            imageKey="logo"
          />
          <BrandImageField
            {...props}
            label="Square logo"
            hint="Browser tab icon. A square mark works best."
            imageKey="favicon"
            square
          />
          <BrandImageField
            {...props}
            label="Cover image"
            hint="Photo on the footer store card. Leave empty to hide it."
            imageKey="storeImage"
          />
        </div>
        {noLogo ? (
          <div style={{ marginTop: '0.75rem' }}>
            <AdminButton
              size="sm"
              variant="ghost"
              disabled={!apiOnline || saving}
              onClick={() => {
                const next = withImage(draft, 'logo', DEFAULT_LOGO)
                setDraft((p) => ({ ...p, ...withImage(p, 'logo', DEFAULT_LOGO) }))
                save(next, 'Logo')
              }}
            >
              Use default SPLARO logo
            </AdminButton>
          </div>
        ) : null}
        <SaveBar
          label="Save logo"
          saving={saving}
          disabled={!apiOnline}
          onClick={() => save({ store: draft.store, branding: draft.branding }, 'Branding')}
        />
      </SectionCard>

      <SectionCard title="Slogan & footer">
        <FieldGrid cols={1}>
          <Field label="Slogan" hint="One line under the logo in the footer.">
            <input
              className="settings-input"
              placeholder={DEFAULT_FOOTER.footerTagline}
              maxLength={SLOGAN_MAX}
              value={slogan}
              onChange={(e) => setDraft((p) => ({ ...p, branding: { ...p.branding, footerTagline: e.target.value } }))}
            />
            <span className="settings-brand-count">
              {slogan.length}/{SLOGAN_MAX}
            </span>
          </Field>
          <Field label="Store card label" hint="Short label above the footer store block.">
            <input
              className="settings-input"
              placeholder={DEFAULT_FOOTER.storeLabel}
              value={draft.branding.storeLabel}
              onChange={(e) => setDraft((p) => ({ ...p, branding: { ...p.branding, storeLabel: e.target.value } }))}
            />
          </Field>
          <Field label="Copyright line" hint="Legal line at the very bottom of every page. {year} — or any year after © — always shows the current year.">
            <input
              className="settings-input"
              placeholder={DEFAULT_FOOTER.footerCopyright}
              value={draft.branding.footerCopyright}
              onChange={(e) =>
                setDraft((p) => ({ ...p, branding: { ...p.branding, footerCopyright: e.target.value } }))
              }
            />
          </Field>
        </FieldGrid>
        {footerSparse ? (
          <div style={{ margin: '0.75rem 0' }}>
            <AdminButton
              size="sm"
              variant="ghost"
              disabled={!apiOnline || saving}
              onClick={() => {
                const branding = { ...draft.branding, ...DEFAULT_FOOTER }
                setDraft((p) => ({ ...p, branding }))
                save({ branding }, 'Footer copy')
              }}
            >
              Fill recommended footer copy
            </AdminButton>
          </div>
        ) : null}
        <SaveBar
          label="Save footer"
          saving={saving}
          disabled={!apiOnline}
          onClick={() => save({ branding: draft.branding }, 'Footer copy')}
        />
      </SectionCard>

      <SocialLinksCard {...props} />
    </div>
  )
}
