import localFont from 'next/font/local'

/** Local files — VPS `next build` must not fetch Google Fonts. */
export const inter = localFont({
  src: './inter-latin-wght.woff2',
  variable: '--font-inter',
  display: 'swap',
  weight: '100 900',
})

/** Titles and figures — the display face in the redesign handoff. */
export const plusJakarta = localFont({
  src: './plus-jakarta-sans-latin-wght.woff2',
  variable: '--font-jakarta',
  display: 'swap',
  // The file is the latin variable cut Google ships at 400..800; asking for a
  // wider range here would let the browser synthesise weights it does not have.
  weight: '400 800',
})

export const notoBengali = localFont({
  src: './noto-sans-bengali-wght.woff2',
  variable: '--font-noto-bengali',
  display: 'swap',
  weight: '100 900',
})
