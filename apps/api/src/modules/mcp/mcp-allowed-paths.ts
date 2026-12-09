/**
 * Paths an MCP link token may call on Nest.
 * Keep this tight — tokens must NOT become full SUPER_ADMIN for arbitrary admin APIs.
 */
export function isMcpAllowedApiPath(pathNorm: string, method: string): boolean {
  const m = method.toUpperCase()

  // Order status — OrderStatusService.applyStatusChange
  if (m === 'PATCH' && /^admin\/orders\/[^/]+\/status$/.test(pathNorm)) {
    return true
  }

  // Variant stock / fields — products.updateVariant (+ inventoryLog)
  if (m === 'PATCH' && /^admin\/products\/[^/]+\/variants\/[^/]+$/.test(pathNorm)) {
    return true
  }

  // Product copy only — the body is narrowed by mcpRejectedBodyKeys below.
  if (m === 'PATCH' && /^admin\/products\/[^/]+$/.test(pathNorm)) {
    return true
  }

  return false
}

/**
 * Fields an MCP token may write on `PATCH admin/products/:id`: the words and
 * SEO text of a product. Price, stock, publish state, media and category stay
 * with the admin panel.
 */
export const MCP_PRODUCT_CONTENT_KEYS = [
  'name',
  'nameBn',
  'description',
  'descriptionBn',
  'shortDescription',
  'metaTitle',
  'metaDescription',
  'tags',
  'fabricContent',
  'fitType',
  'occasion',
  'careInstructions',
  'season',
] as const

/** Body keys an MCP token is not allowed to send on this path (empty = allowed). */
export function mcpRejectedBodyKeys(pathNorm: string, method: string, body: unknown): string[] {
  if (method.toUpperCase() !== 'PATCH' || !/^admin\/products\/[^/]+$/.test(pathNorm)) return []
  if (!body || typeof body !== 'object' || Array.isArray(body)) return []
  const allowed = new Set<string>(MCP_PRODUCT_CONTENT_KEYS)
  return Object.keys(body).filter((key) => !allowed.has(key))
}
