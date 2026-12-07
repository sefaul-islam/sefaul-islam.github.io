/**
 * Production Asset Budget Validator & Size Report Generator (Section 5)
 * =====================================================================
 * Audits the built `dist/` deployment artifact against established Phase 5/6
 * performance budgets AND GitHub Pages static hosting limits:
 *  - Total dist/ site size <= 25 MB (GitHub Pages hard cap: 1 GB)
 *  - Largest individual file <= 10 MB (GitHub hard cap: 100 MB)
 *  - Primary P0 GLB modules <= 4.5 MB (baseline: 4.13 MB)
 *  - All 8 primary GLB modules <= 5.5 MB (baseline: 5.03 MB)
 *  - Active initial critical transfer (JS+CSS+P0 GLB+HDRI+WASM+Twilight KTX2) <= 12.0 MB
 *  - Zero forbidden dev/source files (.blend, references, phase3_test, .map)
 */

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(ROOT, 'dist')

const BUDGETS = {
  maxTotalDistMB: 25.0,
  maxSingleFileMB: 10.0,
  maxPrimaryP0GlbMB: 4.5,
  maxPrimaryAllGlbMB: 5.5,
  maxInitialCriticalRawMB: 12.0,
  maxMainJsGzipKB: 500,
  maxCssGzipKB: 25,
  maxLazyAppsGzipKB: 25,
  maxAudioTotalMB: 1.5,
  maxDecoderTotalKB: 650,
}

const P0_GLB_FILES = new Set(['models/workstation.glb', 'models/architecture.glb', 'models/exterior.glb'])
const LAZY_APP_PREFIXES = [
  'ProjectsApp-',
  'AboutApp-',
  'AppsLauncherApp-',
  'TerminalApp-',
  'SkillsApp-',
  'ResearchApp-',
  'ContactApp-',
]

function walkFiles(dir, base = dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkFiles(full, base))
    else {
      const stat = fs.statSync(full)
      const rel = path.relative(base, full).replace(/\\/g, '/')
      out.push({ rel, full, bytes: stat.size })
    }
  }
  return out
}

function gzipBytes(fp) {
  return zlib.gzipSync(fs.readFileSync(fp), { level: 9 }).length
}

const fmtMB = (b) => Number((b / (1024 * 1024)).toFixed(3))
const fmtKB = (b) => Number((b / 1024).toFixed(2))

