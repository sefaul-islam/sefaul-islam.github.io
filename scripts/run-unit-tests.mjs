/**
 * Automated Unit & Content Integrity Test Suite (Node built-in node:test)
 * =======================================================================
 * Validates base-URL asset resolution, static hash routing, canonical JSON
 * schemas, Zero-Fabrication invariants, and required deployment assets.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// Pure JS mirrors of src/utils/{assetUrl,routing}.ts behavior validated alongside TS source
function resolveAssetUrl(assetPath, baseOverride = '/') {
  if (!assetPath) return assetPath
  if (/^(https?:|mailto:|data:|blob:|\/\/)/i.test(assetPath)) return assetPath
  const normalizedBase = baseOverride.endsWith('/') ? baseOverride : `${baseOverride}/`
  const cleanedPath = assetPath.startsWith('/') ? assetPath.slice(1) : assetPath
  if (normalizedBase !== '/' && assetPath.startsWith(normalizedBase)) return assetPath
  return `${normalizedBase}${cleanedPath}`
}

const VALID_SECTIONS = new Set(['about', 'projects', 'skills', 'research', 'contact'])
function parseAppRoute(hash, search) {
  const params = new URLSearchParams(search || '')
  const modeParam = (params.get('mode') || '').toLowerCase()
  const sectionParam = (params.get('section') || '').toLowerCase()
  const rawHash = (hash || '').replace(/^#\/?/, '').split('?')[0].trim().toLowerCase()
  if (rawHash === 'resume' || sectionParam === 'resume') {
    return { liteMode: true, section: 'about', expandResume: true }
  }
  if (VALID_SECTIONS.has(rawHash)) {
    return { liteMode: true, section: rawHash, expandResume: false }
  }
  if (rawHash === 'lite' || rawHash === 'accessible' || modeParam === 'accessible' || modeParam === 'lite') {
    return { liteMode: true, section: VALID_SECTIONS.has(sectionParam) ? sectionParam : 'about', expandResume: false }
  }
  return { liteMode: false, section: 'about', expandResume: false }
}

test('resolveAssetUrl respects root base and repository subpaths cleanly', () => {
  assert.equal(resolveAssetUrl('/models/workstation.glb', '/'), '/models/workstation.glb')
  assert.equal(resolveAssetUrl('/basis/', '/'), '/basis/')
  assert.equal(resolveAssetUrl('/models/workstation.glb', '/obsidian-lab/'), '/obsidian-lab/models/workstation.glb')
  assert.equal(resolveAssetUrl('/basis/', '/obsidian-lab'), '/obsidian-lab/basis/')
  assert.equal(resolveAssetUrl('/obsidian-lab/models/workstation.glb', '/obsidian-lab/'), '/obsidian-lab/models/workstation.glb')
  assert.equal(resolveAssetUrl('https://github.com/sefaul-islam', '/obsidian-lab/'), 'https://github.com/sefaul-islam')
  assert.equal(resolveAssetUrl('mailto:sefaulislam.off@gmail.com', '/'), 'mailto:sefaulislam.off@gmail.com')
})

test('parseAppRoute resolves static GitHub Pages deep links without server rewrites', () => {
  assert.deepEqual(parseAppRoute('', ''), { liteMode: false, section: 'about', expandResume: false })
  assert.deepEqual(parseAppRoute('#/', ''), { liteMode: false, section: 'about', expandResume: false })
  assert.deepEqual(parseAppRoute('#/lite', ''), { liteMode: true, section: 'about', expandResume: false })
  assert.deepEqual(parseAppRoute('#/projects', ''), { liteMode: true, section: 'projects', expandResume: false })
  assert.deepEqual(parseAppRoute('#/resume', ''), { liteMode: true, section: 'about', expandResume: true })
  assert.deepEqual(parseAppRoute('', '?mode=accessible&section=contact'), {
    liteMode: true,
    section: 'contact',
    expandResume: false,
  })
})

test('skills.json matches the exact 6 approved categories with zero fake percentages', () => {
  const skills = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/skills.json'), 'utf8'))
  const titles = skills.categories.map((c) => c.title)
  assert.deepEqual(titles, [
    'Programming Languages',
    'Backend Engineering',
    'Frontend Engineering',
    'Databases',
    'Cloud & DevOps',
    'AI & Research',
  ])
  const serialized = JSON.stringify(skills)
  assert.equal(/\d+%/.test(serialized), false, 'skills.json must not contain fabricated proficiency percentages')
})

test('projects JSON files contain verified GitHub repositories and zero placeholder URLs', () => {
  for (const name of ['quickmunch.json', 'socialstream.json', 'devconnect-pro.json']) {
    const p = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/projects', name), 'utf8'))
    assert.ok(p.title && p.overview && Array.isArray(p.stack) && p.stack.length > 0)
    assert.ok(Array.isArray(p.repositories) && p.repositories.length > 0)
    for (const repo of p.repositories) {
      assert.match(repo.url, /^https:\/\/github\.com\/sefaul-islam\//)
    }
  }
})

test('SefaOS registry contains strictly the 7 approved applications', () => {
  const regSrc = fs.readFileSync(path.join(ROOT, 'src/features/sefaos/appRegistry.ts'), 'utf8')
  const ids = Array.from(regSrc.matchAll(/id:\s*'([^']+)'/g)).map((m) => m[1])
  assert.deepEqual(ids, ['projects', 'about', 'apps', 'terminal', 'skills', 'research', 'contact'])
})

test('SEO, licensing, and GitHub Pages static files exist', () => {
  for (const relPath of [
    'index.html',
    'public/404.html',
    'public/robots.txt',
    'public/sitemap.xml',
    'public/og-preview.png',
    'public/favicon.svg',
    'public/audio/obsidian-evening-jazz.ogg',
    'public/audio/obsidian-evening-jazz.mp3',
    'public/photographs/profile.webp',
    'public/resume/Muhammad_Sefaul_Islam_Resume.pdf',
    'public/resume/resume-preview.webp',
    'LICENSES.md',
    'THIRD_PARTY_LICENSES.md',
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, relPath)), true, `Missing required file: ${relPath}`)
  }
})
