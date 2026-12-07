/**
 * Base-URL-Aware Public Asset Resolver
 * ------------------------------------
 * Ensures all runtime fetches (GLB models, KTX2 textures, Basis WASM transcoder,
 * HDRI environment, ambient jazz audio, photographs, and résumé PDF) resolve
 * cleanly both at root (`https://sefaul-islam.github.io/`) and under any
 * configured Vite `base` subpath (`import.meta.env.BASE_URL`).
 */
export function resolveAssetUrl(assetPath: string, baseOverride?: string): string {
  if (!assetPath) return assetPath
  if (/^(https?:|mailto:|data:|blob:|\/\/)/i.test(assetPath)) return assetPath

  const rawBase =
    baseOverride ??
    (typeof import.meta !== 'undefined' && import.meta.env && typeof import.meta.env.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : '/')

  const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`
  const cleanedPath = assetPath.startsWith('/') ? assetPath.slice(1) : assetPath

  // Avoid double-prefixing if caller already passed a base-prefixed path
  if (normalizedBase !== '/' && assetPath.startsWith(normalizedBase)) {
    return assetPath
  }

  return `${normalizedBase}${cleanedPath}`
}
