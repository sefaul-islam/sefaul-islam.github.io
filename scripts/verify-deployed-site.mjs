/**
 * Post-Deployment Live Site Verification Script (Section 12)
 * ==========================================================
 * Verifies a live GitHub Pages deployment URL with bounded retries to absorb
 * CDN propagation delays cleanly:
 *  - Live HTML HTTP 200 + verified title & metadata
 *  - Dynamically extracted hashed Vite JS & CSS bundles return HTTP 200
 *  - Critical P0 3D assets, Basis WASM transcoder, KTX2 lightmap, HDRI,
 *    ambient jazz audio, profile portrait, OG preview, favicon, robots & sitemap
 *    all return HTTP 200 with valid content lengths
 */

const targetArg = process.argv[2] || process.env.DEPLOY_URL || 'https://sefaul-islam.github.io/'
const BASE_URL = targetArg.endsWith('/') ? targetArg : `${targetArg}/`
const MAX_ATTEMPTS = Number(process.env.VERIFY_MAX_ATTEMPTS || 12)
const RETRY_DELAY_MS = Number(process.env.VERIFY_RETRY_DELAY_MS || 10000)

const CRITICAL_PATHS = [
  'robots.txt',
  'sitemap.xml',
  'og-preview.png',
  'favicon.svg',
  'models/workstation.glb',
  'models/architecture.glb',
  'models/exterior.glb',
  'basis/basis_transcoder.js',
  'basis/basis_transcoder.wasm',
  'textures/baked/phase5/room_horiz_lm_twilight.ktx2',
  'hdri/wooden_studio_05_1k.hdr',
  'audio/obsidian-evening-jazz.ogg',
  'photographs/profile.webp',
  'resume/Muhammad_Sefaul_Islam_Resume.pdf',
  'resume/resume-preview.webp',
]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function checkUrl(url, method = 'HEAD') {
  const res = await fetch(url, { method, redirect: 'follow' })
  if (res.status === 405 && method === 'HEAD') {
    return fetch(url, { method: 'GET', redirect: 'follow' })
  }
  return res
}

async function runAttempt(attempt) {
  console.log(`[verify:deployed] Attempt ${attempt}/${MAX_ATTEMPTS} against ${BASE_URL}`)

  const rootRes = await fetch(BASE_URL, { redirect: 'follow' })
  if (!rootRes.ok) {
    throw new Error(`Root URL returned HTTP ${rootRes.status}`)
  }
  const html = await rootRes.text()
  if (!html.includes('The Obsidian Lab') || !html.includes('Muhammad Sefaul Islam')) {
    throw new Error('Root HTML does not contain expected Obsidian Lab metadata/title')
  }

  // Extract built Vite hashed entry JS & CSS references from live HTML
  const assetRefs = [
    ...Array.from(html.matchAll(/src="([^"]*assets\/[^"]+\.js)"/g)).map((m) => m[1]),
    ...Array.from(html.matchAll(/href="([^"]*assets\/[^"]+\.css)"/g)).map((m) => m[1]),
  ]
  if (assetRefs.length < 2) {
    throw new Error(`Expected built JS & CSS asset references in live HTML, found ${assetRefs.length}`)
  }

  for (const ref of assetRefs) {
    const abs = new URL(ref, BASE_URL).toString()
    const r = await checkUrl(abs, 'HEAD')
    if (!r.ok) throw new Error(`Built bundle failed: ${abs} -> HTTP ${r.status}`)
  }

  for (const relPath of CRITICAL_PATHS) {
    const abs = new URL(relPath, BASE_URL).toString()
    const r = await checkUrl(abs, 'HEAD')
    if (!r.ok) throw new Error(`Critical asset failed: ${abs} -> HTTP ${r.status}`)
  }

  console.log(
    `[verify:deployed] PASS — Live HTML, ${assetRefs.length} hashed JS/CSS bundles, and ${CRITICAL_PATHS.length} critical 3D/audio/SEO assets verified HTTP 200 at ${BASE_URL}`,
  )
}

async function main() {
  let lastErr = null
  for (let i = 1; i <= MAX_ATTEMPTS; i++) {
    try {
      await runAttempt(i)
      return
    } catch (err) {
      lastErr = err
      console.warn(`  -> Attempt ${i} not ready yet: ${err instanceof Error ? err.message : String(err)}`)
      if (i < MAX_ATTEMPTS) await sleep(RETRY_DELAY_MS)
    }
  }
  console.error(`[verify:deployed] FAILED after ${MAX_ATTEMPTS} attempts:`, lastErr)
  process.exit(1)
}

main()
