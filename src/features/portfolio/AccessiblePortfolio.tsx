import { Suspense, lazy } from 'react'
import { useLabStore } from '../../stores/useLabStore'
import { PORTFOLIO_PROFILE } from '../../content/portfolioContent'
import { resolveAssetUrl } from '../../utils/assetUrl'
import type { LiteSectionId } from '../../utils/routing'

// Directly reuse the canonical lazy-loaded SefaOS application components (zero duplication!)
const AboutApp = lazy(() => import('../sefaos/apps/AboutApp'))
const ProjectsApp = lazy(() => import('../sefaos/apps/ProjectsApp'))
const SkillsApp = lazy(() => import('../sefaos/apps/SkillsApp'))
const ResearchApp = lazy(() => import('../sefaos/apps/ResearchApp'))
const ContactApp = lazy(() => import('../sefaos/apps/ContactApp'))

const LITE_TABS: Array<{ id: LiteSectionId; label: string }> = [
  { id: 'about', label: 'About & Résumé' },
  { id: 'projects', label: 'Projects' },
  { id: 'skills', label: 'Skills' },
  { id: 'research', label: 'Research' },
  { id: 'contact', label: 'Contact' },
]

/**
 * Lightweight Zero-WebGL Portfolio & Accessible Fallback Mode (Section 8)
 * -----------------------------------------------------------------------
 * - Accessible directly via `#/lite`, `#/projects`, `#/resume`, `#/about`,
 *   `#/skills`, `#/research`, `#/contact`, `?mode=lite`, or `?mode=accessible`
 *   WITHOUT initializing WebGL or downloading 3D models/textures.
 * - Directly reuses the canonical SefaOS components so recruiters, slow
 *   connections, mobile devices, and screen readers have instant 1:1 access
 *   to Projects, Résumé preview/download, Skills, Research, and Contact.
 */
export function AccessiblePortfolio() {
  const webglUnavailable = useLabStore((s) => s.webglUnavailable)
  const webglErrorMessage = useLabStore((s) => s.webglErrorMessage)
  const liteSection = useLabStore((s) => s.liteSection)
  const liteExpandResume = useLabStore((s) => s.liteExpandResume)
  const setAccessibleMode = useLabStore((s) => s.setAccessibleMode)
  const setLiteSection = useLabStore((s) => s.setLiteSection)

  const { name, brandStatement, supportingStatement, profilePhoto } = PORTFOLIO_PROFILE

  return (
    <div className="a11y-shell" data-testid="accessible-portfolio" role="document">
      <header className="a11y-header">
        <div className="a11y-header-inner">
          <div className="a11y-identity">
            {profilePhoto.available && profilePhoto.url && (
              <img
                src={resolveAssetUrl(profilePhoto.url)}
                alt={profilePhoto.alt ?? name}
                className="a11y-avatar"
                width={68}
                height={68}
                decoding="async"
              />
            )}
            <div>
              <span className="a11y-kicker">THE OBSIDIAN LAB · LIGHTWEIGHT PORTFOLIO</span>
              <h1>{name}</h1>
              <p className="a11y-lead">{brandStatement}</p>
              <p className="a11y-sublead">{supportingStatement}</p>
            </div>
          </div>

          <div className="a11y-header-actions">
            <button
              type="button"
              className="a11y-secondary-btn"
              data-testid="lite-quick-resume-btn"
              onClick={() => setLiteSection('about', true)}
            >
              Résumé
            </button>
            {!webglUnavailable && (
              <button
                type="button"
                className="a11y-primary-btn"
                data-testid="return-to-3d-btn"
                onClick={() => setAccessibleMode(false)}
              >
                Enter 3D Laboratory
              </button>
            )}
          </div>
        </div>

        <nav className="a11y-nav" role="tablist" aria-label="Portfolio sections">
          {LITE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={liteSection === tab.id}
              data-testid={`lite-tab-${tab.id}`}
              className={`a11y-tab-btn ${liteSection === tab.id ? 'active' : ''}`}
              onClick={() => setLiteSection(tab.id, false)}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="a11y-main">
        {webglUnavailable && (
          <section className="a11y-notice" role="status">
            <strong>3D WebGL Renderer Unavailable</strong>
            <p>
              {webglErrorMessage ||
                'Your browser or device could not initialize hardware WebGL. The complete verified portfolio is available directly below.'}
            </p>
          </section>
        )}

        <section className="a11y-app-stage" aria-live="polite">
          <Suspense fallback={<div className="a11y-loading">Loading section…</div>}>
            {liteSection === 'about' && (
              <AboutApp key={liteExpandResume ? 'resume-open' : 'about-default'} defaultShowResume={liteExpandResume} />
            )}
            {liteSection === 'projects' && <ProjectsApp />}
            {liteSection === 'skills' && <SkillsApp />}
            {liteSection === 'research' && <ResearchApp />}
            {liteSection === 'contact' && <ContactApp />}
          </Suspense>
        </section>
      </main>
    </div>
  )
}