function main() {
  if (!fs.existsSync(DIST)) {
    console.error('ERROR: dist/ does not exist. Run the production build first.')
    process.exit(1)
  }

  let outJson = null
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--out-json=')) outJson = arg.split('=')[1]
  }

  const files = walkFiles(DIST)
  const failures = []

  // Disallowed file audit
  for (const f of files) {
    if (/\.blend\d*$/i.test(f.rel) || f.rel.endsWith('.map') || f.rel.includes('phase3_test') || f.rel.includes('references/')) {
      failures.push(`Forbidden development/source file leaked into dist/: ${f.rel}`)
    }
  }

  const totalBytes = files.reduce((s, f) => s + f.bytes, 0)
  const largestFiles = [...files]
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 12)
    .map((f) => ({ file: f.rel, bytes: f.bytes, kb: fmtKB(f.bytes), mb: fmtMB(f.bytes) }))

  const jsFiles = files.filter((f) => f.rel.startsWith('assets/') && f.rel.endsWith('.js'))
  const cssFiles = files.filter((f) => f.rel.startsWith('assets/') && f.rel.endsWith('.css'))
  const lazyJs = jsFiles.filter((f) => LAZY_APP_PREFIXES.some((p) => path.basename(f.rel).startsWith(p)))
  const criticalJs = jsFiles.filter((f) => !lazyJs.includes(f))

  const criticalJsRaw = criticalJs.reduce((s, f) => s + f.bytes, 0)
  const criticalJsGz = criticalJs.reduce((s, f) => s + gzipBytes(f.full), 0)
  const lazyJsRaw = lazyJs.reduce((s, f) => s + f.bytes, 0)
  const lazyJsGz = lazyJs.reduce((s, f) => s + gzipBytes(f.full), 0)
  const cssRaw = cssFiles.reduce((s, f) => s + f.bytes, 0)
  const cssGz = cssFiles.reduce((s, f) => s + gzipBytes(f.full), 0)

  const primaryGlbs = files.filter((f) => /^models\/[^/]+\.glb$/.test(f.rel))
  const fallbackGlbs = files.filter((f) => f.rel.startsWith('models/phase4_test/') && f.rel.endsWith('.glb'))
  const p0Glbs = primaryGlbs.filter((f) => P0_GLB_FILES.has(f.rel))
  const p12Glbs = primaryGlbs.filter((f) => !P0_GLB_FILES.has(f.rel))

  const p0GlbBytes = p0Glbs.reduce((s, f) => s + f.bytes, 0)
  const primaryAllGlbBytes = primaryGlbs.reduce((s, f) => s + f.bytes, 0)
  const fallbackGlbBytes = fallbackGlbs.reduce((s, f) => s + f.bytes, 0)

  const ktx2Textures = files.filter((f) => f.rel.startsWith('textures/') && f.rel.endsWith('.ktx2'))
  const webpTextures = files.filter((f) => f.rel.startsWith('textures/') && f.rel.endsWith('.webp'))
  const twilightCriticalKtx2 = ktx2Textures.filter(
    (f) => f.rel.includes('_ao.ktx2') || f.rel.includes('twilight'),
  )
  const hdriFiles = files.filter((f) => f.rel.startsWith('hdri/'))
  const basisFiles = files.filter((f) => f.rel.startsWith('basis/'))
  const audioFiles = files.filter((f) => f.rel.startsWith('audio/'))
  const photoFiles = files.filter((f) => f.rel.startsWith('photographs/'))

  const ktx2Bytes = ktx2Textures.reduce((s, f) => s + f.bytes, 0)
  const webpTexBytes = webpTextures.reduce((s, f) => s + f.bytes, 0)
  const twilightKtx2Bytes = twilightCriticalKtx2.reduce((s, f) => s + f.bytes, 0)
  const hdriBytes = hdriFiles.reduce((s, f) => s + f.bytes, 0)
  const basisBytes = basisFiles.reduce((s, f) => s + f.bytes, 0)
  const audioBytes = audioFiles.reduce((s, f) => s + f.bytes, 0)
  const photoBytes = photoFiles.reduce((s, f) => s + f.bytes, 0)

  // Initial critical 3D boot transfer (what a first-time 3D visitor downloads before "Enter Laboratory")
  const htmlBytes = fs.statSync(path.join(DIST, 'index.html')).size
  const initialCriticalRawBytes =
    htmlBytes + criticalJsRaw + cssRaw + p0GlbBytes + twilightKtx2Bytes + hdriBytes + basisBytes
  const nonCriticalLazyBytes = totalBytes - initialCriticalRawBytes

  // Enforce budgets
  if (fmtMB(totalBytes) > BUDGETS.maxTotalDistMB) {
    failures.push(`Total dist/ size ${fmtMB(totalBytes)} MB exceeds ${BUDGETS.maxTotalDistMB} MB budget`)
  }
  if (largestFiles[0] && largestFiles[0].mb > BUDGETS.maxSingleFileMB) {
    failures.push(`Largest file ${largestFiles[0].file} (${largestFiles[0].mb} MB) exceeds ${BUDGETS.maxSingleFileMB} MB cap`)
  }
  if (fmtMB(p0GlbBytes) > BUDGETS.maxPrimaryP0GlbMB) {
    failures.push(`P0 GLB size ${fmtMB(p0GlbBytes)} MB exceeds ${BUDGETS.maxPrimaryP0GlbMB} MB budget`)
  }
  if (fmtMB(primaryAllGlbBytes) > BUDGETS.maxPrimaryAllGlbMB) {
    failures.push(`All 8 primary GLB size ${fmtMB(primaryAllGlbBytes)} MB exceeds ${BUDGETS.maxPrimaryAllGlbMB} MB budget`)
  }
  if (fmtMB(initialCriticalRawBytes) > BUDGETS.maxInitialCriticalRawMB) {
    failures.push(`Initial critical transfer ${fmtMB(initialCriticalRawBytes)} MB exceeds ${BUDGETS.maxInitialCriticalRawMB} MB budget`)
  }
  if (fmtKB(criticalJsGz) > BUDGETS.maxMainJsGzipKB) {
    failures.push(`Critical JS gzipped ${fmtKB(criticalJsGz)} KB exceeds ${BUDGETS.maxMainJsGzipKB} KB budget`)
  }
  if (fmtKB(cssGz) > BUDGETS.maxCssGzipKB) {
    failures.push(`CSS gzipped ${fmtKB(cssGz)} KB exceeds ${BUDGETS.maxCssGzipKB} KB budget`)
  }
  if (fmtKB(lazyJsGz) > BUDGETS.maxLazyAppsGzipKB) {
    failures.push(`Lazy SefaOS apps gzipped ${fmtKB(lazyJsGz)} KB exceeds ${BUDGETS.maxLazyAppsGzipKB} KB budget`)
  }
  if (fmtMB(audioBytes) > BUDGETS.maxAudioTotalMB) {
    failures.push(`Audio assets ${fmtMB(audioBytes)} MB exceeds ${BUDGETS.maxAudioTotalMB} MB budget`)
  }
  if (fmtKB(basisBytes) > BUDGETS.maxDecoderTotalKB) {
    failures.push(`Basis WASM decoder ${fmtKB(basisBytes)} KB exceeds ${BUDGETS.maxDecoderTotalKB} KB budget`)
  }

  const report = {
    passed: failures.length === 0,
    fileCount: files.length,
    totalDistMB: fmtMB(totalBytes),
    initialCriticalRawMB: fmtMB(initialCriticalRawBytes),
    nonCriticalLazyMB: fmtMB(nonCriticalLazyBytes),
    bundles: {
      criticalJsRawKB: fmtKB(criticalJsRaw),
      criticalJsGzipKB: fmtKB(criticalJsGz),
      lazyAppsRawKB: fmtKB(lazyJsRaw),
      lazyAppsGzipKB: fmtKB(lazyJsGz),
      cssRawKB: fmtKB(cssRaw),
      cssGzipKB: fmtKB(cssGz),
    },
    models: {
      primaryP0MB: fmtMB(p0GlbBytes),
      primaryP12MB: fmtMB(p12Glbs.reduce((s, f) => s + f.bytes, 0)),
      primaryAll8MB: fmtMB(primaryAllGlbBytes),
      webpFallbackAll8MB: fmtMB(fallbackGlbBytes),
      individualPrimary: primaryGlbs
        .sort((a, b) => b.bytes - a.bytes)
        .map((f) => ({ file: f.rel, kb: fmtKB(f.bytes), mb: fmtMB(f.bytes), tier: P0_GLB_FILES.has(f.rel) ? 'P0' : 'P1/P2' })),
    },
    textures: {
      ktx2AllMB: fmtMB(ktx2Bytes),
      twilightCriticalKtx2MB: fmtMB(twilightKtx2Bytes),
      webpFallbackMB: fmtMB(webpTexBytes),
      hdriMB: fmtMB(hdriBytes),
    },
    decoders: {
      basisWasmAndJsKB: fmtKB(basisBytes),
    },
    audio: {
      totalMB: fmtMB(audioBytes),
      files: audioFiles.map((f) => ({ file: f.rel, kb: fmtKB(f.bytes) })),
    },
    photographsAndSeo: {
      photographsKB: fmtKB(photoBytes),
      ogPreviewKB: fs.existsSync(path.join(DIST, 'og-preview.png'))
        ? fmtKB(fs.statSync(path.join(DIST, 'og-preview.png')).size)
        : 0,
    },
    largestFiles,
    budgets: BUDGETS,
    failures,
  }

  if (outJson) {
    fs.mkdirSync(path.dirname(outJson), { recursive: true })
    fs.writeFileSync(outJson, JSON.stringify(report, null, 2))
  }

  console.log('\n=== PRODUCTION ASSET SIZE & BUDGET REPORT (dist/) ===')
  console.log(`Total dist/ artifact:       ${report.totalDistMB} MB (${report.fileCount} files | GitHub Pages cap: 1,024 MB)`)
  console.log(`Initial critical P0 load:   ${report.initialCriticalRawMB} MB raw (budget <= ${BUDGETS.maxInitialCriticalRawMB} MB)`)
  console.log(`Non-critical lazy/fallback: ${report.nonCriticalLazyMB} MB`)
  console.log(`JS (critical / lazy apps):  ${report.bundles.criticalJsRawKB} KB (${report.bundles.criticalJsGzipKB} KB gz) / ${report.bundles.lazyAppsRawKB} KB (${report.bundles.lazyAppsGzipKB} KB gz)`)
  console.log(`CSS bundle:                 ${report.bundles.cssRawKB} KB (${report.bundles.cssGzipKB} KB gz)`)
  console.log(`Primary GLBs (P0 / All 8):  ${report.models.primaryP0MB} MB / ${report.models.primaryAll8MB} MB (WebP fallback: ${report.models.webpFallbackAll8MB} MB)`)
  console.log(`KTX2 / WebP / HDRI:         ${report.textures.ktx2AllMB} MB / ${report.textures.webpFallbackMB} MB / ${report.textures.hdriMB} MB`)
  console.log(`Basis WASM decoder:         ${report.decoders.basisWasmAndJsKB} KB`)
  console.log(`Ambient Jazz audio:         ${report.audio.totalMB} MB (lazy, loads only after entry)`)
  console.log('Top 8 Largest Files:')
  for (const lf of report.largestFiles.slice(0, 8)) {
    console.log(`  - ${lf.file.padEnd(44)} ${lf.mb.toFixed(3)} MB (${lf.kb} KB)`)
  }

  if (failures.length > 0) {
    console.error('\nASSET BUDGET FAILURES:')
    for (const err of failures) console.error(`  [FAIL] ${err}`)
    process.exit(1)
  }
  console.log('\n[check:assets] PASS — All production asset & GitHub Pages budgets met.')
}

main()
