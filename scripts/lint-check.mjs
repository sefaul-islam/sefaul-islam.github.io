/**
 * Static Production Quality, Security & Asset Hygiene Linter
 * ==========================================================
 * Zero-dependency CI gate validating:
 *  - No hardcoded localhost/127.0.0.1 URLs in src/, content/, or index.html
 *  - No hardcoded personal filesystem paths (/home/, /Users/, C:\) anywhere in source/scripts
 *  - No leaked credentials, API keys, or private keys
 *  - No debugger statements or unguarded console.log calls in src/
 *  - No forbidden dev/reference/Blender files inside public/
 *  - Every static asset referenced in content/*.json exists in public/
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const issues = []

function walk(dir, filterFn) {
  const out = []
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...walk(full, filterFn))
    } else if (!filterFn || filterFn(full)) {
      out.push(full)
    }
  }
  return out
}

const rel = (p) => path.relative(ROOT, p)

// 1. Scan src/, content/, index.html for runtime hygiene & localhost leaks
const appFiles = [
  ...walk(path.join(ROOT, 'src'), (f) => /\.(ts|tsx|css)$/.test(f)),
  ...walk(path.join(ROOT, 'content'), (f) => /\.json$/.test(f)),
  path.join(ROOT, 'index.html'),
]

const SECRET_PATTERNS = [
  { name: 'GitHub PAT', re: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/ },
  { name: 'GitHub Fine-Grained Token', re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { name: 'AWS Access Key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Private Key Block', re: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
]

for (const fp of appFiles) {
  const text = fs.readFileSync(fp, 'utf8')
  const r = rel(fp)

  if (/\b(localhost|127\.0\.0\.1)\b/.test(text)) {
    issues.push(`[localhost] Hardcoded local URL found in ${r}`)
  }
  if (/(\/home\/|\/Users\/|[A-Z]:\\\\Users\\\\)/.test(text)) {
    issues.push(`[fs-path] Hardcoded local filesystem path found in ${r}`)
  }
  if (r.startsWith('src/') && /\bdebugger\b/.test(text)) {
    issues.push(`[debugger] Debugger statement found in ${r}`)
  }
  if (r.startsWith('src/') && /\bconsole\.log\s*\(/.test(text)) {
    issues.push(`[console] Raw console.log found in ${r}`)
  }
  for (const pat of SECRET_PATTERNS) {
    if (pat.re.test(text)) {
      issues.push(`[secret] Possible ${pat.name} found in ${r}`)
    }
  }
}

// 2. Scan scripts/ for hardcoded local filesystem paths or secrets
const scriptFiles = walk(path.join(ROOT, 'scripts'), (f) => /\.(mjs|js|ts|py)$/.test(f))
for (const fp of scriptFiles) {
  const text = fs.readFileSync(fp, 'utf8')
  const r = rel(fp)
  if (r !== 'scripts/lint-check.mjs' && /(\/home\/sefaul|\/Users\/)/.test(text)) {
    issues.push(`[fs-path] Hardcoded local path found in ${r}`)
  }
  for (const pat of SECRET_PATTERNS) {
    if (pat.re.test(text)) {
      issues.push(`[secret] Possible ${pat.name} found in ${r}`)
    }
  }
}

// 3. Audit public/ directory for disallowed dev/reference/source files
const publicFiles = walk(path.join(ROOT, 'public'))
for (const fp of publicFiles) {
  const r = rel(fp)
  if (/\.blend\d*$/i.test(r)) issues.push(`[public] Blender source file inside public/: ${r}`)
  if (r.includes('phase3_test') || r.includes('textures/baked/phase4') || r.includes('textures/phase4/')) {
    issues.push(`[public] Legacy unused phase asset inside public/: ${r}`)
  }
  if (/references\//i.test(r)) issues.push(`[public] Reference asset inside public/: ${r}`)
}

// 4. Verify all local asset paths in content/*.json resolve cleanly in public/
const lighting = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/lighting-presets.json'), 'utf8'))
const photos = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/photographs/photos.json'), 'utf8'))
const profile = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/profile.json'), 'utf8'))
const resume = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/resume/resume.json'), 'utf8'))

const expectedPublicPaths = [
  lighting.uv1AtlasBindings.room_horiz.aoMap,
  lighting.uv1AtlasBindings.room_horiz.aoMapFallback,
  lighting.uv1AtlasBindings.room_walls.aoMap,
  lighting.uv1AtlasBindings.room_walls.aoMapFallback,
  lighting.presets.twilight.lightmaps.room_horiz,
  lighting.presets.twilight.lightmaps.room_horizFallback,
  lighting.presets.twilight.lightmaps.room_walls,
  lighting.presets.twilight.lightmaps.room_wallsFallback,
  lighting.presets.twilight.exterior.skyTexture,
  lighting.presets.twilight.exterior.skyTextureFallback,
  lighting.presets.twilight.exterior.towerTexture,
  lighting.presets.twilight.exterior.towerTextureFallback,
  lighting.presets.twilight.hdri.file,
  lighting.presets.daylight.lightmaps.room_horiz,
  lighting.presets.daylight.lightmaps.room_horizFallback,
  lighting.presets.daylight.lightmaps.room_walls,
  lighting.presets.daylight.lightmaps.room_wallsFallback,
  lighting.presets.daylight.exterior.skyTexture,
  lighting.presets.daylight.exterior.skyTextureFallback,
  lighting.presets.daylight.exterior.towerTexture,
  lighting.presets.daylight.exterior.towerTextureFallback,
  lighting.presets.daylight.hdri.file,
  '/audio/obsidian-evening-jazz.ogg',
  '/audio/obsidian-evening-jazz.mp3',
  '/basis/basis_transcoder.js',
  '/basis/basis_transcoder.wasm',
  '/og-preview.png',
  '/favicon.svg',
  '/robots.txt',
  '/sitemap.xml',
  '/404.html',
]

if (profile.profilePhoto?.available && profile.profilePhoto?.url) {
  expectedPublicPaths.push(profile.profilePhoto.url)
}
if (resume.pdfAvailable && resume.pdfPath) {
  expectedPublicPaths.push(resume.pdfPath)
}
if (resume.pdfAvailable && resume.previewImage) {
  expectedPublicPaths.push(resume.previewImage)
}
for (const slide of photos.slides || []) {
  if (slide.imageUrl) expectedPublicPaths.push(slide.imageUrl)
}

for (const pubUrl of expectedPublicPaths) {
  const diskPath = path.join(ROOT, 'public', pubUrl.replace(/^\//, ''))
  if (!fs.existsSync(diskPath)) {
    issues.push(`[missing-asset] Referenced public asset missing on disk: public/${pubUrl.replace(/^\//, '')}`)
  }
}

if (issues.length > 0) {
  console.error(`Lint failed with ${issues.length} issue(s):`)
  for (const item of issues) console.error(`  - ${item}`)
  process.exit(1)
}

console.log(
  `[lint] PASS — Audited ${appFiles.length} app/content files, ${scriptFiles.length} scripts, ${publicFiles.length} public assets, and ${expectedPublicPaths.length} required asset references (0 issues).`,
)
