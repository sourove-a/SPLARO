import { getServerApiBaseUrl } from '@splaro/config'
import { WholesaleBuyerPortal } from '@/components/wholesale/WholesaleBuyerPortal'
import { WholesaleForm } from '@/components/wholesale/WholesaleForm'
import { createRouteMetadata } from '@/lib/seo/route-metadata'
import { fetchWithTimeout } from '@/lib/server/build-safe-fetch'

export const metadata = createRouteMetadata({
  title: 'Wholesale & Export — SPLARO',
  description:
    'SPLARO wholesale for retailers, distributors and export partners — apply for a company account with your own catalog prices, volume pricing and payment terms.',
  path: '/wholesale',
})

const STORE_ID = process.env.NEXT_PUBLIC_STORE_ID ?? 'splaro'

type StockImage = { id: string; url: string; title?: string | null }

type Tier = {
  id: string
  slug: string
  name: string
  minUnits: number
  leadTimeDays?: number | null
  summary?: string | null
  perks?: string[]
}

/**
 * Published programme steps. The shop decides whether to publish indicative
 * MOQs at all — with no active tiers this returns empty and the page stays the
 * enquiry-only piece it has always been, rather than showing hollow cards.
 */
async function loadWholesaleTiers(): Promise<Tier[]> {
  try {
    const base = getServerApiBaseUrl()
    const res = await fetchWithTimeout(
      `${base}/storefront/wholesale-tiers?storeId=${encodeURIComponent(STORE_ID)}`,
      { next: { revalidate: 60, tags: ['wholesale-tiers'] } },
    )
    if (!res?.ok) return []
    const data = (await res.json()) as { tiers?: Tier[] }
    return (data.tiers ?? []).filter((tier) => tier.slug?.trim() && tier.name?.trim())
  } catch {
    return []
  }
}

async function loadWholesaleStock(): Promise<StockImage[]> {
  try {
    const base = getServerApiBaseUrl()
    const res = await fetchWithTimeout(
      `${base}/storefront/wholesale-stock?storeId=${encodeURIComponent(STORE_ID)}`,
      { next: { revalidate: 30, tags: ['wholesale-stock'] } },
    )
    if (!res?.ok) return []
    const data = (await res.json()) as { images?: StockImage[] }
    return (data.images ?? []).filter((row) => row.url?.trim())
  } catch {
    return []
  }
}

export default async function WholesalePage() {
  const [stock, tiers] = await Promise.all([loadWholesaleStock(), loadWholesaleTiers()])

  return (
    <main className="ws-page">
      <section className="ws-hero container-luxury" aria-labelledby="ws-title">
        <div className="ws-hero__copy">
          <h1 id="ws-title" className="ws-hero__title">
            Wholesale
          </h1>
          <p className="ws-hero__lede">
            Bulk orders for shops, distributors and export partners.
          </p>
          <div className="ws-hero__actions">
            <a href="#wholesale-apply" className="ws-btn ws-btn--primary">
              Apply now
            </a>
            <a href="/login?next=/wholesale" className="ws-btn">
              Buyer sign-in
            </a>
          </div>
        </div>
        {stock[0]?.url ? (
          <figure className="ws-hero__media">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={stock[0].url} alt={stock[0].title?.trim() || 'SPLARO wholesale stock'} />
          </figure>
        ) : null}
      </section>

      <section id="wholesale-portal" className="container-luxury ws-section" aria-label="Buyer account">
        <WholesaleBuyerPortal />
      </section>

      {tiers.length > 0 ? (
        <section className="container-luxury ws-section" aria-labelledby="ws-tiers-title">
          <header className="ws-section__head">
            <h2 id="ws-tiers-title" className="ws-section__title">
              Programme
            </h2>
          </header>
          <div className="ws-tiers">
            {tiers.map((tier) => (
              <article key={tier.id} className="ws-card ws-tier">
                <h3 className="ws-card__title">{tier.name}</h3>
                <dl className="ws-tier__facts">
                  {tier.minUnits > 0 ? (
                    <div>
                      <dt>From</dt>
                      <dd>{tier.minUnits.toLocaleString('en-US')} pcs</dd>
                    </div>
                  ) : null}
                  {tier.leadTimeDays ? (
                    <div>
                      <dt>Lead time</dt>
                      <dd>{tier.leadTimeDays} days</dd>
                    </div>
                  ) : null}
                </dl>
                {tier.summary ? <p className="ws-muted">{tier.summary}</p> : null}
                {tier.perks?.length ? (
                  <ul className="ws-tier__perks">
                    {tier.perks.map((perk) => (
                      <li key={perk}>{perk}</li>
                    ))}
                  </ul>
                ) : null}
                <a href="#wholesale-apply" className="ws-btn ws-btn--block">
                  Apply as {tier.name}
                </a>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {stock.length > 1 ? (
        <section className="container-luxury ws-section" aria-labelledby="ws-stock-title">
          <header className="ws-section__head">
            <h2 id="ws-stock-title" className="ws-section__title">
              In stock
            </h2>
          </header>
          <div className="ws-gallery">
            {stock.slice(1).map((item) => (
              <figure key={item.id} className="ws-gallery__item">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.url}
                  alt={item.title?.trim() || 'SPLARO wholesale stock'}
                  loading="lazy"
                />
                {item.title?.trim() ? <figcaption>{item.title.trim()}</figcaption> : null}
              </figure>
            ))}
          </div>
        </section>
      ) : null}

      <section id="wholesale-apply" className="container-luxury ws-section" aria-labelledby="ws-apply-title">
        <div className="ws-card ws-apply-card">
          <header className="ws-section__head">
            <h2 id="ws-apply-title" className="ws-section__title">
              Apply
            </h2>
            <p className="ws-muted">We reply within one business day.</p>
          </header>
          <WholesaleForm
            tiers={tiers.map((tier) => ({
              slug: tier.slug,
              name: tier.name,
              minUnits: tier.minUnits,
            }))}
          />
        </div>
      </section>
    </main>
  )
}
