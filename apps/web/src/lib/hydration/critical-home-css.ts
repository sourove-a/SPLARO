/** Inline fallback so marquee/hero never collapse when a stale CSS chunk 404s.
 *  Also paints html/body immediately — stops the hard-reload white flash before CSS.
 *  Home topbar: dark from first paint (before React sets data-home-hero). */
export const CRITICAL_HOME_CSS = `
html,body{background:#fff;color:#111;scroll-behavior:auto!important}
.home-flow-strip{overflow:hidden;margin:0 auto .85rem;max-width:min(920px,calc(100% - 2.5rem));border-radius:999px}
.home-flow-strip__viewport{overflow:hidden;padding:.42rem 0}
.home-flow-strip__track{display:flex;width:max-content;align-items:center;flex-wrap:nowrap;animation:home-flow-marquee 36s linear infinite}
.home-flow-strip__group{display:flex;width:max-content;align-items:center;flex-shrink:0}
.home-flow-strip__item{display:inline-flex;align-items:center;gap:.55rem;padding:0 1.5rem;flex-shrink:0;white-space:nowrap}
.home-flow-strip__text{white-space:nowrap;font-size:.62rem;font-weight:550;letter-spacing:.14em;text-transform:uppercase;color:rgba(16,17,20,.62)}
@keyframes home-flow-marquee{from{transform:translate3d(0,0,0)}to{transform:translate3d(-50%,0,0)}}
@media (prefers-reduced-motion:reduce){html[data-os=windows] .home-flow-strip__track{animation:home-flow-marquee 36s linear infinite!important;animation-duration:36s!important}}
@media (max-width:767px){.home-flow-strip{display:none!important}}
.home-hero-slider{position:relative;overflow:hidden;background:radial-gradient(120% 95% at 50% 42%,#fbfaf7 0%,#f2eee8 58%,#e8e2d9 100%)}
@media (min-width:1024px){.home-hero-slider{min-height:clamp(420px,72vh,760px)}}
@media (max-width:1023px){.home-hero-slider{min-height:0;margin:.55rem .7rem .75rem;border-radius:.95rem}}
.home-hero-slider .hero-slide{position:absolute;inset:0}
.home-hero-slider .hero-bg-image,.home-hero-slider .hero-bg-video{width:100%;height:100%;object-fit:cover}
@media (min-width:1024px){
html:has(.home-hero-slider):not([data-topbar=hidden]):not([data-home-hero=scrolled]) .site-header-glass{top:var(--topbar-height,3rem)}
html[data-topbar=hidden] .site-header-glass,html[data-home-hero=scrolled] .site-header-glass{top:0}
html[data-home-hero=scrolled] .site-topbar{transform:translateY(-100%);opacity:0;visibility:hidden;pointer-events:none}
html:not([data-home-hero=scrolled]):has(.home-hero-slider) .site-topbar{
background:rgba(12,12,14,.88)!important;border-bottom:1px solid rgba(255,255,255,.1)!important;box-shadow:none!important
}
html:not([data-home-hero=scrolled]):has(.home-hero-slider) .site-topbar__inner,
html:not([data-home-hero=scrolled]):has(.home-hero-slider) .site-topbar__label,
html:not([data-home-hero=scrolled]):has(.home-hero-slider) .site-topbar__link,
html:not([data-home-hero=scrolled]):has(.home-hero-slider) .site-topbar__icon-only{
color:rgba(255,255,255,.78)!important
}
html:not([data-home-hero=scrolled]):has(.home-hero-slider) .site-topbar__divider{
background:rgba(255,255,255,.18)!important
}
}
`
