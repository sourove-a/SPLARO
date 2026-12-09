const isProd = process.env.NODE_ENV === 'production'

/** User-facing copy when admin cannot reach the API. */
export function apiOfflineMessage(context = 'data'): string {
  if (isProd) {
    return `The store could not be reached, so ${context} did not load. Refresh in a moment.`
  }
  return `The store could not be reached, so ${context} did not load. Refresh in a moment.`
}

export function apiOfflineSaveMessage(): string {
  if (isProd) {
    return 'The store could not be reached. Try saving again in a moment.'
  }
  return 'The store could not be reached. Try saving again in a moment.'
}

export function apiOfflineHintShort(): string {
  return 'Offline right now'
}
