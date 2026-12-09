const isProd = process.env.NODE_ENV === 'production'

/** User-facing copy when admin cannot reach the API. */
export function apiOfflineMessage(context = 'data'): string {
  if (isProd) {
    return `The store could not be reached, so ${context} did not load. Refresh in a moment.`
  }
  return `API offline — start pnpm dev:stack (or pnpm dev:api on :4000) and refresh.`
}

export function apiOfflineSaveMessage(): string {
  if (isProd) {
    return 'The store could not be reached. Try saving again in a moment.'
  }
  return 'API unreachable — retry the health check (or start pnpm dev:stack), then save again.'
}

export function apiOfflineHintShort(): string {
  return isProd ? 'Offline right now' : 'Start pnpm dev:api'
}
