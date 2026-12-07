/**
 * Static-Hosting-Compatible Route & Lightweight Portfolio Mode Resolver
 * ---------------------------------------------------------------------
 * Supports GitHub Pages without server-side SPA rewrites via hash routes
 * (`#/`, `#/lite`, `#/about`, `#/projects`, `#/skills`, `#/research`, `#/contact`, `#/resume`)
 * plus query flags (`?mode=accessible`, `?mode=lite`, `?section=...`), keeping
 * browser Back/Forward navigation and direct deep links working on refresh.
 */

export type LiteSectionId = 'about' | 'projects' | 'skills' | 'research' | 'contact'

export interface ParsedRoute {
  liteMode: boolean
  section: LiteSectionId
  expandResume: boolean
}

const VALID_SECTIONS = new Set<LiteSectionId>(['about', 'projects', 'skills', 'research', 'contact'])

export function parseAppRoute(hash: string, search: string): ParsedRoute {
  const params = new URLSearchParams(search || '')
  const modeParam = (params.get('mode') || '').toLowerCase()
  const sectionParam = (params.get('section') || '').toLowerCase()

  // Normalize hash path: "#/projects" or "#projects" -> "projects"
  const rawHash = (hash || '').replace(/^#\/?/, '').split('?')[0].trim().toLowerCase()

  if (rawHash === 'resume' || sectionParam === 'resume') {
    return { liteMode: true, section: 'about', expandResume: true }
  }
  if (VALID_SECTIONS.has(rawHash as LiteSectionId)) {
    return { liteMode: true, section: rawHash as LiteSectionId, expandResume: false }
  }
  if (rawHash === 'lite' || rawHash === 'accessible' || modeParam === 'accessible' || modeParam === 'lite') {
    const sec = VALID_SECTIONS.has(sectionParam as LiteSectionId) ? (sectionParam as LiteSectionId) : 'about'
    return { liteMode: true, section: sec, expandResume: false }
  }

  return { liteMode: false, section: 'about', expandResume: false }
}

export function buildHashForLite(section: LiteSectionId, expandResume = false): string {
  if (expandResume && section === 'about') return '#/resume'
  return `#/${section}`
}
